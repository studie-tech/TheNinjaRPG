"use client";

import { ArrowLeft, ChefHat, FlaskConical, Package, Shield, Sword } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ItemRarities, type ItemType, MAX_COOKING_BATCHES } from "@/drizzle/constants";
import type { Item, UserItemWithRelations } from "@/drizzle/schema";
import { useActivityBonusRefresh } from "@/hooks/useActivityBonusRefresh";
import { useCraftingCacheUpdate } from "@/hooks/useCraftingCacheUpdate";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { ActionSelector } from "@/layout/CombatActions";
import ContentImage from "@/layout/ContentImage";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Modal from "@/layout/Modal";
import { getActivityBonuses } from "@/libs/activityBonuses";
import {
  formatCraftingRank,
  getCraftingExperienceGain,
  getCraftingRank,
  getCraftingSeconds,
  getMissingCraftingRank,
  getTotalItemQuantity,
} from "@/libs/crafting";
import { getTerritoryWarBoost } from "@/libs/territoryWar";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { capitalizeFirstLetter } from "@/utils/string";
import { formatSecondsToTimeDisplay } from "@/utils/time";
import { useUserInfo } from "@/utils/UserContext";
import { countBoostingShrines, getShrineBoost } from "@/utils/village";

type CraftableItem = Item & {
  craftingRequirements: {
    quantity: number;
    requirementItemId: string;
    requirementItem: Item | null;
  }[];
};

type CatalogCategory = "WEAPON" | "ARMOR" | "CONSUMABLE" | "COOKING" | "OTHER";

const CATEGORY_CONFIG: Record<
  CatalogCategory,
  { label: string; icon: React.ReactNode; itemTypes: ItemType[] }
> = {
  WEAPON: {
    label: "Weapons",
    icon: <Sword className="h-8 w-8" />,
    itemTypes: ["WEAPON"],
  },
  ARMOR: {
    label: "Armor",
    icon: <Shield className="h-8 w-8" />,
    itemTypes: ["ARMOR"],
  },
  CONSUMABLE: {
    label: "Consumables",
    icon: <FlaskConical className="h-8 w-8" />,
    itemTypes: ["CONSUMABLE"],
  },
  COOKING: {
    label: "Cooking",
    icon: <ChefHat className="h-8 w-8" />,
    itemTypes: ["COOKING"],
  },
  OTHER: {
    label: "Items",
    icon: <Package className="h-8 w-8" />,
    itemTypes: ["ACCESSORY", "MATERIAL", "KEYSTONE", "CRYSTAL", "FURNITURE", "OTHER"],
  },
};

interface CraftingCatalogProps {
  craftableItems: CraftableItem[] | undefined;
  userItems: UserItemWithRelations[] | undefined;
  userData: UserWithRelations | undefined;
  /** Something is crafting or queued, so a new craft joins the queue */
  isBusy: boolean;
  isQueueFull: boolean;
}

