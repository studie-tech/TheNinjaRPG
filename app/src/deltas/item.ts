import type { RouterOutputs } from "@/app/_trpc/client";
import type { UserQueueState } from "@/deltas/profile";
import { getUserProgressionUpdate } from "@/deltas/profile";
import { VARIANT_CURRENCY_FIELD, type VariantCurrency } from "@/drizzle/constants";
import type {
  Item,
  ItemVariant,
  UserData,
  UserItem,
  UserItemWithRelations,
} from "@/drizzle/schema";
import { itemPurchaseLimitKey } from "@/libs/itemEconomy";
import { effectiveMasteries, type MasteryBuffUser } from "@/libs/mastery";
import { calcMaxEnergy } from "@/libs/profile";
import { hasEnergyQueue } from "@/libs/queue";
import type { fetchItem, fetchUserEquipmentSnapshot } from "@/queries/item";
import type {
  InventoryDurabilityChange,
  InventoryQuantityChange,
} from "@/validators/inventory";
import type { UserCachePatch } from "@/validators/userCache";

type EquipmentSnapshot = Omit<MasteryBuffUser, "items"> &
  Pick<UserData, "energyQueueHead" | "energyQueueTail" | "itemLoadout"> & {
    items: UserItemWithRelations[];
  };

/**
 * Project confirmed equipment, loadout and derived mastery and energy limits from loaded
 * sources. Return undefined while energy work is queued; currency changes belong in a
 * separate delta.
 */
export const getUserEquipmentPatch = (user: EquipmentSnapshot) => {
  if (hasEnergyQueue(user)) return;
  return {
    items: user.items,
    itemLoadout: user.itemLoadout,
    maxEnergy: calcMaxEnergy(user),
    effectiveMasteries: effectiveMasteries(user),
  };
};

/** Project a confirmed evolution and its retained crystals from the loaded equipment snapshot. */
export const getEvolvedItemUserUpdate = ({
  user,
  owned,
  evolution,
  canKeepEquipped,
  removedImbuementIds,
  didEvolve,
  canProject,
}: {
  user: EquipmentSnapshot;
  owned: UserItemWithRelations;
  evolution: Item;
  canKeepEquipped: boolean;
  removedImbuementIds: string[];
  didEvolve: boolean;
  canProject: boolean;
}) => {
  const original = user.items.find((entry) => entry.id === owned.id);
  if (
    !canProject ||
    (owned.equipped !== "NONE" &&
      (!original ||
        original.itemId !== owned.itemId ||
        original.level !== owned.level ||
        original.quantity !== owned.quantity ||
        original.experience !== owned.experience ||
        original.durability !== owned.durability ||
        original.equipped !== owned.equipped)) ||
    (owned.equipped === "NONE" && original !== undefined)
  )
    return {};
  if (owned.equipped === "NONE") return getUnchangedEquipmentUserUpdate({ user });
  const items = user.items.flatMap((entry) =>
    entry.id !== owned.id
      ? [entry]
      : !didEvolve || canKeepEquipped
        ? [
            {
              ...entry,
              ...(didEvolve
                ? {
                    itemId: evolution.id,
                    item: evolution,
                    level: 1,
                    experience: 0,
                    activeVariantId: null,
                    activeVariant: null,
                    durability: Math.min(entry.durability, evolution.maxDurability),
                  }
                : {}),
              imbuements: entry.imbuements.filter(
                (imbuement) => !removedImbuementIds.includes(imbuement.id),
              ),
            },
          ]
        : [],
  );
  const userPatch = getUserEquipmentPatch({ ...user, items });
  return { userPatch, userDelta: userPatch ? {} : undefined };
};

/** Apply confirmed stack quantities to cached gear without inventing restored or contended inventory rows. */
export const getMergedStacksUserUpdate = (
  user: EquipmentSnapshot,
  changes: InventoryQuantityChange[] | undefined,
) => {
  const equipmentChanges = changes?.filter((change) =>
    user.items.some((entry) => entry.id === change.id),
  );
  if (equipmentChanges?.length === 0) return getUnchangedEquipmentUserUpdate({ user });
  const items = getInventoryQuantities(user.items, equipmentChanges);
  const userPatch = items ? getUserEquipmentPatch({ ...user, items }) : undefined;
  return { userPatch, userDelta: userPatch ? {} : undefined };
};

