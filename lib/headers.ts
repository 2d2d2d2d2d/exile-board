/**
 * Security response headers, applied to every route via next.config.ts.
 * Pure data (no Next imports) so the policy is unit-testable.
 *
 * CSP notes: the app loads no third-party scripts/styles/fonts/images.
 * Next.js injects inline bootstrap scripts and React inline styles, so
 * script-src/style-src need 'unsafe-inline' (no nonce plumbing yet).
 * 'unsafe-eval' is added in development only (React Refresh). The
 * Cloudflare Turnstile widget (when enabled) needs its script/frame/
 * connect origins. frame-ancestors 'none' + X-Frame-Options DENY stop
 * clickjacking; the site is never meant to be iframed.
 */
export function contentSecurityPolicy(isDev: boolean): string {
  const directives = [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ""} https://challenges.cloudflare.com`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "font-src 'self' data:",
    "connect-src 'self' https://challenges.cloudflare.com",
    "frame-src https://challenges.cloudflare.com",
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
  ];
  return directives.join("; ");
}

export function securityHeaders(isDev: boolean): { key: string; value: string }[] {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy(isDev) },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    },
  ];
}
