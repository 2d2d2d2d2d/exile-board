import { NextResponse } from "next/server";
import { POE_OAUTH_STATUS, poeOAuthConfigured } from "@/lib/poe";

export const dynamic = "force-dynamic";

/**
 * PoE OAuth placeholder. GGG registration is currently closed, so there is
 * no client ID and no live flow yet. See lib/poe.ts for the integration plan.
 */
export async function GET() {
  return NextResponse.json(
    {
      error:
        "Path of Exile account login is not available yet: GGG OAuth application registration is currently closed. Sign in with Google for now; PoE account linking will be added when registration reopens.",
      registrationOpen: POE_OAUTH_STATUS.registrationOpen,
      configured: poeOAuthConfigured(),
      plannedScope: POE_OAUTH_STATUS.scope,
    },
    { status: 501 },
  );
}
