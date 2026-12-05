"""Pin the public series PowerMatch replays.

Renewable share: Fraunhofer ISE Energy-Charts ``/public_power`` (CC BY 4.0).
Day-ahead prices: Energy-Charts ``/price``, attributed by the API to
Bundesnetzagentur | SMARD.de (CC BY 4.0).

The price window is the half-open UTC interval
[2024-11-01T00:00:00Z, 2024-12-01T00:00:00Z). The API includes the endpoint
timestamp; that single hour is dropped and recorded, not interpolated.
"""
import argparse
import hashlib
import json
from decimal import Decimal, ROUND_HALF_UP
from pathlib import Path
from urllib.request import urlopen

ROOT = Path(__file__).resolve().parents[1]
WINDOW = "start=2024-11-01&end=2024-12-01"
RENEWABLE_DIGESTS = {
    "de": "1cf2ff056548f13dead84e37366ee2b124e1779ade27f9a56db2dcde899edfb1",
    "fr": "f60b3463c9f40b36d75b5c2e036b1b0c6d9fc6887d696bb51aa694d796e7855f",
}
# Raw HTTP body of GET /price?bzn=…&start=1730419200&end=1733011200
PRICE_DIGESTS = {
    "DE-LU": "675b9edea14839799c2f10caedb4cbfc6cb629be302c29a53c152a6391072969",
    "FR": "1a0ec1f604b56413c6eb8aed90b8dbeadf7713e190dfe37caeb17447d23dbf1c",
}
FIRST = 480672  # 2024-11-01T00:00:00Z
LAST = FIRST + 720  # 2024-12-01T00:00:00Z, exclusive
PRICE_START = FIRST * 3600
PRICE_END = LAST * 3600
ATTRIBUTION = "Bundesnetzagentur | SMARD.de via Energy-Charts.info"


def ingest_renewable(country, raw):
    if hashlib.sha256(raw).hexdigest() != RENEWABLE_DIGESTS[country]:
        raise ValueError(f"Pinned {country} renewable source changed; review and repin before publishing")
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


def milli(value):
    """Exact thousandths of EUR/MWh. Source prices are decimal JSON, not binary floats."""
    if not isinstance(value, Decimal):
        raise TypeError("parse prices with decimal so two-decimal quotes stay exact")
    scaled = (value * 1000).to_integral_value(rounding=ROUND_HALF_UP)
    places = value.as_tuple().exponent
    if not isinstance(places, int) or places < -2:
        raise ValueError(f"Price {value} has more than 2 decimal places; refuse to round it away")
    return int(scaled)


def ingest_prices(zone, raw):
    digest = hashlib.sha256(raw).hexdigest()
    expected = PRICE_DIGESTS[zone]
    if expected != "PLACEHOLDER" and digest != expected:
        raise ValueError(f"Pinned {zone} price source changed ({digest}); review and repin before publishing")
    obj = json.loads(raw, parse_float=Decimal)
    if "CC BY 4.0" not in str(obj.get("license_info", "")):
        raise ValueError(f"{zone} response did not confirm CC BY 4.0: {obj.get('license_info')}")
    if obj.get("unit") != "EUR / MWh":
        raise ValueError(f"{zone} unit changed: {obj.get('unit')}")
    excluded = None
    hours = {}
    for moment, price in zip(obj["unix_seconds"], obj["price"], strict=True):
        if not isinstance(moment, int):
            raise ValueError("Price timestamps must be integer unix seconds")
        if moment == PRICE_END:
            excluded = {"unix": moment, "milliEurPerMwh": milli(price)}
            continue
        if moment < PRICE_START or moment >= PRICE_END:
            raise ValueError(f"Unexpected timestamp outside November 2024 UTC: {moment}")
        hour = moment // 3600
        if hour in hours:
            raise ValueError(f"Duplicate hour {hour}")
        hours[hour] = milli(price)
    if excluded is None:
        raise ValueError("Expected the inclusive endpoint hour 2024-12-01T00:00:00Z")
    if sorted(hours) != list(range(FIRST, LAST)):
        raise ValueError(f"{zone} is missing hours; gaps are not filled")
    return {
        "digest": digest,
        "license_info": obj["license_info"],
        "rows_in_response": len(obj["unix_seconds"]),
        "rows_retained": LAST - FIRST,
        "excludedEndpoint": excluded,
        "prices": [hours[hour] for hour in range(FIRST, LAST)],
    }