export const CraftingCatalog: React.FC<CraftingCatalogProps> = ({
  craftableItems,
  userItems,
  userData,
  isBusy,
  isQueueFull,
}) => {
  const actionFeedback = useMutationFeedback();
  // Utils
  const utils = api.useUtils();
  useActivityBonusRefresh(userData, () => {
    void utils.profile.getUser.invalidate();
  });
  const { timeDiff = 0, prepareUserUpdate, updateUser } = useUserInfo();
  const craftingReductionPercent = userData
    ? getActivityBonuses(userData, new Date(Date.now() - timeDiff))
        .craftingReductionPercent
    : 0;
  const { prepareCraftUpdate, updateCraft } = useCraftingCacheUpdate();
  const territoryWarBoost = userData
    ? getTerritoryWarBoost(userData, new Date(Date.now() - timeDiff))
    : 0;

  // State
  const [selectedCategory, setSelectedCategory] = useState<CatalogCategory | null>(
    null,
  );
  const [selectedItemId, setSelectedItemId] = useState<string | null>(null);
  const selectedItem = selectedItemId
    ? (craftableItems?.find((item) => item.id === selectedItemId) ?? null)
    : null;
  const [searchQuery, setSearchQuery] = useState("");
  const [rarityFilter, setRarityFilter] = useState<string>("ALL");
  const [craftQuantityInput, setCraftQuantity] = useState<number>(1);
  const craftQuantity = craftQuantityInput || 1;
  const craftingExperienceGain = getCraftingExperienceGain(
    (selectedItem?.craftingExperience ?? 0) * craftQuantity,
    userData,
    territoryWarBoost,
    userData?.pvpBoost?.totalPercent ?? 0,
  );
  const craftRequestInFlight = useRef(false);

  // Craft mutation
  const craftItemMutation = api.occupation.craftItem.useMutation({
    onMutate: () => ({ user: prepareUserUpdate(), craft: prepareCraftUpdate() }),
    onSuccess: (data, _variables, context) => {
      actionFeedback.report(data);
      if (data.userRecovery && !data.success)
        void updateUser(data, { revision: context.user });
      if (data.success) {
        setSelectedItemId(null);
        setCraftQuantity(1);
        void Promise.allSettled([
          updateCraft(data, context.craft),
          updateUser(data, { revision: context.user }),
        ]);
      }
    },
    onError: (error) => {
      showMutationToast({ success: false, message: error.message });
    },
    onSettled: () => {
      craftRequestInFlight.current = false;
    },
  });

  const isCraftPending = craftItemMutation.isPending;

  // Filter items by category
  const categoryItems = useMemo(() => {
    if (!selectedCategory || !craftableItems) return [];
    return craftableItems.filter(
      (item) => getCatalogCategory(item.itemType) === selectedCategory,
    );
  }, [selectedCategory, craftableItems]);

  // Filter by search and rarity
  const filteredItems = useMemo(() => {
    let items = categoryItems;

    // Filter by rarity
    if (rarityFilter !== "ALL") {
      items = items.filter((item) => item.rarity === rarityFilter);
    }

    // Filter by search (item name + material names)
    if (searchQuery.trim()) {
      const query = searchQuery.toLowerCase().trim();
      items = items.filter((item) => {
        // Check item name
        if (item.name.toLowerCase().includes(query)) return true;
        // Check material names
        return item.craftingRequirements.some((req) => {
          const requirementName = req.requirementItem?.name;
          return requirementName
            ? requirementName.toLowerCase().includes(query)
            : false;
        });
      });
    }

    return items;
  }, [categoryItems, rarityFilter, searchQuery]);

  // Calculate max craftable for selected item
  const maxCraftable = useMemo(() => {
    if (!selectedItem || !userItems) return 0;
    let max = MAX_COOKING_BATCHES;
    for (const req of selectedItem.craftingRequirements) {
      const totalQuantity = getTotalItemQuantity(userItems, req.requirementItemId);
      const maxForThisMaterial = Math.floor(totalQuantity / req.quantity);
      max = Math.min(max, maxForThisMaterial);
    }
    return max;
  }, [selectedItem, userItems]);

  // Sync craftQuantity when maxCraftable changes
  useEffect(() => {
    if (craftQuantity > maxCraftable) {
      setCraftQuantity(Math.max(1, maxCraftable));
    }
  }, [maxCraftable, craftQuantity]);

  // Rank the user still needs before the selected item can be crafted
  const userCraftingRank = getCraftingRank(userData?.craftingExperience || 0);
  const missingCraftingRank =
    selectedItem && userData
      ? getMissingCraftingRank(selectedItem, userCraftingRank)
      : null;
  const requiredRankLabel = missingCraftingRank
    ? `Requires ${formatCraftingRank(missingCraftingRank)} rank`
    : null;

  // Deadline renders can change the numeric bonus without changing the profile object.
  const craftingTimeDisplay = useMemo(() => {
    if (!selectedItem || !userData) return "";
    const sectors = countBoostingShrines(userData.village?.sectors);
    const shrineBoost = getShrineBoost(sectors, "Crafting", userData.village);
    const totalSeconds = getCraftingSeconds(
      selectedItem,
      userCraftingRank,
      craftQuantity,
      shrineBoost,
      userData.clan?.craftingTimeBoost,
      craftingReductionPercent,
      territoryWarBoost,
    );
    return formatSecondsToTimeDisplay(totalSeconds);
  }, [
    selectedItem,
    userData,
    userCraftingRank,
    craftQuantity,
    craftingReductionPercent,
    territoryWarBoost,
  ]);

  // Check if user can craft the selected item
  const canCraft = useMemo(() => {
    if (
      !selectedItem ||
      !userItems ||
      isQueueFull ||
      missingCraftingRank ||
      !Number.isFinite(craftQuantityInput)
    ) {
      return false;
    }
    return selectedItem.craftingRequirements.every((req) => {
      const totalQuantity = getTotalItemQuantity(userItems, req.requirementItemId);
      return totalQuantity >= req.quantity * craftQuantity;
    });
  }, [
    selectedItem,
    userItems,
    craftQuantity,
    craftQuantityInput,
    isQueueFull,
    missingCraftingRank,
  ]);

  // Handle craft
  const handleCraft = () => {
    if (!selectedItem || !canCraft || craftRequestInFlight.current) return;

    // React's mutation pending state is asynchronous, so guard synchronously too.
    craftRequestInFlight.current = true;
    craftItemMutation.mutate({ itemId: selectedItem.id, quantity: craftQuantity });
  };

  // Category counts
  const categoryCounts = useMemo<Record<CatalogCategory, number>>(() => {
    const counts: Record<CatalogCategory, number> = {
      WEAPON: 0,
      ARMOR: 0,
      CONSUMABLE: 0,
      COOKING: 0,
      OTHER: 0,
    };
    if (!craftableItems) return counts;
    for (const item of craftableItems) counts[getCatalogCategory(item.itemType)]++;
    return counts;
  }, [craftableItems]);

  return (
    <>
      {!selectedCategory && actionFeedback.feedback && (
        <FeedbackAlert feedback={actionFeedback.feedback} />
      )}
      {/* Category Selection Grid */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
        {(
          Object.entries(CATEGORY_CONFIG) as [
            CatalogCategory,
            (typeof CATEGORY_CONFIG)[CatalogCategory],
          ][]
        ).map(([category, config]) => (
          <Card
            key={category}
            className="cursor-pointer transition-colors hover:bg-accent"
            onClick={() => setSelectedCategory(category)}
          >
            <CardContent className="flex flex-col items-center justify-center gap-2 p-6">
              {config.icon}
              <span className="font-semibold">{config.label}</span>
              <span className="text-muted-foreground text-sm">
                {categoryCounts[category]}{" "}
                {categoryCounts[category] === 1 ? "recipe" : "recipes"}
              </span>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Category Modal */}
      <Modal
        title={
          selectedCategory
            ? `${CATEGORY_CONFIG[selectedCategory].label} Recipes`
            : "Recipes"
        }
        isOpen={selectedCategory !== null && selectedItem === null}
        setIsOpen={(open) => {
          if (!open) {
            setSelectedCategory(null);
            setSelectedItemId(null);
            setSearchQuery("");
            setRarityFilter("ALL");
          }
        }}
        className="max-w-4xl"
      >
        {actionFeedback.feedback && (
          <FeedbackAlert feedback={actionFeedback.feedback} />
        )}
        <div className="space-y-4">
          {/* Search and Filter */}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Input
              placeholder="Search by name or material..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="flex-1"
            />
            <Select value={rarityFilter} onValueChange={setRarityFilter}>
              <SelectTrigger className="w-full sm:w-40">
                <SelectValue placeholder="Rarity" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Rarities</SelectItem>
                {ItemRarities.map((rarity) => (
                  <SelectItem key={rarity} value={rarity}>
                    {capitalizeFirstLetter(rarity)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Items Grid */}
          <ActionSelector
            items={filteredItems.map((item) => ({
              id: item.id,
              name: item.name,
              image: item.image,
              rarity: item.rarity,
              type: "item" as const,
              effects: item.effects,
              hidden: item.hidden,
            }))}
            showBgColor={false}
            showLabels={true}
            onClick={(id) => {
              setSelectedItemId(id);
              setCraftQuantity(1);
            }}
            emptyText="No recipes found"
          />
        </div>
      </Modal>

      {/* Item Detail Modal */}
      <Modal
        title="Recipe Details"
        isOpen={selectedItem !== null}
        setIsOpen={(open) => {
          if (!open && !isCraftPending) {
            setSelectedItemId(null);
            setCraftQuantity(1);
          }
        }}
        proceed_label={
          isQueueFull
            ? "Crafting Queue Full"
            : requiredRankLabel
              ? requiredRankLabel
              : !Number.isFinite(craftQuantityInput)
                ? "Enter a quantity"
                : !canCraft
                  ? "Missing Materials"
                  : isBusy
                    ? "Add to Queue"
                    : "Start Crafting"
        }
        proceed_loading_label="Crafting"
        isLoading={isCraftPending}
        keepOpenOnAccept
        proceedDisabled={!canCraft}
        onAccept={handleCraft}
        confirmClassName={
          canCraft
            ? "bg-blue-600 text-white hover:bg-blue-700"
            : "bg-red-600 text-white hover:bg-red-700"
        }
      >
        {actionFeedback.feedback && (
          <FeedbackAlert feedback={actionFeedback.feedback} />
        )}
        {selectedItem && (
          <div className="space-y-4">
            {/* Back button */}
            <Button
              variant="ghost"
              size="sm"
              disabled={isCraftPending}
              onClick={() => {
                setSelectedItemId(null);
                setCraftQuantity(1);
              }}
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back to {selectedCategory && CATEGORY_CONFIG[selectedCategory].label}
            </Button>

            {/* Item display */}
            <ItemWithEffects item={selectedItem} />

            {/* Quantity Selector */}
            <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
              <label
                htmlFor="craft-quantity"
                className="mb-2 block font-medium text-sm"
              >
                Batches (Max: {maxCraftable}; {selectedItem.craftingOutputQuantity} per
                batch)
              </label>
              <p className="mb-2 text-sm">
                Output: {craftQuantity * selectedItem.craftingOutputQuantity} items
              </p>
              <NumberInput
                id="craft-quantity"
                inputMode="numeric"
                min={maxCraftable > 0 ? 1 : 0}
                max={maxCraftable > 0 ? Math.min(maxCraftable, MAX_COOKING_BATCHES) : 0}
                value={maxCraftable > 0 ? craftQuantityInput : 0}
                onValueChange={setCraftQuantity}
                emptyFallback={1}
                disabled={maxCraftable === 0 || isCraftPending}
                className="w-full"
              />
            </div>

            {/* Crafting Info */}
            <div className="rounded-lg border border-blue-200 bg-blue-50 p-3 dark:border-blue-800 dark:bg-blue-900/20">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-sm">
                    {isBusy ? "Estimated Crafting Time:" : "Total Crafting Time:"}
                  </span>
                  <span
                    className={`text-sm font-semibold ${requiredRankLabel ? "text-red-600" : ""}`}
                  >
                    {requiredRankLabel ?? craftingTimeDisplay}
                  </span>
                </div>
                {(selectedItem.craftingExperience ?? 0) > 0 && (
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-sm">
                      {isBusy ? "Estimated Experience Gain:" : "Total Experience Gain:"}
                    </span>
                    <span className="font-semibold text-green-600 text-sm">
                      +{craftingExperienceGain} EXP
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Required Materials */}
            {selectedItem.craftingRequirements.length > 0 && (
              <div className="rounded-lg bg-slate-100 p-3 dark:bg-slate-800">
                <h4 className="mb-2 font-semibold text-sm">Required Materials</h4>
                <div className="space-y-2">
                  {selectedItem.craftingRequirements.map((req, index) => {
                    const totalQuantity = getTotalItemQuantity(
                      userItems || [],
                      req.requirementItemId,
                    );
                    const required = req.quantity * craftQuantity;
                    const hasEnough = totalQuantity >= required;

                    return (
                      <div key={index} className="flex items-center gap-2">
                        {req.requirementItem?.image && (
                          <span className="relative h-8 w-8 shrink-0">
                            <ContentImage
                              image={req.requirementItem.image}
                              alt={req.requirementItem.name || "Material"}
                              className="h-8 w-8"
                              rarity={req.requirementItem.rarity}
                            />
                          </span>
                        )}
                        <span className="flex-1 text-sm">
                          {required}x {req.requirementItem?.name || "Unknown Item"}
                        </span>
                        <div
                          className={`shrink-0 text-sm font-medium ${
                            hasEnough ? "text-green-600" : "text-red-600"
                          }`}
                        >
                          {totalQuantity}/{required}
                          {hasEnough ? " ✓" : " ✗"}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Queue notice */}
            {isBusy && (
              <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-3 dark:border-yellow-800 dark:bg-yellow-900/20">
                <p className="text-sm text-yellow-800 dark:text-yellow-200">
                  {isQueueFull
                    ? "Your crafting queue is full. Wait for a craft to start or cancel a queued one."
                    : "Materials are reserved now. This craft starts after earlier jobs; time and XP use the bonuses active then. Estimates use current bonuses."}
                </p>
              </div>
            )}
          </div>
        )}
      </Modal>
    </>
  );
};

/** The catalog category whose config lists the item type; unlisted types count as other. */
const getCatalogCategory = (itemType: ItemType): CatalogCategory =>
  (Object.keys(CATEGORY_CONFIG) as CatalogCategory[]).find((category) =>
    CATEGORY_CONFIG[category].itemTypes.includes(itemType),
  ) ?? "OTHER";

export default CraftingCatalog;
