# Third-party notices

The source code in this repository is [MIT](LICENSE), copyright 2026 Harry Malhi.

## Data

`web/data/prices.json` is derived from Energy-Charts.info `GET /price` for bidding zones DE-LU and FR. The API labels that series:

> CC BY 4.0 (creativecommons.org/licenses/by/4.0) from Bundesnetzagentur | SMARD.de

`web/data/context.json` is derived from Fraunhofer ISE Energy-Charts.info `GET /public_power` for Germany and France, licensed [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). German 15-minute load and renewable-share bins were aggregated to UTC hours. French hourly bins were kept.

`web/data/finding.json` is calculated from those two files. Row counts, hashes, and the dropped endpoint hour are in [docs/data-sources.md](docs/data-sources.md).

Attribution: Energy-Charts.info; Bundesnetzagentur | SMARD.de; Fraunhofer ISE.

## Runtime

Node.js 24 and its built-in SQLite implementation ship with the Node runtime (MIT, plus the public-domain SQLite library). Python 3 is used to prepare data and, via `python3 -m http.server`, to serve the local demo. No third-party package is installed or vendored.
