import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { api } from "@/app/_trpc/client";
import libraryReference from "@/drizzle/data/characterModels/library.json";
import {
  readCharacterModelDesign,
  readCharacterModelLibrary,
} from "@/libs/rendering/world3d/modelLibrary";
import {
  acquireCharacterModelProfile,
  type CharacterModelSources,
  readCharacterModelIndex,
} from "@/libs/rendering/world3d/modelProfile";
import type { CharacterManifestReference } from "@/validators/characterManifest";

/** Native scenes share the public directory query; immutable model bytes remain on the media CDN. */
export const useCharacterModelSources = (): CharacterModelSources => {
  const utils = api.useUtils();
  return useCallback(async () => {
    const rows = await utils.gameAsset.getCharacterLibrary.fetch(undefined, {
      staleTime: 5 * 60 * 1000,
      trpc: { context: { skipBatch: true } },
    });
    return Object.fromEntries(
      rows.map((row) => [
        row.id,
        row.characterManifest?.format === "model" ? row.characterManifest : null,
      ]),
    );
  }, [utils]);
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
    queryFn: async ({ signal }) => {
      const source =
        reference?.format === "model"
          ? reference
          : (await readCharacterModelIndex()).profiles[id]?.manifest;
      if (!source) return null;
      const lease = acquireCharacterModelProfile(id, source);
      try {
        const model = await lease.resource;
        if (model.presentation) return model;
        const baseline = await readCharacterModelLibrary(signal),
          design = baseline.designs[id];
        if (!design || baseline.references[id]?.manifest.sha256 !== source.sha256)
          throw new Error("This model needs published native presentation metadata.");
        return {
          ...model,
          presentation: { surfaces: design.surfaces, thumbnails: design.thumbnails },
        };
      } finally {
        lease.release();
      }
    },
  });

/** Cards use their existing asset row; thumbnail discovery never makes a server query per card. */
export const useCharacterModelDesign = (
  id: string,
  reference?: CharacterManifestReference | null,
) => {
  const baseline = useCharacterModelLibrary();
  const revised = useQuery({
    queryKey: ["character-model-design", id, reference?.sha256 ?? "baseline"],
    enabled: !!baseline.data,
    staleTime: Infinity,
    queryFn: () => readCharacterModelDesign(id, reference, baseline.data!),
  });
  return {
    ...revised,
    error: baseline.error ?? revised.error,
    isPending: baseline.isPending || revised.isPending,
  };
};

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
  const revised = useQuery({
    queryKey: [
      "character-model-designs",
      library.data?.map((row) => [row.id, row.characterManifest?.sha256]),
    ],
    enabled: enabled && !!library.data && !!models.data,
    staleTime: Infinity,
    queryFn: async () =>
      Object.fromEntries(
        await Promise.all(
          library.data!.map(async (row) => [
            row.id,
            await readCharacterModelDesign(row.id, row.characterManifest, models.data!),
          ]),
        ),
      ),
  });
  const data = useMemo(
    () =>
      library.data && revised.data
        ? library.data.flatMap((row) => {
            const characterConfig = revised.data[row.id];
            return characterConfig ? [{ ...row, characterConfig }] : [];
          })
        : undefined,
    [library.data, revised.data],
  );
  return {
    data,
    isPending: library.isPending || models.isPending || revised.isPending,
    error: library.error ?? models.error ?? revised.error,
    refetch: async () => {
      await Promise.all([library.refetch(), models.refetch(), revised.refetch()]);
    },
  };
};
