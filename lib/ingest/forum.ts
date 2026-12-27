import type { Category, Game } from "../types";
import type { IngestItem, RunError } from "./types";

/**
 * Polite fetcher for the official Path of Exile forum listing pages
 * (pathofexile.com/forum). There is no forum API; listing HTML carries
 * thread titles, authors, reply/view counts and last-post dates.
 * Volume is deliberately tiny (a few pages/day from the cron), requests are
 * spaced >=1s apart, and we identify ourselves with a descriptive UA.
 *
 * Board ids/slugs verified live 2026-12-27 from the forum index:
 * PoE2 Early Access Feedback 2213, EA Bug Reports 2214;
 * PoE1 Feedback "feedback", Bug Reports "bug-reports".
 * Listing URL: /forum/view-forum/{id-or-slug}, page 2+ appends /page/N.
 */

export interface ForumBoard {
  /** Forum id ("2213") or slug ("feedback") as used in the listing URL. */
  path: string;
  name: string;
  game: Game;
  /** Board-implied category; null = classify from the title (filter.ts). */
  category: Category | null;
  enabled: boolean;
}

export const BOARDS: ForumBoard[] = [
  { path: "2213", name: "PoE2 Early Access Feedback", game: "poe2", category: null, enabled: true },
  { path: "2214", name: "PoE2 Early Access Bug Reports", game: "poe2", category: "bugs", enabled: true },
  { path: "feedback", name: "PoE1 Feedback", game: "poe1", category: null, enabled: true },
  { path: "bug-reports", name: "PoE1 Bug Reports", game: "poe1", category: "bugs", enabled: true },
];

export const FORUM_USER_AGENT =
  "ExileBoardBot/0.1 (+https://exile-board-keatonding1997-6036s-projects.vercel.app)";

const FORUM_ORIGIN = "https://www.pathofexile.com";
const REQUEST_TIMEOUT_MS = 15_000;
const MIN_REQUEST_GAP_MS = 1_000;

function decodeEntities(text: string): string {
  return text
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n: string) => String.fromCodePoint(parseInt(n, 16)));
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]*>/g, " ")).replace(/\s+/g, " ").trim();
}

