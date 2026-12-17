import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  Assets,
  BitmapText,
  Container,
  DOMAdapter,
  type Graphics,
  Texture,
  UniformGroup,
} from "pixi.js";
import type { GameAsset } from "@/drizzle/schema";
import * as combatActions from "@/libs/combat/actions";
import { COMBAT_SECONDS } from "@/libs/combat/constants";
import type { GroundEffect } from "@/libs/combat/types";
import { hexGridHeightRatio } from "@/libs/hexgrid";
import * as terrainPrimitive from "@/libs/rendering/primitives/terrain";
import type { GameFrame, GameRenderer } from "@/libs/rendering/runtime";
import * as runtime from "@/libs/rendering/runtime";
import type { CombatPresented } from "@/libs/rendering/scenes/combat";
import {
  type CombatSceneSnapshot,
  createCombatScene,
} from "@/libs/rendering/scenes/combat";
import * as combatActors from "@/libs/rendering/scenes/combatActors";
import * as combatEffects from "@/libs/rendering/scenes/combatEffects";
import * as combatPlayback from "@/libs/rendering/scenes/combatPlayback";
import * as combatTerrain from "@/libs/rendering/scenes/combatTerrain";
import { DEFAULT_VISUAL_EFFECTS } from "@/libs/visualEffects";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import { deferred } from "../../setup/deferred";

const HELD_AVATAR = "https://example.com/held-fighter.png";
const cleanups: (() => void)[] = [];
let sequence = 0;
beforeEach(() => {
  vi.spyOn(Assets, "unload").mockResolvedValue(undefined);
  vi.spyOn(DOMAdapter.get(), "getCanvasRenderingContext2D").mockReturnValue(
    function canvasContext() {} as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        scale() {},
        createLinearGradient: () => ({ addColorStop() {} }),
        createRadialGradient: () => ({ addColorStop() {} }),
        fillRect() {},
        fillText() {},
        strokeText() {},
        measureText: (text: string) => ({
          width: text.length * 12,
          actualBoundingBoxAscent: 24,
          actualBoundingBoxDescent: 6,
          fontBoundingBoxAscent: 24,
          fontBoundingBoxDescent: 6,
        }),
      }) as never,
  );
});
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});

/** Starts a scene against a GPU-free renderer whose fighter artwork is held until released. */
const start = (
  extra: {
    groundEffects?: GroundEffect[];
    assets?: GameAsset[];
    surface?: "combat" | "battlefield-preview";
    interactive?: boolean;
    onPresent?: (presented: CombatPresented) => void;
    onInvalidateReady?: (invalidate: () => void) => void;
  } = {},
) => {
  const fighterArt = deferred<Texture>();
  vi.spyOn(Assets, "load").mockImplementation(async (input) =>
    JSON.stringify(input).includes("held-fighter") ? fighterArt.promise : Texture.WHITE,
  );
  const user = makeBattleUser("startup-user", {
    isAi: true,
    isOriginal: true,
    avatar: `${HELD_AVATAR}?fixture=${sequence++}`,
    longitude: 6,
    latitude: 5,
  });
  const made = makeCompleteBattle({
    usersState: [user],
    width: 12,
    height: 10,
    background: "ground",
    groundEffects: extra.groundEffects ?? [],
  });
  const battle = {
    ...made,
    extraState: {
      ...made.extraState,
      textureAssets: (extra.assets ?? []).map((asset) => asset.id),
    },
  };
  let snapshot = {
    battle,
    userId: user.userId,
    actions: [],
    timeDiff: 0,
    assets: [],
    requestedIds: new Set(),
    active: true,
    sound: false,
    volume: 0,
    showGridNumbers: false,
    showHexOutlines: false,
    inspect: true,
  } as unknown as CombatSceneSnapshot;
  const height = 390 * hexGridHeightRatio(12, 10);
  const canvas = document.createElement("canvas");
  canvas.getBoundingClientRect = () => new DOMRect(0, 0, 390, height);
  const owned = new Set<() => void>();
  let update: ((frame: GameFrame) => void) | null = null;
  let disposed = false;
  const game = {
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    stage: new Container(),
    canvas,
    signal: new AbortController().signal,
    animation: new UniformGroup({ uTime: { value: 0, type: "f32" } }),
    renderer: { width: 390, height, render: vi.fn() },
    assets: { texture: async () => Texture.WHITE },
    own: (callback: () => void) => owned.add(callback),
    disown: (callback: () => void) => owned.delete(callback),
    isDisposed: () => disposed,
    invalidate() {},
    setAnimating() {},
    setUpdate: (callback: (frame: GameFrame) => void) => {
      update = callback;
    },
    setResize: (callback: (width: number, height: number) => void) =>
      callback(390, height),
    listen: () => {},
    dispose: () => {
      if (disposed) return;
      disposed = true;
      game.stage.destroy({ children: true });
      for (const callback of owned) callback();
    },
  } as unknown as GameRenderer;
  cleanups.push(game.dispose);
  vi.spyOn(runtime, "createGameRenderer").mockResolvedValue(game);
  let resolved = false;
  const scene = createCombatScene({
    mount: document.createElement("div"),
    signal: game.signal,
    onError: vi.fn(),
    getSnapshot: () => snapshot,
    onTap: vi.fn(),
    onHover: vi.fn(),
    onZoom: vi.fn(),
    onPresent: extra.onPresent,
    onInvalidateReady: extra.onInvalidateReady,
    play() {},
    initialZoom: 1,
    lightLayout: true,
    seed: "startup-seed",
    surface: extra.surface,
    interactive: extra.interactive,
  }).then((instance) => {
    resolved = true;
    cleanups.push(instance.dispose);
    return instance;
  });
  let now = 0;
  const tick = () => {
    now += 1000 / 60;
    update?.({ now, delta: 1 / 60, reducedMotion: false });
  };
  return {
    game,
    scene,
    fighterArt,
    tick,
    isResolved: () => resolved,
    isDrawing: () => update !== null,
    patchSnapshot: (patch: Partial<CombatSceneSnapshot>) => {
      snapshot = { ...snapshot, ...patch };
    },
    snapshot: () => snapshot,
  };
};

