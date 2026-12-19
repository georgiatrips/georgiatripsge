import { unstable_cache } from "next/cache";
import { listFirestoreTours, getFirestoreTourById, isTourActive } from "../toursFirestore";
import { ALL_TOURS as staticTours } from "../toursData";
import { collection, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { listPlaces, normalizePlace } from "../placesFirestore";
import { listPostSummaries } from "../postsFirestore";
import { listHotels } from "../hotelsFirestore";
import { findBySlugOrId, getContentSlug } from "../slugs";
import { listReviews } from "../reviewsFirestore";
import { getTransferPricing } from "../transfers/pricingFirestore";
import { getCustomTransferPlaces } from "../transfers/customPlacesFirestore";
import { DEFAULT_TRANSFER_PRICING, normalizeTransferPricing, toPublicPricing } from "../transfers/pricing";
import { getAdminDb } from "./adminAuth";

// settings/transfer_pricing holds the formula (base rate, markups), so the
// Firestore rules keep it for admins only. The server reads it with the Admin
// SDK; the public SDK is only a fallback while the rules still allow it.
async function readTransferPricing() {
  const adminDb = getAdminDb();
  if (adminDb) {
    const snap = await adminDb.doc("settings/transfer_pricing").get();
    return normalizeTransferPricing(snap.exists ? snap.data() : DEFAULT_TRANSFER_PRICING);
  }
  console.warn("[transfer pricing] Firebase Admin SDK not configured; reading with the public SDK.");
  return getTransferPricing();
}

/**
 * Recursively converts Firestore Timestamp instances, Dates, and non-plain objects
 * into plain JSON serializable primitives so they safely cross the Server -> Client Component boundary.
 */
export function serializeForClient(data) {
  if (data === null || data === undefined) return data;
  if (typeof data !== "object") return data;

  // Handle Firestore Timestamp
  if (typeof data.toMillis === "function") {
    return data.toMillis();
  }
  // Handle Date
  if (data instanceof Date) {
    return data.toISOString();
  }
  // Handle Array
  if (Array.isArray(data)) {
    return data.map(serializeForClient);
  }

  // Handle Object
  const plain = {};
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value && typeof value === "object" && typeof value.toMillis === "function") {
      plain[key] = value.toMillis();
    } else if (value instanceof Date) {
      plain[key] = value.toISOString();
    } else {
      plain[key] = serializeForClient(value);
    }
  }
  return plain;
}

/**
 * Cached getter for all Tours across the site — switched-off tours
 * (`active: false`) are left out. Cached until an admin save refreshes the tag with 'tours'.
 */
export const getCachedTours = unstable_cache(
  async () => {
    try {
      const fsTours = await listFirestoreTours();
      if (Array.isArray(fsTours) && fsTours.length > 0) {
        return serializeForClient(fsTours.filter(isTourActive));
      }
      return serializeForClient(staticTours);
    } catch (err) {
      console.error("[getCachedTours] Error:", err);
      return serializeForClient(staticTours);
    }
  },
  ["all-tours-cache"],
  {
    revalidate: false, // no timed refresh: admin saves refresh it by tag
    tags: ["tours"],
  }
);

// Thrown (never returned) for a missing tour: unstable_cache does not store
// thrown results, so a miss is not cached and a tour that appears later — or a
// lookup that failed transiently — is not stuck as "not found" for an hour.
const TOUR_NOT_FOUND = "TOUR_NOT_FOUND";

const cachedTourById = (tourId) =>
  unstable_cache(
    async () => {
      let tour = null;
      try {
        tour = await getFirestoreTourById(tourId);
        if (!tour) {
          const all = await listFirestoreTours();
          tour = all.find((t) => t.id === tourId) || null;
        }
      } catch (err) {
        console.error(`[getCachedTourById] Error for ${tourId}:`, err);
      }
      tour ??= staticTours.find((t) => t.id === tourId) || null;
      if (!isTourActive(tour)) throw new Error(TOUR_NOT_FOUND);
      return serializeForClient(tour);
    },
    [`tour-detail-${tourId}`],
    {
      revalidate: false,
      tags: ["tours", `tour-${tourId}`],
    }
  )();

/**
 * Cached getter for a single Tour by ID. Returns null when the tour does not
 * exist. Found tours are cached until an admin save, tagged with 'tours' and `tour-${id}`.
 */
export async function getCachedTourById(tourId) {
  try {
    return await cachedTourById(tourId);
  } catch (err) {
    if (err?.message === TOUR_NOT_FOUND) return null;
    throw err;
  }
}

/**
 * Cached getter for all Places.
 * Cached until an admin save refreshes the tag with 'places'.
 */
export const getCachedPlaces = unstable_cache(
  async () => {
    try {
      const places = await listPlaces();
      return serializeForClient(Array.isArray(places) ? places : []);
    } catch (err) {
      console.error("[getCachedPlaces] Error:", err);
      return [];
    }
  },
  ["all-places-cache"],
  {
    revalidate: false,
    tags: ["places"],
  }
);

/**
 * Cached getter for the community posts feed. Visitors write these from the
 * site, not the admin panel, so nothing revalidates the 'posts' tag: this is
 * the one cache that still refreshes daily (it affects only the 5 /posts pages).
 */
