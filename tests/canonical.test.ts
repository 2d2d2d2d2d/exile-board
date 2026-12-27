import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { canonicalizeUrl } from "../lib/ingest/canonical.ts";

describe("canonicalizeUrl (dedupe level 1)", () => {
  test("strips forum pagination suffix", () => {
    assert.equal(
      canonicalizeUrl("https://www.pathofexile.com/forum/view-thread/12345/page/3"),
      "https://www.pathofexile.com/forum/view-thread/12345",
    );
    assert.equal(
      canonicalizeUrl("https://www.pathofexile.com/forum/view-thread/12345/page/12/"),
      "https://www.pathofexile.com/forum/view-thread/12345",
    );
  });

  test("strips query string and fragment", () => {
    assert.equal(
      canonicalizeUrl("https://www.pathofexile.com/forum/view-thread/12345?utm_source=x#reply-9"),
      "https://www.pathofexile.com/forum/view-thread/12345",
    );
    assert.equal(
      canonicalizeUrl("https://www.reddit.com/r/pathofexile/comments/abc123/some_title/?sort=new"),
      "https://www.reddit.com/r/pathofexile/comments/abc123/some_title",
    );
  });

  test("lowercases scheme and host, strips trailing slash", () => {
    assert.equal(
      canonicalizeUrl("HTTPS://WWW.PathOfExile.COM/forum/view-thread/12345/"),
      "https://www.pathofexile.com/forum/view-thread/12345",
    );
  });

  test("preserves path case (slugs can be case-sensitive)", () => {
    assert.equal(
      canonicalizeUrl("https://www.reddit.com/r/PathOfExile2/comments/AbC123/Title_Here"),
      "https://www.reddit.com/r/PathOfExile2/comments/AbC123/Title_Here",
    );
  });

  test("URL variants of the same thread collapse to one canonical form", () => {
    const variants = [
      "https://www.pathofexile.com/forum/view-thread/999",
      "https://www.pathofexile.com/forum/view-thread/999/",
      "https://www.pathofexile.com/forum/view-thread/999/page/2",
      "https://WWW.PATHOFEXILE.COM/forum/view-thread/999?x=1#y",
    ];
    assert.equal(new Set(variants.map(canonicalizeUrl)).size, 1);
  });

  test("different threads stay different", () => {
    assert.notEqual(
      canonicalizeUrl("https://www.pathofexile.com/forum/view-thread/111"),
      canonicalizeUrl("https://www.pathofexile.com/forum/view-thread/222"),
    );
  });

  test("keeps non-default port", () => {
    assert.equal(
      canonicalizeUrl("http://localhost:3000/post/abc/"),
      "http://localhost:3000/post/abc",
    );
  });

  test("unparseable input falls back to trimmed lowercase", () => {
    assert.equal(canonicalizeUrl("  Not A URL/  "), "not a url");
    assert.equal(canonicalizeUrl(""), "");
  });
});
