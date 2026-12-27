import { randomUUID } from "crypto";
import { adminEmails, isDemoMode } from "./env";
import { getSupabase } from "./supabase";
import { seedPosts } from "./seed";
import { similarityScore, SIMILAR_THRESHOLD } from "./similarity";
import { sortPosts } from "./ranking";
import { aggregateCommunity } from "./community";
import {
  ANONYMOUS_DISPLAY_NAME,
  CURATOR_DISPLAY_NAME,
  deriveDisplayName,
  isReservedDisplayName,
  publicAuthorName,
} from "./displayName";
import { pickCuratorCandidate } from "./curator";
import { ForbiddenError, PostNotFoundError, PublicError, UserBannedError } from "./errors";
import { isValidVoteForCategory } from "./votes";
import type {
  Category, Game, Post, PostSource, PostStatus, SessionUser, SimilarPost, SortMode, VoteKind,
} from "./types";

/**
 * Data layer. Two backends behind one interface:
 *  - Demo mode (no Supabase env): in-memory store seeded with sample posts.
 *    State resets on server restart / cold start. Labelled in the UI.
 *  - Supabase mode: Postgres via the service-role client (RLS locked down).
 */

export interface ListQuery {
  game: Game;
  category?: Category | null;
  status?: PostStatus | null;
  q?: string;
  sort: SortMode;
}

export interface CreatePostInput {
  game: Game;
  category: Category;
  title: string;
  description: string;
  tags: string[];
  patchLabel: string | null;
}

/* ------------------------------------------------------------------ demo */

interface DemoState {
  posts: Post[];
  votes: Map<string, VoteKind>; // `${userId}:${postId}` -> kind
  reports: { postId: string; userId: string; reason: string; createdAt: string }[];
}

const globalForDemo = globalThis as unknown as { __exileDemo?: DemoState };

function demoState(): DemoState {
  if (!globalForDemo.__exileDemo) {
    globalForDemo.__exileDemo = { posts: seedPosts(), votes: new Map(), reports: [] };
  }
  return globalForDemo.__exileDemo;
}

function withMyVote(post: Post, user: SessionUser | null, votes: Map<string, VoteKind>): Post {
  return { ...post, myVote: user ? votes.get(`${user.id}:${post.id}`) ?? null : null };
}

function adjustCounts(post: Post, kind: VoteKind, delta: 1 | -1) {
  if (kind === "affected") post.affectedCount = Math.max(0, post.affectedCount + delta);
  if (kind === "cant_reproduce") post.cantReproduceCount = Math.max(0, post.cantReproduceCount + delta);
  if (kind === "support") post.supportCount = Math.max(0, post.supportCount + delta);
  if (kind === "oppose") post.opposeCount = Math.max(0, post.opposeCount + delta);
  // Display totals are board + derived community points, always recomputed.
  post.displayAffectedCount = post.affectedCount + post.communityPoints;
  post.displaySupportCount = post.supportCount + post.communityPoints;
}

/* -------------------------------------------------------------- supabase */

interface PostRow {
  id: string;
  game: Game;
  category: Category;
  title: string;
  description: string;
  status: PostStatus;
  author_id: string;
  patch_label: string | null;
  affected_count: number;
  cant_reproduce_count: number;
  support_count: number;
  oppose_count: number;
  duplicate_of: string | null;
  removed: boolean;
  created_at: string;
  author: { display_name: string } | null;
  post_tags: { tags: { name: string } | null }[] | null;
  // Ingestion columns (migration 0005). Optional: absent on the legacy
  // select used when that migration has not been applied yet.
  is_seeded?: boolean | null;
  post_sources?:
    | {
        source: string;
        url: string;
        title: string | null;
        author: string | null;
        engagement: Record<string, unknown> | null;
        last_seen_at: string | null;
      }[]
    | null;
}

