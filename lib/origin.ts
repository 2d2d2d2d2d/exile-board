/**
 * CSRF defense-in-depth for state-changing requests: when an Origin header
 * is present it must match the request host. Browsers always send Origin
 * on cross-site POSTs (and same-site fetch POSTs), so a mismatch means a
 * cross-site request riding the session cookie — reject it. Requests with
 * no Origin header (curl, the curator service-token client, Vercel Cron)
 * are allowed: they are not browser requests and carry their own auth.
 * SameSite=Lax cookies are the first line; this is the second.
 */
export function isOriginAllowed(headers: {
  origin: string | null;
  host: string | null;
}): boolean {
  const origin = headers.origin?.trim();
  if (!origin) return true;
  const host = headers.host?.trim().toLowerCase();
  if (!host) return false;
  let originHost: string;
  try {
    originHost = new URL(origin).host.toLowerCase();
  } catch {
    return false;
  }
  return originHost === host;
}
