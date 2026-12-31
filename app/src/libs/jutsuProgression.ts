import {
  ELITE_JONIN_JUTSU_ADVANCED_XP_TO_LEVEL,
  ELITE_JONIN_JUTSU_LEVEL_CAP,
  ELITE_JONIN_JUTSU_XP_TO_LEVEL,
  JUTSU_LEVEL_CAP,
  JUTSU_TRAIN_LEVEL_CAP,
  JUTSU_XP_TO_LEVEL,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";
import { compareJutsuCosts, compareJutsuEffects } from "@/libs/jutsuDisplay";

/**
 * Combat level cap for the technique's required rank, independently of its owner.
 * Training Grounds and incoming transfers enforce their own lower caps.
 */
export const getJutsuMaxLevel = (jutsu: ProgressionJutsu) =>
  jutsu.requiredRank === "ELITE JONIN"
    ? ELITE_JONIN_JUTSU_LEVEL_CAP
    : JUTSU_TRAIN_LEVEL_CAP;

/**
 * Combat XP needed to advance from the stored current level, not the target level.
 * Elite Jonin techniques switch to the higher threshold upon reaching the ordinary cap.
 * Callers must separately enforce getJutsuMaxLevel before granting progression.
 */
export const getJutsuXpToLevel = (jutsu: ProgressionJutsu, level: number) => {
  if (jutsu.requiredRank !== "ELITE JONIN") return JUTSU_XP_TO_LEVEL;
  return level < JUTSU_TRAIN_LEVEL_CAP
    ? ELITE_JONIN_JUTSU_XP_TO_LEVEL
    : ELITE_JONIN_JUTSU_ADVANCED_XP_TO_LEVEL;
};

/**
 * Whether training a jutsu up to the Training Grounds cap makes any of its effects stronger
 * or any of its costs cheaper, by the values its details show for the two levels. Lists ask
 * for every owned jutsu again as the player types, so each answer is kept with its jutsu.
 */
export const isJutsuImprovedByTraining = (jutsu: ComparedJutsu): boolean => {
  const known = improvedByTraining.get(jutsu);
  if (known !== undefined) return known;
  const to = Math.min(JUTSU_LEVEL_CAP, getJutsuMaxLevel(jutsu));
  const isImproved = [
    ...compareJutsuEffects(jutsu, 1, to),
    ...compareJutsuCosts(jutsu, 1, to),
  ].some(({ tone }) => tone === "better");
  improvedByTraining.set(jutsu, isImproved);
  return isImproved;
};

const improvedByTraining = new WeakMap<ComparedJutsu, boolean>();

type ComparedJutsu = Parameters<typeof compareJutsuEffects>[0] &
  Parameters<typeof compareJutsuCosts>[0] &
  ProgressionJutsu;

type ProgressionJutsu = Pick<Jutsu, "requiredRank">;
