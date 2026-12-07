import { getUserProgressionUpdate } from "@/deltas/profile";
import { REGEN_SECONDS } from "@/drizzle/constants";

/**
 * Project the Energy an instant stat training spends before the server confirms it. The
 * regenerated balance is settled at the last whole regeneration tick, so the meter keeps
 * its tick phase, and the requested amount is spent from it. Near a stat cap the server
 * spends less; its confirmed profile patch replaces this projection either way.
 */
export const getStatTrainingSpendPatch = ({
  available,
  requested,
  regenAt,
  ticks,
}: {
  /** Settled Energy, regeneration included. */
  available: number;
  requested: number;
  /** Stored regeneration clock. */
  regenAt: Date;
  /** Whole regeneration ticks since `regenAt`. */
  ticks: number;
}) => ({
  curEnergy: Math.max(0, available - Math.min(requested, available)),
  regenAt: new Date(regenAt.getTime() + ticks * REGEN_SECONDS * 1000),
});

/** Project the saved trained element and the account revision returned by its claim. */
export const getSelectTrainedElementUserUpdate = ({
  inputElement,
  resultClaimedAt,
}: {
  inputElement: "Fire" | "Water" | "Wind" | "Earth" | "Lightning" | null;
  resultClaimedAt: Date;
}) => ({
  userPatch: {
    activeTrainedElement: inputElement,
    updatedAt: resultClaimedAt,
  },
});

/**
 * Project the saved training queue and public progression from settled loaded state. Omit the
 * update when progression requires a refresh.
 */
export const getSavedTrainingQueueUserUpdate = ({
  user,
  saved,
  requiresProgressionRefresh,
  publishedAchievementIds,
}: {
  user: Parameters<typeof getUserProgressionUpdate>[0];
  saved: Partial<Parameters<typeof getUserProgressionUpdate>[0]>;
  requiresProgressionRefresh: boolean;
  publishedAchievementIds: readonly string[];
}) =>
  requiresProgressionRefresh
    ? {}
    : getUserProgressionUpdate({ ...user, ...saved }, publishedAchievementIds);
