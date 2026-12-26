import { describe, expect, it } from "bun:test";
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  MeshStandardMaterial,
  SRGBColorSpace,
} from "three";
import { shadeCharacterMedia } from "@/libs/characterSprites/characterMedia";
import {
  colorCharacterGeometry,
  colorCharacterPixels,
  createCharacterColorMaterial,
} from "@/libs/rendering/world3d/characterColors";
import { maskCharacterRegions } from "@/libs/rendering/world3d/modelRegions";

const mask = {
  version: 1 as const,
  width: 2,
  height: 1,
  surface: 4,
  region: 1,
  reference: 0.25,
  channels: ["16"],
};

describe("3D character colours", () => {
  it("keeps prismatic fur gradients off fixed details and cloth", () => {
    const geometry = new BufferGeometry();
    for (const [name, values] of [
      ["position", [0, 1, 0, 0, 1.2, 0, 0, 1, 0, 0, 1, 0]],
      ["color", [0, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0]],
      ["_surface", [4, 4, 8, 4]],
      ["_body_region", [0, 0, 0, 0]],
      ["_dye_channel", [8, 8, 8, 1]],
      ["_dye_shade", [1, 1, 1, 1]],
    ] as const)
      geometry.setAttribute(
        name,
        new BufferAttribute(new Float32Array(values), values.length / 4),
      );
    colorCharacterGeometry(geometry, { base: [0, 0, 1], prismaticFur: true });
    const colors = Array.from(geometry.getAttribute("color").array);
    expect(colors.slice(0, 3)).not.toEqual(colors.slice(3, 6));
    expect(colors.slice(6)).toEqual([1, 0, 0, 0, 0, 1]);
  });
  it("dyes garment zones independently of the natural body hidden beneath equipment", () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array(9), 3));
    geometry.setAttribute("color", new BufferAttribute(new Float32Array(9), 3));
    for (const [name, value] of [
      ["_surface", 4],
      ["_body_region", 0],
      ["_dye_region", 2],
      ["_dye_channel", 1],
      ["_dye_shade", 1],
    ] as const)
      geometry.setAttribute(
        name,
        new BufferAttribute(new Float32Array(3).fill(value), 1),
      );
    maskCharacterRegions(geometry, { hiddenRegions: new Set([1, 2]) });
    expect(geometry.index?.count).toBe(3);
    colorCharacterGeometry(geometry, {
      regions: { 2: [1, 0, 0] },
      materials: { cloth: [0, 0, 1] },
    });
    expect(Array.from(geometry.getAttribute("color").array)).toEqual([
      1, 0, 0, 1, 0, 0, 1, 0, 0,
    ]);
    expect(Array.from(geometry.getAttribute("_body_region").array)).toEqual([0, 0, 0]);
    geometry.dispose();
  });

  it("keeps identity, cloth regions, leather and fixed details independent on owned geometry", () => {
    const source = new BufferGeometry();
    source.setAttribute(
      "color",
      new BufferAttribute(new Uint16Array(18).fill(20000), 3, true),
    );
    for (const [name, values] of [
      ["_surface", [1, 2, 3, 4, 4, 8]],
      ["_body_region", [0, 0, 0, 1, 1, 1]],
      ["_dye_channel", [0, 0, 0, 1, 6, 2]],
      ["_dye_shade", [1, 0.5, 1.2, 1.1, 0.8, 1]],
    ] as const)
      source.setAttribute(name, new BufferAttribute(new Float32Array(values), 1));
    const geometry = source.clone();
    colorCharacterGeometry(geometry, {
      skin: [0.8, 0.4, 0.2],
      hair: [0.1, 0.2, 0.3],
      eyes: [1, 0, 0],
      base: [0, 0, 1],
      materials: { cloth: [1, 0, 0], leather: [0.2, 0.1, 0.05] },
      regions: { 1: [0, 1, 0] },
    });
    const color = geometry.getAttribute("color");
    expect(color.getX(0)).toBeCloseTo(0.8);
    expect(color.getZ(1)).toBeCloseTo(0.15);
    expect(color.getX(2)).toBeCloseTo(1.2);
    expect(color.getY(3)).toBeCloseTo(1.1);
    expect(color.getX(4)).toBeCloseTo(0.16);
    expect(color.getX(5)).toBeCloseTo(20000 / 65535);
    expect(Array.from(source.getAttribute("color").array)).toEqual(
      Array(18).fill(20000),
    );
  });

  it("preserves warm face paint when changing the base complexion", () => {
    const face = {
      ...mask,
      width: 4,
      surface: 1,
      original: true,
      fixedZero: true,
      identityChannels: ["skin" as const, "eyes" as const],
      channels: ["1120"],
      references: [0.535, 0.148],
    };
    const source = new Uint8Array([
      255, 194, 158, 255, 225, 121, 96, 185, 98, 88, 82, 255, 66, 33, 40, 255,
    ]);
    const result = colorCharacterPixels(source, face, {
      skin: [0.3, 0.3, 0.3],
      eyes: [0, 1, 0],
    });
    expect(result[0]).toBe(result[1]);
    expect(result[1]).toBe(result[2]);
    expect(result[4]).toBeGreaterThan(result[5]!);
    expect(result[7]).toBe(185);
    expect(result[8]).toBe(0);
    expect(result[9]).toBeGreaterThan(0);
    expect(result[10]).toBe(0);
    expect(result.slice(12)).toEqual(source.slice(12));
  });

  it("keeps thin lip paint visible without spreading it through the face atlas", () => {
    const width = 64,
      height = 400;
    const source = new Uint8Array(width * height * 4).fill(255);
    const line = (325 * width + 32) * 4;
    source.fill(0, line, line + 3);
    const result = colorCharacterPixels(
      source,
      {
        ...mask,
        width,
        height,
        surface: 1,
        original: true,
        identityChannels: ["skin", "eyes"],
        channels: ["1".repeat(width * height)],
      },
      { skin: [0.6, 0.4, 0.3] },
    );
    for (const direction of [-1, 1]) {
      const next = line + direction * width * 4;
      expect(result[next]).toBeLessThan(result[0]!);
      expect(result[next + 3]).toBe(255);
      expect(result[next + direction * width * 4]).toBe(result[0]);
      expect(source[next]).toBe(255);
    }
  });

  it("matches painted palette intensity and preserves texture alpha", () => {
    const source = new Uint8Array([128, 96, 64, 32, 240, 180, 90, 128]);
    const target = [0.2, 0.4, 0.6] as const;
    const pixels = colorCharacterPixels(
      source,
      { ...mask, surface: 3, original: true, channels: ["00"] },
      { eyes: target },
    );
    const expected = shadeCharacterMedia(
      {
        width: 2,
        height: 1,
        depth: new Uint8Array(),
        indexes: new Uint8Array([1, 2]),
        albedo: new Uint8Array([128, 96, 64, 240, 180, 90]),
        bands: 1,
      },
      { original: true, reference: 0.25 },
      [...target],
    );
    for (const at of [0, 1, 2, 4, 5, 6])
      expect(Math.abs((pixels[at] ?? 0) - (expected[at] ?? 0))).toBeLessThanOrEqual(1);
    expect(pixels[3]).toBe(32);
    expect(pixels[7]).toBe(128);
    expect(Array.from(source)).toEqual([128, 96, 64, 32, 240, 180, 90, 128]);
  });

  it("uses regional fabric dyes without recolouring leather or fixed texture surfaces", () => {
    const source = new Uint8Array([128, 128, 128, 255, 128, 128, 128, 200]);
    const selection = {
      regions: { 1: [1, 0, 0] as const },
      materials: { leather: [0, 0, 1] as const },
    };
    const pixels = colorCharacterPixels(source, mask, selection);
    expect(pixels[0]).toBeGreaterThan(200);
    expect(pixels[1]).toBe(0);
    expect(pixels[4]).toBe(0);
    expect(pixels[6]).toBeGreaterThan(200);
    expect(colorCharacterPixels(source, { ...mask, surface: 8 }, selection)).toEqual(
      source,
    );
  });

  it("rejects mismatched and oversized embedded masks before recolouring", () => {
    const source = new Uint8Array(8);
    expect(() =>
      colorCharacterPixels(source, { ...mask, channels: ["1"] }, {}),
    ).toThrow("does not match");
    expect(() =>
      colorCharacterPixels(source, { ...mask, channels: ["~1:65535"] }, {}),
    ).toThrow("too long");
    expect(() =>
      colorCharacterPixels(source, { ...mask, channels: ["19"] }, {}),
    ).toThrow("Invalid character dye mask");
    expect(() => colorCharacterPixels(source, { ...mask, width: 8192 }, {})).toThrow(
      "invalid",
    );
  });

  it("keeps face paint, skin and eye selections independent across shared textures", () => {
    const image = new Uint8Array([
      255, 255, 255, 255, 255, 255, 255, 173, 212, 190, 204, 255,
    ]);
    const metadata = {
      ...mask,
      width: 3,
      reference: 1,
      channels: ["120"],
      fixedZero: true,
      identityChannels: ["skin" as const, "eyes" as const],
    };
    const source = new MeshStandardMaterial({ map: new DataTexture(image, 3, 1) });
    source.userData.characterDyes = metadata;
    const red = createCharacterColorMaterial(source, {
      skin: [1, 0, 0],
      eyes: [0, 1, 0],
    });
    const blue = createCharacterColorMaterial(source, {
      skin: [1, 0, 0],
      eyes: [0, 0, 1],
    });
    expect((red.material.map as DataTexture).image.data).toEqual(
      new Uint8Array([255, 0, 0, 255, 0, 255, 0, 173, 212, 190, 204, 255]),
    );
    expect((blue.material.map as DataTexture).image.data).toEqual(
      new Uint8Array([255, 0, 0, 255, 0, 0, 255, 173, 212, 190, 204, 255]),
    );
    expect(() =>
      colorCharacterPixels(image, { ...metadata, channels: ["130"] }, {}),
    ).toThrow("Missing character identity channel");
    expect(() =>
      colorCharacterPixels(
        image,
        { ...metadata, identityChannels: ["invalid" as "skin"] },
        {},
      ),
    ).toThrow("invalid");
    red.dispose();
    blue.dispose();
    source.map?.dispose();
    source.dispose();
  });

  it("preserves painted emblems under a base dye and uses each material's own shading reference", () => {
    const source = new Uint8Array([128, 128, 128, 255, 128, 128, 128, 200]);
    const metadata = {
      ...mask,
      fixedZero: true,
      channels: ["02"],
      references: [0.25, 0.5],
    };
    const dyed = colorCharacterPixels(source, metadata, {
      base: [0, 0, 1],
      materials: { metal: [1, 0, 0] },
    });
    expect(dyed.slice(0, 4)).toEqual(source.slice(0, 4));
    expect(dyed[4]).toBeGreaterThan(170);
    expect(dyed[4]).toBeLessThan(190);
    expect(dyed[5]).toBe(0);
    expect(dyed[6]).toBe(0);
    expect(dyed[7]).toBe(200);
    expect(() =>
      colorCharacterPixels(source, { ...metadata, references: [0] }, {}),
    ).toThrow("invalid");
    expect(() =>
      colorCharacterPixels(source, { ...metadata, references: Array(9).fill(1) }, {}),
    ).toThrow("invalid");
  });

  it("shares matching painted palettes until the final actor releases them and keeps original colours on the source texture", () => {
    const texture = new DataTexture(
      new Uint8Array([128, 128, 128, 255, 128, 128, 128, 255]),
      2,
      1,
    );
    texture.colorSpace = SRGBColorSpace;
    const source = new MeshStandardMaterial({ map: texture });
    source.userData.characterDyes = mask;
    const original = createCharacterColorMaterial(source, {});
    expect(original.material).toBe(source);
    original.dispose();
    const a = createCharacterColorMaterial(source, {
      base: [1, 0, 0],
      hair: [0, 1, 0],
    });
    const b = createCharacterColorMaterial(source, {
      base: [1, 0, 0],
      hair: [0, 0, 1],
    });
    expect(a.material).toBe(b.material);
    let disposed = 0;
    a.material.addEventListener("dispose", () => disposed++);
    a.material.map?.addEventListener("dispose", () => disposed++);
    a.dispose();
    expect(disposed).toBe(0);
    expect(b.material.map?.image).toBeDefined();
    b.dispose();
    b.dispose();
    expect(disposed).toBe(2);
    const next = createCharacterColorMaterial(source, { base: [1, 0, 0] });
    expect(next.material).not.toBe(a.material);
    next.dispose();
    texture.dispose();
    source.dispose();
  });

  it("releases derived palettes exactly once without disposing or changing leased materials", () => {
    const texture = new DataTexture(
      new Uint8Array([128, 128, 128, 255, 128, 128, 128, 255]),
      2,
      1,
    );
    texture.colorSpace = SRGBColorSpace;
    const source = new MeshStandardMaterial({ map: texture });
    source.userData.characterDyes = mask;
    const a = createCharacterColorMaterial(source, { base: [1, 0, 0] });
    const b = createCharacterColorMaterial(source, { base: [0, 0, 1] });
    expect(a.material).not.toBe(source);
    expect(b.material.map).not.toBe(a.material.map);
    let sharedDisposals = 0,
      ownedDisposals = 0;
    source.addEventListener("dispose", () => sharedDisposals++);
    texture.addEventListener("dispose", () => sharedDisposals++);
    a.material.addEventListener("dispose", () => ownedDisposals++);
    a.material.map?.addEventListener("dispose", () => ownedDisposals++);
    a.dispose();
    a.dispose();
    expect(ownedDisposals).toBe(2);
    expect(sharedDisposals).toBe(0);
    expect(source.map).toBe(texture);
    expect(source.color.toArray()).toEqual([1, 1, 1]);
    b.dispose();
  });
});

