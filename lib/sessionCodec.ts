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

export const MIN_SESSION_SECRET_LENGTH = 32;

/**
 * Fail closed in real production: when NODE_ENV=production AND Supabase is
 * configured (i.e. not demo mode — mirrors lib/env.ts isDemoMode, read
 * from process.env directly so this module stays dependency-free for unit
 * tests), a missing/short SESSION_SECRET must refuse to sign or verify
 * sessions rather than fall back to a forgeable known secret. Throws with
 * a configuration message; callers surface it as a server error.
 */
export function assertSessionSecretConfigured(): void {
  if (process.env.NODE_ENV !== "production") return;
  const supabaseConfigured = Boolean(
    process.env.SUPABASE_URL?.trim() &&
      (process.env.SUPABASE_SECRET_KEY?.trim() ||
        process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()),
  );
  if (!supabaseConfigured) return; // demo-mode preview: fallback is fine
  const s = process.env.SESSION_SECRET?.trim() ?? "";
  if (s.length < MIN_SESSION_SECRET_LENGTH) {
    throw new Error(
      `SESSION_SECRET must be set to at least ${MIN_SESSION_SECRET_LENGTH} characters in production`,
    );
  }
}

function secret(): string {
  assertSessionSecretConfigured();
  const s = process.env.SESSION_SECRET?.trim();
  if (s) return s;
  // Dev/demo fallback so a preview works before env vars are set.
  // Sessions signed with this are forgeable — unreachable in production
  // with Supabase configured (assert above throws first).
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
