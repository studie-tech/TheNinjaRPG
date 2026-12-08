import { getUserProgressionUpdate } from "@/deltas/profile";
import { REGEN_SECONDS } from "@/drizzle/constants";
import { calcCurrent } from "@/libs/regeneration";
import { regenerationBuffs } from "@/libs/titles";
import type { UserWithRelations } from "@/server/api/routers/profile";
import { regenTicksSince } from "@/utils/time";

/**
 * Project the Energy an instant stat training spends before the server confirms it. The
 * shared regeneration clock is settled for every pool at the last whole tick, preserving
 * the meters' tick phase and earned timed bonuses. Near a stat cap the server spends less;
 * its confirmed profile patch replaces this projection either way.
 */
export const getStatTrainingSpendPatch = ({
  user,
  requested,
  timeDiff,
}: {
  user: NonNullable<UserWithRelations> & { regenAt: Date };
  requested: number;
  timeDiff: number;
}) => {
  const buffs = regenerationBuffs(user);
  const current = (pool: "Health" | "Chakra" | "Stamina" | "Energy") =>
    calcCurrent(
      user[`cur${pool}`],
      user[`max${pool}`],
      user.status,
      user.regenerationWithoutTimedBuffs ?? user.regeneration,
      user.regenAt,
      timeDiff,
      undefined,
      buffs,
    ).current;
  return {
    curHealth: current("Health"),
    curChakra: current("Chakra"),
    curStamina: current("Stamina"),
    curEnergy: Math.max(0, current("Energy") - requested),
    regenAt: new Date(
      user.regenAt.getTime() +
        regenTicksSince(user.regenAt, timeDiff) * REGEN_SECONDS * 1000,
    ),
  };
};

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
