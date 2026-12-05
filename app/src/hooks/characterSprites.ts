import type { UseQueryResult } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import {
  characterFeatureOptions,
  characterFeatureProfiles,
} from "@/libs/characterSprites/features";
import { createCharacterSceneLibrary } from "@/libs/characterSprites/library";
import {
  loadCharacterSceneSources,
  resolveCharacterAsset,
} from "@/libs/characterSprites/manifest";
import { unpackCharacterDesigns } from "@/libs/characterSprites/transport";
import { chunkArray } from "@/utils/array";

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

/** Load explicit sheet-authoring sources; native wardrobe and item browsing use model discovery. */
export const useCharacterSheetDesigns = ({
  profiles,
  enabled = true,
}: {
  profiles?: string[];
  enabled?: boolean;
} = {}) => {
  const library = api.gameAsset.getCharacterLibrary.useQuery(
    profiles ? { profiles } : undefined,
    {
      enabled,
      staleTime: CHARACTER_SCENE_CATALOG_STALE_MS,
    },
  );
  const batches = useMemo(() => {
    const ids = enabled ? (library.data ?? []).map((design) => design.id) : [];
    return chunkArray(ids, 32);
  }, [library.data, enabled]);
  const utils = api.useUtils();
  const definitions = api.useQueries(
    (queries) =>
      batches.map((profiles) =>
        queries.gameAsset.getCharacterCatalog(
          { profiles },
          {
            staleTime: CHARACTER_SCENE_CATALOG_STALE_MS,
            trpc: { context: { skipBatch: true } },
          },
        ),
      ),
    {
      combine: combineCharacterDefinitions,
    },
  );
  const rows = useMemo(
    () =>
      library.data && definitions.pages.every(Boolean)
        ? definitions.pages.flatMap((page) => unpackCharacterDesigns(page!))
        : undefined,
    [library.data, definitions.pages],
  );
  const [hydrated, setHydrated] = useState<{
    source: typeof rows;
    data?: typeof rows;
    error?: Error;
  }>();
  const [retry, setRetry] = useState(0);
  const needsMedia = rows?.some((row) => row.characterManifest && !row.characterConfig);
  useEffect(() => {
    if (!rows || !needsMedia) return;
    let cancelled = false;
    // Immutable files are verified at the CDN boundary, never expanded through a server function.
    void Promise.all(rows.map(resolveCharacterAsset)).then(
      (data) => {
        if (!cancelled) setHydrated({ source: rows, data });
      },
      (error: unknown) => {
        if (!cancelled)
          setHydrated({
            source: rows,
            error:
              error instanceof Error
                ? error
                : new Error("Character library unavailable"),
          });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [rows, needsMedia, retry]);
  const resolved = hydrated?.source === rows ? hydrated : undefined;
  const data = needsMedia ? resolved?.data : rows;
  return {
    data,
    isPending:
      library.isPending || definitions.isPending || (!!needsMedia && !resolved),
    error: library.error ?? definitions.error ?? resolved?.error,
    refetch: async () => {
      setHydrated(undefined);
      setRetry((value) => value + 1);
      await Promise.all([
        library.refetch(),
        utils.gameAsset.getCharacterCatalog.invalidate(),
      ]);
    },
  };
};

/** Stable query aggregation keeps editing a pose or dye from rebuilding the complete staff library. */
const combineCharacterDefinitions = (
  results: readonly UseQueryResult<
    RouterOutputs["gameAsset"]["getCharacterCatalog"],
    Error
  >[],
) => ({
  pages: results.map((result) => result.data),
  isPending: results.some((result) => result.isPending),
  error: results.find((result) => result.error)?.error,
});

/** Artwork changes only when staff save it, so a recently loaded scene catalog is reused. */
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
        utils.client.gameAsset.getCharacterSceneCatalog
          .query(undefined, { context: { skipBatch: true } })
          .then((catalog) => {
            // Stop stale writes, then supply saved artwork before pending scene readers settle.
            const cancelled = utils.gameAsset.getCharacterSceneCatalog.cancel();
            utils.gameAsset.getCharacterSceneCatalog.setData(undefined, catalog);
            return cancelled;
          })
          .catch(async () => {
            // A pending obsolete response must not mark the failed refresh as fresh.
            await utils.gameAsset.getCharacterSceneCatalog.cancel();
            return utils.gameAsset.getCharacterSceneCatalog.invalidate();
          }),
      ]);
    },
    [utils],
  );
};

/**
 * Reuse a recently loaded catalog, otherwise await a fresh one. Scenes can return an older
 * snapshot while refreshing artwork for subsequent scenes; a cold cache still awaits the request.
 */
export const useCharacterCatalogLoader = ({
  revalidateInBackground = false,
  preload = false,
}: {
  revalidateInBackground?: boolean;
  /** Prepare the first scene's request alongside its parent data, before the renderer mounts. */
  preload?: boolean;
} = {}) => {
  const utils = api.useUtils();
  const prepared = useRef<Promise<CharacterCatalog> | null>(null);
  const request = useCallback(async () => {
    const cached = revalidateInBackground
      ? utils.gameAsset.getCharacterSceneCatalog.getData()
      : undefined;
    const latest = fetchCharacterSceneCatalog(utils);
    if (cached) {
      // Cached artwork remains usable if revalidation fails; a later scene retries.
      void latest.catch(() => undefined);
      return loadCharacterSceneSources(cached).then((catalog) =>
        hydrateCharacterSceneLibrary(utils, catalog),
      );
    }
    return latest;
  }, [utils, revalidateInBackground]);
  useEffect(() => {
    if (!preload) return;
    const promise = request();
    prepared.current = promise;
    // The scene consumes the same success or error; preparing it must not leak an unhandled rejection.
    void promise.catch(() => undefined);
    return () => {
      if (prepared.current === promise) prepared.current = null;
    };
  }, [preload, request]);
  return useCallback(() => {
    const promise = prepared.current;
    prepared.current = null;
    return promise ?? request();
  }, [request]);
};

/**
 * The catalog is slow to build and loads beside a scene's other data, not inside its batch.
 * It has no observers, so it is kept for the page's lifetime for the next scene to reuse;
 * a recent copy that no save invalidated answers without a request, and a scene that asks
 * while a request is in flight shares it.
 */
export const fetchCharacterSceneCatalog = (utils: ReturnType<typeof api.useUtils>) =>
  utils.gameAsset.getCharacterSceneCatalog
    .fetch(undefined, {
      staleTime: CHARACTER_SCENE_CATALOG_STALE_MS,
      gcTime: Infinity,
      trpc: { context: { skipBatch: true } },
    })
    .then(loadCharacterSceneSources)
    .then((catalog) => hydrateCharacterSceneLibrary(utils, catalog));

// One library per decoded query snapshot shares equipment hydration across scenes and previews.
const libraries = new WeakMap<CharacterCatalog, CharacterCatalog>();

/** Append selected artwork without mutating cached transport values or replacing live layout indices. */
const hydrateCharacterSceneLibrary = (
  utils: ReturnType<typeof api.useUtils>,
  catalog: CharacterCatalog,
) => {
  const held = libraries.get(catalog);
  if (held) return held;
  const library = createCharacterSceneLibrary(catalog, (profiles) =>
    utils.gameAsset.getCharacterSceneCatalog
      .fetch(
        { profiles: profiles.sort() },
        {
          staleTime: CHARACTER_SCENE_CATALOG_STALE_MS,
          gcTime: Infinity,
          trpc: { context: { skipBatch: true } },
        },
      )
      .then(loadCharacterSceneSources),
  );
  libraries.set(catalog, library);
  return library;
};
