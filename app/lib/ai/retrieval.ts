// Knowledge Retrieval: which pieces of company data the model sees.
//
// Sending everything (the full brief is ~18 KB, 5-6k tokens) would spend
// Groq's free 8k tokens a minute on one reply. Instead the data is cut into
// chunks (a tour, a place, a transfer route, a knowledge-base entry) and each
// reply gets:
//   - the "always" chunks (key facts, the tour catalog, pinned entries);
//   - the chunks that best match the customer's words, up to a size budget.
//
// Matching works across the site's five languages: every chunk carries its
// names in all of them, and words are compared by their first five letters,
// so "ბათუმიდან" finds "ბათუმი", "Батуми" finds "Батуми", "Batum'dan"
// finds "Batumi". Rare words count more than common ones (IDF), so a place
// name outweighs "tour".

export interface Chunk {
  id: string;
  kind: "core" | "catalog" | "tour" | "place" | "hotel" | "transfer" | "article" | "knowledge";
  // What the model reads.
  text: string;
  // Extra words to match on (names in other languages, keywords).
  keywords?: string;
  always?: boolean;
  // Added to the match score (e.g. pinned or more important entries).
  boost?: number;
}

export interface RetrievalResult {
  text: string;
  chunks: { id: string; kind: Chunk["kind"]; score: number }[];
}

const STEM = 5;
const MIN_WORD = 3;

export function stems(text: string): Set<string> {
  const out = new Set<string>();
  const words = text
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u);
  for (const w of words) {
    if (w.length < MIN_WORD) continue;
    out.add(w.slice(0, STEM));
  }
  return out;
}

export interface Index {
  chunks: Chunk[];
  stems: Set<string>[];
  idf: Map<string, number>;
}

export function buildIndex(chunks: Chunk[]): Index {
  const chunkStems = chunks.map((c) => stems(`${c.text} ${c.keywords || ""}`));
  const df = new Map<string, number>();
  for (const set of chunkStems) for (const s of set) df.set(s, (df.get(s) || 0) + 1);
  const n = chunks.length || 1;
  const idf = new Map<string, number>();
  for (const [s, count] of df) idf.set(s, Math.log(1 + n / count));
  return { chunks, stems: chunkStems, idf };
}

// `queries`: the latest customer message first, then earlier ones (for
// follow-ups like "and how much is it?"), each with its weight.
export function retrieve(
  index: Index,
  queries: { text: string; weight: number }[],
  { budgetChars = 7000, maxChunks = 14 }: { budgetChars?: number; maxChunks?: number } = {}
): RetrievalResult {
  const weights = new Map<string, number>();
  for (const q of queries) {
    for (const s of stems(q.text)) weights.set(s, Math.max(weights.get(s) || 0, q.weight));
  }

  const scored = index.chunks.map((chunk, i) => {
    if (chunk.always) return { chunk, score: Infinity };
    let score = 0;
    for (const [s, w] of weights) if (index.stems[i].has(s)) score += w * (index.idf.get(s) || 0);
    if (score > 0) score += chunk.boost || 0;
    return { chunk, score };
  });

  // The always chunks first, in their order; then the best matches.
  const always = scored.filter((s) => s.score === Infinity);
  const matched = scored
    .filter((s) => s.score !== Infinity && s.score > 0)
    .sort((a, b) => b.score - a.score);
  // A weak match next to a strong one is noise: keep matches within reach of the best.
  const best = matched[0]?.score || 0;
  const relevant = matched.filter((s) => s.score >= best * 0.25);

  const picked: typeof scored = [];
  let used = 0;
  for (const s of always) {
    picked.push(s);
    used += s.chunk.text.length + 1;
  }
  for (const s of relevant) {
    if (picked.length >= maxChunks + always.length) break;
    if (used + s.chunk.text.length > budgetChars) continue;
    picked.push(s);
    used += s.chunk.text.length + 1;
  }

  return {
    text: picked.map((s) => s.chunk.text).join("\n"),
    chunks: picked.map((s) => ({ id: s.chunk.id, kind: s.chunk.kind, score: s.score === Infinity ? -1 : Math.round(s.score * 100) / 100 })),
  };
}
