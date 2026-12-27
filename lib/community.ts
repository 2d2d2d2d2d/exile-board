import type { CommunitySignal, Post, PostSource } from "./types";

/**
 * Community points: ONE number summarising how much discussion a card's
 * source threads already have, integrated into the displayed
 * support / "I have this too" total (display = board votes + points).
 *
 * Two strictly separate quantities, never merged in storage:
 *  1. Board votes — the votes table / cached counters. Only real site
 *     users. Ingestion never touches them.
 *  2. Community points — DERIVED, never stored as a counter. Computed on
 *     read as a pure function of the latest engagement snapshot in
 *     post_sources.engagement. Ingestion refreshes that snapshot by
 *     REPLACEMENT on each sync (keyed by unique source+external_id /
 *     canonical URL), so resyncing a thread that gained comments simply
 *     recomputes points from its new totals: it cannot accumulate or
 *     double-count, and if engagement drops, the points drop.
 *
 * Views do NOT count. Only discussion (forum replies + Reddit comments)
 * and Reddit upvotes (score) count, aggregated across the card's sources
 * first, then sqrt-diminished and capped:
 *   C = sum(replies + comments), S = sum(max(score, 0))
 *   points = min(300, round(3*sqrt(C) + 2*sqrt(S)))
 * e.g. 755 replies -> 82; 72 -> 25; 16 -> 12;
 *      Reddit 1.4k score + 200 comments -> ~117.
 *
 * (The ingestion engagement GATE in lib/ingest/filter.ts may still use
 * views internally to filter the review queue — that is queue hygiene,
 * not display or scoring.)
 */

export const COMMUNITY_POINTS_CAP = 300;

function engagementNumber(source: PostSource, key: string): number {
  const value = source.engagement?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Pure formula. Same snapshot in -> same points out (idempotent). */
export function computeCommunityPoints(discussion: number, redditScore: number): number {
  const c = Math.max(0, discussion);
  const s = Math.max(0, redditScore);
  return Math.min(COMMUNITY_POINTS_CAP, Math.round(3 * Math.sqrt(c) + 2 * Math.sqrt(s)));
}

/**
 * Aggregate a card's sources into community points. Null when no sources.
 * Views are ignored entirely; negative Reddit scores contribute 0.
 */
export function aggregateCommunity(sources: PostSource[] | undefined): CommunitySignal | null {
  if (!sources || sources.length === 0) return null;
  let discussion = 0;
  let redditScore = 0;
  for (const source of sources) {
    discussion +=
      Math.max(0, engagementNumber(source, "replies")) +
      Math.max(0, engagementNumber(source, "comments"));
    // "score" is the stored key; accept "upvotes" as an alias, never both.
    redditScore += Math.max(
      0,
      engagementNumber(source, "score"),
      engagementNumber(source, "upvotes"),
    );
  }
  return { threadCount: sources.length, points: computeCommunityPoints(discussion, redditScore) };
}

/**
 * Breakdown for tooltips / post detail, e.g.
 * "0 from board votes + 82 community points (from 1 source thread's
 * comments/upvotes)". Null when there are no community points to explain.
 */
export function communityBreakdownText(
  post: Pick<Post, "category" | "supportCount" | "affectedCount" | "communityPoints" | "community">,
): string | null {
  if (!post.communityPoints || post.communityPoints <= 0) return null;
  const board = post.category === "bugs" ? post.affectedCount : post.supportCount;
  const threads = post.community?.threadCount ?? 0;
  const threadText =
    threads > 0
      ? ` (from ${threads} source thread${threads === 1 ? "'s" : "s'"} comments/upvotes)`
      : "";
  return `${board.toLocaleString()} from board votes + ${post.communityPoints.toLocaleString()} community points${threadText}`;
}
