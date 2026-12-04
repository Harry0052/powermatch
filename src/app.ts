import {checkLedger, formatEur, formatMilli, newState, submit} from "./matcher.ts";
import type {Context, PriceBook, Region, State} from "./matcher.ts";

const REGIONS: Region[] = ["DE", "FR"];
const PRICE_LABEL: Record<Region, string> = {
  DE: "DE-LU day-ahead price",
  FR: "France day-ahead price",
};
const SHARE_LABEL: Record<Region, string> = {
  DE: "Germany renewable share of load",
  FR: "France renewable share of load",
};

const el = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const input = (id: string) => el<HTMLInputElement>(id);
const num = (id: string) => input(id).valueAsNumber;
const time = (absolute: number) => new Date(absolute * 3_600_000).toISOString().slice(0, 16).replace("T", " ") + " UTC";
const dayHour = () => Date.parse(input("day").value + "T00:00:00Z") / 3_600_000;
const shareText = (value: number) => (Math.round(value * 100) / 100).toFixed(2);

type PriceFile = {
  digest: string;
  regions: {DE: {prices: number[]}; FR: {prices: number[]}};
  firstHour: number;
  hours: number;
};
type Block = {startUtc: string; endUtc: string; eurForOneMegawatt: string};
type Finding = {dearest4h: Block; cheapest4h: Block};

let state: State = newState();
let book: PriceBook | null = null;
let context: Context | null = null;
let finding: Finding | null = null;
let digest = "";

function card(title: string, body: string) {
  const article = document.createElement("article");
  const heading = document.createElement("h3");
  const copy = document.createElement("p");
  heading.textContent = title;
  copy.textContent = body;
  article.append(heading, copy);
  return article;
}

function marked(dayStart: number): {start: number; end: number} | null {
  if (!finding) return null;
  for (const block of [finding.dearest4h, finding.cheapest4h]) {
    const start = Date.parse(block.startUtc) / 3_600_000;
    const end = Date.parse(block.endUtc) / 3_600_000;
    if (start >= dayStart && end <= dayStart + 24) return {start, end};
  }
  return null;
}

