"use client";

import { useState } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { getInventoryQuantities } from "@/deltas/item";
import { useAdministrationBuildingCacheUpdate } from "@/hooks/useAdministrationBuildingCacheUpdate";
import { resetFieldSites } from "@/hooks/useFieldSiteCache";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { getGatheringRank } from "@/libs/gathering";
import { getHuntingRank } from "@/libs/hunting";
import { supplyExperienceField } from "@/libs/supplyRequest";
import { useRequiredUserDataSelector, useRequiredUserInfo } from "@/utils/UserContext";

/** Refresh carried quantities and the active profession whenever a Jobs pane opens. */
export const useSupplyRequest = () => {
  const request = api.occupation.getSupplyRequest.useQuery(undefined, {
    refetchOnMount: "always",
  });
  return { request, ...useProfessionSubmission() };
};

export const useProfessionTask = () => {
  const { data: occupation } = useRequiredUserDataSelector((user) => user.occupation);
  const request = api.occupation.getProfessionTask.useQuery(
    { occupation: occupation ?? null },
    { refetchOnMount: "always" },
  );
  return { request, ...useProfessionSubmission() };
};

/** Bind a daily submission to the inventory and profile revisions captured at confirmation. */
const useProfessionSubmission = () => {
  const utils = api.useUtils();
  const { invalidateStock } = useAdministrationBuildingCacheUpdate();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const inventory = useInventoryCacheUpdate();
  const [result, setResult] = useState<{ success: boolean; message: string }>();
  const submission = api.occupation.submitSupplyRequest.useMutation({
    onMutate: ({ occupation }) => {
      setResult(undefined);
      return {
        user: prepareUserUpdate(),
        experience:
          utils.profile.getUser.getData()?.userData?.[
            supplyExperienceField(occupation)
          ],
        inventory: inventory.prepareInventoryUpdate(),
      };
    },
    onSuccess: async (data, _input, snapshot) => {
      setResult(data);
      if (data.success) {
        await Promise.all([
          updateUser(data, { revision: snapshot.user }),
          inventory.updateInventory(
            (rows) => getInventoryQuantities(rows, data.inventoryChanges),
            snapshot.inventory,
          ),
        ]);
      }
      await invalidateStock();
    },
    onSettled: async (data, error, { occupation }, snapshot) => {
      if (occupation === "CRAFTING" || (!error && !data?.success)) return;
      // A promotion can open trails or deposits in a previously empty sector.
      const before = snapshot?.experience;
      const after = data?.userPatch?.[supplyExperienceField(occupation)];
      const rank = occupation === "GATHERING" ? getGatheringRank : getHuntingRank;
      if (before !== undefined && after !== undefined && rank(before) === rank(after))
        return;
      if (occupation === "GATHERING") await resetFieldSites(utils);
      else await utils.hunting.getTrails.reset();
    },
    onError: async (error) => {
      setResult({ success: false, message: error.message });
      // A lost response may follow a committed payment; recover all affected views.
      await Promise.all([
        updateUser(undefined),
        inventory.invalidateInventory(),
        invalidateStock(),
      ]);
    },
  });
  return {
    result,
    isSubmitting: submission.isPending,
    submit: (input: RouterInputs["occupation"]["submitSupplyRequest"]) =>
      submission.mutate(input),
  };
};
