import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  Bone,
  type Box3,
  BoxGeometry,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  OrthographicCamera,
  Skeleton,
  SkinnedMesh,
  Uint16BufferAttribute,
  Vector3,
} from "three";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { renderingFrames } from "@/libs/rendering/frameLoop";
import * as appearances from "@/libs/rendering/world3d/characterAppearance";
import { configureCharacterEquipment } from "@/libs/rendering/world3d/characterEquipment";
import { configureCharacterFlames } from "@/libs/rendering/world3d/characterFlames";
import { createCharacterModelPreviewScene } from "@/libs/rendering/world3d/characterPreview";
import { configureCharacterSkinning } from "@/libs/rendering/world3d/characterSkinning";
import * as fitted from "@/libs/rendering/world3d/fittedAppearance";
import * as scenes from "@/libs/rendering/world3d/scene";
import { DEFAULT_VISUAL_EFFECTS, worldDetails } from "@/libs/visualEffects";
import { installMatchMedia } from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";

const cleanups: (() => void)[] = [];
let mediaQuery: ReturnType<typeof installMatchMedia>;
beforeEach(() => {
  mediaQuery = installMatchMedia();
});
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.useRealTimers();
  vi.restoreAllMocks();
  mediaQuery.restore();
});

/** Retain real Three.js mixers and pose sampling while substituting the GPU and media boundary. */
const fixture = async () => {
  const frames = new Set<FrameRequestCallback>(),
    root = new Group(),
    head = new Bone(),
    geometry = new BoxGeometry(1, 2, 1),
    material = new MeshStandardMaterial(),
    actor = {
      root,
      skeleton: { bones: [head] },
      clip: new AnimationClip("walk", 1.2, [
        new NumberKeyframeTrack(".position[x]", [0, 1.2], [0, 1.2]),
      ]),
      dispose: vi.fn(),
    };
  root.add(new Mesh(geometry, material));
  head.name = "head";
  head.position.set(0, 1.7, 0.1);
  root.add(head);
  const game = {
    scene: new Group(),
    camera: new OrthographicCamera(),
    controls: { target: new Vector3() },
    modelPixelRatio: 1,
    detail: worldDetails("auto", {}),
    visualEffects: { ...DEFAULT_VISUAL_EFFECTS },
    setShadows: vi.fn(),
    setOnChange: vi.fn(),
    isActive: () => true,
    renderNow: vi.fn(),
    fit: vi.fn((bounds: Box3) => {
      bounds.getCenter(game.controls.target);
    }),
    invalidate: vi.fn(),
    dispose: vi.fn(),
  };
  vi.spyOn(scenes, "createWorldScene").mockReturnValue(
    game as unknown as ReturnType<typeof scenes.createWorldScene>,
  );
  vi.spyOn(renderingFrames, "subscribe").mockImplementation((callback) => {
    frames.add(callback);
    return () => {
      frames.delete(callback);
    };
  });
  const load = vi
    .spyOn(appearances, "loadCharacterModelAppearance")
    .mockResolvedValue(
      actor as unknown as Awaited<
        ReturnType<typeof appearances.loadCharacterModelAppearance>
      >,
    );
  const owner = new AbortController(),
    mount = document.createElement("div"),
    errors = vi.fn(),
    scene = await createCharacterModelPreviewScene({
      mount,
      signal: owner.signal,
      onError: errors,
    });
  cleanups.push(scene.dispose, () => {
    geometry.dispose();
    material.dispose();
  });
  return {
    scene,
    actor,
    game,
    load,
    frames,
    owner,
    width: (value: number) =>
      Object.defineProperty(mount, "clientWidth", { value, configurable: true }),
    errors,
    reduce: () => {
      mediaQuery.media.matches = true;
    },
    tick: (now: number) => {
      for (const callback of [...frames]) callback(now);
    },
  };
};

