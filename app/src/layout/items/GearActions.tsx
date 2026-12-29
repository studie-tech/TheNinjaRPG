"use client";

import { CircleDollarSign, Wrench, Zap } from "lucide-react";
import type React from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { getEquippedInventory, isStackDepleted } from "@/deltas/item";
import type { UserItemWithRelations } from "@/drizzle/schema";
import {
  useGearObjectiveRefresh,
  useInventoryCacheUpdate,
} from "@/hooks/useInventoryCacheUpdate";
import { useItemLoadoutCacheUpdate } from "@/hooks/useItemLoadoutCacheUpdate";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import Confirm from "@/layout/Confirm";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import ItemLoadoutSelector from "@/layout/ItemLoadoutSelector";
import { MAIN_ACTION } from "@/layout/items/controls";
import { isPouchOnly } from "@/libs/itemsPage";
import { calcRepairAllCost, calculateKitsToUse, getRepairKits } from "@/libs/repair";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { useRequiredUserInfo } from "@/utils/UserContext";

/**
 * The worn gear's own controls: the loadout, Repair all (with kits, or ryo for crafters)
 * and Auto equip, each action behind its confirmation. Repair all is always there: with
 * nothing damaged it rests, and without kits its dialog says what is missing. The place
 * decides the shape: the head of the character panel, the loadout alone over the phone's
 * strip of slots, or everything in the page's top row beside the slot rail.
 */
