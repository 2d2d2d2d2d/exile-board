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
}

export interface SessionUser {
  id: string;
  displayName: string;
  steamId: string | null;
  poeAccountName: string | null;
  isAdmin: boolean;
  isDemo: boolean;
}

export interface SimilarPost {
  post: Post;
  score: number; // 0..1
}
