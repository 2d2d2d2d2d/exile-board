import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { adminGuard, ingestErrorResponse, readJsonBody } from "@/lib/ingest/http";
import { seedCards, type SeedCardInput } from "@/lib/ingest/pipeline";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const MAX_CARDS = 100;

/**
 * POST /api/admin/seed — create curated seed cards with source links.
 * Body: { cards: [{ game, category, title, description, tags?,
 *   sources: [{ source, externalId, url, title?, author?, engagement? }] }] }
 * (max 100). A card whose title dedupes >=0.85 against an existing card
 * links its sources there instead ("linked-existing"). Per-card results
 * are returned; one bad card does not abort the batch.
 */
export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const guard = await adminGuard(req);
  if ("error" in guard) return guard.error;

  const body = await readJsonBody(req);
  if (!body || !Array.isArray(body.cards)) {
    return NextResponse.json({ error: "Body must be { cards: [...] }" }, { status: 400 });
  }
  if (body.cards.length === 0) {
    return NextResponse.json({ error: "cards must not be empty" }, { status: 400 });
  }
  if (body.cards.length > MAX_CARDS) {
    return NextResponse.json(
      { error: `Too many cards (max ${MAX_CARDS} per seed)` },
      { status: 400 },
    );
  }

  try {
    // Shape is validated per card inside seedCards (validateCardFields +
    // validateIngestItem per source), so malformed cards report as
    // per-card errors rather than failing the whole batch.
    const results = await seedCards(guard.user, body.cards as SeedCardInput[]);
    return NextResponse.json({ ok: true, results });
  } catch (err) {
    return ingestErrorResponse(err, "Seed failed");
  }
}
