export type Region = "DE" | "FR";
export type Resource = "accelerator" | "cpu";
export type Offer = {
  id: string; site: string; region: Region; resource: Resource; watts: number; units: number;
  start: number; end: number; expires: number; published: number; provenance: string;
  status: "approved" | "revoked" | "unverified";
};
export type Job = {
  key: string; regions: Region[]; resource: Resource; watts: number; units: number;
  start: number; deadline: number; duration: number; ttl: number;
};
export type Hold = {
  key: string; offer: string; site: string; start: number; end: number; expires: number;
  watts: number; units: number; region: Region; provenance: string;
};
export type Option = {
  offer: string; site: string; start?: number; reason: string; remainingWatts?: number;
  remainingUnits?: number; provenance: string;
};
export type Context = { firstHour: number; hours: number; regions: Record<Region, number[]> };
export type State = {
  lastAsOf: number | null;
  audit: { key: string; asOf: number; fingerprint: string; decision: Decision }[];
};
export type Decision = {
  options: Option[]; hold: Hold | null; retrospective: { share: number; region: Region } | null;
};

const regions: Region[] = ["DE", "FR"];
const resources: Resource[] = ["accelerator", "cpu"];
const id = (value: string) => typeof value === "string" && /^[A-Za-z0-9][A-Za-z0-9_-]{0,47}$/.test(value);
const hour = (value: number) => Number.isSafeInteger(value) && value >= 0 && value <= 1_000_000;
const positive = (value: number, upper: number) => Number.isSafeInteger(value) && value > 0 && value <= upper;
export const newState = (): State => ({lastAsOf: null, audit: []});
export const overlap = (a: number,b: number,c: number,d: number) => a < d && c < b;

export function validateOffers(offers: Offer[]): void {
  if (!Array.isArray(offers) || offers.length < 1 || offers.length > 100) throw Error("Supply 1–100 offers.");
  const offerIds = new Set<string>();
  for (const o of offers) {
    if (!o || !id(o.id) || !id(o.site) || offerIds.has(o.id) || !regions.includes(o.region)
      || !resources.includes(o.resource) || !positive(o.watts, 10_000_000) || !positive(o.units, 100_000)
      || ![o.start,o.end,o.expires,o.published].every(hour) || o.end <= o.start || o.expires <= o.published
      || !["approved","revoked","unverified"].includes(o.status)
      || typeof o.provenance !== "string" || !o.provenance.trim() || o.provenance.length > 180)
      throw Error("Invalid or duplicate offer; check its window, capacity, status and evidence.");
    // Even different resource classes may share site power; require an explicit single
    // capacity offer per site-slot rather than summing overlapping documents.
    if (offers.some(prior => offerIds.has(prior.id) && prior.site === o.site
      && overlap(prior.start, prior.end, o.start, o.end)))
      throw Error("Overlapping offers at one site cannot define independent site capacity.");
    offerIds.add(o.id);
  }
}

function validateJob(job: Job, asOf: number): void {
  if (!job || !id(job.key) || !Array.isArray(job.regions) || !job.regions.length
    || job.regions.some(region => !regions.includes(region)) || !resources.includes(job.resource)
    || !positive(job.watts,10_000_000) || !positive(job.units,100_000)
    || ![asOf,job.start,job.deadline].every(hour) || job.start < asOf
    || job.deadline <= job.start || job.deadline - job.start > 168
    || !positive(job.duration,168) || job.duration > job.deadline - job.start || !positive(job.ttl,24))
    throw Error("Invalid request: use integer watts, whole UTC hours, and a deadline up to seven days out.");
}

function rationale(o: Offer, job: Job, asOf: number): string | null {
  if (o.published > asOf) return "Not published as of request";
  if (o.expires <= asOf) return "Offer expired";
  if (o.status === "revoked") return "Offer revoked";
  if (o.status === "unverified") return "Offer not approved";
  if (!job.regions.includes(o.region)) return "Region not permitted";
  if (job.resource !== o.resource) return "Resource class mismatch";
  if (o.watts < job.watts) return "Insufficient declared power";
  if (o.units < job.units) return "Insufficient declared resource units";
  if (Math.max(o.start,job.start) + job.duration > Math.min(o.end,job.deadline))
    return "No contiguous time window before deadline";
  return null;
}

