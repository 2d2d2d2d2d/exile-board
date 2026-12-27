import { Board } from "@/components/Board";
import { getSessionUser } from "@/lib/session";
import { listPosts } from "@/lib/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getSessionUser();
  let initialPosts: Awaited<ReturnType<typeof listPosts>> = [];
  try {
    initialPosts = await listPosts({ game: "poe2", sort: "trending" }, user);
  } catch {
    initialPosts = [];
  }
  return <Board initialPosts={initialPosts} />;
}
