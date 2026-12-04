import {DatabaseSync} from "node:sqlite";
import {newState, submit} from "./matcher.ts";
import type {PriceBook, Job, Context, Decision} from "./matcher.ts";

export class Ledger {
  db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS planning (
        id INTEGER PRIMARY KEY CHECK(id=1),
        ceiling_watts INTEGER NOT NULL CHECK(ceiling_watts>0),
        book_sha256 TEXT NOT NULL
      ) STRICT;
      CREATE TABLE IF NOT EXISTS requests (
        seq INTEGER PRIMARY KEY, key TEXT NOT NULL UNIQUE, as_of INTEGER NOT NULL,
        fingerprint TEXT NOT NULL, decision TEXT NOT NULL CHECK(json_valid(decision))
      ) STRICT;
      CREATE TABLE IF NOT EXISTS holds (
        key TEXT PRIMARY KEY REFERENCES requests(key),
        region TEXT NOT NULL CHECK(region IN ('DE','FR')),
        expires INTEGER NOT NULL, starts INTEGER NOT NULL, ends INTEGER NOT NULL CHECK(ends>starts),
        watts INTEGER NOT NULL CHECK(watts>0), nano_eur INTEGER NOT NULL
      ) STRICT;
      CREATE INDEX IF NOT EXISTS holds_expiry_idx ON holds(expires);
      CREATE TABLE IF NOT EXISTS outbox (
        key TEXT PRIMARY KEY REFERENCES requests(key), attempts INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN('pending','done','dead'))
      ) STRICT;
      CREATE INDEX IF NOT EXISTS outbox_pending_idx ON outbox(status,key);`);
  }
  reserve(book: PriceBook, ceilingWatts: number, bookSha256: string, job: Job, asOf: number, context?: Context): Decision {
    if (!/^[a-f0-9]{64}$/.test(bookSha256)) throw Error("Price book digest must be a SHA-256 hex string.");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const state = newState();
      const plan = this.db.prepare("SELECT ceiling_watts, book_sha256 FROM planning WHERE id=1").get();
      if (plan && (Number(plan.ceiling_watts) !== ceilingWatts || String(plan.book_sha256) !== bookSha256))
        throw Error("This ledger is pinned to a different ceiling or price book.");
      const records = this.db.prepare("SELECT key,as_of,fingerprint,decision FROM requests ORDER BY seq").all();
      for (const item of records) state.audit.push({
        key: String(item.key), asOf: Number(item.as_of), fingerprint: String(item.fingerprint),
        decision: JSON.parse(String(item.decision)),
      });
      state.lastAsOf = state.audit.at(-1)?.asOf ?? null;
      state.ceilingWatts = plan ? Number(plan.ceiling_watts) : null;
      const decision = submit(state, book, ceilingWatts, job, asOf, context);
      if (state.audit.length > records.length) {
        if (Number(this.db.prepare("SELECT COUNT(*) AS n FROM outbox WHERE status='pending'").get()?.n) >= 100)
          throw Error("Decision queue full; drain the local outbox before retry.");
        if (!plan) this.db.prepare("INSERT INTO planning(id,ceiling_watts,book_sha256) VALUES (1,?,?)").run(ceilingWatts, bookSha256);
        const event = state.audit.at(-1)!;
        this.db.prepare("INSERT INTO requests(key,as_of,fingerprint,decision) VALUES(?,?,?,?)")
          .run(job.key, asOf, event.fingerprint, JSON.stringify(decision));
        this.db.prepare("INSERT INTO outbox(key) VALUES(?)").run(job.key);
        const hold = decision.hold;
        if (hold) this.db.prepare(
          "INSERT INTO holds(key,region,expires,starts,ends,watts,nano_eur) VALUES(?,?,?,?,?,?,?)")
          .run(job.key, hold.region, hold.expires, hold.start, hold.end, hold.watts, hold.nanoEur);
      }
      this.db.exec("COMMIT");
      return decision;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  // Single-process administrative drain. A crash before commit redelivers the same key.
  // Consumers must deduplicate by key and must not dispatch physical work or place a bid.
  deliver(handler: (event: {key: string; decision: Decision}) => void, maximum = 20): number {
    if (!Number.isInteger(maximum) || maximum < 1 || maximum > 20) throw Error("Drain limit must be 1–20.");
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const pending = this.db.prepare(`SELECT o.key,o.attempts,r.decision FROM outbox o
        JOIN requests r ON o.key=r.key WHERE o.status='pending' ORDER BY r.seq LIMIT ?`).all(maximum);
      const mark = this.db.prepare("UPDATE outbox SET status=?,attempts=attempts+1 WHERE key=?");
      for (const row of pending) {
        let status = "done";
        try { handler({key: String(row.key), decision: JSON.parse(String(row.decision))}); }
        catch { status = Number(row.attempts) >= 2 ? "dead" : "pending"; }
        mark.run(status, row.key);
      }
      this.db.exec("COMMIT");
      return pending.length;
    } catch (error) {
      this.db.exec("ROLLBACK");
      throw error;
    }
  }
  close() { this.db.close(); }
}
