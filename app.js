"use strict";

/* ---------- helpers ---------- */

function el(tag, attrs, ...kids) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  for (const kid of kids) {
    if (kid == null) continue;
    node.append(kid instanceof Node ? kid : document.createTextNode(String(kid)));
  }
  return node;
}

function markScrollable(pre) {
  if (pre.scrollWidth > pre.clientWidth) pre.setAttribute("tabindex", "0");
  else pre.removeAttribute("tabindex");
}

const scrollObserver = typeof ResizeObserver !== "undefined"
  ? new ResizeObserver((entries) => entries.forEach((e) => markScrollable(e.target)))
  : null;

if (scrollObserver) {
  new MutationObserver((records) => {
    for (const rec of records) {
      for (const node of rec.removedNodes) {
        if (!(node instanceof Element) || node.isConnected) continue;
        const pres = node.tagName === "PRE" ? [node] : [...node.querySelectorAll("pre")];
        pres.forEach((pre) => scrollObserver.unobserve(pre));
      }
    }
  }).observe(document.body, { childList: true, subtree: true });
} else {
  window.addEventListener("resize", () => document.querySelectorAll("pre").forEach(markScrollable));
}

function trackPre(pre) {
  if (scrollObserver) scrollObserver.observe(pre);
  requestAnimationFrame(() => markScrollable(pre));
  return pre;
}

function codeBlock(text) {
  return trackPre(el("pre", null, el("code", null, text)));
}

/* ---------- tabs ---------- */

// Rail only: sub-tab rows carry role="tab" too and must stay out of this list.
const tabs = [...document.querySelectorAll('.tabs [role="tab"]')];

function selectTab(tab, focus = true) {
  for (const t of tabs) {
    const active = t === tab;
    t.setAttribute("aria-selected", String(active));
    t.tabIndex = active ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !active;
  }
  // The open view lives in the URL, so a link or a reload lands on it.
  // A tab with sub pages keeps the open sub page in the URL, not just the tab.
  const sub = document.getElementById(tab.getAttribute("aria-controls")).querySelector('.subtabs [aria-selected="true"]');
  history.replaceState(null, "", sub ? `#${sub.id.slice(7)}` : `#${tab.id.slice(4)}`);
  // Keeps the chosen tab visible in the sideways tab row on narrow screens.
  tab.scrollIntoView({ block: "nearest", inline: "nearest" });
  if (focus) tab.focus();
}

tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => {
    selectTab(tab);
    window.scrollTo({ top: 0 });
  });
  tab.addEventListener("keydown", (event) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    selectTab(tabs[(i + step + tabs.length) % tabs.length]);
  });
});

/* ---------- sub-tabs: a second level inside a panel ---------- */

const subtabs = [...document.querySelectorAll('.subtabs [role="tab"]')];

// Same idea as selectTab, scoped to one row: it never touches the rail.
function selectSubTab(subtab, focus = true, writeHash = true) {
  const row = subtab.closest(".subtabs");
  for (const t of row.querySelectorAll('[role="tab"]')) {
    const active = t === subtab;
    t.setAttribute("aria-selected", String(active));
    t.tabIndex = active ? 0 : -1;
    document.getElementById(t.getAttribute("aria-controls")).hidden = !active;
  }
  if (writeHash) history.replaceState(null, "", `#${subtab.id.slice(7)}`);
  if (focus) subtab.focus();
}

for (const row of document.querySelectorAll(".subtabs")) {
  const rowTabs = [...row.querySelectorAll('[role="tab"]')];
  rowTabs.forEach((subtab, i) => {
    subtab.addEventListener("click", () => {
      selectSubTab(subtab);
      window.scrollTo({ top: 0 });
    });
    subtab.addEventListener("keydown", (event) => {
      const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
      if (!step) return;
      event.preventDefault();
      selectSubTab(rowTabs[(i + step + rowTabs.length) % rowTabs.length]);
    });
  });
  // First page of each row is the default, chosen without touching the URL.
  selectSubTab(rowTabs[0], false, false);
}

/* ---------- View 1: path tree (data-driven) ---------- */

// seg = one path segment; what = plain-English meaning; cli = commands that reach it;
// api = HTTP method and path; kids = child nodes. Full paths are built at load time.
const TREE = [
  {
    seg: "sys", what: "Vault's own admin API. Manages policies, mounts, auth methods, tokens and leases. It is not a secrets engine.",
    cli: ["vault secrets list", "vault auth list", "vault policy list"], api: "/v1/sys/...",
    oss: "Everything here works in open source Vault except replication. Replication needs Vault Enterprise or HCP Vault Dedicated.",
    kids: [
      {
        seg: "policies", oss: "Everything here works in open source Vault.", what: "Policy management. Each named policy lives under acl/.",
        cli: ["vault policy list"], api: "LIST /v1/sys/policies/acl",
        kids: [
          {
            seg: "acl", what: "Access control list policies. Each child is one named policy.",
            cli: ["vault policy list"], api: "LIST /v1/sys/policies/acl",
            kids: [
              {
                seg: "<name>", what: "One policy: named rules that grant capabilities (read, create, update, delete, list) on paths. Attached to tokens.",
                cli: ["vault policy write <name> policy.hcl", "vault policy read <name>", "vault policy delete <name>"],
                api: "GET, PUT, DELETE /v1/sys/policies/acl/<name>"
              }
            ]
          }
        ]
      },
      {
        seg: "mounts", oss: "Everything here works in open source Vault.", what: "Lists and changes where secrets engines are mounted.",
        cli: ["vault secrets list", "vault secrets enable -path=database database"], api: "GET /v1/sys/mounts",
      },
      {
        seg: "auth", oss: "Everything here works in open source Vault.", what: "Lists and enables auth methods. Not the auth/ mounts themselves; those are the identities.",
        cli: ["vault auth list", "vault auth enable approle"], api: "GET /v1/sys/auth",
      },
      {
        seg: "leases", oss: "Everything here works in open source Vault.", what: "Lease management for dynamic secrets and tokens: look up, renew and revoke.",
        cli: ["vault lease renew $LEASE_ID", "vault lease revoke $LEASE_ID", "vault lease revoke -prefix database/creds/app"],
        api: "PUT /v1/sys/leases/renew, PUT /v1/sys/leases/revoke",
      },
      {
        seg: "wrapping", oss: "Everything here works in open source Vault.", what: "Response wrapping. Turns a single-use wrapping token into the response it holds, or checks a wrapping token without using it.",
        cli: [], api: "POST /v1/sys/wrapping/unwrap, POST /v1/sys/wrapping/lookup",
        kids: [
          {
            seg: "unwrap", what: "Takes a wrapping token and returns the response it holds. The token is used up, so a second call fails.",
            cli: ["vault unwrap $WRAP_TOKEN"], api: "POST /v1/sys/wrapping/unwrap"
          },
          {
            seg: "lookup", what: "Shows the creation path and TTL of a wrapping token. Does not use it up.",
            cli: ["vault write sys/wrapping/lookup token=$WRAP_TOKEN"], api: "POST /v1/sys/wrapping/lookup"
          }
        ]
      },
      {
        seg: "replication", ent: "Replication needs Vault Enterprise or HCP Vault Dedicated. Open source Vault has no replication, so these commands fail there.", what: "Enterprise only. Copies Vault data to other clusters. Performance replication serves reads nearby; DR replication is a warm standby.",
        cli: ["vault read sys/replication/status"], api: "GET /v1/sys/replication/status",
        kids: [
          {
            seg: "status", what: "Shows the replication state of this cluster, for both performance and DR.",
            cli: ["vault read sys/replication/status"], api: "GET /v1/sys/replication/status"
          },
          {
            seg: "performance", what: "Performance replication. Secondary clusters serve reads and handle their own tokens and leases.",
            cli: ["vault read sys/replication/performance/status"], api: "GET /v1/sys/replication/performance/status",
            kids: [
              {
                seg: "primary", what: "Turns this cluster into a performance primary, creates tokens for secondaries, and sets which mounts each secondary receives (paths filter).",
                cli: ["vault write -f sys/replication/performance/primary/enable", "vault write sys/replication/performance/primary/secondary-token id=<id>", "vault write sys/replication/performance/primary/paths-filter/<secondary_id> mode=allow paths=team-a/"],
                api: "PUT /v1/sys/replication/performance/primary/enable, PUT .../secondary-token, PUT .../paths-filter/:id"
              },
              {
                seg: "secondary", what: "Turns this cluster into a performance secondary, using a token from the primary.",
                cli: ["vault write sys/replication/performance/secondary/enable token=$TOKEN"],
                api: "PUT /v1/sys/replication/performance/secondary/enable"
              }
            ]
          },
          {
            seg: "dr", what: "Disaster recovery replication. Secondaries copy everything but serve no client requests until promoted.",
            cli: ["vault read sys/replication/dr/status"], api: "GET /v1/sys/replication/dr/status",
            kids: [
              {
                seg: "primary", what: "Turns this cluster into a DR primary and creates tokens for secondaries.",
                cli: ["vault write -f sys/replication/dr/primary/enable", "vault write sys/replication/dr/primary/secondary-token id=<id>"],
                api: "PUT /v1/sys/replication/dr/primary/enable, PUT .../secondary-token"
              },
              {
                seg: "secondary", what: "Turns this cluster into a DR secondary. Promote it when the primary is lost.",
                cli: ["vault write sys/replication/dr/secondary/enable token=$TOKEN", "vault write sys/replication/dr/secondary/promote dr_operation_token=$DR_TOKEN"],
                api: "PUT /v1/sys/replication/dr/secondary/enable, PUT .../promote"
              }
            ]
          }
        ]
      }
    ]
  },
  {
    seg: "auth", what: "Auth methods. Each mount under auth/ is one way to log in. It checks who the caller is and issues a token.",
    cli: ["vault auth list"], api: "/v1/auth/<method>/...",
    oss: "Everything here works in open source Vault. AppRole, userpass and token auth are built in, so these commands run on any Vault.",
    kids: [
      {
        seg: "approle", what: "AppRole auth method, for apps and machines. Logs in with a role ID and a secret ID.",
        cli: ["vault auth enable approle"], api: "/v1/auth/approle/...",
        kids: [
          {
            seg: "role", what: "AppRole roles. Each role sets the policies and token settings for the apps that log in with it.",
            cli: ["vault list auth/approle/role"], api: "LIST /v1/auth/approle/role",
            kids: [
              {
                seg: "<name>", what: "One AppRole role. Sets which policies its tokens get and how long they live.",
                cli: ["vault write auth/approle/role/<name> token_policies=<policy> token_ttl=1h", "vault read auth/approle/role/<name>"],
                api: "GET, POST /v1/auth/approle/role/<name>",
                kids: [
                  {
                    seg: "role-id", what: "The role ID. Not a secret on its own; it works like a username. Store it with the app.",
                    cli: ["vault read auth/approle/role/<name>/role-id"], api: "GET /v1/auth/approle/role/<name>/role-id"
                  },
                  {
                    seg: "secret-id", what: "A secret ID. Works like a password. Create one per deployment; it can have a TTL and a use limit.",
                    cli: ["vault write -f auth/approle/role/<name>/secret-id"], api: "POST /v1/auth/approle/role/<name>/secret-id"
                  }
                ]
              }
            ]
          },
          {
            seg: "login", what: "Exchanges role_id and secret_id for a token. The app calls this; it has no token yet.",
            cli: ["vault write auth/approle/login role_id=<role_id> secret_id=<secret_id>"], api: "POST /v1/auth/approle/login"
          }
        ]
      },
      {
        seg: "userpass", what: "Username and password login, for people. Users and passwords are stored in Vault.",
        cli: ["vault auth enable userpass"], api: "/v1/auth/userpass/...",
        kids: [
          {
            seg: "users", what: "The users list.",
            cli: ["vault list auth/userpass/users"], api: "LIST /v1/auth/userpass/users",
            kids: [
              {
                seg: "<name>", what: "One user, with a password and policies.",
                cli: ["vault write auth/userpass/users/<name> password=<pw> policies=<policy>", "vault read auth/userpass/users/<name>"],
                api: "GET, POST /v1/auth/userpass/users/<name>"
              }
            ]
          },
          {
            seg: "login", what: "Logs a user in. The username goes after login/, as in auth/userpass/login/<name>. Returns a token.",
            cli: ["vault login -method=userpass username=<name>", "vault write auth/userpass/login/<name> password=<pw>"],
            api: "POST /v1/auth/userpass/login/<name>"
          }
        ]
      },
      {
        seg: "token", what: "Token operations under auth/. Creates, looks up and revokes tokens.",
        cli: ["vault token create", "vault token lookup"], api: "POST /v1/auth/token/create"
      }
    ]
  },
  {
    seg: "secret", what: "KV secrets engine, version 2, mounted at secret/. Holds static secrets. The dev server mounts it for you.",
    oss: "Everything here works in open source Vault. KV version 2 is built in, and the dev server mounts it at secret/, so these commands run on any Vault.",
    cli: ["vault kv put secret/app key=value", "vault kv get secret/app"], api: "/v1/secret/data/..., /v1/secret/metadata/...",
    kids: [
      {
        seg: "data", what: "The secret values in KV v2. Every read and write goes here, even when you type secret/app. Policies must include data/.",
        cli: ["vault kv get secret/app   (calls secret/data/app)"], api: "GET, POST /v1/secret/data/<name>",
        kids: [
          {
            seg: "<name>", what: "One static secret. Holds key/value pairs and keeps a version for each write.",
            cli: ["vault kv put secret/<name> key=value", "vault kv get secret/<name>"], api: "GET, POST /v1/secret/data/<name>"
          }
        ]
      },
      {
        seg: "metadata", what: "Settings and version info for a secret, such as the version count and how many versions to keep.",
        cli: ["vault kv metadata get secret/<name>", "vault kv metadata put -max-versions=5 secret/<name>"],
        api: "GET, POST /v1/secret/metadata/<name>",
        kids: [
          {
            seg: "<name>", what: "The metadata for one secret.",
            cli: ["vault kv metadata get secret/<name>"], api: "GET /v1/secret/metadata/<name>"
          }
        ]
      }
    ]
  },
  {
    seg: "database", what: "Database secrets engine. Dynamic secrets (roles/ and creds/) create short-lived database users on request. Static roles (static-roles/ and static-creds/) keep one existing user and rotate its password.",
    oss: "Everything here works in open source Vault. Dynamic creds, static roles and root rotation are built into the database engine, so these commands run on any Vault. A few plugins, such as Oracle, need Vault Enterprise.",
    cli: ["vault secrets enable database"], api: "/v1/database/...",
    kids: [
      {
        seg: "config", what: "Connection settings for one database. Vault uses this admin connection to create users.",
        cli: ["vault write database/config/<name> plugin_name=<plugin> connection_url=<url> allowed_roles=<role>"],
        api: "POST /v1/database/config/<name>",
        kids: [{ seg: "<name>", what: "Connection settings for one database.", cli: ["vault read database/config/<name>"], api: "GET /v1/database/config/<name>" }]
      },
      {
        seg: "roles", what: "Database roles. Each one holds the SQL that creates and drops users, plus their TTLs. Not a login role.",
        cli: ["vault list database/roles"], api: "LIST /v1/database/roles",
        kids: [
          {
            seg: "<name>", what: "One database role. Defines what a new user may do and how long it lives.",
            cli: ["vault write database/roles/<name> db_name=<config> creation_statements=@sql default_ttl=1h", "vault read database/roles/<name>"],
            api: "GET, POST /v1/database/roles/<name>"
          }
        ]
      },
      {
        seg: "creds", what: "Dynamic: each read makes a new database user with a lease. The static counterpart is static-creds/, which returns the same user every time.",
        cli: ["vault read database/creds/<name>"], api: "GET /v1/database/creds/<name>",
        kids: [
          {
            seg: "<name>", what: "Returns a username, password and lease_id. The user expires when the lease ends.",
            cli: ["vault read database/creds/<name>"], api: "GET /v1/database/creds/<name>"
          }
        ]
      },
      {
        seg: "rotate-root", what: "Rotates the password of the user Vault uses to reach the database, such as postgres. Vault sets a new random password that only Vault stores. The original password stops working, and nobody, including the admin, knows the new one.",
        cli: ["vault write -f database/rotate-root/<name>"], api: "POST /v1/database/rotate-root/<name>",
        kids: [
          {
            seg: "<name>", what: "Rotates the root password for one connection. Works only if the plugin supports it. Cannot be undone from Vault, so keep a break-glass admin user in the database.",
            cli: ["vault write -f database/rotate-root/<name>"], api: "POST /v1/database/rotate-root/<name>"
          }
        ]
      },
      {
        seg: "static-roles", what: "Static roles. Each one points at an existing database user and rotates its password on a schedule. No new user is created and there is no lease.",
        cli: ["vault list database/static-roles"], api: "LIST /v1/database/static-roles",
        kids: [
          {
            seg: "<name>", what: "One static role. Names the existing user, the connection and the rotation period.",
            cli: ["vault write database/static-roles/<name> db_name=<config> username=<db_user> rotation_period=24h", "vault read database/static-roles/<name>"],
            api: "GET, POST, DELETE /v1/database/static-roles/<name>"
          }
        ]
      },
      {
        seg: "static-creds", what: "Static: each read returns the same database user with its current password. The password changes at each rotation. No lease, so no lease_id.",
        cli: ["vault read database/static-creds/<name>"], api: "GET /v1/database/static-creds/<name>",
        kids: [
          {
            seg: "<name>", what: "The current username and password of one static role's user, with the time of the last rotation.",
            cli: ["vault read database/static-creds/<name>"], api: "GET /v1/database/static-creds/<name>"
          }
        ]
      },
      {
        seg: "rotate-role", what: "Forces a rotation of a static role's password now, instead of waiting for its rotation_period.",
        cli: ["vault write -f database/rotate-role/<name>"], api: "POST /v1/database/rotate-role/<name>",
        kids: [
          {
            seg: "<name>", what: "Rotates the password of one static role's user now.",
            cli: ["vault write -f database/rotate-role/<name>"], api: "POST /v1/database/rotate-role/<name>"
          }
        ]
      },
      {
        seg: "reset", what: "Closes and reopens Vault's connection to a database. Use it after a network change or a restarted database.",
        cli: ["vault write -f database/reset/<name>"], api: "POST /v1/database/reset/<name>",
        kids: [
          {
            seg: "<name>", what: "Closes and reopens the connection to one database, such as pg.",
            cli: ["vault write -f database/reset/<name>"], api: "POST /v1/database/reset/<name>"
          }
        ]
      }
    ]
  },
  {
    seg: "pki", what: "PKI secrets engine. Issues X.509 certificates.",
    oss: "Everything here works in open source Vault. Certificate roles and issuing are built into the PKI engine, so these commands run on any Vault.",
    cli: ["vault secrets enable pki"], api: "/v1/pki/...",
    kids: [
      {
        seg: "roles", what: "Certificate roles. Limit what may be issued: allowed domains, max TTL. Not a login role.",
        cli: ["vault list pki/roles"], api: "LIST /v1/pki/roles",
        kids: [
          {
            seg: "<name>", what: "One certificate role.",
            cli: ["vault write pki/roles/<name> allowed_domains=example.com allow_subdomains=true max_ttl=72h"],
            api: "GET, POST /v1/pki/roles/<name>"
          }
        ]
      },
      {
        seg: "issue", what: "Issues a certificate under a role. A new certificate on every call.",
        cli: ["vault write pki/issue/<role> common_name=app.example.com"], api: "POST /v1/pki/issue/<role>",
        kids: [
          {
            seg: "<role>", what: "Issues a certificate that matches this role's rules.",
            cli: ["vault write pki/issue/<role> common_name=app.example.com"], api: "POST /v1/pki/issue/<role>"
          }
        ]
      }
    ]
  },
  {
    seg: "aws", what: "AWS secrets engine. Creates temporary AWS credentials. Dynamic, like database creds.",
    cli: ["vault secrets enable aws"], api: "/v1/aws/...",
    oss: "Everything here works in open source Vault. The AWS secrets engine is built in, so these commands run on any Vault.",
    kids: [
      {
        seg: "roles", what: "AWS roles. Define the IAM policy used for the temporary keys.",
        cli: ["vault list aws/roles"], api: "LIST /v1/aws/roles",
        kids: [{ seg: "<name>", what: "One AWS role.", cli: ["vault read aws/roles/<name>"], api: "GET /v1/aws/roles/<name>" }]
      },
      {
        seg: "creds", what: "Each read makes temporary AWS keys with a lease.",
        cli: ["vault read aws/creds/<name>"], api: "GET /v1/aws/creds/<name>",
        kids: [{ seg: "<name>", what: "Temporary AWS keys for this role.", cli: ["vault read aws/creds/<name>"], api: "GET /v1/aws/creds/<name>" }]
      }
    ]
  },
  {
    seg: "identity", what: "Built-in identity store, like sys/. Not a secrets engine. Holds entities and aliases.",
    cli: ["vault list identity/entity/id"], api: "/v1/identity/...",
    oss: "Everything here works in open source Vault. Entities and entity aliases are built in, so these commands run on any Vault.",
    kids: [
      {
        seg: "entity", what: "One record per person or machine. It groups all the aliases that belong to that identity.",
        cli: ["vault list identity/entity/id", "vault read identity/entity/name/<name>"], api: "GET /v1/identity/entity/name/<name>"
      },
      {
        seg: "entity-alias", what: "Links one login in one auth method (for example a userpass username) to an entity.",
        cli: ["vault write identity/entity-alias name=<login> canonical_id=<entity_id> mount_accessor=<accessor>"],
        api: "POST /v1/identity/entity-alias"
      }
    ]
  },
  {
    seg: "cubbyhole", what: "Per-token private storage. Built into every Vault and cannot be disabled. Each token sees only its own cubbyhole; no other token, not even root, can read it.",
    cli: ["vault list cubbyhole/"], api: "LIST /v1/cubbyhole/",
    oss: "Everything here works in open source Vault. The cubbyhole engine is built into every Vault and cannot be disabled, so these commands run on any Vault.",
    kids: [
      {
        seg: "<name>", what: "One entry in your own cubbyhole. It has no lease and no versions, and it is destroyed when your token expires or is revoked.",
        cli: ["vault write cubbyhole/scratch note=hello", "vault read cubbyhole/scratch", "vault list cubbyhole/", "vault delete cubbyhole/scratch"],
        api: "GET, POST, DELETE /v1/cubbyhole/<name>"
      }
    ]
  }
];

