import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  Bone,
  BufferGeometry,
  CylinderGeometry,
  type DataTexture,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  TorusGeometry,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { CS_STAGES } from "@/libs/chakraStorm/content";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { chakraStormEnemyLooks } from "@/libs/rendering/world3d/chakraStormActors";
import * as clips from "@/libs/rendering/world3d/characterAnimation";
import * as appearances from "@/libs/rendering/world3d/characterAppearance";
import * as crowds from "@/libs/rendering/world3d/characterCrowd";
import { composeCharacterGroundMotion } from "@/libs/rendering/world3d/characterGroundContact";
import { createCharacterMotionCrowds } from "@/libs/rendering/world3d/characterMotionCrowds";
import * as archery from "@/libs/rendering/world3d/fittedArchery";
import * as fitted from "@/libs/rendering/world3d/fittedCombatLoader";
import { towerDefenseEnemyLooks } from "@/libs/rendering/world3d/towerDefenseActors";
import { deferred } from "../../setup/deferred";
import { nativeCharacterAnimations } from "../../setup/nativeCharacterModel";
import { poseMatrix } from "./characterPoseFixture";

afterEach(() => vi.restoreAllMocks());

it("prepares a projected dormant crowd without submitting phantom instances", async () => {
  const anchor = new Bone(),
    geometry = new SphereGeometry(1, 18, 12),
    material = new MeshStandardMaterial(),
    root = new Group().add(anchor),
    skeleton = new Skeleton([anchor]);
  anchor.add(new Mesh(geometry, material));
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockImplementation((_, name) => ({
    resource: Promise.resolve(new AnimationClip(name, 1, [])),
    release: vi.fn(),
  }));
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockResolvedValue({
    root,
    skeleton,
    dispose: vi.fn(),
    matchesAnimationLayout: () => true,
    matchesDetail: () => true,
    animationSources: nativeCharacterAnimations(),
  } as never);
  const ready = deferred<void>();
  const pool = await createCharacterMotionCrowds(
    [{ appearance: resolveSpriteAppearance({}), animations: ["walk"] }],
    3,
    new AbortController().signal,
    undefined,
    { detail: "distant", invalidate: ready.resolve },
  );
  try {
    const mesh = pool.container.children[0]?.children[0];
    if (!(mesh instanceof InstancedMesh)) throw new Error("Missing crowd mesh");
    const full = mesh.geometry,
      version = mesh.instanceMatrix.version;
    pool.begin();
    pool.commit(new Float32Array([28]));
    await ready.promise;
    const reduced = mesh.geometry;
    expect(mesh.count).toBe(0);
    expect(mesh.visible).toBeFalse();
    expect(mesh.instanceMatrix.version).toBe(version);
    expect(reduced.index!.count).toBeLessThan(full.index!.count);
    pool.begin();
    pool.add(0, new Matrix4(), "walk", 0.5);
    pool.commit(new Float32Array([28]));
    expect(mesh.count).toBe(1);
    expect(mesh.geometry === reduced).toBeTrue();
    pool.begin();
    pool.add(0, new Matrix4(), "walk", 0.7);
    pool.commit(new Float32Array([72]));
    expect(mesh.geometry === full).toBeTrue();
  } finally {
    pool.dispose();
    skeleton.dispose();
    geometry.dispose();
    material.dispose();
  }
});

it("limits the fitted draw to the archer's complete bow and braid outfit", () => {
  const { appearance } = towerDefenseEnemyLooks()[3]!;
  const shots = new Set(["walk", "combat", "shoot", "die"] as const);
  expect(fitted.raiderWeapon(appearance, shots)).toBe("Bow");
  expect(fitted.raiderWeapon({ ...appearance, body: "male" }, shots)).toBeUndefined();
  expect(
    fitted.raiderWeapon(
      { ...appearance, layers: appearance.layers.slice(0, -1) },
      shots,
    ),
  ).toBeUndefined();
  expect(
    fitted.raiderWeapon(
      {
        ...appearance,
        layers: appearance.layers.map((p) =>
          p.slot === "HAND" ? { ...p, mirror: true } : p,
        ),
      },
      shots,
    ),
  ).toBeUndefined();
  expect(
    fitted.raiderWeapon(appearance, new Set(["walk", "combat", "shoot"])),
  ).toBeUndefined();
});

