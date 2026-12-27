// Assertions for community signal, ranking weight, and display-name masking.
// Run: node --experimental-strip-types scripts/check-community-signal.mjs
import assert from "node:assert";
import {
  aggregateCommunity,
  communitySignalText,
  formatCount,
} from "../lib/community.ts";
import {
  deriveDisplayName,
  looksLikeEmailHandle,
  publicAuthorName,
} from "../lib/displayName.ts";
import {
  combinedSignal,
  communityContribution,
  signalStrength,
  sortPosts,
} from "../lib/ranking.ts";

/* ---- aggregate + formatting ---- */
const signal = aggregateCommunity([
  { source: "forum", url: "a", title: null, author: null, engagement: { views: 79538, replies: 755 } },
  { source: "reddit", url: "b", title: null, author: null, engagement: { score: 1400, comments: 320 } },
  { source: "forum", url: "c", title: null, author: null, engagement: {} },
]);
assert.equal(signal.threadCount, 3);
assert.equal(signal.views, 79538);
assert.equal(signal.replies, 755);
assert.equal(signal.comments, 320);
assert.equal(signal.score, 1400);
assert.equal(aggregateCommunity([]), null);
assert.equal(aggregateCommunity(undefined), null);

assert.equal(formatCount(999), "999");
assert.equal(formatCount(1000), "1k");
assert.equal(formatCount(79538), "79.5k");
assert.equal(formatCount(1_200_000), "1.2M");
assert.equal(
  communitySignalText({ threadCount: 1, views: 79538, replies: 755, comments: 0, score: 0 }),
  "👁 79.5k views · 💬 755 replies in source threads",
);
assert.equal(
  communitySignalText({ threadCount: 1, views: 0, replies: 0, comments: 320, score: 1400 }),
  "💬 320 comments · ▲ 1.4k score in source threads",
);
assert.equal(communitySignalText(null), null);
assert.equal(
  communitySignalText({ threadCount: 1, views: 0, replies: 0, comments: 0, score: 0 }),
  null,
);

/* ---- ranking: community orders zero-vote cards, one vote beats it ---- */
function post(overrides) {
  return {
    id: "x", game: "poe2", category: "gameplay-balance", title: "t", description: "d",
    status: "open", tags: [], authorName: "A", authorId: "u", patchLabel: null,
    createdAt: new Date().toISOString(), affectedCount: 0, cantReproduceCount: 0,
    supportCount: 0, opposeCount: 0, duplicateOf: null, removed: false, myVote: null,
    isSeeded: true, sources: [], community: null, ...overrides,
  };
}
const big = post({
  id: "big",
  community: { threadCount: 1, views: 79538, replies: 755, comments: 0, score: 0 },
});
const small = post({
  id: "small",
  community: { threadCount: 1, views: 900, replies: 6, comments: 0, score: 0 },
});
const none = post({ id: "none" });
assert.ok(communityContribution(big) > 0.8 && communityContribution(big) <= 0.9);
assert.ok(communityContribution(small) < communityContribution(big));
assert.equal(communityContribution(none), 0);
// Cap: even absurd engagement stays below one real vote.
const absurd = post({
  community: { threadCount: 9, views: 50_000_000, replies: 500_000, comments: 0, score: 900_000 },
});
assert.equal(communityContribution(absurd), 0.9);
const oneBugVote = post({ category: "bugs", affectedCount: 1 });
const oneSupport = post({ supportCount: 1 });
assert.equal(signalStrength(oneBugVote), 1);
assert.ok(signalStrength(oneSupport) > 1 && signalStrength(oneSupport) < 1.2);
assert.ok(combinedSignal(oneBugVote) > combinedSignal(absurd));
assert.ok(combinedSignal(oneSupport) > combinedSignal(absurd));
// 50k views alone is worth well under one vote.
const fiftyK = post({
  community: { threadCount: 1, views: 50_000, replies: 0, comments: 0, score: 0 },
});
assert.ok(communityContribution(fiftyK) < 0.4);
// Zero-vote seeded cards order by community signal, not arbitrarily.
assert.deepEqual(
  sortPosts([none, small, big], "top-all").map((p) => p.id),
  ["big", "small", "none"],
);
assert.deepEqual(
  sortPosts([none, small, big], "trending").map((p) => p.id),
  ["big", "small", "none"],
);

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
