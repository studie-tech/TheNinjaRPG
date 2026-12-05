import { afterEach, expect, it, vi } from "bun:test";
import { AnimationClip, Group, Matrix4 } from "three";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import * as clips from "@/libs/rendering/world3d/characterAnimation";
import * as appearances from "@/libs/rendering/world3d/characterAppearance";
import * as crowds from "@/libs/rendering/world3d/characterCrowd";
import { createCharacterMotionCrowds } from "@/libs/rendering/world3d/characterMotionCrowds";

afterEach(() => vi.restoreAllMocks());
it("shares only motions with the same physical grip and releases each model and clip once", async () => {
  const models: { dispose: ReturnType<typeof vi.fn> }[] = [],
    releases: ReturnType<typeof vi.fn>[] = [],
    batches: { add: ReturnType<typeof vi.fn>; dispose: ReturnType<typeof vi.fn> }[] =
      [];
  vi.spyOn(clips, "acquireCharacterModelAnimation").mockImplementation((_, name) => {
    const release = vi.fn();
    releases.push(release);
    return { release, resource: Promise.resolve(new AnimationClip(name, 1, [])) };
  });
  vi.spyOn(appearances, "loadCharacterModelAppearance").mockImplementation(
    async (_, animation) => {
      const model = {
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
  expect(release).toHaveBeenCalledTimes(1);
  expect(make).not.toHaveBeenCalled();
});
