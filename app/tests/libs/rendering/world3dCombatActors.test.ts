import { afterEach, expect, it, vi } from "bun:test";
import {
  Bone,
  BoxGeometry,
  BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  Skeleton,
  SkinnedMesh,
  Sprite,
  SpriteMaterial,
  Vector3,
} from "three";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import type { BattleUserState, ReturnedBattle } from "@/libs/combat/types";
import { createHexGrid, type TerrainHex } from "@/libs/hexgrid";
import { createCombatPlayback } from "@/libs/rendering/scenes/combatPlayback";
import * as billboards from "@/libs/rendering/world3d/billboard";
import * as motions from "@/libs/rendering/world3d/characterMotion";
import { createWorldCombatActors } from "@/libs/rendering/world3d/combatActors";
import * as fitted from "@/libs/rendering/world3d/fittedAppearance";
import { wornFittedAttachments } from "@/libs/rendering/world3d/fittedAttachment";
import { loadFittedCombatMotion } from "@/libs/rendering/world3d/fittedCombatLoader";
import * as caster from "@/libs/rendering/world3d/fittedCombatMotion";
import {
  type FighterPlan,
  fittedCreatureCounter,
  type ReplayFighters,
  replayFighterActions,
} from "@/libs/rendering/world3d/fittedFighters";
import { foxTailShorts } from "@/libs/rendering/world3d/foxEquipment";
import * as media from "@/libs/rendering/world3d/modelMedia";
import {
  WORLD_WATER_DROP,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { footfallSound } from "@/libs/rendering/world3d/travelSounds";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import type { CharacterModelDetail } from "@/validators/characterModel";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";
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
    currentDetail: () => "full" as const,
    setDetail: vi.fn(),
    readyFor: vi.fn((_name: string) => true),
    duration: vi.fn(() => 1),
    hasMissingAnimations: () => false,
    render: vi.fn(() => true),
  };
};
const fixture = (
  view?: { pixels: number; ceiling: CharacterModelDetail; resolution?: number },
  width = 8,
  height = 8,
  fittedFighters?: ReplayFighters | "live",
) => {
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
  const grid = createHexGrid(4, width, height, { x: 0, y: 0 }).map((tile) => {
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
      version: 1,
      usersState: [user("a"), user("b", { longitude: 5, direction: "right" })],
    }) as unknown as ReturnedBattle,
  };
  const camera = new OrthographicCamera();
  const options = {
      camera,
      fittedFighters,
      grid,
      positions: new Map<TerrainHex, { x: number; z: number }>(),
      pixelsPerMetre: view ? () => view.pixels : undefined,
      modelCeiling: view ? () => view.ceiling : undefined,
      modelPixelRatio: () => view?.resolution ?? 1,
      signal: controller.signal,
      onStep: vi.fn(),
      onError: vi.fn(),
      invalidate: vi.fn(),
    },
    actors = createWorldCombatActors(options);
  actors.sync(snapshot);
  const update = (now: number, delta = 0.016, reducedMotion = false) =>
    actors.update(
      { now, delta, reducedMotion },
      "a",
      undefined,
      camera,
      view?.pixels ?? 30,
    );
  return {
    actors,
    camera,
    options,
    snapshot,
    grid,
    user,
    update,
    async placeAdjacentFighters() {
      snapshot.battle.usersState = [
        user("a"),
        user("b", { longitude: 2, direction: "right" }),
      ];
      actors.sync(snapshot);
      await actors.ready();
      actors.snap(true);
      update(0);
    },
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

it("batches contact shadows only for living, visible models on the battle surface", async () => {
  const f = fixture();
  await f.actors.ready();
  const batch = f.actors.container.getObjectByName("ground-contacts") as InstancedMesh;
  const fighter = f.actors.records.get("a")!;
  fighter.tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean");
  f.actors.snap(true);
  f.update(0);
  expect(batch.count).toBe(2);
  expect(batch.renderOrder).toBeGreaterThan(10);
  expect(batch.renderOrder).toBeLessThan(fighter.ring.renderOrder);
  const matrix = new Matrix4();
  batch.getMatrixAt(0, matrix);
  const point = new Vector3().setFromMatrixPosition(matrix);
  expect(point.x).toBeCloseTo(fighter.root.position.x);
  expect(point.z).toBeCloseTo(fighter.root.position.z);
  expect(point.y).toBeCloseTo(-WORLD_WATER_DROP + 0.016);
  batch.getMatrixAt(1, matrix);
  expect(matrix.elements[13]).toBeGreaterThan(0.016);
  f.actors.sync({
    battle: {
      ...f.snapshot.battle,
      usersState: [f.user("a", { curHealth: 0 }), f.user("b", { hidden: true })],
    },
  });
  f.update(50);
  expect(batch.count).toBe(0);
  expect(batch.visible).toBe(false);
  f.actors.dispose();
  expect(batch.parent).toBeNull();
});

it("measures skinned hair once in the fighter's standing space", async () => {
  const f = fixture();
  await f.actors.ready();
  f.load.mockImplementation(async ({ signal }) => {
    const motion = makeMotion(signal);
    const geometry = new BoxGeometry(0.2, 0.1, 0.2).translate(0, 0.95, 0);
    const n = geometry.attributes.position!.count;
    geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(n * 4), 4));
    const weights = new BufferAttribute(new Float32Array(n * 4), 4);
    for (let i = 0; i < n; i++) weights.setX(i, 1);
    geometry.setAttribute("skinWeight", weights);
    const hair = new SkinnedMesh(geometry, f.material);
    const head = new Bone();
    hair.bind(new Skeleton([head]));
    const body = new Group();
    body.add(head, hair);
    body.scale.setScalar(1.85);
    motion.root.add(body);
    cleanups.push(() => {
      hair.skeleton.dispose();
      geometry.dispose();
    });
    return motion;
  });
  const usersState = [f.user("new")];
  f.actors.sync({ battle: { ...f.snapshot.battle, usersState } });
  await f.actors.ready();
  expect(f.actors.records.get("new")?.modelHeight).toBeCloseTo(1.85);
});

it("keeps a replay caster on one fitted rig alongside a regular fighter", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  const read = vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  const create = vi
    .spyOn(caster, "createFittedCombatMotion")
    .mockImplementation(async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => 0.48,
      guardDistance: () => 1.3,
      currentDetail: () => "medium" as const,
      finishPoseBlend: vi.fn(),
    }));
  const f = fixture(
    undefined,
    8,
    8,
    new Map([["a", { cues: new Set(["spellcast"]) }]]),
  );
  await f.actors.ready();
  expect(read).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledTimes(1);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.image).not.toHaveBeenCalled();
  const actor = f.actors.records.get("a")!;
  const motion = actor.visual!.motion!;
  const wrist = new Bone();
  motion.root.children[0]!.add(wrist);
  motion.render = (name) => {
    wrist.position.y = name === "spellcast" ? 1 : 0;
    return true;
  };
  f.update(0);
  f.snapshot.battle.usersState[0] = f.user("a", {
    spriteAction: { id: "cast", animation: "spellcast", longitude: 5, latitude: 2 },
  });
  f.actors.sync(f.snapshot);
  f.update(20);
  expect(actor.timing?.impact).toBe(0.48);
  expect(wrist.position.y).toBeCloseTo(0);
  f.update(60);
  expect(wrist.position.y).toBeCloseTo(0.5);
  expect(motion.finishPoseBlend).toHaveBeenCalled();
  f.update(100);
  expect(wrist.position.y).toBeCloseTo(1);
  expect(actor.visual?.motion).toBe(motion);
  expect(create).toHaveBeenCalledTimes(1);
  expect(f.options.onError).not.toHaveBeenCalled();
});

it("blends a repeated hit from the visible recoil without restarting at full weight", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => undefined,
      guardDistance: () => 1.3,
      finishPoseBlend: vi.fn(),
    }),
  );
  const f = fixture(undefined, 8, 8, new Map([["a", { cues: new Set(["hurt"]) }]]));
  await f.actors.ready();
  const motion = f.actors.records.get("a")!.visual!.motion!;
  const wrist = new Bone();
  motion.root.children[0]!.add(wrist);
  motion.render = (name, seconds) => {
    wrist.position.y = name === "hurt" ? seconds : 0;
    return true;
  };
  f.update(0);
  f.actors.react("a", { x: 1, z: 0 }, "heavy", 30);
  f.update(30);
  f.update(170);
  expect(wrist.position.y).toBeCloseTo(140 / 520);
  f.actors.react("a", { x: 1, z: 0 }, "heavy", 171);
  f.update(171);
  expect(wrist.position.y).toBeCloseTo(140 / 520);
  f.update(198.5);
  expect(wrist.position.y).toBeCloseTo((140 / 520 + 0.22) / 2);
});

it("keeps a throwing dagger on the belt when a replay ends before its throw", async () => {
  const appearance = {
    version: 1 as const,
    body: "male" as const,
    layers: [
      { slot: "body", profile: "body", color: "tan" } as const,
      { slot: "shirt", profile: "shirt", color: "white" } as const,
      { slot: "legs", profile: "pants", color: "black" } as const,
      { slot: "feet", profile: "sandals", color: "black" } as const,
      { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true } as const,
      { slot: "THROWN", profile: "dagger", color: "gold" } as const,
    ],
  };
  vi.spyOn(fitted, "readFittedAppearance").mockImplementation(
    async (saved, _signal, _sources, belt) => ({
      ...fitted.fittedAppearance(saved, { designs: {} }),
      attachments: wornFittedAttachments(saved, belt),
    }),
  );
  const create = vi
    .spyOn(caster, "createFittedCombatMotion")
    .mockImplementation(async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => undefined,
      guardDistance: () => 1.3,
      finishPoseBlend: vi.fn(),
    }));
  const motion = await loadFittedCombatMotion({
    appearance,
    detail: "medium",
    signal: new AbortController().signal,
    cues: new Set(["punch", "die"]),
    invalidate: vi.fn(),
    onError: vi.fn(),
  });
  expect(create.mock.calls[0]?.[0].look.attachments).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ socket: "Hips", color: "gold" }),
      expect.objectContaining({ socket: "LeftStow", color: "gray" }),
    ]),
  );
  motion?.dispose();
});

it("keeps the drawn weapon when a partial replay seeks directly to a knockout", async () => {
  vi.spyOn(fitted, "readFittedAppearance").mockImplementation(
    async (look, _signal, _sources, belt) => ({
      ...fitted.fittedAppearance(look, { designs: {} }),
      attachments: wornFittedAttachments(look, belt),
    }),
  );
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => 0.5,
      guardDistance: () => 1.25,
      bladeDistance: () => 1.2,
      finishPoseBlend: vi.fn(),
    }),
  );
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  const base = resolveSpriteAppearance({});
  const armed = f.user("attacker", {
    spriteAppearance: {
      ...base,
      layers: [...base.layers, { slot: "HAND_1", profile: "sword", color: "black" }],
    },
  });
  const opponent = f.user("target", {
    direction: "right",
    longitude: 2,
    curHealth: 100,
  });
  const slash = {
    ...armed,
    spriteAction: { id: "cut", longitude: 2, latitude: 2, animation: "slash" as const },
  };
  const recordedPrevious = {
    ...f.snapshot.battle,
    version: 10,
    usersState: [armed, opponent],
  };
  const battle = {
    ...recordedPrevious,
    version: 11,
    usersState: [slash, { ...opponent, curHealth: 0 }],
  };
  const seek = async (prior: ReturnedBattle) => {
    f.actors.sync({ battle, recordedVersion: 10, recordedPrevious: () => prior }, true);
    f.actors.snap(true);
    await f.actors.ready();
    return f.actors.records
      .get(armed.userId)!
      .fitted?.bladeTargets?.has(opponent.userId);
  };
  expect(await seek(recordedPrevious)).toBe(true);
  expect(await seek({ ...recordedPrevious, id: "another" })).toBeFalsy();
  expect(await seek({ ...recordedPrevious, version: 8 })).toBeFalsy();
  expect(
    await seek({
      ...recordedPrevious,
      usersState: [armed, { ...opponent, userId: "other" }],
    }),
  ).toBeFalsy();
});

it("waits for a seek to use the completed recording for a spent projectile", async () => {
  const base = resolveSpriteAppearance({});
  const armed = {
    ...base,
    layers: [
      ...base.layers,
      { slot: "THROWN", profile: "shuriken", color: "black" } as const,
    ],
  };
  vi.spyOn(fitted, "readFittedAppearance").mockImplementation(
    async (look, _signal, _sources, belt) => ({
      ...fitted.fittedAppearance(look, { designs: {} }),
      attachments: wornFittedAttachments(look, belt),
    }),
  );
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => 0.5,
      guardDistance: () => 1.3,
      finishPoseBlend: vi.fn(),
    }),
  );
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  const user = f.user("thrower", { spriteAppearance: armed });
  const spent = {
    ...user,
    spriteAppearance: base,
    spriteAction: {
      id: "throw",
      animation: "throw" as const,
      longitude: 5,
      latitude: 2,
    },
  };
  const frames = [user, spent].map((actor, version) => ({
    ...f.snapshot.battle,
    version,
    usersState: [actor, f.user("guard", { direction: "right", longitude: 5 })],
  }));
  const battle = frames[1]!;
  const completedFighters = replayFighterActions(frames);
  expect(completedFighters.get(user.userId)?.star).toBeDefined();
  const partial = { battle, recordedVersion: 1 };
  f.actors.sync(partial, true);
  await f.actors.ready();
  const actor = f.actors.records.get(user.userId)!;
  expect(actor.fitted?.star).toBeUndefined();
  const recordedPrevious = frames[0]!;
  f.actors.sync({ ...partial, recordedPrevious: () => recordedPrevious }, true);
  await f.actors.ready();
  expect(actor.fitted?.star?.appearance).toEqual(armed);
  expect(actor.starSpent).toBe(true);
  f.actors.sync(
    {
      ...partial,
      recordedPrevious: () => ({
        ...recordedPrevious,
        usersState: [
          { ...user, spriteAppearance: { ...armed, body: "female" } },
          recordedPrevious.usersState[1]!,
        ],
      }),
    },
    true,
  );
  await f.actors.ready();
  expect(actor.fitted?.star).toBeUndefined();
  const previous = actor.visual;
  const complete = { ...partial, completedFighters };
  f.actors.sync(complete);
  await f.actors.ready();
  expect(actor.visual).toBe(previous);
  expect(actor.fitted?.star).toBeUndefined();
  f.actors.sync(complete, true);
  f.actors.snap(true);
  await f.actors.ready();
  expect(actor.fitted?.star?.appearance).toEqual(armed);
  expect(actor.starSpent).toBe(true);
  f.actors.sync({ battle: frames[0]!, recordedVersion: 0 }, true);
  await f.actors.ready();
  expect(actor.starSpent).toBe(false);
  expect(actor.fitted?.star?.appearance).toEqual(armed);
});

it("uses the current belt on a replay seek when a throw needs the standard rig", async () => {
  const base = resolveSpriteAppearance({});
  const armed = {
    ...base,
    layers: [
      ...base.layers,
      { slot: "THROWN", profile: "shuriken", color: "black" } as const,
    ],
  };
  const user = makeBattleUser("a", {
    isAi: false,
    isOriginal: true,
    spriteAppearance: armed,
  });
  const spent = {
    ...user,
    spriteAppearance: base,
    spriteAction: {
      id: "star",
      animation: "throw" as const,
      longitude: 5,
      latitude: 2,
    },
  };
  const frames = [user, spent].map(
    (player) =>
      makeCompleteBattle({ usersState: [player] }) as unknown as ReturnedBattle,
  );
  const plan = replayFighterActions(frames);
  expect(plan.get("a")?.star).toBeDefined();
  const gate = deferred<void>();
  const look = fitted.fittedAppearance(base, { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockImplementation(async () => {
    await gate.promise;
    return { ...look, parts: [...look.parts, "gloves"] };
  });
  const f = fixture(undefined, 8, 8, plan);
  const sync = (spriteAppearance: typeof base) => {
    f.snapshot.battle.usersState[0] = f.user("a", { spriteAppearance });
    f.actors.sync(f.snapshot, true);
  };
  sync(armed);
  gate.resolve();
  await f.actors.ready();
  const actor = f.actors.records.get("a")!;
  expect(actor.fitted).toBeUndefined();
  expect(f.load.mock.calls.at(-1)?.[0].appearance).toEqual(armed);
  const visible = actor.visual;
  sync(base);
  await f.actors.ready();
  expect(actor.visual).not.toBe(visible);
  expect(f.load.mock.calls.at(-1)?.[0].appearance).toEqual(base);
  sync(armed);
  await f.actors.ready();
  expect(f.load.mock.calls.at(-1)?.[0].appearance).toEqual(armed);
});

it("falls back per fighter on unsupported weapons or a failed fitted load", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance")
    .mockResolvedValueOnce({
      ...look,
      attachments: [
        {
          socket: "LeftStow",
          profile: "trident",
          color: "black",
          secondary: "brown",
          grip: "gray",
        },
      ],
    })
    .mockResolvedValueOnce(look);
  const error = new Error("Missing casting clip");
  const create = vi.spyOn(caster, "createFittedCombatMotion").mockRejectedValue(error);
  const f = fixture(
    undefined,
    8,
    8,
    new Map([
      ["a", { cues: new Set(["spellcast"]) }],
      ["b", { cues: new Set(["spellcast"]) }],
    ]),
  );
  await f.actors.ready();
  expect(create).toHaveBeenCalledTimes(1);
  expect(f.options.onError).toHaveBeenCalledWith(error);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.image).not.toHaveBeenCalled();
});

it("settles a recorded walk when the route ends without replaying it in place", async () => {
  const f = fixture();
  await f.actors.ready();
  const actor = f.actors.records.get("a")!;
  const motion = f.loaded[0]!;
  f.update(0);
  f.snapshot.battle.usersState[0] = f.user("a", {
    longitude: 2,
    spriteAction: { id: "step", animation: "walk", longitude: 2, latitude: 2 },
  });
  f.actors.sync(f.snapshot);
  expect(actor.walk).toBeDefined();
  f.update(20);
  expect(motion.render).toHaveBeenLastCalledWith("walk", expect.any(Number), true);
  for (let t = 40; actor.walk && t < 3000; t += 20) f.update(t, 0.02);
  expect(actor.walk).toBeUndefined();
  expect(actor.cue).toBeUndefined();
  f.actors.sync(f.snapshot);
  f.update(3000);
  expect(motion.render).toHaveBeenLastCalledWith("combat", expect.any(Number), true);
  expect(actor.timing).toBeUndefined();
});

it("alternates contacts across consecutive one-tile moves", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  let now = 0;
  for (const longitude of [2, 1]) {
    f.snapshot.battle.usersState[0] = f.user("a", { longitude });
    f.actors.sync(f.snapshot);
    for (let t = 0; t < 1000; t += 20) {
      now += 20;
      f.update(now, 0.02);
    }
  }
  expect(f.options.onStep).toHaveBeenCalledTimes(2);
  for (const step of [1, 2]) {
    expect(f.options.onStep).toHaveBeenNthCalledWith(
      step,
      expect.objectContaining({
        offset: footfallSound("ground", step, 0, false).offset,
      }),
    );
  }
});

it("alternates snow contacts along a jutsu path and falls silent at its destination", async () => {
  const f = fixture();
  await f.actors.ready();
  Object.assign(f.loaded[0]!, { strideLengths: { walk: 1.3, jog: 2.4, sprint: 3.1 } });
  for (const tile of f.grid) tile.spec = BUILTIN_TERRAINS_BY_KEY.get("snow");
  const actor = f.actors.records.get("a")!;
  f.update(0);
  f.snapshot.battle.usersState[0] = f.user("a", {
    longitude: 4,
    spriteAction: { id: "dash", animation: "spellcast", longitude: 5, latitude: 2 },
  });
  f.actors.sync(f.snapshot);
  const walk = actor.walk!;
  for (let t = 20; t < walk.duration; t += 20) f.update(t, 0.02);
  expect(f.options.onStep).toHaveBeenNthCalledWith(
    1,
    expect.objectContaining({ offset: footfallSound("snow", 1, 0, false).offset }),
  );
  expect(f.options.onStep).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({ offset: footfallSound("snow", 2, 0, false).offset }),
  );
  f.update(2000, 0.1);
  expect(actor.walk).toBeUndefined();
  f.options.onStep.mockClear();
  f.update(2050, 0.05);
  expect(f.options.onStep).not.toHaveBeenCalled();
});

it("plays a distance-matched sprint through a fast combat path and its redirects", async () => {
  const f = fixture();
  await f.actors.ready();
  const motion = f.loaded[0]!;
  expect(f.load.mock.calls[0]?.[0].travel).toBe(true);
  const sprint = 3.1;
  Object.assign(motion, { strideLengths: { walk: 1.3, jog: 2.4, sprint } });
  motion.duration.mockImplementation(() => 0.8);
  const actor = f.actors.records.get("a")!;
  const move = (longitude: number) => {
    f.snapshot.battle.usersState[0] = f.user("a", { longitude });
    f.actors.sync(f.snapshot);
    return actor.walk!;
  };
  f.update(0, 0);
  const first = move(4);
  expect(first.stride).toEqual({ gait: "sprint" });
  const reach = sprint * actor.art.scale.x;
  let now = 0;
  for (const ms of [33, 17, 50, 90, 8, 41]) {
    now += ms;
    f.update(now, ms / 1000);
    expect(first.cycles * reach).toBeCloseTo(first.travelled, 6);
    expect(motion.render).toHaveBeenLastCalledWith("walk", first.cycles * 0.8, true, {
      gait: "sprint",
    });
  }
  const redirected = move(6);
  expect(redirected.cycles).toBe(first.cycles);
  for (let i = 0; i < 60; i++) {
    const before = redirected.cycles;
    const dt = redirected.duration / 60;
    now += dt;
    f.update(now, dt / 1000);
    expect(redirected.cycles - before).toBeLessThanOrEqual((2.4 * dt) / 1000 + 1e-8);
    expect((redirected.cycles - first.cycles) * reach).toBeCloseTo(
      redirected.travelled,
      6,
    );
  }
  f.update(now + 1, 0.001);
  expect(actor.walk).toBeUndefined();
  expect(actor.tile.col).toBe(6);
  f.options.onStep.mockClear();
  move(3);
  f.update(now + 17, 0.016, true);
  expect(f.options.onStep).not.toHaveBeenCalled();
  expect(actor.walk).toBeUndefined();
  expect(actor.tile.col).toBe(3);
  expect(motion.render).toHaveBeenLastCalledWith("combat", 0, true);
});

