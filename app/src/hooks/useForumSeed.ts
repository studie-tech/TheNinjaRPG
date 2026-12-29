import { useUser } from "@clerk/nextjs";
import type { Query } from "@tanstack/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";

/**
 * Seed forum navigation and allow page data from the same account and player view.
 * Until Clerk loads, the cookie that rendered the page determines the account.
 * After a session change ActiveSessionBoundary can replay the previous account's props.
 */
export const useForumSeed = (
  { initialContext, renderedFor, fetchedAt }: ForumSeed,
  playsAsPlayer: boolean | undefined,
) => {
  const { isLoaded, user } = useUser();
  const seeded =
    (!isLoaded || (user?.id ?? null) === renderedFor) &&
    (playsAsPlayer === undefined || playsAsPlayer === initialContext.playsAsPlayer);
  api.forum.getContext.useQuery(undefined, {
    initialData: seeded ? initialContext : undefined,
    initialDataUpdatedAt: fetchedAt,
  });
  return seeded;
};

/** An observer can retain a page after eviction. Only reuse it within the same player view. */
export const forumPagingOptions = (playsAsPlayer: boolean | undefined) => ({
  meta: { playsAsPlayer },
  placeholderData: <T>(previous: T, query?: Pick<Query, "meta">) =>
    query?.meta?.playsAsPlayer === playsAsPlayer ? previous : undefined,
});

export type ForumSeed = {
  initialContext: RouterOutputs["forum"]["getContext"];
  /** The account the server rendered the seeds for, or null for a guest. */
  renderedFor: string | null;
  /** Server render time; a replayed render's seed data is stale rather than fresh. */
  fetchedAt: number;
};
