import { AdminQueue } from "@/components/AdminQueue";
import { isDemoMode } from "@/lib/env";
import { getSessionUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export default async function AdminQueuePage() {
  const user = await getSessionUser();

  return (
    <div>
      <h1>Ingestion review queue</h1>
      {isDemoMode() ? (
        <p className="notice">
          The review queue is unavailable in demo mode. Community ingestion
          (Reddit / official forum threads staged for review) needs the real
          database — configure Supabase and sign in as an admin to review
          queued items here.
        </p>
      ) : !user ? (
        <p className="notice">
          Sign in with an admin account to review queued community threads.
        </p>
      ) : !user.isAdmin ? (
        <p className="notice">
          Admin access is required to review the ingestion queue. You are
          signed in as {user.displayName}, which is not an admin account.
        </p>
      ) : (
        <AdminQueue />
      )}
    </div>
  );
}
