"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import dynamic from "next/dynamic";
import React, { useEffect } from "react";
import type { UseFormReturn } from "react-hook-form";
import { Controller, useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NumberInput } from "@/components/ui/number-input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  MAX_ITEM_VARIANTS,
  NonActionItemTypes,
  VARIANT_COST_TYPES,
} from "@/drizzle/constants";
import type { CraftingRequirement, Item } from "@/drizzle/schema";
import { useItemEditForm } from "@/hooks/item";
import {
  type CardBalanceInput,
  useCardBalanceDraft,
  useCardMatchTest,
} from "@/hooks/kessen/useCardBalanceDraft";
import { useKessenCatalog } from "@/hooks/kessen/useKessenHub";
import { useEditorTitle } from "@/hooks/useEditorTitle";
import { useRequireRole } from "@/hooks/useRequireRole";
import { CardDataEditor } from "@/layout/CardDataEditor";
import { CharacterEquipmentFields } from "@/layout/CharacterEquipmentFields";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { ItemHelper } from "@/layout/ContentHelp";
import ContentImageSelector from "@/layout/ContentImageSelector";
import { EditContent } from "@/layout/EditContent";
import { EditorQueryFeedback } from "@/layout/EditorQueryFeedback";
import { EffectTagListEditor } from "@/layout/EffectTagListEditor";
import { FormErrorSummary } from "@/layout/FormErrorSummary";
import { FurnitureViewsEditor } from "@/layout/FurnitureViewsEditor";
import Image from "@/layout/Image";
import { itemCardDisplay } from "@/layout/items/cardDisplay";
import { KessenPackContentsEditor } from "@/layout/KessenPackContentsEditor";
import {
  CardBalancePanel,
  CardBalanceSummary,
} from "@/layout/kessen/balance/CardBalancePanel";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { PublicChangeNote } from "@/layout/PublicChangeNote";
import { QueryError } from "@/layout/QueryError";
import { SuggestChange } from "@/layout/SuggestChange";
import { isKessenPackId } from "@/libs/kessen/packs";
import { showMutationToast } from "@/libs/toast";
import { canChangeContent, isStaffRole } from "@/utils/permissions";
import { setNullsToEmptyStrings } from "@/utils/typeutils";
import type { ZodAllTags, ZodItemType } from "@/validators/combat";
import {
  DamageTag,
  getItemActivityBonusTypes,
  ItemValidatorRawSchema,
} from "@/validators/combat";
import type { ZodItemVariantType } from "@/validators/item";
import { displayCostType, ItemVariantValidator } from "@/validators/item";
import type { CardData } from "@/validators/itemCard";
import {
  DEFAULT_FURNITURE_DATA,
  type FurnitureData,
  type FurnitureVariantData,
  type FurnitureViews,
  furnitureGeometrySchema,
} from "@/validators/itemFurniture";
import { weightedCacheDraftSchema } from "@/validators/weightedCache";

/** Staff item editor with type-specific configuration and validated effects. */
export function ItemEditScreen(props: { params: { itemid: string } }) {
  const params = props.params;
  const itemId = params.itemid;
  const { userData, hasAccess } = useRequireRole(isStaffRole);

  // Queries
  const { data, isPending, isError, isFetching, refetch } =
    api.item.getItemWithCraftingRequirements.useQuery(
      { id: itemId },
      { enabled: !!itemId },
    );

  // Convert key null values to empty strings, preparing data for form
  setNullsToEmptyStrings(data);

  // Prevent unauthorized access
  if (isPending || !userData || !hasAccess) {
    return <Loader explanation="Loading data" />;
  }
  if (!data) {
    return (
      <EditorQueryFeedback
        label="item"
        subtitle="Item Management"
        backHref="/manual/item"
        isError={isError}
        isFetching={isFetching}
        onRetry={refetch}
      />
    );
  }

  return (
    <SingleEditItem
      item={data}
      refetch={refetch}
      canSave={canChangeContent(userData.role)}
    />
  );
}

