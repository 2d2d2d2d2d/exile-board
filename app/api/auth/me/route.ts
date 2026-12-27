import { NextResponse } from "next/server";
import { demoLoginAllowed, emailAuthConfigured, googleConfigured, isDemoMode, redditConfigured } from "@/lib/env";
import { getSessionUser } from "@/lib/session";
import { getUserAccess } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  let user = await getSessionUser();
  if (user && !user.isDemo && !isDemoMode()) {
    // The cookie's isAdmin can be 30 days stale; report DB truth, and
    // treat banned/deleted accounts as signed out.
    try {
      const access = await getUserAccess(user.id);
      user = access && !access.isBanned ? { ...user, isAdmin: access.isAdmin } : null;
    } catch (err) {
      console.error(
        "auth/me access recheck failed:",
        err instanceof Error ? err.message : String(err),
      );
    }
  }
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