it("waits briefly for the requested gait and uses stride data that arrived after sync", async () => {
  const f = fixture();
  await f.actors.ready();
  const motion = f.loaded[0]!;
  const actor = f.actors.records.get("a")!;
  const start = actor.root.position.clone();
  f.snapshot.battle.usersState[0] = f.user("a", { longitude: 2 });
  f.actors.sync(f.snapshot);
  const walk = actor.walk!;
  expect(walk.stride).toBeUndefined();
  Object.assign(motion, { strideLengths: { walk: 1.3, jog: 2.4, sprint: 3.1 } });
  motion.readyFor.mockImplementation((name) => name !== "walk");
  f.update(90, 0.09);
  expect(motion.readyFor).toHaveBeenCalledWith("walk", { gait: "sprint" });
  expect(walk.elapsed).toBe(0);
  expect(actor.root.position.equals(start)).toBe(true);
  expect(f.options.onStep).not.toHaveBeenCalled();
  motion.readyFor.mockReturnValue(true);
  f.update(106, 0.016);
  expect(walk.elapsed).toBe(16);
  expect(walk.travelled).toBeGreaterThan(0);
  expect(walk.cycles * 3.1 * actor.art.scale.x).toBeCloseTo(walk.travelled, 6);
  expect(motion.render).toHaveBeenLastCalledWith("walk", walk.cycles, true, {
    gait: "sprint",
  });
});

it("finishes a board crossing before the combat deadline even if the walk never becomes ready", async () => {
  const f = fixture(undefined, 12, 15);
  await f.actors.ready();
  const motion = f.loaded[0]!;
  Object.assign(motion, { strideLengths: { walk: 1.3, jog: 2.4, sprint: 3.1 } });
  motion.readyFor.mockImplementation((name) => name !== "walk");
  const actor = f.actors.records.get("a")!;
  f.snapshot.battle.usersState[0] = f.user("a", { longitude: 0, latitude: 0 });
  f.actors.sync(f.snapshot);
  f.actors.snap(true);
  f.snapshot.battle.usersState[0] = f.user("a", { longitude: 11, latitude: 14 });
  f.actors.sync(f.snapshot);
  const walk = actor.walk!;
  expect(walk.tiles.length).toBeGreaterThanOrEqual(19);
  for (let now = 50; now <= 3500 && actor.walk; now += 50) {
    f.update(now, 0.05);
    expect(walk.cycles * 3.1 * actor.art.scale.x).toBeCloseTo(walk.travelled, 6);
  }
  expect(walk.waited).toBeGreaterThan(0);
  expect(actor.walk).toBeUndefined();
  expect(actor.tile.col).toBe(11);
  expect(actor.tile.row).toBe(14);
  expect(walk.travelled).toBeCloseTo(walk.total, 6);
});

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
  f.actors.react("a", { x: 1, z: 0 }, "light", 5016);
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
    expect(f.loaded[0]!.setDetail).toHaveBeenLastCalledWith(
      radius ? "full" : "medium",
      expect.any(Number),
    );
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
  const tile = f.grid.getHex({ col: 4, row: 2 })!,
    point = worldGroundPoint(tile, tile.width);
  point.x += 0.8;
  f.options.positions.set(tile, point);
  f.actors.sync(f.snapshot);
  expect(f.update(100, 0.1)).toBe(true);
  expect(f.actors.position("a")!.distanceTo(start)).toBeGreaterThan(0);
  f.update(1000, 0.9);
  expect(
    f.actors
      .position("a")!
      .distanceTo(new Vector3(point.x, worldGroundHeight(tile), point.z)),
  ).toBeLessThan(1e-8);
  f.actors.snap(true);
  expect(f.actors.position("a")!.x).toBeCloseTo(point.x);
  expect(f.actors.records.get("a")!.target).toBe(tile);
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
  expect(motion.setDetail).toHaveBeenLastCalledWith("full", expect.any(Number));
  expect(motion.prepare).toHaveBeenCalledWith("shoot");
  expect(f.actors.cue("a", "shot", 100)).toBe(0);
  expect(f.actors.cueTiming("a", "shot")).toBeUndefined();
  for (const now of [200, 450, 1250]) {
    f.actors.update(
      { now, delta: 0.016, reducedMotion: false },
      "a",
      undefined,
      f.camera,
      100,
    );
    if (now === 450) {
      expect(f.actors.cue("a", "shot", 450)).toBeCloseTo(250 / 660);
      expect(f.actors.cueTiming("a", "stale")).toBeUndefined();
      expect(f.actors.cueTiming("a", "shot")).toEqual({
        startedAt: 200,
        durationMs: 660,
        impact: 0.7,
      });
    }
  }
  expect(f.actors.cue("a", "shot", 1250)).toBe(1);
});

it("retires a skipped or loading strike without replaying it on the next snapshot", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const motion = f.loaded[0]!;
  const sync = (id: string) => {
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id, animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
  };
  f.actors.finishCue("a", "skipped");
  sync("skipped");
  f.update(4000);
  expect(f.actors.cue("a", "skipped", 4000)).toBe(1);

  motion.readyFor.mockReturnValue(false);
  sync("cold");
  f.update(4100);
  expect(f.actors.cue("a", "cold", 4100)).toBe(0);
  f.actors.finishCue("a", "cold");
  motion.readyFor.mockReturnValue(true);
  sync("cold");
  f.update(8100);
  expect(f.actors.cue("a", "cold", 8100)).toBe(1);
  expect(motion.render).not.toHaveBeenCalledWith("punch", 0, false);

  sync("next");
  f.actors.finishCue("a", "cold");
  f.update(8300);
  expect(f.actors.cue("a", "next", 8300)).toBe(0);
  expect(motion.render).toHaveBeenLastCalledWith("punch", 0, false);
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
  expect(f.actors.cue("a", "one", 1000)).toBe(0);
  motion.readyFor.mockReturnValue(true);
  f.update(1100);
  f.update(1244);
  expect(f.actors.cue("a", "one", 1244)).toBeCloseTo(0.2, 6);
  expect(motion.render).toHaveBeenLastCalledWith(
    "slash",
    expect.closeTo(0.155, 6),
    false,
  );
  f.update(2300);
  expect(f.actors.cue("a", "one", 2300)).toBe(1);
  f.snapshot.battle = {
    ...f.snapshot.battle,
    usersState: [
      { ...f.snapshot.battle.usersState[0]!, spriteAction: { ...attack, id: "two" } },
      f.snapshot.battle.usersState[1]!,
    ],
  };
  f.actors.sync(f.snapshot);
  f.update(2400);
  expect(f.actors.cue("a", "two", 2400)).toBe(0);
  expect(motion.render).toHaveBeenLastCalledWith("slash", 0, false);
  expect(f.load).toHaveBeenCalledTimes(2);
});

it.each(["counter", "chain", "seek", "reduced"] as const)(
  "eases an overtaken lunge without holding up the next cue (%s)",
  async (mode) => {
    const f = fixture();
    await f.actors.ready();
    const punch = (id: string, longitude: number) => ({
      id,
      animation: "punch" as const,
      longitude,
      latitude: 2,
    });
    const target = f.user("b", { longitude: 2, direction: "right" });
    const initial = { ...f.snapshot.battle, usersState: [f.user("a"), target] };
    f.actors.sync({ battle: initial });
    f.actors.snap(true);
    f.update(0);
    const playback = createCombatPlayback(initial);
    const first = f.user("a", { spriteAction: punch("first", 2) });
    playback.receive({ ...initial, version: 2, usersState: [first, target] });
    const sample = (now: number) => {
      const battle = playback.tick({
        now,
        instant: false,
        moving: false,
        cue: f.actors.cue,
        timing: f.actors.cueTiming,
        contact: f.actors.contact,
        finishCue: f.actors.finishCue,
        projectilesArrived: () => true,
      });
      f.actors.sync({ battle });
      expect(f.update(now)).toBe(false);
    };
    sample(100);
    const counter = mode === "counter";
    playback.receive({
      ...initial,
      version: 3,
      usersState: counter
        ? [first, { ...target, spriteAction: punch("next", 1) }]
        : [f.user("a", { spriteAction: punch("next", 2) }), target],
    });
    sample(330);
    const actor = f.actors.records.get("a")!;
    const reach = actor.art.position.length();
    sample(449);
    expect(actor.cue?.id).toBe("first");
    const prior = actor.art.position.clone();
    // The jab is already retracting when the next queued action takes over.
    expect(prior.length() / reach).toBeCloseTo(0.29, 1);
    if (mode === "chain") Object.assign(f.loaded[0]!, { contact: () => 0.1 });
    sample(450);
    expect(f.actors.cueTiming(counter ? "b" : "a", "next")?.startedAt).toBe(450);
    expect(actor.art.position.distanceTo(prior)).toBeLessThan(prior.length() * 0.03);
    expect(actor.proxy.position.x).toBeCloseTo(actor.art.position.x);
    if (mode === "seek" || mode === "reduced") {
      if (mode === "seek") f.actors.snap(true);
      f.update(460, 0.01, mode === "reduced");
      expect(actor.art.position.length()).toBe(0);
      return;
    }
    if (counter) {
      sample(540);
      expect(actor.art.position.length()).toBeLessThan(prior.length() * 0.7);
      sample(650);
      expect(actor.art.position.length()).toBe(0);
    } else {
      sample(496);
      expect(actor.art.position.equals(actor.approach!)).toBe(true);
      expect(f.loaded[0]?.render).toHaveBeenLastCalledWith("punch", 0.1, false);
    }
  },
);

it("lands on the displayed strike frame and starts recoil at time zero", async () => {
  const f = fixture();
  await f.actors.ready();
  f.update(0);
  const attack = {
    id: "strike",
    animation: "punch" as const,
    longitude: 5,
    latitude: 2,
  };
  f.snapshot.battle.usersState[0] = f.user("a", { spriteAction: attack });
  f.actors.sync(f.snapshot);
  f.update(100);
  f.update(270);
  expect(f.actors.cue("a", "strike", 330)).toBeCloseTo(0.5);
  f.actors.react("b", { x: 1, z: 0 }, "heavy", 330);
  f.update(330, 0.06);
  expect(f.loaded[0]?.render).toHaveBeenLastCalledWith("punch", 0.5, false);
  expect(f.loaded[1]?.render).toHaveBeenLastCalledWith("hurt", 0, false);
  expect(f.actors.records.get("b")?.art.position.x).toBe(0);
  f.update(370, 0.04);
  expect(f.loaded[1]?.render).toHaveBeenLastCalledWith("hurt", 40 / 520, false);
});

it("shows the rig's contact pose at full reach on a slow frame without delaying recovery", async () => {
  const f = fixture();
  await f.actors.ready();
  const motion = f.loaded[0]!;
  const contact = vi.fn(() => 0.31);
  Object.assign(motion, { contact });
  const attacker = f.actors.records.get("a")!;
  const target = f.user("b", { longitude: 2, direction: "right" });
  f.snapshot.battle.usersState = [f.user("a"), target];
  f.actors.sync(f.snapshot);
  f.actors.snap(true);
  f.update(0);
  const attack = { id: "jab", animation: "punch" as const, longitude: 2, latitude: 2 };
  f.snapshot.battle.usersState = [f.user("a", { spriteAction: attack }), target];
  f.actors.sync(f.snapshot);
  f.update(100);
  contact.mockReturnValue(0.75);
  f.update(225);
  expect(f.actors.cueTiming("a", "jab")).toEqual({
    startedAt: 100,
    durationMs: 460,
    impact: 0.31,
  });
  expect(f.actors.cue("a", "jab", 265)).toBeCloseTo(165 / 460);
  f.actors.contact("a", "jab", 265);
  f.actors.sync(f.snapshot);
  f.update(265, 0.04);
  expect(motion.render).toHaveBeenLastCalledWith("punch", 0.31, false);
  expect(attacker.art.position.equals(attacker.approach!)).toBe(true);
  expect(attacker.proxy.position.x).toBe(attacker.art.position.x);
  f.actors.contact("a", "stale", 500);
  f.update(500, 0.04);
  expect(motion.render).toHaveBeenLastCalledWith(
    "punch",
    expect.closeTo(0.90574, 4),
    false,
  );
  expect(attacker.art.position.length()).toBeLessThan(attacker.approach!.length());
  f.update(1100, 0.6);
  expect(f.actors.cueTiming("a", "jab")).toBeUndefined();
  expect(attacker.art.position.length()).toBe(0);
});

it.each([
  ["throw", "hand-1"],
  ["shoot", "hand1"],
  ["shoot", "ArrowTip"],
  ["crossbow", "hand_l"],
  ["spellcast", "LeftHand"],
] as const)(
  "captures the %s release from %s through recovery and clears it on seek or landing",
  async (animation, joint) => {
    const f = fixture();
    await f.actors.ready();
    const motion = f.loaded[0]!;
    Object.assign(motion, { humanBody: "male" });
    const hand = new Bone();
    hand.name = joint;
    if (joint === "ArrowTip") {
      const grip = new Bone();
      grip.name = "LeftHand";
      motion.root.add(grip);
    }
    hand.position.set(0.5, 1.4, 0.8);
    motion.root.add(hand);
    f.actors.container.position.set(3, -5, 4);
    f.update(0);
    const shot = { id: "release", animation, longitude: 5, latitude: 2 };
    f.snapshot.battle.usersState[0] = f.user("a", { spriteAction: shot });
    f.actors.sync(f.snapshot);
    f.update(100);
    expect(f.actors.projectileOrigin("a")).toBeUndefined();
    const { durationMs, impact } = f.actors.cueTiming("a", "release")!;
    const now = 100 + durationMs * impact + 30;
    f.actors.contact("a", "release", now);
    const flight = makeEffect(
      "visual",
      { projectileAnimation: "bolt" },
      {
        longitude: 5,
        latitude: 2,
        creatorId: "a",
        projectileOnly: true,
      },
    );
    f.snapshot.battle.groundEffects = [flight];
    f.actors.sync(f.snapshot);
    f.update(now);
    const location = f.actors.container.worldToLocal(
      hand.getWorldPosition(new Vector3()),
    );
    expect(f.actors.projectileOrigin("a")?.equals(location)).toBe(true);
    hand.position.y += 0.7;
    f.update(now + 1500);
    expect(f.actors.cueTiming("a", "release")).toBeUndefined();
    f.actors.sync(f.snapshot);
    expect(f.actors.projectileOrigin("a")?.equals(location)).toBe(true);
    if (animation === "throw") f.actors.snap(true);
    else {
      f.snapshot.battle.groundEffects = [{ ...flight, id: "another" }];
      f.actors.sync(f.snapshot);
    }
    expect(f.actors.projectileOrigin("a")).toBeUndefined();
  },
);

it("does not reuse a spell with no projectile as the launch of an unrelated shot", async () => {
  const f = fixture();
  await f.actors.ready();
  const motion = f.loaded[0]!;
  Object.assign(motion, { humanBody: "male" });
  const hand = new Bone();
  hand.name = "LeftHand";
  motion.root.add(hand);
  f.update(0);
  f.snapshot.battle.usersState[0] = f.user("a", {
    spriteAction: { id: "buff", animation: "spellcast", longitude: 1, latitude: 2 },
  });
  f.actors.sync(f.snapshot);
  f.update(100);
  f.actors.contact("a", "buff", 700);
  f.update(700);
  f.snapshot.battle.groundEffects = [
    makeEffect(
      "visual",
      { projectileAnimation: "bolt" },
      {
        longitude: 5,
        latitude: 2,
        creatorId: "a",
        projectileOnly: true,
      },
    ),
  ];
  f.actors.sync(f.snapshot);
  expect(f.actors.projectileOrigin("a")).toBeUndefined();
});

it("faces an adjacent melee attacker through landing and restores ordinary facing on seek", async () => {
  const f = fixture();
  const other = f.user("0", { longitude: 2, latitude: 1 });
  const defender = f.user("b", { longitude: 2, latitude: 2, direction: "right" });
  const players = [defender, other, f.user("a")];
  f.snapshot.battle.usersState = players;
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.actors.snap(true);
  f.update(0);
  const b = f.actors.records.get("b")!;
  const facing = (id: string) => {
    const dir = f.actors.position(id)!.clone().sub(b.root.position);
    return Math.atan2(dir.x, dir.z);
  };
  expect(b.yaw).toBeCloseTo(facing("0"));
  const target = { latitude: 2, longitude: 2 };
  const punch = f.user("a", {
    spriteAction: { ...target, id: "jab", animation: "punch" },
  });
  f.snapshot.battle.usersState = [defender, other, punch];
  f.actors.sync(f.snapshot);
  f.update(100);
  expect(b.yaw).toBeCloseTo(facing("a"));
  f.snapshot.battle.usersState = [punch, other, { ...defender, curHealth: 85 }];
  f.actors.sync(f.snapshot);
  f.update(600);
  expect(b.yaw).toBeCloseTo(facing("a"));
  f.actors.snap(true);
  expect(b.yaw).toBeCloseTo(facing("0"));
  f.snapshot.battle.usersState = [
    defender,
    other,
    f.user("a", { spriteAction: { ...target, id: "spell", animation: "spellcast" } }),
  ];
  f.actors.sync(f.snapshot);
  f.update(700);
  expect(b.yaw).toBeCloseTo(facing("0"));
});

it("keeps the impact heading through defeat while other opponents move", async () => {
  const f = fixture();
  const defender = f.user("b", { longitude: 2, latitude: 2, direction: "right" });
  const other = f.user("0", { longitude: 2, latitude: 1 });
  f.snapshot.battle.usersState = [defender, other, f.user("a")];
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.actors.snap(true);
  f.update(0);
  const target = f.actors.records.get("b")!;
  const bystander = target.yaw;
  const punch = f.user("a", {
    spriteAction: { id: "jab", animation: "punch", latitude: 2, longitude: 2 },
  });
  f.snapshot.battle.usersState = [defender, other, punch];
  f.actors.sync(f.snapshot);
  f.update(100);
  const heading = target.yaw;
  expect(heading).not.toBeCloseTo(bystander);
  const fallen = { ...defender, curHealth: 0 };
  f.snapshot.battle.usersState = [fallen, other, punch];
  f.actors.sync(f.snapshot);
  f.update(600);
  expect(target.yaw).toBeCloseTo(heading);
  f.snapshot.battle.usersState = [fallen, { ...other, latitude: 3 }, f.user("a")];
  f.actors.sync(f.snapshot);
  f.update(1510);
  expect(target.yaw).toBeCloseTo(heading);
  f.actors.snap(true);
  expect(target.yaw).not.toBeCloseTo(heading);
});

