import { createHash } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isCategory, isGame } from "../constants";
import { aiJudgeConfigured, ingestGateThresholds, isDemoMode } from "../env";
import { getSupabase } from "../supabase";
import { getOrCreateCuratorUser } from "../store";
import type { Category, Game, SessionUser } from "../types";
import {
  AMBIGUOUS_THRESHOLD,
  AUTO_LINK_THRESHOLD,
  CLUSTER_THRESHOLD,
  clusterBatch,
  engagementScore,
  normalizeTitle,
  scoreAgainstPosts,
  tokenJaccard,
} from "./dedupe";
import { canonicalizeUrl } from "./canonical";
import { sanitizeEngagement } from "./engagement";
import { LOW_SIGNAL_REASON, classify, passesEngagementGate } from "./filter";
import { judgeAmbiguous, type JudgeVerdict } from "./judge";
import {
  IngestError,
  NotConfiguredError,
  isIngestSource,
  type CandidatePost,
  type IngestItem,
  type RunError,
  type RunSummary,
  type SourceItemRow,
  type SourceItemState,
} from "./types";

/**
 * Ingestion pipeline: cluster -> filter -> dedupe -> link or queue.
 * NEVER auto-publishes: new candidates wait in the admin review queue
 * (state 'queued') until a human approves them into seeded cards.
 * Dedupe level 1 is canonical URL (canonical.ts): an item whose normalized
 * URL already exists in post_sources, or in source_items as
 * linked/queued/published, is the same thread — engagement is refreshed
 * and no new queue entry is created, even under a different external_id.
 * That runs before clustering/similarity/AI judging. Level 0 remains
 * unique(source, external_id) on source_items and post_sources, which
 * makes re-runs idempotent; terminal states (linked/published/rejected) are
 * preserved and only engagement/metadata is refreshed. The one exception
 * is low_signal rejections (below the engagement gate / queue-cap
 * overflow): those are re-evaluated every run so a thread whose
 * engagement grows can still queue. New-card candidates must clear the
 * engagement gate (filter.ts) and a per-run queue cap, highest
 * engagement first; auto-link/ambiguous matches bypass both.
 */

const MAX_JUDGE_CALLS_PER_RUN = 20;
/** Below the ambiguous band, still show the nearest card in the queue when
 *  it is at least this close, so an admin can link manually. */
const QUEUE_CANDIDATE_FLOOR = 0.4;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function requireSupabase(): SupabaseClient {
  const sb = getSupabase();
  if (isDemoMode() || !sb) throw new NotConfiguredError();
  return sb;
}

function contentHash(item: IngestItem): string {
  return createHash("sha256")
    .update([item.source, item.externalId, item.url, item.title, item.bodyExcerpt ?? ""].join("\n"))
    .digest("hex");
}

/**
 * Insert or refresh a source_items row. On conflict only metadata columns
 * are updated — state/matched_post_id/match_score/judge_verdict/fetched_at
 * are preserved, so a re-seen thread never loses its review outcome.
 */
export async function upsertSourceItem(
  sb: SupabaseClient,
  item: IngestItem,
  category: Category | null,
): Promise<SourceItemRow> {
  const { data, error } = await sb
    .from("source_items")
    .upsert(
      {
        source: item.source,
        external_id: item.externalId,
        url: item.url,
        title: item.title,
        body_excerpt: item.bodyExcerpt ?? null,
        author: item.author ?? null,
        game: item.game,
        category,
        engagement: item.engagement ?? {},
        content_hash: contentHash(item),
        updated_at: new Date().toISOString(),
      },
      { onConflict: "source,external_id" },
    )
    .select("*")
    .single();
  if (error) throw new Error(`source_items upsert failed: ${error.message}`);
  return data as SourceItemRow;
}

interface SourceFields {
  source: IngestItem["source"];
  externalId: string;
  url: string;
  title: string | null;
  author: string | null;
  engagement: Record<string, unknown>;
}

async function upsertPostSource(
  sb: SupabaseClient,
  postId: string,
  fields: SourceFields,
): Promise<void> {
  const { error } = await sb.from("post_sources").upsert(
    {
      post_id: postId,
      source: fields.source,
      external_id: fields.externalId,
      url: fields.url,
      title: fields.title,
      author: fields.author,
      engagement: fields.engagement,
      last_seen_at: new Date().toISOString(),
      // first_seen_at omitted: DB default on insert, preserved on conflict.
    },
    { onConflict: "source,external_id" },
  );
  if (error) throw new Error(`post_sources upsert failed: ${error.message}`);
}

