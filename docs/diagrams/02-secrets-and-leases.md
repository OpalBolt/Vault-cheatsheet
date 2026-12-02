# Secrets and leases

## 1. Which kind of secret to use

Pick the path by asking whether Vault generates the value and who changes it.

<!-- diagram: dgm4 -->
```mermaid
flowchart TD
  Start(["Need a secret for an app or user"]):::start --> Gen{{"Does Vault generate the value?"}}:::decide
  Gen -->|"no: a person or system stores it"| Static["<b>Static secret</b> in KV v2<br/>secret/data/name"]:::step
  Gen -->|"yes"| Existing{{"Should Vault rotate the password<br/>of an existing database user?"}}:::decide
  Existing -->|"yes"| SRole["<b>Static role</b><br/>database/static-creds/name"]:::step
  Existing -->|"no: make a new user each time"| DRole["<b>Dynamic secret</b><br/>database/creds/role"]:::step
  Static --> StaticWho["You write a new version to change it<br/>Lease: none"]:::note
  SRole --> SRoleWho["Vault rotates it on rotation_period<br/>Lease: none"]:::note
  DRole --> DRoleWho["Vault makes a new user on each read<br/>Lease: yes, revoked at the end"]:::note
```

## 2. Lifecycle of a dynamic secret lease

A caller reads a dynamic secret and gets a lease. Renewing extends it up to `max_ttl`. The lease ends by expiry or by revoke. Either way, Vault deletes the dynamic secret.

<!-- diagram: dgm5 -->
```mermaid
flowchart TD
  Req(["Caller reads database/creds/role"]):::start --> Issue["Vault creates a database user<br/>and a lease: lease_id, lease_duration"]:::step
  Issue --> Use["Caller uses the username and password"]:::step
  Use --> Choice{{"What happens next?"}}:::decide
  Choice -->|"still needed"| Renew["vault lease renew lease_id"]:::step
  Renew -->|"extended"| Use
  Renew -.->|"max_ttl reached"| Expire
  Choice -->|"nobody renews it"| Expire["The lease reaches its TTL"]:::note
  Choice -->|"an operator ends it now"| Revoke["vault lease revoke lease_id"]:::step
  Expire --> Delete(["Vault deletes the database user<br/>the credentials stop working"]):::deny
  Revoke --> Delete
```

## 3. KV v2 versions: write, delete, undelete, destroy

Each write adds a version. A soft delete hides a version and can be undone. Destroy removes the data for good. The KV v2 table lists the API path behind each command.

<!-- diagram: dgm6 -->
```mermaid
flowchart LR
  Put(["vault kv put"]):::start -->|"each write adds a version"| Live["<b>Live version</b><br/>vault kv get returns the latest<br/>-version=N returns an older one"]:::ok
  Live -->|"vault kv delete"| Soft["<b>Soft-deleted</b><br/>hidden, data kept"]:::decide
  Soft -->|"vault kv undelete"| Live
  Soft -->|"vault kv destroy"| Gone(["<b>Destroyed</b><br/>data removed for good"]):::deny
  Live -->|"vault kv destroy"| Gone
  Live -->|"vault kv metadata delete"| All(["<b>Whole secret removed</b><br/>every version and setting"]):::deny
```
