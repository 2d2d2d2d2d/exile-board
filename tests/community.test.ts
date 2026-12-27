import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  COMMUNITY_POINTS_CAP,
  aggregateCommunity,
  communityBreakdownText,
  computeCommunityPoints,
} from "../lib/community.ts";
import type { PostSource } from "../lib/types.ts";

const src = (engagement: Record<string, unknown>): PostSource => ({
  source: "forum",
  url: "https://example.com/thread/1",
  title: null,
  author: null,
  engagement,
});

describe("community points formula", () => {
  test("known values: sqrt of discussion, weighted Reddit score", () => {
    assert.equal(computeCommunityPoints(755, 0), 82);
    assert.equal(computeCommunityPoints(72, 0), 25);
    assert.equal(computeCommunityPoints(16, 0), 12);
    assert.equal(computeCommunityPoints(200, 1400), 117);
    assert.equal(computeCommunityPoints(0, 0), 0);
  });

  test("capped at COMMUNITY_POINTS_CAP", () => {
    assert.equal(computeCommunityPoints(10_000_000, 10_000_000), COMMUNITY_POINTS_CAP);
    assert.equal(COMMUNITY_POINTS_CAP, 300);
  });

  test("diminishing returns: 4x discussion is ~2x points, not 4x", () => {
    const base = computeCommunityPoints(100, 0);
    const quad = computeCommunityPoints(400, 0);
    assert.ok(quad < base * 2.2, `${quad} should be well under 4x ${base}`);
    assert.ok(quad > base);
  });

  test("negative inputs clamp to zero", () => {
    assert.equal(computeCommunityPoints(-50, -10), 0);
  });

  test("idempotent recompute: same snapshot in, same points out", () => {
    // Resync replaces the engagement snapshot; points are a pure function
    // of it, so re-deriving can never accumulate/double-count.
    const snapshot = [src({ replies: 755, views: 79_537 })];
    assert.equal(aggregateCommunity(snapshot)?.points, 82);
    assert.equal(aggregateCommunity(snapshot)?.points, 82);
    // Thread gains comments -> recompute from new total (90), not 82 + delta.
    assert.equal(aggregateCommunity([src({ replies: 900 })])?.points, 90);
    // Engagement drops -> points drop with it.
    assert.equal(aggregateCommunity([src({ replies: 100 })])?.points, 30);
  });
});

describe("aggregateCommunity", () => {
  test("views never count, however many", () => {
    assert.deepEqual(aggregateCommunity([src({ views: 50_000_000 })]), {
      threadCount: 1,
      points: 0,
    });
  });

  test("aggregates across sources first, then sqrt", () => {
    // 400 + 355 replies across two threads == one 755-reply thread.
    const agg = aggregateCommunity([src({ replies: 400, views: 99_999 }), src({ replies: 355 })]);
    assert.equal(agg?.points, 82);
    assert.equal(agg?.threadCount, 2);
  });

  test("replies and comments both count as discussion", () => {
    assert.equal(
      aggregateCommunity([src({ replies: 50 }), src({ comments: 50 })])?.points,
      computeCommunityPoints(100, 0),
    );
  });

  test("score and upvotes alias are never double-counted", () => {
    const both = aggregateCommunity([src({ score: 100, upvotes: 100 })]);
    assert.equal(both?.points, computeCommunityPoints(0, 100));
  });

  test("negative Reddit score contributes zero", () => {
    assert.equal(aggregateCommunity([src({ score: -500, comments: 0 })])?.points, 0);
  });

  test("non-numeric engagement values are ignored", () => {
    assert.equal(
      aggregateCommunity([src({ replies: "755", comments: Number.NaN, score: null })])?.points,
      0,
    );
  });

  test("no sources -> null", () => {
    assert.equal(aggregateCommunity(undefined), null);
    assert.equal(aggregateCommunity([]), null);
  });
});

describe("communityBreakdownText", () => {
  test("explains board vs community split for suggestions", () => {
    const text = communityBreakdownText({
      category: "qol-ui",
      supportCount: 3,
      affectedCount: 0,
      communityPoints: 82,
      community: { threadCount: 1, points: 82 },
    });
    assert.equal(
      text,
      "3 from board votes + 82 community points (from 1 source thread's comments/upvotes)",
    );
  });

  test("uses affected count for bugs and pluralises threads", () => {
    const text = communityBreakdownText({
      category: "bugs",
      supportCount: 99,
      affectedCount: 5,
      communityPoints: 12,
      community: { threadCount: 3, points: 12 },
    });
    assert.match(text ?? "", /^5 from board votes \+ 12 community points \(from 3 source threads'/);
  });

  test("null when there are no community points to explain", () => {
    assert.equal(
      communityBreakdownText({
        category: "bugs",
        supportCount: 0,
        affectedCount: 0,
        communityPoints: 0,
        community: null,
      }),
      null,
    );
  });
});
