import type { CommunitySignal, PostSource } from "./types";

/**
 * Community signal: aggregate engagement across a card's source threads
 * (forum views/replies, Reddit score/comments). Shown on cards as a
 * preview of how much attention an issue already has, and fed into
 * ranking as a small, capped term (lib/ranking.ts). It is NOT votes:
 * vote counts stay pure and one real vote outweighs any amount of it.
 */

function engagementNumber(source: PostSource, key: string): number {
  const value = source.engagement?.[key];
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/** Sum engagement across source threads. Null when there are no sources. */
export function aggregateCommunity(sources: PostSource[] | undefined): CommunitySignal | null {
  if (!sources || sources.length === 0) return null;
  const signal: CommunitySignal = {
    threadCount: sources.length,
    views: 0,
    replies: 0,
    comments: 0,
    score: 0,
  };
  for (const source of sources) {
    signal.views += Math.max(0, engagementNumber(source, "views"));
    signal.replies += Math.max(0, engagementNumber(source, "replies"));
    signal.comments += Math.max(0, engagementNumber(source, "comments"));
    signal.score += engagementNumber(source, "score");
  }
  return signal;
}

export function hasCommunitySignal(signal: CommunitySignal | null | undefined): boolean {
  return Boolean(
    signal && (signal.views > 0 || signal.replies > 0 || signal.comments > 0 || signal.score > 0),
  );
}

/** 999 -> "999", 79538 -> "79.5k", 1_200_000 -> "1.2M". */
export function formatCount(value: number): string {
  const abs = Math.abs(value);
  if (abs < 1000) return String(Math.round(value));
  const units: [number, string][] = [
    [1e9, "B"],
    [1e6, "M"],
    [1e3, "k"],
  ];
  for (const [divisor, suffix] of units) {
    if (abs >= divisor) {
      const scaled = value / divisor;
      const text = scaled >= 100 ? String(Math.round(scaled)) : scaled.toFixed(1).replace(/\.0$/, "");
      return `${text}${suffix}`;
    }
  }
  return String(Math.round(value));
}

/**
 * Compact label, e.g. "👁 79.5k views · 💬 755 replies in source threads".
 * Null when there is no engagement to show. Forum replies and Reddit
 * comments are both discussion volume, shown together as replies when a
 * card has forum sources, else as comments.
 */
export function communitySignalText(signal: CommunitySignal | null | undefined): string | null {
  if (!hasCommunitySignal(signal)) return null;
  const s = signal!;
  const parts: string[] = [];
  if (s.views > 0) parts.push(`👁 ${formatCount(s.views)} views`);
  const discussion = s.replies + s.comments;
  if (discussion > 0) {
    parts.push(`💬 ${formatCount(discussion)} ${s.replies > 0 ? "replies" : "comments"}`);
  }
  if (s.score > 0) parts.push(`▲ ${formatCount(s.score)} score`);
  return `${parts.join(" · ")} in source threads`;
}

export const COMMUNITY_SIGNAL_TOOLTIP =
  "Engagement on the community threads this card was sourced from — shown for context, not board votes.";