it("faces the melee destination when a strike follows movement in the same update", async () => {
  const f = fixture();
  const defender = f.user("b", { longitude: 2, latitude: 2, direction: "right" });
  f.snapshot.battle.usersState = [defender, f.user("a", { longitude: 4 })];
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  f.actors.snap(true);
  f.update(0);
  f.snapshot.battle.usersState = [
    defender,
    f.user("a", {
      spriteAction: { id: "rush", animation: "slash", longitude: 2, latitude: 2 },
    }),
  ];
  f.actors.sync(f.snapshot);
  const a = f.actors.records.get("a")!;
  const b = f.actors.records.get("b")!;
  expect(a.walk).toBeDefined();
  const from = worldGroundPoint(a.target, a.target.width);
  expect(b.yaw).toBeCloseTo(
    Math.atan2(from.x - b.root.position.x, from.z - b.root.position.z),
  );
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
  f.actors.react("b", { x: 1, z: 0 }, "heavy", 100);
  f.update(200);
  expect(f.actors.cue("a", "one", 200)).toBeCloseTo(100 / 720);
  f.update(220, 0.02, true);
  expect(f.actors.cue("a", "one", 220)).toBe(1);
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
  expect(f.actors.cue("a", "two", 400)).toBe(0);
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
    if (object instanceof InstancedMesh && object.geometry === f.geometry)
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

it.each([true, false])(
  "paces zoom changes and drops superseded requests with reduced motion %s",
  async (reduced) => {
    const view = { pixels: 120, ceiling: "full" as CharacterModelDetail };
    const f = fixture(view);
    await f.actors.ready();
    f.update(0, 0.016, reduced);
    const a = f.loaded[0]!,
      b = f.loaded[1]!;
    view.pixels = 20;
    f.update(16, 0.016, reduced);
    expect(a.setDetail).toHaveBeenLastCalledWith("distant", 54);
    expect(b.setDetail).toHaveBeenLastCalledWith("full", expect.any(Number));
    expect(f.actors.isAnimating()).toBeTrue();
    expect(f.actors.records.get("b")!.art.visible).toBeTrue();
    view.pixels = 50;
    f.update(32, 0.016, reduced);
    f.update(48, 0.016, reduced);
    for (const actor of [a, b])
      expect(actor.setDetail).toHaveBeenLastCalledWith("medium", expect.any(Number));
    expect(b.setDetail).not.toHaveBeenCalledWith("distant", expect.any(Number));
    expect(f.load).toHaveBeenCalledTimes(2);
    f.actors.dispose();
  },
);

it("sizes both loaded and active models by the render resolution", async () => {
  const view = { pixels: 50, resolution: 0.5, ceiling: "full" as const };
  const f = fixture(view);
  await f.actors.ready();
  expect(f.load.mock.calls[0]?.[0].detail).toBe("distant");
  f.update(0);
  expect(f.loaded[0]?.setDetail).toHaveBeenLastCalledWith("distant", 67.5);
  view.resolution = 1;
  f.update(100);
  expect(f.loaded[0]?.setDetail).toHaveBeenLastCalledWith("medium", 135);
});

it("foreshortens standing fighters while keeping other bodies at their own footprint", async () => {
  const view = { pixels: 50, resolution: 1, ceiling: "full" as const };
  const f = fixture(view);
  await f.actors.ready();
  f.camera.rotation.x = -Math.PI / 2;
  f.camera.updateMatrixWorld(true);
  f.snapshot.battle.usersState = [
    f.user("human"),
    f.user("dummy", {
      spriteAppearance: {
        version: 1,
        body: "male",
        layers: [{ slot: "body", profile: "training-dummy", color: "brown" }],
      },
    }),
  ];
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  expect(f.load.mock.calls.at(-2)?.[0].detail).toBe("distant");
  expect(f.load.mock.calls.at(-2)?.[0].height).toBeCloseTo(45);
  expect(f.load.mock.calls.at(-1)?.[0].detail).toBe("medium");
  f.update(0);
  expect(f.loaded.at(-2)?.setDetail.mock.calls.at(-1)?.[0]).toBe("distant");
  expect(f.loaded.at(-2)?.setDetail.mock.calls.at(-1)?.[1]).toBeCloseTo(45);
  expect(f.loaded.at(-1)?.setDetail).toHaveBeenLastCalledWith("medium", 135);
  f.camera.rotation.x = 0;
  f.update(100);
  expect(f.loaded.at(-2)?.setDetail).toHaveBeenLastCalledWith("medium", 135);
});

it("applies the entire detail change together for an instant replay seek", async () => {
  const f = fixture({ pixels: 120, ceiling: "full" });
  await f.actors.ready();
  f.update(0);
  f.actors.update(
    { now: 30, delta: 0, instant: true, reducedMotion: false },
    "a",
    undefined,
    f.camera,
    20,
  );
  for (const actor of f.loaded)
    expect(actor.setDetail).toHaveBeenLastCalledWith("distant", expect.any(Number));
  f.actors.dispose();
});

it("caps cold combat reads and waits for the current layout when zoom supersedes a pending outfit", async () => {
  const view = { pixels: 180, ceiling: "medium" as CharacterModelDetail };
  const f = fixture(view);
  expect(f.load.mock.calls.map(([request]) => request.detail)).toEqual([
    "medium",
    "medium",
  ]);
  await f.actors.ready();
  f.update(0);
  const old = f.loaded[0]!,
    waiting = deferred<ReturnType<typeof makeMotion>>();
  f.load.mockImplementationOnce(() => waiting.promise);
  const replacement = f.snapshot.battle.usersState[0]!;
  const appearance = structuredClone(replacement.spriteAppearance!);
  appearance.body = "female";
  f.snapshot.battle.usersState[0] = { ...replacement, spriteAppearance: appearance };
  f.actors.sync(f.snapshot);
  const stale = f.load.mock.calls.at(-1)![0].signal;
  const ready = f.actors.ready();
  view.pixels = 5;
  f.update(100);
  expect(stale.aborted).toBeTrue();
  expect(f.load.mock.calls.at(-1)![0].detail).toBe("distant");
  expect(old.root.parent).not.toBeNull();
  await ready;
  const latest = f.loaded.at(-1)!;
  expect(old.dispose).toHaveBeenCalledTimes(1);
  expect(latest.root.parent).not.toBeNull();
  const late = makeMotion(stale);
  waiting.resolve(late);
  await Promise.resolve();
  expect(late.dispose).toHaveBeenCalledTimes(1);
  expect(late.render).not.toHaveBeenCalled();
  expect(latest.root.parent).not.toBeNull();
  expect(f.options.onError).not.toHaveBeenCalled();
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
  f.update(1144);
  expect(record.art.position.length()).toBeCloseTo(
    record.approach!.length() * 0.221,
    2,
  );
  f.update(1288);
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
      2000 * i + (animation === "slash" ? 288 : animation === "thrust" ? 319 : 230),
    );
    expect(record.root.position.equals(origin)).toBe(true);
    if (i >= 2) expect(record.art.position.length()).toBe(0);
    else
      expect(
        origin.clone().add(record.art.position).distanceTo(f.actors.position("b")!),
      ).toBeCloseTo(1.5 * reach[animation]);
  }
  f.update(7500);
  f.actors.react("a", { x: 1, z: 0 }, "crushing", 7500);
  f.update(7550);
  expect(record.art.position.length()).toBe(0);
  expect(motion.render).toHaveBeenLastCalledWith("hurt", 50 / 520, false);
  motion.meleeReach = reach;
  f.update(7560);
  expect(record.art.position.x).toBeGreaterThan(0);
});

const courierAvatar =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp";
const wardenAvatar =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-texZaFi42S3EvJZBwQ8cd-main-eded2d557ed1.webp";
const golemAvatar =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-yMWZ4urBoDnGmztJ6lCnH-main-89712109729d.webp";
const totemAvatar =
  "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-FrcrpaFGmQ1HTrZnAgpxI-main-61c4db5fba5b.webp";

it.each([
  ["male", 1.075, 1, 2, courierAvatar, 0.358, 0],
  ["female", 1.008, 2, 1, courierAvatar, 0.358, 0.5],
  ["male", 1.24, 1, 2, wardenAvatar, 0.018, 0],
  ["female", 1.219, 2, 1, wardenAvatar, 0.018, 0],
  // Impact halfway between the first two samples and across the loop boundary.
  ["male", 1.295, 1, 2, totemAvatar, 0, 0.125],
  ["female", 1.206, 2, 1, totemAvatar, 0, 0.875],
  ["male", 1.228, 1, 2, golemAvatar, -0.045, 0.125],
  ["female", 1.1425, 2, 1, golemAvatar, -0.045, 0.875],
] as const)(
  "places the %s jab at %s metres without scanning the guard mesh",
  async (humanBody, separation, start, end, avatar, offset, cycle) => {
    const f = fixture();
    const target = f.user("b", {
      longitude: end,
      direction: "right",
      isAi: true,
      isOriginal: true,
      spriteAppearance: undefined,
      avatar,
    });
    const actor = f.user("a", { longitude: start });
    f.snapshot.battle.usersState = [actor, target];
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    f.actors.snap(true);
    f.update(0);
    const a = f.actors.records.get("a")!,
      b = f.actors.records.get("b")!;
    Object.assign(a.visual!.motion!, {
      humanBody,
      punchContact: { x: -0.142, y: 0.97, z: 1.069 },
      guardDistance: () => 1.25,
      contact: () => 0.525,
    });
    if (avatar === wardenAvatar || avatar === courierAvatar)
      Object.assign(b.visual!.motion!, { humanBody: "male" });
    b.phase = 1 - (0.1 + 0.525 * 0.46) + cycle;
    const origin = a.root.position.clone();
    const forward = b.root.position.clone().sub(origin).normalize();
    const right = new Vector3(forward.z, 0, -forward.x);
    const sample = vi.spyOn(f.loaded[1]!.root.children[0] as Mesh, "getVertexPosition");
    f.snapshot.battle.usersState[0] = {
      ...actor,
      spriteAction: { id: "jab", animation: "punch", longitude: end, latitude: 2 },
    };
    f.actors.sync(f.snapshot);
    f.update(100);
    expect(a.timing?.defender?.id).toBe("b");
    if (avatar === wardenAvatar || avatar === courierAvatar)
      expect(a.timing?.defender?.recoil).toBeUndefined();
    expect(sample).not.toHaveBeenCalled();
    f.actors.contact("a", "jab", 350);
    f.update(350);
    const gap = b.root.position.clone().sub(origin).sub(a.art.position);
    expect(gap.dot(forward)).toBeCloseTo(separation * a.art.scale.x, 5);
    expect(a.art.position.dot(right)).toBeCloseTo(offset * a.art.scale.x, 5);
    const reach = a.art.position.length();
    f.update(410);
    // One quarter into recovery, the jab must clear the blades as they swing back.
    const ratio = a.art.position.length() / reach;
    if (avatar === courierAvatar) expect(ratio).toBeLessThan(0.6);
    else expect(ratio).toBeGreaterThan(0.75);
    f.update(1500);
    expect(a.root.position.equals(origin)).toBe(true);
    expect(a.art.position.length()).toBe(0);
  },
);

it("keeps the reduced glove wrist clear without moving the full-detail jab", async () => {
  const spacing = async (detail: "full" | "medium" | "distant") => {
    const f = fixture();
    await f.placeAdjacentFighters();
    const attacker = f.actors.records.get("a")!;
    const target = f.actors.records.get("b")!;
    Object.assign(attacker.visual!.motion!, {
      humanBody: "female",
      punchContact: { x: 0, y: 1.227, z: 0.795 },
      guardDistance: () => 1.25,
      currentDetail: () => detail,
      contact: () => 0.525,
    });
    const chest = target.visual!.motion!.root.children[0]!;
    chest.position.y = 1.227;
    chest.scale.set(0.2, 0.06, 1);
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "jab", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(100);
    f.actors.contact("a", "jab", 355);
    f.update(355);
    expect(attacker.art.position.length()).toBeGreaterThan(0);
    return (
      target.root.position
        .clone()
        .sub(attacker.root.position)
        .sub(attacker.art.position)
        .length() / attacker.art.scale.x
    );
  };
  const full = await spacing("full");
  expect(await spacing("medium")).toBeCloseTo(full, 5);
  expect(await spacing("distant")).toBeCloseTo(full + 0.0036, 5);
});

it.each([golemAvatar, undefined])(
  "blends the creature guard into a fitted jab reaction without changing knockback (%s)",
  async (avatar) => {
    const f = fixture();
    f.snapshot.battle.usersState = [
      f.user("a"),
      f.user("b", {
        longitude: 2,
        direction: "right",
        isAi: true,
        isOriginal: true,
        ...(avatar && { spriteAppearance: undefined, avatar }),
      }),
    ];
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    f.actors.snap(true);
    f.update(0);
    Object.assign(f.actors.records.get("a")!.visual!.motion!, {
      humanBody: "male",
      punchContact: { x: -0.142, y: 0.97, z: 1.069 },
      guardDistance: () => 1.25,
      contact: () => 0.525,
    });
    const guard = f.actors.records.get("b")!.visual!.motion!;
    const joint = new Bone();
    guard.root.children[0]!.add(joint);
    const render = vi.fn((name: string) => {
      joint.position.z = name === "hurt" ? 0.15 : 0;
      return true;
    });
    Object.assign(guard, { render });
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "jab", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(100);
    f.actors.contact("a", "jab", 355);
    f.actors.react("b", { x: 1, z: 0 }, "light", 355);
    const displacement = f.actors.records.get("b")!.art.position;
    f.update(355);
    expect(joint.position.z).toBe(0);
    expect(displacement.x).toBe(0);
    f.update(365);
    expect(render).toHaveBeenLastCalledWith("hurt", 10 / 520, false);
    expect(joint.position.z).toBe(0);
    expect(displacement.x).toBeCloseTo(0.03);
    f.update(385);
    expect(joint.position.z).toBeGreaterThan(0);
    expect(joint.position.z).toBeLessThan(0.15);
    expect(displacement.x).toBeCloseTo(0.09);
    f.update(430);
    expect(joint.position.z).toBeCloseTo(0.15);
  },
);

it("keeps the measured creature detail until the frame showing the fitted jab", async () => {
  const f = fixture({ pixels: 18, ceiling: "distant" });
  await f.placeAdjacentFighters();
  const a = f.actors.records.get("a")!,
    b = f.actors.records.get("b")!;
  Object.assign(a.visual!.motion!, {
    humanBody: "male",
    punchContact: { x: -0.142, y: 0.97, z: 1.069 },
    guardDistance: () => 1.25,
    currentDetail: () => "medium",
  });
  const creature = b.visual!.motion!;
  expect(creature.setDetail).toHaveBeenLastCalledWith("distant", expect.any(Number));
  f.snapshot.battle.usersState[0] = f.user("a", {
    spriteAction: { id: "jab", animation: "punch", longitude: 2, latitude: 2 },
  });
  f.actors.sync(f.snapshot);
  f.update(100);
  expect(a.timing?.defender?.id).toBe("b");
  expect(creature.setDetail).toHaveBeenLastCalledWith("full");
  f.actors.contact("a", "jab", 625);
  f.update(625);
  expect(creature.setDetail).toHaveBeenLastCalledWith("full");
  f.update(650);
  f.update(675);
  expect(creature.setDetail).toHaveBeenLastCalledWith("distant", expect.any(Number));
});

it.each([
  ["full", false],
  ["medium", false],
  ["distant", false],
  ["full", true],
  ["medium", true],
  ["distant", true],
] as const)(
  "keeps both impact poses aligned when a %s creature recoils (standard fist %s)",
  async (ceiling, standardPunch) => {
    const f = fixture({ pixels: 185, ceiling });
    const target = f.user("b", { longitude: 2, direction: "right" });
    f.snapshot.battle.usersState = [f.user("a"), target];
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    f.actors.snap(true);
    f.update(0);
    const a = f.actors.records.get("a")!;
    const b = f.actors.records.get("b")!;
    b.phase = 0;
    Object.assign(a.visual!.motion!, {
      humanBody: "male",
      punchContact: { x: -0.1, y: 1, z: 1.25 },
      hasStandardPunch: () => standardPunch,
    });
    const creature = f.loaded[1]!;
    // Only the diagonal crosses the fist on the coarse meshes. Exercise
    // both indexed and non-indexed triangles.
    const coarse = ceiling !== "full";
    const box = new BoxGeometry(coarse ? 0.4 : 0.1, 0.1, 0.2);
    const chest = new Mesh(
      ceiling === "distant" ? box.toNonIndexed() : box,
      new MeshStandardMaterial(),
    );
    if (chest.geometry !== box) box.dispose();
    chest.position.set(coarse ? 0.1 : 0.15, coarse ? 1 : 1.05, 0);
    creature.root.add(chest);
    cleanups.push(() => {
      chest.geometry.dispose();
      chest.material.dispose();
    });
    const poses: number[] = [];
    const render = vi.fn((_name: string, elapsed: number) => {
      poses.push(elapsed);
      chest.position.z = elapsed;
      return true;
    });
    Object.assign(b.visual!.motion!, { render, currentDetail: () => ceiling });
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "punch", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(100);
    expect(poses[0]).toBeCloseTo(0.33);
    expect(poses[1]).toBeCloseTo(0.1);
    expect(chest.position.z).toBeCloseTo(0.1);
    f.update(300);
    expect(chest.position.z).toBeCloseTo(0.3);
    expect(poses.filter((t) => t > 0.3)).toHaveLength(1);
    f.actors.contact("a", "punch", 355);
    f.actors.react("b", { x: 1, z: 0 }, "light", 355);
    f.update(355);
    expect(render).toHaveBeenLastCalledWith("combat", 0.33, true);
    expect(
      a.root.position.clone().add(a.art.position).distanceTo(b.root.position),
    ).toBeCloseTo(1.5 * (1.25 - (standardPunch ? 0.014 : 0.03) + 0.43));

    f.update(380);
    expect(render).toHaveBeenLastCalledWith("hurt", 25 / 520, false);
    f.update(823);
    expect(render).toHaveBeenLastCalledWith("hurt", 0.9, false);
    // The next strike starts on the first frame after the hurt clip. The
    // attacker updates first, before the defender has rendered another idle.
    poses.length = 0;
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "repeat", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(875);
    expect(poses[0]).toBeCloseTo(1.105);
    expect(poses[1]).toBeCloseTo(0.875);

    f.actors.contact("a", "repeat", 1130);
    f.snapshot.battle.usersState[1] = { ...target, curHealth: 0 };
    f.actors.sync(f.snapshot);
    f.actors.react("b", { x: 1, z: 0 }, "crushing", 1130);
    f.update(1130);
    expect(render).toHaveBeenLastCalledWith("combat", 1.105, true);
    expect(b.deathAt).toBe(1130);
    f.update(1155);
    expect(render).toHaveBeenLastCalledWith("die", 0.025, false);
  },
);

it.each(["clear", "obstructed", "grazing"] as const)(
  "blends creature recoil only on a clear knuckle strike (%s)",
  async (contact) => {
    const f = fixture();
    await f.placeAdjacentFighters();
    Object.assign(f.loaded[0]!, {
      humanBody: "male",
      punchContact: { x: 0, y: 1.295, z: 0.869 },
      hasStandardPunch: () => true,
    });
    const creature = f.loaded[1]!;
    const joint = new Bone();
    creature.root.children[0]!.add(joint);
    if (contact === "grazing") {
      // The top edge reaches the rounded fist probe below the lowest knuckle.
      const crest = creature.root.children[0]!;
      crest.scale.set(0.1, 0.68, 1);
      crest.position.y = 0.612;
    } else if (contact === "obstructed") {
      // A projecting snout sits outside the fist's path but close to the attacker.
      const tip = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshStandardMaterial());
      tip.position.set(0.22, 1, 0.85);
      creature.root.add(tip);
      cleanups.push(() => {
        tip.geometry.dispose();
        tip.material.dispose();
      });
    }
    const render = vi.fn((name: string, elapsed: number) => {
      joint.position.z = name === "hurt" ? 0.1 + elapsed : 0;
      return true;
    });
    Object.assign(creature, { render });
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "punch", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(100);
    f.actors.contact("a", "punch", 355);
    f.actors.react("b", { x: 1, z: 0 }, "light", 355);
    const displacement = f.actors.records.get("b")!.art.position;
    f.update(355);
    expect(joint.position.z).toBe(0);
    expect(displacement.x).toBe(0);
    f.update(360);
    expect(render).toHaveBeenLastCalledWith("hurt", 5 / 520, false);
    expect(displacement.x).toBeGreaterThan(0.18 / 4);
    if (contact === "clear") {
      expect(joint.position.z).toBeLessThan(0.01);
      f.update(395);
      expect(joint.position.z).toBeGreaterThan(0);
      expect(joint.position.z).toBeLessThan(0.14);
    } else {
      expect(joint.position.z).toBeCloseTo(0.1 + 5 / 520);
    }
    f.update(415);
    expect(displacement.x).toBeCloseTo(0.18);
    f.update(480);
    expect(joint.position.z).toBeCloseTo(0.1 + 125 / 520);
    f.update(655);
    expect(displacement.x).toBe(0);
  },
);

it.each([
  [-0.082, -0.02, 0.043, 0.006, "full", "male"],
  // The wide ridge also spans the outer knuckle. Stop at the first contact.
  [-0.082, -0.02, 0.038, 0.016, "full", "male"],
  [-0.088, -0.0185, 0.049, 0.004, "full", "male"],
  [-0.051, -0.043, 0.034, 0.002, "full", "male"],
  [-0.051, -0.043, 0.0225, 0.004, "full", "male"],
  [-0.0515, -0.0445, 0.026, 0.002, "full", "male"],
  [-0.0895, -0.0255, 0.038, 0.002, "full", "male"],
  [-0.0915, -0.024, 0.039, 0.002, "full", "male"],
  [-0.0526, -0.045, 0.0225, 0.001, "full", "male"],
  [-0.0914, -0.0216, 0.039, 0.001, "full", "male"],
  [-0.053, -0.0435, 0.025, 0.001, "medium", "male"],
  [-0.0939, -0.0165, 0.045, 0.001, "full", "male"],
  [-0.0939, -0.0236, 0.045, 0.001, "full", "male"],
  [-0.0932, -0.0255, 0.045, 0.001, "medium", "male"],
  [-0.0911, -0.0284, 0.044, 0.001, "distant", "male"],
  [-0.0844, -0.0048, 0.046, 0.001, "full", "gloves"],
  [-0.0894, -0.0128, 0.0395, 0.001, "medium", "fingerless-gloves"],
  [-0.0795, -0.008, 0.047, 0.001, "distant", "armarmour"],
  // The same ridge misses bare fingers and stops at the radial clearance.
  [-0.0844, -0.0048, 0.10058, 0.001, "full", "bare"],
] as const)(
  "stops a closed fist where a ridge meets its edge (%f, %f, setback %f, width %f, %s, %s)",
  async (x, y, setback, width, ceiling, hand) => {
    const f = fixture({ pixels: 185, ceiling });
    const body = hand === "male" ? "male" : "female";
    const user = f.user("a", {
      spriteAppearance: {
        version: 1,
        body,
        layers: [
          { slot: "body", profile: "body", color: "light" },
          ...(hand === "bare" || hand === "male"
            ? []
            : [{ slot: "HAND", profile: hand, color: "black" }]),
        ],
      },
    });
    f.snapshot.battle.usersState = [
      user,
      f.user("b", { longitude: 2, direction: "right" }),
    ];
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    f.actors.snap(true);
    f.update(0);
    const a = f.actors.records.get("a")!,
      b = f.actors.records.get("b")!;
    const fist =
      body === "female"
        ? { x: -0.002, y: 1.227, z: 0.795 }
        : { x: 0, y: 1.295, z: 0.869 };
    Object.assign(a.visual!.motion!, {
      humanBody: body,
      punchContact: fist,
      currentDetail: () => ceiling,
      hasStandardPunch: () => true,
    });
    const ridge = new Mesh(
      new BoxGeometry(width, width, 0.1),
      new MeshStandardMaterial(),
    );
    ridge.position.set(x - fist.x, fist.y + y, 0.35);
    f.loaded[1]!.root.add(ridge);
    cleanups.push(() => {
      ridge.geometry.dispose();
      ridge.material.dispose();
    });
    f.snapshot.battle.usersState[0] = {
      ...user,
      spriteAction: { id: "punch", animation: "punch", longitude: 2, latitude: 2 },
    };
    f.actors.sync(f.snapshot);
    f.update(100);
    expect(a.holdDetailUntil).toBe(330);
    expect(b.holdDetailUntil).toBe(330);
    f.update(330);
    expect(
      a.root.position.clone().add(a.art.position).distanceTo(b.root.position),
    ).toBeCloseTo((fist.z + 0.4 - setback) * a.art.scale.x, 4);
  },
);

