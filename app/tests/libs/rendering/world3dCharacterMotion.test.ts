import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  NumberKeyframeTrack,
  Skeleton,
  Vector3,
} from "three";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import * as animations from "@/libs/rendering/world3d/characterAnimation";
import * as appearances from "@/libs/rendering/world3d/characterAppearance";
import { configureCharacterCloth } from "@/libs/rendering/world3d/characterCloth";
import { configureCharacterEquipment } from "@/libs/rendering/world3d/characterEquipment";
import * as flames from "@/libs/rendering/world3d/characterFlames";
import {
  composeCharacterGroundMotion,
  configureCharacterGroundContact,
} from "@/libs/rendering/world3d/characterGroundContact";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { travelStride } from "@/libs/rendering/world3d/characterWalk";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { CharacterAnimationName } from "@/validators/characterSprites";
import { deferred } from "../../setup/deferred";
import { nativeCharacterAnimations } from "../../setup/nativeCharacterModel";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const dispose of cleanups.splice(0)) dispose();
  vi.restoreAllMocks();
});
const clip = (name: CharacterAnimationName) =>
  new AnimationClip(name, 1, [new NumberKeyframeTrack(".position[x]", [0, 1], [0, 2])]);
const alternate = (animation: CharacterAnimationName) =>
  animation === "shoot" || animation === "crossbow";
const model = (animation: CharacterAnimationName, detail?: CharacterModelDetail) => {
  const root = new Group(),
    skeleton = new Skeleton();
  return {
    root,
    skeleton,
    clip: clip(animation),
    matchesDetail: (next: CharacterModelDetail) => !detail || next === detail,
    matchesAnimationLayout: (next: CharacterAnimationName) =>
      alternate(next) === alternate(animation),
    dispose: vi.fn(() => {
      root.removeFromParent();
      skeleton.dispose();
    }),
  };
};
const fixture = () => {
  const controller = new AbortController();
  cleanups.push(() => controller.abort());
  const loaded: ReturnType<typeof model>[] = [],
    released: ReturnType<typeof vi.fn>[] = [];
  const load = vi
    .spyOn(appearances, "loadCharacterModelAppearance")
    .mockImplementation(async (_appearance, animation) => {
      const result = model(animation);
      loaded.push(result);
      return result;
    });
  const motion = vi
    .spyOn(animations, "acquireCharacterModelAnimation")
    .mockImplementation((_body, animation) => {
      const release = vi.fn();
      released.push(release);
      return { resource: Promise.resolve(clip(animation)), release };
    });
  const options = {
    appearance: resolveSpriteAppearance({}),
    animation: "combat" as const,
    signal: controller.signal,
    invalidate: vi.fn(),
    onError: vi.fn(),
  };
  return { options, controller, loaded, released, load, motion };
};

it("keeps custom body motions when preparing later actions", async () => {
  const f = fixture(),
    sources = nativeCharacterAnimations();
  f.load.mockResolvedValueOnce({ ...model("combat"), animationSources: sources });
  const actor = await createCharacterModelMotion(f.options);
  try {
    await actor.prepare("walk");
    await actor.prepare("slash");
    expect(f.motion).toHaveBeenCalledWith(f.options.appearance.body, "walk", sources);
    expect(f.motion).toHaveBeenCalledWith(f.options.appearance.body, "slash", sources);
    expect(actor.readyFor("walk")).toBe(true);
    expect(actor.readyFor("slash")).toBe(true);
  } finally {
    actor.dispose();
  }
});

it("samples the new equipment motion after a physical-grip layout change", async () => {
  const f = fixture(),
    actor = await createCharacterModelMotion(f.options),
    sources = nativeCharacterAnimations(),
    bow = { ...model("shoot"), animationSources: sources };
  f.load.mockResolvedValueOnce(bow);
  f.motion.mockImplementation((_body, animation, selected) => ({
    resource: Promise.resolve(
      selected === sources
        ? new AnimationClip(animation, 2, [
            new NumberKeyframeTrack(".position[x]", [0, 2], [0, 6]),
          ])
        : clip(animation),
    ),
    release: vi.fn(),
  }));
  try {
    await actor.prepare("shoot");
    expect(actor.readyFor("shoot")).toBe(true);
    expect(actor.duration("shoot")).toBe(2);
    expect(actor.render("shoot", 0.4, false)).toBe(true);
    expect(actor.root.children).toEqual([bow.root]);
    expect(bow.root.position.x).toBeCloseTo(1.2, 6);
  } finally {
    actor.dispose();
  }
});

