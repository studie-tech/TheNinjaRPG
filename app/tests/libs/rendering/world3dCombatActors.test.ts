import { afterEach, expect, it, vi } from "bun:test";
import {
  Bone,
  BoxGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { BattleUserState, ReturnedBattle } from "@/libs/combat/types";
import { createHexGrid } from "@/libs/hexgrid";
import * as billboards from "@/libs/rendering/world3d/billboard";
import * as motions from "@/libs/rendering/world3d/characterMotion";
import { createWorldCombatActors } from "@/libs/rendering/world3d/combatActors";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});
const makeMotion = (signal: AbortSignal) => {
  const root = new Group(),
    geometry = new BoxGeometry(0.6, 1.8, 0.4),
    material = new MeshStandardMaterial(),
    mesh = new Mesh(geometry, material);
  mesh.position.y = 0.9;
  root.add(mesh);
  const dispose = vi.fn(() => {
    root.removeFromParent();
    geometry.dispose();
    material.dispose();
  });
  signal.addEventListener("abort", dispose, { once: true });
  return {
    root,
    prepare: vi.fn(async (_name: string) => {}),
    dispose,
    setDetail: vi.fn(),
    readyFor: vi.fn((_name: string) => true),
    duration: vi.fn(() => 1),
    hasMissingAnimations: () => false,
    render: vi.fn(() => true),
  };
};
const fixture = () => {
  const controller = new AbortController();
  cleanups.push(() => controller.abort());
  const loaded: ReturnType<typeof makeMotion>[] = [];
  const load = vi
    .spyOn(motions, "createCharacterModelMotion")
    .mockImplementation(async (options) => {
      const motion = makeMotion(options.signal);
      loaded.push(motion);
      return motion;
    });
  const image = vi
    .spyOn(billboards, "loadWorldBillboard")
    .mockImplementation(async (_image, _height, signal) => {
      const material = new SpriteMaterial(),
        sprite = new Sprite(material);
      sprite.center.set(0.5, 0);
      sprite.scale.setScalar(_height);
      const dispose = vi.fn(() => {
        sprite.removeFromParent();
        material.dispose();
      });
      signal.addEventListener("abort", dispose, { once: true });
      return { sprite, dispose };
    });
  const source = new Group(),
    geometry = new BoxGeometry(0.8, 1, 0.2),
    material = new MeshStandardMaterial(),
    sourceRelease = vi.fn();
  source.add(new Mesh(geometry, material));
  cleanups.push(() => {
    geometry.dispose();
    material.dispose();
  });
  const grave = vi.spyOn(media, "acquireModelMedia").mockReturnValue({
    resource: Promise.resolve({ scene: source }) as ReturnType<
      typeof media.acquireModelMedia
    >["resource"],
    release: sourceRelease,
  });
  const grid = createHexGrid(4, 8, 8, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
    tile.terrace = tile.col > 2 ? 1 : 0;
    tile.level = 0.5;
    tile.cost = 2;
    return tile;
  });
  const appearance = resolveSpriteAppearance({});
  const user = (id: string, patch: Partial<BattleUserState> = {}) =>
    makeBattleUser(id, {
      isAi: false,
      spriteAppearance: appearance,
      longitude: 1,
      latitude: 2,
      direction: "left",
      ...patch,
    });
  const snapshot = {
    battle: makeCompleteBattle({
      usersState: [user("a"), user("b", { longitude: 5, direction: "right" })],
    }) as unknown as ReturnedBattle,
  };
  const options = {
      grid,
      signal: controller.signal,
      onStep: vi.fn(),
      onError: vi.fn(),
      invalidate: vi.fn(),
    },
    actors = createWorldCombatActors(options),
    camera = new OrthographicCamera();
  actors.sync(snapshot);
  const update = (now: number, delta = 0.016, reducedMotion = false) =>
    actors.update({ now, delta, reducedMotion }, "a", undefined, camera, 30);
  return {
    actors,
    camera,
    options,
    snapshot,
    grid,
    user,
    update,
    controller,
    loaded,
    load,
    image,
    grave,
    sourceRelease,
    geometry,
    material,
  };
};

it("ties combat strides to eased travel, even across a reaction and a changed destination", async () => {
  const f = fixture();
  await f.actors.ready();
  const motion = f.loaded[0]!;
  motion.duration.mockImplementation(() => 0.8);
  const move = (longitude: number) => {
    f.snapshot.battle.usersState[0] = f.user("a", { longitude });
    f.actors.sync(f.snapshot);
  };
  f.update(5000);
  move(4);
  f.update(5016);
  const first = f.actors.records.get("a")!.walk!;
  expect(first.cycles).toBeGreaterThan(0);
  expect(first.cycles).toBeLessThan(2.4 * 0.016);
  f.actors.react("a", { x: 1, z: 0 }, "light");
  f.update(5100, 0.084);
  const phase = first.cycles * 0.8;
  expect(motion.render).toHaveBeenLastCalledWith("walk", phase, true);
  move(6);
  f.update(5100, 0);
  expect(motion.render).toHaveBeenLastCalledWith("walk", phase, true);
  f.update(5116);
  const redirected = f.actors.records.get("a")!.walk!;
  expect(redirected.cycles).toBeGreaterThan(first.cycles);
  expect(redirected.cycles).toBeLessThan(first.cycles + 2.4 * 0.016);
  f.update(5280, 0.164);
  const cruising = redirected.cycles;
  f.update(5296);
  expect(redirected.cycles - cruising).toBeCloseTo(2.4 * 0.016, 6);
  f.actors.snap(true);
  f.update(9000);
  expect(f.actors.records.get("a")?.walk).toBeUndefined();
  expect(motion.render).toHaveBeenLastCalledWith(
    "combat",
    (9000 + f.actors.records.get("a")!.phase * 1000) / 1000,
    true,
  );
});

