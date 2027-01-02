import { occupiesCombatTile } from "@/libs/combat/footprint";
import { stillInBattle } from "@/libs/combat/inBattle";
import type { ReturnedUserState } from "@/libs/combat/types";

/** A hidden or departed combatant may share a tile with a visible fighter. */
export const hoveredCombatant = (
  users: ReturnedUserState[],
  longitude: number,
  latitude: number,
) =>
  users.find(
    (user) =>
      !user.hidden &&
      !user.leftBattle &&
      stillInBattle(user) &&
      occupiesCombatTile(user, longitude, latitude),
  );

export type CombatHoverCursor = "pointer" | "default";

/**
 * Next body cursor after a highlight pass. Never overrides an in-flight "wait"
 * (set while a mutation is pending); restores pointer after settle-to-default.
 */
export const nextCombatHoverCursor = (
  desired: CombatHoverCursor | undefined,
  current: string,
): string => {
  if (current === "wait") return current;
  if (desired === "pointer" && (current === "default" || current === "")) {
    return "pointer";
  }
  if (desired === "default" && current === "pointer") {
    return "default";
  }
  return current;
};
