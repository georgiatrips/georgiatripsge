/**
 * The owner's transfer price list: the answers to the transfer pricing
 * questionnaire (TRANSFER_PRICING_ANSWERS.json, exported 2026-12-19).
 *
 * The assistants (website chat, inbox) quote transfers ONLY from here. The
 * per-km formula in pricing.js is not used for any AI answer: a route that is
 * not in this list gets "a manager will send the price".
 *
 * Prices are in GEL per vehicle, the same in both directions, 24/7 (no night
 * surcharge), and nothing is added to them (questionnaire C05). Keys follow
 * routePages.js slugs, so names and page links come from there.
 *
 * null = no reliable price: the questionnaire value was a typo (see
 * `pending`); the assistant hands that vehicle to a manager.
 *
 * No imports: the tests and both assistants load this file.
 */

export const PRICE_LIST_VERSION = "questionnaire-2026-12-19";

// The questionnaire's columns: Sedan, Minivan (4–5 people), SUV, Sprinter.
// minivan7: the owner's price for a minivan with 7–8 people, where given.
export const ROUTE_PRICES = {
  "batumi-airport-to-batumi": { sedan: 50, minivan: 80, minivan7: 230, jeep: 100, sprinter: 150 },
  "batumi-to-tbilisi": { sedan: 500, minivan: 650, jeep: 700, sprinter: 1200 },
  "batumi-to-tbilisi-airport": { sedan: 550, minivan: 700, jeep: 750, sprinter: 1300 },
  "batumi-to-kutaisi-airport": { sedan: 250, minivan: 300, jeep: 350, sprinter: 450 },
  "batumi-to-kutaisi": { sedan: 250, minivan: 300, jeep: 350, sprinter: 500 },
  "batumi-to-gudauri": { sedan: 700, minivan: 800, jeep: 1000, sprinter: 1400, note: "Sprinter comes in two sizes (12 and 20 seats); the team confirms which one." },
  "batumi-to-kazbegi": { sedan: 800, minivan: 900, jeep: 1200, sprinter: 1700 },
  "batumi-to-borjomi": { sedan: 450, minivan: 600, jeep: 700, sprinter: 900 },
  // Sedan was written as "50": a typo, not a price.
  "batumi-to-bakuriani": { sedan: null, minivan: 700, jeep: 800, sprinter: 1000 },
  "batumi-to-mestia": { sedan: 600, minivan: 700, jeep: 800, sprinter: 1000 },
  "batumi-to-martvili": { sedan: 300, minivan: 400, jeep: 450, sprinter: 600 },
  "batumi-to-kobuleti": { sedan: 100, minivan: 150, jeep: 200, sprinter: 300 },
  "batumi-to-ureki-shekvetili": { sedan: 150, minivan: 200, jeep: 250, sprinter: 400 },
  "batumi-to-sarpi-border": { sedan: 80, minivan: 120, jeep: 120, sprinter: 180 },
  "kutaisi-airport-to-batumi": { sedan: 250, minivan: 300, jeep: 350, sprinter: 500 },
  "kutaisi-airport-to-tbilisi": { sedan: 470, minivan: 580, jeep: 620, sprinter: 800 },
  "kutaisi-airport-to-kutaisi": { sedan: 120, minivan: 150, jeep: 200, sprinter: 300 },
  "kutaisi-airport-to-mestia": { sedan: 450, minivan: 600, jeep: 650, sprinter: 900 },
  "kutaisi-airport-to-bakuriani": { sedan: 400, minivan: 550, jeep: 600, sprinter: 800 },
  // Sedan was written as "10”": a typo, not a price.
  "tbilisi-airport-to-tbilisi": { sedan: null, minivan: 150, jeep: 180, sprinter: 250 },
  "tbilisi-airport-to-batumi": { sedan: 550, minivan: 700, jeep: 750, sprinter: 1300 },
  "tbilisi-airport-to-gudauri": { sedan: 250, minivan: 300, minivan7: 450, jeep: 500, sprinter: 700 },
  "tbilisi-airport-to-kazbegi": { sedan: 300, minivan: 350, minivan7: 500, jeep: 600, sprinter: 800 },
  "tbilisi-to-gudauri": { sedan: 250, minivan: 300, minivan7: 500, jeep: 500, sprinter: 700 },
  "tbilisi-to-kazbegi": { sedan: 300, minivan: 350, minivan7: 550, jeep: 600, sprinter: 800 },
  "tbilisi-to-sighnaghi": { sedan: 300, minivan: 400, jeep: 500, sprinter: 700 },
  "tbilisi-to-borjomi": { sedan: 270, minivan: 350, jeep: 500, sprinter: 700 },
  "tbilisi-to-bakuriani": { sedan: 300, minivan: 400, jeep: 600, sprinter: 800 },
};

// Rides inside Batumi (about 10–15 km), questionnaire C02.
export const BATUMI_CITY_PRICES = { sedan: 50, minivan: 80, jeep: 100, sprinter: 150 };

