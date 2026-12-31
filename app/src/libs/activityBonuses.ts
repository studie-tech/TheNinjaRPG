import {
  MAX_ACTIVITY_REDUCTION_PERCENT,
  MAX_GATHERING_BONUS_QUANTITY,
  MAX_HUNTING_BONUS_QUANTITY,
} from "@/drizzle/constants";
import {
  gearMissingMastery,
  isActiveWornGear,
  type MasteryBuffUser,
  type MasteryGear,
  wornGearTags,
} from "@/libs/mastery";
import { hasRequiredSkill } from "@/libs/skillRequirements";
import type { TimedBuff } from "@/libs/timedBuffs";
import { isActivityTimeReduction } from "@/validators/combat";

/** Read only the meal slot, without evaluating gear or skills on each training tick. */
export const getMealBonuses = (
  buffs: readonly TimedBuff[] | undefined,
  at = new Date(),
) => {
  const meal = buffs?.find((b) => b.itemId && b.createdAt <= at && at < b.expiresAt);
  const effect = meal?.effects.length === 1 ? meal.effects[0] : undefined;
  const power =
    effect &&
    effect.target === "SELF" &&
    effect.calculation === "percentage" &&
    effect.powerPerLevel === 0 &&
    effect.rounds === undefined &&
    effect.timeTracker === undefined &&
    Number.isFinite(effect.power)
      ? Math.max(0, Math.min(100, effect.power))
      : 0;
  return {
    missionRewardPercent: effect?.type === "increasemissionreward" ? power : 0,
    trainingGainPercent: effect?.type === "increasetraininggain" ? power : 0,
    jutsuExpPercent: effect?.type === "increasejutsuexp" ? power : 0,
    itemExpPercent: effect?.type === "increaseitemexp" ? power : 0,
  };
};

// Store earned training time on the single persisted meal effect. Only the two
// sessions in progress at replacement can have earned time under an older meal.
type TrainingCredit = { trainingCredit?: Record<string, number> };

/** Equivalent milliseconds of extra mastery training, including replaced meals. */
export const mealTrainingCredit = (
  meal: TimedBuff | undefined,
  start: number,
  end: number,
) => {
  if (!meal?.itemId || end <= start) return 0;
  const effect = meal.effects[0] as TrainingCredit | undefined;
  const earned = effect?.trainingCredit?.[start] ?? 0;
  const overlap = Math.max(
    0,
    Math.min(end, +meal.expiresAt) - Math.max(start, +meal.createdAt),
  );
  return Math.min(
    end - start,
    earned +
      (overlap * getMealBonuses([meal], meal.createdAt).trainingGainPercent) / 100,
  );
};

/** Carry earned time across replacement without adding another active effect. */
export const nextMealEffects = (
  effects: TimedBuff["effects"],
  previous: TimedBuff | undefined,
  sessions: { startedAt: Date | null; endsAt: Date | null }[],
  now: Date,
  extending: boolean,
) => {
  const effect = effects[0];
  if (!effect || !previous) return effects;
  const trainingCredit: Record<string, number> = {};
  for (const { startedAt: start, endsAt } of sessions) {
    if (!start || !endsAt) continue;
    const credit = mealTrainingCredit(
      previous,
      +start,
      Math.min(+endsAt, extending ? +previous.createdAt : +now),
    );
    if (credit > 0) trainingCredit[+start] = credit;
  }
  return Object.keys(trainingCredit).length ? [{ ...effect, trainingCredit }] : effects;
};

/**
 * Sum percentage time reductions and flat yields from the base bloodline,
 * activated skills, active meal and usable worn gear/imbuements, using only preloaded relations.
 * Apply the shared caps after stacking all eligible sources.
 * Jobs capture reductions at submission, including queued jobs; gathering and
 * hunting capture yields when collection or battle initiation begins.
 */
