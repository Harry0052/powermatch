# Security

PowerMatch has no accounts, no server, and no secrets. The public site is a static file set. The only state is the ledger in your browser, or a SQLite file you create locally.

Report a vulnerability privately to the repository owner. Please include the version and a minimal audit JSON if the bug is in replay. Do not open a public issue that contains a secret, a site address that is not already public, or private customer data.

The outbox is a local queue for tests. Do not point it at a control system, a market, or a payment API. Use a supported Node.js 24 release for the command-line tools.