// Embeds name their FK explicitly: a bare users(...) is ambiguous to
// PostgREST because posts reaches users via author_id directly AND via
// votes/follows/reports junction paths ("more than one relationship was
// found for 'posts' and 'users'"). FK names are Postgres defaults from
// migration 0001 (table_column_fkey).
const POST_SELECT_LEGACY =
  "id,game,category,title,description,status,author_id,patch_label,affected_count,cant_reproduce_count,support_count,oppose_count,duplicate_of,removed,created_at,author:users!posts_author_id_fkey(display_name),post_tags!post_tags_post_id_fkey(tags!post_tags_tag_id_fkey(name))";

// Adds ingestion fields (migration 0005): posts.is_seeded + the
// post_sources embed (FK post_sources.post_id -> posts, Postgres default
// name post_sources_post_id_fkey, same table_column_fkey convention).
const POST_SELECT =
  "id,game,category,title,description,status,author_id,patch_label,affected_count,cant_reproduce_count,support_count,oppose_count,duplicate_of,removed,created_at,is_seeded,author:users!posts_author_id_fkey(display_name),post_tags!post_tags_post_id_fkey(tags!post_tags_tag_id_fkey(name)),post_sources!post_sources_post_id_fkey(source,url,title,author,engagement,last_seen_at)";

interface PostSelectResult {
  data: unknown;
  error: { message: string } | null;
}

/**
 * Run a posts query with the ingestion-aware select, falling back to the
 * legacy select when migration 0005 has not been applied yet. Without this,
 * deploying this code before the migration would break ALL post listing
 * (unknown is_seeded column / post_sources relationship). Any other error
 * is returned as-is for the caller to throw on.
 */
async function fetchPosts(
  run: (select: string) => Promise<PostSelectResult>,
): Promise<PostSelectResult> {
  const first = await run(POST_SELECT);
  if (!first.error) return first;
  if (!/is_seeded|post_sources|relationship/i.test(first.error.message)) return first;
  return run(POST_SELECT_LEGACY);
}

function sourceEngagementRank(engagement: Record<string, unknown>): number {
  for (const key of ["replies", "comments", "score"]) {
    const value = engagement[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
  }
  return -1;
}

function rowSources(row: PostRow): PostSource[] {
  return (row.post_sources ?? [])
    .map((s) => ({
      source: (s.source === "reddit" || s.source === "forum"
        ? s.source
        : "manual") as PostSource["source"],
      url: s.url,
      title: s.title ?? null,
      author: s.author ?? null,
      engagement: s.engagement ?? {},
    }))
    .sort((a, b) => sourceEngagementRank(b.engagement) - sourceEngagementRank(a.engagement));
}

function rowToPost(row: PostRow, myVote: VoteKind | null): Post {
  const sources = rowSources(row);
  const isSeeded = Boolean(row.is_seeded);
  // Derived on read from the latest engagement snapshot — never stored.
  const community = aggregateCommunity(sources);
  const communityPoints = community?.points ?? 0;
  return {
    id: row.id,
    game: row.game,
    category: row.category,
    title: row.title,
    description: row.description,
    status: row.status,
    tags: (row.post_tags ?? []).map((pt) => pt.tags?.name).filter((n): n is string => Boolean(n)),
    // Mask email-like stored names; seeded cards show the curator role.
    authorName: publicAuthorName(row.author?.display_name, {
      isSeeded,
      hasSources: sources.length > 0,
    }),
    authorId: row.author_id,
    patchLabel: row.patch_label,
    createdAt: row.created_at,
    affectedCount: row.affected_count,
    cantReproduceCount: row.cant_reproduce_count,
    supportCount: row.support_count,
    opposeCount: row.oppose_count,
    communityPoints,
    displayAffectedCount: row.affected_count + communityPoints,
    displaySupportCount: row.support_count + communityPoints,
    duplicateOf: row.duplicate_of,
    removed: row.removed,
    myVote,
    isSeeded,
    sources,
    community,
  };
}

async function myVotesMap(user: SessionUser | null): Promise<Map<string, VoteKind>> {
  const map = new Map<string, VoteKind>();
  const sb = getSupabase();
  if (!sb || !user || user.isDemo) return map;
  const { data } = await sb.from("votes").select("post_id,kind").eq("user_id", user.id);
  for (const v of data ?? []) map.set(v.post_id as string, v.kind as VoteKind);
  return map;
}

/* ------------------------------------------------------------------ API */

export async function listPosts(query: ListQuery, user: SessionUser | null): Promise<Post[]> {
  let posts: Post[];
  if (isDemoMode()) {
    const state = demoState();
    posts = state.posts
      .filter((p) => !p.removed && p.game === query.game)
      .map((p) => withMyVote(p, user, state.votes));
  } else {
    const sb = getSupabase()!;
    const { data, error } = await fetchPosts(async (select) => {
      const result = await sb
        .from("posts")
        .select(select)
        .eq("game", query.game)
        .eq("removed", false)
        .order("created_at", { ascending: false })
        .limit(500);
      return { data: result.data, error: result.error };
    });
    if (error) throw new Error(`Failed to list posts: ${error.message}`);
    const votes = await myVotesMap(user);
    posts = ((data ?? []) as unknown as PostRow[]).map((r) => rowToPost(r, votes.get(r.id) ?? null));
  }

  if (query.category) posts = posts.filter((p) => p.category === query.category);
  if (query.status) posts = posts.filter((p) => p.status === query.status);
  if (query.q) {
    const q = query.q.slice(0, 200).toLowerCase();
    posts = posts.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tags.some((t) => t.toLowerCase().includes(q)),
    );
  }
  return sortPosts(posts, query.sort);
}

