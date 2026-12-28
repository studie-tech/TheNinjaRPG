import type { UserData } from "@/drizzle/schema";
import { getWarRelationship } from "@/libs/objectiveWar";
import type { UserWithRelations } from "@/routers/profile";
import type { BoostStructure } from "@/utils/village";
import { getStrucBoost } from "@/utils/village";

// Options in standard ramen shop
export const ramenOptions = ["small", "medium", "large"] as const;
export type RamenOption = (typeof ramenOptions)[number];

/** Ramen is unavailable in a World War rival's village while both sides are alive. */
export const isRamenBlockedByWorldWar = (
  user: Pick<NonNullable<UserWithRelations>, "activeWars" | "userId" | "villageId">,
  villageId: string,
) =>
  getWarRelationship(
    user.activeWars?.filter(
      (war) => war.type === "WORLD_WAR" && war.status === "ACTIVE",
    ) ?? [],
    user,
    { userId: "", villageId },
  ) === "ENEMY";

/**
 * For each ramen option, return the percentage of health it heals
 */
export const getRamenHealPercentage = (option: RamenOption) => {
  switch (option) {
    case "small":
      return 10;
    case "medium":
      return 50;
    case "large":
      return 100;
  }
};

/**
 * Ryo cost of a ramen option for this user: maxHealth × the option's heal percentage / 500
 */
export const calcRamenCost = (option: RamenOption, user: UserData) => {
  const totalHealth = user.maxHealth;
  const healPercentage = getRamenHealPercentage(option);
  return (totalHealth * healPercentage) / 500;
};

/**
 * Whole-ryo price of a ramen option after the ramen-shop discount of the sector's
 * village structures; a sector without a village gives no discount. Ryo balances are
 * whole numbers, so the menu shows and the shop charges this rounded amount.
 */
export const calcRamenPrice = (
  option: RamenOption,
  user: UserData,
  structures?: BoostStructure[],
) => {
  const discount = getStrucBoost("ramenDiscountPerLvl", structures);
  return Math.round((calcRamenCost(option, user) * (100 - discount)) / 100);
};
