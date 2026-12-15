import { BLACKSTEEL_DOUBLE_AI_ID } from "@/drizzle/constants";
import { getDefaultBasicActions } from "@/libs/combat/actions";
import type { DmgConfig } from "@/libs/combat/constants";
import { computeDamagePacket } from "@/libs/combat/damagePipeline";
import { calcDmgModifier, damageCalc, realizeTag } from "@/libs/combat/tags";
import type {
  BattleUserState,
  PreBattleGearModifiers,
  UserEffect,
} from "@/libs/combat/types";

/**
 * Basic strikes a student's first turn holds: the turn's 100 AP less the one step the
 * opening placement asks for (10 AP), at 20 AP a strike.
 */
export const FIRST_FIGHT_STRIKES = 4;

/** Battle round the player's first turn is played in. */
const OPENING_ROUND = 1;

/**
 * Lowers the smoke double's health, in a tutorial-guided first fight, to what the
 * player's basic strikes of one turn take from it, so a student who spends that turn
 * striking wins before the double acts. The fourth strike finishes it with half a strike
 * to spare. The damage is worked out at initiation from the battle's own damage
 * configuration, the player's stats and the effects both carry into the fight, so
 * balance changes and stat differences cannot push the win into a second turn. The
 * double's authored health stays the ceiling. Mutates the given states.
 */
export const fitFirstFightHealth = (info: {
  usersState: BattleUserState[];
  usersEffects: UserEffect[];
  playerIds: readonly string[];
  preBattleGearModifiers: Record<string, PreBattleGearModifiers>;
  config: DmgConfig;
}) => {
  const player = info.usersState.find((u) => info.playerIds.includes(u.userId));
  if (!player) return;
  for (const double of info.usersState.filter(
    (u) => u.isAi && u.controllerId === BLACKSTEEL_DOUBLE_AI_ID,
  )) {
    const strike = getBasicStrikeDamage({ ...info, player, target: double });
    if (!(strike > 0)) continue;
    const health = Math.min(
      double.maxHealth,
      Math.max(1, Math.floor(strike * (FIRST_FIGHT_STRIKES - 0.5))),
    );
    double.maxHealth = health;
    double.curHealth = Math.min(double.curHealth, health);
  }
};

/** Damage one of the player's basic attacks deals the target in the opening round. */
export const getBasicStrikeDamage = (info: {
  player: BattleUserState;
  target: BattleUserState;
  usersEffects: UserEffect[];
  preBattleGearModifiers: Record<string, PreBattleGearModifiers>;
  config: DmgConfig;
}) => {
  const { player, target, usersEffects } = info;
  const strike = getDefaultBasicActions(player).basicAttack;
  return strike.effects
    .filter((tag) => tag.type === "damage")
    .reduce((total, tag) => {
      const effect = realizeTag({
        tag: structuredClone(tag) as UserEffect,
        user: player,
        actionId: strike.id,
        level: strike.level,
        round: OPENING_ROUND,
      }) as UserEffect & { type: "damage" };
      effect.targetId = target.userId;
      effect.fromType = strike.type;
      const rawDamage =
        damageCalc(effect, player, target, info.config) *
        calcDmgModifier(effect, target, usersEffects);
      const { damage } = computeDamagePacket({
        rawDamage,
        damageEffect: effect,
        usersEffects,
        attackerId: player.userId,
        defenderId: target.userId,
        preBattleGearModifiers: info.preBattleGearModifiers,
        battleRound: OPENING_ROUND,
      });
      return total + damage;
    }, 0);
};
