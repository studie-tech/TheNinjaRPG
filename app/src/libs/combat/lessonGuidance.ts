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

/** Only recommend leaving when a required move can no longer land in time. */
export function lessonRetryReason(
  lesson: CombatLesson,
  step: number,
  round: number,
  actions: CombatAction[],
) {
  const plan = curriculum[lesson];
  // Lemu clears the stance on her third turn in the overlap drill.
  const lastStrikeRound = lesson === "Layering" ? 3 : plan.rounds;
  if (plan.stanceFinish && round >= lastStrikeRound && step < plan.steps.length - 1)
    return "You’ve missed the chance to land a boosted hit. Leave the lesson and try again.";

  // A move spent out of order can block a later step even before the coach asks for it.
  const blocked = actions.find(
    (action) =>
      round + getRemainingCooldown(action, round) > plan.rounds &&
      plan.steps.some(([move], index) => index >= step && move === action.id),
  );
  if (blocked)
    return `${blocked.name} won’t be ready again before the lesson ends. Leave the lesson and try again.`;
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
