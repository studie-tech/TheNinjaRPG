"use client";

import { useState } from "react";
import { api, type RouterInputs } from "@/app/_trpc/client";
import { getInventoryQuantities } from "@/deltas/item";
import { useAdministrationBuildingCacheUpdate } from "@/hooks/useAdministrationBuildingCacheUpdate";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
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
  const { data: money } = useRequiredUserDataSelector((user) => user.money);
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const { setResult, ...submission } = useProfessionSubmission();
  const utils = api.useUtils();
  const roll = api.occupation.rollProfessionTask.useMutation({
    onMutate: () => {
      setResult(undefined);
      return prepareUserUpdate();
    },
    onSuccess: async (data, _input, revision) => {
      setResult(data);
      if (!data.success) return;
      await updateUser(data, { revision });
      // Recovery disables updateUser's fallback refetch; settlement withholding still needs an authoritative read.
      if (data.userRecovery && data.userDelta?.money === undefined) {
        await updateUser(undefined, { revision: undefined });
      }
    },
    onError: async (error) => {
      setResult({ success: false, message: error.message });
      // A lost response may have committed both the debit and the replacement.
      await updateUser(undefined, { revision: undefined });
    },
    onSettled: async () => {
      await utils.occupation.getProfessionTask.invalidate();
    },
  });
  return {
    request,
    ...submission,
    money,
    isRolling: roll.isPending,
    roll: roll.mutate,
  };
};

/** Bind a daily submission to the inventory and profile revisions captured at confirmation. */
const useProfessionSubmission = () => {
  const { invalidateStock } = useAdministrationBuildingCacheUpdate();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const inventory = useInventoryCacheUpdate();
  const [result, setResult] = useState<{ success: boolean; message: string }>();
  const submission = api.occupation.submitSupplyRequest.useMutation({
    onMutate: () => {
      setResult(undefined);
      return {
        user: prepareUserUpdate(),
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
    setResult,
    isSubmitting: submission.isPending,
    submit: (input: RouterInputs["occupation"]["submitSupplyRequest"]) =>
      submission.mutate(input),
  };
};
