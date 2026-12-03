import {readFileSync} from "node:fs";
import {isDeepStrictEqual} from "node:util";
import {checkLedger,newState,submit} from "../src/matcher.ts";
import type {Context,Job,Offer,State} from "../src/matcher.ts";

export function replay(artifact:{version:number;offers:Offer[];state:State},context:Context){
  if(artifact?.version!==1 || !Array.isArray(artifact.offers)
    || !Array.isArray(artifact.state?.audit) || artifact.state.audit.length>5000)
    throw Error("Expected a version 1 PowerMatch audit (at most 5,000 decisions).");
  const state=newState();
  for(const event of artifact.state.audit){
    const [regions,resource,watts,units,start,deadline,duration,ttl]=JSON.parse(event.fingerprint);
    const job:Job={key:event.key,regions,resource,watts,units,start,deadline,duration,ttl};
    const decision=submit(state,artifact.offers,job,event.asOf,context);
    if(!isDeepStrictEqual(decision,event.decision)) throw Error("Decision differs for "+job.key);
    const flags=checkLedger(state,artifact.offers,event.asOf);
    if(flags.length)throw Error(flags.join(", "));
  }
  if(!isDeepStrictEqual(state,artifact.state))throw Error("Ledger ordering or replay fingerprint differs.");
  return {checked:state.audit.length,overallocations:0};
}
if(import.meta.main){
  const file=process.argv[2];
  if(!file)throw Error("Usage: node scripts/replay.ts path/to/powermatch-audit.json");
  const artifact=JSON.parse(readFileSync(file,"utf-8"));
  const context=JSON.parse(readFileSync("web/data/context.json","utf-8"));
  console.log(JSON.stringify(replay(artifact,context)));
}