export const getActivityBonuses = (user: ActivityBonusUser, mealTime = new Date()) => {
  const totals = {
    ...getMealBonuses(user.raidBuffs, mealTime),
    gatheringReductionPercent: 0,
    farmingReductionPercent: 0,
    craftingReductionPercent: 0,
    cookingReductionPercent: 0,
    huntingBonusQuantity: 0,
    gatheringBonusQuantity: 0,
  };
  const userSkills = (user.userSkills ?? []).filter(
    (skill) => skill.activated === true,
  );
  const now = new Date();
  const items = (user.items ?? [])
    .filter(hasPassiveGearData)
    .filter(
      (gear) =>
        (gear.quantity === undefined || gear.quantity > 0) &&
        !gear.storedAtHome &&
        !gear.isInAuction &&
        (!gear.craftingFinishedAt || gear.craftingFinishedAt < now),
    );
  // Mastery requirements must use the same active skills and available inventory as the bonuses.
  const wearer = { ...user, userSkills, items };
  // Meals share storage with raid rewards. Only the current meal can shorten timers.
  const meal = user.raidBuffs?.find(
    (buff) => buff.itemId && buff.createdAt <= mealTime && mealTime < buff.expiresAt,
  );
  const tags = [
    ...(meal?.effects.filter(isActivityTimeReduction) ?? []),
    ...(user.bloodline?.effects ?? []),
    ...userSkills.flatMap(({ skill }) =>
      skill.effects.filter(
        (tag) => skill.target === "SELF" || tag.friendlyFire !== "ENEMIES",
      ),
    ),
  ].map((tag) => ({ tag, authoredPower: tag.power }));
  const gearTags = items
    .filter(
      (gear) =>
        isActiveWornGear(gear, user.bloodlineId) &&
        (user.isAi || hasRequiredSkill(gear.item, wearer)) &&
        !gearMissingMastery(gear, wearer),
    )
    .flatMap((gear) =>
      wornGearTags(gear).map((tag, index) => ({
        tag,
        // wornGearTags keeps authored base tags before the appended crystals.
        authoredPower: gear.item.effects[index]?.power ?? tag.power,
      })),
    );
  for (const { tag, authoredPower } of [...tags, ...gearTags]) {
    // Persisted content must still satisfy the self-only, noncombat contract.
    if (
      !Number.isFinite(authoredPower) ||
      authoredPower < 0 ||
      !Number.isFinite(tag.power) ||
      tag.power < 0 ||
      (tag.type === "increasehuntingyield" || tag.type === "increasegatheringyield"
        ? tag.calculation !== "static" || !Number.isSafeInteger(tag.power)
        : tag.calculation !== "percentage" ||
          authoredPower > MAX_ACTIVITY_REDUCTION_PERCENT) ||
      tag.powerPerLevel !== 0 ||
      tag.target !== "SELF" ||
      tag.rounds !== undefined
    )
      continue;
    switch (tag.type) {
      case "decreasegatheringtime":
        totals.gatheringReductionPercent += tag.power;
        break;
      case "decreasefarmingtime":
        totals.farmingReductionPercent += tag.power;
        break;
      case "decreasecraftingtime":
        totals.craftingReductionPercent += tag.power;
        break;
      case "decreasecookingtime":
        totals.cookingReductionPercent += tag.power;
        break;
      case "increasegatheringyield":
        totals.gatheringBonusQuantity += tag.power;
        break;
      case "increasehuntingyield":
        totals.huntingBonusQuantity += tag.power;
        break;
    }
  }
  for (const key of [
    "gatheringReductionPercent",
    "farmingReductionPercent",
    "craftingReductionPercent",
    "cookingReductionPercent",
  ] as const)
    totals[key] = Math.min(totals[key], MAX_ACTIVITY_REDUCTION_PERCENT);
  totals.huntingBonusQuantity = Math.min(
    totals.huntingBonusQuantity,
    MAX_HUNTING_BONUS_QUANTITY,
  );
  totals.gatheringBonusQuantity = Math.min(
    totals.gatheringBonusQuantity,
    MAX_GATHERING_BONUS_QUANTITY,
  );
  return totals;
};

/** Ignore narrow profile projections that omit the fields needed to establish passive eligibility. */
const hasPassiveGearData = (gear: ActivityBonusGear): gear is MasteryGear =>
  Array.isArray(gear.item.effects) &&
  typeof gear.item.canBeImbued === "boolean" &&
  gear.item.bloodlineId !== undefined;

/** Accept profile rows with partial item data; only complete passive sources contribute. */
type ActivityBonusGear = Omit<MasteryGear, "item"> & {
  item: Pick<MasteryGear["item"], "itemType" | "maxDurability"> &
    Partial<MasteryGear["item"]>;
};
/** Preloaded passive sources; omitted relations contribute no bonuses. */
type ActivityBonusUser = Omit<MasteryBuffUser, "items"> & {
  items?: ActivityBonusGear[];
  raidBuffs?: readonly TimedBuff[];
};
