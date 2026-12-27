import { randomBytes, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { redditClientId, redditClientSecret, redditUserAgent, siteUrl } from "./env";

/**
 * Reddit sign-in (OAuth 2.0 authorization-code flow, server-side only).
 * Docs: https://github.com/reddit-archive/reddit/wiki/OAuth2
 * Flow: redirect user to reddit.com/api/v1/authorize with a random `state`
 * (also kept in a short-lived httpOnly cookie for CSRF protection), Reddit
 * redirects back with a code, we exchange it at
 * reddit.com/api/v1/access_token using HTTP Basic client credentials, then
 * read the profile from oauth.reddit.com/api/v1/me. The stable provider
 * user id is the profile `id` field; scope is `identity` only and the
 * token is temporary (no refresh token requested or stored).
 *
 * NOTE: Reddit closed new public API access requests on 2026-10-31, so
 * this only activates when REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET are set
 * from an already-approved Reddit app. The button stays hidden otherwise.
 */

const REDDIT_AUTH_ENDPOINT = "https://www.reddit.com/api/v1/authorize";
const REDDIT_TOKEN_ENDPOINT = "https://www.reddit.com/api/v1/access_token";
const REDDIT_ME_ENDPOINT = "https://oauth.reddit.com/api/v1/me";

const STATE_COOKIE_NAME = "exile_board_reddit_state";
const STATE_MAX_AGE_SECONDS = 60 * 10; // 10 minutes to finish the Reddit flow

export function redditRedirectUri(): string {
  return `${siteUrl()}/api/auth/reddit/callback`;
}

export function redditLoginUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: redditClientId() ?? "",
    response_type: "code",
    state,
    redirect_uri: redditRedirectUri(),
    duration: "temporary",
    scope: "identity",
  });
  return `${REDDIT_AUTH_ENDPOINT}?${params.toString()}`;
}

/** Random CSRF state, stored in an httpOnly cookie and echoed via Reddit. */
export async function createRedditState(): Promise<string> {
  const state = randomBytes(32).toString("base64url");
  const store = await cookies();
  store.set(STATE_COOKIE_NAME, state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/reddit",
    maxAge: STATE_MAX_AGE_SECONDS,
  });
  return state;
}

/** Verify the returned state against the cookie, then clear the cookie. */
export async function verifyAndClearRedditState(returned: string | null): Promise<boolean> {
  const store = await cookies();
  const expected = store.get(STATE_COOKIE_NAME)?.value;
  // Expire with the same path it was set with, so the browser actually drops it.
  store.set(STATE_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/reddit",
    maxAge: 0,
  });
  if (!expected || !returned) return false;
  const a = Buffer.from(returned);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface RedditProfile {
  /** Stable Reddit account id (`id` field from /api/v1/me). */
  id: string;
  /** Reddit username, stored plain (no u/ prefix). */
  displayName: string;
}

/** Exchange the authorization code and fetch the profile. Null on failure. */
export async function exchangeRedditCode(code: string): Promise<RedditProfile | null> {
  const clientId = redditClientId();
  const clientSecret = redditClientSecret();
  if (!clientId || !clientSecret) return null;

  const basicAuth = Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
  const tokenRes = await fetch(REDDIT_TOKEN_ENDPOINT, {
    method: "POST",
    headers: {
      Authorization: `Basic ${basicAuth}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "User-Agent": redditUserAgent(),
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri: redditRedirectUri(),
    }).toString(),
  });
  if (!tokenRes.ok) {
    // Log status + Reddit's error code only — never the code or secret.
    let redditError = "unknown";
    try {
      const body = (await tokenRes.json()) as { error?: string };
      if (body.error) redditError = body.error;
    } catch {
      // non-JSON error body; status alone is still useful
    }
    console.error(
      `reddit token exchange failed: status=${tokenRes.status} error=${redditError}`,
    );
    return null;
  }
  const token = (await tokenRes.json()) as {
    access_token?: string;
    error?: string;
  };
  if (!token.access_token) {
    console.error(
      `reddit token exchange failed: no access_token in response error=${token.error ?? "unknown"}`,
    );
    return null;
  }

  const profileRes = await fetch(REDDIT_ME_ENDPOINT, {
    headers: {
      Authorization: `Bearer ${token.access_token}`,
      "User-Agent": redditUserAgent(),
    },
  });
  if (!profileRes.ok) {
    console.error(`reddit /api/v1/me failed: status=${profileRes.status}`);
    return null;
  }
  const profile = (await profileRes.json()) as { id?: string; name?: string };
  if (!profile.id || !profile.name) {
    console.error("reddit /api/v1/me failed: missing id or name");
    return null;
  }

  return { id: profile.id, displayName: profile.name };
}
