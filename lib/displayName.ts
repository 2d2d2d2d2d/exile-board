/**
 * Display-name hygiene.
 *
 * Author names are public, so they must never leak an email address or an
 * email local-part handle (e.g. "jane.doe.1997+admin"). Two layers:
 *  - Derivation: new Google/email users get their profile name when there
 *    is one, otherwise a non-identifying name derived from the email
 *    (first token only, or "Exile" + short hash) — never the full handle.
 *  - Display: any stored name that still looks like an email handle is
 *    masked at read time, so existing rows are covered without a migration.
 *
 * Reserved names (site roles / GGG) can never be claimed by a user:
 * derivation falls through to a safe alternative, email signup rejects a
 * reserved chosen name, and a stored reserved name is masked at display
 * time. This closes the curator name-squat path (see lib/curator.ts).
 */

export const CURATOR_DISPLAY_NAME = "Exile Board Curator";
export const ANONYMOUS_DISPLAY_NAME = "Anonymous Exile";

/** Names no user account may claim (compared after normalization). */
export const RESERVED_DISPLAY_NAMES: readonly string[] = [
  "Exile Board Curator",
  "Exile Board",
  "Admin",
  "Moderator",
  "GGG",
  "Grinding Gear Games",
];

/**
 * Normalize for reserved-name comparison: lowercase, strip diacritics and
 * everything that is not a letter/digit, so "exile-board_curator",
 * "ExileBoardCurator" and "EXILE BOARD CURATOR" all compare equal.
 */
export function normalizeDisplayName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const RESERVED_NORMALIZED = new Set(RESERVED_DISPLAY_NAMES.map(normalizeDisplayName));

export function isReservedDisplayName(name: string | null | undefined): boolean {
  if (!name) return false;
  const normalized = normalizeDisplayName(name);
  return normalized.length > 0 && RESERVED_NORMALIZED.has(normalized);
}

/** True when a name is (or looks like) an email address / local-part handle. */
export function looksLikeEmailHandle(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed) return false;
  if (trimmed.includes("@") || trimmed.includes("+")) return true;
  // Dotted lowercase segments with no spaces: "john.doe", "jane.doe.1997".
  // Real display names have spaces/capitals; game handles rarely use dots.
  if (/^[a-z0-9]+(?:\.[a-z0-9]+)+$/.test(trimmed)) return true;
  return false;
}

/**
 * Name to show publicly for a post author. Seeded/community cards are
 * always attributed to the curator role, whoever ran the import; other
 * email-like or reserved names collapse to a generic label so a squatter
 * can never appear as the curator/admin/GGG.
 */
export function publicAuthorName(
  storedName: string | null | undefined,
  opts: { isSeeded?: boolean; hasSources?: boolean } = {},
): string {
  if (opts.isSeeded) return CURATOR_DISPLAY_NAME;
  const name = (storedName ?? "").trim();
  if (!name) return ANONYMOUS_DISPLAY_NAME;
  if (isReservedDisplayName(name)) return ANONYMOUS_DISPLAY_NAME;
  if (looksLikeEmailHandle(name)) {
    return opts.hasSources ? CURATOR_DISPLAY_NAME : ANONYMOUS_DISPLAY_NAME;
  }
  return name;
}

function shortHash(input: string): string {
  // FNV-1a — stable, non-cryptographic; only used for a cosmetic suffix.
  let hash = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36).padStart(4, "0").slice(-4);
}

/**
 * Derive a safe display name from a provider profile name and/or email.
 * Profile name wins when present, not email-like and not reserved;
 * otherwise the first alphabetic token of the email local-part,
 * capitalised ("jane.doe+tag" -> "Jane"), unless that token is itself
 * reserved ("admin@…" must not become "Admin"); otherwise "Exile" + a
 * short hash of the email.
 */
export function deriveDisplayName(
  preferredName: string | null | undefined,
  email: string | null | undefined,
): string {
  const preferred = (preferredName ?? "").trim().slice(0, 40);
  if (preferred && !looksLikeEmailHandle(preferred) && !isReservedDisplayName(preferred)) {
    return preferred;
  }

  const normalizedEmail = (email ?? "").trim().toLowerCase();
  const localPart = normalizedEmail.split("@")[0] ?? "";
  const firstToken = (localPart.split(/[.+_-]/)[0] ?? "").replace(/[^a-z]/g, "");
  if (firstToken.length >= 2 && !isReservedDisplayName(firstToken)) {
    return firstToken.charAt(0).toUpperCase() + firstToken.slice(1);
  }
  if (normalizedEmail) return `Exile${shortHash(normalizedEmail)}`;
  return "Exile";
}
