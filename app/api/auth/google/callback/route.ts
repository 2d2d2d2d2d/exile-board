import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { exchangeGoogleCode, verifyAndClearGoogleState } from "@/lib/google";
import { UserBannedError } from "@/lib/errors";
import { setSessionCookie } from "@/lib/session";
import { upsertIdentityUser } from "@/lib/store";

export const dynamic = "force-dynamic";

type FailReason = "state" | "code" | "exchange" | "upsert" | "banned";

export async function GET(req: Request) {
  const url = new URL(req.url);
  // Distinct reasons so a failed sign-in is diagnosable from the landing URL
  // and the banner; no secrets or tokens are ever included.
  const failed = (reason: FailReason) =>
    NextResponse.redirect(`${siteUrl()}/?auth=google-failed&reason=${reason}`, 302);

  // CSRF check first; this also clears the one-time state cookie.
  const stateOk = await verifyAndClearGoogleState(url.searchParams.get("state"));
  if (!stateOk) return failed("state");

  const code = url.searchParams.get("code");
  if (!code || url.searchParams.get("error")) return failed("code");

  let profile;
  try {
    profile = await exchangeGoogleCode(code);
  } catch (err) {
    console.error(
      "google callback: code exchange threw:",
      err instanceof Error ? err.message : String(err),
    );
    return failed("exchange");
  }
  if (!profile) return failed("exchange");

  try {
    const user = await upsertIdentityUser({
      provider: "google",
      providerUserId: profile.sub,
      displayName: profile.displayName,
      email: profile.email,
    });
    await setSessionCookie(user);
    return NextResponse.redirect(`${siteUrl()}/?auth=google-ok`, 302);
  } catch (err) {
    console.error(
      "google callback: upsert/session failed:",
      err instanceof Error ? err.message : String(err),
    );
    return failed(err instanceof UserBannedError ? "banned" : "upsert");
  }
}
