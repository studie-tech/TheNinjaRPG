import { api } from "@/app/_trpc/client";
import type { Jutsu } from "@/drizzle/schema";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { showMutationToast } from "@/libs/toast";

/**
 * The player's favorite jutsu and the star that sets them. They are stored with the ranked
 * loadout, whose builder shows the same ones.
 */
export const useFavoriteJutsu = () => {
  const utils = api.useUtils();
  const {
    data: rankedLoadout,
    isError,
    isFetching,
    refetch,
  } = api.pvpRank.getRankedLoadout.useQuery();
  const { mutateAsync } = api.pvpRank.updateRankedLoadout.useMutation({
    networkMode: "always",
    onSuccess: async (data) => {
      if (!data.success) showMutationToast(data);
      await utils.pvpRank.getRankedLoadout.invalidate();
    },
  });
  const flight = useSingleFlight();
  /** Undefined until they are read. */
  const favoriteJutsuIds =
    rankedLoadout && (rankedLoadout.loadout.favoriteJutsuIds ?? NO_FAVORITES);
  const toggleFavorite = (jutsuId: string) => {
    if (!favoriteJutsuIds) return;
    const isFavorite = favoriteJutsuIds.includes(jutsuId);
    void flight
      .run(true, async () => {
        // The whole loadout is written, which may have been rebuilt elsewhere meanwhile.
        const { loadout } = await utils.pvpRank.getRankedLoadout.fetch(undefined, {
          staleTime: 0,
          networkMode: "always",
        });
        const others = (loadout.favoriteJutsuIds ?? []).filter((id) => id !== jutsuId);
        await mutateAsync({
          ...loadout,
          favoriteJutsuIds: isFavorite ? others : [...others, jutsuId],
        });
      })
      .catch(ignoreReported);
  };
  return {
    favoriteJutsuIds,
    toggleFavorite,
    isSaving: flight.isPending,
    isError,
    isFetching,
    refetch,
  };
};

/** The ranked loadout's cleanup drops favorites that ranked battles cannot use. */
export const canFavoriteJutsu = (
  jutsu: Pick<Jutsu, "requiredSkillId" | "battleUsageType" | "villageId">,
) => !jutsu.requiredSkillId && jutsu.battleUsageType !== "PVE" && !jutsu.villageId;

/** The shared handlers of reads and mutations have told the player. */
const ignoreReported = () => undefined;

/** One list for every render, as lists built from the favorites compare it. */
const NO_FAVORITES: string[] = [];