// Keyed by full node path (see assignPaths). why = when and why to use the node;
// example = a command or request; response = abridged output of that example.
const NODE_EXAMPLES = {
  "sys": {
    why: "The top of Vault's admin paths. Nothing calls this path directly. It groups the paths for policies, mounts, auth methods and leases, which an operator uses during setup.",
    example: "",
    response: ""
  },
  "sys/policies": {
    why: "A grouping path for policies. Nobody calls it directly. Use sys/policies/acl to list or change the named policies.",
    example: "",
    response: ""
  },
  "sys/policies/acl": {
    why: "Lists the names of all policies. An operator runs it during setup to check that a policy exists before attaching it to an AppRole role or a token.",
    example: "vault policy list",
    response: "default\napp-read\nroot"
  },
  "sys/policies/acl/<name>": {
    why: "Creates, replaces, reads or deletes one named policy. An operator writes the policy from an HCL file during setup. The policy lists the paths and actions that tokens with this policy may use.",
    example: "vault policy write app-read policy.hcl",
    response: "Success! Uploaded policy: app-read"
  },
  "sys/mounts": {
    why: "Lists where secrets engines are mounted and adds new ones at a chosen path. An operator runs it when a team needs its own secrets area, such as team-a/, before writing any secrets there.",
    example: "vault secrets enable -path=team-a -version=2 kv",
    response: "Success! Enabled the kv secrets engine at: team-a/"
  },
  "sys/auth": {
    why: "Lists and enables auth methods. An operator runs it once when adding a new way to log in, such as AppRole for the web app. Apps cannot get a token until the method is enabled.",
    example: "vault auth enable approle",
    response: "Success! Enabled approle auth method at: approle/"
  },
  "sys/leases": {
    why: "Manages leases on dynamic secrets and tokens. An operator or app renews a lease before it expires, or revokes it early, for example when an app shuts down or a credential may have leaked.",
    example: "vault lease revoke $LEASE_ID",
    response: "Success! Revoked lease: database/creds/app/Yx7rK2m9..."
  },
  "sys/wrapping": {
    why: "Response wrapping. With -wrap-ttl, Vault stores the real response in a new single-use token's cubbyhole and returns only that token. The sender hands over the wrapping token, not the secret. Here an admin wraps a new AppRole secret ID for 60 seconds, so the secret ID does not appear in the output. The receiver then runs unwrap once.",
    example: "vault write -wrap-ttl=60s -f auth/approle/role/web/secret-id",
    response: "Key                             Value\n---                             -----\nwrapping_token                  hvs.EXAMPLEROOTTOKEN00000004...\nwrapping_accessor               9e4c1b7a-2d3f-4a8e-b6c0-7f5a2d9e8b13\nwrapping_token_ttl              1m\nwrapping_token_creation_time    2026-12-01T12:20:00.000000000Z\nwrapping_token_creation_path    auth/approle/role/web/secret-id"
  },
  "sys/wrapping/unwrap": {
    why: "The receiver of a wrapped response runs this once to get the real response. The wrapping token is used up, so a second unwrap fails. A failed second unwrap is a warning: someone else may have unwrapped the response first.",
    example: "vault unwrap $WRAP_TOKEN",
    response: "Key                     Value\n---                     -----\nsecret_id               6b1e9d4a-2c7f-48e0-a3d5-9f8c0b2e7a16\nsecret_id_accessor      0d5a8f3c-7e12-4b9a-8c60-1f4e2d9b7a35\nsecret_id_num_uses      0\nsecret_id_ttl           0s"
  },
  "sys/wrapping/lookup": {
    why: "Checks a wrapping token without using it. It shows the path that created the wrapped response and when it was created, so the receiver can confirm the secret came from the expected path, such as auth/approle/role/web/secret-id, before it unwraps.",
    example: "vault write sys/wrapping/lookup token=$WRAP_TOKEN",
    response: "Key                  Value\n---                  -----\ncreation_path        auth/approle/role/web/secret-id\ncreation_time        2026-12-01T12:20:00.000000000Z\ncreation_ttl         1m0s"
  },
  "sys/replication": {
    why: "Enterprise only. A grouping path for replication, which copies Vault data to other clusters. Nobody calls it directly. Use sys/replication/status to see the state, then performance or dr to set it up. Not in the dev server or open source Vault.",
    example: "",
    response: ""
  },
  "sys/replication/status": {
    why: "Shows whether this cluster takes part in replication and in which role. An operator runs it before and after setup, and when checking that a secondary is in sync.",
    example: "vault read sys/replication/status",
    response: "Key                        Value\n---                        -----\ncluster_id                 8b4e2c1a-6d3f-4f7e-9a21-5c0d8e7b3f94\ndr                         map[mode:disabled]\nperformance                map[mode:primary state:running]"
  },
  "sys/replication/performance": {
    why: "A grouping path for performance replication. Secondaries serve reads close to users and keep their own tokens and leases. Use status to check it, primary or secondary to set it up.",
    example: "vault read sys/replication/performance/status",
    response: "Key      Value\n---      -----\nmode     disabled"
  },
  "sys/replication/performance/primary": {
    why: "Two steps, both on the main cluster. First enable makes it the performance primary. Then secondary-token makes a one-time wrapping token for one new cluster. The id you pass is only a name for that secondary. Make one token per secondary. Give the token to the new cluster, which uses it in its own secondary/enable.",
    example: "vault write sys/replication/performance/primary/secondary-token id=eu-west",
    response: "Key                             Value\n---                             -----\nwrapping_token                  hvs.EXAMPLEWRAPTOKEN00000005...\nwrapping_token_ttl              30m\nwrapping_token_creation_path    sys/replication/performance/primary/secondary-token"
  },
  "sys/replication/performance/secondary": {
    why: "Makes this cluster a performance secondary. An operator runs it on the new cluster with the token from the primary. Local data on the secondary is wiped.",
    example: "vault write sys/replication/performance/secondary/enable token=$SECONDARY_TOKEN",
    response: "WARNING! Request to enable replication on a secondary cluster. Existing data on this cluster is replaced."
  },
  "sys/replication/dr": {
    why: "A grouping path for DR replication. A DR secondary is a warm standby and serves no client requests until promoted. Use status to check it, primary or secondary to set it up.",
    example: "vault read sys/replication/dr/status",
    response: "Key      Value\n---      -----\nmode     disabled"
  },
  "sys/replication/dr/primary": {
    why: "Two steps, both on the main cluster. First enable makes it the DR primary. Then secondary-token makes a one-time wrapping token for one standby cluster. The id you pass is only a name for that standby. Make one token per standby. Give the token to the standby, which uses it in its own secondary/enable.",
    example: "vault write sys/replication/dr/primary/secondary-token id=standby",
    response: "Key                             Value\n---                             -----\nwrapping_token                  hvs.EXAMPLEWRAPTOKEN00000005...\nwrapping_token_ttl              30m\nwrapping_token_creation_path    sys/replication/dr/primary/secondary-token"
  },
  "sys/replication/dr/secondary": {
    why: "Makes this cluster a DR secondary with a token from the primary. After the primary is lost, an operator promotes it with a DR operation token so it takes over.",
    example: "vault write sys/replication/dr/secondary/promote dr_operation_token=$DR_TOKEN",
    response: "Key      Value\n---      -----\nmode     primary"
  },
  "identity": {
    why: "A grouping path for the identity store, which tracks entities and their login links. Nobody calls it directly. Use identity/entity or identity/entity-alias.",
    example: "",
    response: ""
  },
  "identity/entity": {
    why: "Reads one entity, the single record for a person or app across all login methods. An operator uses it to see which login links and policies an entity has, for example when checking why a login gets certain access.",
    example: "vault read identity/entity/name/web-app",
    response: "Key                  Value\n---                  -----\naliases              [map[id:c4e0a1d7-2f6b-4b93-8e15-7a9d0c3f2e61 mount_accessor:auth_approle_4f1c9a2e mount_path:approle/ mount_type:approle name:3a7f2c9e-41b8-4d6a-9f10-b2e5c8d7a1f4 ...]]\ncreation_time        2026-12-01T12:00:00.000000000Z\ndisabled             false\nid                   8d2a7b19-0c4e-4f3a-b2d1-9e8f7a6b5c4d\nmetadata             map[team:payments]\nname                 web-app\npolicies             []\n..."
  },
  "identity/entity-alias": {
    why: "Links one login name from an auth method, such as a userpass username, to an existing entity. An operator runs it so that logins from two methods count as the same identity. The name must match the login name in that method.",
    example: "ALICE_ENTITY_ID=$(vault write -field=id identity/entity name=alice)\nvault write identity/entity-alias name=alice canonical_id=\"$ALICE_ENTITY_ID\" mount_accessor=\"$USERPASS_ACCESSOR\"",
    response: "Key             Value\n---             -----\ncanonical_id    d8a2f0e1-5b3c-4e7a-9c21-0f6b8d4e2a17\ncreation_time   2026-12-01T12:05:00.000000000Z\nid              1e9b4c7a-3d2f-4a8e-b6c0-5f7a2d9e8b13\nmount_accessor  auth_userpass_c95a0f6d\nmount_type      userpass\nname            alice\n..."
  },
  "cubbyhole": {
    why: "Per-token private storage that Vault mounts in every server. It is a secrets engine you cannot disable, move or tune. Each token gets its own cubbyhole and cannot read another token's. A token uses it for its own short-lived data between steps, and Vault uses it to hold wrapped responses.",
    example: "vault list cubbyhole/",
    response: "Keys\n----\nscratch"
  },
  "cubbyhole/<name>": {
    why: "One entry in the caller's own cubbyhole, such as scratch. Entries have no lease and no versions, so the path has no data/ or metadata/ part. The entry is destroyed when the token expires or is revoked, so it lasts only as long as the token that wrote it.",
    example: "vault write cubbyhole/scratch note=hello\nvault read cubbyhole/scratch",
    response: "Success! Data written to: cubbyhole/scratch\n\nKey     Value\n---     -----\nnote    hello"
  },
  "auth": {
    why: "This is the group of login methods. Use it to see which ways of logging in are turned on. An admin checks it first, before setting up an app or a person to log in.",
    example: "vault auth list",
    response: "Path          Type       Accessor                Description\n----          ----       --------                -----------\napprole/      approle    auth_approle_4f1c9a2e   n/a\ntoken/        token      auth_token_8b3d7e10     token based credentials\nuserpass/     userpass   auth_userpass_c95a0f6d  n/a"
  },
  "auth/approle": {
    why: "AppRole is the login method for apps and machines. An admin turns it on once, before any app can log in. Each app then logs in with its role ID and secret ID.",
    example: "vault auth enable approle",
    response: "Success! Enabled approle auth method at: approle/"
  },
  "auth/approle/role": {
    why: "Lists the AppRole roles that exist. An admin uses it to check which apps have a role. It does not show the settings of each role.",
    example: "vault list auth/approle/role",
    response: "Keys\n----\nweb"
  },
  "auth/approle/role/<name>": {
    why: "Creates or changes one AppRole role, such as web. An admin sets which policies the app's token gets and how long the token lives. Do this before the app logs in for the first time.",
    example: "vault write auth/approle/role/web token_policies=app-read token_ttl=1h",
    response: "Success! Data written to: auth/approle/role/web"
  },
  "auth/approle/role/<name>/role-id": {
    why: "Reads the role ID of one AppRole role. The admin or a setup script reads it once and stores it with the app. It works like a username, so it is not secret on its own.",
    example: "vault read auth/approle/role/web/role-id",
    response: "Key        Value\n---        -----\nrole_id    3a7f2c9e-41b8-4d6a-9f10-b2e5c8d7a1f4"
  },
  "auth/approle/role/<name>/secret-id": {
    why: "Creates a new secret ID for one AppRole role. The admin or the deploy pipeline makes one for each deployment and gives it to the app. It works like a password, so keep it private.",
    example: "vault write -f auth/approle/role/web/secret-id",
    response: "Key                   Value\n---                   -----\nsecret_id             6b1e9d4a-2c7f-48e0-a3d5-9f8c0b2e7a16\nsecret_id_accessor    0d5a8f3c-7e12-4b9a-8c60-1f4e2d9b7a35\nsecret_id_ttl         0s\nsecret_id_num_uses    0"
  },
  "auth/approle/login": {
    why: "The app exchanges its role ID and secret ID for a token. The app calls this at startup, when it has no token yet. The token then lets it read its secrets.",
    example: "vault write auth/approle/login role_id=$ROLE_ID secret_id=$SECRET_ID",
    response: "Key                     Value\n---                     -----\ntoken                   hvs.EXAMPLEROOTTOKEN00000002...\ntoken_accessor          8c1f3a7d-52e0-4b6c-9d2a-e7f1b0c4a953\ntoken_duration          1h\ntoken_renewable         true\ntoken_policies          [\"app-read\" \"default\"]\nidentity_policies       []\npolicies                [\"app-read\" \"default\"]\ntoken_meta_role_name    web"
  },
  "auth/userpass": {
    why: "Userpass is the login method for people, with a username and password stored in Vault. An admin turns it on when people need to log in with a password instead of an app login.",
    example: "vault auth enable userpass",
    response: "Success! Enabled userpass auth method at: userpass/"
  },
  "auth/userpass/users": {
    why: "Lists the userpass usernames that exist. An admin uses it to check who can log in with a password.",
    example: "vault list auth/userpass/users",
    response: "Keys\n----\nalice"
  },
  "auth/userpass/users/<name>": {
    why: "Creates or changes one userpass user, such as alice, with a password and policies. An admin does this when a person needs access. The person then logs in with the same name and password.",
    example: "vault write auth/userpass/users/alice password=lab-pass-123 policies=app-read",
    response: "Success! Data written to: auth/userpass/users/alice"
  },
  "auth/userpass/login": {
    why: "A person logs in with a username and password and gets a token. The name goes after login/, so the call is auth/userpass/login/alice. The person runs it at the start of a session.",
    example: "vault write auth/userpass/login/alice password=lab-pass-123",
    response: "Key                  Value\n---                  -----\ntoken                hvs.EXAMPLEROOTTOKEN00000003...\ntoken_accessor       2e7b5c91-f048-4a3d-8e6b-d1a9c3f70b24\ntoken_duration       768h\ntoken_renewable      true\ntoken_policies       [\"app-read\" \"default\"]\nidentity_policies    []\npolicies             [\"app-read\" \"default\"]"
  },
  "auth/token": {
    why: "Creates, looks up or revokes tokens directly, without an auth method. An admin or a person uses it in a lab to make a short token with chosen policies for a quick test.",
    example: "vault token create -policy=app-read -ttl=1h",
    response: "Key                  Value\n---                  -----\ntoken                hvs.EXAMPLEROOTTOKEN00000001...\ntoken_accessor       5a0d8e6f-3b17-4c9e-a2f8-7d4b1e9c0a68\ntoken_duration       1h\ntoken_renewable      true\ntoken_policies       [\"app-read\" \"default\"]\nidentity_policies    []\npolicies             [\"app-read\" \"default\"]"
  },
  "secret": {
    why: "This is the KV version 2 secrets engine, mounted at secret/. Use it to keep static values, such as an app's database password. KV v2 puts data/ and metadata/ inside each path: the CLI adds them for you, but policies and raw API calls must include them. An operator or pipeline writes the secret, and the app reads it at start-up.",
    example: "vault kv get secret/app/db",
    response: "====== Secret Path ======\nsecret/data/app/db\n\n======= Metadata =======\nKey                Value\n---                -----\ncreated_time       2026-12-01T12:04:31.508271Z\ncustom_metadata    <nil>\ndeletion_time      n/a\ndestroyed          false\nversion            3\n\n====== Data ======\nKey         Value\n---         -----\npassword    Xq9-fake-pw-4Lm\nusername    app"
  },
  "secret/data": {
    why: "This is where KV v2 keeps the actual values. The CLI adds data/ for you, so vault kv get secret/app/db reads secret/data/app/db. Raw API calls and policy paths must include data/ themselves, for example a policy rule on secret/data/app/*. This example is the raw call an app or script makes.",
    example: "curl -s -H \"X-Vault-Token: $VAULT_TOKEN\" \"$VAULT_ADDR/v1/secret/data/app/db\"",
    response: "{\"request_id\":\"3f2a9c1e-fake-0001\",\"data\":{\"data\":{\"password\":\"Xq9-fake-pw-4Lm\",\"username\":\"app\"},\"metadata\":{\"created_time\":\"2026-12-01T12:04:31.508271Z\",\"custom_metadata\":null,\"deletion_time\":\"\",\"destroyed\":false,\"version\":3}}}"
  },
  "secret/data/<name>": {
    why: "One static secret, such as secret/app/db, written with vault kv put and read with vault kv get. Each write makes a new version, and the older versions stay until they are removed. An operator or pipeline writes it, and the app reads it through the data/ path.",
    example: "vault kv put secret/app/db username=app password=lab-pass-1",
    response: "======== Secret Path ========\nsecret/data/app/db\n\n======= Metadata =======\nKey                Value\n---                -----\ncreated_time       2026-12-01T12:10:02.114930Z\ncustom_metadata    <nil>\ndeletion_time      n/a\ndestroyed          false\nversion            4"
  },
  "secret/metadata": {
    why: "Holds version info and settings for KV v2 secrets, such as the maximum number of versions to keep. The CLI adds metadata/ for vault kv metadata commands, but raw calls and policies must include metadata/ themselves. Operators use it for clean-up and audits; apps do not need it at run time.",
    example: "curl -s -H \"X-Vault-Token: $VAULT_TOKEN\" \"$VAULT_ADDR/v1/secret/metadata/app/db\"",
    response: "{\"request_id\":\"7b1d4e02-fake-0002\",\"data\":{\"cas_required\":false,\"created_time\":\"2026-12-01T12:00:11.402118Z\",\"current_version\":3,\"custom_metadata\":null,\"delete_version_after\":\"0s\",\"max_versions\":0,\"oldest_version\":0,\"updated_time\":\"2026-12-01T12:04:31.508271Z\",\"versions\":{\"1\":{\"created_time\":\"...\",\"deletion_time\":\"\",\"destroyed\":false},\"2\":{\"...\":\"...\"},\"3\":{\"...\":\"...\"}}}}"
  },
  "secret/metadata/<name>": {
    why: "The version list and settings for one secret, such as secret/app/db. Use it to see which version is current or to limit how many versions are kept. An operator calls it during a clean-up or audit. The vault kv metadata get command reads the same data; the CLI adds metadata/ for you.",
    example: "curl -s -H \"X-Vault-Token: $VAULT_TOKEN\" \"$VAULT_ADDR/v1/secret/metadata/app/db\"",
    response: "{\"request_id\":\"7b1d4e02-fake-0002\",\"data\":{\"cas_required\":false,\"created_time\":\"2026-12-01T12:00:11.402118Z\",\"current_version\":3,\"custom_metadata\":null,\"delete_version_after\":\"0s\",\"max_versions\":0,\"oldest_version\":0,\"updated_time\":\"2026-12-01T12:04:31.508271Z\",\"versions\":{\"1\":{\"created_time\":\"...\",\"deletion_time\":\"\",\"destroyed\":false},\"2\":{\"...\":\"...\"},\"3\":{\"...\":\"...\"}}}}"
  },
  "database": {
    why: "This is the database secrets engine, mounted at database/. It makes short-lived database logins on request, so apps never keep a long-lived password. An operator enables it once, then sets up connections and roles under it. Apps only call database/creds/<name>.",
    example: "",
    response: ""
  },
  "database/config": {
    why: "Groups the connection settings for each database that Vault manages. Vault uses its own admin connection here to create and drop logins. An operator sets this up once, before any database role exists.",
    example: "",
    response: ""
  },
  "database/config/<name>": {
    why: "Connection settings for one database, such as pg. An operator writes it when they connect Vault to the database, and reads it to check the settings. Vault uses this connection each time it creates a login from a database role.",
    example: "vault read database/config/pg",
    response: "Key                     Value\n---                     -----\nallowed_roles           [app]\nconnection_details      map[connection_url:postgresql://{{username}}:{{password}}@127.0.0.1:5432/postgres?sslmode=disable username:postgres]\nplugin_name             postgresql-database-plugin\n..."
  },
  "database/roles": {
    why: "Lists the database roles. Each database role holds the SQL that creates and drops logins, plus how long they last. An operator checks this list to see which roles exist before an app asks for credentials.",
    example: "vault list database/roles",
    response: "Keys\n----\napp"
  },
  "database/roles/<name>": {
    why: "One database role, such as app. It sets the SQL that creates the login and its default and maximum TTL. An operator defines it once, and every read of database/creds/app uses it to make a new login.",
    example: "vault read database/roles/app",
    response: "Key                      Value\n---                      -----\ndb_name                  pg\ncreation_statements      [CREATE ROLE \"{{name}}\" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}'; GRANT SELECT ON ALL TABLES IN SCHEMA public TO \"{{name}}\";]\ndefault_ttl              1h\nmax_ttl                  24h\nrevocation_statements    []\n..."
  },
  "database/creds": {
    why: "Groups the credential paths. Each read under creds/ makes a new database login with a lease. Apps call this group indirectly through a named database role, so the path itself has no response.",
    example: "",
    response: ""
  },
  "database/creds/<name>": {
    why: "The call an app makes to get a database login, such as database/creds/app. Each call returns a new username and password with a lease. When the lease ends, Vault drops the login, so the app keeps the lease_id to renew it or revoke it early.",
    example: "vault read database/creds/app",
    response: "Key                Value\n---                -----\nlease_id           database/creds/app/Y2Vybb3ZCs8bf0-fake\nlease_duration     1h\nlease_renewable    true\npassword           A1b-fake-password-Zq\nusername           v-root-app-fakeXy12"
  },
  "database/rotate-root": {
    why: "Groups the root rotation call. Add the connection name after it. Run the rotation once after setup in production, so the bootstrap password is no longer in use anywhere.",
    example: "",
    response: ""
  },
  "database/rotate-root/<name>": {
    why: "Changes the password of the user Vault uses to reach one database, such as postgres for pg. Vault picks a new random password and keeps it itself. Afterwards nobody knows the root password, and the original one stops working. Use it once; the change cannot be undone from Vault, so keep a break-glass admin user in the database.",
    example: "vault write -f database/rotate-root/pg",
    response: "Success! Data written to: database/rotate-root/pg"
  },
  "database/static-roles": {
    why: "Groups the static roles. A static role points at a database user that already exists and rotates its password on a schedule. Use it when apps must keep the same user. Creates no new users.",
    example: "",
    response: ""
  },
  "database/static-roles/<name>": {
    why: "Defines a static role: the existing database user Vault manages, and how often its password changes. An operator creates it once; the rotation then runs by itself. The user must already exist in the database.",
    example: "vault write database/static-roles/app-static db_name=pg username=appuser rotation_period=24h",
    response: "Success! Data written to: database/static-roles/app-static"
  },
  "database/static-creds": {
    why: "Groups the reads of static roles. Each read returns the same database user, with the password Vault last rotated. There is no lease, so the response has no lease_id.",
    example: "",
    response: ""
  },
  "database/static-creds/<name>": {
    why: "Returns the current username and password for one static role's user. Apps read it and keep the same user. The password changes at each rotation, so an app must read again after a rotation.",
    example: "vault read database/static-creds/app-static",
    response: "Key                     Value\n---                     -----\nlast_vault_rotation     2026-12-01T12:00:00.123456+01:00\npassword                A1b-fake-password-Zq\nrotation_period         24h\nttl                     23h58m\nusername                appuser"
  },
  "database/rotate-role": {
    why: "Groups the forced rotation calls for static roles. Add the static role name after it.",
    example: "",
    response: ""
  },
  "database/rotate-role/<name>": {
    why: "Rotates one static role's password now, without waiting for its rotation_period. Use it after a suspected leak, or to check that the app reads the new password.",
    example: "vault write -f database/rotate-role/app-static",
    response: "Success! Data written to: database/rotate-role/app-static"
  },
  "database/reset": {
    why: "Groups the connection reset calls. Add the connection name after it.",
    example: "",
    response: ""
  },
  "database/reset/<name>": {
    why: "Closes and reopens Vault's connection to one database. Use it after a network change or a restarted database, when Vault still holds a dead connection.",
    example: "vault write -f database/reset/pg",
    response: "Success! Data written to: database/reset/pg"
  },
  "pki": {
    why: "Turn on the PKI secrets engine at pki/ so Vault can issue certificates. An operator runs this once, then creates a root CA with `vault write -field=certificate pki/root/generate/internal common_name=example.com ttl=8760h`. Issuing fails until a CA exists.",
    example: "vault secrets enable pki",
    response: "Success! Enabled the pki secrets engine at: pki/"
  },
  "pki/roles": {
    why: "Lists the PKI roles on the PKI engine. An operator checks this to see which rule sets exist before a service asks for a certificate.",
    example: "vault list pki/roles",
    response: "Keys\n----\nweb-server"
  },
  "pki/roles/<name>": {
    why: "Creates or changes a PKI role, which sets the rules for what it may issue: allowed domains, subdomains and maximum lifetime. An operator writes it once during setup, and a PKI role must exist before any issue call can succeed.",
    example: "vault write pki/roles/web-server allowed_domains=example.com allow_subdomains=true max_ttl=72h",
    response: "Success! Data written to: pki/roles/web-server"
  },
  "pki/issue": {
    why: "Prefix for the issue call. The part after issue/ names the PKI role that sets the rules for the new certificate.",
    example: "",
    response: ""
  },
  "pki/issue/<role>": {
    why: "Asks Vault for a new certificate that matches a PKI role's rules. A web server or deploy job calls this when it needs a certificate, and it gets a new one on every call along with its private key.",
    example: "vault write pki/issue/web-server common_name=app.example.com",
    response: "Key                Value\n---                -----\nca_chain           [-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----]\ncertificate        -----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\nexpiration         1796385600\nissuing_ca         -----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----\nprivate_key        -----BEGIN RSA PRIVATE KEY-----\n...\n-----END RSA PRIVATE KEY-----\nprivate_key_type   rsa\nserial_number      3a:f1:...:9c"
  },
  "aws": {
    why: "Turn on the AWS secrets engine at aws/ so Vault can create temporary AWS keys. An operator runs this once during setup, before any AWS role is defined.",
    example: "vault secrets enable aws",
    response: "Success! Enabled the aws secrets engine at: aws/"
  },
  "aws/roles": {
    why: "Lists the AWS roles on the AWS engine. An operator checks this to see which sets of IAM permissions are available before a deploy job asks for keys.",
    example: "vault list aws/roles",
    response: "Keys\n----\ndeploy"
  },
  "aws/roles/<name>": {
    why: "Defines an AWS role: the IAM policy or policies that temporary keys receive. An operator sets it up once, and the deploy job's credentials come from it later.",
    example: "vault read aws/roles/deploy",
    response: "Key                Value\n---                -----\ncredential_types   [iam_user]\npolicy_arns        [arn:aws:iam::aws:policy/ReadOnlyAccess]\nrole_arns          []\n..."
  },
  "aws/creds": {
    why: "Prefix for the creds call. The part after creds/ names the AWS role that sets which policies the new keys get.",
    example: "",
    response: ""
  },
  "aws/creds/<name>": {
    why: "Creates temporary AWS keys for an AWS role, with a lease. A deploy job calls this at the start of a run, uses the keys, and the keys expire when the lease ends.",
    example: "vault read aws/creds/deploy",
    response: "Key                Value\n---                -----\nlease_id           aws/creds/deploy/Ab3xYz9Qw...\nlease_duration     1h\nlease_renewable    false\naccess_key         AKIA...\nsecret_key         wJalrXUtnFEMI/K7MDENG/bPxRfiCY...\nsecurity_token     <nil>"
  }
};

