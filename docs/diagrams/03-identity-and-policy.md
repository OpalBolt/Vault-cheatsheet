# Identity and policy diagrams

## 1. Identity to access, step by step

The eight numbered boxes match the eight step buttons in the Identity to access tab. Login happens once and gives the caller a token. Every request after that sends the token, and Vault checks its policies.

<!-- diagram: dgm7 -->
```mermaid
flowchart LR
  subgraph login["Login: once"]
    direction TB
    C(["<b>1. Caller</b><br/>holds a role ID and secret ID"]):::start -->|"write auth/approle/login"| AM["<b>2. Auth method</b><br/>auth/approle/ checks the credentials"]:::step
    AM -->|"finds the"| AL["<b>3. Alias</b><br/>this login in this auth method"]:::step
    AL -->|"belongs to"| EN["<b>4. Entity</b><br/>one record per person or machine"]:::step
  end
  TK["<b>5. Token</b><br/>role policies + entity policies<br/>has a lease"]:::step
  subgraph req["Every request"]
    direction TB
    PO["<b>6. Policies</b><br/>default, app-read"]:::step --> AP{{"<b>7. Allowed path?</b><br/>a rule matches the path<br/>and grants the capability"}}:::decide
    AP -->|"yes"| SE(["<b>8. Secret / engine</b><br/>returns the value"]):::ok
    AP -->|"no"| DN(["permission denied"]):::deny
  end
  login -->|"issues"| TK
  TK -->|"sent on each request"| req
```

## 2. Entity and alias model

One entity can have aliases in several auth methods. Whichever way the caller logs in, the token gets the policies of the auth method's role or user plus the policies of the entity. Policies attach to tokens, never to secrets.

<!-- diagram: dgm8 -->
```mermaid
flowchart LR
  subgraph logins["Login identities"]
    direction TB
    A1["<b>AppRole</b><br/>role ID of alice's script<br/>token_policies: app-read"]:::mount
    A2["<b>userpass</b><br/>username alice<br/>token_policies: default"]:::mount
  end
  A1 -->|"alias"| E["<b>Entity</b> alice<br/>one record, many logins<br/>entity policies"]:::step
  A2 -->|"alias"| E
  E -->|"login issues"| T(["<b>Token</b><br/>login method's policies<br/>+ entity policies"]):::ok
  T -->|"policies checked on each request"| S["<b>Secret</b><br/>secret/data/app/db<br/>has no policy of its own"]:::note
```

## 3. Policy evaluation for a request

Vault gathers every policy on the token. Rules for the same path are merged, and the most specific matching path wins. If no rule allows the request, Vault denies it (default deny). `deny` always wins.

<!-- diagram: dgm9 -->
```mermaid
flowchart TD
  R(["Request: read secret/data/app/db"]):::start --> P["Gather every policy on the token<br/>default, app-read"]:::step
  P --> M{{"Does any rule's path<br/>match the request path?"}}:::decide
  M -->|"no"| D(["Deny: permission denied"]):::deny
  M -->|"yes"| W["Use the most specific matching path<br/>merge its rules from all policies"]:::step
  W --> DC{{"Does the rule list deny?"}}:::decide
  DC -->|"yes"| D
  DC -->|"no"| C{{"Does it grant read?"}}:::decide
  C -->|"no"| D
  C -->|"yes"| A(["Allow: the engine handles the request"]):::ok
```
