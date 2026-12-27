# Community ingestion design (seed + daily cron)

Goal: seed the board with real issues from Reddit + official forums, then keep
it fresh with a daily job — without recreating duplicates. Similar issues
merge into one card; the card accumulates source links as evidence.

## Source reality (checked 2026-12-27)

- Reddit: public API closed to new requests 2026-10-31, RSS feeds shut down
  2026-11-13, logged-out .json blocked. No sanctioned automated read path
  without pre-existing approved app credentials. Options: (a) manual/agent
  curation via browser search + reading top posts, (b) third-party feed
  services (unofficial, fragile), (c) Devvit app inside subreddits we mod
  (we don't). Scraping rendered HTML violates Reddit terms — do not build on it.
- Official forums (pathofexile.com): public HTML, huge volume (PoE2 Early
  Access Bug Reports ~137k threads, Feedback ~65k). Thread titles + reply/view
  counts visible in listing pages. No API. Low-rate polite fetching of listing
  pages (a few pages/day, descriptive UA, cache) is the practical route;
  respect robots/ToS and keep volume tiny.
- Signal quality differs: forum bug board is mostly individual reports
  (noise, duplicates, "my PC crashes"); Reddit top posts are community-filtered
  (upvotes = pre-ranking). Forum *replies/views* and Reddit *score/comments*
  are engagement signals, stored as source metadata. Comments/upvotes feed
  derived community points (lib/community.ts, views excluded) that are added
  to the displayed total only — never written into board vote counts (board
  votes stay one-account-one-vote on our site).

## Pipeline (daily cron)

1. Fetch: forum listing pages (PoE2 EA Feedback, EA Bug Reports; PoE1
   Feedback, Bug Reports) first N pages sorted by last reply; Reddit via
   whatever sanctioned/manual route is available. Store raw items in
   `source_items` (source, external_id, url, title, body excerpt, author,
   engagement, fetched_at, content_hash) — unique (source, external_id) makes
   re-runs idempotent.
2. Filter: drop non-issues (questions, price checks, showcases, memes,
   support/account issues, already-fixed patch notes). Keyword/flair rules
   first; ambiguous items go to review queue, not the board. Engagement
   gate for new-card candidates (added after first live run queued 223 of
   234 fetched threads): forum replies >= 5 OR views >= 1000, Reddit
   score >= 100 OR comments >= 30, max 30 new candidates queued per run
   (highest engagement first; clusters processed in engagement order).
   Below-gate/cap-overflow = rejected `low_signal`, non-terminal —
   re-evaluated on later runs and queues if engagement crosses the gate.
   Auto-link/ambiguous matches and curated manual import bypass gate+cap.
   Env: INGEST_MIN_REPLIES / INGEST_MIN_VIEWS / INGEST_MIN_SCORE /
   INGEST_MIN_COMMENTS / INGEST_MAX_QUEUED_PER_RUN.
3. Normalize: canonical title (strip [tags], bug-report IDs, patch versions),
   synonym expansion (existing lib/similarity), game + category classification
   (forum board implies game/category; Reddit needs rules/classifier).
4. Dedupe (the core):
   - Exact: same source URL/external_id already linked -> update engagement only.
   - Lexical match vs existing posts (same game): trigram + full-text score
     via existing similar_posts RPC, plus title-token Jaccard.
     - score >= 0.85: auto-link as another source on the existing card.
     - 0.55-0.85: review queue with candidate card shown side by side.
     - < 0.55: candidate new card (review queue initially; auto-publish only
       for high-engagement items once precision is proven).
   - Within-batch dedupe: cluster same-day items before matching, so five
     threads about one crash become one card with five sources.
   - Merge semantics reuse merge_posts (voter union) when two cards turn out
     to be one issue; source links move to the surviving card.
5. Publish: card created by a clearly-labelled system/curator account,
   description rewritten in original wording (never copy-paste body text),
   "Sources" section listing linked threads with engagement. Status starts
   open; patch-note mentions flip to fixed/implemented (separate check).
6. Review queue (admin UI, sorted by engagement desc): approve new card /
   link to existing / reject, with one-click merge. Backlog clearing via
   POST /api/admin/queue/bulk-reject {belowReplies, belowViews} (marks
   low_signal, non-terminal) or {all:true} (terminal). Start
   human-in-the-loop; automate thresholds only after measuring precision
   on real batches.

## Schema additions

- posts: is_seeded boolean, source_summary jsonb (cached counts) optional.
- post_sources: post_id, source ('reddit'|'forum'), external_id, url, title,
  author, engagement jsonb, first_seen_at, last_seen_at,
  unique(source, external_id).
- source_items: staging as above + state (new|linked|queued|rejected|published),
  matched_post_id, match_score.
- ingestion_runs: started_at, source, fetched, linked, queued, published, errors.

## Cron hosting

- Vercel Cron (Hobby: daily) hitting /api/cron/ingest with CRON_SECRET, or
  GitHub Actions schedule calling the same endpoint. Forum fetch is a few
  HTTP requests; fits serverless. Reddit leg stays manual/agent-curated until
  a sanctioned route exists — the pipeline accepts items from either.
- Also keeps free Supabase project awake (daily query).

## Seeding (first batch, before cron)

Curate 30-50 cards: PoE2-heavy (current league pain points), some PoE1.
Each from 1-3 real threads, original wording, sources linked, categories/tags
set. This doubles as the dedupe test set: run the matcher over the seed
sources and confirm same-issue threads cluster.

## Decisions (Keaton, 2026-12-27) + implementation status

1. Review queue first; no auto-publish in v1. **Built.**
2. AI judge allowed for the 0.55-0.85 ambiguous band only (auto-link at
   >=0.8 confidence; verdict stored for the reviewer either way). Optional
   via AI_JUDGE_* env; without a key, ambiguous items queue untouched.
   **Built.**
3. Reddit route: curated import via POST /api/admin/import; bulk seed via
   POST /api/admin/seed (dedupe-checked). **Built.**
4. Engagement display: one combined total (board votes + derived community
   points, breakdown on hover/post page) + "Reported in N community
   threads" source links; no individual thread numbers, never seed board
   vote counts. **Built.**
5. Forum boards verified live 2026-12-27: PoE2 EA Feedback 2213, EA Bug
   Reports 2214, PoE1 Feedback slug "feedback", Bug Reports "bug-reports".
   Daily Vercel cron 14:00 UTC, 2 pages/board, CRON_SECRET auth. **Built.**
   Remaining: apply migration 0005, set CRON_SECRET (+ optional AI_JUDGE
   key), deploy, curate the first seed batch.
