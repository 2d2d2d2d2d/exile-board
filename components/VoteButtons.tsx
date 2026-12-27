"use client";

import { useState } from "react";
import { useAuth } from "./AuthContext";
import type { Post, VoteKind } from "@/lib/types";
import { communityBreakdownText } from "@/lib/community";

export function VoteButtons({
  post,
  onUpdate,
  compact = false,
}: {
  post: Post;
  onUpdate?: (post: Post) => void;
  compact?: boolean;
}) {
  const { requireLogin } = useAuth();
  const [current, setCurrent] = useState<Post>(post);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Keep in sync when the parent re-renders with fresh data.
  const [lastPostId, setLastPostId] = useState(post.id);
  if (post.id !== lastPostId) {
    setLastPostId(post.id);
    setCurrent(post);
  }

  async function vote(kind: VoteKind) {
    if (!requireLogin()) return;
    if (busy) return;
    setBusy(true);
    setError(null);
    const next = current.myVote === kind ? null : kind;
    try {
      const res = await fetch(`/api/posts/${current.id}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: next }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Vote failed");
      setCurrent(json.post);
      onUpdate?.(json.post);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Vote failed");
    } finally {
      setBusy(false);
    }
  }

  if (current.category === "bugs") {
    return (
      <div className={`vote-row ${compact ? "vote-row-compact" : ""}`}>
        <button
          className={`btn vote-btn ${current.myVote === "affected" ? "vote-active" : ""}`}
          onClick={() => void vote("affected")}
          disabled={busy}
          aria-pressed={current.myVote === "affected"}
          title={communityBreakdownText(current) ?? undefined}
        >
          ▲ I have this too · {current.displayAffectedCount.toLocaleString()}
        </button>
        <button
          className={`btn vote-btn vote-btn-muted ${current.myVote === "cant_reproduce" ? "vote-active-muted" : ""}`}
          onClick={() => void vote("cant_reproduce")}
          disabled={busy}
          aria-pressed={current.myVote === "cant_reproduce"}
        >
          Can&apos;t reproduce · {current.cantReproduceCount.toLocaleString()}
        </button>
        {error && <span className="error-text">{error}</span>}
      </div>
    );
  }

  return (
    <div className={`vote-row ${compact ? "vote-row-compact" : ""}`}>
      <button
        className={`btn vote-btn ${current.myVote === "support" ? "vote-active" : ""}`}
        onClick={() => void vote("support")}
        disabled={busy}
        aria-pressed={current.myVote === "support"}
        title={communityBreakdownText(current) ?? undefined}
      >
        ▲ Support · {current.displaySupportCount.toLocaleString()}
      </button>
      <button
        className={`btn vote-btn vote-btn-muted ${current.myVote === "oppose" ? "vote-active-muted" : ""}`}
        onClick={() => void vote("oppose")}
        disabled={busy}
        aria-pressed={current.myVote === "oppose"}
      >
        ▼ Oppose · {current.opposeCount.toLocaleString()}
      </button>
      {error && <span className="error-text">{error}</span>}
    </div>
  );
}