it("blends a combat stride into stance and discards the blend on replay seeks", async () => {
  const f = fixture();
  await f.actors.ready();
  const motion = f.loaded[0]!;
  const joint = new Bone();
  motion.root.children[0]!.add(joint);
  motion.render.mockImplementation((...args: unknown[]) => {
    joint.position.y = args[0] === "walk" ? 1 : 0;
    return true;
  });
  f.update(1000);
  f.snapshot.battle.usersState[0] = f.user("a", { longitude: 2 });
  f.actors.sync(f.snapshot);
  f.update(1016);
  expect(joint.position.y).toBe(0);
  f.update(1076, 0.06);
  expect(joint.position.y).toBeGreaterThan(0);
  expect(joint.position.y).toBeLessThan(1);
  f.update(1216, 0.14);
  expect(joint.position.y).toBe(1);
  f.update(1340, 0.124);
  expect(f.actors.records.get("a")?.walk).toBeUndefined();
  expect(joint.position.y).toBe(1);
  f.update(1385, 0.045);
  expect(joint.position.y).toBeCloseTo(0.5);
  f.actors.snap(true);
  f.update(1020, 0);
  expect(joint.position.y).toBe(0);
  f.snapshot.battle.usersState[0] = f.user("a", { longitude: 3 });
  f.actors.sync(f.snapshot);
  f.update(1060, 0.04, true);
  expect(joint.position.y).toBe(0);
  expect(motion.render).toHaveBeenLastCalledWith("combat", 0, true);
});

it("keeps a fighter through replay key reordering but reloads a changed dye", async () => {
  const f = fixture();
  await f.actors.ready();
  const look = resolveSpriteAppearance({});
  const show = async (color: string) => {
    const layers = look.layers.map((layer) =>
      layer.slot === "shirt" ? { ...layer, color } : layer,
    );
    f.snapshot.battle = {
      ...f.snapshot.battle,
      usersState: [
        f.user("a", {
          spriteAppearance: { layers, body: look.body, version: look.version },
        }),
        f.user("b"),
      ],
    };
    f.actors.sync(f.snapshot, true);
    await f.actors.ready();
  };
  const shirt = look.layers.find((layer) => layer.slot === "shirt");
  if (!shirt) throw new Error("Missing starter shirt");
  await show(shirt.color);
  expect(f.load).toHaveBeenCalledTimes(2);
  await show(shirt.color === "red" ? "blue" : "red");
  expect(f.load).toHaveBeenCalledTimes(3);
});

it("updates AI footprint size, targeting and head clearance without reloading its model", async () => {
  const f = fixture();
  await f.actors.ready();
  const fighter = f.actors.records.get("a")!;
  f.update(0);
  const ordinaryHeight = fighter.head.y - fighter.root.position.y;
  for (const [radius, scale] of [
    [1, 4.5],
    [2, 7.5],
    [0, 1.5],
  ] as const) {
    f.snapshot.battle = {
      ...f.snapshot.battle,
      usersState: [
        f.user("a", { isAi: true, battleFootprintRadius: radius }),
        f.user("b", { battleFootprintRadius: radius }),
      ],
    };
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    f.update(100);
    expect(fighter.art.scale.toArray()).toEqual([scale, scale, scale]);
    expect(fighter.ring.scale.toArray()).toEqual([scale, scale, scale]);
    expect(fighter.proxy.scale.toArray()).toEqual([scale, scale, scale]);
    expect(fighter.proxy.position.y).toBe(scale);
    expect(fighter.head.y - fighter.root.position.y).toBeCloseTo(
      ((ordinaryHeight - 0.25) * scale) / 1.5 + 0.25,
    );
    expect(f.actors.records.get("b")!.art.scale.x).toBe(1.5);
    expect(f.loaded[0]!.setDetail).toHaveBeenLastCalledWith(radius ? "full" : "medium");
  }
  expect(f.load).toHaveBeenCalledTimes(2);
});

it("keeps meters clear of the projected shoulders as the battlefield tilts", async () => {
  const f = fixture();
  await f.actors.ready();
  const fighter = f.actors.records.get("a")!;
  for (const pitch of [-Math.PI / 6, -Math.PI / 3]) {
    f.camera.rotation.x = pitch;
    f.update(16);
    const head = fighter.head.clone().applyMatrix4(f.camera.matrixWorldInverse);
    const shoulder = fighter.root.position.clone();
    shoulder.y += 1.8 * fighter.art.scale.y;
    shoulder.z -= 0.15 * fighter.art.scale.z;
    shoulder.applyMatrix4(f.camera.matrixWorldInverse);
    expect(head.y - shoulder.y).toBeCloseTo(0.25);
    f.actors.update(
      { now: 32, delta: 0.016, reducedMotion: false },
      "a",
      undefined,
      f.camera,
      8,
    );
    const distant = fighter.head.clone().applyMatrix4(f.camera.matrixWorldInverse);
    expect((distant.y - shoulder.y) * 8).toBeCloseTo(4);
    expect(head.x).toBeCloseTo(shoulder.x);
  }
});

it("scales a deferred portrait and its hit proxy with the same AI footprint", async () => {
  const f = fixture();
  await f.actors.ready();
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      f.user("a", {
        isAi: true,
        battleFootprintRadius: 1,
        spriteAppearance: undefined,
        avatar: "https://example.com/creature.png",
      }),
    ],
  };
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.update(0);
  const fighter = f.actors.records.get("a")!;
  expect(f.image).toHaveBeenCalledTimes(1);
  expect(fighter.visual?.fallback?.sprite.parent).toBe(fighter.art);
  expect(fighter.art.scale.x).toBe(4.5);
  expect(fighter.proxy.scale.y).toBe(4.5);
  for (const pitch of [0, -Math.PI / 3]) {
    f.camera.rotation.x = pitch;
    f.camera.updateMatrixWorld();
    f.update(16);
    const head = fighter.head.clone().applyMatrix4(f.camera.matrixWorldInverse);
    const feet = fighter.root.position
      .clone()
      .applyMatrix4(f.camera.matrixWorldInverse);
    expect(head.y - feet.y).toBeCloseTo(2.4 * 4.5 + 0.25);
    expect(head.x).toBeCloseTo(feet.x);
  }
});

