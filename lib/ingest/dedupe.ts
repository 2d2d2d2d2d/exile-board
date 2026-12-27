import type { SupabaseClient } from "@supabase/supabase-js";
import type { Category, Game } from "../types";
import { normaliseTokens, similarityScore } from "../similarity.ts";
import type { CandidatePost, IngestItem } from "./types";

/**
 * Duplicate detection for ingested items vs existing cards.
 *
 * Combined score = max(rpcScore, 0.6 * tokenJaccard + 0.4 * similarityScore)
 *  - rpcScore: the similar_posts RPC (pg_trgm title similarity + full-text
 *    rank, category-mismatch discounted to 0.85x). Strong on typos/wording
 *    variants, weaker when a short title is contained in a long one.
 *  - tokenJaccard: Jaccard over synonym-normalised title tokens
 *    (lib/similarity normaliseTokens). Strict set overlap.
 *  - similarityScore: the app-side blend (token overlap coefficient +
 *    trigram), which also reads the candidate description.
 * Taking the max means either signal alone can push an item into the
 * auto-link band; the 0.55-0.85 band goes to the LLM judge / review queue,
 * so borderline precision is protected by a human (or judge) check.
 */

export const AUTO_LINK_THRESHOLD = 0.85;
export const AMBIGUOUS_THRESHOLD = 0.55;
/** Within-batch clustering threshold (token Jaccard, same game). */
export const CLUSTER_THRESHOLD = 0.8;

/**
 * Canonical form of a thread title for matching: strip [flair] tags,
 * bug-report ids ("Bug Report #123456"), patch/version numbers, and
 * poe1/poe2 prefixes that carry no issue identity.
 */
export function normalizeTitle(title: string): string {
  const cleaned = title
    .replace(/\[[^\]]*\]/g, " ") // [Bug], [PoE2], [0.3.0] flair tags
    .replace(/\bbug report\b(?:\s*id)?\s*[:#]?\s*\d*/gi, " ")
    .replace(/#\d+\b/g, " ") // bare report ids
    .replace(/^\s*(path of exile\s*[12]?|poe\s*[12]|poe)\b[\s:|-]*/i, " ")
    .replace(/\b(?:patch|version|ver\.?|v)\s*\d+(?:\.\d+){1,3}\b/gi, " ")
    .replace(/\b\d+\.\d+(?:\.\d+)?\b/g, " ") // bare version numbers
    .replace(/\s+/g, " ")
    .replace(/^[\s:|-]+|[\s:|-]+$/g, "")
    .trim();
  return cleaned || title.trim();
}

/** Jaccard similarity over synonym-normalised token sets, in [0, 1]. */
export function tokenJaccard(a: string, b: string): number {
  const ta = new Set(normaliseTokens(a));
  const tb = new Set(normaliseTokens(b));
  if (ta.size === 0 || tb.size === 0) return 0;
  let shared = 0;
  for (const t of ta) if (tb.has(t)) shared++;
  return shared / (ta.size + tb.size - shared);
}

export interface ScoredCandidate {
  post: CandidatePost;
  /** Combined score in [0, 1] — see module doc. */
  score: number;
  rpcScore: number;
  jaccard: number;
  similarity: number;
}

interface SimilarRow {
  post_id: string;
  score: number;
}

/**
 * Score an item title against existing cards of the same game via the
 * similar_posts RPC, re-ranked with the app-side lexical signals.
 * Returns candidates sorted by combined score, best first (may be empty).
 * Throws on RPC/DB error so the pipeline can record it per item.
 */
export async function scoreAgainstPosts(
  sb: SupabaseClient,
  item: { game: Game; title: string; category?: Category | null },
  limit = 10,
): Promise<ScoredCandidate[]> {
  const normalized = normalizeTitle(item.title);
  const { data, error } = await sb.rpc("similar_posts", {
    p_game: item.game,
    p_title: normalized,
    p_category: item.category ?? null,
    p_limit: limit,
  });
  if (error) throw new Error(`similar_posts RPC failed: ${error.message}`);
  const rows = (data ?? []) as SimilarRow[];
  if (rows.length === 0) return [];

  const { data: posts, error: postsError } = await sb
    .from("posts")
    .select("id,game,category,title,description,status")
    .in(
      "id",
      rows.map((r) => r.post_id),
    );
  if (postsError) throw new Error(`candidate lookup failed: ${postsError.message}`);
  const byId = new Map((posts ?? []).map((p) => [p.id as string, p as CandidatePost]));

  const scored: ScoredCandidate[] = [];
  for (const row of rows) {
    const post = byId.get(row.post_id);
    if (!post) continue;
    const jaccard = tokenJaccard(normalized, normalizeTitle(post.title));
    const similarity = similarityScore(normalized, post.title, post.description);
    const lexical = 0.6 * jaccard + 0.4 * similarity;
    scored.push({
      post,
      score: Math.min(1, Math.max(row.score, lexical)),
      rpcScore: row.score,
      jaccard,
      similarity,
    });
  }
  scored.sort((a, b) => b.score - a.score);
  return scored;
}

/** Rough engagement magnitude for picking a cluster representative,
 *  ordering clusters for the per-run queue cap, and sorting the review
 *  queue (signal first). Handles forum (replies/views) and Reddit
 *  (score/upvotes/comments) keys. */
export function engagementScore(item: Pick<IngestItem, "engagement">): number {
  const e = item.engagement ?? {};
  const num = (key: string): number => {
    const v = e[key];
    return typeof v === "number" && Number.isFinite(v) ? v : 0;
  };
  return (
    num("score") +
    num("upvotes") +
    num("replies") * 2 +
    num("comments") * 2 +
    num("views") / 50
  );
}

/**
 * Group a batch into same-issue clusters (union-find over pairwise token
 * Jaccard >= CLUSTER_THRESHOLD, same game only). Five threads about one
 * crash become one cluster; the pipeline processes the highest-engagement
 * representative and applies its outcome to the siblings. O(n^2) pairwise —
 * batches are capped (<=200 import, ~8 forum pages), so this is fine.
 */
export function clusterBatch(items: IngestItem[]): IngestItem[][] {
  const parent = items.map((_, i) => i);
  const find = (i: number): number => {
    let root = i;
    while (parent[root] !== root) root = parent[root];
    while (parent[i] !== root) {
      const next = parent[i];
      parent[i] = root;
      i = next;
    }
    return root;
  };
  const normalized = items.map((it) => normalizeTitle(it.title));
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      if (items[i].game !== items[j].game) continue;
      if (tokenJaccard(normalized[i], normalized[j]) >= CLUSTER_THRESHOLD) {
        const ri = find(i);
        const rj = find(j);
        if (ri !== rj) parent[rj] = ri;
      }
    }
  }
  const groups = new Map<number, IngestItem[]>();
  items.forEach((item, i) => {
    const root = find(i);
    const group = groups.get(root);
    if (group) group.push(item);
    else groups.set(root, [item]);
  });
  return [...groups.values()];
}
