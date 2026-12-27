import { randomBytes, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { googleClientId, googleClientSecret, siteUrl } from "./env";
import { deriveDisplayName } from "./displayName";

/**
 * Google sign-in (OAuth 2.0 authorization-code flow, server-side only).
 * Docs: https://developers.google.com/identity/protocols/oauth2/web-server
 * Flow: redirect user to accounts.google.com with a random `state` (also kept
 * in a short-lived httpOnly cookie for CSRF protection), Google redirects
 * back with a code, we exchange it at oauth2.googleapis.com/token using the
 * client secret, then read the profile from the OpenID Connect userinfo
 * endpoint. The stable provider user id is the `sub` claim.
 *
 * ID-token choice: we deliberately rely on the userinfo endpoint over TLS,
 * authenticated with the access token we just obtained via the code exchange
 * (which required our client secret), instead of parsing/verifying the ID
 * token JWT ourselves. The profile therefore comes straight from Google on a
 * channel only the code holder could open; no JWT signature/JWKS handling is
 * needed and no new dependency is introduced.
 */

const GOOGLE_AUTH_ENDPOINT = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_ENDPOINT = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_ENDPOINT = "https://openidconnect.googleapis.com/v1/userinfo";

const STATE_COOKIE_NAME = "exile_board_google_state";
const STATE_MAX_AGE_SECONDS = 60 * 10; // 10 minutes to finish the Google flow

export function googleRedirectUri(): string {
  return `${siteUrl()}/api/auth/google/callback`;
}

export function googleLoginUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: googleClientId() ?? "",
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    access_type: "online",
    prompt: "select_account",
    state,
  });
  return `${GOOGLE_AUTH_ENDPOINT}?${params.toString()}`;
}

/** Random CSRF state, stored in an httpOnly cookie and echoed via Google. */
export async function createGoogleState(): Promise<string> {
  const state = randomBytes(32).toString("base64url");
  const store = await cookies();
  store.set(STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: STATE_MAX_AGE_SECONDS,
  });
  return state;
}

/** Verify the returned state against the cookie, then clear the cookie. */
export async function verifyAndClearGoogleState(returned: string | null): Promise<boolean> {
  const store = await cookies();
  const expected = store.get(STATE_COOKIE_NAME)?.value;
  // Expire with the same path it was set with, so the browser actually drops it.
  store.set(STATE_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: 0,
  });
  if (!expected || !returned) return false;
  const a = Buffer.from(returned);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface GoogleProfile {
  /** Stable Google account id (`sub` claim). Never use email as the id. */
  sub: string;
  displayName: string;
  /** Verified email, when Google returned one. Used only for admin checks. */
  email: string | null;
}

/** Exchange the authorization code and fetch the profile. Null on failure. */
export async function exchangeGoogleCode(code: string): Promise<GoogleProfile | null> {
  const clientId = googleClientId();
  const clientSecret = googleClientSecret();
  if (!clientId || !clientSecret) return null;

  const tokenRes = await fetch(GOOGLE_TOKEN_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: googleRedirectUri(),
      grant_type: "authorization_code",
    }).toString(),
  });
  if (!tokenRes.ok) {
    // Log status + Google's error code only — never the code or client secret.
    let googleError = "unknown";
    try {
      const body = (await tokenRes.json()) as { error?: string };
      if (body.error) googleError = body.error;
    } catch {
      // non-JSON error body; status alone is still useful
    }
    console.error(
      `google token exchange failed: status=${tokenRes.status} error=${googleError}`,
    );
    return null;
  }
  const token = (await tokenRes.json()) as { access_token?: string };
  if (!token.access_token) {
    console.error("google token exchange failed: no access_token in response");
    return null;
  }

  const profileRes = await fetch(GOOGLE_USERINFO_ENDPOINT, {
    headers: { Authorization: `Bearer ${token.access_token}` },
  });
  if (!profileRes.ok) {
    console.error(`google userinfo failed: status=${profileRes.status}`);
    return null;
  }
  const profile = (await profileRes.json()) as {
    sub?: string;
    name?: string;
    email?: string;
    email_verified?: boolean;
  };
  if (!profile.sub) {
    console.error("google userinfo failed: missing sub claim");
    return null;
  }
  if (profile.email_verified === false) {
    console.error("google userinfo rejected: email not verified");
    return null;
  }

  return {
    sub: profile.sub,
    // Profile name, else a non-identifying derivation — never the full
    // email local-part handle.
    displayName: deriveDisplayName(profile.name, profile.email),
    // email_verified === false was rejected above; only trust the email
    // for admin matching when Google explicitly verified it.
    email:
      profile.email_verified === true && profile.email
        ? profile.email.trim().toLowerCase()
        : null,
  };
}
