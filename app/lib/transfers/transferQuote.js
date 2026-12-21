/**
 * Transfer prices for any two points, from the owner's price list
 * (./priceList.js) — the one pricing used by the calculator, the route
 * pages, the booking check and the assistants.
 *
 *   1. A route in the price list (either direction): its fixed price.
 *      Both ends are "snapped" to the list's places, so a hotel in Batumi
 *      counts as Batumi.
 *   2. Inside Batumi (the owner's city radius, else about 15 km): the city price. From Batumi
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
 * Prices are by season (./seasonalPrices.js): the season of the trip date,
 * or of today. The owner edits them in the admin panel; the estimates follow.
 */

import { pricesForSeason, seasonOf, hasAnyFare, cityRadiusKmFor } from "./seasonalPrices";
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

// The listed route between two places in one season's prices (either
// direction): { slug, fares } or null. Route pages first, then the routes
// added in the admin panel; a route without any price does not count.
function routeForPair(P, idA, idB) {
  for (const r of ROUTE_PAGES) {
    const fares = P.routes[r.slug];
    if (!hasAnyFare(fares)) continue;
    if ((r.from === idA && r.to === idB) || (r.from === idB && r.to === idA)) return { slug: r.slug, fares };
  }
  for (const r of P.custom) {
    if (!hasAnyFare(r.fares)) continue;
    if ((r.from === idA && r.to === idB) || (r.from === idB && r.to === idA)) return { slug: null, fares: { ...r.fares, note: r.note } };
  }
  return null;
}

/** The listed place a point counts as, or null. */
// The owner's city radius (rule R01) replaces the built-in one for the cities.
const snapKm = (id, rules) => cityRadiusKmFor(rules, id) ?? SNAP_KM[id] ?? DEFAULT_SNAP_KM;

export function snapToKnown(point, rules = null) {
  if (!point) return null;
  if (point.id && LOCATION_BY_ID[point.id]) return point.id;
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lng)) return null;
  let best = null;
  for (const loc of Object.values(LOCATION_BY_ID)) {
    const d = km(point, loc);
    if (d <= snapKm(loc.id, rules) && (!best || d < best.d)) best = { id: loc.id, d };
  }
  return best?.id || null;
}

// Rule R02: a point outside a listed place counts as that place plus the
// road km beyond its edge (straight line × 1.3). Only up to 60 km away.
const OUTSIDE_MAX_KM = 60;
const ROAD_FACTOR = 1.3;
function nearestOutside(point, rules) {
  let best = null;
  for (const loc of Object.values(LOCATION_BY_ID)) {
    const d = km(point, loc);
    if (d <= OUTSIDE_MAX_KM && (!best || d < best.d)) best = { id: loc.id, d };
  }
  if (!best) return null;
  return { id: best.id, extraKm: Math.max(0, best.d * ROAD_FACTOR - snapKm(best.id, rules)) };
}

// Rule R03: no trip below the owner's minimum.
function withMinimum(fares, rules) {
  if (!rules?.minFare) return fares;
  const out = {};
  for (const [v, f] of Object.entries(fares)) out[v] = f != null && rules.minFare[v] != null ? Math.max(f, rules.minFare[v]) : f;
  return out;
}