export async function getPost(id: string, user: SessionUser | null): Promise<Post | null> {
  if (isDemoMode()) {
    const state = demoState();
    const post = state.posts.find((p) => p.id === id && !p.removed);
    return post ? withMyVote(post, user, state.votes) : null;
  }
  const sb = getSupabase()!;
  const { data, error } = await fetchPosts(async (select) => {
    const result = await sb
      .from("posts")
      .select(select)
      .eq("id", id)
      .eq("removed", false)
      .maybeSingle();
    return { data: result.data, error: result.error };
  });
  if (error) throw new Error(`Failed to load post: ${error.message}`);
  if (!data) return null;
  const votes = await myVotesMap(user);
  return rowToPost(data as unknown as PostRow, votes.get(id) ?? null);
}

/* ------------------------------------------------------------ user access */

export interface UserAccess {
  isAdmin: boolean;
  isBanned: boolean;
}

/**
 * Fresh admin/ban state from the DB. The session cookie bakes isAdmin in
 * for 30 days, so privileged and state-changing paths re-check here
 * instead of trusting the cookie. Null in demo mode / unknown user.
 */
export async function getUserAccess(userId: string): Promise<UserAccess | null> {
  if (isDemoMode()) return null;
  const sb = getSupabase()!;
  const { data, error } = await sb
    .from("users")
    .select("is_admin, is_banned")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(`User access lookup failed: ${error.message}`);
  if (!data) return null;
  return { isAdmin: Boolean(data.is_admin), isBanned: Boolean(data.is_banned) };
}

/**
 * Gate for user state-changing actions (post / vote / report): demo
 * sessions only act in demo mode, banned users are refused, and a session
 * whose user row no longer exists is refused. No-op in demo mode.
 */
export async function assertCanAct(user: SessionUser): Promise<void> {
  if (isDemoMode()) return;
  if (user.isDemo) throw new ForbiddenError("Demo sessions cannot do that here.");
  const access = await getUserAccess(user.id);
  if (!access) throw new ForbiddenError("Session is no longer valid — sign in again.");
  if (access.isBanned) throw new UserBannedError();
}

