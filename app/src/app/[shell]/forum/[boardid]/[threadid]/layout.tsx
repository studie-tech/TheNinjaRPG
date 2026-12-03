import type { Metadata } from "next";
import { buildMetadata, metadataPublicationTime, noindexMetadata } from "@/libs/seo";
import { fetchThread } from "@/queries/forum";
import { getPageForumContext } from "@/screens/forum/pageData";
import { drizzleDB } from "@/server/db";
import { stripHtmlPreview } from "@/utils/string";

/** Expose only published, publicly readable topics and derive the canonical URL from their actual board. */
export async function generateMetadata(props: {
  params: Promise<{ boardid: string; threadid: string }>;
}): Promise<Metadata> {
  const params = await props.params;
  const [context, thread] = await Promise.all([
    getPageForumContext(null),
    fetchThread(drizzleDB, params.threadid),
  ]);
  const board = context.boards.find(
    (b) => b.id === thread?.boardId && b.permissions.read,
  );
  if (!thread || thread.deletedAt || !thread.isApproved || !board)
    return noindexMetadata("Thread Not Found");
  const title = stripHtmlPreview(thread.title) || "Forum discussion";
  // An empty archive remains reachable, without advertising a discussion to index.
  if (thread.nPosts < 1) return noindexMetadata(title);
  const date = metadataPublicationTime(thread.createdAt);
  return buildMetadata({
    title,
    titleContext: date,
    description: `${board.name} forum, ${date}: ${title}. Read ${thread.nPosts} ${
      thread.nPosts === 1 ? "post" : "posts"
    } in this TheNinja-RPG community discussion.`,
    // Built from the thread's own boardId rather than the requested one. Any board id
    // resolves this route, so pairing a real thread with an unrelated board would
    // otherwise mint unlimited URLs that each declare themselves canonical.
    path: `/forum/${thread.boardId}/${params.threadid}`,
    type: "article",
  });
}

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
