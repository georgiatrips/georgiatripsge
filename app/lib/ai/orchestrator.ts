import "server-only";
import { SITE_URL } from "../siteConfig";
import { WA_LINK } from "../shared";
import { readConfig, type AiConfig } from "./config.ts";
import { generateWithFallback, AllProvidersFailed, type Attempt } from "./fallback.ts";
import { buildSystemPrompt } from "./prompt.ts";
import { createGeminiProvider } from "./providers/gemini.ts";
import { createGroqProvider } from "./providers/groq.ts";
import { knowledgeFor } from "./knowledge.ts";
import { cacheable, quickReply, ReplyCache } from "./quick.ts";
import { route } from "./router.ts";
import { loadTurns, recordEvent, saveTurns } from "./store.ts";
import type { AssistantReply, ChatTurn, Provider, ProviderName } from "./types.ts";
import { operatorMessage, validateReply, type ValidationIssue } from "./validator.ts";

// AI Orchestrator: one customer message in, one checked reply out.
//
//   context (Neon) → knowledge → router → provider with fallback →
//   validator → save turns and the analytics event
//
// Knowledge comes from knowledge.ts: the chunks of company data (tours,
// places, hotels, transfer prices, published knowledge-base entries) that
// match the conversation. The validator checks the reply against exactly
// that text, so a price the model was not shown is never let through.

export const MAX_MESSAGE_CHARS = 1000;
// Turns sent to the model: enough for a booking dialogue, few tokens.
const CONTEXT_TURNS = 10;
const TURN_CHARS = 1500;

export interface AnswerInput {
  sessionId: string;
  message: string;
  locale?: string;
  channel?: string;
}

export interface AnswerOutput {
  reply: string;
  language: string;
  intent: AssistantReply["intent"] | "unavailable";
  needsOperator: boolean;
  whatsapp: string;
  // For the admin test panel and logs; never shown to customers.
  meta: {
    // "ai": a model answered; "quick" / "cache": no AI call (quick.ts).
    source: "ai" | "quick" | "cache" | "none";
    provider: ProviderName | null;
    model: string | null;
    complexity: string;
    routeReason: string;
    fellBack: boolean;
    issues: ValidationIssue[];
    attempts: Attempt[];
    // Which knowledge chunks the model was given (score -1: always included).
    knowledge: { id: string; kind: string; score: number }[];
    latencyMs: number;
    inputTokens: number;
    outputTokens: number;
  };
}

function providersFor(config: AiConfig): Provider[] {
  return [
    createGeminiProvider({ apiKey: config.geminiKey, models: config.geminiModels, thinkingLevel: config.geminiThinkingLevel }),
    createGroqProvider({ apiKey: config.groqKey, models: config.groqModels }),
  ];
}

