import { test } from "node:test";
import assert from "node:assert/strict";

import { SEASONAL_QUESTIONNAIRE, seasonalAnswersToTable } from "../../seasonalQuestionnaire.js";
import { ROUTE_PAGES } from "../../transfers/routePages.js";
import { EXTRA_MAIN_ROUTES } from "../../transfers/seasonalPrices.js";

const questions = SEASONAL_QUESTIONNAIRE.sections.flatMap((s: any) => s.groups.flatMap((g: any) => g.questions));

test("seasonal questionnaire: one 4 seasons × 4 vehicles table per route, Batumi city included", () => {
  assert.equal(questions.length, ROUTE_PAGES.length + EXTRA_MAIN_ROUTES.length + 1);
  assert.equal(new Set(questions.map((q: any) => q.id)).size, questions.length);
  for (const q of questions) {
    assert.equal(q.type, "table");
    assert.equal(q.rows.length, 4);
    assert.deepEqual(q.columns.slice(1), ["სედანი ₾", "მინივენი ₾", "ჯიპი / SUV ₾", "სპრინტერი ₾"]);
  }
  assert.ok(questions.some((q: any) => q.id === "S-tbilisi-airport-to-tbilisi"));
});

test("seasonal answers fill only the cells that were given", () => {
  const row = (sedan: string, minivan = "") => ({ "სედანი ₾": sedan, "მინივენი ₾": minivan });
  const answers = {
    "S-tbilisi-airport-to-gudauri": { status: "answered", value: [row("320", "400"), row("260"), row("240 ₾"), row("")] },
    "S-kutaisi_airport--gudauri": { status: "answered", value: [row("600"), row("550"), row("550"), row("560")] },
    "S-batumi-to-tbilisi": { status: "unknown", value: [row("1")] },
  };
  const { table, cells }: any = seasonalAnswersToTable(answers, null);
  assert.equal(cells, 8);
  const g = table.routes["tbilisi-airport-to-gudauri"].seasons;
  assert.equal(g.winter.sedan, 320);
  assert.equal(g.winter.minivan, 400);
  assert.equal(g.spring.minivan, 300); // empty cell keeps the old price
  assert.equal(g.summer.sedan, 240);
  assert.equal(g.autumn.sedan, 250);
  assert.equal(table.routes["batumi-to-tbilisi"].seasons.winter.sedan, 500); // "unknown" is not applied
  const kut = table.custom.find((r: any) => r.from === "kutaisi_airport" && r.to === "gudauri");
  assert.equal(kut?.seasons.autumn.sedan, 560);
});