/**
 * Report confirmed stack debits even when a stale equipment snapshot or queued energy
 * prevents projecting repaired gear and its cost.
 */
export const getRepairedEquipmentUpdate = (
  user: EquipmentSnapshot,
  changes: {
    before: Pick<
      UserItem,
      "id" | "itemId" | "durability" | "quantity" | "equipped" | "level" | "experience"
    >;
    durability?: number;
    quantity?: number;
  }[],
  cost = 0,
) => {
  const inventoryChanges = changes.flatMap(({ before, quantity }) =>
    quantity === undefined
      ? []
      : getInventoryQuantityChanges([before], [{ id: before.id, quantity }]),
  );
  if (
    changes.some(({ before }) => {
      const original = user.items.find((entry) => entry.id === before.id);
      return original
        ? original.durability !== before.durability ||
            original.quantity !== before.quantity ||
            original.equipped !== before.equipped ||
            original.level !== before.level ||
            original.experience !== before.experience
        : before.equipped !== "NONE";
    })
  )
    return { inventoryChanges };
  const items = user.items.flatMap((entry) => {
    const updated = { ...entry };
    for (const change of changes) {
      if (change.before.id !== entry.id) continue;
      if (change.durability !== undefined) updated.durability = change.durability;
      if (change.quantity !== undefined) updated.quantity = change.quantity;
    }
    return updated.quantity > 0 ? [updated] : [];
  });
  const userPatch = getUserEquipmentPatch({ ...user, items });
  return {
    inventoryChanges,
    userPatch,
    userDelta: userPatch ? { money: cost > 0 ? -cost : 0 } : undefined,
  };
};

/**
 * Debit a variant purchase in its supported currency. Queued energy work and positive
 * village-prestige costs require reconciliation; a free variant has an empty delta.
 */
export const getPurchaseVariantUserUpdate = ({
  user,
  variantCost,
  variantCostType,
}: {
  user: UserQueueState;
  variantCost: number;
  variantCostType: VariantCurrency;
}) => ({
  userDelta:
    hasEnergyQueue(user) || (variantCost > 0 && variantCostType === "VILLAGE_PRESTIGE")
      ? undefined
      : variantCost === 0
        ? {}
        : { [VARIANT_CURRENCY_FIELD[variantCostType]]: -variantCost },
});

/**
 * Confirm unchanged equipment and balances only when no energy work is queued; otherwise
 * withhold both fields for reconciliation.
 */
export const getUnchangedEquipmentUserUpdate = ({
  user,
}: {
  user: UserQueueState;
}) => ({
  userPatch: hasEnergyQueue(user) ? undefined : {},
  userDelta: hasEnergyQueue(user) ? undefined : {},
});

/**
 * Remove confirmed unequipped rows and recompute derived gear values only when every guarded
 * write succeeded (`isConfirmed`). Partial writes or queued energy work require reconciliation.
 */
export const getUnequippedUserUpdate = ({
  isConfirmed,
  user,
  equippedItems,
}: {
  isConfirmed: boolean;
  user: NonNullable<Awaited<ReturnType<typeof fetchUserEquipmentSnapshot>>>;
  equippedItems: NonNullable<
    NonNullable<Awaited<ReturnType<typeof fetchUserEquipmentSnapshot>>>["items"]
  >;
}) => ({
  userPatch: isConfirmed
    ? getUserEquipmentPatch({
        ...user,
        items: user.items.filter(
          (entry) => !equippedItems.some((row) => row.id === entry.id),
        ),
      })
    : undefined,
  userDelta: isConfirmed && !hasEnergyQueue(user) ? {} : undefined,
});

