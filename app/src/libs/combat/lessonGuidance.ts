import { ID_ACADEMY_CINDER_FIELD } from "@/drizzle/constants";
import { getRemainingCooldown } from "./actions";
import { type CombatLesson, curriculum } from "./curriculum";
import type { CombatAction, ReturnedBattle, UserEffect } from "./types";
import { hasEffectActivated, isEffectActive } from "./util";

const effectNames: Partial<Record<UserEffect["type"], string>> = {
  decreasedamagetaken: "Guard",
  increasedamagetaken: "Exposed",
  decreasedamagegiven: "Weakened",
  increasedamagegiven: "Attack boost",
  heal: "Regeneration",
  stun: "Stun",
  stunprevent: "Stun Prevent",
  healprevent: "Heal Prevent",
  immunity: "Immunity",
  lifesteal: "Lifesteal",
  consume: "Consume",
  siphon: "Siphon",
  absorb: "Absorb",
  reflect: "Reflect",
  shield: "Shield",
  drain: "Pool Drain",
  wound: "Wound",
  damage: "Ongoing damage",
  recoil: "Recoil",
  afterburn: "Afterburn",
};

const duration = (name: string, rounds?: number) =>
  rounds ? `${name} · ${rounds} ${rounds === 1 ? "round" : "rounds"}` : name;

/** Use Feast to survive Lemu's replies while an early Ember Fang cools down. */
export function feastRecoveryAttack(
  ember: CombatAction,
  actions: CombatAction[],
  round: number,
  actionPoints: number,
  distance: number,
) {
  if (!getRemainingCooldown(ember, round)) return;
  return actions.find(
    (a) =>
      a.id === "basicAttack" &&
      a.lastUsedRound !== round &&
      a.actionCostPerc <= actionPoints &&
      a.range >= distance,
  );
}

/** Only recommend leaving when a required move can no longer land in time. */
export function lessonRetryReason(
  lesson: CombatLesson,
  step: number,
  round: number,
  actions: CombatAction[],
  actionPoints: number,
) {
  const plan = curriculum[lesson];
  // Lemu clears the stance on her third turn in the overlap drill.
  const lastStrikeRound = lesson === "Layering" ? 3 : plan.rounds;
  if (plan.stanceFinish && round >= lastStrikeRound && step < plan.steps.length - 1)
    return "You’ve missed the chance to land a boosted hit. Leave the lesson and try again.";

  // Work back from the finish. Each handoff reserves a later turn, even if the
  // player ends this turn by spending the last AP instead of pressing End Turn.
  let deadline = lastStrikeRound;
  let cost = 0;
  for (let i = plan.steps.length - 1; i >= step; i--) {
    const move = plan.steps[i]?.[0];
    if (move === "wait") {
      deadline--;
      continue;
    }
    const action = actions.find((a) => a.id === move);
    // A one-use item spent out of sequence disappears from the loadout.
    if (!action)
      return "A required move is unavailable. Choose Leave lesson to try again.";
    if (round <= deadline && round + getRemainingCooldown(action, round) > deadline)
      return `${action.name} won’t be ready in time. Choose Leave lesson to try again.`;
    if (round === deadline) cost += action.actionCostPerc;
  }
  if (round > deadline || cost > actionPoints)
    return "There’s no time left for the remaining steps. Choose Leave lesson to try again.";
}

/** Describe visible effects on their actual owner, even after a missed cast or a reload. */
export function lessonConditions(
  battle: ReturnedBattle,
  playerId: string,
  foeId: string,
) {
  const conditions = (id: string) =>
    battle.usersEffects.flatMap((effect) => {
      const name = effectNames[effect.type];
      if (
        !name ||
        effect.targetId !== id ||
        effect.fromGround ||
        !isEffectActive(effect)
      )
        return [];
      return [
        hasEffectActivated(effect)
          ? duration(name, effect.rounds)
          : `${name} next round`,
      ];
    });
  const tile = battle.groundEffects.flatMap((effect) => {
    if (!isEffectActive(effect) || effect.projectileOnly || effect.power === 0)
      return [];
    if (effect.type === "barrier") return ["Barrier"];
    if (effect.type !== "damage" || effect.staticAssetPath !== ID_ACADEMY_CINDER_FIELD)
      return [];
    return [duration("Cinder Field", effect.rounds)];
  });
  return { tile, player: conditions(playerId), foe: conditions(foeId) };
}
