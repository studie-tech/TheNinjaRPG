import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getPurchasedUserSkills, getResetUserSkills } from "@/deltas/skillTree";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";

/** Reconcile owned skills and the shared reset allowance against their pre-mutation revisions. */
export const useSkillTreeCacheUpdate = () => {
  const utils = api.useUtils();
  const skills = useQueryCacheUpdate<RouterOutputs["skillTree"]["getUserSkills"]>(
    getQueryKey(api.skillTree.getUserSkills, undefined, "query"),
  );
  const allowance = useQueryCacheUpdate<RouterOutputs["skillTree"]["getResetInfo"]>(
    getQueryKey(api.skillTree.getResetInfo, undefined, "query"),
  );

  const updateSkills = async (
    result: RouterOutputs["skillTree"]["purchaseSkill"],
    snapshot: ReturnType<typeof skills.prepareUpdate>,
  ) => {
    const purchase = result.success ? result.purchasedSkill : undefined;
    await Promise.all([
      // Only the catalog carries restrictions added to an unowned choice.
      result.success ? undefined : utils.skillTree.getAll.invalidate(),
      skills.updateCache(
        (current) => getPurchasedUserSkills(current, purchase),
        snapshot,
      ),
    ]);
  };

  const prepareReset = () => ({
    skills: skills.prepareUpdate(),
    allowance: allowance.prepareUpdate(),
  });
  const updateReset = (
    result: RouterOutputs["skillTree"]["resetSkillPoints"],
    snapshot: ReturnType<typeof prepareReset>,
  ) =>
    Promise.all([
      skills.updateCache(getResetUserSkills, snapshot.skills),
      allowance.updateCache(() => result.resetInfo, snapshot.allowance),
    ]);

  // An unconfirmed or refused reset can leave outdated skills, price or balance.
  const recoverReset = () =>
    Promise.all([
      utils.skillTree.getUserSkills.invalidate(),
      utils.skillTree.getResetInfo.invalidate(),
      utils.profile.getUser.invalidate(),
    ]);

  return {
    prepareSkillUpdate: skills.prepareUpdate,
    updateSkills,
    prepareReset,
    updateReset,
    recoverReset,
  };
};
