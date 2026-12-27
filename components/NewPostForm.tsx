"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AREA_TAGS, CATEGORIES, GAMES } from "@/lib/constants";
import type { Category, Game, Post, SimilarPost } from "@/lib/types";
import { useAuth } from "./AuthContext";
import { VoteButtons } from "./VoteButtons";

export function NewPostForm() {
  const router = useRouter();
  const { user, requireLogin } = useAuth();
  const [game, setGame] = useState<Game>("poe2");
  const [category, setCategory] = useState<Category>("bugs");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [patchLabel, setPatchLabel] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [website, setWebsite] = useState(""); // honeypot
  const [similar, setSimilar] = useState<SimilarPost[]>([]);
  const [checking, setChecking] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestSeq = useRef(0);

  // Live duplicate check as the title is typed (debounced, lexical only).
  useEffect(() => {
    if (title.trim().length < 8) {
      setSimilar([]);
      return;
    }
    const seq = ++requestSeq.current;
    setChecking(true);
    const t = setTimeout(async () => {
      try {
        const params = new URLSearchParams({ game, category, title: title.trim() });
        const res = await fetch(`/api/similar?${params.toString()}`);
        const json = await res.json();
        if (seq === requestSeq.current) setSimilar(json.results ?? []);
      } catch {
        if (seq === requestSeq.current) setSimilar([]);
      } finally {
        if (seq === requestSeq.current) setChecking(false);
      }
    }, 350);
    return () => clearTimeout(t);
  }, [title, game, category]);

  function toggleTag(tag: string) {
    setTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : prev.length < 5 ? [...prev, tag] : prev,
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!requireLogin()) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/posts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          game,
          category,
          title: title.trim(),
          description: description.trim(),
          tags,
          patchLabel: patchLabel.trim() || null,
          website,
        }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error ?? "Failed to post");
      router.push(`/post/${(json.post as Post).id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to post");
      setSubmitting(false);
    }
  }

  return (
    <form className="form" onSubmit={submit}>
      <h1>New post</h1>
      {!user && (
        <p className="notice">
          You&apos;ll need to sign in to post —{" "}
          <button type="button" className="link-button" onClick={() => requireLogin()}>
            sign in
          </button>
          . You can still fill this in and check for duplicates first.
        </p>
      )}

      <label className="field">
        <span>Game</span>
        <div className="game-toggle">
          {GAMES.map((g) => (
            <button
              type="button"
              key={g.id}
              className={`game-tab ${game === g.id ? "game-tab-active" : ""}`}
              onClick={() => setGame(g.id)}
            >
              {g.label}
            </button>
          ))}
        </div>
      </label>

      <label className="field">
        <span>Category</span>
        <select className="select select-wide" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          {CATEGORIES.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>

      <label className="field">
        <span>Title</span>
        <input
          className="text-input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            category === "bugs"
              ? "e.g. Disconnect when entering maps after the latest patch"
              : "e.g. Let us search the passive tree by keyword"
          }
          maxLength={140}
          required
        />
        <small className="muted">{title.trim().length}/140 · at least 10 characters</small>
      </label>

      {(checking || similar.length > 0) && (
        <div className="similar-box" aria-live="polite">
          <h3>Similar existing posts — did you mean one of these?</h3>
          {checking && similar.length === 0 && <p className="muted">Checking…</p>}
          {similar.map(({ post, score }) => (
            <div key={post.id} className="similar-item">
              <div>
                <Link href={`/post/${post.id}`} className="post-title">
                  {post.title}
                </Link>
                <div className="muted">
                  {Math.round(score * 100)}% similar · {post.authorName}
                  {post.isSample ? " · sample" : ""}
                </div>
                <VoteButtons post={post} compact />
              </div>
            </div>
          ))}
          <p className="muted">
            If one of these is your issue, vote on it instead — one strong post beats five duplicates.
            Otherwise, keep writing and post anyway below.
          </p>
        </div>
      )}

      <label className="field">
        <span>Description</span>
        <textarea
          className="text-input"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={
            category === "bugs"
              ? "What happens, how often, what were you doing, platform/gateway, anything that reproduces it…"
              : "What you're proposing, why it helps, and any trade-offs you see…"
          }
          rows={7}
          maxLength={5000}
          required
        />
        <small className="muted">{description.trim().length}/5000 · at least 20 characters</small>
      </label>

      <div className="field">
        <span>Area tags (up to 5)</span>
        <div className="tag-picker">
          {AREA_TAGS.map((tag) => (
            <button
              type="button"
              key={tag}
              className={`tag tag-button ${tags.includes(tag) ? "tag-selected" : ""}`}
              onClick={() => toggleTag(tag)}
              aria-pressed={tags.includes(tag)}
            >
              {tag}
            </button>
          ))}
        </div>
      </div>

      <label className="field">
        <span>Patch / league (optional)</span>
        <input
          className="text-input"
          value={patchLabel}
          onChange={(e) => setPatchLabel(e.target.value)}
          placeholder="e.g. PoE2 1.0"
          maxLength={40}
        />
      </label>

      {/* Honeypot — hidden from humans, bots fill it in. */}
      <input
        type="text"
        name="website"
        value={website}
        onChange={(e) => setWebsite(e.target.value)}
        className="honeypot"
        tabIndex={-1}
        autoComplete="off"
        aria-hidden="true"
      />

      {error && <p className="error-text">{error}</p>}
      <button type="submit" className="btn btn-primary btn-wide" disabled={submitting}>
        {submitting ? "Posting…" : similar.length > 0 ? "Post anyway" : "Post"}
      </button>
    </form>
  );
}
