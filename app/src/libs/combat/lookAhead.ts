import type { Grid } from "honeycomb-grid";
import { SAGE_MODE_ACTIVATION_JUTSU_ID } from "@/drizzle/constants";
import { getActionPointCost } from "@/libs/combat/actions";
import {
  BARRIER_DAMAGE_TAG_TYPES,
  LOOK_AHEAD_EFFECT_WEIGHT,
  LOOK_AHEAD_MAX_SIMULATIONS,
  LOOK_AHEAD_MIN_GAIN,
} from "@/libs/combat/constants";
import {
  combatFootprintDistance,
  combatFootprintRadius,
  combatFootprintTiles,
} from "@/libs/combat/footprint";
import { stillInBattle } from "@/libs/combat/inBattle";
import { getEffectMagnitude } from "@/libs/combat/power";
import type {
  BattleUserState,
  CombatAction,
  CompleteBattle,
} from "@/libs/combat/types";
import {
  getEffectiveCurPool,
  getEffectiveMaxPool,
  isEffectActive,
} from "@/libs/combat/util";
import { isActionRangeLimited, type TerrainHex } from "@/libs/hexgrid";
import { isNegativeUserEffect, isPositiveUserEffect } from "@/validators/combat";

export type AimedAction = { action: CombatAction; long: number; lat: number };

/** Whether any attack the fighter can pay for and has off cooldown reaches an opponent. */
export const canReachOpponent = (
  user: BattleUserState,
  actions: CombatAction[],
  opponents: BattleUserState[],
) =>
  actions.some(
    (action) =>
      (action.id === "basicAttack" || isLookAheadAction(action)) &&
      action.effects.some((effect) => BARRIER_DAMAGE_TAG_TYPES.has(effect.type)) &&
      opponents.some(
        (opponent) =>
          !isActionRangeLimited(action) ||
          combatFootprintDistance(user, opponent) <= action.range,
      ),
  );

/** Whether the fighter has used a jutsu in the current round. */
export const hasUsedJutsuThisRound = (user: BattleUserState, battle: CompleteBattle) =>
  user.jutsus.some(
    ({ jutsuId, lastUsedRound }) =>
      lastUsedRound === battle.round &&
      // A shared cooldown stamps jutsu that were never used
      user.usedActions.some(({ id }) => id === jutsuId),
  );

/**
 * The action that leaves the actor's side best off for the action points it costs, or nothing
 * when no action beats ending the turn. It looks one action ahead: `simulate` plays an action on
 * a copy of the battle, and only the outcome is compared. What the opponents could answer is
 * never considered, because the player could not know it either.
 */
export const findLookAheadAction = (info: {
  battle: CompleteBattle;
  grid: Grid<TerrainHex>;
  user: BattleUserState;
  actions: CombatAction[];
  opponents: BattleUserState[];
  allyIds: ReadonlySet<string>;
  simulate: (choice: AimedAction) => CompleteBattle | undefined;
}): AimedAction | undefined => {
  const { battle, grid, user, actions, opponents, allyIds, simulate } = info;
  const own = { long: user.longitude, lat: user.latitude };
  const origin = grid.getHex({ col: own.long, row: own.lat });
  const wait = actions.find((action) => action.id === "wait");
  // Effects already running resolve with any action, so ending the turn is the baseline.
  const idle = wait && simulate({ action: wait, ...own });
  if (!origin || !idle) return undefined;
  const healthIn = (outcome: CompleteBattle) => {
    const actor = outcome.usersState.find((u) => u.userId === user.userId);
    return actor ? getEffectiveCurPool(actor, "Health") : 0;
  };
  const idleHealth = healthIn(idle);
  const idleScore = scoreBattle(idle, allyIds);

  const targets = opponents
    .flatMap((opponent) => combatFootprintTiles(opponent))
    .map((tile) => ({
      long: tile.col,
      lat: tile.row,
      distance: grid.distance(origin, tile),
    }))
    .sort((a, b) => a.distance - b.distance);
  const candidates = actions
    .filter(isLookAheadAction)
    .flatMap((action) => {
      if (action.target === "SELF" || action.target === "ALLY")
        return [{ action, ...own, rank: 0 }];
      const reach = isActionRangeLimited(action)
        ? action.range + combatFootprintRadius(user)
        : Number.POSITIVE_INFINITY;
      return targets
        .filter((target) => target.distance <= reach)
        .map(({ long, lat }, rank) => ({ action, long, lat, rank }));
    })
    // Every action gets its nearest target before any gets a second one.
    .sort((a, b) => a.rank - b.rank)
    .slice(0, LOOK_AHEAD_MAX_SIMULATIONS);

  type Rated = { choice: AimedAction; value: number; survives: boolean };
  let best: Rated | undefined;
  for (const { action, long, lat } of candidates) {
    const choice = { action, long, lat };
    const outcome = simulate(choice);
    if (!outcome) continue;
    // Dying is only acceptable when running effects kill the actor anyway, and even then
    // any action they survive comes first.
    const survives = healthIn(outcome) > 0;
    if (!survives && (idleHealth > 0 || best?.survives)) continue;
    const gain = scoreBattle(outcome, allyIds) - idleScore;
    // Written so that an outcome without a number never counts as a gain
    if (!(gain >= LOOK_AHEAD_MIN_GAIN)) continue;
    const cost = getActionPointCost(user.userId, battle, action);
    const value = gain / Math.max(1, cost);
    if (!best || survives !== best.survives || value > best.value)
      best = { choice, value, survives };
  }
  return best?.choice;
};

