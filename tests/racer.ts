import {parentPort, workerData} from "node:worker_threads";
import {Ledger} from "../src/ledger.ts";
import {book, bookSha256, ceiling, hour, job} from "./scenario.ts";

const ledger = new Ledger(workerData.db);
try {
  parentPort?.postMessage(ledger.reserve(book, ceiling, bookSha256, {...job, key: workerData.key}, hour));
} finally {
  ledger.close();
}
