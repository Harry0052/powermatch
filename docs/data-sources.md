# Energy data

Source: **Fraunhofer ISE Energy-Charts.info**, `/public_power` (the published
[Energy-Charts API](https://api.energy-charts.info/), **CC BY 4.0**).
The [prepared dataset](../web/data/context.json) records the exact source URLs and SHA-256 hashes.

The ingestion retains country-level published load and renewable share, not
facility-level data. Four 15-minute German bins are weighted by reported MW
load; one-hour French bins are used as reported; both are rounded to two
decimal places. For each country, the retained window is November 1 at 00:00 UTC
through December 1 at 00:00 UTC, exclusive (720 hourly observations; originally
3,600 eligible country-bin values before aggregation). No interpolation or fill
is used. Values above 100% can occur in the published share and are not clipped.

Regenerate the JSON with `python3 scripts/fetch_data.py` (network) or
`python3 scripts/fetch_data.py --cache DIRECTORY` (verified `de.json` and
`fr.json` upstream files). The committed JSON works offline. Snapshot revisions
from the provider will fail the pinned checksum and must be explicitly reviewed.

The measurements are disclosed as **historical** even in the request screen.
The values do not inform ranking or capacity, are not used for demand shifting,
and are not evidence of facility electricity availability, renewable contracts
or grid deliverability. Neither the site nor the source packages any real offers.