it("samples the draw and release from the same bow when changing detail fails", async () => {
  const { appearance } = towerDefenseEnemyLooks()[3]!;
  const hand = new Bone(),
    skeleton = new Skeleton([hand]),
    root = new Group().add(hand);
  const geometry = new SphereGeometry(0.1, 8, 6),
    material = new MeshStandardMaterial();
  hand.add(new Mesh(geometry, material));
  const motion = ["walk", "combat", "draw", "shoot", "die"].map(
    (name) => new AnimationClip(name, 1, []),
  );
  const dispose = vi.fn();
  const load = vi
    .spyOn(archery, "loadFittedArcher")
    .mockResolvedValueOnce({
      root,
      skeleton,
      clips: motion,
      dispose,
      contact: 0.65,
      bowGrip: { hand, pivot: new Vector3(0, 0, 0.2) },
      pose: (clip, time) => hand.position.set(clip.name === "draw" ? 1 : 2, time, 0),
    })
    .mockResolvedValue(undefined);
  const error = vi.fn();
  const pool = await createCharacterMotionCrowds(
    [{ appearance, animations: ["combat", "walk", "shoot", "die"] }],
    1,
    new AbortController().signal,
    undefined,
    { onError: error },
  );
  try {
    const tip = new Vector3();
    const sample = (cue: "draw" | "shoot", seconds: number) => {
      pool.begin();
      pool.add(0, new Matrix4(), cue, seconds, false, { bowGrip: tip });
      pool.commit();
    };
    expect(pool.contact(0, "shoot")).toBe(0.65);
    sample("draw", 0.2);
    expect(tip.x).toBeCloseTo(1);
    expect(tip.y).toBeCloseTo(0.2);
    await pool.setDetail(0, "distant");
    expect(load).toHaveBeenCalledTimes(2);
    expect(error).toHaveBeenCalledTimes(1);
    expect(dispose).not.toHaveBeenCalled();
    sample("shoot", 0.65);
    expect(tip.x).toBeCloseTo(2);
    expect(tip.y).toBeCloseTo(0.65);
    expect(tip.z).toBeCloseTo(0.2);
  } finally {
    pool.dispose();
    geometry.dispose();
    material.dispose();
    skeleton.dispose();
  }
  expect(dispose).toHaveBeenCalledTimes(1);
});

it("installs the native archer's small cuts before the first shot and restores the complete bow at close range", async () => {
  const anchor = new Bone(),
    root = new Group().add(anchor),
    skeleton = new Skeleton([anchor]);
  const material = new MeshStandardMaterial(),
    limb = new TorusGeometry(0.45, 0.015, 6, 36, Math.PI),
    string = new CylinderGeometry(0.005, 0.005, 0.9, 5);
  material.name = "character-surface";
  anchor.add(new Mesh(limb, material), new Mesh(string, material));
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockImplementation((_, name) => ({
    resource: Promise.resolve(new AnimationClip(name, 1, [])),
    release: vi.fn(),
  }));
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockResolvedValue({
    root,
    skeleton,
    dispose: vi.fn(),
    matchesAnimationLayout: () => true,
    matchesDetail: () => true,
    animationSources: nativeCharacterAnimations(),
  } as never);
  const look = towerDefenseEnemyLooks().find((item) => item.attack === "shoot")!;
  vi.spyOn(fitted, "raiderWeapon").mockReturnValue(undefined);
  const pool = await createCharacterMotionCrowds(
    [
      {
        appearance: look.appearance,
        animations: ["walk", "combat", look.attack, "die"],
      },
    ],
    2,
    new AbortController().signal,
    undefined,
    { detail: "distant" },
  );
  try {
    const [arc, cord] = pool.container.children[0]?.children ?? [];
    if (!(arc instanceof InstancedMesh && cord instanceof InstancedMesh))
      throw new Error("Missing bow");
    const complete = arc.geometry,
      thread = cord.geometry;
    let outline: ArrayLike<number> | undefined;
    for (const height of [14, 28, 40, 65, 28]) {
      pool.begin();
      pool.add(0, new Matrix4(), "shoot", height / 100);
      pool.commit(new Float32Array([height]));
      expect(arc.count).toBe(1);
      expect(cord.geometry === thread).toBe(true);
      expect(arc.geometry.attributes === complete.attributes).toBe(true);
      if (height === 65) expect(arc.geometry === complete).toBe(true);
      else {
        expect(arc.geometry.index!.count).toBeLessThan(complete.index!.count);
        outline ??= arc.geometry.index!.array;
        expect(arc.geometry.index!.array === outline).toBe(true);
      }
    }
  } finally {
    pool.dispose();
    skeleton.dispose();
    limb.dispose();
    string.dispose();
    material.dispose();
  }
});