it("keeps authored NPC models through combat cues and preserves player clone appearances", async () => {
  const f = fixture();
  await f.actors.ready();
  const avatar =
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-Tpmvt0DPZnIoGM7LFNruG-main-fcbea1b32546.webp";
  const cloneAppearance = resolveSpriteAppearance({ gender: "Female" });
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      f.user("a", {
        isAi: true,
        avatar,
        spriteAppearance: undefined,
        spriteAction: { id: "jab", animation: "punch", longitude: 5, latitude: 2 },
      }),
      f.user("b", {
        isAi: true,
        isSummon: true,
        isOriginal: false,
        spriteAppearance: cloneAppearance,
        longitude: 5,
      }),
    ],
  };
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.update(100);
  expect(f.load.mock.calls.at(-2)?.[0].appearance.layers).toContainEqual({
    slot: "NECKLACE",
    profile: "scarf",
    color: "green",
    materialColors: { cloth: "green", secondary: "green" },
  });
  expect(f.load.mock.calls.at(-1)?.[0].appearance).toBe(cloneAppearance);
  expect(f.loaded.at(-2)?.prepare).toHaveBeenCalledWith("punch");
  expect(f.image).not.toHaveBeenCalled();
});

it("keeps fighters on physical path heights and settles movement without mutating battle state", async () => {
  const f = fixture();
  await f.actors.ready();
  const before = structuredClone(f.snapshot.battle);
  f.update(0);
  const start = f.actors.position("a")!.clone(),
    user = f.snapshot.battle.usersState[0]!;
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [{ ...user, longitude: 4 }, f.snapshot.battle.usersState[1]!],
  };
  f.actors.sync(f.snapshot);
  expect(f.update(100, 0.1)).toBe(true);
  expect(f.actors.position("a")!.distanceTo(start)).toBeGreaterThan(0);
  f.update(1000, 0.9);
  const tile = f.grid.getHex({ col: 4, row: 2 })!,
    point = worldGroundPoint(tile, tile.width);
  expect(
    f.actors
      .position("a")!
      .distanceTo(new Vector3(point.x, worldGroundHeight(tile), point.z)),
  ).toBeLessThan(1e-8);
  expect(f.options.onStep).toHaveBeenCalled();
  expect(before.usersState[0]!.longitude).toBe(1);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.actors.missingAssets).toBe(0);
});

it("resumes a pending shot when zoom cancels its grip request", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const motion = f.loaded[0]!;
  let ready = false;
  motion.readyFor.mockImplementation((name: string) => name !== "shoot" || ready);
  motion.prepare.mockImplementation(async (name: string) => {
    if (name === "shoot") ready = true;
  });
  const attack = { id: "shot", animation: "shoot" as const, longitude: 5, latitude: 2 };
  f.actors.sync({
    battle: {
      ...f.snapshot.battle,
      usersState: [
        { ...f.snapshot.battle.usersState[0]!, spriteAction: attack },
        f.snapshot.battle.usersState[1]!,
      ],
    },
  });
  ready = false;
  motion.prepare.mockClear();
  f.actors.update(
    { now: 100, delta: 0.016, reducedMotion: false },
    "a",
    undefined,
    f.camera,
    100,
  );
  expect(motion.setDetail).toHaveBeenLastCalledWith("full");
  expect(motion.prepare).toHaveBeenCalledWith("shoot");
  expect(f.actors.cue("a", "shot")).toBe(0);
  for (const now of [200, 450, 1250]) {
    f.actors.update(
      { now, delta: 0.016, reducedMotion: false },
      "a",
      undefined,
      f.camera,
      100,
    );
    if (now === 450) expect(f.actors.cue("a", "shot")).toBeCloseTo(0.25);
  }
  expect(f.actors.cue("a", "shot")).toBe(1);
});

it("waits for a strike's art, reports its real cue progress and retriggers a new cue ID", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const motion = f.loaded[0]!;
  motion.readyFor.mockReturnValue(false);
  const attack = { id: "one", animation: "slash" as const, longitude: 5, latitude: 2 };
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      { ...f.snapshot.battle.usersState[0]!, spriteAction: attack },
      f.snapshot.battle.usersState[1]!,
    ],
  };
  f.actors.sync(f.snapshot);
  f.update(1000);
  expect(f.actors.cue("a", "one")).toBe(0);
  motion.readyFor.mockReturnValue(true);
  f.update(1100);
  f.update(1300);
  expect(f.actors.cue("a", "one")).toBeCloseTo(0.2, 6);
  expect(motion.render).toHaveBeenLastCalledWith("slash", 0.2, false);
  f.update(2300);
  expect(f.actors.cue("a", "one")).toBe(1);
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      { ...f.snapshot.battle.usersState[0]!, spriteAction: { ...attack, id: "two" } },
      f.snapshot.battle.usersState[1]!,
    ],
  };
  f.actors.sync(f.snapshot);
  f.update(2400);
  expect(f.actors.cue("a", "two")).toBe(0);
  expect(motion.render).toHaveBeenLastCalledWith("slash", 0, false);
  expect(f.load).toHaveBeenCalledTimes(2);
});

it("finishes a skipped attack and recoil before motion resumes", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const [a, b] = f.snapshot.battle.usersState;
  const attack = { id: "one", animation: "slash" as const, longitude: 2, latitude: 2 };
  f.snapshot.battle.usersState = [{ ...a!, spriteAction: attack }, b!];
  f.actors.sync(f.snapshot);
  f.update(100);
  f.actors.react("b", { x: 1, z: 0 }, "heavy");
  f.update(200);
  expect(f.actors.cue("a", "one")).toBeCloseTo(0.1);
  f.update(220, 0.02, true);
  expect(f.actors.cue("a", "one")).toBe(1);
  expect(f.actors.isAnimating()).toBe(false);
  f.actors.sync(f.snapshot);
  f.update(300);
  for (const id of ["a", "b"]) {
    const actor = f.actors.records.get(id)!;
    expect(actor.art.position.length()).toBe(0);
    expect(actor.proxy.position.x).toBe(0);
    expect(actor.visual?.motion?.render).toHaveBeenLastCalledWith(
      "combat",
      expect.any(Number),
      true,
    );
  }
  f.snapshot.battle.usersState[0] = { ...a!, spriteAction: { ...attack, id: "two" } };
  f.actors.sync(f.snapshot);
  f.update(400);
  expect(f.actors.cue("a", "two")).toBe(0);
});

