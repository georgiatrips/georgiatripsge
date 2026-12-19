import { readConfig, type AiConfig } from "./config.ts";
import { generateWithFallback, AllProvidersFailed, type Attempt } from "./fallback.ts";
import { createGeminiProvider } from "./providers/gemini.ts";
import { createGroqProvider } from "./providers/groq.ts";
import { createClaudeProvider } from "./providers/claude.ts";
import { route } from "./router.ts";
import type { ChatTurn, Provider, ProviderName } from "./types.ts";

// One JSON answer in a shape of the caller's own, from whichever free model
// answers: the inbox (WhatsApp, Messenger, Instagram), the manager relay and
// the mail summaries use the same providers, router and fallback as the
// website assistant, so every Gemini and Groq model's free quota counts.

export interface JsonRequest {
  system: string;
  turns: ChatTurn[];
  // Plain JSON Schema (schema.ts toJsonSchema converts Gemini's dialect).
  schema: Record<string, unknown>;
  // "auto": the router decides by the conversation.
  prefer?: "auto" | ProviderName;
  maxTokens?: number;
  budgetMs?: number;
}

export interface JsonResult {
  json: Record<string, unknown>;
  provider: ProviderName;
  model: string;
  attempts: Attempt[];
}

export function providersFor(config: AiConfig): Provider[] {
  return [
    createGeminiProvider({ apiKey: config.geminiKey, models: config.geminiModels, thinkingLevel: config.geminiThinkingLevel }),
    createGroqProvider({ apiKey: config.groqKey, models: config.groqModels }),
    createClaudeProvider({ apiKey: config.claudeRole === "off" ? "" : config.claudeKey, models: config.claudeModels, effort: config.claudeEffort }),
  ];
}

const GEORGIAN = /[\u10A0-\u10FF\u1C90-\u1CBF]/u;

// For a customer writing in Georgian, the Gemini model that writes Georgian
// best goes first; the others stay as fallbacks.
export function configFor(turns: ChatTurn[], config: AiConfig): AiConfig {
  const latest = turns.filter((t) => t.role === "user").at(-1)?.text || "";
  const first = config.geminiGeorgianModel;
  if (!GEORGIAN.test(latest) || !first) return config;
  return { ...config, geminiModels: [first, ...config.geminiModels.filter((m) => m !== first)] };
}

export function aiReady(config: AiConfig = readConfig()): boolean {
  return providersFor(config).some((p) => p.configured);
}

// Every model that may answer, in no particular order (the usage panel).
export function allModels(config: AiConfig = readConfig()): { provider: ProviderName; model: string }[] {
  return providersFor(config)
    .filter((p) => p.configured)
    .flatMap((p) => p.models.map((model) => ({ provider: p.name, model })));
}

export async function generateJson(req: JsonRequest, baseConfig: AiConfig = readConfig()): Promise<JsonResult> {
  const config = configFor(req.turns, baseConfig);
  const providers = providersFor(config);
  const available = providers.filter((p) => p.configured).map((p) => p.name);
  const decision = route(req.turns, {
    defaultProvider: req.prefer && req.prefer !== "auto" ? req.prefer : config.defaultProvider,
    fallbackEnabled: config.fallbackEnabled,
    available,
    claudeRole: config.claudeRole,
  });
  const models = providers.filter((p) => p.configured).reduce((n, p) => n + p.models.length, 0);
  const { result, attempts } = await generateWithFallback(
    providers,
    decision.order,
    { system: req.system, turns: req.turns, schema: req.schema, maxTokens: req.maxTokens || 1200, timeoutMs: config.timeoutMs },
    // Every free model once if need be: each has a free quota of its own.
    // Claude (paid) is held back as the reserve unless routed first.
    { maxAttempts: Math.max(config.maxAttempts, models), budgetMs: req.budgetMs || 40000, reserve: decision.reserve }
  );
  if (!result.json) throw new AllProvidersFailed(attempts);
  return { json: result.json, provider: result.provider, model: result.model, attempts };
}

export { AllProvidersFailed };