async function updateSourceItem(
  sb: SupabaseClient,
  id: string,
  patch: Partial<{
    state: SourceItemState;
    matched_post_id: string | null;
    match_score: number | null;
    judge_verdict: Record<string, unknown> | null;
    category: Category | null;
  }>,
): Promise<SourceItemRow> {
  const { data, error } = await sb
    .from("source_items")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw new Error(`source_items update failed: ${error.message}`);
  return data as SourceItemRow;
}

/**
 * Attach a staged item to an existing card as a source link and mark the
 * item linked (or published, when the card was just created from it).
 * An explicit admin link moves the source if it was attached elsewhere.
 */
export async function linkSourceToPost(
  itemRow: SourceItemRow,
  postId: string,
  opts: {
    score?: number | null;
    verdict?: JudgeVerdict | Record<string, unknown> | null;
    state?: "linked" | "published";
  } = {},
): Promise<SourceItemRow> {
  const sb = requireSupabase();
  const { data: post, error: postError } = await sb
    .from("posts")
    .select("id")
    .eq("id", postId)
    .maybeSingle();
  if (postError) throw new Error(`post lookup failed: ${postError.message}`);
  if (!post) throw new IngestError("Target post not found", 404);

  await upsertPostSource(sb, postId, {
    source: itemRow.source,
    externalId: itemRow.external_id,
    url: itemRow.url,
    title: itemRow.title,
    author: itemRow.author,
    engagement: itemRow.engagement ?? {},
  });
  return updateSourceItem(sb, itemRow.id, {
    state: opts.state ?? "linked",
    matched_post_id: postId,
    ...(opts.score !== undefined ? { match_score: opts.score } : {}),
    ...(opts.verdict !== undefined
      ? { judge_verdict: opts.verdict as Record<string, unknown> | null }
      : {}),
  });
}

/* ------------------------------------------------------------- seeded posts */

export interface CreateSeededPostInput {
  game: Game;
  category: Category;
  title: string;
  description: string;
  tags?: string[];
}

export function normalizeTags(tags: unknown): string[] {
  if (!Array.isArray(tags)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    if (typeof raw !== "string") continue;
    const tag = raw.trim().slice(0, 40);
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
    if (out.length >= 8) break;
  }
  return out;
}

export function validateCardFields(input: {
  game: unknown;
  category: unknown;
  title: unknown;
  description: unknown;
}): { game: Game; category: Category; title: string; description: string } {
  if (!isGame(input.game as string)) throw new IngestError("game must be poe1 or poe2");
  if (!isCategory(input.category as string)) throw new IngestError("invalid category");
  const title = typeof input.title === "string" ? input.title.trim() : "";
  const description = typeof input.description === "string" ? input.description.trim() : "";
  if (title.length < 10 || title.length > 140) {
    throw new IngestError("Title must be 10-140 characters");
  }
  if (description.length < 20 || description.length > 5000) {
    throw new IngestError("Description must be 20-5000 characters");
  }
  return {
    game: input.game as Game,
    category: input.category as Category,
    title,
    description,
  };
}

/**
 * Create a seeded/curated card (posts.is_seeded = true). Always authored
 * by the system curator user ("Exile Board Curator"), whether the import
 * ran via curator token or a signed-in admin session — the admin's own
 * account name never appears on community cards. The admin must still be
 * a real database user — demo sessions cannot trigger seeding.
 */
export async function createSeededPost(
  admin: SessionUser,
  input: CreateSeededPostInput,
): Promise<{ id: string; game: Game; category: Category; title: string }> {
  const sb = requireSupabase();
  const fields = validateCardFields(input);
  if (!UUID_RE.test(admin.id)) {
    throw new IngestError(
      "Seeded posts need a real admin account session (demo session cannot author cards)",
      503,
    );
  }
  const curator = await getOrCreateCuratorUser();

  const { data, error } = await sb
    .from("posts")
    .insert({ ...fields, author_id: curator.id, status: "open", is_seeded: true })
    .select("id,game,category,title")
    .single();
  if (error) throw new Error(`Failed to create seeded post: ${error.message}`);
  const postId = data.id as string;

  const tags = normalizeTags(input.tags);
  if (tags.length > 0) {
    const { data: tagRows, error: tagError } = await sb
      .from("tags")
      .upsert(
        tags.map((name) => ({ name })),
        { onConflict: "name" },
      )
      .select("id,name");
    if (tagError) throw new Error(`Failed to save tags: ${tagError.message}`);
    const links = (tagRows ?? []).map((t) => ({ post_id: postId, tag_id: t.id as string }));
    if (links.length > 0) {
      const { error: linkError } = await sb
        .from("post_tags")
        .upsert(links, { onConflict: "post_id,tag_id", ignoreDuplicates: true });
      if (linkError) throw new Error(`Failed to link tags: ${linkError.message}`);
    }
  }
  return { id: postId, game: fields.game, category: fields.category, title: fields.title };
}

