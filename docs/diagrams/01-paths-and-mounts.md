# Paths and mounts

Diagrams for the glossary terms in [CONTEXT.md](../../CONTEXT.md). Run `python3 docs/diagrams/render.py` to put them into `index.html`.

## 1. Splitting a path into mount, engine API and name

A path has three parts: the mount, what the mount exposes, and the name. The first segment picks the mount. The mount's engine reads the rest. The two examples show a static secret and a dynamic secret.

<!-- diagram: dgm0 -->
```mermaid
flowchart TB
  subgraph kv["Static secret"]
    direction TB
    P1(["secret/data/app/db"]):::start --> M1["<b>Mount</b> secret/<br/>the KV secrets engine"]:::mount
    P1 --> E1["<b>Engine API</b> data/<br/>read or write the value"]:::api
    P1 --> N1["<b>Name</b> app/db<br/>the secret stored there"]:::name
  end
  subgraph db["Dynamic secret"]
    direction TB
    P2(["database/creds/readonly"]):::start --> M2["<b>Mount</b> database/<br/>the database secrets engine"]:::mount
    P2 --> E2["<b>Engine API</b> creds/<br/>make credentials with a lease"]:::api
    P2 --> N2["<b>Name</b> readonly<br/>the role that defines them"]:::name
  end
  kv ~~~ db
```

## 2. Routing a request to a mount

Vault checks the token before it routes the request. Login paths are the exception: they need no token, because they are how you get one. If the policy allows the request, the first segment of the path picks the component that handles it.

<!-- diagram: dgm2 -->
```mermaid
flowchart TD
  R(["Request: method and path<br/>for example GET secret/data/app/db"]):::start --> L{{"Is it a login path?<br/>auth/#lt;method#gt;/login"}}:::decide
  L -->|"yes: no token needed"| AM["The auth method checks the credentials"]:::step
  AM --> TOK(["Vault returns a token"]):::ok
  L -->|"no"| T{{"Do the token's policies allow<br/>this capability on this path?"}}:::decide
  T -->|"no"| DENY(["permission denied"]):::deny
  T -->|"yes"| Q{{"Which mount does<br/>the path start with?"}}:::decide
  Q -->|"sys/"| S["<b>System backend</b><br/>policies, mounts, auth methods, leases"]:::mount
  Q -->|"auth/#lt;method#gt;/"| A["<b>Auth method</b><br/>its roles, users and settings"]:::mount
  Q -->|"secret/, database/, ..."| E["<b>Secrets engine</b> at that mount<br/>handles the rest of the path"]:::mount
```

## 3. What "role" means on each mount

A role is a named configuration. Its meaning depends on the mount it sits on. Always name the mount when you say "role".

<!-- diagram: dgm3 -->
```mermaid
flowchart LR
  R(["A role is a named<br/>configuration on a mount"]):::start --> AR["<b>AppRole role</b><br/>auth/approle/role/name"]:::mount
  R --> DD["<b>Database role</b><br/>database/roles/name"]:::mount
  R --> DS["<b>Database static role</b><br/>database/static-roles/name"]:::mount
  AR -->|"defines how an app logs in"| AR2["auth/approle/login<br/>returns a token"]:::ok
  DD -->|"defines how a new user is made"| DD2["database/creds/name<br/>returns a new user, with a lease"]:::ok
  DS -->|"rotates an existing user's password"| DS2["database/static-creds/name<br/>returns the current password, no lease"]:::ok
```
