# Architecture and data model

```mermaid
flowchart LR
  Open["Published country-level observations"] --> Snapshot["Pinned UTC snapshot"]
  User["Declared virtual offers and jobs"] --> Rules["Deterministic matcher"]
  Rules --> Advisory["Advisory decision and rejected-option reasons"]
  Snapshot --> Retrospective["Observed context after decision"]
  Advisory --> Retrospective
  Advisory --> Store["Browser session ledger or local SQLite"]
  Store --> Outbox["Bounded local SQLite outbox"]
```

```mermaid
erDiagram
  ACCEPTED_OFFERS ||--o{ HOLDS : documents
  REQUESTS ||--o| HOLDS : reserves
  REQUESTS ||--|| OUTBOX : records
  REQUESTS {
    int seq PK
    string key UK
    int as_of
    string fingerprint
    string decision
  }
  ACCEPTED_OFFERS {
    string id PK
    string declaration
  }
  HOLDS {
    string key PK
    string offer_id FK
    int expires
    int starts
    int ends
    int watts
    int units
  }
  OUTBOX {
    string key PK
    int attempts
    string status
  }
```

Under SQLite, `BEGIN IMMEDIATE` serializes the decision, audit and outbox write.
The sequential primary key orders accepted inputs; the unique key handles repeats
and detects conflicting payloads. The immutable declaration registry fixes
provenance. An expiry index supports filtering active holds and a status index
supports bounded outbox scans. The MVP replays the complete ordered decision
log to preserve audit semantics; replace that scan with validated snapshots
and indexed active-hold reads before larger workloads.

Queue delivery is at least once after interruption and carries the same key.
Consumers must be idempotent and must not perform physical actions. Pending
work is bounded to 100 events and drains in batches up to 20. After three
local handler failures an item is dead-lettered. Stale new ledger times
are rejected; a delayed duplicate can retrieve its original answer. The browser
uses synchronous in-memory state and a JSON audit export; SQLite is for offline
integration and concurrency verification, not wired to the public site.
