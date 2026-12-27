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

/**
 * Supabase publishable (anon) key. Used server-side only, as the apikey for
 * Supabase Auth REST calls (email+password signup/login). It is not a secret
 * like the service-role key, but we never ship it to the browser either.
 */
export function supabasePublishableKey(): string | null {
  return (
    process.env.SUPABASE_PUBLISHABLE_KEY?.trim() ||
    process.env.SUPABASE_ANON_KEY?.trim() ||
    null
  );
}

/** Email+password accounts need the real Supabase project + publishable key. */
export function emailAuthConfigured(): boolean {
  return !isDemoMode() && Boolean(supabaseUrl() && supabasePublishableKey());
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

/** Bearer secret Vercel Cron sends to /api/cron/ingest. Unset = cron disabled
 *  (admin session can still trigger ingestion manually). */
export function cronSecret(): string | null {
  return process.env.CRON_SECRET?.trim() || null;
}

/** Service token for the queue-review curator agent: requests to
 *  /api/admin/* with a matching `x-admin-token` header act as the system
 *  curator user (lib/store.ts getOrCreateCuratorUser). Unset = header auth
 *  disabled; only signed-in admin sessions work. Never log the token. */
export function ingestAdminToken(): string | null {
  return process.env.INGEST_ADMIN_TOKEN?.trim() || null;
}

/** Optional LLM judge for the ambiguous dedupe band (lib/ingest/judge.ts).
 *  Any OpenAI-compatible chat-completions endpoint works. Unset key = judge
 *  disabled; ambiguous items simply stay in the review queue. */
export function aiJudgeApiKey(): string | null {
  return process.env.AI_JUDGE_API_KEY?.trim() || null;
}

export function aiJudgeBaseUrl(): string {
  return (process.env.AI_JUDGE_BASE_URL?.trim() || "https://api.openai.com/v1").replace(/\/$/, "");
}

export function aiJudgeModel(): string {
  return process.env.AI_JUDGE_MODEL?.trim() || "gpt-4o-mini";
}

export function aiJudgeConfigured(): boolean {
  return Boolean(aiJudgeApiKey());
}

/**
 * Ingestion engagement gate (lib/ingest/filter.ts): a fetched item only
 * queues as a new-card candidate when it clears these thresholds, so the
 * review queue stays signal instead of a firehose of 0-reply bug reports.
 * Auto-link / ambiguous matches to existing cards bypass the gate, as does
 * curated manual import. All values are env-tunable; invalid or negative
 * values fall back to the defaults.
 */
function ingestThreshold(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? Math.floor(value) : fallback;
}

export interface IngestGateThresholds {
  /** Forum: queue when replies >= this OR views >= minViews. */
  minReplies: number;
  minViews: number;
  /** Reddit: queue when score >= this OR comments >= minComments. */
  minScore: number;
  minComments: number;
  /** Max new candidates queued per ingestion run (highest engagement first). */
  maxQueuedPerRun: number;
}

export function ingestGateThresholds(): IngestGateThresholds {
  return {
    minReplies: ingestThreshold("INGEST_MIN_REPLIES", 5),
    minViews: ingestThreshold("INGEST_MIN_VIEWS", 1000),
    minScore: ingestThreshold("INGEST_MIN_SCORE", 100),
    minComments: ingestThreshold("INGEST_MIN_COMMENTS", 30),
    maxQueuedPerRun: ingestThreshold("INGEST_MAX_QUEUED_PER_RUN", 30),
  };
}