it.each([
  ["full", 0, false, true, 0.01, 0.841],
  ["medium", 0, false, true, 0.01, 0.841],
  ["distant", 0, false, true, 0.01, 0.841],
  ["full", 0.52, false, true, 0.01, 0.9],
  ["full", 0.7, false, true, 0.01, null],
  ["full", 0, true, true, 0.01, null],
  ["full", 0, false, false, 0.01, null],
  // The target face can sit at or just behind the origin. Keep the
  // fallback stride when no knuckle intersects or the base blocks the step.
  ["full", 0, false, true, -0.05, 0.784],
  ["medium", 0, false, true, -0.06, 0.774],
  ["distant", 0, false, true, -0.04, 0.794],
  ["full", 0, false, true, -0.07, 1],
  ["full", 0, true, true, -0.05, 1],
  ["full", 0.55, false, true, -0.05, 1],
  ["full", 0, false, false, -0.05, 1],
] as const)(
  "follows a confirmed %s punch within torso clearance (base depth %s, off-axis %s, standard %s, centre %f)",
  async (ceiling, depth, offAxis, standard, centreZ, separation) => {
    const f = fixture({ pixels: 185, ceiling });
    await f.placeAdjacentFighters();
    const attacker = f.actors.records.get("a")!;
    const origin = attacker.root.position.clone();
    Object.assign(attacker.visual!.motion!, {
      humanBody: "female",
      punchContact: { x: 0, y: 1.227, z: 0.795 },
      hasStandardPunch: () => standard,
    });

    const creature = f.loaded[1]!.root;
    // The thin centre is reachable unless a low, protruding base fills the gap.
    const base = creature.children[0]!;
    base.visible = depth > 0;
    base.position.set(0, 0, depth - 0.2);
    const centre = new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshStandardMaterial());
    centre.position.set(offAxis ? 0.085 : 0, 1.227, centreZ);
    creature.add(centre);
    cleanups.push(() => {
      centre.geometry.dispose();
      centre.material.dispose();
    });
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "punch", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(100);
    f.update(330);
    // The full reach meets the centre with the leading knuckle. A shallower
    // opening reserves the same torso clearance against the protruding base.
    const distance = origin.distanceTo(f.actors.records.get("b")!.root.position);
    expect(attacker.art.position.length()).toBeCloseTo(
      separation === null ? 2 : distance - separation * attacker.art.scale.x,
      4,
    );
    expect(attacker.root.position.equals(origin)).toBeTrue();
    f.update(1100);
    expect(attacker.art.position.length()).toBe(0);
  },
);

it.each([
  [-0.2, 0.1, 0.33],
  [-0.18, 0.6, 0.3],
  [-0.1, 0.6, 0.268],
  [0.2, 0.6, 0],
] as const)(
  "allows room for the leading leg when a punch passes above a low target (%s, %s)",
  async (x, y, clearance) => {
    const f = fixture();
    await f.placeAdjacentFighters();
    const attacker = f.actors.records.get("a")!;
    Object.assign(attacker.visual!.motion!, {
      humanBody: "male",
      punchContact: { x: 0, y: 1.295, z: 0.869 },
      hasStandardPunch: () => true,
    });

    const creature = f.loaded[1]!.root;
    creature.children[0]!.visible = false;
    const paw = new Mesh(new BoxGeometry(0.04, 0.04, 0.04), new MeshStandardMaterial());
    paw.position.set(x, y, 0.95);
    creature.add(paw);
    cleanups.push(() => {
      paw.geometry.dispose();
      paw.material.dispose();
    });

    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "punch", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(100);
    f.update(330);
    const distance = attacker.root.position.distanceTo(
      f.actors.records.get("b")!.root.position,
    );
    const separation = clearance ? 0.97 + clearance : 1;
    expect(attacker.art.position.length()).toBeCloseTo(
      distance - separation * attacker.art.scale.x,
      4,
    );
  },
);

it("shares only matching time-zero creature measurements across independent fighters", async () => {
  const f = fixture();
  await f.actors.ready();
  let pixels = 9;
  let revision = "a";
  const actors = createWorldCombatActors({
    ...f.options,
    pixelsPerMetre: () => pixels,
    sources: async () => ({
      body: {
        category: "body",
        sha256: revision.repeat(64),
        url: "https://uploadthing.b-cdn.net/f/test",
        bytes: 42,
      },
    }),
  });
  const visits: number[] = [];
  f.load.mockImplementation(async ({ signal, sources, detail }) => {
    const directory = await sources?.();
    const motion = makeMotion(signal);
    const mesh = motion.root.children[0];
    if (!(mesh instanceof Mesh)) throw new Error("Missing test mesh");
    const i = visits.push(0) - 1;
    mesh.scale.set(
      0.5,
      0.4,
      directory?.body?.sha256.startsWith("b") ? 3 : detail === "medium" ? 2 : 1,
    );
    const vertex = mesh.getVertexPosition.bind(mesh);
    mesh.getVertexPosition = (index, point) => {
      visits[i] = (visits[i] ?? 0) + 1;
      return vertex(index, point);
    };
    return { ...motion, meleeReach: "stationary" as const };
  });
  const users = [f.user("first"), f.user("second")];
  const sync = async () => {
    actors.sync({ battle: { ...f.snapshot.battle, usersState: [...users] } });
    await actors.ready();
  };
  await sync();
  expect(visits).toEqual([24, 0]);
  const first = actors.records.get("first")!;
  const second = actors.records.get("second")!;
  expect(second.visual?.motion?.root).not.toBe(first.visual?.motion?.root);
  expect(second.meleeDepths).toEqual(first.meleeDepths);
  expect(second.meleeDepths).not.toBe(first.meleeDepths);
  expect(second.modelRadius).toBe(first.modelRadius);
  expect(second.meleeDepths?.[0]).toBeCloseTo(0.2);
  first.meleeDepths?.fill(0);
  users.push(f.user("later"));
  await sync();
  expect(actors.records.get("later")?.meleeDepths?.[0]).toBeCloseTo(0.2);
  pixels = 40;
  users.push(f.user("larger"));
  await sync();
  expect(actors.records.get("larger")?.meleeDepths?.[0]).toBeCloseTo(0.4);
  revision = "b";
  users.push(f.user("revised"));
  await sync();
  expect(actors.records.get("revised")?.meleeDepths?.[0]).toBeCloseTo(0.6);
  expect(visits).toEqual([24, 0, 0, 24, 24]);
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
    f.update(2000 * i + 230);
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
      f.update(time + 230);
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
  expect(f.actors.cue("second", attack.id, 4000)).toBe(0);
  waiting.resolve();
  await f.actors.ready();
  f.update(4100);
  expect(f.actors.records.has("a")).toBe(false);
  const motion = f.loaded.at(-1)!;
  expect(motion.render).toHaveBeenLastCalledWith("slash", 0, false);
  f.update(4388);
  expect(f.actors.cue("second", attack.id, 4388)).toBeCloseTo(0.4);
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
  f.actors.react("a", { x: 1, z: 0 }, "light", 100);
  f.snapshot.battle.usersState[0] = f.user("a", {
    spriteAction: { id: "reply", animation: "punch", longitude: 5, latitude: 2 },
  });
  f.actors.sync(f.snapshot);
  f.update(200);
  expect(motion.render).toHaveBeenLastCalledWith("punch", 0, false);
  expect(f.actors.records.get("a")?.arrival).toBeUndefined();
  f.update(430);
  expect(f.actors.cue("a", "reply", 430)).toBeCloseTo(0.5);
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
  const old = f.actors.records.get("a")!;
  expect(f.actors.hit(old.proxy)).toBeNull();
  expect(f.actors.proxies()).not.toContain(f.actors.records.get("middle")!.proxy);
  f.actors.transform("middle", "a");
  f.update(100);
  expect(f.actors.hit(old.proxy)).toBeNull();
  expect(f.actors.hit(f.actors.records.get("middle")!.proxy)?.userId).toBe("middle");
  f.snapshot.battle.usersState[2] = { ...middle, leftBattle: true, curHealth: 0 };
  f.snapshot.battle.usersState.push(f.user("last"));
  f.actors.sync(f.snapshot);
  f.actors.transform("last", "middle");
  f.update(4100);
  expect(f.actors.records.get("a")?.art.visible).toBe(true);
  expect(f.actors.records.has("middle")).toBe(false);
  expect(f.actors.records.get("last")?.art.visible).toBe(false);
  const last = f.actors.records.get("last")!;
  expect(f.actors.proxies()).toHaveLength(2);
  expect(f.actors.hit(old.proxy)).toBeNull();
  expect(f.actors.hit(last.proxy)?.userId).toBe("last");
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
    f.user("next", { isAi: true, battleFootprintRadius: 2 }),
  ];
  f.actors.sync(f.snapshot);
  f.actors.transform("next", "a");
  f.update(100, 0.1, true);
  expect(f.actors.records.get("a")?.art.visible).toBe(true);
  expect(f.actors.records.get("next")?.art.visible).toBe(false);
  const previous = f.actors.records.get("a")!;
  const incoming = f.actors.records.get("next")!;
  expect(f.actors.hit(previous.proxy)).toBeNull();
  expect(f.actors.proxies()).toContain(incoming.proxy);
  const target = f.actors.hit(incoming.proxy);
  expect(target?.userId).toBe("next");
  expect(incoming.proxy.scale.y).toBe(7.5);
  f.update(150);
  gate.resolve();
  await f.actors.ready();
  f.update(200);
  expect(f.actors.records.has("a")).toBe(false);
  const next = f.actors.records.get("next")!;
  expect(next.art.visible).toBe(true);
  expect(f.actors.hit(next.proxy)).toEqual(target);
  expect(next.proxy.scale.y).toBe(7.5);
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

it("distinguishes identical allies and opponents from the selected viewpoint without revealing hidden fighters", async () => {
  const f = fixture();
  const battle = {
    ...f.snapshot.battle,
    usersState: [
      f.user("a"),
      f.user("ally", { username: "Echo", longitude: 2 }),
      f.user("enemy", { username: "Echo", longitude: 3, direction: "right" }),
      f.user("hidden", { username: "Echo", longitude: 4, hidden: true }),
    ],
  };
  f.actors.sync({ battle });
  await f.actors.ready();
  f.update(16);
  const marker = (id: string) => f.actors.records.get(id)!.ring;
  const ally = marker("ally");
  const enemy = marker("enemy");
  expect(f.actors.records.has("hidden")).toBe(false);
  expect(ally.visible && enemy.visible && marker("a").visible).toBe(true);
  expect(ally.geometry.parameters.thetaSegments).toBeGreaterThan(4);
  expect(enemy.geometry.parameters.thetaSegments).toBe(4);
  expect(enemy.material.color.equals(ally.material.color)).toBe(false);
  const diamond = enemy.geometry;
  const update = (selected: string) =>
    f.actors.update(
      { now: 32, delta: 0.016, reducedMotion: true },
      selected,
      undefined,
      f.camera,
      30,
    );
  update("enemy");
  expect(ally.geometry).toBe(diamond);
  expect(marker("a").geometry).toBe(diamond);
  update("spectator");
  expect(ally.visible || enemy.visible || marker("a").visible).toBe(false);
  battle.usersState[2]!.curHealth = 0;
  f.actors.sync({ battle });
  f.update(48);
  expect(enemy.visible).toBe(false);
  f.actors.sync(f.snapshot, true);
  await f.actors.ready();
  f.update(64);
  expect(marker("b").visible).toBe(false);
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
      if (object instanceof InstancedMesh && object.geometry === f.geometry)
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

const summonFixture = (ceiling: CharacterModelDetail = "full") => {
  const f = fixture({ pixels: 120, ceiling });
  const pet = f.user("pet", {
    isAi: true,
    isSummon: true,
    isOriginal: true,
    controllerId: "a",
    longitude: 2,
    spriteAppearance: { ...resolveSpriteAppearance({}), npcOutfit: true },
  });
  const summon = {
    ...f.snapshot.battle,
    version: 2,
    usersState: [...f.snapshot.battle.usersState, pet],
  };
  const recall = { ...f.snapshot.battle, version: 3 };
  const seal = () => f.actors.container.getObjectByName("summon-seals");
  return { ...f, pet, summon, recall, seal };
};

it("opens and closes one seal without holding the summon, its pose, or its target", async () => {
  const f = summonFixture();
  await f.actors.ready();
  f.update(0);
  expect(f.seal()).toBeUndefined();
  f.actors.sync({ battle: f.summon });
  await f.actors.ready();
  f.update(100);
  const seal = f.seal()!;
  const batch = seal.children[0] as InstancedMesh;
  const pet = f.actors.records.get("pet")!;
  expect(batch.count).toBe(10);
  expect(f.actors.hit(pet.proxy)?.userId).toBe("pet");
  expect(pet.art.visible).toBe(true);
  expect(pet.art.position.length()).toBe(0);
  expect(f.actors.isAnimating()).toBe(true);
  expect(f.loaded[2]?.render).toHaveBeenLastCalledWith(
    "combat",
    expect.any(Number),
    true,
  );
  const size = () => batch.instanceMatrix.getX(0);
  const first = size();
  f.update(240);
  expect(size()).toBeGreaterThan(first);
  f.actors.sync({ battle: structuredClone(f.summon) });
  f.update(490);
  expect(seal.visible).toBe(false);
  expect(f.actors.isAnimating()).toBe(false);
  f.actors.sync({ battle: f.recall });
  expect(f.actors.hit(pet.proxy)).toBeNull();
  expect(f.loaded[2]?.dispose).toHaveBeenCalledTimes(1);
  f.update(500);
  expect(seal.visible).toBe(true);
  expect(f.actors.proxies()).toHaveLength(2);
  const open = size();
  f.update(720);
  expect(size()).toBeLessThan(open);
  f.update(900);
  expect(seal.visible).toBe(false);
  expect(f.actors.isAnimating()).toBe(false);
  expect(f.grave).not.toHaveBeenCalled();
  const dispose = vi.spyOn(batch.geometry, "dispose");
  f.actors.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("limits distant seals and cancels them on seeks, static captures and reduced motion", async () => {
  const f = summonFixture("distant");
  f.actors.sync({ battle: f.summon });
  await f.actors.ready();
  f.update(10);
  const seal = f.seal()!;
  expect((seal.children[0] as InstancedMesh).count).toBe(5);
  f.actors.sync({ battle: f.recall }, true);
  f.update(28);
  expect(seal.visible).toBe(false);
  f.actors.sync({ battle: f.summon }, true);
  await f.actors.ready();
  f.update(44);
  expect(seal.visible).toBe(false);
  f.actors.sync({ battle: f.recall });
  f.update(60, 0.016, true);
  f.update(76);
  expect(seal.visible).toBe(false);
  f.actors.sync({ battle: { ...f.summon, version: 4 } });
  await f.actors.ready();
  f.actors.update(
    { now: 92, delta: 0.016, reducedMotion: false, instant: true },
    "a",
    undefined,
    f.camera,
    120,
  );
  f.update(108);
  expect(seal.visible).toBe(false);
});

it("does not layer seals over authored summon and expiry visuals", async () => {
  const f = summonFixture();
  const effect = makeEffect(
    "visual",
    { appearAnimation: "smoke" },
    { longitude: f.pet.longitude, latitude: f.pet.latitude },
  );
  f.actors.sync({ battle: { ...f.summon, groundEffects: [effect] } });
  await f.actors.ready();
  f.update(100);
  expect(f.seal()).toBeUndefined();
  f.actors.sync({
    battle: { ...f.recall, groundEffects: [{ ...effect, id: "recall" }] },
  });
  f.update(200);
  expect(f.seal()).toBeUndefined();
});

it("plays seals on a tile whose previous impact is still in the effect list", async () => {
  const f = summonFixture();
  const hit = makeEffect(
    "visual",
    { appearAnimation: "hit" },
    { longitude: f.pet.longitude, latitude: f.pet.latitude },
  );
  for (const battle of [f.snapshot.battle, f.summon, f.recall])
    battle.groundEffects = [hit];
  f.actors.sync(f.snapshot);
  f.actors.sync({ battle: f.summon });
  await f.actors.ready();
  f.update(100);
  expect(f.seal()?.visible).toBe(true);
  f.update(500);
  expect(f.seal()?.visible).toBe(false);
  f.actors.sync({ battle: f.recall });
  f.update(520);
  expect(f.seal()?.visible).toBe(true);
});

it("keeps existing, hidden, cloned and fallen summons out of recall effects", async () => {
  const f = summonFixture();
  const state = { ...f.summon, id: "another-battle" };
  f.actors.sync({ battle: state });
  await f.actors.ready();
  f.update(100);
  expect(f.seal()).toBeUndefined();
  const set = (patch: Partial<BattleUserState>) =>
    f.actors.sync({
      battle: {
        ...state,
        usersState: [...f.snapshot.battle.usersState, { ...f.pet, ...patch }],
      },
    });
  set({ hidden: true });
  f.update(120);
  set({});
  await f.actors.ready();
  f.update(150);
  set({ curHealth: 0 });
  await f.actors.ready();
  f.update(180);
  f.actors.sync({ battle: { ...state, usersState: f.snapshot.battle.usersState } });
  f.update(240);
  expect(f.seal()).toBeUndefined();
  set({ userId: "clone", isOriginal: false });
  await f.actors.ready();
  f.update(300);
  expect(f.actors.records.get("clone")?.art.visible).toBe(true);
  expect(f.seal()).toBeUndefined();
  f.actors.sync({ battle: { ...f.recall, id: state.id } });
  f.update(350);
  expect(f.seal()).toBeUndefined();
});

it("waits for the summoned body without keeping the empty field animating", async () => {
  const f = summonFixture();
  await f.actors.ready();
  f.update(0);
  const waiting = deferred<void>();
  f.load.mockImplementationOnce(async ({ signal }) => {
    await waiting.promise;
    return makeMotion(signal);
  });
  f.actors.sync({ battle: f.summon });
  f.update(100);
  f.update(1000);
  expect(f.seal()).toBeUndefined();
  expect(f.actors.isAnimating()).toBe(false);
  waiting.resolve();
  await f.actors.ready();
  f.update(1200);
  expect(f.seal()?.visible).toBe(true);
  f.actors.sync({
    battle: {
      ...f.summon,
      usersState: [...f.snapshot.battle.usersState, { ...f.pet, hidden: true }],
    },
  });
  f.update(1250);
  expect(f.seal()?.visible).toBe(false);
});

it("waits for the actual guard before exposing a blade and falls back on a rejected target", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  if (!look) throw new Error("Missing fitted appearance");
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
    ...look,
    attachments: [{ socket: "RightStow", profile: "dagger", color: "black" }],
  });
  const started = deferred<void>();
  const gate = deferred<void>();
  const disposed = vi.fn();
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal, cues }) => {
      const attacking = cues.has("slash");
      if (!attacking) {
        started.resolve();
        await gate.promise;
      }
      return {
        ...makeMotion(signal),
        finishPoseBlend: vi.fn(),
        readyFor: () => attacking,
        humanBody: "female" as const,
        contact: () => 0.6,
        guardDistance: () => 1.4,
        bladeDistance: attacking ? () => 1.034 : undefined,
        dispose: attacking ? disposed : vi.fn(),
      };
    },
  );
  const f = fixture(
    undefined,
    8,
    8,
    new Map<string, FighterPlan>([
      [
        "a",
        { cues: new Set(["slash"]), bladeTargets: new Map([["b", "fitted" as const]]) },
      ],
      ["b", { cues: new Set() }],
    ]),
  );
  await started.promise;
  await Promise.resolve();
  const attacker = f.actors.records.get("a")!;
  expect(attacker.visual).toBeUndefined();
  expect(f.load).not.toHaveBeenCalled();
  gate.resolve();
  await f.actors.ready();
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(attacker.fitted).toBeUndefined();
  expect(attacker.visual?.motion?.bladeDistance).toBeUndefined();
  expect(f.actors.missingAssets).toBe(0);
});

it.each(["ready", "rejected", "replaced"] as const)(
  "waits for reciprocal grips without a load cycle (%s)",
  async (result) => {
    const accepted = result !== "rejected";
    const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
    if (!look) throw new Error("Missing fitted appearance");
    vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
      ...look,
      attachments: [{ socket: "RightStow", profile: "sword", color: "black" }],
    });
    const started = deferred<void>(),
      gate = deferred<void>();
    let count = 0;
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal }) => {
        const second = ++count === 2;
        if (second) {
          started.resolve();
          await gate.promise;
        }
        return {
          ...makeMotion(signal),
          finishPoseBlend: vi.fn(),
          humanBody: "male" as const,
          readyFor: () => !second || accepted,
          contact: () => 0.6,
          guardDistance: () => 1.4,
          bladeDistance: () => 1.26,
        };
      },
    );
    const plan = (id: string): FighterPlan => ({
      cues: new Set(["slash"]),
      bladeTargets: new Map([[id, "fitted"]]),
      sheathedGuards: new Set([id]),
    });
    const f = fixture(
      undefined,
      8,
      8,
      new Map([
        ["a", plan("b")],
        ["b", plan("a")],
      ]),
    );
    await started.promise;
    await Promise.resolve();
    expect(f.actors.records.get("a")?.visual).toBeUndefined();
    expect(f.load).not.toHaveBeenCalled();
    if (result === "replaced") {
      const other = f.snapshot.battle.usersState[1]!;
      f.snapshot.battle.usersState[1] = {
        ...other,
        spriteAppearance: resolveSpriteAppearance({
          gender: other.spriteAppearance?.body === "male" ? "Female" : "Male",
        }),
      };
      f.actors.sync(f.snapshot, true);
    } else gate.resolve();
    await f.actors.ready();
    if (result === "replaced") {
      expect(count).toBe(3);
      gate.resolve();
    }
    expect(f.load).toHaveBeenCalledTimes(accepted ? 0 : 2);
    for (const actor of f.actors.records.values()) {
      expect(!!actor.fitted).toBe(accepted);
      expect(!!actor.visual?.motion?.bladeDistance).toBe(accepted);
      expect(actor.pending).toBeUndefined();
    }
    expect(f.actors.missingAssets).toBe(0);
  },
);