const settle = async () => {
  for (let index = 0; index < 5; index++)
    await new Promise((resolve) => setTimeout(resolve, 0));
};

describe("combat scene startup", () => {
  it.each([undefined, "battlefield-preview"] as const)(
    "selects %s renderer policy independently of disabled input",
    async (surface) => {
      const fixture = start({ interactive: false, surface });
      fixture.fighterArt.resolve(Texture.WHITE);
      await fixture.scene;
      expect(runtime.createGameRenderer).toHaveBeenCalledWith(
        expect.objectContaining({ surface: surface ?? "combat", touchAction: "auto" }),
      );
    },
  );

  it("shows the same later-wave tombstone after a direct seek and sequential playback", async () => {
    const createActors = vi.spyOn(combatActors, "createCombatActors");
    const fixture = start();
    fixture.fighterArt.resolve(Texture.WHITE);
    const scene = await fixture.scene;
    fixture.tick();
    const actors = createActors.mock.results[0]!.value as ReturnType<
      typeof combatActors.createCombatActors
    >;
    const original = fixture.snapshot().battle;
    const later = makeBattleUser("later-wave", {
      isAi: true,
      isOriginal: true,
      longitude: 6,
      latitude: 5,
    });
    const arrived = {
      ...original,
      version: (original.version ?? 0) + 1,
      usersState: [...original.usersState, later],
    } as typeof original;
    const defeated = {
      ...arrived,
      version: arrived.version + 1,
      usersState: [...original.usersState, { ...later, curHealth: 0 }],
    };
    const present = async (battle: typeof original, seek = false) => {
      fixture.patchSnapshot({ battle, active: false });
      if (seek) scene.seek();
      else scene.refresh();
      fixture.tick();
      await actors.ready();
      fixture.tick();
    };
    // Live catch-up keeps its first-sighting guard for fighters already defeated.
    await present(defeated);
    expect(actors.container.getChildByLabel(later.userId)).toBeNull();
    await present(arrived);
    await present(defeated);
    const tombstone = () =>
      actors.container
        .getChildByLabel(later.userId)
        ?.getChildByLabel("tombstone", true);
    expect(tombstone()?.visible).toBe(true);
    const position = actors.position(later.userId)?.clone();

    await present(original, true);
    expect(actors.container.getChildByLabel(later.userId)).toBeNull();
    await present(defeated, true);
    expect(tombstone()?.visible).toBe(true);
    expect(actors.position(later.userId)).toMatchObject({
      x: position?.x,
      y: position?.y,
    });
    expect(actors.isAnimating()).toBe(false);
  });

  it("seeks in place without movement or strike cues, then resumes animated movement", async () => {
    const createActors = vi.spyOn(combatActors, "createCombatActors");
    const fixture = start();
    fixture.fighterArt.resolve(Texture.WHITE);
    const scene = await fixture.scene;
    fixture.tick();
    const actors = createActors.mock.results[0]!.value as ReturnType<
      typeof combatActors.createCombatActors
    >;
    const original = fixture.snapshot().battle;
    const user = original.usersState[0]!;
    const moved = {
      ...original,
      version: original.version + 1,
      usersState: [
        {
          ...user,
          longitude: 8,
          curHealth: user.curHealth / 2,
          spriteAction: {
            id: "seek-strike",
            animation: "slash",
            longitude: 7,
            latitude: 5,
          },
        },
      ],
    } as typeof original;
    fixture.patchSnapshot({ battle: moved, active: false });
    scene.seek();
    fixture.tick();
    const target = scene.grid.getHex({ col: 8, row: user.latitude })!;
    expect(actors.position(user.userId)).toMatchObject({
      x: -target.center.x,
      y: -target.center.y,
    });
    expect(actors.cue(user.userId, "seek-strike")).toBe(1);
    expect(actors.isAnimating()).toBe(false);
    const canvas = scene.canvas;
    // Rewind and restart also reconcile on this scene, even while playback is enabled.
    fixture.patchSnapshot({ battle: original, active: true });
    scene.seek();
    fixture.tick();
    const startTile = scene.grid.getHex({ col: user.longitude, row: user.latitude })!;
    expect(actors.position(user.userId)).toMatchObject({
      x: -startTile.center.x,
      y: -startTile.center.y,
    });
    fixture.patchSnapshot({
      battle: {
        ...moved,
        usersState: [{ ...moved.usersState[0]!, curHealth: user.curHealth }],
      },
    });
    scene.refresh();
    fixture.tick();
    expect(actors.position(user.userId)?.x).not.toBe(-target.center.x);
    expect(actors.position(user.userId)?.x).not.toBe(-startTile.center.x);
    for (let frame = 0; frame < 300; frame++) fixture.tick();
    expect(actors.position(user.userId)).toMatchObject({
      x: -target.center.x,
      y: -target.center.y,
    });
    expect(scene.canvas).toBe(canvas);
    expect(runtime.createGameRenderer).toHaveBeenCalledTimes(1);
  });

  it("draws the field while fighter artwork loads and resolves once the fighters can be seen", async () => {
    const terrain = vi.spyOn(terrainPrimitive, "createHexTerrain");
    const fixture = start();
    await settle();
    // Terrain draws tinted faces instead of waiting for its images.
    expect(terrain.mock.calls[0]?.[3]).toEqual({ deferTextures: true });
    expect(fixture.isDrawing()).toBe(true);
    expect(fixture.isResolved()).toBe(false);
    fixture.tick();
    const world = fixture.game.stage.children[0] as Container;
    // The first frame positions the camera and shows the fighter's meters before its art.
    expect(world.scale.x).toBeGreaterThan(0);
    expect(world.getChildByLabel("combat-health", true)).not.toBeNull();
    expect(world.getChildByLabel("combat-art", true)?.children).toHaveLength(0);
    fixture.fighterArt.resolve(Texture.WHITE);
    await fixture.scene;
    expect(fixture.isResolved()).toBe(true);
    fixture.tick();
    expect(world.getChildByLabel("combat-art", true)?.children.length).toBeGreaterThan(
      0,
    );
  });

  it.each(["live", "recorded"])(
    "keeps %s effects present at load from replaying their arrival when their assets arrive after the first frames",
    async (kind) => {
      const original = combatEffects.createCombatEffects;
      const phases: boolean[] = [];
      vi.spyOn(combatEffects, "createCombatEffects").mockImplementation((...args) => {
        const effects = original(...args);
        const sync = effects.sync;
        effects.sync = (next, initial = false) => {
          phases.push(initial);
          return sync(next, initial);
        };
        return effects;
      });
      const asset = {
        id: "late-art",
        image: "https://example.com/late-art.png",
      } as GameAsset;
      const present = {
        id: "present-at-load",
        type: "visual",
        longitude: 6,
        latitude: 5,
        power: 100,
        appearAnimation: asset.id,
      } as unknown as GroundEffect;
      const fixture = start({ groundEffects: [present], assets: [asset] });
      if (kind === "recorded") fixture.snapshot().battle.extraState.textureAssets = [];
      await settle();
      fixture.tick();
      fixture.tick();
      // Without the battle's asset names the field draws, but effects wait for them.
      expect(phases).toEqual([]);
      // Visible fighters alone do not release autonomous turns before the active effects sync.
      fixture.fighterArt.resolve(Texture.WHITE);
      await settle();
      expect(fixture.isDrawing()).toBe(true);
      expect(fixture.isResolved()).toBe(false);
      fixture.patchSnapshot({ assets: [asset], requestedIds: new Set([asset.id]) });
      fixture.tick();
      expect(phases).toEqual([true]);
      await fixture.scene;
      expect(fixture.isResolved()).toBe(true);
      fixture.patchSnapshot({ revision: 1 });
      fixture.tick();
      expect(phases).toEqual([true, false]);
    },
  );

  it("builds grid numbers only once a player shows them", async () => {
    const fixture = start();
    await settle();
    fixture.tick();
    const world = fixture.game.stage.children[0] as Container;
    const labels = world.getChildByLabel("combat-grid-labels", true) as Container;
    expect(labels.visible).toBe(false);
    expect(labels.children).toHaveLength(0);
    fixture.patchSnapshot({ showGridNumbers: true });
    fixture.tick();
    const built = labels.children.length;
    expect(labels.visible).toBe(true);
    expect(built).toBe(12 * 10);
    expect(labels.children.every((label) => label instanceof BitmapText)).toBe(true);
    fixture.patchSnapshot({ showGridNumbers: false });
    fixture.tick();
    fixture.patchSnapshot({ showGridNumbers: true });
    fixture.tick();
    expect(labels.children).toHaveLength(built);
  });

  it("settles a seek when the requested IDs arrive without new asset rows", async () => {
    const original = combatEffects.createCombatEffects;
    const phases: boolean[] = [];
    vi.spyOn(combatEffects, "createCombatEffects").mockImplementation((...args) => {
      const effects = original(...args);
      const sync = effects.sync;
      effects.sync = (snapshot, initial = false) => {
        phases.push(initial);
        return sync(snapshot, initial);
      };
      return effects;
    });
    const fixture = start();
    fixture.fighterArt.resolve(Texture.WHITE);
    const scene = await fixture.scene;
    fixture.tick();
    phases.length = 0;
    const battle = structuredClone(fixture.snapshot().battle);
    battle.extraState.textureAssets = ["unknown"];
    fixture.patchSnapshot({ battle });
    scene.seek();
    fixture.tick();
    expect(phases).toEqual([true]);
    fixture.patchSnapshot({ requestedIds: new Set(["unknown"]) });
    fixture.tick();
    expect(phases).toEqual([true, true]);
    fixture.patchSnapshot({ battle: { ...battle, version: battle.version + 1 } });
    fixture.tick();
    expect(phases.at(-1)).toBe(false);
  });

  it("loads static and looping replay artwork after a tail fetch without replacing existing effects", async () => {
    const original = combatEffects.createCombatEffects;
    let layer: ReturnType<typeof original> | undefined;
    vi.spyOn(combatEffects, "createCombatEffects").mockImplementation((...args) => {
      layer = original(...args);
      return layer;
    });
    const fixture = start();
    fixture.fighterArt.resolve(Texture.WHITE);
    const scene = await fixture.scene;
    const asset = {
      id: "loop",
      image: "https://example.com/tail-loop.png",
      frames: 1,
      speed: 100,
    } as GameAsset;
    const staticArt = {
      ...asset,
      id: "static",
      image: "https://example.com/tail-static.png",
    };
    const effect = {
      id: "late-effect",
      type: "visual",
      longitude: 6,
      latitude: 5,
      power: 100,
      staticAnimation: asset.id,
      staticAssetPath: staticArt.id,
    } as GroundEffect;
    const before = fixture.snapshot().battle;
    fixture.patchSnapshot({
      active: false,
      battle: { ...before, version: before.version + 1, groundEffects: [effect] },
    });
    scene.refresh();
    fixture.tick();
    expect(layer?.container.children).toHaveLength(0);
    fixture.patchSnapshot({
      assets: [asset, staticArt],
      requestedIds: new Set([asset.id, staticArt.id]),
    });
    scene.refresh();
    fixture.tick();
    await settle();
    fixture.tick();
    const root = layer?.container.getChildByLabel(effect.id);
    expect(root?.children).toHaveLength(1);
    expect(layer?.ground.children).toHaveLength(1);
    const later = {
      ...effect,
      id: "another-effect",
      staticAnimation: "second-loop",
      staticAssetPath: "",
    };
    fixture.patchSnapshot({
      battle: {
        ...fixture.snapshot().battle,
        version: before.version + 2,
        groundEffects: [effect, later],
      },
    });
    scene.refresh();
    fixture.tick();
    expect(layer?.container.getChildByLabel(effect.id)).toBe(root);
    expect(root?.children).toHaveLength(1);
    fixture.patchSnapshot({
      assets: [asset, staticArt, { ...asset, id: "second-loop" }],
      requestedIds: new Set([asset.id, staticArt.id, "second-loop"]),
    });
    scene.refresh();
    fixture.tick();
    await settle();
    fixture.tick();
    expect(layer?.container.getChildByLabel(effect.id)).toBe(root);
    expect(layer?.container.getChildByLabel(later.id)?.children).toHaveLength(1);
  });

  it("centers each grid number on its hex's visible face", async () => {
    const prepare = combatTerrain.prepareCombatTerrain;
    vi.spyOn(combatTerrain, "prepareCombatTerrain").mockImplementation((...args) => {
      const data = prepare(...args);
      // A recessed face, as stock water draws outside the light layout.
      data.terrain.faceOffsets.set("2,3", -5);
      return data;
    });
    const fixture = start();
    fixture.fighterArt.resolve(Texture.WHITE);
    const { grid } = await fixture.scene;
    fixture.patchSnapshot({ showGridNumbers: true });
    fixture.tick();
    const world = fixture.game.stage.children[0] as Container;
    const labels = world.getChildByLabel("combat-grid-labels", true) as Container;
    const centers = new Map(
      grid
        .toArray()
        .map((tile) => [
          tile.name,
          { x: tile.x, y: tile.y + (tile.col === 2 && tile.row === 3 ? -5 : 0) },
        ]),
    );
    for (const label of labels.children as BitmapText[])
      expect({ x: label.position.x, y: label.position.y }).toEqual(
        centers.get(label.text)!,
      );
  });

  it("draws hex outlines only once a player shows them", async () => {
    const fixture = start();
    await settle();
    fixture.tick();
    const world = fixture.game.stage.children[0] as Container;
    const outlines = (world.getChildByLabel("combat-hex-outlines", true)?.parent
      ?.children ?? []) as Graphics[];
    const grids = outlines.filter((child) => child.label === "combat-hex-outlines");
    expect(grids).toHaveLength(2);
    const draws = grids.map((graphics) => vi.spyOn(graphics, "stroke"));
    expect(grids.every((graphics) => !graphics.visible)).toBe(true);
    fixture.patchSnapshot({ showHexOutlines: true });
    fixture.tick();
    expect(grids.every((graphics) => graphics.visible)).toBe(true);
    // Level arena ground draws the whole grid on its one face layer.
    expect(draws.reduce((total, draw) => total + draw.mock.calls.length, 0)).toBe(1);
    fixture.tick();
    fixture.patchSnapshot({ showHexOutlines: false });
    fixture.tick();
    expect(grids.every((graphics) => !graphics.visible)).toBe(true);
    fixture.patchSnapshot({ showHexOutlines: true });
    fixture.tick();
    expect(draws.reduce((total, draw) => total + draw.mock.calls.length, 0)).toBe(1);
  });

  it("checks the turn for highlights only when the battle or its deadline changes", async () => {
    const activeUser = vi.spyOn(combatActions, "calcActiveUser");
    const fixture = start();
    await settle();
    for (let frame = 0; frame < 10; frame++) fixture.tick();
    expect(activeUser).toHaveBeenCalledTimes(1);
    fixture.patchSnapshot({ revision: 1 });
    fixture.tick();
    fixture.tick();
    expect(activeUser).toHaveBeenCalledTimes(2);
    const { battle } = fixture.snapshot();
    // A passed round deadline can hand the turn on without a new battle object.
    battle.roundStartAt = new Date(Date.now() - (COMBAT_SECONDS + 1) * 1000);
    fixture.tick();
    fixture.tick();
    expect(activeUser).toHaveBeenCalledTimes(3);
  });
});