export function submit(state: State, offers: Offer[], job: Job, asOf: number, context?: Context): Decision {
  if (!job || !id(job.key) || !hour(asOf)) throw Error("Invalid request key or as-of hour.");
  const old = state.audit.find(event => event.key === job.key);
  validateJob(job,old?.asOf ?? asOf);
  const fingerprint = JSON.stringify([Array.from(new Set(job.regions)).sort(),job.resource,
    job.watts,job.units,job.start,job.deadline,job.duration,job.ttl]);
  if (old) {
    if (old.fingerprint !== fingerprint) throw Error("This key was already used for different request details.");
    return structuredClone(old.decision);
  }
  if (state.lastAsOf !== null && asOf < state.lastAsOf) throw Error("Stale request: ledger time cannot move backward.");
  validateOffers(offers);
  const active = state.audit.flatMap(event => event.decision.hold && event.decision.hold.expires > asOf
    ? [event.decision.hold] : []);
  const candidates: {offer: Offer; option: Option}[] = [];
  const options = offers.map(o => {
    const base = {offer:o.id,site:o.site,provenance:o.provenance};
    const reason = rationale(o,job,asOf);
    if (reason) return {...base,reason};
    for (let start=Math.max(o.start,job.start); start+job.duration<=Math.min(o.end,job.deadline);start++){
      let remainingWatts=o.watts,remainingUnits=o.units;
      for(let slot=start;slot<start+job.duration;slot++){
        const window=active.filter(h=>h.site===o.site && overlap(h.start,h.end,slot,slot+1));
        remainingWatts=Math.min(remainingWatts,o.watts-window.reduce((sum,h)=>sum+h.watts,0));
        remainingUnits=Math.min(remainingUnits,o.units-window.reduce((sum,h)=>sum+h.units,0));
      }
      if(remainingWatts>=job.watts && remainingUnits>=job.units){
        const option={...base,reason:"Eligible; not selected by earliest-window rule",start,
          remainingWatts:remainingWatts-job.watts,remainingUnits:remainingUnits-job.units};
        candidates.push({offer:o,option});return option;
      }
    }
    return {...base,reason:"Existing holds consume power or units in every fitting window"};
  });
  candidates.sort((a,b)=>a.option.start!-b.option.start! || (a.offer.id<b.offer.id?-1:1));
  let hold: Hold|null=null, retrospective: Decision["retrospective"]=null;
  if(candidates.length){
    const {offer,option}=candidates[0];
    option.reason="Selected by earliest-window rule";
    hold={key:job.key,offer:offer.id,site:offer.site,region:offer.region,start:option.start!,
      end:option.start!+job.duration,expires:Math.min(asOf+job.ttl,offer.expires),
      watts:job.watts,units:job.units,provenance:offer.provenance};
    const signal=context?.regions[offer.region]?.slice(hold.start-context.firstHour,hold.end-context.firstHour);
    if(context && hold.start>=context.firstHour && hold.end<=context.firstHour+context.hours
      && signal?.length===job.duration && signal.every(Number.isFinite))
      retrospective={region:offer.region,share:signal.reduce((sum,x)=>sum+x,0)/signal.length};
  }
  const decision={hold,options,retrospective};
  state.audit.push({key:job.key,asOf,fingerprint,decision:structuredClone(decision)});
  state.lastAsOf=asOf;
  return decision;
}

export function checkLedger(state: State, offers: Offer[], asOf: number): string[] {
  const active=state.audit.flatMap(event=>event.asOf <= asOf && event.decision.hold && event.decision.hold.expires > asOf
    ? [event.decision.hold] : []);
  const checked=new Map<string,{offer:Offer;watts:number;units:number}>();
  const flags:string[]=[];
  for (const h of active){
    const o=offers.find(x=>x.id===h.offer && x.site===h.site);
    if(!o || h.start<o.start || h.end>o.end){flags.push(h.key+": missing provenance or window");continue;}
    for(let t=h.start;t<h.end;t++){
      const key=h.site+"@"+t;
      const sum=checked.get(key)??{offer:o,watts:0,units:0};
      sum.watts+=h.watts;sum.units+=h.units;checked.set(key,sum);
    }
  }
  for(const [key,used] of checked)
    if(used.watts>used.offer.watts||used.units>used.offer.units)flags.push(key+": overallocated");
  return flags;
}
