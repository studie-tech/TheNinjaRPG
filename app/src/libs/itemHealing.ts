import { ItemSlots } from "@/drizzle/constants";
import type { Item, UserData, UserItem } from "@/drizzle/schema";
import { hasHumanOpponent } from "@/libs/combat/participants";
import type {
  CombatResult,
  CompleteBattle,
  PreparedHealingStack,
  ReturnedBattle,
} from "@/libs/combat/types";
import { hasRequiredSkill, type SkillRequirementUser } from "@/libs/skillRequirements";
import { HealTag, type ZodAllTags } from "@/validators/combat";

/** The user columns and message label of each pool healed outside combat. */
export const HEAL_POOLS = {
  Health: { current: "curHealth", max: "maxHealth", label: "HP" },
  Chakra: { current: "curChakra", max: "maxChakra", label: "CP" },
  Stamina: { current: "curStamina", max: "maxStamina", label: "SP" },
} as const;

type Heal = Extract<ZodAllTags, { type: "heal" }>;
type HealingPools = Pick<
  UserData,
  "curHealth" | "curChakra" | "curStamina" | "maxHealth" | "maxChakra" | "maxStamina"
>;
type HealingItem = Pick<Item, "itemType" | "effects">;
type PreparedStack = Pick<
  UserItem,
  "equipped" | "quantity" | "storedAtHome" | "isInAuction" | "craftingFinishedAt"
> & {
  item: HealingItem & { requiredSkillId?: string | null };
};

const preparedHealingSlots = ItemSlots.filter((slot) => slot.startsWith("ITEM_"));

/** Match the consumed item's saved calculation, including old flat heals with no calculation. */
export const healPool = (effect: Heal, current: number, max: number) =>
  Math.min(
    current +
      (effect.calculation === "percentage" ? max * (effect.power / 100) : effect.power),
    max,
  );

/** Only offer consumables whose effects heal pools and whose final Health effect is positive. */
export const isPreparedHealingItem = (item: HealingItem) => {
  if (item.itemType !== "CONSUMABLE") return false;
  let healthPower = 0;
  for (const effect of item.effects) {
    if (effect.type !== "heal") return false;
    const parsed = HealTag.safeParse(effect);
    if (!parsed.success || !Number.isFinite(effect.power) || effect.power < 0)
      return false;
    if ((parsed.data.poolsAffected ?? ["Health"]).includes("Health"))
      healthPower = effect.power;
  }
  return healthPower > 0;
};

/** Prepared heals must still be carried and equipped when used. */
export const isAvailablePreparedHealing = (
  row: PreparedStack,
  user: SkillRequirementUser,
  now = new Date(),
) =>
  preparedHealingSlots.includes(row.equipped) &&
  row.quantity > 0 &&
  !row.storedAtHome &&
  !row.isInAuction &&
  (!row.craftingFinishedAt || row.craftingFinishedAt <= now) &&
  hasRequiredSkill(row.item, user) &&
  isPreparedHealingItem(row.item);

/** Include elapsed ticks in a heal preview without advancing a queued training clock. */
export const getCurrentHealingPools = <T extends HealingPools>(
  user: T,
  gain: number,
) => {
  const pool = (current: number, max: number) =>
    Math.round(Math.min(current + gain, max));
  return {
    ...user,
    curHealth: pool(user.curHealth, user.maxHealth),
    curChakra: pool(user.curChakra, user.maxChakra),
    curStamina: pool(user.curStamina, user.maxStamina),
  };
};

/** Estimate gains at the current pools. Repeated tags replace the same pool's earlier heal. */
export const previewPreparedHealing = (item: HealingItem, user: HealingPools) => {
  const gains = { HP: 0, CP: 0, SP: 0 };
  for (const effect of item.effects) {
    if (effect.type !== "heal") continue;
    for (const pool of effect.poolsAffected ?? ["Health"]) {
      const { current, max, label } = HEAL_POOLS[pool];
      gains[label] =
        Math.round(healPool(effect, user[current], user[max])) - user[current];
    }
  }
  return gains;
};

/** Only surviving player wins in ordinary human open-world fights have a prepared heal. */
export const isPreparedHealingWin = (
  battle: CompleteBattle | ReturnedBattle,
  result: Pick<CombatResult, "outcome" | "curHealth">,
  userId: string,
) => {
  if (
    battle.battleType !== "COMBAT" ||
    battle.forceKeepPools ||
    battle.extraState.tutorialGuided ||
    result.outcome !== "Won" ||
    result.curHealth <= 0
  )
    return false;
  const viewer = battle.usersState.find((user) => user.userId === userId);
  return (
    !!viewer &&
    !viewer.isAi &&
    !viewer.isSummon &&
    hasHumanOpponent(battle.usersState, viewer)
  );
};

/** A settled prepared-healing win with no prepared stack explains how to have one next time. */
export const showsPreparedHealingHint = (
  result: Pick<CombatResult, "preparedHealingSettlement">,
  stacks: PreparedHealingStack[],
) => !!result.preparedHealingSettlement && stacks.length === 0;

/** Capture equipped healing stacks before combat usage filters remove unavailable actions. */
export const capturePreparedHealingStacks = (
  items: (PreparedHealingStack & { quantity: number; item?: HealingItem })[],
): PreparedHealingStack[] =>
  preparedHealingSlots.flatMap((slot) =>
    items.flatMap(({ id, itemId, equipped, item, quantity }) =>
      equipped === slot && quantity > 0 && item && isPreparedHealingItem(item)
        ? [{ id, itemId, equipped }]
        : [],
    ),
  );

/** Return only the viewer's surviving prepared fight stacks. Older battles carry action rows. */
export const getPreparedHealingStacks = (battle: ReturnedBattle, userId: string) => {
  const viewer = battle.usersState.find(
    (user) => user.userId === userId && user.controllerId === userId,
  );
  const items = viewer?.items ?? [];
  if (viewer?.preparedHealingStacks) {
    return viewer.preparedHealingStacks.filter(
      (stack) => !items.some((item) => item.id === stack.id && item.quantity <= 0),
    );
  }
  return capturePreparedHealingStacks(
    items.map((item) => ({ ...item, item: battle.extraState.items[item.itemId] })),
  );
};

/** Profile patches can contain partial definitions, and equipped rows include hidden items. */
export const hasVisibleHealingDefinition = <T extends { item: Partial<Item> }>(
  row: T,
): row is T & { item: HealingItem & Pick<Item, "name" | "updatedAt"> } =>
  row.item?.hidden === false &&
  row.item.itemType === "CONSUMABLE" &&
  row.item.requiredSkillId !== undefined &&
  Array.isArray(row.item.effects) &&
  !!row.item.name &&
  row.item.updatedAt instanceof Date;

/** Match the selected fight stack to its live identity and slot before offering a spend. */
export const selectPreparedHealingStack = <
  T extends PreparedStack & Pick<UserItem, "id" | "itemId">,
>(
  prepared: PreparedHealingStack[],
  inventory: T[],
  user: SkillRequirementUser & HealingPools,
  selectedId?: string,
) => {
  for (const entry of prepared) {
    if (selectedId !== undefined && entry.id !== selectedId) continue;
    const live = inventory.find(
      (row) =>
        row.id === entry.id &&
        row.itemId === entry.itemId &&
        row.equipped === entry.equipped,
    );
    if (!live || !isAvailablePreparedHealing(live, user)) continue;
    const restoration = previewPreparedHealing(live.item, user);
    if (restoration.HP > 0) return { row: live, restoration };
  }
};
