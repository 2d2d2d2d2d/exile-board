/**
 * Validation for engagement metadata arriving via the admin import/seed
 * endpoints. Engagement is stored as jsonb and echoed back in API
 * responses, so cap its size and shape: a flat object of at most
 * MAX_ENGAGEMENT_KEYS scalar values (finite numbers, short strings,
 * booleans, null), serialized to at most MAX_ENGAGEMENT_BYTES. The forum
 * fetcher builds its own engagement internally and does not pass through
 * here.
 */

export const MAX_ENGAGEMENT_KEYS = 20;
export const MAX_ENGAGEMENT_BYTES = 2000;
export const MAX_ENGAGEMENT_STRING = 200;

export function sanitizeEngagement(
  raw: unknown,
): { engagement: Record<string, unknown> } | { error: string } {
  if (raw === undefined || raw === null) return { engagement: {} };
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { error: "engagement must be an object" };
  }
  const entries = Object.entries(raw as Record<string, unknown>);
  if (entries.length > MAX_ENGAGEMENT_KEYS) {
    return { error: `engagement must have at most ${MAX_ENGAGEMENT_KEYS} keys` };
  }
  const engagement: Record<string, unknown> = {};
  for (const [key, value] of entries) {
    if (key.length > 64) return { error: "engagement keys must be <=64 chars" };
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return { error: "engagement numbers must be finite" };
      engagement[key] = value;
    } else if (typeof value === "string") {
      if (value.length > MAX_ENGAGEMENT_STRING) {
        return { error: `engagement strings must be <=${MAX_ENGAGEMENT_STRING} chars` };
      }
      engagement[key] = value;
    } else if (typeof value === "boolean" || value === null) {
      engagement[key] = value;
    } else {
      return { error: "engagement values must be numbers, strings, booleans or null" };
    }
  }
  if (JSON.stringify(engagement).length > MAX_ENGAGEMENT_BYTES) {
    return { error: `engagement must serialize to <=${MAX_ENGAGEMENT_BYTES} bytes` };
  }
  return { engagement };
}