/* ---------------------------------------------------------------- pipeline */

interface ClusterEntry {
  item: IngestItem;
  row: SourceItemRow;
}

async function findExactSourcePost(
  sb: SupabaseClient,
  item: IngestItem,
): Promise<string | null> {
  const { data, error } = await sb
    .from("post_sources")
    .select("post_id")
    .eq("source", item.source)
    .eq("external_id", item.externalId)
    .maybeSingle();
  if (error) throw new Error(`post_sources lookup failed: ${error.message}`);
  return (data?.post_id as string | undefined) ?? null;
}

interface CanonicalPostSource {
  postId: string;
  source: string;
  externalId: string;
}

/**
 * Preload canonical-URL maps for dedupe level 1: every post_sources URL,
 * and source_items URLs already linked/queued/published. Tables are small
 * (thousands of rows), so in-memory normalized comparison is fine and
 * avoids a normalized-url column/migration.
 */
async function loadCanonicalMaps(sb: SupabaseClient): Promise<{
  postSources: Map<string, CanonicalPostSource>;
  sourceItems: Map<string, SourceItemRow>;
}> {
  const postSources = new Map<string, CanonicalPostSource>();
  const { data: psRows, error: psError } = await sb
    .from("post_sources")
    .select("post_id, source, external_id, url")
    .limit(5000);
  if (psError) throw new Error(`post_sources canonical lookup failed: ${psError.message}`);
  for (const row of psRows ?? []) {
    postSources.set(canonicalizeUrl(row.url as string), {
      postId: row.post_id as string,
      source: row.source as string,
      externalId: row.external_id as string,
    });
  }
  const sourceItems = new Map<string, SourceItemRow>();
  const { data: siRows, error: siError } = await sb
    .from("source_items")
    .select("*")
    .in("state", ["linked", "queued", "published"])
    .limit(5000);
  if (siError) throw new Error(`source_items canonical lookup failed: ${siError.message}`);
  for (const row of (siRows ?? []) as SourceItemRow[]) {
    const key = canonicalizeUrl(row.url);
    // Prefer linked/published over queued if duplicates somehow exist.
    const prev = sourceItems.get(key);
    if (!prev || (prev.state === "queued" && row.state !== "queued")) {
      sourceItems.set(key, row);
    }
  }
  return { postSources, sourceItems };
}

/** Refresh engagement on an existing post_sources row (canonical dup). */
async function refreshPostSourceEngagement(
  sb: SupabaseClient,
  existing: CanonicalPostSource,
  item: IngestItem,
): Promise<void> {
  const { error } = await sb
    .from("post_sources")
    .update({
      engagement: item.engagement ?? {},
      last_seen_at: new Date().toISOString(),
    })
    .eq("source", existing.source)
    .eq("external_id", existing.externalId);
  if (error) throw new Error(`post_sources engagement refresh failed: ${error.message}`);
}

/** True when a rejected row was rejected only for low engagement / queue
 *  cap — those re-enter the pipeline on later runs instead of staying
 *  terminally rejected. */
function isLowSignalRejection(row: SourceItemRow): boolean {
  return (
    row.state === "rejected" &&
    row.judge_verdict?.filterReason === LOW_SIGNAL_REASON
  );
}

/**
 * Run one ingestion batch. Throws NotConfiguredError in demo mode.
 * `fetchErrors` lets the cron fold forum-fetch failures into the run record.
 * `bypassEngagementGate` is for curated manual import: a human already
 * picked those items, so the gate and per-run queue cap don't apply.
 */
