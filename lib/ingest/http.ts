import { NextResponse } from "next/server";
import { tokenMatches } from "../adminToken";
import { ingestAdminToken, isDemoMode } from "../env";
import { getSessionUser } from "../session";
import { getOrCreateCuratorUser, getUserAccess } from "../store";
import type { SessionUser } from "../types";
import { IngestError, NotConfiguredError } from "./types";

/** Shared guards/response helpers so the ingest routes stay thin. */

export type AdminGuard = { user: SessionUser } | { error: NextResponse };

/**
 * Admin-only gate for ingestion endpoints:
 * demo mode (or a demo session) -> 503 not_configured, no session -> 401,
 * signed-in non-admin / banned -> 403.
 *
 * Service auth: when INGEST_ADMIN_TOKEN is set, a request carrying a
 * matching `x-admin-token` header is authorized without a session and
 * acts as the system curator user ("Exile Board Curator") — this is how
 * the queue-review agent works the queue. Demo mode still wins: the
 * token never bypasses the 503. A wrong token falls through to the
 * normal session check (and gets its 401/403). The curator is a system
 * identity, exempt from the DB admin/ban recheck below.
 *
 * Session admins are re-checked against the DB on every request: the
 * session cookie bakes isAdmin in for 30 days, so a demotion or ban must
 * take effect immediately, not at cookie expiry.
 */
export async function adminGuard(req?: Request): Promise<AdminGuard> {
  if (isDemoMode()) {
    return { error: NextResponse.json({ error: "not_configured" }, { status: 503 }) };
  }
  const expected = ingestAdminToken();
  const provided = req?.headers.get("x-admin-token");
  if (expected && provided && tokenMatches(provided, expected)) {
    try {
      return { user: await getOrCreateCuratorUser() };
    } catch (err) {
      console.error(
        "curator auth failed:",
        err instanceof Error ? err.message : String(err),
      );
      return {
        error: NextResponse.json({ error: "Curator auth failed" }, { status: 500 }),
      };
    }
  }
  const user = await getSessionUser();
  if (!user) {
    return { error: NextResponse.json({ error: "Sign in required" }, { status: 401 }) };
  }
  if (user.isDemo) {
    // Demo sessions have no users row; seeded cards need a real author.
    return { error: NextResponse.json({ error: "not_configured" }, { status: 503 }) };
  }
  let access;
  try {
    access = await getUserAccess(user.id);
  } catch (err) {
    console.error(
      "admin access recheck failed:",
      err instanceof Error ? err.message : String(err),
    );
    return { error: NextResponse.json({ error: "Admin check failed" }, { status: 500 }) };
  }
  if (!access || access.isBanned || !access.isAdmin) {
    return { error: NextResponse.json({ error: "Admin only" }, { status: 403 }) };
  }
  return { user: { ...user, isAdmin: true } };
}

export async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = (await req.json()) as unknown;
    return typeof body === "object" && body !== null
      ? (body as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Error response for ingest routes. IngestError messages are curated
 * validation text and safe to show; anything else (PostgREST details) is
 * logged server-side and replaced with the generic fallback.
 */
export function ingestErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof NotConfiguredError) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  if (err instanceof IngestError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  console.error(`${fallback}:`, err instanceof Error ? err.message : String(err));
  return NextResponse.json({ error: fallback }, { status: 500 });
}
