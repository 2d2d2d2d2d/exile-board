import { emailAuthConfigured, siteUrl, supabasePublishableKey, supabaseUrl } from "./env";
import { deriveDisplayName } from "./displayName";

/**
 * Email + password accounts via Supabase Auth's REST API (server-side only).
 *
 * We deliberately do NOT hash/store passwords or send mail ourselves:
 * Supabase Auth owns credentials and sends the confirmation email; the user
 * clicks the link to activate the account, then signs in with the password.
 * Our own session cookie (lib/session.ts) is issued after a successful
 * Supabase password sign-in, same as the OAuth providers.
 */

export interface EmailProfile {
  /** Supabase Auth user id — the stable identity id. */
  id: string;
  email: string;
  displayName: string;
}

export type SignUpResult =
  | { kind: "needs-confirmation" }
  | { kind: "signed-in"; profile: EmailProfile };

/** Error with an HTTP status + friendly message safe to show the user. */
export class EmailAuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function notConfigured(): EmailAuthError {
  return new EmailAuthError(503, "not_configured", "Email sign-in is not configured yet.");
}

function authHeaders(): Record<string, string> {
  const key = supabasePublishableKey()!;
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    "Content-Type": "application/json",
  };
}

function confirmRedirect(): string {
  return encodeURIComponent(`${siteUrl()}/?auth=email-confirmed`);
}

interface SupabaseAuthUser {
  id?: string;
  email?: string;
  email_confirmed_at?: string | null;
  confirmed_at?: string | null;
  identities?: unknown[] | null;
  user_metadata?: { display_name?: unknown } | null;
}

function toProfile(user: SupabaseAuthUser, fallbackEmail: string): EmailProfile {
  const email = (user.email || fallbackEmail).trim().toLowerCase();
  const metaName =
    typeof user.user_metadata?.display_name === "string"
      ? user.user_metadata.display_name.trim()
      : "";
  return {
    id: user.id!,
    email,
    // Chosen name, else a non-identifying derivation — never the full
    // email local-part handle.
    displayName: deriveDisplayName(metaName, email),
  };
}

/**
 * Parse a Supabase Auth error body. Shapes seen in the wild:
 * { code, error_code, msg } (current), { error, error_description } (older),
 * { message } (some endpoints). Only the code is ever logged.
 */
function parseAuthError(status: number, body: unknown): { code: string; raw: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  const code =
    (typeof b.error_code === "string" && b.error_code) ||
    (typeof b.error === "string" && b.error) ||
    `http_${status}`;
  const raw =
    (typeof b.msg === "string" && b.msg) ||
    (typeof b.message === "string" && b.message) ||
    (typeof b.error_description === "string" && b.error_description) ||
    "";
  return { code, raw };
}

async function authFetch(path: string, init: RequestInit): Promise<{ status: number; body: unknown }> {
  let res: Response;
  try {
    res = await fetch(`${supabaseUrl()}/auth/v1${path}`, {
      ...init,
      headers: authHeaders(),
      cache: "no-store",
    });
  } catch {
    throw new EmailAuthError(502, "upstream_unreachable", "Sign-in service is unreachable — please try again in a moment.");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    body = null;
  }
  return { status: res.status, body };
}

