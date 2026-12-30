"use client";

import { ArrowRightLeft } from "lucide-react";
import type React from "react";
import { useRef, useState } from "react";
import { NumberInput } from "@/components/ui/number-input";
import {
  JUTSU_TRANSFER_COST,
  JUTSU_TRANSFER_MAX_LEVEL,
  JUTSU_TRANSFER_MINIMUM_LEVEL,
} from "@/drizzle/constants";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import { ActionSelector } from "@/layout/CombatActions";
import { CardActionButton } from "@/layout/items/CardAction";
import Loader from "@/layout/Loader";
import Modal from "@/layout/Modal";
import type { getJutsuTransferAllowance } from "@/libs/jutsu";
import { getTrainedJutsuLevel } from "@/libs/jutsuTraining";
import { isJutsuInTraining } from "@/libs/train";

/** Whether levels of a jutsu can be moved to another one at all. */
export const canGiveJutsuLevels = ({ level, jutsu }: UserJutsuWithRelations) =>
  level >= JUTSU_TRANSFER_MINIMUM_LEVEL && !jutsu.parentJutsuId;

/**
 * Moves levels of the opened jutsu to another one of its type and rank: first which jutsu
 * receives them, then how many. Closing forgets both.
 */
export function JutsuTransferDialog(props: JutsuTransferProps) {
  const [isOpen, setIsOpen] = useState(!!props.startsOpen);
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <>
      <CardActionButton
        ref={triggerRef}
        icon={ArrowRightLeft}
        label="Transfer"
        aria-label="Transfer Level"
        aria-haspopup="dialog"
        disabled={props.isDisabled}
        onClick={() => setIsOpen(true)}
      />
      {isOpen && (
        <TransferSteps
          {...props}
          onClose={() => setIsOpen(false)}
          triggerRef={triggerRef}
        />
      )}
    </>
  );
}

function TransferSteps({
  userJutsu,
  userJutsus,
  serverNow,
  allowance,
  isFree,
  transferLevel,
  onClose,
  triggerRef,
}: JutsuTransferProps & {
  onClose: () => void;
  triggerRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const [targetId, setTargetId] = useState<string | null>(null);
  const [levels, setLevels] = useState(1);

  // Jutsu that can receive levels from this one. Ones in training stay listed but greyed
  // out: the server refuses the transfer until the training ends.
  const candidates = userJutsus.filter(
    (row) =>
      row.jutsu.jutsuType === userJutsu.jutsu.jutsuType &&
      row.jutsu.jutsuRank === userJutsu.jutsu.jutsuRank &&
      row.id !== userJutsu.id &&
      !row.jutsu.parentJutsuId &&
      row.level < JUTSU_TRANSFER_MAX_LEVEL,
  );
  const inTrainingIds = candidates
    .filter((row) => isJutsuInTraining(row, serverNow))
    .map((row) => row.id);
  // A receiver that starts training or fills up meanwhile is no longer one.
  const target = candidates.find(
    (row) => row.id === targetId && !inTrainingIds.includes(row.id),
  );
  const { name } = userJutsu.jutsu;
  const cost = isFree ? 0 : JUTSU_TRANSFER_COST;

  return (
    <Modal
      title="Transfer Level"
      isOpen
      setIsOpen={onClose}
      returnFocusRef={triggerRef}
      proceed_label={target ? "Confirm Transfer" : null}
      proceedDisabled={!Number.isFinite(levels)}
      isLoading={transferLevel.isPending}
      keepOpenOnAccept
      onAccept={(event) => {
        event.preventDefault();
        if (!target) return;
        transferLevel.mutate(
          {
            fromJutsuId: userJutsu.jutsuId,
            toJutsuId: target.jutsuId,
            transferLevels: levels,
          },
          // The outcome is reported beside the jutsu.
          { onSettled: onClose },
        );
      }}
    >
      {transferLevel.isPending ? (
        // The levels move in the lists before the dialog closes.
        <Loader explanation="Processing" />
      ) : target ? (
        <>
          <p>
            Transfer{" "}
            <NumberInput
              aria-label="Levels to transfer"
              min={1}
              max={Math.min(
                userJutsu.level - 1,
                JUTSU_TRANSFER_MAX_LEVEL - target.level,
              )}
              value={levels}
              onValueChange={setLevels}
              style={{
                width: "50px",
                margin: "0 5px",
                backgroundColor: "white",
                color: "black",
                border: "1px solid #ccc",
                padding: "2px 4px",
              }}
            />{" "}
            level(s) from {name} to {target.jutsu.name}?
          </p>
          {Number.isFinite(levels) ? (
            <p>
              This will subtract {levels} level{levels > 1 ? "s" : ""} from {name} (new
              level: {userJutsu.level - levels}) and add {levels} level
              {levels > 1 ? "s" : ""} to {target.jutsu.name} (new level:{" "}
              {target.level + levels}).
            </p>
          ) : (
            <p>Enter a valid number of levels.</p>
          )}
          <p>
            Cost:{" "}
            {allowance.used < allowance.free
              ? `Free (${Math.max(0, allowance.free - allowance.used)} remaining)`
              : `${cost} reputation points`}
          </p>
        </>
      ) : isJutsuInTraining(userJutsu, serverNow) ? (
        <p>
          {name} is in training. Finish or cancel the training in the Training Grounds
          before transferring its levels.
        </p>
      ) : (
        <div className="flex flex-col gap-2">
          <p>
            Select a jutsu to transfer the level to. Transfers can raise a jutsu to
            level {JUTSU_TRANSFER_MAX_LEVEL}.
          </p>
          <ActionSelector
            gridClassNameOverwrite="grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]"
            items={candidates.map((row) => ({
              id: row.id,
              name: row.jutsu.name,
              image: row.jutsu.image,
              effects: row.jutsu.effects,
              type: "jutsu" as const,
              warning: inTrainingIds.includes(row.id)
                ? TRANSFER_TRAINING_REASON
                : undefined,
            }))}
            greyedIds={inTrainingIds}
            counts={candidates.map((row) => ({
              id: row.id,
              quantity: getTrainedJutsuLevel(row, serverNow),
            }))}
            labelSingles={true}
            showBgColor={false}
            showLabels={true}
            onClick={(id) => {
              // The server refuses transfers into a jutsu in training.
              if (!inTrainingIds.includes(id)) setTargetId(id);
            }}
          />
          {inTrainingIds.length > 0 && (
            <p className="text-muted-foreground text-sm">
              Greyed-out jutsu are in training. {TRANSFER_TRAINING_REASON}
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}

/** Why a jutsu in training cannot take part in a level transfer. */
const TRANSFER_TRAINING_REASON =
  "Finish or cancel training in the Training Grounds first.";

interface JutsuTransferProps {
  /** It was asked for before its button was there. */
  startsOpen?: boolean;
  /** The jutsu that gives its levels. */
  userJutsu: UserJutsuWithRelations;
  /** Every owned jutsu, among them those that can receive. */
  userJutsus: UserJutsuWithRelations[];
  serverNow: number;
  allowance: ReturnType<typeof getJutsuTransferAllowance>;
  /** The player pays no reputation, whatever is left of the free transfers. */
  isFree: boolean;
  transferLevel: JutsuActions["transferLevel"];
  isDisabled: boolean;
}
