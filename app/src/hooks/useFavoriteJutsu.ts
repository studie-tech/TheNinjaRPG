import { api } from "@/app/_trpc/client";
import type { Jutsu } from "@/drizzle/schema";
import { showMutationToast } from "@/libs/toast";

/**
 * The player's favorite jutsu and the star that sets them, shared with the ranked loadout
 * builder: they are stored with the ranked loadout.
 * @param isEnabled - false while there is no character to read them for
 */
export const useFavoriteJutsu = (isEnabled = true) => {
  const utils = api.useUtils();
  const {
    data: rankedLoadout,
    isError,
    isFetching,
    refetch,
  } = api.pvpRank.getRankedLoadout.useQuery(undefined, { enabled: isEnabled });
  const { mutate, isPending: isSaving } = api.pvpRank.updateRankedLoadout.useMutation({
    onSuccess: async (data) => {
      if (!data.success) showMutationToast(data);
      await utils.pvpRank.getRankedLoadout.invalidate();
    },
  });
  /** Undefined until they are read. */
  const favoriteJutsuIds =
    rankedLoadout && (rankedLoadout.loadout.favoriteJutsuIds ?? NO_FAVORITES);
  const toggleFavorite = (jutsuId: string) => {
    if (!rankedLoadout || !favoriteJutsuIds || isSaving) return;
    mutate({
      ...rankedLoadout.loadout,
      favoriteJutsuIds: favoriteJutsuIds.includes(jutsuId)
        ? favoriteJutsuIds.filter((id) => id !== jutsuId)
        : [...favoriteJutsuIds, jutsuId],
    });
  };
  return { favoriteJutsuIds, toggleFavorite, isSaving, isError, isFetching, refetch };
};

/** The ranked loadout's cleanup drops favorites that ranked battles cannot use. */
export const canFavoriteJutsu = (
  jutsu: Pick<Jutsu, "requiredSkillId" | "battleUsageType" | "villageId">,
) => !jutsu.requiredSkillId && jutsu.battleUsageType !== "PVE" && !jutsu.villageId;

/** One list for every render, as lists built from the favorites compare it. */
const NO_FAVORITES: string[] = [];