export async function runIngestion(
  items: IngestItem[],
  sourceLabel: string,
  opts: { fetchErrors?: RunError[]; bypassEngagementGate?: boolean } = {},
): Promise<RunSummary> {
  const sb = requireSupabase();
  const summary: RunSummary = {
    runId: null,
    source: sourceLabel,
    fetched: items.length,
    linked: 0,
    queued: 0,
    published: 0,
    rejected: 0,
    errors: [...(opts.fetchErrors ?? [])],
  };

  const { data: run, error: runError } = await sb
    .from("ingestion_runs")
    .insert({ source: sourceLabel, fetched: items.length })
    .select("id")
    .single();
  if (runError) throw new Error(`ingestion_runs insert failed: ${runError.message}`);
  summary.runId = run.id as string;

  let judgeBudget = MAX_JUDGE_CALLS_PER_RUN;
  const thresholds = ingestGateThresholds();
  let newQueuedThisRun = 0;

  // Dedupe level 1 — canonical URL, before clustering/similarity/judging.
  // Same normalized URL already linked/queued/published = same thread:
  // refresh engagement, count its existing outcome, create nothing new.
  // Within-batch canonical duplicates collapse to the highest-engagement
  // copy. Same (source, external_id) re-runs fall through to the normal
  // idempotent path below.
  const canonical = await loadCanonicalMaps(sb);
  const byCanonical = new Map<string, IngestItem>();
  for (const item of items) {
    const key = canonicalizeUrl(item.url);
    const prev = byCanonical.get(key);
    if (!prev || engagementScore(item) > engagementScore(prev)) {
      byCanonical.set(key, item);
    }
  }
  const freshItems: IngestItem[] = [];
  for (const item of byCanonical.values()) {
    const key = canonicalizeUrl(item.url);
    const existingSource = canonical.postSources.get(key);
    if (
      existingSource &&
      !(existingSource.source === item.source && existingSource.externalId === item.externalId)
    ) {
      await refreshPostSourceEngagement(sb, existingSource, item);
      summary.linked++;
      continue;
    }
    const existingItem = canonical.sourceItems.get(key);
    if (
      existingItem &&
      !(existingItem.source === item.source && existingItem.external_id === item.externalId)
    ) {
      const { error } = await sb
        .from("source_items")
        .update({ engagement: item.engagement ?? {}, updated_at: new Date().toISOString() })
        .eq("id", existingItem.id);
      if (error) throw new Error(`source_items engagement refresh failed: ${error.message}`);
      summary[existingItem.state === "published" ? "published" : existingItem.state === "linked" ? "linked" : "queued"]++;
      continue;
    }
    freshItems.push(item);
  }

  // Highest-engagement clusters first, so the per-run queue cap keeps the
  // strongest candidates and overflows the weakest.
  const clusters = clusterBatch(freshItems).sort(
    (a, b) =>
      Math.max(...b.map(engagementScore)) - Math.max(...a.map(engagementScore)),
  );

  for (const cluster of clusters) {
    try {
      // Stage every item first (preserving terminal states), then decide.
      const entries: ClusterEntry[] = [];
      for (const item of cluster) {
        const row = await upsertSourceItem(sb, item, classify(item).category);
        entries.push({ item, row });
      }

      const active: ClusterEntry[] = [];
      for (const entry of entries) {
        const { item, row } = entry;
        if (
          row.state === "linked" ||
          row.state === "published" ||
          (row.state === "rejected" && !isLowSignalRejection(row))
        ) {
          // Terminal: refresh the source link's engagement, keep the outcome.
          // Low-signal rejections fall through and are re-evaluated with the
          // freshly fetched engagement.
          if (row.state !== "rejected" && row.matched_post_id) {
            await upsertPostSource(sb, row.matched_post_id, {
              source: item.source,
              externalId: item.externalId,
              url: item.url,
              title: item.title,
              author: item.author ?? null,
              engagement: item.engagement ?? {},
            });
          }
          summary[row.state === "published" ? "published" : row.state]++;
          continue;
        }
        // Exact source already attached to a card (e.g. via seeding).
        const exactPostId = await findExactSourcePost(sb, item);
        if (exactPostId) {
          await linkSourceToPost(row, exactPostId);
          summary.linked++;
          continue;
        }
        active.push(entry);
      }
      if (active.length === 0) continue;

      // Representative = highest engagement; siblings share its outcome.
      active.sort((a, b) => engagementScore(b.item) - engagementScore(a.item));
      const rep = active[0];
      const classification = classify(rep.item);

      if (!classification.keep) {
        for (const entry of active) {
          await updateSourceItem(sb, entry.row.id, {
            state: "rejected",
            matched_post_id: null,
            match_score: null,
            judge_verdict: { filterReason: classification.reason },
          });
          summary.rejected++;
        }
        continue;
      }

      const candidates = await scoreAgainstPosts(sb, {
        game: rep.item.game,
        title: rep.item.title,
        category: classification.category,
      });
      const best = candidates[0];

      if (best && best.score >= AUTO_LINK_THRESHOLD) {
        for (const entry of active) {
          await linkSourceToPost(entry.row, best.post.id, { score: best.score });
          summary.linked++;
        }
        continue;
      }

      if (best && best.score >= AMBIGUOUS_THRESHOLD) {
        let verdict: JudgeVerdict | null = null;
        if (judgeBudget > 0 && aiJudgeConfigured()) {
          judgeBudget--;
          verdict = await judgeAmbiguous(rep.item, best.post);
        }
        if (verdict?.sameIssue && verdict.confidence >= 0.8) {
          for (const entry of active) {
            await linkSourceToPost(entry.row, best.post.id, {
              score: best.score,
              verdict,
            });
            summary.linked++;
          }
        } else {
          for (const entry of active) {
            await updateSourceItem(sb, entry.row.id, {
              state: "queued",
              matched_post_id: best.post.id,
              match_score: best.score,
              judge_verdict: verdict as Record<string, unknown> | null,
            });
            summary.queued++;
          }
        }
        continue;
      }

      // New candidate: engagement gate + per-run queue cap, then queue for
      // review (never auto-publish). Auto-link/ambiguous branches above
      // bypass both. A cluster passes the gate if any member clears it.
      const gateBypassed = opts.bypassEngagementGate || rep.item.source === "manual";
      const gatePass =
        gateBypassed ||
        active.some((entry) => passesEngagementGate(entry.item, thresholds).pass);
      // active is engagement-sorted, so the cap keeps the strongest items.
      const queueSlots = gateBypassed
        ? active.length
        : Math.max(0, thresholds.maxQueuedPerRun - newQueuedThisRun);
      for (const [index, entry] of active.entries()) {
        if (!gatePass || index >= queueSlots) {
          await updateSourceItem(sb, entry.row.id, {
            state: "rejected",
            matched_post_id: best && best.score >= QUEUE_CANDIDATE_FLOOR ? best.post.id : null,
            match_score: best?.score ?? null,
            judge_verdict: {
              filterReason: LOW_SIGNAL_REASON,
              detail: gatePass ? "queue_cap" : "below_engagement_gate",
            },
          });
          summary.rejected++;
          continue;
        }
        await updateSourceItem(sb, entry.row.id, {
          state: "queued",
          matched_post_id: best && best.score >= QUEUE_CANDIDATE_FLOOR ? best.post.id : null,
          match_score: best?.score ?? null,
          judge_verdict: null,
        });
        summary.queued++;
        newQueuedThisRun++;
      }
    } catch (err) {
      summary.errors.push({
        message: err instanceof Error ? err.message : "cluster processing failed",
        externalId: cluster[0]?.externalId,
      });
    }
  }

  const { error: finishError } = await sb
    .from("ingestion_runs")
    .update({
      finished_at: new Date().toISOString(),
      fetched: summary.fetched,
      linked: summary.linked,
      queued: summary.queued,
      published: summary.published,
      rejected: summary.rejected,
      errors: summary.errors,
    })
    .eq("id", summary.runId);
  if (finishError) {
    summary.errors.push({ message: `ingestion_runs update failed: ${finishError.message}` });
  }
  return summary;
}