it("settles initial artwork failure without poisoning effects for a successful retry", async () => {
  const asset = {
    id: "retry-art",
    image: "https://example.com/retry.png",
  } as GameAsset;
  const present = {
    id: "retry-effect",
    type: "visual",
    longitude: 6,
    latitude: 5,
    power: 100,
    staticAssetPath: asset.id,
  } as unknown as GroundEffect;
  const syncs: boolean[] = [];
  const createEffects = combatEffects.createCombatEffects;
  vi.spyOn(combatEffects, "createCombatEffects").mockImplementation((...args) => {
    const effects = createEffects(...args);
    const sync = effects.sync;
    effects.sync = (snapshot, initial = false) => {
      syncs.push(initial);
      return sync(snapshot, initial);
    };
    return effects;
  });
  let invalidate: (() => void) | undefined;
  const fixture = start({
    groundEffects: [present],
    onInvalidateReady: (refresh) => {
      invalidate = refresh;
    },
  });
  fixture.patchSnapshot({ active: false });
  fixture.fighterArt.resolve(Texture.WHITE);
  await settle();
  expect(fixture.isResolved()).toBe(false);
  expect(invalidate).toBeFunction();
  const invalidated = vi.spyOn(fixture.game, "invalidate");
  fixture.patchSnapshot({ assetsFailed: true });
  invalidate!();
  expect(invalidated).toHaveBeenCalled();
  fixture.tick();
  const scene = await fixture.scene;
  expect(syncs).toEqual([]);
  fixture.patchSnapshot({
    assetsFailed: false,
    assets: [asset],
    requestedIds: new Set([asset.id]),
  });
  scene.refresh();
  fixture.tick();
  await scene.renderAt(0);
  expect(syncs[0]).toBe(true);
});

