export type Region = "DE" | "FR";
export type PriceBook = {
  firstHour: number;
  hours: number;
  milliEurPerMwh: Record<Region, number[]>;
};
export type Job = {
  key: string;
  regions: Region[];
  watts: number;
  start: number;
  deadline: number;
  duration: number;
  ttl: number;
};
export type Hold = {
  key: string;
  region: Region;
  start: number;
  end: number;
  expires: number;
  watts: number;
  nanoEur: number;
  provenance: string;
};
export type Option = {
  region: Region;
  start: number | null;
  nanoEur: number | null;
  headroomWatts: number | null;
  reason: string;
};
export type Context = {firstHour: number; hours: number; regions: Record<Region, number[]>};
export type Decision = {
  options: Option[];
  hold: Hold | null;
  retrospective: {region: Region; share: number} | null;
};
export type State = {
  lastAsOf: number | null;
  ceilingWatts: number | null;
  audit: {key: string; asOf: number; fingerprint: string; decision: Decision}[];
};

export const PRICE_PROVENANCE = "Bundesnetzagentur | SMARD.de via Energy-Charts.info (CC BY 4.0)";
const regions: Region[] = ["DE", "FR"];
const id = (value: string) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(value);
const hour = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
const positive = (value: number, upper: number) => Number.isSafeInteger(value) && value > 0 && value <= upper;
export const overlap = (a: number, b: number, c: number, d: number) => a < d && c < b;
export const newState = (): State => ({lastAsOf: null, ceilingWatts: null, audit: []});