// The Kessen card face and its stylesheet load only for card items.
const CardFace = dynamic(
  () => import("@/layout/kessen/CardFace").then((mod) => mod.CardFace),
  { ssr: false },
);

interface SingleEditItemProps {
  /** Staff who cannot save content still get the editor, to suggest changes. */
  canSave: boolean;
  item: Item & {
    craftingRequirements: Pick<CraftingRequirement, "requirementItemId" | "quantity">[];
  };
  refetch: () => Promise<unknown>;
}

export const SingleEditItem: React.FC<SingleEditItemProps> = (props) => {
  // Form handling
  const {
    saveFeedback,
    changeNote,
    item,
    effects,
    form,
    formData,
    setEffects,
    handleItemSubmit,
    isUpdating,
  } = useItemEditForm(props.item, props.refetch);

  const itemType = useWatch({ control: form.control, name: "itemType" });
  const canBeEnhanced = useWatch({ control: form.control, name: "canBeEnhanced" });
  const isFurniture = itemType === "FURNITURE";
  const isCard = itemType === "CARD";
  const furnitureImage = useWatch({ control: form.control, name: "image" });
  const furnitureData = useWatch({ control: form.control, name: "furnitureData" });
  const [isFurnitureMeasuring, setIsFurnitureMeasuring] = React.useState(false);
  const itemName = useWatch({ control: form.control, name: "name" });
  const heading = useEditorTitle("item", itemName);
  const itemDescription = useWatch({ control: form.control, name: "description" });
  const itemSlot = useWatch({ control: form.control, name: "slot" });
  const itemWeaponType = useWatch({ control: form.control, name: "weaponType" });
  const itemCharacterProfile = useWatch({
    control: form.control,
    name: "characterProfile",
  });
  const itemRarity = useWatch({ control: form.control, name: "rarity" });
  const itemCardData = useWatch({ control: form.control, name: "cardData" });
  // Card packs are consumables that never enter combat: only their pack fields show.
  const isPack = isKessenPackId(item.id);
  const shownFormData = isPack
    ? formData.filter((field) => PACK_FORM_FIELDS.has(field.id))
    : formData;
  const cardPreview = isCard
    ? itemCardDisplay({
        id: item.id,
        name: itemName,
        rarity: itemRarity,
        image: furnitureImage ?? "",
        cardData: (itemCardData ?? null) as CardData | null,
      })
    : null;

  const tagEditor = (
    <EffectTagListEditor
      allowFortify={!!canBeEnhanced}
      editedItemId={item.id}
      allowConsumableGrants={itemType === "CONSUMABLE"}
      allowedActivityBonuses={getItemActivityBonusTypes(itemType)}
      tagSubtitle={itemType === "MEAL" ? "Meal effect" : undefined}
      type="item"
      allowCoordinateTargeting={
        !NonActionItemTypes.includes(itemType as (typeof NonActionItemTypes)[number])
      }
      effects={effects}
      setEffects={setEffects}
      newTag={() =>
        DamageTag.parse({
          description: "placeholder",
          rounds: 0,
          residualModifier: 0,
        })
      }
      tagTitle="Item Tag"
      emptyTitle="Item Tags"
      emptyText="Please add effects to this item"
      disabled={isUpdating}
      submitLoading={isUpdating}
    />
  );

  // Show panel controls
  return (
    <>
      <ContentBox
        title={heading}
        subtitle="Item Management"
        defaultBackHref="/manual/item"
        topRightContent={
          <ItemHelper item={form.getValues() as unknown as ZodItemType} />
        }
      >
        {props.canSave && <PublicChangeNote {...changeNote} disabled={isUpdating} />}
        <EditContent
          feedback={saveFeedback}
          guardUnsavedChanges
          schema={ItemValidatorRawSchema}
          form={form as unknown as UseFormReturn<ZodItemType, any>}
          formData={shownFormData}
          showSubmit={props.canSave}
          buttonTxt="Save to Database"
          type="item"
          relationId={item.id}
          allowImageUpload={props.canSave}
          onAccept={async (values) => {
            if (!isFurnitureMeasuring) await handleItemSubmit(values);
          }}
          submitLoading={isUpdating || isFurnitureMeasuring}
          submitLoadingText={isFurnitureMeasuring ? "Measuring furniture" : "Saving"}
        >
          {(isWornItem(itemType, itemSlot) || !!itemCharacterProfile) && (
            <details className="col-span-full mt-3 rounded-md border p-2">
              <summary className="cursor-pointer font-semibold text-lg">
                Character appearance
              </summary>
              <CharacterEquipmentFields
                control={form.control}
                className="mt-3"
                item={{
                  ...item,
                  name: itemName,
                  itemType,
                  slot: itemSlot,
                  weaponType: itemWeaponType,
                }}
              />
            </details>
          )}
          {/* The card section sits above Save with a live face to check the art crop:
              beside the form where the editor is wide, above it where it is not. */}
          {isCard && (
            <CardSection
              saved={props.item}
              draft={{
                id: item.id,
                name: itemName,
                rarity: itemRarity,
                cardData: itemCardData,
              }}
            >
              {(summary) => (
                <div className="grid gap-3 @min-[560px]:grid-cols-[minmax(0,1fr)_160px]">
                  <CardStats form={form} disabled={isUpdating} />
                  <div className="order-first grid gap-2 @min-[560px]:sticky @min-[560px]:top-2 @min-[560px]:order-none @min-[560px]:self-start">
                    <div>
                      <p className="mb-1 font-semibold text-sm">Card face preview</p>
                      {cardPreview ? (
                        <span className="block aspect-[5/7] w-[160px] max-w-full">
                          <CardFace
                            card={cardPreview}
                            renderSize={160}
                            className="w-full"
                          />
                        </span>
                      ) : (
                        <p className="text-muted-foreground text-sm">
                          The preview appears once the card data is valid.
                        </p>
                      )}
                    </div>
                    {summary}
                  </div>
                </div>
              )}
            </CardSection>
          )}
          {isPack && (
            <PackSummary
              name={itemName}
              effects={effects}
              setEffects={setEffects}
              disabled={isUpdating}
            />
          )}
        </EditContent>
        {isFurniture && (
          <Controller
            control={form.control}
            name="furnitureData.views"
            render={({ field }) => (
              <FurnitureViewsEditor
                id={item.id}
                name={itemName}
                description={itemDescription}
                image={furnitureImage || ""}
                width={Number(furnitureData?.width ?? DEFAULT_FURNITURE_DATA.width)}
                groundAnchor={Number(
                  furnitureData?.groundAnchor ?? DEFAULT_FURNITURE_DATA.groundAnchor,
                )}
                geometry={
                  furnitureGeometrySchema.safeParse(furnitureData?.geometry).data
                }
                useFullFootprint={
                  Boolean(furnitureData?.isFloor) || furnitureData?.action === "sleep"
                }
                views={(field.value ?? {}) as FurnitureViews}
                onViewsChange={field.onChange}
                onMeasurementPendingChange={setIsFurnitureMeasuring}
                onBaseChange={(change) => {
                  if (change.image !== undefined)
                    form.setValue("image", change.image, {
                      shouldDirty: true,
                      shouldValidate: true,
                    });
                  const { image: _image, ...framing } = change;
                  if (Object.keys(framing).length > 0)
                    form.setValue(
                      "furnitureData",
                      { ...form.getValues("furnitureData"), ...framing },
                      { shouldDirty: true, shouldValidate: true },
                    );
                }}
                canEdit={props.canSave}
                disabled={isUpdating}
              />
            )}
          />
        )}
        <div className="mt-2 flex justify-end">
          <SuggestChange
            onSubmitted={props.canSave ? undefined : () => form.reset(form.getValues())}
            entityType="ITEM"
            entityId={item.id || null}
            getData={() => form.getValues()}
            label={props.canSave ? "Suggest instead" : "Suggest a change"}
          />
        </div>
        {/* Cards and packs have one look, set by their art. */}
        {props.canSave && !isCard && !isPack && (
          <ItemVariantsEditor
            item={item}
            furnitureData={
              isFurniture
                ? {
                    width: Number(furnitureData?.width ?? DEFAULT_FURNITURE_DATA.width),
                    groundAnchor: Number(
                      furnitureData?.groundAnchor ??
                        DEFAULT_FURNITURE_DATA.groundAnchor,
                    ),
                    isFloor: Boolean(furnitureData?.isFloor),
                    action: furnitureData?.action || null,
                  }
                : null
            }
          />
        )}
      </ContentBox>

      {isPack ? (
        // A pack's slots and odds are summarised above; its raw Weighted Cache tags stay
        // available for the changes the summary cannot make.
        <details className="mt-3 rounded-md border bg-card p-2">
          <summary className="flex min-h-[40px] cursor-pointer items-center font-semibold text-lg">
            Advanced: raw pack tags
          </summary>
          {tagEditor}
        </details>
      ) : (
        !isFurniture && !isCard && tagEditor
      )}
    </>
  );
};

