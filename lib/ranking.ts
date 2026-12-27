import type { Post, SortMode } from "./types";

/**
 * Ranking = real votes (dominant) + community signal (small, capped).
 *
 * Vote signal (`signalStrength`), scaled so one vote ≈ 1 in every category:
 *  - Bugs: affected - 0.25 * cant_reproduce. One "I have this too" = 1.
 *  - Suggestions: Wilson lower bound * log10(10 + votes) * 5.
 *    One support / zero oppose ≈ 1.08; volume grows it logarithmically.
 *
 * Community signal (`communityContribution`): engagement on the source
 * threads a card was curated from, so a freshly seeded board still ranks
 * by how much attention each issue already has. Log-scaled and capped:
 *    raw = log10(1+views) + 2*log10(1+replies+comments) + log10(1+max(score,0))
 *    contribution = min(0.9, 0.08 * raw)
 * e.g. 79.5k views + 755 replies -> 0.85; 50k views alone -> 0.38.
 * The 0.9 cap guarantees a single real vote (≥1) always outweighs any
 * amount of source-thread engagement. Engagement is never shown as, or
 * converted into, vote counts.
 *
 * Trending applies the same ~36h half-life decay to votes + community,
 * plus a small recency floor so brand-new posts are visible at all.
 */

/** Lower bound of the Wilson score interval — ranks 9/10 above 90/200. */
export function wilsonScore(support: number, oppose: number): number {
  const n = support + oppose;
  if (n === 0) return 0;
  const z = 1.96;
  const p = support / n;
  const denom = 1 + (z * z) / n;
  const centre = p + (z * z) / (2 * n);
  const margin = z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n);
  return (centre - margin) / denom;
}

/** Real-vote signal strength, before community term and time decay. */
export function signalStrength(post: Post): number {
  if (post.category === "bugs") {
    // Affected count is the signal; can't-reproduce slightly dampens it.
    return Math.max(0, post.affectedCount - 0.25 * post.cantReproduceCount);
  }
  // Wilson quality scaled by volume so a 1/0 post doesn't outrank 900/100.
  // *5 (not *100) keeps one support ≈ 1.08, comparable to one bug vote.
  return wilsonScore(post.supportCount, post.opposeCount) * Math.log10(10 + post.supportCount + post.opposeCount) * 5;
}

/** Uncapped log-scale source-thread engagement (0 when no sources). */
export function communityRawScore(post: Post): number {
  // Store layer always populates post.community from post_sources.
  const signal = post.community;
  if (!signal) return 0;
  return (
    Math.log10(1 + Math.max(0, signal.views)) +
    2 * Math.log10(1 + Math.max(0, signal.replies + signal.comments)) +
    Math.log10(1 + Math.max(0, signal.score))
  );
}

/** Capped community term added to the vote signal. Always < 1 vote. */
export function communityContribution(post: Post): number {
  return Math.min(0.9, 0.08 * communityRawScore(post));
}

/** Votes + capped community term. Used by Top sorts; Trending decays it. */
export function combinedSignal(post: Post): number {
  return signalStrength(post) + communityContribution(post);
}

/** Trending: combined signal with exponential decay, ~36h half-life. */
export function trendingScore(post: Post, now = Date.now()): number {
  const ageHours = Math.max(0, (now - new Date(post.createdAt).getTime()) / 3_600_000);
  const decay = Math.pow(0.5, ageHours / 36);
  // Small recency floor so brand-new posts are visible at all.
  return combinedSignal(post) * decay + 2 * Math.pow(0.5, ageHours / 12);
}

/** Deterministic tie-break: stronger votes, then community, then newest. */
function tieBreak(a: Post, b: Post): number {
  return (
    signalStrength(b) - signalStrength(a) ||
    communityRawScore(b) - communityRawScore(a) ||
    +new Date(b.createdAt) - +new Date(a.createdAt)
  );
}

export function sortPosts(posts: Post[], sort: SortMode, now = Date.now()): Post[] {
  const arr = [...posts];
  switch (sort) {
    case "new":
      return arr.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    case "top-all":
      return arr.sort((a, b) => combinedSignal(b) - combinedSignal(a) || tieBreak(a, b));
    case "top-week": {
      const weekAgo = now - 7 * 24 * 3_600_000;
      return arr
        .filter((p) => +new Date(p.createdAt) >= weekAgo)
        .sort((a, b) => combinedSignal(b) - combinedSignal(a) || tieBreak(a, b));
    }
    case "trending":
    default:
      return arr.sort((a, b) => trendingScore(b, now) - trendingScore(a, now) || tieBreak(a, b));
  }
}
