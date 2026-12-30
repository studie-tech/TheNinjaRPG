import { api } from "@/app/_trpc/client";
import type { Jutsu } from "@/drizzle/schema";
import { useSingleFlight } from "@/hooks/useSingleFlight";
import { isRankedSelectableJutsu } from "@/libs/ranked_pvp";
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
  const flight = useSingleFlight<{ jutsuId: string; isFavorite: boolean }>();
  const stored =
    rankedLoadout && (rankedLoadout.loadout.favoriteJutsuIds ?? NO_FAVORITES);
  const { pending } = flight;
  /** With the star being saved, which shows at once; undefined until they are read. */
  const favoriteJutsuIds =
    stored && pending ? toggle(stored, pending.jutsuId, pending.isFavorite) : stored;
  const toggleFavorite = (jutsuId: string) => {
    if (!stored) return;
    const isFavorite = !stored.includes(jutsuId);
    void flight
      .run({ jutsuId, isFavorite }, async () => {
        // The whole loadout is written, which may have been rebuilt elsewhere meanwhile.
        const { loadout } = await utils.pvpRank.getRankedLoadout.fetch(undefined, {
          staleTime: 0,
          networkMode: "always",
        });
        const favorites = toggle(loadout.favoriteJutsuIds ?? [], jutsuId, isFavorite);
        await mutateAsync({ ...loadout, favoriteJutsuIds: favorites });
      })
      .catch(ignoreReported);
  };
  return {
    favoriteJutsuIds,
    toggleFavorite,
    /** A star is being saved; another one has to wait for it. */
    isSaving: flight.isPending,
    isError,
    isFetching,
    refetch,
  };
};

const toggle = (jutsuIds: string[], jutsuId: string, isFavorite: boolean) => {
  const others = jutsuIds.filter((id) => id !== jutsuId);
  return isFavorite ? [...others, jutsuId] : others;
};

/** The ranked loadout's cleanup drops favorites that ranked battles cannot use. */
export const canFavoriteJutsu = (
  jutsu: Pick<
    Jutsu,
    "requiredSkillId" | "battleUsageType" | "villageId" | "jutsuType" | "effects"
  >,
) =>
  !jutsu.requiredSkillId &&
  jutsu.battleUsageType !== "PVE" &&
  !jutsu.villageId &&
  isRankedSelectableJutsu(jutsu);

/** The shared handlers of reads and mutations have told the player. */
const ignoreReported = () => undefined;

/** One list for every render, as lists built from the favorites compare it. */
const NO_FAVORITES: string[] = [];
