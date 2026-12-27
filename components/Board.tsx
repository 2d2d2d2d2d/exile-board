"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { CATEGORIES, CATEGORY_LABELS, GAMES, SORTS, STATUSES, STATUS_LABELS } from "@/lib/constants";
import { COMMUNITY_SIGNAL_TOOLTIP, communitySignalText } from "@/lib/community";
import type { Category, Game, Post, PostStatus, SortMode } from "@/lib/types";
import { VoteButtons } from "./VoteButtons";

function timeAgo(iso: string): string {
  const seconds = Math.max(1, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 3600) return `${Math.max(1, Math.floor(seconds / 60))}m ago`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
  const days = Math.floor(seconds / 86400);
  return days === 1 ? "1d ago" : `${days}d ago`;
}

export function Board({ initialPosts }: { initialPosts: Post[] }) {
  const [game, setGame] = useState<Game>("poe2");
  const [category, setCategory] = useState<Category | null>(null);
  const [status, setStatus] = useState<PostStatus | null>(null);
  const [sort, setSort] = useState<SortMode>("trending");
  const [q, setQ] = useState("");
  const [posts, setPosts] = useState<Post[]>(initialPosts);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const firstRender = useRef(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ game, sort });
    if (category) params.set("category", category);
    if (status) params.set("status", status);
    if (q.trim()) params.set("q", q.trim());
    try {
      const res = await fetch(`/api/posts?${params.toString()}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to load posts");
      setPosts(json.posts);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load posts");
    } finally {
      setLoading(false);
    }
  }, [game, category, status, sort, q]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const t = setTimeout(() => void load(), q ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, q]);

  function updatePost(updated: Post) {
    setPosts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
  }

  return (
    <div>
      <div className="hero">
        <h1>What should GGG fix first?</h1>
        <p className="muted">
          Bugs ranked by how many players actually hit them. Suggestions ranked by support.
          One account, one vote.
        </p>
      </div>

      <div className="game-toggle" role="tablist" aria-label="Game">
        {GAMES.map((g) => (
          <button
            key={g.id}
            role="tab"
            aria-selected={game === g.id}
            className={`game-tab ${game === g.id ? "game-tab-active" : ""}`}
            onClick={() => setGame(g.id)}
          >
            {g.label}
          </button>
        ))}
      </div>

      <div className="category-tabs" role="tablist" aria-label="Category">
        <button
          className={`cat-tab ${category === null ? "cat-tab-active" : ""}`}
          onClick={() => setCategory(null)}
        >
          All
        </button>
        {CATEGORIES.map((c) => (
          <button
            key={c.id}
            className={`cat-tab ${category === c.id ? "cat-tab-active" : ""}`}
            onClick={() => setCategory(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      <div className="toolbar">
        <input
          className="search-input"
          type="search"
          placeholder="Search posts and tags…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search"
        />
        <select
          className="select"
          value={status ?? ""}
          onChange={(e) => setStatus((e.target.value || null) as PostStatus | null)}
          aria-label="Status filter"
        >
          <option value="">All statuses</option>
          {STATUSES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
        <select
          className="select"
          value={sort}
          onChange={(e) => setSort(e.target.value as SortMode)}
          aria-label="Sort"
        >
          {SORTS.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </div>

      {error && <p className="error-text">{error}</p>}
      {loading && <p className="muted">Loading…</p>}
      {!loading && posts.length === 0 && (
        <div className="empty-state">
          <p>No posts match. {sort === "top-week" ? "Nothing from the last 7 days — try Top all time." : ""}</p>
          <Link href="/new" className="btn btn-primary">
            Post the first one
          </Link>
        </div>
      )}

      <ol className="post-list">
        {posts.map((post, i) => (
          <li key={post.id} className="post-card">
            <div className="post-rank" aria-label={`Rank ${i + 1}`}>
              {i + 1}
            </div>
            <div className="post-main">
              <div className="post-meta">
                <span className={`badge badge-cat-${post.category}`}>{CATEGORY_LABELS[post.category]}</span>
                <span className={`badge badge-status-${post.status}`}>{STATUS_LABELS[post.status]}</span>
                {post.isSample && <span className="badge">sample</span>}
                {post.isSeeded && <span className="badge badge-seeded">Community-sourced</span>}
                {(post.sources?.length ?? 0) > 0 && (
                  <span className="badge badge-sources">
                    {post.sources!.length} community thread{post.sources!.length === 1 ? "" : "s"}
                  </span>
                )}
                {post.tags.map((t) => (
                  <span key={t} className="tag">
                    {t}
                  </span>
                ))}
              </div>
              <Link href={`/post/${post.id}`} className="post-title">
                {post.title}
              </Link>
              <p className="post-excerpt">{post.description}</p>
              <div className="post-submeta muted">
                {post.authorName} · {timeAgo(post.createdAt)}
                {post.patchLabel ? ` · ${post.patchLabel}` : ""}
                {communitySignalText(post.community) && (
                  <>
                    {" · "}
                    <span className="community-signal" title={COMMUNITY_SIGNAL_TOOLTIP}>
                      {communitySignalText(post.community)}
                    </span>
                  </>
                )}
              </div>
              <VoteButtons post={post} onUpdate={updatePost} compact />
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
