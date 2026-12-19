// Shared (cross-instance) rate limits for the endpoints where abuse costs
// something: bookings (Telegram alerts to the team), booking lookups (guessing
// IDs), the AI chat (model quota), uploads (Cloudinary quota), translation.
//
// Backed by Upstash Redis (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN).
// Without those variables, or when Redis is slow or down, every check passes
// and the per-instance in-memory limits in proxy.js still apply: a Redis
// outage must never stop customers from booking.
//
// Only these few endpoints use Redis. The busy ones (place search as you type,
// analytics) stay on the in-memory limiter, so the Upstash free tier
// (500K commands/month) is not spent on keystrokes.
import { Ratelimit } from "@upstash/ratelimit";
import { Redis } from "@upstash/redis";

const MINUTE = 60;
const HOUR = 60 * MINUTE;

// Every rule must pass. Windows are per client IP.
export const DISTRIBUTED_POLICIES = {
  // A real customer books once or twice; a family maybe a few times.
  "/api/bookings/create": [
    { name: "10m", max: 5, window: "10 m" },
    { name: "1d", max: 20, window: "1 d" },
  ],
  // The success page polls the status a few times.
  "/api/bookings/status": [{ name: "10m", max: 40, window: "10 m" }],
  "/api/assistant/chat": [
    { name: "1m", max: 10, window: "1 m" },
    { name: "1d", max: 150, window: "1 d" },
  ],
  "/api/pricing-form": [{ name: "10m", max: 600, window: "10 m" }],
  // Admins upload whole galleries; community users a photo or two.
  "/api/upload": [{ name: "1h", max: 150, window: "1 h" }],
  "/api/translate": [{ name: "1h", max: 600, window: "1 h" }],
};

const url = process.env.UPSTASH_REDIS_REST_URL || "";
const token = process.env.UPSTASH_REDIS_REST_TOKEN || "";
// Placeholders like "KEY=VALUE" (a past bad env import) must not count.
const configured = /^https:\/\//.test(url) && token.length > 20;

let limiters = null;
function getLimiters() {
  if (!configured) return null;
  if (limiters) return limiters;
  const redis = new Redis({ url, token, retry: { retries: 1 } });
  limiters = {};
  for (const [path, rules] of Object.entries(DISTRIBUTED_POLICIES)) {
    limiters[path] = rules.map((rule) => ({
      rule,
      limiter: new Ratelimit({
        redis,
        limiter: Ratelimit.slidingWindow(rule.max, rule.window),
        prefix: `gt:rl:${path}:${rule.name}`,
        // Keeps already-blocked IPs out of Redis entirely (no command spent).
        ephemeralCache: new Map(),
        // Fail open after 800 ms: a slow Redis must not slow bookings down.
        timeout: 800,
        analytics: false,
      }),
    }));
  }
  return limiters;
}

export function isDistributedRateLimitConfigured() {
  return configured;
}

/**
 * @returns {Promise<{limited: boolean, retryAfter?: number, limit?: number, rule?: string}>}
 */
export async function checkDistributedRateLimit(pathname, ip) {
  const all = getLimiters();
  const rules = all?.[pathname];
  if (!rules || !ip || ip === "unknown") return { limited: false };
  try {
    // In parallel, so a slow Redis costs one timeout, not one per rule.
    const results = await Promise.all(rules.map(({ limiter }) => limiter.limit(ip)));
    const index = results.findIndex((res) => !res.success);
    if (index >= 0) {
      const res = results[index];
      return {
        limited: true,
        limit: res.limit,
        rule: rules[index].rule.name,
        retryAfter: Math.max(1, Math.ceil((res.reset - Date.now()) / 1000)),
      };
    }
  } catch (err) {
    console.warn("[rate-limit] Upstash unavailable, allowing request:", err?.message || err);
  }
  return { limited: false };
}

// Single-use marker (SET NX with expiry). Returns true the first time a key
// is seen, false on a repeat; true when Redis is not configured or fails.
let markerRedis = null;
export async function claimOnce(key, ttlSeconds) {
  if (!configured) return true;
  try {
    markerRedis ||= new Redis({ url, token, retry: { retries: 1 } });
    const res = await Promise.race([
      markerRedis.set(`gt:once:${key}`, "1", { nx: true, ex: ttlSeconds }),
      new Promise((resolve) => setTimeout(() => resolve("TIMEOUT"), 800)),
    ]);
    return res !== null; // null = key already existed
  } catch (err) {
    console.warn("[rate-limit] Upstash claimOnce failed, allowing:", err?.message || err);
    return true;
  }
}
