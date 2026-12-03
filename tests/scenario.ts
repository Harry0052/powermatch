import type {Offer,Job} from "../src/matcher.ts";
export const hour=480672; // Source-backed timestamp; kept consistent with imported data.
export const offers:Offer[]=[{
  id:"declared-de",site:"virtual-de",region:"DE",resource:"accelerator",watts:12000,units:4,
  start:hour+8,end:hour+12,published:hour,expires:hour+24,status:"approved",
  provenance:"Compatibility figures declared by the project acceptance specification"
},{
  id:"declared-fr",site:"virtual-fr",region:"FR",resource:"accelerator",watts:12000,units:4,
  start:hour+10,end:hour+14,published:hour,expires:hour+24,status:"approved",
  provenance:"Alternate virtual declaration for test-only coverage"
}];
export const job:Job={key:"job-a",regions:["DE"],resource:"accelerator",watts:9000,units:3,
  start:hour+8,deadline:hour+12,duration:4,ttl:2};