it("keeps a settled marker until the fighter actually returns", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const alive = f.snapshot.battle.usersState[0]!;
  const record = f.actors.records.get("a")!;
  f.snapshot.battle.usersState[0] = { ...alive, curHealth: 0, isOriginal: true };
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.update(100);
  expect(record.art.visible).toBe(true);
  f.update(200, 0.1, true);
  expect(record.art.visible).toBe(false);
  f.update(300);
  expect(record.art.visible).toBe(false);
  expect(record.proxy.scale.y).toBe(0.55);
  expect(record.proxy.visible).toBe(true);
  f.snapshot.battle.usersState[0] = alive;
  f.actors.sync(f.snapshot);
  f.update(400);
  expect(record.art.visible).toBe(true);
  expect(record.proxy.scale.y).toBe(record.art.scale.y);
  expect(record.visual?.motion?.render).toHaveBeenLastCalledWith(
    "combat",
    expect.any(Number),
    true,
  );
  f.snapshot.battle.usersState[0] = { ...alive, curHealth: 0, isOriginal: true };
  f.actors.sync(f.snapshot);
  f.update(500);
  expect(record.visual?.motion?.render).toHaveBeenLastCalledWith("die", 0, false);
});

it("shows the end of the fall while a reduced-motion marker is loading", async () => {
  const f = fixture();
  await f.actors.ready();
  const held = deferred<{ scene: Group }>();
  f.grave.mockReturnValueOnce({
    resource: held.promise as ReturnType<typeof media.acquireModelMedia>["resource"],
    release: f.sourceRelease,
  });
  const a = f.snapshot.battle.usersState[0]!;
  f.snapshot.battle.usersState[0] = { ...a, curHealth: 0, isOriginal: true };
  f.actors.sync(f.snapshot);
  f.update(100, 0.1, true);
  const record = f.actors.records.get("a")!;
  expect(record.art.visible).toBe(true);
  expect(record.visual?.motion?.render).toHaveBeenLastCalledWith("die", 1, false);
  f.update(160);
  expect(record.visual?.motion?.render).toHaveBeenLastCalledWith("die", 1, false);
  held.resolve({ scene: new Group() });
  await f.actors.ready();
  f.update(180);
  expect(record.art.visible).toBe(false);
});

it("replaces original defeated fighters with one instanced marker batch while clones disappear", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: f.snapshot.battle.usersState.map((user, index) => ({
      ...user,
      curHealth: 0,
      isOriginal: !index,
    })),
  };
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.update(1000);
  expect(f.actors.records.get("a")!.art.visible).toBe(true);
  f.update(2100);
  expect(f.actors.records.get("a")!.art.visible).toBe(false);
  expect(f.actors.records.get("b")!.art.visible).toBe(false);
  expect(f.actors.proxies()).toHaveLength(1);
  const graves: InstancedMesh[] = [];
  f.actors.container.traverse((object) => {
    if (object instanceof InstancedMesh && object.name !== "combat-resource-meters")
      graves.push(object);
  });
  expect(graves).toHaveLength(1);
  expect(graves[0]!.count).toBe(1);
  const sharedDispose = vi.fn();
  f.geometry.addEventListener("dispose", sharedDispose);
  f.material.addEventListener("dispose", sharedDispose);
  f.actors.dispose();
  f.actors.dispose();
  expect(f.sourceRelease).toHaveBeenCalledTimes(1);
  expect(sharedDispose).not.toHaveBeenCalled();
});

it("keeps the previous complete outfit during an appearance load and releases a cancelled replacement", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const previous = f.loaded[0]!,
    waiting = deferred<ReturnType<typeof makeMotion>>();
  f.load.mockImplementationOnce(() => waiting.promise);
  const appearance = structuredClone(
    f.snapshot.battle.usersState[0]!.spriteAppearance!,
  );
  appearance.body = "female";
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      { ...f.snapshot.battle.usersState[0]!, spriteAppearance: appearance },
      f.snapshot.battle.usersState[1]!,
    ],
  };
  f.actors.sync(f.snapshot);
  expect(previous.root.parent).not.toBeNull();
  expect(previous.dispose).not.toHaveBeenCalled();
  const signal = f.load.mock.calls.at(-1)![0].signal;
  f.controller.abort();
  const late = makeMotion(signal);
  waiting.resolve(late);
  await f.actors.ready();
  expect(signal.aborted).toBe(true);
  expect(previous.dispose).toHaveBeenCalledTimes(1);
  expect(late.dispose).toHaveBeenCalledTimes(1);
  expect(f.actors.container.children.some((object) => object === late.root)).toBe(
    false,
  );
});

it("restores the original facing on replay seeks without a visible opponent", async () => {
  const f = fixture();
  await f.actors.ready();
  f.snapshot.battle.usersState = [f.user("a")];
  f.actors.sync(f.snapshot, true);
  f.actors.snap(true);
  f.update(0);
  const model = f.loaded[0]!.root;
  const initial = model.rotation.y;
  f.snapshot.battle.usersState = [f.user("a", { latitude: 4 })];
  f.actors.sync(f.snapshot);
  f.update(16);
  f.update(160, 0.144);
  expect(model.rotation.y).not.toBeCloseTo(initial);
  f.snapshot.battle.usersState = [f.user("a")];
  f.actors.sync(f.snapshot, true);
  f.actors.snap(true);
  f.update(0, 0);
  expect(model.rotation.y).toBeCloseTo(initial);
});

