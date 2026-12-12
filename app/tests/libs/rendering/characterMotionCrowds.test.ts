import { afterEach, expect, it, vi } from "bun:test";
import { AnimationClip, Group, Matrix4, QuaternionKeyframeTrack } from "three";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import * as clips from "@/libs/rendering/world3d/characterAnimation";
import * as appearances from "@/libs/rendering/world3d/characterAppearance";
import * as crowds from "@/libs/rendering/world3d/characterCrowd";
import { composeCharacterGroundMotion } from "@/libs/rendering/world3d/characterGroundContact";
import { createCharacterMotionCrowds } from "@/libs/rendering/world3d/characterMotionCrowds";
import { nativeCharacterAnimations } from "../../setup/nativeCharacterModel";

afterEach(() => vi.restoreAllMocks());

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
      new AnimationClip(
        name === "stand" ? "idle" : name === "thrust" ? "slash" : name,
        1,
        [],
      ),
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
      "slash",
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
