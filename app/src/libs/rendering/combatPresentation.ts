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

/** Public cues only: a replay must not disclose an opponent's hidden action or loadout. */
export const combatPresentationEvents = (
  previous: ReturnedBattle,
  next: ReturnedBattle,
  performed?: CombatPresentationAction,
): CombatAnnouncement[] => {
  if (previous.id !== next.id) return [];
  return next.usersState.flatMap((user): CombatAnnouncement[] => {
    const before = previous.usersState.find((row) => row.userId === user.userId);
    if (!before || user.hidden) return [];
    if (
      !user.isSummon &&
      !user.risesAgain &&
      !user.fledBattle &&
      getEffectiveCurPool(before, "Health") > 0 &&
      getEffectiveCurPool(user, "Health") <= 0
    )
      return [
        { kind: "knockout", name: user.username, detail: "K.O.", side: user.direction },
      ];
    const cue = user.spriteAction;
    const detail = cue && STRIKE_LABELS[cue.animation];
    if (!cue || !detail || cue.id === before.spriteAction?.id) return [];
    // Only the recorded action belonging to this cue can describe it during windup.
    const action =
      performed?.actorId === user.userId && performed.cueId === cue.id
        ? performed
        : undefined;
    const context = [
      action?.type && `${action.type.charAt(0).toUpperCase()}${action.type.slice(1)}`,
      (action?.round ?? next.round) !== undefined &&
        `Round ${action?.round ?? next.round}`,
      action?.apCost !== undefined && `${action.apCost} AP`,
      action?.target && `Target ${action.target}`,
    ]
      .filter(Boolean)
      .join(" · ");
    return [
      {
        kind: "strike",
        name: user.username,
        detail: action?.name ?? detail,
        side: user.direction,
        ...(context ? { context } : {}),
      },
    ];
  });
};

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
