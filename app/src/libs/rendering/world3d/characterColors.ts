import type { BufferGeometry, MeshStandardMaterial, Texture } from "three";
import {
  Color,
  DataTexture,
  Float32BufferAttribute,
  RGBAFormat,
  SRGBColorSpace,
  UnsignedByteType,
} from "three";
import { characterDyeIntensity } from "@/libs/characterSprites/characterMedia";
import type { CharacterModelDyeMask } from "@/libs/characterSprites/dyeMasks";
import { readCharacterModelDyeMask } from "@/libs/characterSprites/dyeMasks";
import type { CharacterMaterial } from "@/validators/characterSprites";
import { characterMaterials } from "@/validators/characterSprites";

/** Recolour actor-owned flat surfaces once; source geometry and fixed details remain unchanged. */
export const colorCharacterGeometry = (
  geometry: BufferGeometry,
  selection: CharacterModelColors,
) => {
  const color = geometry.getAttribute("color");
  if (!color) return;
  const surface = geometry.getAttribute("_surface"),
    // Garment dye zones must not make their fabric part of natural-body occlusion.
    region =
      geometry.getAttribute("_dye_region") ?? geometry.getAttribute("_body_region"),
    channel = geometry.getAttribute("_dye_channel"),
    shade = geometry.getAttribute("_dye_shade");
  if (
    !surface ||
    !region ||
    !channel ||
    !shade ||
    [surface, region, channel, shade].some(
      (attribute) => attribute.count !== color.count,
    )
  )
    throw new Error("Character model colour labels do not match its vertices");
  const values = new Float32Array(color.count * 3);
  const spectrum = selection.prismaticFur ? new Color() : undefined;
  const position = spectrum ? geometry.getAttribute("position") : undefined;
  for (let vertex = 0; vertex < color.count; vertex++) {
    const target = targetColor(
      selection,
      surface.getX(vertex),
      region.getX(vertex),
      channel.getX(vertex),
    );
    const intensity = shade.getX(vertex);
    if (!Number.isFinite(intensity) || intensity < 0)
      throw new Error("Character model dye intensity is invalid");
    // Use bind coordinates so the colour bands follow the fur through each pose.
    if (
      spectrum &&
      position &&
      surface.getX(vertex) !== 8 &&
      characterMaterials[channel.getX(vertex) - 1] === "fur"
    ) {
      const hue =
        position.getY(vertex) * 2.7 +
        Math.abs(position.getX(vertex)) * 0.8 +
        position.getZ(vertex) * 0.5;
      spectrum
        .setHSL(hue, 0.78, 0.62, SRGBColorSpace)
        .multiplyScalar(intensity)
        .toArray(values, vertex * 3);
      continue;
    }
    values[vertex * 3] = target ? target[0] * intensity : color.getX(vertex);
    values[vertex * 3 + 1] = target ? target[1] * intensity : color.getY(vertex);
    values[vertex * 3 + 2] = target ? target[2] * intensity : color.getZ(vertex);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(values, 3));
};

