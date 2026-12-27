// Assertions for canonical-URL normalization (dedupe level 1).
// Run: node --experimental-strip-types scripts/check-canonical.mjs
import assert from "node:assert";
import { canonicalizeUrl } from "../lib/ingest/canonical.ts";

const cases = [
  // Forum thread: page suffix, query, fragment, trailing slash, host case.
  [
    "https://www.PathOfExile.com/forum/view-thread/12345/page/3",
    "https://www.pathofexile.com/forum/view-thread/12345",
  ],
  [
    "https://www.pathofexile.com/forum/view-thread/12345/",
    "https://www.pathofexile.com/forum/view-thread/12345",
  ],
  [
    "https://www.pathofexile.com/forum/view-thread/12345?utm_source=x#reply-9",
    "https://www.pathofexile.com/forum/view-thread/12345",
  ],
  [
    "https://www.pathofexile.com/forum/view-thread/12345/page/12/?foo=bar",
    "https://www.pathofexile.com/forum/view-thread/12345",
  ],
  // Reddit post with slug/query.
  [
    "https://www.reddit.com/r/pathofexile/comments/abc123/some_title/?sort=new",
    "https://www.reddit.com/r/pathofexile/comments/abc123/some_title",
  ],
  // Path case preserved; different threads stay different.
  [
    "https://www.pathofexile.com/forum/view-thread/AbC",
    "https://www.pathofexile.com/forum/view-thread/AbC",
  ],
  // Unparseable input falls back to trimmed lowercase, no crash.
  ["  NOT A URL/  ", "not a url"],
];

for (const [input, expected] of cases) {
  assert.strictEqual(canonicalizeUrl(input), expected, `canonicalizeUrl(${input})`);
}
assert.notStrictEqual(
  canonicalizeUrl("https://www.pathofexile.com/forum/view-thread/1"),
  canonicalizeUrl("https://www.pathofexile.com/forum/view-thread/2"),
);
console.log(`canonical URL checks passed (${cases.length + 1})`);
