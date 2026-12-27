import { NextResponse } from "next/server";
import { PublicError } from "./errors";

/**
 * Map a thrown error to an API response without leaking internals:
 * PublicError messages are curated and safe to show; everything else
 * (PostgREST messages, stack details) is logged server-side and replaced
 * with the generic fallback.
 */
export function apiErrorResponse(
  err: unknown,
  fallback: string,
  status = 500,
): NextResponse {
  if (err instanceof PublicError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error(`${fallback}:`, err instanceof Error ? err.message : String(err));
  return NextResponse.json({ error: fallback }, { status });
}