export const getCachedPosts = (limitCount = 6) =>
  unstable_cache(
    async () => {
      try {
        const posts = await listPostSummaries(limitCount);
        return serializeForClient(Array.isArray(posts) ? posts : []);
      } catch (err) {
        console.error("[getCachedPosts] Error:", err);
        return [];
      }
    },
    [`all-posts-cache-${limitCount}`],
    {
      revalidate: 86400,
      tags: ["posts"],
    }
  )();

/**
 * Cached getter for Hotels.
 * Cached until an admin save refreshes the tag with 'hotels'.
 */
export const getCachedHotels = unstable_cache(
  async () => {
    try {
      const hotels = await listHotels();
      return serializeForClient(Array.isArray(hotels) ? hotels : []);
    } catch (err) {
      console.error("[getCachedHotels] Error:", err);
      return [];
    }
  },
  ["all-hotels-cache"],
  {
    revalidate: false,
    tags: ["hotels"],
  }
);

/**
 * Cached getter for site-wide reviews (admin-entered or synced from Google).
 * Cached until an admin save refreshes the tag with 'reviews'. Returns [] when none exist, so
 * pages can simply omit review UI instead of showing placeholders.
 */
export const getCachedReviews = unstable_cache(
  async () => {
    try {
      const reviews = await listReviews();
      return serializeForClient(Array.isArray(reviews) ? reviews : []);
    } catch (err) {
      console.error("[getCachedReviews] Error:", err);
      return [];
    }
  },
  ["site-reviews-cache"],
  {
    revalidate: false,
    tags: ["reviews"],
  }
);

/**
 * Cached getter for the transfer calculator's distance-band prices, as
 * finished ₾/km rates (the markup formula stays in the admin panel).
 * Cached until an admin save refreshes the tag with 'transfers' (the admin pricing tab revalidates it).
 */
export const getCachedTransferPricing = unstable_cache(
  async () => {
    try {
      return toPublicPricing(await readTransferPricing());
    } catch (err) {
      // The site would show the built-in default prices: say so loudly.
      console.error("[getCachedTransferPricing] Error, showing DEFAULT prices:", err);
      return toPublicPricing(DEFAULT_TRANSFER_PRICING);
    }
  },
  ["transfer-pricing-cache-v3"],
  {
    // The admin pricing tab refreshes this tag on save. It was 60 seconds,
    // which rebuilt all ~150 transfer pages every minute (ISR writes over the
    // plan limit); a day is enough as a fallback.
    revalidate: false,
    tags: ["transfers"],
  }
);

/**
 * Places added by hand in the admin panel, searched before OpenStreetMap.
 * Same tag as the prices, so saving either refreshes both.
 */
export const getCachedCustomTransferPlaces = unstable_cache(
  async () => {
    try {
      return await getCustomTransferPlaces();
    } catch (err) {
      console.error("[getCachedCustomTransferPlaces] Error:", err);
      return [];
    }
  },
  ["transfer-custom-places-cache"],
  { revalidate: false, tags: ["transfers"] }
);

/**
 * Resolves a tour URL segment, which is normally the slug but may be the
 * Firestore ID (old links). Falls back to a direct ID lookup for tours newer
 * than the cached list. Returns null when nothing matches.
 */
export async function getCachedTourBySlugOrId(param) {
  const tours = await getCachedTours();
  const { item } = findBySlugOrId(tours, param);
  if (item) return item;
  const byId = await getCachedTourById(param);
  if (byId) return byId;
  const bySlug = await findBySlugUncached("tours", param);
  return isTourActive(bySlug) ? serializeForClient(bySlug) : null;
}

/** Same as getCachedTourBySlugOrId, for places. */
export async function getCachedPlaceBySlugOrId(param) {
  const places = await getCachedPlaces();
  const { item } = findBySlugOrId(places, param);
  if (item) return item;
  const bySlug = await findBySlugUncached("places", param);
  return bySlug ? serializeForClient(normalizePlace(bySlug)) : null;
}

// An item saved within the last cache hour is missing from the cached lists.
// Look its slug up directly, so the new page renders instead of a not-found
// that ISR would then keep serving long after the item exists.
async function findBySlugUncached(collectionName, slug) {
  const key = decodeURIComponent(String(slug || ""));
  if (!key) return null;
  try {
    const snap = await getDocs(query(collection(db, collectionName), where("slug", "==", key), limit(1)));
    const found = snap.docs[0];
    return found ? { id: found.id, ...found.data() } : null;
  } catch (err) {
    console.error(`[findBySlugUncached] ${collectionName}/${key}:`, err);
    return null;
  }
}

/**
 * Slug/ID pairs for every tour and place; proxy.js uses them (via
 * /content-index.json) to redirect ID URLs and 404 unknown ones.
 */
export async function getContentIndex() {
  const [tours, places] = await Promise.all([getCachedTours(), getCachedPlaces()]);
  const pairs = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((item) => item?.id)
      .map((item) => ({ id: String(item.id), slug: getContentSlug(item) }));
  return { tours: pairs(tours), places: pairs(places) };
}
