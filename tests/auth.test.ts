import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { describe, test } from "node:test";
import { tokenMatches } from "../lib/adminToken.ts";
import { decodeSession, encodeSession } from "../lib/sessionCodec.ts";
import type { SessionUser } from "../lib/types.ts";
import { isValidVoteForCategory, isVoteKind, validVoteKinds } from "../lib/votes.ts";

// Pin a known secret so forged-token tests are deterministic.
process.env.SESSION_SECRET = "test-secret-for-unit-tests";

const USER: SessionUser = {
  id: "user-123",
  displayName: "Keaton",
  poeAccountName: "Keaton#1234",
  isAdmin: true,
  isDemo: false,
};

describe("session codec", () => {
  test("round-trips a user", () => {
    assert.deepEqual(decodeSession(encodeSession(USER)), USER);
  });

  test("rejects tampered payload (privilege escalation attempt)", () => {
    const token = encodeSession({ ...USER, isAdmin: false });
    const [body, signature] = token.split(".");
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    payload.admin = true;
    const forgedBody = Buffer.from(JSON.stringify(payload)).toString("base64url");
    assert.equal(decodeSession(`${forgedBody}.${signature}`), null);
  });

  test("rejects tampered signature", () => {
    const token = encodeSession(USER);
    const [body, signature] = token.split(".");
    const flipped = (signature[0] === "A" ? "B" : "A") + signature.slice(1);
    assert.equal(decodeSession(`${body}.${flipped}`), null);
  });

  test("rejects token signed with a different secret", () => {
    const body = Buffer.from(
      JSON.stringify({
        uid: "attacker",
        name: "Attacker",
        poe: null,
        admin: true,
        demo: false,
        exp: Math.floor(Date.now() / 1000) + 3600,
      }),
    ).toString("base64url");
    const badSig = createHmac("sha256", "wrong-secret").update(body).digest("base64url");
    assert.equal(decodeSession(`${body}.${badSig}`), null);
  });

  test("rejects expired tokens even with a valid signature", () => {
    const body = Buffer.from(
      JSON.stringify({
        uid: USER.id,
        name: USER.displayName,
        poe: null,
        admin: false,
        demo: false,
        exp: Math.floor(Date.now() / 1000) - 60,
      }),
    ).toString("base64url");
    const sig = createHmac("sha256", "test-secret-for-unit-tests")
      .update(body)
      .digest("base64url");
    assert.equal(decodeSession(`${body}.${sig}`), null);
  });

  test("rejects malformed input", () => {
    assert.equal(decodeSession(undefined), null);
    assert.equal(decodeSession(null), null);
    assert.equal(decodeSession(""), null);
    assert.equal(decodeSession("no-dot-here"), null);
    assert.equal(decodeSession(".onlysignature"), null);
    assert.equal(decodeSession("onlybody."), null);
  });
});

describe("admin token compare", () => {
  test("exact match passes, anything else fails", () => {
    assert.equal(tokenMatches("s3cret-token", "s3cret-token"), true);
    assert.equal(tokenMatches("s3cret-tokem", "s3cret-token"), false);
    assert.equal(tokenMatches("", "s3cret-token"), false);
    assert.equal(tokenMatches("s3cret-token", ""), false);
  });

  test("different lengths fail without throwing", () => {
    assert.equal(tokenMatches("short", "a-much-longer-expected-token"), false);
    assert.equal(tokenMatches("a-much-longer-provided-token", "short"), false);
  });
});

describe("vote kind validation per category", () => {
  test("bugs accept affected/cant_reproduce only (no downvote)", () => {
    assert.deepEqual(validVoteKinds("bugs"), ["affected", "cant_reproduce"]);
    assert.equal(isValidVoteForCategory("bugs", "affected"), true);
    assert.equal(isValidVoteForCategory("bugs", "cant_reproduce"), true);
    assert.equal(isValidVoteForCategory("bugs", "support"), false);
    assert.equal(isValidVoteForCategory("bugs", "oppose"), false);
  });

  test("non-bugs accept support/oppose only", () => {
    for (const category of ["qol-ui", "gameplay-balance", "performance-technical", "other-feedback"] as const) {
      assert.deepEqual(validVoteKinds(category), ["support", "oppose"]);
      assert.equal(isValidVoteForCategory(category, "support"), true);
      assert.equal(isValidVoteForCategory(category, "oppose"), true);
      assert.equal(isValidVoteForCategory(category, "affected"), false);
      assert.equal(isValidVoteForCategory(category, "cant_reproduce"), false);
    }
  });

  test("clearing a vote (null) is always allowed", () => {
    assert.equal(isValidVoteForCategory("bugs", null), true);
    assert.equal(isValidVoteForCategory("qol-ui", null), true);
  });

  test("isVoteKind rejects unknown kinds and non-strings", () => {
    assert.equal(isVoteKind("support"), true);
    assert.equal(isVoteKind("upvote"), false);
    assert.equal(isVoteKind(""), false);
    assert.equal(isVoteKind(null), false);
    assert.equal(isVoteKind(42), false);
  });
});
