import type { RouterOutputs } from "@/app/_trpc/client";
import { getStatTrainingSpendPatch } from "@/deltas/train";
import { trainingEnergyNow } from "@/libs/regeneration";
import type { UserWithRelations } from "@/routers/profile";
import { regenTicksSince } from "@/utils/time";
import { useUserInfo } from "@/utils/UserContext";

/**
 * Bind instant stat training to the profile: the Energy spend shows at once, the
 * confirmed profile patch replaces it, and a rejected or failed request restores the
 * balance before the usual recovery runs.
 */
export const useStatTrainingCacheUpdate = () => {
  const { timeDiff, prepareUserUpdate, updateUser } = useUserInfo();

  /** Spend the requested Energy locally and capture the revision the result reconciles. */
  const prepareStatTraining = async (
    userData: NonNullable<UserWithRelations>,
    requested: number,
  ) => {
    if (!userData.regenAt) return { revision: prepareUserUpdate() };
    const previous = { curEnergy: userData.curEnergy, regenAt: userData.regenAt };
    const available = trainingEnergyNow(userData, timeDiff);
    const applied = await updateUser(
      getStatTrainingSpendPatch({
        available,
        requested,
        regenAt: userData.regenAt,
        ticks: regenTicksSince(userData.regenAt, timeDiff),
      }),
    );
    return { revision: prepareUserUpdate(), previous: applied ? previous : undefined };
  };

  /** Reconcile the response; a rejection first restores the projected Energy. */
  const updateStatTraining = async (
    result: RouterOutputs["train"]["startTraining"],
    context: Awaited<ReturnType<typeof prepareStatTraining>> | undefined,
  ) => {
    let revision = context?.revision;
    if (!result.success && context?.previous) {
      await updateUser(context.previous, { revision, refetch: false });
      revision = prepareUserUpdate();
    }
    await updateUser(result, {
      revision,
      achievementProgress: result.achievementProgress,
    });
  };

  /** Restore the projected Energy after a transport failure; the caller then refreshes. */
  const rollbackStatTraining = async (
    context: Awaited<ReturnType<typeof prepareStatTraining>> | undefined,
  ) => {
    if (context?.previous)
      await updateUser(context.previous, {
        revision: context.revision,
        refetch: false,
      });
  };

  return { prepareStatTraining, updateStatTraining, rollbackStatTraining };
};
