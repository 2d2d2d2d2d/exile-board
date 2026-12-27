import { NextResponse } from "next/server";
import { redditConfigured, siteUrl } from "@/lib/env";
import { createRedditState, redditLoginUrl } from "@/lib/reddit";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!redditConfigured()) {
    return NextResponse.redirect(`${siteUrl()}/?auth=reddit-not-configured`, 302);
  }
  const state = await createRedditState();
  return NextResponse.redirect(redditLoginUrl(state), 302);
}