it("keeps worn hands relaxed and held grips fitted across crowd geometry tiers", async () => {
  const motions = nativeCharacterAnimations(),
    grip = [
      {
        bone: "thumb_01_r",
        rotation: [0, 0, 1, 0] as [number, number, number, number],
      },
    ],
    relaxed = { motions, cloth: [], grips: [] },
    fitted = { motions, cloth: [], grips: [grip] },
    fingers: number[] = [];
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockImplementation(
    async (_, animation, _signal, options) => {
      const detail = options?.detail ?? "full";
      return {
        root: new Group(),
        animationSources: animation === "slash" ? fitted : relaxed,
        dispose: vi.fn(),
        matchesDetail: (next: string) => next === detail,
        matchesAnimationLayout: (next: string) =>
          (next === "slash") === (animation === "slash"),
      } as never;
    },
  );
  const acquire = vi
    .spyOn(clips, "acquireCharacterModelAnimation")
    .mockImplementation((_, animation, sources) => ({
      resource: Promise.resolve(
        clips.composeCharacterGripMotion(
          new AnimationClip(animation, 1, [
            new QuaternionKeyframeTrack(
              "thumb_01_r.quaternion",
              [0, 1],
              [0, 0, 0, 1, 0, 0, 0, 1],
            ),
          ]),
          sources && "motions" in sources ? (sources.grips ?? []) : [],
        ),
      ),
      release: vi.fn(),
    }));
  vi.spyOn(crowds, "createCharacterCrowd").mockImplementation((_, selected) => {
    fingers.push(selected[0]!.tracks[0]!.values[2]!);
    return { container: new Group(), dispose: vi.fn() } as never;
  });
  const owner = new AbortController(),
    pool = await createCharacterMotionCrowds(
      [{ appearance: resolveSpriteAppearance({}), animations: ["walk", "slash"] }],
      2,
      owner.signal,
    );
  try {
    await pool.setDetail(0, "distant");
    expect(fingers).toEqual([0, 1, 0, 1]);
    expect(acquire).toHaveBeenCalledTimes(2);
    expect(acquire).toHaveBeenCalledWith("male", "walk", relaxed);
    expect(acquire).toHaveBeenCalledWith("male", "slash", fitted);
  } finally {
    owner.abort();
    pool.dispose();
  }
});

it("uses each crowd tier's contact curve while sharing body motion downloads", async () => {
  const motions = nativeCharacterAnimations(),
    heights: number[] = [];
  const contact = (height: number) => ({
    version: 1 as const,
    motions: {
      die: [{ source: motions.die.sha256, times: [0, 1], heights: [0, height] }],
    },
  });
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockImplementation(
    async (_, __, ___, options) => {
      const detail = options?.detail ?? "full";
      return {
        root: new Group(),
        dispose: vi.fn(),
        matchesAnimationLayout: () => true,
        matchesDetail: (next: string) => next === detail,
        animationSources: {
          motions,
          cloth: [],
          contacts:
            detail === "medium" ? [] : [contact(detail === "distant" ? 0.04 : 0.02)],
        },
      } as never;
    },
  );
  const acquire = vi
    .spyOn(clips, "acquireCharacterModelAnimation")
    .mockImplementation((_, name, source) => ({
      resource: Promise.resolve(
        composeCharacterGroundMotion(
          new AnimationClip(name, 1, []),
          motions.die.sha256,
          source && "motions" in source ? source.contacts : [],
        ),
      ),
      release: vi.fn(),
    }));
  vi.spyOn(crowds, "createCharacterCrowd").mockImplementation((_, selected) => {
    heights.push(selected[0]!.tracks.at(-1)?.values.at(-1) ?? 0);
    return {
      container: new Group(),
      dispose: vi.fn(),
      begin: vi.fn(),
      add: vi.fn(),
      commit: vi.fn(),
    } as never;
  });
  const owner = new AbortController(),
    pool = await createCharacterMotionCrowds(
      [{ appearance: resolveSpriteAppearance({}), animations: ["die"] }],
      2,
      owner.signal,
    );
  try {
    await pool.setDetail(0, "distant");
    await pool.setDetail(0, "medium");
    expect(heights).toEqual([Math.fround(0.02), Math.fround(0.04), 0]);
    expect(acquire).toHaveBeenCalledTimes(1);
  } finally {
    owner.abort();
    pool.dispose();
  }
});

