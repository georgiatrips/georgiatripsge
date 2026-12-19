import { unstable_cache } from "next/cache";
import { listFirestoreTours, isTourActive } from "../toursFirestore";
import { ALL_TOURS as staticTours } from "../toursData";
import { collection, doc, getDoc, getDocs, limit, query, where } from "firebase/firestore";
import { db } from "../firebase";
import { fetchAllPlaces, normalizePlace } from "../placesFirestore";
import { listPostSummaries } from "../postsFirestore";
import { listHotels } from "../hotelsFirestore";
import { findBySlugOrId, getContentSlug } from "../slugs";
import { itemCacheTag } from "../cacheTags";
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

// What a page reads decides which admin saves rebuild it: unstable_cache
// tags are attached to every page that used the cached data. Saving one place
// used to rebuild every page that read the full "places" list — all ~545
// place pages, ~120 tour pages and the posts — so detail pages now read:
//   - their own item from a per-item cache (tag `places-item:<slug>`), which
//     the save refreshes together with that page;
//   - the lists for their "similar"/"tours here" blocks from separate copies
//     (tags `places-related` / `tours-related`), refreshed only when an item
//     is deleted or switched off (so no link points at a 404) or on deploy.
// The full lists (tags `places` / `tours`) stay for catalogs, the homepage,
// landing pages, the sitemap and the proxy's content index.

// New deployment, new cache entries: a deploy re-reads Firestore once instead
// of reusing data an earlier deployment cached without a time limit.
const DEPLOY_KEY = process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "local";

// Errors are thrown, never cached: with no timed refresh, an empty list stored
// after one failed Firestore read would stay on the site until the next save.
async function loadActiveTours() {
  const fsTours = await listFirestoreTours();
  if (Array.isArray(fsTours) && fsTours.length > 0) {
    return serializeForClient(fsTours.filter(isTourActive));
  }
  return serializeForClient(staticTours);
}

async function loadPlaces() {
  return serializeForClient(await fetchAllPlaces());
}

/**
 * All active tours (`active: false` ones are left out), for catalogs and
 * listings. Refreshed by every tour save (tag 'tours').
 */
export const getCachedTours = unstable_cache(loadActiveTours, ["all-tours-cache", DEPLOY_KEY], {
  revalidate: false,
  tags: ["tours"],
});

/** All places, for catalogs and listings. Refreshed by every place save (tag 'places'). */
export const getCachedPlaces = unstable_cache(loadPlaces, ["all-places-cache", DEPLOY_KEY], {
  revalidate: false,
  tags: ["places"],
});

/**
 * The same lists for the related-items blocks of detail pages (similar places,
 * tours that stop here, similar tours). Not refreshed by an edit: a card there
 * may show an old title or photo until the next deploy or deletion.
 */
export const getCachedToursForRelated = unstable_cache(loadActiveTours, ["related-tours-cache", DEPLOY_KEY], {
  revalidate: false,
  tags: ["tours-related"],
});

export const getCachedPlacesForRelated = unstable_cache(loadPlaces, ["related-places-cache", DEPLOY_KEY], {
  revalidate: false,
  tags: ["places-related"],
});

// Thrown (never returned) for a missing item: unstable_cache does not store
// thrown results, so an item that appears later is not stuck as "not found".
const ITEM_NOT_FOUND = "ITEM_NOT_FOUND";

function decodeParam(param) {
  try {
    return decodeURIComponent(String(param || ""));
  } catch (_) {
    return String(param || "");
  }
}

// Slug field first (one document read), then the Firestore ID (old links),
// then the full list for items whose slug is derived from the title.
async function findItem(collectionName, key, loadAll) {
  const snap = await getDocs(query(collection(db, collectionName), where("slug", "==", key), limit(1)));
  if (snap.docs[0]) return { id: snap.docs[0].id, ...snap.docs[0].data() };
  if (!key.includes("/")) {
    const byId = await getDoc(doc(db, collectionName, key));
    if (byId.exists()) return { id: byId.id, ...byId.data() };
  }
  return findBySlugOrId(await loadAll(), key).item;
}

const cachedTourItem = (key) =>
  unstable_cache(
    async () => {
      let tour = await findItem("tours", key, listFirestoreTours);
      tour ??= findBySlugOrId(staticTours, key).item;
      if (!isTourActive(tour)) throw new Error(ITEM_NOT_FOUND);
      return serializeForClient(tour);
    },
    ["tour-item", key, DEPLOY_KEY],
    { revalidate: false, tags: [itemCacheTag("tours", key)] }
  )();

const cachedPlaceItem = (key) =>
  unstable_cache(
    async () => {
      const place = await findItem("places", key, fetchAllPlaces);
      if (!place) throw new Error(ITEM_NOT_FOUND);
      return serializeForClient(normalizePlace(place));
    },
    ["place-item", key, DEPLOY_KEY],
    { revalidate: false, tags: [itemCacheTag("places", key)] }
  )();

async function orNullWhenMissing(promise) {
  try {
    return await promise;
  } catch (err) {
    if (err?.message === ITEM_NOT_FOUND) return null;
    throw err;
  }
}

/**
 * Resolves a tour URL segment (normally the slug, or the Firestore ID of an
 * old link) to an active tour, or null. Refreshed when that tour is saved.
 */
export function getCachedTourBySlugOrId(param) {
  return orNullWhenMissing(cachedTourItem(decodeParam(param)));
}

/** Same as getCachedTourBySlugOrId, for places. */
export function getCachedPlaceBySlugOrId(param) {
  return orNullWhenMissing(cachedPlaceItem(decodeParam(param)));
}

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
