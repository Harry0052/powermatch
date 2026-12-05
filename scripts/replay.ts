import {readFileSync} from "node:fs";
import {isDeepStrictEqual} from "node:util";
import {bookDigest, bookFromDocument} from "../src/digest.ts";
import {checkLedger, newState, submit} from "../src/matcher.ts";
import type {Context, Job, PriceBook, State} from "../src/matcher.ts";

export function replay(artifact: {
  version: number;
  ceilingWatts: number;
  bookSha256: string;
  state: State;
}, book: PriceBook, context?: Context) {
  if (artifact?.version !== 2 || artifact.bookSha256 !== bookDigest(book)
    || artifact.ceilingWatts !== artifact.state?.ceilingWatts
    || !Array.isArray(artifact.state?.audit) || artifact.state.audit.length > 5000)
    throw Error("Expected a version 2 PowerMatch audit (at most 5,000 decisions).");
  const state = newState();
  for (const event of artifact.state.audit) {
    const parsed = JSON.parse(event.fingerprint) as [number, Job["regions"], number, number, number, number, number];
    const [ceiling, regions, watts, start, deadline, duration, ttl] = parsed;
    if (ceiling !== artifact.ceilingWatts) throw Error("Fingerprint ceiling differs for " + event.key);
    const job: Job = {key: event.key, regions, watts, start, deadline, duration, ttl};
    const decision = submit(state, book, artifact.ceilingWatts, job, event.asOf, context);
    if (!isDeepStrictEqual(decision, event.decision)) throw Error("Decision differs for " + job.key);
    const flags = checkLedger(state, event.asOf);
    if (flags.length) throw Error(flags.join(", "));
  }
  if (!isDeepStrictEqual(state, artifact.state)) throw Error("Ledger ordering or replay fingerprint differs.");
  return {checked: state.audit.length, overallocations: 0};
}

if (import.meta.main) {
  const file = process.argv[2];
  if (!file) throw Error("Usage: node scripts/replay.ts path/to/powermatch-audit.json");
  const artifact = JSON.parse(readFileSync(file, "utf-8"));
  const prices = JSON.parse(readFileSync("web/data/prices.json", "utf-8"));
  const context = JSON.parse(readFileSync("web/data/context.json", "utf-8"));
  const book = bookFromDocument(prices);
  if (prices.digest !== bookDigest(book)) throw Error("prices.json digest does not match its price arrays.");
  console.log(JSON.stringify(replay(artifact, book, context)));
}