// find = how to learn valid names; findCmds = commands that list them; links = related paths and how they relate.
const NODE_LINKS = {
  "sys": {
    "find": "The sys/ paths have no names of their own. Run the list commands to see the mounts, auth methods and policies that these paths manage.",
    "findCmds": ["vault secrets list", "vault auth list", "vault policy list"],
    "links": [
      { "path": "sys/policies", "label": "Contains" },
      { "path": "sys/mounts", "label": "Contains" },
      { "path": "sys/leases", "label": "Contains" },
      { "path": "sys/wrapping", "label": "Contains" },
      { "path": "sys/replication", "label": "Contains" }
    ]
  },
  "sys/policies": {
    "find": "Nobody calls this path directly. The policy names live one level down under acl/, so list those instead.",
    "findCmds": ["vault policy list"],
    "links": [
      { "path": "sys/policies/acl", "label": "Contains" },
      { "path": "sys", "label": "Part of" }
    ]
  },
  "sys/policies/acl": {
    "find": "Policy names come from the policies you wrote with vault policy write. The default and root policies always exist.",
    "findCmds": ["vault policy list"],
    "links": [
      { "path": "sys/policies/acl/<name>", "label": "Each name is one policy" },
      { "path": "sys/policies", "label": "Part of" }
    ]
  },
  "sys/policies/acl/<name>": {
    "find": "The name is one policy you wrote, or default or root. List all policy names, then read the rules of one of them.",
    "findCmds": ["vault policy list", "vault policy read default"],
    "links": [
      { "path": "sys/policies/acl", "label": "Names come from" },
      { "path": "auth/token", "label": "Attached to tokens, which carry it" },
      { "path": "auth/approle/role/<name>", "label": "Attached to an AppRole role" }
    ]
  },
  "sys/mounts": {
    "find": "Mount paths are the paths you chose when you enabled each secrets engine. List them to see every path in use.",
    "findCmds": ["vault secrets list"],
    "links": [
      { "path": "secret", "label": "Lists the mount at" },
      { "path": "database", "label": "Lists the mount at" },
      { "path": "sys", "label": "Part of" }
    ]
  },
  "sys/auth": {
    "find": "Auth method paths are the paths you chose when you enabled each method. List them to see which logins exist.",
    "findCmds": ["vault auth list"],
    "links": [
      { "path": "auth/approle", "label": "Lists the method at" },
      { "path": "auth/userpass", "label": "Lists the method at" },
      { "path": "sys", "label": "Part of" }
    ]
  },
  "sys/leases": {
    "find": "Lease IDs come from the response of a dynamic secret read or a token login. List the lease prefixes to find the leases under them.",
    "findCmds": ["vault list sys/leases/lookup/", "vault list sys/leases/lookup/database/creds/"],
    "links": [
      { "path": "database/creds/<name>", "label": "Leases come from" },
      { "path": "auth/token", "label": "Tokens also have leases" },
      { "path": "sys", "label": "Part of" }
    ]
  },
  "sys/wrapping": {
    "find": "This group has no names of its own. Its two actions, unwrap and lookup, take a wrapping token. The sender gets that token from a write that used -wrap-ttl.",
    "findCmds": [],
    "links": [
      { "path": "sys/wrapping/unwrap", "label": "Contains" },
      { "path": "sys/wrapping/lookup", "label": "Contains" },
      { "path": "auth/approle/role/<name>/secret-id", "label": "Wraps the response of" },
      { "path": "sys", "label": "Part of" }
    ]
  },
  "sys/wrapping/unwrap": {
    "find": "There is no list of wrapping tokens. The sender must give you the token that a write with -wrap-ttl returned.",
    "findCmds": [],
    "links": [
      { "path": "sys/wrapping/lookup", "label": "Check the token first with" },
      { "path": "auth/approle/role/<name>/secret-id", "label": "Unwraps a response from" },
      { "path": "sys/wrapping", "label": "Part of" }
    ]
  },
  "sys/wrapping/lookup": {
    "find": "There is no list of wrapping tokens. Use the token you were given. The output shows the path that created the response.",
    "findCmds": [],
    "links": [
      { "path": "sys/wrapping/unwrap", "label": "Next step" },
      { "path": "auth/approle/role/<name>/secret-id", "label": "Creation path can point to" },
      { "path": "sys/wrapping", "label": "Part of" }
    ]
  },
  "sys/replication": {
    "find": "This group has no names of its own. Read the status to see the role of this cluster. Enterprise only.",
    "findCmds": ["vault read sys/replication/status"],
    "links": [
      { "path": "sys/replication/status", "label": "Contains" },
      { "path": "sys/replication/performance", "label": "Contains" },
      { "path": "sys/replication/dr", "label": "Contains" },
      { "path": "sys", "label": "Part of" }
    ]
  },
  "sys/replication/status": {
    "find": "There are no names to find. Read it on any Enterprise cluster. Open source Vault has no replication.",
    "findCmds": ["vault read sys/replication/status"],
    "links": [
      { "path": "sys/replication/performance", "label": "Details for" },
      { "path": "sys/replication/dr", "label": "Details for" },
      { "path": "sys/replication", "label": "Part of" }
    ]
  },
  "sys/replication/performance": {
    "find": "There are no names to find. Read the status, then pick primary or secondary by the role of the cluster.",
    "findCmds": ["vault read sys/replication/performance/status"],
    "links": [
      { "path": "sys/replication/performance/primary", "label": "Contains" },
      { "path": "sys/replication/performance/secondary", "label": "Contains" },
      { "path": "sys/replication", "label": "Part of" }
    ]
  },
  "sys/replication/performance/primary": {
    "find": "Secondary IDs are names you choose when you create a secondary token. Read the status to see the secondaries that joined.",
    "findCmds": ["vault read sys/replication/performance/status"],
    "links": [
      { "path": "sys/replication/performance/secondary", "label": "Its token is used on" },
      { "path": "sys/replication/status", "label": "Check with" },
      { "path": "sys/replication/performance", "label": "Part of" }
    ]
  },
  "sys/replication/performance/secondary": {
    "find": "The token comes from secondary-token on the primary. It is a wrapping token that expires, so enable soon after you get it.",
    "findCmds": ["vault read sys/replication/performance/status"],
    "links": [
      { "path": "sys/replication/performance/primary", "label": "Token comes from" },
      { "path": "sys/replication/performance", "label": "Part of" }
    ]
  },
  "sys/replication/dr": {
    "find": "There are no names to find. Read the status, then pick primary or secondary by the role of the cluster.",
    "findCmds": ["vault read sys/replication/dr/status"],
    "links": [
      { "path": "sys/replication/dr/primary", "label": "Contains" },
      { "path": "sys/replication/dr/secondary", "label": "Contains" },
      { "path": "sys/replication", "label": "Part of" }
    ]
  },
  "sys/replication/dr/primary": {
    "find": "Secondary IDs are names you choose when you create a secondary token. Read the status to see the secondaries that joined.",
    "findCmds": ["vault read sys/replication/dr/status"],
    "links": [
      { "path": "sys/replication/dr/secondary", "label": "Its token is used on" },
      { "path": "sys/replication/status", "label": "Check with" },
      { "path": "sys/replication/dr", "label": "Part of" }
    ]
  },
  "sys/replication/dr/secondary": {
    "find": "The enable token comes from secondary-token on the primary. The DR operation token for promote is made in advance on the primary.",
    "findCmds": ["vault read sys/replication/dr/status"],
    "links": [
      { "path": "sys/replication/dr/primary", "label": "Token comes from" },
      { "path": "sys/replication/dr", "label": "Part of" }
    ]
  },
  "identity": {
    "find": "The identity paths have no names of their own. Their children hold the entities and their login links, so list those.",
    "findCmds": ["vault list identity/entity/id", "vault list identity/entity/name", "vault list identity/entity-alias/id"],
    "links": [
      { "path": "identity/entity", "label": "Contains" },
      { "path": "identity/entity-alias", "label": "Contains" }
    ]
  },
  "identity/entity": {
    "find": "Entity names come from the name you gave when you created the entity, or from a login. List the names and IDs that exist.",
    "findCmds": ["vault list identity/entity/name", "vault list identity/entity/id"],
    "links": [
      { "path": "identity/entity-alias", "label": "Linked to logins by" },
      { "path": "auth/userpass/users/<name>", "label": "Linked to logins by an alias from" },
      { "path": "identity", "label": "Part of" }
    ]
  },
  "identity/entity-alias": {
    "find": "The alias name must match the login name in its auth method. The mount accessor is the ID of that method, and you can list the accessors with the auth list command.",
    "findCmds": ["vault auth list -detailed", "vault list identity/entity-alias/id"],
    "links": [
      { "path": "identity/entity", "label": "Points to the entity" },
      { "path": "auth/userpass/users/<name>", "label": "Login name comes from" },
      { "path": "identity", "label": "Part of" }
    ]
  },
  "cubbyhole": {
    "find": "Only your own token can see its cubbyhole. List it to see the entries your token wrote.",
    "findCmds": ["vault list cubbyhole/"],
    "links": [
      { "path": "cubbyhole/<name>", "label": "Contains" },
      { "path": "sys/wrapping", "label": "Holds wrapped responses for" }
    ]
  },
  "cubbyhole/<name>": {
    "find": "You choose the name when you write the entry. List your cubbyhole to see the names that exist.",
    "findCmds": ["vault list cubbyhole/"],
    "links": [
      { "path": "cubbyhole", "label": "Names come from" },
      { "path": "auth/token", "label": "Lives only as long as the token" }
    ]
  },
  "auth": {
    "find": "Each path under auth/ is one login method that is turned on in this Vault. The list command shows which methods are enabled and their paths.",
    "findCmds": ["vault auth list"],
    "links": [
      { "path": "sys/auth", "label": "Listed by" },
      { "path": "auth/approle", "label": "Login method for apps" },
      { "path": "auth/userpass", "label": "Login method for people" },
      { "path": "auth/token", "label": "Token operations" }
    ]
  },
  "auth/approle": {
    "find": "AppRole has no list of its own. Check that it is enabled with the auth list command, then list its AppRole roles under auth/approle/role.",
    "findCmds": ["vault auth list"],
    "links": [
      { "path": "sys/auth", "label": "Listed by" },
      { "path": "auth", "label": "Part of" },
      { "path": "auth/approle/role", "label": "Roles under" },
      { "path": "auth/approle/login", "label": "Logs in with" }
    ]
  },
  "auth/approle/role": {
    "find": "The AppRole role names are the roles that someone created with a write command. This list shows every name that exists.",
    "findCmds": ["vault list auth/approle/role"],
    "links": [
      { "path": "auth/approle/role/<name>", "label": "Names come from" },
      { "path": "auth/approle", "label": "Part of" }
    ]
  },
  "auth/approle/role/<name>": {
    "find": "The name is an AppRole role that exists in this Vault. List the roles first, then read the one you need.",
    "findCmds": ["vault list auth/approle/role"],
    "links": [
      { "path": "auth/approle/role", "label": "Names come from" },
      { "path": "sys/policies/acl/<name>", "label": "Attaches policy" },
      { "path": "auth/approle/role/<name>/role-id", "label": "Gives role-id" },
      { "path": "auth/approle/role/<name>/secret-id", "label": "Gives secret ID" }
    ]
  },
  "auth/approle/role/<name>/role-id": {
    "find": "The AppRole role ID is not a list. Find the AppRole role name with the list command, then read the AppRole role ID for that name.",
    "findCmds": ["vault list auth/approle/role"],
    "links": [
      { "path": "auth/approle/role/<name>", "label": "Read from" },
      { "path": "auth/approle/login", "label": "Sent to" },
      { "path": "auth/approle/role/<name>/secret-id", "label": "Paired with" }
    ]
  },
  "auth/approle/role/<name>/secret-id": {
    "find": "Secret IDs are not a fixed list; each write makes a new one for the AppRole role. Find the AppRole role name with the list command, then create or check its secret IDs.",
    "findCmds": ["vault list auth/approle/role"],
    "links": [
      { "path": "auth/approle/role/<name>", "label": "Created for" },
      { "path": "auth/approle/login", "label": "Sent to" },
      { "path": "auth/approle/role/<name>/role-id", "label": "Paired with" }
    ]
  },
  "auth/approle/login": {
    "find": "There is no list here. The inputs are an AppRole role ID and secret ID that you already have. Find the AppRole role name with the list command to get the matching AppRole role ID.",
    "findCmds": ["vault list auth/approle/role"],
    "links": [
      { "path": "auth/approle/role/<name>/role-id", "label": "Needs role-id from" },
      { "path": "auth/approle/role/<name>/secret-id", "label": "Needs secret ID from" },
      { "path": "auth/token", "label": "Returns token you manage with" },
      { "path": "identity/entity", "label": "Creates record in" }
    ]
  },
  "auth/userpass": {
    "find": "Userpass has no list of its own. Check that it is enabled with the auth list command, then list its users under users/.",
    "findCmds": ["vault auth list", "vault list auth/userpass/users"],
    "links": [
      { "path": "sys/auth", "label": "Listed by" },
      { "path": "auth", "label": "Part of" },
      { "path": "auth/userpass/users", "label": "Users under" },
      { "path": "auth/userpass/login", "label": "Logs in with" }
    ]
  },
  "auth/userpass/users": {
    "find": "The usernames are the users that someone created with a write command. This list shows every username that exists.",
    "findCmds": ["vault list auth/userpass/users"],
    "links": [
      { "path": "auth/userpass/users/<name>", "label": "Names come from" },
      { "path": "auth/userpass", "label": "Part of" }
    ]
  },
  "auth/userpass/users/<name>": {
    "find": "The name is a userpass user that exists in this Vault. List the users first, then read or update the one you need.",
    "findCmds": ["vault list auth/userpass/users"],
    "links": [
      { "path": "auth/userpass/users", "label": "Names come from" },
      { "path": "auth/userpass/login", "label": "Logs in with" },
      { "path": "sys/policies/acl/<name>", "label": "Attaches policy" },
      { "path": "identity/entity-alias", "label": "Linked to entity by" }
    ]
  },
  "auth/userpass/login": {
    "find": "There is no list here. The username goes after login/ and must be a user that exists. Find the usernames with the list command.",
    "findCmds": ["vault list auth/userpass/users"],
    "links": [
      { "path": "auth/userpass/users/<name>", "label": "Username from" },
      { "path": "auth/token", "label": "Returns token you manage with" },
      { "path": "identity/entity", "label": "Creates record in" }
    ]
  },
  "auth/token": {
    "find": "Tokens have no list here. The token you hold is the one to look up, and you get others from a login or a create call.",
    "findCmds": ["vault token lookup"],
    "links": [
      { "path": "auth/approle/login", "label": "Issued by" },
      { "path": "auth/userpass/login", "label": "Issued by" },
      { "path": "sys/leases", "label": "Renewed or revoked with" },
      { "path": "auth", "label": "Part of" }
    ]
  },
  "secret": {
    "find": "This is the KV version 2 engine, so it has no list of its own. Run the list command to see the secret names you can use after secret/.",
    "findCmds": ["vault kv list secret/"],
    "links": [
      { "path": "secret/data/<name>", "label": "Names you can read with" },
      { "path": "secret/metadata/<name>", "label": "Version settings for each name" },
      { "path": "sys/policies/acl/<name>", "label": "Policies grant access with" }
    ]
  },
  "secret/data": {
    "find": "The names are the paths after secret/. The CLI adds data/ for you, so the same names from the list command work here.",
    "findCmds": ["vault kv list secret/"],
    "links": [
      { "path": "secret/data/<name>", "label": "Holds the values of" },
      { "path": "sys/policies/acl/<name>", "label": "Policies must allow this path" }
    ]
  },
  "secret/data/<name>": {
    "find": "Run the list command to see the top-level names. A nested name such as app/db shows as app/ there, so list app/ to see the rest.",
    "findCmds": ["vault kv list secret/", "vault kv list secret/app"],
    "links": [
      { "path": "secret/metadata/<name>", "label": "Versions and settings kept in" },
      { "path": "secret/data", "label": "Lives under" },
      { "path": "sys/policies/acl/<name>", "label": "Access granted by" }
    ]
  },
  "secret/metadata": {
    "find": "Metadata has the same names as the values. Run the list command to see them, then read one with vault kv metadata get.",
    "findCmds": ["vault kv list secret/"],
    "links": [
      { "path": "secret/metadata/<name>", "label": "One secret's version info" },
      { "path": "secret/data/<name>", "label": "Same names as" }
    ]
  },
  "secret/metadata/<name>": {
    "find": "Use a name from the list command, which is the same name you give vault kv metadata get. The versions shown here are what vault kv delete, vault kv undelete and vault kv destroy act on.",
    "findCmds": ["vault kv list secret/", "vault kv metadata get secret/app"],
    "links": [
      { "path": "secret/data/<name>", "label": "Versions belong to" },
      { "path": "sys/policies/acl/<name>", "label": "Policies grant access with" }
    ]
  },
  "database": {
    "find": "Run the secrets list command to check that database/ is mounted. Then list the connections and database roles under it to see what exists.",
    "findCmds": ["vault secrets list", "vault list database/config", "vault list database/roles"],
    "links": [
      { "path": "database/config", "label": "Connections are listed under" },
      { "path": "database/roles", "label": "Database roles are listed under" },
      { "path": "database/static-roles", "label": "Static roles are listed under" }
    ]
  },
  "database/config": {
    "find": "Run the list command to see the connection names that already exist.",
    "findCmds": ["vault list database/config"],
    "links": [
      { "path": "database/roles/<name>", "label": "Used by database roles" },
      { "path": "database/static-roles/<name>", "label": "Used by static roles" },
      { "path": "database/rotate-root/<name>", "label": "Rotate the root password with" },
      { "path": "database/reset/<name>", "label": "Reset the connection with" }
    ]
  },
  "database/config/<name>": {
    "find": "The name is a connection that already exists, so take it from the list command. Roles, static roles, rotate-root and reset all use this same name.",
    "findCmds": ["vault list database/config"],
    "links": [
      { "path": "database/roles/<name>", "label": "Used by database roles" },
      { "path": "database/static-roles/<name>", "label": "Used by static roles" },
      { "path": "database/rotate-root/<name>", "label": "Rotate the root password with" },
      { "path": "database/reset/<name>", "label": "Reset the connection with" }
    ]
  },
  "database/roles": {
    "find": "Run the list command to see which database roles exist. Their names are what you use after database/creds/.",
    "findCmds": ["vault list database/roles"],
    "links": [
      { "path": "database/roles/<name>", "label": "One role's SQL and TTLs" },
      { "path": "database/creds/<name>", "label": "Read logins with" }
    ]
  },
  "database/roles/<name>": {
    "find": "The name comes from the list command. Reading one database role shows the connection it uses (db_name) and the SQL it runs.",
    "findCmds": ["vault list database/roles"],
    "links": [
      { "path": "database/config/<name>", "label": "Connects through" },
      { "path": "database/creds/<name>", "label": "Read logins with" }
    ]
  },
  "database/creds": {
    "find": "This group holds no names of its own. The names you read here are database roles, so list those first.",
    "findCmds": ["vault list database/roles"],
    "links": [
      { "path": "database/creds/<name>", "label": "Reads logins for" },
      { "path": "database/roles", "label": "Names come from" }
    ]
  },
  "database/creds/<name>": {
    "find": "The name is a database role from the list command. Each read makes a new database login with a lease, and you can list those leases later.",
    "findCmds": ["vault list database/roles", "vault list sys/leases/lookup/database/creds/app"],
    "links": [
      { "path": "database/roles/<name>", "label": "Names come from" },
      { "path": "sys/leases", "label": "Renew or revoke the lease with" }
    ]
  },
  "database/rotate-root": {
    "find": "Add a connection name from the list command after this path. There is nothing to list here.",
    "findCmds": ["vault list database/config"],
    "links": [
      { "path": "database/rotate-root/<name>", "label": "Runs for one connection" },
      { "path": "database/config", "label": "Connection names come from" }
    ]
  },
  "database/rotate-root/<name>": {
    "find": "The name is a connection from the list command. Use it only for a root password Vault may change, because the old password stops working.",
    "findCmds": ["vault list database/config"],
    "links": [
      { "path": "database/config/<name>", "label": "Connection named in" },
      { "path": "database/reset/<name>", "label": "Reconnects only, without a password change" }
    ]
  },
  "database/static-roles": {
    "find": "Run the list command to see the static role names that exist.",
    "findCmds": ["vault list database/static-roles"],
    "links": [
      { "path": "database/static-roles/<name>", "label": "One static role's user and schedule" },
      { "path": "database/static-creds/<name>", "label": "Read the current password with" }
    ]
  },
  "database/static-roles/<name>": {
    "find": "The name comes from the list command. Each static role names an existing database user, so that user must already exist in the database.",
    "findCmds": ["vault list database/static-roles"],
    "links": [
      { "path": "database/config/<name>", "label": "Connects through" },
      { "path": "database/static-creds/<name>", "label": "Read the password with" },
      { "path": "database/rotate-role/<name>", "label": "Force a new password with" }
    ]
  },
  "database/static-creds": {
    "find": "This group holds no names of its own. The names are static roles, so list those first.",
    "findCmds": ["vault list database/static-roles"],
    "links": [
      { "path": "database/static-creds/<name>", "label": "Reads the password for" },
      { "path": "database/static-roles", "label": "Names come from" }
    ]
  },
  "database/static-creds/<name>": {
    "find": "The name is a static role from the list command. Reading it gives the current password, which changes at each rotation.",
    "findCmds": ["vault list database/static-roles"],
    "links": [
      { "path": "database/static-roles/<name>", "label": "Names come from" },
      { "path": "database/rotate-role/<name>", "label": "Changes the password with" }
    ]
  },
  "database/rotate-role": {
    "find": "Add a static role name from the list command after this path.",
    "findCmds": ["vault list database/static-roles"],
    "links": [
      { "path": "database/rotate-role/<name>", "label": "Runs for one static role" },
      { "path": "database/static-roles", "label": "Static role names come from" }
    ]
  },
  "database/rotate-role/<name>": {
    "find": "The name is a static role from the list command. Run it after a suspected leak, then read the new password from its static-creds path.",
    "findCmds": ["vault list database/static-roles"],
    "links": [
      { "path": "database/static-roles/<name>", "label": "Static role named in" },
      { "path": "database/static-creds/<name>", "label": "Read the new password with" }
    ]
  },
  "database/reset": {
    "find": "Add a connection name from the list command after this path.",
    "findCmds": ["vault list database/config"],
    "links": [
      { "path": "database/reset/<name>", "label": "Runs for one connection" },
      { "path": "database/config", "label": "Connection names come from" }
    ]
  },
  "database/reset/<name>": {
    "find": "The name is a connection from the list command. Use it when Vault holds a dead connection, not to change a password.",
    "findCmds": ["vault list database/config"],
    "links": [
      { "path": "database/config/<name>", "label": "Connection named in" },
      { "path": "database/rotate-root/<name>", "label": "Changes the root password with" }
    ]
  },
  "pki": {
    "find": "PKI is the secrets engine mounted at pki/. Check that it is mounted, then look at the names under pki/roles and pki/issue.",
    "findCmds": ["vault secrets list"],
    "links": [
      { "path": "sys/mounts", "label": "Mounted with" },
      { "path": "pki/roles", "label": "Set up first with" },
      { "path": "pki/issue", "label": "Issue with" }
    ]
  },
  "pki/roles": {
    "find": "Each name is a PKI role you created with vault write pki/roles/<name>. List the names that exist here.",
    "findCmds": ["vault list pki/roles"],
    "links": [
      { "path": "pki/roles/<name>", "label": "Each name is one PKI role" },
      { "path": "pki/issue/<role>", "label": "Used by" }
    ]
  },
  "pki/roles/<name>": {
    "find": "The name is one you created under pki/roles. List the existing PKI roles to see which names you can use.",
    "findCmds": ["vault list pki/roles"],
    "links": [
      { "path": "pki/issue/<role>", "label": "Used by" },
      { "path": "pki/roles", "label": "Listed under" }
    ]
  },
  "pki/issue": {
    "find": "Issue is an action, not a list. It needs a PKI role name from pki/roles and a certificate authority (CA) that already exists; list the CA issuers to confirm one exists.",
    "findCmds": ["vault list pki/roles", "vault list pki/issuers"],
    "links": [
      { "path": "pki/roles/<name>", "label": "Names come from" },
      { "path": "pki/roles", "label": "Set up first with" }
    ]
  },
  "pki/issue/<role>": {
    "find": "The role is a PKI role name that already exists under pki/roles. List those names, and check that the PKI role allows the common_name you request.",
    "findCmds": ["vault list pki/roles"],
    "links": [
      { "path": "pki/roles/<name>", "label": "Names come from" },
      { "path": "pki/issue", "label": "Part of" }
    ]
  },
  "aws": {
    "find": "AWS is the secrets engine mounted at aws/. Check that it is mounted, then look at the names under aws/roles.",
    "findCmds": ["vault secrets list"],
    "links": [
      { "path": "sys/mounts", "label": "Mounted with" },
      { "path": "aws/roles", "label": "Set up first with" },
      { "path": "aws/creds", "label": "Read keys from" }
    ]
  },
  "aws/roles": {
    "find": "Each name is an AWS role you created with vault write aws/roles/<name>. List the names that exist here.",
    "findCmds": ["vault list aws/roles"],
    "links": [
      { "path": "aws/roles/<name>", "label": "Each name is one AWS role" },
      { "path": "aws/creds/<name>", "label": "Used by" }
    ]
  },
  "aws/roles/<name>": {
    "find": "The name is one you created under aws/roles. List the existing AWS roles to see which names you can use.",
    "findCmds": ["vault list aws/roles"],
    "links": [
      { "path": "aws/creds/<name>", "label": "Used by" },
      { "path": "aws/roles", "label": "Listed under" }
    ]
  },
  "aws/creds": {
    "find": "Each read needs an AWS role name from aws/roles. List those names, then read temporary keys for one of them.",
    "findCmds": ["vault list aws/roles"],
    "links": [
      { "path": "aws/roles/<name>", "label": "Names come from" },
      { "path": "sys/leases", "label": "Revoke or renew with" }
    ]
  },
  "aws/creds/<name>": {
    "find": "The name is an existing AWS role. List the AWS roles to see which names you can read keys for. Each read returns temporary keys with a lease.",
    "findCmds": ["vault list aws/roles"],
    "links": [
      { "path": "aws/roles/<name>", "label": "Names come from" },
      { "path": "sys/leases", "label": "Revoke or renew with" }
    ]
  }
};

