import { INTENTS, type AssistantReply, type Intent } from "./types.ts";

// The answer's JSON schema, written once in plain JSON Schema: Gemini takes
// it as responseJsonSchema, Groq as a strict json_schema (which needs every
// property required and no extra ones).
export const REPLY_JSON_SCHEMA = {
  type: "object",
  properties: {
    // First, so the reply that follows is written in it.
    language: { type: "string", description: "ISO 639-1 code of the customer's latest message, e.g. ka, en, ru, tr, ar" },
    reply: { type: "string", description: "The answer to the customer, in that language" },
    intent: { type: "string", enum: [...INTENTS] },
    needsOperator: { type: "boolean" },
  },
  required: ["language", "reply", "intent", "needsOperator"],
  additionalProperties: false,
} as const;

// A model's raw JSON text → a reply we can trust the shape of, or null.
export function parseReply(text: string): AssistantReply | null {
  let data: unknown;
  try {
    // Some models wrap JSON in a ```json fence despite JSON mode.
    data = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ""));
  } catch {
    return null;
  }
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const reply = typeof d.reply === "string" ? d.reply.trim() : "";
  if (!reply) return null;
  const language = typeof d.language === "string" ? d.language.trim().toLowerCase().slice(0, 8) : "";
  const intent = (INTENTS as readonly string[]).includes(d.intent as string) ? (d.intent as Intent) : "other";
  return { language: language || "en", reply, intent, needsOperator: d.needsOperator === true };
}
