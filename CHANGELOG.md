# Changelog

## 0.2.0 — 2026-12-04

- Removed the authored virtual-site declarations. The demo no longer asks for invented site limits or resource-unit counts.
- Rank planning windows by the pinned November 2024 day-ahead prices for DE-LU and France (Bundesnetzagentur | SMARD.de via Energy-Charts.info, CC BY 4.0).
- Record the month's extremes on the first screen: 820.11 EUR/MWh against a 12.72% German renewable share, and -1.86 EUR/MWh against 92.19%.
- State the 1 MW block costs, 2599.44 EUR and -6.29 EUR, as sums of published hourly prices.
- Add `actions/configure-pages` to the Pages workflow. The static build uses relative URLs so it loads under `/powermatch/`.

## 0.1.0

- First public replay: a local ledger, an audit export, a bounded SQLite outbox, and the Energy-Charts renewable-share snapshot. The capacity figures in that release were user-declared or fixture values, not published offers.
