export function supabaseUrl(): string | null {
  return process.env.SUPABASE_URL?.trim() || null;
}

export function supabaseSecretKey(): string | null {
  return (
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    null
  );
}

/** Demo mode = no Supabase configured. Seeded sample data + mock login. */
export function isDemoMode(): boolean {
  return !supabaseUrl() || !supabaseSecretKey();
}

export function siteUrl(): string {
  return (process.env.NEXT_PUBLIC_SITE_URL?.trim() || "http://localhost:3000").replace(/\/$/, "");
}

/** Comma-separated emails (lowercased) that get admin/moderation rights. */
export function adminEmails(): Set<string> {
  return new Set(
    (process.env.ADMIN_EMAILS ?? "")
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function googleClientId(): string | null {
  return process.env.GOOGLE_CLIENT_ID?.trim() || null;
}

export function googleClientSecret(): string | null {
  return process.env.GOOGLE_CLIENT_SECRET?.trim() || null;
}

/** Google sign-in is offered only when both OAuth credentials are set. */
export function googleConfigured(): boolean {
  return Boolean(googleClientId() && googleClientSecret());
}

export function redditClientId(): string | null {
  return process.env.REDDIT_CLIENT_ID?.trim() || null;
}

export function redditClientSecret(): string | null {
  return process.env.REDDIT_CLIENT_SECRET?.trim() || null;
}

export function redditUserAgent(): string {
  return (
    process.env.REDDIT_USER_AGENT?.trim() ||
    "web:exile-board:0.1 (by /u/exileboard)"
  );
}

/** Reddit sign-in is offered only when both OAuth credentials are set. */
export function redditConfigured(): boolean {
  return Boolean(redditClientId() && redditClientSecret());
}

export function demoLoginAllowed(): boolean {
  return isDemoMode() || process.env.ALLOW_DEMO_LOGIN === "true";
}
