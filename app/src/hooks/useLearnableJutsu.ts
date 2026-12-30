import { useEffect, useState } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
import type { UserItemWithItem } from "@/drizzle/schema";
import type { JutsuListView } from "@/hooks/useJutsuListView";
import { getFilter } from "@/layout/JutsuFiltering";
import { getJutsuGroupEffectTypes } from "@/libs/jutsuDisplay";
import { getJutsuLocks } from "@/libs/jutsuRequirements";
import { uniqueJutsus } from "@/libs/jutsuSections";
import { availableRanks } from "@/libs/rank";
import type { UserWithRelations } from "@/routers/profile";

/**
 * The jutsu catalogue page by page, read while To learn is shown. It holds owned and
 * unreachable jutsu as well, which the list leaves out, so a page may add nothing to it.
 */
export const useLearnableJutsu = ({
  view,
  userData,
  userItems,
  priorities,
}: {
  view: JutsuListView;
  userData: NonNullable<UserWithRelations>;
  /** Undefined until they are read. */
  userItems: UserItemWithItem[] | undefined;
  /** What the first page opens with, as it stands now; undefined until it is known. */
  priorities: JutsuPriorities | undefined;
}) => {
  const isShown = view.mode === "learn";
  // Kept fixed across offset pages; later changes sort the loaded rows here.
  const [opening, setOpening] = useState<JutsuPriorities | null>(null);
  useEffect(() => {
    if (isShown && priorities) setOpening((first) => first ?? priorities);
  }, [isShown, priorities]);

  const input = {
    limit: 100,
    hideAi: true,
    favoriteIds: opening?.favoriteIds.slice(0, 500),
    trainingIds: opening?.trainingIds.slice(0, 500),
    ...getCatalogueFilter(view, userData),
  };
  const query = api.jutsu.getAll.useInfiniteQuery(input, {
    enabled: isShown && opening !== null,
    getNextPageParam: (lastPage) => lastPage.nextCursor,
    placeholderData: (previousData) => previousData,
  });
  const { data, hasNextPage, isError, isPlaceholderData } = query;
  const pages = data?.pages;
  // A row that moved between two reads can arrive on both pages.
  const jutsus = pages && uniqueJutsus(pages.flatMap((page) => page.data));
  const { values, debounced } = view.filter.cf;
  // The opening ones come first; one marked since then stands on its usual page.
  const loadedIds = new Set(jutsus?.map(({ id }) => id));
  const hasFavorites =
    loadedIds.size >= (input.favoriteIds?.length ?? 0) &&
    !!priorities?.favoriteIds.every(
      (id) => loadedIds.has(id) || input.favoriteIds?.includes(id),
    );

  return {
    jutsus,
    /** What of it cannot be used now, though it may be learned. */
    locks:
      jutsus && userItems
        ? getJutsuLocks(jutsus, userData, userItems, userData.userSkills)
        : undefined,
    /** The jutsu shown are those of the filter before. */
    isUpdating: isPlaceholderData || values.name !== debounced.name,
    /** The filter in use has further pages with something to show. */
    hasMore: hasNextPage && !(view.category === "favorites" && hasFavorites),
    isReadingMore: query.isFetchingNextPage,
    /** The first page for this filter could not be read; there is nothing to show. */
    isFailed: isError && !data,
    /** A later page could not be read. */
    isMoreFailed: isError && !!data,
    isRetrying: query.isFetching,
    retry: () => void (hasNextPage ? query.fetchNextPage() : query.refetch()),
    readMore: query.fetchNextPage,
    /** Changes with the filter in use. */
    key: JSON.stringify(input),
  };
};

export type LearnableJutsu = ReturnType<typeof useLearnableJutsu>;

/**
 * The catalogue's filter. Category and group narrow it where the player has not set the
 * same field; the list applies them in any case. Without a chosen rank it holds the ranks
 * within the player's reach.
 */
const getCatalogueFilter = (
  { filter, category, group }: Pick<JutsuListView, "filter" | "category" | "group">,
  { rank }: Pick<NonNullable<UserWithRelations>, "rank">,
): Partial<RouterInputs["jutsu"]["getAll"]> => ({
  rank: availableRanks(rank),
  ...(group && { effect: getJutsuGroupEffectTypes(group) }),
  ...(category === "bloodline" && { jutsuType: ["BLOODLINE" as const] }),
  ...(category !== "all" &&
    category !== "favorites" &&
    category !== "bloodline" &&
    category !== "locked" && { classification: category }),
  ...getFilter(filter),
});

/** Jutsu that open the catalogue: favorites to learn, then those in training or waiting. */
export type JutsuPriorities = { favoriteIds: string[]; trainingIds: string[] };