/** Describe the slots a confirmed unequip-all cleared, using each row's loaded slot as its baseline. */
export const getUnequippedEquipmentChanges = (
  equippedItems: Pick<UserItem, "id" | "equipped">[],
) =>
  equippedItems.map((row) => ({
    id: row.id,
    equipped: "NONE" as const,
    beforeEquipped: row.equipped,
  }));

/**
 * Name the item loadout an unequip-all emptied: null when it had nothing to clear, undefined
 * when its clearing write did not confirm, so clients read the loadouts again.
 */
export const getClearedLoadoutId = (
  loadout: { id: string } | undefined,
  cleared: { rowsAffected: number } | undefined,
) => {
  if (!loadout) return null;
  return cleared?.rowsAffected === 1 ? loadout.id : undefined;
};

/** Describe the slots a confirmed auto-equip filled; its guarded write only fills unequipped rows. */
export const getAutoEquippedChanges = (
  assignments: { userItemId: string; slot: UserItem["equipped"] }[],
) =>
  assignments.map((assignment) => ({
    id: assignment.userItemId,
    equipped: assignment.slot,
    beforeEquipped: "NONE" as const,
  }));

/** Combine the confirmed progression and meal projections without additional balance changes. */
export const getConsumedMealUserUpdate = ({
  progressionUserPatch,
  userPatch,
}: {
  progressionUserPatch: UserCachePatch | undefined;
  userPatch: UserCachePatch | undefined;
}) => ({
  userPatch: { ...progressionUserPatch, ...userPatch },
  userDelta: {},
});

/**
 * Project simple item consumption, integer pool values, slot grants and stack removal from a
 * settled snapshot. Omit the projection for content rewards or progression requiring a
 * refresh, and leave the SQL-owned revision to the caller.
 */
export const getConsumedItemUserUpdate = ({
  user,
  updates,
  useritem,
  jutsuSlotIncrease,
  petSlotIncrease,
  requiresProgressionRefresh,
  hasReward,
  hasPetReward,
  hasQuestReward,
  hasBloodlineChange,
  hasSageModeReward,
  publishedAchievementIds,
}: {
  user: Parameters<typeof getUserProgressionUpdate>[0];
  updates: Pick<
    UserData,
    "curHealth" | "curChakra" | "curStamina" | "marriageSlots" | "extraReskinSlots"
  > &
    Partial<UserData>;
  useritem: Pick<UserItem, "id" | "itemId" | "quantity">;
  jutsuSlotIncrease: number;
  petSlotIncrease: number;
  requiresProgressionRefresh: boolean;
  hasReward: boolean;
  hasPetReward: boolean;
  hasQuestReward: boolean;
  hasBloodlineChange: boolean;
  hasSageModeReward: boolean;
  publishedAchievementIds: readonly string[];
}) => {
  if (
    requiresProgressionRefresh ||
    hasReward ||
    hasPetReward ||
    hasQuestReward ||
    hasBloodlineChange ||
    hasSageModeReward
  )
    return {};
  const projection = getUserProgressionUpdate(
    {
      ...user,
      ...updates,
      curHealth: Math.round(updates.curHealth),
      curStamina: Math.round(updates.curStamina),
      curChakra: Math.round(updates.curChakra),
    },
    publishedAchievementIds,
  );
  // The joined write owns the new stamp, which is not available in this snapshot.
  const { updatedAt: _updatedAt, ...userPatch } = projection.userPatch;
  return {
    ...projection,
    userDelta: {},
    inventoryChanges: getInventoryQuantityChanges(
      [useritem],
      [{ id: useritem.id, quantity: useritem.quantity - 1 }],
    ),
    userPatch: {
      ...userPatch,
      items: user.items.flatMap((entry) =>
        entry.id !== useritem.id
          ? [entry]
          : useritem.quantity > 1
            ? [{ ...entry, quantity: useritem.quantity - 1 }]
            : [],
      ),
      marriageSlots: Math.round(updates.marriageSlots),
      extraReskinSlots: Math.round(updates.extraReskinSlots),
      extraJutsuSlots: user.extraJutsuSlots + jutsuSlotIncrease,
      petSlots: user.petSlots + petSlotIncrease,
    },
  };
};

