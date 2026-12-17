import {
  queryOptions,
  type UseQueryResult,
  useQueries,
  useQuery,
} from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { api } from "@/app/_trpc/client";
import libraryReference from "@/drizzle/data/characterModels/library.json";
import {
  readCharacterModelDefinition,
  readCharacterModelDesign,
  readCharacterModelLibrary,
} from "@/libs/rendering/world3d/modelLibrary";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import type { CharacterManifestReference } from "@/validators/characterManifest";
import type { CharacterModelDesign } from "@/validators/characterModel";

/** Native scenes share the public directory query; immutable model bytes remain on the media CDN. */
export const useCharacterModelSources = (): ((
  refresh?: boolean,
) => ReturnType<CharacterModelSources>) => {
  const utils = api.useUtils();
  return useCallback(
    async (refresh = false) => {
      const rows = await utils.gameAsset.getCharacterLibrary.fetch(undefined, {
        staleTime: refresh ? 0 : 5 * 60 * 1000,
        trpc: { context: { skipBatch: true } },
      });
      return Object.fromEntries(
        rows.map((row) => [
          row.id,
          row.characterManifest?.format === "model" ? row.characterManifest : null,
        ]),
      );
    },
    [utils],
  );
};

/** Share immutable native browsing metadata across cards, wardrobe and the editor. */
export const useCharacterModelLibrary = (enabled = true) =>
  useQuery({
    queryKey: ["character-model-library", libraryReference.sha256],
    enabled,
    staleTime: Infinity,
    queryFn: ({ signal }) => readCharacterModelLibrary(signal),
  });

/** Load one native source for authoring; unpublished assets can import a prepared definition. */
export const useCharacterModelProfile = (
  id: string,
  reference?: CharacterManifestReference | null,
) =>
  useQuery({
    queryKey: [
      "character-model-profile",
      id,
      reference?.format === "model" ? reference.sha256 : "baseline",
    ],
    staleTime: Infinity,
    queryFn: ({ signal }) => readCharacterModelDefinition(id, reference, signal),
  });

type Library = Awaited<ReturnType<typeof readCharacterModelLibrary>>;

const designOptions = (
  id: string,
  reference: CharacterManifestReference | null | undefined,
  baseline: Library | undefined,
) =>
  queryOptions({
    queryKey: [
      "character-model-design",
      id,
      reference?.sha256 ?? "baseline",
      libraryReference.sha256,
    ],
    enabled: !!baseline,
    staleTime: Infinity,
    queryFn: async () => {
      if (!baseline) throw new Error("Character library unavailable.");
      const design = await readCharacterModelDesign(id, reference, baseline);
      if (!design) throw new Error("Character design unavailable.");
      return design;
    },
  });

/** Cards share revised definitions with the wardrobe without a server query per card. */
export const useCharacterModelDesign = (
  id: string,
  reference?: CharacterManifestReference | null,
) => {
  const baseline = useCharacterModelLibrary();
  const revised = useQuery(designOptions(id, reference, baseline.data));
  const error = baseline.error ?? revised.error;
  return {
    ...revised,
    error,
    isPending: !error && (baseline.isPending || revised.isPending),
  };
};

const combineRevisions = (results: UseQueryResult<CharacterModelDesign>[]) => ({
  designs: results.map((result) => result.data),
  pending: results.some((result) => result.isPending),
  failed: results.filter((result) => result.isError).map((result) => result.refetch),
});

/** Discover native palettes and surfaces in one CDN file; live names and visibility follow staff edits. */
export const useCharacterDesigns = ({
  profiles,
  enabled = true,
}: {
  profiles?: string[];
  enabled?: boolean;
} = {}) => {
  const library = api.gameAsset.getCharacterLibrary.useQuery(
    profiles ? { profiles } : undefined,
    { enabled, staleTime: 5 * 60 * 1000 },
  );
  const models = useCharacterModelLibrary(enabled);
  // Keep the published catalog in one query. Only staff revisions need individual
  // downloads, so one missing file cannot block unrelated designs or their retries.
  const baseline = models.data;
  const revisions = useMemo(
    () =>
      baseline && library.data
        ? library.data.filter(
            ({ id, characterManifest }) =>
              characterManifest?.format === "model" &&
              characterManifest.sha256 !== baseline.references[id]?.manifest.sha256,
          )
        : [],
    [baseline, library.data],
  );
  const revised = useQueries({
    queries: revisions.map(({ id, characterManifest }) => ({
      ...designOptions(id, characterManifest, baseline),
      enabled,
    })),
    combine: combineRevisions,
  });
  const data = useMemo(() => {
    if (!library.data || !baseline) return undefined;
    const overrides = new Map(
      revisions.map(({ id }, index) => [id, revised.designs[index]]),
    );
    return library.data.flatMap((row) => {
      // A failed revision must never reveal the obsolete palette from the baseline.
      const characterConfig = overrides.has(row.id)
        ? overrides.get(row.id)
        : baseline.designs[row.id];
      return characterConfig ? [{ ...row, characterConfig }] : [];
    });
  }, [library.data, baseline, revisions, revised.designs]);
  const error = library.error ?? models.error;
  const isPending =
    !error && (library.isPending || models.isPending || revised.pending);
  // The shared directory also lists sprite-only art outside the native catalog.
  // Explicit selections still need a warning if they have no usable model.
  const unavailable =
    data && !isPending
      ? (profiles?.length ??
          library.data?.filter(
            ({ id, characterManifest }) =>
              characterManifest?.format === "model" || baseline?.designs[id],
          ).length ??
          0) - data.length
      : 0;
  return {
    data,
    isPending,
    error,
    unavailable,
    refetch: async () => {
      await Promise.all([
        (library.error || (!models.error && !revised.failed.length)) &&
          library.refetch(),
        models.error && models.refetch(),
        ...revised.failed.map((retry) => retry()),
      ]);
    },
  };
};
