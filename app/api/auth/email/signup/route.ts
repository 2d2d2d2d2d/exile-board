import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { isReservedDisplayName } from "@/lib/displayName";
import { emailAuthConfigured } from "@/lib/env";
import { signUpWithEmail } from "@/lib/emailAuth";
import {
  authErrorResponse,
  checkRateLimit,
  jsonError,
  parseDisplayName,
  parseEmail,
  parsePassword,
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
  const limited = checkRateLimit(req, "email-signup", 5, 60 * 60 * 1000);
  if (limited) return limited;

  const body = await readJsonBody(req);
  const email = parseEmail(body?.email);
  const password = parsePassword(body?.password);
  const displayName = parseDisplayName(body?.displayName);
  if (!email) return jsonError(400, "Please enter a valid email address.");
  if (!password) return jsonError(400, "Password must be at least 10 characters.");
  if (!displayName) return jsonError(400, "Display name must be 2–40 characters.");
  if (isReservedDisplayName(displayName)) {
    return jsonError(400, "That display name is reserved — please pick another.");
  }

  try {
    const result = await signUpWithEmail(email, password, displayName);
    if (result.kind === "signed-in") {
      // Supabase "Confirm email" is off, so signup returned a session.
      const user = await upsertIdentityUser({
        provider: "email",
        providerUserId: result.profile.id,
        displayName: result.profile.displayName,
        email: result.profile.email,
      });
      await setSessionCookie(user);
      return NextResponse.json({ ok: true, needsConfirmation: false, user });
    }
    // Confirmation link is on its way (or the email was already registered —
    // same generic answer either way, no account enumeration).
    return NextResponse.json({ ok: true, needsConfirmation: true });
  } catch (err) {
    return authErrorResponse(err, "email signup");
  }
}
