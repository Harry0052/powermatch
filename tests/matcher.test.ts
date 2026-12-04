import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync, mkdtempSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Worker} from "node:worker_threads";
import {bookDigest, bookFromDocument} from "../src/digest.ts";
import {Ledger} from "../src/ledger.ts";
import {checkLedger, formatEur, formatMilli, newState, overlap, submit} from "../src/matcher.ts";
import type {Context, PriceBook} from "../src/matcher.ts";
import {book, bookSha256, ceiling, hour, job} from "./scenario.ts";

const prices = JSON.parse(readFileSync("web/data/prices.json", "utf8"));
const finding = JSON.parse(readFileSync("web/data/finding.json", "utf8"));
const context = JSON.parse(readFileSync("web/data/context.json", "utf8")) as Context;
const published = bookFromDocument(prices);

function scan(series: number[], length: number, pick: "min" | "max") {
  let found: {sum: number; index: number} | null = null;
  for (let index = 0; index + length <= series.length; index++) {
    const sum = series.slice(index, index + length).reduce((total, value) => total + value, 0);
    const better = !found || (pick === "min"
      ? sum < found.sum || (sum === found.sum && index < found.index)
      : sum > found.sum || (sum === found.sum && index < found.index));
    if (better) found = {sum, index};
  }
  return found!;
}

test("a 9 kW fixture draw under a 12 kW ceiling leaves 3 kW", () => {
  const decision = submit(newState(), book, ceiling, job, hour);
  assert.equal(decision.hold?.region, "DE");
  assert.equal(decision.hold?.nanoEur, 5_000 * 9_000 * 4);
  assert.equal(decision.options[0].headroomWatts, 3_000);
  assert.equal(decision.options[0].reason, "Selected: lowest published energy cost");
  assert.equal(decision.options[1].reason, "Region not permitted");
  assert.equal(decision.retrospective, null);
  assert.deepEqual(checkLedger({...newState(), ceilingWatts: ceiling, audit: [{
    key: job.key, asOf: hour, fingerprint: "ignored-by-check", decision,
  }]}, hour), []);
});

test("contention, expiry, idempotent replay and a forward-only ledger", () => {
  const state = newState();
  const initial = submit(state, book, ceiling, job, hour);
  assert.equal(submit(state, book, ceiling, {...job, key: "job-b"}, hour).hold, null);
  assert.equal(submit(state, book, ceiling, {...job, key: "job-b"}, hour).options[0].reason,
    "Planning ceiling is already used in every fitting window");
  assert.ok(submit(state, book, ceiling, {...job, key: "job-c"}, hour + 2).hold);
  assert.deepEqual(submit(state, book, ceiling, job, hour), initial);
  assert.throws(() => submit(state, book, ceiling, {...job, watts: 8_000}, hour + 2), /already used/);
  assert.throws(() => submit(state, book, ceiling, {...job, key: "stale"}, hour + 1), /Stale/);
  assert.throws(() => submit(state, book, 20_000, {...job, key: "other-ceiling"}, hour + 3), /already fixed/);
  assert.deepEqual(checkLedger(state, hour + 2), []);
  assert.equal(overlap(7, 8, 8, 11), false);
});