it("reports native duration and seeks arbitrary times and facings without downloading or rebuilding a figure", async () => {
  const f = await fixture();
  expect(
    await f.scene.show({ version: 1, body: "female", layers: [] }, "walk"),
  ).toEqual({ duration: 1.2 });
  // Atlas metadata cannot override native geometry coverage or its published dyes.
  expect(f.load.mock.lastCall?.[3]?.profiles).toBeUndefined();
  f.scene.setInspection({ direction: 3, playing: false, time: 0.73 });
  f.tick(1000);
  expect(f.actor.root.position.x).toBeCloseTo(0.73);
  expect(f.actor.root.rotation.y).toBeCloseTo(Math.PI / 3);
  expect(f.frames.size).toBe(0);
  f.scene.setInspection({ direction: 4, playing: false, time: 0.19 });
  f.tick(1100);
  expect(f.actor.root.position.x).toBeCloseTo(0.19);
  expect(f.actor.root.rotation.y).toBeCloseTo((-Math.PI * 2) / 3);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.game.fit).toHaveBeenCalledTimes(3);
  expect(f.errors).not.toHaveBeenCalled();
});

it("reports Standing as a still pose even when the underlying clip has a duration", async () => {
  const f = await fixture();
  const result = await f.scene.show({ version: 1, body: "male", layers: [] }, "stand");
  expect(result?.duration).toBe(0);
  f.scene.setInspection({ direction: 2, playing: true, time: 0, origin: 0 });
  f.tick(500);
  expect(f.actor.root.position.x).toBe(0);
  expect(f.frames.size).toBe(0);
});

it("frames shared 30 Hz keys once and preserves an off-grid release", async () => {
  const f = await fixture();
  const times = Array.from({ length: 67 }, (_, i) => i / 30);
  const clip = new AnimationClip("Throw", -1, [
    new NumberKeyframeTrack(".position[x]", times, times),
    new NumberKeyframeTrack(".position[z]", times, times),
    new NumberKeyframeTrack(".position[y]", [0, 0.775, 2.2], [0, 3, 0]),
  ]);
  const sampled: number[] = [];
  vi.spyOn(fitted, "loadFittedPortrait").mockResolvedValueOnce({
    ...f.actor,
    clip,
    skeleton: new Skeleton(f.actor.skeleton.bones),
    setProjection: vi.fn(),
    sampleGarment: (time, framing) => {
      if (framing) sampled.push(time ?? -1);
    },
  });
  const appearance = resolveSpriteAppearance({ gender: "Male" });
  await f.scene.show(appearance, "throw");
  expect(sampled).toEqual(
    [...times.map(Math.fround), Math.fround(0.775)].sort((a, b) => a - b),
  );
  expect(f.game.fit.mock.lastCall?.[0].max.y).toBeGreaterThan(3);
});

it("frames the full swing of a long weapon once instead of cropping its animation or refitting every frame", async () => {
  const f = await fixture(),
    pivot = new Group(),
    weapon = new Mesh(new BoxGeometry(0.1, 2, 0.1), new MeshStandardMaterial());
  pivot.name = "SwordPivot";
  pivot.position.y = 1;
  weapon.position.y = 1;
  pivot.add(weapon);
  f.actor.root.add(pivot);
  f.actor.clip = new AnimationClip("slash", 1, [
    new NumberKeyframeTrack(
      "SwordPivot.rotation[z]",
      [0, 0.5, 1],
      [Math.PI / 2, 0, Math.PI / 2],
    ),
  ]);
  cleanups.push(() => {
    weapon.geometry.dispose();
    weapon.material.dispose();
  });
  await f.scene.show({ version: 1, body: "male", layers: [] }, "slash");
  const bounds = f.game.fit.mock.lastCall?.[0];
  expect(bounds?.containsPoint(new Vector3(0, 3, 0))).toBe(true);
  expect(pivot.rotation.z).toBeCloseTo(Math.PI / 2);
  for (const time of [0.2, 0.5, 0.8]) {
    f.scene.setInspection({ direction: 2, playing: false, time });
    f.tick(1000 + time * 1000);
  }
  expect(f.game.fit).toHaveBeenCalledTimes(1);
  expect(f.errors).not.toHaveBeenCalled();
});

