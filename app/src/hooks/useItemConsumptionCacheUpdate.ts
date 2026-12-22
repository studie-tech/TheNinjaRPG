import { getQueryKey } from "@trpc/react-query";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { getConsumedRaidBuffs, getInventoryQuantities } from "@/deltas/item";
import { withPackReveal } from "@/deltas/kessenCollection";
import { useKessenHubCache } from "@/hooks/kessen/useKessenHubCache";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { useQueryCacheUpdate } from "@/hooks/useQueryCacheUpdate";

/**
 * Reconcile consumed stacks and effect views after the caller's profile update has settled.
 * A Kessen card pack also patches the Card Hall's owned cards and pity counters.
 */
export const useItemConsumptionCacheUpdate = () => {
  const utils = api.useUtils();
  const inventory = useInventoryCacheUpdate();
  const buffs = useQueryCacheUpdate<RouterOutputs["raids"]["getUserRaidBuffs"]>(
    getQueryKey(api.raids.getUserRaidBuffs, undefined, "query"),
  );
  const kessenHub = useKessenHubCache();
  /**
   * Capture both inventory views, the buff view and the Card Hall before consuming, with
   * the consumed stack the Card Hall's pack list loses one from when it was a pack.
   */
  const prepareConsumptionUpdate = (userItemId?: string) => ({
    inventory: inventory.prepareInventoryUpdate(),
    buffs: buffs.prepareUpdate(),
    kessenHub: kessenHub.prepareHubUpdate(),
    userItemId,
  });
  /** Withheld metadata, profile recovery and transport uncertainty retain authoritative reads. */
  const updateConsumption = async (
    result: RouterOutputs["item"]["consume"] | undefined,
    snapshot: ReturnType<typeof prepareConsumptionUpdate>,
    profileApplied: boolean,
  ) => {
    const canProject = result?.success && profileApplied;
    const packReveal = result?.success ? result.kessenReveal : undefined;
    await Promise.all([
      inventory.updateInventory(
        canProject
          ? (rows) => getInventoryQuantities(rows, result.inventoryChanges)
          : undefined,
        snapshot.inventory,
      ),
      ...(canProject && result.bloodlineRollsChanged === false
        ? []
        : [utils.bloodline.getItemRolls.invalidate()]),
      ...(canProject && result.raidBuffsChanged === false
        ? []
        : [
            buffs.updateCache(
              canProject
                ? (current) => getConsumedRaidBuffs(current, result)
                : undefined,
              snapshot.buffs,
            ),
          ]),
      // A scroll can unlock several recipes whose requirements are absent from inventory.
      ...(result?.recipesChanged || !result
        ? [utils.occupation.getRecipeBook.invalidate()]
        : []),
      // Slot grants change capacity and adoption restrictions in every selected pet view.
      ...(result?.petRewards?.length || (result?.success && result.petSlotsChanged)
        ? [utils.pets.getPet.invalidate()]
        : []),
      // An unknown outcome may have opened a pack; other confirmed results leave the hall.
      ...(packReveal || !result
        ? [
            kessenHub.updateHub(
              packReveal
                ? (current) => withPackReveal(current, packReveal, snapshot.userItemId)
                : undefined,
              snapshot.kessenHub,
            ),
          ]
        : []),
    ]);
  };
  return { prepareConsumptionUpdate, updateConsumption };
};
