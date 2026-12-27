import { NextResponse } from "next/server";
import { AREA_TAGS, isCategory, isGame, isSort, isStatus } from "@/lib/constants";
import { clientIp, rateLimit } from "@/lib/ratelimit";
import { getSessionUser } from "@/lib/session";
import { createPost, listPosts } from "@/lib/store";
import { apiErrorResponse } from "@/lib/httpErrors";
import { originGuard } from "@/lib/requestGuard";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const gameParam = url.searchParams.get("game");
  const game = isGame(gameParam) ? gameParam : "poe2";
  const categoryParam = url.searchParams.get("category");
  const statusParam = url.searchParams.get("status");
  const sortParam = url.searchParams.get("sort");
  const user = await getSessionUser();
  try {
    const posts = await listPosts(
      {
        game,
        category: isCategory(categoryParam) ? categoryParam : null,
        status: isStatus(statusParam) ? statusParam : null,
        q: (url.searchParams.get("q") ?? undefined)?.slice(0, 200),
        sort: isSort(sortParam) ? sortParam : "trending",
      },
      user,
    );
    return NextResponse.json({ posts });
  } catch (err) {
    return apiErrorResponse(err, "Failed to list posts");
  }
}

async function verifyTurnstile(token: string | undefined, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim();
  if (!secret) return true; // Turnstile not configured — honeypot + rate limit still apply.
  if (!token) return false;
  try {
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ secret, response: token, remoteip: ip }).toString(),
    });
    const json = (await res.json()) as { success?: boolean };
    return json.success === true;
  } catch {
    return false;
  }
}

export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "Sign in to post" }, { status: 401 });

  const ip = clientIp(req);
  if (!rateLimit(`post:${user.id}:${ip}`, 5, 60 * 60 * 1000)) {
    return NextResponse.json({ error: "Too many posts — try again later" }, { status: 429 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }

  // Honeypot: real users never fill this hidden field.
  if (typeof body.website === "string" && body.website.trim() !== "") {
    return NextResponse.json({ error: "Rejected" }, { status: 400 });
  }
  if (!(await verifyTurnstile(body.turnstileToken as string | undefined, ip))) {
    return NextResponse.json({ error: "Anti-bot check failed" }, { status: 400 });
  }

  const game = body.game;
  const category = body.category;
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const description = typeof body.description === "string" ? body.description.trim() : "";
  const patchLabel =
    typeof body.patchLabel === "string" && body.patchLabel.trim()
      ? body.patchLabel.trim().slice(0, 40)
      : null;
  const tags = Array.isArray(body.tags)
    ? body.tags.filter(
        (t): t is string => typeof t === "string" && (AREA_TAGS as readonly string[]).includes(t),
      ).slice(0, 5)
    : [];

  if (!isGame(game as string)) return NextResponse.json({ error: "Pick PoE 1 or PoE 2" }, { status: 400 });
  if (!isCategory(category as string)) return NextResponse.json({ error: "Pick a category" }, { status: 400 });
  if (title.length < 10 || title.length > 140) {
    return NextResponse.json({ error: "Title must be 10–140 characters" }, { status: 400 });
  }
  if (description.length < 20 || description.length > 5000) {
    return NextResponse.json({ error: "Description must be 20–5000 characters" }, { status: 400 });
  }

  try {
    const post = await createPost(
      { game: game as never, category: category as never, title, description, tags, patchLabel },
      user,
    );
    return NextResponse.json({ post }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err, "Failed to create post");
  }
}
