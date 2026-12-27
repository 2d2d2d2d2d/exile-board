import type { Post, SortMode } from "./types";

/**
 * Ranking is by the combined total shown on the card:
 *   combined = board votes + community points (lib/community.ts)
 *  - Bugs: (affected + points) - 0.25 * cant_reproduce.
 *  - Suggestions/feedback: (support + points) - oppose (net).
 * Oppose / can't-reproduce are board-only; there is no community
 * equivalent. Views never count anywhere in ranking.
 *
 * Board votes and community points stay separate in storage — points are
 * derived on read from the latest source-engagement snapshot — and are
 * only added here and in the displayed total.
 *
 * Trending applies ~36h half-life decay to the combined total, plus a
 * small recency floor so brand-new posts are visible at all.
 */

/** Board-vote signal only (no community points). */
export function boardSignal(post: Post): number {
  if (post.category === "bugs") {
    return Math.max(0, post.affectedCount - 0.25 * post.cantReproduceCount);
  }
  return post.supportCount - post.opposeCount;
}

/** Combined total the card displays and ranks by. */
export function combinedSignal(post: Post): number {
  if (post.category === "bugs") {
    return Math.max(
      0,
      post.displayAffectedCount - 0.25 * post.cantReproduceCount,
    );
  }
  return post.displaySupportCount - post.opposeCount;
}

/** Trending: combined total with exponential decay, ~36h half-life. */
export function trendingScore(post: Post, now = Date.now()): number {
  const ageHours = Math.max(0, (now - new Date(post.createdAt).getTime()) / 3_600_000);
  const decay = Math.pow(0.5, ageHours / 36);
  // Small recency floor so brand-new posts are visible at all.
  return combinedSignal(post) * decay + 2 * Math.pow(0.5, ageHours / 12);
}

/** Deterministic tie-break: combined, then board votes, points, newest. */
function tieBreak(a: Post, b: Post): number {
  return (
    combinedSignal(b) - combinedSignal(a) ||
    boardSignal(b) - boardSignal(a) ||
    b.communityPoints - a.communityPoints ||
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