const RATE_LIMIT_MESSAGE =
  "Too many emails sent recently — please wait a while and try again.";

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string,
): Promise<SignUpResult> {
  if (!emailAuthConfigured()) throw notConfigured();
  const { status, body } = await authFetch(`/signup?redirect_to=${confirmRedirect()}`, {
    method: "POST",
    body: JSON.stringify({ email, password, data: { display_name: displayName } }),
  });

  if (status >= 200 && status < 300) {
    const b = (body ?? {}) as { user?: SupabaseAuthUser } & SupabaseAuthUser;
    const user: SupabaseAuthUser = b.user ?? b;
    // With "Confirm email" ON, Supabase returns the user with no session and
    // sends the confirmation link. An empty identities array means the email
    // was already registered (Supabase obfuscates this on purpose) — answer
    // with the same generic "check your email" either way so the endpoint
    // can't be used to enumerate registered emails.
    if (Array.isArray(user.identities) && user.identities.length === 0) {
      return { kind: "needs-confirmation" };
    }
    // If confirmation is disabled in Supabase settings, signup returns a
    // session immediately — treat that as signed in.
    const accessToken = (b as { access_token?: unknown }).access_token;
    if (typeof accessToken === "string" && accessToken && user.id) {
      return { kind: "signed-in", profile: toProfile(user, email) };
    }
    return { kind: "needs-confirmation" };
  }

  const { code } = parseAuthError(status, body);
  console.error(`email signup failed: status=${status} code=${code}`);
  if (code === "user_already_exists" || code === "email_exists") {
    // Same anti-enumeration generic answer as the obfuscated success case.
    return { kind: "needs-confirmation" };
  }
  if (status === 429 || code === "over_email_send_rate_limit" || code === "over_request_rate_limit") {
    throw new EmailAuthError(429, code, RATE_LIMIT_MESSAGE);
  }
  if (code === "weak_password") {
    throw new EmailAuthError(400, code, "That password is too weak — use at least 10 characters with a mix of letters and numbers.");
  }
  if (code === "email_address_invalid" || code === "validation_failed") {
    throw new EmailAuthError(400, code, "Please enter a valid email address and password.");
  }
  if (code === "signup_disabled" || code === "email_provider_disabled") {
    throw new EmailAuthError(503, code, "Email sign-up is currently disabled.");
  }
  throw new EmailAuthError(400, code, "Could not create the account — please check your details and try again.");
}

export async function signInWithEmail(email: string, password: string): Promise<EmailProfile> {
  if (!emailAuthConfigured()) throw notConfigured();
  const { status, body } = await authFetch(`/token?grant_type=password`, {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });

  if (status >= 200 && status < 300) {
    const b = (body ?? {}) as { user?: SupabaseAuthUser };
    const user = b.user;
    if (!user?.id) {
      console.error("email login failed: success response without user id");
      throw new EmailAuthError(502, "bad_upstream_response", "Sign-in failed — please try again.");
    }
    if (!user.email_confirmed_at && !user.confirmed_at) {
      throw new EmailAuthError(
        401,
        "email_not_confirmed",
        "Please confirm your email first — click the link we sent you, then sign in.",
      );
    }
    return toProfile(user, email);
  }

  const { code } = parseAuthError(status, body);
  console.error(`email login failed: status=${status} code=${code}`);
  if (code === "email_not_confirmed") {
    throw new EmailAuthError(
      401,
      code,
      "Please confirm your email first — click the link we sent you, then sign in.",
    );
  }
  if (status === 429 || code === "over_request_rate_limit") {
    throw new EmailAuthError(429, code, "Too many sign-in attempts — please wait a while and try again.");
  }
  // invalid_credentials and anything else: one generic message, no hint
  // about whether the email exists.
  throw new EmailAuthError(401, "invalid_credentials", "Email or password is incorrect.");
}

export async function resendConfirmation(email: string): Promise<void> {
  if (!emailAuthConfigured()) throw notConfigured();
  const { status, body } = await authFetch(`/resend?redirect_to=${confirmRedirect()}`, {
    method: "POST",
    body: JSON.stringify({ type: "signup", email }),
  });
  if (status >= 200 && status < 300) return;
  const { code } = parseAuthError(status, body);
  console.error(`email resend failed: status=${status} code=${code}`);
  if (status === 429 || code === "over_email_send_rate_limit" || code === "over_request_rate_limit") {
    throw new EmailAuthError(429, code, RATE_LIMIT_MESSAGE);
  }
  // Otherwise stay generic: resend must not reveal whether the email is
  // registered / already confirmed.
  throw new EmailAuthError(400, code, "Could not resend the confirmation email — please try again later.");
}
