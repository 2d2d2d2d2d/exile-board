import { NextResponse } from "next/server";
import { demoLoginAllowed, isDemoMode } from "@/lib/env";
import { setSessionCookie } from "@/lib/session";
import { originGuard } from "@/lib/requestGuard";
import { demoUser } from "@/lib/store";

export const dynamic = "force-dynamic";

/** Mock login for demo mode / previews. Disabled in real deployments. */
export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  if (!demoLoginAllowed()) {
    return NextResponse.json({ error: "Demo login is disabled" }, { status: 403 });
  }
  const user = demoUser();
  await setSessionCookie(user);
  return NextResponse.json({ user, demoMode: isDemoMode() });
}
