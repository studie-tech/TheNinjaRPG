import { useMemo } from "react";
import {
  BattleUsageTypes,
  ItemRarities,
  ItemSlotTypes,
  ItemTypes,
} from "@/drizzle/constants";
import type { ItemType } from "@/drizzle/schema";
import {
  buildFilter,
  ContentFiltering,
  defineFilteringSchema,
  toOptions,
  useContentFiltering,
} from "@/layout/ContentFiltering";
import { formatBattleUsageType } from "@/utils/string";
import { tagTypes } from "@/validators/combat";

interface ItemShopFilteringProps {
  state: ItemShopFilteringState;
  /** Popover trigger button id (unique when several shops on one page). */
  filterTriggerId?: string;
  /** Show the trigger as an icon where its label would crowd a phone toolbar. */
  iconOnly?: boolean;
}

const makeItemShopSchema = (types: readonly string[], itemTypeDefault?: ItemType) => {
  const first = (types[0] ?? "WEAPON") as ItemType;
  const initialItemType =
    itemTypeDefault && types.includes(itemTypeDefault) ? itemTypeDefault : first;
  return defineFilteringSchema({
    fields: [
      {
        id: "itemType",
        label: "Type",
        type: "single-select",
        defaultValue: initialItemType,
        includeNone: false,
        emptyValues: [],
        options: types.map((t) => ({ value: t, label: t })),
        // Item type is driven by the shop tabs, so the popover never shows it
        visibleIf: () => false,
      },
      {
        id: "name",
        label: "Name",
        type: "text",
        defaultValue: "",
        // The mobile toolbar owns both partial names and checked items.
        visibleIf: (context) => context !== "mobile",
      },
      {
        id: "effect",
        label: "Effects",
        type: "multi-select",
        defaultValue: [],
        options: tagTypes.map((ef) => ({ value: ef, label: ef })),
      },
      {
        id: "itemRarity",
        label: "Rarity",
        type: "single-select",
        defaultValue: "ANY",
        includeNone: true,
        emptyValues: ["ANY"],
        options: toOptions(ItemRarities),
        noneOption: { value: "ANY", label: "ANY" },
      },
      {
        id: "slot",
        label: "Slot",
        type: "single-select",
        defaultValue: "ANY",
        includeNone: true,
        emptyValues: ["ANY"],
        options: toOptions(ItemSlotTypes),
        noneOption: { value: "ANY", label: "ANY" },
      },
      {
        id: "battleUsageType",
        label: "Battle Type",
        type: "single-select",
        defaultValue: "ANY",
        includeNone: true,
        emptyValues: ["ANY"],
        options: BattleUsageTypes.map((t) => ({
          value: t,
          label: formatBattleUsageType(t),
        })),
        noneOption: { value: "ANY", label: "ANY" },
      },
      {
        id: "actionCostPerc",
        label: "Action Cost (%)",
        type: "number",
        defaultValue: undefined,
      },
    ] as const,
  });
};

const itemShopSchema = makeItemShopSchema(Object.values(ItemTypes));

const ItemShopFiltering: React.FC<ItemShopFilteringProps> = (props) => {
  return (
    <ContentFiltering
      schema={itemShopSchema}
      context={props.iconOnly ? "mobile" : undefined}
      state={props.state.cf}
      triggerLabel={props.iconOnly ? undefined : "Filters"}
      buttonSize={props.iconOnly ? "icon" : undefined}
      triggerClassName={
        props.iconOnly ? "pointer-coarse:h-[44px] pointer-coarse:w-[44px]" : undefined
      }
      buttonVariant="outline"
      triggerButtonId={props.filterTriggerId ?? "filter-item"}
    />
  );
};

export { ItemShopFiltering };

export const getShopFilter = (state: ItemShopFilteringState) =>
  buildFilter(state.cf, itemShopSchema);

export const useShopFiltering = (defaultType: ItemType) => {
  const schema = useMemo(
    () => makeItemShopSchema(Object.values(ItemTypes), defaultType),
    [defaultType],
  );
  const cf = useContentFiltering(schema);
  return {
    ...cf.values,
    cf,
    setName: cf.setters.name,
    setItemType: cf.setters.itemType as React.Dispatch<React.SetStateAction<ItemType>>,
  };
};

export type ItemShopFilteringState = ReturnType<typeof useShopFiltering>;