it("keeps one rig across ordinary motions and samples backwards after a clamped one-shot", async () => {
  const f = fixture(),
    actor = await createCharacterModelMotion(f.options),
    effects = vi.spyOn(flames, "sampleCharacterFlames");
  await Promise.all([
    actor.prepare("walk"),
    actor.prepare("slash"),
    actor.prepare("die"),
  ]);
  const original = f.loaded[0]!;
  expect(f.load).toHaveBeenCalledTimes(1);
  for (let frame = 0; frame < 60; frame++) actor.render("walk", frame / 60);
  actor.render("slash", 0.8, false);
  expect(original.root.position.x).toBeCloseTo(1.6, 6);
  actor.render("die", 1.2, false);
  expect(original.root.position.x).toBeCloseTo(2, 6);
  expect(effects).toHaveBeenLastCalledWith(original.root, 1.2, 1);
  actor.render("die", 0.2, false);
  expect(original.root.position.x).toBeCloseTo(0.4, 6);
  expect(effects).toHaveBeenLastCalledWith(original.root, 0.2, 0.2);
  actor.render("walk", 0.1);
  expect(effects).toHaveBeenLastCalledWith(original.root, 0.1, 0);
  expect(actor.root.children).toEqual([original.root]);
  expect(actor.readyFor("slash")).toBe(true);
  expect(actor.duration("slash")).toBe(1);
  actor.dispose();
  actor.dispose();
  expect(original.dispose).toHaveBeenCalledTimes(1);
  for (const release of f.released) expect(release).toHaveBeenCalledTimes(1);
});

it("retains repeated still poses and clamped falls while effect clocks and replay seeks remain independent", async () => {
  const f = fixture(),
    actor = await createCharacterModelMotion(f.options);
  cleanups.push(actor.dispose);
  await Promise.all([actor.prepare("walk"), actor.prepare("die")]);
  const sample = vi.spyOn(AnimationMixer.prototype, "setTime"),
    effects = vi.spyOn(flames, "sampleCharacterFlames"),
    root = f.loaded[0]!.root;
  for (let frame = 0; frame < 60; frame++) actor.render("walk", 0);
  expect(root.position.x).toBe(0);
  expect(sample).toHaveBeenCalledTimes(1);
  expect(effects).toHaveBeenCalledTimes(60);
  for (const time of [1, 1.1, 1.5, 2]) actor.render("die", time, false);
  expect(root.position.x).toBe(2);
  expect(sample).toHaveBeenCalledTimes(2);
  expect(effects).toHaveBeenLastCalledWith(root, 2, 1);
  actor.render("die", 0.3, false);
  expect(root.position.x).toBeCloseTo(0.6, 6);
  expect(effects).toHaveBeenLastCalledWith(root, 0.3, 0.3);
  actor.render("walk", 0);
  expect(root.position.x).toBe(0);
  actor.render("walk", 0.25);
  expect(root.position.x).toBeCloseTo(0.5, 6);
  actor.render("walk", 1.25);
  expect(root.position.x).toBeCloseTo(0.5, 6);
  expect(sample).toHaveBeenCalledTimes(5);
});

it("settles held equipment on the actor ground during death and restores it when replay returns to walking", async () => {
  const f = fixture(),
    actor = await createCharacterModelMotion(f.options),
    source = f.loaded[0]!;
  const hand = new Bone(),
    socket = new Group(),
    geometry = new BoxGeometry(0.04, 1.4, 0.08),
    material = new MeshStandardMaterial(),
    weapon = new Mesh(geometry, material);
  hand.position.y = 1;
  source.root.add(hand);
  hand.add(socket);
  socket.add(weapon);
  const release = configureCharacterEquipment(source.root, [socket]);
  cleanups.push(actor.dispose, release, () => {
    geometry.dispose();
    material.dispose();
  });
  await Promise.all([actor.prepare("die"), actor.prepare("walk")]);
  actor.render("die", 1.2, false);
  actor.root.updateMatrixWorld(true);
  const positions = geometry.getAttribute("position"),
    point = new Vector3();
  let min = Infinity;
  for (let i = 0; i < positions.count; i++)
    min = Math.min(
      min,
      point.fromBufferAttribute(positions, i).applyMatrix4(weapon.matrixWorld).y,
    );
  expect(min).toBeCloseTo(0.01, 5);
  expect(socket.parent).toBe(source.root);
  actor.render("die", 1.1, true);
  expect(socket.parent).toBe(hand);
  actor.render("die", 1.8, true);
  expect(socket.parent).toBe(source.root);
  actor.render("walk", 0.1);
  actor.root.updateMatrixWorld(true);
  expect(socket.parent).toBe(hand);
  expect(socket.position.toArray()).toEqual([0, 0, 0]);
});

