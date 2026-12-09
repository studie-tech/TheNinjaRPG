import {
  IMG_AVATAR_DEFAULT,
  IMG_BASIC_ATTACK,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_WAIT,
} from "@/drizzle/constants";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { isTutorialArrivalStep } from "@/libs/tutorial";
import { bunnyImageUrl, textureImageUrl } from "@/utils/image";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Width the action bar (`ActionSelector`) requests its action images at. */
const ACTION_IMAGE_WIDTH = 125;
/** Rendition of an NPC portrait on the battlefield (`combatActorParts`). */
const COMBAT_PORTRAIT_WIDTH = 256;

/** The basic actions shared by combat action bars. */
const OPENING_ACTION_IMAGES = [
  IMG_BASIC_ATTACK,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_WAIT,
];

/**
 * Whether to download the tutorial's first battle ahead of it: during the opening lessons on
 * Horizon's map, while the player is awake and not yet fighting. Other combat entry points
 * request the same shared warmup independently.
 */
export const shouldPreloadFirstBattle = (input: {
  step: { id?: string } | null | undefined;
  status: string | undefined;
  battleId: string | null | undefined;
}) => isTutorialArrivalStep(input.step) && input.status === "AWAKE" && !input.battleId;

/** A known NPC warms its exact native outfit, or its portrait when no modular model is available. */
export const combatArtUrls = (opponent?: {
  avatar: string | null;
  spriteAppearance?: SpriteAppearance;
}) => {
  const appearance = opponent
    ? resolveWorldActorAppearance({ ...opponent, isAi: true })
    : undefined;
  return {
    appearance,
    textures:
      opponent && !appearance
        ? [
            textureImageUrl(
              opponent.avatar || IMG_AVATAR_DEFAULT,
              COMBAT_PORTRAIT_WIDTH,
            ),
          ]
        : [],
    images: OPENING_ACTION_IMAGES.map((image) =>
      bunnyImageUrl(image, ACTION_IMAGE_WIDTH),
    ),
  };
};
