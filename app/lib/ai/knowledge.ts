import "server-only";
import { getCachedHotels, getCachedPlaces, getCachedTours, getCachedTransferPricing } from "../server/cachedData";
import { toTourViews } from "../tourView";
import { placePath, tourPath } from "../slugs";
import { SITE_URL } from "../siteConfig";
import { EMAIL, PHONE_DISPLAY, WA_LINK } from "../shared";
import { COMPANY_PROFILE } from "../companyProfile";
import { getPrivateVehiclePrices as getPrices, VEHICLE_KEYS, VEHICLES as VEHICLE_SPECS } from "../vehicles";
import { ROUTE_PAGES, locationName, quoteRoutePage, routePagePath } from "../transfers/routePages";
import { articleCards, articlePath } from "../blog";
import { entryText, LANGS, type KnowledgeEntry } from "./knowledgeEntry.ts";
import { getPublishedEntries } from "./knowledgeStore.ts";
import { buildIndex, retrieve, type Chunk, type Index, type RetrievalResult } from "./retrieval.ts";
import type { ChatTurn } from "./types.ts";

// Knowledge Service: the company's data as retrieval chunks.
//
// Sources, all already cached for the site (no extra Firestore reads per chat):
// tours, places, hotels, the transfer calculator's route prices, blog guides,
// and the admin knowledge base (published entries only).

// The JS modules' objects, typed loosely for indexing by vehicle key.
const VEHICLES = VEHICLE_SPECS as Record<string, { capacityPax: number }>;
const getPrivateVehiclePrices = (raw: unknown) => getPrices(raw) as Record<string, number | null>;

const en = (path: string) => `${SITE_URL}/en${path}`;
const VEHICLE_LABELS: Record<string, string> = { sedan: "sedan", jeep: "4x4 jeep", minivan: "minivan", sprinter: "Sprinter minibus" };

