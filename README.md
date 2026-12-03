# PowerMatch

**[Try the public PowerMatch sandbox](https://powermatch-replay.harrymalhi.chatgpt.site/)**

An offline, advisory matcher for time-limited compute offers. Set virtual
power and accelerator limits, submit a job, and review why each candidate was
selected or rejected. Compare competing holds and download the decision audit.

Run `npm run demo` with Node 24 and Python 3, then open
[localhost:8863](http://127.0.0.1:8863). No package install or paid API is needed.
Run `npm test` for coverage and SQLite contention verification.

## How to use it

1. Pick a November 2024 replay day and declare limits for the two virtual sites.
2. Choose region, requested watts/units, duration and deadline.
3. Evaluate. Change the request key to submit another request against the same
   ledger. Reuse the same key for an exact retry. Advance the as-of hour to
   observe hold expiry; the prior decision remains in the audit.
4. Download the audit or reset. Nothing reaches a grid, provider or marketplace.
   Verify an exported audit with `node scripts/replay.ts path/to/powermatch-audit.json`.

Real [Fraunhofer Energy-Charts observations](docs/data-sources.md) provide
historical country-level electricity context. They cannot establish the
amount of power available for any site or serve as a forecast. Offers are
user-declared assumptions, not sourced records.

See [architecture](docs/ARCHITECTURE.md), [validation](docs/validation.md),
[foundation choices](docs/foundation.md) and [contributing](CONTRIBUTING.md).
The code is [MIT licensed](LICENSE); the public data is
[CC BY 4.0](THIRD_PARTY_NOTICES.md). The included Pages workflow is an optional
mirror once a GitHub repository is available and Pages Actions is enabled.