/** Keep painted textures and alpha while applying their embedded, bounded material-zone masks. */
export const colorCharacterPixels = (
  source: Uint8Array | Uint8ClampedArray,
  metadata: CharacterModelDyeMask,
  selection: CharacterModelColors,
  base: ModelRgb = [1, 1, 1],
) => {
  if (source.length !== metadata.width * metadata.height * 4)
    throw new Error("Character model texture labels are invalid");
  const mask = readCharacterModelDyeMask(metadata);
  const { reference } = metadata;
  // The face atlas starts with unpainted skin. Measure the painted features
  // relative to it per channel so the nose, lips and cheeks retain their hue.
  const skinChannel = Number(mask[0]);
  let skinScale: Color | undefined;
  if (
    metadata.surface === 1 &&
    metadata.original &&
    selection.skin &&
    metadata.identityChannels?.[skinChannel - 1] === "skin"
  ) {
    const { r, g, b } = new Color().setRGB(
      (source[0] ?? 0) / 255,
      (source[1] ?? 0) / 255,
      (source[2] ?? 0) / 255,
      SRGBColorSpace,
    );
    if (Math.min(r, g, b) > 0.01) {
      const intensity = characterDyeIntensity(
        [r, g, b],
        metadata.references?.[skinChannel - 1] ?? reference,
        true,
      );
      skinScale = new Color(
        selection.skin[0] / r,
        selection.skin[1] / g,
        selection.skin[2] / b,
      ).multiplyScalar(intensity);
    }
  }
  const pixels = new Uint8Array(source);
  const cache = new Map<number, number>();
  const color = new Color();
  for (let pixel = 0; pixel < mask.length; pixel++) {
    const at = pixel * 4,
      red = source[at] ?? 0,
      green = source[at + 1] ?? 0,
      blue = source[at + 2] ?? 0,
      channel = mask.charCodeAt(pixel) - 48,
      key = ((red * 256 + green) * 256 + blue) * 16 + channel;
    let shaded = cache.get(key);
    if (shaded === undefined) {
      color.setRGB(red / 255, green / 255, blue / 255, SRGBColorSpace);
      color.r *= base[0];
      color.g *= base[1];
      color.b *= base[2];
      const target = paintedTarget(metadata, selection, channel);
      if (skinScale && channel === skinChannel) {
        color.multiply(skinScale);
      } else if (target) {
        const intensity = characterDyeIntensity(
          [color.r, color.g, color.b],
          metadata.references?.[channel - 1] ?? reference,
          metadata.original,
        );
        color.setRGB(
          target[0] * intensity,
          target[1] * intensity,
          target[2] * intensity,
        );
      }
      shaded = color.getHex(SRGBColorSpace);
      cache.set(key, shaded);
    }
    pixels[at] = (shaded >> 16) & 255;
    pixels[at + 1] = (shaded >> 8) & 255;
    pixels[at + 2] = shaded & 255;
  }
  if (
    skinScale &&
    metadata.identityChannels?.includes("eyes") &&
    metadata.height >= 256
  )
    reinforceFaceInk(pixels, metadata.width, metadata.height);
  if (selection.scar && metadata.surface === 1)
    paintCheekScar(pixels, metadata.width, metadata.height);
  return pixels;
};

// The lip line is only one or two texels high. Extend its coverage into
// adjacent rows before mip generation so it survives at portrait scale.
const reinforceFaceInk = (pixels: Uint8Array, width: number, height: number) => {
  const stride = width * 4;
  for (let x = Math.floor(width * 0.45); x < width * 0.55; x++) {
    for (let c = 0; c < 3; c++) {
      let i = (Math.floor(height * 0.79) * width + x) * 4 + c;
      let above = pixels[i - stride] ?? 0;
      const end = Math.ceil(height * 0.84) * stride;
      for (; i < end; i += stride) {
        const current = pixels[i] ?? 0;
        const ink = Math.min(above, current, pixels[i + stride] ?? current);
        pixels[i] = Math.round(current - (current - ink) * 0.75);
        above = current;
      }
    }
  }
};

// The eye atlas is shared across face shapes and detail levels. A tapered
// seam follows the outer cheek beyond the blinking lid. Preserve skin tone,
// the surrounding pigment, and coverage when generating the mip chain.
const paintCheekScar = (pixels: Uint8Array, width: number, height: number) => {
  for (let y = Math.floor(height * 0.51); y < height * 0.77; y++) {
    const t = ((y + 0.5) / height - 0.51) / 0.26;
    if (t <= 0 || t >= 1) continue;
    const center = width * (0.66 - 0.077 * t + 0.009 * Math.sin(t * Math.PI));
    const radius = width * 0.006 * Math.sin(t * Math.PI);
    for (
      let x = Math.max(0, Math.floor(center - radius - 1));
      x < Math.min(width, center + radius + 1);
      x++
    ) {
      const offset = x + 0.5 - center;
      const weight = Math.min(1, Math.max(0, radius + 0.5 - Math.abs(offset)));
      const index = (y * width + x) * 4;
      const rim = offset > radius * 0.42;
      for (let channel = 0; channel < 3; channel++) {
        const color = pixels[index + channel] ?? 0;
        const shade = rim
          ? Math.min(255, color * 1.08 + 15)
          : color * (channel === 0 ? 0.76 : 0.49);
        pixels[index + channel] = Math.round(color + (shade - color) * weight);
      }
    }
  }
};

const paintedMaterials = new WeakMap<
  MeshStandardMaterial,
  Map<string, { material: MeshStandardMaterial; users: number }>
>();

