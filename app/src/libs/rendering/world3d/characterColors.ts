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
import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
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
    region = geometry.getAttribute("_body_region"),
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
    values[vertex * 3] = target ? target[0] * intensity : color.getX(vertex);
    values[vertex * 3 + 1] = target ? target[1] * intensity : color.getY(vertex);
    values[vertex * 3 + 2] = target ? target[2] * intensity : color.getZ(vertex);
  }
  geometry.setAttribute("color", new Float32BufferAttribute(values, 3));
};

/** Keep painted textures and alpha while applying their embedded, bounded material-zone masks. */
export const colorCharacterPixels = (
  source: Uint8Array | Uint8ClampedArray,
  metadata: ModelDyeMask,
  selection: CharacterModelColors,
  base: ModelRgb = [1, 1, 1],
) => {
  const { width, height, surface, region, reference, channels } = metadata;
  if (
    metadata.version !== 1 ||
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1 ||
    width * height > 2048 * 2048 ||
    source.length !== width * height * 4 ||
    !Number.isInteger(surface) ||
    surface < 1 ||
    surface > 8 ||
    !Number.isInteger(region) ||
    region < 0 ||
    region > 7 ||
    !Number.isFinite(reference) ||
    !Array.isArray(channels) ||
    channels.length > 256
  )
    throw new Error("Character model texture labels are invalid");
  let length = 0;
  const masks = channels.map((encoded) => {
    const mask = characterDyeMask(encoded);
    length += mask.length;
    if (length > width * height)
      throw new Error("Character model dye mask is too long");
    return mask;
  });
  if (length !== width * height)
    throw new Error("Character model dye mask does not match its texture");
  const mask = masks.join("");
  const pixels = new Uint8Array(source);
  const cache = new Map<number, number>();
  const color = new Color();
  for (let pixel = 0; pixel < length; pixel++) {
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
      const target = targetColor(selection, surface, region, channel);
      if (target) {
        const intensity = characterDyeIntensity(
          [color.r, color.g, color.b],
          reference,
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
  return pixels;
};

/** Own only the derived material/texture; the original bitmap and remaining maps stay leased. */
export const createCharacterColorMaterial = (
  source: MeshStandardMaterial,
  selection: CharacterModelColors,
) => {
  const metadata = source.userData.characterDyes as ModelDyeMask | undefined;
  const original = source.map;
  if (!metadata || !original) return { material: source, dispose: () => undefined };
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
  let disposed = false;
  return {
    material,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      texture.dispose();
      material.dispose();
    },
  };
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
    return selection.materials?.[material] ?? selection.base;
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
  materials?: Partial<Record<CharacterMaterial, ModelRgb>>;
  regions?: Partial<Record<number, ModelRgb>>;
};
type ModelDyeMask = {
  version: 1;
  width: number;
  height: number;
  surface: number;
  region: number;
  reference: number;
  original?: boolean;
  channels: string[];
};
