import { NextResponse } from "next/server";
import { demoLoginAllowed, googleConfigured, isDemoMode } from "@/lib/env";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getSessionUser();
  return NextResponse.json({
    user,
    demoMode: isDemoMode(),
    demoLoginAllowed: demoLoginAllowed(),
    providers: { google: googleConfigured() },
  });
}
