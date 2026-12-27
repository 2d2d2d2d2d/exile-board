import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  ANONYMOUS_DISPLAY_NAME,
  CURATOR_DISPLAY_NAME,
  deriveDisplayName,
  looksLikeEmailHandle,
  publicAuthorName,
} from "../lib/displayName.ts";

describe("looksLikeEmailHandle", () => {
  test("flags emails, plus-tags and dotted lowercase handles", () => {
    assert.equal(looksLikeEmailHandle("jane.doe.1997+admin"), true);
    assert.equal(looksLikeEmailHandle("someone@example.com"), true);
    assert.equal(looksLikeEmailHandle("john.doe"), true);
    assert.equal(looksLikeEmailHandle("user+tag"), true);
  });

  test("does not flag real names or game handles", () => {
    assert.equal(looksLikeEmailHandle("Jane Doe"), false);
    assert.equal(looksLikeEmailHandle("Exile Board Curator"), false);
    assert.equal(looksLikeEmailHandle("xXShadowXx"), false);
    assert.equal(looksLikeEmailHandle(""), false);
  });
});

describe("publicAuthorName masking", () => {
  test("seeded cards always show the curator, whoever imported them", () => {
    assert.equal(
      publicAuthorName("jane.doe.1997+admin", { isSeeded: true }),
      CURATOR_DISPLAY_NAME,
    );
    assert.equal(publicAuthorName("Real Name", { isSeeded: true }), CURATOR_DISPLAY_NAME);
  });

  test("email-like author with sources shows curator, without shows anonymous", () => {
    assert.equal(
      publicAuthorName("jane.doe.1997+admin", { hasSources: true }),
      CURATOR_DISPLAY_NAME,
    );
    assert.equal(publicAuthorName("jane.doe.1997+admin"), ANONYMOUS_DISPLAY_NAME);
  });

  test("normal names pass through; missing names are anonymous", () => {
    assert.equal(publicAuthorName("Jane Doe"), "Jane Doe");
    assert.equal(publicAuthorName(null), ANONYMOUS_DISPLAY_NAME);
    assert.equal(publicAuthorName("  "), ANONYMOUS_DISPLAY_NAME);
  });
});

describe("deriveDisplayName", () => {
  test("profile name wins when present and not email-like", () => {
    assert.equal(deriveDisplayName("Jane Doe", "jane.doe@example.com"), "Jane Doe");
  });

  test("falls back to first email token only, capitalised", () => {
    assert.equal(deriveDisplayName(null, "jane.doe.1997+admin@example.com"), "Jane");
    assert.equal(deriveDisplayName("john.doe", "john.doe@example.com"), "John");
    assert.equal(deriveDisplayName("", "mary-jane_watson@example.com"), "Mary");
  });

  test("never leaks the full handle", () => {
    const derived = deriveDisplayName(null, "jane.doe.1997+admin@example.com");
    assert.ok(!derived.includes("."));
    assert.ok(!derived.includes("+"));
    assert.ok(!derived.includes("1997"));
  });

  test("short/numeric local-parts get Exile + stable hash", () => {
    const a = deriveDisplayName(null, "x@example.com");
    assert.match(a, /^Exile[0-9a-z]{4}$/);
    assert.equal(a, deriveDisplayName(null, "x@example.com")); // stable
    assert.notEqual(a, deriveDisplayName(null, "y@example.com"));
    assert.match(deriveDisplayName(null, "123@example.com"), /^Exile[0-9a-z]{4}$/);
  });

  test("no name and no email -> Exile", () => {
    assert.equal(deriveDisplayName(null, null), "Exile");
  });
});
