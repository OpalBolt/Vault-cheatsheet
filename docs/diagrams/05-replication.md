# Replication

Diagrams for the Replication tab. Replication is a Vault Enterprise feature. Run `python3 docs/diagrams/render.py` to put them into `index.html`.

## 1. Two kinds of replication

Performance replication spreads load: secondaries answer reads for clients, and forward writes to the primary. Disaster recovery (DR) replication is a warm standby: it copies nearly everything, including tokens and leases, but serves no client requests until you promote it.

<!-- diagram: dgm13 -->
```mermaid
flowchart LR
  subgraph perf["Performance replication"]
    direction LR
    PP["Primary"]:::start -- "config, secrets, policies<br/>not local mounts" --> PS["Performance secondary<br/>serves reads and logins"]:::ok
    PS -. "forwards writes" .-> PP
  end
  subgraph dr["DR replication"]
    direction LR
    DP["Primary"]:::start -- "everything, including<br/>tokens and leases" --> DS["DR secondary<br/>no client requests"]:::deny
  end
  perf ~~~ dr
```

## 2. MVP setup

One three-node Raft cluster carries the traffic. A second three-node cluster in another site is a DR secondary. Clients only talk to the primary. If the primary site is lost, an operator promotes the DR secondary and repoints clients.

<!-- diagram: dgm14 -->
```mermaid
flowchart LR
  C(["Clients"]):::start
  subgraph a["Site A: primary cluster"]
    direction TB
    A1["Active node"]:::ok
    A2["Standby"]:::step
    A3["Standby"]:::step
  end
  subgraph b["Site B: DR secondary"]
    direction TB
    B1["Active node"]:::note
    B2["Standby"]:::note
    B3["Standby"]:::note
  end
  C --> A1
  A1 -- "DR replication" --> B1
  A1 --- A2
  A1 --- A3
  B1 --- B2
  B1 --- B3
```

## 3. Recommended setup

A five-node Raft primary spreads over three availability zones, so one zone can fail without losing quorum. Each region has a performance secondary that serves its local clients. Every primary and performance secondary has its own DR secondary in a different site. Each cluster auto-unseals with a cloud KMS or HSM. Regional data sits on local mounts or behind a paths filter.

<!-- diagram: dgm15 -->
```mermaid
flowchart TB
  subgraph r1["Region 1"]
    direction TB
    P["Primary cluster<br/>5 Raft nodes, 3 AZs"]:::start
    D1["DR secondary of primary"]:::note
  end
  subgraph r2["Region 2"]
    direction TB
    S2["Performance secondary<br/>local mounts, paths filter"]:::ok
    D2["DR secondary of region 2"]:::note
  end
  subgraph r3["Region 3"]
    direction TB
    S3["Performance secondary<br/>local mounts, paths filter"]:::ok
    D3["DR secondary of region 3"]:::note
  end
  C1(["Clients R1"]):::step --> P
  C2(["Clients R2"]):::step --> S2
  C3(["Clients R3"]):::step --> S3
  P -- "performance" --> S2
  P -- "performance" --> S3
  P -- "DR" --> D1
  S2 -- "DR" --> D2
  S3 -- "DR" --> D3
```

## 4. Promoting a DR secondary

A DR secondary cannot take over by itself. An operator creates a DR operation batch token ahead of time and keeps it safe. After a failure, the operator uses it to promote the secondary, then repoints clients. Performance secondaries that followed the old primary must be updated to follow the new one.

<!-- diagram: dgm16 -->
```mermaid
flowchart TB
  A["Primary fails"]:::deny --> B{"Can the primary<br/>come back soon?"}:::decide
  B -- "yes" --> W["Wait and repair"]:::note
  B -- "no" --> T["Use the DR operation batch token<br/>made before the failure"]:::step
  T --> P["Promote the DR secondary<br/>sys/replication/dr/secondary/promote"]:::step
  P --> R["Repoint clients<br/>DNS or load balancer"]:::step
  R --> U["Update performance secondaries<br/>to follow the new primary"]:::step
  U --> O["New primary serves traffic"]:::ok
```

## 5. A request on a performance secondary

A performance secondary answers reads from its own copy. A write to replicated data goes to the primary first, and the secondary gets the result back through replication. A local mount is different: its reads and writes stay on this cluster and never reach the primary.

<!-- diagram: dgm17 -->
```mermaid
flowchart TB
  Q(["Client request<br/>to a performance secondary"]):::start --> K{"What is the path?"}:::decide
  K -- "read of replicated data" --> L["Answered locally"]:::ok
  K -- "write to a local mount" --> L2["Stored on this cluster only"]:::ok
  K -- "write to replicated data" --> F["Forwarded to the primary"]:::api
  F --> W["Primary writes and replicates it back"]:::step
```
