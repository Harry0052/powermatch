import {parentPort,workerData} from "node:worker_threads";
import {Ledger} from "../src/ledger.ts";
import {offers,job,hour} from "./scenario.ts";
const ledger=new Ledger(workerData.db);
try{parentPort?.postMessage(ledger.reserve(offers,{...job,key:workerData.key},hour));}
finally{ledger.close();}
