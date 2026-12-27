import { cookies } from "next/headers";
import {
  SESSION_MAX_AGE_SECONDS,
  decodeSession,
  encodeSession,
} from "./sessionCodec";
import type { SessionUser } from "./types";

/**
 * Cookie side of sessions. The pure HMAC codec lives in
 * lib/sessionCodec.ts (unit-testable); this module only adapts it to
 * Next's cookie store.
 */

const COOKIE_NAME = "exile_board_session";

export { decodeSession, encodeSession };

export async function getSessionUser(): Promise<SessionUser | null> {
  const store = await cookies();
  return decodeSession(store.get(COOKIE_NAME)?.value);
}

export async function setSessionCookie(user: SessionUser): Promise<void> {
  const store = await cookies();
  store.set(COOKIE_NAME, encodeSession(user), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}
