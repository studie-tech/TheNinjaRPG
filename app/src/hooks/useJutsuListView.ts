import { useState } from "react";
import { type JutsuFilteringState, useJutsuFilterCount } from "@/layout/JutsuFiltering";
import type { JutsuCategory } from "@/libs/jutsuSections";

/**
 * What the jutsu window lists: which of its three lists, and the category, name and
 * filters that narrow it. They hold for all three, so changing the list keeps them.
 * @param firstMode - the list until the player chooses one
 * @param modes - the lists offered where the window stands
 */
export const useJutsuListView = (
  filter: JutsuFilteringState,
  firstMode: JutsuMode,
  modes: readonly JutsuMode[],
) => {
  const [chosenMode, setMode] = useState<JutsuMode | null>(null);
  const [category, setCategory] = useState<JutsuCategory>("all");
  const [isUnusableShown, setIsUnusableShown] = useState(false);
  const mode =
    [chosenMode, firstMode].find((entry) => entry && modes.includes(entry)) ??
    modes[0] ??
    "owned";
  const search = filter.cf.values.name;
  const activeCount = useJutsuFilterCount(filter);
  const isNarrowed = activeCount > 0 || category !== "all";
  const clearFilters = () => filter.cf.reset();
  return {
    mode,
    setMode,
    /** The lists to choose from. */
    modes,
    canTrain: modes.includes("train"),
    category,
    setCategory,
    filter,
    listFilter: { category, search, isNarrowed },
    /** The owned jutsu that cannot be used now are unfolded. */
    isUnusableShown,
    toggleUnusable: () => setIsUnusableShown((isShown) => !isShown),
    /** Filters set at the filter tool. */
    filterCount: activeCount - (search ? 1 : 0),
    /** Anything narrows the list. */
    isNarrowed,
    clearFilters,
    /** Leaves nothing that narrows the list. */
    clearAll: () => {
      clearFilters();
      setCategory("all");
    },
    /** Another choice shows other jutsu. */
    key: JSON.stringify([mode, category, filter.cf.values, filter.cf.excluded]),
  };
};

export type JutsuListView = ReturnType<typeof useJutsuListView>;

/** Owned jutsu, those that can still be trained, and those that can be learned. */
export type JutsuMode = "owned" | "train" | "learn";
