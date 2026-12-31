import { useState } from "react";
import { type JutsuFilteringState, useJutsuFilterCount } from "@/layout/JutsuFiltering";
import type { JutsuEffectGroup } from "@/libs/jutsuDisplay";
import type { JutsuCategory } from "@/libs/jutsuSections";

/**
 * What the jutsu window lists: which of its three lists, and the category, group, name and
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
  const [group, setGroup] = useState<JutsuEffectGroup | null>(null);
  const [isUnusableShown, setIsUnusableShown] = useState(false);
  const mode =
    [chosenMode, firstMode].find((entry) => entry && modes.includes(entry)) ??
    modes[0] ??
    "owned";
  const search = filter.cf.values.name;
  const activeCount = useJutsuFilterCount(filter) + (group ? 1 : 0);
  const clearFilters = () => {
    filter.cf.reset();
    setGroup(null);
  };
  return {
    mode,
    setMode,
    /** The lists to choose from. */
    modes,
    canTrain: modes.includes("train"),
    category,
    setCategory,
    group,
    setGroup,
    filter,
    listFilter: { category, group, search },
    /** The owned jutsu that cannot be used now are unfolded. */
    isUnusableShown,
    toggleUnusable: () => setIsUnusableShown((isShown) => !isShown),
    /** Filters set at the filter tool. */
    filterCount: activeCount - (search ? 1 : 0),
    /** Anything narrows the list. */
    isNarrowed: activeCount > 0 || category !== "all",
    clearFilters,
    /** Leaves nothing that narrows the list. */
    clearAll: () => {
      clearFilters();
      setCategory("all");
    },
    /** Another choice shows other jutsu. */
    key: JSON.stringify([mode, category, group, filter.cf.values, filter.cf.excluded]),
  };
};

export type JutsuListView = ReturnType<typeof useJutsuListView>;

/** Owned jutsu, those that can still be trained, and those that can be learned. */
export type JutsuMode = "owned" | "train" | "learn";
