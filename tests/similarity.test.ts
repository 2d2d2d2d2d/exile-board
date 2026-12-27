import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  SIMILAR_THRESHOLD,
  normaliseString,
  normaliseTokens,
  similarityScore,
  tokenOverlap,
  trigramSimilarity,
} from "../lib/similarity.ts";
import {
  AMBIGUOUS_THRESHOLD,
  AUTO_LINK_THRESHOLD,
  CLUSTER_THRESHOLD,
  clusterBatch,
  engagementScore,
  normalizeTitle,
  tokenJaccard,
} from "../lib/ingest/dedupe.ts";
import type { IngestItem } from "../lib/ingest/types.ts";

describe("title token normalisation + synonyms", () => {
  test("lowercases, strips punctuation and stopwords", () => {
    assert.deepEqual(normaliseTokens("The game crashes when I open the stash!"), [
      "game",
      "crash",
      "open",
      "stash",
    ]);
  });

  test("folds domain synonyms to canonical form", () => {
    assert.deepEqual(normaliseTokens("Game DCs when entering maps"), [
      "game",
      "disconnect",
      "entering",
      "map",
    ]);
    assert.equal(normaliseString("CTD on PS5 with gamepad"), "crash console controller");
    assert.equal(normaliseString("laggy framerate"), "lag fps");
  });

  test("apostrophes are removed, not split", () => {
    // "cant" is a stopword; the point is no "can"/"t" fragments remain.
    assert.deepEqual(normaliseTokens("can't reproduce"), ["reproduce"]);
  });
});

describe("similarityScore (user-post duplicate suggestions)", () => {
  test("identical titles score 1", () => {
    assert.equal(similarityScore("Crash when opening stash", "Crash when opening stash"), 1);
  });

  test("synonym variants of the same issue score at/near 1", () => {
    assert.equal(similarityScore("dc when entering map", "disconnect entering maps"), 1);
    assert.ok(
      similarityScore("Game crashes opening stash tab", "CTD when opening stash tabs") >=
        SIMILAR_THRESHOLD,
    );
  });

  test("unrelated titles score below the suggestion threshold", () => {
    const score = similarityScore("Crash when opening stash", "Add auction house for trading");
    assert.ok(score < SIMILAR_THRESHOLD, `expected < ${SIMILAR_THRESHOLD}, got ${score}`);
  });

  test("short title contained in a longer one still scores high", () => {
    assert.ok(
      similarityScore("stash crash", "Game crashes when opening stash tab in town") > 0.5,
    );
  });

  test("candidate body contributes at reduced weight", () => {
    const titleOnly = similarityScore("portal crash town", "Unrelated title here");
    const withBody = similarityScore(
      "portal crash town",
      "Unrelated title here",
      "portal crash town every time",
    );
    assert.ok(withBody > titleOnly);
  });

  test("tokenOverlap uses overlap coefficient (containment = 1)", () => {
    assert.equal(tokenOverlap("stash crash", "stash crash town portal"), 1);
    assert.equal(tokenOverlap("", "anything"), 0);
  });

  test("trigramSimilarity catches typos", () => {
    assert.ok(trigramSimilarity("disconnect", "disconect") > 0.5);
    assert.equal(trigramSimilarity("abc", "xyz"), 0);
  });
});

describe("ingestion dedupe thresholds", () => {
  test("bands are ordered: ambiguous < auto-link, cluster in between", () => {
    assert.equal(AUTO_LINK_THRESHOLD, 0.85);
    assert.equal(AMBIGUOUS_THRESHOLD, 0.55);
    assert.equal(CLUSTER_THRESHOLD, 0.8);
    assert.ok(AMBIGUOUS_THRESHOLD < CLUSTER_THRESHOLD);
    assert.ok(CLUSTER_THRESHOLD < AUTO_LINK_THRESHOLD);
  });

  test("normalizeTitle strips flair, bug-report ids, versions, game prefixes", () => {
    assert.equal(
      normalizeTitle("[PoE2] Bug Report #123456 Crash in maps patch 1.0.1"),
      "Crash in maps",
    );
    assert.equal(normalizeTitle("Path of Exile 2: FPS drops in endgame"), "FPS drops in endgame");
    assert.equal(normalizeTitle("[Bug] Portal crash"), "Portal crash");
  });

  test("normalizeTitle never returns empty for a non-empty title", () => {
    assert.equal(normalizeTitle("[PoE2]"), "[PoE2]");
  });

  test("tokenJaccard is strict set overlap over normalised tokens", () => {
    assert.equal(tokenJaccard("crash opening stash", "crashes opening stash"), 1);
    assert.equal(tokenJaccard("crash opening stash", "crashes opening stash tabs"), 0.75);
    assert.equal(tokenJaccard("", "crash"), 0);
  });
});

describe("within-batch clustering", () => {
  const item = (title: string, game: IngestItem["game"] = "poe2"): IngestItem => ({
    source: "forum",
    externalId: title,
    url: "https://example.com",
    title,
    game,
    engagement: {},
  });

  test("same-issue threads in one batch become one cluster", () => {
    const clusters = clusterBatch([
      item("Game crashes when opening stash tab in town"),
      item("[Bug] Game crashes when opening stash tab in town"),
      item("Add an auction house for trading"),
    ]);
    assert.deepEqual(
      clusters.map((c) => c.length).sort(),
      [1, 2],
    );
  });

  test("identical titles in different games never cluster together", () => {
    const clusters = clusterBatch([
      item("Game crashes when opening stash tab in town", "poe2"),
      item("Game crashes when opening stash tab in town", "poe1"),
    ]);
    assert.equal(clusters.length, 2);
  });

  test("empty batch -> no clusters", () => {
    assert.deepEqual(clusterBatch([]), []);
  });
});

describe("engagementScore (queue ordering only)", () => {
  test("weights replies/comments above views", () => {
    assert.equal(engagementScore({ engagement: { replies: 10, views: 5000 } }), 120);
    assert.equal(engagementScore({ engagement: { score: 100, comments: 10 } }), 120);
    assert.equal(engagementScore({ engagement: {} }), 0);
    assert.equal(engagementScore({}), 0);
  });
});
