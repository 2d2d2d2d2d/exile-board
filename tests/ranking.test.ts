import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { boardSignal, combinedSignal, sortPosts, trendingScore } from "../lib/ranking.ts";
import type { Post } from "../lib/types.ts";

const NOW = Date.parse("2026-12-27T12:00:00Z");
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

let seq = 0;
function post(overrides: Partial<Post> = {}): Post {
  seq += 1;
  const support = overrides.supportCount ?? 0;
  const affected = overrides.affectedCount ?? 0;
  const points = overrides.communityPoints ?? 0;
  return {
    id: `post-${seq}`,
    game: "poe2",
    category: "qol-ui",
    title: `Post ${seq}`,
    description: "",
    status: "open",
    tags: [],
    authorName: "Tester",
    authorId: "user-1",
    patchLabel: null,
    createdAt: hoursAgo(1),
    affectedCount: affected,
    cantReproduceCount: 0,
    supportCount: support,
    opposeCount: 0,
    communityPoints: points,
    displayAffectedCount: affected + points,
    displaySupportCount: support + points,
    duplicateOf: null,
    removed: false,
    myVote: null,
    ...overrides,
  };
}

describe("combined signal (board votes + community points)", () => {
  test("suggestions rank by display support minus oppose", () => {
    const p = post({ supportCount: 10, opposeCount: 3, communityPoints: 82 });
    assert.equal(combinedSignal(p), 89);
    assert.equal(boardSignal(p), 7);
  });

  test("bugs rank by display affected minus quarter cant-reproduce", () => {
    const p = post({
      category: "bugs",
      affectedCount: 20,
      cantReproduceCount: 8,
      communityPoints: 12,
    });
    assert.equal(combinedSignal(p), 30);
    assert.equal(boardSignal(p), 18);
  });

  test("bug signal floors at zero", () => {
    const p = post({ category: "bugs", affectedCount: 0, cantReproduceCount: 100 });
    assert.equal(combinedSignal(p), 0);
    assert.equal(boardSignal(p), 0);
  });

  test("seeded zero-vote cards rank by community points alone", () => {
    const big = post({ communityPoints: 147 });
    const small = post({ communityPoints: 12 });
    const sorted = sortPosts([small, big], "top-all", NOW);
    assert.deepEqual(
      sorted.map((p) => p.id),
      [big.id, small.id],
    );
  });
});

describe("sortPosts", () => {
  test("top-all orders by combined total, oppose counts against", () => {
    const a = post({ supportCount: 50, opposeCount: 40 }); // net 10
    const b = post({ supportCount: 20 }); // net 20
    assert.deepEqual(
      sortPosts([a, b], "top-all", NOW).map((p) => p.id),
      [b.id, a.id],
    );
  });

  test("tie-break: equal combined -> more board votes first", () => {
    const boardHeavy = post({ supportCount: 10, communityPoints: 0 });
    const communityHeavy = post({ supportCount: 0, communityPoints: 10 });
    assert.deepEqual(
      sortPosts([communityHeavy, boardHeavy], "top-all", NOW).map((p) => p.id),
      [boardHeavy.id, communityHeavy.id],
    );
  });

  test("tie-break: fully equal -> newest first", () => {
    const older = post({ supportCount: 5, createdAt: hoursAgo(10) });
    const newer = post({ supportCount: 5, createdAt: hoursAgo(1) });
    assert.deepEqual(
      sortPosts([older, newer], "top-all", NOW).map((p) => p.id),
      [newer.id, older.id],
    );
  });

  test("new sorts purely by recency regardless of votes", () => {
    const oldPopular = post({ supportCount: 999, createdAt: hoursAgo(100) });
    const fresh = post({ supportCount: 0, createdAt: hoursAgo(0.1) });
    assert.deepEqual(
      sortPosts([oldPopular, fresh], "new", NOW).map((p) => p.id),
      [fresh.id, oldPopular.id],
    );
  });

  test("top-week excludes posts older than 7 days", () => {
    const stale = post({ supportCount: 999, createdAt: hoursAgo(24 * 8) });
    const fresh = post({ supportCount: 1, createdAt: hoursAgo(24 * 6) });
    assert.deepEqual(
      sortPosts([stale, fresh], "top-week", NOW).map((p) => p.id),
      [fresh.id],
    );
  });

  test("does not mutate the input array", () => {
    const a = post({ supportCount: 1 });
    const b = post({ supportCount: 2 });
    const input = [a, b];
    sortPosts(input, "top-all", NOW);
    assert.deepEqual(input, [a, b]);
  });
});

describe("trendingScore decay", () => {
  test("~36h half-life on the combined total", () => {
    const fresh = post({ supportCount: 100, createdAt: hoursAgo(0) });
    const day36 = post({ supportCount: 100, createdAt: hoursAgo(36) });
    // 100*0.5 + small recency floor (2 * 0.5^3 = 0.25)
    assert.ok(Math.abs(trendingScore(day36, NOW) - 50.25) < 0.01);
    assert.ok(trendingScore(fresh, NOW) > trendingScore(day36, NOW));
  });

  test("a fresh small post can out-trend a stale big one", () => {
    const staleBig = post({ communityPoints: 147, createdAt: hoursAgo(24 * 14) });
    const freshSmall = post({ supportCount: 5, createdAt: hoursAgo(0.5) });
    assert.deepEqual(
      sortPosts([staleBig, freshSmall], "trending", NOW).map((p) => p.id),
      [freshSmall.id, staleBig.id],
    );
  });

  test("brand-new zero-vote post still scores above zero (recency floor)", () => {
    const p = post({ createdAt: hoursAgo(0) });
    assert.ok(trendingScore(p, NOW) > 0);
  });
});
