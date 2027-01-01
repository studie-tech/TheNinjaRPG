import { afterEach, expect, it, vi } from "bun:test";
import {
  BufferAttribute,
  CanvasTexture,
  InstancedBufferGeometry,
  InstancedMesh,
  Mesh,
  type Object3D,
  OrthographicCamera,
  Ray,
  ShaderMaterial,
  Vector3,
} from "three";
import { ID_SFX_MOVE } from "@/drizzle/constants";
import type { GameAsset } from "@/drizzle/schema";
import { insertAction } from "@/libs/combat/actions";
import { maskBattle } from "@/libs/combat/masking";
import { applyEffects, expireGroundEffects } from "@/libs/combat/process";
import { projectileTravelMs } from "@/libs/combat/projectiles";
import { applyEnemySkillEffectsToTargets } from "@/libs/combat/skillEffects";
import type { GroundEffect, UserEffect } from "@/libs/combat/types";
import { createHexGrid } from "@/libs/hexgrid";
import { planCombatEffects } from "@/libs/rendering/combatEffectPlan";
import { createWorldCombatEffects } from "@/libs/rendering/world3d/combatEffects";
import * as atlases from "@/libs/rendering/world3d/effectAtlas";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { CloneTag, VisualTag } from "@/validators/combat";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
} from "../../setup/combat";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

const fixture = () => {
  const controller = new AbortController(),
    grid = createHexGrid(4, 12, 10, { x: 0, y: 0 }),
    texture = new CanvasTexture(document.createElement("canvas")),
    release = vi.fn(),
    layout = atlases.worldEffectAtlasLayout(4, 16, 4),
    atlas: atlases.WorldEffectAtlas = {
      ...layout,
      pages: layout.pages.map((page) => ({ ...page, texture })),
      bounds: { x: 0, y: 0, width: 1, height: 1 },
    },
    load = vi.spyOn(atlases, "acquireWorldEffectAtlas").mockImplementation(() => ({
      resource: Promise.resolve(atlas),
      release,
    })),
    play = vi.fn(),
    onError = vi.fn(),
    position = vi.fn<(_: string) => Vector3 | undefined>(() => undefined),
    projectileOrigin = vi.fn<(_: string) => Vector3 | undefined>(() => undefined),
    effects = createWorldCombatEffects({
      grid,
      signal: controller.signal,
      invalidate: () => {},
      onError,
      play,
      position,
      projectileOrigin,
    }),
    camera = new OrthographicCamera(-100, 100, 100, -100, 0.1, 200);
  camera.position.set(0, 40, 50);
  camera.lookAt(0, 0, 0);
  camera.updateWorldMatrix(true, false);
  const effect = {
    id: "field",
    type: "visual",
    creatorId: "caster",
    actionId: "cast",
    createdRound: 1,
    longitude: 3,
    latitude: 1,
    power: 100,
    staticAnimation: "animation",
    appearSfx: "appear",
    disappearSfx: "disappear",
  } as GroundEffect;
  const snapshot = {
    battle: makeCompleteBattle({
      width: 12,
      height: 10,
      groundEffects: [effect],
      usersState: [makeBattleUser("caster", { longitude: 0, latitude: 0 })],
    }),
    assets: [
      {
        id: "animation",
        image: "https://uploadthing.b-cdn.net/f/test",
        frames: 4,
        speed: 10,
      },
      { id: "appear", url: "appear.wav" },
      { id: "disappear", url: "disappear.wav" },
    ] as unknown as GameAsset[],
    sound: true,
    volume: 0.4,
  };
  const animate = (
    now: number,
    moving = false,
    reducedMotion = false,
    hoveredId: string | null = null,
  ) =>
    effects.animate({
      now,
      moving,
      reducedMotion,
      camera,
      pixelsPerMetre: 20,
      hoveredId,
    });
  const nodes = () => {
    const result: Object3D[] = [];
    effects.container.traverse((node) => {
      if (node.userData.effectId) result.push(node);
    });
    return result;
  };
  cleanups.push(() => {
    controller.abort();
    texture.dispose();
  });
  return {
    controller,
    grid,
    texture,
    release,
    atlas,
    load,
    play,
    onError,
    effects,
    camera,
    effect,
    shot: (id: string, longitude: number, latitude = 0): GroundEffect => ({
      ...effect,
      id,
      longitude,
      latitude,
      projectileOnly: true,
      projectileAnimation: "animation",
    }),
    snapshot,
    animate,
    nodes,
    position,
    projectileOrigin,
  };
};