it("shares aliased motion tables and samples the actual clip name", async () => {
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockImplementation((_, name) => ({
    resource: Promise.resolve(
      new AnimationClip(name === "stand" ? "idle" : name, 1, []),
    ),
    release: vi.fn(),
  }));
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockResolvedValue({
    dispose: vi.fn(),
    matchesAnimationLayout: () => true,
    matchesDetail: () => true,
  } as never);
  const add = vi.fn();
  const batch = vi.spyOn(crowds, "createCharacterCrowd").mockReturnValue({
    container: new Group(),
    begin: vi.fn(),
    commit: vi.fn(),
    dispose: vi.fn(),
    add,
  });
  const owner = new AbortController();
  const pool = await createCharacterMotionCrowds(
    [
      {
        appearance: resolveSpriteAppearance({}),
        animations: ["stand", "idle", "thrust", "slash"],
      },
    ],
    2,
    owner.signal,
  );
  try {
    expect(batch.mock.calls[0]?.[1].map((clip) => clip.name)).toEqual([
      "idle",
      "thrust",
      "slash",
    ]);
    pool.add(0, new Matrix4(), "stand", 0.1);
    pool.add(0, new Matrix4(), "thrust", 0.2);
    expect(add).toHaveBeenNthCalledWith(
      1,
      expect.any(Matrix4),
      "idle",
      0.1,
      true,
      undefined,
    );
    expect(add).toHaveBeenNthCalledWith(
      2,
      expect.any(Matrix4),
      "thrust",
      0.2,
      true,
      undefined,
    );
  } finally {
    owner.abort();
    pool.dispose();
  }
});