/**
 * Project purchase currency debits and any automatically equipped item from the saved row.
 * Quest objectives and queued energy work withhold affected fields for reconciliation.
 */
export const getBuyUserUpdate = ({
  advancesBuyItemObjective,
  user,
  ryoCost,
  repsCost,
  seichiSilverCost,
  equipped,
  purchasedItem,
  info,
}: {
  advancesBuyItemObjective: boolean | undefined;
  user: NonNullable<Awaited<ReturnType<typeof fetchUserEquipmentSnapshot>>>;
  ryoCost: number;
  repsCost: number;
  seichiSilverCost: number;
  equipped: UserItem["equipped"];
  purchasedItem: UserItem;
  info: NonNullable<Awaited<ReturnType<typeof fetchItem>>>;
}) => ({
  userDelta:
    advancesBuyItemObjective || hasEnergyQueue(user)
      ? undefined
      : {
          money: -ryoCost,
          reputationPoints: -repsCost,
          seichiSilver: -seichiSilverCost,
        },
  userPatch:
    !advancesBuyItemObjective && equipped !== "NONE"
      ? getUserEquipmentPatch({
          ...user,
          items: [...user.items, { ...purchasedItem, item: info, imbuements: [] }],
        })
      : undefined,
});

/**
 * A shop page's purchase allowances after a confirmed purchase of `quantity` units of
 * `itemId`: each limited listing counted against the same limit and period uses them up.
 */
export const getPurchasedAllowances = (
  allowances: RouterOutputs["item"]["getPurchaseAllowances"],
  itemId: string,
  quantity: number,
) => {
  const limitKey = itemPurchaseLimitKey(itemId);
  const bought = allowances.find((entry) => entry.itemId === itemId);
  if (!bought) return allowances;
  return allowances.map((entry) =>
    entry.limit != null &&
    entry.period === bought.period &&
    itemPurchaseLimitKey(entry.itemId) === limitKey
      ? {
          ...entry,
          purchased: entry.purchased + quantity,
          remaining: Math.max(0, entry.limit - entry.purchased - quantity),
        }
      : entry,
  );
};

/**
 * Project the selected loadout and derived values from confirmed equipped items only when the
 * write result permits cache updates.
 */
export const getSelectItemLoadoutUserUpdate = ({
  result,
  user,
  id,
  useritems,
}: {
  result: {
    success: boolean;
    message: string;
    userCacheEligible: boolean;
    items: UserItemWithRelations[];
  };
  user: NonNullable<Awaited<ReturnType<typeof fetchUserEquipmentSnapshot>>>;
  id: string;
  useritems: UserItemWithRelations[];
}) => ({
  userPatch:
    "userCacheEligible" in result && result.userCacheEligible
      ? getUserEquipmentPatch({
          ...user,
          itemLoadout: id,
          items: useritems.filter(
            (entry) => entry.equipped !== "NONE" && entry.quantity > 0,
          ),
        })
      : undefined,
});

/** Return changed equipment slots and their loaded baselines after the guarded write succeeds. */
export const getInventoryEquipmentChanges = (
  before: Pick<UserItem, "id" | "equipped">[],
  after: Pick<UserItem, "id" | "equipped">[],
) =>
  after.flatMap((row) => {
    const previous = before.find((entry) => entry.id === row.id);
    return previous && previous.equipped !== row.equipped
      ? [{ id: row.id, equipped: row.equipped, beforeEquipped: previous.equipped }]
      : [];
  });

/** Loadout readbacks may expose a raced stack change; only slot-only results can reuse inventory rows. */
export const getLoadoutInventoryChanges = (before: UserItem[], after: UserItem[]) => {
  if (
    after.some((row) => {
      const original = before.find((entry) => entry.id === row.id);
      return (
        !original ||
        original.quantity !== row.quantity ||
        original.durability !== row.durability ||
        original.level !== row.level ||
        original.experience !== row.experience
      );
    })
  )
    return;
  return getInventoryEquipmentChanges(before, after);
};