/**
 * The card section: the stats editor and preview from `children`, given the live balance
 * summary for the preview column, then the full balance panel below them.
 */
export function CardSection({
  saved,
  draft,
  children,
}: {
  saved: CardBalanceInput;
  draft: CardBalanceInput;
  children: (summary: React.ReactNode) => React.ReactNode;
}) {
  const catalog = useKessenCatalog();
  const balance = useCardBalanceDraft(saved, draft, catalog.data?.cards);
  const { test, run } = useCardMatchTest();
  const { savedCatalog, savedCard, draftCard, savedFingerprint, analysis } = balance;
  return (
    <div className="@container col-span-full">
      {children(catalog.data ? <CardBalanceSummary draft={balance} /> : null)}
      {catalog.isError ? (
        <QueryError
          layout="panel"
          message={`The card catalog could not be loaded: ${catalog.error?.message ?? "unknown error"}`}
          isRetrying={catalog.isFetching}
          onRetry={() => void catalog.refetch()}
        />
      ) : !catalog.data ? (
        <Loader explanation="Loading the card catalog" />
      ) : null}
      {catalog.data ? (
        <CardBalancePanel
          draft={balance}
          test={test}
          canTest={!!savedCatalog && !!draftCard && !!analysis}
          onTest={() => {
            if (!savedCatalog || !draftCard || !savedFingerprint || !analysis) return;
            void run({
              savedCatalog,
              draftCatalog: analysis.draftCatalog,
              savedCard,
              draftCard,
              savedFingerprint,
              draftFingerprint: analysis.draftFingerprint,
            });
          }}
        />
      ) : null}
    </div>
  );
}

