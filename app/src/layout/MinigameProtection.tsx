"use client";

import { Gamepad2, Shield, ShieldOff } from "lucide-react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import type { MinigameSession } from "@/hooks/useMinigameSession";
import { MINIGAME_REASON_TEXT } from "@/libs/minigame";
import { useUserInfo } from "@/utils/UserContext";

/**
 * Whether the player is protected from attacks while this game page is open, with
 * Resume and Leave. Hidden for guests, restricted ranks and once the game ended.
 */
export const MinigameProtection = ({ minigame }: { minigame: MinigameSession }) => {
  const { state, reason, isReconnecting } = minigame;
  if (state === "hidden") return null;
  const isProtected = state === "protected";
  const text = isProtected
    ? "Protected from attacks"
    : state === "unprotected"
      ? `Not protected here: ${reason ? MINIGAME_REASON_TEXT[reason] : "unknown reason"}`
      : isReconnecting
        ? "Protection paused: reconnecting"
        : "Protection paused";
  const Icon = isProtected ? Shield : ShieldOff;
  return (
    <div
      className="flex flex-wrap items-center gap-2 border-b px-3 py-2 text-sm"
      data-testid="minigame-protection"
    >
      <Icon
        aria-hidden
        className={
          isProtected ? "h-4 w-4 text-green-600" : "text-muted-foreground h-4 w-4"
        }
      />
      <span role="status" className="grow">
        {text}
      </span>
      {isProtected ? (
        <Button
          size="sm"
          variant="outline"
          disabled={!minigame.canLeave || minigame.isLeaving}
          onClick={() => void minigame.leave()}
        >
          Leave
        </Button>
      ) : (
        <Button
          size="sm"
          variant="outline"
          disabled={!minigame.canResume}
          onClick={() => void minigame.resume()}
        >
          Resume protection
        </Button>
      )}
    </div>
  );
};

/**
 * The player's status while protected inside a minigame, with a Leave button, for the
 * sidebar and the map's player status.
 */
export const MinigameStatusLeave = () => {
  const { prepareUserUpdate, updateUser, pusher } = useUserInfo();
  const { mutateAsync: leave, isPending } = api.minigame.leave.useMutation();
  const onLeave = async () => {
    const revision = prepareUserUpdate();
    // Transport errors show through the shared mutation feedback.
    const result = await leave({ originSocketId: pusher?.connection.socket_id }).catch(
      () => null,
    );
    if (result) void updateUser(result, { revision });
  };
  return (
    <span className="flex flex-row items-center gap-1">
      MINIGAME <Gamepad2 aria-hidden className="h-6 w-6" />
      <Button
        size="sm"
        variant="outline"
        className="h-6 px-2"
        disabled={isPending}
        onClick={() => void onLeave()}
      >
        Leave
      </Button>
    </span>
  );
};
