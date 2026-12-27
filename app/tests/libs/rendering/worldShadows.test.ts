import { describe, expect, it, vi } from "bun:test";
import { readFileSync } from "node:fs";
import {
  Assets,
  BufferImageSource,
  Container,
  type Geometry,
  type Mesh,
  Rectangle,
  RenderTarget,
  Shader,
  Sprite,
  Texture,
} from "pixi.js";
import sharp from "sharp";
import {
  WORLD_CYCLE_SECONDS,
  WORLD_CYCLE_TRANSITION_SECONDS,
  WORLD_DAY_SECONDS,
} from "@/drizzle/constants";
import * as sceneAssets from "@/libs/rendering/assets";
import * as maskedTextures from "@/libs/rendering/maskedTextures";
import { createWorldSprites } from "@/libs/rendering/primitives/sprites";
import type { GameRenderer } from "@/libs/rendering/runtime";
import { sectorSpriteDescriptions } from "@/libs/rendering/sectorSprites";
import type { HexTerrainData } from "@/libs/rendering/terrainData";
import { worldAssetSource } from "@/libs/rendering/worldAssetSources";
import * as worldMaterials from "@/libs/rendering/worldMaterials";
import * as worldFields from "@/libs/rendering/worldOcclusion";
import { createWorldShadows } from "@/libs/rendering/worldShadows";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import { DECORATION_ASSETS_BY_KEY } from "@/libs/sector-map/decorations";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import * as visualEffects from "@/libs/visualEffects";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";
import { deferred } from "../../setup/deferred";
import { worldArtDirectory, worldArtFile } from "../../setup/worldArt";

const viewport = { minX: 0, maxX: 100, minY: 0, maxY: 100 };
/** Occlusion tables exist for every scene, whichever point-light shader samples them. */
const spyOnOcclusionTables = () => {
  const spy = vi.spyOn(worldFields, "createWorldOcclusion");
  return {
    tables: () => {
      const [fixed, moving] = spy.mock.results.map(
        (result) => result.value as ReturnType<typeof worldFields.createWorldOcclusion>,
      );
      return {
        uStaticField: fixed!.texture.source,
        uStaticReferences: fixed!.references.source,
        uStaticPrisms: fixed!.prisms.source,
        uDynamicField: moving!.texture.source,
        uDynamicReferences: moving!.references.source,
        uDynamicPrisms: moving!.prisms.source,
      } as unknown as Record<string, BufferImageSource>;
    },
    restore: () => spy.mockRestore(),
  };
};
const fixture = (instanced = false, resolution = 1, invalidate?: () => void) => {
  const cleanups: (() => void)[] = [];
  const world = new Container(),
    parent = new Container();
  const render = vi.fn();
  const canvas = document.createElement("canvas");
  const game = {
    invalidate,
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    canvas,
    signal: new AbortController().signal,
    own: (cleanup: () => void) => cleanups.push(cleanup),
    renderer: {
      width: 800,
      height: 600,
      resolution,
      render,
      gl: instanced ? { drawElementsInstanced() {} } : undefined,
    },
  } as unknown as GameRenderer;
  const shadows = createWorldShadows(game, world);
  world.addChild(shadows.container, parent);
  const terrain = {
    segments: [
      {
        positions: new Float32Array([0, 0, 10, 0, 0, 10]),
        tiles: [{ key: "0,0", start: 0, count: 3 }],
      },
    ],
    faceOffsets: new Map([["0,0", -4]]),
  } as unknown as HexTerrainData;
  return {
    world,
    parent,
    shadows,
    terrain,
    render,
    game,
    restore: () => canvas.dispatchEvent(new window.Event("webglcontextrestored")),
    dispose: () => {
      for (const cleanup of cleanups) cleanup();
      if (!world.destroyed) world.destroy({ children: true });
    },
  };
};
const materialSourceFixture = () => {
  const pixels = new Uint8Array([
    128, 128, 128, 255, 128, 128, 128, 255, 128, 128, 128, 255, 128, 128, 128, 255,
  ]);
  const texture = new Texture({
    source: new BufferImageSource({
      resource: pixels,
      width: 2,
      height: 2,
      format: "rgba8unorm",
    }),
  });
  const load = vi.spyOn(Assets, "load").mockImplementation(async () => texture);
  // Cache eviction must use the same synthetic asset lifecycle as fixture loads.
  const unload = vi.spyOn(Assets, "unload").mockResolvedValue(undefined);
  const canvasContext = {
    drawImage() {},
    getImageData: () => ({ data: pixels }),
  } as unknown as CanvasRenderingContext2D;
  const context = vi
    .spyOn(HTMLCanvasElement.prototype, "getContext")
    .mockImplementation(((kind: string) =>
      kind === "2d" ? canvasContext : null) as HTMLCanvasElement["getContext"]);
  return {
    texture,
    dispose: () => {
      context.mockRestore();
      load.mockRestore();
      unload.mockRestore();
      texture.destroy(true);
    },
  };
};

describe("world sunlight", () => {
  it("travels from east through south to west with normalized elevated directions", () => {
    const morning = worldSunlight(new Date(WORLD_DAY_SECONDS * 0.25 * 1000));
    const noon = worldSunlight(new Date(WORLD_DAY_SECONDS * 0.5 * 1000));
    const evening = worldSunlight(new Date(WORLD_DAY_SECONDS * 0.75 * 1000));
    expect(morning.x).toBeGreaterThan(0);
    expect(evening.x).toBeLessThan(0);
    expect(noon.x).toBeCloseTo(0);
    expect(morning.x).toBeCloseTo(-evening.x);
    expect(noon.z).toBeGreaterThan(morning.z);
    for (const light of [morning, noon, evening]) {
      expect(light.y).toBeLessThan(0);
      expect(light.z).toBeGreaterThan(0);
      expect(Math.hypot(light.x, light.y, light.z)).toBeCloseTo(1);
      expect(light.day).toBe(1);
    }
  });
  it("changes azimuth and elevation gradually throughout the full day", () => {
    const samples = Array.from({ length: 129 }, (_, index) =>
      worldSunlight(new Date((WORLD_DAY_SECONDS * 1000 * index) / 128)),
    );
    for (let index = 1; index < samples.length; index++) {
      const previous = samples[index - 1]!,
        current = samples[index]!;
      expect(current.x).toBeLessThan(previous.x);
      expect(
        Math.hypot(
          current.x - previous.x,
          current.y - previous.y,
          current.z - previous.z,
        ),
      ).toBeLessThan(0.04);
      if (index <= 64) expect(current.z).toBeGreaterThan(previous.z);
      else expect(current.z).toBeLessThan(previous.z);
    }
  });
  it("fades direct sunlight at sunset and restores it during the existing dawn transition", () => {
    const sunset = worldSunlight(
      new Date((WORLD_DAY_SECONDS - WORLD_CYCLE_TRANSITION_SECONDS / 2) * 1000),
    );
    const night = worldSunlight(new Date((WORLD_DAY_SECONDS + 10) * 1000));
    const dawn = worldSunlight(
      new Date((WORLD_CYCLE_SECONDS - WORLD_CYCLE_TRANSITION_SECONDS / 2) * 1000),
    );
    expect(sunset.day).toBeCloseTo(0.5);
    expect(sunset.x).toBeLessThan(0);
    expect(night.day).toBe(0);
    expect(dawn.day).toBeCloseTo(0.5);
    expect(dawn.x).toBeGreaterThan(0);
    expect(worldSunlight(new Date((WORLD_DAY_SECONDS - 0.01) * 1000)).day).toBeLessThan(
      0.001,
    );
  });
  it("repeats with the world cycle and freezes noon when the cycle is disabled", () => {
    const first = worldSunlight(new Date(WORLD_DAY_SECONDS * 0.3 * 1000));
    const repeated = worldSunlight(
      new Date((WORLD_CYCLE_SECONDS * 4 + WORLD_DAY_SECONDS * 0.3) * 1000),
    );
    expect(repeated).toEqual(first);
    expect(worldSunlight(null)).toEqual(worldSunlight());
    expect(worldSunlight()).toEqual(
      worldSunlight(new Date(WORLD_DAY_SECONDS * 0.5 * 1000)),
    );
  });
});

