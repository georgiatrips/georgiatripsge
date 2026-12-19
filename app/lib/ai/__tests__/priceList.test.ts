import { test } from "node:test";
import assert from "node:assert/strict";

import { ROUTE_PRICES, routeFaresText, transferRulesText } from "../../transfers/priceList.js";
import { ROUTE_PAGES } from "../../transfers/routePages.js";
import { extractAmounts, validateReply } from "../validator.ts";

test("price list: every route page has the owner's prices", () => {
  for (const route of ROUTE_PAGES) assert.ok((ROUTE_PRICES as Record<string, unknown>)[route.slug], route.slug);
});

test("price list: route text quotes the owner's numbers, typos go to a manager", () => {
  const tbilisi = routeFaresText(ROUTE_PRICES["batumi-to-tbilisi"]);
  assert.deepEqual(extractAmounts(tbilisi).sort((a, b) => a - b), [500, 650, 700, 1200]);
  const bakuriani = routeFaresText(ROUTE_PRICES["batumi-to-bakuriani"]);
  assert.match(bakuriani, /sedan[^,]*: price from a manager/);
  assert.ok(!extractAmounts(bakuriani).includes(50));
  assert.match(routeFaresText(ROUTE_PRICES["tbilisi-to-kazbegi"]), /7–8 passengers: 550 ₾/);
});

test("price list: a reply with a listed price passes, a formula price does not", () => {
  const sources = [routeFaresText(ROUTE_PRICES["batumi-to-tbilisi"]), transferRulesText()];
  const reply = (text: string) => ({ language: "en", reply: text, intent: "transfer_price" as const, needsOperator: false });
  assert.equal(validateReply(reply("A sedan Batumi → Tbilisi is 500 ₾ per vehicle."), sources).ok, true);
  assert.equal(validateReply(reply("An extra stop is 25 ₾."), sources).ok, true);
  assert.equal(validateReply(reply("A sedan is about 450 ₾."), sources).ok, false);
});