export async function createPost(input: CreatePostInput, user: SessionUser): Promise<Post> {
  await assertCanAct(user);
  if (isDemoMode()) {
    const state = demoState();
    const post: Post = {
      id: randomUUID(),
      game: input.game,
      category: input.category,
      title: input.title,
      description: input.description,
      status: "open",
      tags: input.tags,
      authorName: publicAuthorName(user.displayName),
      authorId: user.id,
      patchLabel: input.patchLabel,
      createdAt: new Date().toISOString(),
      affectedCount: 0,
      cantReproduceCount: 0,
      supportCount: 0,
      opposeCount: 0,
      communityPoints: 0,
      displayAffectedCount: 0,
      displaySupportCount: 0,
      duplicateOf: null,
      removed: false,
      myVote: null,
      isSeeded: false,
      sources: [],
      community: null,
    };
    state.posts.unshift(post);
    return post;
  }

  const sb = getSupabase()!;
  const { data, error } = await sb
    .from("posts")
    .insert({
      game: input.game,
      category: input.category,
      title: input.title,
      description: input.description,
      author_id: user.id,
      patch_label: input.patchLabel,
    })
    .select("id")
    .single();
  if (error) throw new Error(`Failed to create post: ${error.message}`);
  const postId = data.id as string;

  if (input.tags.length > 0) {
    const { data: tagRows, error: tagError } = await sb
      .from("tags")
      .upsert(input.tags.map((name) => ({ name })), { onConflict: "name" })
      .select("id,name");
    if (tagError) throw new Error(`Failed to save tags: ${tagError.message}`);
    const links = (tagRows ?? []).map((t) => ({ post_id: postId, tag_id: t.id as string }));
    if (links.length) {
      const { error: linkError } = await sb.from("post_tags").insert(links);
      if (linkError) throw new Error(`Failed to link tags: ${linkError.message}`);
    }
  }

  const post = await getPost(postId, user);
  if (!post) throw new Error("Post created but could not be reloaded");
  return post;
}

/** Set (or clear, when kind is null) the user's single vote on a post. */
export async function setVote(
  postId: string,
  user: SessionUser,
  kind: VoteKind | null,
): Promise<Post> {
  await assertCanAct(user);
  const post = await getPost(postId, user);
  if (!post) throw new PostNotFoundError();

  if (!isValidVoteForCategory(post.category, kind)) {
    throw new PublicError(
      400,
      post.category === "bugs"
        ? "Bug posts accept 'affected' or 'cant_reproduce' votes"
        : "This post accepts 'support' or 'oppose' votes",
    );
  }

  if (isDemoMode()) {
    const state = demoState();
    const stored = state.posts.find((p) => p.id === postId)!;
    const key = `${user.id}:${postId}`;
    const previous = state.votes.get(key) ?? null;
    if (previous) adjustCounts(stored, previous, -1);
    if (kind) {
      adjustCounts(stored, kind, 1);
      state.votes.set(key, kind);
    } else {
      state.votes.delete(key);
    }
    return withMyVote(stored, user, state.votes);
  }

  const sb = getSupabase()!;
  if (kind === null) {
    const { error } = await sb.from("votes").delete().eq("user_id", user.id).eq("post_id", postId);
    if (error) throw new Error(`Failed to clear vote: ${error.message}`);
  } else {
    const { error } = await sb
      .from("votes")
      .upsert({ user_id: user.id, post_id: postId, kind }, { onConflict: "user_id,post_id" });
    if (error) throw new Error(`Failed to save vote: ${error.message}`);
  }
  // Cached counters are maintained by a DB trigger; reload for fresh counts.
  const updated = await getPost(postId, user);
  if (!updated) throw new Error("Post not found after voting");
  return updated;
}

export async function findSimilar(
  game: Game,
  title: string,
  category: Category | null,
  user: SessionUser | null,
): Promise<SimilarPost[]> {
  if (title.trim().length < 8) return [];

  if (!isDemoMode()) {
    const sb = getSupabase()!;
    const { data, error } = await sb.rpc("similar_posts", {
      p_game: game,
      p_title: title,
      p_category: category,
      p_limit: 5,
    });
    if (!error && data) {
      const results: SimilarPost[] = [];
      for (const row of data as { post_id: string; score: number }[]) {
        if (row.score < SIMILAR_THRESHOLD) continue;
        const post = await getPost(row.post_id, user);
        if (post) results.push({ post, score: row.score });
      }
      return results;
    }
    // Fall through to in-app scoring if the RPC is unavailable.
  }

  const candidates = await listPosts({ game, sort: "top-all" }, user);
  return candidates
    .filter((p) => p.status !== "duplicate" && p.status !== "closed")
    .map((post) => ({
      post,
      score:
        similarityScore(title, post.title, post.description) *
        (category && post.category === category ? 1 : 0.85),
    }))
    .filter((r) => r.score >= SIMILAR_THRESHOLD)
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);
}