const detail = document.getElementById("detail");
const nodeButtons = [];
const nodeByPath = new Map();
const linkTrail = [];
let currentNode = null;

function assignPaths(nodes, parentPath, parentEnt, parentOss) {
  for (const node of nodes) {
    node.path = parentPath ? `${parentPath}/${node.seg}` : node.seg;
    node.ent = node.ent || parentEnt;
    node.oss = node.oss || parentOss;
    if (node.kids) assignPaths(node.kids, node.path, node.ent, node.oss);
  }
}

// Enterprise-only nodes get a blue box and a tag. Children inherit both from their parent.
// An ent note wins over an inherited oss note, so Enterprise subtrees stay blue.
function entBox(text) {
  return el("div", { class: "callout ent" }, el("strong", null, "Enterprise:"), " ", text);
}

function ossBox(text) {
  return el("div", { class: "callout oss" }, el("strong", null, "Open source:"), " ", text);
}

function renderTree(nodes) {
  const ul = el("ul", { role: "group" });
  for (const node of nodes) {
    const base = node.kids ? `${node.seg}/` : node.seg;
    const label = node.ent ? `${base} (Enterprise)` : base;
    const button = el("button", { type: "button", class: "node", "aria-pressed": "false" }, label);
    button.addEventListener("click", () => {
      linkTrail.length = 0;
      showNode(node, button);
    });
    node.button = button;
    nodeButtons.push(button);
    const li = el("li", null, button);
    if (node.kids) li.append(renderTree(node.kids));
    ul.append(li);
  }
  return ul;
}

