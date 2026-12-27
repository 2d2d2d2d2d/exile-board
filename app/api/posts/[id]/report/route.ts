import { NextResponse } from "next/server";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { getSessionUser } from "@/lib/session";
import { reportPost } from "@/lib/store";
import { apiErrorResponse } from "@/lib/httpErrors";
import { originGuard } from "@/lib/requestGuard";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const { id } = await ctx.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Sign in to report" }, { status: 401 });
  if (!rateLimit(`report:${user.id}:${clientIp(req)}`, 20, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many reports" }, { status: 429 });
  }
  let reason = "";
  try {
    const body = (await req.json()) as { reason?: unknown };
    reason = typeof body.reason === "string" ? body.reason.trim().slice(0, 500) : "";
  } catch {
    /* reason optional */
  }
  try {
    await reportPost(id, user, reason || "No reason given");
    return NextResponse.json({ ok: true });
  } catch (err) {
    return apiErrorResponse(err, "Failed to report");
  }
}