it("faces opponents in physical space even when they share the same logical column", async () => {
  const f = fixture();
  await f.actors.ready();
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      f.snapshot.battle.usersState[0]!,
      { ...f.snapshot.battle.usersState[1]!, longitude: 1, latitude: 5 },
    ],
  };
  f.actors.sync(f.snapshot);
  f.actors.snap();
  f.update(0);
  const a = f.actors.position("a")!,
    b = f.actors.position("b")!,
    direction = b.clone().sub(a).normalize(),
    actual = new Vector3(
      Math.sin(f.actors.records.get("a")!.yaw),
      0,
      Math.cos(f.actors.records.get("a")!.yaw),
    );
  expect(actual.dot(direction)).toBeGreaterThan(0.99);
  f.actors.records.get("a")!.yaw = -0.75;
  f.actors.records.get("a")!.cue = {
    id: "old-pose",
    animation: "slash",
    longitude: 7,
    latitude: 0,
  };
  f.actors.sync(f.snapshot, true);
  f.actors.snap(true);
  f.update(0);
  const reset = f.actors.records.get("a")!.yaw;
  expect(
    new Vector3(Math.sin(reset), 0, Math.cos(reset)).dot(direction),
  ).toBeGreaterThan(0.99);
});

it("closes a neighbouring melee gap at impact, keeps picking on the visible fighter and returns to its tile", async () => {
  const f = fixture();
  await f.actors.ready();
  const user = f.snapshot.battle.usersState[0]!;
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [user, { ...f.snapshot.battle.usersState[1]!, longitude: 2 }],
  };
  f.actors.sync(f.snapshot);
  f.actors.snap(true);
  f.update(0);
  const origin = f.actors.position("a")!.clone(),
    target = f.actors.position("b")!.clone(),
    record = f.actors.records.get("a")!;
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      {
        ...user,
        spriteAction: { id: "contact", animation: "slash", longitude: 2, latitude: 2 },
      },
      f.snapshot.battle.usersState[1]!,
    ],
  };
  f.actors.sync(f.snapshot);
  f.update(1000);
  expect(record.art.position.length()).toBe(0);
  f.update(990);
  expect(record.art.position.length()).toBe(0);
  expect(record.proxy.position.x).toBe(0);
  f.update(1200);
  expect(record.art.position.length()).toBeCloseTo(
    record.approach!.length() * 0.3817,
    2,
  );
  f.update(1400);
  expect(origin.clone().add(record.art.position).distanceTo(target)).toBeLessThan(1.6);
  expect(record.proxy.position.x).toBe(record.art.position.x);
  expect(record.proxy.position.z).toBe(record.art.position.z);
  expect(record.root.position.equals(origin)).toBe(true);
  expect(record.user.longitude).toBe(1);
  f.update(2000);
  expect(record.art.position.length()).toBe(0);
  expect(record.proxy.position.x).toBe(0);
  expect(record.proxy.position.z).toBe(0);
});

it("settles an interrupted lunge before the fallen body lands", async () => {
  const f = fixture();
  await f.actors.ready();
  const attacker = f.user("a", {
    spriteAction: { id: "windup", animation: "slash", longitude: 2, latitude: 2 },
  });
  const target = f.user("b", { longitude: 2 });
  f.snapshot.battle.usersState = [attacker, target];
  f.actors.sync(f.snapshot);
  f.update(0);
  f.update(250);
  const record = f.actors.records.get("a")!;
  const offset = record.art.position.length();
  expect(offset).toBeGreaterThan(0);
  f.snapshot.battle.usersState = [{ ...attacker, curHealth: 0 }, target];
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.update(260);
  expect(record.cue).toBeUndefined();
  expect(record.art.position.length()).toBeCloseTo(offset);
  f.update(350);
  expect(record.art.position.length()).toBeCloseTo(offset / 4);
  f.update(460);
  expect(record.art.position.length()).toBe(0);
  expect(record.proxy.position.x).toBe(0);
});

it("uses the custom rig's reach for each melee cue and leaves stationary actors in place", async () => {
  const f = fixture();
  await f.actors.ready();
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      f.snapshot.battle.usersState[0]!,
      { ...f.snapshot.battle.usersState[1]!, longitude: 2 },
    ],
  };
  f.actors.sync(f.snapshot);
  f.actors.snap(true);
  f.update(0);
  const record = f.actors.records.get("a")!;
  const motion = record.visual!.motion!;
  const user = record.user;
  const origin = f.actors.position("a")!.clone();
  const reach = { slash: 1.4, punch: 1.25, thrust: 3 };
  for (const [i, animation] of (
    ["slash", "punch", "thrust", "slash"] as const
  ).entries()) {
    motion.meleeReach = i === 3 ? "stationary" : reach;
    f.snapshot.battle = {
      ...f.snapshot.battle,
      usersState: [
        {
          ...user,
          spriteAction: { id: String(i), animation, longitude: 2, latitude: 2 },
        },
        f.snapshot.battle.usersState[1]!,
      ],
    };
    f.actors.sync(f.snapshot);
    f.update(2000 * i);
    f.update(
      2000 * i + (animation === "slash" ? 400 : animation === "thrust" ? 550 : 500),
    );
    expect(record.root.position.equals(origin)).toBe(true);
    if (i >= 2) expect(record.art.position.length()).toBe(0);
    else
      expect(
        origin.clone().add(record.art.position).distanceTo(f.actors.position("b")!),
      ).toBeCloseTo(1.5 * reach[animation]);
  }
  f.update(7500);
  f.actors.react("a", { x: 1, z: 0 }, "crushing");
  f.update(7550);
  expect(record.art.position.length()).toBe(0);
  expect(motion.render).toHaveBeenLastCalledWith("hurt", 0.05, false);
  motion.meleeReach = reach;
  f.update(7560);
  expect(record.art.position.x).toBeGreaterThan(0);
});

it("stops a melee lunge at a creature's near face without counting its wings", async () => {
  const f = fixture();
  await f.actors.ready();
  f.load.mockImplementationOnce(async ({ signal }) => {
    const motion = makeMotion(signal);
    const snout = new Mesh(new BoxGeometry(0.2, 0.3, 0.2), new MeshStandardMaterial());
    snout.position.set(0, 1, 0.9);
    const wing = snout.clone();
    wing.position.set(1, 1, 1.6);
    motion.root.add(snout, wing);
    signal.addEventListener("abort", () => {
      snout.geometry.dispose();
      snout.material.dispose();
    });
    return { ...motion, meleeReach: "stationary" as const };
  });
  const target = f.user("creature", { longitude: 2, direction: "right" });
  f.snapshot.battle.usersState = [f.user("a"), target];
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.actors.snap(true);
  f.update(0);
  const attacker = f.actors.records.get("a")!;
  const creature = f.actors.records.get("creature")!;
  const origin = attacker.root.position.clone();
  const attack = { animation: "punch" as const, longitude: 2, latitude: 2 };
  for (const [i, expected] of [2.07, 1.5].entries()) {
    f.snapshot.battle.usersState = [
      f.user("a", { spriteAction: { ...attack, id: String(i) } }),
      target,
    ];
    f.actors.sync(f.snapshot);
    if (i === 1) creature.yaw += Math.PI;
    f.update(2000 * i);
    f.update(2000 * i + 500);
    expect(
      origin.clone().add(attacker.art.position).distanceTo(creature.root.position),
    ).toBeCloseTo(expected);
    expect(attacker.root.position.equals(origin)).toBe(true);
    f.update(2000 * i + 1100);
    expect(attacker.art.position.length()).toBe(0);
  }
});

