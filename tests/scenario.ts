import {bookDigest} from "../src/digest.ts";
import type {Job, PriceBook} from "../src/matcher.ts";

// Arithmetic fixture only. These watts and milli-EUR figures are not a published
// series, are not shown in the demo, and must not be cited as measurements.
export const hour = 480672;
export const ceiling = 12_000;
export const book: PriceBook = {
  firstHour: hour,
  hours: 24,
  milliEurPerMwh: {
    DE: Array.from({length: 24}, (_, index) => index >= 8 && index < 12 ? 5_000 : 10_000),
    FR: Array.from({length: 24}, () => 80_000),
  },
};
export const bookSha256 = bookDigest(book);
export const job: Job = {
  key: "job-a", regions: ["DE"], watts: 9_000, start: hour + 8, deadline: hour + 12, duration: 4, ttl: 2,
};
