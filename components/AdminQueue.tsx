"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CATEGORIES, CATEGORY_LABELS, STATUS_LABELS } from "@/lib/constants";
import type { Category, PostStatus } from "@/lib/types";

interface QueueItem {
  id: string;
  source: string;
  externalId: string;
  url: string;
  title: string;
  bodyExcerpt: string | null;
  author: string | null;
  game: string;
  category: string | null;
  engagement: Record<string, unknown> | null;
  engagementScore: number;
  matchScore: number | null;
  judgeVerdict: { sameIssue: boolean; confidence: number; reason: string } | null;
  candidate: { id: string; title: string; category: string; status: string } | null;
  fetchedAt: string;
}

interface Draft {
  title: string;
  description: string;
  category: Category;
  tags: string;
}

const SOURCE_LABELS: Record<string, string> = {
  reddit: "Reddit",
  forum: "Official forum",
  manual: "Community",
};

function isCategory(value: string | null): value is Category {
  return CATEGORIES.some((c) => c.id === value);
}

function defaultDescription(item: QueueItem): string {
  const excerpt = item.bodyExcerpt?.trim() ?? "";
  const fallback = `Community-reported issue imported from ${
    SOURCE_LABELS[item.source] ?? item.source
  }. See linked thread for details.`;
  // Post descriptions need at least 20 characters; the fallback always
  // clears that, a short excerpt may not.
  return excerpt.length >= 20 ? excerpt : fallback;
}

function draftFor(item: QueueItem): Draft {
  return {
    title: item.title,
    description: defaultDescription(item),
    category: isCategory(item.category) ? item.category : "other-feedback",
    tags: "",
  };
}

function percent(value: number): string {
  return `${Math.round(value <= 1 ? value * 100 : value)}%`;
}

function engagementBits(engagement: Record<string, unknown> | null): string[] {
  if (!engagement) return [];
  const bits: string[] = [];
  for (const key of ["replies", "views", "score", "comments"]) {
    const value = engagement[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      bits.push(`${value.toLocaleString()} ${key}`);
    }
  }
  return bits;
}

