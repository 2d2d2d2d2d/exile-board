/**
 * Canonical-URL normalization — dedupe level 1, before any similarity
 * scoring or AI judging. The same forum/Reddit thread fetched twice
 * (different page suffix, tracking query, fragment, host casing, or a
 * re-import under a different external_id) must collapse to one item.
 *
 * Normalization: lowercase scheme+host, drop query and fragment, strip a
 * trailing `/page/N` segment (forum pagination), strip trailing slash.
 * Path case is preserved (thread slugs are case-sensitive on some
 * boards). Unparseable URLs fall back to trimmed lowercase.
 */
export function canonicalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase();
    const port = url.port ? `:${url.port}` : "";
    let path = url.pathname.replace(/\/page\/\d+\/?$/i, "");
    path = path.replace(/\/+$/, "");
    return `${url.protocol.toLowerCase()}//${host}${port}${path}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, "");
  }
}
