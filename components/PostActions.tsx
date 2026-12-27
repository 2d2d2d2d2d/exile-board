"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { STATUSES } from "@/lib/constants";
import type { Post, PostStatus } from "@/lib/types";
import { useAuth } from "./AuthContext";

export function PostActions({ post }: { post: Post }) {
  const router = useRouter();
  const { user, requireLogin } = useAuth();
  const [message, setMessage] = useState<string | null>(null);
  const [mergeTarget, setMergeTarget] = useState("");

  async function report() {
    if (!requireLogin()) return;
    const reason = window.prompt("Why are you reporting this post?") ?? "";
    if (!reason.trim()) return;
    const res = await fetch(`/api/posts/${post.id}/report`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason }),
    });
    setMessage(res.ok ? "Reported — thanks." : "Report failed.");
  }

  async function moderate(body: Record<string, unknown>) {
    const res = await fetch(`/api/posts/${post.id}/moderate`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      setMessage(json.error ?? "Moderation failed");
      return;
    }
    setMessage("Done.");
    router.refresh();
    if (body.action === "remove") router.push("/");
  }

  return (
    <div className="post-actions">
      <button className="btn btn-ghost" onClick={() => void report()}>
        Report
      </button>
      {user?.isAdmin && (
        <fieldset className="admin-box">
          <legend>Moderation (admin)</legend>
          <label>
            Status{" "}
            <select
              className="select"
              defaultValue={post.status}
              onChange={(e) =>
                void moderate({ action: "set_status", status: e.target.value as PostStatus })
              }
            >
              {STATUSES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Merge into post ID{" "}
            <input
              className="text-input text-input-inline"
              value={mergeTarget}
              onChange={(e) => setMergeTarget(e.target.value)}
              placeholder="target post id"
            />
          </label>
          <button
            className="btn"
            disabled={!mergeTarget.trim()}
            onClick={() => void moderate({ action: "merge", targetId: mergeTarget.trim() })}
          >
            Merge as duplicate
          </button>
          <button
            className="btn btn-danger"
            onClick={() => {
              if (window.confirm("Remove this post?")) void moderate({ action: "remove" });
            }}
          >
            Remove post
          </button>
        </fieldset>
      )}
      {message && <span className="muted">{message}</span>}
    </div>
  );
}
