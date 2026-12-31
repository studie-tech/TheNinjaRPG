"use client";

import { Trash2 } from "lucide-react";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import Confirm from "@/layout/Confirm";
import { CardActionButton } from "@/layout/items/CardAction";

/** Forgets the opened jutsu for good, after asking. */
export function JutsuForgetDialog({
  userJutsu: { id, level, jutsu },
  forget,
  isDisabled,
  startsOpen,
}: {
  userJutsu: UserJutsuWithRelations;
  forget: JutsuActions["forget"];
  isDisabled: boolean;
  /** It was asked for before its button was there. */
  startsOpen: boolean;
}) {
  return (
    <Confirm
      title="Forget Jutsu"
      triggerLabel={`Forget ${jutsu.name}`}
      triggerAsChild
      disabled={isDisabled}
      startsOpen={startsOpen}
      button={
        <CardActionButton
          icon={Trash2}
          label="Forget"
          className="text-red-800 hover:text-red-800 dark:text-red-400 dark:hover:text-red-400"
        />
      }
      tone="destructive"
      proceed_label="Forget jutsu"
      proceed_loading_label="Forgetting"
      isLoading={forget.isPending}
      guardsSecondPress
      onAccept={(event) => {
        event.preventDefault();
        forget.mutate({ id });
      }}
    >
      <p>
        Forget {jutsu.name} and lose its {level} {level === 1 ? "level" : "levels"} of
        training? This cannot be undone.
      </p>
    </Confirm>
  );
}