// price ≈ a × km^b per vehicle, fitted (least squares on logs) to the listed
// routes of a season, with their road distances from the calculator's table.
const curvesCache = new WeakMap();
export function priceCurves(P = pricesForSeason(seasonOf())) {
  if (curvesCache.has(P)) return curvesCache.get(P);
  const curves = {};
  const listed = [
    ...ROUTE_PAGES.map((r) => ({ from: r.from, to: r.to, fares: P.routes[r.slug] })),
    ...P.custom,
  ];
  for (const v of QUOTE_VEHICLE_KEYS) {
    const pts = [];
    for (const r of listed) {
      const price = r.fares?.[v];
      const a = LOCATION_BY_ID[r.from];
      const b = LOCATION_BY_ID[r.to];
      const dist = a && b ? estimateRouteDistance(a, b) : null;
      if (price > 0 && dist?.distanceKm > 0) pts.push([Math.log(dist.distanceKm), Math.log(price)]);
    }
    const n = pts.length;
    if (n < 2) {
      curves[v] = null;
      continue;
    }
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
  curvesCache.set(P, curves);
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
 * date: the trip date ("YYYY-MM-DD") picks the season; season: or name it
 * directly. Neither: today's season.
 *
 * Returns { kind, fares: { sedan, minivan, jeep, sprinter }, minivan7,
 * slug, area, terrain, distanceKm } where kind is
 *   "fixed"      — the owner's listed price (or its +10% zone rule),
 *   "estimate"   — drawn from the list, approximate, the team confirms,
 *   "operator"   — the team gives the price (area in `area`),
 *   "not_served" — no transfers there.
 * A fare is null when the list has no reliable price for that vehicle.
 *
 * @param {any} from
 * @param {any} to
 * @param {{ distanceKm?: number | null, date?: string | Date | null, season?: string | null }} [options]
 */
export function quoteTransfer(from, to, { distanceKm = null, date = null, season = null } = {}) {
  const P = pricesForSeason(season || seasonOf(date));
  const q = quoteWith(P, from, to, distanceKm);
  return q ? { ...q, season: P.season } : q;
}

function quoteWith(P, from, to, distanceKm) {
  const a = pointOf(from);
  const b = pointOf(to);
  const empty = { sedan: null, minivan: null, jeep: null, sprinter: null };
  if (!a || !b) return null;

  const notServed = areaOf(NOT_SERVED, a, b);
  if (notServed) return { kind: "not_served", fares: empty, minivan7: null, slug: null, area: notServed, terrain: [], distanceKm };
  const operatorOnly = areaOf(OPERATOR_ONLY, a, b);
  if (operatorOnly) return { kind: "operator", fares: empty, minivan7: null, slug: null, area: operatorOnly, terrain: [], distanceKm };

  const idA = snapToKnown(a, P.rules);
  const idB = snapToKnown(b, P.rules);
  const batumi = LOCATION_BY_ID.batumi_city;
  // The Batumi zone: the owner's Batumi city radius (R01) when set.
  const zoneKm = cityRadiusKmFor(P.rules, "batumi_city") ?? BATUMI_ZONE_KM;
  const inZone = (p) => km(p, batumi) <= zoneKm;

  if (idA && idB && idA !== idB) {
    const route = routeForPair(P, idA, idB);
    if (route) {
      const p = route.fares;
      const fares = {};
      for (const v of QUOTE_VEHICLE_KEYS) fares[v] = p[v] ?? null;
      return { kind: "fixed", fares, minivan7: p.minivan7 ?? null, slug: route.slug, area: null, terrain: [], distanceKm, note: p.note || "" };
    }
  }

  // Inside Batumi, and Batumi Airport ↔ the Batumi zone outside the city.
  const cityA = idA === "batumi_city" || (!idA && inZone(a));
  const cityB = idB === "batumi_city" || (!idB && inZone(b));
  if (cityA && cityB && hasAnyFare(P.city)) {
    const fares = {};
    for (const v of QUOTE_VEHICLE_KEYS) fares[v] = P.city[v] ?? null;
    return { kind: "fixed", fares, minivan7: null, slug: null, area: "Batumi", terrain: [], distanceKm };
  }
  const airportZone = (idA === "batumi_airport" && !idB && inZone(b)) || (idB === "batumi_airport" && !idA && inZone(a));
  const zoneBase = P.routes["batumi-airport-to-batumi"];
  if (airportZone && hasAnyFare(zoneBase)) {
    const p = zoneBase;
    const fares = {};
    for (const v of QUOTE_VEHICLE_KEYS) fares[v] = p[v] != null ? round10(p[v] * 1.1) : null;
    return { kind: "fixed", fares, minivan7: p.minivan7 != null ? round10(p.minivan7 * 1.1) : null, slug: null, area: "Batumi zone (+10%)", terrain: [], distanceKm };
  }

  // Outside a listed place: its route price + the km beyond the edge (R02).
  const rate = P.rules?.outsideKmRate;
  if (rate && (!idA || !idB)) {
    const endA = idA ? { id: idA, extraKm: 0 } : nearestOutside(a, P.rules);
    const endB = idB ? { id: idB, extraKm: 0 } : nearestOutside(b, P.rules);
    const route = endA && endB && endA.id !== endB.id ? routeForPair(P, endA.id, endB.id) : null;
    if (route) {
      const extra = Math.round(endA.extraKm + endB.extraKm);
      const fares = {};
      for (const v of QUOTE_VEHICLE_KEYS) {
        const base = route.fares[v];
        fares[v] = base == null ? null : rate[v] == null ? null : round10(base + extra * rate[v]);
      }
      return { kind: "fixed", fares: withMinimum(fares, P.rules), minivan7: null, slug: route.slug, area: `outside the city, +${extra} km`, terrain: [], distanceKm };
    }
  }

  // Points off the list get their own ids: estimateRouteDistance reads two
  // equal ids as "the same place".
  const asLoc = (id, p) => (id ? LOCATION_BY_ID[id] : { ...p, id: `pt:${p.lat},${p.lng}` });
  const dist = distanceKm ?? estimateRouteDistance(asLoc(idA, a), asLoc(idB, b))?.distanceKm;
  if (!(dist > 0)) return null;
  const terrain = terrainFor(a, b);
  const c = priceCurves(P);
  const fares = {};
  for (const v of QUOTE_VEHICLE_KEYS) {
    if (!c[v]) {
      fares[v] = null;
      continue;
    }
    const raw = c[v].a * dist ** c[v].b * (1 + terrain.pct / 100);
    fares[v] = Math.max(P.city[v] || 0, round10(raw));
  }
  return { kind: "estimate", fares: withMinimum(fares, P.rules), minivan7: null, slug: null, area: null, terrain: terrain.names, distanceKm: dist };
}

/**
 * The calculator's quote: route { distanceKm, durationMinutes } between two
 * points, priced with quoteTransfer.
 */
export function quoteForCalculator(from, to, route, { vehicleKey = "sedan", lang = "ka", date = null } = {}) {
  if (!route) return null;
  const q = quoteTransfer(from, to, { distanceKm: route.distanceKm, date });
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
    season: q.season,
    vehicleKey,
  };
}
