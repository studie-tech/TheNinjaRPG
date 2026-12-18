import { useCallback, useMemo } from "react";
import { api } from "@/app/_trpc/client";
import {
  characterFeatureOptions,
  characterFeatureProfiles,
} from "@/libs/characterSprites/features";

/** Discover only natural-feature IDs; appearance controls never download complete design definitions. */
export const useCharacterFeatureOptions = () => {
  const library = api.gameAsset.getCharacterLibrary.useQuery(
    { profiles: characterFeatureProfiles },
    { staleTime: CHARACTER_SCENE_CATALOG_STALE_MS },
  );
  const options = useMemo(
    () =>
      characterFeatureOptions(
        library.data?.filter((design) => !design.hidden).map((design) => design.id),
      ),
    [library.data],
  );
  return { ...library, options };
};

const CHARACTER_SCENE_CATALOG_STALE_MS = 5 * 60 * 1000;

/** Saved artwork refreshes both editor discovery and compiled scene snapshots. */
export const useCharacterCatalogInvalidation = () => {
  const utils = api.useUtils();
  return useCallback(
    (profiles?: readonly string[]) => {
      const selected = profiles ? new Set(profiles) : undefined;
      const filters = selected
        ? {
            predicate: (query: { queryKey: readonly unknown[] }) => {
              const envelope = query.queryKey[1];
              const input =
                envelope && typeof envelope === "object" && "input" in envelope
                  ? envelope.input
                  : undefined;
              const ids =
                input && typeof input === "object" && "profiles" in input
                  ? input.profiles
                  : undefined;
              return !Array.isArray(ids) || ids.some((id) => selected.has(id));
            },
          }
        : undefined;
      return Promise.all([
        utils.gameAsset.getCharacterLibrary.invalidate(),
        utils.gameAsset.getCharacterCatalog.invalidate(undefined, filters),
        utils.gameAsset.getCharacterSceneCatalog.invalidate(undefined, filters),
      ]);
    },
    [utils],
  );
};
