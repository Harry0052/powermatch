import {newState,submit,checkLedger} from "./matcher.ts";
import type {Context,Offer,Region,Job} from "./matcher.ts";
const el=<T extends HTMLElement>(id:string)=>document.getElementById(id) as T;
const input=(id:string)=>el<HTMLInputElement>(id);
const str=(id:string)=>input(id).value;
const num=(id:string)=>input(id).valueAsNumber;
const limit=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
const time=(hour:number)=>new Date(hour*3600000).toISOString().slice(0,16).replace("T"," ")+" UTC";
const day=()=>Date.parse(str("day")+"T00:00:00Z")/3600000;
let state=newState(),offers:Offer[]|null=null,context:Context|undefined;
function card(title:string,desc:string){
  const a=document.createElement("article"),h=document.createElement("h3"),p=document.createElement("p");
  h.textContent=title;p.textContent=desc;a.append(h,p);return a;
}
const countries:Record<Region,string>={DE:"Germany",FR:"France"};
function showContext(){
  if(!context)return;
  const since=day()-context.firstHour;
  el("context").replaceChildren(...(["DE","FR"] as Region[]).map(region=>{
    const rows=context!.regions[region].slice(since,since+24);
    return rows.length===24?card(countries[region],`${limit.format(rows.reduce((a,b)=>a+b,0)/24)}% mean hourly share · ${limit.format(Math.min(...rows))}–${limit.format(Math.max(...rows))}% observed range`):card(countries[region],"No data for this date");
  }));
}
input("day").addEventListener("change",showContext);
try{
  const response=await fetch("data/context.json");
  if(!response.ok)throw Error("No observations");
  context=await response.json() as Context;showContext();
}catch{el("context").textContent="Could not load public observations. Start the demo over HTTP.";}
function makeOffers():Offer[]{
  const start=day();
  return (["DE","FR"] as Region[]).map(region=>{
    const prefix=region.toLowerCase();
    return {id:prefix+"-declared",site:"virtual-"+prefix,region,resource:"accelerator",
      watts:num(prefix+"-watts"),units:num(prefix+"-units"),start,end:start+48,published:start,
      expires:start+48,status:"approved",provenance:"User-declared scenario inputs, not public capacity data"};
  });
}
function toggleSetup(disabled:boolean){
  document.querySelectorAll<HTMLInputElement>("#setup input").forEach(n=>n.disabled=disabled);
  input("day").disabled=disabled;
  input("export").disabled=!disabled;
}
function showAudit(asOf:number){
  const a=el("audit"),rows=document.createElement("ol");
  for(const event of state.audit){
    const h=event.decision.hold,li=document.createElement("li");
    li.textContent=h?`${event.key}: ${h.expires<=asOf ? "Expired" : "Held"} · ${countries[h.region]} · ${time(h.start)} · ${h.watts} W / ${h.units} units`:`${event.key}: No match`;
    rows.append(li);
  }
  const result=document.createElement("p");
  const flags=checkLedger(state,offers??[],asOf);
  result.textContent=flags.length?`Ledger check: ${flags.join(", ")}`:"Ledger check: zero overallocations.";
  a.replaceChildren(rows,result);
}
el("request").addEventListener("submit",event=>{
  event.preventDefault();
  if(!offers&&!el<HTMLFormElement>("setup").reportValidity())return;
  el("options").replaceChildren();
  try{
    const range=str("region");
    const asOf=day()+num("clock"), job:Job={key:str("key"),regions:range==="both"?["DE","FR"]:[range as Region],
      resource:"accelerator",watts:num("watts"),units:num("units"),start:day()+num("earliest"),
      deadline:day()+num("deadline"),duration:num("duration"),ttl:num("ttl")};
    const draft=offers??makeOffers();
    const decision=submit(state,draft,job,asOf,context);
    offers=draft;toggleSetup(true);
    const h=decision.hold;
    el("result").textContent=h?
      `${h.expires<=asOf?"Recorded expired hold":"Advisory hold"} · ${countries[h.region]} · ${time(h.start)} → ${time(h.end)} · expires ${time(h.expires)}`:"No matching window.";
    el("options").replaceChildren(...decision.options.map(option=>{
      let detail=option.reason;
      if(option.remainingWatts!==undefined)detail+=` · ${option.remainingWatts} W and ${option.remainingUnits} units remain if selected`;
      if(h?.offer===option.offer && decision.retrospective)
        detail+=` · ${limit.format(decision.retrospective.share)}% observed mean renewable share during this window (retrospective only)`;
      return card(option.site,detail);
    }));
    showAudit(state.lastAsOf??asOf);
  }catch(e){el("result").textContent=e instanceof Error?e.message:"Invalid request.";}
});
el("reset").addEventListener("click",()=>{
  state=newState();offers=null;toggleSetup(false);
  el("options").replaceChildren();el("audit").textContent="No requests submitted.";
  el("result").textContent="Local ledger reset.";
});
el("export").addEventListener("click",()=>{
  const href=URL.createObjectURL(new Blob([JSON.stringify({version:1,simulation:"advisory only",offers,state},null,2)],{type:"application/json"}));
  const a=document.createElement("a");a.href=href;a.download="powermatch-audit.json";a.click();
  setTimeout(()=>URL.revokeObjectURL(href),5000);
});
