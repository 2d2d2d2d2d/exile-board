import { NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { getSessionUser } from "@/lib/session";
import { setVote } from "@/lib/store";
import { apiErrorResponse } from "@/lib/httpErrors";
import { originGuard } from "@/lib/requestGuard";
import type { VoteKind } from "@/lib/types";

export const dynamic = "force-dynamic";

const KINDS: VoteKind[] = ["affected", "cant_reproduce", "support", "oppose"];

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const { id } = await ctx.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Sign in to vote" }, { status: 401 });
  if (!rateLimit(`vote:${user.id}:${clientIp(req)}`, 120, 60 * 1000)) {
    return NextResponse.json({ error: "Voting too fast" }, { status: 429 });
  }
  let body: { kind?: unknown };
  try {
    body = (await req.json()) as { kind?: unknown };
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  const kind = body.kind === null ? null : (body.kind as VoteKind);
  if (kind !== null && !KINDS.includes(kind)) {
    return NextResponse.json({ error: "Invalid vote kind" }, { status: 400 });
  }
  try {
    const post = await setVote(id, user, kind);
    return NextResponse.json({ post });
  } catch (err) {
    return apiErrorResponse(err, "Failed to vote", 400);
  }
}