it("keeps equipment effects on the paused inspection clock, including backwards seeks", async () => {
  const f = await fixture(),
    geometry = new BoxGeometry(0.1, 0.4, 0.1),
    source = new MeshBasicMaterial(),
    flame = new Mesh(geometry, source);
  source.userData.characterFlame = { origin: [0, -0.2, 0], height: 0.4 };
  f.actor.root.add(flame);
  const release = configureCharacterFlames(f.actor.root),
    shader = {
      uniforms: {},
      vertexShader: "#include <project_vertex>",
      fragmentShader: "#include <color_fragment>",
    };
  cleanups.push(release, () => {
    geometry.dispose();
    source.dispose();
  });
  flame.material.onBeforeCompile(shader as never, {} as never);
  const clock = (shader.uniforms as Record<string, { value: number }>)
      .characterFlameSeconds!,
    defeat = (shader.uniforms as Record<string, { value: number }>)
      .characterFlameDefeat!;
  await f.scene.show({ version: 1, body: "male", layers: [] }, "walk");
  f.scene.setInspection({ direction: 2, playing: false, time: 0.7 });
  f.tick(1000);
  expect(clock.value).toBe(0.7);
  expect(f.frames.size).toBe(0);
  f.scene.setInspection({ direction: 2, playing: false, time: 0.2 });
  f.tick(1100);
  expect(clock.value).toBe(0.2);
  expect(defeat.value).toBe(0);
  await f.scene.show({ version: 1, body: "male", layers: [] }, "die");
  f.scene.setInspection({ direction: 2, playing: false, time: 0.9 });
  f.tick(1200);
  expect(defeat.value).toBeCloseTo(0.75);
  f.scene.setInspection({ direction: 2, playing: false, time: 0.2 });
  f.tick(1300);
  expect(defeat.value).toBeCloseTo(1 / 6);
});

it("shows landed equipment in a paused death inspection and restores its fitted socket when seeking backwards", async () => {
  const f = await fixture(),
    hand = new Bone(),
    socket = new Group(),
    geometry = new BoxGeometry(0.04, 1.4, 0.08),
    material = new MeshStandardMaterial(),
    weapon = new Mesh(geometry, material);
  f.actor.clip = f.actor.clip.clone();
  f.actor.clip.name = "die";
  hand.position.y = 1;
  f.actor.root.add(hand);
  hand.add(socket);
  socket.add(weapon);
  const release = configureCharacterEquipment(f.actor.root, [socket]);
  cleanups.push(release, () => {
    geometry.dispose();
    material.dispose();
  });
  await f.scene.show({ version: 1, body: "male", layers: [] }, "die");
  f.scene.setInspection({ direction: 2, playing: false, time: 1.2 });
  f.tick(1000);
  f.actor.root.updateMatrixWorld(true);
  const p = geometry.getAttribute("position"),
    v = new Vector3();
  let min = Infinity;
  for (let i = 0; i < p.count; i++)
    min = Math.min(min, v.fromBufferAttribute(p, i).applyMatrix4(weapon.matrixWorld).y);
  expect(min).toBeCloseTo(0.01, 5);
  expect(socket.parent).toBe(f.actor.root);
  expect(f.frames.size).toBe(0);
  f.scene.setInspection({ direction: 2, playing: false, time: 0.1 });
  f.tick(1100);
  expect(socket.parent).toBe(hand);
  expect(f.frames.size).toBe(0);
});

it("seeks backwards after a completed fall and stops frame callbacks for paused and reduced-motion inspection", async () => {
  const f = await fixture();
  await f.scene.show({ version: 1, body: "male", layers: [] }, "die");
  f.scene.setInspection({ direction: 2, playing: false, time: 1.2 });
  f.tick(1000);
  expect(f.actor.root.position.x).toBeCloseTo(1.2);
  f.scene.setInspection({ direction: 2, playing: false, time: 0.33 });
  f.tick(1100);
  expect(f.actor.root.position.x).toBeCloseTo(0.33);
  f.scene.setInspection({ direction: 2, playing: true, time: 0, origin: 0 });
  f.tick(1500);
  expect(f.actor.root.position.x).toBeCloseTo(1.2);
  expect(f.frames.size).toBe(0);
  f.scene.setInspection({ direction: 2, playing: true, time: 0.25, origin: 1000 });
  f.reduce();
  f.tick(1200);
  expect(f.actor.root.position.x).toBeCloseTo(0.25);
  expect(f.frames.size).toBe(0);
  f.scene.dispose();
  f.owner.abort();
  expect(f.actor.dispose).toHaveBeenCalledTimes(1);
  expect(f.game.dispose).toHaveBeenCalledTimes(1);
});