function chart(region: Region, dayStart: number) {
  const prices = book!.milliEurPerMwh[region].slice(dayStart - book!.firstHour, dayStart - book!.firstHour + 24);
  const shares = context!.regions[region].slice(dayStart - book!.firstHour, dayStart - book!.firstHour + 24);
  const hold = state.audit.at(-1)?.decision.hold;
  const named = region === "DE" ? marked(dayStart) : null;
  const min = Math.min(0, ...prices);
  const max = Math.max(0, ...prices);
  const span = max - min || 1;
  const wrap = document.createElement("article");
  const heading = document.createElement("h3");
  heading.textContent = region === "DE" ? "Germany–Luxembourg" : "France";
  const plot = document.createElement("div");
  plot.className = "plot";
  const zero = document.createElement("div");
  zero.className = "zero";
  zero.style.top = `${((max - 0) / span) * 100}%`;
  plot.append(zero);
  const shareRow = document.createElement("div");
  shareRow.className = "shares";
  const cap = document.createElement("div");
  cap.className = "share-cap";
  shareRow.append(cap);
  for (let hourOfDay = 0; hourOfDay < 24; hourOfDay++) {
    const absolute = dayStart + hourOfDay;
    const price = prices[hourOfDay];
    const share = shares[hourOfDay];
    const picked = Boolean(hold && hold.region === region && absolute >= hold.start && absolute < hold.end);
    const namedHour = Boolean(named && absolute >= named.start && absolute < named.end);
    const column = document.createElement("div");
    column.className = "col" + (picked ? " picked" : namedHour ? " named" : "");
    const bar = document.createElement("div");
    bar.className = "bar " + (price < 0 ? "neg" : "pos");
    const valueTop = ((max - price) / span) * 100;
    const zeroTop = ((max - 0) / span) * 100;
    bar.style.top = `${Math.min(zeroTop, valueTop)}%`;
    bar.style.height = `${Math.max(Math.abs(valueTop - zeroTop), 0.7)}%`;
    bar.title = `${hourOfDay}:00 UTC · ${formatMilli(price)} EUR/MWh`;
    column.append(bar);
    if (hourOfDay % 6 === 0) {
      const tick = document.createElement("span");
      tick.textContent = String(hourOfDay);
      column.append(tick);
    }
    plot.append(column);
    const pip = document.createElement("div");
    pip.className = "pip" + (picked ? " picked" : "");
    pip.style.height = `${Math.max(0, Math.min(share, 120)) / 120 * 100}%`;
    pip.title = `${hourOfDay}:00 UTC · ${shareText(share)}%`;
    shareRow.append(pip);
  }
  const table = document.createElement("table");
  const caption = document.createElement("caption");
  caption.textContent = `${PRICE_LABEL[region]} and ${SHARE_LABEL[region]}`;
  const head = document.createElement("tr");
  for (const label of ["Hour (UTC)", "EUR/MWh", "Renewable share %"]) {
    const cell = document.createElement("th");
    cell.textContent = label;
    head.append(cell);
  }
  const body = document.createElement("tbody");
  body.append(head);
  for (let hourOfDay = 0; hourOfDay < 24; hourOfDay++) {
    const row = document.createElement("tr");
    for (const value of [String(hourOfDay).padStart(2, "0") + ":00", formatMilli(prices[hourOfDay]), shareText(shares[hourOfDay])]) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    body.append(row);
  }
  table.append(caption, body);
  const details = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = "Hourly values";
  details.append(summary, table);
  const note = document.createElement("p");
  note.className = "scale";
  note.textContent = `Price scale ${formatMilli(min)} to ${formatMilli(max)} EUR/MWh, including zero. Share row is 0–120%.`;
  wrap.append(heading, plot, shareRow, note, details);
  return wrap;
}

function showDay() {
  if (!book || !context) return;
  const start = dayHour();
  if (!Number.isInteger(start) || start < book.firstHour || start + 24 > book.firstHour + book.hours) {
    el("charts").textContent = "That UTC date is outside the pinned November 2024 window.";
    return;
  }
  el("charts").replaceChildren(...REGIONS.map(region => chart(region, start)));
}

function showAudit(asOf: number) {
  const list = document.createElement("ol");
  for (const event of state.audit) {
    const held = event.decision.hold;
    const item = document.createElement("li");
    item.textContent = held
      ? `${event.key}: ${held.expires <= asOf ? "Expired" : "Planning hold"} · ${PRICE_LABEL[held.region]} · ${time(held.start)} · ${formatEur(held.nanoEur)} EUR`
      : `${event.key}: No window`;
    list.append(item);
  }
  const flags = checkLedger(state, asOf);
  const line = document.createElement("p");
  line.textContent = flags.length ? `Ledger check: ${flags.join(", ")}` : "Ledger check: the planning ceiling is not exceeded.";
  el("audit").replaceChildren(list, line);
}

function ceilingWatts(draw: number): number {
  if (state.ceilingWatts !== null) return state.ceilingWatts;
  return input("ceiling").value.trim() === "" ? draw : num("ceiling");
}

function applyBlock(block: Block) {
  input("day").value = block.startUtc.slice(0, 10);
  const start = new Date(block.startUtc);
  input("clock").value = String(start.getUTCHours());
  const end = new Date(block.endUtc);
  input("earliest").value = String(start.getUTCHours());
  input("deadline").value = String((Date.parse(block.endUtc) - Date.parse(block.startUtc.slice(0, 10) + "T00:00:00Z")) / 3_600_000);
  input("duration").value = String((end.getTime() - start.getTime()) / 3_600_000);
  showDay();
}