/* ------------------------------------------------------------ queue actions */

export async function getSourceItem(id: string): Promise<SourceItemRow> {
  const sb = requireSupabase();
  const { data, error } = await sb.from("source_items").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error(`source_items lookup failed: ${error.message}`);
  if (!data) throw new IngestError("Queue item not found", 404);
  return data as SourceItemRow;
}

export interface ApproveInput {
  title?: string;
  description?: string;
  category?: Category;
  tags?: string[];
}

function defaultDescription(item: SourceItemRow): string {
  const excerpt = item.body_excerpt?.trim() ?? "";
  const sourceNote = `Community-reported issue imported from ${item.source}: ${item.url}`;
  if (excerpt.length >= 20) {
    // Keep the excerpt but always attribute the source thread.
    return `${excerpt.slice(0, 4700)}\n\n${sourceNote}`.slice(0, 5000);
  }
  return (
    `Community-reported issue: "${item.title}". ` +
    `Original report: ${item.url} — details to be filled in by curators ` +
    `from the linked source thread.`
  ).slice(0, 5000);
}

function defaultTitle(item: SourceItemRow): string {
  const title = normalizeTitle(item.title);
  if (title.length > 140) return `${title.slice(0, 137).trimEnd()}...`;
  if (title.length < 10) return `${title} (community report)`.slice(0, 140);
  return title;
}

