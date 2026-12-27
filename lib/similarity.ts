/**
 * Lexical duplicate detection — no AI/embeddings.
 *
 * Score = weighted blend of:
 *  1. Synonym-normalised token overlap (Jaccard over content words, with
 *     domain synonyms folded to a canonical form, e.g. dc -> disconnect).
 *  2. Character-trigram similarity of the normalised titles (pg_trgm-style),
 *     which catches typos and word-form variants.
 *
 * The same approach is implemented in SQL for Supabase mode
 * (see supabase/migrations/0001_init.sql, similar_posts RPC).
 */

/** alias -> canonical */
export const SYNONYMS: Record<string, string> = {
  dc: "disconnect",
  dcs: "disconnect",
  disconnected: "disconnect",
  disconnecting: "disconnect",
  disconnects: "disconnect",
  crash: "crash",
  crashes: "crash",
  crashed: "crash",
  crashing: "crash",
  ctd: "crash",
  freeze: "freeze",
  freezes: "freeze",
  frozen: "freeze",
  freezing: "freeze",
  lag: "lag",
  laggy: "lag",
  lagging: "lag",
  fps: "fps",
  frames: "fps",
  framerate: "fps",
  stutter: "stutter",
  stuttering: "stutter",
  stutters: "stutter",
  stash: "stash",
  stashtab: "stash",
  currency: "currency",
  currencies: "currency",
  map: "map",
  maps: "map",
  mapping: "map",
  boss: "boss",
  bosses: "boss",
  minion: "minion",
  minions: "minion",
  summon: "minion",
  summons: "minion",
  trade: "trade",
  trading: "trade",
  whisper: "whisper",
  whispers: "whisper",
  loot: "loot",
  lootfilter: "loot-filter",
  filter: "loot-filter",
  respec: "respec",
  respeccing: "respec",
  passive: "passive",
  passives: "passive",
  skill: "skill",
  skills: "skill",
  gem: "gem",
  gems: "gem",
  controller: "controller",
  gamepad: "controller",
  ps5: "console",
  xbox: "console",
  console: "console",
  portal: "portal",
  portals: "portal",
  instance: "instance",
  instances: "instance",
  loading: "loading",
  load: "loading",
  login: "login",
  queue: "queue",
  queues: "queue",
};

const STOPWORDS = new Set([
  "a", "an", "the", "is", "are", "was", "were", "be", "been", "in", "on", "at",
  "to", "of", "for", "with", "when", "after", "before", "and", "or", "but",
  "i", "my", "me", "we", "you", "it", "its", "this", "that", "please", "add",
  "make", "get", "got", "have", "has", "can", "cant", "cannot", "not", "no",
  "very", "really", "just", "so", "too", "every", "all", "any", "from",
]);

export function normaliseTokens(text: string): string[] {
  const raw = text
    .toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .split(/[\s-]+/)
    .filter(Boolean);
  const out: string[] = [];
  for (const token of raw) {
    if (STOPWORDS.has(token)) continue;
    out.push(SYNONYMS[token] ?? token);
  }
  return out;
}

export function normaliseString(text: string): string {
  return normaliseTokens(text).join(" ");
}

function trigrams(text: string): Set<string> {
  const padded = `  ${text} `;
  const set = new Set<string>();
  for (let i = 0; i + 3 <= padded.length; i++) set.add(padded.slice(i, i + 3));
  return set;
}

export function trigramSimilarity(a: string, b: string): number {
  const ta = trigrams(a);
  const tb = trigrams(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

export function tokenOverlap(a: string, b: string): number {
  const ta = new Set(normaliseTokens(a));
  const tb = new Set(normaliseTokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  // Overlap coefficient (shared / smaller set) rather than Jaccard: a short
  // new title that is fully contained in a longer existing title should score
  // high, which Jaccard would understate.
  return shared / Math.min(ta.size, tb.size);
}

/** Combined similarity in [0, 1]. */
export function similarityScore(queryTitle: string, candidateTitle: string, candidateBody = ""): number {
  const overlap = tokenOverlap(queryTitle, candidateTitle);
  const bodyOverlap = candidateBody ? tokenOverlap(queryTitle, candidateBody) * 0.6 : 0;
  const tri = trigramSimilarity(normaliseString(queryTitle), normaliseString(candidateTitle));
  return Math.min(1, 0.55 * Math.max(overlap, bodyOverlap) + 0.45 * tri);
}

export const SIMILAR_THRESHOLD = 0.32;
