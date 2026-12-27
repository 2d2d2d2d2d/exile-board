/**
 * Pure curator-resolution logic, split from lib/store.ts so it can be
 * unit-tested without Supabase.
 *
 * Security context: the system curator ("Exile Board Curator") is an admin
 * resolved by display name for service-token auth. Resolving by name alone
 * is a name-squat -> admin hole: anyone could sign up with that display
 * name and be force-promoted. The real curator row is created by the
 * server and has NO identity rows, while every human account (Google /
 * email / Reddit / PoE) always has at least one. So a name match only
 * counts when the row has no identities; earliest such row wins (the
 * original curator). A squatter row is never selected or promoted — if
 * only squatters exist, the caller creates a fresh curator row.
 *
 * If migration 0006 has been applied and a manual identity
 * (provider='manual', provider_user_id='curator-agent') attached to the
 * curator, the store resolves via that identity first and this picker is
 * only the fallback for un-migrated databases.
 */

export interface CuratorCandidateRow {
  id: string;
  display_name: string;
  poe_account_name?: string | null;
  is_admin?: boolean | null;
  is_banned?: boolean | null;
  created_at?: string | null;
}

/**
 * Pick the curator row among same-named users. `identityUserIds` is the set
 * of user ids that have at least one identity row (human accounts).
 * Returns the earliest-created candidate with no identities, or null when
 * none qualifies (caller creates a new curator row).
 */
export function pickCuratorCandidate<T extends CuratorCandidateRow>(
  rows: readonly T[],
  identityUserIds: ReadonlySet<string>,
): T | null {
  const eligible = rows.filter((row) => !identityUserIds.has(row.id));
  if (eligible.length === 0) return null;
  return [...eligible].sort((a, b) =>
    String(a.created_at ?? "").localeCompare(String(b.created_at ?? "")),
  )[0];
}
