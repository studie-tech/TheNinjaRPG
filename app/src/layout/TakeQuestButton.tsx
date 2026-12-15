"use client";

import { Gamepad2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import Confirm from "@/layout/Confirm";
import { formatQuestEntryCost } from "@/libs/questRun";
import type { QuestContentType } from "@/validators/objectives";

/** The carried count of each item a quest consumes on entry. */
export const QuestEntryStock: React.FC<{
  stock: readonly { itemId: string; name: string; owned: number; quantity: number }[];
}> = ({ stock }) =>
  stock.map((required) => (
    <p key={required.itemId} className="text-sm">
      {required.name}: {required.owned} / {required.quantity} owned. Consumed on entry.
    </p>
  ));

/** Start a quest, confirming entry items and isolated runs before anything is spent. */
export const TakeQuestButton: React.FC<TakeQuestButtonProps> = ({
  quest,
  entryCost,
  replayLesson,
  disabled,
  onStart,
}) => {
  const needsConfirmation = entryCost.length > 0 || quest.content.isolated;
  const button = (
    <Button
      id={`tutorial-take-quest-${quest.id}`}
      className="min-h-[44px] sm:min-h-9"
      disabled={disabled}
      onClick={needsConfirmation ? undefined : onStart}
    >
      <Gamepad2 className="mr-1 h-6 w-6" />
      {replayLesson ? "Replay without rewards" : "Take Quest"}
    </Button>
  );
  if (!needsConfirmation) return button;

  return (
    <Confirm
      title={`Start ${quest.name}?`}
      disabled={disabled}
      button={button}
      onAccept={onStart}
    >
      {entryCost.length > 0 && (
        <span className="block">
          Entering costs <strong>{formatQuestEntryCost(entryCost)}</strong>. The items
          are consumed when you enter and are not refunded on abandonment. Proceed?
        </span>
      )}
      {quest.content.isolated &&
        "Outside activities are blocked until this run is completed or abandoned."}
    </Confirm>
  );
};

interface TakeQuestButtonProps {
  quest: {
    id: string;
    name: string;
    content: Pick<QuestContentType, "isolated">;
  };
  /** Named items consumed on entry; empty when the quest is free to enter. */
  entryCost: readonly { quantity: number; name: string }[];
  replayLesson?: boolean;
  disabled?: boolean;
  onStart: () => void;
}