export function AdminQueue() {
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [itemErrors, setItemErrors] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/queue");
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Failed to load queue (${res.status})`);
      const queueItems = (json.items ?? []) as QueueItem[];
      setItems(queueItems);
      setDrafts(Object.fromEntries(queueItems.map((item) => [item.id, draftFor(item)])));
      setItemErrors({});
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load queue");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function updateDraft(id: string, patch: Partial<Draft>) {
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }

  async function act(item: QueueItem, body: Record<string, unknown>, doneMessage: string) {
    setBusyId(item.id);
    setItemErrors((prev) => ({ ...prev, [item.id]: "" }));
    try {
      const res = await fetch(`/api/admin/queue/${encodeURIComponent(item.id)}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Action failed (${res.status})`);
      setItems((prev) => (prev ?? []).filter((i) => i.id !== item.id));
      setNotice(doneMessage);
    } catch (err) {
      setItemErrors((prev) => ({
        ...prev,
        [item.id]: err instanceof Error ? err.message : "Action failed",
      }));
    } finally {
      setBusyId(null);
    }
  }

  /** Clear low-signal backlog: forum items under the engagement gate
   *  (defaults replies < 5 and views < 1000). Server marks them low_signal,
   *  so they re-queue later if engagement grows. */
  async function bulkRejectLowSignal() {
    setBulkBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/queue/bulk-reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ belowReplies: 5, belowViews: 1000 }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error ?? `Bulk reject failed (${res.status})`);
      setNotice(
        `Bulk-rejected ${json.rejected} low-signal item${json.rejected === 1 ? "" : "s"}; ${json.remaining} still queued.`,
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Bulk reject failed");
    } finally {
      setBulkBusy(false);
    }
  }

  function approveNew(item: QueueItem) {
    const draft = drafts[item.id] ?? draftFor(item);
    const title = draft.title.trim();
    const description = draft.description.trim();
    if (title.length < 10 || title.length > 140) {
      setItemErrors((prev) => ({
        ...prev,
        [item.id]: "Title must be 10–140 characters before approving.",
      }));
      return;
    }
    if (description.length < 20 || description.length > 5000) {
      setItemErrors((prev) => ({
        ...prev,
        [item.id]: "Description must be 20–5000 characters before approving.",
      }));
      return;
    }
    const tags = [...new Set(draft.tags.split(",").map((t) => t.trim()).filter(Boolean))];
    void act(
      item,
      { action: "approve_new", title, description, category: draft.category, tags },
      `Approved as a new card: “${title}”`,
    );
  }

  return (
    <div>
      <div className="queue-toolbar">
        <p className="muted">
          {items === null
            ? "Loading queued community threads…"
            : `${items.length} item${items.length === 1 ? "" : "s"} awaiting review, highest engagement first.`}
        </p>
        <div className="queue-toolbar-actions">
          <button
            type="button"
            className="btn"
            onClick={() => void bulkRejectLowSignal()}
            disabled={loading || bulkBusy || !items || items.length === 0}
            title="Reject queued forum items with fewer than 5 replies and fewer than 1,000 views (they re-queue if engagement grows)"
          >
            {bulkBusy ? "Clearing…" : "Clear low-signal (<5 replies, <1k views)"}
          </button>
          <button type="button" className="btn" onClick={() => void load()} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        </div>
      </div>

      {notice && <p className="notice">{notice}</p>}
      {error && (
        <p className="error-text">
          {error}{" "}
          <button type="button" className="link-button" onClick={() => void load()}>
            Retry
          </button>
        </p>
      )}
      {!loading && !error && items !== null && items.length === 0 && (
        <div className="empty-state">
          <p>Queue is empty — nothing awaiting review.</p>
        </div>
      )}

      <div className="queue-list">
        {(items ?? []).map((item) => {
          const draft = drafts[item.id] ?? draftFor(item);
          const busy = busyId === item.id;
          const bits = engagementBits(item.engagement);
          const candidateCategory = isCategory(item.candidate?.category ?? null)
            ? CATEGORY_LABELS[item.candidate!.category as Category]
            : item.candidate?.category;
          const candidateStatus =
            item.candidate && item.candidate.status in STATUS_LABELS
              ? STATUS_LABELS[item.candidate.status as PostStatus]
              : item.candidate?.status;
          return (
            <article key={item.id} className="queue-card">
              <div className="post-meta">
                <span className="badge badge-sources">
                  {SOURCE_LABELS[item.source] ?? item.source}
                </span>
                <span className="badge">
                  {item.game === "poe1" ? "Path of Exile 1" : "Path of Exile 2"}
                </span>
                {isCategory(item.category) && (
                  <span className={`badge badge-cat-${item.category}`}>
                    {CATEGORY_LABELS[item.category]}
                  </span>
                )}
                {bits.map((bit) => (
                  <span key={bit} className="badge badge-engagement">
                    {bit}
                  </span>
                ))}
              </div>

              <a
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="post-title queue-title"
              >
                {item.title}
              </a>
              <p className="post-submeta muted">
                {item.author ? `${item.author} · ` : ""}
                fetched {new Date(item.fetchedAt).toLocaleString()}
              </p>
              {item.bodyExcerpt && <p className="queue-excerpt">{item.bodyExcerpt}</p>}

              {item.candidate ? (
                <div className="queue-candidate">
                  <p>
                    <strong>Possible match</strong>
                    {item.matchScore !== null && <> · {percent(item.matchScore)} similar</>}
                    {": "}
                    <Link href={`/post/${item.candidate.id}`}>{item.candidate.title}</Link>{" "}
                    <span className="muted">
                      ({candidateCategory} · {candidateStatus})
                    </span>
                  </p>
                  {item.judgeVerdict && (
                    <p className="muted">
                      Judge:{" "}
                      {item.judgeVerdict.sameIssue ? "same issue" : "not the same issue"} (
                      {percent(item.judgeVerdict.confidence)} confidence)
                      {item.judgeVerdict.reason ? ` — ${item.judgeVerdict.reason}` : ""}
                    </p>
                  )}
                </div>
              ) : (
                <div className="queue-candidate">
                  <p className="muted">
                    No candidate match
                    {item.matchScore !== null && <> (best score {percent(item.matchScore)})</>}.
                  </p>
                  {item.judgeVerdict && (
                    <p className="muted">
                      Judge:{" "}
                      {item.judgeVerdict.sameIssue ? "same issue" : "not the same issue"} (
                      {percent(item.judgeVerdict.confidence)} confidence)
                      {item.judgeVerdict.reason ? ` — ${item.judgeVerdict.reason}` : ""}
                    </p>
                  )}
                </div>
              )}

              <div className="queue-form">
                <label className="field">
                  <span>Card title</span>
                  <input
                    className="text-input"
                    value={draft.title}
                    maxLength={140}
                    onChange={(e) => updateDraft(item.id, { title: e.target.value })}
                    disabled={busy}
                  />
                  <small className="muted">{draft.title.trim().length}/140 · at least 10</small>
                </label>
                <label className="field">
                  <span>Card description</span>
                  <textarea
                    className="text-input"
                    rows={4}
                    value={draft.description}
                    maxLength={5000}
                    onChange={(e) => updateDraft(item.id, { description: e.target.value })}
                    disabled={busy}
                  />
                  <small className="muted">
                    {draft.description.trim().length}/5000 · at least 20 · rewrite in your own
                    words, don&apos;t paste the thread body
                  </small>
                </label>
                <div className="queue-form-row">
                  <label className="field">
                    <span>Category</span>
                    <select
                      className="select select-wide"
                      value={draft.category}
                      onChange={(e) =>
                        updateDraft(item.id, { category: e.target.value as Category })
                      }
                      disabled={busy}
                    >
                      {CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="field">
                    <span>Tags (comma-separated)</span>
                    <input
                      className="text-input"
                      value={draft.tags}
                      placeholder="Maps, Endgame"
                      onChange={(e) => updateDraft(item.id, { tags: e.target.value })}
                      disabled={busy}
                    />
                  </label>
                </div>
              </div>

              {itemErrors[item.id] && <p className="error-text">{itemErrors[item.id]}</p>}

              <div className="queue-actions">
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={busy}
                  onClick={() => approveNew(item)}
                >
                  {busy ? "Working…" : "Approve as new"}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy || !item.candidate}
                  title={item.candidate ? undefined : "No candidate match to link to"}
                  onClick={() =>
                    item.candidate &&
                    void act(
                      item,
                      { action: "link", postId: item.candidate.id },
                      `Linked to “${item.candidate.title}”`,
                    )
                  }
                >
                  Link to candidate
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={busy}
                  onClick={() =>
                    void act(item, { action: "reject" }, `Rejected: “${item.title}”`)
                  }
                >
                  Reject
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