input("day").addEventListener("change", showDay);
el<HTMLButtonElement>("show-dear").addEventListener("click", () => finding && applyBlock(finding.dearest4h));
el<HTMLButtonElement>("show-cheap").addEventListener("click", () => finding && applyBlock(finding.cheapest4h));

try {
  const [priceResponse, contextResponse, findingResponse] = await Promise.all([
    fetch("data/prices.json"), fetch("data/context.json"), fetch("data/finding.json"),
  ]);
  if (!priceResponse.ok || !contextResponse.ok || !findingResponse.ok) throw Error("Missing pinned files");
  const priceFile = await priceResponse.json() as PriceFile;
  context = await contextResponse.json() as Context;
  finding = await findingResponse.json() as Finding;
  digest = priceFile.digest;
  book = {
    firstHour: priceFile.firstHour,
    hours: priceFile.hours,
    milliEurPerMwh: {DE: priceFile.regions.DE.prices, FR: priceFile.regions.FR.prices},
  };
  showDay();
  el<HTMLButtonElement>("evaluate").disabled = false;
} catch {
  el("charts").textContent = "Could not read the pinned series. Start the demo with npm run demo, or open the GitHub Pages site.";
}

el<HTMLFormElement>("request").addEventListener("submit", event => {
  event.preventDefault();
  if (!book || !el<HTMLFormElement>("request").reportValidity()) return;
  try {
    const draw = num("watts");
    const ceiling = ceilingWatts(draw);
    const asOf = dayHour() + num("clock");
    const choice = input("region").value;
    const decision = submit(state, book, ceiling, {
      key: input("key").value,
      regions: choice === "both" ? ["DE", "FR"] : [choice as Region],
      watts: draw,
      start: dayHour() + num("earliest"),
      deadline: dayHour() + num("deadline"),
      duration: num("duration"),
      ttl: num("ttl"),
    }, asOf, context ?? undefined);
    input("ceiling").value = String(state.ceilingWatts);
    input("ceiling").disabled = true;
    input("export").disabled = false;
    const held = decision.hold;
    el("result").textContent = held
      ? `Planning hold · ${PRICE_LABEL[held.region]} · ${time(held.start)} → ${time(held.end)} · ${formatEur(held.nanoEur)} EUR · expires ${time(held.expires)}`
      : "No window fits this request.";
    el("options").replaceChildren(...decision.options.map(option => {
      const bits = [option.reason];
      if (option.start !== null) bits.push(`${time(option.start)} · ${formatEur(option.nanoEur ?? 0)} EUR`);
      if (option.headroomWatts !== null) bits.push(`${option.headroomWatts.toLocaleString("en-GB")} W of the ceiling would remain`);
      if (held && option.region === held.region && decision.retrospective)
        bits.push(`Retrospective ${SHARE_LABEL[option.region]} averaged ${shareText(decision.retrospective.share)}% (shown to 2 decimal places). Not used to choose the window.`);
      return card(PRICE_LABEL[option.region], bits.join(" · "));
    }));
    showAudit(state.lastAsOf ?? asOf);
    showDay();
  } catch (error) {
    el("result").textContent = error instanceof Error ? error.message : "Invalid request.";
  }
});

el("reset").addEventListener("click", () => {
  state = newState();
  input("ceiling").disabled = false;
  input("export").disabled = true;
  el("options").replaceChildren();
  el("audit").textContent = "No requests yet.";
  el("result").textContent = "Local ledger reset. The published prices are unchanged.";
  showDay();
});

el("export").addEventListener("click", () => {
  const payload = {version: 2, ceilingWatts: state.ceilingWatts, bookSha256: digest,
    note: "Advisory replay of published day-ahead prices. Not a bid, a reservation, or a bill.", state};
  const href = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], {type: "application/json"}));
  const link = document.createElement("a");
  link.href = href;
  link.download = "powermatch-audit.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(href), 5000);
});
