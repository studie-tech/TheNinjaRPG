import {
  IMG_AVATAR_DEFAULT,
  IMG_BASIC_ATTACK,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_WAIT,
} from "@/drizzle/constants";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { worldPortraitUrl } from "@/libs/rendering/world3d/actorPortraits";
import { isTutorialArrivalStep } from "@/libs/tutorial";
import { bunnyImageUrl } from "@/utils/image";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Width the action bar (`ActionSelector`) requests its action images at. */
const ACTION_IMAGE_WIDTH = 125;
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
  const portrait =
    opponent && !appearance
      ? worldPortraitUrl(opponent.avatar || IMG_AVATAR_DEFAULT)
      : undefined;
  return {
    appearance,
    textures: portrait ? [portrait] : [],
    images: OPENING_ACTION_IMAGES.map((image) =>
      bunnyImageUrl(image, ACTION_IMAGE_WIDTH),
    ),
  };
};
