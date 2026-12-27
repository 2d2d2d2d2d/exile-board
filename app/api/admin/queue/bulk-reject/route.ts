import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { adminGuard, ingestErrorResponse, readJsonBody } from "@/lib/ingest/http";
import { bulkRejectQueue } from "@/lib/ingest/pipeline";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/queue/bulk-reject — clear review-queue backlog (admin only).
 *   { all: true }
 *     Reject every queued item terminally.
 *   { belowReplies?: number, belowViews?: number }
 *     Reject queued forum items below both bounds (at least one bound
 *     required). Marked low_signal, so an item re-queues on a later run
 *     if its engagement grows past the gate.
 * Returns { ok, rejected, remaining }.
 */
export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const guard = await adminGuard(req);
  if ("error" in guard) return guard.error;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });

  const bound = (value: unknown): number | undefined | null => {
    if (value === undefined) return undefined;
    return typeof value === "number" && Number.isFinite(value) && value >= 0
      ? Math.floor(value)
      : null;
  };
  const belowReplies = bound(body.belowReplies);
  const belowViews = bound(body.belowViews);
  if (belowReplies === null || belowViews === null) {
    return NextResponse.json(
      { error: "belowReplies/belowViews must be non-negative numbers" },
      { status: 400 },
    );
  }
  if (body.all !== true && belowReplies === undefined && belowViews === undefined) {
    return NextResponse.json(
      { error: "Provide { all: true } or belowReplies/belowViews bounds" },
      { status: 400 },
    );
  }

  try {
    const result = await bulkRejectQueue({
      all: body.all === true,
      belowReplies,
      belowViews,
    });
    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return ingestErrorResponse(err, "Bulk reject failed");
  }
}
