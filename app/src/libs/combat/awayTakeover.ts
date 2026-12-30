import type { BattleType } from "@/drizzle/constants";
import {
  AWAY_TAKEOVER_SECONDS,
  AWAY_TURN_RESTARTS,
  COMBAT_SECONDS,
} from "@/libs/combat/constants";
import { stillInBattle } from "@/libs/combat/inBattle";
import { areBattleAllies } from "@/libs/combat/participants";
import { resolvePuppetController } from "@/libs/combat/puppet";
import type {
  BattleUserState,
  CompleteBattle,
  ReturnedBattle,
} from "@/libs/combat/types";

/** Battles a player can be pulled into without agreeing to fight. */
const UNANNOUNCED_BATTLE_TYPES: readonly BattleType[] = ["COMBAT"];

/**
 * Whether a player's AI takes over once their turn runs idle: they were attacked, choose their
 * own moves, and neither confirmed the lobby nor did anything since.
 */
export const isDefendedWhileAway = <T extends CompleteBattle | ReturnedBattle>(
  battle: T,
  user: T["usersState"][number],
) => {
  if (!UNANNOUNCED_BATTLE_TYPES.includes(battle.battleType)) return false;
  const { combatLesson, kageMatch, tournamentAiOnly } = battle.extraState;
  if (combatLesson || kageMatch || tournamentAiOnly) return false;
  if (user.isAi || user.isSummon || user.isAutoCombat) return false;
  if (user.iAmHere || user.isPresent) return false;
  const usersState: T["usersState"][number][] = battle.usersState;
  const attacker = usersState.find((u) => u.isAggressor);
  return !!attacker && !areBattleAllies(attacker, user);
};

/**
 * The away player whose turn has run idle for long enough. The fighters' clients ask with this
 * rule when to poll, and the server decides with it. `now` is server time in milliseconds.
 */
export const findAwayDefender = <T extends CompleteBattle | ReturnedBattle>(
  battle: T,
  now: number,
): T["usersState"][number] | undefined => {
  if (now < battle.roundStartAt.getTime() + AWAY_TAKEOVER_SECONDS * 1000)
    return undefined;
  const usersState: T["usersState"][number][] = battle.usersState;
  const actor = usersState.find((u) => u.userId === battle.activeUserId);
  if (!actor || !isDefendedWhileAway(battle, actor)) return undefined;
  if (actor.leftBattle || !stillInBattle(actor)) return undefined;
  if (resolvePuppetController(battle, actor.userId)) return undefined;
  // A fight whose opponents are gone only waits to be settled
  const hasOpponent = usersState.some(
    (u) =>
      !u.isSummon && !u.leftBattle && !areBattleAllies(u, actor) && stillInBattle(u),
  );
  return hasOpponent ? actor : undefined;
};

/**
 * The player whose AI took over and whose turn ran out while nobody had the battle open to
 * run it. Their turn restarts with the action points left, so closing the page cannot skip it.
 * The limit per round lets a turn that cannot be run pass in the end.
 */
export const findMissedAwayTurn = (battle: CompleteBattle, now: number) => {
  // A second early, so a turn cannot run out between this check and the turn change
  if (now < battle.roundStartAt.getTime() + (COMBAT_SECONDS - 1) * 1000)
    return undefined;
  const actor = battle.usersState.find((u) => u.userId === battle.activeUserId);
  if (!actor || actor.leftBattle || !stillInBattle(actor)) return undefined;
  // Summons and clones fight for their master
  const master = battle.usersState.find((u) => u.userId === actor.controllerId);
  if (!(master ?? actor).isAwayTakeover) return undefined;
  if (resolvePuppetController(battle, actor.userId)) return undefined;
  const restarts = actor.awayTurnRestarts;
  return restarts?.round === battle.round && restarts.count >= AWAY_TURN_RESTARTS
    ? undefined
    : actor;
};

/**
 * Defend an away player in place, before their turn can time out: start their AI, and restart
 * a turn it had no chance to use. Returns what changed, or nothing.
 */
export const defendAwayPlayer = (battle: CompleteBattle, now: number) => {
  const takenOver = findAwayDefender(battle, now);
  if (takenOver) {
    setAutoCombat(battle, takenOver, true);
    takenOver.isAwayTakeover = true;
  }
  const missed = findMissedAwayTurn(battle, now);
  if (missed) {
    const { round } = battle;
    const last = missed.awayTurnRestarts;
    const count = last?.round === round ? last.count + 1 : 1;
    missed.awayTurnRestarts = { round, count };
    // Keep an action already taken this turn visible to the idle-effect check.
    // The battle timestamps have millisecond precision.
    const acted = battle.updatedAt > battle.roundStartAt;
    battle.roundStartAt = new Date(acted ? now - 1 : now);
    if (acted) battle.updatedAt = new Date(now);
  }
  return takenOver || missed ? { takenOver, missed } : undefined;
};

/**
 * Hand a player's turns to their AI profile or back, in place. Piloted summons follow their
 * master: the action panel is hidden on auto combat, so they would otherwise have no driver
 * and stall their turns to the timer.
 */
export const setAutoCombat = (
  battle: Pick<CompleteBattle, "usersState">,
  user: BattleUserState,
  enabled: boolean,
) => {
  user.isAutoCombat = enabled;
  user.isAwayTakeover = undefined;
  battle.usersState.forEach((u) => {
    if (!u.isSummon || u.controllerId !== user.userId) return;
    u.isAwayTakeover = undefined;
    if (u.isPiloted) u.isAutoCombat = enabled;
  });
};
