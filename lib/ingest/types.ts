import type { Category, Game, PostStatus } from "../types";

/**
 * Shared types for the community-ingestion pipeline (docs/ingestion-design.md).
 * Items arrive from the forum fetcher, the admin import endpoint (curated
 * Reddit/manual finds), or seed cards, and all flow through the same
 * filter -> dedupe -> queue/link pipeline. Nothing is auto-published.
 */

export type IngestSource = "reddit" | "forum" | "manual";

export const INGEST_SOURCES: readonly IngestSource[] = ["reddit", "forum", "manual"];

export function isIngestSource(v: unknown): v is IngestSource {
  return v === "reddit" || v === "forum" || v === "manual";
}

/** Free-form engagement metadata (replies/views/score/...). Latest snapshot
 *  per source; comments/upvotes feed derived community points, views only
 *  the queue gate. Never written into board vote counts. */
export type Engagement = Record<string, unknown>;

export interface IngestItem {
  source: IngestSource;
  /** Stable id within the source, e.g. forum "thread:123456". */
  externalId: string;
  url: string;
  title: string;
  bodyExcerpt?: string | null;
  author?: string | null;
  game: Game;
  /** Board/flair-implied category; null/undefined = classify from title. */
  category?: Category | null;
  engagement?: Engagement;
}

export type SourceItemState = "new" | "linked" | "queued" | "rejected" | "published";

/** A public.source_items row, snake_case as stored. */
export interface SourceItemRow {
  id: string;
  source: IngestSource;
  external_id: string;
  url: string;
  title: string;
  body_excerpt: string | null;
  author: string | null;
  game: Game;
  category: Category | null;
  engagement: Engagement;
  content_hash: string | null;
  state: SourceItemState;
  matched_post_id: string | null;
  match_score: number | null;
  judge_verdict: Record<string, unknown> | null;
  fetched_at: string;
  updated_at: string;
}

/** The existing card an item may duplicate (dedupe candidate / queue display). */
export interface CandidatePost {
  id: string;
  game: Game;
  category: Category;
  title: string;
  description: string;
  status: PostStatus;
}

export interface RunError {
  message: string;
  externalId?: string;
  board?: string;
  page?: number;
}

/**
 * Outcome counts for one pipeline run. Counts describe the outcome for the
 * fetched items in this run (an already-linked thread re-seen counts as
 * linked again); `published` is only non-zero for seed/approve flows —
 * runIngestion never auto-publishes.
 */
export interface RunSummary {
  runId: string | null;
  source: string;
  fetched: number;
  linked: number;
  queued: number;
  published: number;
  rejected: number;
  errors: RunError[];
}

/** Thrown when ingestion is attempted without Supabase configured (demo mode). */
export class NotConfiguredError extends Error {
  readonly code = "not_configured";
  constructor(message = "Ingestion is not configured (demo mode / no Supabase)") {
    super(message);
    this.name = "NotConfiguredError";
  }
}

/** Error carrying an HTTP status for the admin/cron routes to surface. */
export class IngestError extends Error {
  readonly status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.name = "IngestError";
    this.status = status;
  }
}
