import {DatabaseSync} from "node:sqlite";
import {newState,submit} from "./matcher.ts";
import type {Offer, Job, State, Context, Decision} from "./matcher.ts";

export class Ledger {
  db: DatabaseSync;
  constructor(path: string) {
    this.db=new DatabaseSync(path);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS accepted_offers (
        id TEXT PRIMARY KEY, declaration TEXT NOT NULL CHECK(json_valid(declaration))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS requests (
        seq INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, as_of INTEGER NOT NULL,
        fingerprint TEXT NOT NULL, decision TEXT NOT NULL CHECK(json_valid(decision))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS holds (
        key TEXT PRIMARY KEY REFERENCES requests(key), offer_id TEXT NOT NULL REFERENCES accepted_offers(id),
        expires INTEGER NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends>starts),
        watts INTEGER NOT NULL CHECK(watts>0), units INTEGER NOT NULL CHECK(units>0)
      ) STRICT;
      CREATE INDEX IF NOT EXISTS holds_expiry_idx ON holds(expires);
      CREATE TABLE IF NOT EXISTS outbox (
        key TEXT PRIMARY KEY REFERENCES requests(key), attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','done','dead'))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS outbox_pending_idx ON outbox(status,key);`);
  }
  reserve(offers: Offer[], job: Job, asOf: number, context?: Context): Decision {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const state=newState();
      const records=this.db.prepare("SELECT key,as_of,fingerprint,decision FROM requests ORDER BY seq").all();
      for (const item of records) state.audit.push({key:String(item.key),asOf:Number(item.as_of),
        fingerprint:String(item.fingerprint),decision:JSON.parse(String(item.decision))});
      state.lastAsOf=state.audit.at(-1)?.asOf??null;
      const registry=this.db.prepare("SELECT declaration FROM accepted_offers").all()
        .map(row=>JSON.parse(String(row.declaration)) as Offer);
      const seen=new Set(offers.map(o=>o.id));
      // An active hold that was accepted under a different declaration cannot be bypassed
      // by omitting that offer, then presenting an overlapping replacement for its site.
      const known=registry.filter(o=>!seen.has(o.id));
      if(!state.audit.some(e=>e.key===job.key) && known.some(o=>state.audit.some(e=>e.decision.hold?.offer===o.id
        && e.decision.hold.expires>asOf) && offers.some(next=>next.site===o.site && next.start<o.end && o.start<next.end)))
        throw Error("An overlapping prior declaration has active holds.");
      const decision=submit(state,offers,job,asOf,context);
      if(state.audit.length>records.length){
        if(Number(this.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status='pending'").get()?.n)>=100)
          throw Error("Decision queue full; drain the local outbox before retry.");
        const add=this.db.prepare("INSERT OR IGNORE INTO accepted_offers(id,declaration) VALUES (?,?)");
        for(const offer of offers){
          const declaration=JSON.stringify(Object.fromEntries(Object.entries(offer).sort(([a],[b])=>a.localeCompare(b))));
          add.run(offer.id,declaration);
          if(this.db.prepare("SELECT declaration FROM accepted_offers WHERE id=?").get(offer.id)?.declaration!==declaration)
            throw Error("Offer ID already recorded with a different declaration.");
        }
        const event=state.audit.at(-1)!;
        this.db.prepare("INSERT INTO requests(key,as_of,fingerprint,decision) VALUES(?,?,?,?)")
          .run(job.key,asOf,event.fingerprint,JSON.stringify(decision));
        this.db.prepare("INSERT INTO outbox(key) VALUES(?)").run(job.key);
        const hold=decision.hold;
        if(hold)this.db.prepare("INSERT INTO holds VALUES(?,?,?,?,?,?,?)")
          .run(job.key,hold.offer,hold.expires,hold.start,hold.end,hold.watts,hold.units);
      }
      this.db.exec("COMMIT");
      return decision;
    }catch(e){this.db.exec("ROLLBACK");throw e;}
  }
  // Single-process administrative drain. A crash before commit redelivers the same key.
  // Consumers must deduplicate by key and should never use this to dispatch physical work.
  deliver(handler:(event:{key:string;decision:Decision})=>void, maximum=20): number{
    if(!Number.isInteger(maximum)||maximum<1||maximum>20)throw Error("Drain limit must be 1–20.");
    this.db.exec("BEGIN IMMEDIATE");
    try{
      const pending=this.db.prepare(`SELECT o.key,o.attempts,r.decision FROM outbox o
        JOIN requests r ON o.key=r.key WHERE o.status='pending' ORDER BY r.seq LIMIT ?`).all(maximum);
      const mark=this.db.prepare("UPDATE outbox SET status=?,attempts=attempts+1 WHERE key=?");
      for(const row of pending){
        let status="done";
        try{handler({key:String(row.key),decision:JSON.parse(String(row.decision))});}
        catch{status=Number(row.attempts)>=2?"dead":"pending";}
        mark.run(status,row.key);
      }
      this.db.exec("COMMIT");return pending.length;
    }catch(e){this.db.exec("ROLLBACK");throw e;}
  }
  close(){this.db.close();}
}
