# Architecture

```mermaid
flowchart LR
  SMARD["SMARD day-ahead prices via Energy-Charts"] --> Book["Pinned UTC price book"]
  Charts["Energy-Charts renewable share"] --> Context["Pinned hourly context"]
  User["Declared draw, ceiling, and window"] --> Match["Deterministic matcher"]
  Book --> Match
  Match --> Decision["Lowest published energy cost"]
  Context --> Retro["Retrospective share, after the decision"]
  Decision --> Retro
  Decision --> Ledger["Browser ledger or local SQLite"]
```

```mermaid
erDiagram
  PLANNING ||--o{ REQUESTS : pins
  REQUESTS ||--o| HOLDS : records
  REQUESTS ||--|| OUTBOX : queues
  PLANNING {
    int id PK
    int ceiling_watts
    string book_sha256
  }
  REQUESTS {
    int seq PK
    string key UK
    int as_of
    string fingerprint
    string decision
  }
  HOLDS {
    string key PK
    string region
    int expires
    int starts
    int ends
    int watts
    int nano_eur
  }
  OUTBOX {
    string key PK
    int attempts
    string status
  }
```

The price book is a pinned array of integer milli-EUR/MWh, one per UTC hour, for DE-LU and France. A request names a draw in watts, a half-open UTC window, a duration, and the zones it may use. The matcher scans every contiguous run that fits the deadline and the book, rejects a run whose hours would push the planning ceiling over, and keeps the lowest sum of `price × watts`. Equal sums keep the earlier start, then DE before FR.

Renewable share is read only after that choice, and only when the snapshot covers the same hours. The browser shows it as a retrospective mean.

Under SQLite, `BEGIN IMMEDIATE` serializes the decision, the audit row, and the outbox insert. The planning row freezes the ceiling and the price-book digest on the first decision. Pending outbox rows are capped at 100 and drain in batches of at most 20. A handler that throws three times dead-letters the row. Delivery is at least once and carries the same key; a consumer must be idempotent and must not place a bid or start electrical work.

The public site uses the in-memory ledger and a JSON audit. SQLite is for the local concurrency check, not the Pages deployment. The static files use relative URLs so the same build works at `/` and at `/powermatch/`.
