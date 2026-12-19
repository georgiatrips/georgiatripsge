import { NextResponse } from "next/server";
import { sendDueOffers } from "../../../lib/server/inboxAi";

// Sends the customer a proposed price the manager has not answered within 15
// minutes (inboxAi.js sendDueOffers). Called every 5 minutes by
// .github/workflows/offers.yml, and after every Meta webhook. Open to anyone,
// like /api/cron/manager-window: it only ever sends offers that are due, once,
// and costs one database read when none are.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  try {
    return NextResponse.json(await sendDueOffers());
  } catch (err) {
    console.error("[cron offers]", err?.message || err);
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
}
