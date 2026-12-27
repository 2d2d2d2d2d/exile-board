import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { isCategory } from "@/lib/constants";
import { adminGuard, ingestErrorResponse, readJsonBody } from "@/lib/ingest/http";
import {
  approveQueueItem,
  linkQueueItem,
  normalizeTags,
  rejectQueueItem,
  serializeSourceItem,
} from "@/lib/ingest/pipeline";
import type { Category } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/queue/[id] — act on one queued item:
 *   { action: "approve_new", title?, description?, category?, tags? }
 *     Create a seeded card (defaults from the item) and publish the item.
 *   { action: "link", postId }  Attach as a source on an existing card.
 *   { action: "reject" }        Drop it from the queue permanently.
 */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const guard = await adminGuard(req);
  if ("error" in guard) return guard.error;
  const { id } = await ctx.params;

  const body = await readJsonBody(req);
  if (!body) return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });

  try {
    if (body.action === "approve_new" || body.action === "approve") {
      const title = typeof body.title === "string" ? body.title.trim() : undefined;
      const description =
        typeof body.description === "string" ? body.description.trim() : undefined;
      if (title !== undefined && title !== "" && (title.length < 10 || title.length > 140)) {
        return NextResponse.json(
          { error: "Title must be 10-140 characters" },
          { status: 400 },
        );
      }
      if (
        description !== undefined &&
        description !== "" &&
        (description.length < 20 || description.length > 5000)
      ) {
        return NextResponse.json(
          { error: "Description must be 20-5000 characters" },
          { status: 400 },
        );
      }
      let category: Category | undefined;
      if (body.category !== undefined && body.category !== null) {
        if (!isCategory(body.category as string)) {
          return NextResponse.json({ error: "Invalid category" }, { status: 400 });
        }
        category = body.category as Category;
      }
      const result = await approveQueueItem(guard.user, id, {
        title: title || undefined,
        description: description || undefined,
        category,
        tags: normalizeTags(body.tags),
      });
      return NextResponse.json({
        ok: true,
        action: "approve_new",
        postId: result.postId,
        linkedSiblings: result.linkedSiblings,
        item: serializeSourceItem(result.item, null),
      });
    }

    if (body.action === "link") {
      const postId = typeof body.postId === "string" ? body.postId.trim() : "";
      if (!postId) {
        return NextResponse.json({ error: "postId is required" }, { status: 400 });
      }
      const result = await linkQueueItem(id, postId);
      return NextResponse.json({
        ok: true,
        action: "link",
        postId: result.postId,
        item: serializeSourceItem(result.item, null),
      });
    }

    if (body.action === "reject") {
      const result = await rejectQueueItem(id);
      return NextResponse.json({
        ok: true,
        action: "reject",
        item: serializeSourceItem(result.item, null),
      });
    }

    return NextResponse.json({ error: "Invalid action" }, { status: 400 });
  } catch (err) {
    return ingestErrorResponse(err, "Queue action failed");
  }
}