/** Apply saved equipment slots without replacing variant data; stale or missing rows refetch. */
export const getEquippedInventory = <T extends Pick<UserItem, "id" | "equipped">>(
  rows: T[],
  changes:
    | (Pick<UserItem, "id" | "equipped"> & { beforeEquipped: UserItem["equipped"] })[]
    | undefined,
): T[] | undefined => {
  if (
    !changes ||
    changes.some(
      (change) =>
        !rows.some(
          (row) => row.id === change.id && row.equipped === change.beforeEquipped,
        ),
    )
  )
    return;
  return rows.map((row) => {
    const change = changes.find((entry) => entry.id === row.id);
    return change ? { ...row, equipped: change.equipped } : row;
  });
};

/** Remove the confirmed sold stack by its instance ID, preserving other stacks and variants. */
export const getSoldInventory = <T extends { id: string }>(
  rows: T[],
  userItemId: string,
): T[] | undefined =>
  rows.some((row) => row.id === userItemId)
    ? rows.filter((row) => row.id !== userItemId)
    : undefined;

/**
 * Remove every stack a bulk sell confirmed, preserving the rest; a sold stack missing from
 * the loaded rows asks for reconciliation instead.
 */
export const getBulkSoldInventory = <T extends { id: string }>(
  rows: T[],
  soldIds: string[],
): T[] | undefined =>
  soldIds.every((id) => rows.some((row) => row.id === id))
    ? rows.filter((row) => !soldIds.includes(row.id))
    : undefined;

/** Apply confirmed durability writes to matching loaded baselines; any mismatch refetches. */
export const getInventoryDurabilities = <T extends Pick<UserItem, "id" | "durability">>(
  rows: T[] | undefined,
  changes: InventoryDurabilityChange[] | undefined,
): T[] | undefined => {
  if (
    !rows ||
    !changes ||
    changes.some(
      (change) =>
        !rows.some(
          (row) => row.id === change.id && row.durability === change.beforeDurability,
        ),
    )
  )
    return;
  return rows.map((row) => {
    const change = changes.find((entry) => entry.id === row.id);
    return change ? { ...row, durability: change.durability } : row;
  });
};

/** Drop a confirmed removed imbuement from its stack; rows without loaded imbuements refetch. */
export const getImbuementRemovedInventory = <T extends Pick<UserItem, "id">>(
  rows: T[],
  removed: { userItemId: string; imbuementId: string } | undefined,
): T[] | undefined => {
  const owner = rows.find((row) => row.id === removed?.userItemId) as
    | (T & { imbuements?: { id: string }[] })
    | undefined;
  if (
    !removed ||
    !owner?.imbuements?.some((imbuement) => imbuement.id === removed.imbuementId)
  )
    return;
  return rows.map((row) =>
    row === owner
      ? {
          ...row,
          imbuements: owner.imbuements?.filter(
            (imbuement) => imbuement.id !== removed.imbuementId,
          ),
        }
      : row,
  );
};

/**
 * Place the stacks a home storage move confirmed on their new side, preserving each view's
 * row data; a moved stack missing from the loaded rows asks for reconciliation instead.
 */
export const getHomeStorageMovedInventory = <
  T extends { id: string; storedAtHome: boolean },
>(
  rows: T[],
  movedIds: string[],
  storedAtHome: boolean,
): T[] | undefined =>
  movedIds.every((id) => rows.some((row) => row.id === id))
    ? rows.map((row) => (movedIds.includes(row.id) ? { ...row, storedAtHome } : row))
    : undefined;

/**
 * Place the stacks a home storage move confirmed on their new side, then apply the stack
 * merges at their destination; any stack missing from the loaded rows asks for a read.
 */
export const getHomeStorageMergedInventory = <
  T extends Pick<UserItem, "id" | "itemId" | "quantity" | "storedAtHome">,
>(
  rows: T[],
  movedIds: string[],
  storedAtHome: boolean,
  inventoryChanges: InventoryQuantityChange[] | undefined,
): T[] | undefined => {
  const switched = getHomeStorageMovedInventory(rows, movedIds, storedAtHome);
  return switched && getInventoryQuantities(switched, inventoryChanges);
};

