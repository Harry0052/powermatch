# Data sources

Two public series, joined only by UTC hour. Neither series is a capacity offer, a forecast, or a facility measurement. The DE-LU price and the German renewable-share series share a UTC hour and are not the same geography.

Regenerate both with `python3 scripts/fetch_data.py` (network) or `python3 scripts/fetch_data.py --cache DIRECTORY`. `--prices-only` keeps the committed renewable snapshot and refreshes prices. A changed upstream body fails its pinned SHA-256 and is not rewritten until someone reviews it and updates `scripts/fetch_data.py`.

## Day-ahead prices

| | |
|---|---|
| Publisher | Energy-Charts.info `GET /price` |
| Upstream | Bundesnetzagentur \| SMARD.de |
| Licence | CC BY 4.0, as stated in each response `license_info` |
| Unit | EUR/MWh, stored as integer milli-EUR/MWh (`EUR/MWh × 1000`) |
| Window | half-open `[2024-11-01T00:00:00Z, 2024-12-01T00:00:00Z)` |
| Rows in each response | 721 timestamps, including the endpoint `2024-12-01T00:00:00Z` |
| Rows retained | 720 hourly prices per zone. The endpoint hour is recorded and dropped. No gap is filled. |
| Representation error | 0. Every source quote has at most two decimal places, so milli-EUR/MWh is exact. |
| Canonical digest | `7d9bd60fbc2eba0c03ffc7b0e4ff5d8c4480e704476b001e634caffd5b1df736` |

The digest is SHA-256 of the UTF-8 JSON object `{firstHour, hours, DE, FR}` with no spaces, where `DE` and `FR` are the retained milli-EUR/MWh arrays. `scripts/replay.ts` recomputes it.

| Zone | URL | SHA-256 of the raw response | Excluded endpoint |
|---|---|---|---|
| DE-LU | `https://api.energy-charts.info/price?bzn=DE-LU&start=1730419200&end=1733011200` | `675b9edea14839799c2f10caedb4cbfc6cb629be302c29a53c152a6391072969` | 90.01 EUR/MWh at `2024-12-01T00:00:00Z` |
| FR | `https://api.energy-charts.info/price?bzn=FR&start=1730419200&end=1733011200` | `1a0ec1f604b56413c6eb8aed90b8dbeadf7713e190dfe37caeb17447d23dbf1c` | 90.01 EUR/MWh at `2024-12-01T00:00:00Z` |

The prepared file is `web/data/prices.json`.

## Renewable share of load

| | |
|---|---|
| Publisher | Fraunhofer ISE Energy-Charts.info `GET /public_power` |
| Licence | CC BY 4.0 |
| Window | the same 720 UTC hours |
| Rows retained | 720 hourly values for Germany and 720 for France |
| Rows before hourly aggregation | 3,600 country-bin values (German 15-minute bins and French hourly bins inside the window) |

German 15-minute bins are weighted by the reported load in MW. French hourly bins are kept as reported. Both are rounded to two decimal places. Values above 100% occur in the published share and are not clipped. No interpolation.

| Country | URL | SHA-256 |
|---|---|---|
| DE | `https://api.energy-charts.info/public_power?country=de&start=2024-11-01&end=2024-12-01` | `1cf2ff056548f13dead84e37366ee2b124e1779ade27f9a56db2dcde899edfb1` |
| FR | `https://api.energy-charts.info/public_power?country=fr&start=2024-11-01&end=2024-12-01` | `f60b3463c9f40b36d75b5c2e036b1b0c6d9fc6887d696bb51aa694d796e7855f` |

The prepared file is `web/data/context.json`.

## What is not a data source

`tests/scenario.ts` is an arithmetic fixture: a 9,000 W draw under a 12,000 W ceiling, with made-up milli-EUR/MWh values. It checks ledger arithmetic. It is not loaded by the demo and it is not part of either row count above.

`web/data/finding.json` is computed from the two prepared files. It is not a third measurement.
