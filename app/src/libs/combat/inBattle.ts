import type { CompleteBattle, ReturnedUserState } from "./types";

/**
 * Whether a combatant is still fighting: alive and not fled. Stored current health
 * already includes pool buffs/debuffs. It lives apart from the action rules so code
 * outside combat can ask without loading them.
 */
export const stillInBattle = (
  user: Pick<ReturnedUserState, "curHealth" | "fledBattle">,
) => user.curHealth > 0 && !user.fledBattle;

/** Round one is the opening turn. Resolve casualties before the survival deadline. */
export const protectionOutcome = (battle: CompleteBattle) => {
  const protection = battle.extraState.protection;
  if (!protection) return;
  if (
    protection.allyIds.some(
      (id) => !battle.usersState.some((u) => u.userId === id && stillInBattle(u)),
    )
  )
    return "Lost";
  if (protection.survivalRounds && battle.round > protection.survivalRounds)
    return "Won";
};
