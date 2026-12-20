/**
 * Transfer prices by season: for every route, four seasons × four vehicles
 * (+ an optional minivan price for 7–8 people). Edited in the admin panel
 * (admin → "ტრანსფერის ფასები"), stored in Firestore settings/transfer_prices.
 *
 * Until the owner saves the table, every season gets the questionnaire
 * price list (./priceList.js).
 *
 * Shape:
 *   {
 *     model: "seasonal-1",
 *     city:   { winter: Fares, spring: Fares, summer: Fares, autumn: Fares },   // rides inside Batumi
 *     routes: { [routePages slug]: { note, seasons: { winter: Fares, … } } },  // the route pages
 *     custom: [ { from, to, note, seasons: { winter: Fares, … } } ],          // routes added in the admin
 *   }
 *   Fares = { sedan, minivan, minivan7, jeep, sprinter }, GEL per vehicle, null = no price.
 *
 * Every price user (calculator, route pages, booking check, assistants) reads
 * the "live" table: the server loads it from Firestore (cachedData.js,
 * loadTransferPrices), the calculator gets it as a prop. Without that, the
 * defaults below apply.
 *
 * No Firebase here: the public calculator and the tests import this file.
 */

import { BATUMI_CITY_PRICES, ROUTE_PRICES } from "./priceList";

export const TRANSFER_PRICES_MODEL = "seasonal-1";
export const SEASON_KEYS = ["winter", "spring", "summer", "autumn"];
export const PRICE_VEHICLE_KEYS = ["sedan", "minivan", "jeep", "sprinter"];
const FARE_KEYS = ["sedan", "minivan", "minivan7", "jeep", "sprinter"];

// Calendar seasons, by the date of the trip (Georgian time).
export const SEASONS = {
  winter: { months: [12, 1, 2], en: "Winter", ka: "ზამთარი", ru: "Зима", tr: "Kış", ar: "الشتاء", range: { en: "Dec–Feb", ka: "დეკ–თებ" } },
  spring: { months: [3, 4, 5], en: "Spring", ka: "გაზაფხული", ru: "Весна", tr: "İlkbahar", ar: "الربيع", range: { en: "Mar–May", ka: "მარ–მაი" } },
  summer: { months: [6, 7, 8], en: "Summer", ka: "ზაფხული", ru: "Лето", tr: "Yaz", ar: "الصيف", range: { en: "Jun–Aug", ka: "ივნ–აგვ" } },
  autumn: { months: [9, 10, 11], en: "Autumn", ka: "შემოდგომა", ru: "Осень", tr: "Sonbahar", ar: "الخريف", range: { en: "Sep–Nov", ka: "სექ–ნოე" } },
};

// Main routes that are not route pages yet: in the table from the start,
// without prices, for the owner to fill in. Until then they are estimated.
export const EXTRA_MAIN_ROUTES = [
  { from: "tbilisi_airport", to: "kutaisi_city" },
  { from: "tbilisi_airport", to: "bakuriani" },
  { from: "tbilisi_airport", to: "borjomi" },
  { from: "tbilisi_airport", to: "sighnaghi" },
  { from: "tbilisi_airport", to: "telavi" },
  { from: "tbilisi_airport", to: "mestia" },
  { from: "tbilisi_city", to: "kutaisi_city" },
  { from: "tbilisi_city", to: "mestia" },
  { from: "tbilisi_city", to: "telavi" },
  { from: "kutaisi_airport", to: "gudauri" },
  { from: "kutaisi_airport", to: "kazbegi" },
  { from: "kutaisi_airport", to: "borjomi" },
  { from: "kutaisi_airport", to: "tbilisi_airport" },
];

const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
};

export function cleanFares(src) {
  const out = {};
  for (const k of FARE_KEYS) out[k] = num(src?.[k]);
  return out;
}

const emptyFares = () => cleanFares({});
const allSeasons = (fares) => Object.fromEntries(SEASON_KEYS.map((s) => [s, cleanFares(fares)]));

export function hasAnyFare(fares) {
  return PRICE_VEHICLE_KEYS.some((k) => fares?.[k] != null);
}

/** The questionnaire price list, the same in every season. */
export function defaultTransferPrices() {
  const routes = {};
  for (const [slug, p] of Object.entries(ROUTE_PRICES)) routes[slug] = { note: p.note || "", seasons: allSeasons(p) };
  return {
    model: TRANSFER_PRICES_MODEL,
    city: allSeasons(BATUMI_CITY_PRICES),
    routes,
    custom: EXTRA_MAIN_ROUTES.map((r) => ({ ...r, note: "", seasons: allSeasons(emptyFares()) })),
  };
}

const cleanSeasons = (src, fallback) =>
  Object.fromEntries(SEASON_KEYS.map((s) => [s, cleanFares(src?.[s] ?? fallback?.[s])]));