it.each(["depart", "return", "invalid"] as const)(
  "rechecks the current squad guard after a pending fit is cancelled (%s)",
  async (change) => {
    const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
    if (!look) throw new Error("Missing fitted appearance");
    vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
      ...look,
      attachments: [{ socket: "RightStow", profile: "sword", color: "black" }],
    });
    const waiting = deferred<void>();
    const gate = deferred<void>();
    let count = 0;
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal }) => {
        const index = ++count;
        if (index === 2) {
          waiting.resolve();
          await gate.promise;
        }
        return {
          ...makeMotion(signal),
          finishPoseBlend: vi.fn(),
          humanBody: "male" as const,
          readyFor: () => change !== "invalid" || index !== 4,
          contact: () => 0.6,
          guardDistance: () => 1.4,
          bladeDistance: index === 1 ? () => 1.26 : undefined,
        };
      },
    );
    const f = fixture(
      undefined,
      8,
      8,
      new Map<string, FighterPlan>([
        [
          "a",
          {
            squad: true,
            cues: new Set(["slash"]),
            bladeTargets: new Map([
              ["b", "fitted"],
              ["c", "fitted"],
            ]),
            sheathedGuards: new Set(["b", "c"]),
          },
        ],
        ["b", { cues: new Set() }],
        ["c", { cues: new Set() }],
      ]),
    );
    const battle = f.snapshot.battle;
    const c = f.user("c", { longitude: 6, direction: "right" });
    const opening = { ...battle, usersState: [...battle.usersState, c] };
    f.actors.sync({ battle: opening });
    await waiting.promise;
    await f.actors.records.get("a")?.pending?.grip;
    await f.actors.records.get("c")?.pending?.ready;
    const [a, b] = battle.usersState;
    if (!a || !b) throw new Error("Missing fighters");
    expect(f.actors.records.get("a")?.visual).toBeUndefined();
    f.actors.sync(
      { battle: { ...battle, usersState: [a, { ...b, leftBattle: true }, c] } },
      true,
    );
    if (change !== "depart") f.actors.sync({ battle: opening }, true);
    await f.actors.ready();
    gate.resolve();
    const actor = f.actors.records.get("a")!;
    expect(!!actor.visual?.motion?.bladeDistance).toBe(change !== "invalid");
    expect(actor.pending).toBeUndefined();
    expect(f.actors.records.has("b")).toBe(change !== "depart");
    expect(f.actors.records.get("c")?.visual?.motion?.guardDistance).toBeDefined();
    expect(f.actors.missingAssets).toBe(0);
  },
);

it.each([
  ["fitted", false, 100 + (70 / 120) * 1000, Math.hypot(1.23, 0.05)],
  [{ frame: 60, mm: [1280], lateralMm: 160 }, false, 600, Math.hypot(1.28, 0.16)],
  [
    { frame: 66, mm: [1190], lateralMm: -300, turn: 20 },
    false,
    650,
    Math.hypot(1.19, 0.3),
  ],
  [
    { frame: 75, mm: [2520], lateralMm: 180, downward: true },
    false,
    725,
    Math.hypot(2.52, 0.18),
  ],
  [1.09, false, 700, 1.09],
  ["fitted", true, 650, Math.hypot(1.26, 0.3)],
] as const)(
  "ties a drawn blade's lunge to guard %s on the contact frame with a shoulder spare %s",
  async (distance, spare, sourceContact, separation) => {
    const contactAt = 100 + (sourceContact - 100) * 0.72;
    const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
    if (!look) throw new Error("Missing fitted appearance");
    vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
      ...look,
      attachments: [{ socket: "RightStow", profile: "dagger", color: "black" }],
    });
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal, cues }) => ({
        ...makeMotion(signal),
        finishPoseBlend: vi.fn(),
        humanBody: cues.has("slash") ? ("male" as const) : ("female" as const),
        contact: () => 0.6,
        guardDistance: () => 1.4,
        bladeDistance: cues.has("slash") ? () => 1.034 : undefined,
      }),
    );
    const plan = new Map<string, FighterPlan>([
      [
        "a",
        { cues: new Set(["slash"]), bladeTargets: new Map([["opponent", distance]]) },
      ],
    ]);
    if (distance === "fitted") plan.set("opponent", { cues: new Set() });
    const f = fixture(undefined, 8, 8, plan);
    f.load.mockImplementation(async ({ signal }) => ({
      ...makeMotion(signal),
      humanBody: typeof distance === "object" ? undefined : ("male" as const),
    }));
    const base = resolveSpriteAppearance({});
    const blade = typeof distance === "object" ? "paired-daggers" : "sword";
    const attacker = f.user("a", {
      spriteAppearance: {
        ...base,
        body: "male",
        layers: [...base.layers, { slot: "HAND_1", profile: blade, color: "black" }],
      },
    });
    const target = f.user("opponent", {
      spriteAppearance: {
        ...base,
        body: "female",
        layers: spare
          ? [
              ...base.layers,
              { slot: "HAND_2", profile: "katana", mirror: true, color: "black" },
            ]
          : base.layers,
      },
      isAi: distance !== "fitted",
      longitude: 2,
      direction: "right",
    });
    f.snapshot.battle.usersState = [attacker, target];
    f.actors.sync(f.snapshot, true);
    await f.actors.ready();
    f.actors.snap(true);
    f.update(0);
    const action = {
      id: "cut",
      longitude: 2,
      latitude: 2,
      animation: "slash" as const,
    };
    f.snapshot.battle.usersState = [{ ...attacker, spriteAction: action }, target];
    f.actors.sync(f.snapshot);
    f.update(100);
    const actor = f.actors.records.get("a")!;
    const guard = f.actors.records.get("opponent")!;
    expect(actor.timing?.defender?.id).toBe("opponent");
    expect(actor.holdDetailUntil).toBeCloseTo(contactAt);
    expect(guard.holdDetailUntil).toBeCloseTo(contactAt);
    f.actors.contact("a", action.id, contactAt);
    f.update(contactAt);
    const gap = actor.root.position
      .clone()
      .add(actor.art.position)
      .distanceTo(guard.root.position);
    if (typeof distance === "object") {
      expect(actor.timing?.defender?.approachPower).toBe(2);
      const forward = guard.root.position.clone().sub(actor.root.position).normalize();
      if ("downward" in distance)
        expect(actor.art.position.dot(forward)).toBeLessThan(0);
      const right = new Vector3(forward.z, 0, -forward.x);
      expect(actor.art.position.dot(right)).toBeCloseTo(
        (distance.lateralMm * actor.art.scale.x) / 1000,
        5,
      );
    }
    expect(gap).toBeCloseTo(separation * actor.art.scale.x);
    if (typeof distance === "object") {
      const turn = "turn" in distance ? distance.turn : 0;
      expect(actor.art.rotation.y).toBeCloseTo((turn * Math.PI) / 180, 5);
      f.actors.react("a", { x: 1, z: 0 }, "light", contactAt + 1);
      f.update(contactAt + 1);
      expect(actor.art.rotation.y).toBeCloseTo(0, 5);
      f.actors.finishCue("a", action.id);
      f.actors.sync(f.snapshot, true);
      f.actors.snap(true);
      f.update(0, 0);
      expect(actor.art.rotation.y).toBeCloseTo(0, 5);
    }
  },
);

const jabSteps = [
  [
    "male",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-AQi-bHJ-5tHXtxrnc0P9E-main-c26f9dc4befc.webp",
    0.18,
    0,
  ],
  [
    "male",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-G8RPruFGyWX818aSlmIwJ-main-516044048eb0.webp",
    0.255,
    0,
  ],
  [
    "female",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-G8RPruFGyWX818aSlmIwJ-main-516044048eb0.webp",
    -0.295,
    0,
  ],
  [
    "male",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-main-e54c32933f91.webp",
    -0.34,
    10,
  ],
  [
    "female",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-kPCr_dLz14u5Ky1WhjRAb-main-e54c32933f91.webp",
    -0.155,
    0,
  ],
  [
    "male",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-main-1f83d89a38be.webp",
    -0.204,
    25,
  ],
  [
    "female",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261019-v3-QkeO3FM0wjewDRCcWzUFP-main-1f83d89a38be.webp",
    -0.075,
    0,
  ],
  [
    "male",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-main-d65185a35b24.webp",
    0.15,
    0,
  ],
  [
    "female",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-1WAgDucRwcwGZ_yQ9r0uN-main-d65185a35b24.webp",
    -0.367,
    32,
  ],
] as const;
it.each(jabSteps)("aligns the %s jab", async (body, avatar, lateral, turn) => {
  const spriteAppearance = resolveSpriteAppearance({
    gender: body === "male" ? "Male" : "Female",
  });
  const look = fitted.fittedAppearance(spriteAppearance, { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => 0.45,
      humanBody: body,
      punchContact: { x: -0.142, y: 0.97, z: 1.069 },
      guardDistance: () => 1.25,
      finishPoseBlend: vi.fn(),
    }),
  );
  const f = fixture({ pixels: 185, ceiling: "full" }, 8, 8, "live");
  const guard = f.user("creature", {
    longitude: 2,
    direction: "right",
    isAi: true,
    isOriginal: true,
    spriteAppearance: undefined,
    avatar,
  });
  const player = f.user("player", { spriteAppearance });
  f.snapshot.battle.usersState = [player, guard];
  f.actors.sync(f.snapshot, true);
  await f.actors.ready();
  f.actors.snap(true);
  f.update(0);
  const actor = f.actors.records.get("player")!;
  f.snapshot.battle.usersState = [
    {
      ...player,
      spriteAction: { id: "jab", longitude: 2, latitude: 2, animation: "punch" },
    },
    guard,
  ];
  f.actors.sync(f.snapshot);
  f.update(100);
  expect(actor.timing?.impact).toBeCloseTo(0.45);
  const travel = actor.approach!.length();
  expect(travel).toBeGreaterThan(0);
  f.update(204);
  expect(actor.art.position.length()).toBeLessThan(0.1 * travel);
  f.actors.contact("player", "jab", 307);
  f.update(307);
  expect(actor.art.position.length()).toBeCloseTo(travel);
  const target = f.actors.records.get("creature")!;
  const forward = target.root.position.clone().sub(actor.root.position).normalize();
  const right = new Vector3(forward.z, 0, -forward.x);
  expect(actor.art.position.dot(right)).toBeCloseTo(lateral * actor.art.scale.x, 5);
  const model = actor.visual!.motion!.root;
  expect(actor.art.rotation.y).toBeCloseTo((turn * Math.PI) / 180, 5);
  f.actors.react("player", { x: 1, z: 0 }, "light", 317);
  f.update(317);
  expect(actor.art.rotation.y).toBeCloseTo(0, 5);
  expect(model.rotation.y).toBeCloseTo(actor.yaw, 5);
  f.actors.finishCue("player", "jab");
  f.actors.sync(f.snapshot, true);
  f.actors.snap(true);
  f.update(0, 0);
  expect(actor.art.rotation.y).toBeCloseTo(0, 5);
  expect(model.rotation.y).toBeCloseTo(actor.yaw, 5);
});

it.each(["uphill", "downhill"])(
  "follows the %s guard without moving the combat tile",
  async (slope) => {
    const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
    vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
    const fist = { x: -0.142, y: 0.97, z: 1.069 };
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal }) => ({
        ...makeMotion(signal),
        contact: () => 0.45,
        humanBody: "male" as const,
        punchContact: fist,
        guardDistance: () => 1.25,
        finishPoseBlend: vi.fn(),
      }),
    );
    const f = fixture({ pixels: 185, ceiling: "full" }, 8, 8, "live");
    await f.actors.ready();
    const b = f.user("b", { longitude: 2, direction: "right" });
    f.snapshot.battle.usersState = [f.user("a"), b];
    f.actors.sync(f.snapshot, true);
    await f.actors.ready();
    const actor = f.actors.records.get("a")!,
      target = f.actors.records.get("b")!;
    const halo = new Group();
    const motion = actor.visual!.motion!;
    motion.root.add(halo);
    motion.groundEffect = halo;
    motion.render = () => {
      halo.rotation.set(0, 0.6, 0);
      halo.position.set(0, 0, 0);
      return true;
    };
    const higher = slope === "uphill" ? target : actor;
    higher.target.terrace = 1;
    higher.target.terraceRise = WORLD_WATER_DROP;
    f.actors.snap(true);
    f.update(0);
    const start = actor.root.position.clone();
    const drop = target.root.position.y - start.y;
    expect(drop).toBeCloseTo(slope === "uphill" ? WORLD_WATER_DROP : -WORLD_WATER_DROP);
    const attack = f.user("a", {
      spriteAction: { id: "jab", longitude: 2, latitude: 2, animation: "punch" },
    });
    f.actors.sync({ battle: { ...f.snapshot.battle, usersState: [attack, b] } });
    f.update(100);
    f.actors.contact("a", "jab", 550);
    f.update(550);
    const forward = target.root.position.clone().sub(start).setY(0).normalize();
    const scale = actor.art.scale.x;
    const contact = forward
      .clone()
      .multiplyScalar(fist.z * scale)
      .setY(fist.y * scale);
    const tip = contact
      .clone()
      .applyQuaternion(actor.art.quaternion)
      .add(actor.art.position);
    expect(tip.y).toBeCloseTo(contact.y + drop, 5);
    expect(actor.root.position).toEqual(start);
    expect(halo.getWorldPosition(new Vector3()).y).toBeCloseTo(
      target.root.position.y,
      5,
    );
    expect(halo.localToWorld(new Vector3(1, 0, 0)).y).toBeCloseTo(
      target.root.position.y,
      5,
    );
    expect(halo.localToWorld(new Vector3(0, 0, 1)).y).toBeCloseTo(
      target.root.position.y,
      5,
    );
    if (slope === "downhill") expect(actor.art.position.y).toBeGreaterThan(drop);
    expect(actor.proxy.position.y).toBeCloseTo(scale + actor.art.position.y);
    f.actors.sync(f.snapshot, true);
    f.actors.snap(true);
    expect(actor.art.quaternion.w).toBeCloseTo(1);
    expect(actor.art.position.length()).toBe(0);
  },
);

it.each([
  ["basic", undefined, 0],
  ["arena-3", "cross", 165],
  ["arena-15", "spin", 305],
  ["arena-5", "dive", 235],
  ["arena-0", "flurry", 360],
] as const)(
  "holds the guard for %s until the finishing hit, then releases it on seek",
  async (id, kind, lead) => {
    const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
    vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
    const distance = vi.fn(() => 1.4);
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal }) => ({
        ...makeMotion(signal),
        contact: () => 0.45,
        finishPoseBlend: vi.fn(),
        humanBody: "male" as const,
        punchContact: { x: -0.142, y: 0.97, z: 1.069 },
        guardDistance: distance,
        jabGuard: { male: 1.164, female: 1.134 },
      }),
    );
    const f = fixture(undefined, 8, 8, "live");
    await f.actors.ready();
    const defender = f.user("b", { longitude: 2, direction: "right" });
    f.snapshot.battle.usersState = [defender, f.user("a")];
    f.actors.sync(f.snapshot, true);
    f.actors.snap(true);
    f.update(0);
    const guard = f.actors.records.get("b")!;
    const render = guard.visual!.motion!.render;
    f.snapshot.battle.usersState = [
      defender,
      f.user("a", {
        spriteAction: { id, longitude: 2, latitude: 2, animation: "punch" },
      }),
    ];
    f.actors.sync(f.snapshot);
    f.update(100);
    const attacker = f.actors.records.get("a")!;
    expect(attacker.timing?.combo?.kind).toBe(kind);
    const clock = f.actors.cueTiming("a", id)!;
    expect(clock.durationMs).toBe(460 + lead);
    expect(clock.impact * clock.durationMs).toBeCloseTo(207 + lead);
    if (kind) {
      // Inspect a preliminary beat before skipping directly past the finisher.
      const beat = kind === "cross" ? 0.32 : 0.66;
      f.update(100 + (207 + lead) * beat);
      const accent = kind === "dive" ? "tuck" : kind === "spin" ? "kick" : "cross";
      expect(attacker.visual!.motion!.render).toHaveBeenLastCalledWith(
        "punch",
        expect.any(Number),
        false,
        undefined,
        expect.objectContaining({ [accent]: expect.closeTo(1, 1) }),
      );
    }
    f.update(100 + ((207 + lead) * 2) / 3);
    if (kind === "dive") expect(attacker.art.position.y).toBeGreaterThan(1);
    expect(render).toHaveBeenLastCalledWith("block", expect.closeTo(0.3, 6), false);
    expect(guard.cue).toBeUndefined();
    expect(distance).not.toHaveBeenCalled();
    const late = 347 + lead;
    f.actors.contact("a", id, late);
    f.actors.react("b", { x: 1, z: 0 }, "light", late);
    f.update(late);
    expect(attacker.art.position.y).toBeCloseTo(0);
    expect(attacker.visual!.motion!.render).toHaveBeenLastCalledWith(
      "punch",
      expect.closeTo(0.45, 6),
      false,
    );
    expect(render).toHaveBeenLastCalledWith("block", expect.closeTo(0.45, 6), false);
    f.update(late + 30);
    expect(render).toHaveBeenLastCalledWith("hurt", expect.any(Number), false);
    f.actors.snap(true);
    f.update(0);
    expect(render).toHaveBeenLastCalledWith("combat", expect.any(Number), true);
  },
);

it("plans a follow-up jab against the recovering guard and keeps the loaded detail until impact", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  const distance = vi.fn(() => 1.25);
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => 0.45,
      finishPoseBlend: vi.fn(),
      humanBody: "male" as const,
      punchContact: { x: -0.142, y: 0.97, z: 1.069 },
      currentDetail: () => "medium" as const,
      barefoot: true,
      guardDistance: distance,
    }),
  );
  const view = { pixels: 18, ceiling: "full" as const };
  const f = fixture(view, 8, 8, "live");
  await f.actors.ready();
  const b = f.user("b", { longitude: 2, direction: "right" });
  f.snapshot.battle.usersState = [f.user("a"), b];
  f.actors.sync(f.snapshot, true);
  f.actors.snap(true);
  f.update(0);
  const actor = f.actors.records.get("a")!,
    defender = f.actors.records.get("b")!;
  for (const [id, now] of [
    ["first", 100],
    ["next", 810],
  ] as const) {
    f.snapshot.battle.usersState = [
      f.user("a", {
        spriteAction: { id, longitude: 2, latitude: 2, animation: "punch" },
      }),
      b,
    ];
    f.actors.sync(f.snapshot);
    f.update(now);
    expect(defender.reaction).toBeUndefined();
    expect(distance).toHaveBeenLastCalledWith(
      "male",
      expect.any(Number),
      "jab",
      false,
      "medium",
      true,
    );
    expect(actor.timing?.defender?.id).toBe("b");
    expect(actor.visual?.motion?.setDetail).toHaveBeenLastCalledWith("medium");
    view.pixels = id === "first" ? 160 : 180;
    const projected = view.pixels * 2.7;
    f.update(now + 200);
    for (const fighter of [actor, defender])
      expect(fighter.visual?.motion?.setDetail).toHaveBeenLastCalledWith(
        "medium",
        projected,
      );
    view.pixels = 18;
    f.actors.contact("a", id, now + 207);
    f.update(now + 207);
    for (const fighter of [actor, defender])
      expect(fighter.visual?.motion?.setDetail).toHaveBeenLastCalledWith(
        "medium",
        projected,
      );
    const forward = defender.root.position.clone().sub(actor.root.position).normalize();
    const right = new Vector3(forward.z, 0, -forward.x);
    expect(actor.art.position.dot(right)).toBeCloseTo(0.15 * actor.art.scale.x, 5);
    f.actors.react("b", { x: 1, z: 0 }, "light", now + 207);
    f.update(now + 695);
    expect(defender.reaction).toBeDefined();
    expect(actor.visual?.motion?.setDetail).toHaveBeenLastCalledWith(
      "distant",
      expect.any(Number),
    );
  }
  expect(distance).toHaveBeenCalledTimes(2);
});
it.each(["live", "replay"] as const)(
  "keeps reciprocal %s jabs on their fitted rigs and drops both when a sheath is unavailable",
  async (mode) => {
    const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
    const read = vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal }) => ({
        ...makeMotion(signal),
        humanBody: "male" as const,
        contact: () => 0.45,
        finishPoseBlend: vi.fn(),
        guardDistance: () => 1.25,
        currentDetail: () => "full" as const,
      }),
    );
    const outfit = resolveSpriteAppearance({});
    const spare = {
      ...outfit,
      layers: [
        ...outfit.layers,
        { slot: "HAND_2", profile: "dagger", color: "black", mirror: true } as const,
      ],
    };
    const pair = ["left", "right"].map((id, i) =>
      makeBattleUser(id, {
        direction: i ? "right" : "left",
        longitude: 1 + i,
        latitude: 2,
        spriteAppearance: spare,
        spriteAction: { id, animation: "punch", latitude: 2, longitude: 2 - i },
      }),
    );
    const battle = makeCompleteBattle({
      usersState: pair,
    }) as unknown as ReturnedBattle;
    const plans = mode === "live" ? mode : replayFighterActions([battle]);
    for (const fail of [false, true]) {
      const f = fixture(undefined, 8, 8, plans);
      await f.actors.ready();
      const base = f.load.mock.calls.length;
      const deferredLook =
        deferred<Awaited<ReturnType<typeof fitted.readFittedAppearance>>>();
      read.mockImplementationOnce(() => deferredLook.promise);
      f.actors.sync({ battle }, true);
      deferredLook.resolve(fail ? undefined : look);
      await f.actors.ready();
      for (const user of pair) {
        const actor = f.actors.records.get(user.userId)!;
        expect(!!actor.visual?.motion?.guardDistance).toBe(!fail);
        expect(!!actor.fitted).toBe(!fail);
        expect(actor.pending).toBeUndefined();
      }
      f.actors.sync({ battle });
      await f.actors.ready();
      expect(f.load.mock.calls.length - base).toBe(fail ? 2 : 0);
      if (mode === "replay" && !fail) {
        const first = f.actors.records.get("left")!.visual;
        const usersState = [pair[0]!, { ...pair[1]!, leftBattle: true, curHealth: 0 }];
        f.actors.sync({ battle: { ...battle, usersState } }, true);
        await f.actors.ready();
        expect(f.actors.records.has("right")).toBe(false);
        f.actors.sync({ battle }, true);
        await f.actors.ready();
        expect(f.actors.records.get("left")!.visual).toBe(first);
        expect(
          f.actors.records.get("right")!.visual?.motion?.guardDistance,
        ).toBeDefined();
        expect(f.load.mock.calls.length).toBe(base);
      }
    }
  },
);

