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
 * or later linked to. Its engagement snapshot feeds the derived community
 * points (lib/community.ts) — it is never written into board vote counts.
 */
export interface PostSource {
  source: "reddit" | "forum" | "manual";
  url: string;
  title: string | null;
  author: string | null;
  engagement: Record<string, unknown>;
}

/**
 * Derived community points for a card (lib/community.ts): a pure function
 * of the latest source-thread engagement snapshot (comments/replies +
 * Reddit score; views never count). Never stored as a counter and never
 * merged into board votes in storage — only added at display/ranking time.
 */
export interface CommunitySignal {
  threadCount: number;
  points: number;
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
  /** Board votes only (real site users). Ingestion never touches these. */
  affectedCount: number;
  cantReproduceCount: number;
  supportCount: number;
  opposeCount: number;
  /** Derived community points (0 when no sources). See lib/community.ts. */
  communityPoints: number;
  /** Display totals: board count + communityPoints. Oppose/cant-reproduce
   *  have no community equivalent and stay board-only. */
  displayAffectedCount: number;
  displaySupportCount: number;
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
  /** Derived community points + source-thread count. Null when no sources. */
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
