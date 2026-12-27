import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import type { SessionUser } from "./types";

const COOKIE_NAME = "exile_board_session";
const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface SessionPayload {
  uid: string;
  name: string;
  steamId: string | null;
  poe: string | null;
  admin: boolean;
  demo: boolean;
  exp: number;
}

function secret(): string {
  const s = process.env.SESSION_SECRET?.trim();
  if (s) return s;
  // Dev/demo fallback so a preview works before env vars are set.
  // Sessions signed with this are forgeable — set SESSION_SECRET in production.
  return "dev-only-insecure-session-secret-change-me";
}

function sign(data: string): string {
  return createHmac("sha256", secret()).update(data).digest("base64url");
}

export function encodeSession(user: SessionUser): string {
  const payload: SessionPayload = {
    uid: user.id,
    name: user.displayName,
    steamId: user.steamId,
    poe: user.poeAccountName,
    admin: user.isAdmin,
    demo: user.isDemo,
    exp: Math.floor(Date.now() / 1000) + MAX_AGE_SECONDS,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function decodeSession(token: string | undefined | null): SessionUser | null {
  if (!token) return null;
  const [body, signature] = token.split(".");
  if (!body || !signature) return null;
  const expected = sign(body);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString()) as SessionPayload;
    if (!payload.uid || payload.exp < Math.floor(Date.now() / 1000)) return null;
    return {
      id: payload.uid,
      displayName: payload.name,
      steamId: payload.steamId,
      poeAccountName: payload.poe,
      isAdmin: payload.admin,
      isDemo: payload.demo,
    };
  } catch {
    return null;
  }
}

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
    maxAge: MAX_AGE_SECONDS,
  });
}

export async function clearSessionCookie(): Promise<void> {
  const store = await cookies();
  store.delete(COOKIE_NAME);
}