it.each([1, 2])(
  "aims at the same boss surface from its centre and edge hexes at radius %i",
  async (radius) => {
    const f = fixture();
    await f.actors.ready();
    const attacker = f.user("a", { longitude: 2, latitude: 1 });
    const boss = f.user("b", {
      isAi: true,
      battleFootprintRadius: radius,
      direction: "right",
      longitude: 2,
      latitude: radius + 2,
    });
    f.snapshot.battle.usersState = [attacker, boss];
    f.actors.sync(f.snapshot);
    f.actors.snap(true);
    f.update(0);
    const fighter = f.actors.records.get("a")!;
    const origin = fighter.root.position.clone();
    const strike = (time: number, latitude: number) => {
      f.snapshot.battle.usersState = [
        {
          ...attacker,
          spriteAction: {
            id: String(time),
            animation: "punch",
            longitude: 2,
            latitude,
          },
        },
        boss,
      ];
      f.actors.sync(f.snapshot);
      f.update(time);
      f.update(time + 500);
      const offset = fighter.art.position.clone();
      expect(fighter.root.position.equals(origin)).toBe(true);
      expect(fighter.proxy.position.z).toBeCloseTo(offset.z);
      f.update(time + 1050);
      expect(fighter.art.position.length()).toBe(0);
      return offset;
    };
    const edge = strike(2000, 2);
    expect(edge.length()).toBeGreaterThan(2);
    expect(strike(4000, boss.latitude).distanceTo(edge)).toBeCloseTo(0);
    expect(strike(6000, boss.latitude + radius).distanceTo(edge)).toBeCloseTo(0);
    expect(strike(8000, boss.latitude + radius + 1).length()).toBe(0);
  },
);

it("keeps ranged, distant and reduced-motion attacks at their authoritative ground positions", async () => {
  const f = fixture();
  await f.actors.ready();
  for (const [index, scenario] of [
    { animation: "shoot", longitude: 2, reduced: false },
    { animation: "slash", longitude: 5, reduced: false },
    { animation: "slash", longitude: 2, reduced: true },
  ].entries()) {
    const user = f.snapshot.battle.usersState[0]!;
    f.snapshot.battle = {
      ...f.snapshot.battle,
      usersState: [
        {
          ...user,
          spriteAction: {
            id: `ground-${index}`,
            animation: scenario.animation as "shoot" | "slash",
            longitude: scenario.longitude,
            latitude: 2,
          },
        },
        f.snapshot.battle.usersState[1]!,
      ],
    };
    f.actors.sync(f.snapshot);
    f.update(index * 2000, 0, scenario.reduced);
    f.update(index * 2000 + 500, 0, scenario.reduced);
    expect(f.actors.records.get("a")!.art.position.length()).toBe(0);
  }
});

it("waits for a late boss rig and gives the next attack its own windup", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const waiting = deferred<void>();
  f.load.mockImplementationOnce(async ({ signal }) => {
    await waiting.promise;
    const motion = makeMotion(signal);
    f.loaded.push(motion);
    return motion;
  });
  const [first, foe] = f.snapshot.battle.usersState;
  const form = f.user("second");
  f.snapshot.battle.usersState = [
    { ...first!, leftBattle: true, curHealth: 0 },
    foe!,
    form,
  ];
  f.actors.sync(f.snapshot);
  f.actors.transform("second", "a");
  f.update(100);
  const attack = {
    id: "counter",
    animation: "slash" as const,
    longitude: 5,
    latitude: 2,
  };
  f.snapshot.battle.usersState[2] = { ...form, spriteAction: attack };
  f.actors.sync(f.snapshot);
  f.update(4000);
  expect(f.actors.records.get("a")?.art.visible).toBe(true);
  expect(f.actors.cue("second", attack.id)).toBe(0);
  waiting.resolve();
  await f.actors.ready();
  f.update(4100);
  expect(f.actors.records.has("a")).toBe(false);
  const motion = f.loaded.at(-1)!;
  expect(motion.render).toHaveBeenLastCalledWith("slash", 0, false);
  f.update(4500);
  expect(f.actors.cue("second", attack.id)).toBeCloseTo(0.4);
  expect(motion.render).toHaveBeenLastCalledWith("slash", 0.4, false);
});

it("lets a counterattack interrupt the arrival pose and previous hit reaction", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  f.actors.transform("a", "previous");
  f.update(100);
  const motion = f.loaded[0]!;
  expect(motion.render).toHaveBeenLastCalledWith("spellcast", 0, false);
  f.actors.react("a", { x: 1, z: 0 }, "light");
  f.snapshot.battle.usersState[0] = f.user("a", {
    spriteAction: { id: "reply", animation: "punch", longitude: 5, latitude: 2 },
  });
  f.actors.sync(f.snapshot);
  f.update(200);
  expect(motion.render).toHaveBeenLastCalledWith("punch", 0, false);
  expect(f.actors.records.get("a")?.arrival).toBeUndefined();
  f.update(700);
  expect(f.actors.cue("a", "reply")).toBeCloseTo(0.5);
  expect(motion.render).toHaveBeenLastCalledWith("punch", 0.5, false);
});

