import type { Category, VoteKind } from "./types";

/**
 * Vote-kind validation per category (split vote semantics):
 *  - Bugs: "affected" ("I have this too") and "cant_reproduce". No downvote.
 *  - Everything else: "support" / "oppose".
 * Pure helpers, split from lib/store.ts so they can be unit-tested
 * without the data layer.
 */

export const ALL_VOTE_KINDS: readonly VoteKind[] = [
  "affected",
  "cant_reproduce",
  "support",
  "oppose",
];

export function isVoteKind(v: unknown): v is VoteKind {
  return typeof v === "string" && (ALL_VOTE_KINDS as readonly string[]).includes(v);
}

export function validVoteKinds(category: Category): VoteKind[] {
  return category === "bugs" ? ["affected", "cant_reproduce"] : ["support", "oppose"];
}

/** True when `kind` may be cast on a post of `category`. Null (clearing a
 *  vote) is always allowed. */
export function isValidVoteForCategory(
  category: Category,
  kind: VoteKind | null,
): boolean {
  return kind === null || validVoteKinds(category).includes(kind);
}
