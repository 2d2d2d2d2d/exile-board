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

export function adminSteamIds(): Set<string> {
  return new Set(
    (process.env.ADMIN_STEAM_IDS ?? "")
      .split(",")
      .map((s) => s.trim())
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

export function demoLoginAllowed(): boolean {
  return isDemoMode() || process.env.ALLOW_DEMO_LOGIN === "true";
}
