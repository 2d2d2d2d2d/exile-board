import { siteUrl } from "./env";

/**
 * Steam OpenID 2.0 login.
 * Docs: https://partner.steamgames.com/doc/features/auth
 * Flow: redirect user to steamcommunity.com/openid, Steam redirects back with
 * a signed assertion, we verify it server-side via check_authentication and
 * extract the SteamID64 from the claimed ID. No API key required for login;
 * STEAM_API_KEY is only used to fetch the display name.
 */

const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";

export function steamLoginUrl(): string {
  const returnTo = `${siteUrl()}/api/auth/steam/callback`;
  const params = new URLSearchParams({
    "openid.ns": "http://specs.openid.net/auth/2.0",
    "openid.mode": "checkid_setup",
    "openid.return_to": returnTo,
    "openid.realm": siteUrl(),
    "openid.identity": "http://specs.openid.net/auth/2.0/identifier_select",
    "openid.claimed_id": "http://specs.openid.net/auth/2.0/identifier_select",
  });
  return `${STEAM_OPENID_ENDPOINT}?${params.toString()}`;
}

/** Verify the assertion Steam sent back. Returns SteamID64 or null. */
export async function verifySteamCallback(searchParams: URLSearchParams): Promise<string | null> {
  if (searchParams.get("openid.mode") !== "id_res") return null;

  const claimedId = searchParams.get("openid.claimed_id") ?? "";
  const match = claimedId.match(/^https?:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/);
  if (!match) return null;
  const steamId = match[1];

  // Ask Steam to confirm the signature — the redirect alone proves nothing.
  const verifyParams = new URLSearchParams(searchParams);
  verifyParams.set("openid.mode", "check_authentication");
  const res = await fetch(STEAM_OPENID_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: verifyParams.toString(),
  });
  if (!res.ok) return null;
  const body = await res.text();
  if (!/^is_valid\s*:\s*true/m.test(body)) return null;

  return steamId;
}

/** Best-effort display name via Steam Web API; falls back to a generic name. */
export async function fetchSteamDisplayName(steamId: string): Promise<string> {
  const key = process.env.STEAM_API_KEY?.trim();
  if (!key) return `Steam exile ${steamId.slice(-4)}`;
  try {
    const url = `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${encodeURIComponent(key)}&steamids=${steamId}`;
    const res = await fetch(url);
    if (!res.ok) return `Steam exile ${steamId.slice(-4)}`;
    const json = (await res.json()) as {
      response?: { players?: { personaname?: string }[] };
    };
    return json.response?.players?.[0]?.personaname || `Steam exile ${steamId.slice(-4)}`;
  } catch {
    return `Steam exile ${steamId.slice(-4)}`;
  }
}