it("hands the visible boss directly to a third form when the middle rig is still pending", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const gates = [deferred<void>(), deferred<void>()];
  for (const gate of gates)
    f.load.mockImplementationOnce(async ({ signal }) => {
      await gate.promise;
      return makeMotion(signal);
    });
  const [first, foe] = f.snapshot.battle.usersState;
  const middle = f.user("middle");
  f.snapshot.battle.usersState = [
    { ...first!, leftBattle: true, curHealth: 0 },
    foe!,
    middle,
  ];
  f.actors.sync(f.snapshot);
  f.actors.transform("middle", "a");
  f.update(100);
  f.snapshot.battle.usersState[2] = { ...middle, leftBattle: true, curHealth: 0 };
  f.snapshot.battle.usersState.push(f.user("last"));
  f.actors.sync(f.snapshot);
  f.actors.transform("last", "middle");
  f.update(4100);
  expect(f.actors.records.get("a")?.art.visible).toBe(true);
  expect(f.actors.records.has("middle")).toBe(false);
  expect(f.actors.records.get("last")?.art.visible).toBe(false);
  for (const gate of gates) gate.resolve();
  await f.actors.ready();
  f.update(4200);
  expect(f.actors.records.has("a")).toBe(false);
  expect(f.actors.records.get("last")?.art.visible).toBe(true);
  expect(f.actors.proxies()).toHaveLength(2);
});

it("waits for a replacement rig without replaying an arrival skipped while loading", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const gate = deferred<void>();
  f.load.mockImplementationOnce(async ({ signal }) => {
    await gate.promise;
    return makeMotion(signal);
  });
  const [first, foe] = f.snapshot.battle.usersState;
  f.snapshot.battle.usersState = [
    { ...first!, leftBattle: true, curHealth: 0 },
    foe!,
    f.user("next"),
  ];
  f.actors.sync(f.snapshot);
  f.actors.transform("next", "a");
  f.update(100, 0.1, true);
  expect(f.actors.records.get("a")?.art.visible).toBe(true);
  expect(f.actors.records.get("next")?.art.visible).toBe(false);
  f.update(150);
  gate.resolve();
  await f.actors.ready();
  f.update(200);
  expect(f.actors.records.has("a")).toBe(false);
  const next = f.actors.records.get("next")!;
  expect(next.art.visible).toBe(true);
  expect(next.arrival).toBeUndefined();
  expect(next.visual?.motion?.render).toHaveBeenLastCalledWith(
    "combat",
    expect.any(Number),
    true,
  );
});

it("settles an active arrival when motion is disabled", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  f.actors.transform("a", "previous");
  f.update(100);
  expect(f.loaded[0]!.render).toHaveBeenLastCalledWith("spellcast", 0, false);
  f.update(150, 0.05, true);
  expect(f.actors.records.get("a")?.arrival).toBeUndefined();
  expect(f.loaded[0]!.render).toHaveBeenLastCalledWith("combat", 0, true);
  expect(f.actors.isAnimating()).toBe(false);
});

it("keeps an outgoing form standing until the new rig can play its arrival, then seeks without replaying it", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const old = f.actors.records.get("a")!;
  const waiting = deferred<void>();
  f.load.mockImplementationOnce(async (options) => {
    await waiting.promise;
    const motion = makeMotion(options.signal);
    f.loaded.push(motion);
    return motion;
  });
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      { ...f.snapshot.battle.usersState[0]!, leftBattle: true, curHealth: 0 },
      f.snapshot.battle.usersState[1]!,
      f.user("new", { longitude: 1, latitude: 2 }),
    ],
  };
  f.actors.sync(f.snapshot);
  f.actors.transform("new", "a");
  f.actors.update(
    { now: 16, delta: 0.016, reducedMotion: false },
    "new",
    undefined,
    new OrthographicCamera(),
    30,
  );
  expect(f.actors.records.get("new")!.ring.visible).toBe(false);
  expect(old.root.visible).toBe(true);
  expect(old.art.visible).toBe(true);
  expect(f.actors.records.get("new")!.art.visible).toBe(false);
  f.update(2500);
  expect(old.root.visible).toBe(true);
  expect(old.art.visible).toBe(true);
  waiting.resolve();
  await f.actors.ready();
  f.update(2516);
  expect(old.root.visible).toBe(false);
  expect(f.actors.records.has("a")).toBe(false);
  expect(f.loaded[0]!.dispose).toHaveBeenCalledTimes(1);
  expect(f.actors.records.get("new")!.art.visible).toBe(true);
  expect(f.loaded.at(-1)!.render).toHaveBeenLastCalledWith("spellcast", 0, false);
  f.actors.snap(true);
  f.update(2532);
  expect(f.actors.records.get("new")!.arrival).toBeUndefined();
  expect(f.loaded.at(-1)!.render).toHaveBeenLastCalledWith(
    "combat",
    expect.any(Number),
    true,
  );
});

it("skips departed forms on replay seeks and restores them on rewind", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const original = f.snapshot.battle;
  const departed = f.actors.records.get("a")!;
  const later = {
    ...original,
    usersState: [
      f.user("a", { leftBattle: true, curHealth: 0 }),
      f.user("absent", { leftBattle: true, curHealth: 0 }),
      original.usersState[1]!,
    ],
  };
  f.actors.sync({ battle: later }, true);
  f.actors.snap(true);
  await f.actors.ready();
  f.update(900);
  expect(f.actors.records.size).toBe(1);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.grave).not.toHaveBeenCalled();
  expect(f.actors.hit(departed.proxy)).toBeNull();
  expect(f.loaded[0]!.dispose).toHaveBeenCalledTimes(1);
  f.actors.sync({ battle: original }, true);
  f.actors.snap(true);
  await f.actors.ready();
  f.update(0, 0);
  expect(f.load).toHaveBeenCalledTimes(3);
  expect(f.actors.proxies()).toHaveLength(2);
  expect(f.actors.records.get("a")?.art.visible).toBe(true);
});