it("shares only motions with the same physical grip and releases each model and clip once", async () => {
  const sources = nativeCharacterAnimations();
  const models: { dispose: ReturnType<typeof vi.fn> }[] = [],
    releases: ReturnType<typeof vi.fn>[] = [],
    batches: { add: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[] =
      [];
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockImplementation((_, name) => {
    const release = vi.fn();
    releases.push(release);
    return {
      release,
      resource:
        name === "walk"
          ? Promise.resolve().then(async () => new AnimationClip(name, 1, []))
          : Promise.resolve(new AnimationClip(name, 1, [])),
    };
  });
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockImplementation(
    async (_, animation) => {
      const model = {
        animationSources: sources,
        dispose: vi.fn(),
        matchesDetail: () => true,
        matchesAnimationLayout: (other: string) =>
          animation === "slash" ? other === "slash" : other !== "slash",
      };
      models.push(model);
      return model as never;
    },
  );
  vi.spyOn(crowds, "createCharacterCrowd").mockImplementation(() => {
    const batch = {
      container: new Group(),
      begin: vi.fn(),
      add: vi.fn(),
      commit: vi.fn(),
      dispose: vi.fn(),
    };
    batches.push(batch);
    return batch;
  });
  const owner = new AbortController(),
    pool = await createCharacterMotionCrowds(
      [
        {
          appearance: resolveSpriteAppearance({ gender: "Female" }),
          animations: ["walk", "combat", "slash", "walk"],
        },
      ],
      10,
      owner.signal,
    );
  expect(models).toHaveLength(2);
  expect(releases).toHaveLength(3);
  expect(clips.acquireCharacterModelAnimation).toHaveBeenCalledWith(
    "female",
    "walk",
    sources,
  );
  expect(clips.acquireCharacterModelAnimation).toHaveBeenCalledWith(
    "female",
    "slash",
    sources,
  );
  expect(appearances.loadCharacterModelAppearance).toHaveBeenNthCalledWith(
    1,
    expect.anything(),
    "walk",
    owner.signal,
    { sources: undefined, detail: "full" },
  );
  pool.add(0, new Matrix4(), "walk", 0);
  pool.add(0, new Matrix4(), "combat", 0);
  pool.add(0, new Matrix4(), "slash", 0);
  expect(batches[0]?.add).toHaveBeenCalledTimes(2);
  expect(batches[1]?.add).toHaveBeenCalledTimes(1);
  owner.abort();
  pool.dispose();
  for (const model of models) expect(model.dispose).toHaveBeenCalledTimes(1);
  for (const release of releases) expect(release).toHaveBeenCalledTimes(1);
  for (const batch of batches) expect(batch.dispose).toHaveBeenCalledTimes(1);
});

it("disposes a model resolving after cancellation instead of creating orphaned GPU batches", async () => {
  const release = vi.fn(),
    dispose = vi.fn(),
    owner = new AbortController();
  let resolve!: (value: never) => void, entered!: () => void;
  const ready = new Promise<void>((done) => {
    entered = done;
  });
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockReturnValue({
    release,
    resource: Promise.resolve(new AnimationClip("walk", 1, [])),
  });
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockImplementation(() => {
    entered();
    return new Promise((done) => {
      resolve = done;
    });
  });
  const make = vi.spyOn(crowds, "createCharacterCrowd"),
    pending = createCharacterMotionCrowds(
      [
        {
          appearance: resolveSpriteAppearance({ gender: "Male" }),
          animations: ["walk"],
        },
      ],
      10,
      owner.signal,
    );
  await ready;
  owner.abort();
  resolve({ dispose } as never);
  await expect(pending).rejects.toThrow();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(release).not.toHaveBeenCalled();
  expect(make).not.toHaveBeenCalled();
});

it("retains complete grip batches while detail loads and reuses the already held clips", async () => {
  const models: { dispose: ReturnType<typeof vi.fn> }[] = [],
    batches: {
      container: Group;
      add: ReturnType<typeof vi.fn>;
      dispose: ReturnType<typeof vi.fn>;
    }[] = [];
  const load = vi
    .spyOn(appearances, "loadCharacterModelAppearance")
    .mockImplementation(async (_, animation, _signal, options) => {
      const detail = options?.detail ?? "full",
        result = {
          dispose: vi.fn(),
          matchesDetail: (next: string) => next === detail,
          matchesAnimationLayout: (next: string) =>
            (next === "slash") === (animation === "slash"),
        };
      models.push(result);
      return result as never;
    });
  const motions = vi
    .spyOn(clips, "acquireCharacterModelAnimation")
    .mockImplementation((_, name) => ({
      resource: Promise.resolve(new AnimationClip(name, 1, [])),
      release: vi.fn(),
    }));
  vi.spyOn(crowds, "createCharacterCrowd").mockImplementation(() => {
    const container = new Group(),
      batch = {
        container,
        begin: vi.fn(),
        add: vi.fn(),
        commit: vi.fn(),
        dispose: vi.fn(() => container.removeFromParent()),
      };
    batches.push(batch);
    return batch;
  });
  const owner = new AbortController(),
    invalidate = vi.fn(),
    pool = await createCharacterMotionCrowds(
      [{ appearance: resolveSpriteAppearance({}), animations: ["walk", "slash"] }],
      10,
      owner.signal,
      undefined,
      { invalidate },
    );
  let resume!: (value: never) => void;
  load.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resume = resolve;
      }),
  );
  const pending = pool.setDetail(0, "distant");
  pool.add(0, new Matrix4(), "walk", 0.3);
  expect(batches[0]?.add).toHaveBeenCalledTimes(1);
  expect(pool.container.children).toEqual(batches.slice(0, 2).map((b) => b.container));
  const lower = {
    dispose: vi.fn(),
    matchesDetail: (next: string) => next === "distant",
    matchesAnimationLayout: (next: string) => next !== "slash",
  };
  resume(lower as never);
  await pending;
  pool.add(0, new Matrix4(), "walk", 0.3);
  expect(batches[2]?.add).toHaveBeenCalledWith(
    expect.any(Matrix4),
    "walk",
    0.3,
    true,
    undefined,
  );
  expect(batches[0]?.dispose).toHaveBeenCalledTimes(1);
  expect(batches[1]?.dispose).toHaveBeenCalledTimes(1);
  expect(motions).toHaveBeenCalledTimes(2);
  expect(invalidate).toHaveBeenCalledTimes(1);
  expect(pool.container.children).toHaveLength(2);
  owner.abort();
  for (const model of models) expect(model.dispose).toHaveBeenCalledTimes(1);
  expect(lower.dispose).toHaveBeenCalledTimes(1);
});