function showNode(node, button) {
  for (const b of nodeButtons) b.setAttribute("aria-pressed", String(b === button));
  currentNode = node;

  const cmds = node.cli && node.cli.length
    ? el("ul", { class: "cmd-list" }, ...node.cli.map((c) => el("li", null, codeBlock(c))))
    : el("p", { class: "muted" }, "No direct CLI. This is a grouping; pick a child.");

  const sample = NODE_EXAMPLES[node.path];
  const sampleParts = [];
  if (sample) {
    sampleParts.push(el("h3", null, "Why / when"), el("p", null, sample.why));
    if (sample.example) sampleParts.push(el("h3", null, "Example"), codeBlock(sample.example));
    if (sample.response) {
      sampleParts.push(
        el("h3", null, "Output"),
        codeBlock(sample.response),
        el("p", { class: "muted" }, "Output is abridged; yours will have different ids, tokens and times.")
      );
    }
  }

  const links = NODE_LINKS[node.path];
  const linkParts = links
    ? [
      el("h3", null, "How to find valid names"),
      el("p", null, links.find),
      ...links.findCmds.map(codeBlock),
      el("h3", null, "Related"),
      el("ul", { class: "related-list" }, ...links.links.map(relatedItem))
    ]
    : [];

  const back = linkTrail.length
    ? el("button", { type: "button", class: "btn back-btn" }, "Back")
    : null;
  if (back) back.addEventListener("click", goBack);

  detail.replaceChildren(
    ...(back ? [back] : []),
    el("h2", { tabindex: "-1" }, el("code", null, node.path + (node.kids ? "/" : ""))),
    node.ent ? entBox(node.ent) : node.oss ? ossBox(node.oss) : null,
    el("p", null, node.what),
    ...sampleParts.slice(0, 2),
    el("h3", null, "Commands"),
    cmds,
    el("h3", null, "API path"),
    el("p", null, el("code", null, node.api || "(none)")),
    el("p", { class: "muted" }, "The CLI and the API call the same path. Only the method and the path matter."),
    ...sampleParts.slice(2),
    ...linkParts
  );
}

function relatedItem(link) {
  const target = nodeByPath.get(link.path);
  const button = el("button", { type: "button", class: "text-link" }, `${link.label}: ${link.path}`);
  button.addEventListener("click", () => {
    linkTrail.push(currentNode.path);
    openNode(target);
  });
  return el("li", null, button);
}

function goBack() {
  openNode(nodeByPath.get(linkTrail.pop()));
}

// Moves focus to the new heading so keyboard and screen-reader users land on the new content.
function openNode(target) {
  showNode(target, target.button);
  target.button.scrollIntoView({ block: "nearest" });
  detail.querySelector("h2").focus();
}

function splitPath(raw) {
  const result = splitSegments(raw);
  if (result) {
    // Every segment but the last ends in "/", so the segments join back into the typed path.
    result.parts = result.parts.map((part, i) =>
      i < result.parts.length - 1 ? { ...part, text: part.text.replace(/\/?$/, "/") } : part
    );
  }
  return result;
}

