import type { CombatPlaybackFrame } from "@/libs/combat/playback";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getEffectiveCurPool } from "@/libs/combat/util";
import type { CharacterAnimationName } from "@/validators/characterSprites";

const STRIKE_LABELS: Partial<Record<CharacterAnimationName, string>> = {
  slash: "Slash",
  thrust: "Thrust",
  spellcast: "Casting",
  shoot: "Ranged attack",
  punch: "Strike",
  throw: "Throw",
  crossbow: "Ranged attack",
};

/** Knockouts the field has just reached; strikes are announced as their action starts. */
export const combatKnockouts = (
  previous: ReturnedBattle,
  next: ReturnedBattle,
): CombatAnnouncement[] => {
  if (previous.id !== next.id) return [];
  return next.usersState.flatMap((user): CombatAnnouncement[] => {
    const before = previous.usersState.find((row) => row.userId === user.userId);
    if (!before || user.hidden) return [];
    return !user.isSummon &&
      !user.risesAgain &&
      !user.fledBattle &&
      getEffectiveCurPool(before, "Health") > 0 &&
      getEffectiveCurPool(user, "Health") <= 0
      ? [
          {
            kind: "knockout",
            name: user.username,
            detail: "K.O.",
            side: user.direction,
          },
        ]
      : [];
  });
};

/**
 * Public cues only: a replay must not disclose an opponent's hidden action or loadout.
 * The action's own public record names it; otherwise only a recorded action bound to the
 * same actor and cue may, and the animation's generic label is the last resort.
 */
export const combatStrikeAnnouncement = (
  frame: Pick<CombatPlaybackFrame, "actorId" | "cueId" | "windup" | "action" | "round">,
  performed?: CombatPresentationAction,
): CombatAnnouncement | undefined => {
  const user = frame.windup?.usersState.find((row) => row.userId === frame.actorId);
  const cue = user?.spriteAction;
  const label = cue && STRIKE_LABELS[cue.animation];
  if (!user || user.hidden || !cue || !label || cue.id !== frame.cueId) return;
  const recorded =
    performed?.actorId === user.userId && performed.cueId === cue.id
      ? performed
      : undefined;
  const action = frame.action ?? recorded;
  // A round-ending action's frames already show the next round.
  const round = recorded?.round ?? frame.round ?? frame.windup?.round;
  const context = [
    action?.type && `${action.type.charAt(0).toUpperCase()}${action.type.slice(1)}`,
    round !== undefined && `Round ${round}`,
    action?.apCost !== undefined && `${action.apCost} AP`,
    recorded?.target && `Target ${recorded.target}`,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    kind: "strike",
    name: user.username,
    detail: action?.name || label,
    side: user.direction,
    ...(context ? { context } : {}),
  };
};

/** How long an action's announcement plays before its fighter winds up. */
export const STRIKE_ANNOUNCEMENT_LEAD_MS = 750;
/** The ribbon fades out as the windup begins, so it never covers the animation. */
export const STRIKE_ANNOUNCEMENT_LIFE_MS = STRIKE_ANNOUNCEMENT_LEAD_MS + 150;

/** Public action metadata is paired with its actor and cue, never a selected loadout action. */
export type CombatPresentationAction = {
  actorId: string;
  cueId: string;
  name: string;
  round: number;
  type?: string;
  apCost?: number;
  target?: string;
};

/** Public cue content shared by physical and legacy battlefield presentations. */
export type CombatAnnouncement = {
  kind: "strike" | "knockout";
  name: string;
  detail: string;
  context?: string;
  side: "left" | "right";
};
