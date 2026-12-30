import {
  GATHERING_ITEM_DROP_CHANCES,
  PROFESSION_TASK_PAYOUT_PERCENT,
  PROFESSION_TASK_QUANTITY,
  PROFESSION_TASK_SILVER,
} from "@/drizzle/constants";
import type { UserData, UserItem } from "@/drizzle/schema";
import { getCraftingRank, getMissingCraftingRank } from "@/libs/crafting";
import { getGatheringRank } from "@/libs/gathering";
import { getHuntingRank } from "@/libs/hunting";
import { huntingEligibility } from "@/libs/hunting/contracts";
import { isAvailableUserQuests } from "@/libs/quest/availability";
import { isQuestRankAllowed } from "@/libs/quest/missionHall";
import { isRewardChoiceQuest } from "@/libs/rewardChoice";
import { collapseRewards } from "@/libs/rewards";
import type { fetchTaskSources } from "@/queries/professionTask";
import { aleaUint32 } from "@/utils/math";
import { getUtcDayKey } from "@/utils/time";
import { rewardPayloads } from "@/validators/rewardPackages";

/** Stable daily roll over the active job's attainable items, independent of inventory. */
export const getProfessionTask = (user: UserData, sources: TaskSources, now: Date) => {
  const occupation = user.occupation;
  if (!occupation) return;
  const rank =
    occupation === "CRAFTING"
      ? getCraftingRank(user.craftingExperience)
      : occupation === "HUNTER"
        ? getHuntingRank(user.huntingExperience)
        : getGatheringRank(user.gatheringExperience);
  const day = getUtcDayKey(now);
  const seed = [user.userId, day, occupation];
  const [min, max] = PROFESSION_TASK_QUANTITY[occupation];
  const quantity = min + (aleaUint32(...seed, "quantity") % (max - min + 1));
  const fraction = PROFESSION_TASK_PAYOUT_PERCENT / 100;
  const saved = user.professionTaskTargets?.[occupation];
  const savedItemId = saved?.day === day ? saved.itemId : undefined;
  const yields = getTaskYields(user, sources, savedItemId);
  const candidates = sources.items.flatMap((item) => {
    const source = yields.get(item.id);
    if (!source || !item.auctionMaxPrice) return [];
    const experience = Math.round(source.xpPerItem * quantity * fraction);
    if (!Number.isSafeInteger(experience) || experience < 1 || experience > 2147483647)
      return [];
    return [
      {
        day,
        occupation,
        rank,
        quantity,
        experience,
        itemId: item.id,
        name: item.name,
        image: item.image,
        auctionMaxPrice: item.auctionMaxPrice,
        updatedAt: item.updatedAt,
        source: source.source,
        ryo: Math.round(item.auctionMaxPrice * quantity * fraction),
        silver: PROFESSION_TASK_SILVER,
      },
    ];
  });
  if (!candidates.length) return;
  if (savedItemId) {
    const previous = candidates.find((entry) => entry.itemId === savedItemId);
    if (previous) return previous;
  }
  return candidates[aleaUint32(...seed, "item") % candidates.length];
};

/** Use base XP per unit of expected output, taking the lowest cost when sources overlap. */
const getTaskYields = (
  user: UserData,
  { items, habitats, quests, completedQuests }: TaskSources,
  savedItemId?: string,
) => {
  const yields = new Map<string, { source: string; xpPerItem: number }>();
  const add = (id: string, source: string, xp: number, quantity: number) => {
    if (!(quantity > 0 && xp > 0)) return;
    const xpPerItem = xp / quantity;
    if (xpPerItem < (yields.get(id)?.xpPerItem ?? Infinity))
      yields.set(id, { source, xpPerItem });
  };
  if (user.occupation === "CRAFTING") {
    const rank = getCraftingRank(user.craftingExperience);
    for (const item of items)
      if (!getMissingCraftingRank(item, rank))
        add(item.id, "Crafting", item.craftingExperience, item.craftingOutputQuantity);
  } else if (user.occupation === "HUNTER") {
    for (const { content } of habitats) {
      if (!content.enabled) continue;
      for (const contract of content.contracts) {
        if (
          !contract.enabled ||
          !huntingEligibility(user.occupation, user.huntingExperience, contract)
        )
          continue;
        const amounts = new Map<string, number>();
        for (const reward of contract.rewards)
          amounts.set(
            reward.itemId,
            (amounts.get(reward.itemId) ?? 0) + (reward.quantity * reward.chance) / 100,
          );
        for (const [id, qty] of amounts)
          add(id, contract.name, contract.experience, qty);
      }
    }
  } else {
    const chances =
      GATHERING_ITEM_DROP_CHANCES[getGatheringRank(user.gatheringExperience)];
    const player = { ...user, completedQuests };
    for (const quest of quests) {
      // Branches and reward choices do not have one reliable output per completion.
      if (
        isRewardChoiceQuest(quest.content) ||
        quest.content.objectives.some((entry) => entry.task !== "collect_item") ||
        !isAvailableUserQuests(quest, player).check
      )
        continue;
      // New offers require a source the character can enter. Keep a saved
      // turn-in payable from carried stock even when its letter rank is higher.
      const canEnter = isQuestRankAllowed(quest, user);
      if (!canEnter && !savedItemId) continue;
      const rewards = collapseRewards(
        [quest.content.reward, ...quest.content.objectives].flatMap((entry) =>
          rewardPayloads(entry),
        ),
      );
      const amounts = new Map<string, number>();
      for (const drop of rewards.reward_items) {
        for (const id of drop.ids ?? [])
          amounts.set(
            id,
            (amounts.get(id) ?? 0) +
              ((drop.quantity ?? 1) * (drop.number ?? 100)) / 100,
          );
      }
      for (const item of items) {
        if (!canEnter && item.id !== savedItemId) continue;
        const ids = rewards.reward_gathering_items_ids;
        const bonus =
          rewards.reward_gathering_items && (!ids.length || ids.includes(item.id))
            ? chances[item.rarity] / 100
            : 0;
        add(
          item.id,
          quest.name,
          rewards.reward_gathering_experience,
          (amounts.get(item.id) ?? 0) + bonus,
        );
      }
    }
  }
  return yields;
};

/** Prefer large stacks so the common case can settle in one guarded statement. */
export const planTaskTurnIn = <T extends Pick<UserItem, "id" | "quantity">>(
  stacks: T[],
  quantity: number,
) => {
  const plan: { stack: T; take: number }[] = [];
  for (const stack of [...stacks].sort(
    (a, b) => b.quantity - a.quantity || a.id.localeCompare(b.id),
  )) {
    const take = Math.min(quantity, stack.quantity);
    plan.push({ stack, take });
    quantity -= take;
    if (!quantity) return plan;
  }
  return [];
};
type TaskSources = Awaited<ReturnType<typeof fetchTaskSources>>;
