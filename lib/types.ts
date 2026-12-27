export type Game = "poe1" | "poe2";

export type Category =
  | "bugs"
  | "qol-ui"
  | "gameplay-balance"
  | "performance-technical"
  | "other-feedback";

export type PostStatus = "open" | "fixed" | "implemented" | "duplicate" | "closed";

/**
 * Vote semantics differ by category:
 * - Bugs: "affected" ("I have this too") and "cant_reproduce". No downvote.
 * - Everything else: "support" / "oppose".
 */
export type VoteKind = "affected" | "cant_reproduce" | "support" | "oppose";

export type SortMode = "trending" | "top-week" | "top-all" | "new";

/**
 * A community thread (Reddit / official forum) this card was sourced from
 * or later linked to. Engagement is display context only — it never counts
 * as votes on this board.
 */
export interface PostSource {
  source: "reddit" | "forum" | "manual";
  url: string;
  title: string | null;
  author: string | null;
  engagement: Record<string, unknown>;
}

/**
 * Aggregate engagement across a card's source threads. Display context and
 * a small capped ranking term only — never counted as votes.
 */
export interface CommunitySignal {
  threadCount: number;
  /** Forum thread views, summed across sources. */
  views: number;
  /** Forum replies, summed across sources. */
  replies: number;
  /** Reddit comments, summed across sources. */
  comments: number;
  /** Reddit score, summed across sources. */
  score: number;
}

export interface Post {
  id: string;
  game: Game;
  category: Category;
  title: string;
  description: string;
  status: PostStatus;
  tags: string[];
  authorName: string;
  authorId: string;
  patchLabel: string | null;
  createdAt: string; // ISO
  affectedCount: number;
  cantReproduceCount: number;
  supportCount: number;
  opposeCount: number;
  duplicateOf: string | null;
  removed: boolean;
  /** Current user's vote, when signed in. */
  myVote: VoteKind | null;
  /** True for seeded demo/sample rows. Never set for real user posts. */
  isSample?: boolean;
  /** True for cards created by community ingestion (curated from source threads). */
  isSeeded?: boolean;
  /** Linked community threads, most-engaged first. Absent/empty for user posts. */
  sources?: PostSource[];
  /** Aggregate source-thread engagement. Null/absent when no sources. */
  community?: CommunitySignal | null;
}

export interface SessionUser {
  id: string;
  displayName: string;
  poeAccountName: string | null;
  isAdmin: boolean;
  isDemo: boolean;
}

export interface SimilarPost {
  post: Post;
  score: number; // 0..1
}
