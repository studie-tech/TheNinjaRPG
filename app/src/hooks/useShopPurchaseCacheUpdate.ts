import { api, type RouterInputs, type RouterOutputs } from "@/app/_trpc/client";
import type { Item } from "@/drizzle/schema";
import { useUserInfo } from "@/utils/UserContext";

/** Reconcile the buyer's profile, inventory and purchase limits after a confirmed sale. */
export const useShopPurchaseCacheUpdate = (
  item: Item | undefined,
  allowanceScope: "all" | "item" | "none",
) => {
  const { prepareUserUpdate, updateUser } = useUserInfo();
  const utils = api.useUtils();

  /** Capture the delivery destination and allowance key before the selection can change. */
  const preparePurchaseUpdate = ({ itemId }: RouterInputs["item"]["buy"]) => ({
    revision: prepareUserUpdate(),
    isFurniture: item?.itemType === "FURNITURE",
    allowance: allowanceScope === "item" ? { id: itemId } : allowanceScope,
  });
  /** Apply the confirmed balance change and refresh only the affected shop views. */
  const updatePurchase = (
    result: RouterOutputs["item"]["buy"],
    snapshot: ReturnType<typeof preparePurchaseUpdate>,
  ) => {
    void updateUser(result.userPatch, {
      revision: snapshot.revision,
      delta: result.userDelta,
    });
    void utils.item.getUserItems.invalidate();
    if (snapshot.isFurniture) void utils.home.getUserHome.invalidate();
    if (snapshot.allowance === "all") void utils.item.getPurchaseAllowance.invalidate();
    else if (snapshot.allowance !== "none")
      void utils.item.getPurchaseAllowance.invalidate(snapshot.allowance);
  };
  return { preparePurchaseUpdate, updatePurchase };
};