export async function reportPost(postId: string, user: SessionUser, reason: string): Promise<void> {
  await assertCanAct(user);
  const post = await getPost(postId, user);
  if (!post) throw new PostNotFoundError();
  if (isDemoMode()) {
    demoState().reports.push({ postId, userId: user.id, reason, createdAt: new Date().toISOString() });
    return;
  }
  const sb = getSupabase()!;
  const { error } = await sb.from("reports").insert({ post_id: postId, user_id: user.id, reason });
  if (error) throw new Error(`Failed to report post: ${error.message}`);
}

export type ModerateAction =
  | { type: "set_status"; status: PostStatus }
  | { type: "remove" }
  | { type: "merge"; targetId: string };

export async function moderatePost(
  postId: string,
  admin: SessionUser,
  action: ModerateAction,
): Promise<Post> {
  if (!admin.isAdmin) throw new ForbiddenError("Admin only");
  const post = await getPost(postId, admin);
  if (!post) throw new PostNotFoundError();

  if (isDemoMode()) {
    const state = demoState();
    const stored = state.posts.find((p) => p.id === postId)!;
    if (action.type === "set_status") stored.status = action.status;
    if (action.type === "remove") stored.removed = true;
    if (action.type === "merge") {
      const target = state.posts.find((p) => p.id === action.targetId && !p.removed);
      if (!target) throw new PublicError(400, "Merge target not found");
      // Union of voters: move votes the target doesn't already have.
      const moved = { affected: 0, cant_reproduce: 0, support: 0, oppose: 0 };
      for (const [key, kind] of [...state.votes.entries()]) {
        const [uid, pid] = key.split(":");
        if (pid !== postId) continue;
        moved[kind] += 1;
        const targetKey = `${uid}:${target.id}`;
        if (!state.votes.has(targetKey)) {
          state.votes.set(targetKey, kind);
          adjustCounts(target, kind, 1);
        }
        state.votes.delete(key);
      }
      // Base counts not tied to demo voters (e.g. seeded sample counts) move
      // over too, minus the votes already transferred above.
      target.affectedCount += Math.max(0, stored.affectedCount - moved.affected);
      target.supportCount += Math.max(0, stored.supportCount - moved.support);
      target.opposeCount += Math.max(0, stored.opposeCount - moved.oppose);
      target.cantReproduceCount += Math.max(0, stored.cantReproduceCount - moved.cant_reproduce);
      stored.status = "duplicate";
      stored.duplicateOf = target.id;
    }
    return withMyVote(stored, admin, state.votes);
  }

  const sb = getSupabase()!;
  if (action.type === "set_status") {
    const { error } = await sb.from("posts").update({ status: action.status }).eq("id", postId);
    if (error) throw new Error(`Failed to set status: ${error.message}`);
  } else if (action.type === "remove") {
    const { error } = await sb.from("posts").update({ removed: true }).eq("id", postId);
    if (error) throw new Error(`Failed to remove post: ${error.message}`);
  } else {
    const { error } = await sb.rpc("merge_posts", {
      p_source_id: postId,
      p_target_id: action.targetId,
    });
    if (error) throw new Error(`Failed to merge posts: ${error.message}`);
  }
  await sb.from("moderation_actions").insert({
    post_id: postId,
    admin_id: admin.id,
    action: action.type,
    detail: JSON.stringify(action),
  });
  const updated = await getPost(postId, admin);
  // A removed post no longer loads via getPost; return the pre-action copy.
  return updated ?? { ...post, removed: action.type === "remove" };
}

/* ----------------------------------------------------------------- users */

