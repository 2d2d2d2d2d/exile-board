import { NextResponse } from "next/server";
import { siteUrl } from "@/lib/env";
import { setSessionCookie } from "@/lib/session";
import { fetchSteamDisplayName, verifySteamCallback } from "@/lib/steam";
import { upsertIdentityUser } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const steamId = await verifySteamCallback(url.searchParams);
  if (!steamId) {
    return NextResponse.redirect(`${siteUrl()}/?auth=steam-failed`);
  }
  try {
    const displayName = await fetchSteamDisplayName(steamId);
    const user = await upsertIdentityUser({
      provider: "steam",
      providerUserId: steamId,
      displayName,
    });
    await setSessionCookie(user);
    return NextResponse.redirect(`${siteUrl()}/?auth=steam-ok`);
  } catch {
    return NextResponse.redirect(`${siteUrl()}/?auth=steam-error`);
  }
}