/** The card stats editor with the sets of the card catalog as options. */
function CardStats(props: Omit<React.ComponentProps<typeof CardDataEditor>, "sets">) {
  const { data: catalog } = useKessenCatalog();
  const sets = catalog?.cards.flatMap((card) => [
    ...card.sets,
    ...card.abilities.flatMap((ability) => ("group" in ability ? ability.group : [])),
  ]);
  return <CardDataEditor {...props} sets={sets} />;
}

/**
 * What a Kessen card pack opens: its slots, each tier's odds and the cards by name, with
 * the pity rules and the Kessen manual for the rest, and the builder that rebuilds the
 * contents from the card catalog.
 */
function PackSummary({
  name,
  effects,
  setEffects,
  disabled,
}: {
  name: string;
  effects: readonly unknown[];
  setEffects: (effects: ZodAllTags[]) => void;
  disabled: boolean;
}) {
  const { data: catalog } = useKessenCatalog();
  const names = new Map(catalog?.cards.map((card) => [card.id, card.name]));
  const caches = effects.flatMap((effect) => {
    const tag = effect as { rewardMode?: unknown; weightedCache?: unknown } | null;
    if (tag?.rewardMode !== "weightedCache") return [];
    const cache = weightedCacheDraftSchema.safeParse(tag.weightedCache);
    return cache.success ? [cache.data] : [];
  });
  return (
    <section
      aria-label="Pack contents"
      className="col-span-full rounded-md border bg-card p-3 text-sm"
    >
      <h3 className="font-semibold text-lg">Pack contents</h3>
      <p className="text-muted-foreground">
        Each Weighted Cache tag below is one group of slots. Copies beyond a card&apos;s
        copy limit are re-rolled among cards the player still needs; Epic and Legendary
        pity override the last slot. Rules and live odds:{" "}
        <Link href="/kessen?tab=rules" className="font-semibold underline">
          Kessen rules
        </Link>
        .
      </p>
      {catalog ? (
        <KessenPackContentsEditor
          name={name}
          effects={effects as ZodAllTags[]}
          cards={catalog.cards}
          disabled={disabled}
          onBuild={setEffects}
        />
      ) : (
        <Loader explanation="Loading the card catalog" />
      )}
      {caches.map((cache, index) => {
        const slots = cache.rolls
          .map(
            (roll) =>
              `${roll.count} slot${roll.count === 1 ? "" : "s"} (${roll.probability / 100}%)`,
          )
          .join(" or ");
        return (
          // Tags have no stable id; their order is the pack's slot order.
          <div key={index} className="mt-3">
            <p className="font-semibold">
              Group {index + 1}: {slots}
            </p>
            <ul className="mt-1 space-y-1">
              {cache.tiers
                .filter((tier) => tier.probability > 0)
                .map((tier) => (
                  <li key={tier.name}>
                    <b>
                      {tier.name} · {tier.probability / 100}%
                    </b>{" "}
                    <span className="text-muted-foreground">
                      ({tier.entries.length} cards)
                    </span>
                    <p className="text-muted-foreground">
                      {tier.entries
                        .flatMap((entry) =>
                          entry.items.map((row) => names.get(row.itemId) ?? row.itemId),
                        )
                        .join(", ")}
                    </p>
                  </li>
                ))}
            </ul>
          </div>
        );
      })}
    </section>
  );
}

