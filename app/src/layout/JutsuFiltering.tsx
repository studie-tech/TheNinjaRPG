import { useMemo } from "react";
import {
  AttackMethods,
  AttackTargets,
  BattleUsageTypes,
  ElementNames,
  JutsuTypes,
  StatTypes,
  type UserRank,
  UserRanks,
} from "@/drizzle/constants";
import {
  buildFilter,
  ContentFiltering,
  ContentFilteringFields,
  type ContentFilteringOptions,
  countActiveFilters,
  countExclusions,
  defineFilteringSchema,
  hiddenVisibilityField,
  useContentEditContext,
  useContentFiltering,
} from "@/layout/ContentFiltering";
import NavTabs from "@/layout/NavTabs";
import { formatBattleUsageType } from "@/utils/string";
import { tagTypes } from "@/validators/combat";
import {
  getJutsuStatQuickFilter,
  jutsuStatQuickFilterSelection,
  jutsuStatQuickFilters,
  rarities,
  statFilters,
} from "@/validators/statFilters";

// Single-source schema
const makeJutsuFilteringSchema = (defaultRank: UserRank[] = []) =>
  defineFilteringSchema({
    fields: [
      { id: "name", label: "Name", type: "text", defaultValue: "" },
      {
        id: "classification",
        label: "Classification",
        type: "single-select",
        defaultValue: "None",
        includeNone: true,
        emptyValues: ["None"],
        options: StatTypes.map((t) => ({ value: t, label: t })),
      },
      {
        id: "rarity",
        label: "Rarity",
        type: "single-select",
        defaultValue: "ALL",
        includeNone: true,
        emptyValues: ["ALL", "None"],
        options: rarities.map((r) => ({ value: r, label: r })),
      },
      {
        id: "bloodline",
        label: "Bloodline",
        type: "single-select",
        defaultValue: "None",
        includeNone: true,
        emptyValues: ["None"],
        dataSource: "bloodlines",
        filterOptions: (opts, ctx) => {
          const fixed = (ctx as { fixedBloodline?: string } | undefined)
            ?.fixedBloodline;
          const filtered = fixed ? opts.filter((o) => o.value === fixed) : opts;
          return filtered.sort((a, b) => a.label.localeCompare(b.label));
        },
      },
      {
        id: "element",
        label: "Elements",
        type: "multi-select",
        defaultValue: [],
        options: ElementNames.map((e) => ({ value: e, label: e })),
      },
      {
        id: "effect",
        label: "Effects",
        type: "multi-select",
        defaultValue: [],
        options: tagTypes.map((e) => ({ value: e, label: e })),
      },
      {
        id: "stat",
        label: "Stat",
        type: "multi-select",
        defaultValue: [],
        options: statFilters.map((s) => ({ value: s, label: s })),
      },
      {
        id: "method",
        label: "Method",
        type: "single-select",
        defaultValue: "None",
        includeNone: true,
        emptyValues: ["None"],
        options: AttackMethods.map((m) => ({ value: m, label: m })),
      },
      {
        id: "jutsuType",
        label: "Jutsu Type",
        type: "multi-select",
        defaultValue: [],
        options: JutsuTypes.map((t) => ({ value: t, label: t })),
      },
      {
        id: "target",
        label: "Target",
        type: "single-select",
        defaultValue: "None",
        includeNone: true,
        emptyValues: ["None"],
        options: AttackTargets.map((t) => ({ value: t, label: t })),
      },
      {
        id: "battleUsageType",
        label: "Battle Type",
        type: "single-select",
        defaultValue: "None",
        includeNone: true,
        emptyValues: ["None"],
        options: BattleUsageTypes.map((t) => ({
          value: t,
          label: formatBattleUsageType(t),
        })),
      },
      {
        id: "actionCostPerc",
        label: "Action Cost (%)",
        type: "number",
        defaultValue: undefined,
      },
      {
        id: "rank",
        label: "Required Rank",
        type: "multi-select",
        defaultValue: defaultRank,
        options: UserRanks.map((r) => ({ value: r, label: r })),
      },
      {
        id: "requiredLevel",
        label: "Required Level",
        type: "number",
        defaultValue: undefined,
      },
      hiddenVisibilityField(),
      {
        id: "villageId",
        label: "Village",
        type: "single-select",
        defaultValue: "None",
        includeNone: true,
        emptyValues: ["None"],
        dataSource: "villages",
        filterOptions: (opts) => opts.sort((a, b) => a.label.localeCompare(b.label)),
      },
    ] as const,
    exclusions: [
      { key: "excludedJutsuTypes", label: "Jutsu Types", options: [...JutsuTypes] },
      {
        key: "excludedClassifications",
        label: "Classifications",
        options: [...StatTypes],
      },
      {
        key: "excludedRarities",
        label: "Rarities",
        options: [...(rarities as readonly string[])] as string[],
      },
      { key: "excludedRanks", label: "Ranks", options: [...UserRanks] },
      { key: "excludedMethods", label: "Methods", options: [...AttackMethods] },
      { key: "excludedTargets", label: "Targets", options: [...AttackTargets] },
      { key: "excludedElements", label: "Elements", options: [...ElementNames] },
      { key: "excludedEffects", label: "Effects", options: [...tagTypes] },
      { key: "excludedStats", label: "Stats", options: [...statFilters] },
    ] as const,
  });

