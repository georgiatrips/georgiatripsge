import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/adminAuth";
import { readConfig } from "../../../lib/ai/config.ts";
import { answer, MAX_MESSAGE_CHARS } from "../../../lib/ai/orchestrator.ts";

// POST /api/assistant/chat  { sessionId, message, locale? }
//
// Until AI_ASSISTANT_ENABLED=1 is set in Vercel, only a signed-in admin can
// use it (the admin panel's test chat), so the public site is unchanged.
// The proxy limits it to 10 messages a minute per IP (proxy.js).

export const maxDuration = 30;

const SESSION_ID = /^[A-Za-z0-9_-]{16,64}$/;
const LOCALES = new Set(["ka", "en", "ru", "tr", "ar"]);

export async function POST(request: Request) {
  const config = readConfig();
  let isAdmin = false;
  if (request.headers.get("authorization")) {
    const auth = (await requireAdmin(request)) as { error?: string; status?: number };
    if (auth?.error) return NextResponse.json({ error: auth.error }, { status: auth.status || 401 });
    isAdmin = true;
  }
  if (!config.enabled && !isAdmin) return NextResponse.json({ error: "not_found" }, { status: 404 });

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const sessionId = String(body?.sessionId || "");
  const message = String(body?.message || "").trim();
  const locale = LOCALES.has(String(body?.locale)) ? String(body?.locale) : "";
  if (!SESSION_ID.test(sessionId)) return NextResponse.json({ error: "bad_session" }, { status: 400 });
  if (!message) return NextResponse.json({ error: "empty_message" }, { status: 400 });
  if (message.length > MAX_MESSAGE_CHARS) return NextResponse.json({ error: "message_too_long", max: MAX_MESSAGE_CHARS }, { status: 413 });

  const out = await answer({ sessionId: isAdmin ? `admin-${sessionId}`.slice(0, 64) : sessionId, message, locale, channel: isAdmin ? "admin_test" : "web" });
  const { meta, ...publicPart } = out;
  return NextResponse.json(isAdmin ? out : publicPart, { headers: { "Cache-Control": "no-store" } });
}