/**
 * Approve a queued item as a new seeded card. Other queued items that
 * cluster with it (same game, token Jaccard >= CLUSTER_THRESHOLD) are
 * linked to the new card as additional sources instead of lingering in
 * the queue as duplicates.
 */
export async function approveQueueItem(
  admin: SessionUser,
  itemId: string,
  input: ApproveInput = {},
): Promise<{ postId: string; item: SourceItemRow; linkedSiblings: number }> {
  const sb = requireSupabase();
  const item = await getSourceItem(itemId);
  if (item.state !== "queued" && item.state !== "new") {
    throw new IngestError(`Item is already ${item.state}`, 409);
  }
  const post = await createSeededPost(admin, {
    game: item.game,
    category: input.category ?? item.category ?? classify(item).category,
    title: input.title?.trim() || defaultTitle(item),
    description: input.description?.trim() || defaultDescription(item),
    tags: input.tags,
  });
  const updated = await linkSourceToPost(item, post.id, { state: "published" });

  let linkedSiblings = 0;
  const { data: queued, error } = await sb
    .from("source_items")
    .select("*")
    .eq("state", "queued")
    .eq("game", item.game)
    .neq("id", item.id)
    .limit(200);
  if (!error) {
    const normalized = normalizeTitle(item.title);
    for (const other of (queued ?? []) as SourceItemRow[]) {
      const score = tokenJaccard(normalized, normalizeTitle(other.title));
      if (score >= CLUSTER_THRESHOLD) {
        await linkSourceToPost(other, post.id, { score });
        linkedSiblings++;
      }
    }
  }
  return { postId: post.id, item: updated, linkedSiblings };
}

export async function linkQueueItem(
  itemId: string,
  postId: string,
): Promise<{ postId: string; item: SourceItemRow }> {
  const item = await getSourceItem(itemId);
  if (item.state === "published") {
    throw new IngestError("Item already published as its own card", 409);
  }
  const updated = await linkSourceToPost(item, postId);
  return { postId, item: updated };
}

export async function rejectQueueItem(itemId: string): Promise<{ item: SourceItemRow }> {
  const sb = requireSupabase();
  const item = await getSourceItem(itemId);
  if (item.state === "published" || item.state === "linked") {
    throw new IngestError(`Item is already ${item.state}`, 409);
  }
  // Explicit admin rejection is terminal (unlike low_signal): overwrite any
  // low-signal verdict so later runs don't resurrect the item.
  const updated = await updateSourceItem(sb, item.id, {
    state: "rejected",
    judge_verdict: { filterReason: "admin_reject" },
  });
  return { item: updated };
}

export interface BulkRejectInput {
  /** Reject every queued item (terminal admin rejection). */
  all?: boolean;
  /** Reject queued forum items with replies < belowReplies AND
   *  views < belowViews (either bound optional). These are marked
   *  low_signal, so they re-queue if engagement later crosses the gate. */
  belowReplies?: number;
  belowViews?: number;
}

/**
 * Bulk-clear the review queue backlog. Threshold mode only touches forum
 * items below both bounds (missing engagement counts as 0) and marks them
 * low_signal (non-terminal); `all` rejects everything queued terminally.
 * Returns how many items were rejected and how many remain queued.
 */
export async function bulkRejectQueue(
  input: BulkRejectInput,
): Promise<{ rejected: number; remaining: number }> {
  const sb = requireSupabase();
  const { data, error } = await sb
    .from("source_items")
    .select("*")
    .eq("state", "queued")
    .limit(1000);
  if (error) throw new Error(`queue lookup failed: ${error.message}`);
  const rows = (data ?? []) as SourceItemRow[];

  const num = (row: SourceItemRow, key: string): number => {
    const value = row.engagement?.[key];
    return typeof value === "number" && Number.isFinite(value) ? value : 0;
  };
  const targets = input.all
    ? rows
    : rows.filter(
        (row) =>
          row.source === "forum" &&
          (input.belowReplies === undefined || num(row, "replies") < input.belowReplies) &&
          (input.belowViews === undefined || num(row, "views") < input.belowViews),
      );

  if (targets.length > 0) {
    const { error: updateError } = await sb
      .from("source_items")
      .update({
        state: "rejected",
        judge_verdict: input.all
          ? { filterReason: "admin_bulk_reject" }
          : { filterReason: LOW_SIGNAL_REASON, detail: "bulk_below_threshold" },
        updated_at: new Date().toISOString(),
      })
      .in(
        "id",
        targets.map((row) => row.id),
      );
    if (updateError) throw new Error(`bulk reject failed: ${updateError.message}`);
  }
  return { rejected: targets.length, remaining: rows.length - targets.length };
}

