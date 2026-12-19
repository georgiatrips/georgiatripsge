import type { ChatTurn, ProviderName } from "./types.ts";

// Intelligent Model Router: which provider answers first.
//
// Short, one-off questions (opening hours, "do you have a tour to X", a
// greeting) go to Groq: fast and enough for them. Trip planning, long or
// many-part messages and longer dialogues go to Gemini. Only one provider is
// called per reply; the other is the fallback (fallback.ts), never a second
// opinion.

export type Complexity = "simple" | "complex";

export interface RouteDecision {
  complexity: Complexity;
  reason: string;
  order: ProviderName[];
}

// Planning words in the site's five languages. "Route" itself is left out:
// most transfer questions name one ("route Batumi – Kutaisi") and are simple.
const PLANNING = new RegExp(
  [
    // en
    "itinerar", "\\bplan", "\\d+\\s*(day|days|night|nights)\\b", "\\bweek", "honeymoon", "what (should|can) we (do|see)", "recommend", "compare", "best way",
    // ka
    "გეგმ", "\\d+\\s*დღ", "კვირ", "რას გვირჩევ", "შეადარ",
    // ru
    "план", "\\d+\\s*(дн|день|дня|ноч)", "недел", "посоветуй", "порекомендуй", "сравни",
    // tr
    "\\d+\\s*(gün|gece)", "hafta", "öner", "karşılaştır",
    // ar
    "برنامج", "خطة", "مسار", "\\d+\\s*(يوم|أيام|ليال)", "أسبوع", "اقترح", "قارن",
  ].join("|"),
  "iu"
);

const GEORGIAN = /[\u10A0-\u10FF\u1C90-\u1CBF]/u;
const LONG_MESSAGE = 280;
const LONG_DIALOGUE = 3; // customer messages so far, this one included

export function classify(turns: ChatTurn[]): { complexity: Complexity; reason: string } {
  const userTurns = turns.filter((t) => t.role === "user");
  const latest = userTurns.at(-1)?.text || "";
  if (PLANNING.test(latest)) return { complexity: "complex", reason: "planning" };
  if (latest.length > LONG_MESSAGE) return { complexity: "complex", reason: "long message" };
  if ((latest.match(/[?？؟]/g) || []).length >= 2) return { complexity: "complex", reason: "several questions" };
  if (userTurns.length >= LONG_DIALOGUE) return { complexity: "complex", reason: "multi-step dialogue" };
  return { complexity: "simple", reason: "short question" };
}

export function route(
  turns: ChatTurn[],
  {
    defaultProvider,
    fallbackEnabled,
    available,
  }: { defaultProvider: "auto" | ProviderName; fallbackEnabled: boolean; available: ProviderName[] }
): RouteDecision {
  const { complexity, reason } = classify(turns);
  // Gemini writes Georgian far better than the open models on Groq, so a
  // message in Georgian script goes to Gemini first; Groq stays the fallback.
  const latest = turns.filter((t) => t.role === "user").at(-1)?.text || "";
  const georgian = GEORGIAN.test(latest);
  const preferred: ProviderName =
    defaultProvider !== "auto" ? defaultProvider : complexity === "complex" || georgian ? "gemini" : "groq";
  const other: ProviderName = preferred === "gemini" ? "groq" : "gemini";
  let order = [preferred, other].filter((p) => available.includes(p));
  // Without fallback only the first available one is used. If the preferred
  // provider has no key, the other one answers: that is configuration, not
  // a fallback.
  if (!fallbackEnabled) order = order.slice(0, 1);
  return {
    complexity,
    reason:
      defaultProvider !== "auto" ? `${reason}; ${defaultProvider} set as default` : georgian && complexity === "simple" ? `${reason}; Georgian` : reason,
    order,
  };
}
