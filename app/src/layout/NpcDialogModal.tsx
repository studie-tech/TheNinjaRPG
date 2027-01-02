"use client";

import { Button } from "@/components/ui/button";
import { DialogueVoice } from "@/layout/DialogueVoice";
import Modal from "@/layout/Modal";
import { parseHtml } from "@/utils/parse";

/** Keep the same dialogue and replies accessible when a live speaker cannot be framed. */
export const NpcDialogModal = ({
  title = "NPC Dialog",
  dialog,
  answers,
  isPending,
  onClose,
}: {
  title?: string;
  dialog: {
    description?: string | null;
  };
  answers: { text: string; choose: () => void }[];
  isPending: boolean;
  onClose: () => void;
}) => {
  return (
    <Modal
      isOpen
      setIsOpen={(open) => {
        if (!open) onClose();
      }}
      title={title}
    >
      <div className="flex flex-col gap-3 p-2">
        <DialogueVoice line={dialog.description} />
        {dialog.description && (
          <div data-reading-text>{parseHtml(dialog.description)}</div>
        )}
        <div id="tutorial-npc-answers" className="flex flex-col gap-3">
          {answers.map((answer, index) => (
            <Button
              key={`${index}-${answer.text}`}
              type="button"
              variant="info"
              disabled={isPending}
              className="h-auto w-full justify-start text-left whitespace-normal"
              onClick={answer.choose}
            >
              {answer.text}
            </Button>
          ))}
        </div>
      </div>
    </Modal>
  );
};
