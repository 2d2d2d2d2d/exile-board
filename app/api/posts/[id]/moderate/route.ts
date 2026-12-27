import { NextResponse } from "next/server";
import { isStatus } from "@/lib/constants";
import { isDemoMode } from "@/lib/env";
import { apiErrorResponse } from "@/lib/httpErrors";
import { originGuard } from "@/lib/requestGuard";
import { getSessionUser } from "@/lib/session";
import { getUserAccess, moderatePost, type ModerateAction } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const { id } = await ctx.params;
  const sessionUser = await getSessionUser();
  if (!sessionUser) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  // Demo admin exists only in demo mode; a demo session in a real
  // deployment has no privileges (same rule as the admin queue routes).
  if (sessionUser.isDemo && !isDemoMode()) {
    return NextResponse.json({ error: "not_configured" }, { status: 503 });
  }
  let user = sessionUser;
  if (!isDemoMode()) {
    // Re-check admin/ban in the DB: the cookie's isAdmin can be 30 days stale.
    let access;
    try {
      access = await getUserAccess(sessionUser.id);
    } catch (err) {
      return apiErrorResponse(err, "Admin check failed");
    }
    if (!access || access.isBanned || !access.isAdmin) {
      return NextResponse.json({ error: "Admin only" }, { status: 403 });
    }
    user = { ...sessionUser, isAdmin: true };
  } else if (!user.isAdmin) {
    return NextResponse.json({ error: "Admin only" }, { status: 403 });
  }

  let body: { action?: unknown; status?: unknown; targetId?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  let action: ModerateAction;
  if (body.action === "set_status" && isStatus(body.status as string)) {
    action = { type: "set_status", status: body.status as never };
  } else if (body.action === "remove") {
    action = { type: "remove" };
  } else if (body.action === "merge" && typeof body.targetId === "string" && body.targetId !== id) {
    action = { type: "merge", targetId: body.targetId };
  } else {
    return NextResponse.json({ error: "Invalid moderation action" }, { status: 400 });
  }

  try {
    const post = await moderatePost(id, user, action);
    return NextResponse.json({ post });
  } catch (err) {
    return apiErrorResponse(err, "Moderation failed", 400);
  }
}