it("wraps inventory turns in either direction across all six facings", async () => {
  const f = await fixture();
  await f.scene.show({ version: 1, body: "male", layers: [] }, "stand");
  f.scene.rotate(-7);
  f.tick(1000);
  expect(f.actor.root.rotation.y).toBeCloseTo(-Math.PI / 3);
  f.scene.rotate(6);
  f.tick(1100);
  expect(f.actor.root.rotation.y).toBeCloseTo(-Math.PI / 3);
  f.scene.rotate(2);
  f.tick(1200);
  expect(f.actor.root.rotation.y).toBeCloseTo(Math.PI / 3);
});

it("holds rapid appearance edits and turns still, then resumes without continuously rendering the pause", async () => {
  vi.useFakeTimers();
  const f = await fixture();
  await f.scene.show({ version: 1, body: "male", layers: [] }, "walk");
  f.tick(1000);
  expect(f.actor.root.position.x).toBe(0);
  expect(f.frames.size).toBe(0);
  vi.advanceTimersByTime(200);
  await f.scene.show({ version: 1, body: "female", layers: [] }, "walk");
  f.tick(1200);
  vi.advanceTimersByTime(200);
  f.scene.rotate();
  f.tick(1400);
  expect(f.actor.root.rotation.y).toBeCloseTo(Math.PI / 3);
  expect(f.actor.root.position.x).toBe(0);
  expect(f.frames.size).toBe(0);
  vi.advanceTimersByTime(299);
  expect(f.frames.size).toBe(0);
  vi.advanceTimersByTime(1);
  expect(f.frames.size).toBe(1);
  f.tick(1700);
  f.tick(1800);
  expect(f.actor.root.position.x).toBeCloseTo(0.1);
  f.scene.rotate();
  f.tick(1900);
  expect(f.actor.root.position.x).toBeCloseTo(0.1);
  expect(f.frames.size).toBe(0);
  vi.advanceTimersByTime(300);
  f.tick(2200);
  expect(f.actor.root.position.x).toBeCloseTo(0.1);
  f.tick(2300);
  expect(f.actor.root.position.x).toBeCloseTo(0.2);
  f.reduce();
  f.scene.rotate();
  f.tick(2400);
  expect(f.actor.root.position.x).toBe(0);
  expect(f.frames.size).toBe(0);
  expect(f.errors).not.toHaveBeenCalled();
});

it("keeps a completed fall on its final pose throughout a turn", async () => {
  vi.useFakeTimers();
  const f = await fixture();
  await f.scene.show({ version: 1, body: "male", layers: [] }, "die");
  vi.advanceTimersByTime(300);
  for (let now = 1000; now <= 2300; now += 100) f.tick(now);
  expect(f.actor.root.position.x).toBeCloseTo(1.2);
  expect(f.frames.size).toBe(0);
  f.scene.rotate();
  f.tick(2400);
  expect(f.actor.root.rotation.y).toBeCloseTo(Math.PI / 3);
  expect(f.actor.root.position.x).toBeCloseTo(1.2);
  expect(f.frames.size).toBe(0);
  vi.advanceTimersByTime(300);
  f.tick(2700);
  expect(f.actor.root.position.x).toBeCloseTo(1.2);
  expect(f.frames.size).toBe(0);
  expect(f.errors).not.toHaveBeenCalled();
});

