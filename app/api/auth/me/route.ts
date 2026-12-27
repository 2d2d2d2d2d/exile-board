import { NextResponse } from "next/server";
import { demoLoginAllowed, emailAuthConfigured, googleConfigured, isDemoMode, redditConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json(
    {
      user,
      demoMode: isDemoMode(),
      demoLoginAllowed: demoLoginAllowed(),
      providers: { google: googleConfigured(), reddit: redditConfigured(), email: emailAuthConfigured() },
    },
    // Auth state must never come from HTTP cache: after the OAuth redirect
    // back to /, a cached pre-login response (user: null) would leave the
    // header looking signed out even though the session cookie is set.
    { headers: { "Cache-Control": "no-store" } },
  );
}
