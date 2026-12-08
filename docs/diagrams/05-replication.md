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

A DR secondary cannot take over by itself. An operator makes a batch token ahead of time and keeps it safe. After a failure, the operator uses it to generate a DR operation token on the secondary with a quorum of key holders, promotes the secondary, then repoints clients. Performance secondaries that followed the old primary must be updated to follow the new one.

<!-- diagram: dgm16 -->
```mermaid
flowchart TB
  A["Primary fails"]:::deny --> B{"Can the primary<br/>come back soon?"}:::decide
  B -- "yes" --> W["Wait and repair"]:::note
  B -- "no" --> T["Generate a DR operation token<br/>with the batch token and a key quorum"]:::step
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

## 6. Building the MVP DR pair

Cluster A is the primary and cluster B is its DR secondary. Enable replication first. Make the batch token only after replication works, because the policy and the token role copy to B.

<!-- diagram: dgm18 -->
```mermaid
flowchart TB
  A1["On A: enable DR primary<br/>sys/replication/dr/primary/enable"]:::step --> A2["On A: create a secondary token<br/>sys/replication/dr/primary/secondary-token"]:::step
  A2 --> B1["On B: enable DR secondary with that token<br/>B's data and keys are replaced by A's"]:::step
  B1 --> C{"B is ready and<br/>stream-wals?"}:::decide
  C -- "no" --> F["Check ports 8200 and 8201<br/>and primary_cluster_addr"]:::deny
  F --> C
  C -- "yes" --> A3["On A: write the policy and token role<br/>dr-secondary-promotion, failover-handler"]:::step
  A3 --> A4["On A: mint a batch token"]:::step
  A4 --> S["Store it outside A and B<br/>and replace it before the TTL ends"]:::note
  S --> R["Rehearse a failover"]:::ok
```

## 7. Failing over to the DR secondary

Vault never promotes B by itself. A person decides that A is really down, then generates a DR operation token on B and promotes B. If A is still running, demote A first.

<!-- diagram: dgm19 -->
```mermaid
flowchart TB
  S(["A is unreachable"]):::deny --> Q{"Is A really down?<br/>Check from more than one network"}:::decide
  Q -- "no, a network fault" --> W["Do not promote<br/>Fix the link"]:::note
  Q -- "yes" --> T["Get the batch token<br/>from its store"]:::step
  T --> X{"Is the token<br/>still valid?"}:::decide
  X -- "no" --> BG["Last resort: enable unauthenticated access<br/>for generate-operation-token on B, then SIGHUP"]:::deny
  X -- "yes" --> G["On B: generate a DR operation token<br/>a quorum of key holders enters key shares"]:::step
  BG --> G
  G --> P["On B: promote<br/>dr_operation_token=..."]:::step
  P --> R["Repoint clients to B<br/>DNS or load balancer"]:::step
  R --> D["Delete the DR operation token<br/>Mint a new batch token on B"]:::step
  D --> O["B is the primary<br/>No DR secondary until A rejoins"]:::ok
```

## 8. Failing back to the original primary

A comes back and still thinks it is the primary. Keep it away from clients until it is demoted. Rejoining A needs no storage wipe. Staying on B is a valid end state.

<!-- diagram: dgm20 -->
```mermaid
flowchart TB
  S(["A comes back<br/>B is the primary"]):::start --> I["Keep A off the client path"]:::note
  I --> A1["On A: demote<br/>sys/replication/dr/primary/demote"]:::step
  A1 --> B1["On B: create a secondary token for A"]:::step
  B1 --> A2["On A: generate a DR operation token<br/>then update-primary with token and dr_operation_token"]:::step
  A2 --> Y{"A is in sync?<br/>stream-wals, WALs caught up"}:::decide
  Y -- "no" --> A2w["Wait"]:::note
  A2w --> Y
  Y -- "yes" --> M{"Move the primary<br/>back to A?"}:::decide
  M -- "no" --> E1["Stay on B<br/>A is the DR secondary"]:::ok
  M -- "yes" --> B2["On B: demote"]:::step
  B2 --> A3["On A: generate a DR operation token<br/>then promote"]:::step
  A3 --> A4["On A: create a secondary token for B"]:::step
  A4 --> B3["On B: generate a DR operation token<br/>then update-primary"]:::step
  B3 --> R["Repoint clients to A"]:::step
  R --> D["Delete the DR operation tokens<br/>Mint a new batch token"]:::step
  D --> E2["A is the primary again<br/>B is the DR secondary"]:::ok
```