function splitSegments(raw) {
  const segs = raw.trim().replace(/^v1\//, "").split("/").filter(Boolean);
  if (segs.length === 0) return null;

  const ENGINE_WORDS = new Set([
    "data", "metadata", "delete", "undelete", "destroy", "config", "roles", "role", "creds", "issue",
    "certs", "users", "login", "role-id", "secret-id", "acl", "policies", "mounts", "leases", "entity",
    "entity-alias", "lookup", "revoke", "token", "create", "sign", "rotate-root", "static-roles",
    "static-creds", "rotate-role", "reset"
  ]);

  if (segs[0] === "sys" || segs[0] === "identity") {
    const isSys = segs[0] === "sys";
    return {
      parts: [
        { kind: "mount", text: `${segs[0]}/` },
        segs[1] ? { kind: "api", text: segs[1] } : null,
        segs.length > 2 ? { kind: "name", text: segs.slice(2).join("/") } : null
      ].filter(Boolean),
      notes: [
        isSys
          ? "sys/ is Vault's admin API (policies, mounts, auth, leases), not a secrets engine."
          : "identity/ is built in, like sys/. It holds entities and aliases.",
        segs[1] ? `"${segs[1]}" is the part of the admin API being called.` : "No API part after the mount."
      ]
    };
  }

  if (segs[0] === "auth") {
    const method = segs[1] ? `auth/${segs[1]}/` : "auth/";
    return {
      parts: [
        { kind: "mount", text: method },
        segs[2] ? { kind: "api", text: segs[2] } : null,
        segs.length > 3 ? { kind: "name", text: segs.slice(3).join("/") } : null
      ].filter(Boolean),
      notes: [
        `auth/ marks an auth method. "${segs[1] || "?"}" is the method, so the path is a login identity or its config.`,
        segs[2] ? `"${segs[2]}" is the part of the method's API. The rest is the name (user, role, etc.).` : "No API part after the method name."
      ]
    };
  }

  const mount = segs[0];
  const KV_V2_API = new Set(["data", "metadata", "delete", "undelete", "destroy"]);
  if (mount === "secret" && segs.length > 1 && !KV_V2_API.has(segs[1])) {
    return {
      parts: [
        { kind: "mount", text: "secret/" },
        { kind: "api", text: "data" },
        { kind: "name", text: segs.slice(1).join("/") }
      ],
      notes: [
        "secret/ is KV v2. Commands like vault kv get secret/app call secret/data/app for you.",
        "Vault inserts the data/ part. You did not type it, so it is not in your input. Policies must include it.",
        "Guess: the rest is the secret's name. Check with vault kv metadata get for the metadata path."
      ]
    };
  }

  if (ENGINE_WORDS.has(segs[1])) {
    return {
      parts: [
        { kind: "mount", text: `${mount}/` },
        { kind: "api", text: segs[1] },
        segs.length > 2 ? { kind: "name", text: segs.slice(2).join("/") } : null
      ].filter(Boolean),
      notes: [
        `"${mount}" is the mount, so the engine is the one at ${mount}/.`,
        `"${segs[1]}" is a known engine word: it is what the engine exposes.`,
        segs.length > 2 ? "The rest is the name you chose." : "There is no name after the engine word."
      ]
    };
  }

  return {
    parts: [
      { kind: "mount", text: `${mount}/` },
      segs.length > 1 ? { kind: "name", text: segs.slice(1).join("/") } : null
    ].filter(Boolean),
    notes: [
      `Guess: "${mount}" is the mount.`,
      segs.length > 1
        ? `No engine word after the mount, so the rest is treated as the name. The engine may need its own docs.`
        : "Only a mount is given."
    ]
  };
}

const splitInput = document.getElementById("splitter");
const splitCode = document.getElementById("split-code");
const splitNotes = document.getElementById("split-notes");

function renderSplit() {
  const result = splitPath(splitInput.value);
  if (!result) {
    splitCode.textContent = "(type a path)";
    splitNotes.replaceChildren();
    return;
  }
  splitCode.replaceChildren(
    ...result.parts.map((part) => el("span", { class: `seg-${part.kind}` }, part.text))
  );
  splitNotes.replaceChildren(...result.notes.map((n) => el("li", null, n)));
}

splitInput.addEventListener("input", renderSplit);

/* ---------- View 2: mount map (data-driven) ---------- */

const MOUNT_MAP = [
  {
    title: "sys/ (admin API)",
    items: [
      ["sys/policies/acl/<name>", "Policies"],
      ["sys/mounts", "Enabled secrets engines"],
      ["sys/auth", "Enabled auth methods"],
      ["sys/leases", "Lease lookup, renew, revoke"],
      ["sys/replication", "Cluster replication (Enterprise)"],
      ["identity/entity", "Entities (built in)"],
      ["identity/entity-alias", "Aliases (built in)"]
    ],
    note: "Built into Vault. You never mount it."
  },
  {
    title: "auth/<method>/ (identities)",
    items: [
      ["auth/approle/", "Apps and machines: role_id + secret_id"],
      ["auth/userpass/", "People: username + password"],
      ["auth/kubernetes/", "Pods: service account token (if enabled)"],
      ["auth/token/", "Create, look up, revoke tokens"]
    ],
    note: "Each mount is one login method. Login returns a token."
  },
  {
    title: "Secrets engines (everything else)",
    items: [
      ["secret/", "KV v2: static secrets"],
      ["database/", "Dynamic database users"],
      ["pki/", "X.509 certificates"],
      ["aws/", "Temporary AWS keys"],
      ["cubbyhole/", "Per-token private storage (always on)"]
    ],
    note: "Mounted by you with vault secrets enable, except cubbyhole/, which Vault always mounts."
  }
];

const ROLE_ROWS = [
  ["auth/approle/role/<name>", "AppRole", "How an app logs in: which policies its token gets.", "The app, with role_id and secret_id."],
  ["database/roles/<name>", "Database", "The SQL that creates a database user, and its TTL.", "Callers who read database/creds/<name>."],
  ["aws/roles/<name>", "AWS", "The IAM policy behind temporary AWS keys.", "Callers who read aws/creds/<name>."],
  ["auth/kubernetes/role/<name>", "Kubernetes", "Which service accounts and namespaces may log in, and with which policies.", "Pods that log in with their service account token."],
  ["pki/roles/<name>", "PKI", "Limits on certificates: allowed domains, max TTL.", "Callers who issue via pki/issue/<name>."]
];

const columns = document.getElementById("columns");
columns.replaceChildren(
  ...MOUNT_MAP.map((col) =>
    el("div", { class: "card" },
      el("h3", null, col.title),
      el("ul", null, ...col.items.map(([path, desc]) =>
        el("li", null, el("code", null, path), ` ${desc}`)
      )),
      el("p", { class: "muted" }, col.note)
    )
  )
);

document.getElementById("roles").replaceChildren(
  ...ROLE_ROWS.map(([path, mount, meaning, who]) =>
    el("tr", null,
      el("td", null, el("code", null, path)),
      el("td", null, mount),
      el("td", null, meaning),
      el("td", null, who))
  )
);

/* ---------- View 3: identity-to-access flow (data-driven) ---------- */

// The app-read policy, as in the Concepts tab (View 5).
const APP_READ_HCL = `path "secret/data/app" {
  capabilities = ["read"]
}
path "secret/data/app/*" {
  capabilities = ["read"]
}
path "secret/metadata/" {
  capabilities = ["list"]
}
path "secret/metadata/app" {
  capabilities = ["read", "list"]
}
path "secret/metadata/app/*" {
  capabilities = ["read", "list"]
}`;

const FLOW = [
  {
    name: "Caller",
    what: "An app, person or script. It holds the credentials for one login identity, such as a role ID and a secret ID. It has no token yet.",
    example: "export VAULT_ADDR='http://127.0.0.1:8200'\n# No token yet. The caller can only reach the login path.",
    note: "Before login, the caller has no policies, so most paths are denied.",
    policy: { dim: true, note: "No policy applies yet: Vault does not know who you are until login finishes." }
  },
  {
    name: "Auth method (login)",
    what: "The auth method checks the credentials and, if they are valid, issues a token. It is mounted under auth/<method>/.",
    example: "vault write auth/approle/login role_id=<role-id> secret_id=<secret-id>\n\n# Output includes:\n# token        hvs.CAESI...\n# token_policies  [default app-read]",
    note: "Login is a write to an auth path. The response carries the token.",
    policy: { dim: true, note: "No policy applies yet: no token exists until the login succeeds." }
  },
  {
    name: "Alias",
    figure: "entity",
    what: "An alias links one login identity in one auth method to an entity. AppRole creates an alias for the role ID. Userpass uses the username.",
    example: "vault auth list -detailed        # find the userpass accessor\nvault write identity/entity-alias name=alice \\\n  canonical_id=<entity_id> mount_accessor=<userpass_accessor>",
    note: "Two aliases can point to one entity, so one person can log in with two methods.",
    policy: { dim: true, note: "No policy applies yet: an alias only links a login identity to an entity." }
  },
  {
    name: "Entity",
    figure: "entity",
    what: "The single record for one person or machine. All of its aliases point to it. Entities can carry policies, which are copied into the token at login.",
    example: "vault read identity/entity/name/alice",
    note: "Entities live under identity/. You manage them there, not under auth/.",
    policy: { dim: true, note: "No policy applies yet: entity policies are copied into a token only when the login issues it." }
  },
  {
    name: "Token",
    what: "The credential the caller sends on every request, in the X-Vault-Token header or the VAULT_TOKEN variable. It carries policies and a lease.",
    example: "vault token lookup\n# Shows policies, ttl and expire_time for this token.",
    note: "Tokens have leases. When the lease ends, the token stops working.",
    policy: {
      parts: [
        "The token carries policies. Check them with vault token lookup. This token has default and app-read:",
        { code: 'vault token lookup\n# policies: ["default", "app-read"]' },
        "The app-read policy is the same file as in the Concepts tab. Its exact-path rule covers secret/data/app. Its /* rule covers only the children of that path, so both rules are needed:",
        { code: APP_READ_HCL }
      ]
    }
  },
  {
    name: "Policies",
    figure: "policy",
    what: "Named rules that list paths and capabilities. They are attached to the token, not to a secret. The example is on the policy panel below.",
    example: "vault policy write app-read app.hcl\nvault write auth/approle/role/web token_policies=app-read",
    note: "If you change a policy, tokens that already have it see the change on their next request.",
    policy: {
      parts: [
        "Vault matches each request path against the rules of every policy on the token. This is the same app-read policy as in the Concepts tab:",
        { code: APP_READ_HCL },
        "Policies attach to tokens, never to secrets. The token's policies are checked on every call."
      ]
    }
  },
  {
    name: "Allowed paths",
    figure: "policy",
    what: "Vault compares the request path with the token's rules. A rule that matches the path and capability allows the request. Anything else is denied, and Vault returns `permission denied`.",
    example: "vault token capabilities secret/data/app/config\n# read",
    note: "secret/app/* would not match a KV v2 read. Requests go to secret/data/app/config, so the rule needs data/.",
    policy: {
      parts: [
        "Vault matches the request path, not the path you typed. KV v2 reads add data/ to the path.",
        { code: '# Allowed\nvault kv get secret/app/db\n# sent as GET secret/data/app/db\n# matches secret/data/app/* -> allowed\n\n# Denied\nvault kv get secret/other\n# sent as GET secret/data/other\n# matches no rule -> denied, Vault returns "permission denied"' },
        "A rule written as secret/app/* would not match, because the request path always contains data/. No matching rule means denied."
      ]
    }
  },
  {
    name: "Secret / engine",
    what: "Once the policy check passes, the engine handles the request. It returns a static value, or creates a dynamic secret with a lease.",
    example: "vault kv get secret/app/config\n# Sent to secret/data/app/config, which the policy allows.",
    note: "The engine only runs after the policy check passes.",
    policy: {
      parts: [
        "The policy check passed, so the engine handles the request and returns the value:",
        { code: "vault kv get secret/app/db\n# ====== Data ======\n# Key         Value\n# password    s3cret" },
        "Policies are never attached to secrets. The token's policies decided access; the secret has no rules of its own."
      ]
    }
  }
];

const flowList = document.getElementById("flow");
const flowDetail = document.getElementById("flow-detail");
const flowButtons = [];
const flowPolicy = document.getElementById("flow-policy");
const flowPolicyCard = document.getElementById("flow-policy-card");
// Steps with a `figure` show that diagram; the others hide it.
const flowFigures = {
  entity: document.getElementById("flow-fig-entity"),
  policy: document.getElementById("flow-fig-policy")
};

// A policy is either { dim, note } before tokens exist, or { parts } where a string is a paragraph and { code } is a code block.
function renderFlowPolicy(policy) {
  flowPolicyCard.classList.toggle("is-dimmed", Boolean(policy.dim));
  if (policy.dim) {
    flowPolicy.replaceChildren(el("p", { class: "muted" }, policy.note));
    return;
  }
  flowPolicy.replaceChildren(...policy.parts.map(part =>
    typeof part === "string" ? el("p", null, part) : codeBlock(part.code)
  ));
}

function showFlowStep(index, button) {
  const step = FLOW[index];
  for (const b of flowButtons) b.setAttribute("aria-pressed", String(b === button));
  flowDetail.replaceChildren(
    el("h2", null, `${index + 1}. ${step.name}`),
    el("p", null, step.what),
    el("h3", null, "Example"),
    codeBlock(step.example),
    el("p", { class: "muted" }, step.note)
  );
  renderFlowPolicy(step.policy);
  for (const [name, figure] of Object.entries(flowFigures)) figure.hidden = step.figure !== name;
}

FLOW.forEach((step, index) => {
  const button = el("button", { type: "button", class: "step", "aria-pressed": "false" },
    el("span", { class: "n" }, `Step ${index + 1}`),
    step.name
  );
  button.addEventListener("click", () => showFlowStep(index, button));
  flowButtons.push(button);
  flowList.append(el("li", null, button));
});

showFlowStep(0, flowButtons[0]);

/* ---------- View 5: concepts & discovery (data-driven) ---------- */

// Every concept has these six sections, in this order.
const CONCEPT_SECTIONS = [
  ["what", "What it is"],
  ["make", "How to make one"],
  ["know", "How to know what to write"],
  ["used", "Where it is used"],
  ["discover", "How to discover what exists"],
  ["gotcha", "Common gotcha"]
];

// A section is a list of blocks. A string is a paragraph; text in backticks becomes code.
// { code } is a code block. { list } is a bulleted list.
// Running example: KV v2 at secret/, secret "app", policy "app-read".
const CONCEPTS = [
  {
    title: "Policy",
    summary: "Rules that say what a token may do",
    sections: {
      what: [
        "A policy is a named set of rules, written in HCL. Each rule names a path and lists capabilities: `create`, `read`, `update`, `delete`, `list`, `patch`, `sudo` or `deny`.",
        "A path can end in `*` to match everything under a prefix. A `+` matches exactly one segment. For example, `secret/data/+/config` matches `secret/data/app/config`.",
        "A policy does nothing by itself. It takes effect when a token carries it."
      ],
      make: [
        "Our running example is `secret/app`. The policy `app-read` lets a token read the values, and list the top level and read the versions under `secret/metadata/app`. A `*` only covers children, so the example also lists the exact path:",
        { code: `cat > app.hcl <<'EOF'
path "secret/data/app" {
  capabilities = ["read"]
}
path "secret/data/app/*" {
  capabilities = ["read"]
}
path "secret/metadata/" {
  capabilities = ["list"]
}
path "secret/metadata/app" {
  capabilities = ["read", "list"]
}
path "secret/metadata/app/*" {
  capabilities = ["read", "list"]
}
EOF

vault policy write app-read app.hcl` }
      ],
      know: [
        "Write the path the request really uses, not the path you type. KV v2 adds `data/` to values and `metadata/` to metadata. Ask Vault for both forms:",
        { code: `vault kv get -output-curl-string secret/app   # the HTTP request: GET /v1/secret/data/app
vault kv get -output-policy secret/app            # prints the policy rule this read needs` },
        { list: [
          "Paths under `sys/` are the admin API. Write `sys/policies/acl/...` or `sys/mounts/...` for those, never a secret path.",
          "Run `vault path-help secret/` to see the paths KV v2 offers."
        ] }
      ],
      used: [
        "Attached to tokens. A token gets policies from the login that made it. The example uses an AppRole role's `token_policies`. Userpass users and entities use `policies` instead:",
        { code: `vault write auth/approle/role/web token_policies=app-read token_ttl=1h` },
        "Stored at `sys/policies/acl/app-read`. The built-in `root` and `default` policies always exist."
      ],
      discover: [
        { code: `vault policy list
vault policy read app-read
vault kv get -output-policy secret/app     # the rule a read of secret/app needs
vault token lookup                         # policies on your token
vault token capabilities secret/data/app   # what your token may do here` }
      ],
      gotcha: [
        "A path with no matching rule is denied, and `deny` wins over every other rule. The most common miss is a KV v2 rule written as `secret/app/*`. Requests go to `secret/data/app`, so the rule must include `data/`. Listing uses `metadata/`: `vault kv list secret/` needs `list` on `secret/metadata/`, not on `secret/metadata/app`."
      ]
    }
  },
  {
    title: "Mount (secrets engine)",
    summary: "The engine behind a path prefix",
    sections: {
      what: [
        "A secrets engine stores or makes secrets. You attach it at a path, called the mount. Everything under that path belongs to the engine.",
        "The running example is KV v2 at `secret/`. You choose the mount path. Two mounts of the same type are two separate stores."
      ],
      make: [
        "Mount KV v2 at `secret/`:",
        { code: `vault secrets enable -path=secret kv-v2` },
        "The dev server already mounts `secret/`, so this command fails there. To practise on a new mount, use another path, such as `vault secrets enable -path=team-a kv-v2`."
      ],
      know: [
        "The engine type is the last word in `vault secrets enable`. List the types this server supports:",
        { code: `vault plugin list secret` },
        "Ask a mount which paths it offers, and which fields each path takes:",
        { code: `vault path-help secret/
vault path-help secret/data/app` }
      ],
      used: [
        "Every request under the mount goes to this engine. Policies name those paths: `secret/data/app` for values, `secret/metadata/app` for versions.",
        "The mount is the first part of the path. KV v2's own words (`data`, `metadata`, `delete`) come next, then your name, `app`.",
        "Apps and people reach it through the CLI or the HTTP API. Policies decide who may use it."
      ],
      discover: [
        { code: `vault secrets list
vault secrets list -detailed        # adds the accessor and options
vault read sys/mounts               # the same data over the API
vault kv metadata get secret/app    # versions and settings for one secret` }
      ],
      gotcha: [
        "`vault secrets disable secret` deletes all data in the mount. Vault cannot undo this. A mount path can be used once, so enabling a second engine at the same path fails."
      ]
    }
  },
  {
    title: "Auth method and role (AppRole)",
    summary: "How an app logs in and gets a token",
    sections: {
      what: [
        "An auth method is mounted under `auth/`. It checks who is calling and, if the check passes, returns a token.",
        "A role is the setup for one kind of login. For AppRole, the role says which policies the token gets and how long it lives. It sits at `auth/approle/role/<name>`."
      ],
      make: [
        "The running example gives the app the `app-read` policy from the first concept:",
        { code: `vault auth enable approle
vault write auth/approle/role/web token_policies=app-read token_ttl=1h
vault read -field=role_id auth/approle/role/web/role-id
vault write -f -field=secret_id auth/approle/role/web/secret-id
vault write auth/approle/login role_id=<role_id> secret_id=<secret_id>` },
        "The login call returns a token that carries `app-read`. Store the role ID with the app. Create one secret ID per deployment, and keep it private."
      ],
      know: [
        "Ask the method and the role what they accept:",
        { code: `vault path-help auth/approle/
vault path-help auth/approle/role/web` },
        "The parameters section lists the role fields, such as `token_policies`, `token_ttl` and `secret_id_ttl`."
      ],
      used: [
        "Apps log in at `auth/approle/login`. They get a token that carries the role's `token_policies`. In the example that is `app-read`, so the app can read `secret/data/app`.",
        "The path has three parts: the mount `auth/approle/`, then `role`, then your name, `web`.",
        "`role` means something else on other mounts. The Mount map tab lists them."
      ],
      discover: [
        { code: `vault auth list
vault auth list -detailed        # adds the accessor
vault list auth/approle/role
vault read auth/approle/role/web` }
      ],
      gotcha: [
        "People try to log in by writing to the role path. That only changes the role. Logging in is a write to `auth/approle/login`, and only that call returns a token."
      ]
    }
  },
  {
    title: "Token",
    summary: "The credential sent with every request",
    sections: {
      what: [
        "A token is the credential a caller sends with each request. It carries policies, a TTL and a lease. Vault checks the policies against every path.",
        "Service tokens (prefix `hvs.`) are the normal kind. They can renew, have child tokens and be revoked. Batch tokens (prefix `hvb.`) are light. They cannot be renewed or revoked one by one. The root token has every capability. Do not give it to apps."
      ],
      make: [
        { code: `vault token create -policy=app-read -ttl=1h
vault token create -type=batch -policy=app-read -ttl=1h
vault token revoke <token>      # or: vault token revoke -self` },
        "A token can only give child tokens policies it holds itself. Root is the exception."
      ],
      know: [
        "Ask the token path (`auth/token/create`) what it accepts. The `-policy` flag sets the `policies` field:",
        { code: `vault path-help auth/token/create
vault token create -policy=app-read -output-curl-string` },
        "The parameters section lists fields such as `policies`, `ttl` and `no_parent`."
      ],
      used: [
        "Send the token in the `X-Vault-Token` header, or set `VAULT_TOKEN`. The CLI reads `VAULT_TOKEN`.",
        { code: `export VAULT_TOKEN=<token>
vault kv get secret/app

curl -H "X-Vault-Token: $VAULT_TOKEN" http://127.0.0.1:8200/v1/secret/data/app` },
        "In the API, token calls sit under `auth/token/`, such as `auth/token/create` and `auth/token/lookup`."
      ],
      discover: [
        { code: `vault token lookup                     # the token you are using
vault token lookup <token>           # details for another token
vault token lookup -accessor <accessor>
vault list auth/token/accessors      # needs sudo` }
      ],
      gotcha: [
        "Revoking a parent token revokes every child made from it, unless the child was created as an orphan. Batch tokens cannot be renewed or revoked on their own. They expire when their TTL ends."
      ]
    }
  },
  {
    title: "Entity and alias",
    summary: "One record per person or machine, with its logins",
    sections: {
      what: [
        "An entity is Vault's single record for one person or machine. An alias links one login (one username in one auth method) to an entity. One entity can have several aliases, so one person can log in two ways and get the same policies.",
        "Entities, aliases and groups live under `identity/`. It is built in, like `sys/`. A group collects entities and gives them policies together."
      ],
      make: [
        "The running example gives alice `app-read`, so she can read `secret/data/app` after a userpass login:",
        { code: `vault auth enable userpass
vault write auth/userpass/users/alice password=change-me policies=app-read
vault write identity/entity name=alice policies=app-read
vault read -field=id identity/entity/name/alice     # the entity ID
vault auth list -detailed                           # copy the userpass accessor
vault write identity/entity-alias name=alice canonical_id=<entity_id> mount_accessor=<userpass_accessor>
vault write identity/group name=devs policies=app-read member_entity_ids=<entity_id>` },
        "Vault also creates an entity on the first login. Create one by hand only to add policies or link a second login."
      ],
      know: [
        "Ask each identity path what it accepts:",
        { code: `vault path-help identity/entity
vault path-help identity/entity-alias` },
        { list: [
          "The alias `name` must match the login name the method uses. For userpass that is the username. For AppRole, Vault sets it to the role ID.",
          "`mount_accessor` is the accessor of the auth method, not its path. Get it from `vault auth list -detailed`."
        ] }
      ],
      used: [
        "When a login matches an alias, Vault adds the entity's policies to the token, along with the policies on the login method.",
        "Entities sit at `identity/entity/name/<name>` or `identity/entity/id/<id>`. Aliases sit at `identity/entity-alias/`. Groups sit at `identity/group/name/<name>`."
      ],
      discover: [
        { code: `vault list identity/entity/name
vault list identity/entity/id
vault read identity/entity/name/alice
vault list identity/entity-alias/id
vault list identity/group/name` }
      ],
      gotcha: [
        "If the alias name does not match the login name, the login does not link to your entity. Vault creates a second entity instead, and the policies on the first one do not apply to that login."
      ]
    }
  },
  {
    title: "Dynamic secret and lease",
    summary: "Secrets made on each read, and expired",
    sections: {
      what: [
        "A dynamic secret is made when you read it, from a database role (`database/roles/<name>`). The database engine creates a new database user on each read, and nothing is stored.",
        "Each dynamic secret has a lease, a time limit. When it ends, Vault revokes what it made. You can renew a renewable lease, or revoke one early.",
        "A static KV secret, like `secret/app`, has no lease. Vault returns the same stored value each time.",
        "A static role is the database alternative to dynamic secrets. `database/static-roles/<name>` points at an existing database user, and Vault rotates its password on a schedule. `database/static-creds/<name>` returns that same user with the current password, and has no lease."
      ],
      make: [
        "This needs a database Vault can reach. The config user must be allowed to create roles.",
        { code: `vault secrets enable database
vault write database/config/app-db plugin_name=postgresql-database-plugin \\
  connection_url="postgresql://{{username}}:{{password}}@db:5432/app" \\
  allowed_roles=app username=vault-admin password=<admin-password>
vault write database/roles/app db_name=app-db \\
  creation_statements="CREATE ROLE {{name}} WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}'; GRANT SELECT ON ALL TABLES IN SCHEMA public TO {{name}};" \\
  default_ttl=1h max_ttl=24h
vault read database/creds/app` },
        "The read returns `username`, `password`, `lease_id` and `lease_duration`."
      ],
      know: [
        "Ask the engine which plugins it can use, and what each path takes:",
        { code: `vault plugin list database
vault path-help database/config/app-db
vault path-help database/roles/app` },
        "Use a name from the first list as `plugin_name`. The role fields, such as `db_name`, `creation_statements` and `default_ttl`, appear in the path help for `database/roles/app`."
      ],
      used: [
        "Apps read `database/creds/<role>`. The token's policy must allow `read` on that path:",
        { code: `path "database/creds/app" {
  capabilities = ["read"]
}` },
        "The paths sit side by side: `database/config/<name>` for the connection, `database/roles/<name>` for what each user may do, and `database/creds/<name>` for the users themselves."
      ],
      discover: [
        { code: `vault list database/roles
vault list sys/leases/lookup/database/creds/app   # leases made from this role
vault lease lookup $LEASE_ID
vault lease renew $LEASE_ID
vault lease revoke $LEASE_ID
vault lease revoke -prefix database/creds/app     # every user made from this role` }
      ],
      gotcha: [
        "Every read makes a new database user. An app that reads on each request floods the database with users. Read once, use the credentials, then renew the lease or read again before it ends.",
        "Static roles only manage users that already exist, so create the database user first. `vault write -f database/rotate-root/pg` cannot be undone: Vault keeps the new root password and nobody else knows it. Keep a break-glass admin user in the database before you rotate."
      ]
    }
  },
  {
    title: "Cubbyhole & response wrapping",
    summary: "Private per-token storage and one-time handoffs",
    sections: {
      what: [
        "`cubbyhole/` is a secrets engine that Vault mounts in every server. You cannot disable, move or tune it. Each token gets its own private cubbyhole. No other token can read it: not another token, not the parent that made it, and not root.",
        "Everything in a cubbyhole is destroyed when its token expires or is revoked. Entries have no lease and no versions, so the paths have no `data/` or `metadata/`. It works like KV v1.",
        "Its main use is response wrapping. A wrapped response is held in a cubbyhole, and only a single-use token points to it."
      ],
      make: [
        "Write and read your own scratch entry. A token uses this for short-lived data between its own steps:",
        { code: `vault write cubbyhole/scratch note=hello
vault read cubbyhole/scratch` },
        "To hand a secret to someone else, wrap it. Add `-wrap-ttl=60s` to the call that makes the secret. Vault stores the real response in a new single-use token's cubbyhole and returns only that token:",
        { code: `vault write -wrap-ttl=60s -f auth/approle/role/web/secret-id` },
        "The output shows `wrapping_token`, `wrapping_accessor`, `wrapping_token_ttl`, `wrapping_token_creation_time` and `wrapping_token_creation_path`. The secret ID itself is not in it."
      ],
      know: [
        "Use the `cubbyhole/` path as it is. Entries are plain key/value pairs, so write `cubbyhole/scratch`, not `cubbyhole/data/scratch`. Ask the mount what it accepts:",
        { code: `vault path-help cubbyhole/` },
        "Check a wrapping token with `sys/wrapping/lookup`. It shows the creation path and TTL without using the token:",
        { code: `vault write sys/wrapping/lookup token=$WRAP_TOKEN` }
      ],
      used: [
        "Your own scratch space. Every token gets a cubbyhole, and the `default` policy lets a token use its own. Policies on `cubbyhole/` paths apply only to the caller's own cubbyhole, so no rule can reach another token's entries.",
        "Response wrapping. The receiver runs `vault unwrap` once with the wrapping token. The API call is `sys/wrapping/unwrap`:",
        { code: `vault unwrap $WRAP_TOKEN    # POST /v1/sys/wrapping/unwrap` },
        "Vault uses up the wrapping token when it unwraps. A second unwrap fails. That failure is a warning sign: someone else may have unwrapped the response first."
      ],
      discover: [
        { code: `vault list cubbyhole/                              # entries in your own cubbyhole
vault read cubbyhole/scratch
vault path-help cubbyhole/
vault write sys/wrapping/lookup token=$WRAP_TOKEN   # creation path and TTL; token not used` }
      ],
      gotcha: [
        "You cannot read another token's cubbyhole, even as root. Running `vault read cubbyhole/scratch` as root reads root's entry, not your app's.",
        "Everything in a cubbyhole goes when its token expires or is revoked. A wrapping token works once. If nobody unwraps the response before the wrap TTL ends, the token expires and the secret is lost unread. Wrap again."
      ]
    }
  }
];

function inline(text) {
  return text.split("`").map((part, i) => (i % 2 ? el("code", null, part) : part));
}

function renderBlocks(blocks) {
  return blocks.map((block) => {
    if (typeof block === "string") return el("p", null, ...inline(block));
    if (block.code) return codeBlock(block.code);
    return el("ul", null, ...block.list.map((item) => el("li", null, ...inline(item))));
  });
}

const conceptList = document.getElementById("concept-list");
const conceptDetail = document.getElementById("concept-detail");
const conceptButtons = [];

function showConcept(index) {
  const concept = CONCEPTS[index];
  conceptButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
  conceptDetail.replaceChildren(
    el("h2", null, concept.title),
    ...CONCEPT_SECTIONS.flatMap(([key, heading]) => [
      el("h3", null, heading),
      ...renderBlocks(concept.sections[key])
    ])
  );
}

CONCEPTS.forEach((concept, index) => {
  const button = el("button", { type: "button", class: "concept-btn", "aria-pressed": "false" },
    el("span", null, concept.title),
    el("span", { class: "concept-sub" }, concept.summary)
  );
  button.addEventListener("click", () => showConcept(index));
  button.addEventListener("keydown", (event) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (index + step + CONCEPTS.length) % CONCEPTS.length;
    showConcept(next);
    conceptButtons[next].focus();
  });
  conceptButtons.push(button);
  conceptList.append(el("li", null, button));
});

