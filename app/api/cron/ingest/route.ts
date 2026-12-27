import { createHash, timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { cronSecret, isDemoMode } from "@/lib/env";
import { fetchForumItems } from "@/lib/ingest/forum";
import { ingestErrorResponse } from "@/lib/ingest/http";
import { runIngestion } from "@/lib/ingest/pipeline";
import { originGuard } from "@/lib/requestGuard";
import { getSessionUser } from "@/lib/session";
import { getUserAccess } from "@/lib/store";

export const dynamic = "force-dynamic";
// Forum fetch is a handful of spaced requests; allow headroom on plans
// that support it (Hobby caps lower, which is still plenty).
export const maxDuration = 300;

/** Timing-safe bearer comparison (hash first so lengths never leak/throw). */
function bearerMatches(req: Request, secret: string): boolean {
  const header = req.headers.get("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (!token) return false;
  const a = createHash("sha256").update(token).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b);
}

/**
 * Daily ingestion cron (vercel.json: 14:00 UTC). Auth: Bearer CRON_SECRET
 * (sent automatically by Vercel Cron) OR a real admin session for manual
 * triggers. Demo mode -> 503. Optional ?pages=1..5 (default 2 per board).
 * Items are linked/queued/rejected by the pipeline — never auto-published.
 */
async function handle(req: Request) {
  if (isDemoMode()) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  const secret = cronSecret();
  const authorizedBySecret = secret !== null && bearerMatches(req, secret);
  if (!authorizedBySecret) {
    const user = await getSessionUser();
    // DB recheck: cookie isAdmin can be stale (demoted/banned since login).
    let authorizedByAdmin = false;
    if (user && !user.isDemo) {
      try {
        const access = await getUserAccess(user.id);
        authorizedByAdmin = Boolean(access?.isAdmin && !access.isBanned);
      } catch (err) {
        console.error(
          "cron admin recheck failed:",
          err instanceof Error ? err.message : String(err),
        );
      }
    }
    if (!authorizedByAdmin) {
      // No secret configured and no admin: the endpoint is simply off.
      if (secret === null) {
        return NextResponse.json({ error: "not_configured" }, { status: 503 });
      }
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
  }

  const pagesParam = Number(new URL(req.url).searchParams.get("pages") ?? "2");
  const maxPagesPerBoard = Number.isFinite(pagesParam)
    ? Math.max(1, Math.min(Math.floor(pagesParam), 5))
    : 2;

  try {
    const { items, errors: fetchErrors } = await fetchForumItems({ maxPagesPerBoard });
    const summary = await runIngestion(items, "forum", { fetchErrors });
    return NextResponse.json({ ok: true, summary, ...summary });
  } catch (err) {
    return ingestErrorResponse(err, "Ingestion failed");
  }
}

export async function GET(req: Request) {
  return handle(req);
}

export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  return handle(req);
}
