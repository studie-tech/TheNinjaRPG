import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { api } from "@/app/_trpc/client";
import libraryReference from "@/drizzle/data/characterModels/library.json";
import { readCharacterModelLibrary } from "@/libs/rendering/world3d/modelLibrary";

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
  const models = useQuery({
    queryKey: ["character-model-library", libraryReference.sha256],
    enabled,
    staleTime: Infinity,
    queryFn: ({ signal }) => readCharacterModelLibrary(signal),
  });
  const data = useMemo(
    () =>
      library.data && models.data
        ? library.data.flatMap((row) => {
            const characterConfig = models.data.designs[row.id];
            return characterConfig ? [{ ...row, characterConfig }] : [];
          })
        : undefined,
    [library.data, models.data],
  );
  return {
    data,
    isPending: library.isPending || models.isPending,
    error: library.error ?? models.error,
    refetch: async () => {
      await Promise.all([library.refetch(), models.refetch()]);
    },
  };
};