test("later cheaper hours beat an earlier expensive window, and renewable share does not", () => {
  const ranked: PriceBook = {
    firstHour: hour, hours: 8,
    milliEurPerMwh: {DE: [100, 100, 100, 100, 1, 1, 1, 1], FR: [50, 50, 50, 50, 50, 50, 50, 50]},
  };
  const request = {key: "rank", regions: ["DE", "FR"] as const, watts: 1_000, start: hour, deadline: hour + 8, duration: 4, ttl: 2};
  const shares = {firstHour: hour, hours: 8, regions: {DE: Array(8).fill(40), FR: Array(8).fill(20)}};
  const selected = submit(newState(), ranked, 5_000, {...request, regions: ["DE", "FR"]}, hour, shares);
  assert.equal(selected.hold?.region, "DE");
  assert.equal(selected.hold?.start, hour + 4);
  assert.equal(selected.hold?.nanoEur, 4_000);
  assert.equal(selected.options[1].reason, "Eligible; higher published energy cost than the selected window");
  assert.equal(selected.retrospective?.share, 40);
  const flipped: Context = {firstHour: hour, hours: 8, regions: {DE: Array(8).fill(-40), FR: Array(8).fill(20)}};
  const again = submit(newState(), ranked, 5_000, {...request, regions: ["DE", "FR"]}, hour, flipped);
  assert.deepEqual(again.hold, selected.hold);
  assert.equal(again.retrospective?.share, -40);
  const missing = {...shares, regions: {DE: Array(8).fill(Number.NaN), FR: Array(8).fill(20)}};
  assert.equal(submit(newState(), ranked, 5_000, {...request, regions: ["DE"]}, hour, missing).retrospective, null);
});

test("published November 2024 prices reproduce the recorded extremes", () => {
  assert.equal(prices.digest, bookDigest(published));
  assert.equal(published.hours, 720);
  assert.equal(published.firstHour, context.firstHour);
  assert.equal(prices.representationErrorEurPerMwh, 0);
  assert.equal(prices.sources.DE.rows_in_response, 721);
  assert.equal(prices.sources.FR.rows_retained, 720);
  const spike = Date.parse(finding.spike.hourUtc) / 3_600_000;
  const trough = Date.parse(finding.trough.hourUtc) / 3_600_000;
  assert.equal(published.milliEurPerMwh.DE[spike - published.firstHour], 820_110);
  assert.equal(context.regions.DE[spike - published.firstHour], 12.72);
  assert.equal(published.milliEurPerMwh.DE[trough - published.firstHour], -1_860);
  assert.equal(context.regions.DE[trough - published.firstHour], 92.19);
  const dear = scan(published.milliEurPerMwh.DE, 4, "max");
  const cheap = scan(published.milliEurPerMwh.DE, 4, "min");
  assert.equal(dear.sum, finding.dearest4h.sumMilliEurPerMwh);
  assert.equal(cheap.sum, finding.cheapest4h.sumMilliEurPerMwh);
  assert.equal(published.milliEurPerMwh.DE.filter(price => price < 0).length, finding.deNegativeHours);
  assert.equal(published.milliEurPerMwh.FR.filter(price => price < 0).length, 0);
  const above = context.regions.DE.map((share, index) => share > 100 && published.milliEurPerMwh.DE[index] < 0);
  assert.equal(context.regions.DE.filter(share => share > 100).length, 12);
  assert.equal(above.filter(Boolean).length, 2);
  const start = Date.parse(finding.dearest4h.startUtc) / 3_600_000;
  const decision = submit(newState(), published, 1_000_000, {
    key: "dearest", regions: ["DE"], watts: 1_000_000, start, deadline: start + 4, duration: 4, ttl: 1,
  }, start, context);
  assert.equal(decision.hold?.nanoEur, finding.dearest4h.sumMilliEurPerMwh * 1_000_000);
  assert.equal(formatEur(decision.hold!.nanoEur), "2,599.44");
  assert.equal(formatEur(finding.cheapest4h.sumMilliEurPerMwh * 1_000_000), "-6.29");
  assert.equal(formatMilli(finding.spike.milliEurPerMwh), finding.spike.eurPerMwh);
  assert.equal(formatMilli(finding.trough.milliEurPerMwh), "-1.86");
  assert.equal(formatEur(820_110), "0.00082011");
  const reversed: Context = {...context, regions: {
    DE: context.regions.DE.map(value => -value), FR: context.regions.FR,
  }};
  const flipped = submit(newState(), published, 1_000_000, {
    key: "dearest", regions: ["DE"], watts: 1_000_000, start, deadline: start + 4, duration: 4, ttl: 1,
  }, start, reversed);
  assert.equal(flipped.hold?.nanoEur, decision.hold?.nanoEur);
  assert.equal(flipped.retrospective?.share, -(decision.retrospective?.share ?? 0));
});

