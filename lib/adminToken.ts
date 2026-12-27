import { createHash, timingSafeEqual } from "crypto";

/**
 * Timing-safe admin service-token compare (hash first so lengths always
 * match and timingSafeEqual never throws on length mismatch).
 * The token value is never logged. Split from lib/ingest/http.ts so it
 * can be unit-tested without Next request/response machinery.
 */
export function tokenMatches(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}
