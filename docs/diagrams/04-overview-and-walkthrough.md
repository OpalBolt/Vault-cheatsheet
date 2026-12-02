# Vault overview and walkthrough diagrams

## 1. How the concepts fit together

The map has three rows, read from top to bottom: who is calling, what the token may do, and where the secret comes from. Each box is one concept from the list below.

<!-- diagram: dgm10 -->
```mermaid
flowchart TB
  subgraph who["1. Who is calling"]
    direction LR
    CALLER(["Caller<br/>person or app"]):::start -->|"logs in to"| AUTH["<b>Auth method and role</b><br/>auth/approle/"]:::step
    AUTH -->|"matches an"| ENTITY["<b>Entity and alias</b><br/>one record per person or machine"]:::step
  end
  subgraph may["2. What it may do"]
    direction LR
    TOKEN["<b>Token</b><br/>has a lease, sent on every request"]:::step -->|"carries"| POLICY["<b>Policy</b><br/>capabilities on paths"]:::decide
    POLICY -->|"allows or denies"| PATH["<b>Path</b><br/>mount/what/name"]
    TOKEN -->|"owns"| CUBBY["<b>Cubbyhole</b><br/>the token's private storage"]
  end
  subgraph where["3. Where the secret comes from"]
    direction LR
    MOUNT["<b>Mount</b><br/>attaches a secrets engine"]:::mount -->|"KV stores a"| STATIC["<b>Static secret</b><br/>secret/data/app"]:::ok
    MOUNT -->|"database makes a"| DYN["<b>Dynamic secret and lease</b><br/>database/creds/app"]:::ok
  end
  who -->|"login issues a token with the role's and the entity's policies"| may
  may -->|"the path starts with a mount"| where
```

## 2. How to discover anything in Vault

Use these commands to find a path before you guess one. The four rows are the four steps of the recipe above.

<!-- diagram: dgm11 -->
```mermaid
flowchart TB
  subgraph r1["1. Find the mount"]
    direction LR
    START(["Need to find something"]):::start --> LIST["<b>vault secrets list</b><br/><b>vault auth list</b><br/>skip if you know the mount"]:::step
  end
  subgraph r2["2. List its paths"]
    direction LR
    DESC["<b>vault path-help mount/</b><br/>what the mount offers"]:::step --> BROWSE["<b>vault list mount/path</b><br/>what exists under a path"]:::step
  end
  subgraph r3["3. Read the fields of one path"]
    direction LR
    FIELDS["<b>vault path-help mount/path</b><br/>the fields it takes"]:::step --> CMDHELP["<b>vault #lt;command#gt; -help</b><br/>flags and examples"]:::step
  end
  subgraph r4["4. Run it and check the request"]
    direction LR
    RUN(["Run the command"]):::ok -.->|"-output-curl-string"| CURL["shows the HTTP method and path"]:::note
    RUN -.->|"-output-policy"| POL["prints the policy rule it needs"]:::note
  end
  r1 --> r2 --> r3 --> r4
```

## 3. The lab walkthrough, step by step

Each row is one phase of the lab. Do the rows from top to bottom. The optional extras add entity policies and dynamic database credentials.

<!-- diagram: dgm12 -->
```mermaid
flowchart TB
  subgraph prep["Store and protect a secret (as root)"]
    direction LR
    S0(["0. Start the dev server"]):::start --> S1["1. Look around<br/>mounts, auth methods"]:::step --> S2["2. Store a secret<br/>secret/data/app/db"]:::step --> S3["3. Write a policy<br/>sys/policies/acl/app-read"]:::step
  end
  subgraph ident["Give the app an identity (as root)"]
    direction LR
    S4["4. Enable AppRole<br/>auth/approle/"]:::step --> S5["5. Create a role<br/>auth/approle/role/web"]:::step --> S6["6. Get the role ID<br/>and secret ID"]:::step --> S7["7. Create an entity<br/>and an alias"]:::step
  end
  subgraph app["Act as the app"]
    direction LR
    S8["8. Log in<br/>auth/approle/login"]:::step --> S9(["9. Use the secret<br/>one read allowed, one denied"]):::ok
  end
  subgraph opt["Optional extras"]
    direction LR
    S10["10. Entity policies<br/>identity/entity/id"]:::note ~~~ S11["11. Dynamic DB credentials<br/>database/creds/app, needs Docker"]:::note --> S12["12. Rotate the root credential<br/>database/rotate-root/pg"]:::note
  end
  S13(["13. Clean up: revoke the token and leases, stop the server"]):::start
  prep --> ident --> app --> opt --> S13
```
