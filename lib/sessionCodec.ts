import { createHmac, timingSafeEqual } from "crypto";
import type { SessionUser } from "./types";

/**
 * Pure session-token codec (HMAC-signed payload), split from
 * lib/session.ts so it can be unit-tested without Next's cookie APIs.
 * Cookie reading/writing lives in lib/session.ts.
 */

export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

interface SessionPayload {
  uid: string;
  name: string;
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
    poe: user.poeAccountName,
    admin: user.isAdmin,
    demo: user.isDemo,
    exp: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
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
      poeAccountName: payload.poe,
      isAdmin: payload.admin,
      isDemo: payload.demo,
    };
  } catch {
    return null;
  }
}
