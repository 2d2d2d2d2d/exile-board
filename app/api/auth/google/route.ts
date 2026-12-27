import { NextResponse } from "next/server";
import { googleConfigured, siteUrl } from "@/lib/env";
import { createGoogleState, googleLoginUrl } from "@/lib/google";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!googleConfigured()) {
    return NextResponse.redirect(`${siteUrl()}/?auth=google-not-configured`, 302);
  }
  const state = await createGoogleState();
  return NextResponse.redirect(googleLoginUrl(state), 302);
}