describe("physical world lighting", () => {
  it("separates sunlight, ambient cycling and local lamps without changing the world clock", () => {
    const f = fixture(),
      light = { ...worldSunlight(), day: 0.25 };
    try {
      f.shadows.registerTerrain(f.parent, f.terrain);
      const filter = f.shadows.container.filters![0]!;
      const look = filter.resources.look.uniforms;
      f.shadows.update(light, viewport);
      expect(look.uDay).toBe(0.25);
      expect(look.uSunlight).toBe(1);
      expect(look.uLocalLights).toBe(1);
      expect(look.uAmbient[0]).toBeCloseTo(0.1775);
      f.game.visualEffects.dayNight = false;
      f.shadows.update(light, viewport);
      expect(look.uAmbient[0]).toBeCloseTo(0.32);
      expect(look.uDay).toBe(0.25);
      expect(look.uSunlight).toBe(1);
      f.game.visualEffects.sunlight = false;
      f.shadows.update(light, viewport);
      expect(look.uSunlight).toBe(0);
      expect(look.uLocalLights).toBe(1);
      expect(Array.from(look.uAmbient)).toEqual([1, 1, 1]);
      f.game.visualEffects.localLights = false;
      f.shadows.update(light, viewport);
      expect(filter.enabled).toBe(false);
      f.game.visualEffects.dayNight = true;
      f.shadows.update(light, viewport);
      expect(filter.enabled).toBe(true);
      expect(look.uLocalLights).toBe(0);
      expect(look.uSunlight).toBe(0);
      expect(look.uAmbient[0]).toBeCloseTo(0.3475);
    } finally {
      f.dispose();
    }
  });
  it("stops queued occlusion on preference events without waiting for an offscreen frame", async () => {
    const createField = worldFields.createWorldOcclusion;
    const fields: ReturnType<typeof createField>[] = [];
    const fieldSpy = vi
      .spyOn(worldFields, "createWorldOcclusion")
      .mockImplementation((options) => {
        const field = createField(options);
        fields.push(field);
        return field;
      });
    let change: Parameters<typeof visualEffects.subscribeVisualEffects>[0] = () => {};
    const unsubscribe = vi.fn();
    const preferenceSpy = vi
      .spyOn(visualEffects, "subscribeVisualEffects")
      .mockImplementation((callback) => {
        change = callback;
        return unsubscribe;
      });
    const f = fixture();
    try {
      f.shadows.update(worldSunlight(), viewport);
      change("localLights", false, true);
      await new Promise((r) => setTimeout(r, 10));
      expect(fields[0]!.revision).toBe(0);
      change("localLights", true, true);
      for (let i = 0; i < 100 && !fields[0]!.revision; i++)
        await new Promise((r) => setTimeout(r, 1));
      expect(fields[0]!.revision).toBeGreaterThan(0);
    } finally {
      f.dispose();
      fieldSpy.mockRestore();
      preferenceSpy.mockRestore();
    }
    expect(unsubscribe).toHaveBeenCalledTimes(1);
  });

  it("preserves artwork density without scaling retained lighting targets", () => {
    const standard = fixture(),
      dense = fixture(false, 2);
    try {
      for (const f of [standard, dense]) {
        f.shadows.registerTerrain(f.parent, f.terrain);
        f.shadows.update(worldSunlight(), viewport);
      }
      // The lighting pass follows the renderer as automatic quality changes its density.
      expect(standard.shadows.container.filters![0]!.resolution).toBe("inherit");
      expect(dense.shadows.container.filters![0]!.resolution).toBe("inherit");
      const targets = (f: ReturnType<typeof fixture>) =>
        f.render.mock.calls.map(([draw]) => [draw.target.width, draw.target.height]);
      expect(targets(dense)).toEqual(targets(standard));
      expect(targets(dense).length).toBeGreaterThan(0);
    } finally {
      standard.dispose();
      dense.dispose();
    }
  });

  it.each(["localLights", "shadows"] as const)(
    "pauses queued occlusion when %s is disabled and resumes it on enable",
    async (effect) => {
      const createField = worldFields.createWorldOcclusion;
      const fields: ReturnType<typeof createField>[] = [];
      const spy = vi
        .spyOn(worldFields, "createWorldOcclusion")
        .mockImplementation((options) => {
          const field = createField(options);
          fields.push(field);
          return field;
        });
      const f = fixture();
      try {
        f.shadows.registerTerrain(f.parent, f.terrain);
        f.shadows.update(worldSunlight(), viewport);
        f.game.visualEffects[effect] = false;
        f.shadows.update(worldSunlight(), viewport);
        await new Promise((r) => setTimeout(r, 10));
        expect(fields[0]!.revision).toBe(0);
        f.game.visualEffects[effect] = true;
        f.shadows.update(worldSunlight(), viewport);
        for (let i = 0; i < 100 && !fields[0]!.revision; i++)
          await new Promise((r) => setTimeout(r, 1));
        expect(fields[0]!.revision).toBeGreaterThan(0);
      } finally {
        f.dispose();
        spy.mockRestore();
      }
    },
  );

  it("bypasses lighting targets while disabled and restores them on the next frame", () => {
    const f = fixture();
    try {
      f.shadows.registerTerrain(f.parent, f.terrain);
      f.shadows.update(worldSunlight(), viewport);
      const filter = f.shadows.container.filters![0]!;
      const before = f.render.mock.calls.length;
      f.game.visualEffects.sunlight =
        f.game.visualEffects.dayNight =
        f.game.visualEffects.localLights =
          false;
      f.shadows.update(worldSunlight(), viewport);
      f.shadows.update(worldSunlight(), { ...viewport, minX: 5, maxX: 105 });
      expect(filter.enabled).toBe(false);
      expect(f.render).toHaveBeenCalledTimes(before);
      f.game.visualEffects.localLights = true;
      f.shadows.update(worldSunlight(), viewport);
      expect(filter.enabled).toBe(true);
      expect(f.render.mock.calls.length).toBeGreaterThan(before);
    } finally {
      f.dispose();
    }
  });
  it("installs a catalogue caster's own frame topology before its material is used", async () => {
    const f = fixture();
    const material = { surfaceFrames: [] } as unknown as worldMaterials.WorldMaterial;
    const frames = { frames: [], bytes: 0 };
    const releaseMaterial = vi.fn(),
      releaseSurfaces = vi.fn();
    const acquireMaterial = vi
      .spyOn(worldMaterials, "acquireWorldMaterial")
      .mockReturnValue({
        resource: Promise.resolve(material),
        release: releaseMaterial,
      });
    const acquire = vi
      .spyOn(worldMaterials, "acquireWorldSurfaceFrame")
      .mockReturnValue({ resource: Promise.resolve(frames), release: releaseSurfaces });
    const install = vi.spyOn(worldMaterials, "installAuthoredFrames");
    try {
      const sprite = new Sprite(Texture.WHITE);
      f.parent.addChild(sprite);
      const description = {
        id: "catalogue-pine",
        kind: "decoration",
        image: "/world-art/woodland-village.webp",
        frame: { x: 22.5, y: 38, width: 124.5, height: 138 },
        size: 40,
        x: 40,
        y: 40,
        groundY: 30,
        shadowCaster: "conifer",
      } as const;
      const registration = f.shadows.register(sprite, description);
      // The sprite's own frame selects the topology the draw code will look up.
      expect(acquire).toHaveBeenCalledWith(
        description.image,
        description.frame,
        sprite.texture,
      );
      await registration.ready;
      expect(install).toHaveBeenCalledWith(material, frames);
      const second = f.shadows.register(new Sprite(Texture.WHITE), description);
      await second.ready;
      registration();
      f.dispose();
      second();
      expect(releaseMaterial).toHaveBeenCalledTimes(2);
      expect(releaseSurfaces).toHaveBeenCalledTimes(2);
    } finally {
      f.dispose();
      acquireMaterial.mockRestore();
      acquire.mockRestore();
      install.mockRestore();
    }
  });
  it("disables sun and local occlusion work while retaining illuminated materials", async () => {
    const f = fixture(),
      source = materialSourceFixture();
    let release: (() => void) | undefined;
    try {
      const sprite = new Sprite(source.texture);
      sprite.scale.set(20, -20);
      sprite.position.set(40, 40);
      f.parent.addChild(sprite);
      const registration = f.shadows.register(sprite, {
        id: "settings-building",
        kind: "structure",
        image: "settings-building.png",
        size: 40,
        x: 40,
        y: 40,
        groundY: 30,
        shadowCaster: "building",
      });
      release = registration;
      await registration.ready;
      f.shadows.update(worldSunlight(), viewport);
      const filter = f.shadows.container.filters![0]!;
      const sun = (filter.resources.sun as { uniforms: { uSun: Float32Array } })
        .uniforms.uSun;
      const shadowedDirection = Array.from(sun);
      const { uStaticSun, uDynamicSun } = filter.resources;
      const drawsTo = (source: unknown) =>
        f.render.mock.calls.filter(
          ([{ target }]) =>
            target instanceof RenderTarget && target.colorTexture === source,
        );
      f.render.mockClear();
      f.game.visualEffects.shadows = false;
      f.shadows.update(worldSunlight(), viewport);
      expect(filter.enabled).toBe(true);
      expect(
        (filter.resources.lights as { uniforms: { uShadows: number } }).uniforms
          .uShadows,
      ).toBe(0);
      // Disabling shadows clears the retained building once, even as the sun moves.
      const clears = drawsTo(uStaticSun);
      expect(clears).toHaveLength(1);
      expect(clears[0]![0]!.clear).toBe(true);
      expect(clears[0]![0]!.container.children).toHaveLength(0);
      expect(drawsTo(uDynamicSun)).toHaveLength(0);
      f.render.mockClear();
      const morning = worldSunlight(new Date(WORLD_DAY_SECONDS * 0.2 * 1000));
      f.shadows.update(morning, viewport);
      expect(Array.from(sun)).toEqual(
        Array.from(new Float32Array([morning.x, morning.y, morning.z])),
      );
      expect(drawsTo(uStaticSun)).toHaveLength(0);
      expect(drawsTo(uDynamicSun)).toHaveLength(0);
      f.render.mockClear();
      f.game.visualEffects.shadows = true;
      f.shadows.update(worldSunlight(), viewport);
      expect(Array.from(sun)).toEqual(shadowedDirection);
      expect(
        (filter.resources.lights as { uniforms: { uShadows: number } }).uniforms
          .uShadows,
      ).toBe(1);
      expect(drawsTo(uStaticSun)).toHaveLength(1);
      expect(drawsTo(uDynamicSun)).toHaveLength(1);
    } finally {
      release?.();
      f.dispose();
      source.dispose();
    }
  });
  it("retains screen-density lighting through a pan and refreshes coverage, zoom and resize", () => {
    const f = fixture();
    try {
      f.shadows.registerTerrain(f.parent, f.terrain);
      const night = worldSunlight(new Date((WORLD_DAY_SECONDS + 10) * 1000));
      f.shadows.update(night, viewport);
      const resources = f.shadows.container.filters![0]!.resources;
      const view = resources.view as {
        uniforms: { uViewport: Float32Array; uReceiverSize: Float32Array };
      };
      const look = resources.look as { uniforms: { uScreenViewport: Float32Array } };
      const retained = Array.from(view.uniforms.uViewport);
      const draws = f.render.mock.calls.length;
      const texelWidth = view.uniforms.uViewport[2]! / view.uniforms.uReceiverSize[0]!;
      expect(texelWidth).toBeCloseTo(100 / 800);
      f.shadows.update(night, { ...viewport, minX: 1, maxX: 101 });
      expect(f.render).toHaveBeenCalledTimes(draws);
      expect(Array.from(view.uniforms.uViewport)).toEqual(retained);
      expect(Array.from(look.uniforms.uScreenViewport)).toEqual([1, 0, 100, 100]);
      f.shadows.update(night, { ...viewport, minX: 20, maxX: 120 });
      expect(f.render.mock.calls.length).toBeGreaterThan(draws);
      expect(Array.from(view.uniforms.uViewport)).not.toEqual(retained);
      expect(view.uniforms.uViewport[2]! / view.uniforms.uReceiverSize[0]!).toBeCloseTo(
        texelWidth,
      );
      let previous = f.render.mock.calls.length;
      f.shadows.update(night, { ...viewport, maxX: 50 });
      expect(f.render.mock.calls.length).toBeGreaterThan(previous);
      expect(view.uniforms.uViewport[2]! / view.uniforms.uReceiverSize[0]!).toBeCloseTo(
        50 / 800,
      );
      previous = f.render.mock.calls.length;
      Object.assign(f.game.renderer, { width: 400 });
      f.shadows.update(night, { ...viewport, maxX: 50 });
      expect(f.render.mock.calls.length).toBeGreaterThan(previous);
      expect(view.uniforms.uViewport[2]! / view.uniforms.uReceiverSize[0]!).toBeCloseTo(
        50 / 400,
      );
    } finally {
      f.dispose();
    }
  });
  it.each([false, true])(
    "retains every visible emitter and stationary light buffer (flat material: %s)",
    async (flat) => {
      const buildFrame = worldMaterials.worldMaterialFrame;
      const frameSpy = vi
        .spyOn(worldMaterials, "worldMaterialFrame")
        .mockImplementation((material, rect) => ({
          ...buildFrame(material, rect),
          emitters: [0.2, 0.4, 0.6, 0.8].map((x) => ({ x, y: 0.5, height: 0.5 })),
        }));
      const f = fixture(),
        source = materialSourceFixture();
      const registrations: (() => void)[] = [];
      if (flat) f.world.scale.set(0.25);
      try {
        for (let i = 0; i < 4; i++) {
          const sprite = new Sprite(source.texture);
          sprite.scale.set(20, -20);
          sprite.position.set(10 + i * 20, 50);
          f.parent.addChild(sprite);
          const registration = f.shadows.register(sprite, {
            id: `fixture-${i}`,
            kind: "structure",
            image: `fixture-emitter-${i}.png`,
            size: 40,
            x: sprite.x,
            y: 50,
            groundY: 30,
            shadowCaster: "building",
            small: flat,
          });
          registrations.push(registration);
          await registration.ready;
        }
        const night = worldSunlight(new Date((WORLD_DAY_SECONDS + 10) * 1000));
        f.shadows.update(night, viewport);
        expect(f.render.mock.calls[1]![0]!.container.children.length).toBe(
          flat ? 0 : 1,
        );
        const pointPass = f.render.mock.calls.at(-1)![0]!;
        expect([pointPass.target.width, pointPass.target.height]).toEqual([624, 474]);
        const buffer = pointPass.container.children[0].geometry.getBuffer("aPosition");
        const data = buffer.data as Float32Array;
        expect(data).toHaveLength(16 * 6 * 10);
        const flags = Array.from({ length: 16 }, (_, i) => data[i * 60 + 9]!);
        expect(flags).toEqual(Array(16).fill(1));
        const upload = vi.spyOn(buffer, "update"),
          draws = f.render.mock.calls.length;
        f.shadows.update(night, viewport);
        expect(upload).not.toHaveBeenCalled();
        expect(f.render).toHaveBeenCalledTimes(draws);
        const retained = buffer.data;
        const fixed = (retained as Float32Array).slice(0, 12 * 60);
        const moving = (retained as Float32Array).slice(12 * 60);
        (f.parent.children.at(-1)! as Sprite).x += 1;
        if (flat) f.shadows.invalidate();
        f.shadows.update(night, viewport);
        expect(buffer.data).toBe(retained);
        expect((buffer.data as Float32Array).slice(0, 12 * 60)).toEqual(fixed);
        expect((buffer.data as Float32Array).slice(12 * 60)).not.toEqual(moving);
      } finally {
        registrations.forEach((release) => release());
        f.dispose();
        source.dispose();
        frameSpy.mockRestore();
      }
    },
  );
  it("inherits terrain lighting for distant small props and restores their receiver and shadows at close zoom", async () => {
    const f = fixture(),
      source = materialSourceFixture();
    try {
      const art = await createWorldSprites(
        f.game,
        [
          {
            id: "ground:receiver-lod",
            kind: "decoration",
            image: "ground-material-lod.png",
            size: 8,
            x: 40,
            y: 40,
            groundY: 32,
            small: true,
            shadowCaster: "canopy",
          },
        ],
        f.shadows,
      );
      f.parent.addChild(art.container);
      f.shadows.update(worldSunlight(), viewport);
      const near = f.render.mock.calls.find(([call]) =>
        call.container.children.some(
          (mesh: { geometry?: Geometry }) => mesh.geometry?.attributes?.aData,
        ),
      );
      expect(near).toBeUndefined();
      f.world.scale.set(4, -4);
      f.world.position.set(0, 600);
      art.animate({ now: 0, delta: 0, reducedMotion: false }, 4);
      f.render.mockClear();
      f.shadows.update(worldSunlight(), viewport);
      expect(
        f.render.mock.calls.some(([call]) =>
          call.container.children.some(
            (mesh: { geometry?: Geometry }) => mesh.geometry?.attributes?.aData,
          ),
        ),
      ).toBe(true);
      art.dispose();
    } finally {
      f.dispose();
      source.dispose();
    }
  });
  it("maps generated fallback receiver height to its cropped atlas frame", async () => {
    const shaders = vi.spyOn(Shader, "from");
    const f = fixture(),
      source = materialSourceFixture();
    const view = new Texture({
      source: source.texture.source,
      frame: new Rectangle(0, 1, 1, 1),
    });
    try {
      const sprite = new Sprite(view);
      sprite.scale.set(-20, -40);
      sprite.position.set(40, 40);
      f.parent.addChild(sprite);
      const registration = f.shadows.register(sprite, {
        id: "fallback-crop",
        kind: "structure",
        image: "fallback-crop-receiver.png",
        size: 40,
        x: 40,
        y: 40,
        groundY: 0,
        shadowCaster: "building",
      });
      await registration.ready;
      f.shadows.update(worldSunlight(), viewport);
      const mesh = f.render.mock.calls[1]?.[0]?.container.children[0];
      const geometry = mesh.geometry as Geometry;
      const attribute = geometry.getAttribute("aData");
      expect(attribute.format).toBe("float32x4");
      expect(attribute.stride).toBe(80);
      expect(attribute.offset).toBe(16);
      const data = geometry.getBuffer("aData").data as Float32Array;
      for (let i = 0; i < data.length; i += 20)
        expect(Array.from(data.slice(i + 4, i + 8))).toEqual([40, 0, 0.5, 0.5]);
      const fragment = shaders.mock.calls
        .map(([options]) => options.gl?.fragment ?? "")
        .find((fragment) => fragment.includes("uniform sampler2D uMaterial0;"))!;
      expect(fragment).toMatch(/^precision highp float;\s*precision highp sampler2D;/);
      expect(fragment.indexOf("precision highp sampler2D;")).toBeLessThan(
        fragment.indexOf("uniform sampler2D"),
      );
      registration();
    } finally {
      f.dispose();
      view.destroy(false);
      source.dispose();
      shaders.mockRestore();
    }
  });

  it("binds exact retained prism tables with matching decoding uniforms and releases every source", async () => {
    const buildFrame = worldMaterials.worldMaterialFrame;
    const frameSpy = vi
      .spyOn(worldMaterials, "worldMaterialFrame")
      .mockImplementation((material, rect) => ({
        ...buildFrame(material, rect),
        points: new Float32Array(0),
        volumes: [
          {
            vertices: new Float32Array([0, 0, 0, 0.5, 1, 0, 0, 0.5, 0, 0.25, 0, 0.5]),
            indices: new Uint16Array([0, 1, 2]),
          },
        ],
      }));
    const occlusion = spyOnOcclusionTables();
    const published = deferred();
    const f = fixture(false, 1, published.resolve),
      source = materialSourceFixture();
    try {
      const sprite = new Sprite(source.texture);
      sprite.scale.set(20, -20);
      sprite.position.set(40, 40);
      f.parent.addChild(sprite);
      const registration = f.shadows.register(sprite, {
        id: "exact-tables",
        kind: "structure",
        image: "exact-prism-bindings.png",
        size: 20,
        x: 40,
        y: 40,
        groundY: 40,
        shadowCaster: "building",
      });
      await registration.ready;
      f.shadows.update(worldSunlight(), viewport);
      await published.promise;
      f.shadows.update(worldSunlight(), viewport);
      const pointMesh = f.render.mock.calls.at(-1)?.[0]?.container.children[0];
      const tables = occlusion.tables();
      const resources = {
        ...tables,
        uStaticReferences: tables.uStaticReferences!,
        uStaticPrisms: tables.uStaticPrisms!,
        lights: pointMesh.shader.resources.lights,
      };
      const keys = [
        "uStaticField",
        "uStaticReferences",
        "uStaticPrisms",
        "uDynamicField",
        "uDynamicReferences",
        "uDynamicPrisms",
      ];
      const sources = keys.map((key) => occlusion.tables()[key]!);
      expect(sources.every((source) => source instanceof BufferImageSource)).toBe(true);
      expect(Array.from(resources.lights.uniforms.uStaticTables)).toEqual([
        resources.uStaticReferences.pixelWidth,
        resources.uStaticReferences.pixelHeight,
        resources.uStaticPrisms.pixelWidth,
        resources.uStaticPrisms.pixelHeight,
      ]);
      expect(Array.from(resources.lights.uniforms.uFieldHeights).slice(0, 3)).toEqual([
        64, 32, 0,
      ]);
      expect(resources.lights.uniforms.uFieldHeights[3]).toBeLessThan(0.01);
      expect(
        (resources.uStaticPrisms.resource as Uint8Array).some((value) => value !== 0),
      ).toBe(true);
      f.shadows.update(worldSunlight(), viewport);
      expect(keys.map((key) => occlusion.tables()[key])).toEqual(sources);
      registration();
      f.dispose();
      expect(sources.every((source) => source.destroyed)).toBe(true);
    } finally {
      f.dispose();
      frameSpy.mockRestore();
      occlusion.restore();
      source.dispose();
    }
  });

  it("compiles the ray-traced point shader only once a scene has a shadow-casting light", async () => {
    const shaders = vi.spyOn(Shader, "from");
    const traced = () =>
      shaders.mock.calls.filter(([options]) =>
        options.gl?.fragment.includes("geometryHit"),
      );
    const lastPointMesh = (f: ReturnType<typeof fixture>) =>
      f.render.mock.calls.at(-1)?.[0]?.container.children[0];
    const f = fixture(),
      source = materialSourceFixture();
    const buildFrame = worldMaterials.worldMaterialFrame;
    let frameSpy: { mockRestore: () => void } | undefined;
    const registrations: (() => void)[] = [];
    try {
      f.shadows.update(worldSunlight(), viewport);
      expect(lastPointMesh(f).shader.glProgram.fragment).not.toContain("for (");
      expect(traced()).toHaveLength(0);
      frameSpy = vi
        .spyOn(worldMaterials, "worldMaterialFrame")
        .mockImplementation((material, rect) => ({
          ...buildFrame(material, rect),
          emitters: [{ x: 0.5, y: 0.5, height: 0.5 }],
        }));
      const lamp = new Sprite(source.texture);
      lamp.scale.set(10, -20);
      lamp.position.set(60, 40);
      f.parent.addChild(lamp);
      const registration = f.shadows.register(lamp, {
        id: "traced-lamp",
        kind: "structure",
        image: "traced-lamp.png",
        size: 40,
        x: 60,
        y: 40,
        groundY: 40,
        shadowCaster: "column",
      });
      registrations.push(registration);
      await registration.ready;
      f.shadows.update(worldSunlight(), viewport);
      expect(traced()).toHaveLength(1);
      expect(lastPointMesh(f).shader.glProgram.fragment).toContain("geometryHit");
    } finally {
      for (const registration of registrations) registration();
      f.dispose();
      source.dispose();
      frameSpy?.mockRestore();
      shaders.mockRestore();
    }
  });

  it("keeps lamp-post pools compact while buildings extend at night", async () => {
    const buildFrame = worldMaterials.worldMaterialFrame;
    const frameSpy = vi
      .spyOn(worldMaterials, "worldMaterialFrame")
      .mockImplementation((material, rect) => ({
        ...buildFrame(material, rect),
        emitters: [{ x: 0.5, y: 0.5, height: 0.5 }],
      }));
    const f = fixture(),
      source = materialSourceFixture();
    const registrations: (() => void)[] = [];
    try {
      for (const shadowCaster of ["building", "column"] as const) {
        const sprite = new Sprite(source.texture);
        sprite.scale.set(shadowCaster === "column" ? 10 : 20, -20);
        sprite.position.set(40, 40);
        f.parent.addChild(sprite);
        const registration = f.shadows.register(sprite, {
          id: `fixture-${shadowCaster}`,
          kind: "structure",
          image: `fixture-reach-${shadowCaster}.png`,
          size: 40,
          x: 40,
          y: 40,
          groundY: 40,
          shadowCaster,
        });
        registrations.push(registration);
        await registration.ready;
      }
      const day = worldSunlight(),
        night = worldSunlight(new Date((WORLD_DAY_SECONDS + 10) * 1000));
      const lightData = () =>
        f.render.mock.calls
          .at(-1)?.[0]
          ?.container.children[0].geometry.getBuffer("aPosition").data as Float32Array;
      f.shadows.update(day, viewport);
      const daytime = lightData().slice();
      expect(daytime).toHaveLength(2 * 6 * 10);
      f.shadows.update(night, viewport);
      const nighttime = lightData();
      expect(nighttime).toHaveLength(2 * 6 * 10);
      const groundReach = (data: Float32Array) =>
        Math.sqrt(data[5]! ** 2 - data[4]! ** 2);
      expect(groundReach(daytime)).toBeCloseTo(64, 4);
      expect(groundReach(nighttime)).toBeCloseTo(96, 4);
      expect(groundReach(nighttime)).toBeCloseTo(groundReach(daytime) * 1.5, 4);
      expect(groundReach(daytime.slice(6 * 10))).toBeCloseTo(14, 4);
      expect(groundReach(nighttime.slice(6 * 10))).toBeCloseTo(21, 4);
      for (let vertex = 0; vertex < 6; vertex++) {
        expect(nighttime[vertex * 10 + 9]).toBe(1);
        expect(nighttime[6 * 10 + vertex * 10 + 9]).toBe(1);
      }
      f.shadows.update(day, viewport);
      expect(lightData()).toEqual(daytime);
    } finally {
      for (const registration of registrations) registration();
      f.dispose();
      source.dispose();
      frameSpy.mockRestore();
    }
  });

  it.each([false, true])(
    "shares foliage wind across receivers and shadow passes without uploading retained geometry (casts: %s)",
    async (castsShadow) => {
      const buildFrame = worldMaterials.worldMaterialFrame;
      const frameSpy = vi
        .spyOn(worldMaterials, "worldMaterialFrame")
        .mockImplementation((material, rect) => ({
          ...buildFrame(material, rect),
          emitters: [{ x: 0.5, y: 0.5, height: 0.5 }],
        }));
      const occlusion = spyOnOcclusionTables();
      const f = fixture(),
        source = materialSourceFixture();
      try {
        const art = await createWorldSprites(
          f.game,
          [
            {
              id: "wind-receiver",
              kind: "decoration",
              image: `wind-receiver-${castsShadow}.png`,
              size: 40,
              x: 40,
              y: 40,
              groundY: 0,
              anchorY: 1,
              wind: 0,
              shadowCaster: castsShadow ? "canopy" : undefined,
            },
          ],
          f.shadows,
        );
        f.parent.addChild(art.container);
        const still = {
          large: new Float32Array(4),
          small: new Float32Array(4),
          key: "still",
        };
        art.animate({ now: 0, delta: 0, reducedMotion: false }, 1, still);
        f.shadows.update(worldSunlight(), viewport, still);
        const layer = f.render.mock.calls[1]![0]!.container;
        const mesh = layer.children[0],
          buffer = mesh.geometry.getBuffer("aPosition");
        const upload = vi.spyOn(buffer, "update");
        const pointMesh = f.render.mock.calls.at(-1)![0]!.container.children[0];
        const pointUpload = vi.spyOn(
          pointMesh.geometry.getBuffer("aPosition"),
          "update",
        );
        const { uStaticField, uStaticReferences, uStaticPrisms } = occlusion.tables();
        const tables = [uStaticField!, uStaticReferences!, uStaticPrisms!];
        const tableUploads = tables.map((source) => vi.spyOn(source, "update"));
        const count = f.render.mock.calls.length;
        const gust = { ...still, large: new Float32Array([2, 0, 0, 0]), key: "gust" };
        art.animate({ now: 0, delta: 0, reducedMotion: false }, 1, gust);
        f.shadows.update(worldSunlight(), viewport, gust);
        expect(buffer).toBe(mesh.geometry.getBuffer("aPosition"));
        expect(upload).not.toHaveBeenCalled();
        expect(pointUpload).not.toHaveBeenCalled();
        expect(tableUploads.every((spy) => spy.mock.calls.length === 0)).toBe(true);
        expect(Array.from(mesh.shader.resources.wind.uniforms.uWind)).toEqual([
          2, 0, 0, 0,
        ]);
        if (castsShadow)
          expect(Array.from(pointMesh.shader.resources.wind.uniforms.uWind)).toEqual([
            2, 0, 0, 0,
          ]);
        const draws = f.render.mock.calls.slice(count).map(([draw]) => draw.container);
        expect(draws).toContain(layer);
        expect(draws).toContain(pointMesh.parent);
        const sun = draws
          .flatMap((container) => container.children)
          .find((child) => child.label === "wind-depth");
        if (castsShadow)
          expect(
            Array.from(sun!.children[0].shader.resources.wind.uniforms.uWind),
          ).toEqual([2, 0, 0, 0]);
        else expect(sun).toBeUndefined();
        const after = f.render.mock.calls.length;
        f.shadows.update(worldSunlight(), viewport, gust);
        expect(f.render.mock.calls.length).toBe(after);
        // Live wind redraws at screen density; translating the camera keeps light vertices.
        const receiverTarget = f.render.mock.calls.find(
          ([draw]) => draw.container === layer,
        )![0]!.target;
        expect([receiverTarget.width, receiverTarget.height]).toEqual([800, 600]);
        f.shadows.update(worldSunlight(), { ...viewport, minX: 1, maxX: 101 }, gust);
        expect(pointUpload).not.toHaveBeenCalled();
        art.dispose();
      } finally {
        f.dispose();
        source.dispose();
        frameSpy.mockRestore();
        occlusion.restore();
      }
    },
  );

  it("keeps receiver sampling at screen density and transforms a sheared wall's normal", async () => {
    const f = fixture(),
      source = materialSourceFixture();
    try {
      f.world.scale.set(2, -2);
      f.world.y = 400;
      const sprite = new Sprite(source.texture);
      sprite.scale.set(20, -40);
      sprite.skew.y = Math.atan(0.5);
      sprite.anchor.set(0.5);
      sprite.position.set(40, 40);
      f.parent.addChild(sprite);
      const registration = f.shadows.register(sprite, {
        id: "sheared-wall",
        kind: "village_wall_panel",
        image: "normal-wall-shear.png",
        size: 80,
        x: 40,
        y: 40,
        groundY: 40,
        shadowCaster: "wall",
      });
      await registration.ready;
      f.shadows.update(worldSunlight(), viewport);
      const target = f.render.mock.calls[0]?.[0]?.target;
      expect([target.width, target.height]).toEqual([832, 632]);
      const receiverLayer = f.render.mock.calls[1]?.[0]?.container;
      const mesh = receiverLayer.children[0];
      const data = mesh.geometry.getBuffer("aNormalY").data as Float32Array;
      // Under sy=.5Y+Z, a front normal (0,-1,0) becomes (1,-1,0) before normalization.
      expect(Array.from(data.slice(11, 14))).toEqual([
        expect.closeTo(-1),
        expect.closeTo(1),
        expect.closeTo(0),
      ]);
      expect(mesh.geometry.getAttribute("aNormalY").stride).toBe(80);
      registration();
    } finally {
      f.dispose();
      source.dispose();
    }
  });

  it.each([-1, 1])(
    "shares local volume data and its full source transform through a mirrored x scale of %s",
    async (direction) => {
      const buildFrame = worldMaterials.worldMaterialFrame;
      const frameSpy = vi
        .spyOn(worldMaterials, "worldMaterialFrame")
        .mockImplementation((material, rect) => ({
          ...buildFrame(material, rect),
          points: new Float32Array(0),
          volumes: [
            {
              vertices: new Float32Array([
                0, 0, 0.25, 0.5, 0.5, 0, 0.25, 0.5, 0, 0.25, 0.25, 0.5,
              ]),
              indices: new Uint16Array([0, 1, 2]),
            },
          ],
        }));
      const createField = worldFields.createWorldOcclusion;
      const requests: {
        records: readonly worldFields.Occluder[];
        heightRange: number | undefined;
      }[] = [];
      const fieldSpy = vi
        .spyOn(worldFields, "createWorldOcclusion")
        .mockImplementation((options) => {
          const field = createField(options),
            update = field.update;
          field.update = (records, bounds, heightRange) => {
            requests.push({ records, heightRange });
            update(records, bounds, heightRange);
          };
          return field;
        });
      const f = fixture(),
        source = materialSourceFixture();
      try {
        f.parent.position.set(-128, -128);
        const sprite = new Sprite(source.texture);
        sprite.scale.set(20 * direction, -40);
        sprite.anchor.set(0.5, 1);
        sprite.position.set(20, 30);
        f.parent.addChild(sprite);
        const registration = f.shadows.register(sprite, {
          id: "authored-volume",
          kind: "structure",
          image: "authored-volume-manager.png",
          size: 80,
          x: 20,
          y: 30,
          groundY: 30,
          shadowCaster: "building",
        });
        await registration.ready;
        f.shadows.update(worldSunlight(), { minX: -256, maxX: 0, minY: -256, maxY: 0 });
        const request = requests.find(({ records }) => records.length > 0);
        expect(request?.heightRange).toBe(128);
        const occluder = request?.records[0];
        expect(occluder?.points).toHaveLength(0);
        expect(Array.from(occluder?.volumes?.[0]?.vertices ?? [])).toEqual([
          0, 0, 0.25, 0.5, 0.5, 0, 0.25, 0.5, 0, 0.25, 0.25, 0.5,
        ]);
        expect(Array.from(occluder?.transform ?? [])).toEqual([
          40 * direction,
          expect.closeTo(0),
          expect.closeTo(0),
          -80,
          -108 - 20 * direction,
          -18,
        ]);
        registration();
      } finally {
        f.dispose();
        source.dispose();
        fieldSpy.mockRestore();
        frameSpy.mockRestore();
      }
    },
  );

  it("keeps receivers, casters and the building light aligned through fractional movement and retains a still pose", async () => {
    const buildFrame = worldMaterials.worldMaterialFrame;
    const shared = [
      {
        vertices: new Float32Array([0, 0, 0, 0.5, 1, 0, 0, 0.5, 0, 1, 0, 0.5]),
        indices: new Uint16Array([0, 1, 2]),
      },
    ];
    let frame: ReturnType<typeof buildFrame> | undefined;
    const frameSpy = vi.spyOn(worldMaterials, "worldMaterialFrame").mockImplementation(
      (material, rect) =>
        (frame ??= {
          ...buildFrame(material, rect),
          points: new Float32Array(),
          volumes: shared,
          emitters: [{ x: 0.5, y: 0.5, height: 0.5 }],
        }),
    );
    const createField = worldFields.createWorldOcclusion;
    const requests: worldFields.Occluder[][] = [];
    const fieldSpy = vi
      .spyOn(worldFields, "createWorldOcclusion")
      .mockImplementation((options) => {
        const field = createField(options),
          update = field.update;
        field.update = (records, bounds, range) => {
          if (records.length) requests.push([...records]);
          update(records, bounds, range);
        };
        return field;
      });
    const f = fixture(),
      source = materialSourceFixture();
    try {
      const sprite = new Sprite(source.texture);
      sprite.scale.set(20, -20);
      sprite.position.set(40.126, 40);
      f.parent.addChild(sprite);
      f.world.scale.set(4.21875, -4.21875);
      f.world.y = 600;
      const registration = f.shadows.register(sprite, {
        id: "fractional-motion",
        kind: "structure",
        image: "fractional-caster-motion.png",
        size: 40,
        x: 40,
        y: 40,
        groundY: 40,
        shadowCaster: "building",
      });
      await registration.ready;
      f.shadows.update(worldSunlight(), viewport);
      const meshes = f.render.mock.calls.flatMap(([call]) => call.container.children);
      const sun = meshes.find(
        (mesh) => mesh.shader?.resources?.object?.uniforms?.uObject,
      );
      const receiver = meshes.find((mesh) => mesh.geometry?.attributes?.aData);
      const point = meshes.find((mesh) => mesh.geometry?.attributes?.aLight);
      let previous = requests.at(-1)?.[0];
      for (const x of [40.374, 40.376]) {
        sprite.x = x;
        f.shadows.update(worldSunlight(), viewport);
        const current = requests.at(-1)?.[0];
        const expected = Math.fround(x);
        expect(current).not.toBe(previous);
        expect(current?.transform?.[4]).toBe(expected);
        expect(sun.shader.resources.object.uniforms.uObject[2]).toBe(expected);
        expect(receiver.geometry.getBuffer("aPosition").data[0]).toBe(expected);
        expect(
          Array.from(point.geometry.getBuffer("aPosition").data.slice(2, 5)),
        ).toEqual([Math.fround(x + 20), -5, 22]);
        const draws = f.render.mock.calls.length;
        f.shadows.update(worldSunlight(), viewport);
        expect(f.render).toHaveBeenCalledTimes(draws);
        expect(requests.at(-1)?.[0]).toBe(current);
        previous = current;
      }
      registration();
    } finally {
      f.dispose();
      source.dispose();
      fieldSpy.mockRestore();
      frameSpy.mockRestore();
    }
  });

  it("registers buildings without assigning receivers to masked location pins", async () => {
    const f = fixture(),
      source = materialSourceFixture();
    const mask = vi
      .spyOn(maskedTextures, "acquireMaskedTexture")
      .mockImplementation(() => ({
        resource: Promise.resolve(source.texture),
        release() {},
      }));
    const register = vi.spyOn(f.shadows, "register");
    try {
      const game = {
        ...f.game,
        signal: new AbortController().signal,
        isDisposed: () => false,
      };
      const base = {
        image: "receiver-body-ui-exclusion.png",
        size: 20,
        x: 40,
        y: 40,
        groundY: 0,
      };
      const art = await createWorldSprites(
        game,
        [
          { ...base, id: "body", kind: "structure", shadowCaster: "building" },
          { ...base, id: "pin", kind: "questStructure", mask: "receiver-pin-mask.png" },
        ],
        f.shadows,
      );
      f.parent.addChild(art.container);
      expect(art.entries).toHaveLength(2);
      expect(register.mock.calls.map(([, description]) => description.id)).toEqual([
        "body",
      ]);
      f.shadows.update(worldSunlight(), viewport);
      const receiverLayer = f.render.mock.calls[1]?.[0]?.container;
      expect(receiverLayer.children).toHaveLength(1);
      const geometry = receiverLayer.children[0].geometry as Geometry;
      expect(
        geometry.getBuffer("aPosition").data.byteLength /
          (geometry.getAttribute("aPosition").stride ?? 1),
      ).toBe(6);
    } finally {
      f.dispose();
      register.mockRestore();
      mask.mockRestore();
      source.dispose();
    }
  });
  it.skipIf(!worldArtDirectory)(
    "receives authored stock rock heights and normals without adding sun/local occluders or lights",
    async () => {
      const f = fixture();
      const surfaces = vi
        .spyOn(globalThis, "fetch")
        .mockImplementation(
          async () =>
            new Response(
              readFileSync(worldArtFile("biome-scenery.surfaces.json"), "utf8"),
            ),
        );
      const decoded = await Promise.all(
        ["biome-scenery.webp", "biome-scenery.material.png"].map(async (name) => {
          const { data, info } = await sharp(worldArtFile(name))
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          return new Texture({
            source: new BufferImageSource({
              resource: new Uint8Array(data),
              width: info.width,
              height: info.height,
              format: "rgba8unorm",
            }),
          });
        }),
      );
      // Fixture-owned atlas sources preserve real dimensions independently of shared scene image leases.
      const assets = vi
        .spyOn(sceneAssets, "createSceneAssets")
        .mockImplementation(() => ({
          texture: async (path) =>
            decoded[
              path === worldAssetSource("/world-art/biome-scenery.webp")!.material
                ? 1
                : 0
            ]!,
          dispose() {},
        }));
      let drawn: Uint8Array = new Uint8Array();
      const canvasContext = {
        drawImage: (pixels: Uint8Array) => {
          drawn = pixels;
        },
        getImageData: () => ({ data: drawn }),
      } as unknown as CanvasRenderingContext2D;
      const context = vi
        .spyOn(HTMLCanvasElement.prototype, "getContext")
        .mockImplementation(((kind: string) =>
          kind === "2d" ? canvasContext : null) as HTMLCanvasElement["getContext"]);
      // Keep the rock above the screen-space cutoff for detailed ground lighting.
      const tile = { col: 1, row: 1, x: 10, y: 10, width: 80, height: 80 };
      try {
        const descriptions = sectorSpriteDescriptions({
          grid: { getHex: () => tile } as never,
          map: {
            sector: 1,
            objects: [
              { id: "rock", type: "decoration", x: 1, y: 1, assetKey: "rock.grey" },
            ],
          } as NormalizedSectorMap,
          decorations: DECORATION_ASSETS_BY_KEY,
          structures: [],
          wall: null,
          lightLayout: false,
        });
        expect(descriptions[0]).toMatchObject({
          image: "/world-art/biome-scenery.webp",
          shadow: 0,
        });
        expect(descriptions[0]?.shadowCaster).toBeUndefined();
        const game = {
          ...f.game,
          signal: new AbortController().signal,
          isDisposed: () => false,
        };
        const register = vi.spyOn(f.shadows, "register");
        const art = await createWorldSprites(game, descriptions, f.shadows);
        f.parent.addChild(art.container);
        expect(register).toHaveBeenCalledTimes(1);
        f.shadows.update(worldSunlight(), viewport);
        const receiverLayer = f.render.mock.calls[1]?.[0]?.container;
        expect(receiverLayer.children).toHaveLength(1);
        const mesh = receiverLayer.children[0];
        const material = mesh.shader.resources.uMaterial0 as BufferImageSource;
        const pixels = material.resource as Uint8Array;
        const frame = descriptions[0]!.frame!;
        const normals = new Set<number>();
        const surfaces = new Set<number>();
        const heights: number[] = [];
        for (let y = Math.ceil(frame.y); y < frame.y + frame.height; y++)
          for (let x = Math.ceil(frame.x); x < frame.x + frame.width; x++) {
            const i = (y * material.pixelWidth + x) * 4;
            if (!(pixels[i + 3] ?? 0) || !(pixels[i + 2] ?? 0)) continue;
            surfaces.add((pixels[i] ?? 0) & 3);
            heights.push(pixels[i + 2] ?? 0);
            normals.add(((pixels[i] ?? 0) << 8) | (pixels[i + 1] ?? 0));
          }
        expect(Math.max(...heights)).toBeGreaterThan(0);
        expect(normals.size).toBeGreaterThan(1);
        expect([...surfaces]).toEqual([1]);
        const sunLayers = f.render.mock.calls
          .slice(2, 4)
          .map(([call]) => call.container);
        expect(sunLayers.map((layer) => layer.children.length)).toEqual([0, 0]);
        const resources = f.shadows.container.filters![0]!.resources;
        for (const key of ["uStaticField", "uDynamicField"])
          expect(
            ((resources[key] as BufferImageSource).resource as Uint8Array).some(
              (value) => value !== 0,
            ),
          ).toBe(false);
        const pointLayer = f.render.mock.calls.at(-1)?.[0]?.container;
        expect(
          pointLayer.children[0].geometry.getBuffer("aPosition").data,
        ).toHaveLength(0);
        const draws = f.render.mock.calls.length;
        f.shadows.update(worldSunlight(), viewport);
        expect(f.render).toHaveBeenCalledTimes(draws);
        art.entries[0]!.sprite.x += 4;
        f.shadows.update(worldSunlight(), viewport);
        expect(
          f.render.mock.calls.filter(([call]) => call.container === receiverLayer),
        ).toHaveLength(2);
        expect(sunLayers.map((layer) => layer.children.length)).toEqual([0, 0]);
        art.dispose();
        f.shadows.update(worldSunlight(), viewport);
        expect(receiverLayer.children).toHaveLength(0);
      } finally {
        f.dispose();
        context.mockRestore();
        assets.mockRestore();
        surfaces.mockRestore();
        for (const texture of decoded) texture.destroy(true);
      }
    },
  );
  it("keeps the physical filter viewport in world units at phone and desktop scales", () => {
    const f = fixture();
    f.world.position.set(100, 400);
    f.world.scale.set(0.5, -0.5);
    f.shadows.update(worldSunlight(), viewport);
    expect(f.shadows.container.filterArea).toMatchObject({
      x: -200,
      y: -400,
      width: 1600,
      height: 1200,
    });
    f.world.scale.set(2, -2);
    f.shadows.update(worldSunlight(), viewport);
    expect(f.shadows.container.filterArea).toMatchObject({
      x: -50,
      y: -100,
      width: 400,
      height: 300,
    });
    f.dispose();
  });

  it.each([false, true])(
    "draws ground-cover receivers below buildings regardless of foot order (instanced: %s)",
    async (instanced) => {
      const f = fixture(instanced),
        source = materialSourceFixture();
      const building = new Sprite(source.texture),
        prop = new Sprite(source.texture);
      const releases: ReturnType<typeof f.shadows.register>[] = [];
      try {
        building.position.set(40, 40);
        building.width = building.height = 20;
        building.zIndex = -100;
        prop.position.set(40, 40);
        prop.width = prop.height = 40;
        prop.zIndex = 100;
        f.parent.addChild(building, prop);
        releases.push(
          f.shadows.register(building, {
            id: "ground-order-building",
            kind: "structure",
            image: "ground-order-building.png",
            size: 20,
            x: 40,
            y: 40,
            groundY: 100,
            shadowCaster: "building",
          }),
          f.shadows.register(prop, {
            id: "ground-order-prop",
            kind: "decoration",
            image: "ground-order-prop.png",
            size: 40,
            x: 40,
            y: 40,
            groundY: -100,
            small: true,
          }),
        );
        await Promise.all(releases.map((release) => release.ready));
        f.shadows.update(worldSunlight(), viewport);
        const layer = f.render.mock.calls.find(([call]) =>
          call.container.children.some(
            (child: Mesh) => !!child.shader?.resources.uMaterial0,
          ),
        )![0].container;
        const heights = layer.children.flatMap((mesh: { geometry: Geometry }) => {
          const attribute = mesh.geometry.getAttribute("aData");
          const stride = attribute.stride! / Float32Array.BYTES_PER_ELEMENT;
          const offset = attribute.offset! / Float32Array.BYTES_PER_ELEMENT;
          return Array.from(mesh.geometry.getBuffer("aData").data).filter(
            (_, index) => index % stride === offset,
          );
        });
        expect(heights).toEqual(
          instanced ? [40, 20] : [...Array(6).fill(40), ...Array(6).fill(20)],
        );
      } finally {
        for (const release of releases) release();
        f.dispose();
        source.dispose();
      }
    },
  );

  it("keeps a faded foreground prop from replacing the building's receiver and refreshes opacity changes", async () => {
    const f = fixture(),
      source = materialSourceFixture();
    const building = new Sprite(source.texture),
      prop = new Sprite(source.texture);
    const releases: ReturnType<typeof f.shadows.register>[] = [];
    try {
      building.position.set(40, 40);
      building.width = building.height = 20;
      building.zIndex = 1;
      prop.position.set(40, 40);
      prop.width = prop.height = 40;
      prop.zIndex = 2;
      prop.alpha = 0.5;
      f.parent.addChild(building, prop);
      releases.push(
        f.shadows.register(building, {
          id: "building",
          kind: "structure",
          image: "receiver-opacity-building.png",
          size: 20,
          x: 40,
          y: 40,
          groundY: 0,
          shadowCaster: "building",
        }),
        f.shadows.register(prop, {
          id: "prop",
          kind: "decoration",
          image: "receiver-opacity-prop.png",
          size: 40,
          x: 40,
          y: 40,
          groundY: 0,
          shadowCaster: "building",
        }),
      );
      await Promise.all(releases.map((release) => release.ready));
      f.shadows.update(worldSunlight(), viewport);
      const layer = f.render.mock.calls[1]?.[0]?.container;
      const heights = () =>
        layer.children.flatMap((mesh: { geometry: Geometry }) => {
          const attribute = mesh.geometry.getAttribute("aData");
          const stride = (attribute.stride ?? 0) / Float32Array.BYTES_PER_ELEMENT;
          const offset = (attribute.offset ?? 0) / Float32Array.BYTES_PER_ELEMENT;
          return Array.from(mesh.geometry.getBuffer("aData").data).filter(
            (_, index) => index % stride === offset,
          );
        });
      expect(heights()).toEqual(Array(6).fill(20));
      const draws = f.render.mock.calls.length;
      prop.alpha = 1;
      f.shadows.update(worldSunlight(), viewport);
      expect(f.render.mock.calls.length).toBeGreaterThan(draws);
      expect(heights()).toEqual([...Array(6).fill(20), ...Array(6).fill(40)]);
      prop.alpha = 0.5;
      f.shadows.update(worldSunlight(), viewport);
      expect(heights()).toEqual(Array(6).fill(20));
    } finally {
      for (const release of releases) release();
      f.dispose();
      source.dispose();
    }
  });
  it.each([false, true])(
    "retains material batches and fixed buffers when a building moves (instanced: %s)",
    async (instanced) => {
      const f = fixture(instanced),
        source = materialSourceFixture();
      const sprites = Array.from({ length: 18 }, (_, index) => {
        const sprite = new Sprite(source.texture);
        sprite.position.set(4 + index * 4, 40);
        sprite.width = sprite.height = 20;
        sprite.zIndex = index;
        f.parent.addChild(sprite);
        return sprite;
      });
      const registrations = sprites.map((sprite, index) =>
        f.shadows.register(sprite, {
          id: `cross-batch:${index}`,
          kind: "structure",
          image: `cross-batch-${instanced}-${index}.png`,
          size: 20,
          x: sprite.x,
          y: sprite.y,
          groundY: 0,
          shadowCaster: "building",
        }),
      );
      try {
        await Promise.all(registrations.map((r) => r.ready));
        f.shadows.update(worldSunlight(), viewport);
        const layer = f.render.mock.calls[1]![0]!.container as Container,
          before = layer.children.slice() as Mesh<Geometry>[];
        expect(before).toHaveLength(3);
        const attribute = instanced ? "aObjectX" : "aPosition";
        const moving = before[0]!.geometry.getBuffer(attribute),
          movingData = moving.data,
          movingSnapshot = Array.from(moving.data);
        const fixed = before.slice(1).map((mesh) => ({
          mesh,
          buffer: mesh.geometry.getBuffer(attribute),
          data: mesh.geometry.getBuffer(attribute).data,
        }));
        const uploads = fixed.map(({ buffer }) => vi.spyOn(buffer, "update"));
        sprites[0]!.x += 0.5;
        f.shadows.update(worldSunlight(), viewport);
        expect(layer.children).toEqual(before);
        expect(moving.data).toBe(movingData);
        const translated = movingSnapshot.slice();
        for (
          let vertex = 0;
          vertex < (instanced ? 28 : 120);
          vertex += instanced ? 28 : 20
        )
          translated[vertex + (instanced ? 2 : 0)]! += 0.5;
        expect(Array.from(moving.data)).toEqual(translated);
        for (const [index, record] of fixed.entries()) {
          expect(record.mesh.geometry.getBuffer(attribute)).toBe(record.buffer);
          expect(record.buffer.data).toBe(record.data);
          expect(uploads[index]).not.toHaveBeenCalled();
        }
      } finally {
        registrations.forEach((r) => r());
        f.dispose();
        source.dispose();
      }
    },
  );

  it("retains receiver poses during local camera travel and rebases distant views coherently", async () => {
    const f = fixture(),
      source = materialSourceFixture();
    const sprite = new Sprite(source.texture);
    sprite.position.set(0, 40);
    sprite.width = 2400;
    sprite.height = 40;
    f.parent.addChild(sprite);
    const release = f.shadows.register(sprite, {
      id: "wide-wall",
      kind: "decoration",
      image: "wide-wall.png",
      size: 40,
      x: 0,
      y: 40,
      groundY: 0,
      shadowCaster: "building",
    });
    try {
      await release.ready;
      f.shadows.update(worldSunlight(), viewport);
      const layer = f.render.mock.calls[1]![0]!.container;
      const mesh = layer.children[0],
        buffer = mesh.geometry.getBuffer("aPosition");
      const upload = vi.spyOn(buffer, "update");
      const initialProjection =
        buffer.data[0] - mesh.shader.resources.view.uniforms.uViewport[0];
      for (const x of [200, 0, 200]) {
        f.shadows.update(worldSunlight(), { ...viewport, minX: x, maxX: x + 100 });
        expect(buffer).toBe(mesh.geometry.getBuffer("aPosition"));
        expect(upload).not.toHaveBeenCalled();
        expect(
          buffer.data[0] - mesh.shader.resources.view.uniforms.uViewport[0],
        ).toBeCloseTo(initialProjection - x);
      }
      f.shadows.update(worldSunlight(), { ...viewport, minX: 1200, maxX: 1300 });
      expect(upload).toHaveBeenCalledTimes(1);
      expect(
        buffer.data[0] - mesh.shader.resources.view.uniforms.uViewport[0],
      ).toBeCloseTo(initialProjection - 1200);
      f.shadows.update(worldSunlight(), { ...viewport, minX: 1400, maxX: 1500 });
      expect(upload).toHaveBeenCalledTimes(1);
      expect(
        buffer.data[0] - mesh.shader.resources.view.uniforms.uViewport[0],
      ).toBeCloseTo(initialProjection - 1400);
    } finally {
      release();
      f.dispose();
      source.dispose();
    }
  });
  it("retains offscreen caster batches while their shadows can reach the viewport", async () => {
    const f = fixture(),
      source = materialSourceFixture();
    const sprite = new Sprite(source.texture);
    sprite.position.set(-365, 40);
    sprite.width = 20;
    sprite.height = 80;
    f.parent.addChild(sprite);
    const release = f.shadows.register(sprite, {
      id: "sunward-tree",
      kind: "decoration",
      image: "sunward-tree.png",
      size: 80,
      x: -365,
      y: 40,
      groundY: 0,
      shadowCaster: "building",
    });
    try {
      await release.ready;
      const sunlight = { x: -1, y: 0, z: 0.1, day: 1 };
      f.shadows.update(sunlight, { ...viewport, minX: 30, maxX: 130 });
      const layer = f.render.mock.calls.find(([call]) =>
        call.container.children.some(
          (mesh: { geometry?: Geometry }) =>
            mesh.geometry?.attributes.aPosition?.stride === 24,
        ),
      )![0]!.container;
      const draws = () =>
        f.render.mock.calls.filter(([call]) => call.container === layer).length;
      const initial = draws();
      expect(layer.children).toHaveLength(1);
      f.shadows.update(sunlight, { ...viewport, minX: 35, maxX: 135 });
      expect(draws()).toBe(initial);
      expect(layer.children).toHaveLength(1);
      f.shadows.update(sunlight, { ...viewport, minX: 45, maxX: 145 });
      expect(layer.children).toHaveLength(0);
      f.shadows.update(sunlight, { ...viewport, minX: 30, maxX: 130 });
      expect(layer.children).toHaveLength(1);
    } finally {
      release();
      f.dispose();
      source.dispose();
    }
  });
  it("tracks a dragged building and its parent through movement and visibility changes", async () => {
    const source = materialSourceFixture(),
      f = fixture();
    const sprite = new Sprite(source.texture);
    sprite.position.set(40, 40);
    sprite.width = sprite.height = 20;
    f.parent.addChild(sprite);
    const release = f.shadows.register(sprite, {
      id: "building",
      kind: "structure",
      image: "scenery-pose.png",
      size: 20,
      x: sprite.x,
      y: sprite.y,
      groundY: 0,
      shadowCaster: "building",
    });
    try {
      await release.ready;
      f.shadows.update(worldSunlight(), viewport);
      const layer = f.render.mock.calls[1]![0]!.container as Container;
      const receiverX = () =>
        (layer.children[0] as Mesh<Geometry>).geometry.getBuffer("aPosition").data[0]!;
      const start = receiverX();
      sprite.x += 1.125;
      f.shadows.invalidate();
      f.shadows.update(worldSunlight(), viewport);
      expect(receiverX()).toBeCloseTo(start + 1.125);
      f.parent.visible = false;
      f.shadows.update(worldSunlight(), viewport);
      expect(layer.children).toHaveLength(0);
      f.parent.visible = true;
      f.parent.x = 10.25;
      f.shadows.update(worldSunlight(), viewport);
      expect(receiverX()).toBeCloseTo(start + 1.125 + 10.25);
    } finally {
      release();
      f.dispose();
      source.dispose();
    }
  });
  it("retains unchanged receiver/light passes and refreshes them after context restoration", () => {
    const f = fixture();
    f.shadows.update(worldSunlight(), viewport);
    const first = f.render.mock.calls.length;
    expect(first).toBeGreaterThan(0);
    f.shadows.update(worldSunlight(), viewport);
    expect(f.render).toHaveBeenCalledTimes(first);
    f.restore();
    f.shadows.update(worldSunlight(), viewport);
    expect(f.render.mock.calls.length).toBeGreaterThan(first);
    f.dispose();
  });
  it("retains terrain elevation and follows its translated or hidden owner", () => {
    const f = fixture();
    const release = f.shadows.registerTerrain(f.parent, f.terrain);
    f.shadows.update(worldSunlight(), viewport);
    const layer = f.render.mock.calls[0]?.[0]?.container as Container;
    const mesh = layer.children[0] as unknown as {
      geometry: { getBuffer: (name: string) => { data: Float32Array } };
      visible: boolean;
      destroyed: boolean;
    };
    expect(Array.from(mesh.geometry.getBuffer("aPosition").data)).toEqual([
      0, 0, -4, 10, 0, -4, 0, 10, -4,
    ]);
    f.parent.position.set(8, 12);
    f.shadows.update(worldSunlight(), viewport);
    expect(Array.from(mesh.geometry.getBuffer("aPosition").data)).toEqual([
      8, 12, -4, 18, 12, -4, 8, 22, -4,
    ]);
    f.parent.visible = false;
    f.shadows.update(worldSunlight(), viewport);
    expect(mesh.visible).toBe(false);
    release();
    release();
    f.shadows.update(worldSunlight(), viewport);
    expect(mesh.geometry.getBuffer("aPosition").data).toHaveLength(0);
    expect(mesh.destroyed).toBe(false);
    f.dispose();
    expect(mesh.destroyed).toBe(true);
  });
  it("batches translated terrain regions while retaining camera-independent vertices and independent disposal", () => {
    const f = fixture(),
      other = new Container();
    other.position.set(-8.125, 12.25);
    f.world.addChild(other);
    const releases = [
      f.shadows.registerTerrain(f.parent, f.terrain),
      f.shadows.registerTerrain(other, f.terrain),
    ];
    try {
      f.shadows.update(worldSunlight(), viewport);
      const layer = f.render.mock.calls[0]![0]!.container as Container;
      expect(layer.children).toHaveLength(1);
      const mesh = layer.children[0] as unknown as {
        geometry: {
          getBuffer: (name: string) => { data: Float32Array; update: () => void };
        };
        visible: boolean;
        destroyed: boolean;
      };
      const buffer = mesh.geometry.getBuffer("aPosition"),
        original = buffer.data;
      expect(Array.from(original)).toEqual([
        0, 0, -4, 10, 0, -4, 0, 10, -4, -8.125, 12.25, -4, 1.875, 12.25, -4, -8.125,
        22.25, -4,
      ]);
      const upload = vi.spyOn(buffer, "update");
      f.shadows.update(worldSunlight(), {
        minX: 0.25,
        minY: 0.25,
        maxX: 100.25,
        maxY: 100.25,
      });
      expect(buffer.data).toBe(original);
      expect(upload).not.toHaveBeenCalled();
      releases[0]!();
      f.shadows.update(worldSunlight(), viewport);
      expect(Array.from(buffer.data)).toEqual([
        -8.125, 12.25, -4, 1.875, 12.25, -4, -8.125, 22.25, -4,
      ]);
      expect(mesh.destroyed).toBe(false);
      expect(mesh.visible).toBe(true);
      releases[1]!();
      f.shadows.update(worldSunlight(), viewport);
      expect(mesh.visible).toBe(false);
      expect(buffer.data).toHaveLength(0);
    } finally {
      releases.forEach((release) => release());
      f.dispose();
    }
  });
  it("releases the lighting container once and ignores updates after disposal", () => {
    const f = fixture();
    const release = f.shadows.registerTerrain(f.parent, f.terrain);
    f.shadows.update(worldSunlight(), viewport);
    f.dispose();
    f.dispose();
    expect(f.shadows.container.destroyed).toBe(true);
    const draws = f.render.mock.calls.length;
    f.restore();
    f.shadows.update(worldSunlight(), viewport);
    expect(f.render).toHaveBeenCalledTimes(draws);
    expect(() => {
      release();
      release();
    }).not.toThrow();
  });
});
