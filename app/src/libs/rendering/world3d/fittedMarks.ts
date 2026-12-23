import { Color } from "three";
import { hairShades } from "@/libs/rendering/world3d/fittedHair";
import references from "@/libs/rendering/world3d/fittedMarks.json";
import { acquireModelTexture } from "@/libs/rendering/world3d/modelTextures";
import type { CharacterBody, SpriteAppearance } from "@/validators/characterSprites";

type PaintedBeard = Exclude<
  keyof typeof references.male,
  "tattoo" | "scar" | "face-mask" | "mail-lining"
>;
const isPaintedBeard = (key: string): key is PaintedBeard =>
  key !== "mail-lining" &&
  key !== "face-mask" &&
  key !== "tattoo" &&
  key !== "scar" &&
  Object.hasOwn(references.male, key);

export type FittedMark =
  | { profile: "tattoo" | "scar" | "face-mask" }
  | { profile: PaintedBeard | "mail-lining"; color: string };

/** Resolve skin markings independently of clothing and accessory layers. */
export const wornFittedMarks = (appearance: SpriteAppearance) => {
  const marks: FittedMark[] = [];
  const body = appearance.layers.find((layer) => layer.slot === "body");
  if (
    body?.profile === "body" &&
    // The undead skin covers the entire body. Its head uses a natural catalogue swatch.
    body.color !== "green" &&
    body.color !== "light" &&
    appearance.layers.some((layer) => layer.slot === "head" && layer.color === "light")
  )
    marks.push({ profile: "face-mask" });
  const beard = appearance.layers.find((layer) => isPaintedBeard(layer.profile));
  if (beard && isPaintedBeard(beard.profile) && hairShades(beard.color))
    marks.push({ profile: beard.profile, color: beard.color });
  for (const profile of ["scar", "tattoo"] as const)
    if (appearance.layers.some((layer) => layer.profile === profile))
      marks.push({ profile });
  const has = (id: string) => appearance.layers.some((layer) => layer.profile === id);
  if (
    (has("segmented-field-vest") &&
      (has("long-field-scarf") || (has("dusk-visor") && has("field-armguards")))) ||
    (has("close-segmented-armour") &&
      ((has("frayed-shoulder-mantle") && has("plain-travel-cloak")) ||
        (has("headwear-85d99e4047") && has("lacquer-pauldrons") && has("sword"))))
  )
    marks.push({ profile: "mail-lining", color: "black" });
  return marks;
};

const pigment = (key: string) => {
  const palette = hairShades(key);
  if (!palette) throw new Error("Missing marking colour");
  const rgb = palette.map((stop) => new Color(...stop).convertLinearToSRGB());
  return (["r", "g", "b"] as const).map((channel) =>
    rgb.map((color) => color[channel] * 255),
  );
};

/** Lease the marking resource for the selected body surface. */
export const acquireFittedMark = (body: CharacterBody, mark: FittedMark) => {
  const ref = references[body][mark.profile];
  const color = "color" in mark ? mark.color : undefined;
  const palette = color ? pigment(color) : undefined;
  const texture = acquireModelTexture(ref);
  return {
    release: texture.release,
    resource: texture.resource.then(({ image }) => ({
      ref,
      pixels: readStrip(image),
      palette,
      color,
    })),
  };
};

export type FittedPatch = Awaited<ReturnType<typeof acquireFittedMark>["resource"]>;

const strips = new WeakMap<HTMLImageElement | ImageBitmap, ImageData>();
const readStrip = (image: HTMLImageElement | ImageBitmap) => {
  const existing = strips.get(image);
  if (existing) return existing;
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to read character markings");
  context.drawImage(image, 0, 0);
  const pixels = context.getImageData(0, 0, image.width, image.height);
  strips.set(image, pixels);
  canvas.width = canvas.height = 0;
  return pixels;
};
