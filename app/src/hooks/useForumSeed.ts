import { api, type RouterOutputs } from "@/app/_trpc/client";
import { useRenderedForViewer } from "@/hooks/useRenderedForViewer";

/** Seed forum navigation and allow page data from the same account and player view. */
export const useForumSeed = (
  { initialContext, renderedFor, fetchedAt }: ForumSeed,
  playsAsPlayer: boolean | undefined,
) => {
  const seeded =
    useRenderedForViewer(renderedFor) &&
    (playsAsPlayer === undefined || playsAsPlayer === initialContext.playsAsPlayer);
  api.forum.getContext.useQuery(undefined, {
    initialData: seeded ? initialContext : undefined,
    initialDataUpdatedAt: fetchedAt,
  });
  return seeded;
};

export type ForumSeed = {
  initialContext: RouterOutputs["forum"]["getContext"];
  /** The account the server rendered the seeds for, or null for a guest. */
  renderedFor: string | null;
  /** Server render time; a replayed render's seed data is stale rather than fresh. */
  fetchedAt: number;
};