// Per server instance; lost on a cold start, which only costs one AI call.
const replyCache = new ReplyCache();

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max)}…` : text);

// Shown when no provider answered: the customer still gets a way forward.
const UNAVAILABLE: Record<string, string> = {
  en: "Sorry, the assistant is not available right now. Please message us on WhatsApp and our team will answer you.",
  ka: "ბოდიში, ასისტენტი ახლა მიუწვდომელია. მოგვწერეთ WhatsApp-ზე და გუნდი გიპასუხებთ.",
  ru: "Извините, ассистент сейчас недоступен. Напишите нам в WhatsApp, и команда ответит вам.",
  tr: "Üzgünüz, asistan şu anda kullanılamıyor. Lütfen bize WhatsApp'tan yazın, ekibimiz yanıt verecektir.",
  ar: "عذرًا، المساعد غير متاح حاليًا. يرجى مراسلتنا عبر واتساب وسيرد عليك فريقنا.",
};

export async function answer(input: AnswerInput, config: AiConfig = readConfig()): Promise<AnswerOutput> {
  const started = Date.now();
  const message = clip(input.message.trim(), MAX_MESSAGE_CHARS);
  const channel = input.channel || "web";

  const history = await loadTurns(input.sessionId).catch((err) => {
    console.error("[ai] context not loaded:", err?.message || err);
    return [] as ChatTurn[];
  });
  const turns: ChatTurn[] = [
    ...history.slice(-CONTEXT_TURNS).map((t) => ({ role: t.role, text: clip(String(t.text || ""), TURN_CHARS) })),
    { role: "user", text: message },
  ];
  const blankMeta = (source: AnswerOutput["meta"]["source"]): AnswerOutput["meta"] => ({
    source,
    provider: null,
    model: null,
    complexity: "simple",
    routeReason: source,
    fellBack: false,
    issues: [],
    attempts: [],
    knowledge: [],
    latencyMs: Date.now() - started,
    inputTokens: 0,
    outputTokens: 0,
  });
  const fromReply = (r: AssistantReply, meta: AnswerOutput["meta"]): AnswerOutput => ({
    reply: r.reply,
    language: r.language,
    intent: r.intent,
    needsOperator: r.needsOperator,
    whatsapp: WA_LINK,
    meta,
  });

  let out: AnswerOutput | null = null;
  const quick = quickReply(message);
  if (quick) out = fromReply(quick, blankMeta("quick"));

  const retrieved = out
    ? { text: "", chunks: [] as { id: string; kind: string; score: number }[] }
    : await knowledgeFor(turns).catch((err: Error) => {
    console.error("[ai] knowledge not loaded:", err?.message || err);
    return { text: "", chunks: [] as { id: string; kind: string; score: number }[] };
  });
  const knowledge = retrieved.text;
  const cacheKey = !out && knowledge && cacheable(turns) ? replyCache.key(message, knowledge, input.locale) : "";
  const cached = cacheKey ? replyCache.get(cacheKey) : null;
  if (cached) out = fromReply(cached, { ...blankMeta("cache"), knowledge: retrieved.chunks });

  const providers = providersFor(config);
  const decision = route(turns, {
    defaultProvider: config.defaultProvider,
    fallbackEnabled: config.fallbackEnabled,
    available: providers.filter((p) => p.configured).map((p) => p.name),
  });
  const system = buildSystemPrompt({ knowledge, whatsappLink: WA_LINK, siteUrl: SITE_URL, pageLocale: input.locale });

  if (!out) try {
    const { result, attempts, fellBack } = await generateWithFallback(
      providers,
      decision.order,
      { system, turns, maxTokens: config.maxTokens, timeoutMs: config.timeoutMs },
      { maxAttempts: config.maxAttempts, budgetMs: config.budgetMs }
    );
    const checked = validateReply(result.out, [knowledge]);
    if (!checked.ok) console.warn("[ai] reply replaced:", checked.issues.join(", "), checked.unverifiedAmounts);
    if (cacheKey && checked.ok && checked.reply.intent !== "booking") replyCache.set(cacheKey, checked.reply);
    out = {
      reply: checked.reply.reply,
      language: checked.reply.language,
      intent: checked.reply.intent,
      needsOperator: checked.reply.needsOperator,
      whatsapp: WA_LINK,
      meta: {
        source: "ai",
        provider: result.provider,
        model: result.model,
        complexity: decision.complexity,
        routeReason: decision.reason,
        fellBack,
        issues: checked.issues,
        attempts,
        knowledge: retrieved.chunks,
        latencyMs: Date.now() - started,
        inputTokens: result.usage.inputTokens,
        outputTokens: result.usage.outputTokens,
      },
    };
  } catch (err) {
    const attempts = err instanceof AllProvidersFailed ? err.attempts : [];
    console.error("[ai] no provider answered:", (err as Error)?.message || err, attempts.map((a) => a.message).filter(Boolean));
    const lang = (input.locale || "en").slice(0, 2);
    out = {
      reply: UNAVAILABLE[lang] || UNAVAILABLE.en,
      language: lang,
      intent: "unavailable",
      needsOperator: true,
      whatsapp: WA_LINK,
      meta: {
        source: "none",
        provider: null,
        model: null,
        complexity: decision.complexity,
        routeReason: decision.reason,
        fellBack: false,
        issues: [],
        attempts,
        knowledge: retrieved.chunks,
        latencyMs: Date.now() - started,
        inputTokens: 0,
        outputTokens: 0,
      },
    };
  }

  if (!out) throw new Error("unreachable");
  console.info(
    `[ai] ${out.meta.source} ${out.meta.provider || "-"}/${out.meta.model || "-"} ${out.meta.complexity} in=${out.meta.inputTokens} out=${out.meta.outputTokens}` +
      ` ${out.meta.latencyMs}ms chunks=${out.meta.knowledge.map((k) => k.id).join(",")}${out.meta.issues.length ? ` issues=${out.meta.issues}` : ""}`
  );

  // Saving never blocks or breaks the reply.
  const answered = out.meta.source !== "none";
  await Promise.allSettled([
    answered
      ? saveTurns(input.sessionId, [...history, { role: "user", text: message }, { role: "assistant", text: out.reply }], 2, {
          channel,
          locale: input.locale || "",
        })
      : Promise.resolve(),
    recordEvent({
      sessionId: input.sessionId,
      channel,
      provider: out.meta.provider,
      model: out.meta.model,
      ok: answered,
      fellBack: out.meta.fellBack,
      complexity: out.meta.complexity,
      routeReason: out.meta.routeReason,
      intent: out.intent,
      language: out.language,
      needsOperator: out.needsOperator,
      issues: out.meta.issues,
      inputTokens: out.meta.inputTokens,
      outputTokens: out.meta.outputTokens,
      latencyMs: out.meta.latencyMs,
      attempts: out.meta.attempts,
      question: message,
    }),
  ]).then((results) => {
    for (const r of results) if (r.status === "rejected") console.error("[ai] not saved:", r.reason?.message || r.reason);
  });
  return out;
}

export { operatorMessage };
