import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { exchangeGoogleCode, verifyAndClearGoogleState } from "@/lib/google";
import { setSessionCookie } from "@/lib/session";
import { upsertIdentityUser } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const failed = () => NextResponse.redirect(`${siteUrl()}/?auth=google-failed`, 302);

  // CSRF check first; this also clears the one-time state cookie.
  const stateOk = await verifyAndClearGoogleState(url.searchParams.get("state"));
  if (!stateOk) return failed();

  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("error")) return failed();

  try {
    const profile = await exchangeGoogleCode(code);
    if (!profile) return failed();
    const user = await upsertIdentityUser({
      provider: "google",
      providerUserId: profile.sub,
      displayName: profile.displayName,
    });
    await setSessionCookie(user);
    return NextResponse.redirect(`${siteUrl()}/?auth=google-ok`, 302);
  } catch {
    return failed();
  }
}
