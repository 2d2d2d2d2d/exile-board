import Link from "next/link";
import { notFound } from "next/navigation";
import { PostActions } from "@/components/PostActions";
import { VoteButtons } from "@/components/VoteButtons";
import { CATEGORY_LABELS, STATUS_LABELS } from "@/lib/constants";
import { getSessionUser } from "@/lib/session";
import { getPost } from "@/lib/store";
import { COMMUNITY_SIGNAL_TOOLTIP, communitySignalText } from "@/lib/community";
import type { PostSource } from "@/lib/types";

export const dynamic = "force-dynamic";

const SOURCE_LABELS: Record<PostSource["source"], string> = {
  reddit: "Reddit",
  forum: "Official forum",
  manual: "Community",
};

function engagementBits(source: PostSource): string[] {
  const bits: string[] = [];
  for (const key of ["replies", "views", "score", "comments"] as const) {
    const value = source.engagement[key];
    if (typeof value === "number" && Number.isFinite(value)) {
      bits.push(`${value.toLocaleString()} ${key}`);
    }
  }
  return bits;
}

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
          {post.affectedCount.toLocaleString()} players have this issue ·{" "}
          {post.cantReproduceCount.toLocaleString()} can&apos;t reproduce it.
        </p>
      ) : (
        <p className="muted">
          {post.supportCount.toLocaleString()} support · {post.opposeCount.toLocaleString()} oppose.
        </p>
      )}
      {(post.sources?.length ?? 0) > 0 && (
        <section className="sources-section">
          <h2>
            Reported in {post.sources!.length} community thread
            {post.sources!.length === 1 ? "" : "s"}
          </h2>
          {communitySignalText(post.community) && (
            <p className="muted">
              <span className="community-signal" title={COMMUNITY_SIGNAL_TOOLTIP}>
                {communitySignalText(post.community)}
              </span>{" "}
              — total engagement across those threads, for context. It is not board votes.
            </p>
          )}
          <ul className="source-list">
            {post.sources!.map((source) => {
              const bits = engagementBits(source);
              return (
                <li key={`${source.source}:${source.url}`} className="source-item">
                  <span className="badge badge-sources">{SOURCE_LABELS[source.source]}</span>{" "}
                  <a href={source.url} target="_blank" rel="noreferrer">
                    {source.title || source.url}
                  </a>
                  {(source.author || bits.length > 0) && (
                    <span className="muted">
                      {source.author ? ` · ${source.author}` : ""}
                      {bits.length > 0 ? ` · ${bits.join(" · ")}` : ""}
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          <p className="muted">
            Engagement on source threads is shown for context and does not count as votes here.
          </p>
        </section>
      )}
      <PostActions post={post} />
    </article>
  );
}