/** Queue item as returned to the admin UI: snake_case row + camelCase aliases. */
export function serializeSourceItem(
  row: SourceItemRow,
  candidate: CandidatePost | null,
): Record<string, unknown> {
  return {
    ...row,
    externalId: row.external_id,
    bodyExcerpt: row.body_excerpt,
    matchedPostId: row.matched_post_id,
    matchScore: row.match_score,
    judgeVerdict: row.judge_verdict,
    fetchedAt: row.fetched_at,
    updatedAt: row.updated_at,
    engagementScore: engagementScore(row),
    candidate: candidate
      ? {
          id: candidate.id,
          title: candidate.title,
          category: candidate.category,
          status: candidate.status,
          game: candidate.game,
          description: candidate.description,
        }
      : null,
  };
}

export async function listQueue(limit = 100): Promise<Record<string, unknown>[]> {
  const sb = requireSupabase();
  // Fetch wide, then sort by engagement in memory (engagement is jsonb, so
  // no useful DB-side ordering): the admin sees signal first even when a
  // backlog of low-engagement items is newer.
  const { data, error } = await sb
    .from("source_items")
    .select("*")
    .eq("state", "queued")
    .order("fetched_at", { ascending: false })
    .limit(1000);
  if (error) throw new Error(`queue lookup failed: ${error.message}`);
  const rows = ((data ?? []) as SourceItemRow[])
    .sort(
      (a, b) =>
        engagementScore(b) - engagementScore(a) ||
        b.fetched_at.localeCompare(a.fetched_at),
    )
    .slice(0, Math.max(1, Math.min(limit, 100)));

  const candidateIds = [...new Set(rows.map((r) => r.matched_post_id).filter(Boolean))] as string[];
  const candidates = new Map<string, CandidatePost>();
  if (candidateIds.length > 0) {
    const { data: posts, error: postsError } = await sb
      .from("posts")
      .select("id,game,category,title,description,status")
      .in("id", candidateIds);
    if (postsError) throw new Error(`candidate lookup failed: ${postsError.message}`);
    for (const p of posts ?? []) candidates.set(p.id as string, p as CandidatePost);
  }
  return rows.map((row) =>
    serializeSourceItem(row, row.matched_post_id ? candidates.get(row.matched_post_id) ?? null : null),
  );
}

/* ------------------------------------------------------------------- import */

