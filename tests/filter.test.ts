import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { LOW_SIGNAL_REASON, classify, passesEngagementGate } from "../lib/ingest/filter.ts";
import type { IngestGateThresholds } from "../lib/env.ts";

const THRESHOLDS: IngestGateThresholds = {
  minReplies: 5,
  minViews: 1000,
  minScore: 100,
  minComments: 30,
  maxQueuedPerRun: 30,
};

describe("classify: reject rules (non-issues)", () => {
  const rejected: [string, string][] = [
    ["Price check on this amulet please", "price check"],
    ["[PC] How much is this worth?", "price check"],
    ["Showcase: my finished mirror-tier bow", "showcase"],
    ["WTS 6-link body armour, whisper me", "trading post"],
    ["Account locked after patch, support ticket ignored", "account/support issue"],
    ["Buy currency cheap, fast delivery", "rmt"],
    ["Another meme about trade bots", "meme"],
    ["How do I beat the act 2 boss?", "question title"],
    ["Where is the third trial located?", "question title"],
    ["Crash", "title too short"],
  ];
  for (const [title, reason] of rejected) {
    test(`rejects ${JSON.stringify(title)} (${reason})`, () => {
      const result = classify({ title });
      assert.equal(result.keep, false);
      assert.equal(result.reason, reason);
    });
  }

  test("'my PC crashes' is a bug report, not a price check", () => {
    const result = classify({ title: "My PC crashes every time I enter a map" });
    assert.equal(result.keep, true);
    assert.equal(result.category, "performance-technical");
  });

  test("question word without '?' is a statement, kept", () => {
    assert.equal(classify({ title: "Why mana costs feel terrible in endgame" }).keep, true);
  });
});

describe("classify: category assignment", () => {
  test("source-provided category wins over keywords", () => {
    const result = classify({ title: "Crash when opening stash", category: "bugs" });
    assert.deepEqual(result, { keep: true, category: "bugs", reason: "source-provided category" });
  });

  test("reject rules still apply to source-categorised items", () => {
    assert.equal(classify({ title: "Price check this item", category: "bugs" }).keep, false);
  });

  test("keyword classification by category", () => {
    assert.equal(classify({ title: "FPS drops to single digits in maps" }).category, "performance-technical");
    assert.equal(classify({ title: "Stash tab search filter needs regex support" }).category, "qol-ui");
    assert.equal(classify({ title: "Minion damage scaling is far too weak" }).category, "gameplay-balance");
    assert.equal(classify({ title: "Missing quest NPC, stuck in campaign" }).category, "bugs");
    assert.equal(classify({ title: "Thoughts on the new league mechanic overall" }).category, "other-feedback");
  });
});

describe("passesEngagementGate", () => {
  test("forum: replies OR views clear the gate, boundary inclusive", () => {
    assert.equal(passesEngagementGate({ source: "forum", engagement: { replies: 5 } }, THRESHOLDS).pass, true);
    assert.equal(passesEngagementGate({ source: "forum", engagement: { views: 1000 } }, THRESHOLDS).pass, true);
    assert.deepEqual(
      passesEngagementGate({ source: "forum", engagement: { replies: 4, views: 999 } }, THRESHOLDS),
      { pass: false, reason: LOW_SIGNAL_REASON },
    );
  });

  test("reddit: score OR comments clear the gate", () => {
    assert.equal(passesEngagementGate({ source: "reddit", engagement: { score: 100 } }, THRESHOLDS).pass, true);
    assert.equal(passesEngagementGate({ source: "reddit", engagement: { comments: 30 } }, THRESHOLDS).pass, true);
    assert.equal(
      passesEngagementGate({ source: "reddit", engagement: { score: 99, comments: 29 } }, THRESHOLDS).pass,
      false,
    );
  });

  test("reddit upvotes alias counts as score", () => {
    assert.equal(passesEngagementGate({ source: "reddit", engagement: { upvotes: 500 } }, THRESHOLDS).pass, true);
  });

  test("manual imports always pass (already curated)", () => {
    assert.equal(passesEngagementGate({ source: "manual", engagement: {} }, THRESHOLDS).pass, true);
  });

  test("missing engagement is low signal, not a crash", () => {
    assert.equal(passesEngagementGate({ source: "forum" }, THRESHOLDS).pass, false);
  });

  test("low_signal reason is the non-terminal marker", () => {
    assert.equal(LOW_SIGNAL_REASON, "low_signal");
  });
});
