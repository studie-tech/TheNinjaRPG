import { ID_ACADEMY_CINDER_FIELD } from "@/drizzle/constants";
import { getRemainingCooldown } from "./actions";
import { type CombatLesson, curriculum } from "./curriculum";
import type { CombatAction, ReturnedBattle, UserEffect } from "./types";
import { hasEffectActivated, isEffectActive, remainingEffectRounds } from "./util";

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

/** Explain when a required move will miss its window or the next reply risks a knockout. */
export function lessonRetryReason(
  lesson: CombatLesson,
  step: number,
  round: number,
  actions: CombatAction[],
  actionPoints: number,
  distance = 0,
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
  let approach = 0;
  for (let i = plan.steps.length - 1; i >= step; i--) {
    const move = plan.steps[i]?.[0];
    if (move === "wait") {
      deadline--;
      continue;
    }
    const action = actions.find((a) => a.id === move);
    // A one-use item spent out of sequence disappears from the loadout.
    if (!action)
      return move === "tonic"
        ? "You used your only tonic too soon. Choose Leave lesson to restore it and try again."
        : "A required move is unavailable. Choose Leave lesson to try again.";
    const cooldown = getRemainingCooldown(action, round);
    if (lesson === "Sequence" && move === "flash" && action.lastUsedRound === round)
      return "You powered up too soon. Choose Leave lesson and try breaking Guard before you boost.";
    if (lesson === "Patience" && move === "basicAttack" && cooldown)
      return "Reflect hurt you. Lemu can knock you out before your next strike. Choose Leave lesson and try Clear first.";
    if (round <= deadline && round + cooldown > deadline)
      return `${action.name} won’t be ready in time. Choose Leave lesson to try again.`;
    if (round !== deadline) continue;
    cost += action.actionCostPerc;
    // Several attacks can share the same approach. A required move already pays for it.
    if (action.target === "OTHER_USER")
      approach = Math.max(approach, distance - action.range);
    if (move === "move" || move === "replacementTechnique") approach = 0;
  }
  if (approach > 0 && !actions.some((a) => a.id === "replacementTechnique")) {
    const walk = actions.find((a) => a.id === "move");
    if (walk) cost += Math.ceil(approach / walk.range) * walk.actionCostPerc;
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
          ? duration(name, remainingEffectRounds(effect))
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