export type JutsuFilteringState = ReturnType<typeof useFiltering>;

interface JutsuFilteringProps {
  state: JutsuFilteringState;
  fixedBloodline?: string | null;
  disabled?: boolean;
}

export const useFiltering = (
  defaultRank?: UserRank[],
  options?: ContentFilteringOptions,
) => {
  const schema = useMemo(() => makeJutsuFilteringSchema(defaultRank), [defaultRank]);
  const cf = useContentFiltering(schema, options);
  return {
    ...cf.values,
    cf,
    setEffect: cf.setters.effect,
    setRank: cf.setters.rank,
    setStat: cf.setters.stat,
  };
};

const JutsuFiltering: React.FC<JutsuFilteringProps> = (props) => {
  const context = {
    ...useContentEditContext(),
    fixedBloodline: props.fixedBloodline ?? undefined,
  };
  return (
    <ContentFiltering
      schema={makeJutsuFilteringSchema()}
      state={props.state.cf}
      context={context}
      disabled={props.disabled}
    />
  );
};

export default JutsuFiltering;

/**
 * One-tap stat filters above a jutsu list. They drive the same "Stat" field as the full
 * filter, so both stay in sync; a custom stat selection leaves no quick filter active.
 */
export const JutsuStatQuickFilters: React.FC<{ state: JutsuFilteringState }> = ({
  state,
}) => {
  const current = getJutsuStatQuickFilter(state.stat);
  return (
    <div className="overflow-x-auto overflow-y-hidden">
      <div className="mx-auto w-max min-w-full">
        <NavTabs
          remember={false}
          current={current ?? "Custom"}
          options={jutsuStatQuickFilters}
          onChange={(value) => {
            const option = jutsuStatQuickFilters.find((o) => o === value);
            if (option) state.setStat(jutsuStatQuickFilterSelection(option));
          }}
          className="min-h-10 whitespace-nowrap px-2 py-2"
        />
      </div>
    </div>
  );
};

/** Every jutsu filter and exclusion, for the jutsu window's own filter window. */
export const JutsuFilterFields: React.FC<{ state: JutsuFilteringState }> = ({
  state,
}) => {
  const context = useContentEditContext();
  return (
    <ContentFilteringFields
      schema={makeJutsuFilteringSchema()}
      state={state.cf}
      context={context}
    />
  );
};

/** How many jutsu filters and exclusions are set, as far as this viewer sees them. */
export const useJutsuFilterCount = (state: JutsuFilteringState) =>
  countActiveFilters(makeJutsuFilteringSchema(), state.cf, useContentEditContext()) +
  countExclusions(state.cf);

export const getFilter = (state: JutsuFilteringState) =>
  buildFilter(state.cf, makeJutsuFilteringSchema());