// A Firestore field may be a string or { ka, en, ru, tr, ar }.
function pick(v: unknown, lang = "en"): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return String(o[lang] || o.en || o.ka || Object.values(o).find((x) => typeof x === "string" && x) || "");
  }
  return "";
}
function allTexts(v: unknown): string {
  if (typeof v === "string") return v;
  if (v && typeof v === "object") return Object.values(v as Record<string, unknown>).filter((x) => typeof x === "string").join(" ");
  return "";
}
const short = (text: string, max: number) => {
  const t = String(text || "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max).replace(/\s+\S*$/, "")}…` : t;
};

function coreChunk(): Chunk {
  const founded = COMPANY_PROFILE.foundedYear ? ` Operating since ${COMPANY_PROFILE.foundedYear}.` : "";
  return {
    id: "core",
    kind: "core",
    always: true,
    text: [
      "## Key facts",
      `- GeorgiaTrips (${SITE_URL}): local tour and transfer company at 27 Kutaisi Street, Batumi, Adjara, Georgia.${founded} The team speaks Georgian, English, Russian, Turkish and Arabic.`,
      "- Group and private day tours from Batumi across Adjara and West Georgia, multi-day trips around Georgia, private transfers with fixed per-vehicle prices.",
      "- Pickup from hotels and addresses in Batumi, Gonio, Kvariati, Makhinjauri and Kobuleti.",
      "- Booking is a free request on the website or WhatsApp; the team confirms by WhatsApp or phone. No prepayment: payment on the day.",
      "- Tours (group and private) must be booked at least 8 hours before they start.",
      "- Prices are in Georgian lari (₾, GEL). Group tours are priced per person; private tours and transfers per vehicle.",
      `- Vehicles: ${VEHICLE_KEYS.map((k: string) => `${VEHICLE_LABELS[k] || k} (up to ${VEHICLES[k].capacityPax} passengers)`).join(", ")}.`,
      `- Transfers: fixed price per vehicle, same both ways. Any route in Georgia: calculator at ${en("/transfers")}.`,
      `- Contact: WhatsApp / phone ${PHONE_DISPLAY} (${WA_LINK}), email ${EMAIL}.`,
    ].join("\n"),
  };
}

function tourChunks(rawTours: any[], places: any[]): Chunk[] {
  const rawById = new Map(rawTours.map((t) => [t.id, t]));
  const views: any[] = toTourViews(rawTours, "en", places).filter(Boolean);
  // Titles and stops in every language, for matching.
  const names = new Map<string, string[]>();
  for (const lang of LANGS) {
    if (lang === "en") continue;
    for (const v of toTourViews(rawTours, lang, places).filter(Boolean) as any[]) {
      names.set(v.id, [...(names.get(v.id) || []), v.title, ...(v.stops || [])]);
    }
  }
  const catalog: Chunk = {
    id: "catalog",
    kind: "catalog",
    always: true,
    text: [`## Tours (${views.length}); details of matching ones below`, ...views.map((v: any) => `- ${v.title}${v.isMultiDay ? " (multi-day)" : ""}`)].join("\n"),
  };
  const details = views.map((v: any): Chunk => {
    const raw = rawById.get(v.id);
    const parts: string[] = [];
    if (v.duration) parts.push(v.duration);
    if (v.groupPrice) parts.push(`group ₾${v.groupPrice} per person`);
    const vehiclePrices = getPrivateVehiclePrices(raw);
    const priced = VEHICLE_KEYS.filter((k: string) => vehiclePrices[k] != null);
    if (priced.length) parts.push(`private: ${priced.map((k: string) => `${VEHICLE_LABELS[k] || k} ₾${vehiclePrices[k]}`).join(", ")}`);
    else if (v.privatePrice) parts.push(`private ₾${v.privatePrice} per group`);
    if (v.nextDeparture?.date) parts.push(`next group date ${v.nextDeparture.date}`);
    const stops = (v.stops || []).slice(0, 8).join(", ");
    return {
      id: `tour:${v.id}`,
      kind: "tour",
      text: `- Tour "${v.title}" (${en(tourPath(v))}): ${parts.join("; ")}${stops ? `. Stops: ${stops}` : ""}${v.desc ? `. ${short(v.desc, 220)}` : ""}`,
      keywords: [...(names.get(v.id) || []), ...(v.regions || [])].join(" "),
    };
  });
  return [catalog, ...details];
}

function placeChunks(places: any[]): Chunk[] {
  return places.filter(Boolean).map((p): Chunk => ({
    id: `place:${p.id}`,
    kind: "place",
    text: `- Place "${pick(p.title)}"${p.region ? ` (${pick(p.region)})` : ""} (${en(placePath(p))}): ${short(pick(p.desc), 200)}`,
    keywords: `${allTexts(p.title)} ${allTexts(p.region)}`,
  }));
}

function hotelChunks(hotels: any[]): Chunk[] {
  return hotels.filter(Boolean).map((h): Chunk => {
    const price = h.priceFrom ? `; ${h.priceLabel ? pick(h.priceLabel) : "price from"} ${h.priceFrom}` : "";
    return {
      id: `hotel:${h.id}`,
      kind: "hotel",
      text: `- Hotel "${pick(h.name)}"${h.city ? ` in ${pick(h.city)}` : ""}${h.rating ? `, rating ${h.rating}` : ""}${price}${h.bookingUrl ? `, booking: ${h.bookingUrl}` : ""}. ${short(pick(h.desc), 160)}`,
      keywords: `${allTexts(h.name)} ${allTexts(h.city)} hotel სასტუმრო отель otel فندق`,
    };
  });
}

function transferChunks(pricing: unknown): Chunk[] {
  return ROUTE_PAGES.map((route: any): Chunk | null => {
    const q = quoteRoutePage(route, pricing, "en") as { km: number; duration: string; fares: Record<string, number | null> } | null;
    if (!q) return null;
    const fares = VEHICLE_KEYS.filter((k: string) => q.fares[k] != null)
      .map((k: string) => `${VEHICLE_LABELS[k] || k} ₾${q.fares[k]}`)
      .join(", ");
    const names = LANGS.flatMap((l) => [locationName(route.from, l), locationName(route.to, l)]).join(" ");
    return {
      id: `transfer:${route.slug}`,
      kind: "transfer",
      text: `- Transfer ${locationName(route.from, "en")} → ${locationName(route.to, "en")} (${en(routePagePath(route))}): ${q.km} km, about ${q.duration}; calculator price ${fares}`,
      keywords: `${names} transfer ტრანსფერ трансфер transfer نقل`,
    };
  }).filter((c): c is Chunk => c != null);
}

function articleChunks(): Chunk[] {
  return articleCards("en").map((card: any): Chunk => ({
    id: `article:${card.slug}`,
    kind: "article",
    text: `- Guide "${card.title}" (${en(articlePath(card.slug))}): ${short(card.excerpt, 200)}`,
    keywords: LANGS.map((l) => articleCards(l).find((c: any) => c.slug === card.slug)?.title || "").join(" "),
  }));
}

function knowledgeChunks(entries: KnowledgeEntry[]): Chunk[] {
  return entries.map((e): Chunk => {
    const { text, keywords } = entryText(e);
    // Written by the owner for the assistant: a match there beats a match in
    // a place description.
    return { id: `kb:${e.id}`, kind: "knowledge", text, keywords, always: e.pinned, boost: 1 };
  });
}

// Built once per server instance and data version; rebuilding is cheap but
// there is no need to do it per message.
let cached: { key: string; index: Index; at: number } | null = null;
const INDEX_TTL_MS = 10 * 60 * 1000;

export async function getKnowledgeIndex(): Promise<Index> {
  const [rawTours, places, hotels, pricing, entries] = await Promise.all([
    getCachedTours().catch(() => []),
    getCachedPlaces().catch(() => []),
    getCachedHotels().catch(() => []),
    getCachedTransferPricing(),
    getPublishedEntries().catch((err: Error) => {
      console.error("[ai] knowledge base not loaded:", err?.message || err);
      return [] as KnowledgeEntry[];
    }),
  ]);
  const key = [
    (rawTours || []).length,
    (places || []).length,
    (hotels || []).length,
    JSON.stringify(pricing).length,
    entries.map((e) => `${e.id}:${e.version}:${e.pinned}`).join(","),
  ].join("|");
  if (cached && cached.key === key && Date.now() - cached.at < INDEX_TTL_MS) return cached.index;

  const chunks: Chunk[] = [
    coreChunk(),
    ...knowledgeChunks(entries),
    ...tourChunks(rawTours || [], places || []),
    ...transferChunks(pricing),
    ...hotelChunks(hotels || []),
    ...placeChunks(places || []),
    ...articleChunks(),
  ];
  const index = buildIndex(chunks);
  cached = { key, index, at: Date.now() };
  return index;
}

// The knowledge for one reply: matched against the customer's latest
// message, and more weakly against the two before it.
export async function knowledgeFor(turns: ChatTurn[]): Promise<RetrievalResult> {
  const index = await getKnowledgeIndex();
  const userTexts = turns.filter((t) => t.role === "user").map((t) => t.text).reverse();
  const queries = userTexts.slice(0, 3).map((text, i) => ({ text, weight: i === 0 ? 1 : i === 1 ? 0.5 : 0.25 }));
  return retrieve(index, queries);
}

// Published entries as plain text, for the inbox assistant's prompt
// (inboxAi.js), so both assistants share the admin's knowledge base.
export async function publishedKnowledgeText(): Promise<string> {
  const entries = await getPublishedEntries().catch(() => [] as KnowledgeEntry[]);
  return entries.map((e) => entryText(e).text).join("\n");
}
