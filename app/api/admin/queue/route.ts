import { NextResponse } from "next/server";
import { adminGuard, ingestErrorResponse } from "@/lib/ingest/http";
import { listQueue } from "@/lib/ingest/pipeline";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/queue — queued source_items awaiting review, sorted by
 * engagement desc (signal first, max 100), each with its candidate card
 * summary when one was matched.
 */
export async function GET(req: Request) {
  const guard = await adminGuard(req);
  if ("error" in guard) return guard.error;
  try {
    const items = await listQueue(100);
    return NextResponse.json({ items });
  } catch (err) {
    return ingestErrorResponse(err, "Failed to load review queue");
  }
}