it("backs off a failed tier and disposes a superseded late model without losing ready batches", async () => {
  const clock = vi.spyOn(performance, "now").mockReturnValue(200000);
  const current = {
      dispose: vi.fn(),
      matchesDetail: (next: string) => next === "full",
      matchesAnimationLayout: () => true,
    },
    load = vi
      .spyOn(appearances, "loadCharacterModelAppearance")
      .mockResolvedValue(current as never),
    container = new Group(),
    dispose = vi.fn(),
    add = vi.fn(),
    onError = vi.fn();
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockReturnValue({
    resource: Promise.resolve(new AnimationClip("walk", 1, [])),
    release: vi.fn(),
  });
  vi.spyOn(crowds, "createCharacterCrowd").mockReturnValue({
    container,
    begin: vi.fn(),
    add,
    commit: vi.fn(),
    dispose,
  });
  const owner = new AbortController(),
    pool = await createCharacterMotionCrowds(
      [{ appearance: resolveSpriteAppearance({}), animations: ["walk"] }],
      10,
      owner.signal,
      undefined,
      { onError },
    );
  load.mockRejectedValueOnce(new Error("Missing tier"));
  await pool.setDetail(0, "medium");
  for (let i = 0; i < 60; i++) await pool.setDetail(0, "medium");
  expect(load).toHaveBeenCalledTimes(2);
  expect(onError).toHaveBeenCalledTimes(1);
  expect(current.dispose).not.toHaveBeenCalled();
  clock.mockReturnValue(230001);
  load.mockRejectedValueOnce(new Error("Still missing tier"));
  pool.begin();
  await pool.setDetail(0, "medium");
  expect(load).toHaveBeenCalledTimes(3);
  expect(onError).toHaveBeenCalledTimes(2);
  let resume!: (value: never) => void;
  load.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        resume = resolve;
      }),
  );
  const pending = pool.setDetail(0, "distant"),
    signal = load.mock.calls.at(-1)![2];
  await pool.setDetail(0, "medium");
  expect(signal.aborted).toBe(true);
  expect(load).toHaveBeenCalledTimes(4);
  await pool.setDetail(0, "full");
  expect(signal.aborted).toBe(true);
  const late = { dispose: vi.fn() };
  resume(late as never);
  await pending;
  expect(late.dispose).toHaveBeenCalledTimes(1);
  pool.add(0, new Matrix4(), "walk", 0.4);
  expect(add).toHaveBeenCalledTimes(1);
  expect(pool.container.children).toEqual([container]);
  owner.abort();
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(current.dispose).toHaveBeenCalledTimes(1);
});

it("retains foreground poses while a background batch loads, then shares its motion lease", async () => {
  const full = {
    root: new Group(),
    dispose: vi.fn(),
    matchesAnimationLayout: () => true,
    matchesDetail: (tier: string) => tier === "full",
  };
  const lower = {
    ...full,
    root: new Group(),
    dispose: vi.fn(),
    matchesDetail: (tier: string) => tier === "distant",
  };
  const load = vi
    .spyOn(appearances, "loadCharacterModelAppearance")
    .mockResolvedValue(full as never);
  const acquire = vi.spyOn(clips, "acquireCharacterModelAnimation").mockReturnValue({
    resource: Promise.resolve(new AnimationClip("walk", 1, [])),
    release: vi.fn(),
  });
  const primary = vi.fn(),
    background = vi.fn(),
    commitBackground = vi.fn();
  vi.spyOn(crowds, "createCharacterCrowd").mockImplementation((model) => ({
    container: new Group(),
    begin: vi.fn(),
    add: model.root === full.root ? primary : background,
    commit: model.root === full.root ? vi.fn() : commitBackground,
    dispose: vi.fn(),
  }));
  const owner = new AbortController();
  const pool = await createCharacterMotionCrowds(
    [{ appearance: resolveSpriteAppearance({}), animations: ["walk"] }],
    10,
    owner.signal,
  );
  try {
    load.mockResolvedValueOnce(lower as never);
    const pending = pool.setBackgroundDetail(0, "distant");
    const submit = (far: boolean) =>
      pool.add(0, new Matrix4(), "walk", 0.4, true, { background: far });
    submit(true);
    expect(primary).toHaveBeenCalledTimes(1);
    await pending;
    submit(false);
    submit(true);
    expect(primary).toHaveBeenCalledTimes(2);
    expect(background).toHaveBeenCalledTimes(1);
    expect(acquire).toHaveBeenCalledTimes(1);
    pool.commit(new Float32Array([92.5]));
    expect(commitBackground).toHaveBeenCalledWith(92.5, undefined);
    await pool.setBackgroundDetail(0);
    expect(lower.dispose).toHaveBeenCalledTimes(1);
    submit(true);
    expect(primary).toHaveBeenCalledTimes(3);
    const late = { ...lower, dispose: vi.fn() };
    load.mockResolvedValueOnce(late as never);
    const loading = pool.setBackgroundDetail(0, "distant");
    await pool.setBackgroundDetail(0);
    await loading;
    expect(late.dispose).toHaveBeenCalledTimes(1);
    expect(full.dispose).not.toHaveBeenCalled();
  } finally {
    owner.abort();
  }
  expect(full.dispose).toHaveBeenCalledTimes(1);
});

it("bakes the raider's held and released dagger once and keeps the grip through a failed detail change", () =>
  checkRaider("Dagger"));

it("bakes the knight's left shield and right sword on independent release paths", () =>
  checkRaider("Sword"));

