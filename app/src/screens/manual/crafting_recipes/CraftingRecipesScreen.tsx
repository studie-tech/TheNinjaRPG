"use client";

import { Hammer } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Badge } from "@/components/ui/badge";
import { ItemRarities, ItemTypes } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import ContentBox from "@/layout/ContentBox";
import {
  ContentFiltering,
  defineFilteringSchema,
  toOptions,
  useContentFiltering,
} from "@/layout/ContentFiltering";
import Image from "@/layout/Image";
import ItemWithEffects from "@/layout/ItemWithEffects";
import Loader from "@/layout/Loader";
import { formatCraftingRank, getMissingCraftingRank } from "@/libs/crafting";

/** Render the manual crafting_recipes screen independently of its route adapter. */
export function CraftingRecipesScreen() {
  return <RecipeList />;
}

/** Occupation navigation selects the player's compact recipe book. The public manual includes full item details. */
export function RecipeList({ navigation }: { navigation?: React.ReactNode }) {
  const book = !!navigation;
  // State
  const filters = useContentFiltering(recipeFilteringSchema);
  const { name, itemType, itemRarity } = filters.debounced;
  const nameQuery = name.toLowerCase();

  const all = api.occupation.getCraftableItems.useQuery(undefined, { enabled: !book });
  const personal = api.occupation.getRecipeBook.useQuery(undefined, {
    enabled: book,
    refetchOnMount: "always",
  });
  const { data: craftableItems, isFetching, isError, refetch } = book ? personal : all;

  // Only items with crafting requirements, narrowed by the recipe filters
  const filteredItems = craftableItems?.filter(
    (item) =>
      item.craftingRequirements.length > 0 &&
      (itemType === "ANY" || item.itemType === itemType) &&
      (itemRarity === "ANY" || item.rarity === itemRarity) &&
      item.name.toLowerCase().includes(nameQuery),
  );

  return (
    <>
      <ContentBox
        title={book ? "Recipe Book" : "Crafting Recipes"}
        subtitle={book ? "Your available recipes" : "All recipes for crafting items"}
        defaultBackHref={book ? "/profile" : "/manual"}
        topRightContent={
          <div className="flex flex-wrap items-center gap-2">
            {navigation}
            <ContentFiltering
              schema={recipeFilteringSchema}
              state={filters}
              triggerButtonId="filter-item"
            />
          </div>
        }
      >
        {book ? (
          <p>
            Use recipe items to learn more recipes. You keep them when you change
            occupations.
          </p>
        ) : (
          <p>
            These are all the recipes available through the Crafting occupation. Each
            recipe shows the materials required to craft the item. To craft items, you
            must have the Crafting occupation selected and the required materials in
            your inventory. Some recipes must be learned first.
          </p>
        )}
      </ContentBox>
      <ContentBox
        title="Recipe Database"
        initialBreak={true}
        subtitle={`${filteredItems?.length ?? 0} crafting recipe${filteredItems?.length === 1 ? "" : "s"}`}
      >
        {isError && (
          <p role="alert">
            Could not load recipes.{" "}
            <button type="button" className="underline" onClick={() => void refetch()}>
              Try again
            </button>
          </p>
        )}
        {isFetching && <Loader explanation="Loading crafting recipes" />}
        {!isFetching && filteredItems && filteredItems.length === 0 && (
          <p className="py-8 text-center text-muted-foreground">
            {book && !craftableItems?.length
              ? "Use a recipe item to learn your first recipe."
              : "No crafting recipes found matching your filters."}
          </p>
        )}
        {!isFetching &&
          filteredItems?.map((item) => (
            <div
              key={item.id}
              className={
                book
                  ? "bg-card mb-3 flex items-start gap-3 rounded-lg border p-3 last:mb-0"
                  : "mb-4"
              }
            >
              {book ? (
                item.image && (
                  <Image
                    src={item.image}
                    alt=""
                    width={64}
                    height={64}
                    className="shrink-0 rounded-md"
                  />
                )
              ) : (
                <ItemWithEffects item={item as Item} />
              )}
              <div
                className={
                  book
                    ? "min-w-0 wrap-anywhere"
                    : "mt-2 ml-4 rounded-lg border border-slate-200 bg-slate-100 p-3 dark:border-slate-700 dark:bg-slate-800"
                }
              >
                {book && (
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="text-lg font-semibold">{item.name}</h3>
                    {item.requiresRecipe && <Badge variant="secondary">Learned</Badge>}
                  </div>
                )}
                <p className="mb-2 text-sm">
                  Output: {item.craftingOutputQuantity} per batch · Rank:{" "}
                  {formatCraftingRank(
                    getMissingCraftingRank(item, "NOVICE") ?? "NOVICE",
                  )}
                  {!book && item.requiresRecipe && " · Requires recipe"}
                </p>
                <div className="mb-2 flex items-center gap-2">
                  <Hammer className="h-4 w-4" />
                  <span className="font-semibold text-sm">Required Materials:</span>
                </div>
                <div className="flex flex-wrap gap-2">
                  {item.craftingRequirements.map((req) => (
                    <Badge key={req.id} variant="outline" className="text-sm">
                      {req.quantity}x {req.requirementItem?.name || "Unknown Item"}
                    </Badge>
                  ))}
                </div>
              </div>
            </div>
          ))}
      </ContentBox>
    </>
  );
}

const recipeFilteringSchema = defineFilteringSchema({
  fields: [
    { id: "name", label: "Name", type: "text", defaultValue: "" },
    {
      id: "itemType",
      label: "Item Type",
      type: "single-select",
      defaultValue: "ANY",
      includeNone: true,
      emptyValues: ["ANY"],
      options: toOptions(ItemTypes),
      noneOption: { value: "ANY", label: "ANY" },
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
  ] as const,
});