// Places the assistant never prices itself (questionnaire B11, C06, A41).
export const OPERATOR_ONLY_AREAS = ["Tusheti", "Omalo", "Pshavi", "Khevsureti", "Shatili"];
export const NOT_SERVED_AREAS = ["Abkhazia", "Sokhumi", "Tskhinvali (South Ossetia)"];

// The owner's rules, as the assistant may tell them to a customer. Only
// answered questionnaire items; amounts here are allowed in replies.
export const TRANSFER_RULES = [
  "Prices are fixed per vehicle (not per person), in Georgian lari, the same in both directions and the same 24/7: no night surcharge. Nothing is added to a listed route price.",
  "Included in the price: the car, a professional driver, parking fees, drinking water, Wi-Fi, wet wipes. Anything beyond that is extra.",
  "Free waiting: 45 minutes at the airport, counted from the actual landing (flight delays are tracked); 15 minutes at any other address. Longer waiting is paid; the team gives the amount.",
  "Short stops on the way are free. An extra stop costs 25 ₾; a detour off the route is priced by the team (by distance and road).",
  "Luggage: a standard bag is 15–25 kg; hand luggage is not counted. Large or special luggage (skis, snowboard, bike, wheelchair) and pets are welcome for an extra fee that the team confirms. A sedan fits 3 passengers with 3 large bags.",
  "Child seats are available free of charge.",
  "Airport → city prices cover the city itself; a pickup or drop-off outside the city or outside the Batumi zone costs extra, and the team confirms the amount.",
  "Return trips (same day or another day), multi-day trips, holiday dates and group or corporate discounts: the team sends the price. Do not calculate them.",
  "Booking: at least 2 hours before pickup; in high season book at least 1 day ahead.",
  "Payment: cash to the driver or bank transfer, on the day. No prepayment or deposit.",
  "Cancellation less than 12 hours before pickup costs 30% of the price.",
  "Changing the number of passengers can change the vehicle and the price.",
  "If the group does not fit one vehicle, the team and the customer agree on two cars or a bigger one.",
  "Bad weather or closed roads: the trip is moved or the price agreed between the team and the customer. Road conditions are checked the day before.",
  "Fleet: about 40 cars (own and partner), models 2019–2026, all with air conditioning; 4x4 cars with winter equipment for the mountains.",
];

// Questionnaire answers the owner still has to settle; the assistant hands
// these cases to a manager.
export const PENDING_ITEMS = [
  "Batumi → Bakuriani sedan price written as 50 ₾",
  "Tbilisi Airport → Tbilisi sedan price written as 10 ₾",
  "Return trip: route column says +10–40% on the one-way price, A29 says 15% discount and 40 ₾ per waiting hour",
  "Paid waiting: 100 ₾/hour (SED17) vs 40 ₾/hour (A29)",
  "Cross-border transfers: 'not offered' (A41) vs 'international transfers' in company services",
  "Test scenarios (T01–T18) that differ from the route table, e.g. Batumi Airport → Batumi sedan 60 vs 50",
];

const VEHICLE_ORDER = ["sedan", "minivan", "jeep", "sprinter"];
const DEFAULT_LABELS = { sedan: "sedan (up to 3 passengers)", minivan: "minivan (up to 5 passengers)", jeep: "4x4 SUV", sprinter: "Sprinter minibus" };

/** "sedan 500 ₾, minivan 650 ₾ (7–8 people: 800 ₾), …" for one route. */
export function routeFaresText(prices, labels = DEFAULT_LABELS) {
  const parts = [];
  for (const key of VEHICLE_ORDER) {
    const label = labels[key] || key;
    if (prices[key] == null) {
      parts.push(`${label}: price from a manager`);
      continue;
    }
    let part = `${label} ${prices[key]} ₾`;
    if (key === "minivan" && prices.minivan7 != null) part += ` (7–8 passengers: ${prices.minivan7} ₾)`;
    parts.push(part);
  }
  return parts.join(", ");
}

/** The rules as one text block for a prompt. `cityPrices`: the Batumi city fares to state. */
export function transferRulesText(cityPrices = BATUMI_CITY_PRICES) {
  return [
    "## Transfer price rules (from the owner's price list)",
    ...TRANSFER_RULES.map((r) => `- ${r}`),
    `- Rides inside Batumi (10–15 km): ${routeFaresText(cityPrices)}.`,
    `- Never give a price yourself for ${OPERATOR_ONLY_AREAS.join(", ")}: prices there change and in winter the roads close; a manager answers (needsOperator).`,
    `- Not served: ${NOT_SERVED_AREAS.join(", ")}. Crossing a border (Turkey, Armenia, Azerbaijan): a manager answers; we drive to the border (e.g. Sarpi).`,
    "- A route that is not listed: if the data has an estimate for it (\"Transfer prices for the places named in this chat\"), give that estimate as an approximate price and say the team confirms the final price (needsOperator). With no estimate: never work one out yourself; say a manager will send the exact price (needsOperator).",
    "- For a total over 500 ₾ say the team confirms the final price.",
  ].join("\n");
}
