import Link from "next/link";
import { notFound } from "next/navigation";
import { PostActions } from "@/components/PostActions";
import { VoteButtons } from "@/components/VoteButtons";
import { CATEGORY_LABELS, STATUS_LABELS } from "@/lib/constants";
import { getSessionUser } from "@/lib/session";
import { getPost } from "@/lib/store";

export const dynamic = "force-dynamic";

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
      <PostActions post={post} />
    </article>
  );
}