it("retains the visible outfit until a different physical grip is ready, then reuses both layouts", async () => {
  const f = fixture(),
    actor = await createCharacterModelMotion(f.options),
    waiting = deferred<ReturnType<typeof model>>(),
    original = f.loaded[0]!;
  f.load.mockImplementationOnce(() => waiting.promise);
  const pending = actor.prepare("shoot");
  expect(actor.render("shoot", 0.2, false)).toBe(false);
  expect(actor.root.children).toEqual([original.root]);
  expect(original.dispose).not.toHaveBeenCalled();
  const bow = model("shoot");
  waiting.resolve(bow);
  await pending;
  expect(actor.readyFor("shoot")).toBe(true);
  actor.render("shoot", 0.2, false);
  expect(actor.root.children).toEqual([bow.root]);
  await actor.prepare("walk");
  actor.render("walk", 0.2);
  expect(actor.root.children).toEqual([original.root]);
  actor.render("shoot", 0.4, false);
  expect(actor.root.children).toEqual([bow.root]);
  expect(f.load).toHaveBeenCalledTimes(2);
  actor.dispose();
  expect(original.dispose).toHaveBeenCalledTimes(1);
  expect(bow.dispose).toHaveBeenCalledTimes(1);
});

it("settles a failed optional clip without hiding the actor, stalling cues or starting a request loop", async () => {
  const f = fixture(),
    actor = await createCharacterModelMotion(f.options),
    release = vi.fn();
  f.motion.mockImplementationOnce(() => ({
    resource: Promise.reject(new Error("Missing motion")),
    release,
  }));
  await actor.prepare("slash");
  expect(actor.readyFor("slash")).toBe(true);
  expect(actor.duration("slash")).toBe(0);
  for (let frame = 0; frame < 60; frame++)
    expect(actor.render("slash", frame / 60, false)).toBe(false);
  expect(f.motion).toHaveBeenCalledTimes(2);
  expect(f.options.onError).toHaveBeenCalledTimes(1);
  expect(actor.root.children).toEqual([f.loaded[0]!.root]);
  expect(release).toHaveBeenCalledTimes(1);
});

it("disposes a late grip after cancellation without swapping it onto the field", async () => {
  const f = fixture(),
    actor = await createCharacterModelMotion(f.options),
    waiting = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => waiting.promise);
  const pending = actor.prepare("shoot"),
    signal = f.load.mock.calls.at(-1)![2];
  f.controller.abort();
  expect(signal.aborted).toBe(true);
  const late = model("shoot");
  waiting.resolve(late);
  await pending;
  expect(late.dispose).toHaveBeenCalledTimes(1);
  expect(actor.root.children).toHaveLength(0);
  expect(actor.readyFor("combat")).toBe(false);
  for (const release of f.released) expect(release).toHaveBeenCalledTimes(1);
});

it("keeps animation time and a visible fallback while a new geometry tier loads", async () => {
  const f = fixture();
  f.load.mockImplementation(async (_, animation, _signal, options) => {
    const result = model(animation, options?.detail ?? "full");
    f.loaded.push(result);
    return result;
  });
  const actor = await createCharacterModelMotion(f.options),
    original = f.loaded[0]!,
    waiting = deferred<ReturnType<typeof model>>();
  actor.render("combat", 0.1);
  f.load.mockImplementationOnce(() => waiting.promise);
  actor.setDetail("distant");
  const pending = actor.prepare("combat");
  expect(actor.currentDetail()).toBe("full");
  for (let frame = 0; frame < 5; frame++) actor.render("combat", 0.2);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(actor.root.children).toEqual([original.root]);
  expect(original.root.position.x).toBeCloseTo(0.4);
  const lower = model("combat", "distant");
  waiting.resolve(lower);
  await pending;
  expect(actor.currentDetail()).toBe("full");
  actor.render("combat", 0.3);
  expect(actor.currentDetail()).toBe("distant");
  expect(actor.root.children).toEqual([lower.root]);
  expect(lower.root.position.x).toBeCloseTo(0.6);
  actor.setDetail("full");
  actor.render("combat", 0.4);
  expect(actor.root.children).toEqual([original.root]);
  expect(f.load).toHaveBeenCalledTimes(2);
  actor.dispose();
  expect(lower.dispose).toHaveBeenCalledTimes(1);
  expect(original.dispose).toHaveBeenCalledTimes(1);
});

