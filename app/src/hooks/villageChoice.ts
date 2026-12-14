import ReactDOM from "react-dom";
import { api } from "@/app/_trpc/client";
import { bunnyImageUrl } from "@/utils/image";

/**
 * The villages a new Genin can join. The read travels on its own request rather than in a
 * batch, so it never waits for a slower procedure, such as the items refetched after the
 * exam's reward, before the chooser can show the villages.
 */
export const useVillageChoices = (enabled = true) =>
  api.village.getVillageChoices.useQuery(undefined, {
    enabled,
    staleTime: VILLAGE_CHOICES_STALE_MS,
    trpc: { context: { skipBatch: true } },
  });

/**
 * Load the village choice ahead of the lesson that asks for it, its art included, so the
 * chooser opens with every village in place.
 * @param isAhead Whether the player is on a lesson leading up to the choice.
 */
export const usePreloadedVillageChoices = (isAhead: boolean) => {
  const { data } = useVillageChoices(isAhead);
  if (isAhead) {
    for (const entry of data ?? []) {
      if (!entry.villageGraphic) continue;
      ReactDOM.preload(villageArtSrc(entry.villageGraphic), { as: "image" });
    }
  }
};

/**
 * A village's art at about the width of its widest card at 2x density: below the 1024px
 * sources, so each card loads about a third of the original's bytes.
 */
export const villageArtSrc = (graphic: string) => bunnyImageUrl(graphic, 512);

/** How long a loaded village choice is reused before it is read again. */
const VILLAGE_CHOICES_STALE_MS = 60_000;
