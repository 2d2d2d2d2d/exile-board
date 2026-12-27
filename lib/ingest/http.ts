import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { ingestAdminToken, isDemoMode } from "../env";
import { getSessionUser } from "../session";
import { getOrCreateCuratorUser } from "../store";
import type { SessionUser } from "../types";
import { IngestError, NotConfiguredError } from "./types";

/** Shared guards/response helpers so the ingest routes stay thin. */

export type AdminGuard = { user: SessionUser } | { error: NextResponse };

/** Timing-safe token compare (hash first so lengths always match).
 *  The token value is never logged. */
function tokenMatches(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Admin-only gate for ingestion endpoints:
 * demo mode (or a demo session) -> 503 not_configured, no session -> 401,
 * signed-in non-admin -> 403.
 *
 * Service auth: when INGEST_ADMIN_TOKEN is set, a request carrying a
 * matching `x-admin-token` header is authorized without a session and
 * acts as the system curator user ("Exile Board Curator") — this is how
 * the queue-review agent works the queue. Demo mode still wins: the
 * token never bypasses the 503. A wrong token falls through to the
 * normal session check (and gets its 401/403).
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
      return {
        error: NextResponse.json(
          { error: err instanceof Error ? err.message : "Curator auth failed" },
          { status: 500 },
        ),
      };
    }
  }
  const user = await getSessionUser();
  if (!user) {
    return { error: NextResponse.json({ error: "Sign in required" }, { status: 401 }) };
  }
  if (!user.isAdmin) {
    return { error: NextResponse.json({ error: "Admin only" }, { status: 403 }) };
  }
  if (user.isDemo) {
    // Demo sessions have no users row; seeded cards need a real author.
    return { error: NextResponse.json({ error: "not_configured" }, { status: 503 }) };
  }
  return { user };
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

export function ingestErrorResponse(err: unknown, fallback: string): NextResponse {
  if (err instanceof NotConfiguredError) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  if (err instanceof IngestError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  return NextResponse.json(
    { error: err instanceof Error ? err.message : fallback },
    { status: 500 },
  );
}
