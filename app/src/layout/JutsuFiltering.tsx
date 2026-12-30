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
import { formatBattleUsageType } from "@/utils/string";
import { tagTypes } from "@/validators/combat";
import { rarities, statFilters } from "@/validators/statFilters";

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
        filterOptions: (opts) => opts.sort((a, b) => a.label.localeCompare(b.label)),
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
  };
};

const JutsuFiltering: React.FC<JutsuFilteringProps> = (props) => {
  const context = useContentEditContext();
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
 * The jutsu filters and exclusions as form fields, for the jutsu window's own filter window.
 * @param without - fields the window offers in another way
 */
export const JutsuFilterFields: React.FC<{
  state: JutsuFilteringState;
  without: readonly JutsuFilterField[];
}> = ({ state, without }) => {
  const context = useContentEditContext();
  return (
    <ContentFilteringFields
      schema={makeSchemaWithout(without)}
      state={state.cf}
      context={context}
    />
  );
};

export type JutsuFilterField = keyof JutsuFilteringState["cf"]["values"];

/**
 * How many jutsu filters and exclusions are set, as far as this viewer sees them.
 * @param without - fields that are not counted
 */
export const useJutsuFilterCount = (
  state: JutsuFilteringState,
  without: readonly JutsuFilterField[] = [],
) =>
  countActiveFilters(makeSchemaWithout(without), state.cf, useContentEditContext()) +
  countExclusions(state.cf);

const makeSchemaWithout = (without: readonly JutsuFilterField[]) => {
  const schema = makeJutsuFilteringSchema();
  const fields = schema.fields.filter(({ id }) => !without.includes(id));
  return { ...schema, fields: fields as unknown as typeof schema.fields };
};

export const getFilter = (state: JutsuFilteringState) =>
  buildFilter(state.cf, makeJutsuFilteringSchema());
