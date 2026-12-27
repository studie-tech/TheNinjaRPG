import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as pixi from "pixi.js";
import {
  BufferImageSource,
  Container,
  Mesh,
  RenderTexture,
  type Sprite,
  Texture,
  UniformGroup,
} from "pixi.js";
import * as sceneAssets from "@/libs/rendering/assets";
import * as maskedTextures from "@/libs/rendering/maskedTextures";
import * as runtime from "@/libs/rendering/runtime";
import { createSectorPreview } from "@/libs/rendering/scenes/sectorPreview";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import * as sectorSprites from "@/libs/rendering/sectorSprites";
import * as worldMaterials from "@/libs/rendering/worldMaterials";
import * as worldOcclusion from "@/libs/rendering/worldOcclusion";
import * as worldShadows from "@/libs/rendering/worldShadows";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";
import { customCharacterCatalog as characterCatalog } from "../../setup/customCharacters";

const cleanups: (() => void)[] = [];
const map: NormalizedSectorMap = {
  formatVersion: 1,
  sector: 90001,
  name: "Lighting fixture",
  width: 3,
  height: 3,
  tiles: Array.from({ length: 9 }, (_, i) => ({
    x: i % 3,
    y: Math.floor(i / 3),
    terrain: "ground",
    walkCost: 1,
    blocked: false,
    zone: "wilderness",
    battleBiome: "ground",
    decoration: false,
  })),
  objects: [],
  anchors: [],
  exits: [],
  metadata: { importedAt: "", source: "tiled" },
};
const scenery: WorldSpriteDescription[] = [
  {
    id: "fixture-body",
    kind: "decoration",
    image: "lighting-fixture.png",
    size: 30,
    x: 40,
    y: 40,
    groundY: 40,
    anchorY: 1,
    shadow: 0.18,
    shadowCaster: "column",
  },
  {
    id: "fixture-pin",
    kind: "marker",
    image: "lighting-pin.png",
    mask: "lighting-pin-mask.png",
    size: 10,
    x: 40,
    y: 50,
    groundY: 40,
    tint: 0xffcc77,
  },
];

beforeEach(() => {
  vi.spyOn(pixi, "getMaxFragmentPrecision").mockReturnValue("mediump");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  const texture = new Texture({
    source: new BufferImageSource({
      resource: new Uint8Array(2048 * 2048 * 4),
      width: 2048,
      height: 2048,
    }),
  });
  cleanups.push(() => texture.destroy(true));
  vi.spyOn(sceneAssets, "createSceneAssets").mockImplementation(() => ({
    texture: async () => texture,
    acquireTexture() {
      return { resource: Promise.resolve(Texture.EMPTY), release() {} };
    },
    dispose() {},
  }));
  vi.spyOn(maskedTextures, "acquireMaskedTexture").mockImplementation(() => ({
    resource: Promise.resolve(texture),
    release() {},
  }));
  vi.spyOn(sectorSprites, "sectorSpriteDescriptions").mockImplementation(() => scenery);
  vi.spyOn(worldShadows, "createWorldShadows");
  vi.spyOn(worldMaterials, "acquireWorldMaterial");
  vi.spyOn(worldOcclusion, "createWorldOcclusion");
  vi.spyOn(RenderTexture, "create");
});
afterEach(() => {
  for (const cleanup of cleanups.splice(0).reverse()) cleanup();
  vi.restoreAllMocks();
});

/** The real scene, primitives and RenderLayers run with only canvas scheduling and GPU submission replaced. */
const rendererFixture = () => {
  const stage = new Container(),
    canvas = document.createElement("canvas");
  const owned = new Set<() => void>();
  let update: (frame: runtime.GameFrame) => void = () => {};
  let disposed = false;
  const game = {
    characterCatalog,
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    stage,
    canvas,
    signal: new AbortController().signal,
    animation: new UniformGroup({ uTime: { value: 0, type: "f32" } }),
    renderer: { width: 800, height: 600, render: vi.fn() },
    assets: sceneAssets.createSceneAssets(),
    own: (cleanup: () => void) => owned.add(cleanup),
    disown: (cleanup: () => void) => owned.delete(cleanup),
    isDisposed: () => disposed,
    invalidate() {},
    setAnimating() {},
    setBackground() {},
    listen() {},
    compileShaders() {},
    setResize: (callback: (width: number, height: number) => void) =>
      callback(800, 600),
    setUpdate: (callback: typeof update) => {
      update = callback;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const cleanup of [...owned]) cleanup();
      stage.destroy({ children: true, texture: false, textureSource: false });
    },
  } as unknown as runtime.GameRenderer;
  cleanups.push(game.dispose);
  vi.spyOn(runtime, "createGameRenderer").mockResolvedValue(game);
  return {
    game,
    tick: (frame: runtime.GameFrame = { now: 0, delta: 0, reducedMotion: true }) =>
      update(frame),
  };
};
const expectAmbientOnly = () => {
  expect(worldShadows.createWorldShadows).not.toHaveBeenCalled();
  expect(worldMaterials.acquireWorldMaterial).not.toHaveBeenCalled();
  expect(worldOcclusion.createWorldOcclusion).not.toHaveBeenCalled();
  expect(RenderTexture.create).not.toHaveBeenCalled();
};
const terrainAmbient = (root: Container): number[] => {
  for (const child of root.children) {
    if (child instanceof Mesh && child.shader?.resources.ambient)
      return Array.from(
        child.shader.resources.ambient.uniforms.uAmbient as Float32Array,
      );
    const found = terrainAmbient(child);
    if (found.length) return found;
  }
  return [];
};
describe("world lighting precision fallback", () => {
  it("keeps static sector previews at noon without allocating physical lighting or loading material metadata", async () => {
    const fixture = rendererFixture();
    await createSectorPreview({
      mount: document.createElement("div"),
      signal: new AbortController().signal,
      onError: vi.fn(),
      canMove: () => false,
      onMove() {},
      data: {
        map,
        sector: map.sector,
        decorationAssets: new Map(),
        terrainRegistry: BUILTIN_TERRAINS_BY_KEY,
      },
    });
    fixture.tick();
    expect(terrainAmbient(fixture.game.stage)).toEqual([1, 1, 1]);
    expect(
      (fixture.game.stage.getChildByLabel("fixture-body", true) as Sprite).tint,
    ).toBe(0xffffff);
    expect(
      (fixture.game.stage.getChildByLabel("fixture-pin", true) as Sprite).tint,
    ).toBe(0xffcc77);
    const shadow = fixture.game.stage.getChildByLabel(
      "shadow:fixture-body",
      true,
    ) as Sprite;
    expect(shadow.visible).toBe(true);
    expect(shadow.alpha).toBeCloseTo(0.6);
    fixture.game.visualEffects.shadows = false;
    fixture.tick();
    expect(shadow.visible).toBe(false);
    expectAmbientOnly();
  });
});