it("keeps prepared walking cloth on the requested tier after zooming while idle", async () => {
  const f = fixture();
  f.load.mockImplementation(async (_, animation, _signal, options) => {
    const result = model(animation, options?.detail ?? "full"),
      cape = new Bone();
    cape.name = "cloth_cape_tail";
    cape.userData.characterCloth = { length: 0.6, collideWithBody: true };
    result.root.add(cape);
    cleanups.push(configureCharacterCloth(result.root, [cape]));
    return {
      ...result,
      animationSources: {
        motions: nativeCharacterAnimations(),
        cloth: [],
        movement: { body: "male" as const, left: false, right: false, clips: [] },
      },
    };
  });
  const actor = await createCharacterModelMotion({
    ...f.options,
    animation: "idle",
    travel: true,
  });
  await actor.prepare("walk");
  actor.setDetail("distant");
  await actor.prepare("idle");
  expect(actor.render("idle", 0.1)).toBe(true);
  expect(actor.currentDetail()).toBe("distant");
  expect(actor.render("walk", 0.2)).toBe(true);
  expect(actor.currentDetail()).toBe("distant");
  expect(actor.render("walk", 0.3, true, travelStride(4.425))).toBe(true);
  expect(actor.currentDetail()).toBe("distant");
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.options.onError).not.toHaveBeenCalled();
});

it("keeps the queued grip ahead of a detail upgrade for the waiting pose", async () => {
  const f = fixture();
  f.load.mockResolvedValueOnce(model("combat", "full"));
  const actor = await createCharacterModelMotion(f.options);
  const waiting = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => waiting.promise);
  actor.setDetail("distant");
  const pending = actor.prepare("shoot");
  for (let frame = 0; frame < 5; frame++)
    expect(actor.render("combat", frame / 10)).toBe(true);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(actor.readyFor("shoot")).toBe(false);
  const bow = model("shoot", "distant");
  waiting.resolve(bow);
  await pending;
  expect(actor.readyFor("shoot")).toBe(true);
  expect(actor.render("shoot", 0.25, false)).toBe(true);
  expect(actor.root.children).toEqual([bow.root]);
  expect(bow.root.position.x).toBeCloseTo(0.5);
  actor.dispose();
});

it("keeps a shared fall aligned with the visible outfit when zooming and seeking", async () => {
  const f = fixture();
  const motions = nativeCharacterAnimations();
  f.load.mockImplementation(async (_, animation, _signal, options) => {
    const detail = options?.detail ?? "full";
    const actor = model(animation, detail);
    actor.root.add(new Group());
    configureCharacterGroundContact(actor.root);
    const height = detail === "full" ? 0.02 : 0.04;
    const contacts =
      detail === "medium"
        ? []
        : [
            {
              version: 1 as const,
              motions: {
                die: [
                  { source: motions.die.sha256, times: [0, 1], heights: [0, height] },
                ],
              },
            },
          ];
    return { ...actor, animationSources: { motions, cloth: [], contacts } };
  });
  f.motion.mockImplementation((_body, name, source) => ({
    resource: Promise.resolve(
      composeCharacterGroundMotion(
        clip(name),
        motions.die.sha256,
        source && "motions" in source ? source.contacts : [],
      ),
    ),
    release: vi.fn(),
  }));
  const actor = await createCharacterModelMotion({ ...f.options, animation: "die" });
  const check = (phase: number, height: number) => {
    expect(actor.render("die", phase, false)).toBe(true);
    expect(actor.root.children[0]?.children[0]?.position.y).toBeCloseTo(height, 5);
  };
  check(1, 0.02);
  actor.setDetail("distant");
  await actor.prepare("die");
  check(1, 0.04);
  check(0.5, 0.02);
  actor.setDetail("full");
  check(0.5, 0.01);
  actor.setDetail("medium");
  await actor.prepare("die");
  check(1, 0);
  expect(f.motion).toHaveBeenCalledTimes(1);
});

