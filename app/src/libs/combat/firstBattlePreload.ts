import {
  BLACKSTEEL_DOUBLE_AI_ID,
  IMG_AVATAR_DEFAULT,
  IMG_BASIC_ATTACK,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_WAIT,
} from "@/drizzle/constants";
import {
  type CharacterCatalog,
  spriteLayerSheets,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import { animationTextureUrl } from "@/libs/rendering/animationTextures";
import { sceneTextureUrl } from "@/libs/rendering/assets";
import {
  type CharacterAnimations,
  resolveSpriteAnimation,
} from "@/libs/spriteAnimations";
import { isTutorialArrivalStep } from "@/libs/tutorial";
import { bunnyImageUrl, textureImageUrl } from "@/utils/image";
import type { SpriteAppearance } from "@/validators/characterSprites";

/** Width the action bar (`ActionSelector`) requests its action images at. */
const ACTION_IMAGE_WIDTH = 125;
/** Rendition of an NPC portrait on the battlefield (`combatActorParts`). */
const COMBAT_PORTRAIT_WIDTH = 256;
/** Cell size of an NPC's animation sheet on the battlefield (`createCharacterAnimation`). */
const COMBAT_ANIMATION_CELL = 128;

/** The actions the first battle offers before the player has learned a jutsu. */
const OPENING_ACTION_IMAGES = [
  IMG_BASIC_ATTACK,
  IMG_BASIC_MEDITATE,
  IMG_BASIC_MOVE,
  IMG_BASIC_WAIT,
];

/**
 * Whether to download the tutorial's first battle ahead of it: during the opening lessons on
 * Horizon's map, while the player is awake and not yet fighting. Every other player loads a
 * battle when it starts.
 */
export const shouldPreloadFirstBattle = (input: {
  step: { id?: string } | null | undefined;
  status: string | undefined;
  battleId: string | null | undefined;
}) => isTutorialArrivalStep(input.step) && input.status === "AWAKE" && !input.battleId;

/**
 * The player's layered sheets for the pose a battle opens in, as the battlefield requests
 * them: every sheet whose layout draws that pose, and every sheet of an outfit part that never
 * draws it. The pose is idle when every part draws it, otherwise standing.
 */
export const openingPoseSheetUrls = (
  catalog: CharacterCatalog,
  appearance: SpriteAppearance,
) => {
  const parts = visibleSpriteLayers(catalog, appearance).map((layer) => {
    const sheets = spriteLayerSheets(catalog, appearance, layer, "all").flatMap(
      (sheet) => (sheet.offhand ? [sheet, sheet.offhand] : [sheet]),
    );
    const clips = (sheet: (typeof sheets)[number]) =>
      Object.keys(catalog.layouts[sheet.layout]?.clips ?? {});
    // Parts author their poses together; a pose missing from every sheet of a part is drawn neutral.
    const authored = new Map<string | undefined, Set<string>>();
    for (const sheet of sheets)
      authored.set(
        sheet.component,
        new Set([...(authored.get(sheet.component) ?? []), ...clips(sheet)]),
      );
    return { sheets, clips, authored };
  });
  const pose = parts.every(({ authored }) =>
    [...authored.values()].every((clips) => clips.has("idle")),
  )
    ? "idle"
    : "stand";
  const urls = parts.flatMap(({ sheets, clips, authored }) =>
    sheets
      .filter(
        (sheet) =>
          !authored.get(sheet.component)?.has(pose) || clips(sheet).includes(pose),
      )
      .flatMap((sheet) => [sheet.image, ...(sheet.depth ? [sheet.depth] : [])]),
  );
  return [...new Set(urls.map((url) => textureImageUrl(url, 0)))];
};

/**
 * The smoke double's portrait and idle sheet as the battlefield requests them, then the
 * images of the opening actions below the field.
 */
export const firstBattleArtUrls = (
  cast:
    | Record<string, { avatar: string | null; sheets?: CharacterAnimations }>
    | undefined,
) => {
  const double = cast?.[BLACKSTEEL_DOUBLE_AI_ID];
  const idle = resolveSpriteAnimation(double?.sheets, "idle");
  return {
    textures: double
      ? [
          sceneTextureUrl(double.avatar || IMG_AVATAR_DEFAULT, COMBAT_PORTRAIT_WIDTH),
          ...(idle ? [animationTextureUrl(idle, COMBAT_ANIMATION_CELL)] : []),
        ]
      : [],
    images: OPENING_ACTION_IMAGES.map((image) =>
      bunnyImageUrl(image, ACTION_IMAGE_WIDTH),
    ),
  };
};