it("releases a departing clone without loading a grave or changing its owner", async () => {
  const f = fixture();
  await f.actors.ready();
  const clone = f.user("copy", {
    isOriginal: false,
    isSummon: true,
    controllerId: "a",
    longitude: 2,
  });
  const battle = {
    ...f.snapshot.battle,
    usersState: [...f.snapshot.battle.usersState, clone],
  };
  f.actors.sync({ battle });
  await f.actors.ready();
  f.update(16);
  const copy = f.actors.records.get("copy")!;
  expect(copy.ring.visible).toBe(true);
  expect(f.actors.proxies()).toHaveLength(3);
  clone.leftBattle = true;
  f.actors.sync({ battle });
  f.update(32);
  expect(f.actors.records.has("copy")).toBe(false);
  expect(f.actors.hit(copy.proxy)).toBeNull();
  expect(f.actors.proxies()).toHaveLength(2);
  expect(f.loaded[2]!.dispose).toHaveBeenCalledTimes(1);
  expect(f.loaded[0]!.dispose).not.toHaveBeenCalled();
  expect(f.grave).not.toHaveBeenCalled();
});

it("removes hidden actors from playback and restores them without a stale walk on seek", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const old = f.actors.records.get("b")!;
  const hidden = f.user("b", { hidden: true, longitude: 2 });
  const a = f.snapshot.battle.usersState[0]!;
  f.snapshot.battle = { ...f.snapshot.battle, usersState: [a, hidden] };
  f.actors.sync(f.snapshot);
  f.update(1000, 1);
  expect(f.options.onStep).not.toHaveBeenCalled();
  expect(f.actors.position("b")).toBeUndefined();
  expect(f.actors.hit(old.proxy)).toBeNull();
  expect(f.actors.proxies()).toHaveLength(1);
  f.actors.sync(f.snapshot, true);
  expect(f.actors.records.has("b")).toBe(false);
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [a, { ...hidden, hidden: false }],
  };
  f.actors.sync(f.snapshot, true);
  f.actors.snap(true);
  await f.actors.ready();
  f.update(1016);
  expect(f.actors.proxies()).toHaveLength(2);
  expect(f.actors.records.get("b")?.walk).toBeUndefined();
  expect(f.actors.records.get("b")?.tile.col).toBe(2);
});

it("keeps a single full-size fighter while waiting for the fall, then settles the marker on seek", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const record = f.actors.records.get("a")!;
  const height = record.proxy.scale.y;
  f.loaded[0]!.readyFor.mockReturnValue(false);
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [f.user("a", { curHealth: 0, isOriginal: true })],
  };
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.update(20);
  expect(record.art.visible).toBe(true);
  expect(record.proxy.scale.y).toBe(height);
  const countMarkers = () => {
    let count = 0;
    f.actors.container.traverse((object) => {
      if (object instanceof InstancedMesh && object.name !== "combat-resource-meters")
        count += object.count;
    });
    return count;
  };
  expect(countMarkers()).toBe(0);
  f.actors.snap(true);
  f.update(40);
  expect(record.art.visible).toBe(false);
  expect(countMarkers()).toBe(1);
});

it("settles prior health losses when seeking to a different replay frame", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: f.snapshot.battle.usersState.map((user) => ({ ...user, curHealth: 1 })),
  };
  f.actors.sync(f.snapshot, true);
  f.actors.snap(true);
  f.update(16);
  expect(f.actors.isAnimating()).toBe(false);
});

it("wakes reduced-motion combat to replace a temporary portrait without dropping the target", async () => {
  vi.useFakeTimers();
  try {
    const f = fixture();
    await f.actors.ready();
    f.load
      .mockRejectedValueOnce(new Error("Missing rig"))
      .mockRejectedValueOnce(new Error("Still offline"));
    f.snapshot.battle.usersState = [f.user("new")];
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    f.update(0, 0, true);
    const fighter = f.actors.records.get("new")!;
    const portrait = fighter.visual?.fallback?.sprite;
    expect(portrait?.parent).toBe(fighter.art);
    expect(f.actors.missingAssets).toBe(1);
    expect(f.actors.proxies()).toContain(fighter.proxy);
    f.options.invalidate.mockClear();
    vi.advanceTimersByTime(29999);
    expect(f.options.invalidate).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(f.options.invalidate).toHaveBeenCalledTimes(1);
    f.update(30000, 0, true);
    await f.actors.ready();
    expect(f.image).toHaveBeenCalledTimes(1);
    expect(fighter.visual?.fallback?.sprite).toBe(portrait);
    vi.advanceTimersByTime(30000);
    f.update(60000, 0, true);
    await f.actors.ready();
    expect(fighter.visual?.motion?.root.parent).toBe(fighter.art);
    expect(portrait?.parent).toBeNull();
    expect(f.actors.missingAssets).toBe(0);
    expect(f.actors.proxies()).toContain(fighter.proxy);
    f.options.invalidate.mockClear();
    vi.advanceTimersByTime(30000);
    expect(f.options.invalidate).not.toHaveBeenCalled();
  } finally {
    vi.useRealTimers();
  }
});

it("requests a missing portrait only once and cancels its retry when the actor disappears", async () => {
  vi.useFakeTimers();
  try {
    const f = fixture();
    await f.actors.ready();
    f.image.mockRejectedValue(new Error("Missing portrait"));
    f.snapshot.battle.usersState = [f.user("new", { spriteAppearance: undefined })];
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    expect(f.image).toHaveBeenCalledTimes(1);
    expect(f.actors.missingAssets).toBe(1);
    f.snapshot.battle.usersState = [];
    f.actors.sync(f.snapshot, true);
    f.options.invalidate.mockClear();
    vi.advanceTimersByTime(30000);
    expect(f.options.invalidate).not.toHaveBeenCalled();
    expect(f.actors.records.size).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("discards a rig that cannot draw its first combat pose", async () => {
  const f = fixture();
  await f.actors.ready();
  const broken = makeMotion(f.controller.signal);
  broken.render.mockImplementation(() => {
    throw new Error("Missing pose");
  });
  f.load.mockResolvedValueOnce(broken);
  f.snapshot.battle.usersState = [f.user("new")];
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  const fighter = f.actors.records.get("new")!;
  expect(broken.dispose).toHaveBeenCalledTimes(1);
  expect(fighter.visual?.fallback?.sprite.parent).toBe(fighter.art);
  expect(f.actors.missingAssets).toBe(1);
});
