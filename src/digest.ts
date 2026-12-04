import {createHash} from "node:crypto";
import type {PriceBook} from "./matcher.ts";

/** Same byte string as `canonical()` in scripts/fetch_data.py. */
export function canonicalBook(book: PriceBook): string {
  return JSON.stringify({
    firstHour: book.firstHour,
    hours: book.hours,
    DE: book.milliEurPerMwh.DE,
    FR: book.milliEurPerMwh.FR,
  });
}

export function bookDigest(book: PriceBook): string {
  return createHash("sha256").update(canonicalBook(book)).digest("hex");
}

export function bookFromDocument(doc: {
  firstHour: number;
  hours: number;
  regions: {DE: {prices: number[]}; FR: {prices: number[]}};
}): PriceBook {
  return {
    firstHour: doc.firstHour,
    hours: doc.hours,
    milliEurPerMwh: {DE: doc.regions.DE.prices, FR: doc.regions.FR.prices},
  };
}
