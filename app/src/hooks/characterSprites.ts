import { type QueryFilters, useQueryClient } from "@tanstack/react-query";
import { getQueryKey } from "@trpc/react-query";
import { useCallback, useMemo } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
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

/** Refresh the scene directory and library selections containing a saved design. */
export const useCharacterCatalogInvalidation = () => {
  const client = useQueryClient();
  return useCallback(
    async (profiles?: readonly string[]) => {
      const selected = profiles ? new Set(profiles) : undefined;
      const filters: QueryFilters = {
        queryKey: getQueryKey(api.gameAsset.getCharacterLibrary),
        predicate: ({ queryKey }) => {
          const key = queryKey[1] as
            | { input?: RouterInputs["gameAsset"]["getCharacterLibrary"] }
            | undefined;
          const ids = key?.input?.profiles;
          return !selected || !ids || ids.some((id) => selected.has(id));
        },
      };
      // An initial read clears invalidation when it settles. Let scene callers
      // finish that read before marking the shared directory stale.
      const pending = client
        .getQueryCache()
        .findAll({ ...filters, fetchStatus: "fetching" });
      await Promise.allSettled(pending.map((query) => query.promise));
      await client.invalidateQueries(filters);
    },
    [client],
  );
};
