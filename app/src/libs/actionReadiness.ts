import type { UserStatus } from "@/drizzle/constants";

/** Shared status feedback for actions that require an available character. */
export const actionStatusMessage = (status: UserStatus, name = "You") => {
  const are = name === "You" ? "are" : "is";
  const states: Record<UserStatus, string> = {
    AWAKE: "awake",
    ASLEEP: "asleep. Wake up before taking this action",
    HOSPITALIZED: "in the hospital. Check out before taking this action",
    TRAVEL: "traveling. Finish traveling before taking this action",
    BATTLE: "in battle. Finish the battle before taking this action",
    QUEUED: "queued for battle. Leave the queue before taking this action",
    MINIGAME: "in a minigame. Leave the minigame first",
  };
  return `${name} ${are} ${states[status]}.`;
};

/** Confirmed wake-up notice shared by endpoint responses and feature feedback. */
export const AUTO_WAKE_MESSAGE = "This action woke you up.";
/** Confirmed free-checkout notice; automatic recovery never authorizes payment. */
export const AUTO_CHECKOUT_MESSAGE =
  "This action checked you out of the hospital for free.";

/** Confirmed notice of an action that ended the player's minigame protection. */
export const AUTO_LEAVE_MINIGAME_MESSAGE = "This action ended your minigame.";

/**
 * Admit explicit recovery attempts, respecting the sleep preference. Hospital affordability
 * is checked by the server, so a hospitalized actor may still receive a checkout rejection.
 * An action from a minigame ends the minigame's protection.
 */
export const canAttemptAwakeAction = (
  user: { status: UserStatus; autoWakeUp?: boolean } | null | undefined,
) =>
  !!user &&
  (user.status === "AWAKE" ||
    user.status === "HOSPITALIZED" ||
    user.status === "MINIGAME" ||
    (user.status === "ASLEEP" && user.autoWakeUp !== false));

/** Project availability for client-side prerequisite hints; the server validates real status. */
export const actionPrerequisiteUser = <
  T extends { status: UserStatus; autoWakeUp?: boolean },
>(
  user: T,
): T => (canAttemptAwakeAction(user) ? { ...user, status: "AWAKE" } : user);

/**
 * Walking on the map: a recovery-capable player, but never one inside a minigame. A stray
 * tap or a resumed walk must not silently end minigame protection, so that player leaves
 * the minigame first. A move that still reaches the server ends it through readiness.
 */
export const canWalk = (
  user: { status: UserStatus; autoWakeUp?: boolean } | null | undefined,
) => canAttemptAwakeAction(user) && user?.status !== "MINIGAME";

/** Why a walk from a minigame does not start. */
export const LEAVE_MINIGAME_TO_MOVE_MESSAGE = "Leave the minigame to move.";