it("keeps explicit inspection running during an edit hold and cancels its pending wake on disposal", async () => {
  vi.useFakeTimers();
  const f = await fixture();
  await f.scene.show({ version: 1, body: "male", layers: [] }, "walk");
  f.scene.setInspection({ direction: 3, playing: true, time: 0, origin: 1000 });
  f.tick(1200);
  expect(f.actor.root.position.x).toBeCloseTo(0.2);
  expect(f.frames.size).toBe(1);
  f.scene.dispose();
  vi.advanceTimersByTime(1000);
  expect(f.frames.size).toBe(0);
  expect(f.actor.dispose).toHaveBeenCalledTimes(1);
  expect(f.game.dispose).toHaveBeenCalledTimes(1);
});

it("releases a superseded native model when it finishes loading", async () => {
  const f = await fixture(),
    oldActor = { ...f.actor, dispose: vi.fn() },
    pending = deferred<typeof oldActor>();
  f.load.mockImplementationOnce(
    () =>
      pending.promise as unknown as ReturnType<
        typeof appearances.loadCharacterModelAppearance
      >,
  );
  const old = f.scene.show({ version: 1, body: "male", layers: [] }, "walk");
  await f.scene.show({ version: 1, body: "female", layers: [] }, "walk");
  pending.resolve(oldActor);
  await old;
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.load.mock.lastCall?.[0].body).toBe("female");
  expect(oldActor.dispose).toHaveBeenCalledTimes(1);
  expect(f.actor.dispose).not.toHaveBeenCalled();
});

it("keeps face framing on the head through turning and pose edits, independent of oversized gear", async () => {
  const f = await fixture(),
    weapon = new Mesh(new BoxGeometry(50, 20, 1), new MeshStandardMaterial());
  f.actor.root.add(weapon);
  cleanups.push(() => {
    weapon.geometry.dispose();
    weapon.material.dispose();
  });
  await f.scene.show({ version: 1, body: "female", layers: [] }, "walk", "head");
  const bounds = f.game.fit.mock.lastCall?.[0];
  expect(bounds?.getSize(new Vector3()).y).toBeCloseTo(1.7 * 0.315);
  f.scene.setInspection({ direction: 3, playing: false, time: 0.7 });
  f.tick(1000);
  const center = f.actor.skeleton.bones[0]!.getWorldPosition(new Vector3());
  expect(f.game.controls.target.x).toBeCloseTo(center.x);
  expect(f.game.controls.target.y).toBeCloseTo(center.y + 1.7 * 0.023);
  f.scene.setInspection({ direction: 4, playing: false, time: 0.2 });
  f.tick(1100);
  f.actor.skeleton.bones[0]!.getWorldPosition(center);
  expect(f.game.controls.target.x).toBeCloseTo(center.x);
  expect(f.game.controls.target.z).toBeCloseTo(center.z);
  expect(f.game.fit).toHaveBeenCalledTimes(1);
  expect(f.errors).not.toHaveBeenCalled();
});

it("fits tall hair once and keeps face magnification stable through turns", async () => {
  const f = await fixture();
  const head = f.actor.skeleton.bones[0]!;
  const arm = new Bone();
  const geometry = new BufferGeometry();
  // Three hair tips with equal head weights in different slots and a higher
  // arm vertex whose unused first slot happens to name the head.
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 2.2, 0, 0.1, 2.2, 0, -0.1, 2.2, 0, 0, 3, 0], 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new Uint16BufferAttribute([0, 1, 1, 0, 1, 0, 0, 1], 2),
  );
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([0.8, 0.2, 0.2, 0.8, 0.2, 0, 0, 1], 2),
  );
  geometry.setAttribute(
    "skinIndex1",
    new Uint16BufferAttribute(new Uint16Array(16), 4),
  );
  const extra = new Float32BufferAttribute(new Float32Array(16), 4);
  extra.setW(2, 0.8);
  geometry.setAttribute("skinWeight1", extra);
  const hair = new SkinnedMesh(geometry, new MeshBasicMaterial());
  f.actor.root.add(hair, arm);
  f.actor.root.updateMatrixWorld(true);
  hair.bind(new Skeleton([head, arm]));
  const material = hair.material;
  cleanups.push(configureCharacterSkinning(hair));
  cleanups.push(() => {
    geometry.dispose();
    material.dispose();
    hair.skeleton.dispose();
  });
  const sample = vi.spyOn(hair, "getVertexPosition");
  await f.scene.show({ version: 1, body: "female", layers: [] }, "walk", "head");
  const bounds = f.game.fit.mock.lastCall?.[0];
  expect(bounds?.getSize(new Vector3()).y).toBeCloseTo(1.7 * 0.315);
  const y = bounds!.getCenter(new Vector3()).y;
  expect(y).toBeCloseTo(2.2 - 1.7 * (0.215 - 0.023));
  expect(sample.mock.calls.map(([vertex]) => vertex)).toEqual([0, 1, 2]);
  f.scene.setInspection({ direction: 3, playing: false, time: 0.6 });
  f.tick(1000);
  expect(f.game.controls.target.y).toBeCloseTo(y);
  expect(sample).toHaveBeenCalledTimes(3);
  expect(f.game.fit).toHaveBeenCalledTimes(1);
});

