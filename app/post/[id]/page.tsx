import Link from "next/link";
import { notFound } from "next/navigation";
import { PostActions } from "@/components/PostActions";
import { VoteButtons } from "@/components/VoteButtons";
import { CATEGORY_LABELS, STATUS_LABELS } from "@/lib/constants";
import { getSessionUser } from "@/lib/session";
import { getPost } from "@/lib/store";
import { communityBreakdownText } from "@/lib/community";
import type { PostSource } from "@/lib/types";

export const dynamic = "force-dynamic";

const SOURCE_LABELS: Record<PostSource["source"], string> = {
  reddit: "Reddit",
  forum: "Official forum",
  manual: "Community",
};

export default async function PostPage(ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const user = await getSessionUser();
  const post = await getPost(id, user).catch(() => null);
  if (!post) notFound();

  return (
    <article className="post-detail">
      <p>
        <Link href="/">← Back to the board</Link>
      </p>
      <div className="post-meta">
        <span className="badge">{post.game === "poe2" ? "Path of Exile 2" : "Path of Exile 1"}</span>
        <span className={`badge badge-cat-${post.category}`}>{CATEGORY_LABELS[post.category]}</span>
        <span className={`badge badge-status-${post.status}`}>{STATUS_LABELS[post.status]}</span>
        {post.isSample && <span className="badge">sample data</span>}
        {post.isSeeded && <span className="badge badge-seeded">Community-sourced</span>}
        {post.tags.map((t) => (
          <span key={t} className="tag">
            {t}
          </span>
        ))}
      </div>
      <h1>{post.title}</h1>
      <p className="muted">
        {post.authorName} · {new Date(post.createdAt).toLocaleString()}
        {post.patchLabel ? ` · ${post.patchLabel}` : ""}
      </p>
      {post.status === "duplicate" && post.duplicateOf && (
        <p className="notice">
          This post was merged as a duplicate of{" "}
          <Link href={`/post/${post.duplicateOf}`}>this post</Link>. Votes were carried over.
        </p>
      )}
      <div className="post-body">
        {post.description.split(/\n{2,}/).map((para, i) => (
          <p key={i}>{para}</p>
        ))}
      </div>
      <VoteButtons post={post} />
      {post.category === "bugs" ? (
        <p className="muted">
          {post.displayAffectedCount.toLocaleString()} players have this issue ·{" "}
          {post.cantReproduceCount.toLocaleString()} can&apos;t reproduce it.
        </p>
      ) : (
        <p className="muted">
          {post.displaySupportCount.toLocaleString()} support · {post.opposeCount.toLocaleString()} oppose.
        </p>
      )}
      {(post.sources?.length ?? 0) > 0 && (
        <section className="sources-section">
          <h2>
            Reported in {post.sources!.length} community thread
            {post.sources!.length === 1 ? "" : "s"}
          </h2>
          {communityBreakdownText(post) && (
            <p className="muted">
              Total: {communityBreakdownText(post)}. Community points are
              derived from the latest comments/upvotes on those threads (views
              don&apos;t count) and update on each sync — board votes are tracked
              separately.
            </p>
          )}
          <ul className="source-list">
            {post.sources!.map((source) => {
              return (
                <li key={`${source.source}:${source.url}`} className="source-item">
                  <span className="badge badge-sources">{SOURCE_LABELS[source.source]}</span>{" "}
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title || source.url}
                  </a>
                  {source.author && <span className="muted"> · {source.author}</span>}
                </li>
              );
            })}
          </ul>
          <p className="muted">
            Individual thread numbers aren&apos;t shown — only the combined community points above.
          </p>
        </section>
      )}
      <PostActions post={post} />
    </article>
  );
}
