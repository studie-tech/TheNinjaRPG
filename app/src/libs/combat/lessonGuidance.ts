import { ID_ACADEMY_CINDER_FIELD } from "@/drizzle/constants";
import type { ReturnedBattle, UserEffect } from "./types";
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
