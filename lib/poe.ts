/**
 * Path of Exile OAuth — PLACEHOLDER / interface only.
 *
 * GGG's developer docs currently state: "We are currently unable to process
 * new applications." (checked 2026-12-26). So there is no client ID yet and
 * this module intentionally does not implement a live flow.
 *
 * When registration reopens, the plan is:
 *  1. Register a CONFIDENTIAL client (website with a secure backend).
 *     Redirect URIs must be HTTPS on a registered domain — no localhost,
 *     even for development, so register the production domain first.
 *  2. Request only the `account:profile` scope (basic profile info is all
 *     identity verification needs).
 *  3. Authorization Code flow with PKCE (S256):
 *       GET  https://www.pathofexile.com/oauth/authorize
 *            ?client_id=...&response_type=code&scope=account:profile
 *            &state=...&redirect_uri=https://<domain>/api/auth/poe/callback
 *            &code_challenge=...&code_challenge_method=S256
 *       POST https://www.pathofexile.com/oauth/token
 *            (code exchange; codes last 30 seconds; access tokens 28 days,
 *             refresh tokens 90 days, stored server-side only)
 *  4. On success, call upsertIdentityUser({ provider: "poe", ... }) — or, if
 *     the user is already signed in via Google/Reddit, insert an identities row
 *     linking the PoE account to the existing user and set
 *     users.poe_account_name. Votes already cast stay with that user, so
 *     linking cannot double-vote.
 *  5. Keep the footer disclaimer: "This product isn't affiliated with or
 *     endorsed by Grinding Gear Games in any way."
 *
 * Env vars reserved in .env.example: POE_OAUTH_CLIENT_ID / _CLIENT_SECRET.
 */

export const POE_OAUTH_STATUS = {
  registrationOpen: false,
  scope: "account:profile",
  clientType: "confidential",
  authorizeUrl: "https://www.pathofexile.com/oauth/authorize",
  tokenUrl: "https://www.pathofexile.com/oauth/token",
} as const;

export function poeOAuthConfigured(): boolean {
  return Boolean(
    process.env.POE_OAUTH_CLIENT_ID?.trim() && process.env.POE_OAUTH_CLIENT_SECRET?.trim(),
  );
}