it("updates the projected height of a head crop without reloading the same outfit", async () => {
  const f = await fixture();
  f.game.detail = worldDetails("high", {});
  f.width(180);
  const setProjection = vi.fn();
  const portrait = vi.spyOn(fitted, "loadFittedPortrait").mockResolvedValue({
    ...f.actor,
    skeleton: new Skeleton(f.actor.skeleton.bones),
    sampleGarment: vi.fn(),
    setProjection,
  });
  await f.scene.show(resolveSpriteAppearance({ gender: "Female" }), "walk", "head");
  expect(setProjection).toHaveBeenLastCalledWith((180 * 1.25) / 0.315);
  f.width(320);
  f.game.setOnChange.mock.lastCall?.[0]();
  expect(setProjection).toHaveBeenLastCalledWith((320 * 1.25) / 0.315);
  expect(portrait).toHaveBeenCalledTimes(1);
});

it("loads an equipped walk portrait on the same fitted rig with the device cap", async () => {
  const f = await fixture();
  f.game.detail = worldDetails("low", {});
  f.width(240);
  const portrait = vi.spyOn(fitted, "loadFittedPortrait").mockResolvedValue({
    ...f.actor,
    skeleton: new Skeleton(f.actor.skeleton.bones),
    setProjection: vi.fn(),
    sampleGarment: vi.fn(),
  });
  const appearance = resolveSpriteAppearance({ gender: "Female" });
  await f.scene.show(appearance, "walk");
  expect(portrait.mock.lastCall?.slice(0, 3)).toEqual([appearance, "walk", "medium"]);
  expect(f.load).not.toHaveBeenCalled();
});

it("keeps bow and crossbow previews on the requested native motion", async () => {
  const f = await fixture();
  const portrait = vi.spyOn(fitted, "loadFittedPortrait").mockResolvedValue(undefined);
  const look = resolveSpriteAppearance({ gender: "Male" });
  for (const motion of ["shoot", "crossbow"] as const) {
    await f.scene.show(look, motion);
    expect(f.load.mock.lastCall?.[1]).toBe(motion);
  }
  expect(portrait).not.toHaveBeenCalled();
});

it.each([
  ["combat", "Unarmed"],
  ["punch", "Punch"],
  ["block", "Block"],
  ["spellcast", "Spellcast"],
  ["hurt", "Hurt"],
  ["throw", "Throw"],
] as const)(
  "previews fitted %s and releases it when the grip changes",
  async (animation, name) => {
    const f = await fixture();
    const dispose = vi.fn();
    const load = vi
      .spyOn(fitted, "loadFittedPortrait")
      .mockResolvedValueOnce({
        ...f.actor,
        clip: new AnimationClip(name, 1.9, []),
        skeleton: new Skeleton(f.actor.skeleton.bones),
        setProjection: vi.fn(),
        sampleGarment: vi.fn(),
        dispose,
      })
      .mockResolvedValueOnce(undefined);
    const look = resolveSpriteAppearance({ gender: "Male" });
    expect(await f.scene.show(look, animation)).toEqual({ duration: 1.9 });
    expect(load.mock.lastCall?.[1]).toBe(animation);
    expect(f.load).not.toHaveBeenCalled();
    const armed = {
      ...look,
      layers: [...look.layers, { profile: "katana", color: "black" }],
    };
    expect(await f.scene.show(armed, animation)).toEqual({ duration: 1.2 });
    expect(f.load.mock.lastCall?.slice(0, 2)).toEqual([armed, animation]);
    expect(dispose).toHaveBeenCalledTimes(1);
  },
);

