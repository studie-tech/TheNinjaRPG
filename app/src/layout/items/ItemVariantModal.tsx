"use client";

import type React from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  getSelectedVariantInventory,
  getSelectedVariantUserPatch,
} from "@/deltas/item";
import type {
  ItemVariant,
  UserItemWithRelations,
  UserItemWithVariants,
} from "@/drizzle/schema";
import { useCosmetics } from "@/hooks/useCosmetics";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { EquipmentPreview } from "@/layout/EquipmentPreview";
import Image from "@/layout/Image";
import Modal from "@/layout/Modal";
import { pickSpriteUser, resolveItemSprite } from "@/libs/characterSprites/appearance";
import {
  canUnlockVariant,
  cosmeticSlotsForItem,
  findFreeEquipSlot,
  isEquippableUserItem,
} from "@/libs/item";
import { showMutationToast } from "@/libs/toast";
import { getVillageLoyaltyShopCost } from "@/libs/villageLoyalty";
import { useRequiredUserDataSelector } from "@/utils/UserContext";
import { displayCostType } from "@/validators/item";

/** Browses, purchases, unlocks and selects item variants, refreshing affected inventory views. */
export const ItemVariantModal: React.FC<ItemVariantModalProps> = ({
  userItem,
  allUserItems,
  onClose,
}) => {
  const utils = api.useUtils();
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const { refreshWardrobe, wardrobe } = useCosmetics();
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    ...pickSpriteUser(u),
    isOutlaw: u.isOutlaw,
    joinedVillageAt: u.joinedVillageAt,
    villageId: u.villageId,
  }));
  const variants = userItem.item.variants ?? [];
  const { data: itemNames } = api.item.getAllNames.useQuery(undefined, {
    enabled: variants.some((variant) => Boolean(variant.requiredItemId)),
  });

  const { data: unlockedVariants } = api.item.getUserUnlockedVariants.useQuery({
    itemId: userItem.item.id,
  });
  // Until the unlock list resolves, unlockedIds is empty — gate locked actions on
  // this so an already-owned variant never briefly renders a Buy / Use Token button.
  const unlockStatusLoaded = unlockedVariants !== undefined;
  const unlockedIds = new Set(unlockedVariants?.map((u) => u.variantId) ?? []);

  // Match the server's carried, non-auctioned and finished-crafting checks.
  const variantTokens =
    allUserItems?.filter(
      (ui) =>
        isEquippableUserItem(ui) &&
        ui.item.effects.some((e) => e.type === "unlockitemvariant"),
    ) ?? [];

  const purchase = api.item.purchaseVariant.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (result, _variables, revision) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success) {
        await Promise.all([
          refreshWardrobe(),
          utils.item.getUserUnlockedVariants.invalidate({ itemId: userItem.item.id }),
          updateUser(undefined, { revision, delta: result.userDelta }),
        ]);
      }
    },
  });

  const consumeToken = api.item.consumeVariantToken.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (result, _variables, revision) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success || result.userRecovery)
        await updateUser(result, { revision, refetch: false });
      if (result.success) {
        onClose();
        await Promise.all([
          refreshWardrobe(),
          utils.item.getUserUnlockedVariants.invalidate({ itemId: userItem.item.id }),
          utils.item.getUserItemsWithVariants.invalidate(),
        ]);
      }
    },
  });

  const select = api.item.selectVariant.useMutation({
    onMutate: () => ({
      inventory: prepareInventoryUpdate(),
      user: prepareUserUpdate(),
      isEquipped: userItem.equipped !== "NONE",
    }),
    onSuccess: async (result, input, snapshot) => {
      showMutationToast(result, { hideSuccess: true });
      if (result.success) {
        // One selection changes inventory labels, the profile preview and the public sector recipe.
        const variant = result.activeVariant;
        await Promise.all([
          updateInventory(
            variant === undefined
              ? undefined
              : (rows) => getSelectedVariantInventory(rows, input.userItemId, variant),
            snapshot.inventory,
          ),
          updateUser(
            variant === undefined
              ? undefined
              : (current) =>
                  getSelectedVariantUserPatch(
                    current.items,
                    input.userItemId,
                    variant,
                    snapshot.isEquipped,
                  ),
            { revision: snapshot.user },
          ),
          utils.travel.getSectorData.invalidate(),
        ]);
        onClose();
      }
    },
  });

  const activeVariantId = userItem.activeVariantId;
  const inventory = allUserItems ?? userData?.items;
  const slots = cosmeticSlotsForItem(userItem.item);
  const slot = slots.includes(userItem.equipped)
    ? userItem.equipped
    : (findFreeEquipSlot(userItem.item.slot, inventory ?? []) ?? slots.at(-1));
  // Try the item itself even when a cosmetic masks the slot. Keep other overrides
  // and the opposite hand intact, including a second copy of this item.
  const worn = inventory?.filter(
    (row) => row.id !== userItem.id && row.equipped !== slot && row.equipped !== "NONE",
  );
  const cosmetics = wardrobe.data?.slots ?? userData?.cosmeticSlots;
  const preview = (variant: ItemVariant | null) => {
    if (
      !userData ||
      !worn ||
      !slot ||
      !slots.length ||
      resolveItemSprite(userItem.item, variant).profile === "NONE"
    )
      return null;
    return (
      <div className="mt-1 flex justify-center">
        <EquipmentPreview
          label={variant?.name ?? userItem.item.name}
          user={{
            ...userData,
            cosmeticSlots: cosmetics?.filter((entry) => entry.slot !== slot),
          }}
          items={[
            ...worn,
            {
              id: userItem.id,
              item: userItem.item,
              equipped: slot,
              activeVariantId: variant?.id ?? null,
              activeVariant: variant,
            },
          ]}
        />
      </div>
    );
  };

  return (
    <Modal
      title={`Variants — ${userItem.item.name}`}
      isOpen
      setIsOpen={(open) => {
        if (!open) onClose();
      }}
      isValid={false}
      guardsSecondPress
    >
      <p className="mb-4 text-muted-foreground text-sm">
        Purchase and select a variant to change how this item appears.
        {slot &&
          cosmetics?.some((entry) => entry.slot === slot) &&
          " Previews hide this slot’s cosmetic. Remove it to see the variant in game."}
      </p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {/* Base look */}
        <div
          className={`rounded border p-2 ${!activeVariantId ? "ring-primary ring-2" : ""}`}
        >
          <Image
            src={userItem.item.image}
            alt="Base"
            width={80}
            height={80}
            className="mx-auto rounded"
          />
          <p className="mt-1 text-center font-medium text-xs">Base (Free)</p>
          {preview(null)}
          {!activeVariantId ? (
            <p className="text-primary text-center text-xs">Active</p>
          ) : (
            <Button
              size="sm"
              className="mt-1 w-full"
              disabled={select.isPending}
              onClick={() =>
                select.mutate({ userItemId: userItem.id, variantId: null })
              }
            >
              Select base
            </Button>
          )}
        </div>

        {variants.map((v) => {
          const isUnlocked = unlockedIds.has(v.id);
          const isActive = activeVariantId === v.id;
          const needsToken = v.costType === "VARIANT_TOKEN";
          const matchingToken = variantTokens.find(
            (token) =>
              (!v.requiredItemId || token.item.id === v.requiredItemId) &&
              canUnlockVariant(token.item.effects, v.id),
          );
          const tokenActionLabel = matchingToken
            ? `Use ${matchingToken.item.name}`
            : `Need ${itemNames?.find((entry) => entry.id === v.requiredItemId)?.name ?? "compatible token"}`;
          // Preview the same discounted prestige amount guarded and charged by the server.
          const purchaseCost =
            v.costType === "VILLAGE_PRESTIGE" && userData
              ? getVillageLoyaltyShopCost(v.cost, userData)
              : v.cost;

          return (
            <div
              key={v.id}
              className={`rounded border p-2 ${isActive ? "ring-primary ring-2" : ""}`}
            >
              <Image
                src={v.image}
                alt={v.name}
                width={80}
                height={80}
                className="mx-auto rounded"
              />
              <p className="mt-1 text-center font-medium text-xs">{v.name}</p>
              {v.description && (
                <div
                  className="mt-0.5 text-center text-muted-foreground text-xs"
                  // biome-ignore lint/security/noDangerouslySetInnerHtml: content is sanitized server-side before storage
                  dangerouslySetInnerHTML={{ __html: v.description }}
                />
              )}

              {preview(v)}
              {isUnlocked ? (
                isActive ? (
                  <p className="text-primary text-center text-xs">Active</p>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    className="mt-1 w-full"
                    onClick={() =>
                      select.mutate({ userItemId: userItem.id, variantId: v.id })
                    }
                    disabled={select.isPending}
                  >
                    Select
                  </Button>
                )
              ) : !unlockStatusLoaded ? (
                <Button size="sm" variant="outline" className="mt-1 w-full" disabled>
                  …
                </Button>
              ) : needsToken ? (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-1 w-full"
                  disabled={!matchingToken || consumeToken.isPending}
                  onClick={() => {
                    const token = matchingToken;
                    if (token) {
                      consumeToken.mutate({
                        tokenUserItemId: token.id,
                        variantId: v.id,
                      });
                    }
                  }}
                >
                  <span className="min-w-0 truncate" title={tokenActionLabel}>
                    {tokenActionLabel}
                  </span>
                </Button>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  className="mt-1 w-full"
                  onClick={() => purchase.mutate({ variantId: v.id })}
                  disabled={purchase.isPending}
                >
                  {`Buy: ${purchaseCost.toLocaleString()} ${displayCostType(v.costType)}`}
                </Button>
              )}
            </div>
          );
        })}
      </div>
    </Modal>
  );
};

interface ItemVariantModalProps {
  userItem: UserItemWithVariants;
  allUserItems: UserItemWithRelations[] | undefined;
  onClose: () => void;
}
