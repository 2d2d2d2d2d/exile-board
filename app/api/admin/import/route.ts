import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { adminGuard, ingestErrorResponse, readJsonBody } from "@/lib/ingest/http";
import { runIngestion, validateIngestItem } from "@/lib/ingest/pipeline";
import type { IngestItem } from "@/lib/ingest/types";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_ITEMS = 200;

/**
 * POST /api/admin/import — feed curated items (e.g. hand-picked Reddit
 * threads, since Reddit has no sanctioned automated read path) through the
 * same filter/dedupe/queue pipeline as the forum cron. Curated import
 * bypasses the engagement gate and per-run queue cap — a human already
 * picked these items.
 * Body: { items: [{ source, externalId, url, title, game, category?,
 *                   bodyExcerpt?, author?, engagement? }] }  (max 200)
 * Invalid items are reported per-index; valid ones still run.
 */
export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const guard = await adminGuard(req);
  if ("error" in guard) return guard.error;

  const body = await readJsonBody(req);
  if (!body || !Array.isArray(body.items)) {
    return NextResponse.json({ error: "Body must be { items: [...] }" }, { status: 400 });
  }
  if (body.items.length === 0) {
    return NextResponse.json({ error: "items must not be empty" }, { status: 400 });
  }
  if (body.items.length > MAX_ITEMS) {
    return NextResponse.json(
      { error: `Too many items (max ${MAX_ITEMS} per import)` },
      { status: 400 },
    );
  }

  const items: IngestItem[] = [];
  const validationErrors: { index: number; error: string }[] = [];
  body.items.forEach((raw, index) => {
    const validated = validateIngestItem(raw);
    if ("error" in validated) validationErrors.push({ index, error: validated.error });
    else items.push(validated.item);
  });
  if (items.length === 0) {
    return NextResponse.json(
      { error: "No valid items", validationErrors },
      { status: 400 },
    );
  }

  try {
    const summary = await runIngestion(items, "import", { bypassEngagementGate: true });
    return NextResponse.json({ ok: true, summary, ...summary, validationErrors });
  } catch (err) {
    return ingestErrorResponse(err, "Import failed");
  }
}