it("backs off unavailable detail without stopping the ready animation", async () => {
  const f = fixture();
  f.load.mockResolvedValueOnce(model("combat", "full"));
  const actor = await createCharacterModelMotion(f.options);
  f.load.mockRejectedValueOnce(new Error("Missing reduced geometry"));
  actor.setDetail("distant");
  await actor.prepare("combat");
  for (let frame = 0; frame < 60; frame++)
    expect(actor.render("combat", frame / 60)).toBe(true);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.options.onError).toHaveBeenCalledTimes(1);
  expect(actor.hasMissingAnimations()).toBe(false);
  expect(actor.readyFor("combat")).toBe(true);
});

it("disposes superseded detail and bounds retained geometry across tier changes", async () => {
  const f = fixture();
  f.load.mockResolvedValueOnce(model("combat", "full"));
  const actor = await createCharacterModelMotion(f.options),
    waiting = deferred<ReturnType<typeof model>>();
  f.load.mockImplementationOnce(() => waiting.promise);
  actor.setDetail("distant");
  const pending = actor.prepare("combat");
  const signal = f.load.mock.calls.at(-1)![2];
  actor.setDetail("medium");
  expect(signal.aborted).toBe(true);
  const late = model("combat", "distant");
  waiting.resolve(late);
  await pending;
  expect(late.dispose).toHaveBeenCalledTimes(1);
  const medium = model("combat", "medium"),
    distant = model("combat", "distant");
  f.load.mockResolvedValueOnce(medium);
  await actor.prepare("combat");
  actor.render("combat", 0.1);
  f.load.mockResolvedValueOnce(distant);
  actor.setDetail("distant");
  await actor.prepare("combat");
  actor.render("combat", 0.2);
  actor.dispose();
  expect(medium.dispose).toHaveBeenCalledTimes(1);
  expect(distant.dispose).toHaveBeenCalledTimes(1);
});

it.each(["male", "female"] as const)(
  "keeps %s punch contact available with combat footwork",
  async (body) => {
    const f = fixture();
    f.load.mockResolvedValueOnce({
      ...model("combat"),
      animationSources: {
        motions: nativeCharacterAnimations(),
        cloth: [],
        contacts: [],
        movement: { body, left: false, right: false, clips: [] },
      },
    });
    const actor = await createCharacterModelMotion({
      ...f.options,
      travel: true,
      animation: "combat",
    });
    expect(actor.punchContact?.y).toBeCloseTo(body === "male" ? 1.295 : 1.227);
    expect(actor.punchContact?.z).toBeCloseTo(body === "male" ? 0.869 : 0.795);
    actor.dispose();
  },
);

it("blends aligned footfalls through a change in speed, including a held phase and a return to a single gait", async () => {
  const f = fixture();
  const movement = {
    body: "male" as const,
    left: false,
    right: false,
    clips: ["jog", "sprint"].map(
      (name, i) =>
        new AnimationClip(name, 0.5, [
          new NumberKeyframeTrack(".position[x]", [0, 0.5], [0, 4 + i * 2]),
        ]),
    ),
  };
  f.load.mockResolvedValueOnce({
    ...model("walk"),
    animationSources: {
      motions: nativeCharacterAnimations(),
      cloth: [],
      contacts: [],
      movement,
    },
  });
  const actor = await createCharacterModelMotion({
    ...f.options,
    travel: true,
    animation: "walk",
  });
  const sample = (speed: number, phase = 0.5) => {
    expect(actor.render("walk", phase, true, travelStride(speed))).toBe(true);
    return actor.root.children[0]?.position.x;
  };
  expect(sample(1)).toBeCloseTo(1);
  expect(sample(2.25)).toBeCloseTo(1.5);
  expect(actor.root.children[0]?.position.y).toBeCloseTo(0.0075, 5);
  sample(2.25, 0.15);
  expect(actor.root.children[0]?.position.y).toBeCloseTo(0.0075, 5);
  sample(2.25);
  expect(sample(2.9)).toBeGreaterThan(1.9);
  expect(sample(3.6)).toBeCloseTo(2);
  expect(actor.root.children[0]?.position.y).toBe(0);
  expect(sample(4.425)).toBeCloseTo(2.5);
  expect(actor.root.children[0]?.position.y).toBeCloseTo(0.0022, 5);
  expect(sample(5.15)).toBeCloseTo(3);
  expect(actor.root.children[0]?.position.y).toBe(0);
  expect(sample(2.25, 1.25)).toBeCloseTo(0.75);
  expect(sample(1)).toBeCloseTo(1);
  actor.dispose();
});