export function GearActions({
  userData,
  userItems,
  place,
  toggle,
  prepareGearChange,
}: GearActionsProps) {
  const actionFeedback = useMutationFeedback();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();
  const utils = api.useUtils();
  const { prepareInventoryUpdate, updateInventory } = useInventoryCacheUpdate();
  const refreshGear = useGearObjectiveRefresh();
  const { prepareLoadoutUpdate, updateClearedLoadout } = useItemLoadoutCacheUpdate();
  // Phones show the secondary actions on request; wider screens always show them.
  const [showMore, setShowMore] = useState(false);
  const moreActionsId = useId();

  const { mutate: autoEquipOptimal, isPending: isAutoEquipping } =
    api.item.autoEquipOptimal.useMutation({
      onMutate: prepareInventoryUpdate,
      onSuccess: async (data, _variables, snapshot) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await Promise.all([
            updateInventory(
              (rows) => getEquippedInventory(rows, data.equipmentChanges),
              snapshot,
            ),
            refreshGear(data.equipmentChanges),
          ]);
        }
      },
    });

  // Alias the procedure so its action name is not interpreted as a React hook.
  const { useRepairAll: repairAllWithKits } = api.item;
  const { mutate: mutateRepairAll, isPending: isRepairingAll } =
    repairAllWithKits.useMutation({
      onMutate: () => ({
        revision: prepareUserUpdate(),
        wornKits: repairKits
          .filter(({ userItem }) => isPouchOnly([userItem.equipped]))
          .map(({ userItem: { id } }) => ({
            id,
            onDepleted: prepareGearChange?.({ userItemId: id }),
          })),
      }),
      onSuccess: async (data, _variables, { revision, wornKits }) => {
        actionFeedback.report(data);
        if (data.userRecovery && !data.success) void updateUser(data, { revision });
        if (data.success) {
          // One depleted kit captures the layout shared by all worn kits.
          wornKits
            .find(({ id }) => isStackDepleted(data.inventoryChanges, id))
            ?.onDepleted?.();
          await Promise.all([
            utils.item.getUserItemsWithVariants.invalidate(),
            updateUser(data, { revision }),
          ]);
        }
      },
    });

  const { mutate: mutateRepairAllRyo, isPending: isRepairingAllRyo } =
    api.item.repairAll.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        actionFeedback.report(data);
        if (data.userRecovery && !data.success) void updateUser(data, { revision });
        if (data.success) {
          await Promise.all([
            utils.item.getUserItemsWithVariants.invalidate(),
            updateUser(data, { revision }),
          ]);
        }
      },
    });

  // Calculate items needing repair and which kits will be used
  const { itemsNeedingRepair, totalCost: totalRyoRepairCost } =
    calcRepairAllCost(userItems);
  const repairKits = getRepairKits(userItems, userData);
  const isCrafter = userData.occupation === "CRAFTING";
  const canAffordRyoRepair = userData.money >= totalRyoRepairCost;
  const isRepairAllPending = isRepairingAll || isRepairingAllRyo;

  // Calculate which kits will be used (shared with item.useRepairAll)
  const repairKitCalculation = calculateKitsToUse(itemsNeedingRepair, repairKits);

  const canRepairWithKits = repairKits.length > 0 && repairKitCalculation.canRepairAll;
  const isNothingDamaged = itemsNeedingRepair.length === 0;
  const isRow = place === "row";

  // Distinct keys keep an open confirmation from changing actions after a refresh.
  const autoEquipAction = (
    <Confirm
      key="auto-equip"
      title="Auto Equip"
      guardsSecondPress
      proceed_label={isAutoEquipping ? undefined : "Auto equip"}
      isValid={!isAutoEquipping}
      disabled={isAutoEquipping}
      button={
        <Button
          disabled={isAutoEquipping}
          aria-busy={isAutoEquipping}
          size="sm"
          className={cn(MAIN_ACTION, isRow && "w-[36px] px-0 pointer-coarse:w-[44px]")}
          aria-label={isAutoEquipping ? "Equipping" : "Auto equip"}
          hoverText={isRow ? "Auto equip" : undefined}
        >
          <Zap className="size-[16px]" aria-hidden />
          {!isRow && (isAutoEquipping ? "Equipping" : "Auto equip")}
        </Button>
      }
      onAccept={(e) => {
        e.preventDefault();
        autoEquipOptimal();
      }}
    >
      <p>
        Equip the best available items from your backpack into your equipment slots?
      </p>
    </Confirm>
  );
  const repairAllAction = isNothingDamaged ? (
    <Button
      key="nothing-to-repair"
      variant="outline"
      size="sm"
      className={cn(MAIN_ACTION, "bg-card cursor-default opacity-60")}
      aria-disabled
      hoverText="Nothing needs repair"
    >
      <Wrench className="size-[16px] shrink-0" aria-hidden />
      Repair all
    </Button>
  ) : (
    <Confirm
      key="repair-all"
      title="Repair All Items"
      guardsSecondPress
      proceed_label={
        canRepairWithKits && !isRepairAllPending ? "Repair with Kits" : null
      }
      isValid={canRepairWithKits && !isRepairAllPending}
      disabled={isRepairAllPending}
      button={
        <Button
          disabled={isRepairAllPending}
          aria-busy={isRepairAllPending}
          aria-label={
            isRepairAllPending
              ? "Repairing all items"
              : `Repair all ${itemsNeedingRepair.length} damaged items`
          }
          variant="destructive"
          size="sm"
          className={MAIN_ACTION}
        >
          <Wrench className="size-[16px] shrink-0" />
          {isRepairAllPending ? "Repairing" : "Repair all"}
          {!isRepairAllPending && (
            <span className="text-scaled-12 leading-scaled-20 min-w-[20px] rounded-full bg-black/20 px-[6px] font-bold tabular-nums">
              {itemsNeedingRepair.length}
            </span>
          )}
        </Button>
      }
      onAccept={(e) => {
        e.preventDefault();
        if (canRepairWithKits) {
          mutateRepairAll();
        }
      }}
      footerExtra={
        isCrafter
          ? ({ close }) => (
              <Button
                variant="default"
                disabled={!canAffordRyoRepair || isRepairAllPending}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  mutateRepairAllRyo();
                  close();
                }}
              >
                <CircleDollarSign className="mr-2 h-4 w-4" />
                Repair with Ryo ({totalRyoRepairCost.toLocaleString()})
              </Button>
            )
          : undefined
      }
    >
      <div className="space-y-3">
        {repairKits.length > 0 ? (
          canRepairWithKits ? (
            <>
              <p>
                You are about to repair all {itemsNeedingRepair.length} item
                {itemsNeedingRepair.length !== 1 ? "s" : ""} using repair kits.
              </p>
              {repairKitCalculation.kitsToUse.length > 0 && (
                <div>
                  <p className="mb-2 font-semibold">Repair kits to be used:</p>
                  <div className="space-y-1">
                    {repairKitCalculation.kitsToUse.map((kit) => (
                      <div
                        key={kit.repairItemId}
                        className="flex items-center justify-between text-sm"
                      >
                        <span>{kit.repairItemName}</span>
                        <span className="font-medium">x{kit.quantityUsed}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div>
              <p className="mb-2 font-semibold text-red-600">Not enough repair kits</p>
              <p className="text-muted-foreground text-sm">
                You have {itemsNeedingRepair.length} damaged item
                {itemsNeedingRepair.length !== 1 ? "s" : ""} that need
                {itemsNeedingRepair.length === 1 ? "s" : ""}{" "}
                {repairKitCalculation.totalDurabilityNeeded} total durability, but you
                don&apos;t have enough repair kits to repair all of them.
              </p>
            </div>
          )
        ) : (
          <p className="text-muted-foreground text-sm">
            You don&apos;t have any repair kits.{" "}
            {isCrafter
              ? "As a crafter, you can repair with ryo instead."
              : "Carry some to repair your gear here."}
          </p>
        )}
        {isCrafter && (
          <div className="bg-muted/50 rounded-lg border p-3 text-sm">
            <p className="font-semibold">Repair with ryo</p>
            <p className="text-muted-foreground">
              Total cost:{" "}
              <span className={canAffordRyoRepair ? "text-green-600" : "text-red-600"}>
                {totalRyoRepairCost.toLocaleString()} ryo
              </span>
              {!canAffordRyoRepair && (
                <span className="ml-2">
                  (You have {userData.money.toLocaleString()} ryo)
                </span>
              )}
            </p>
          </div>
        )}
      </div>
    </Confirm>
  );

  const feedback = actionFeedback.feedback && (
    <FeedbackAlert feedback={actionFeedback.feedback} />
  );
  if (isRow) {
    return (
      <>
        <div className="flex min-w-[96px] flex-1">
          <ItemLoadoutSelector variant="dropdown" size="large" />
        </div>
        {repairAllAction}
        {autoEquipAction}
        {/* On a line of its own under the row. */}
        {feedback && <div className="order-last basis-full">{feedback}</div>}
      </>
    );
  }
  const loadout = (
    <div className="flex min-h-[36px] shrink-0 items-center gap-[8px]">
      <ItemLoadoutSelector
        variant="dropdown"
        size="large"
        renamable={place === "panel"}
      />
      {toggle}
    </div>
  );
  if (place === "strip") return loadout;
  return (
    <div className="@container/actions flex shrink-0 flex-col gap-[8px]">
      {loadout}
      {/* Where large text leaves little room, each button is as wide as its words need, and
          they wrap where that is still too narrow. */}
      <div className="flex gap-[8px] [&>button]:min-w-0 [&>button]:flex-1 @max-[21rem]/actions:[&>button]:flex-auto @max-[21rem]/actions:[&>button]:px-[6px] @max-[13rem]/actions:[&>button]:leading-tight @max-[13rem]/actions:[&>button]:whitespace-normal">
        {repairAllAction}
        {autoEquipAction}
      </div>
      {feedback}
    </div>
  );
}

interface GearActionsProps {
  userData: NonNullable<UserWithRelations>;
  /** Every carried item, for repair costs and kits. */
  userItems: UserItemWithRelations[] | undefined;
  /** Where the controls stand: panel head, over the slot strip, or in the top row. */
  place: GearActionsPlace;
  /** Beside the loadout, the button that hides the character or brings it back. */
  toggle?: React.ReactNode;
  prepareGearChange?: PrepareGearChange;
}

export type GearActionsPlace = "panel" | "strip" | "row";