async function checkRaider(weapon: "Dagger" | "Sword") {
  const owner = new AbortController(),
    root = new Group(),
    hand = new Bone();
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, 0, 0.1, 0, 0, 0, 0.1, 0], 3),
  );
  geometry.setAttribute("skinIndex", new Uint16BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const skin = new SkinnedMesh(geometry, new MeshStandardMaterial()),
    blade = new Mesh(geometry, new MeshStandardMaterial());
  skin.name = "Body";
  blade.name = weapon;
  const shield = weapon === "Sword" ? new Mesh(geometry, skin.material) : undefined;
  if (shield) {
    shield.name = "RashoumonGate";
    root.add(shield);
  }
  root.add(skin, hand);
  const wrap = new Mesh(geometry, skin.material);
  wrap.name = shield ? "BearHelm" : "FoldedKerchief";
  wrap.position.y = 0.25;
  hand.add(blade, wrap);
  skin.bind(new Skeleton([hand]));
  const render = vi.fn((name: string, time: number) => {
    hand.position.y = name === "walk" ? 0.75 + time : 1.75;
    if (shield) shield.position.y = name === "die" ? -time : 0;
    blade.position.y = name === "die" ? -time / 2 : 0;
    return true;
  });
  const dispose = vi.fn();
  const load = vi
    .spyOn(fitted, "loadFittedCombatMotion")
    .mockResolvedValueOnce({
      root,
      render,
      dispose,
      strideLengths: { walk: 1, jog: 2, sprint: 3 },
      duration: (name: string) => (name === "die" ? 2 : 1),
      contact: (name: string) => (name === "slash" ? 0.32 : undefined),
    } as never)
    .mockResolvedValue(undefined);
  const fallback = vi
    .spyOn(appearances, "loadCharacterModelAppearance")
    .mockRejectedValue(new Error("Unexpected catalogue rig"));
  const look = towerDefenseEnemyLooks()[shield ? 2 : 1]!;
  const pool = await createCharacterMotionCrowds(
    [
      {
        appearance: look.appearance,
        animations: ["walk", "combat", look.attack, "die"],
      },
    ],
    3,
    owner.signal,
  );
  try {
    expect(load.mock.calls[0]?.[0].crowd).toBe(true);
    expect(pool.contact(0, "slash")).toBe(0.32);
    expect(pool.contact(0, "combat")).toBeUndefined();
    const rigid = pool.container.getObjectByName(wrap.name);
    if (!(rigid instanceof InstancedMesh)) throw new Error("Missing batched headwear");
    // Its parent's first walk pose is already in the palette.
    expect(rigid.geometry.getAttribute("position").getY(0)).toBeCloseTo(0.25);
    const drawn = pool.container.getObjectByName(weapon);
    if (!(drawn instanceof InstancedMesh) || Array.isArray(drawn.material))
      throw new Error("Missing batched blade");
    const shader = {
      uniforms: {} as Record<string, { value: DataTexture }>,
      vertexShader: "",
      fragmentShader: "",
    };
    drawn.material.onBeforeCompile(
      shader as Parameters<typeof drawn.material.onBeforeCompile>[0],
      {} as Parameters<typeof drawn.material.onBeforeCompile>[1],
    );
    const texture = shader.uniforms.crowdBones!.value;
    const frame = drawn.geometry.getAttribute("crowdPose");
    const joint = drawn.geometry.getAttribute("skinIndex").getX(0);
    const height = (slot: number) =>
      poseMatrix({ texture }, frame.getX(slot), joint).elements[13];
    const baked = render.mock.calls.length;
    expect(baked).toBeGreaterThan(240);
    const submit = () => {
      pool.begin();
      pool.add(0, new Matrix4(), "walk", 0.5 / 1.54);
      pool.add(0, new Matrix4(), "slash", 0.5, false);
      pool.add(0, new Matrix4(), "die", pool.duration(0, "die"), false);
      pool.commit();
    };
    submit();
    expect(joint).toBe(1);
    expect(height(0)).toBeCloseTo(0.5);
    expect(height(1)).toBeCloseTo(1);
    expect(height(2)).toBeCloseTo(0);
    if (shield) {
      const guard = pool.container.getObjectByName(shield.name);
      if (!(guard instanceof InstancedMesh)) throw new Error("Missing batched shield");
      const guardJoint = guard.geometry.getAttribute("skinIndex").getX(0);
      expect(guardJoint).toBe(2);
      expect(guard.geometry.getAttribute("crowdPose")).toBe(frame);
      expect(
        poseMatrix({ texture }, frame.getX(2), guardJoint).elements[13],
      ).toBeCloseTo(-2);
    }
    expect(pool.duration(0, "die")).toBeCloseTo(1.467, 4);
    await pool.setDetail(0, "distant");
    submit();
    expect(drawn.count).toBe(3);
    expect(pool.container.getObjectByName(weapon)).toBe(drawn);
    expect(render).toHaveBeenCalledTimes(baked);
    expect(load).toHaveBeenCalledTimes(2);
    expect(fallback).not.toHaveBeenCalled();
    expect(dispose).not.toHaveBeenCalled();
  } finally {
    owner.abort();
    skin.skeleton.dispose();
    geometry.dispose();
    skin.material.dispose();
    blade.material.dispose();
  }
  expect(dispose).toHaveBeenCalledTimes(1);
}

