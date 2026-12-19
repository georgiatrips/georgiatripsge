/**
 * Transfer prices for any two points, from the owner's price list
 * (./priceList.js) — the one pricing used by the calculator, the route
 * pages, the booking check and the assistants.
 *
 *   1. A route in the price list (either direction): its fixed price.
 *      Both ends are "snapped" to the list's places, so a hotel in Batumi
 *      counts as Batumi.
 *   2. Inside Batumi (rides up to about 15 km): the city price. From Batumi
 *      Airport to a place in the Batumi zone outside the city: the airport
 *      price + 10% (questionnaire C01).
 *   3. Areas the assistant never prices (Tusheti, Khevsureti…) or does not
 *      serve (Abkhazia, Tskhinvali): no price, the team answers.
 *   4. Anything else: an ESTIMATE drawn from the owner's own route prices —
 *      a price-vs-distance curve fitted to the listed routes for each vehicle
 *      (longer trips cost less per km, as in the list), plus the owner's road
 *      coefficients (mountain roads) and rounded to 10 ₾. Shown as "~", and
 *      the team confirms it.
 *
 * Change a price in priceList.js and the estimates follow on the next build.
 */

import { BATUMI_CITY_PRICES, ROUTE_PRICES } from "./priceList";
import { LOCATION_BY_ID, estimateRouteDistance, formatDuration } from "./routeCalculator";
import { ROUTE_PAGES } from "./routePages";

export const QUOTE_VEHICLE_KEYS = ["sedan", "minivan", "jeep", "sprinter"];

// How far from a listed place a point still counts as that place (km).
const SNAP_KM = {
  batumi_city: 8,
  tbilisi_city: 12,
  kutaisi_city: 7,
  batumi_airport: 2.5,
  tbilisi_airport: 2.5,
  kutaisi_airport: 2.5,
  sarpi: 3,
};
const DEFAULT_SNAP_KM = 5;
const BATUMI_ZONE_KM = 15;

// Owner's road coefficients (questionnaire SED22): mountain asphalt +15%,
// dirt +30%. Boxes are rough on purpose; the team confirms every estimate.
const TERRAIN = [
  { name: "Svaneti", pct: 15, box: [42.78, 41.95, 43.3, 43.3] },
  { name: "Racha", pct: 15, box: [42.45, 43.1, 42.8, 43.95] },
  { name: "Upper Adjara (Khulo, Goderdzi)", pct: 30, box: [41.52, 42.2, 41.78, 42.62] },
  { name: "Javakheti (Vardzia)", pct: 30, box: [41.15, 43.1, 41.5, 44.0] },
];
// [minLat, minLng, maxLat, maxLng]
const OPERATOR_ONLY = [
  { name: "Tusheti", box: [42.2, 45.25, 42.65, 46.1] },
  { name: "Pshav-Khevsureti, Shatili", box: [42.25, 44.75, 42.75, 45.25] },
];
const NOT_SERVED = [
  { name: "Abkhazia", box: [42.42, 39.9, 43.6, 41.75] },
  { name: "Abkhazia", box: [42.6, 41.75, 43.6, 42.15] },
  { name: "Tskhinvali region", box: [42.12, 43.6, 42.6, 44.45] },
];

const inBox = (p, [a, b, c, d]) => p && p.lat >= a && p.lat <= c && p.lng >= b && p.lng <= d;