export function validateIngestItem(
  raw: unknown,
): { item: IngestItem } | { error: string } {
  if (typeof raw !== "object" || raw === null) return { error: "item must be an object" };
  const obj = raw as Record<string, unknown>;
  if (!isIngestSource(obj.source)) return { error: "source must be reddit, forum or manual" };
  const externalId = typeof obj.externalId === "string" ? obj.externalId.trim() : "";
  if (!externalId || externalId.length > 200) return { error: "externalId is required (<=200 chars)" };
  const url = typeof obj.url === "string" ? obj.url.trim() : "";
  if (!/^https?:\/\//i.test(url) || url.length > 2000) return { error: "url must be http(s)" };
  const title = typeof obj.title === "string" ? obj.title.trim() : "";
  if (!title || title.length > 500) return { error: "title is required (<=500 chars)" };
  if (!isGame(obj.game as string)) return { error: "game must be poe1 or poe2" };
  let category: Category | null = null;
  if (obj.category !== undefined && obj.category !== null) {
    if (!isCategory(obj.category as string)) return { error: "invalid category" };
    category = obj.category as Category;
  }
  const bodyExcerpt =
    typeof obj.bodyExcerpt === "string" ? obj.bodyExcerpt.slice(0, 5000) : null;
  const author = typeof obj.author === "string" ? obj.author.trim().slice(0, 200) || null : null;
  const sanitized = sanitizeEngagement(obj.engagement);
  if ("error" in sanitized) return { error: sanitized.error };
  const engagement = sanitized.engagement;
  return {
    item: {
      source: obj.source,
      externalId,
      url,
      title,
      bodyExcerpt,
      author,
      game: obj.game as Game,
      category,
      engagement,
    },
  };
}

/* --------------------------------------------------------------------- seed */

export interface SeedSourceInput {
  source: IngestItem["source"];
  externalId: string;
  url: string;
  title?: string | null;
  author?: string | null;
  engagement?: Record<string, unknown>;
}

export interface SeedCardInput {
  game: Game;
  category: Category;
  title: string;
  description: string;
  tags?: string[];
  sources?: SeedSourceInput[];
}

export interface SeedCardResult {
  index: number;
  action: "created" | "linked-existing" | "error";
  postId: string | null;
  matchScore: number | null;
  sourcesLinked: number;
  /** Sources already attached to a different card — left where they are. */
  skippedSources: { source: string; externalId: string; existingPostId: string }[];
  error?: string;
}

/**
 * Seed curated cards. Each card is deduped by title against existing cards
 * of the same game: a >= AUTO_LINK_THRESHOLD match links the card's sources
 * onto the existing card instead of creating a duplicate. A source already
 * attached to a different card is never stolen; it is reported as skipped.
 */
export async function seedCards(
  admin: SessionUser,
  cards: SeedCardInput[],
): Promise<SeedCardResult[]> {
  const sb = requireSupabase();
  const canonical = await loadCanonicalMaps(sb);
  const results: SeedCardResult[] = [];

  for (const [index, card] of cards.entries()) {
    const result: SeedCardResult = {
      index,
      action: "error",
      postId: null,
      matchScore: null,
      sourcesLinked: 0,
      skippedSources: [],
    };
    try {
      const fields = validateCardFields(card);
      const sources = (card.sources ?? []).map((s) => {
        const validated = validateIngestItem({
          source: s.source,
          externalId: s.externalId,
          url: s.url,
          title: s.title ?? fields.title,
          author: s.author ?? null,
          game: fields.game,
          category: fields.category,
          engagement: s.engagement ?? {},
        });
        if ("error" in validated) throw new IngestError(`source: ${validated.error}`);
        return validated.item;
      });

      const candidates = await scoreAgainstPosts(sb, {
        game: fields.game,
        title: fields.title,
        category: fields.category,
      });
      const best = candidates[0];
      result.matchScore = best?.score ?? null;

      let postId: string;
      let state: "linked" | "published";
      if (best && best.score >= AUTO_LINK_THRESHOLD) {
        postId = best.post.id;
        state = "linked";
        result.action = "linked-existing";
      } else {
        const post = await createSeededPost(admin, { ...fields, tags: card.tags });
        postId = post.id;
        state = "published";
        result.action = "created";
      }
      result.postId = postId;

      for (const sourceItem of sources) {
        // Canonical-URL dedupe first: same thread under another
        // external_id already attached somewhere is never duplicated.
        const canonicalExisting = canonical.postSources.get(canonicalizeUrl(sourceItem.url));
        if (
          canonicalExisting &&
          !(canonicalExisting.source === sourceItem.source &&
            canonicalExisting.externalId === sourceItem.externalId)
        ) {
          if (canonicalExisting.postId === postId) {
            await refreshPostSourceEngagement(sb, canonicalExisting, sourceItem);
            result.sourcesLinked++;
          } else {
            result.skippedSources.push({
              source: sourceItem.source,
              externalId: sourceItem.externalId,
              existingPostId: canonicalExisting.postId,
            });
          }
          continue;
        }
        const existingPostId = await findExactSourcePost(sb, sourceItem);
        if (existingPostId && existingPostId !== postId) {
          result.skippedSources.push({
            source: sourceItem.source,
            externalId: sourceItem.externalId,
            existingPostId,
          });
          continue;
        }
        const row = await upsertSourceItem(sb, sourceItem, fields.category);
        await linkSourceToPost(row, postId, { state, score: result.matchScore });
        result.sourcesLinked++;
      }
    } catch (err) {
      result.action = "error";
      // Curated validation text only; DB details stay in server logs.
      if (err instanceof IngestError) {
        result.error = err.message;
      } else {
        console.error(
          "seed card failed:",
          err instanceof Error ? err.message : String(err),
        );
        result.error = "seed failed";
      }
    }
    results.push(result);
  }
  return results;
}