/**
 * Star or unstar a stack, as the player asked or as the server saved it; a stack missing
 * from the loaded rows asks for a read.
 */
export const getFavoriteInventory = <T extends Pick<UserItem, "id" | "isFavorite">>(
  rows: T[],
  userItemId: string,
  isFavorite: boolean,
): T[] | undefined =>
  rows.some((row) => row.id === userItemId)
    ? rows.map((row) => (row.id === userItemId ? { ...row, isFavorite } : row))
    : undefined;

type VariantInventoryRow = Pick<UserItem, "id" | "activeVariantId"> & {
  item?: { id?: string; variants?: { id?: string }[] };
};

/** Apply the choice to one stack and refresh its shared artwork on every cached copy. */
export const getSelectedVariantInventory = <T extends VariantInventoryRow>(
  rows: T[],
  userItemId: string,
  variant: ItemVariant | null,
): T[] | undefined => {
  const selected = rows.find((row) => row.id === userItemId);
  if (!selected) return undefined;
  if (variant && selected.item?.id && selected.item.id !== variant.itemId)
    return undefined;
  // A missing definition needs the server's ordered list, including any other new variants.
  if (
    variant &&
    selected.item?.variants &&
    !selected.item.variants.some((v) => v.id === variant.id)
  )
    return undefined;
  return applyVariantSelection(rows, userItemId, variant);
};

const applyVariantSelection = <T extends VariantInventoryRow>(
  rows: T[],
  userItemId: string,
  variant: ItemVariant | null,
): T[] =>
  rows.map((row) => {
    const choosing = row.id === userItemId;
    const variants =
      variant && row.item?.id === variant.itemId ? row.item?.variants : undefined;
    const refreshActive = choosing || (variant && row.activeVariantId === variant.id);
    if (!refreshActive && !variants) return row;
    return {
      ...row,
      ...(choosing && { activeVariantId: variant?.id ?? null }),
      ...("activeVariant" in row &&
        refreshActive && {
          activeVariant: variant,
        }),
      ...(variant &&
        variants && {
          item: {
            ...row.item,
            variants: variants.map((v) => (v.id === variant.id ? variant : v)),
          },
        }),
    };
  });

/**
 * Show the confirmed variant on worn gear when profile membership matches the inventory;
 * a stale equipment list asks for reconciliation instead of confirming a no-op.
 */
export const getSelectedVariantUserPatch = <T extends VariantInventoryRow>(
  items: T[],
  userItemId: string,
  variant: ItemVariant | null,
  isEquipped: boolean,
) => {
  if (isEquipped) {
    const updated = getSelectedVariantInventory(items, userItemId, variant);
    return updated && { items: updated };
  }
  if (items.some((row) => row.id === userItemId)) return undefined;
  // A carried stack is absent from the profile but can share artwork with worn gear.
  if (!variant || !items.some((row) => row.activeVariantId === variant.id)) return {};
  return { items: applyVariantSelection(items, userItemId, variant) };
};

/** Credit the ryo a confirmed single or bulk sale paid for the stacks it removed. */
export const getSaleUserUpdate = (ryo: number) => ({ userDelta: { money: ryo } });

/** Only a withheld change list leaves depletion unknown. An empty list confirms no debit. */
export const isStackDepleted = (
  changes: InventoryQuantityChange[] | undefined,
  userItemId: string,
) => changes?.some(({ id, quantity }) => id === userItemId && quantity === 0);

/** Describe committed stack writes using a matching loaded baseline for every target. */
export const getInventoryQuantityChanges = (
  before: Pick<UserItem, "id" | "itemId" | "quantity">[],
  after: { id: string; quantity: number; receivedAt?: Date; isFavorite?: boolean }[],
  updatedAt?: Date,
): InventoryQuantityChange[] =>
  after.map((row) => {
    const original = before.find((entry) => entry.id === row.id)!;
    return {
      id: row.id,
      itemId: original.itemId,
      beforeQuantity: original.quantity,
      quantity: row.quantity,
      ...(updatedAt ? { updatedAt } : {}),
      ...(row.receivedAt ? { receivedAt: row.receivedAt } : {}),
      ...(row.isFavorite ? { isFavorite: true } : {}),
    };
  });

