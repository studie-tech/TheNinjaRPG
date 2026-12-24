"use client";

import { Wrench } from "lucide-react";
import type React from "react";
import type { UserItemWithRelations } from "@/drizzle/schema";
import Confirm from "@/layout/Confirm";
import ContentImage from "@/layout/ContentImage";
import { CardActionButton, type CardActionLook } from "@/layout/items/CardAction";
import Modal from "@/layout/Modal";
import { calcItemRepairCost } from "@/libs/item";
import type { RepairKit } from "@/libs/repair";

/** Lets players choose a repair kit with a durability preview and pending-state guard. */
export function RepairItemSelectionModal({
  isOpen,
  setIsOpen,
  targetItem,
  repairKits,
  onSelectRepairItem,
  isPending = false,
}: RepairItemModalProps) {
  if (!isOpen || !targetItem) return null;

  return (
    <Modal
      title="Select Repair Item"
      guardsSecondPress
      isOpen={isOpen}
      setIsOpen={setIsOpen}
      isValid={false}
    >
      <div className="space-y-4">
        <div>
          <p className="mb-2 text-muted-foreground text-sm">
            Repairing: <strong>{targetItem.item.name}</strong>
          </p>
          <p className="text-muted-foreground text-sm">
            Durability: {targetItem.durability} / {targetItem.item.maxDurability}
          </p>
        </div>
        {repairKits.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            You don&apos;t have any repair items in your inventory.
          </p>
        ) : (
          <div className="space-y-3">
            {repairKits.map(({ userItem: repairItem, repairAmount }) => {
              const newDurability = Math.min(
                targetItem.durability + repairAmount,
                targetItem.item.maxDurability,
              );
              const actualRepair = newDurability - targetItem.durability;
              return (
                <button
                  type="button"
                  key={repairItem.id}
                  className={`w-full rounded-lg border p-3 text-left transition-colors ${isPending ? "cursor-not-allowed bg-slate-50 opacity-50" : "cursor-pointer hover:bg-slate-100"}`}
                  disabled={isPending}
                  onClick={() => {
                    if (!isPending) {
                      onSelectRepairItem(repairItem.id, targetItem.id);
                    }
                  }}
                >
                  <div className="flex items-center gap-3">
                    <ContentImage
                      image={repairItem.item.image}
                      alt={repairItem.item.name}
                      className="h-12 w-12"
                    />
                    <div className="flex-1">
                      <h4 className="font-semibold">{repairItem.item.name}</h4>
                      <p className="text-muted-foreground text-sm">
                        Quantity: {repairItem.quantity}
                      </p>
                    </div>
                    <div className="text-right">
                      {isPending ? (
                        <p className="font-medium text-muted-foreground text-sm">
                          Repairing
                        </p>
                      ) : (
                        <>
                          <p className="font-medium text-green-600 text-sm">
                            +{actualRepair} Durability
                          </p>
                          <p className="text-muted-foreground text-xs">
                            {targetItem.durability} → {newDurability} /{" "}
                            {targetItem.item.maxDurability}
                          </p>
                        </>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Crafters repair with ryo: names the cost and asks before paying it. */
export function RyoRepair({
  useritem,
  money,
  disabled,
  isRow,
  onRepair,
}: RyoRepairProps) {
  const cost = calcItemRepairCost(useritem);
  const canAfford = money >= cost;
  return (
    <Confirm
      title="Repair with Ryo"
      guardsSecondPress
      proceed_label={canAfford ? `Repair for ${cost.toLocaleString()} ryo` : null}
      isValid={canAfford}
      disabled={disabled}
      triggerAsChild
      button={
        <CardActionButton
          icon={Wrench}
          label="Repair"
          hint={`Costs ${cost.toLocaleString()} ryo`}
          isRow={isRow}
          data-card-action="repair"
        />
      }
      onAccept={(e) => {
        e.preventDefault();
        onRepair(useritem.id);
      }}
    >
      <p>
        Repair <strong>{useritem.item.name}</strong> for{" "}
        <strong>{cost.toLocaleString()} ryo</strong>?
        {!canAfford && (
          <span className="text-destructive mt-[8px] block dark:text-red-400">
            You only have {money.toLocaleString()} ryo.
          </span>
        )}
      </p>
    </Confirm>
  );
}

/** Whether an item has lost durability a kit or a crafter can restore. */
export const isRepairable = (userItem: UserItemWithRelations) =>
  userItem.item.itemType !== "FURNITURE" &&
  userItem.item.maxDurability > 0 &&
  userItem.durability < userItem.item.maxDurability;

type SetIsOpenType = React.Dispatch<React.SetStateAction<boolean>>;

interface RepairItemModalProps {
  isOpen: boolean;
  setIsOpen: SetIsOpenType;
  targetItem: UserItemWithRelations;
  repairKits: RepairKit[];
  onSelectRepairItem: (repairItemId: string, targetItemId: string) => void;
  isPending?: boolean;
}

interface RyoRepairProps extends CardActionLook {
  useritem: UserItemWithRelations;
  money: number;
  disabled?: boolean;
  onRepair: (userItemId: string) => void;
}
