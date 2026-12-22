import { api } from "@/app/_trpc/client";

/** Reuse the book during quick Jobs tab switches and check for staff edits on entry or focus. */
export const useRecipeBook = (enabled: boolean) =>
  api.occupation.getRecipeBook.useQuery(undefined, {
    enabled,
    staleTime: 10_000,
    refetchOnMount: "always",
    refetchOnWindowFocus: "always",
  });

export type RecipeBookQuery = ReturnType<typeof useRecipeBook>;