it("requires complete raider outfits, assigned hands and the four crowd motions", async () => {
  const appearance = towerDefenseEnemyLooks()[1]!.appearance;
  const animations = ["walk", "combat", "slash", "die"] as const;
  const cues = new Set(animations);
  for (const looks of [
    towerDefenseEnemyLooks(),
    ...CS_STAGES.map((stage) => chakraStormEnemyLooks(stage)),
  ]) {
    expect(fitted.raiderWeapon(looks[0]!.appearance, cues)).toBe("Dagger");
    expect(fitted.raiderWeapon(looks[1]!.appearance, cues)).toBe("Dagger");
    expect(fitted.raiderWeapon(looks[2]!.appearance, cues)).toBe("Sword");
    expect(fitted.raiderWeapon(looks[looks.length - 1]!.appearance, cues)).toBe("Axe");
    const caster = looks[looks.length - 2]!.appearance;
    const cast = new Set(["combat", "walk", "spellcast", "die"] as const);
    expect(fitted.raiderWeapon(caster, cast)).toBe("Staff");
    expect(fitted.raiderWeapon({ ...caster, body: "male" }, cast)).toBeUndefined();
    expect(
      fitted.raiderWeapon(
        { ...caster, layers: caster.layers.filter(({ slot }) => slot !== "BACK") },
        cast,
      ),
    ).toBeUndefined();
    expect(fitted.raiderWeapon(caster, cues)).toBeUndefined();
  }
  expect(
    fitted.raiderWeapon(appearance, new Set([...animations, "hurt"] as const)),
  ).toBeUndefined();
  expect(
    fitted.raiderWeapon(
      {
        ...appearance,
        layers: appearance.layers.filter(({ slot }) => slot !== "HEAD"),
      },
      cues,
    ),
  ).toBeUndefined();
  const knight = towerDefenseEnemyLooks()[2]!.appearance;
  expect(
    fitted.raiderWeapon(
      {
        ...knight,
        layers: knight.layers.map((layer) => ({ ...layer, mirror: false })),
      },
      cues,
    ),
  ).toBeUndefined();
  expect(fitted.raiderWeapon({ ...knight, body: "female" }, cues)).toBeUndefined();
  const warlord = towerDefenseEnemyLooks()[5]!.appearance;
  expect(
    fitted.raiderWeapon(
      { ...warlord, layers: warlord.layers.filter(({ slot }) => slot !== "BACK") },
      cues,
    ),
  ).toBeUndefined();
  for (const outfit of [appearance, knight, warlord])
    await expect(
      fitted.loadFittedCombatMotion({
        appearance: outfit,
        cues,
        signal: new AbortController().signal,
        detail: "full",
        invalidate: vi.fn(),
        onError: (error) => {
          throw error;
        },
      }),
    ).resolves.toBeUndefined();
});

it("keeps extra gear, mirrored grips and alternate action sets on their own animation tables", async () => {
  const look = towerDefenseEnemyLooks()[0]!.appearance;
  const blade = vi.spyOn(fitted, "loadFittedCombatMotion").mockResolvedValue(undefined);
  const unavailable = new Error("Unloaded appearance");
  const model = vi
    .spyOn(appearances, "loadCharacterModelAppearance")
    .mockRejectedValue(unavailable);
  const mirror = {
    ...look,
    layers: look.layers.map((layer) =>
      layer.slot === "HAND" ? { ...layer, mirror: true } : layer,
    ),
  };
  const hat = {
    ...look,
    layers: [...look.layers, { profile: "helmet", slot: "HEAD", color: "gray" }],
  };
  const animations = ["walk", "combat", "slash", "die"] as const;
  await expect(
    createCharacterMotionCrowds(
      [
        { appearance: mirror, animations },
        { appearance: hat, animations },
        { appearance: look, animations: ["walk", "slash"] },
      ],
      4,
      new AbortController().signal,
    ),
  ).rejects.toBe(unavailable);
  expect(blade).not.toHaveBeenCalled();
  expect(model).toHaveBeenCalledTimes(3);
});