/** Editor fields of a Kessen card pack: identity, shop and trade. */
const PACK_FORM_FIELDS = new Set<string>([
  "name",
  "image",
  "itemType",
  "rarity",
  "description",
  "hidden",
  "isEventItem",
  "cost",
  "repsCost",
  "seichiSilverCost",
  "stackSize",
  "canStack",
  "inShop",
  "purchaseLimitPeriod",
  "purchaseLimit",
  "expireFromStoreAt",
  "canBeTraded",
  "auctionMinPrice",
  "auctionMaxPrice",
]);

interface ItemVariantsEditorProps {
  item: Item;
  furnitureData?: Pick<
    FurnitureData,
    "width" | "groundAnchor" | "isFloor" | "action"
  > | null;
}

type VariantFormInput = {
  id?: string;
  name: string;
  image: string;
  requiredItemId?: string | null;
  costType: ZodItemVariantType["costType"];
  cost: number | string;
  order: number | string;
  description?: string;
  battleDescription?: string;
  furnitureData?: FurnitureVariantData | null;
  characterProfile?: ZodItemVariantType["characterProfile"];
  characterColor?: ZodItemVariantType["characterColor"];
  characterMaterialColors?: ZodItemVariantType["characterMaterialColors"];
};

const ItemVariantsEditor: React.FC<ItemVariantsEditorProps> = ({
  item,
  furnitureData,
}) => {
  const itemId = item.id;
  const isFurniture = Boolean(furnitureData);
  const utils = api.useUtils();
  const [editingVariant, setEditingVariant] = React.useState<ZodItemVariantType | null>(
    null,
  );
  const [showForm, setShowForm] = React.useState(false);
  const variantOperationInFlightRef = React.useRef(false);
  const [isFurnitureMeasuring, setIsFurnitureMeasuring] = React.useState(false);

  const { data: variants } = api.item.getItemVariants.useQuery({ itemId });
  const { data: unlockItems } = api.item.getAllNames.useQuery();

  useEffect(() => {
    if (
      editingVariant?.id &&
      variants &&
      !variants.some((variant) => variant.id === editingVariant.id)
    ) {
      setEditingVariant(null);
      setShowForm(false);
    }
  }, [editingVariant, variants]);

  const upsert = api.item.upsertItemVariant.useMutation({
    onSuccess: async (result) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success) {
        await Promise.all([
          utils.item.getItemVariants.invalidate({ itemId }),
          utils.item.getVariantNames.invalidate(),
        ]);
        setShowForm(false);
        setEditingVariant(null);
      }
    },
    onSettled: () => {
      variantOperationInFlightRef.current = false;
    },
  });

  const remove = api.item.deleteItemVariant.useMutation({
    onSuccess: async (result) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success) {
        await Promise.all([
          utils.item.getItemVariants.invalidate({ itemId }),
          utils.item.getVariantNames.invalidate(),
        ]);
      }
    },
    onSettled: () => {
      variantOperationInFlightRef.current = false;
    },
  });

  const variantOperationPending = upsert.isPending || remove.isPending;
  const deletingVariantId = remove.isPending ? remove.variables?.variantId : undefined;

  const deleteVariant = (variantId: string) => {
    // mutate() updates React state asynchronously, so guard duplicate activations with
    // a ref before starting the request.
    if (variantOperationInFlightRef.current) return;
    variantOperationInFlightRef.current = true;
    remove.mutate({ variantId });
  };

  const form = useForm<VariantFormInput, unknown, ZodItemVariantType>({
    resolver: zodResolver(ItemVariantValidator) as any,
    defaultValues: {
      name: "",
      image: "",
      requiredItemId: null,
      costType: "MONEY",
      cost: 0,
      order: 1,
      furnitureData: null,
    },
  });

  useEffect(() => {
    if (editingVariant) {
      form.reset(editingVariant);
    } else {
      form.reset({
        name: "",
        image: "",
        requiredItemId: null,
        costType: "MONEY",
        cost: 0,
        order: (variants?.length ?? 0) + 1,
        description: "",
        battleDescription: "",
        furnitureData: null,
      });
    }
    // variants?.length intentionally omitted: order is computed once at form-open time,
    // not on every background refetch. showForm is included so the default order
    // re-computes when the blank editor opens with the latest variants count.
  }, [editingVariant, form, showForm]);

  const variantCostType = useWatch({ control: form.control, name: "costType" });
  const imageValue = useWatch({ control: form.control, name: "image" });
  const variantName = useWatch({ control: form.control, name: "name" });
  const variantDescription = useWatch({ control: form.control, name: "description" });
  const variantFurniture = useWatch({ control: form.control, name: "furnitureData" });

  const onSubmit = form.handleSubmit((data) => {
    if (variantOperationInFlightRef.current || isFurnitureMeasuring) return;
    variantOperationInFlightRef.current = true;
    upsert.mutate({
      itemId,
      variant: {
        ...data,
        requiredItemId: data.costType === "VARIANT_TOKEN" ? data.requiredItemId : null,
        furnitureData: isFurniture ? data.furnitureData : null,
      },
    });
  });

  return (
    <div className="mt-6">
      <h2 className="mb-2 font-semibold text-lg">
        Item Variants (max {MAX_ITEM_VARIANTS})
      </h2>

      {variants && variants.length > 0 && (
        <table className="mb-4 w-full text-sm">
          <thead>
            <tr className="border-b">
              <th className="py-1 text-left">Order</th>
              <th className="py-1 text-left">Name</th>
              <th className="py-1 text-left">Cost Type</th>
              <th className="py-1 text-left">Cost</th>
              <th className="py-1 text-left">Preview</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {variants.map((v) => {
              const isDeleting = deletingVariantId === v.id;
              return (
                <tr
                  key={v.id}
                  className="border-b"
                  aria-busy={isDeleting}
                  data-testid={`item-variant-row-${v.id}`}
                >
                  <td className="py-1">{v.order}</td>
                  <td className="py-1">{v.name}</td>
                  <td className="py-1">{displayCostType(v.costType)}</td>
                  <td className="py-1">{v.cost}</td>
                  <td className="py-1">
                    {v.image && (
                      <Image
                        src={v.image}
                        alt={v.name}
                        width={40}
                        height={40}
                        className="rounded"
                      />
                    )}
                  </td>
                  <td className="py-1">
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        disabled={variantOperationPending}
                        onClick={() => {
                          setEditingVariant({
                            ...v,
                            description: v.description ?? undefined,
                            battleDescription: v.battleDescription ?? undefined,
                          });
                          setShowForm(true);
                        }}
                      >
                        Edit
                      </Button>
                      <Confirm
                        title="Delete Variant"
                        disabled={variantOperationPending}
                        button={
                          <Button
                            variant="destructive"
                            size="sm"
                            disabled={variantOperationPending}
                            loading={isDeleting}
                          >
                            {isDeleting ? "Deleting" : "Delete"}
                          </Button>
                        }
                        onAccept={() => deleteVariant(v.id)}
                      >
                        <p>
                          Delete this variant? Players who have already unlocked it will
                          lose access.
                        </p>
                      </Confirm>
                      {isDeleting && (
                        <span role="status" className="sr-only" aria-live="polite">
                          Deleting {v.name}…
                        </span>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}

      {!showForm && (variants?.length ?? 0) < MAX_ITEM_VARIANTS && (
        <Button
          variant="outline"
          disabled={variantOperationPending}
          onClick={() => {
            setEditingVariant(null);
            setShowForm(true);
          }}
        >
          + Add Variant
        </Button>
      )}

      {showForm && (
        <form
          onSubmit={onSubmit}
          className="mt-2 space-y-3 rounded border p-4"
          aria-busy={variantOperationPending}
        >
          <FormErrorSummary form={form} />
          <fieldset disabled={variantOperationPending} className="space-y-3">
            <h3 className="font-medium">
              {editingVariant ? "Edit Variant" : "New Variant"}
            </h3>
            <CharacterEquipmentFields
              control={form.control}
              item={item}
              variant={{ name: variantName }}
            />
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="variant-name" className="font-medium text-sm">
                  Name
                </label>
                <Input
                  id="variant-name"
                  {...form.register("name")}
                  placeholder="e.g. Red Edition"
                />
                {form.formState.errors.name && (
                  <p className="mt-1 text-destructive text-xs">
                    {form.formState.errors.name.message}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="variant-order" className="font-medium text-sm">
                  Order (1–{MAX_ITEM_VARIANTS})
                </label>
                <NumberInput
                  id="variant-order"
                  {...form.register("order")}
                  min={1}
                  max={MAX_ITEM_VARIANTS}
                />
                {form.formState.errors.order && (
                  <p className="mt-1 text-destructive text-xs">
                    {form.formState.errors.order.message}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="variant-cost-type" className="font-medium text-sm">
                  Cost Type
                </label>
                <Controller
                  control={form.control}
                  name="costType"
                  render={({ field }) => (
                    <Select onValueChange={field.onChange} value={field.value}>
                      <SelectTrigger id="variant-cost-type">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {VARIANT_COST_TYPES.map((t) => (
                          <SelectItem key={t} value={t}>
                            {displayCostType(t)}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </div>
              <div>
                <label htmlFor="variant-cost" className="font-medium text-sm">
                  Cost
                </label>
                <NumberInput id="variant-cost" {...form.register("cost")} min={0} />
                {form.formState.errors.cost && (
                  <p className="mt-1 text-destructive text-xs">
                    {form.formState.errors.cost.message}
                  </p>
                )}
              </div>
            </div>
            {variantCostType === "VARIANT_TOKEN" && (
              <Controller
                control={form.control}
                name="requiredItemId"
                render={({ field }) => (
                  <div>
                    <label
                      htmlFor="variant-required-item"
                      className="font-medium text-sm"
                    >
                      Required unlock item (token variants)
                    </label>
                    <Select
                      value={field.value ?? "any"}
                      onValueChange={(value) =>
                        field.onChange(value === "any" ? null : value)
                      }
                    >
                      <SelectTrigger id="variant-required-item">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="any">Any compatible token</SelectItem>
                        {(unlockItems ?? [])
                          .filter((entry) =>
                            entry.unlockVariantIds.some(
                              (variantId) =>
                                !variantId || variantId === editingVariant?.id,
                            ),
                          )
                          .map((entry) => (
                            <SelectItem key={entry.id} value={entry.id}>
                              {entry.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                  </div>
                )}
              />
            )}
            <div>
              {isFurniture ? (
                <Controller
                  control={form.control}
                  name="furnitureData"
                  render={({ field }) => (
                    <FurnitureViewsEditor
                      key={editingVariant?.id ?? `${itemId}:new-variant`}
                      id={editingVariant?.id ?? `${itemId}:new-variant`}
                      name={variantName || "Item variant"}
                      description={variantDescription}
                      image={imageValue || ""}
                      width={
                        variantFurniture?.width ??
                        furnitureData?.width ??
                        DEFAULT_FURNITURE_DATA.width
                      }
                      groundAnchor={
                        variantFurniture?.groundAnchor ??
                        furnitureData?.groundAnchor ??
                        DEFAULT_FURNITURE_DATA.groundAnchor
                      }
                      geometry={variantFurniture?.geometry}
                      useFullFootprint={
                        Boolean(furnitureData?.isFloor) ||
                        furnitureData?.action === "sleep"
                      }
                      views={field.value?.views ?? {}}
                      onViewsChange={(views) =>
                        field.onChange({ ...field.value, views })
                      }
                      onMeasurementPendingChange={setIsFurnitureMeasuring}
                      onBaseChange={(change) => {
                        if (change.image !== undefined)
                          form.setValue("image", change.image, {
                            shouldDirty: true,
                            shouldValidate: true,
                          });
                        const { image: _image, ...framing } = change;
                        if (Object.keys(framing).length > 0)
                          field.onChange({
                            ...field.value,
                            views: field.value?.views ?? {},
                            ...framing,
                          });
                      }}
                      canEdit
                      disabled={variantOperationPending}
                    />
                  )}
                />
              ) : (
                <ContentImageSelector
                  label="Image"
                  imageUrl={imageValue || null}
                  id={editingVariant?.id ?? itemId}
                  prompt={
                    [variantName, variantDescription].filter(Boolean).join(" ") ||
                    "Item variant image"
                  }
                  allowImageUpload={true}
                  disabled={variantOperationPending}
                  type="item"
                  onUploadComplete={(url) =>
                    form.setValue("image", url, {
                      shouldDirty: true,
                      shouldValidate: true,
                    })
                  }
                  size="square"
                  maxDim={256}
                />
              )}
              {form.formState.errors.image && (
                <p className="mt-1 text-destructive text-xs">
                  {form.formState.errors.image.message}
                </p>
              )}
            </div>
            <div>
              <label htmlFor="variant-description" className="font-medium text-sm">
                Description (optional)
              </label>
              <Textarea
                id="variant-description"
                {...form.register("description")}
                placeholder="Flavor text shown in the variant browser"
                rows={3}
              />
            </div>
            {!isFurniture && (
              <div>
                <label
                  htmlFor="variant-battle-description"
                  className="font-medium text-sm"
                >
                  Battle Description (optional)
                </label>
                <Textarea
                  id="variant-battle-description"
                  {...form.register("battleDescription")}
                  placeholder="%user strikes with the Crimson Blade"
                  rows={2}
                />
              </div>
            )}
            <div className="flex gap-2">
              <Button
                type="submit"
                disabled={variantOperationPending || isFurnitureMeasuring}
              >
                {isFurnitureMeasuring
                  ? "Measuring furniture"
                  : upsert.isPending
                    ? "Saving"
                    : "Save Variant"}
              </Button>
              <Button
                type="button"
                variant="outline"
                disabled={variantOperationPending}
                onClick={() => {
                  setShowForm(false);
                  setEditingVariant(null);
                }}
              >
                Cancel
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </div>
  );
};

/** Equipment shown on the character sprite: weapons, armour, accessories and worn slots. */
const isWornItem = (itemType: string, slot: string) =>
  ["WEAPON", "ARMOR", "ACCESSORY", "COSMETIC"].includes(itemType) ||
  ["HEAD", "CHEST", "LEGS", "FEET", "HAND", "WAIST", "THROWN"].includes(slot);
