# Foundation decisions

- **Node.js 24**: native TypeScript stripping and the built-in test runner keep the project free of installed packages. Stripping types is not a type-checker.
- **SQLite** via `node:sqlite`: one local file and a serializable writer, with no extra native module. The public site does not open a database.
- **Pinned JSON, not a live call**: the browser reads `web/data/prices.json` and `web/data/context.json` from the same origin. The demo stays static and works from GitHub Pages.
- **Integer milli-EUR/MWh and integer watts**: the cost sum stays inside `Number.isSafeInteger`. Display code prints the exact nano-EUR remainder.
- **No marketplace client**: a retail-tariff database such as OpenEI URDB is a real public source, and it was not used. Those schedules are local-time monthly tables, while this replay is a UTC half-open hour in the same window as the renewable-share series. Adding them would not describe DE-LU or France in November 2024.
- **No dispatch model**. The ledger records a planning hold. It does not clear a market, reserve a feeder, or talk to a provider.
