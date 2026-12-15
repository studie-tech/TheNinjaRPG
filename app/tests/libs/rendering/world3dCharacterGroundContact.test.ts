import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Group,
  LoopOnce,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { acquireCharacterModelAnimation } from "@/libs/rendering/world3d/characterAnimation";
import {
  composeCharacterGroundMotion,
  configureCharacterGroundContact,
  readCharacterGroundContact,
} from "@/libs/rendering/world3d/characterGroundContact";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { nativeCharacterAnimations } from "../../setup/nativeCharacterModel";

afterEach(() => vi.restoreAllMocks());

const source = "e".repeat(64);
const fixture = (times = [0, 0.5, 1], heights = [0, 0.04, 0.02]) => {
  const scene = new Group();
  scene.userData.characterGroundContact = {
    version: 1,
    motions: { die: [{ source, times, heights }] },
  };
  const model = { scene } as unknown as GLTF;
  return { model, contact: readCharacterGroundContact(model)! };
};

it("keeps world placement fixed while the whole outfit follows the clearance envelope", () => {
  const root = new Group(),
    body = new Group(),
    armour = new Group();
  root.position.set(12, 3, -8);
  body.position.y = -0.02;
  armour.position.y = -0.03;
  root.add(body, armour);
  configureCharacterGroundContact(root);
  const base = new AnimationClip("die", 1, []),
    contact = fixture().contact;
  const clip = composeCharacterGroundMotion(base, source, [contact]);
  const mixer = new AnimationMixer(root),
    action = mixer.clipAction(clip);
  action.setLoop(LoopOnce, 1).play();
  mixer.setTime(0.5);
  root.updateMatrixWorld(true);
  expect(root.position.toArray()).toEqual([12, 3, -8]);
  expect(body.getWorldPosition(new Vector3()).y).toBeCloseTo(3.02);
  expect(armour.getWorldPosition(new Vector3()).y).toBeCloseTo(3.01);
  expect(base.tracks).toHaveLength(0);
  expect(composeCharacterGroundMotion(base, source, [contact, contact])).toBe(clip);
  mixer.stopAllAction();
  root.updateMatrixWorld(true);
  expect(armour.getWorldPosition(new Vector3()).y).toBeCloseTo(2.97);
  mixer.uncacheRoot(root);
});

it("bounds crossing piece clearances without adding their heights or rescanning geometry", () => {
  const first = fixture([0, 0.5, 1], [0, 0.04, 0.01]).contact;
  const second = fixture([0, 0.25, 1], [0, 0.02, 0.06]).contact;
  const base = new AnimationClip("die", 1, []);
  const clip = composeCharacterGroundMotion(base, source, [first, second]);
  expect(Array.from(clip.tracks[0]!.times)).toEqual([0, 0.25, 0.5, 1]);
  expect(Array.from(clip.tracks[0]!.values)).toEqual(
    [0, 0.02, 0.04, 0.06].map(Math.fround),
  );
  expect(composeCharacterGroundMotion(base, source, [first, second])).toBe(clip);
  expect(
    composeCharacterGroundMotion(new AnimationClip("walk", 1, []), source, [first])
      .tracks,
  ).toHaveLength(0);
  expect(composeCharacterGroundMotion(base, source)).toBe(base);
});

it("rebinds a cached motion to new geometry and removes obsolete clearance tracks", () => {
  const first = fixture([0, 1], [0, 0.02]).contact,
    second = fixture([0, 1], [0, 0.04]).contact,
    base = new AnimationClip("die", 1, []),
    old = composeCharacterGroundMotion(base, source, [first]),
    fitted = composeCharacterGroundMotion(old, source, [second]),
    cleared = composeCharacterGroundMotion(fitted, source);
  expect(fitted.tracks).toHaveLength(1);
  expect(fitted.tracks[0]!.values.at(-1)).toBe(Math.fround(0.04));
  expect(old.tracks[0]!.values.at(-1)).toBe(Math.fround(0.02));
  expect(cleared.tracks).toHaveLength(0);
  expect(composeCharacterGroundMotion(fitted, source)).toBe(cleared);
});

it.each(["male", "female"] as const)(
  "keeps lazy %s motions on the same baked-contact path",
  async (body) => {
    const release = vi.fn(),
      motions = nativeCharacterAnimations(),
      contact = fixture().contact;
    vi.spyOn(media, "acquireModelMedia").mockReturnValue({
      resource: Promise.resolve({
        animations: [new AnimationClip("die", 1, [])],
      } as unknown as GLTF),
      release,
    });
    const lease = acquireCharacterModelAnimation(body, "die", {
      motions,
      cloth: [],
      contacts: [contact],
    });
    const clip = await lease.resource;
    expect(clip.tracks[0]?.name).toBe("character_ground_contact.position[y]");
    lease.release();
    expect(release).toHaveBeenCalledTimes(1);
  },
);

