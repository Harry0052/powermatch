# Contributing

The project is TypeScript on Node 24, with Python 3 used only to refresh the pinned series. Do not add a package dependency.

```bash
npm test
npm run build
npm run demo
```

`npm run demo` serves `dist/` at <http://127.0.0.1:8863>.

## Data

Do not hand-edit `web/data/prices.json`, `web/data/context.json`, or `web/data/finding.json`. Run `python3 scripts/fetch_data.py` and review a SHA-256 change before updating the pins in that script. Say in the pull request whether a number is a published observation, a calculation from those files, or the arithmetic fixture in `tests/scenario.ts`.

Do not add authored capacity, invented prices, or facility measurements. The fixture watts exist so the ledger tests have a ceiling to contend over. They must stay out of the demo and the README.

## Ledger rules

Keep watts as integers and windows as UTC hours, half-open. A new matcher rule needs a regression test. The renewable-share series must not change which window is selected.

## Commits and reviews

Use a conventional commit (`feat`, `fix`, `docs`, `test`, `chore`, `refactor`). Keep a change small enough to review. Do not commit secrets or private customer data.
