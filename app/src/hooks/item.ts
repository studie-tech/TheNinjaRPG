import { zodResolver } from "@hookform/resolvers/zod";
import { useEffect, useRef } from "react";
import { type Path, useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import {
  AttackMethods,
  AttackTargets,
  BattleUsageTypes,
  HomeFurnitureActions,
  ItemPurchaseLimitPeriods,
  ItemRarities,
  ItemSlotTypes,
  type ItemType,
  ItemTypes,
  WeaponTypes,
} from "@/drizzle/constants";
import type { CraftingRequirement, Item } from "@/drizzle/schema";
import { useContentSubmit } from "@/hooks/contentSubmit";
import { useTargetingMethodFields } from "@/hooks/targetingMethod";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { usePublicChangeNote } from "@/hooks/usePublicChangeNote";
import type { FormEntry } from "@/layout/EditContent";
import { focusWeightedCacheError } from "@/layout/WeightedCacheEditor";
import { EVOLUTION_STAT_FORM_FIELDS } from "@/libs/evolution";
import type { ZodAllTags, ZodItemInput, ZodItemType } from "@/validators/combat";
import { IncreaseStatTag, ItemValidator } from "@/validators/combat";
import { MEAL_ITEM_DEFAULTS } from "@/validators/cooking";
import { CARD_ITEM_DEFAULTS, DEFAULT_CARD_DATA } from "@/validators/itemCard";
import {
  DEFAULT_FURNITURE_DATA,
  FURNITURE_ITEM_DEFAULTS,
} from "@/validators/itemFurniture";

/**
 * Hook used when creating frontend forms for editing items
 * @param data
 */
export const useItemEditForm = (
  data: Item & { craftingRequirements: CraftingRequirement[] },
  refetch: () => Promise<unknown>,
) => {
  const utils = api.useUtils();
  const saveFeedback = useMutationFeedback();

  const changeNote = usePublicChangeNote();
  // Case type
  const expireFromStoreAt = data.expireFromStoreAt
    ? data.expireFromStoreAt.slice(0, 10)
    : "";
  const item = {
    ...data,
    characterProfile: data.characterProfile || null,
    characterColor: data.characterColor || null,
    characterMaterialColors: data.characterMaterialColors || null,
    coordinateTargeting: data.coordinateTargeting || null,
    methodSize: data.methodSize || null,
    expireFromStoreAt: expireFromStoreAt,
    crystalTargetTypes: data.crystalTargetTypes || null,
    furnitureData: data.furnitureData || null,
    villageId: data.villageId || null,
    cardData: data.cardData || null,
    craftingRequirements: data.craftingRequirements.map((req) => ({
      ids: [req.requirementItemId],
      number: req.quantity,
    })),
  };

  // Form handling
  const form = useForm<ZodItemInput, unknown, ZodItemType>({
    mode: "all",
    criteriaMode: "all",
    values: item as ZodItemInput,
    defaultValues: item as ZodItemInput,
    resolver: zodResolver(ItemValidator),
  });
  const submitContent = useContentSubmit(() => {
    saveFeedback.report({ success: true, message: "No unsaved changes" });
    form.reset(form.getValues());
  });

  const targetingFields = useTargetingMethodFields(form);
  form.register("furnitureData");
  form.register("cardData");

  // Mutation for updating item
  const { mutateAsync: updateItem, isPending: isUpdating } =
    api.item.update.useMutation({
      onSuccess: async (data) => {
        saveFeedback.report(data, "Saved");
        if (data.success) {
          form.reset(form.getValues());
          changeNote.reset();
        }
        if (data.success) {
          // Token selectors use compatibility metadata; variant labels use the item name.
          await Promise.all([
            refetch(),
            utils.item.getAllNames.invalidate(),
            utils.item.getVariantNames.invalidate(),
          ]);
        }
      },
    });

  // Form submission
  const handleItemSubmit = form.handleSubmit(
    async (data: ZodItemType) => {
      const cacheError = focusWeightedCacheError();
      if (cacheError) {
        form.clearErrors("effects");
        return;
      }
      await submitContent(item, { ...item, ...data }, (newItem) => {
        const note = changeNote.validate();
        return note
          ? updateItem({ id: item.id, data: newItem, changeNote: note })
          : Promise.resolve();
      });
    },
    (errors) => {
      const cacheError = errors.effects ? focusWeightedCacheError() : undefined;
      if (cacheError) form.clearErrors("effects");
    },
  );

  // Watch the effects
  const effects = useWatch({
    control: form.control,
    name: "effects",
  });

  // Handle updating of effects
  const setEffects = (newEffects: ZodAllTags[]) => {
    form.setValue("effects", newEffects, { shouldDirty: true });
  };

  // Watch for changes to avatar
  const imageUrl = useWatch({
    control: form.control,
    name: "image",
  });

  // Watch for changes to canBeCrafted
  const canBeCrafted = useWatch({
    control: form.control,
    name: "canBeCrafted",
  });

  const isFarmSeed = useWatch({
    control: form.control,
    name: "isFarmSeed",
  });

  const isFarmFertilizer = useWatch({
    control: form.control,
    name: "isFarmFertilizer",
  });

  // Watch for changes to itemType
  const itemType = useWatch({
    control: form.control,
    name: "itemType",
  });
  const previousItemType = useRef(itemType);
  const isFurniture = itemType === "FURNITURE";
  const isCard = itemType === "CARD";
  // Furniture and cards pin their combat columns; leaving either restores usable gear values.
  useEffect(() => {
    const previous = previousItemType.current;
    previousItemType.current = itemType;
    if (previous === itemType) return;
    if (previous === "FURNITURE")
      form.setValue("furnitureData", null, { shouldDirty: true });
    if (previous === "CARD") form.setValue("cardData", null, { shouldDirty: true });
    const defaults = isFurniture
      ? FURNITURE_ITEM_DEFAULTS
      : isCard
        ? CARD_ITEM_DEFAULTS
        : null;
    if (defaults) {
      for (const [field, value] of Object.entries(defaults)) {
        form.setValue(field as keyof ZodItemInput, field === "effects" ? [] : value, {
          shouldDirty: true,
        });
      }
      if (isFurniture)
        form.setValue(
          "furnitureData",
          { ...DEFAULT_FURNITURE_DATA },
          { shouldDirty: true },
        );
      if (isCard)
        form.setValue("cardData", { ...DEFAULT_CARD_DATA }, { shouldDirty: true });
      form.setValue("warehouseItem", false, { shouldDirty: true });
      form.clearErrors();
      void form.trigger();
    } else if (previous === "FURNITURE" || previous === "CARD") {
      form.setValue("maxImbueNumber", 1, { shouldDirty: true });
      form.setValue("maxDurability", 100, { shouldDirty: true });
    }
  }, [form, isCard, isFurniture, itemType]);

  // Hidden combat fields must still satisfy meal validation when switching item types.
  const isMeal = itemType === "MEAL";
  useEffect(() => {
    if (!isMeal) return;
    for (const [field, value] of Object.entries(MEAL_ITEM_DEFAULTS)) {
      form.setValue(field as keyof ZodItemInput, value, { shouldDirty: true });
    }
    if (!form.getValues("effects")?.length)
      form.setValue("effects", [IncreaseStatTag.parse({ target: "SELF" })]);
  }, [form, isMeal]);

  // All item names, shared by the crafting, farming, and evolution pickers.
  const { data: allItemNames } = api.item.getAllNames.useQuery();

  // Query for bloodlines for bloodline requirement dropdown
  const { data: bloodlinesData } = api.bloodline.getAllNames.useQuery();
  const { data: villages } = api.village.getAllNames.useQuery(undefined);

  const { data: requiredSkills } = api.skillTree.getAllNames.useQuery();

  // Farming details apply to seeds, fertilizers and crops; other items keep stored values hidden.
  const hasFarmDetails =
    isFarmSeed ||
    isFarmFertilizer ||
    FARM_CROP_ITEM_TYPES.has(itemType) ||
    !!data.farmYieldItemId ||
    !!data.farmExtractSeedItemId ||
    data.farmSellValue > 0 ||
    data.farmHarvestExperience > 0;

  // Object for form values, grouped into headed sections in display order
  const basics: FormEntry<Path<ZodItemType>>[] = [
    { id: "name", label: "Item Name", type: "text" },
    { id: "image", type: "avatar", href: imageUrl },
    { id: "itemType", type: "str_array", values: ItemTypes },
    { id: "rarity", type: "str_array", values: ItemRarities },
    { id: "slot", type: "str_array", values: ItemSlotTypes },
    { id: "weaponType", type: "str_array", values: WeaponTypes },
    { id: "description", type: "text", doubleWidth: true },
    { id: "battleDescription", type: "text", doubleWidth: true },
    { id: "hidden", type: "boolean" },
    { id: "isEventItem", type: "boolean" },
    {
      id: "trackHistory",
      type: "boolean",
      fullWidth: true,
      label:
        "Track item history · High-value items only. Each movement or quest roll adds a database record.",
    },
  ];
  // Add crystal target types field only for CRYSTAL items
  if (itemType === "CRYSTAL") {
    basics.push({
      id: "crystalTargetTypes",
      type: "str_array",
      values: ItemTypes,
      label: "Crystal Target Type",
    });
  }
  const combat: FormEntry<Path<ZodItemType>>[] = [
    { id: "target", type: "str_array", values: AttackTargets },
    { id: "method", type: "str_array", values: AttackMethods },
    ...targetingFields,
    { id: "battleUsageType", type: "str_array", values: BattleUsageTypes },
    { id: "cooldown", type: "number" },
    { id: "range", type: "number" },
    { id: "chakraCost", type: "number" },
    { id: "staminaCost", type: "number" },
    { id: "chakraCostReducePerLvl", type: "number" },
    { id: "staminaCostReducePerLvl", type: "number" },
    { id: "healthCostReducePerLvl", type: "number" },
    { id: "actionCostPerc", type: "number", label: "Action cost (%)" },
    { id: "healthCost", type: "number" },
    { id: "maxEquips", type: "number" },
    { id: "destroyOnUse", type: "boolean" },
    { id: "preventBattleUsage", type: "boolean" },
    { id: "maxImbueNumber", type: "number" },
    { id: "canBeImbued", type: "boolean" },
    { id: "canBeEnhanced", type: "boolean", label: "Can be enhanced (Fortify)" },
  ];
  const requirements: FormEntry<Path<ZodItemType>>[] = [
    { id: "requiredLevel", type: "number", label: "Required Level" },
    {
      id: "requiredSkillId",
      label: "Required Skill (Activated)",
      type: "db_values",
      values: requiredSkills,
      searchable: true,
      resetButton: true,
    },
    {
      id: "bloodlineId",
      type: "db_values",
      values: bloodlinesData,
      label: isCard ? "Depicted Bloodline" : "Required Bloodline",
      resetButton: true,
    },
    { id: "xpToLevel", type: "number", label: "XP Per Level" },
    {
      id: "parentItemId",
      label: "Parent Item (Evolution)",
      type: "db_values",
      values: allItemNames?.filter((i) => i.id !== item.id),
      resetButton: true,
    },
    ...EVOLUTION_STAT_FORM_FIELDS.map(
      (field) =>
        ({
          id: field.id,
          label: field.label,
          type: "number",
        }) as FormEntry<Path<ZodItemType>>,
    ),
  ];
  const shop: FormEntry<Path<ZodItemType>>[] = [
    { id: "cost", type: "number" },
    { id: "repsCost", type: "number" },
    { id: "seichiSilverCost", type: "number" },
    { id: "stackSize", type: "number" },
    { id: "canStack", type: "boolean" },
    { id: "inShop", type: "boolean" },
    { id: "purchaseLimitPeriod", type: "str_array", values: ItemPurchaseLimitPeriods },
    {
      id: "purchaseLimit",
      type: "number",
      label: "Purchase limit (units per period; NONE is unlimited)",
    },
    { id: "expireFromStoreAt", type: "date", label: "Remove from store at" },
    { id: "canBeTraded", type: "boolean" },
    {
      id: "auctionMinPrice",
      type: "number",
      label: "Auction minimum ryo per unit (blank for none)",
    },
    {
      id: "auctionMaxPrice",
      type: "number",
      label: "Auction maximum ryo per unit (blank for none)",
    },
    { id: "warehouseItem", type: "boolean", label: "Village Warehouse Item" },
    {
      id: "villageId",
      type: "db_values",
      values: villages,
      label: "Village (Syndicate for outlaw settlements)",
      resetButton: true,
      nullable: true,
    },
  ];
  const crafting: FormEntry<Path<ZodItemType>>[] = [
    { id: "canBeHunted", type: "boolean", label: "Hunting material" },
    { id: "canBeGathered", type: "boolean", label: "Gathering material" },
    {
      id: "canBeCrafted",
      type: "boolean",
      label: isMeal ? "Can be cooked in the kitchen" : "Can Be Crafted",
    },
    ...(isMeal
      ? [
          {
            id: "cookingMinLevel" as const,
            type: "number" as const,
            label: "Required Cooking level",
          },
          {
            id: "cookingTimeSeconds" as const,
            type: "number" as const,
            label: "Cooking time per meal (seconds)",
          },
          {
            id: "cookingOutputQuantity" as const,
            type: "number" as const,
            label: "Meals per batch",
          },
          {
            id: "cookingExperience" as const,
            type: "number" as const,
            label: "Cooking XP per meal (on completion)",
          },
          {
            id: "mealDurationSeconds" as const,
            type: "number" as const,
            label: "Meal effect duration (seconds)",
          },
        ]
      : [
          {
            id: "craftingExperience" as const,
            type: "number" as const,
            label: "Crafting Experience",
          },
        ]),
  ];
  if (canBeCrafted && !isMeal)
    crafting.push({
      id: "requiresRecipe",
      label: "Requires learned recipe",
      type: "boolean",
    });
  if (canBeCrafted || isMeal) {
    if (!isMeal)
      crafting.push({
        id: "craftingOutputQuantity",
        type: "number",
        label: "Items per batch",
      });
    crafting.push({
      id: "craftingRequirements",
      doubleWidth: true,
      label: isMeal
        ? "Recipe ingredients [and quantity per batch]"
        : "Crafting Requirements [and quantity]",
      type: "db_values_with_number",
      values: allItemNames?.filter((i) => i.id !== item.id) || [],
    });
  }
  const farming: FormEntry<Path<ZodItemType>>[] = [
    { id: "isFarmSeed", type: "boolean", label: "Farm Seed" },
    { id: "isFarmFertilizer", type: "boolean", label: "Farm Fertilizer" },
    ...(hasFarmDetails
      ? ([
          { id: "farmGrowTimeSeconds", type: "number", label: "Grow Time (seconds)" },
          {
            id: "farmYieldItemId",
            type: "db_values",
            values: allItemNames?.filter((i) => i.id !== item.id) ?? [],
            label: "Crop Item (yield)",
            resetButton: true,
          },
          { id: "farmMinLevel", type: "number", label: "Min Grow Level (to plant)" },
          ...(isFarmSeed
            ? [
                {
                  id: "farmPlantExperience" as const,
                  type: "number" as const,
                  label: "Plant XP",
                },
              ]
            : !isFarmFertilizer
              ? [
                  {
                    id: "farmHarvestExperience" as const,
                    type: "number" as const,
                    label: "Harvest XP",
                  },
                ]
              : []),
          {
            id: "farmSellValue",
            type: "number",
            label: isFarmSeed
              ? "Farm Shop Price (coins)"
              : "Farm Crop Sell Value (coins)",
          },
          {
            id: "farmExtractSeedItemId",
            type: "db_values",
            values: allItemNames?.filter((i) => i.id !== item.id) ?? [],
            label: "Extract → Seed Item",
            resetButton: true,
          },
          { id: "farmExtractSeedCount", type: "number", label: "Seeds Per Extraction" },
          {
            id: "farmTimeReductionSeconds",
            type: "number",
            label: "Grow Time Reduction (seconds)",
          },
          { id: "farmFertilizerExperience", type: "number", label: "Apply XP" },
        ] satisfies FormEntry<Path<ZodItemType>>[])
      : []),
  ];
  const formData = withSections([
    ["Basics", basics],
    ["Combat", combat],
    ["Requirements & evolution", requirements],
    ["Shop & trade", shop],
    ["Crafting & cooking", crafting],
    ["Farming", farming],
  ]);

  const visibleFormData = isMeal
    ? formData.filter((field) => MEAL_FORM_FIELDS.has(field.id))
    : isFurniture
      ? formData.filter((field) => FURNITURE_FORM_FIELDS.has(field.id))
      : isCard
        ? formData.filter((field) => CARD_FORM_FIELDS.has(field.id))
        : formData;
  if (isFurniture) {
    visibleFormData.splice(
      3,
      0,
      {
        id: "furnitureData.action",
        label: "Home action (blank for decoration)",
        type: "str_array",
        values: HomeFurnitureActions,
        resetButton: true,
        section: "Basics",
      },
      {
        id: "furnitureData.isFloor",
        label: "Floor decoration",
        type: "boolean",
        section: "Basics",
      },
    );
  }

  return {
    changeNote,
    saveFeedback: saveFeedback.feedback,
    item,
    effects,
    form,
    formData: visibleFormData,
    setEffects,
    handleItemSubmit,
    isUpdating,
  };
};

/** Item types harvested from farm plots, which show crop yield and seed extraction. */
const FARM_CROP_ITEM_TYPES = new Set<ItemType>(["MATERIAL", "COOKING"]);

/** Tag each entry with its section heading, keeping the sections' order. */
const withSections = (
  sections: [string, FormEntry<Path<ZodItemType>>[]][],
): FormEntry<Path<ZodItemType>>[] =>
  sections.flatMap(([section, entries]) =>
    entries.map((entry) => ({ ...entry, section })),
  );

const MEAL_FORM_FIELDS = new Set<Path<ZodItemType>>([
  "name",
  "image",
  "itemType",
  "rarity",
  "description",
  "cost",
  "repsCost",
  "seichiSilverCost",
  "stackSize",
  "canStack",
  "hidden",
  "trackHistory",
  "isEventItem",
  "inShop",
  "canBeCrafted",
  "canBeTraded",
  "auctionMinPrice",
  "auctionMaxPrice",
  "warehouseItem",
  "villageId",
  "craftingRequirements",
  "cookingMinLevel",
  "cookingTimeSeconds",
  "cookingOutputQuantity",
  "cookingExperience",
  "mealDurationSeconds",
]);

/** Item columns a card uses; its stats are edited in the card section. */
const CARD_FORM_FIELDS = new Set<Path<ZodItemType>>([
  "name",
  "image",
  "itemType",
  "rarity",
  "description",
  "hidden",
  "trackHistory",
  "bloodlineId",
  "cost",
  "repsCost",
  "seichiSilverCost",
  "inShop",
  "purchaseLimitPeriod",
  "purchaseLimit",
  "expireFromStoreAt",
  "canBeTraded",
  "auctionMinPrice",
  "auctionMaxPrice",
]);

const FURNITURE_FORM_FIELDS = new Set<Path<ZodItemType>>([
  "name",
  "itemType",
  "rarity",
  "description",
  "cost",
  "repsCost",
  "seichiSilverCost",
  "requiredLevel",
  "hidden",
  "trackHistory",
  "isEventItem",
  "inShop",
  "purchaseLimitPeriod",
  "purchaseLimit",
  "canBeCrafted",
  "canBeTraded",
  "auctionMinPrice",
  "auctionMaxPrice",
  "requiresRecipe",
  "craftingExperience",
  "craftingOutputQuantity",
  "expireFromStoreAt",
  "craftingRequirements",
]);
