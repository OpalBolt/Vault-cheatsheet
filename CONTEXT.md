# Vault Cheat Sheet

A learning aid that explains how HashiCorp Vault paths, roles, identities, policies and secrets fit together, and how a real server is run: hardening, upgrades, lease lengths, privileges and lockout. Target: Vault Associate-level understanding, starting on a local dev server, with Enterprise/HCP differences marked.

## Language

### Paths and mounts

**Path**:
The address of anything in Vault's API, shaped `<mount>/<what the mount exposes>/<name>`. `vault read`, `vault write` and `vault kv get` all call the same API with different paths.
_Avoid_: URL, endpoint

**Mount**:
A prefix where Vault attaches a secrets engine or auth method. Everything under the prefix belongs to that engine or method.
_Avoid_: Backend, folder

**System backend (`sys/`)**:
Vault's own admin API: policies, mounts, auth methods, tokens, leases.

### Where secrets come from

**Secrets engine**:
A component mounted at a path that stores or generates secrets (`secret/` for KV, `database/`, `pki/`, `aws/`).
_Avoid_: Secret backend

**Static secret**:
A secret a human or system stores and reads back unchanged (KV).

**Static role**:
A database role under `database/static-roles/<name>` that points at an existing user. Vault rotates that user's password on `rotation_period`. Read the current password with `database/static-creds/<name>`; it has no lease.
_Avoid_: Static secret (the password changes, so it is not stored unchanged).

**Dynamic secret**:
A secret Vault generates on request, with a lease, from a role (`database/creds/<role>`).
_Avoid_: Generated secret

**Lease**:
The time-limited right to use a dynamic secret or token, which Vault can renew or revoke.

### Who is calling

**Auth method**:
A component mounted under `auth/` that checks who a caller is and issues a token (`auth/approle/`, `auth/userpass/`).
_Avoid_: Login backend

**Token**:
The credential a caller presents on every request. It carries policies and has a lease.

**Entity**:
Vault's single record of one person or machine, which can be reached through several auth methods.
_Avoid_: User, account

**Alias**:
The link between an entity and one login identity in one auth method.

### What the caller may do

**Policy**:
A named set of rules granting capabilities (read, create, update, delete, list) on paths. Policies are attached to tokens, never to secrets.
_Avoid_: ACL, permission

**Root token**:
A token carrying the built-in root policy: it can do anything and may never expire. Made at init, by another root token, or by generate-root.
_Avoid_: Admin token, master token

### Roles

**Role**:
A named configuration stored on an engine or auth method at `<mount>/role(s)/<name>`. Its meaning depends on the mount: an AppRole role defines how an app logs in, a database role defines how dynamic credentials are created; a static role (`database/static-roles/`) manages the password of an existing user.
_Avoid_: Using "role" without naming the mount

### Clients

**Client**:
Anything that calls Vault's HTTP API with a token: the CLI, the UI, an SDK, Vault Agent, a CI plugin.

**Auto-auth**:
The Vault Agent and Vault Proxy feature that logs in with an auth method, keeps the token renewed and writes it to a sink.

**Vault Agent**:
The `vault` binary run next to an app. It does auto-auth and renders secrets into files or env vars, so the app does not call Vault.

**Vault Proxy**:
The `vault` binary run next to an app as an API proxy. It does auto-auth and adds the token to the app's requests. It does not render templates.

### Surviving failures

**Resilience**:
The property of a Vault deployment that survives failure at three scales: node loss (HA), site loss (DR replication) and read load (performance replication).
_Avoid_: Reliability, redundancy

**High availability (HA)**:
Vault running as an integrated-storage (raft) cluster that elects a leader and fails over when a peer is lost. It covers node loss; site loss needs DR replication.
_Avoid_: Failover, clustering

**Autopilot**:
The Raft subsystem that manages cluster membership: it stabilises joining servers, removes dead ones and (Enterprise) walks the cluster to a new Vault version. On by default since Vault 1.7.

### Watching Vault

**Audit device**:
A mount that records every request and response Vault handles, for the security trail. What it writes is the audit log.
_Avoid_: Audit log, logging backend

**Server log**:
Vault's own operational output (levels: error, warn, info, …), where elections, unseal events and failures appear. Not the security trail.
_Avoid_: Audit log, application log

**Telemetry**:
Vault's built-in metrics stream — counters and gauges per subsystem — exposed at `sys/metrics` for Prometheus or statsd.
_Avoid_: Monitoring, tracing

**Baseline**:
A recorded snapshot of a server's normal load metrics, kept so that deviations have something to be measured against.
_Avoid_: Benchmark, profile

### Guardrails

**Quota**:
A named rule that caps a resource: requests per interval or leases in use. The most specific quota matching a request applies.
_Avoid_: Limit, throttle

**Rate-limit quota**:
A quota that caps requests on a path, namespace or the whole server. Included in open source Vault.
_Avoid_: Rate limit, request limit

**Lease-count quota**:
A quota that caps leases in use at once. Vault Enterprise only.

**User lockout**:
Vault's pause on credential checks for one user after repeated failed logins. On by default for userpass, ldap and approle.
_Avoid_: Account lock, brute-force protection

### Enterprise/HCP only

**Namespace**:
An isolated Vault tenant with its own mounts, policies and auth methods. Not in open source Vault.

**Primary cluster**:
The cluster that accepts writes to replicated data and copies them to its secondaries. Enterprise only.

**DR secondary**:
A warm standby of a primary. It copies everything, including tokens and leases, serves no client requests, and takes over only when an operator promotes it.

**Performance secondary**:
A cluster that copies the primary's replicated data and serves client reads and logins. It forwards writes to the primary.

**Local mount**:
A mount enabled with `-local`. Its data stays on the cluster where it was created and does not copy to performance secondaries. DR secondaries still copy it.

**Paths filter**:
A rule on the primary, set per performance secondary, that lists the mounts and namespaces that secondary may (`allow`) or may not (`deny`) receive. DR secondaries do not support it.
