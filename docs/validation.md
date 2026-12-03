# Validation and claims

This is deterministic feasibility over user-declared virtual contracts, not a
forecast or dispatch simulator. No observed grid data is fitted to, or treated
as, virtual site capacity. A conventional RMSE is not meaningful without
verified real offers, which are expressly outside scope.

- Ingestion compares timestamps, step counts, digests and denominators to the
  original source, and does not impute gaps.
- Workload qualification checks half-open hour slots, total declared watts, and
  resource units separately. The independent checker counts zero overallocations
  on the tested contention case. The SQLite stress test uses independent worker
  connections and confirms exactly one accepted hold.
- The numeric 9 kW/12 kW fixture is taken from the behavior mandated by the
  acceptance specification, not a real-world capacity measurement.
- A look-ahead test changes the entire future historical context while checking
  that the accepted hold remains identical. Retrospective context is attached
  only after selection; no predictive or financial results are claimed.
- The audit preserves selected and rejected reasons and enough immutable
  evidence to replay browser requests. It is not a market record.