it("keeps the guard facing a double sheath after the last kunai leaves the belt", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockImplementation(
    async (appearance, _signal, _sources, belt) =>
      appearance.layers.some((p) => p.slot === "THROWN")
        ? {
            ...look!,
            body: "female",
            parts: ["shirt", "shorts", "belt", "boots"],
            hair: { profile: "hair-long", color: "black" },
            attachments: wornFittedAttachments(appearance, belt),
          }
        : look,
  );
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      finishPoseBlend: vi.fn(),
      contact: () => 0.45,
      guardDistance: () => 1.25,
    }),
  );
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  const base = resolveSpriteAppearance({ gender: "Female" });
  const empty = {
    ...base,
    layers: [
      ...base.layers,
      { slot: "CHEST", profile: foxTailShorts, color: "black" } as const,
      { slot: "HEAD", profile: "headband", color: "gray" } as const,
      { slot: "ITEM_4", profile: "mask", color: "gray" } as const,
      { slot: "FEET", profile: "boots", color: "brown" } as const,
      { slot: "WAIST", profile: "belt", color: "brown" } as const,
      { slot: "HAND_1", profile: "dagger", color: "gray" } as const,
      { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true } as const,
    ],
  };
  const actor = f.user("thrower", {
    spriteAppearance: {
      ...empty,
      layers: [
        ...empty.layers,
        { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" },
      ],
    },
  });
  const guard = f.user("guard", { longitude: 2, direction: "right" });
  const sync = (user: typeof actor, version: number) =>
    f.actors.sync({
      battle: { ...f.snapshot.battle, version, usersState: [user, guard] },
    });
  sync(actor, 2);
  await f.actors.ready();
  const facing = f.actors.records.get("guard")!;
  const model = facing.visual;
  expect(model?.motion?.guardDistance).toBeDefined();
  const spent = { ...actor, spriteAppearance: empty };
  sync(
    {
      ...spent,
      spriteAction: { animation: "throw", longitude: 2, latitude: 2, id: "last" },
    },
    3,
  );
  await f.actors.ready();
  expect(f.actors.records.get("thrower")?.starSpent).toBe(true);
  expect(facing.visual).toBe(model);
  sync(spent, 4);
  await f.actors.ready();
  expect(facing.visual).toBe(model);
  sync(
    {
      ...spent,
      spriteAction: { animation: "throw", longitude: 2, latitude: 2, id: "extra" },
    },
    5,
  );
  await f.actors.ready();
  expect(facing.visual).not.toBe(model);
});

it("ends a live sheath dependency when the defender draws or changes equipment", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      finishPoseBlend: vi.fn(),
      contact: () => 0.45,
      guardDistance: () => 1.25,
    }),
  );
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  const outfit = resolveSpriteAppearance({});
  const equipment = {
    ...outfit,
    layers: [
      ...outfit.layers,
      { slot: "HAND_2", profile: "sword", color: "black", mirror: true } as const,
    ],
  };
  const attacker = f.user("a");
  const guard = f.user("guard", {
    longitude: 2,
    direction: "right",
    spriteAppearance: equipment,
  });
  const first = f.actors.records.get("a")!.visual;
  const sync = (target: typeof guard) =>
    f.actors.sync({
      battle: { ...f.snapshot.battle, usersState: [attacker, target] },
    });
  sync(guard);
  await f.actors.ready();
  expect(f.actors.records.get("a")!.visual).toBe(first);
  expect(f.actors.records.get("guard")!.visual?.motion?.guardDistance).toBeDefined();
  sync({
    ...guard,
    spriteAction: { id: "draw", animation: "slash", longitude: 1, latitude: 2 },
  });
  expect(f.actors.records.get("a")!.visual).toBe(first);
  await f.actors.ready();
  expect(f.actors.records.get("a")!.visual?.motion?.guardDistance).toBeUndefined();
  expect(f.actors.records.get("guard")!.visual?.motion?.guardDistance).toBeUndefined();
  sync(guard);
  await f.actors.ready();
  expect(f.load).toHaveBeenCalledTimes(2);
});

it("keeps a loaded standard fighter when a summon joins a duel", async () => {
  const read = vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(undefined);
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  const first = f.actors.records.get("a")!.visual;
  expect(first?.motion).toBeDefined();
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(read).toHaveBeenCalledTimes(2);
  const pet = f.user("pet", {
    isSummon: true,
    isAi: true,
    spriteAppearance: { ...resolveSpriteAppearance({}), npcOutfit: true },
    longitude: 3,
  });
  const battle = f.snapshot.battle;
  f.actors.sync({
    battle: { ...battle, version: 2, usersState: [...battle.usersState, pet] },
  });
  await f.actors.ready();
  expect(f.actors.records.get("a")!.visual).toBe(first);
  expect(first?.controller.signal.aborted).toBe(false);
  expect(f.load).toHaveBeenCalledTimes(3);
});

it("keeps fitted fighters when other measured guards enter and leave", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  const create = vi
    .spyOn(caster, "createFittedCombatMotion")
    .mockImplementation(async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => 0.45,
      finishPoseBlend: vi.fn(),
      guardDistance: () => 1.25,
      currentDetail: () => "medium" as const,
    }));
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  const player = f.actors.records.get("a")!;
  const first = player.visual;
  expect(first?.motion?.guardDistance).toBeDefined();
  const battle = f.snapshot.battle;
  f.actors.sync({
    battle: {
      ...battle,
      version: 2,
      usersState: [
        ...battle.usersState,
        f.user("ally", { longitude: 3 }),
        f.user("enemy", { direction: "right", longitude: 6 }),
      ],
    },
  });
  await f.actors.ready();
  expect(f.actors.records.get("enemy")?.visual?.motion?.guardDistance).toBeDefined();
  expect(f.actors.records.get("ally")?.visual?.motion?.guardDistance).toBeDefined();
  const pet = f.user("pet", {
    isAi: true,
    isSummon: true,
    longitude: 4,
    spriteAppearance: { ...resolveSpriteAppearance({}), npcOutfit: true },
  });
  f.actors.sync({
    battle: { ...battle, version: 3, usersState: [...battle.usersState, pet] },
  });
  await f.actors.ready();
  expect(f.actors.records.get("b")?.visual?.motion?.guardDistance).toBeUndefined();
  expect(f.actors.records.get("pet")?.visual?.motion).toBeDefined();
  f.actors.sync({ battle: { ...battle, version: 4 } });
  await f.actors.ready();
  expect(player.visual).toBe(first);
  expect(first?.controller.signal.aborted).toBe(false);
  expect(f.actors.records.get("b")?.visual?.motion?.guardDistance).toBeDefined();
  expect(create).toHaveBeenCalledTimes(5);
  expect(f.load).toHaveBeenCalledTimes(2);
});

it.each([
  "idle summon",
  "active summon",
  "recall at impact",
  "punch",
  "spellcast",
  "change",
  "reject",
  "handoff",
  "missing",
  "seek",
] as const)(
  "times a live draw on its loaded grip and checks the next exchange after %s",
  async (change) => {
    const read = vi
      .spyOn(fitted, "readFittedAppearance")
      .mockImplementation(async (appearance, _signal, _sources, belt) => ({
        ...fitted.fittedAppearance(appearance, { designs: {} }),
        attachments: wornFittedAttachments(appearance, belt),
      }));
    const mounted = new AbortController();
    cleanups.push(() => mounted.abort());
    const rig = change === "seek" ? makeMotion(mounted.signal) : undefined;
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal, cues, look }) => ({
        ...(rig && look.body === "female" ? rig : makeMotion(signal)),
        humanBody: look.body,
        punchContact: { x: -0.142, y: 0.97, z: 1.069 },
        guardDistance: () => 1.25,
        bladeDistance: cues.has("slash") ? () => 1.034 : undefined,
        contact: () => 0.6,
        finishPoseBlend: vi.fn(),
      }),
    );
    const f = fixture(undefined, 8, 8, "live");
    await f.actors.ready();
    const base = resolveSpriteAppearance({ gender: "Female" });
    const attacker = f.user("dagger", {
      spriteAppearance: {
        ...base,
        layers: [...base.layers, { slot: "HAND_1", profile: "dagger", color: "gray" }],
      },
    });
    const guard = f.user("guard", { direction: "right", longitude: 2 });
    const sync = (a = attacker, b = guard, seek = false) => {
      f.snapshot.battle.usersState = [a, b];
      f.actors.sync(f.snapshot, seek);
      if (seek) f.actors.snap(true);
    };
    sync(attacker, guard, true);
    await f.actors.ready();
    f.update(0);
    const actor = f.actors.records.get("dagger")!;
    const target = f.actors.records.get("guard")!;
    const first = actor.visual;
    const height = actor.modelHeight;
    const slash = { id: "cut", animation: "slash" as const, longitude: 2, latitude: 2 };
    const draw = { ...attacker, spriteAction: slash };
    expect(first?.motion?.bladeDistance).toBeUndefined();
    if (change === "reject") read.mockResolvedValueOnce(undefined);
    sync(draw);
    f.update(16);
    expect(actor.visual).toBe(first);
    expect(actor.timing).toBeUndefined();
    await f.actors.ready();
    if (change !== "reject") {
      const grip = actor.visual;
      expect(grip?.motion?.bladeDistance).toBeDefined();
      f.update(100);
      expect(actor.timing?.defender?.id).toBe("guard");
      if (
        change === "idle summon" ||
        change === "active summon" ||
        change === "recall at impact"
      ) {
        f.update(1300);
        const pet = f.user("pet", {
          isSummon: true,
          isAi: true,
          controllerId: guard.userId,
          direction: "right",
          longitude: 4,
          spriteAppearance: { ...resolveSpriteAppearance({}), npcOutfit: true },
          spriteAction:
            change === "idle summon"
              ? undefined
              : { id: "pet-cast", animation: "spellcast", longitude: 1, latitude: 2 },
        });
        const defending = target.visual;
        const battle = f.snapshot.battle;
        f.actors.sync({
          battle: { ...battle, version: 2, usersState: [draw, guard, pet] },
        });
        await f.actors.ready();
        if (change === "idle summon") {
          expect(f.actors.records.get("pet")?.visual?.motion).toBeDefined();
          const next = { ...attacker, spriteAction: { ...slash, id: "during" } };
          const hit = { ...battle, version: 3, usersState: [next, guard] };
          f.actors.sync({ battle: { ...hit, usersState: [next, guard, pet] } });
          await f.actors.ready();
          f.update(1400);
          expect(actor.timing?.defender?.id).toBe("guard");
          f.actors.sync({ battle: hit });
          await f.actors.ready();
          expect(actor.visual).toBe(grip);
          expect(target.visual).toBe(defending);
          expect(f.actors.records.has("pet")).toBe(false);
          const casting = {
            ...attacker,
            spriteAction: {
              ...slash,
              id: "cast",
              animation: "spellcast" as const,
              longitude: 4,
            },
          };
          const companion = {
            ...pet,
            userId: "companion",
            controllerId: attacker.userId,
            direction: attacker.direction,
          };
          const cast = {
            ...battle,
            version: 3,
            usersState: [casting, guard, companion],
          };
          const walk = {
            ...pet,
            longitude: 5,
            spriteAction: {
              ...slash,
              id: "move",
              animation: "walk" as const,
              longitude: 5,
            },
          };
          const jump = async (from: typeof attacker, moving = false) => {
            const prior = { ...battle, version: 2, usersState: [from, guard] };
            const history = moving ? [cast, prior] : [prior];
            f.actors.sync(
              {
                battle: moving
                  ? {
                      ...cast,
                      version: 4,
                      usersState: [casting, guard, companion, walk],
                    }
                  : cast,
                recordedVersion: moving ? 3 : 2,
                recordedPrevious: (steps) => history[steps - 1],
              },
              true,
            );
            f.actors.snap(true);
            await f.actors.ready();
            return actor.visual?.motion?.bladeDistance;
          };
          expect(await jump(attacker)).toBeUndefined();
          expect(await jump(draw)).toBeDefined();
          expect(await jump(attacker, true)).toBeUndefined();
          expect(await jump(draw, true)).toBeDefined();
          expect(f.actors.records.get("pet")?.visual?.motion).toBeDefined();
          const rival = { ...pet, longitude: 0, latitude: 2 };
          const versusPet = {
            ...attacker,
            spriteAction: { ...slash, id: "at-pet", longitude: 0 },
          };
          f.actors.sync({
            battle: { ...battle, version: 4, usersState: [versusPet, guard, rival] },
          });
          await f.actors.ready();
          expect(actor.visual?.motion?.bladeDistance).toBeUndefined();
          f.update(1700);
          f.actors.finishCue("dagger", "at-pet");
          f.actors.sync({
            battle: { ...battle, version: 5, usersState: [next, guard, rival] },
          });
          await f.actors.ready();
          f.update(3100);
          expect(actor.visual?.motion?.bladeDistance).toBeDefined();
          expect(actor.timing?.defender?.id).toBe("guard");
          return;
        }
        expect(actor.visual?.motion?.guardDistance).toBeUndefined();
        const midStrike = change === "recall at impact";
        if (midStrike) {
          const untilRecall = { ...attacker, spriteAction: { ...slash, id: "last" } };
          const before = { ...battle, version: 3, usersState: [untilRecall, guard] };
          f.actors.sync({
            battle: { ...before, usersState: [...before.usersState, pet] },
          });
          await f.actors.ready();
          f.update(1400);
          const standard = actor.visual;
          f.actors.sync({ battle: before });
          await f.actors.ready();
          expect(actor.visual).toBe(standard);
          f.actors.react(
            "guard",
            f.actors.hitDirection("guard", "dagger"),
            "heavy",
            1500,
          );
          f.actors.finishCue("dagger", "last");
        } else {
          f.actors.sync({ battle: { ...battle, version: 3 } });
          await f.actors.ready();
          f.update(1500);
          expect(actor.visual?.motion?.bladeDistance).toBeDefined();
          expect(actor.timing).toBeUndefined();
        }
        const restored = actor.visual;
        const next = { ...attacker, spriteAction: { ...slash, id: "again" } };
        f.actors.sync({
          battle: { ...battle, version: 4, usersState: [next, guard] },
        });
        await f.actors.ready();
        f.update(1600);
        if (!midStrike) expect(actor.visual).toBe(restored);
        expect(actor.visual?.motion?.bladeDistance).toBeDefined();
        expect(target.visual?.motion?.guardDistance).toBeDefined();
        expect(target.reaction).toBeUndefined();
        expect(actor.timing?.defender?.id).toBe("guard");
        return;
      }
      if (change === "seek") {
        expect(grip?.motion?.root).toBe(first?.motion?.root);
        expect(actor.modelHeight).toBe(height);
        const seek = async (version: number, ...usersState: BattleUserState[]) => {
          f.actors.sync(
            {
              battle: { ...f.snapshot.battle, usersState, version },
              recordedVersion: version,
            },
            true,
          );
          f.actors.snap(true);
          await f.actors.ready();
        };
        // A live visibility reset keeps the held weapon. Scrubbing back
        // before the draw must put it away, even with no action to trigger it.
        sync(attacker, guard, true);
        await f.actors.ready();
        expect(actor.visual).toBe(grip);
        const defending = target.visual;
        await seek(0, attacker, guard);
        expect(actor.visual?.motion?.bladeDistance).toBeUndefined();
        expect(actor.visual?.motion?.guardDistance).toBeDefined();
        await seek(1, draw, guard);
        expect(actor.visual?.motion?.bladeDistance).toBeDefined();
        const drawn = actor.visual;
        await seek(1, draw, guard);
        expect(actor.visual).toBe(drawn);
        expect(target.visual).toBe(defending);

        const pet = f.user("pet", {
          isSummon: true,
          isAi: true,
          direction: "right",
          longitude: 4,
        });
        await seek(3, attacker, guard, pet);
        expect(actor.visual?.motion?.guardDistance).toBeUndefined();
        await seek(2, { ...attacker, spriteAppearance: base }, guard);
        expect(f.actors.records.has("pet")).toBe(false);
        expect(actor.visual?.motion?.guardDistance).toBeDefined();
        await seek(1, draw, guard);
        expect(actor.visual?.motion?.bladeDistance).toBeDefined();
        expect(target.visual?.motion?.guardDistance).toBeDefined();
        return;
      }
      for (const [index, severity] of (
        ["light", "heavy", "crushing"] as const
      ).entries()) {
        const now = 100 + index * 1500;
        const cue = { ...slash, id: `cut${index}` };
        sync({ ...attacker, spriteAction: cue });
        f.update(now);
        f.actors.contact("dagger", cue.id, now + 600);
        f.actors.react(
          "guard",
          f.actors.hitDirection("guard", "dagger"),
          severity,
          now + 600,
        );
        f.update(now + 600);
        expect(actor.timing?.defender?.recoveryPower).toBe(
          severity === "crushing" ? undefined : 2,
        );
        expect(actor.visual).toBe(grip);
        f.update(now + 1100);
      }
      if (change === "handoff" || change === "missing") {
        const other = f.user("second", { direction: "right", longitude: 0 });
        if (change === "missing") read.mockResolvedValueOnce(undefined);
        f.actors.sync({
          battle: {
            ...f.snapshot.battle,
            version: 2,
            usersState: [other, guard, attacker],
          },
        });
        await f.actors.ready();
        if (change === "missing") {
          expect(actor.fitted).toBeUndefined();
          expect(f.actors.records.get("second")?.fitted).toBeUndefined();
          return;
        }
        expect(actor.visual).toBe(grip);
        expect(actor.fitted?.bladeTargets?.get("second")).toBe("fitted");
        const follow = {
          ...draw,
          spriteAction: { ...slash, id: "second-cut", longitude: 0 },
        };
        f.actors.sync({
          battle: {
            ...f.snapshot.battle,
            version: 3,
            usersState: [follow, guard, other],
          },
        });
        f.update(4400);
        expect(actor.timing?.defender?.id).toBe("second");
        expect(actor.visual).toBe(grip);
        expect(actor.pending).toBeUndefined();
        return;
      }
      if (change === "punch") {
        const counter = {
          ...guard,
          spriteAction: {
            ...slash,
            id: "counter",
            animation: "punch" as const,
            longitude: 1,
          },
        };
        const before = target.visual;
        sync(attacker, counter);
        f.update(4400);
        expect(target.timing?.defender?.id).toBe(actor.user.userId);
        f.actors.contact("guard", "counter", 5000);
        f.actors.react(
          "dagger",
          f.actors.hitDirection("dagger", "guard"),
          "light",
          5000,
        );
        f.update(5000);
        f.update(5500);
        sync(draw, counter);
        f.update(5600);
        expect(actor.timing?.defender?.id).toBe("guard");
        expect(actor.visual).toBe(grip);
        expect(target.visual).toBe(before);
        expect(actor.pending).toBeUndefined();
        expect(target.pending).toBeUndefined();
        return;
      } else if (change === "change") {
        sync(
          f.user("dagger", {
            spriteAppearance: {
              ...base,
              layers: [
                ...base.layers,
                { slot: "HAND_2", profile: "dagger", color: "gray", mirror: true },
              ],
            },
          }),
          guard,
        );
      } else {
        sync({
          ...attacker,
          spriteAction: { ...slash, id: "cast", animation: "spellcast" },
        });
        await f.actors.ready();
        f.update(5000);
        expect(actor.visual).toBe(grip);
        expect(actor.fitted?.cues.has("spellcast")).toBe(true);
        expect(actor.timing?.defender).toBeUndefined();
        expect(actor.pending).toBeUndefined();
        return;
      }
      await f.actors.ready();
    }
    expect(actor.fitted).toBeUndefined();
    expect(target.fitted).toBeUndefined();
    expect(actor.visual?.motion?.guardDistance).toBeUndefined();
    sync(draw, guard, true);
    await f.actors.ready();
    expect(actor.fitted).toBeUndefined();
    expect(actor.pending).toBeUndefined();
  },
);

it.each([
  ["ready", "dagger", 2.4],
  ["rejected", "dagger", 2.4],
  ["ready", "paired-daggers", 3],
] as const)(
  "keeps the first dagger drawn while loading a live counter (%s, %s)",
  async (result, profile, power) => {
    const base = resolveSpriteAppearance({});
    const look = fitted.fittedAppearance(base, { designs: {} });
    if (!look) throw new Error("Missing fitted appearance");
    vi.spyOn(fitted, "readFittedAppearance").mockImplementation(
      async (appearance, _signal, _sources, belt) => ({
        ...look,
        attachments: wornFittedAttachments(appearance, belt),
      }),
    );
    const started = deferred<void>(),
      gate = deferred<void>();
    let grips = 0;
    vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
      async ({ signal, cues }) => {
        const draws = cues.has("slash");
        const second = draws && ++grips === 2;
        if (second) {
          started.resolve();
          await gate.promise;
        }
        return {
          ...makeMotion(signal),
          finishPoseBlend: vi.fn(),
          humanBody: "male" as const,
          readyFor: () => !second || result === "ready",
          contact: () => 0.6,
          guardDistance: () => 1.4,
          bladeDistance: draws ? () => 1.26 : undefined,
        };
      },
    );
    const f = fixture(undefined, 8, 8, "live");
    await f.actors.ready();
    const spriteAppearance = {
      ...base,
      layers: [...base.layers, { slot: "HAND_1", profile: "dagger", color: "black" }],
    };
    const a = f.user("one", { spriteAppearance });
    const b = f.user("two", {
      spriteAppearance: {
        ...base,
        layers: [...base.layers, { slot: "HAND_1", profile, color: "black" }],
      },
      direction: "right",
      longitude: 2,
    });
    const sync = (first: typeof a, second: typeof b, version: number) => {
      const seek = version === 2;
      f.actors.sync(
        { battle: { ...f.snapshot.battle, version, usersState: [first, second] } },
        seek,
      );
      if (seek) f.actors.snap(true);
    };
    sync(a, b, 2);
    await f.actors.ready();
    f.update(0);
    const first = f.actors.records.get("one")!,
      second = f.actors.records.get("two")!;
    const sheath = second.visual;
    const slash = { id: "cut", animation: "slash" as const, longitude: 2, latitude: 2 };
    const cut = { ...a, spriteAction: slash };
    sync(cut, b, 3);
    await f.actors.ready();
    f.update(100);
    const grip = first.visual;
    expect(first.timing?.defender?.id).toBe("two");
    expect(grip?.motion?.bladeDistance).toBeDefined();
    f.actors.contact("one", "cut", 700);
    f.update(700);
    expect(first.timing?.defender?.recoveryPower).toBe(power);
    f.update(1200);
    sync(cut, { ...b, spriteAction: { ...slash, id: "reply", longitude: 1 } }, 4);
    await started.promise;
    f.update(1300);
    expect(first.visual).toBe(grip);
    expect(second.visual).toBe(sheath);
    expect(second.timing).toBeUndefined();
    gate.resolve();
    await f.actors.ready();
    f.update(1800);
    expect(grips).toBe(2);
    if (result === "ready") {
      expect(first.visual).toBe(grip);
      expect(second.visual?.motion?.bladeDistance).toBeDefined();
      expect(second.timing?.defender?.id).toBe("one");
      f.actors.contact("two", "reply", 2400);
      f.update(2400);
      expect(second.timing?.defender?.recoveryPower).toBe(power);
    } else {
      expect(first.fitted).toBeUndefined();
      expect(second.fitted).toBeUndefined();
    }
  },
);

