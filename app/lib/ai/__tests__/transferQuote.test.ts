import { test } from "node:test";
import assert from "node:assert/strict";

import { quoteTransfer } from "../../transfers/transferQuote.js";
import { findPlaces, tripPricesText } from "../../transfers/tripEstimate.js";
import { extractAmounts } from "../validator.ts";

const id = (x: string) => ({ id: x });
type Fares = Record<string, number | null>;
const fares = (q: any): Fares => (q?.fares || {}) as Fares;

test("quote: a listed route gives the owner's price, both ways, hotels snapped to the city", () => {
  const q = quoteTransfer(id("batumi_city"), id("tbilisi_city"));
  assert.equal(q?.kind, "fixed");
  assert.deepEqual(q?.fares, { sedan: 500, minivan: 650, jeep: 700, sprinter: 1200 });
  assert.equal(fares(quoteTransfer(id("tbilisi_city"), id("batumi_city"))).sedan, 500);
  assert.equal(quoteTransfer({ lat: 41.645, lng: 41.62 }, id("tbilisi_city"))?.kind, "fixed");
});

test("quote: inside Batumi is the city price", () => {
  const q = quoteTransfer({ lat: 41.645, lng: 41.62 }, { lat: 41.63, lng: 41.6 });
  assert.equal(q?.kind, "fixed");
  assert.equal(fares(q).sedan, 50);
});

test("quote: an unlisted route is estimated from the list, in line with nearby listed prices", () => {
  const q = quoteTransfer(id("kutaisi_airport"), id("gudauri"));
  assert.equal(q?.kind, "estimate");
  // The owner's own answer for this trip (questionnaire T04): SUV 800 ₾.
  assert.ok(Math.abs((fares(q).jeep ?? 0) - 800) <= 120, String(fares(q).jeep));
  const f = fares(q);
  for (const v of ["sedan", "minivan", "jeep", "sprinter"]) assert.equal((f[v] ?? 1) % 10, 0);
  assert.ok((f.sedan ?? 0) < (f.minivan ?? 0));
});

test("quote: Tusheti goes to a manager, Abkhazia is not served", () => {
  assert.equal(quoteTransfer(id("tbilisi_city"), { lat: 42.3709, lng: 45.6331 })?.kind, "operator");
  assert.equal(quoteTransfer(id("batumi_city"), { lat: 43.0, lng: 41.02 })?.kind, "not_served");
});

test("trip prices: places found in Georgian and Russian, with case endings", () => {
  assert.deepEqual(findPlaces("რა ღირს ტრანსფერი ბათუმიდან ვარძიამდე?").map((p: any) => p.name), ["Batumi", "Vardzia"]);
  assert.deepEqual(findPlaces("Сколько стоит трансфер из Батуми в Вардзию?").map((p: any) => p.name), ["Batumi", "Vardzia"]);
  assert.deepEqual(findPlaces("from Kutaisi airport to Gudauri").map((p: any) => p.name), ["Kutaisi Airport (KUT)", "Gudauri"]);
});

test("trip prices: the estimate's amounts are in the text the reply check reads", () => {
  const text = tripPricesText(["Batumi to Vardzia, how much?"]);
  assert.match(text, /NOT in the price list/);
  const q = quoteTransfer(id("batumi_city"), { lat: 41.3811, lng: 43.2841 });
  assert.ok(extractAmounts(text).includes(fares(q).minivan as number));
  assert.equal(tripPricesText(["Hello, do you have tours?"]), "");
});

test("quote: seasonal prices follow the trip date; routes added in the admin are fixed prices", async () => {
  const sp: any = await import("../../transfers/seasonalPrices.js");
  const table = sp.defaultTransferPrices();
  table.routes["tbilisi-airport-to-gudauri"].seasons.winter.sedan = 320;
  table.custom = [{ from: "kutaisi_airport", to: "gudauri", note: "", seasons: Object.fromEntries(sp.SEASON_KEYS.map((s: string) => [s, { sedan: 600, minivan: 700, jeep: 800, sprinter: 1000 }])) }];
  sp.setTransferPrices(table);
  try {
    assert.equal(fares(quoteTransfer(id("tbilisi_airport"), id("gudauri"), { date: "2027-01-15" })).sedan, 320);
    assert.equal(fares(quoteTransfer(id("gudauri"), id("tbilisi_airport"), { date: "2027-07-15" })).sedan, 250);
    assert.equal(quoteTransfer(id("tbilisi_airport"), id("gudauri"), { date: "2027-01-15" })?.season, "winter");
    const q = quoteTransfer(id("gudauri"), id("kutaisi_airport"));
    assert.equal(q?.kind, "fixed");
    assert.equal(fares(q).sedan, 600);
    assert.equal(sp.seasonOf("2027-04-01"), "spring");
    assert.equal(sp.seasonOf("2026-12-01"), "winter");
  } finally {
    sp.setTransferPrices(null);
  }
});
