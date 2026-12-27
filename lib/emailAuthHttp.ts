import { NextResponse } from "next/server";
import { EmailAuthError } from "./emailAuth";
import { PublicError } from "./errors";
import { clientIp, rateLimit } from "./ratelimit";

/** Shared request plumbing for the /api/auth/email/* routes. */

export function jsonError(status: number, error: string, code?: string) {
  return NextResponse.json(code ? { error, code } : { error }, { status });
}

/** Returns an error response when the caller is over the limit, else null. */
export function checkRateLimit(
  req: Request,
  bucket: string,
  limit: number,
  windowMs: number,
): NextResponse | null {
  if (rateLimit(`${bucket}:${clientIp(req)}`, limit, windowMs)) return null;
  return jsonError(429, "Too many attempts — please wait a while and try again.", "rate_limited");
}

export async function readJsonBody(req: Request): Promise<Record<string, unknown> | null> {
  try {
    const body = await req.json();
    if (body && typeof body === "object" && !Array.isArray(body)) {
      return body as Record<string, unknown>;
    }
    return null;
  } catch {
    return null;
  }
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function parseEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim().toLowerCase();
  if (email.length < 3 || email.length > 254 || !EMAIL_RE.test(email)) return null;
  return email;
}

export function parsePassword(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length < 10 || value.length > 256) return null;
  return value;
}

export function parseDisplayName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 40) return null;
  return name;
}

/** Map a thrown error to a JSON response; logs the code only, never input. */
export function authErrorResponse(err: unknown, context: string): NextResponse {
  if (err instanceof EmailAuthError) {
    return jsonError(err.status, err.message, err.code);
  }
  if (err instanceof PublicError) {
    return jsonError(err.status, err.message);
  }
  console.error(
    `${context} failed:`,
    err instanceof Error ? err.message : String(err),
  );
  return jsonError(500, "Something went wrong — please try again.", "internal");
}