function km(a, b) {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

const round10 = (n) => Math.round(n / 10) * 10;

let pairIndex = null;
function routeForPair(idA, idB) {
  if (!pairIndex) {
    pairIndex = new Map();
    for (const r of ROUTE_PAGES) {
      if (!ROUTE_PRICES[r.slug]) continue;
      pairIndex.set(`${r.from}|${r.to}`, r);
      if (!pairIndex.has(`${r.to}|${r.from}`)) pairIndex.set(`${r.to}|${r.from}`, r);
    }
  }
  return pairIndex.get(`${idA}|${idB}`) || null;
}

/** The listed place a point counts as, or null. */
export function snapToKnown(point) {
  if (!point) return null;
  if (point.id && LOCATION_BY_ID[point.id]) return point.id;
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  let best = null;
  for (const loc of Object.values(LOCATION_BY_ID)) {
    const d = km(point, loc);
    if (d <= (SNAP_KM[loc.id] ?? DEFAULT_SNAP_KM) && (!best || d < best.d)) best = { id: loc.id, d };
  }
  return best?.id || null;
}

// price ≈ a × km^b per vehicle, fitted (least squares on logs) to the listed
// routes, with their road distances from the calculator's table.
let curves = null;
export function priceCurves() {
  if (curves) return curves;
  curves = {};
  for (const v of QUOTE_VEHICLE_KEYS) {
    const pts = [];
    for (const r of ROUTE_PAGES) {
      const price = ROUTE_PRICES[r.slug]?.[v];
      const dist = estimateRouteDistance(LOCATION_BY_ID[r.from], LOCATION_BY_ID[r.to]);
      if (price > 0 && dist?.distanceKm > 0) pts.push([Math.log(dist.distanceKm), Math.log(price)]);
    }
    const n = pts.length;
    const mx = pts.reduce((s, p) => s + p[0], 0) / n;
    const my = pts.reduce((s, p) => s + p[1], 0) / n;
    let sxy = 0;
    let sxx = 0;
    for (const [x, y] of pts) {
      sxy += (x - mx) * (y - my);
      sxx += (x - mx) ** 2;
    }
    const b = sxx ? sxy / sxx : 1;
    curves[v] = { a: Math.exp(my - b * mx), b };
  }
  return curves;
}

function terrainFor(a, b) {
  let pct = 0;
  const names = [];
  for (const t of TERRAIN) {
    if (inBox(a, t.box) || inBox(b, t.box)) {
      if (t.pct > pct) pct = t.pct;
      names.push(t.name);
    }
  }
  return { pct, names };
}

const areaOf = (list, a, b) => list.find((z) => inBox(a, z.box) || inBox(b, z.box))?.name || null;

const pointOf = (p) => {
  if (!p) return null;
  if (Number.isFinite(p.lat) && Number.isFinite(p.lng)) return p;
  const loc = p.id ? LOCATION_BY_ID[p.id] : null;
  return loc ? { ...loc, ...p, lat: loc.lat, lng: loc.lng } : null;
};

/**
 * Prices for every vehicle between two points ({ id?, lat, lng }).
 * distanceKm: the road distance when known (map route); otherwise estimated.
 *
 * Returns { kind, fares: { sedan, minivan, jeep, sprinter }, minivan7,
 * slug, area, terrain, distanceKm } where kind is
 *   "fixed"      — the owner's listed price (or its +10% zone rule),
 *   "estimate"   — drawn from the list, approximate, the team confirms,
 *   "operator"   — the team gives the price (area in `area`),
 *   "not_served" — no transfers there.
 * A fare is null when the list has no reliable price for that vehicle.
 */
export function quoteTransfer(from, to, { distanceKm = null } = {}) {
  const a = pointOf(from);
  const b = pointOf(to);
  const empty = { sedan: null, minivan: null, jeep: null, sprinter: null };
  if (!a || !b) return null;

  const notServed = areaOf(NOT_SERVED, a, b);
  if (notServed) return { kind: "not_served", fares: empty, minivan7: null, slug: null, area: notServed, terrain: [], distanceKm };
  const operatorOnly = areaOf(OPERATOR_ONLY, a, b);
  if (operatorOnly) return { kind: "operator", fares: empty, minivan7: null, slug: null, area: operatorOnly, terrain: [], distanceKm };

  const idA = snapToKnown(a);
  const idB = snapToKnown(b);
  const batumi = LOCATION_BY_ID.batumi_city;
  const inZone = (p) => km(p, batumi) <= BATUMI_ZONE_KM;

  if (idA && idB && idA !== idB) {
    const route = routeForPair(idA, idB);
    if (route) {
      const p = ROUTE_PRICES[route.slug];
      const fares = {};
      for (const v of QUOTE_VEHICLE_KEYS) fares[v] = p[v] ?? null;
      return { kind: "fixed", fares, minivan7: p.minivan7 ?? null, slug: route.slug, area: null, terrain: [], distanceKm, note: p.note || "" };
    }
  }

  // Inside Batumi, and Batumi Airport ↔ the Batumi zone outside the city.
  const cityA = idA === "batumi_city" || (!idA && inZone(a));
  const cityB = idB === "batumi_city" || (!idB && inZone(b));
  if (cityA && cityB) return { kind: "fixed", fares: { ...BATUMI_CITY_PRICES }, minivan7: null, slug: null, area: "Batumi", terrain: [], distanceKm };
  const airportZone = (idA === "batumi_airport" && !idB && inZone(b)) || (idB === "batumi_airport" && !idA && inZone(a));
  if (airportZone) {
    const p = ROUTE_PRICES["batumi-airport-to-batumi"];
    const fares = {};
    for (const v of QUOTE_VEHICLE_KEYS) fares[v] = p[v] != null ? round10(p[v] * 1.1) : null;
    return { kind: "fixed", fares, minivan7: p.minivan7 != null ? round10(p.minivan7 * 1.1) : null, slug: null, area: "Batumi zone (+10%)", terrain: [], distanceKm };
  }

  // Points off the list get their own ids: estimateRouteDistance reads two
  // equal ids as "the same place".
  const asLoc = (id, p) => (id ? LOCATION_BY_ID[id] : { ...p, id: `pt:${p.lat},${p.lng}` });
  const dist = distanceKm ?? estimateRouteDistance(asLoc(idA, a), asLoc(idB, b))?.distanceKm;
  if (!(dist > 0)) return null;
  const terrain = terrainFor(a, b);
  const c = priceCurves();
  const fares = {};
  for (const v of QUOTE_VEHICLE_KEYS) {
    const raw = c[v].a * dist ** c[v].b * (1 + terrain.pct / 100);
    fares[v] = Math.max(BATUMI_CITY_PRICES[v], round10(raw));
  }
  return { kind: "estimate", fares, minivan7: null, slug: null, area: null, terrain: terrain.names, distanceKm: dist };
}

/**
 * The calculator's quote: route { distanceKm, durationMinutes } between two
 * points, priced with quoteTransfer.
 */
export function quoteForCalculator(from, to, route, { vehicleKey = "sedan", lang = "ka" } = {}) {
  if (!route) return null;
  const q = quoteTransfer(from, to, { distanceKm: route.distanceKm });
  if (!q) return null;
  return {
    distanceKm: route.distanceKm,
    durationMinutes: route.durationMinutes,
    formattedDuration: formatDuration(route.durationMinutes, lang),
    kind: q.kind,
    area: q.area,
    priceGEL: q.fares[vehicleKey] ?? null,
    allVehiclePrices: q.fares,
    minivan7: q.minivan7,
    vehicleKey,
  };
}
