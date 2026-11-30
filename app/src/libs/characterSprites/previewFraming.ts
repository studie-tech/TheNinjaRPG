import {
  type CharacterCatalog,
  characterFrame,
  characterFrameDuration,
  characterOppositeFacing,
  spriteLayerSheets,
  visibleSpriteLayers,
} from "@/libs/characterSprites/catalog";
import { characterFrameOffset } from "@/libs/rendering/characterFrame";
import type {
  CharacterAnimationName,
  CharacterDirection,
  SpriteAppearance,
} from "@/validators/characterSprites";

export const CHARACTER_PREVIEW_WIDTH = 256;
export const CHARACTER_PREVIEW_HEIGHT = 320;

/** Fit the complete pose envelope so turning or playing a clip never changes the zoom. */
export const characterPreviewFraming = (
  catalog: CharacterCatalog,
  appearance: SpriteAppearance,
  animation: CharacterAnimationName,
  focus: "body" | "head" = "body",
) => {
  const boxes: { left: number; top: number; right: number; bottom: number }[] = [];
  const visible = visibleSpriteLayers(catalog, appearance);
  const heads = visible.filter(
    (layer) => catalog.designs[layer.profile]?.category === "head",
  );
  const headFocus = focus === "head" && heads.length > 0;
  const rangedOwner = visible.find((layer) =>
    catalog.designs[layer.profile]?.twoHandedAnimations?.includes(animation),
  );
  for (const layer of headFocus ? heads : visible) {
    const selected = spriteLayerSheets(
      catalog,
      appearance,
      layer,
      ["stand", "idle", "walk"].includes(animation) ? "travel" : "all",
    );
    const handed = selected.length > 0 && selected.every((sheet) => !!sheet.offhand);
    // Two-handed firing poses free secondary equipment and use their authored primary grip.
    if (
      rangedOwner &&
      layer !== rangedOwner &&
      handed &&
      catalog.designs[layer.profile]?.category !== "accessory"
    )
      continue;
    const offhand = !!layer.mirror && handed && layer !== rangedOwner;
    const sheets = offhand
      ? selected.map((sheet) => ({
          ...sheet.offhand!,
          ...(sheet.component ? { component: sheet.component } : {}),
          ...(sheet.dyeRegions ? { dyeRegions: sheet.dyeRegions } : {}),
        }))
      : selected;
    for (const sheet of sheets) {
      // Split attack sheets must not contribute their neutral fallback to another clip.
      if (
        !catalog.layouts[sheet.layout]?.clips[animation] &&
        sheets.some(
          (other) =>
            other.component === sheet.component &&
            catalog.layouts[other.layout]?.clips[animation],
        )
      )
        continue;
      for (const direction of [0, 1, 2, 3, 4, 5] as const) {
        const facing: CharacterDirection =
          layer.mirror && !offhand && layer !== rangedOwner
            ? characterOppositeFacing(direction)
            : direction;
        const layout = catalog.layouts[sheet.layout]!;
        const count = layout.cells
          ? Math.max(1, ...(layout.clips[animation] ?? []).map((row) => row.length))
          : 1;
        for (let step = 0; step < count; step++) {
          const frame = characterFrame(
            catalog,
            sheet,
            animation,
            facing,
            (step + 0.5) * characterFrameDuration(animation, layout),
          );
          if (!frame) continue;
          const mirrored =
            (!!layer.mirror && !offhand && layer !== rangedOwner) !== !!frame.mirror;
          const ppu = catalog.layouts[sheet.layout]?.pixelsPerUnit ?? 64;
          const origin = characterFrameOffset(frame, ppu, mirrored);
          const trim = frame.trim ?? {
            x: 0,
            y: 0,
            width: frame.size,
            height: frame.size,
          };
          const left = (trim.x - frame.size / 2) / ppu;
          const right = left + trim.width / ppu;
          const top = origin.y + (trim.y - frame.size / 2) / ppu;
          boxes.push({
            left: origin.x + (mirrored ? -right : left),
            right: origin.x + (mirrored ? -left : right),
            top,
            bottom: top + trim.height / ppu,
          });
        }
      }
    }
  }
  const left =
    Math.min(headFocus ? Infinity : 0, ...boxes.map((box) => box.left)) -
    (headFocus ? 0.06 : 0);
  const right =
    Math.max(headFocus ? -Infinity : 0, ...boxes.map((box) => box.right)) +
    (headFocus ? 0.06 : 0);
  const top =
    Math.min(headFocus ? Infinity : 0, ...boxes.map((box) => box.top)) -
    (headFocus ? 0.12 : 0);
  const bottom =
    Math.max(headFocus ? -Infinity : 0, ...boxes.map((box) => box.bottom)) +
    (headFocus ? 0.04 : 0);
  // A small accessory shown alone retains a sensible inspection scale.
  const scale = Math.min(
    headFocus ? 1000 : 320,
    (CHARACTER_PREVIEW_WIDTH - 32) / Math.max(right - left, 0.01),
    (CHARACTER_PREVIEW_HEIGHT - 40) / Math.max(bottom - top, 0.01),
  );
  return {
    x: CHARACTER_PREVIEW_WIDTH / 2 - ((left + right) / 2) * scale,
    y: CHARACTER_PREVIEW_HEIGHT / 2 - ((top + bottom) / 2) * scale,
    scale,
  };
};