/* ---------- View 6: walkthrough (data-driven) ---------- */

// Each step: commands (copyable), see (abridged output), happened (prose, backticks become code),
// segments (optional mount / engine API / name split), check, anatomy (Path anatomy nodes), recap.
const WALK_STEPS = [
  {
    title: "Start the dev server",
    goal: "Run Vault in dev mode and point the CLI at it.",
    commands: `# Terminal 1: leave this running
vault server -dev -dev-root-token-id=root

# Terminal 2
export VAULT_ADDR=http://127.0.0.1:8200
export VAULT_TOKEN=root
vault status`,
    see: `Key             Value
---             -----
Seal Type       shamir
Initialized     true
Sealed          false
Storage Type    inmem
Version         1.x.x`,
    happened: [
      "`vault server -dev` starts Vault in memory. It starts unsealed and prints a root token. `-dev-root-token-id=root` sets that token to `root`, so every run looks the same.",
      "The root token has every capability and skips policy checks. That is fine for learning. From step 8 on, you switch to an app token, so the policies apply."
    ],
    note: "Dev mode is for learning only. It keeps nothing on disk, so stopping the server removes everything.",
    check: `vault token lookup   # expect: policies [root]`,
    anatomy: ["sys"],
    recap: { object: "Dev server and root token", path: "sys/ (admin API)" }
  },
  {
    title: "Look around",
    goal: "See which mounts and auth methods exist before you add anything.",
    commands: `vault secrets list
vault auth list
vault path-help secret/`,
    see: `Path          Type         Description
----          ----         -----------
cubbyhole/    cubbyhole    per-token private secret storage
identity/     identity     identity store
secret/       kv           key/value secret storage
sys/          system       system endpoints used for control, policy and debugging

Path      Type     Description
----      ----     -----------
token/    token    token based credentials

# path-help secret/ prints help text (abridged): the KV v2 paths under
# secret/, such as secret/data/:name and secret/metadata/:name, and their fields.`,
    happened: [
      "Each row is a mount. `secret/` is the KV engine. `sys/` is Vault's admin API, not a secrets engine. `cubbyhole/` and `identity/` are built in. `token/` is the only auth method, mounted at `auth/token/`.",
      "`vault path-help` asks a mount for its own paths. It works for any mount, so you can check a path before you read the docs."
    ],
    check: `vault secrets list -detailed   # expect: secret/ with options version:2`,
    anatomy: ["sys/mounts", "sys/auth", "secret"],
    recap: { object: "Mounts and auth methods", path: "sys/mounts, sys/auth" }
  },
  {
    title: "Store a static secret in KV v2",
    goal: "Write one secret at secret/app/db, read it back and check its metadata.",
    commands: `vault kv put secret/app/db username=app password=s3cret
vault kv get secret/app/db
vault kv get -output-curl-string secret/app/db
vault kv metadata get secret/app/db`,
    see: `======== Secret Path ========
secret/data/app/db

======= Metadata =======
Key                Value
---                -----
created_time       2026-12-01T11:30:00.000Z
version            1

====== Data ======
Key         Value
---         -----
password    s3cret
username    app

curl -H "X-Vault-Token: $(vault print token)" http://127.0.0.1:8200/v1/secret/data/app/db

Key                Value
---                -----
current_version    1
max_versions       0`,
    segments: [["mount", "secret/"], ["api", "data/"], ["name", "app/db"]],
    happened: [
      "The mount is `secret/`, a KV v2 engine. `data/` is the engine API for values. `app/db` is the name you picked. The put wrote version 1.",
      "`kv get` reads `secret/data/app/db`. `kv metadata get` reads `secret/metadata/app/db`, which holds the version list and settings. `-output-curl-string` shows the raw API path the CLI calls, with `data/` added.",
      "This is a static secret. Vault returns the stored value each time, and it has no lease."
    ],
    check: `vault kv get -field=password secret/app/db   # expect: s3cret`,
    anatomy: ["secret/data/<name>", "secret/metadata/<name>"],
    recap: { object: "Static secret (KV v2), version 1", path: "secret/data/app/db, secret/metadata/app/db" }
  },
  {
    title: "Write a policy",
    goal: "Create app-read, a policy that can read secret/app and everything under it.",
    commands: `cat > app.hcl <<'EOF'
${APP_READ_HCL}
EOF

vault policy write app-read app.hcl
vault policy read app-read
vault policy list
vault kv get -output-policy secret/app/db`,
    see: `Success! Uploaded policy: app-read

# policy read prints the five rules you wrote, above.

app-read
default
root

# -output-policy prints the rule this read needs:
path "secret/data/app/db" {
  capabilities = ["read"]
}`,
    segments: [["mount", "sys/"], ["api", "policies/"], ["name", "acl/app-read"]],
    happened: [
      "The policy is stored at `sys/policies/acl/app-read`. `sys/` is the admin API, so policies have no mount of their own. The name is `app-read`.",
      "The rules match the Policy concept on the Concepts tab: an exact rule for `secret/data/app`, and `/*` rules for everything under it. `list` on `secret/metadata/` lets a token list the top level. `read` and `list` on `secret/metadata/app` and below let it see versions.",
      "Policies attach to tokens, never to secrets. Nothing uses `app-read` yet. The read of `secret/data/app/db` matches the `/*` rule."
    ],
    check: `vault read sys/policies/acl/app-read   # expect: rules containing secret/data/app`,
    anatomy: ["sys/policies/acl/<name>"],
    recap: { object: "Policy app-read", path: "sys/policies/acl/app-read" }
  },
  {
    title: "Enable an auth method",
    goal: "Turn on AppRole, the login method for apps and machines.",
    commands: `vault auth enable approle
vault auth list -detailed
ACCESSOR=$(vault read -field=accessor sys/auth/approle)
echo $ACCESSOR`,
    see: `Success! Enabled approle auth method at: approle/

Path       Type       Accessor                 Description
----       ----       --------                 -----------
approle/   approle    auth_approle_5d1c2e9a    n/a
token/     token      auth_token_8a7b6c5d      token based credentials

auth_approle_5d1c2e9a`,
    segments: [["mount", "auth/approle/"]],
    happened: [
      "The mount is `approle/`. Vault puts it under `auth/`, so its path is `auth/approle/`. An auth method checks who is calling and returns a token.",
      "The accessor (`auth_approle_5d1c2e9a` in this sample) is a stable ID for this mount. Entity aliases use it instead of the path. Write down yours. Step 7 needs it, and `ACCESSOR` stores it."
    ],
    check: `vault auth list   # expect: approle/ in the list`,
    anatomy: ["auth/approle"],
    recap: { object: "Auth method (AppRole) and its accessor", path: "auth/approle/" }
  },
  {
    title: "Create an AppRole role",
    goal: "Define the role web: the policy its tokens get and how long they last.",
    commands: `vault write auth/approle/role/web token_policies=app-read token_ttl=1h token_max_ttl=4h
vault read auth/approle/role/web
vault list auth/approle/role`,
    see: `Success! Data written to: auth/approle/role/web

Key                  Value
---                  -----
token_policies       [app-read]
token_ttl            1h
token_max_ttl        4h
token_num_uses       0
...

Keys
----
web`,
    segments: [["mount", "auth/approle/"], ["api", "role/"], ["name", "web"]],
    happened: [
      "This is an AppRole role. The word means something specific on the AppRole mount: how an app logs in and which policy its token gets. It is stored at `auth/approle/role/web`.",
      "Any token from a login through `web` gets `app-read`, plus `default`. The role links the login to the policy."
    ],
    check: `vault read -field=token_policies auth/approle/role/web   # expect: [app-read]`,
    anatomy: ["auth/approle/role/<name>"],
    recap: { object: "AppRole role web", path: "auth/approle/role/web" }
  },
  {
    title: "Get the role ID and secret ID",
    goal: "Fetch the two values the app uses to log in.",
    commands: `ROLE_ID=$(vault read -field=role_id auth/approle/role/web/role-id)
SECRET_ID=$(vault write -f -field=secret_id auth/approle/role/web/secret-id)
echo "ROLE_ID=$ROLE_ID"`,
    see: `ROLE_ID=4f9b2c1e-7a31-5d0e-9c2b-8e6f1a0d3b74
# SECRET_ID is set but not printed. It is a UUID, so treat it like a password.`,
    segments: [["mount", "auth/approle/"], ["api", "role/"], ["name", "web/role-id"]],
    happened: [
      "`role-id` works like a username. It is not secret on its own, and you can read it again at any time.",
      "`secret-id` works like a password. Each `write -f` makes a new one. Create one per deployment and keep it private.",
      "Both belong to the AppRole role `web`. The secret ID path is `auth/approle/role/web/secret-id`."
    ],
    check: `test -n "$ROLE_ID" && test -n "$SECRET_ID" && echo "both set"   # expect: both set`,
    anatomy: ["auth/approle/role/<name>/role-id", "auth/approle/role/<name>/secret-id"],
    recap: { object: "AppRole role ID and secret ID", path: "auth/approle/role/web/role-id, .../secret-id" }
  },
  {
    title: "Create an entity and an alias",
    goal: "Create the entity for this app and link the AppRole login to it before the first login.",
    commands: `ENTITY_ID=$(vault write -field=id identity/entity name=web-app metadata=team=payments)
vault write identity/entity-alias name=$ROLE_ID canonical_id=$ENTITY_ID mount_accessor=$ACCESSOR`,
    see: `Key               Value
---               -----
canonical_id      3f1e9c2a-6b7d-4e8f-9a0b-1c2d3e4f5a6b
id                8d2a7b19-0c4e-4f3a-b2d1-9e8f7a6b5c4d
mount_accessor    auth_approle_5d1c2e9a
name              4f9b2c1e-7a31-5d0e-9c2b-8e6f1a0d3b74`,
    segments: [["mount", "identity/"], ["api", "entity/"], ["name", "name/web-app"]],
    happened: [
      "The entity `web-app` is Vault's single record for this app. It lives at `identity/entity/name/web-app`. Its `metadata` is free text for you.",
      "The alias links one login to that entity. For AppRole, the alias name is the role ID, so a login with this role ID lands on `web-app`. `mount_accessor` says which auth method the login came from.",
      "Without this step, Vault creates an entity by itself on the first login. Doing it first lets you choose the name and the metadata."
    ],
    check: `vault read identity/entity/name/web-app   # expect: name web-app, metadata team=payments
vault list identity/entity/name             # expect: web-app`,
    anatomy: ["identity/entity", "identity/entity-alias"],
    recap: { object: "Entity web-app and its alias", path: "identity/entity/name/web-app, identity/entity-alias" }
  },
  {
    title: "Log in as the app",
    goal: "Exchange the role ID and secret ID for a token, then use that token.",
    commands: `vault write auth/approle/login role_id=$ROLE_ID secret_id=$SECRET_ID
APP_TOKEN=$(vault write -field=token auth/approle/login role_id=$ROLE_ID secret_id=$SECRET_ID)
export VAULT_TOKEN=$APP_TOKEN
vault token lookup`,
    see: `Key                     Value
---                     -----
token                   hvs.CAESIJ8...
token_duration          1h
token_renewable         true
token_policies          [default app-read]
identity_policies       []
policies                [default app-read]
token_meta_role_name    web

# vault token lookup (abridged)
entity_id     3f1e9c2a-6b7d-4e8f-9a0b-1c2d3e4f5a6b
policies      [default app-read]
ttl           59m50s`,
    segments: [["mount", "auth/approle/"], ["api", "login"]],
    happened: [
      "The login is a write to `auth/approle/login`. Vault checks the role ID and secret ID. If both match, it issues a token with `default` and `app-read`.",
      "The token is linked to `web-app` through the alias from step 7. The second command makes a second token, because each login makes a new one. The first token expires on its own.",
      "`export VAULT_TOKEN=$APP_TOKEN` switches the CLI to the app token. From now on you act as the app, not as root."
    ],
    check: `vault token lookup   # expect: entity_id matches ENTITY_ID from step 7; policies include app-read`,
    anatomy: ["auth/approle/login", "auth/token"],
    recap: { object: "Token from the AppRole login, linked to web-app", path: "auth/approle/login" }
  },
  {
    title: "Use the secret as the app",
    goal: "See what the app token may and may not do, and which rule decides each request.",
    commands: `vault kv get secret/app/db
vault kv get secret/other
vault kv put secret/app/db password=x
vault token capabilities secret/data/app/db`,
    see: `====== Data ======
Key         Value
---         -----
password    s3cret
username    app

Error reading secret/data/other
Code: 403. Errors:
* permission denied

Error writing data to secret/data/app/db
Code: 403. Errors:
* permission denied

read`,
    segments: [["mount", "secret/"], ["api", "data/"], ["name", "app/db"]],
    happened: [
      "`kv get secret/app/db` is sent as a read of `secret/data/app/db`. The rule `secret/data/app/*` with `read` matches it, so it is allowed.",
      "`kv get secret/other` is sent as a read of `secret/data/other`. No rule matches it, and Vault denies any request without a matching rule.",
      "`kv put` is a write. The rules give only `read`, so no matching capability exists for the write and it is denied.",
      "`vault token capabilities` answers the same question without making the request. It lists what this token may do on a path."
    ],
    check: `vault token capabilities secret/data/other   # expect: deny`,
    anatomy: ["secret/data/<name>", "sys/policies/acl/<name>"],
    recap: { object: "Policy decision for the app token", path: "secret/data/app/db (read allowed), secret/data/other (denied)" }
  },
  {
    title: "Entity policies (optional)",
    goal: "Attach a policy to the entity, so it applies to every login linked to web-app.",
    commands: `export VAULT_TOKEN=root
vault write identity/entity/id/$ENTITY_ID policies=app-read
vault read identity/entity/id/$ENTITY_ID`,
    see: `Key         Value
---         -----
id          3f1e9c2a-6b7d-4e8f-9a0b-1c2d3e4f5a6b
name        web-app
policies    [app-read]`,
    segments: [["mount", "identity/"], ["api", "entity/"], ["name", "id/<id>"]],
    happened: [
      "Here the policy sits on the entity, not on one login. Vault adds entity policies to the token when it handles a request. The token's effective rights are the union of its own policies and the entity's policies.",
      "`app-read` is already on the token, so nothing new is allowed in this lab. The point is where the rule lives: any login linked to `web-app` gets the entity's policies.",
      "This step switches back to root. Steps 11 to 13 need root, so stay on it."
    ],
    check: `vault read -field=policies identity/entity/name/web-app   # expect: [app-read]`,
    anatomy: ["identity/entity"],
    recap: { object: "Entity policy on web-app", path: "identity/entity/id/<id>" }
  },
  {
    title: "Dynamic database credentials (optional, needs Docker)",
    goal: "Let Vault create a short-lived database user each time you read a path.",
    commands: `export VAULT_TOKEN=root
docker run -d --name pg -e POSTGRES_PASSWORD=pgpass -p 5432:5432 postgres
sleep 5   # give Postgres a few seconds to start
vault secrets enable database
vault write database/config/pg plugin_name=postgresql-database-plugin \\
  allowed_roles=app \\
  connection_url="postgresql://{{username}}:{{password}}@127.0.0.1:5432/postgres?sslmode=disable" \\
  username=postgres password=pgpass
vault write database/roles/app db_name=pg \\
  creation_statements="CREATE ROLE \\"{{name}}\\" WITH LOGIN PASSWORD '{{password}}' VALID UNTIL '{{expiration}}'; GRANT SELECT ON ALL TABLES IN SCHEMA public TO \\"{{name}}\\";" \\
  default_ttl=1h max_ttl=24h
LEASE_ID=$(vault read -field=lease_id database/creds/app)
echo $LEASE_ID
vault lease lookup $LEASE_ID
vault lease revoke $LEASE_ID   # optional: ends this database user now`,
    see: `database/creds/app/Zr8cW1kQ...

Key          Value
---          -----
id           database/creds/app/Zr8cW1kQ...
issue_time   2026-12-01T12:40:00+01:00
expire_time  2026-12-01T13:40:00+01:00
renewable    true
ttl          1h`,
    segments: [["mount", "database/"], ["api", "creds/"], ["name", "app"]],
    happened: [
      "The mount is `database/`. `config/pg` holds the connection. Vault uses its admin user (`postgres`) to create new database users. `roles/app` is a database role, not the AppRole role. It holds the SQL that creates each user, and the TTLs.",
      "`creds/app` is the dynamic secret. Each read makes a new user and returns a lease, a username and a password. This step keeps only the lease id, so it does not show the username or password. The username holds the token's name (`root` here), the role name (`app`) and a random part.",
      "The lease is the time limit. When it ends, Vault drops the user. For the app to read this path, its policy needs `read` on `database/creds/app`. `app-read` does not give that."
    ],
    note: "Each read makes a new database user. Do not read on every request in a real app.",
    check: `vault list sys/leases/lookup/database/creds/app   # expect: the lease id from echo, or nothing if you revoked it`,
    anatomy: ["database/config/<name>", "database/roles/<name>", "database/creds/<name>", "sys/leases"],
    recap: { object: "Database connection, database role, dynamic secret and lease", path: "database/config/pg, database/roles/app, database/creds/app" }
  },
  {
    title: "Rotate the root credential",
    goal: "Optional. Let Vault replace the password it uses for postgres, so the bootstrap password in pgpass stops working. Skip it if you skipped step 11.",
    commands: `export VAULT_TOKEN=root
vault write -f database/rotate-root/pg`,
    see: `Success! Data written to: database/rotate-root/pg`,
    segments: [["mount", "database/"], ["api", "rotate-root/"], ["name", "pg"]],
    happened: [
      "Vault changes the password of the user in `database/config/pg`, which is `postgres`. It sets a new random value, stores it itself, and the old `pgpass` no longer works for that user.",
      "Nobody knows the new password, including you. Vault is now the only holder. In production this is the point: the bootstrap password should not stay in a shell history.",
      "Vault still reaches Postgres, because it used its own connection to make the change. Step 13 still works."
    ],
    note: "Warning: after this step, `vault write database/config/pg ... password=pgpass` fails. Changing the connection later needs a new password for `postgres`, which only Vault holds. Create a separate admin user in Postgres before you rotate in real use.",
    check: `vault read -field=username database/creds/app   # expect: a new username, so Vault still connects`,
    anatomy: ["database/rotate-root/<name>"],
    recap: { object: "Root credential rotated by Vault (optional)", path: "database/rotate-root/pg" }
  },
  {
    title: "Clean up",
    goal: "Revoke what the lab made, then stop the server.",
    commands: `export VAULT_TOKEN=root
vault token revoke $APP_TOKEN
vault lease revoke -prefix database/creds/app   # skip if you skipped step 11
docker rm -f pg                                 # skip if you skipped step 11
# Terminal 1: press Ctrl-C to stop the dev server`,
    see: `Success! Revoked token (if it existed)
Success! Revoked any leases matching prefix: database/creds/app
pg

==> Vault shutdown triggered`,
    happened: [
      "Revoking the app token ends its access. Vault also revokes any child tokens made from it.",
      "Revoking the prefix ends every database user that step 11 made from `database/creds/app`.",
      "Stopping dev mode removes everything, because it lives in memory. The entity, the AppRole role, the policy and the secrets are all gone. Start again from step 0 next time."
    ],
    check: `vault token lookup $APP_TOKEN   # run before you stop the server; expect an error, the token is revoked`,
    anatomy: ["auth/token", "sys/leases"],
    recap: { object: "Cleanup: token and leases revoked, server stopped", path: "auth/token/revoke, sys/leases/revoke-prefix" }
  }
];

