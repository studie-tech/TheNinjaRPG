import { api } from "@/app/_trpc/client";

/** Share the book across crafting panes and check for staff edits on entry or window focus. */
export const useRecipeBook = (enabled: boolean) =>
  api.occupation.getRecipeBook.useQuery(undefined, { enabled, staleTime: 0 });

export type RecipeBookQuery = ReturnType<typeof useRecipeBook>;
