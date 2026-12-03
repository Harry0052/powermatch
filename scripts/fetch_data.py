"""Build a pinned CC BY 4.0 hourly series from Fraunhofer ISE Energy-Charts."""
import argparse
import hashlib
import json
from pathlib import Path
from urllib.request import urlopen

WINDOW = "start=2024-11-01&end=2024-12-01"
DIGESTS = {
    "de": "1cf2ff056548f13dead84e37366ee2b124e1779ade27f9a56db2dcde899edfb1",
    "fr": "f60b3463c9f40b36d75b5c2e036b1b0c6d9fc6887d696bb51aa694d796e7855f",
}
FIRST = 480672  # 2024-11-01 00:00 UTC
LAST = FIRST + 720


def ingest(country, raw):
    if hashlib.sha256(raw).hexdigest() != DIGESTS[country]:
        raise ValueError(f"Pinned {country} source changed; review and repin before publishing")
    obj = json.loads(raw)
    series = {item["name"]: item["data"] for item in obj["production_types"]}
    powers = series["Load"]
    shares = series["Renewable share of load"]
    groups = {}
    steps = 3600 if country == "fr" else 900
    for moment, load, share in zip(obj["unix_seconds"], powers, shares, strict=True):
        hour = moment // 3600
        if FIRST <= hour < LAST:
            groups.setdefault(hour, []).append((moment, load, share))
    result = []
    for hour in range(FIRST, LAST):
        readings = groups[hour]
        assert [row[0] for row in readings] == list(range(hour * 3600, (hour + 1) * 3600, steps))
        assert all(mw > 0 and 0 <= share <= 200 for _, mw, share in readings)
        result.append(round(sum(mw * share for _, mw, share in readings) / sum(
            mw for _, mw, _ in readings
        ), 2))
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="directory with de.json and fr.json upstream copies")
    args = parser.parse_args()
    result = {"firstHour": FIRST, "hours": LAST-FIRST, "source": "Fraunhofer ISE Energy-Charts",
              "license": "CC BY 4.0", "regions": {}, "sources": {}}
    for country in DIGESTS:
        url = f"https://api.energy-charts.info/public_power?country={country}&{WINDOW}"
        if args.cache:
            raw = (args.cache / f"{country}.json").read_bytes()
        else:
            with urlopen(url, timeout=30) as response:
                raw = response.read(1_000_000)
        result["regions"][country.upper()] = ingest(country, raw)
        result["sources"][country.upper()] = {"url": url, "sha256": DIGESTS[country]}
    out = Path(__file__).resolve().parents[1] / "web/data/context.json"
    out.write_text(json.dumps(result, separators=(",", ":")) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
