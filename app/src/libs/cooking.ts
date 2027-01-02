import { COOKING_RANKS } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import { humanizeTagNames, TAG_LABELS } from "@/libs/combat/tagLabels";
import { getStatTypeLabels } from "@/libs/combat/util";
import { getFarmingLevel } from "@/libs/farming";
import { calcLevelRequirements } from "@/libs/profile";
import { calculatePercent } from "@/utils/math";
import { formatSecondsToTimeDisplay, reduceActivitySeconds } from "@/utils/time";
import { getPotencyTagSelection, isActivityTimeReduction } from "@/validators/combat";

/** Cooking levels use the existing Farming experience curve. */
export const getCookingLevel = getFarmingLevel;
/** Highest Cooking title unlocked on the shared Farming experience curve. */
export const getCookingRank = (experience: number) => {
  const level = getCookingLevel(experience);
  return (
    [...COOKING_RANKS].reverse().find((rank) => level >= rank.level) ?? COOKING_RANKS[0]
  );
};
/** Progress between title milestones rather than individual Cooking levels. */
export const getCookingRankProgress = (experience: number) => {
  const rank = getCookingRank(experience);
  const next = COOKING_RANKS.find((entry) => entry.level > rank.level);
  const currentExperience =
    rank.level === 1 ? 0 : calcLevelRequirements(rank.level - 1);
  const nextExperience = next ? calcLevelRequirements(next.level - 1) : null;
  return {
    rank,
    next,
    nextExperience,
    progress:
      nextExperience === null
        ? 100
        : calculatePercent(
            experience - currentExperience,
            nextExperience - currentExperience,
          ),
  };
};
/**
 * Count every output meal and batch, with a one-second floor. Both boosts are
 * fractions: Crafting shrine bonuses increase duration; Territory War reduces it.
 * Evaluate Territory War eligibility at the job's logical start before calling.
 * Apply the percentage passive reduction once to the complete job, after rounding.
 * Queued jobs save that passive reduction at submission and defer Territory War until start.
 */
export const getCookingSeconds = (
  meal: Pick<Item, "cookingTimeSeconds" | "cookingOutputQuantity">,
  batches: number,
  shrineBoost: number,
  territoryBoost = 0,
  cookingReductionPercent = 0,
) =>
  reduceActivitySeconds(
    Math.max(
      1,
      Math.round(
        meal.cookingTimeSeconds *
          meal.cookingOutputQuantity *
          batches *
          (1 + shrineBoost) *
          (1 - territoryBoost),
      ),
    ),
    cookingReductionPercent,
  );

/** Cooking XP for a job of `meals` output meals; Territory War boost is a fraction. */
export const getCookingExperience = (
  cookingExperience: number,
  meals: number,
  territoryBoost = 0,
) => Math.floor(cookingExperience * meals * (1 + territoryBoost));

/** Human-readable recipe bonus and duration. */
export const describeMealEffect = (
  meal: Pick<Item, "effects" | "mealDurationSeconds">,
) => {
  const [bonus] = meal.effects;
  if (
    bonus?.type === "increasepotency" &&
    bonus.target === "SELF" &&
    bonus.affectedTag &&
    !bonus.affectedElements?.length &&
    meal.effects.length === 1
  ) {
    const tags = getPotencyTagSelection(bonus.affectedTag);
    if (!tags.includes("none") && !tags.includes("all")) {
      const labels = tags.map((tag) => `“${humanizeTagNames(tag)}”`).join(", ");
      const power = `+${bonus.power}${bonus.calculation === "percentage" ? "%" : ""}`;
      return `${power} power to ${labels} effects on your jutsu for ${formatSecondsToTimeDisplay(meal.mealDurationSeconds)}`;
    }
  }
  return `${meal.effects
    .map((effect) => {
      if (effect.type === "increaseregeneration")
        return `Regeneration +${effect.power}${effect.calculation === "percentage" ? "%" : ""}`;
      if (effect.type === "increasestat") {
        const stats = [...getStatTypeLabels(effect), ...(effect.generalTypes ?? [])];
        return `${stats.join(", ")} +${effect.power}${effect.calculation === "percentage" ? "%" : ""}`;
      }
      if (isActivityTimeReduction(effect))
        return `${TAG_LABELS[effect.type]} by ${effect.power}%`;
      return effect.description;
    })
    .join(" · ")} for ${meal.mealDurationSeconds}s`;
};