it("waits for the replacement rig to time a slash when its measured guard changes", async () => {
  const appearance = resolveSpriteAppearance({});
  const look = fitted.fittedAppearance(appearance, { designs: {} });
  if (!look) throw new Error("Missing fitted appearance");
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
    ...look,
    attachments: [{ socket: "RightStow", profile: "sword", color: "black" }],
  });
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      finishPoseBlend: vi.fn(),
      humanBody: "male" as const,
      contact: () => 0.6,
      guardDistance: () => 1.4,
      bladeDistance: () => 1,
    }),
  );
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  f.load.mockImplementation(async ({ signal }) => ({
    ...makeMotion(signal),
    humanBody: "male" as const,
  }));
  const sword = f.user("sword", {
    spriteAppearance: {
      ...appearance,
      layers: [
        ...appearance.layers,
        { slot: "HAND_1", profile: "sword", color: "black" },
      ],
    },
  });
  const guard = f.user("soldier", {
    isAi: true,
    longitude: 2,
    direction: "right",
    avatar:
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-68rxfOxV_k6fD8QetaMBe-main-6c7a0c968a66.webp",
    spriteAppearance: undefined,
  });
  f.snapshot.battle.usersState = [sword, guard];
  f.actors.sync(f.snapshot, true);
  await f.actors.ready();
  f.actors.snap(true);
  f.update(0);
  const actor = f.actors.records.get("sword")!;
  expect(actor.visual?.motion?.bladeDistance).toBeDefined();
  const replacement = deferred<void>();
  f.load.mockImplementation(async ({ signal }) => {
    await replacement.promise;
    return { ...makeMotion(signal), humanBody: "male" as const, contact: () => 0.4 };
  });
  const spriteAction = {
    id: "new",
    longitude: 2,
    latitude: 2,
    animation: "slash" as const,
  };
  f.snapshot.battle.usersState = [
    { ...sword, spriteAction },
    { ...guard, isSummon: true },
  ];
  f.actors.sync(f.snapshot);
  f.update(100);
  expect(actor.fitted).toBeUndefined();
  expect(actor.visual?.motion?.bladeDistance).toBeDefined();
  expect(actor.timing).toBeUndefined();
  replacement.resolve();
  await f.actors.ready();
  f.update(150);
  expect(actor.visual?.motion?.bladeDistance).toBeUndefined();
  expect(actor.timing?.impact).toBe(0.4);
  expect(actor.timing?.startedAt).toBe(150);
});