/** Jumps and summons are left to the rules a player wrote, like in their other AI actions. */
const SKIPPED_EFFECT_TYPES: ReadonlySet<string> = new Set([
  "flee",
  "move",
  "summon",
  "onehitkill",
  "stealth",
]);

/** The AI compares jutsu only; basic actions and the rest of the turn follow the rules. */
const isLookAheadAction = (action: CombatAction) =>
  action.type === "jutsu" &&
  action.target !== "EMPTY_GROUND" &&
  // Activations are limited per day, so spending one stays the player's decision.
  action.id !== SAGE_MODE_ACTIVATION_JUTSU_ID &&
  // One try cannot tell what a chance to kill is worth, and stealth blocks attacking.
  !action.effects.some((effect) => SKIPPED_EFFECT_TYPES.has(effect.type));

/** How well one side stands: the share of health on the field plus the effects still running. */
const scoreBattle = (battle: CompleteBattle, allyIds: ReadonlySet<string>) => {
  const fighters = new Map(
    battle.usersState
      .filter((user) => !user.isSummonTemplate && stillInBattle(user))
      .map((user) => {
        const side = allyIds.has(user.userId) ? 1 : -1;
        return [user.userId, { user, weight: user.isSummon ? side / 2 : side }];
      }),
  );
  let score = 0;
  // Everyone still standing counts for one extra, so a defeat outweighs the last bit of health.
  for (const { user, weight } of fighters.values())
    score +=
      weight *
      (1 +
        getEffectiveCurPool(user, "Health") /
          getEffectiveMaxPool(user, battle.usersEffects, "Health"));
  for (const effect of battle.usersEffects) {
    const target = fighters.get(effect.targetId);
    if (!target || !effect.rounds || !isEffectActive(effect)) continue;
    const polarity = isPositiveUserEffect(effect)
      ? 1
      : isNegativeUserEffect(effect)
        ? -1
        : 0;
    // Most effects last two rounds; a longer one is likely to be cleared or outlived.
    const rounds = Math.min(effect.rounds, 2);
    score +=
      target.weight *
      polarity *
      effectStrength(effect, target.user) *
      rounds *
      LOOK_AHEAD_EFFECT_WEIGHT;
  }
  return score;
};

/** Rough strength of a running effect between 0 and 1. */
const effectStrength = (
  effect: CompleteBattle["usersEffects"][number],
  target: BattleUserState,
) => {
  const magnitude = getEffectMagnitude(effect);
  if (effect.type === "shield") return Math.min(1, (4 * magnitude) / target.maxHealth);
  if (effect.type === "stun" || effect.calculation === "percentage")
    return Math.min(1, magnitude / 100);
  // Static and formula powers have no common scale.
  return 0.25;
};
