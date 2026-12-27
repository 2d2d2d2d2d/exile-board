import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { emailAuthConfigured } from "@/lib/env";
import { signInWithEmail } from "@/lib/emailAuth";
import {
  authErrorResponse,
  checkRateLimit,
  jsonError,
  parseEmail,
  readJsonBody,
} from "@/lib/emailAuthHttp";
import { setSessionCookie } from "@/lib/session";
import { upsertIdentityUser } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  if (!emailAuthConfigured()) {
    return jsonError(503, "Email sign-in is not configured yet.", "not_configured");
  }
  const limited = checkRateLimit(req, "email-login", 10, 15 * 60 * 1000);
  if (limited) return limited;

  const body = await readJsonBody(req);
  const email = parseEmail(body?.email);
  // No minimum-length check on login: existing passwords predate our policy
  // (and the generic error must not hint at anything).
  const password = typeof body?.password === "string" ? body.password : null;
  if (!email || !password) {
    return jsonError(401, "Email or password is incorrect.", "invalid_credentials");
  }

  try {
    const profile = await signInWithEmail(email, password);
    const user = await upsertIdentityUser({
      provider: "email",
      providerUserId: profile.id,
      displayName: profile.displayName,
      email: profile.email,
    });
    await setSessionCookie(user);
    return NextResponse.json({ user });
  } catch (err) {
    return authErrorResponse(err, "email login");
  }
}