it("rejects stale motion bakes, invalid durations and reserved node collisions", () => {
  const contact = fixture().contact;
  expect(() =>
    composeCharacterGroundMotion(new AnimationClip("die", 1, []), "a".repeat(64), [
      contact,
    ]),
  ).toThrow("does not match");
  expect(() =>
    composeCharacterGroundMotion(new AnimationClip("die", 2, []), source, [contact]),
  ).toThrow("does not match");
  const root = new Group(),
    child = new Group();
  child.name = "character_ground_contact";
  root.add(child);
  expect(() => configureCharacterGroundContact(root)).toThrow("reserved");
});

it("validates media metadata before caching it and shares unchanged lease inspection", () => {
  const f = fixture();
  expect(readCharacterGroundContact(f.model)).toBe(f.contact);
  expect(
    readCharacterGroundContact({ scene: new Group() } as unknown as GLTF),
  ).toBeUndefined();
  for (const curve of [
    { source, times: [0, 0.5, 0.5], heights: [0, 0.01, 0.02] },
    { source, times: [0, 1], heights: [0, -0.01] },
    { source, times: [0, 1], heights: [0, Infinity] },
    { source, times: [0, 1], heights: [0, 0.6] },
    { source, times: [0, 1], heights: [0] },
    { source, times: [0, 0.5, 0.500000001, 1], heights: [0, 0.01, 0.02, 0] },
  ]) {
    const scene = new Group();
    scene.userData.characterGroundContact = { version: 1, motions: { die: [curve] } };
    expect(() => readCharacterGroundContact({ scene } as unknown as GLTF)).toThrow();
  }
  const loop = new Group();
  loop.userData.characterGroundContact = {
    version: 1,
    motions: { walk: [{ source, times: [0, 1], heights: [0, 0.03] }] },
  };
  expect(() => readCharacterGroundContact({ scene: loop } as unknown as GLTF)).toThrow(
    "starting height",
  );
});

it("eases the neck into a fitted fall and restores its authored track across detail changes", () => {
  const turn = fixture().contact;
  const curve = turn.motions.die?.[0];
  if (!curve) throw Error("Missing fall");
  curve.neckTurn = { rotation: [0, 0.4, 0], start: 0.5, end: 0.9 };
  const neck = new QuaternionKeyframeTrack(
    "neck_01.quaternion",
    [0, 1],
    [0, 0, 0, 1, 0, 0, 0, 1],
  );
  const body = new AnimationClip("die", 1, [neck]);
  const fitted = composeCharacterGroundMotion(body, source, [turn]);
  const sample = (clip: AnimationClip, t: number) => {
    const track = clip.tracks.find((track) => track.name === neck.name);
    if (!(track instanceof QuaternionKeyframeTrack)) throw Error("Missing neck");
    return new Quaternion()
      .fromArray(track.InterpolantFactoryMethodLinear().evaluate(t))
      .angleTo(new Quaternion());
  };
  expect(sample(fitted, 0.4)).toBeCloseTo(0);
  expect(sample(fitted, 0.7)).toBeCloseTo(0.2);
  expect(sample(fitted, 1)).toBeCloseTo(0.4);
  expect(composeCharacterGroundMotion(fitted, source, [turn])).toBe(fitted);
  expect(composeCharacterGroundMotion(fitted, source)).toBe(body);
  expect(
    sample(composeCharacterGroundMotion(fitted, source, [fixture().contact]), 1),
  ).toBeCloseTo(0);
  expect(sample(body, 1)).toBeCloseTo(0);
  expect(() =>
    composeCharacterGroundMotion(new AnimationClip("die", 1, []), source, [turn]),
  ).toThrow("neck");
});

it("accepts bounded neck adjustments only for the fall", () => {
  const read = (name: string, amount: number, start: number, end: number) => {
    const scene = new Group();
    scene.userData.characterGroundContact = {
      version: 1,
      motions: {
        [name]: [
          {
            source,
            times: [0, 1],
            heights: [0.01, 0.01],
            neckTurn: { rotation: [amount, 0, 0], start, end },
          },
        ],
      },
    };
    return readCharacterGroundContact({ scene } as unknown as GLTF);
  };
  expect(read("die", 0.35, 0.4, 0.7)?.motions.die?.[0]?.neckTurn).toBeDefined();
  expect(() => read("die", 1, 0.4, 0.7)).toThrow();
  expect(() => read("die", 0.35, 0.5, 0.5)).toThrow();
  expect(() => read("walk", 0.35, 0.4, 0.7)).toThrow();
});