it("keeps the landed cutoff through a hold and advances it for another cueless knockout", async () => {
  let frame: CombatSceneSnapshot["battle"];
  let cutoff: number | undefined;
  vi.spyOn(combatPlayback, "createCombatPlayback").mockImplementation((initial) => {
    frame = initial;
    return {
      receive: () => {},
      tick: () => frame,
      presented: () => frame,
      logVersion: () => cutoff,
      takeHits: () => undefined,
      isPlaying: () => false,
      actorId: () => undefined,
    };
  });
  const presented: CombatPresented[] = [];
  const fixture = start({ onPresent: (value) => presented.push(value) });
  fixture.fighterArt.resolve(Texture.WHITE);
  await fixture.scene;
  fixture
    .snapshot()
    .battle.usersState.push(makeBattleUser("second", { curHealth: 100 }));
  fixture.tick();
  frame = {
    ...fixture.snapshot().battle,
    version: 5,
    usersState: fixture.snapshot().battle.usersState.map((user, index) => ({
      ...user,
      curHealth: index === 0 ? 0 : 100,
    })),
  };
  cutoff = 5;
  fixture.tick();
  expect(presented.at(-1)?.logVersion).toBe(5);
  frame = { ...frame, version: 6 };
  cutoff = undefined;
  fixture.tick();
  expect(presented.at(-1)?.logVersion).toBe(5);
  frame = {
    ...frame,
    version: 7,
    usersState: frame.usersState.map((user) => ({ ...user, curHealth: 0 })),
  };
  fixture.patchSnapshot({ recordedVersion: 6 });
  fixture.tick();
  expect(presented.at(-1)?.logVersion).toBe(6);
  for (let index = 0; index < 90; index++) fixture.tick();
  expect(presented.at(-1)?.logVersion).toBeUndefined();
});