/** Share identical painted dyes while actors hold them; source bitmaps and other maps stay leased. */
export const createCharacterColorMaterial = (
  source: MeshStandardMaterial,
  selection: CharacterModelColors,
) => {
  const metadata = source.userData.characterDyes as CharacterModelDyeMask | undefined;
  const original = source.map;
  if (!metadata || !original) return { material: source, dispose: () => undefined };
  const targets = Array.from({ length: characterMaterials.length + 1 }, (_, channel) =>
    paintedTarget(metadata, selection, channel),
  );
  if (targets.every((target) => !target))
    return { material: source, dispose: () => undefined };
  const key = JSON.stringify([targets, !!selection.scar]);
  const variants = paintedMaterials.get(source) ?? new Map();
  const held = variants.get(key);
  if (held) return leasePaintedMaterial(variants, key, held);
  const image = original.image as {
    width: number;
    height: number;
    data?: Uint8Array | Uint8ClampedArray;
  };
  if (image.width !== metadata.width || image.height !== metadata.height)
    throw new Error("Character model texture dimensions do not match its dye mask");
  let data: Uint8Array | Uint8ClampedArray;
  if (image.data instanceof Uint8Array || image.data instanceof Uint8ClampedArray)
    data = image.data;
  else {
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) throw new Error("Character model texture cannot be recoloured");
    context.drawImage(original.image as ImageBitmap, 0, 0);
    data = context.getImageData(0, 0, image.width, image.height).data;
  }
  const pixels = colorCharacterPixels(data, metadata, selection, [
    source.color.r,
    source.color.g,
    source.color.b,
  ]);
  const texture = new DataTexture(
    pixels,
    image.width,
    image.height,
    RGBAFormat,
    UnsignedByteType,
  );
  copyTextureSampling(original, texture);
  texture.needsUpdate = true;
  const material = source.clone();
  material.color.setRGB(1, 1, 1);
  material.map = texture;
  paintedMaterials.set(source, variants);
  const entry = { material, users: 0 };
  variants.set(key, entry);
  return leasePaintedMaterial(variants, key, entry);
};

/** The last visible owner releases a palette without retaining an idle GPU texture cache. */
const leasePaintedMaterial = (
  variants: Map<string, { material: MeshStandardMaterial; users: number }>,
  key: string,
  entry: { material: MeshStandardMaterial; users: number },
) => {
  entry.users++;
  let disposed = false;
  return {
    material: entry.material,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (--entry.users) return;
      variants.delete(key);
      entry.material.map?.dispose();
      entry.material.dispose();
    },
  };
};

const paintedTarget = (
  metadata: CharacterModelDyeMask,
  selection: CharacterModelColors,
  channel: number,
) => {
  if ((metadata.fixedZero && !channel) || metadata.surface === 8) return undefined;
  if (metadata.identityChannels && channel) {
    const identity = metadata.identityChannels[channel - 1];
    return identity ? selection[identity] : undefined;
  }
  return targetColor(selection, metadata.surface, metadata.region, channel);
};

const targetColor = (
  selection: CharacterModelColors,
  surface: number,
  region: number,
  channel: number,
) => {
  if (surface === 8) return undefined;
  const material = characterMaterials[channel - 1];
  if (material) {
    if (material === "cloth" && selection.regions?.[region])
      return selection.regions[region];
    const override = selection.materials?.[material];
    return override === null ? undefined : (override ?? selection.base);
  }
  if (surface === 1) return selection.skin;
  if (surface === 2) return selection.hair;
  if (surface === 3) return selection.eyes;
  return selection.base;
};

const copyTextureSampling = (source: Texture, target: Texture) => {
  target.colorSpace = source.colorSpace;
  target.channel = source.channel;
  target.wrapS = source.wrapS;
  target.wrapT = source.wrapT;
  target.magFilter = source.magFilter;
  target.minFilter = source.minFilter;
  target.generateMipmaps = source.generateMipmaps;
  target.anisotropy = source.anisotropy;
  target.premultiplyAlpha = source.premultiplyAlpha;
  target.flipY = source.flipY;
  target.offset.copy(source.offset);
  target.repeat.copy(source.repeat);
  target.center.copy(source.center);
  target.rotation = source.rotation;
  target.matrixAutoUpdate = source.matrixAutoUpdate;
  target.matrix.copy(source.matrix);
};

type ModelRgb = readonly [number, number, number];
export type CharacterModelColors = {
  skin?: ModelRgb;
  hair?: ModelRgb;
  eyes?: ModelRgb;
  base?: ModelRgb;
  scar?: boolean;
  tattoo?: boolean;
  prismaticFur?: boolean;
  /** Missing channels inherit the base dye. Null keeps the authored color. */
  materials?: Partial<Record<CharacterMaterial, ModelRgb | null>>;
  regions?: Partial<Record<number, ModelRgb>>;
};
