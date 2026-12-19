import { NextResponse } from "next/server";
import { FormError, saveAnswer, tokenIsValid } from "../../lib/server/pricingQuestionnaire";

// Saves one answer of the transfer pricing questionnaire (/pricing-form/<token>).
//   POST { token, id, value, status, note }
// The link is the key: a wrong or switched-off one gets 404.
export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    const body = await request.json().catch(() => null);
    if (!body || JSON.stringify(body).length > 60000) throw new FormError("bad_request");
    if (!(await tokenIsValid(body.token))) throw new FormError("not_found", 404);
    const entry = await saveAnswer(body);
    return NextResponse.json({ ok: true, entry });
  } catch (err) {
    if (!(err instanceof FormError)) console.error("[pricing-form]", err);
    return NextResponse.json({ error: err?.message || "error" }, { status: err?.status || 500 });
  }
}
