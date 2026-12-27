import type { Post, SortMode } from "./types";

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

/** Raw signal strength of a post, before time decay. */
export function signalStrength(post: Post): number {
  if (post.category === "bugs") {
    // Affected count is the signal; can't-reproduce slightly dampens it.
    return Math.max(0, post.affectedCount - 0.25 * post.cantReproduceCount);
  }
  // Wilson quality scaled by volume so a 1/0 post doesn't outrank 900/100.
  return wilsonScore(post.supportCount, post.opposeCount) * Math.log10(10 + post.supportCount + post.opposeCount) * 100;
}

/** Trending: signal with exponential decay, ~36h half-life. */
export function trendingScore(post: Post, now = Date.now()): number {
  const ageHours = Math.max(0, (now - new Date(post.createdAt).getTime()) / 3_600_000);
  const decay = Math.pow(0.5, ageHours / 36);
  // Small recency floor so brand-new posts are visible at all.
  return signalStrength(post) * decay + 2 * Math.pow(0.5, ageHours / 12);
}

export function sortPosts(posts: Post[], sort: SortMode, now = Date.now()): Post[] {
  const arr = [...posts];
  switch (sort) {
    case "new":
      return arr.sort((a, b) => +new Date(b.createdAt) - +new Date(a.createdAt));
    case "top-all":
      return arr.sort((a, b) => signalStrength(b) - signalStrength(a));
    case "top-week": {
      const weekAgo = now - 7 * 24 * 3_600_000;
      return arr
        .filter((p) => +new Date(p.createdAt) >= weekAgo)
        .sort((a, b) => signalStrength(b) - signalStrength(a));
    }
    case "trending":
    default:
      return arr.sort((a, b) => trendingScore(b, now) - trendingScore(a, now));
  }
}