it("switches only the unsupported live actor and does not reload it between cues", async () => {
  const look = fitted.fittedAppearance(resolveSpriteAppearance({}), { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      contact: () => 0.45,
      finishPoseBlend: vi.fn(),
      guardDistance: () => 1.25,
      currentDetail: () => "medium" as const,
    }),
  );
  const f = fixture(undefined, 8, 8, "live");
  await f.actors.ready();
  const actor = f.actors.records.get("a")!,
    defender = f.actors.records.get("b")!;
  const first = actor.visual,
    guard = defender.visual;
  f.snapshot.battle.usersState[0] = f.user("a", {
    spriteAction: { id: "draw", longitude: 5, latitude: 2, animation: "slash" },
  });
  f.actors.sync(f.snapshot);
  expect(actor.visual).toBe(first);
  await f.actors.ready();
  expect(actor.visual).not.toBe(first);
  expect(defender.visual).toBe(guard);
  expect(f.load).toHaveBeenCalledTimes(1);
  f.snapshot.battle.usersState[0] = f.user("a");
  f.actors.sync(f.snapshot);
  await f.actors.ready();
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(actor.fitted).toBeUndefined();
});
it.each([
  "muzzle",
  "knee",
  "narrow",
  "wing",
  "shell",
  "jaw",
  "split",
  "low",
  "flank",
  "shielded",
  "outer",
  "blockedWing",
  "wingTip",
  "inner",
  "innerEdge",
  "closed",
  "trailing",
  "leading",
  "blockedHip",
  "outside",
  "spanning",
  "recessed",
  "shoulder",
  "tooDeep",
  "posed",
  "custom",
  "rim",
  "ridge",
] as const)(
  "keeps creature punch spacing on a reachable line and returns to the tile (%s)",
  async (shape) => {
    const f = fixture();
    await f.placeAdjacentFighters();
    const attacker = f.actors.records.get("a")!;
    const origin = attacker.root.position.clone();
    const tip = shape === "muzzle";
    Object.assign(attacker.visual!.motion!, {
      humanBody: tip ? "male" : "female",
      punchContact: tip
        ? { x: 0, y: 1.295, z: 0.869 }
        : { x: -0.002, y: 1.227, z: 0.795 },
      hasStandardPunch: () => true,
    });
    const creature = f.loaded[1]!.root;
    const chest = creature.children[0]!;
    chest.position.y = 1.227;
    chest.scale.set(0.2, 0.06, 1);
    if (shape === "jaw") chest.scale.x = 0.6;
    if (shape === "shell") chest.scale.z = 0.3;
    const wide = shape === "flank" || shape === "shielded";
    const posed = shape === "posed" || shape === "custom";
    const outer =
      posed || shape === "outer" || shape === "blockedWing" || shape === "rim";
    const recessed =
      shape === "recessed" || shape === "shoulder" || shape === "tooDeep";
    const stepping =
      shape === "leading" || shape === "trailing" || shape === "blockedHip";
    const inside = shape === "inner" || shape === "innerEdge" || shape === "closed";
    const split =
      inside ||
      stepping ||
      recessed ||
      shape === "wingTip" ||
      outer ||
      wide ||
      shape === "split" ||
      shape === "low";
    if (split) chest.position.y = 0.6;
    if (outer) chest.position.set(shape === "blockedWing" ? 0.6 : 0, 0.6, 0.6);
    if (shape === "wingTip") chest.position.z = 0.4;
    if (inside) chest.position.set(-0.4, 0.6, shape === "closed" ? 0.9 : 0.775);
    if (recessed) chest.position.z = shape === "shoulder" ? 0.3 : 0.05;
    if (stepping)
      chest.position.set(
        shape === "leading" ? -0.9 : -0.5,
        shape === "blockedHip" ? 0.9 : 0.6,
        0.55,
      );
    if (shape === "outside" || shape === "spanning") chest.position.z = -0.08;
    if (shape === "rim") {
      // High enough to miss the knuckles but in the forearm's path.
      chest.position.set(0.6, 1.331, 0.25);
      chest.scale.y = 0.01;
    }
    if (shape === "shielded") chest.position.z = 1.225;
    if (shape === "narrow" || shape === "shell") {
      chest.scale.x = 0.03;
      chest.position.x = 0.012;
    }
    const geometry = new BoxGeometry(0.02, 0.02, 0.02),
      material = new MeshStandardMaterial();
    const snout = posed
      ? new SkinnedMesh(geometry, material)
      : new Mesh(geometry, material);
    if (tip) snout.position.set(0.16, 1.28, 0.71);
    else if (split) {
      snout.position.set(
        outer ? 0.7 : wide ? -0.4 : 0.2,
        shape === "low" ? 0.8 : 1.227,
        outer ? 0.25 : 0.79,
      );
      if (shape === "wingTip") snout.position.set(0.85, 1.227, 0);
      if (inside)
        snout.position.set(shape === "innerEdge" ? -0.488 : -0.338, 1.227, 0.55);
      if (stepping) snout.position.set(-0.7, 1.227, 0.25);
      if (recessed)
        snout.position.set(-0.4, 1.227, shape === "tooDeep" ? -0.15 : -0.08);
      snout.scale.set(inside ? 0.9 : 4, 2.7, 1);
    } else if (shape === "outside") snout.position.set(-0.8, 1.5, 0.72);
    else if (shape === "spanning") {
      snout.position.set(0, 0.25, 0.72);
      snout.scale.x = 80;
    } else if (shape === "wing") {
      snout.position.set(-0.2, 1.227, 0.79);
      snout.scale.set(4, 2.7, 1);
    } else if (shape === "ridge") {
      snout.position.set(-0.16, 1.227, 0.79);
      snout.scale.set(6, 2.7, 1);
    } else if (shape === "shell") snout.position.set(-0.19, 0.47, 0.99);
    else if (shape === "jaw") snout.position.set(0.13, 1.29, 0.72);
    else snout.position.set(-0.15, 0.58, 0.89);
    if (snout instanceof SkinnedMesh) {
      // The guard reaches the same plane from a weighted jaw or a custom deformation.
      snout.position.z = 0.05;
      const count = geometry.getAttribute("position").count;
      const joints = new BufferAttribute(new Uint8Array(count * 4), 4);
      const weights = new BufferAttribute(new Uint8Array(count * 4), 4, true);
      for (let i = 0; i < count; i++) {
        joints.setXYZW(i, 0, 1, 0, 0);
        weights.setXYZW(i, 1 / 3, 2 / 3, 0, 0);
      }
      geometry.setAttribute("skinIndex", joints);
      geometry.setAttribute("skinWeight", weights);
      const base = new Bone(),
        jaw = new Bone();
      snout.add(base, jaw);
      jaw.position.z = 0.1;
      snout.bind(new Skeleton([base, jaw]));
      if (shape === "custom") {
        snout.applyBoneTransform = <T extends { z: number }>(
          _index: number,
          point: T,
        ) => {
          point.z += 0.2;
          return point;
        };
      } else jaw.position.z += 0.3;
      cleanups.push(() => snout.skeleton.dispose());
    }
    creature.add(snout);
    cleanups.push(() => {
      snout.geometry.dispose();
      snout.material.dispose();
    });
    f.snapshot.battle.usersState[0] = f.user("a", {
      spriteAction: { id: "punch", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.actors.sync(f.snapshot);
    f.update(100);
    f.actors.contact("a", "punch", 600);
    f.update(600);
    const line = f.actors.records.get("b")!.root.position.clone().sub(origin);
    const distance = line.length();
    line.normalize();
    const across = new Vector3(line.z, 0, -line.x);
    const step = attacker.art.position.clone().divideScalar(attacker.art.scale.x);
    const lateral = {
      muzzle: -0.17,
      knee: 0.075,
      narrow: 0,
      wing: 0.2,
      shell: 0,
      jaw: 0.1,
      split: -0.2,
      low: 0,
      flank: 0.4,
      shielded: 0,
      outer: -0.7,
      blockedWing: 0,
      wingTip: -0.85,
      inner: 0.35,
      innerEdge: 0.5,
      closed: 0,
      trailing: 0.7,
      leading: 0,
      blockedHip: 0,
      outside: 0,
      spanning: 0,
      recessed: 0.4,
      shoulder: 0,
      tooDeep: 0,
      posed: -0.7,
      custom: -0.7,
      rim: 0,
      ridge: 0.2,
    };
    expect(step.dot(across)).toBeCloseTo(lateral[shape], 4);
    if (shape === "wing" || shape === "split" || shape === "flank" || shape === "ridge")
      expect(distance / attacker.art.scale.x - step.dot(line)).toBeCloseTo(
        0.795 + 0.8 - 0.014,
        4,
      );
    if (inside && shape !== "closed")
      expect(distance / attacker.art.scale.x - step.dot(line)).toBeCloseTo(
        0.795 + 0.56 - 0.014,
        4,
      );
    if (shape === "wingTip" || shape === "recessed")
      expect(distance / attacker.art.scale.x - step.dot(line)).toBeCloseTo(
        0.795 + (shape === "wingTip" ? 0.01 : -0.07) - 0.014,
        4,
      );
    if (shape === "spanning")
      expect(step.dot(line) * attacker.art.scale.x).toBeCloseTo(2, 4);
    if (shape === "outside")
      expect(distance / attacker.art.scale.x - step.dot(line)).toBeCloseTo(
        0.795 + 0.12 - 0.014,
        4,
      );
    if (shape === "outer" || posed || shape === "trailing")
      expect(distance / attacker.art.scale.x - step.dot(line)).toBeCloseTo(
        0.795 + 0.26 - 0.014,
        4,
      );
    if (shape === "shell")
      expect(distance / attacker.art.scale.x - step.dot(line)).toBeGreaterThan(1.29);
    if (tip)
      expect(distance / attacker.art.scale.x - step.dot(line)).toBeCloseTo(
        0.869 + 0.72 - 0.03,
        4,
      );
    expect(attacker.root.position.equals(origin)).toBeTrue();
    f.update(1100);
    expect(attacker.art.position.length()).toBe(0);
  },
);
it.each(["push", "swap"] as const)(
  "lands a punch before a %s displaces either fighter",
  async (kind) => {
    const f = fixture();
    const target = f.user("b", { longitude: 2, direction: "right" });
    f.snapshot.battle.usersState = [f.user("a"), target];
    f.actors.sync(f.snapshot);
    await f.actors.ready();
    f.actors.snap(true);
    f.update(0);
    const a = f.actors.records.get("a")!,
      b = f.actors.records.get("b")!;
    const origin = a.root.position.clone(),
      guard = b.root.position.clone();
    b.phase = 0;
    Object.assign(a.visual!.motion!, {
      humanBody: "male",
      punchContact: { x: -0.1, y: 1, z: 1.25 },
    });
    const attacker = f.user("a", {
      spriteAction: { id: "punch", animation: "punch", longitude: 2, latitude: 2 },
    });
    f.snapshot.battle.usersState[0] = attacker;
    f.actors.sync(f.snapshot);
    f.update(100);
    const heading = b.yaw;
    f.actors.contact("a", "punch", 355);
    f.snapshot.battle.usersState = [
      kind === "swap" ? { ...attacker, longitude: 2 } : attacker,
      { ...target, longitude: kind === "swap" ? 1 : 3 },
    ];
    f.actors.sync(f.snapshot);
    f.actors.react("b", { x: 1, z: 0 }, "light", 355);
    expect(f.update(355, 0.08)).toBe(true);
    expect(f.loaded[0]!.render).toHaveBeenLastCalledWith("punch", 0.5, false);
    expect(f.loaded[1]!.render).toHaveBeenLastCalledWith("combat", 0.33, true);
    expect(b.root.position).toEqual(guard);
    expect(a.root.position).toEqual(origin);
    f.update(405, 0.05);
    expect(f.loaded[1]!.render).toHaveBeenLastCalledWith("hurt", 50 / 520, false);
    expect(b.yaw).toBe(heading);
    if (kind === "push") {
      expect(b.root.position.distanceTo(guard)).toBeGreaterThan(0);
    } else {
      expect(b.root.position).toEqual(guard);
      expect(a.root.position).toEqual(origin);
      const half = a.walk!.duration / 2;
      f.update(560 + half, half / 1000);
      expect(a.root.position.distanceTo(b.root.position)).toBeGreaterThan(
        origin.distanceTo(guard) / 2,
      );
      f.update(560 + 2 * half, half / 1000);
      expect(a.root.position).toEqual(guard);
      expect(b.root.position).toEqual(origin);
    }
    f.update(3000, 1.5);
    expect(a.walk).toBeUndefined();
    expect(b.walk).toBeUndefined();
  },
);

it.each([0, 1])(
  "waits for fighter %i before starting both halves of a swap",
  async (slow) => {
    const f = fixture();
    await f.placeAdjacentFighters();
    const a = f.actors.records.get("a")!,
      b = f.actors.records.get("b")!;
    const from = a.root.position.clone(),
      to = b.root.position.clone();
    f.loaded[slow]!.readyFor.mockImplementation((name) => name !== "walk");
    f.snapshot.battle.usersState = [
      f.user("a", { longitude: 2 }),
      f.user("b", { longitude: 1, direction: "right" }),
    ];
    f.actors.sync(f.snapshot);
    f.update(90, 0.09);
    expect(a.root.position).toEqual(from);
    expect(b.root.position).toEqual(to);
    f.update(200, 0.11);
    expect(a.walk?.elapsed).toBe(20);
    expect(b.walk?.elapsed).toBe(20);
    f.update(800, 0.6);
    expect(a.root.position).toEqual(to);
    expect(b.root.position).toEqual(from);
  },
);

const checkKickTiming = async (
  profile: string,
  avatar: string,
  contact: number,
  rise = false,
) => {
  const appearance = resolveSpriteAppearance({
    gender: profile === "titanboa" ? "Female" : "Male",
  });
  const look = fitted.fittedAppearance(appearance, { designs: {} });
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue(look);
  const create = vi
    .spyOn(caster, "createFittedCombatMotion")
    .mockImplementation(async ({ signal }) => ({
      ...makeMotion(signal),
      humanBody: appearance.body,
      contact: () => 0.42,
      guardDistance: () => 1.3,
      finishPoseBlend: vi.fn(),
    }));
  const f = fixture({ pixels: 185, ceiling: "full" }, 8, 8, "live");
  await f.actors.ready();
  const hero = f.user("hero", { spriteAppearance: appearance });
  const guard = f.user(profile, {
    longitude: 2,
    direction: "right",
    isAi: true,
    isOriginal: true,
    spriteAppearance: undefined,
    avatar,
  });
  const opening = { ...f.snapshot.battle, usersState: [hero, guard] };
  f.actors.sync({ battle: opening }, true);
  await f.actors.ready();
  f.update(0);
  const a = f.actors.records.get("hero")!,
    b = f.actors.records.get(profile)!;
  if (rise) {
    b.target.terrace = 1;
    b.target.terraceRise = WORLD_WATER_DROP;
    f.actors.snap(true);
    f.update(0);
  }
  expect(create.mock.calls.some(([options]) => options.lowStrike)).toBe(true);
  const attack = {
    ...hero,
    spriteAction: { id: "hit", animation: "punch" as const, longitude: 2, latitude: 2 },
  };
  f.actors.sync({ battle: { ...opening, usersState: [attack, guard] } });
  f.update(100);
  expect(f.actors.cueTiming("hero", "hit")).toEqual({
    startedAt: 100,
    durationMs: 460,
    impact: contact / 1.5,
  });
  if (rise) expect(a.approach).toEqual(new Vector3(0, WORLD_WATER_DROP, 0));
  else expect(a.approach).toBeUndefined();
  expect(a.holdDetailUntil).toBe(560);
  expect(b.holdDetailUntil).toBe(560);
  const path = a.timing?.kick;
  expect(path).toBeDefined();
  f.actors.contact("hero", "hit", 315);
  f.update(315);
  expect(a.art.position.y).toBeCloseTo(rise ? WORLD_WATER_DROP : 0);
  expect(a.visual?.motion?.render).toHaveBeenLastCalledWith(
    "punch",
    expect.closeTo(contact, 6),
    false,
    undefined,
    path,
  );
  expect(b.visual?.motion?.render).toHaveBeenLastCalledWith(
    "combat",
    expect.closeTo(0.1 + (contact / 1.5) * 0.46 + b.phase, 6),
    true,
  );
  f.actors.sync({ battle: opening }, true);
  f.actors.snap(true);
  f.update(0);
  expect(a.timing).toBeUndefined();
  expect(a.art.position.y).toBe(0);
  expect(a.visual?.motion?.render).toHaveBeenLastCalledWith(
    "combat",
    expect.any(Number),
    true,
  );
  return { f, a, b, opening, hero, guard };
};

it.each([
  ["hound", "https://ui0arpl8sm.ufs.sh/f/9O50ShzZITygntGh-0_RT.png", 146 / 240, false],
  [
    "isonade",
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzpFzeu2CToatIj3q1EcUVmCM7KRrQ2d4ObS0H",
    0.6,
    true,
  ],
] as const)(
  "samples both models on a late %s kick and releases the path on seek",
  checkKickTiming,
);

it("lets Titanboa pass the tile midpoint beside the raised wrist", async () => {
  const { f, a, b, opening, hero, guard } = await checkKickTiming(
    "titanboa",
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-main-9ccdf820b920.webp",
    0.6,
  );
  b.visual!.motion!.meleeReach = { punch: 1.1, slash: 1.1, thrust: 1.1 };
  const attack = {
    ...guard,
    spriteAction: {
      id: "counter",
      animation: "punch" as const,
      longitude: 1,
      latitude: 2,
    },
  };
  f.actors.sync({ battle: { ...opening, usersState: [hero, attack] } });
  f.update(100);
  f.actors.contact(guard.userId, "counter", 362);
  f.update(362);
  const line = a.root.position.clone().sub(b.root.position);
  const distance = line.length();
  line.normalize();
  expect((distance - b.art.position.dot(line)) / b.art.scale.x).toBeCloseTo(0.923, 4);
  expect(
    (line.z * b.art.position.x - line.x * b.art.position.z) / b.art.scale.x,
  ).toBeCloseTo(-0.09, 4);
});

const armedCreatureFight = async (
  avatar: string,
  gender: "Male" | "Female" = "Male",
  blade: "sword" | "fan" | "spear" | "sickle" | "dagger" | "paired-daggers" = "sword",
  mirror = false,
) => {
  const base = resolveSpriteAppearance({ gender });
  const look = fitted.fittedAppearance(base, { designs: {} });
  if (!look) throw new Error("Missing fitted appearance");
  vi.spyOn(fitted, "readFittedAppearance").mockResolvedValue({
    ...look,
    attachments: [
      blade !== "sword"
        ? {
            socket: "RightStow",
            profile: blade,
            color: "black",
            secondary: "silver",
            grip: "black",
            mainHand: true,
          }
        : { socket: "RightStow", profile: "sword", color: "black" },
    ],
  });
  vi.spyOn(caster, "createFittedCombatMotion").mockImplementation(
    async ({ signal }) => ({
      ...makeMotion(signal),
      humanBody: base.body,
      contact: () => 0.42,
      guardDistance: () => 1.3,
      bladeDistance: () => 1.2,
      finishPoseBlend: vi.fn(),
    }),
  );
  const f = fixture({ pixels: 185, ceiling: "full" }, 8, 8, "live");
  await f.actors.ready();
  const player = f.user("player", {
    // Draw the short blade before the creature starts its return.
    spriteAction:
      blade !== "sword"
        ? { id: "cut", animation: "slash", longitude: 2, latitude: 2 }
        : undefined,
    spriteAppearance: {
      ...base,
      layers: [
        ...base.layers,
        { slot: "HAND_1", profile: blade, color: "black" },
        ...(mirror
          ? [{ slot: "ITEM_2", profile: "weapon-f08fab6aa1", color: "gray" }]
          : []),
      ],
    },
  });
  const guard = f.user("opponent", {
    longitude: 2,
    direction: "right",
    isAi: true,
    isOriginal: true,
    spriteAppearance: undefined,
    avatar,
  });
  const opening = { ...f.snapshot.battle, usersState: [player, guard] };
  f.actors.sync({ battle: opening }, true);
  await f.actors.ready();
  f.actors.snap(true);
  f.update(0);
  const actor = f.actors.records.get("player")!;
  const target = f.actors.records.get("opponent")!;
  return { f, player, guard, opening, actor, target };
};

it.each([
  [
    "Female",
    "fan",
    undefined,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-adfgg3B6xMCtw5mf2FTxA-main-3de71b7d6efb.webp",
    0.937,
    -0.03,
    -56,
  ],
  [
    "Male",
    "sword",
    1.683,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Gvl__65z9lZRZtPZP_zQR-main-9ccdf820b920.webp",
    1.264,
    0.21,
    0,
  ],
  [
    "Male",
    "sword",
    1.683,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-JWdRhAsPRDODnXy0pfWVM-main-c3e3318d3aa5.webp",
    1.344,
    -0.02,
    0,
  ],
  [
    "Male",
    "sword",
    1.683,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-xGwIYBJ_qB6iidL3GAhy8-main-2d9d7402c73f.webp",
    1.195,
    -0.02,
    0,
  ],
  [
    "Female",
    "sword",
    1.683,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-uyFMFCdXQecgu8YaJZoC9-main-9fb6fda3abcf.webp",
    1.114,
    0.289,
    -15,
  ],
  [
    "Female",
    "sword",
    1.683,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-Bq8WA_8nIM_SYGnOblCDs-main-e2767456e3cd.webp",
    1.248,
    -0.075,
    0,
  ],
  [
    "Female",
    "sickle",
    1.486,
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJ4WXu7AlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3",
    1.402,
    0.23,
    -8,
  ],
  [
    "Female",
    "sickle",
    undefined,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-tra93opw09262024jut5ufa8f-main-5ef5c0a7c909.webp",
    0.996,
    0.05,
    0,
  ],
  [
    "Male",
    "sickle",
    undefined,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-mMdDmmbqF3FPC4GsM_b4n-main-ebf381be4318.webp",
    1.598,
    -0.045,
    -20,
  ],
  [
    "Male",
    "sickle",
    undefined,
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzUKZm0L4tgG54rhZmyW79QeA2jMJuavVRloUz",
    0.978,
    0.342,
    28,
  ],
  [
    "Male",
    "sickle",
    undefined,
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzzPJaULqGCwEMtdvPNhSpnWyFZT4jsBmHgYIl",
    1.249,
    0.165,
    -20,
  ],
  [
    "Female",
    "sickle",
    undefined,
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzzPJaULqGCwEMtdvPNhSpnWyFZT4jsBmHgYIl",
    1.132,
    -0.33,
    0,
  ],
  [
    "Female",
    "sickle",
    undefined,
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJHX0sxpQvYURJhgs76VZtf9wxpMa13Cq0iOnr",
    1.288,
    0.378,
    33,
  ],
  [
    "Male",
    "dagger",
    undefined,
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJnQltfp5mojJ0EqeDCvBrNmZaXVdY97gSpOWi",
    1.489,
    0.02,
    8,
  ],
  [
    "Male",
    "paired-daggers",
    undefined,
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-CJIymnUOxaIntPLmwABoz-main-da84a2869647.webp",
    1.524,
    -0.44,
    -14,
  ],
  [
    "Male",
    "dagger",
    undefined,
    "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIze7ZeAL9S8VReqhaitN7XMmEsl9YOz6rxW2kD",
    1.185,
    -0.04,
    14,
  ],
] as const)(
  "times a creature's return to the %s %s guard even on a late hit",
  async (gender, blade, punch, avatar, separation, lateral, turn) => {
    const { f, player, guard, opening, actor, target } = await armedCreatureFight(
      avatar,
      gender,
      blade,
    );
    const motion = target.visual!.motion!;
    if (punch) motion.meleeReach = { punch, slash: punch, thrust: punch };
    const attack = {
      ...guard,
      spriteAction: {
        id: "counter",
        animation: "punch" as const,
        longitude: 1,
        latitude: 2,
      },
    };
    const start = 100;
    const impact = start + 230;
    actor.phase = 1.5 - impact / 1000;
    f.actors.sync({ battle: { ...opening, usersState: [player, attack] } });
    f.update(start);
    expect(actor.holdDetailUntil).toBe(impact);
    expect(target.holdDetailUntil).toBe(impact);
    f.actors.contact(guard.userId, "counter", impact + 32);
    f.update(impact + 32);
    expect(actor.visual?.motion?.render).toHaveBeenLastCalledWith(
      "combat",
      expect.closeTo(1.5, 6),
      true,
    );
    const gap = target.root.position
      .clone()
      .add(target.art.position)
      .distanceTo(actor.root.position);
    expect(gap / target.art.scale.x).toBeCloseTo(Math.hypot(separation, lateral), 4);
    const line = actor.root.position.clone().sub(target.root.position).normalize();
    const step = target.art.position;
    expect((line.z * step.x - line.x * step.z) / target.art.scale.x).toBeCloseTo(
      lateral,
      4,
    );
    expect(target.art.rotation.y).toBeCloseTo((turn * Math.PI) / 180, 5);
    f.actors.sync({ battle: opening }, true);
    f.actors.snap(true);
    f.update(0);
    expect(target.approach).toBeUndefined();
    expect(target.art.position.length()).toBe(0);
    expect(target.art.rotation.y).toBe(0);
  },
);

it.each([0, 0.5])(
  "keeps a pitched return clear of the floor at %s m lift",
  async (lift) => {
    const { f, player, guard, opening, target } = await armedCreatureFight(
      "https://ui0arpl8sm.ufs.sh/f/content-uA3WLXrH9hNbHAnNkLD6Q.webp",
      "Male",
      "paired-daggers",
    );
    const model = target.visual!.motion!.root;
    const foot = model.children[0];
    if (!(foot instanceof Mesh)) throw new Error("Missing creature mesh");
    foot.position.y += lift;
    const attack = {
      ...guard,
      spriteAction: {
        id: "counter",
        animation: "punch" as const,
        longitude: 1,
        latitude: 2,
      },
    };
    f.actors.sync({ battle: { ...opening, usersState: [player, attack] } });
    f.update(100);
    expect(target.timing?.slope?.plant).toBe(true);
    for (const time of [390, 530, 600, 640, 720]) {
      f.update(time);
      foot.updateWorldMatrix(true, false);
      const point = new Vector3();
      let floor = Infinity;
      for (let i = 0; i < foot.geometry.getAttribute("position").count; i++) {
        foot.getVertexPosition(i, point).applyMatrix4(foot.matrixWorld);
        floor = Math.min(floor, target.root.worldToLocal(point).y);
      }
      if (lift) expect(floor).toBeGreaterThan(0.35);
      else expect(floor).toBeCloseTo(0, 5);
    }
  },
);

it("lands the paired dagger below the rabbit's ears on the descent", async () => {
  const { actor, guard } = await armedCreatureFight(
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJaRTOkIYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk",
    "Male",
    "paired-daggers",
  );
  expect(actor.fitted?.bladeTargets?.get(guard.userId)).toMatchObject({
    downward: true,
    frame: 82,
    turn: -21,
    lateralMm: -315,
  });
});

it("turns the return past a horned guard or wide brim", async () => {
  const { player, guard, actor } = await armedCreatureFight(
    "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJ4WXu7AlYIif5CL8BKvMsOh2ZnmS7yHt0jTD3",
    "Female",
    "sickle",
  );
  const cut = actor.fitted?.bladeTargets?.get(guard.userId);
  const look = player.spriteAppearance;
  if (typeof cut !== "object" || !look) throw new Error("Missing creature cut");
  const counter = (profile: string) =>
    fittedCreatureCounter(guard, look.body, cut, {
      ...look,
      layers: [...look.layers, { slot: "HEAD", profile, color: "black" }],
    });
  expect(counter("headband")?.turn).toBe(-8);
  expect(counter("hood-horned")?.turn).toBe(5);
  expect(counter("helmet-horned")?.turn).toBe(8);
  expect(counter("wide-hat")?.turn).toBe(-18);
});

it.each(["recovery", "seek"] as const)(
  "faces the paired dagger guard past the mirror and resets on %s",
  async (finish) => {
    const { f, player, guard, opening, actor } = await armedCreatureFight(
      "https://ui0arpl8sm.ufs.sh/f/Hzww9EQvYURJaRTOkIYYfKMcJ2B5EmWt6VsNgqxpG8OSXAQk",
      "Male",
      "paired-daggers",
      true,
    );
    const attack = {
      ...guard,
      spriteAction: {
        id: "counter",
        animation: "punch" as const,
        longitude: 1,
        latitude: 2,
      },
    };
    f.actors.sync({ battle: { ...opening, usersState: [player, attack] } });
    f.update(100);
    const model = actor.visual!.motion!.root;
    const turn = (42 * Math.PI) / 180;
    expect(model.rotation.y).toBeCloseTo(actor.yaw, 5);
    f.update(100 + 460 / 6);
    expect(model.rotation.y).toBeCloseTo(actor.yaw + turn / 2, 5);
    f.actors.contact(guard.userId, "counter", 362);
    f.update(362);
    expect(model.rotation.y).toBeCloseTo(actor.yaw + turn, 5);
    if (finish === "seek") {
      f.actors.sync({ battle: opening }, true);
      f.actors.snap(true);
      f.update(0);
    } else {
      f.update(1100);
    }
    expect(model.rotation.y).toBeCloseTo(actor.yaw, 5);
    expect(actor.guardTurn).toBeUndefined();
  },
);

it("turns the counter with its measured step and releases the turn on seek", async () => {
  const { f, player, guard, opening, actor, target } = await armedCreatureFight(
    "https://ui0arpl8sm.ufs.sh/f/jq1lL9CqYjogDEUtUX3FC.webp",
  );
  target.visual!.motion!.meleeReach = { punch: 1.7, slash: 1.7, thrust: 1.7 };
  const attack = {
    ...guard,
    spriteAction: {
      id: "sweep",
      animation: "punch" as const,
      longitude: 1,
      latitude: 2,
    },
  };
  actor.phase = 1.17;
  f.actors.sync({ battle: { ...opening, usersState: [player, attack] } });
  f.update(100);
  f.actors.contact(guard.userId, "sweep", 362);
  f.update(362);
  const gap = target.root.position
    .clone()
    .add(target.art.position)
    .distanceTo(actor.root.position);
  expect(gap / target.art.scale.x).toBeCloseTo(Math.hypot(1.494, 0.21), 4);
  expect(target.art.rotation.y).toBeCloseTo((-8 * Math.PI) / 180, 5);
  const reach = target.art.position.length();
  const turn = target.art.rotation.y;
  f.actors.finishCue(guard.userId, "sweep");
  f.update(392);
  const fraction = target.art.position.length() / reach;
  expect(fraction).toBeGreaterThan(0);
  expect(fraction).toBeLessThan(1);
  expect(target.art.rotation.y / turn).toBeCloseTo(fraction, 4);
  f.actors.sync({ battle: opening }, true);
  f.actors.snap(true);
  f.update(0);
  expect(target.art.rotation.y).toBe(0);
  expect(target.art.position.length()).toBe(0);
});

it.each([
  ["sword", "player"],
  ["sword", "opponent"],
  ["spear", "player"],
  ["spear", "opponent"],
] as const)(
  "keeps the %s backstep on its own tile when the %s stands higher",
  async (blade, id) => {
    const spear = blade === "spear";
    const { f, player, guard, opening, actor, target } = await armedCreatureFight(
      spear
        ? "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-LIRaoHHoP0huRdr0vpsPm-main-bbad7f074162.webp"
        : "https://bbenpyo9uu.ufs.sh/f/0tzd8oDeiVIzpFzeu2CToatIj3q1EcUVmCM7KRrQ2d4ObS0H",
      "Male",
      blade,
    );
    const ready = {
      ...opening,
      usersState: [{ ...player, spriteAction: undefined }, guard],
    };
    const upper = id === "player" ? actor : target;
    upper.target.terraceRise = WORLD_WATER_DROP;
    upper.target.terrace = 1;
    f.actors.sync({ battle: ready }, true);
    f.actors.snap(true);
    f.update(0);
    const start = actor.root.position.clone();
    const direction = target.root.position.clone().sub(start);
    const rise = direction.y;
    direction.setY(0).normalize();
    expect(Math.abs(rise)).toBeCloseTo(WORLD_WATER_DROP);
    // Sample the rear of the scorpion’s guard cycle to exercise the full backstep.
    if (spear) target.phase = 1.75 - (0.1 + (79 / 120) * 0.72);
    const strike = {
      ...player,
      spriteAction: {
        id: "cut",
        animation: "slash" as const,
        longitude: 2,
        latitude: 2,
      },
    };
    f.actors.sync({ battle: { ...opening, usersState: [strike, guard] } });
    f.update(100);
    f.actors.contact(player.userId, "cut", 605);
    f.update(605);
    expect(actor.art.position.dot(direction)).toBeLessThan(0);
    expect(actor.art.position.y * rise).toBeLessThan(0);
    const up = new Vector3(0, 1, 0).applyQuaternion(actor.art.quaternion);
    // The projected edge at the strike frame should follow the target.
    const height = spear ? 0.408 : 0.42;
    const reach = spear ? 1.635 : 1.7;
    const tip =
      actor.art.position.y +
      actor.art.scale.x * (height * (up.y - 1) - reach * up.dot(direction));
    expect(Math.abs(tip - rise)).toBeLessThan(spear ? 0.001 : 0.03);
    expect(actor.root.position).toEqual(start);
    f.actors.sync({ battle: ready }, true);
    f.actors.snap(true);
    f.update(0);
    expect(actor.art.quaternion.w).toBeCloseTo(1);
    expect(actor.art.position.length()).toBe(0);
  },
);

it.each(["player", "opponent"] as const)(
  "plants the paired dagger backstep when the %s stands higher",
  async (id) => {
    const { f, player, guard, opening, actor, target } = await armedCreatureFight(
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-oqeo5ssoyR4XlfOEWENbp-main-53d044f23599.webp",
      "Male",
      "paired-daggers",
    );
    const upper = id === "player" ? actor : target;
    upper.target.terraceRise = WORLD_WATER_DROP;
    upper.target.terrace = 1;
    const ready = {
      ...opening,
      usersState: [{ ...player, spriteAction: undefined }, guard],
    };
    f.actors.sync({ battle: ready }, true);
    f.actors.snap(true);
    f.update(0);
    const start = actor.root.position.clone();
    const soleHeight = vi.fn(() => actor.art.position.y + 0.02);
    Object.assign(actor.visual!.motion!, { rig: { fitted: { soleHeight } } });
    const strike = {
      ...player,
      spriteAction: {
        id: "backstep",
        animation: "slash" as const,
        longitude: 2,
        latitude: 2,
      },
    };
    f.actors.sync({ battle: { ...opening, usersState: [strike, guard] } });
    f.update(100);
    f.actors.contact(player.userId, "backstep", 800);
    f.update(800);
    expect(soleHeight).toHaveBeenCalledWith(actor.root);
    expect(actor.art.position.y).toBeCloseTo(-0.02, 6);
    expect(actor.root.position).toEqual(start);
    f.actors.sync({ battle: ready }, true);
    f.actors.snap(true);
    f.update(0);
    expect(actor.art.position.length()).toBe(0);
  },
);

it.each(["player", "opponent"] as const)(
  "steps across a shoreline with the %s on water",
  async (id) => {
    const { f, player, guard, opening, actor, target } = await armedCreatureFight(
      "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-tra93opw09262024jut5ufa8f-main-5ef5c0a7c909.webp",
    );
    const edge = id === "player" ? actor : target;
    edge.target.spec = BUILTIN_TERRAINS_BY_KEY.get("ocean");
    f.actors.sync({ battle: opening }, true);
    f.actors.snap(true);
    f.update(0);
    const start = actor.root.position.clone();
    const drop = target.root.position.y - start.y;
    expect(Math.abs(drop)).toBeCloseTo(0.18);
    const strike = {
      ...player,
      spriteAction: {
        id: "cut",
        animation: "slash" as const,
        longitude: 2,
        latitude: 2,
      },
    };
    f.actors.sync({ battle: { ...opening, usersState: [strike, guard] } });
    f.update(100);
    expect(actor.timing?.defender?.id).toBe(guard.userId);
    f.actors.contact(player.userId, "cut", 800);
    f.update(800);
    expect(Math.hypot(actor.art.position.x, actor.art.position.z)).toBeGreaterThan(1);
    const contacts = f.actors.container.getObjectByName(
      "ground-contacts",
    ) as InstancedMesh;
    const foot = new Matrix4();
    contacts.getMatrixAt(0, foot);
    const at = new Vector3().setFromMatrixPosition(foot);
    expect(at.x).toBeCloseTo(start.x + actor.art.position.x);
    expect(at.z).toBeCloseTo(start.z + actor.art.position.z);
    // The upper body reaches across the step while the base is still on the starting hex.
    expect(at.distanceTo(start)).toBeLessThan(at.distanceTo(target.root.position));
    expect(at.y).toBeCloseTo(start.y + 0.016);
    expect(actor.art.position.y / drop).toBeGreaterThan(0.8);
    expect(actor.art.position.y / drop).toBeLessThanOrEqual(1);
    expect(actor.root.position).toEqual(start);
    f.actors.sync({ battle: opening }, true);
    f.actors.snap(true);
    f.update(0);
    expect(actor.art.position.length()).toBe(0);
    expect(actor.root.position).toEqual(start);
  },
);

it("outlines only the selected rig behind an attacking creature and clears it on a camera turn", async () => {
  const { f, player, guard, opening, actor, target } = await armedCreatureFight(
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-main-087f928c2f99.webp",
  );
  const body = new SkinnedMesh(f.geometry, f.material);
  body.name = "Body";
  body.bind(new Skeleton([new Bone()]));
  cleanups.push(() => body.skeleton.dispose());
  actor.visual!.motion!.root.add(body);
  target.visual!.motion!.meleeReach = { punch: 1, slash: 1, thrust: 1 };
  const strike = {
    ...player,
    spriteAction: { id: "cut", animation: "slash" as const, longitude: 2, latitude: 2 },
  };
  f.actors.sync({ battle: { ...opening, usersState: [strike, guard] } });
  const render = (now: number) =>
    f.actors.update(
      { now, delta: 0.016, reducedMotion: false },
      player.userId,
      undefined,
      f.camera,
      185,
    );
  const front = target.root.position.clone().sub(actor.root.position).setY(0);
  f.camera.position.copy(front);
  f.camera.lookAt(0, 0, 0);
  render(100);
  const rim = actor.occlusion?.container.children[0] as SkinnedMesh;
  expect(rim).toBeInstanceOf(SkinnedMesh);
  expect(rim.geometry).toBe(body.geometry);
  expect(rim.skeleton).toBe(body.skeleton);
  expect(target.occlusion).toBeUndefined();
  expect(f.material.stencilWrite).toBeTrue();
  render(116);
  expect(actor.occlusion?.container.children[0]).toBe(rim);
  f.camera.position.negate();
  f.camera.lookAt(0, 0, 0);
  render(132);
  expect(actor.occlusion).toBeUndefined();
  expect(rim.parent).toBeNull();
  expect(f.material.stencilWrite).toBeFalse();
  expect(body.renderOrder).toBe(0);
});

it("holds the predicted creature frame through a late blade contact and clears it on seek", async () => {
  const { f, player, guard, opening, actor, target } = await armedCreatureFight(
    "https://ui0arpl8sm.ufs.sh/f/ai-sprite-20261018-TVKloRX_SAakD6WBcQd1S-main-087f928c2f99.webp",
  );
  const strike = {
    ...player,
    spriteAction: { id: "cut", animation: "slash" as const, longitude: 2, latitude: 2 },
  };
  const seconds = 68 / 120;
  const start = 100;
  const at = start + seconds * 720;
  // Halfway between the first two samples in a one-second guard cycle.
  target.phase = 1.125 - at / 1000;
  f.actors.sync({ battle: { ...opening, usersState: [strike, guard] } });
  f.update(start);
  expect(actor.timing?.impact).toBeCloseTo(seconds, 6);
  expect(actor.holdDetailUntil).toBeCloseTo(at);
  expect(target.holdDetailUntil).toBeCloseTo(at);
  f.actors.contact("player", "cut", at + 25);
  f.update(at + 25);
  expect(actor.visual?.motion?.render).toHaveBeenLastCalledWith(
    "slash",
    expect.closeTo(seconds, 6),
    false,
  );
  expect(target.visual?.motion?.render).toHaveBeenLastCalledWith(
    "combat",
    expect.closeTo(1.125, 6),
    true,
  );
  const gap = actor.root.position
    .clone()
    .add(actor.art.position)
    .distanceTo(target.root.position);
  expect(gap).toBeCloseTo(1.586 * actor.art.scale.x, 4);
  f.actors.sync({ battle: opening }, true);
  f.actors.snap(true);
  f.update(0);
  expect(actor.timing).toBeUndefined();
  expect(actor.approach).toBeUndefined();
  expect(target.contactPose).toBeUndefined();
});