it("keeps scar paint off the eye strip and out of shared unmarked skin textures", () => {
  const width = 128,
    height = 64,
    size = width * height;
  const data = new Uint8Array(size * 4).fill(192);
  const source = new MeshStandardMaterial({
    map: new DataTexture(data, width, height),
  });
  source.userData.characterDyes = {
    ...mask,
    surface: 1,
    width,
    height,
    channels: ["1".repeat(size)],
    identityChannels: ["skin"],
  };
  const skin = [0.65, 0.4, 0.3] as const;
  const plain = createCharacterColorMaterial(source, { skin });
  const marked = createCharacterColorMaterial(source, { skin, scar: true });
  const again = createCharacterColorMaterial(source, { skin });
  expect(plain.material).toBe(again.material);
  expect(plain.material).not.toBe(marked.material);
  const pixels = (marked.material.map as DataTexture).image.data;
  const clear = (plain.material.map as DataTexture).image.data;
  if (!pixels || !clear) throw new Error("Missing face pixels");
  const changed = Array.from(pixels.keys()).filter((i) => pixels[i] !== clear[i]);
  expect(changed.length).toBeGreaterThan(0);
  expect(
    changed.every(
      (i) =>
        i % 4 !== 3 &&
        Math.floor(i / 4) % width > width * 0.57 &&
        Math.floor(i / 4 / width) > height * 0.49,
    ),
  ).toBe(true);
  expect(data.every((v) => v === 192)).toBe(true);
  plain.dispose();
  marked.dispose();
  again.dispose();
});
