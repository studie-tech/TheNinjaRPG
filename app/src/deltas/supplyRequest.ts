import { getInventoryQuantityChanges } from "@/deltas/item";
import { getCraftingUserUpdate } from "@/deltas/occupation";
import type { UserItem } from "@/drizzle/schema";
import type { QuestConsequence } from "@/libs/quest";

/** Reflect the confirmed roll debit unless profile settlement requires a fresh read. */
export const getTaskRollUserUpdate = (
  cost: number,
  updatedAt: Date,
  requiresUserRefresh: boolean | undefined,
  requiresProgressionRefresh: boolean | undefined,
) =>
  requiresUserRefresh === false && requiresProgressionRefresh === false
    ? { userDelta: { money: -cost }, userPatch: { updatedAt } }
    : {};

/** Project paid supply rewards and profession quest progress from the committed snapshot. */
export const getSupplyRequestUserUpdate = (
  props: Parameters<typeof getCraftingUserUpdate>[0],
  ryo: number,
  silver = 0,
) => {
  const progression = getCraftingUserUpdate(props);
  if (!progression.userPatch) return {};
  return {
    ...progression,
    userPatch: {
      ...progression.userPatch,
      huntingExperience: props.user.huntingExperience,
      gatheringExperience: props.user.gatheringExperience,
      supplyRequestAt: props.user.supplyRequestAt,
      supplyRequestCount: props.user.supplyRequestCount,
      professionTaskAt: props.user.professionTaskAt,
    },
    userDelta: { money: ryo, ...(silver ? { seichiSilver: silver } : {}) },
  };
};

/** Describe the submitted stack; queue settlement and quest item/combat/fail-reward item effects require an authoritative inventory read. */
export const getSupplyRequestInventoryUpdate = (
  plan: { stack: Pick<UserItem, "id" | "itemId" | "quantity">; take: number }[],
  updatedAt: Date,
  settlement: {
    craftingItemsChanged: boolean;
    startedQueuedJobs: number;
    failRewardItemsGranted?: boolean;
  },
  consequences: QuestConsequence[] = [],
) => {
  if (
    settlement.craftingItemsChanged ||
    settlement.startedQueuedJobs > 0 ||
    settlement.failRewardItemsGranted ||
    consequences.some((entry) =>
      ["add_item", "remove_item", "combat", "random_encounter"].includes(entry.type),
    )
  )
    return;
  return getInventoryQuantityChanges(
    plan.map(({ stack }) => stack),
    plan.map(({ stack, take }) => ({ id: stack.id, quantity: stack.quantity - take })),
    updatedAt,
  );
};
