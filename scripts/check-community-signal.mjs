// Assertions for community points, combined ranking, display-name masking.
// Run: node --experimental-strip-types scripts/check-community-signal.mjs
import assert from "node:assert";
import {
  aggregateCommunity,
  communityBreakdownText,
  computeCommunityPoints,
} from "../lib/community.ts";
import {
  deriveDisplayName,
  looksLikeEmailHandle,
  publicAuthorName,
} from "../lib/displayName.ts";
import { boardSignal, combinedSignal, sortPosts } from "../lib/ranking.ts";

/* ---- formula: comments/upvotes only, views never count ---- */
assert.equal(computeCommunityPoints(755, 0), 82);
assert.equal(computeCommunityPoints(72, 0), 25);
assert.equal(computeCommunityPoints(16, 0), 12);
assert.equal(computeCommunityPoints(200, 1400), 117);
assert.equal(computeCommunityPoints(0, 0), 0);
assert.equal(computeCommunityPoints(10_000_000, 10_000_000), 300); // cap

const src = (engagement) => ({ source: "forum", url: "x", title: null, author: null, engagement });
// Views alone earn nothing, however many.
assert.deepEqual(aggregateCommunity([src({ views: 50_000_000 })]), { threadCount: 1, points: 0 });
// Aggregate across sources first, then sqrt: 400+355 replies == 755.
assert.equal(
  aggregateCommunity([src({ replies: 400, views: 99999 }), src({ replies: 355 })]).points,
  82,
);
// Reddit score + comments; negative score contributes 0.
assert.equal(
  aggregateCommunity([{ ...src({ score: 1400, comments: 200 }), source: "reddit" }]).points,
  117,
);
assert.equal(aggregateCommunity([src({ score: -500, comments: 16 })]).points, 12);
assert.equal(aggregateCommunity([]), null);
assert.equal(aggregateCommunity(undefined), null);

/* ---- idempotence: derived from latest snapshot, never accumulated ---- */
const snapshot = [src({ replies: 755, views: 79538 })];
assert.equal(aggregateCommunity(snapshot).points, aggregateCommunity(snapshot).points);
// Resync with more replies RECOMPUTES from new total (900 -> 90), it does
// not add the new points on top of the old (82 + 90 would be double-count).
assert.equal(aggregateCommunity([src({ replies: 900 })]).points, 90);
// Engagement dropping drops the points.
assert.equal(aggregateCommunity([src({ replies: 100 })]).points, 30);

/* ---- combined display + ranking ---- */
function post(overrides) {
  const base = {
    id: "x", game: "poe1", category: "gameplay-balance", title: "t", description: "d",
    status: "open", tags: [], authorName: "A", authorId: "u", patchLabel: null,
    createdAt: new Date().toISOString(), affectedCount: 0, cantReproduceCount: 0,
    supportCount: 0, opposeCount: 0, communityPoints: 0,
    duplicateOf: null, removed: false, myVote: null,
    isSeeded: true, sources: [], community: null, ...overrides,
  };
  base.displayAffectedCount = base.affectedCount + base.communityPoints;
  base.displaySupportCount = base.supportCount + base.communityPoints;
  return base;
}
const league = post({
  id: "league", communityPoints: 82, community: { threadCount: 1, points: 82 },
});
assert.equal(league.displaySupportCount, 82); // board 0 + 82 points
assert.equal(boardSignal(league), 0); // board votes untouched
assert.equal(combinedSignal(league), 82);
assert.equal(
  communityBreakdownText(league),
  "0 from board votes + 82 community points (from 1 source thread's comments/upvotes)",
);
assert.equal(communityBreakdownText(post({})), null);
// Suggestions net of oppose; bugs dampened by can't-reproduce.
assert.equal(combinedSignal(post({ supportCount: 10, opposeCount: 3, communityPoints: 82 })), 89);
assert.equal(
  combinedSignal(post({ category: "bugs", affectedCount: 10, cantReproduceCount: 4, communityPoints: 12 })),
  21,
);
// Zero-board-vote cards order by community points, not arbitrarily.
const small = post({ id: "small", communityPoints: 25, community: { threadCount: 2, points: 25 } });
const none = post({ id: "none" });
assert.deepEqual(sortPosts([none, small, league], "top-all").map((p) => p.id),
  ["league", "small", "none"]);
assert.deepEqual(sortPosts([none, small, league], "trending").map((p) => p.id),
  ["league", "small", "none"]);
// A card with real board votes outranks points alone once it passes them.
const voted = post({ id: "voted", supportCount: 100 });
assert.deepEqual(sortPosts([league, voted], "top-all").map((p) => p.id), ["voted", "league"]);

/* ---- display-name masking + derivation ---- */
assert.equal(looksLikeEmailHandle("keaton.ding.1997+exileadmin"), true);
assert.equal(looksLikeEmailHandle("someone@example.com"), true);
assert.equal(looksLikeEmailHandle("john.doe"), true);
assert.equal(looksLikeEmailHandle("Keaton Ding"), false);
assert.equal(looksLikeEmailHandle("SampleExileOne"), false);
assert.equal(looksLikeEmailHandle("Exile Board Curator"), false);

assert.equal(
  publicAuthorName("keaton.ding.1997+exileadmin", { isSeeded: true, hasSources: true }),
  "Exile Board Curator",
);
assert.equal(publicAuthorName("keaton.ding.1997+exileadmin", {}), "Anonymous Exile");
assert.equal(publicAuthorName("keaton.ding.1997+exileadmin", { hasSources: true }), "Exile Board Curator");
assert.equal(publicAuthorName("Real Name", { isSeeded: true }), "Exile Board Curator");
assert.equal(publicAuthorName("Real Name", {}), "Real Name");
assert.equal(publicAuthorName(null, {}), "Anonymous Exile");

assert.equal(deriveDisplayName("Keaton Ding", "keaton.ding.1997@gmail.com"), "Keaton Ding");
assert.equal(deriveDisplayName("", "keaton.ding.1997+exileadmin@gmail.com"), "Keaton");
assert.equal(deriveDisplayName("keaton.ding.1997+exileadmin", "keaton.ding.1997@gmail.com"), "Keaton");
assert.match(deriveDisplayName("", "x9@example.com"), /^Exile[0-9a-z]{4}$/);
assert.equal(deriveDisplayName(null, null), "Exile");

console.log("community-signal checks passed");