def canonical(first, hours, de, fr):
    return json.dumps(
        {"firstHour": first, "hours": hours, "DE": de, "FR": fr},
        separators=(",", ":"),
    ).encode()


def extremes(prices, length):
    best = worst = None
    for index in range(0, len(prices) - length + 1):
        total = sum(prices[index:index + length])
        if best is None or total < best[0] or (total == best[0] and index < best[1]):
            best = (total, index)
        if worst is None or total > worst[0] or (total == worst[0] and index < worst[1]):
            worst = (total, index)
    return best, worst


def eur_from_milli(value):
    sign = "-" if value < 0 else ""
    whole, frac = divmod(abs(value), 1000)
    if frac % 10:
        return f"{sign}{whole}.{frac:03d}"
    return f"{sign}{whole}.{frac // 10:02d}"


def iso(hour):
    from datetime import datetime, timezone
    return datetime.fromtimestamp(hour * 3600, timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def write_prices(de, fr, context):
    if context["firstHour"] != FIRST or context["hours"] != LAST - FIRST:
        raise ValueError("Renewable context is not the November 2024 UTC window")
    if len(context["regions"]["DE"]) != LAST - FIRST or len(context["regions"]["FR"]) != LAST - FIRST:
        raise ValueError("Renewable context length does not match the price window")
    de_prices, fr_prices = de["prices"], fr["prices"]
    digest = hashlib.sha256(canonical(FIRST, LAST - FIRST, de_prices, fr_prices)).hexdigest()
    document = {
        "firstHour": FIRST,
        "hours": LAST - FIRST,
        "scale": "milli-EUR per MWh (EUR/MWh × 1000), integer",
        "representationErrorEurPerMwh": 0,
        "license": "CC BY 4.0",
        "attribution": ATTRIBUTION,
        "digest": digest,
        "regions": {
            "DE": {"zone": "DE-LU", "renewableShareCountry": "DE", "prices": de_prices},
            "FR": {"zone": "FR", "renewableShareCountry": "FR", "prices": fr_prices},
        },
        "sources": {
            "DE": {
                "url": f"https://api.energy-charts.info/price?bzn=DE-LU&start={PRICE_START}&end={PRICE_END}",
                "sha256": de["digest"],
                "license_info": de["license_info"],
                "rows_in_response": de["rows_in_response"],
                "rows_retained": de["rows_retained"],
                "excludedEndpoint": de["excludedEndpoint"],
            },
            "FR": {
                "url": f"https://api.energy-charts.info/price?bzn=FR&start={PRICE_START}&end={PRICE_END}",
                "sha256": fr["digest"],
                "license_info": fr["license_info"],
                "rows_in_response": fr["rows_in_response"],
                "rows_retained": fr["rows_retained"],
                "excludedEndpoint": fr["excludedEndpoint"],
            },
        },
    }
    out = ROOT / "web/data/prices.json"
    out.write_text(json.dumps(document, separators=(",", ":")) + "\n", encoding="utf-8")
    share = context["regions"]["DE"]
    negative = [i for i, price in enumerate(de_prices) if price < 0]
    above = [i for i, value in enumerate(share) if value > 100]
    both = [i for i in above if de_prices[i] < 0]
    cheap, dear = extremes(de_prices, 4)
    spike = max(range(len(de_prices)), key=de_prices.__getitem__)
    trough = min(range(len(de_prices)), key=de_prices.__getitem__)
    finding = {
        "window": "2024-11-01T00:00:00Z/2024-12-01T00:00:00Z",
        "hours": LAST - FIRST,
        "deNegativeHours": len(negative),
        "frNegativeHours": sum(1 for price in fr_prices if price < 0),
        "deRenewableShareAbove100Hours": len(above),
        "deShareAbove100AndNegativePriceHours": len(both),
        "spike": {
            "hourUtc": iso(FIRST + spike),
            "milliEurPerMwh": de_prices[spike],
            "eurPerMwh": eur_from_milli(de_prices[spike]),
            "deRenewableShare": share[spike],
            "frMilliEurPerMwh": fr_prices[spike],
        },
        "trough": {
            "hourUtc": iso(FIRST + trough),
            "milliEurPerMwh": de_prices[trough],
            "eurPerMwh": eur_from_milli(de_prices[trough]),
            "deRenewableShare": share[trough],
            "frMilliEurPerMwh": fr_prices[trough],
        },
        "dearest4h": block(dear, de_prices),
        "cheapest4h": block(cheap, de_prices),
        "method": (
            "A 4-hour block cost for a constant 1 MW draw is the sum of four hourly EUR/MWh "
            "prices. Ranking uses that sum only. Renewable share is joined by UTC hour and is not an input."
        ),
    }
    (ROOT / "web/data/finding.json").write_text(json.dumps(finding, indent=2) + "\n", encoding="utf-8")
    print(json.dumps({
        "digest": digest,
        "de_sha256": de["digest"],
        "fr_sha256": fr["digest"],
        "spike": finding["spike"],
        "trough": finding["trough"],
        "dearest4h": finding["dearest4h"],
        "cheapest4h": finding["cheapest4h"],
        "deNegativeHours": finding["deNegativeHours"],
        "above": finding["deRenewableShareAbove100Hours"],
        "both": finding["deShareAbove100AndNegativePriceHours"],
    }, indent=2))


def block(found, prices):
    total, index = found
    return {
        "startUtc": iso(FIRST + index),
        "endUtc": iso(FIRST + index + 4),
        "sumMilliEurPerMwh": total,
        "eurForOneMegawatt": eur_from_milli(total),
    }


def load(url, cache, name):
    if cache:
        return (cache / name).read_bytes()
    with urlopen(url, timeout=60) as response:
        return response.read(2_000_000)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--cache", type=Path, help="directory of pinned upstream JSON bodies")
    parser.add_argument("--prices-only", action="store_true", help="keep the committed renewable snapshot")
    args = parser.parse_args()
    if args.prices_only:
        context = json.loads((ROOT / "web/data/context.json").read_text(encoding="utf-8"))
    else:
        context = {
            "firstHour": FIRST, "hours": LAST - FIRST,
            "source": "Fraunhofer ISE Energy-Charts", "license": "CC BY 4.0",
            "regions": {}, "sources": {},
        }
        for country in RENEWABLE_DIGESTS:
            url = f"https://api.energy-charts.info/public_power?country={country}&{WINDOW}"
            raw = load(url, args.cache, f"{country}.json")
            context["regions"][country.upper()] = ingest_renewable(country, raw)
            context["sources"][country.upper()] = {"url": url, "sha256": RENEWABLE_DIGESTS[country]}
        out = ROOT / "web/data/context.json"
        out.write_text(json.dumps(context, separators=(",", ":")) + "\n", encoding="utf-8")
    de = ingest_prices("DE-LU", load(
        f"https://api.energy-charts.info/price?bzn=DE-LU&start={PRICE_START}&end={PRICE_END}",
        args.cache, "de-lu-price.json"))
    fr = ingest_prices("FR", load(
        f"https://api.energy-charts.info/price?bzn=FR&start={PRICE_START}&end={PRICE_END}",
        args.cache, "fr-price.json"))
    write_prices(de, fr, context)


if __name__ == "__main__":
    main()
