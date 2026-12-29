import {
  ELITE_JONIN_JUTSU_ADVANCED_XP_TO_LEVEL,
  ELITE_JONIN_JUTSU_LEVEL_CAP,
  ELITE_JONIN_JUTSU_XP_TO_LEVEL,
  JUTSU_LEVEL_CAP,
  JUTSU_TRAIN_LEVEL_CAP,
  JUTSU_XP_TO_LEVEL,
} from "@/drizzle/constants";
import type { Jutsu } from "@/drizzle/schema";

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
 * The two levels a jutsu's details compare: the level now, or 1 while it is being learned,
 * and the level the chosen number of further levels reaches. When no level can be bought,
 * because of the Training Grounds cap or a full queue, the next battle level stands there
 * instead; `to` is null when there is no higher level to show.
 * @param plannedLevel - the level now with every waiting level counted; see getPlannedJutsuLevel
 * @param levels - how many further levels the player chose, 0 when none can be bought
 */
export const getJutsuComparedLevels = ({
  jutsu,
  level,
  plannedLevel,
  levels,
}: {
  jutsu: ProgressionJutsu;
  level: number;
  plannedLevel: number;
  levels: number;
}): { from: number; to: number | null } => {
  const from = Math.max(1, level);
  const isTrainable = levels > 0 && plannedLevel < JUTSU_LEVEL_CAP;
  const to = isTrainable
    ? Math.min(plannedLevel + levels, JUTSU_LEVEL_CAP)
    : Math.min(level + 1, getJutsuMaxLevel(jutsu));
  return { from, to: to > from ? to : null };
};

type ProgressionJutsu = Pick<Jutsu, "requiredRank">;
