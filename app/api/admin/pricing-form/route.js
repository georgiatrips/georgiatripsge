import { NextResponse } from "next/server";
import { requireAdmin } from "../../../lib/server/adminAuth";
import { SITE_URL } from "../../../lib/siteConfig";
import { disableLink, exportAnswers, getState, newToken, progress } from "../../../lib/server/pricingQuestionnaire";

// Admin panel → "ფასების კითხვარი".
//   GET                         link, progress, last change
//   GET ?export=1               all answers as JSON (TRANSFER_PRICING_ANSWERS.json)
//   POST { action: "new-link" } a new link (the old one stops working)
//   POST { action: "disable" }  switch the link off
export const dynamic = "force-dynamic";

const linkFor = (token) => (token ? `${SITE_URL}/pricing-form/${token}` : "");

export async function GET(request) {
  const admin = await requireAdmin(request);
  if (admin.error) return NextResponse.json({ error: admin.error }, { status: admin.status });
  try {
    const state = await getState();
    if (new URL(request.url).searchParams.get("export")) {
      return new NextResponse(JSON.stringify(exportAnswers(state), null, 2), {
        headers: {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": 'attachment; filename="TRANSFER_PRICING_ANSWERS.json"',
        },
      });
    }
    return NextResponse.json({ link: linkFor(state.token), updatedAt: state.updatedAt, progress: progress(state.answers) });
  } catch (err) {
    console.error("[admin pricing-form]", err);
    return NextResponse.json({ error: err?.message || "error" }, { status: 500 });
  }
}

export async function POST(request) {
  const admin = await requireAdmin(request);
  if (admin.error) return NextResponse.json({ error: admin.error }, { status: admin.status });
  try {
    const { action } = await request.json().catch(() => ({}));
    if (action === "new-link") return NextResponse.json({ link: linkFor(await newToken()) });
    if (action === "disable") {
      await disableLink();
      return NextResponse.json({ link: "" });
    }
    return NextResponse.json({ error: "unknown_action" }, { status: 400 });
  } catch (err) {
    console.error("[admin pricing-form]", err);
    return NextResponse.json({ error: err?.message || "error" }, { status: 500 });
  }
}