function parseCount(raw: string | undefined): number | null {
  if (!raw) return null;
  const n = Number(raw.replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

/**
 * Parse one forum listing page into ingest items. Pure (no I/O) so it can be
 * unit-tested against saved HTML. Sticky threads and staff-authored (_GGG)
 * threads are skipped — they are announcements/known-issue megathreads, not
 * individual reports.
 *
 * Row shape (verified 2026-12-27):
 *   <td class="thread"> <div class="title"><a href="/forum/view-thread/{id}">TITLE</a></div>
 *   <div class="postBy"><span class="profile-link ...">
 *     <a href="/account/view-profile/NAME-1234">NAME</a></span>
 *     <span class="post_date">, Dec 13, 2026, 8:32:44 PM</span></div>
 *   <td class="views"><strong>Replies:</strong>&nbsp;<span>N</span> Views:&nbsp;<span>M</span>
 *   <td class="last_post"> ... view-post link + date
 */
export function parseForumListing(html: string, board: ForumBoard): IngestItem[] {
  const items: IngestItem[] = [];
  // Split into table rows; only rows containing a thread cell are threads.
  const rows = html.split(/<tr[\s>]/i).slice(1);
  for (const row of rows) {
    if (!/class="[^"]*\bthread\b/.test(row)) continue;
    // Sticky rows carry a sticky flag (class or flag span) — skip them.
    if (/\bsticky\b/i.test(row)) continue;

    const titleMatch = row.match(
      /<div class="title">[\s\S]*?<a[^>]+href="\/forum\/view-thread\/(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/i,
    );
    if (!titleMatch) continue;
    const threadId = titleMatch[1];
    const title = stripTags(titleMatch[2]);
    if (!title) continue;

    const authorMatch = row.match(
      /href="\/account\/view-profile\/([^"]+)"[^>]*>([\s\S]*?)<\/a>/i,
    );
    const author = authorMatch ? stripTags(authorMatch[2]) : null;
    const profileName = authorMatch ? decodeURIComponent(authorMatch[1]) : "";
    // Staff accounts end in _GGG (display name and/or profile slug).
    if ((author && /_GGG$/i.test(author)) || /_GGG(?:-\d+)?$/i.test(profileName)) continue;

    // Real markup wraps Views in its own <div class="post-stat">, so match
    // the two counts independently rather than as one contiguous pattern.
    const replies = parseCount(
      row.match(/Replies:<\/strong>(?:&nbsp;|\s)*<span>([\d,]+)<\/span>/i)?.[1],
    );
    const views = parseCount(
      row.match(/Views:(?:&nbsp;|\s)*<span>([\d,]+)<\/span>/i)?.[1],
    );

    // Last-post cell: a view-post link plus a date string.
    let lastPostAt: string | null = null;
    const lastPostCell = row.match(/<td class="[^"]*last_post[^"]*">([\s\S]*?)(?:<\/td>|$)/i);
    if (lastPostCell) {
      const dateMatch = stripTags(lastPostCell[1]).match(
        /([A-Z][a-z]{2,8} \d{1,2}, \d{4}, \d{1,2}:\d{2}(?::\d{2})? [AP]M)/,
      );
      lastPostAt = dateMatch ? dateMatch[1] : null;
    }

    items.push({
      source: "forum",
      externalId: `thread:${threadId}`,
      url: `${FORUM_ORIGIN}/forum/view-thread/${threadId}`,
      title,
      author,
      game: board.game,
      category: board.category,
      engagement: { replies, views, lastPostAt, board: board.path },
    });
  }
  return items;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export interface FetchForumResult {
  items: IngestItem[];
  errors: RunError[];
}

/**
 * Fetch the first `maxPagesPerBoard` listing pages of each enabled board,
 * sequentially, >=1s between requests, 15s timeout each. A failing board or
 * page is collected into `errors` and never aborts the other boards.
 * Threads bumped across pages are de-duplicated by externalId (first wins).
 */
export async function fetchForumItems(
  opts: { maxPagesPerBoard?: number; boards?: ForumBoard[] } = {},
): Promise<FetchForumResult> {
  const maxPages = Math.max(1, Math.min(opts.maxPagesPerBoard ?? 2, 5));
  const boards = (opts.boards ?? BOARDS).filter((b) => b.enabled);
  const items: IngestItem[] = [];
  const errors: RunError[] = [];
  const seen = new Set<string>();
  let firstRequest = true;

  for (const board of boards) {
    for (let page = 1; page <= maxPages; page++) {
      if (!firstRequest) await sleep(MIN_REQUEST_GAP_MS);
      firstRequest = false;
      const url =
        page === 1
          ? `${FORUM_ORIGIN}/forum/view-forum/${board.path}`
          : `${FORUM_ORIGIN}/forum/view-forum/${board.path}/page/${page}`;
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": FORUM_USER_AGENT, Accept: "text/html" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          redirect: "follow",
        });
        if (!res.ok) {
          errors.push({
            message: `Forum board ${board.path} page ${page}: HTTP ${res.status}`,
            board: board.path,
            page,
          });
          break; // later pages of this board are unlikely to fare better
        }
        const html = await res.text();
        for (const item of parseForumListing(html, board)) {
          if (seen.has(item.externalId)) continue;
          seen.add(item.externalId);
          items.push(item);
        }
      } catch (err) {
        errors.push({
          message: `Forum board ${board.path} page ${page}: ${
            err instanceof Error ? err.message : "fetch failed"
          }`,
          board: board.path,
          page,
        });
        break;
      }
    }
  }
  return { items, errors };
}
