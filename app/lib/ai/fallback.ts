import { ProviderError, type FailureKind, type GenerateRequest, type Provider, type ProviderName, type ProviderResult } from "./types.ts";

// Automatic fallback between providers, with a bounded number of attempts.
//
// Each model is tried at most once per reply: no retry loop on the same
// model, so a failing provider never multiplies requests. A model that
// failed for a technical reason rests for a while (per server instance), so
// the next visitors go straight to the one that works.

export interface Attempt {
  provider: ProviderName;
  model: string;
  ok: boolean;
  kind?: FailureKind;
  status?: number | null;
  latencyMs: number;
  message?: string;
}

export interface FallbackResult {
  result: ProviderResult;
  attempts: Attempt[];
  // Answered by a provider other than the router's first choice.
  fellBack: boolean;
}

export class AllProvidersFailed extends Error {
  attempts: Attempt[];
  constructor(attempts: Attempt[]) {
    super(
      attempts.length
        ? `all providers failed: ${attempts.map((a) => `${a.provider}/${a.model} ${a.kind}`).join(", ")}`
        : "no provider available"
    );
    this.attempts = attempts;
  }
}

// How long a model rests after each kind of failure.
const REST_MS: Partial<Record<FailureKind, number>> = {
  rate_limit: 60_000,
  unavailable: 30_000,
  timeout: 30_000,
  auth: 10 * 60_000,
  // A retired model or one this account lacks: no use asking again soon.
  not_found: 6 * 60 * 60_000,
};
const MAX_REST_MS = 6 * 60 * 60_000;

const resting = new Map<string, number>();
const restKey = (provider: string, model: string) => `${provider}/${model}`;

export function isResting(provider: string, model: string, now = Date.now()) {
  const until = resting.get(restKey(provider, model));
  return until != null && until > now;
}

function rest(err: ProviderError, now = Date.now()) {
  const base = REST_MS[err.kind];
  if (!base) return;
  const ms = err.retryAfterSec ? Math.min(MAX_REST_MS, err.retryAfterSec * 1000) : base;
  resting.set(restKey(err.provider, err.model), now + ms);
}

export function resetResting() {
  resting.clear();
}

export async function generateWithFallback(
  providers: Provider[],
  order: ProviderName[],
  req: GenerateRequest,
  { maxAttempts, budgetMs, now = Date.now }: { maxAttempts: number; budgetMs: number; now?: () => number }
): Promise<FallbackResult> {
  const started = now();
  const attempts: Attempt[] = [];
  const byName = new Map(providers.filter((p) => p.configured).map((p) => [p.name, p]));

  for (const name of order) {
    const provider = byName.get(name);
    if (!provider) continue;
    for (const model of provider.models) {
      if (attempts.length >= maxAttempts) throw new AllProvidersFailed(attempts);
      if (isResting(name, model, now())) continue;
      const left = budgetMs - (now() - started);
      if (left < 2000) throw new AllProvidersFailed(attempts);
      const t0 = now();
      try {
        const result = await provider.generate(model, { ...req, timeoutMs: Math.min(req.timeoutMs, left) });
        attempts.push({ provider: name, model, ok: true, latencyMs: now() - t0 });
        return { result, attempts, fellBack: name !== order[0] };
      } catch (err) {
        const e =
          err instanceof ProviderError ? err : new ProviderError(name, model, "unavailable", (err as Error)?.message || String(err));
        rest(e, now());
        attempts.push({ provider: name, model, ok: false, kind: e.kind, status: e.status, latencyMs: now() - t0, message: e.message.slice(0, 300) });
        // A key the provider refuses fails for its other models too.
        if (e.kind === "auth") break;
      }
    }
  }
  throw new AllProvidersFailed(attempts);
}
