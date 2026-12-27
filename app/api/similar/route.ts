import { NextResponse } from "next/server";
import { isCategory, isGame } from "@/lib/constants";
import { getSessionUser } from "@/lib/session";
import { findSimilar } from "@/lib/store";
import { apiErrorResponse } from "@/lib/httpErrors";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const title = (url.searchParams.get("title") ?? "").slice(0, 200);
  const gameParam = url.searchParams.get("game");
  const categoryParam = url.searchParams.get("category");
  const user = await getSessionUser();
  try {
    const results = await findSimilar(
      isGame(gameParam) ? gameParam : "poe2",
      title,
      isCategory(categoryParam) ? categoryParam : null,
      user,
    );
    return NextResponse.json({ results });
  } catch (err) {
    return apiErrorResponse(err, "Similarity check failed");
  }
}