it("applies the projected size and latest device cap before a portrait becomes visible", async () => {
  const f = await fixture(),
    old = { ...f.actor, dispose: vi.fn() },
    pending = deferred<typeof old>();
  f.width(240);
  f.game.detail = worldDetails("low", {});
  f.load.mockImplementationOnce(
    () =>
      pending.promise as unknown as ReturnType<
        typeof appearances.loadCharacterModelAppearance
      >,
  );
  const shown = f.scene.show({ version: 1, body: "male", layers: [] }, "walk");
  expect(f.load.mock.lastCall?.[3]?.detail).toBe("medium");
  const signal = f.load.mock.lastCall?.[2];
  f.width(48);
  f.game.setOnChange.mock.lastCall?.[0]();
  expect(signal?.aborted).toBeTrue();
  pending.resolve(old);
  expect(await shown).toEqual({ duration: 1.2 });
  expect(old.dispose).toHaveBeenCalledTimes(1);
  expect(f.load.mock.lastCall?.[3]?.detail).toBe("distant");
  expect(f.load).toHaveBeenCalledTimes(2);
  f.width(68);
  f.game.setOnChange.mock.lastCall?.[0]();
  expect(f.load).toHaveBeenCalledTimes(2);
  await f.scene.show({ version: 1, body: "male", layers: [] }, "walk", "head");
  expect(f.load.mock.lastCall?.[3]?.detail).toBe("medium");
});
it("keeps the posed portrait through a detail switch and cancels an unnecessary replacement", async () => {
  const f = await fixture();
  f.width(240);
  await f.scene.show({ version: 1, body: "male", layers: [] }, "walk");
  f.scene.setInspection({ direction: 3, playing: false, time: 0.69 });
  f.tick(1000);
  expect(f.actor.root.position.x).toBeCloseTo(0.69);
  const stale = { ...f.actor, dispose: vi.fn() },
    pending = deferred<typeof stale>();
  f.load.mockImplementationOnce(
    () =>
      pending.promise as unknown as ReturnType<
        typeof appearances.loadCharacterModelAppearance
      >,
  );
  f.game.detail = worldDetails("low", {});
  f.game.setOnChange.mock.lastCall?.[0]();
  expect(f.actor.dispose).not.toHaveBeenCalled();
  f.game.detail = worldDetails("high", {});
  f.game.setOnChange.mock.lastCall?.[0]();
  pending.resolve(stale);
  await Promise.resolve();
  await Promise.resolve();
  expect(stale.dispose).toHaveBeenCalledTimes(1);
  expect(f.actor.dispose).not.toHaveBeenCalled();
  expect(f.load).toHaveBeenCalledTimes(2);
  const replacement = { ...f.actor, root: f.actor.root.clone(true), dispose: vi.fn() };
  f.load.mockResolvedValueOnce(
    replacement as unknown as Awaited<
      ReturnType<typeof appearances.loadCharacterModelAppearance>
    >,
  );
  f.game.detail = worldDetails("high", { models: "distant" });
  f.game.setOnChange.mock.lastCall?.[0]();
  await Promise.resolve();
  await Promise.resolve();
  expect(f.load.mock.lastCall?.[3]?.detail).toBe("distant");
  expect(f.actor.dispose).toHaveBeenCalledTimes(1);
  expect(replacement.root.position.x).toBeCloseTo(0.69);
  expect(replacement.root.rotation.y).toBeCloseTo(Math.PI / 3);
  expect(f.errors).not.toHaveBeenCalled();
});
