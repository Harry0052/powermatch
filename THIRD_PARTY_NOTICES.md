# Third-party notices

Source code in this repository is MIT. The derived public dataset in
`web/data/context.json` is from **Fraunhofer ISE Energy-Charts.info**, licensed
under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). We selected two
national aggregate series and normalized them to 60-minute UTC bins.
See [data provenance](docs/data-sources.md).

PowerMatch uses Node.js 24 and its built-in SQLite implementation, delivered by
the Node runtime (MIT plus bundled dependencies; the SQLite project code is
public domain). Python 3 is used only for data preparation and the local static
server. No third-party code or external runtime packages are vendored.