test("docs cite the pinned extremes and do not revive authored offers", () => {
  const prose = ["README.md", "web/index.html", "docs/validation.md", "docs/data-sources.md"]
    .map(path => readFileSync(path, "utf8")).join("\n");
  for (const phrase of ["820.11", "-1.86", "2599.44", "-6.29", "12.72", "92.19", "CC BY 4.0", "SMARD.de", "Energy-Charts",
    "The DE-LU price and the German renewable-share series share a UTC hour and are not the same geography."])
    assert.ok(prose.includes(phrase), phrase);
  const sources = readFileSync("docs/data-sources.md", "utf8");
  assert.ok(sources.includes(prices.digest));
  assert.ok(sources.includes(prices.sources.DE.sha256));
  assert.ok(sources.includes(prices.sources.FR.sha256));
  assert.ok(sources.includes("721"));
  assert.match(readFileSync("docs/validation.md", "utf8"), /11 negative/);
  const ui = readFileSync("web/index.html", "utf8") + readFileSync("src/app.ts", "utf8") + readFileSync("README.md", "utf8");
  assert.equal(ui.includes("accelerator"), false);
  assert.equal(ui.includes("virtual-de"), false);
});

test("equal published cost keeps the earlier zone", () => {
  const tied: PriceBook = {
    firstHour: hour, hours: 4,
    milliEurPerMwh: {
      DE: [10, 10, 99, 99],
      FR: [99, 99, 10, 10],
    },
  };
  const decision = submit(newState(), tied, 100, {
    key: "tie", regions: ["DE", "FR"], watts: 10, start: hour, deadline: hour + 4, duration: 2, ttl: 1,
  }, hour);
  assert.equal(decision.hold?.region, "DE");
  assert.equal(decision.hold?.start, hour);
  assert.equal(decision.options[1].reason, "Eligible; same published cost, but a later window");
  const sameStart: PriceBook = {
    firstHour: hour, hours: 2,
    milliEurPerMwh: {DE: [10, 10], FR: [10, 10]},
  };
  const kept = submit(newState(), sameStart, 100, {
    key: "tie-zone", regions: ["DE", "FR"], watts: 10, start: hour, deadline: hour + 2, duration: 2, ttl: 1,
  }, hour);
  assert.equal(kept.hold?.region, "DE");
  assert.equal(kept.options[1].reason, "Eligible; same published cost, but the earlier region is kept");
});

test("rejects a book, job, or snapshot that cannot be summed exactly", () => {
  assert.throws(() => submit(newState(), {...book, hours: 3}, ceiling, job, hour), /price book|milli-EUR/);
  assert.throws(() => submit(newState(), book, 1_000, job, hour), /ceiling/);
  assert.throws(() => submit(newState(), book, ceiling, {...job, start: hour + 20, deadline: hour + 23, duration: 4}, hour), /Invalid request/);
  const missed = submit(newState(), book, ceiling, {
    ...job, key: "outside", start: hour + 30, deadline: hour + 34, duration: 4,
  }, hour + 30);
  assert.equal(missed.hold, null);
  assert.equal(missed.options[0].reason, "No contiguous run inside the deadline with a published price");
  assert.throws(() => submit(newState(), book, ceiling, job, hour, {firstHour: hour, hours: 10, regions: {DE: [], FR: []}}), /does not cover/);
});