/**
 * Find or create the app user for an external identity (Google / Reddit
 * now, PoE later). The identities table (provider + provider_user_id
 * unique) is what allows linking a PoE account to the same user when GGG
 * OAuth reopens.
 *
 * Admin rights come from ADMIN_EMAILS (matched against the verified email
 * from the identity provider). For email-bearing providers (Google/email)
 * is_admin is recomputed from the allowlist on every login, so removing an
 * email from ADMIN_EMAILS demotes that account at its next sign-in. For
 * providers without a verified email (Reddit/PoE) the stored flag is
 * preserved, since there is nothing to recompute from. Banned users are
 * refused a session entirely.
 *
 * Plain queries only — no embedded PostgREST join. The previous
 * identities->users(...) embed resolved to a wrong users shape in
 * production and broke every Google sign-in at the upsert step.
 */
export async function upsertIdentityUser(input: {
  provider: "google" | "poe" | "reddit" | "email";
  providerUserId: string;
  displayName: string;
  /** Verified email from the provider, when available (admin matching). */
  email?: string | null;
}): Promise<SessionUser> {
  const emailBearing = input.provider === "google" || input.provider === "email";
  const isAdmin = Boolean(
    input.email && adminEmails().has(input.email.trim().toLowerCase()),
  );
  // Never store/show a full email handle as the public name (Google/email
  // providers). Reddit/PoE names are already public handles; keep them —
  // unless reserved (curator/admin/GGG impersonation), which collapses to
  // the anonymous label. Reserved names are also rejected in derivation.
  const displayName = emailBearing
    ? deriveDisplayName(input.displayName, input.email)
    : isReservedDisplayName(input.displayName)
      ? ANONYMOUS_DISPLAY_NAME
      : input.displayName;

  if (isDemoMode()) {
    return {
      id: `demo-${input.provider}-${input.providerUserId}`,
      displayName,
      poeAccountName: input.provider === "poe" ? input.providerUserId : null,
      isAdmin,
      isDemo: true,
    };
  }

  const sb = getSupabase()!;
  const { data: existing, error: findError } = await sb
    .from("identities")
    .select("user_id")
    .eq("provider", input.provider)
    .eq("provider_user_id", input.providerUserId)
    .maybeSingle();
  if (findError) throw new Error(`Identity lookup failed: ${findError.message}`);

  if (existing) {
    const userId = existing.user_id as string;
    const { data: existingUser, error: userError } = await sb
      .from("users")
      .select("display_name, poe_account_name, is_admin, is_banned")
      .eq("id", userId)
      .maybeSingle();
    if (userError) throw new Error(`User lookup failed: ${userError.message}`);
    if (existingUser?.is_banned) throw new UserBannedError();
    // Email-bearing providers: recompute from the allowlist (demotion on
    // removal). Others: preserve the stored flag.
    const mergedAdmin = emailBearing ? isAdmin : Boolean(existingUser?.is_admin);
    // Keep display name / admin flag fresh.
    await sb
      .from("users")
      .update({ display_name: displayName, is_admin: mergedAdmin })
      .eq("id", userId);
    return {
      id: userId,
      displayName,
      poeAccountName: existingUser?.poe_account_name ?? null,
      isAdmin: mergedAdmin,
      isDemo: false,
    };
  }

  const { data: created, error: createError } = await sb
    .from("users")
    .insert({
      display_name: displayName,
      poe_account_name: input.provider === "poe" ? input.providerUserId : null,
      is_admin: isAdmin,
    })
    .select("id")
    .single();
  if (createError) throw new Error(`User creation failed: ${createError.message}`);

  const { error: identityError } = await sb.from("identities").insert({
    user_id: created.id as string,
    provider: input.provider,
    provider_user_id: input.providerUserId,
  });
  if (identityError) throw new Error(`Identity creation failed: ${identityError.message}`);

  return {
    id: created.id as string,
    displayName,
    poeAccountName: input.provider === "poe" ? input.providerUserId : null,
    isAdmin,
    isDemo: false,
  };
}

export { CURATOR_DISPLAY_NAME };