function findNode(nodes, path) {
  for (const node of nodes) {
    if (node.path === path) return node;
    const found = node.kids && findNode(node.kids, path);
    if (found) return found;
  }
  return null;
}

// Reuses the Path anatomy tab and its tree selection.
function showInPathAnatomy(path) {
  const node = findNode(TREE, path);
  if (!node || !node.button) return;
  linkTrail.length = 0;
  selectTab(tabs[0]);
  showNode(node, node.button);
  node.button.focus();
}

function selectText(node) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}

// Uses the clipboard when the browser allows it. Otherwise it selects the code so the reader can press Ctrl+C.
function copyButton(text, pre) {
  const button = el("button", { type: "button", class: "btn" }, "Copy");
  const flash = (label) => {
    button.textContent = label;
    setTimeout(() => { button.textContent = "Copy"; }, 1500);
  };
  const fallback = () => {
    selectText(pre);
    flash("Select and copy");
  };
  button.addEventListener("click", () => {
    const clip = navigator.clipboard;
    if (!clip || typeof clip.writeText !== "function") return fallback();
    clip.writeText(text).then(() => flash("Copied"), fallback);
  });
  return button;
}

const walkList = document.getElementById("walk-list");
const walkMeter = document.getElementById("walk-meter");
const walkProgress = document.getElementById("walk-progress");
const doneSteps = new Set();

function updateProgress() {
  walkMeter.max = WALK_STEPS.length;
  walkMeter.value = doneSteps.size;
  walkProgress.textContent = `${doneSteps.size} of ${WALK_STEPS.length} done`;
}

function renderStep(step, index) {
  const pre = codeBlock(step.commands);
  const doneId = `walk-done-${index}`;
  const box = el("input", { type: "checkbox", id: doneId });
  const card = el("li", { class: "card walk-card" },
    el("h2", null, `${index}. ${step.title}`),
    el("p", { class: "walk-goal" }, el("strong", null, "Goal: "), step.goal),
    el("div", { class: "walk-head" }, el("h3", null, "Commands"), copyButton(step.commands, pre)),
    pre,
    el("h3", null, "What you should see"),
    codeBlock(step.see),
    el("h3", null, "What just happened"),
    step.segments
      ? el("p", { class: "formula mono" }, ...step.segments.map(([kind, text]) => el("span", { class: `seg-${kind}` }, text)))
      : null,
    ...step.happened.map((text) => el("p", null, ...inline(text))),
    step.note ? el("div", { class: "callout" }, ...inline(step.note)) : null,
    el("h3", null, "Check it"),
    codeBlock(step.check),
    el("div", { class: "link-row" },
      el("span", { class: "muted" }, "See in Path anatomy:"),
      ...step.anatomy.map((path) => {
        const button = el("button", { type: "button", class: "btn link-btn", "aria-label": `See in Path anatomy: ${path}` }, path);
        button.addEventListener("click", () => showInPathAnatomy(path));
        return button;
      })
    ),
    el("label", { class: "done-row", for: doneId }, box, "Done")
  );
  box.addEventListener("change", () => {
    if (box.checked) doneSteps.add(index);
    else doneSteps.delete(index);
    card.classList.toggle("is-done", box.checked);
    updateProgress();
  });
  return card;
}

function renderWalkthrough() {
  walkList.replaceChildren(...WALK_STEPS.map(renderStep));
  document.getElementById("recap-rows").replaceChildren(...WALK_STEPS.map((step, i) =>
    el("tr", null,
      el("td", null, `${i}. ${step.title}`),
      el("td", null, step.recap.object),
      el("td", null, el("code", null, step.recap.path))
    )
  ));
  updateProgress();
}

/* ---------- init ---------- */

assignPaths(TREE, "", null, null);
document.querySelectorAll("pre").forEach(trackPre);
(function indexNodes(nodes) {
  for (const node of nodes) {
    nodeByPath.set(node.path, node);
    if (node.kids) indexNodes(node.kids);
  }
})(TREE);
document.getElementById("tree").append(renderTree(TREE));
showNode(TREE[0], nodeButtons[0]);
renderSplit();
showFlowStep(0, flowButtons[0]);
showConcept(0);
renderWalkthrough();

/* ---------- View 7: clients tree (static panes) ---------- */

const clientNodes = [...document.querySelectorAll("#cl-tree .node")];

// focus=true moves focus to the pane heading, as openNode does in View 1.
function showClientPane(id, focus) {
  for (const pane of document.querySelectorAll("#cl-detail .cl-pane")) pane.hidden = pane.id !== id;
  for (const b of clientNodes) b.setAttribute("aria-pressed", String(b.dataset.goto === id));
  if (focus) {
    clientNodes.find((b) => b.dataset.goto === id).scrollIntoView({ block: "nearest" });
    document.querySelector(`#${id} h2`).focus();
  }
}

// Tree buttons and related links in the panes share data-goto.
document.getElementById("view-clients").addEventListener("click", (event) => {
  const target = event.target.closest("[data-goto]");
  if (target) showClientPane(target.dataset.goto, !target.classList.contains("node"));
});
showClientPane("cl-root", false);

/* ---------- View 9: commands tree (static panes, same pattern) ---------- */

const commandNodes = [...document.querySelectorAll("#cmd-tree .node")];

function showCommandPane(id, focus) {
  for (const pane of document.querySelectorAll("#cmd-detail .cl-pane")) pane.hidden = pane.id !== id;
  for (const b of commandNodes) b.setAttribute("aria-pressed", String(b.dataset.goto === id));
  if (focus) {
    commandNodes.find((b) => b.dataset.goto === id).scrollIntoView({ block: "nearest" });
    document.querySelector(`#${id} h2`).focus();
  }
}

document.getElementById("view-commands").addEventListener("click", (event) => {
  const target = event.target.closest("[data-goto]");
  if (target) showCommandPane(target.dataset.goto, !target.classList.contains("node"));
});
showCommandPane("cmd-root", false);

// Template links jump to the Clients tab, then open the pane.
document.getElementById("view-templates").addEventListener("click", (event) => {
  const target = event.target.closest("[data-goto]");
  if (!target) return;
  selectTab(document.getElementById("tab-clients"));
  showClientPane(target.dataset.goto, true);
});

/* ---------- open view from the URL ---------- */

// Returns true when the hash named a view or a sub page; other hashes are in-page anchors and keep their scroll.
function openFromHash() {
  const name = location.hash.slice(1);
  const railTab = document.getElementById(`tab-${name}`);
  if (railTab && tabs.includes(railTab)) {
    selectTab(railTab, false);
    return true;
  }
  // A link to a sub page opens its parent rail tab first, without taking focus.
  const subTab = document.getElementById(`subtab-${name}`);
  if (!subTab || !subtabs.includes(subTab)) return false;
  const panel = subTab.closest('[role="tabpanel"]');
  if (panel) selectTab(document.getElementById(panel.getAttribute("aria-labelledby")), false);
  selectSubTab(subTab, false);
  return true;
}
openFromHash();
// Lands focus on the new view, so a keyboard user who follows a Related or Next link is not left in a hidden panel.
window.addEventListener("hashchange", () => {
  if (!openFromHash()) return;
  window.scrollTo({ top: 0 });
  document.getElementById("main").focus({ preventScroll: true });
});

/* ---------- command palette: jump to any view, path, concept, step or client ---------- */

const palette = document.getElementById("palette");
const paletteInput = document.getElementById("palette-input");
const paletteList = document.getElementById("palette-list");
const searchOpen = document.getElementById("search-open");
const tabFor = (name) => document.getElementById(`tab-${name}`);

// Brings an element into view inside its tab, opening every closed panel level on the way.
function reveal(target) {
  // Innermost panel first, then the rail panel that holds it.
  for (let panel = target.closest('[role="tabpanel"]'); panel; panel = panel.parentElement.closest('[role="tabpanel"]')) {
    const tab = document.getElementById(panel.getAttribute("aria-labelledby"));
    if (!tab) continue;
    if (tabs.includes(tab)) selectTab(tab, false);
    else if (subtabs.includes(tab)) selectSubTab(tab, false);
  }
  const details = target.closest("details");
  if (details) details.open = true;
  if (!target.hasAttribute("tabindex")) target.setAttribute("tabindex", "-1");
  target.scrollIntoView({ block: "start" });
  target.focus({ preventScroll: true });
}

function buildIndex() {
  const items = tabs.map((tab) => ({
    kind: "View", label: tab.textContent.replace(/^\d+/, ""), go: () => { selectTab(tab); window.scrollTo({ top: 0 }); }
  }));
  for (const subTab of subtabs) {
    const panel = subTab.closest('[role="tabpanel"]');
    const railTab = document.getElementById(panel.getAttribute("aria-labelledby"));
    items.push({
      kind: "Page", label: `${railTab.textContent.replace(/^\d+/, "")} — ${subTab.textContent.trim()}`,
      sub: subTab.dataset.aka || "",
      go: () => { selectTab(railTab, false); selectSubTab(subTab, false); window.scrollTo({ top: 0 }); }
    });
  }
  (function walk(nodes) {
    for (const node of nodes) {
      items.push({ kind: "Path", label: node.path + (node.kids ? "/" : ""), sub: [node.what, ...(node.cli || []), node.api].join(" "), go: () => showInPathAnatomy(node.path) });
      if (node.kids) walk(node.kids);
    }
  })(TREE);
  CONCEPTS.forEach((concept, i) => items.push({
    kind: "Concept", label: concept.title, sub: concept.summary,
    go: () => { selectTab(tabFor("concepts"), false); showConcept(i); conceptButtons[i].focus(); }
  }));
  FLOW.forEach((step, i) => items.push({
    kind: "Identity step", label: `${i + 1}. ${step.name}`, sub: step.what,
    go: () => { selectTab(tabFor("flow"), false); showFlowStep(i, flowButtons[i]); flowButtons[i].focus(); }
  }));
  WALK_STEPS.forEach((step, i) => items.push({
    kind: "Lab step", label: `${i}. ${step.title}`, sub: step.goal,
    go: () => reveal(walkList.children[i].querySelector("h2"))
  }));
  for (const pane of document.querySelectorAll("#cl-detail .cl-pane")) {
    items.push({
      kind: "Client", label: pane.querySelector("h2").textContent, sub: (pane.querySelector("p") || {}).textContent,
      go: () => { selectTab(tabFor("clients"), false); showClientPane(pane.id, true); }
    });
  }
  for (const pane of document.querySelectorAll("#cmd-detail .cl-pane")) {
    items.push({
      kind: "Command", label: pane.querySelector("h2").textContent, sub: (pane.querySelector("p") || {}).textContent,
      go: () => { selectTab(tabFor("commands"), false); showCommandPane(pane.id, true); }
    });
  }
  const statics = document.querySelectorAll('.panel :is(h2, h3):not(.view-title), .panel details.figure > summary');
  for (const head of statics) {
    if (head.closest(".explorer-detail, .walk-card, #columns, .view-foot")) continue;
    const isFig = head.tagName === "SUMMARY";
    items.push({
      kind: isFig ? "Diagram" : "Section", label: head.textContent.replace(/^Diagram: /, "").trim(),
      go: () => { if (isFig) head.closest("details").open = true; reveal(head); }
    });
  }
  return items;
}

let paletteItems = null;
let shown = [];
let active = 0;

function rank(item, words, q) {
  const label = item.label.toLowerCase();
  const hay = `${label} ${item.kind.toLowerCase()} ${(item.sub || "").toLowerCase()}`;
  if (!words.every((w) => hay.includes(w))) return -1;
  if (label.startsWith(q)) return 0;
  if (label.includes(q)) return 1;
  return words.every((w) => label.includes(w)) ? 2 : 3;
}

function renderPalette() {
  const q = paletteInput.value.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  shown = !q
    ? paletteItems.filter((item) => item.kind === "View")
    : paletteItems
      .map((item, i) => ({ item, i, r: rank(item, words, q) }))
      .filter((x) => x.r >= 0)
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .slice(0, 60)
      .map((x) => x.item);
  active = 0;
  if (!shown.length) {
    paletteList.replaceChildren(el("li", { class: "palette-empty", role: "presentation" }, `Nothing matches "${paletteInput.value.trim()}". Try a path segment such as approle or kv.`));
    paletteInput.removeAttribute("aria-activedescendant");
    return;
  }
  paletteList.replaceChildren(...shown.map((item, i) => {
    const opt = el("li", { class: "palette-opt", role: "option", id: `pal-${i}`, "aria-selected": "false" },
      el("span", { class: "label" }, item.label),
      el("span", { class: "kind" }, item.kind));
    opt.addEventListener("click", () => choose(i));
    opt.addEventListener("mousemove", () => { if (active !== i) setActive(i); });
    return opt;
  }));
  setActive(0);
}

function setActive(i) {
  const opts = paletteList.querySelectorAll(".palette-opt");
  if (!opts.length) return;
  active = (i + opts.length) % opts.length;
  opts.forEach((o, j) => o.setAttribute("aria-selected", String(j === active)));
  paletteInput.setAttribute("aria-activedescendant", opts[active].id);
  opts[active].scrollIntoView({ block: "nearest" });
}

function choose(i) {
  const item = shown[i];
  if (!item) return;
  palette.close();
  item.go();
}

function openPalette() {
  if (palette.open) return;
  if (!paletteItems) paletteItems = buildIndex();
  paletteInput.value = "";
  renderPalette();
  palette.showModal();
  paletteInput.focus();
}

paletteInput.addEventListener("input", renderPalette);
paletteInput.addEventListener("keydown", (event) => {
  if (event.key === "ArrowDown") { event.preventDefault(); setActive(active + 1); }
  else if (event.key === "ArrowUp") { event.preventDefault(); setActive(active - 1); }
  else if (event.key === "Enter") { event.preventDefault(); choose(active); }
});
// A click on the backdrop lands on the dialog itself.
palette.addEventListener("click", (event) => { if (event.target === palette) palette.close(); });

document.addEventListener("keydown", (event) => {
  const typing = event.target.closest("input, textarea, [contenteditable]");
  if ((event.key === "k" || event.key === "K") && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    openPalette();
  } else if (event.key === "/" && !typing && !palette.open) {
    event.preventDefault();
    openPalette();
  }
});

if (/Mac|iPhone|iPad/.test(navigator.platform)) searchOpen.querySelector("kbd").textContent = "\u2318 K";
searchOpen.addEventListener("click", openPalette);
searchOpen.hidden = false;
