import type { SpriteAppearance } from "@/validators/characterSprites";

/** A clone can copy its caster's appearance. An original summon wears only its own costume. */
export const capturedActorAppearance = (actor: {
  spriteAppearance?: SpriteAppearance;
  isAi?: boolean;
  isOriginal?: boolean;
  isSummon?: boolean;
}) => {
  const appearance = actor.spriteAppearance;
  if (actor.isAi && actor.isOriginal && actor.isSummon && !appearance?.npcOutfit)
    return undefined;
  return appearance;
};
