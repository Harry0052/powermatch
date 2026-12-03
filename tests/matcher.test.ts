import assert from "node:assert/strict";
import {test} from "node:test";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Worker} from "node:worker_threads";
import {Ledger} from "../src/ledger.ts";
import {newState,overlap,submit,checkLedger} from "../src/matcher.ts";
import {offers,job,hour} from "./scenario.ts";

test("a 9 kW matched request leaves exactly 3 kW in the 12 kW spec window",()=>{
  const state=newState(), decision=submit(state,offers,job,hour);
  assert.equal(decision.hold?.offer,"declared-de");
  assert.equal(decision.options[0].remainingWatts,3000);
  assert.equal(decision.options[1].reason,"Region not permitted");
  assert.deepEqual(checkLedger(state,offers,hour),[]);
});

test("contention, expiry, independent accounting and idempotent replay",()=>{
  const state=newState(), initial=submit(state,offers,job,hour);
  const following={...job,key:"job-b"};
  assert.equal(submit(state,offers,following,hour).hold,null);
  assert.equal(state.audit.length,2);
  assert.ok(submit(state,offers,{...job,key:"job-c"},hour+2).hold);
  assert.deepEqual(submit(state,offers,job,hour),initial); // delayed/out-of-order duplicate
  assert.throws(()=>submit(state,offers,{...job,watts:8000},hour+1),/already used/);
  assert.throws(()=>submit(state,offers,{...job,key:"stale"},hour+1),/Stale/);
  assert.deepEqual(checkLedger(state,offers,hour+2),[]);
  assert.equal(state.audit[0].decision.hold?.expires,hour+2);
});

test("rejects unpublished, revoked, expired, unapproved and overlapping declarations",()=>{
  const initial=offers[0];
  const cases=[{...initial,published:hour+1},{...initial,status:"revoked" as const},
    {...initial,status:"unverified" as const},{...initial,published:hour-2,expires:hour}];
  for(const offer of cases)assert.equal(submit(newState(),[offer],job,hour).hold,null);
  assert.throws(()=>submit(newState(),[initial,{...initial,id:"other"}],job,hour),/Overlapping/);
  assert.equal(overlap(7,8,8,11),false);
  assert.equal(submit(newState(),[{...initial,start:hour+12,end:hour+13}],job,hour).hold,null);
});

test("eligible windows are ranked without looking at observed renewable shares",()=>{
  const context=JSON.parse(readFileSync("web/data/context.json","utf8"));
  assert.equal(context.regions.DE.length,720);assert.equal(context.regions.FR.length,720);
  const a=submit(newState(),offers,job,hour,context);
  const reverse={...context,regions:{DE:context.regions.DE.map((x:number)=>-x),FR:context.regions.FR}};
  const b=submit(newState(),offers,job,hour,reverse);
  assert.deepEqual(a.hold,b.hold);
  assert.ok(a.retrospective?.share);assert.equal(a.retrospective!.share,-b.retrospective!.share);
});

test("queue retries three times, dead-letters and does not create duplicates",()=>{
  const ledger=new Ledger(":memory:");
  try{
    const first=ledger.reserve(offers,job,hour);
    assert.deepEqual(ledger.reserve(offers,job,hour),first);
    const seen:string[]=[];
    const handler=(event:{key:string})=>{seen.push(event.key);throw Error("temporary delivery error");};
    assert.equal(ledger.deliver(handler),1);assert.equal(ledger.deliver(handler),1);
    assert.equal(ledger.deliver(handler),1);assert.equal(ledger.deliver(handler),0);
    assert.deepEqual(seen,[job.key,job.key,job.key]);
    assert.equal(ledger.db.prepare("SELECT status FROM outbox").get()?.status,"dead");
  }finally{ledger.close();}
});

test("competing readers and writers are atomic across independent SQLite connections",async()=>{
  const dir=mkdtempSync(join(tmpdir(),"powermatch-")),db=join(dir,"test.sqlite");
  try{
    new Ledger(db).close();
    const result=await Promise.all(["worker-a","worker-b","worker-c","worker-d"].map(key=>new Promise<any>((resolve,reject)=>{
      const w=new Worker(new URL("./racer.ts",import.meta.url),{workerData:{db,key}});
      w.once("message",resolve);w.once("error",reject);w.once("exit",code=>{if(code!==0)reject(Error("Worker failed"));});
    })));
    assert.equal(result.filter(x=>x.hold).length,1);
    const ledger=new Ledger(db);
    try{
      assert.equal(ledger.db.prepare("SELECT COUNT(*) AS n FROM holds").get()?.n,1);
      assert.equal(ledger.db.prepare("SELECT COUNT(*) AS n FROM requests").get()?.n,4);
    }finally{ledger.close();}
  }finally{rmSync(dir,{recursive:true,force:true});}
});

test("exported audit replays and rejects a changed decision",async()=>{
  const {replay}=await import("../scripts/replay.ts");
  const context=JSON.parse(readFileSync("web/data/context.json","utf8"));
  const state=newState();
  submit(state,offers,job,hour,context);
  submit(state,offers,{...job,key:"other"},hour,context);
  assert.deepEqual(replay({version:1,offers,state},context),{checked:2,overallocations:0});
  state.audit[0].decision.options[0].remainingWatts=999;
  assert.throws(()=>replay({version:1,offers,state},context),/differs/);
});