/**
 * A stored or edited table in a consistent shape. Anything that is not a
 * seasonal table (nothing saved yet) gives the defaults; route pages missing
 * from a saved table get their default prices.
 */
export function normalizeTransferPrices(raw) {
  const def = defaultTransferPrices();
  if (!raw || typeof raw !== "object" || raw.model !== TRANSFER_PRICES_MODEL) return def;
  const routes = {};
  for (const slug of Object.keys(def.routes)) {
    const r = raw.routes?.[slug];
    routes[slug] = r
      ? { note: String(r.note || "").slice(0, 300), seasons: cleanSeasons(r.seasons) }
      : def.routes[slug];
  }
  const seen = new Set();
  const custom = [];
  for (const r of Array.isArray(raw.custom) ? raw.custom : []) {
    const from = String(r?.from || "");
    const to = String(r?.to || "");
    const key = [from, to].sort().join("|");
    if (!from || !to || from === to || seen.has(key)) continue;
    seen.add(key);
    custom.push({ from, to, note: String(r.note || "").slice(0, 300), seasons: cleanSeasons(r.seasons) });
  }
  return { model: TRANSFER_PRICES_MODEL, city: cleanSeasons(raw.city, def.city), routes, custom };
}

const MONTH_FMT = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Tbilisi", month: "numeric" });

/** "winter" | "spring" | "summer" | "autumn" for a date ("YYYY-MM-DD", Date or empty = today). */
export function seasonOf(date) {
  let month = null;
  if (typeof date === "string") {
    const m = /^\d{4}-(\d{2})/.exec(date);
    if (m) month = Number(m[1]);
  } else if (date instanceof Date && !Number.isNaN(date.getTime())) {
    month = Number(MONTH_FMT.format(date));
  }
  if (!month) month = Number(MONTH_FMT.format(new Date()));
  return SEASON_KEYS.find((s) => SEASONS[s].months.includes(month)) || "winter";
}

export function seasonLabel(season, lang = "en") {
  const s = SEASONS[season];
  return s ? s[lang] || s.en : season;
}

// ── The live table ───────────────────────────────────────────────────────
let live = null;
let liveKey = "";
const flatBySeason = new Map();

/** Use this table from now on (server: after loading Firestore; browser: the page's prop). */
export function setTransferPrices(table) {
  const key = JSON.stringify(table ?? null);
  if (live && key === liveKey) return live;
  live = normalizeTransferPrices(table);
  liveKey = key;
  flatBySeason.clear();
  return live;
}

export function getTransferPrices() {
  if (!live) setTransferPrices(null);
  return live;
}

/**
 * One season of the live table, flat: { season, city, routes: { slug: Fares },
 * custom: [{ from, to, note, fares }] }. The same object until the table changes.
 */
export function pricesForSeason(season) {
  const s = SEASON_KEYS.includes(season) ? season : seasonOf();
  const table = getTransferPrices();
  if (flatBySeason.has(s)) return flatBySeason.get(s);
  const routes = {};
  for (const [slug, r] of Object.entries(table.routes)) routes[slug] = { ...r.seasons[s], note: r.note };
  const flat = {
    season: s,
    city: table.city[s],
    routes,
    custom: table.custom.map((r) => ({ from: r.from, to: r.to, note: r.note, fares: r.seasons[s] })),
  };
  flatBySeason.set(s, flat);
  return flat;
}

/** A short fingerprint of the live table (for caches that depend on prices). */
export function transferPricesVersion() {
  getTransferPrices();
  let h = 0;
  for (let i = 0; i < liveKey.length; i++) h = (h * 31 + liveKey.charCodeAt(i)) | 0;
  return `seasonal-${(h >>> 0).toString(36)}`;
}

const sameFares = (a, b) => FARE_KEYS.every((k) => (a?.[k] ?? null) === (b?.[k] ?? null));

/**
 * Prices of one route for a prompt: one line when all seasons are equal,
 * else one per season. `faresText` formats one Fares object.
 */
export function seasonalFaresText(seasons, faresText) {
  const first = seasons[SEASON_KEYS[0]];
  if (SEASON_KEYS.every((s) => sameFares(seasons[s], first))) return `${faresText(first)} (all year)`;
  return SEASON_KEYS.map((s) => `${SEASONS[s].en} (${SEASONS[s].range.en}): ${hasAnyFare(seasons[s]) ? faresText(seasons[s]) : "price from a manager"}`).join("; ");
}

/** For a prompt: how seasons work, and which one is now. */
export function seasonRulesText() {
  const now = seasonOf();
  const list = SEASON_KEYS.map((s) => `${SEASONS[s].en} ${SEASONS[s].range.en}`).join(", ");
  return `- Transfer prices can depend on the season of the TRAVEL DATE: ${list}. Today is in ${SEASONS[now].en}. If the customer has not said when they travel and the prices differ by season, give the price for the season of their date or ask for the date.`;
}
