import { NextResponse } from "next/server";
import { isOriginAllowed } from "./origin";

/**
 * Origin check for state-changing POST routes (see lib/origin.ts).
 * Returns a 403 response when the Origin header is present and does not
 * match the request host, else null. Header-less clients (curl, service
 * token, cron) pass.
 */
export function originGuard(req: Request): NextResponse | null {
  const host =
    req.headers.get("host") ??
    (() => {
      try {
        return new URL(req.url).host;
      } catch {
        return null;
      }
    })();
  if (isOriginAllowed({ origin: req.headers.get("origin"), host })) return null;
  return NextResponse.json({ error: "Cross-site request rejected" }, { status: 403 });
}