test("queue retries three times, dead-letters, and stops at 100 pending decisions", () => {
  const ledger = new Ledger(":memory:");
  try {
    const first = ledger.reserve(book, ceiling, bookSha256, job, hour);
    assert.deepEqual(ledger.reserve(book, ceiling, bookSha256, job, hour), first);
    const seen: string[] = [];
    const handler = (event: {key: string}) => { seen.push(event.key); throw Error("temporary delivery error"); };
    assert.equal(ledger.deliver(handler), 1);
    assert.equal(ledger.deliver(handler), 1);
    assert.equal(ledger.deliver(handler), 1);
    assert.equal(ledger.deliver(handler), 0);
    assert.deepEqual(seen, [job.key, job.key, job.key]);
    assert.equal(ledger.db.prepare("SELECT status FROM outbox").get()?.status, "dead");
    for (let index = 0; index < 100; index++) {
      const at = hour + 30 + index;
      ledger.reserve(book, ceiling, bookSha256, {
        ...job, key: "q" + index, start: at, deadline: at + 4,
      }, at);
    }
    assert.throws(() => ledger.reserve(book, ceiling, bookSha256, {
      ...job, key: "overflow", start: hour + 200, deadline: hour + 204,
    }, hour + 200), /queue full/);
    assert.equal(Number(ledger.db.prepare("SELECT COUNT(*) AS n FROM requests").get()?.n), 101);
    assert.throws(() => ledger.reserve(book, ceiling, "ab".repeat(32), {...job, key: "other"}, hour + 201), /pinned/);
  } finally { ledger.close(); }
});

test("competing readers and writers accept exactly one overlapping draw", async () => {
  const dir = mkdtempSync(join(tmpdir(), "powermatch-"));
  const db = join(dir, "test.sqlite");
  try {
    new Ledger(db).close();
    const result = await Promise.all(["worker-a", "worker-b", "worker-c", "worker-d"].map(key => new Promise<{hold: unknown}>((resolve, reject) => {
      const worker = new Worker(new URL("./racer.ts", import.meta.url), {workerData: {db, key}});
      worker.once("message", resolve);
      worker.once("error", reject);
      worker.once("exit", code => { if (code !== 0) reject(Error("Worker failed")); });
    })));
    assert.equal(result.filter(entry => entry.hold).length, 1);
    const ledger = new Ledger(db);
    try {
      assert.equal(ledger.db.prepare("SELECT COUNT(*) AS n FROM holds").get()?.n, 1);
      assert.equal(ledger.db.prepare("SELECT COUNT(*) AS n FROM requests").get()?.n, 4);
    } finally { ledger.close(); }
  } finally { rmSync(dir, {recursive: true, force: true}); }
});

test("exported audit replays and rejects a changed decision", async () => {
  const {replay} = await import("../scripts/replay.ts");
  const state = newState();
  submit(state, published, 1_000_000, {
    key: "dearest", regions: ["DE"], watts: 1_000_000,
    start: Date.parse(finding.dearest4h.startUtc) / 3_600_000,
    deadline: Date.parse(finding.dearest4h.endUtc) / 3_600_000, duration: 4, ttl: 1,
  }, Date.parse("2024-11-06T00:00:00Z") / 3_600_000, context);
  const artifact = {version: 2 as const, ceilingWatts: state.ceilingWatts!, bookSha256: prices.digest, state};
  assert.deepEqual(replay(artifact, published, context), {checked: 1, overallocations: 0});
  state.audit[0].decision.hold!.nanoEur = 1;
  assert.throws(() => replay(artifact, published, context), /differs/);
});

test("a crafted overlap is reported and not repaired", () => {
  const state = newState();
  state.ceilingWatts = 1_000;
  const hold = {key: "a", region: "DE" as const, start: hour, end: hour + 2, expires: hour + 5, watts: 800, nanoEur: 1, provenance: "x"};
  for (const key of ["a", "b"]) state.audit.push({
    key, asOf: hour, fingerprint: "x",
    decision: {options: [], retrospective: null, hold: {...hold, key}},
  });
  assert.deepEqual(checkLedger(state, hour), [`${hour}: overallocated`, `${hour + 1}: overallocated`]);
});