/**
 * Give each merge target that takes in units from other stacks the newest receipt time among
 * the stacks giving units up, when that is newer than its own, so units just received keep
 * their New mark wherever the merge puts them. Targets align with `rows` by index.
 */
export const withMergeReceipts = <T extends { id: string; quantity: number }>(
  rows: Pick<UserItem, "id" | "quantity" | "receivedAt">[],
  targets: T[],
): (T & { receivedAt?: Date })[] => {
  const donated = Math.max(
    ...rows
      .filter((row, index) => (targets[index]?.quantity ?? 0) < row.quantity)
      .map((row) => row.receivedAt.getTime()),
  );
  return targets.map((target, index) => {
    const row = rows[index];
    return row && target.quantity > row.quantity && donated > row.receivedAt.getTime()
      ? { ...target, receivedAt: new Date(donated) }
      : target;
  });
};

/**
 * Star every stack left that shares units with a starred one, so none of the player's
 * favorite ends up in a plain stack. The stacks sharing units are those whose quantity the
 * merge changes; without a starred one among them the targets stay as they are. Targets align
 * with `rows` by index.
 */
export const withMergeStar = <T extends { quantity: number }>(
  rows: Pick<UserItem, "quantity" | "isFavorite">[],
  targets: T[],
): (T & { isFavorite?: boolean })[] => {
  const isShared = (index: number) =>
    rows[index]?.quantity !== targets[index]?.quantity;
  if (!rows.some((row, index) => row.isFavorite && isShared(index))) return targets;
  return targets.map((target, index) =>
    target.quantity > 0 && isShared(index) && !rows[index]?.isFavorite
      ? { ...target, isFavorite: true }
      : target,
  );
};

/**
 * Apply confirmed quantities while preserving row extensions. An empty change list confirms
 * no stack changes; withheld metadata or a changed baseline returns undefined for refetch.
 */
export const getInventoryQuantities = <
  T extends Pick<UserItem, "id" | "itemId" | "quantity">,
>(
  rows: T[],
  changes: InventoryQuantityChange[] | undefined,
): T[] | undefined => {
  if (
    !changes ||
    new Set(changes.map((change) => change.id)).size !== changes.length ||
    changes.some(
      (change) =>
        !rows.some(
          (row) =>
            row.id === change.id &&
            row.itemId === change.itemId &&
            row.quantity === change.beforeQuantity,
        ),
    )
  )
    return;
  return rows.flatMap((row) => {
    const change = changes.find((entry) => entry.id === row.id);
    if (!change) return [row];
    return change.quantity > 0
      ? [
          {
            ...row,
            quantity: change.quantity,
            ...(change.updatedAt ? { updatedAt: change.updatedAt } : {}),
            ...(change.receivedAt ? { receivedAt: change.receivedAt } : {}),
            ...(change.isFavorite ? { isFavorite: true } : {}),
          },
        ]
      : [];
  });
};

/** Reuse existing buff labels for a confirmed meal extension; new buff identities require their relations. */
export const getConsumedRaidBuffs = (
  current: RouterOutputs["raids"]["getUserRaidBuffs"],
  result: RouterOutputs["item"]["consume"],
): RouterOutputs["raids"]["getUserRaidBuffs"] | undefined => {
  const patch = result.userPatch;
  if (!patch?.raidBuffs || !patch.updatedAt) return;
  const buffs = patch.raidBuffs.filter((buff) => buff.expiresAt > patch.updatedAt!);
  if (
    buffs.some(
      (buff) =>
        !current.buffs.some(
          (row) =>
            row.id === buff.id &&
            row.itemId === buff.itemId &&
            row.questId === buff.questId,
        ),
    )
  )
    return;
  return {
    ...current,
    buffs: buffs.map((buff) => ({
      ...current.buffs.find((row) => row.id === buff.id)!,
      ...buff,
    })),
  };
};
