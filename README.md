# PowerMatch

[![Test and build](https://github.com/Harry0052/powermatch/actions/workflows/ci.yml/badge.svg)](https://github.com/Harry0052/powermatch/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/github/license/Harry0052/powermatch)](LICENSE)
[![TypeScript](https://img.shields.io/badge/language-TypeScript-3178c6)](package.json)

**Live demo:** [https://harry0052.github.io/powermatch/](https://harry0052.github.io/powermatch/)

Secondary copy: [https://powermatch-replay.harrymalhi.chatgpt.site/](https://powermatch-replay.harrymalhi.chatgpt.site/)

PowerMatch is a TypeScript replay of one question: where a constant electrical draw would have sat in the published day-ahead prices for November 2024. It does not bid, reserve capacity, or estimate a bill.

![PowerMatch showing the November 2024 price extremes and the hourly chart](docs/demo.png)

## The recorded month

720 hourly prices are retained for each bidding zone, with representation error 0 against the two-decimal source quotes. In DE-LU the price reached **820.11 EUR/MWh** at 16:00 UTC on 6 November 2024, when Germany's renewable share of load was **12.72%**. The lowest price was **-1.86 EUR/MWh** at 02:00 UTC on 25 November, when that share was **92.19%**.

A constant 1 MW draw would have cost **2599.44 EUR** in the dearest four hours (15:00–19:00 UTC on 6 November) and **-6.29 EUR** in the cheapest (00:00–04:00 UTC on 25 November). There were 11 negative DE-LU hours. Renewable share exceeded 100% of German load in 12 hours, and the price was negative in 2 of those 12 hours. France had 0 negative hours.

The DE-LU price and the German renewable-share series share a UTC hour and are not the same geography. Ranking uses the price sum only.

## Use it

The public site is a static page under `/powermatch/`. Relative links also work from `npm run demo` (Node 24 and Python 3, no packages to install):

```bash
npm test
npm run build
npm run demo
```

Then open [http://127.0.0.1:8863](http://127.0.0.1:8863). Pick a UTC day, enter an assumed draw in watts, and evaluate. Reuse a request key to read the same decision back. Advance the as-of hour to see a planning hold expire. Download the audit and check it with:

```bash
node scripts/replay.ts path/to/powermatch-audit.json
```

Leave the planning ceiling blank to use the draw itself. It is your limit for this ledger, not a measured site.

## How a decision is made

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

The browser holds the ledger in memory. SQLite, via `node:sqlite`, is the offline check for serial writers and the outbox. It is not served on the public site. See [architecture](docs/ARCHITECTURE.md), [data sources](docs/data-sources.md), [validation](docs/validation.md) and [foundation choices](docs/foundation.md).

The code is [MIT](LICENSE). The price series is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) from Bundesnetzagentur | SMARD.de via Energy-Charts.info. The renewable-share series is CC BY 4.0 from Fraunhofer ISE Energy-Charts. Notices are in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md).
