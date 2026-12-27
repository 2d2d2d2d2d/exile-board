import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { emailAuthConfigured } from "@/lib/env";
import { resendConfirmation } from "@/lib/emailAuth";
import {
  authErrorResponse,
  checkRateLimit,
  jsonError,
  parseEmail,
  readJsonBody,
} from "@/lib/emailAuthHttp";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  if (!emailAuthConfigured()) {
    return jsonError(503, "Email sign-in is not configured yet.", "not_configured");
  }
  const limited = checkRateLimit(req, "email-resend", 3, 60 * 60 * 1000);
  if (limited) return limited;

  const body = await readJsonBody(req);
  const email = parseEmail(body?.email);
  if (!email) return jsonError(400, "Please enter a valid email address.");

  try {
    await resendConfirmation(email);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return authErrorResponse(err, "email resend");
  }
}