/**
 * System curator user for service-token admin auth (queue-review agent).
 * Always is_admin. Throws in demo mode (no users table); callers gate on
 * demo first.
 *
 * Resolution order (name-squat safe, see lib/curator.ts):
 *  1. Manual identity (provider='manual', provider_user_id='curator-agent')
 *     when migration 0006 has been applied and backfilled.
 *  2. Earliest user with the curator display name AND no identity rows —
 *     the server-created curator. Human accounts always have identities,
 *     so a squatter who signed up with the curator's name is never
 *     selected or promoted.
 *  3. Otherwise create a fresh curator row (even if a squatter holds the
 *     name; display names are not unique).
 */
let cachedCurator: SessionUser | null = null;

export async function getOrCreateCuratorUser(): Promise<SessionUser> {
  if (isDemoMode()) throw new Error("Curator user unavailable in demo mode");
  if (cachedCurator) return cachedCurator;
  const sb = getSupabase()!;

  const adopt = async (row: {
    id: string;
    poe_account_name?: string | null;
    is_admin?: boolean | null;
  }): Promise<SessionUser> => {
    if (!row.is_admin) {
      await sb.from("users").update({ is_admin: true }).eq("id", row.id);
    }
    cachedCurator = {
      id: row.id,
      displayName: CURATOR_DISPLAY_NAME,
      poeAccountName: row.poe_account_name ?? null,
      isAdmin: true,
      isDemo: false,
    };
    return cachedCurator;
  };

  // 1. Manual identity, when present.
  const { data: manualIdentity, error: manualError } = await sb
    .from("identities")
    .select("user_id")
    .eq("provider", "manual")
    .eq("provider_user_id", "curator-agent")
    .maybeSingle();
  if (manualError) throw new Error(`Curator lookup failed: ${manualError.message}`);
  if (manualIdentity) {
    const { data: manualUser, error: manualUserError } = await sb
      .from("users")
      .select("id, poe_account_name, is_admin")
      .eq("id", manualIdentity.user_id as string)
      .maybeSingle();
    if (manualUserError) throw new Error(`Curator lookup failed: ${manualUserError.message}`);
    if (manualUser) return adopt(manualUser as { id: string });
  }

  // 2. Earliest same-named row with no identities.
  const { data: named, error: findError } = await sb
    .from("users")
    .select("id, display_name, poe_account_name, is_admin, is_banned, created_at")
    .eq("display_name", CURATOR_DISPLAY_NAME)
    .order("created_at", { ascending: true });
  if (findError) throw new Error(`Curator lookup failed: ${findError.message}`);
  const candidates = (named ?? []) as {
    id: string;
    display_name: string;
    poe_account_name: string | null;
    is_admin: boolean;
    is_banned: boolean;
    created_at: string;
  }[];
  if (candidates.length > 0) {
    const { data: identityRows, error: identityError } = await sb
      .from("identities")
      .select("user_id")
      .in(
        "user_id",
        candidates.map((c) => c.id),
      );
    if (identityError) throw new Error(`Curator lookup failed: ${identityError.message}`);
    const identityUserIds = new Set((identityRows ?? []).map((r) => r.user_id as string));
    const picked = pickCuratorCandidate(candidates, identityUserIds);
    if (picked) return adopt(picked);
  }

  // 3. Create fresh (only squatters, or nobody, hold the name).
  const { data: created, error: createError } = await sb
    .from("users")
    .insert({ display_name: CURATOR_DISPLAY_NAME, is_admin: true })
    .select("id")
    .single();
  if (createError) throw new Error(`Curator creation failed: ${createError.message}`);
  cachedCurator = {
    id: created.id as string,
    displayName: CURATOR_DISPLAY_NAME,
    poeAccountName: null,
    isAdmin: true,
    isDemo: false,
  };
  return cachedCurator;
}

export function demoUser(): SessionUser {
  // Demo login is an admin only in demo mode (so moderation can be
  // exercised in preview); a demo session in a real deployment carries
  // no privileges and cannot act (see assertCanAct / adminGuard).
  return {
    id: "demo-user",
    displayName: "Demo Exile",
    poeAccountName: null,
    isAdmin: isDemoMode(),
    isDemo: true,
  };
}
