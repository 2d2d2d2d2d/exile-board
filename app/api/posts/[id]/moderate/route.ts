import { NextResponse } from "next/server";
import { isStatus } from "@/lib/constants";
import { getSessionUser } from "@/lib/session";
import { moderatePost, type ModerateAction } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  if (!user.isAdmin) return NextResponse.json({ error: "Admin only" }, { status: 403 });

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
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Moderation failed" },
      { status: 400 },
    );
  }
}