it("ignores a recorded movement cue without silencing other cast sounds", async () => {
  const f = fixture();
  f.snapshot.assets.push({ id: ID_SFX_MOVE, url: "move.wav" } as GameAsset);
  f.snapshot.battle.groundEffects.push({
    ...f.effect,
    id: "old-move",
    appearSfx: ID_SFX_MOVE,
    appearSfxPrimary: true,
    disappearSfx: ID_SFX_MOVE,
  });
  await f.effects.sync(f.snapshot);
  f.animate(0, true);
  f.animate(50);
  f.animate(100);
  expect(f.play).toHaveBeenCalledTimes(1);
  expect(f.play).toHaveBeenCalledWith("appear.wav", 0.4);
});

it("keeps retained effect identities and queues cast audio until 50ms after movement stops", async () => {
  const f = fixture();
  await f.effects.sync(f.snapshot);
  f.animate(0, true);
  expect(f.play).not.toHaveBeenCalled();
  f.animate(20, false);
  expect(f.effects.isPlaying()).toBe(true);
  f.animate(69);
  expect(f.play).not.toHaveBeenCalled();
  f.animate(70);
  expect(f.play).toHaveBeenCalledTimes(1);
  expect(f.play).toHaveBeenCalledWith("appear.wav", 0.4);
  const first = f.nodes()[0];
  await f.effects.sync(f.snapshot);
  f.animate(80);
  expect(f.nodes()[0]).toBe(first);
  expect(f.play).toHaveBeenCalledTimes(1);
  f.effect.power = 0;
  await f.effects.sync(f.snapshot);
  f.animate(90);
  expect(first!.parent!.visible).toBe(false);
  expect(f.play).toHaveBeenLastCalledWith("disappear.wav", 0.4);
  await f.effects.sync(f.snapshot);
  f.animate(100);
  expect(f.play).toHaveBeenCalledTimes(2);
  f.snapshot.battle.groundEffects = [];
  await f.effects.sync(f.snapshot);
  expect(f.nodes()).toHaveLength(0);
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("drops a queued cast when seeking after movement and plays the next cast", async () => {
  const f = fixture();
  await f.effects.sync(f.snapshot);
  f.animate(0, true);
  f.animate(10);
  expect(f.effects.isPlaying()).toBe(true);
  await f.effects.sync(f.snapshot, true);
  f.animate(15);
  expect(f.effects.isPlaying()).toBe(false);
  f.animate(70);
  expect(f.play).not.toHaveBeenCalled();
  f.effect.power = 0;
  await f.effects.sync(f.snapshot);
  f.animate(80);
  expect(f.play.mock.calls).toEqual([["disappear.wav", 0.4]]);
});

it("suppresses initial arrival clips and cast sounds while retaining static loops", async () => {
  const f = fixture();
  f.effect.appearAnimation = "animation";
  await f.effects.sync(f.snapshot, true);
  f.animate(0);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.nodes()).toHaveLength(1);
  expect(f.effects.isPlaying()).toBe(false);
  expect(f.effects.clipFrameRate()).toBe(100);
  expect(f.play).not.toHaveBeenCalled();
});

it("waits for projectile artwork, then samples physical endpoints and releases the flight on impact identity changes", async () => {
  const f = fixture(),
    waiting = deferred<atlases.WorldEffectAtlas>();
  f.effect.projectileOnly = true;
  f.effect.projectileAnimation = "animation";
  f.load.mockReturnValue({ resource: waiting.promise, release: f.release });
  const loading = f.effects.sync(f.snapshot);
  expect(f.effects.projectilesArrived(10000)).toBe(false);
  waiting.resolve(f.atlas);
  await loading;
  expect(f.effects.projectilesArrived(10000)).toBe(false);
  f.animate(100);
  const node = f.nodes()[0]!,
    from = node.getWorldPosition(new Vector3());
  const duration = projectileTravelMs(f.snapshot.battle.usersState[0]!, f.effect);
  f.animate(100 + duration / 2);
  const middle = node.getWorldPosition(new Vector3());
  expect(f.effects.isPlaying()).toBe(true);
  expect(middle.distanceTo(from)).toBeGreaterThan(0);
  expect(f.effects.projectilesArrived(100 + duration - 1)).toBe(false);
  f.animate(100 + duration);
  const end = node.getWorldPosition(new Vector3());
  expect(middle.distanceTo(from)).toBeCloseTo(middle.distanceTo(end));
  expect(f.effects.projectilesArrived(100 + duration)).toBe(true);
  expect(node.visible).toBe(false);
  expect(f.play).not.toHaveBeenCalled();
  f.effect.projectileOnly = false;
  await f.effects.sync(f.snapshot);
  expect(f.release).toHaveBeenCalledTimes(1);
  f.animate(100 + duration + 1);
  expect(f.play).toHaveBeenCalledTimes(1);
  expect(f.play).toHaveBeenCalledWith("appear.wav", 0.4);
});

it("shares the longest flight only among projectiles from the same cast", async () => {
  const f = fixture();
  const near = f.shot("near", 1);
  const far = f.shot("far", 5);
  f.snapshot.battle.groundEffects = [
    near,
    far,
    {
      ...near,
      id: "other",
      soundOrigin: { actionId: "another", createdRound: 1, phase: "appear" },
    },
    { ...near, id: "second-caster", creatorId: "second" },
  ];
  f.snapshot.battle.usersState.push(
    makeBattleUser("second", { longitude: 0, latitude: 0 }),
  );
  await f.effects.sync(f.snapshot);
  f.animate(995);
  const [first, second, other, anotherCaster] = f.nodes();
  f.animate(1205);
  expect(other!.visible).toBe(false);
  expect(anotherCaster!.visible).toBe(false);
  expect(first!.visible).toBe(true);
  expect(second!.visible).toBe(true);
  expect(f.effects.projectilesArrived(1644)).toBe(false);
  expect(f.effects.projectilesArrived(1645)).toBe(true);
});

it("lands a cast on both targets together after unequal artwork delays", async () => {
  const f = fixture();
  const waiting = deferred<atlases.WorldEffectAtlas>();
  const caster = f.snapshot.battle.usersState[0]!;
  caster.longitude = 8;
  caster.latitude = 3;
  const near = f.shot("near", 7, 3);
  const far = f.shot("far", 3, 3);
  f.snapshot.battle.groundEffects = [near, far];
  f.load.mockReturnValueOnce({ resource: waiting.promise, release: f.release });
  const loading = f.effects.sync(f.snapshot);
  const hand = new Vector3(1, 3, 5);
  f.projectileOrigin.mockReturnValue(hand);
  f.animate(995);
  hand.set(2, 4, 6);
  await f.effects.sync(f.snapshot);
  f.animate(1045);
  expect(f.effects.projectilesArrived(1045)).toBe(false);
  expect(f.effects.isPlaying()).toBe(false);
  waiting.resolve(f.atlas);
  await loading;
  f.animate(1100);
  const shots = f.nodes();
  expect(shots).toHaveLength(2);
  for (const shot of shots)
    expect(
      shot.getWorldPosition(new Vector3()).distanceTo(new Vector3(1, 3, 5)),
    ).toBeCloseTo(0);
  expect(f.projectileOrigin).toHaveBeenCalledTimes(1);
  const duration = projectileTravelMs(caster, far);
  f.animate(1100 + projectileTravelMs(caster, near));
  expect(shots.every((node) => node.visible)).toBe(true);
  f.snapshot.battle.groundEffects = [far, near];
  await f.effects.sync(f.snapshot);
  f.animate(1100 + duration / 2);
  const middle = shots.map((node) => node.getWorldPosition(new Vector3()));
  f.animate(1100 + duration - 1);
  expect(shots.every((node) => node.visible)).toBe(true);
  expect(f.effects.projectilesArrived(1100 + duration - 1)).toBe(false);
  f.animate(1100 + duration);
  expect(f.effects.projectilesArrived(1100 + duration)).toBe(true);
  expect(shots.every((node) => !node.visible)).toBe(true);
  for (const [i, shot] of shots.entries()) {
    const end = shot.getWorldPosition(new Vector3());
    expect(middle[i]!.distanceTo(end)).toBeCloseTo(
      middle[i]!.distanceTo(new Vector3(1, 3, 5)),
    );
  }
  expect(f.projectileOrigin).toHaveBeenCalledTimes(1);
});

it("keeps the original impact deadline when another tile joins a running cast", async () => {
  const f = fixture();
  f.snapshot.battle.groundEffects = [f.shot("far", 5)];
  await f.effects.sync(f.snapshot);
  f.animate(0);
  const waiting = deferred<atlases.WorldEffectAtlas>();
  f.load.mockReturnValueOnce({ resource: waiting.promise, release: f.release });
  f.snapshot.battle.groundEffects.unshift(f.shot("near", 1));
  const pending = f.effects.sync(f.snapshot);
  f.animate(250);
  expect(f.effects.projectilesArrived(649)).toBe(false);
  expect(f.effects.projectilesArrived(650)).toBe(true);
  waiting.resolve(f.atlas);
  await pending;
  f.animate(650);
  expect(f.nodes().every((shot) => !shot.visible)).toBe(true);
  expect(f.projectileOrigin).toHaveBeenCalledTimes(1);
});

it("drops a pending volley on seek and gives the next cast its own launch", async () => {
  const f = fixture();
  const waiting = deferred<atlases.WorldEffectAtlas>();
  const near = f.shot("near", 1);
  const far = f.shot("far", 5);
  f.snapshot.battle.groundEffects = [near, far];
  f.load.mockReturnValueOnce({ resource: waiting.promise, release: f.release });
  const pending = f.effects.sync(f.snapshot);
  f.animate(10);
  f.snapshot.battle.groundEffects = [];
  await f.effects.sync(f.snapshot, true);
  f.snapshot.battle.groundEffects = [
    near,
    { ...far, projectileAnimation: "unavailable" },
  ];
  await f.effects.sync(f.snapshot);
  f.animate(1000);
  waiting.resolve(f.atlas);
  await pending;
  expect(f.release).toHaveBeenCalledTimes(2);
  expect(f.nodes()).toHaveLength(1);
  expect(f.effects.projectilesArrived(1209)).toBe(false);
  expect(f.effects.projectilesArrived(1210)).toBe(true);
  f.snapshot.battle.groundEffects = [
    { ...near, id: "repeat" },
    { ...far, id: "repeat-far" },
  ];
  await f.effects.sync(f.snapshot);
  f.animate(1300);
  expect(f.projectileOrigin).toHaveBeenCalledTimes(3);
  expect(f.effects.projectilesArrived(1949)).toBe(false);
  expect(f.effects.projectilesArrived(1950)).toBe(true);
  expect(f.onError).not.toHaveBeenCalled();
});

it("settles a failed projectile and reports it without stalling playback or adding late objects after cancellation", async () => {
  const f = fixture();
  f.effect.projectileOnly = true;
  f.effect.projectileAnimation = "animation";
  f.load.mockReturnValue({
    resource: Promise.reject(new Error("Offline")),
    release: f.release,
  });
  await f.effects.sync(f.snapshot);
  expect(f.effects.projectilesArrived(0)).toBe(true);
  expect(f.effects.missingAssets).toBe(1);
  expect(f.onError).toHaveBeenCalledTimes(1);
  expect(f.nodes()).toHaveLength(0);
  const waiting = deferred<atlases.WorldEffectAtlas>();
  f.load.mockReturnValue({ resource: waiting.promise, release: f.release });
  f.effect.id = "another-flight";
  const loading = f.effects.sync(f.snapshot);
  f.controller.abort();
  waiting.resolve(f.atlas);
  await loading;
  expect(f.nodes()).toHaveLength(0);
  expect(f.release).toHaveBeenCalledTimes(2);
  expect(f.onError).toHaveBeenCalledTimes(1);
});

it.each(["hidden", "leftBattle"] as const)(
  "removes attached artwork and pending cast sounds when the fighter becomes %s",
  async (flag) => {
    const f = fixture();
    f.snapshot.battle.groundEffects = [];
    f.snapshot.battle.usersEffects = [
      { ...f.effect, targetId: "caster" } as UserEffect,
    ];
    await f.effects.sync(f.snapshot);
    expect(f.nodes()).toHaveLength(1);
    f.snapshot.battle.usersState[0]![flag] = true;
    await f.effects.sync(f.snapshot);
    f.animate(20);
    expect(f.nodes()).toHaveLength(0);
    expect(f.play).not.toHaveBeenCalled();
    f.snapshot.battle.usersState[0]![flag] = false;
    await f.effects.sync(f.snapshot, true);
    f.animate(40);
    expect(f.nodes()).toHaveLength(1);
    expect(f.play).not.toHaveBeenCalled();
  },
);

it("follows a moving fighter and restores the authored loop after a reduced-motion corner badge", async () => {
  const f = fixture(),
    at = new Vector3(10, 4, -8);
  f.snapshot.battle.groundEffects = [];
  f.snapshot.battle.usersEffects = [{ ...f.effect, targetId: "caster" } as UserEffect];
  f.position.mockReturnValue(at);
  await f.effects.sync(f.snapshot);
  f.animate(0);
  const node = f.nodes()[0]!,
    scale = node.scale.clone(),
    local = node.position.clone();
  expect(node.parent!.position.toArray()).toEqual(at.toArray());
  f.animate(20, false, true);
  expect(node.scale.x).toBeLessThan(scale.x);
  expect(f.effects.clipFrameRate()).toBe(0);
  at.x += 3;
  f.animate(30);
  expect(node.parent!.position.x).toBe(13);
  expect(node.scale.toArray()).toEqual(scale.toArray());
  expect(node.position.toArray()).toEqual(local.toArray());
});

it("shares a primary cast sound across tiles but gives exposed cliff edges their own feather", async () => {
  const f = fixture(),
    a = f.grid.getHex({ col: 3, row: 1 })!,
    b = f.grid.getHex({ col: 4, row: 1 })!;
  f.effect.staticAssetPath = "animation";
  f.effect.groundStyle = "DECAL";
  f.effect.appearSfxPrimary = true;
  const other = { ...f.effect, id: "second", longitude: b.col, latitude: b.row };
  f.snapshot.battle.groundEffects.push(other);
  const flat = planCombatEffects(f.snapshot, f.grid, worldGroundHeight);
  expect(flat.boundaries.get(f.effect.id)!.filter(Boolean)).toHaveLength(5);
  b.terrace = (a.terrace ?? 0) + 2;
  const cliff = planCombatEffects(f.snapshot, f.grid, worldGroundHeight);
  expect(cliff.boundaries.get(f.effect.id)!.every(Boolean)).toBe(true);
  expect(cliff.boundaries.get(other.id)!.every(Boolean)).toBe(true);
  // Keep this test about lifecycle and audio; static decal pixels have separate browser coverage.
  f.effect.staticAssetPath = other.staticAssetPath = "";
  await f.effects.sync(f.snapshot);
  f.animate(0);
  expect(f.play).toHaveBeenCalledTimes(1);
  expect(f.play).toHaveBeenCalledWith("appear.wav", 0.4);
});

it("plays each private skill once across both targets for a spectator", async () => {
  const f = fixture();
  const battle = makeCompleteBattle({
    ...f.snapshot.battle,
    createdAt: new Date(0),
    groundEffects: [],
    usersState: [
      makeBattleUser("caster", {
        direction: "left",
        enemySkillIds: ["skill-a", "skill-b"],
      }),
      makeBattleUser("first", { longitude: 2 }),
      makeBattleUser("second", { longitude: 3 }),
    ],
  });
  const cue = (appearSfx: string) =>
    VisualTag.parse({ appearSfx, appearSfxPrimary: true });
  battle.extraState.enemySkills = {
    "skill-a": [cue("appear")],
    "skill-b": [cue("disappear")],
  };
  applyEnemySkillEffectsToTargets({
    ...battle,
    creators: battle.usersState,
    targets: battle.usersState,
    enemySkills: battle.extraState.enemySkills,
  });
  const masked = maskBattle(applyEffects(battle, "caster").newBattle, "spectator");
  expect(masked.groundEffects).toHaveLength(4);
  expect(JSON.stringify(masked)).not.toMatch(/skill-[ab]/);
  await f.effects.sync({ ...f.snapshot, battle: masked });
  f.animate(0);
  expect(f.play.mock.calls).toEqual([
    ["appear.wav", 0.4],
    ["disappear.wav", 0.4],
  ]);
});

it("plays one arrival and one expiry for a private cast that creates two clones", async () => {
  const f = fixture();
  const battle = makeCompleteBattle({
    ...f.snapshot.battle,
    createdAt: new Date(0),
    groundEffects: [],
  });
  const action = makeCombatAction({
    target: "EMPTY_GROUND",
    range: 3,
    level: 1,
    effects: [0, 1].map(() =>
      CloneTag.parse({
        rounds: 3,
        power: 50,
        appearSfx: "appear",
        appearSfxPrimary: true,
        disappearSfx: "disappear",
        disappearSfxPrimary: true,
      }),
    ),
  });
  expect(
    insertAction({
      battle,
      grid: f.grid,
      action,
      actorId: "caster",
      longitude: 2,
      latitude: 0,
    }),
  ).toBeTrue();
  for (const effect of battle.groundEffects) effect.fromType = "armor";
  const { newBattle } = applyEffects(battle, "caster", action);
  const clones = newBattle.groundEffects.filter((effect) => effect.type === "clone");
  expect(new Set(clones.map((effect) => effect.creatorId)).size).toBe(2);
  await f.effects.sync({ ...f.snapshot, battle: maskBattle(newBattle, "spectator") });
  f.animate(0);
  expect(f.play.mock.calls).toEqual([["appear.wav", 0.4]]);
  for (const clone of clones) clone.rounds = 0;
  expireGroundEffects(newBattle, []);
  const masked = maskBattle(newBattle, "spectator");
  const exits = masked.groundEffects.filter(
    (e) => e.soundOrigin?.phase === "disappear",
  );
  expect(exits).toHaveLength(2);
  expect(exits[0]?.soundOrigin?.actionId).not.toBe(action.id);
  await f.effects.sync({ ...f.snapshot, battle: masked });
  f.animate(1000);
  expect(f.play.mock.calls).toEqual([
    ["appear.wav", 0.4],
    ["disappear.wav", 0.4],
  ]);
});

it("keeps barrier health rows hover-only even after damage", async () => {
  const f = fixture();
  Object.assign(f.effect, {
    type: "barrier",
    curHealth: 100,
    maxHealth: 100,
    staticAssetPath: "animation",
    staticAnimation: "",
  });
  await f.effects.sync(f.snapshot);
  f.animate(0);
  const batch = f.effects.container.children[1]!.children.find(
    (node) => node instanceof InstancedMesh,
  ) as InstancedMesh;
  expect(batch.count).toBe(0);
  f.animate(1, false, false, f.effect.id);
  expect(batch.count).toBeGreaterThan(0);
  Object.assign(f.effect, { curHealth: 20 });
  f.animate(2);
  expect(batch.count).toBe(0);
});

it("suppresses a retained arrival when initial synchronization overtakes its pending artwork", async () => {
  const f = fixture(),
    waiting = deferred<atlases.WorldEffectAtlas>();
  f.effect.appearAnimation = "animation";
  f.effect.staticAnimation = "";
  f.load.mockReturnValue({ resource: waiting.promise, release: f.release });
  const loading = f.effects.sync(f.snapshot);
  await f.effects.sync(f.snapshot, true);
  waiting.resolve(f.atlas);
  await loading;
  f.animate(0);
  expect(f.nodes()).toHaveLength(0);
  expect(f.play).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("runs mapped shots from the release anchor to the shared impact clock without atlas loads", async () => {
  const f = fixture();
  const shot = f.shot("steel", 3);
  const from = new Vector3(1, 2, 3);
  f.projectileOrigin.mockReturnValue(from);
  f.snapshot.battle.groundEffects = [shot];
  const asset = f.snapshot.assets[0];
  if (!asset) throw Error("Missing test asset");
  asset.name = "Four-point steel shuriken";
  await f.effects.sync(f.snapshot);
  f.animate(100);
  const mesh = f.effects.container.getObjectByName("combat-arts");
  expect(mesh?.visible).toBe(true);
  expect(f.effects.projectilesArrived(529)).toBe(false);
  f.animate(530);
  expect(f.effects.projectilesArrived(530)).toBe(true);
  expect(mesh?.visible).toBe(false);
  f.snapshot.battle.groundEffects = [
    {
      ...shot,
      projectileOnly: false,
      staticAnimation: "",
      appearAnimation: "animation",
    },
  ];
  asset.name = "slash_large_white";
  await f.effects.sync(f.snapshot);
  f.animate(531);
  f.animate(650);
  expect(mesh?.visible).toBe(true);
  f.animate(2300);
  expect(mesh?.visible).toBe(false);
  expect(f.load).not.toHaveBeenCalled();
});

it("splits standing ward loops across pages when healing effects fill the remaining space", async () => {
  const f = fixture();
  f.snapshot.assets[0]!.name = "Heal";
  f.snapshot.assets.push({ ...f.snapshot.assets[0]!, id: "ward", name: "Shield" });
  f.snapshot.battle.groundEffects = Array.from({ length: 23 }, (_, i) => ({
    ...f.effect,
    id: String(i),
    longitude: i % 12,
    latitude: Math.floor(i / 12),
    staticAnimation: i < 3 ? "animation" : "ward",
  }));
  await f.effects.sync(f.snapshot, true);
  f.animate(0);
  const pages = f.effects.container.getObjectsByProperty("name", "combat-arts");
  expect(pages.filter((page) => page.visible)).toHaveLength(2);
});

it("retains a pickable procedural ward on seek and suppresses arrival bursts and audio", async () => {
  const f = fixture();
  Object.assign(f.snapshot.assets[0] ?? {}, { name: "bubble_large_blue_loop" });
  f.effect.appearAnimation = "hit";
  await f.effects.sync(f.snapshot, true);
  f.animate(0, false, true);
  expect(f.effects.container.getObjectByName("combat-arts")?.visible).toBe(true);
  expect(f.effects.isPlaying()).toBe(false);
  expect(f.effects.clipFrameRate()).toBe(0);
  expect(f.play).not.toHaveBeenCalled();
  expect(f.load).not.toHaveBeenCalled();
  const tile = f.grid.getHex({ col: 3, row: 1 });
  if (!tile) throw Error("Missing test tile");
  const point = worldGroundPoint(tile, tile.width);
  const ray = new Ray(new Vector3(point.x, 20, point.z), new Vector3(0, -1, 0));
  expect(f.effects.hit(ray)?.id).toBe("field");
  f.animate(100);
  expect(f.effects.clipFrameRate()).toBeGreaterThan(0);
  f.effect.power = 0;
  await f.effects.sync(f.snapshot);
  f.animate(200);
  expect(f.effects.hit(ray)).toBeNull();
  expect(f.effects.container.getObjectByName("combat-arts")?.visible).toBe(false);
});

it("joins unstyled fields in one batch and restores the perimeter after depletion", async () => {
  const f = fixture();
  f.snapshot.assets[0]!.name = "Cinder Field";
  Object.assign(f.effect, {
    staticAssetPath: "animation",
    staticAnimation: "",
    groundOpacity: 0.5,
  });
  f.snapshot.battle.groundEffects.push({ ...f.effect, id: "next", longitude: 4 });
  await f.effects.sync(f.snapshot);
  const fields = f.effects.container.getObjectByName("combat-fields");
  if (
    !(fields instanceof Mesh) ||
    !(fields.geometry instanceof InstancedBufferGeometry) ||
    !(fields.material instanceof ShaderMaterial)
  )
    throw Error("Missing field batch");
  expect(fields.geometry.instanceCount).toBe(2);
  const mask = fields.geometry.getAttribute("mask");
  expect(mask.getX(0)).toBeLessThan(63);
  expect(mask.getY(0)).toBe(0.5);
  if (!(mask instanceof BufferAttribute)) throw Error("Missing edge mask");
  const version = mask.version;
  f.animate(400);
  expect(fields.material.uniforms.clock!.value).toBeCloseTo(0.4);
  f.animate(500, false, true);
  expect(fields.material.uniforms.clock!.value).toBe(0);
  expect(mask.version).toBe(version);
  f.effect.power = 0;
  await f.effects.sync(f.snapshot);
  expect(fields.geometry.instanceCount).toBe(1);
  expect(mask.getX(0)).toBe(63);
  expect(f.load).not.toHaveBeenCalled();
});

it.each([
  ["Rock_1_1", "staticAssetPath"],
  ["Skyglass FX - Gunwale barrier (held)", "staticAnimation"],
  ["Black thorn barricade — upright", "staticAssetPath"],
])("picks %s on its own hex only while intact", async (name, slot) => {
  const f = fixture();
  f.snapshot.assets[0]!.name = name;
  Object.assign(f.effect, {
    type: "barrier",
    curHealth: 100,
    maxHealth: 100,
    staticAnimation: "",
    [slot]: "animation",
  });
  const tile = f.grid.getHex({ col: 3, row: 1 })!;
  const at = worldGroundPoint(tile, tile.width);
  const ray = new Ray(new Vector3(at.x, 20, at.z), new Vector3(0, -1, 0));
  await f.effects.sync(f.snapshot);
  f.animate(0);
  f.effects.container.updateMatrixWorld(true);
  const hit = f.effects.barrierHit(ray);
  expect(hit?.id).toBe(f.effect.id);
  expect(hit?.tile).toBe(tile);
  expect(hit?.distance).toBeLessThan(20 - worldGroundHeight(tile));
  f.effect.power = 0;
  await f.effects.sync(f.snapshot);
  expect(f.effects.barrierHit(ray)).toBeUndefined();
  expect(f.load).not.toHaveBeenCalled();
});