function grouped(whole: number): string {
  return String(whole).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** EUR from nano-EUR (EUR × 1e9). Trailing zeros stop at cents; nothing is rounded. */
export function formatEur(nano: number): string {
  if (!Number.isSafeInteger(nano)) throw Error("Cost is not a safe integer.");
  const sign = nano < 0 ? "-" : "";
  const abs = Math.abs(nano);
  const whole = Math.floor(abs / 1_000_000_000);
  let digits = String(abs % 1_000_000_000).padStart(9, "0").replace(/0+$/, "");
  if (digits.length < 2) digits = digits.padEnd(2, "0");
  return `${sign}${grouped(whole)}.${digits}`;
}

/** EUR/MWh from integer milli-EUR/MWh. Two decimals when the source was; three otherwise. */
export function formatMilli(milli: number): string {
  if (!Number.isSafeInteger(milli)) throw Error("Price is not a safe integer.");
  const sign = milli < 0 ? "-" : "";
  const abs = Math.abs(milli);
  const whole = Math.floor(abs / 1000);
  const frac = abs % 1000;
  const digits = frac % 10 === 0 ? String(frac / 10).padStart(2, "0") : String(frac).padStart(3, "0");
  return `${sign}${grouped(whole)}.${digits}`;
}

export function validateBook(book: PriceBook): void {
  if (!book || !hour(book.firstHour) || !Number.isSafeInteger(book.hours) || book.hours < 1 || book.hours > 8760)
    throw Error("Supply a price book of 1–8,760 whole UTC hours.");
  for (const region of regions) {
    const series = book.milliEurPerMwh?.[region];
    if (!series || series.length !== book.hours || series.some(price =>
      !Number.isSafeInteger(price) || Math.abs(price) > 5_000_000))
      throw Error("Every published price must be an integer milli-EUR/MWh inside ±5,000 EUR/MWh.");
  }
}

function validateJob(job: Job, asOf: number, ceilingWatts: number): void {
  if (!job || !id(job.key) || !Array.isArray(job.regions) || !job.regions.length
    || job.regions.some(region => !regions.includes(region))
    || !positive(job.watts, 10_000_000) || !positive(ceilingWatts, 10_000_000) || ceilingWatts < job.watts
    || ![asOf, job.start, job.deadline].every(hour) || job.start < asOf
    || job.deadline <= job.start || job.deadline - job.start > 168
    || !positive(job.duration, 168) || job.duration > job.deadline - job.start || !positive(job.ttl, 24))
    throw Error("Invalid request: use integer watts, whole UTC hours, a ceiling at least as large as the draw, and a deadline up to seven days out.");
}

function fingerprintOf(job: Job, ceilingWatts: number): string {
  return JSON.stringify([ceilingWatts, Array.from(new Set(job.regions)).sort(), job.watts, job.start, job.deadline, job.duration, job.ttl]);
}

function activeHolds(state: State, asOf: number): Hold[] {
  return state.audit.flatMap(event =>
    event.decision.hold && event.decision.hold.expires > asOf ? [event.decision.hold] : []);
}

export function submit(state: State, book: PriceBook, ceilingWatts: number, job: Job, asOf: number, context?: Context): Decision {
  if (!job || !id(job.key) || !hour(asOf) || !positive(ceilingWatts, 10_000_000))
    throw Error("Invalid request key, as-of hour, or planning ceiling.");
  const old = state.audit.find(event => event.key === job.key);
  if (old) {
    if (old.fingerprint !== fingerprintOf(job, ceilingWatts))
      throw Error("This key was already used for different request details.");
    return structuredClone(old.decision);
  }
  if (state.lastAsOf !== null && asOf < state.lastAsOf) throw Error("Stale request: ledger time cannot move backward.");
  if (state.ceilingWatts !== null && state.ceilingWatts !== ceilingWatts)
    throw Error("Planning ceiling is already fixed for this ledger.");
  validateJob(job, asOf, ceilingWatts);
  validateBook(book);
  if (context && (context.firstHour !== book.firstHour || context.hours !== book.hours
    || regions.some(region => context.regions?.[region]?.length !== book.hours)))
    throw Error("Renewable-share snapshot does not cover the price book.");
  const active = activeHolds(state, asOf);
  const best = new Map<Region, {start: number; nanoEur: number; headroomWatts: number}>();
  const blocked = new Map<Region, string>();
  for (const region of regions) {
    if (!job.regions.includes(region)) {
      blocked.set(region, "Region not permitted");
      continue;
    }
    const earliest = Math.max(job.start, book.firstHour);
    const latestEnd = Math.min(job.deadline, book.firstHour + book.hours);
    let seen = 0;
    let ceilingHits = 0;
    for (let start = earliest; start + job.duration <= latestEnd; start++) {
      seen++;
      let nano = 0;
      let headroom = ceilingWatts - job.watts;
      let fits = true;
      for (let slot = start; slot < start + job.duration; slot++) {
        const price = book.milliEurPerMwh[region][slot - book.firstHour];
        const next = nano + price * job.watts;
        if (!Number.isSafeInteger(next)) throw Error("Energy cost exceeded the integer range.");
        nano = next;
        const room = ceilingWatts - active.filter(h => overlap(h.start, h.end, slot, slot + 1))
          .reduce((sum, h) => sum + h.watts, 0) - job.watts;
        if (room < 0) fits = false;
        else headroom = Math.min(headroom, room);
      }
      if (!fits) {
        ceilingHits++;
        continue;
      }
      const prior = best.get(region);
      if (!prior || nano < prior.nanoEur || (nano === prior.nanoEur && start < prior.start))
        best.set(region, {start, nanoEur: nano, headroomWatts: headroom});
    }
    if (!best.has(region)) {
      blocked.set(region, seen > 0 && ceilingHits === seen
        ? "Planning ceiling is already used in every fitting window"
        : "No contiguous run inside the deadline with a published price");
    }
  }
  const ranked = [...best].sort((a, b) => a[1].nanoEur - b[1].nanoEur || a[1].start - b[1].start
    || (a[0] < b[0] ? -1 : 1));
  const chosen = ranked[0];
  const options: Option[] = regions.map(region => {
    const winner = best.get(region);
    if (!winner || !chosen) return {region, start: null, nanoEur: null, headroomWatts: null,
      reason: blocked.get(region) ?? "No contiguous run inside the deadline with a published price"};
    if (region === chosen[0] && winner.start === chosen[1].start && winner.nanoEur === chosen[1].nanoEur)
      return {region, ...winner, reason: "Selected: lowest published energy cost"};
    if (winner.nanoEur > chosen[1].nanoEur)
      return {region, ...winner, reason: "Eligible; higher published energy cost than the selected window"};
    if (winner.start > chosen[1].start)
      return {region, ...winner, reason: "Eligible; same published cost, but a later window"};
    return {region, ...winner, reason: "Eligible; same published cost, but the earlier region is kept"};
  });
  let hold: Hold | null = null;
  let retrospective: Decision["retrospective"] = null;
  if (chosen) {
    const [region, winner] = chosen;
    hold = {key: job.key, region, start: winner.start, end: winner.start + job.duration, expires: asOf + job.ttl,
      watts: job.watts, nanoEur: winner.nanoEur, provenance: PRICE_PROVENANCE};
    const signal = context?.regions[region]?.slice(hold.start - book.firstHour, hold.end - book.firstHour);
    if (signal && signal.length === job.duration && signal.every(value => typeof value === "number" && Number.isFinite(value)))
      retrospective = {region, share: signal.reduce((sum, value) => sum + value, 0) / signal.length};
  }
  const decision: Decision = {hold, options, retrospective};
  state.audit.push({key: job.key, asOf, fingerprint: fingerprintOf(job, ceilingWatts), decision: structuredClone(decision)});
  state.ceilingWatts = ceilingWatts;
  state.lastAsOf = asOf;
  return decision;
}

export function checkLedger(state: State, asOf: number): string[] {
  if (!hour(asOf)) throw Error("Invalid as-of hour.");
  const active = state.audit.flatMap(event =>
    event.asOf <= asOf && event.decision.hold && event.decision.hold.expires > asOf ? [event.decision.hold] : []);
  const used = new Map<number, number>();
  const flags: string[] = [];
  for (const held of active) {
    if (state.ceilingWatts === null || held.watts > state.ceilingWatts) flags.push(held.key + ": above the planning ceiling");
    for (let slot = held.start; slot < held.end; slot++) used.set(slot, (used.get(slot) ?? 0) + held.watts);
  }
  if (state.ceilingWatts !== null)
    for (const [slot, watts] of used) if (watts > state.ceilingWatts) flags.push(slot + ": overallocated");
  return flags;
}
