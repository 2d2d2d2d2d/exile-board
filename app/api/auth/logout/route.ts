import { NextResponse } from "next/server";
import { originGuard } from "@/lib/requestGuard";
import { clearSessionCookie } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const crossSite = originGuard(req);
  if (crossSite) return crossSite;
  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
