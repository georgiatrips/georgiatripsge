import { extractAmounts } from "./validator.ts";

// A price offer for a ready request, built from the site's own prices.
//
// The model only picks lines: which listed price applies (a tour per person
// or per vehicle, a transfer route for a vehicle type) and how many of it.
// Every unit price must appear in the company data the model was shown, and
// the total is added up here, in code, so a price the site does not state,
// or a miscounted sum, can never reach a customer.
//
// The customer's text is written by the model with "{PRICE}" where the
// total goes, so the manager's own price can take its place later.

export interface OfferItem {
  label: string;
  unitPrice: number;
  qty: number;
}

export interface Offer {
  total: number;
  currency: "GEL";
  items: OfferItem[];
  // The message to the customer, in their language, with {PRICE}.
  text: string;
}

export const PRICE_PLACEHOLDER = "{PRICE}";
const MAX_ITEMS = 6;
const MAX_QTY = 60;

export type OfferProblem = "no_items" | "price_not_in_data" | "bad_quantity" | "no_text";

export function buildOffer(
  raw: { offerItems?: unknown; offerText?: unknown },
  sources: string
): { offer: Offer | null; problem?: OfferProblem } {
  const list = Array.isArray(raw.offerItems) ? raw.offerItems.slice(0, MAX_ITEMS) : [];
  if (!list.length) return { offer: null, problem: "no_items" };
  const known = new Set(extractAmounts(sources));
  const items: OfferItem[] = [];
  for (const entry of list) {
    const e = (entry || {}) as Record<string, unknown>;
    const unitPrice = Number(e.unitPrice);
    const qty = Number(e.qty ?? 1);
    if (!(unitPrice > 0) || !known.has(unitPrice)) return { offer: null, problem: "price_not_in_data" };
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return { offer: null, problem: "bad_quantity" };
    items.push({ label: String(e.label || "").trim().slice(0, 120) || "—", unitPrice, qty });
  }
  const text = String(raw.offerText || "").trim();
  if (!text) return { offer: null, problem: "no_text" };
  const total = Math.round(items.reduce((sum, i) => sum + i.unitPrice * i.qty, 0) * 100) / 100;
  return { offer: { total, currency: "GEL", items, text: text.slice(0, 1200) } };
}

// The customer's message with the price filled in.
export function offerMessage(text: string, price: number): string {
  const amount = `${price} ₾`;
  return text.includes(PRICE_PLACEHOLDER) ? text.split(PRICE_PLACEHOLDER).join(amount) : `${text} ${amount}`;
}

// A price the manager wrote: "250", "250 ლარი", "₾ 1 200". null if none.
export function priceFrom(text: string): number | null {
  const amounts = extractAmounts(text);
  if (amounts.length === 1) return amounts[0];
  const bare = String(text || "").replace(/\s/g, "").match(/^\d{2,6}(?:[.,]\d{1,2})?$/);
  return bare ? Number(bare[0].replace(",", ".")) : null;
}
