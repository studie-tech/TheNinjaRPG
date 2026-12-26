import { afterEach, expect, it, vi } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Frustum,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  NumberKeyframeTrack,
  QuaternionKeyframeTrack,
  Skeleton,
  SkinnedMesh,
  Vector3,
  VectorKeyframeTrack,
} from "three";
import { fittedPortraitClip } from "@/libs/rendering/world3d/fittedAppearance";
import * as archery from "@/libs/rendering/world3d/fittedArchery";
import bowClips from "@/libs/rendering/world3d/fittedArchery.json";
import type { FittedAttachment } from "@/libs/rendering/world3d/fittedAttachment";
import blades from "@/libs/rendering/world3d/fittedBlades.json";
import actions from "@/libs/rendering/world3d/fittedCasters.json";
import chops from "@/libs/rendering/world3d/fittedChops.json";
import { canShootBow, unarmedGuard } from "@/libs/rendering/world3d/fittedCombatLoader";
import { createFittedCombatMotion } from "@/libs/rendering/world3d/fittedCombatMotion";
import falls from "@/libs/rendering/world3d/fittedFalls.json";
import {
  fitsCombatOutfit,
  prepareCombatOutfit,
} from "@/libs/rendering/world3d/fittedGuard";
import kicks from "@/libs/rendering/world3d/fittedKicks.json";
import * as fitted from "@/libs/rendering/world3d/fittedLook";
import {
  kickContact,
  kickCounter,
  kickLength,
  planKick,
} from "@/libs/rendering/world3d/fittedLowKick";
import punches from "@/libs/rendering/world3d/fittedPunches.json";
import {
  bindArcherFall,
  bindBackFall,
  bindFieldScarf,
  bindPackFall,
  bindSocketFall,
  bindTrain,
} from "@/libs/rendering/world3d/fittedStow";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";
import {
  createTravelRig,
  fittedStrideLengths,
  fittedStridePhase,
} from "@/libs/rendering/world3d/travelRig";
import type { SpriteAppearance } from "@/validators/characterSprites";

afterEach(() => vi.restoreAllMocks());

const fixture = () => {
  const scene = new Group();
  const hips = new Bone();
  hips.name = "Hips";
  scene.add(hips);
  const clip = (name: string, duration: number, offset: number) =>
    new AnimationClip(name, duration, [
      new NumberKeyframeTrack("Hips.position[x]", [0, duration], [offset, offset + 1]),
    ]);
  const model = {
    scene,
    skeleton: new Skeleton([hips]),
    animations: [
      clip("Idle", 2, 1),
      clip("Walk", 1, 2),
      clip("Run", 0.75, 3),
      clip("Sprint", 0.5, 4),
      clip("CastIdle", 1.5, 5),
      clip("Spellcast", 0.22 + 80 / 30 + 0.3, 6),
      clip("Hurt", 0.8, 7),
      clip("Punch", 32 / 30, 8),
      clip("Block", 1.9, 9),
      clip("Die", 3, 10),
    ],
    drape: undefined,
    groundEffect: undefined,
    flexibleWeapon: undefined,
    stowedKnife: undefined,
    remount: vi.fn(),
    sampleGarment: vi.fn(),
    soleHeight: () => 0,
    setDetail: vi.fn(),
    currentDetail: () => "medium" as const,
    dispose: vi.fn(),
  };
  const load = vi.spyOn(fitted, "createFittedLook").mockResolvedValue(model);
  const controller = new AbortController();
  const options = {
    cues: new Set(["spellcast"] as const),
    look: { body: "female" as const, parts: ["shirt"] as const, hair: null, dyes: {} },
    detail: "medium" as const,
    signal: controller.signal,
    invalidate: vi.fn(),
    onError: vi.fn(),
  };
  return { model, hips, load, controller, options };
};

it("detaches a retired travel rig from its reusable actor group", async () => {
  const { model, options } = fixture();
  const skin = new SkinnedMesh();
  skin.name = "Body";
  skin.geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
  skin.userData.soleSamples = [0];
  model.scene.add(skin);
  const actor = new Group();
  const rig = await createTravelRig(options.look, options.signal, {
    ...options,
    height: 100,
  });
  actor.add(rig.root);
  rig.dispose();
  expect(actor.children).toHaveLength(0);
  expect(model.dispose).toHaveBeenCalledTimes(1);
});

it("transfers one rig to the next grip and retires only its previous controller", async () => {
  const { model, options, controller, load } = fixture();
  const first = await createFittedCombatMotion(options);
  const successor = new AbortController();
  const next = await createFittedCombatMotion({
    ...options,
    signal: successor.signal,
    reuse: first.rig,
    cues: new Set(["punch"]),
  });
  expect(next.root).toBe(first.root);
  expect(first.rig).toBeUndefined();
  expect(next.rig).toBeDefined();
  expect(load).toHaveBeenCalledTimes(1);
  expect(model.remount).toHaveBeenCalledTimes(1);
  controller.abort();
  first.dispose();
  expect(model.dispose).not.toHaveBeenCalled();
  expect(next.render("punch", 0.2, false)).toBe(true);
  successor.abort();
  expect(model.dispose).toHaveBeenCalledTimes(1);
});

it("leaves the active stance playable when a grip request fails", async () => {
  const { model, options, controller } = fixture();
  const first = await createFittedCombatMotion(options);
  model.remount.mockRejectedValueOnce(new Error("Missing clip"));
  await expect(
    createFittedCombatMotion({ ...options, reuse: first.rig }),
  ).rejects.toThrow("Missing clip");
  expect(first.render("spellcast", 0.2, false)).toBe(true);
  expect(model.dispose).not.toHaveBeenCalled();
  controller.abort();
  expect(model.dispose).toHaveBeenCalledTimes(1);
});

it.each([true, false])(
  "matches the guard keys and restores the interrupted mixer pose with shared timing %s",
  async (shared) => {
    const { model, hips, options } = fixture();
    for (const clip of model.animations) {
      const times = [0, 0.25, clip.duration];
      const offset = clip.name === "CastIdle" ? 1 : 7;
      clip.tracks = [
        new VectorKeyframeTrack("Hips.position", times, [
          0,
          0,
          0,
          offset,
          0,
          0,
          2,
          0,
          0,
        ]),
        new QuaternionKeyframeTrack(
          "Hips.quaternion",
          shared ? times : [0, 0.45, clip.duration],
          [0, 0, 0, 1, 0, 0.6, 0, 0.8, 0.6, 0, 0, 0.8],
        ),
      ];
    }
    const guard = model.animations.find((clip) => clip.name === "CastIdle")!;
    const expected = guard.tracks.map((track) =>
      track.InterpolantFactoryMethodLinear(new Float64Array(track.getValueSize())),
    );
    const actor = await createFittedCombatMotion(options);
    const update = vi.spyOn(AnimationMixer.prototype, "update");
    try {
      actor.render("hurt", 0.41, false);
      const position = hips.position.clone(),
        rotation = hips.quaternion.clone();
      update.mockClear();
      const samples = [0.83, 0.25, 0.16, guard.duration];
      for (const time of samples) {
        actor.render("combat", time, false);
        expect([...hips.position.toArray()]).toEqual(
          Array.from(expected[0]!.evaluate(time)),
        );
        expect([...hips.quaternion.toArray()]).toEqual(
          Array.from(expected[1]!.evaluate(time)),
        );
      }
      expect(update).toHaveBeenCalledTimes(shared ? 0 : samples.length);
      // The repeat sample makes the mixer elide writes to every unchanged property.
      actor.render("hurt", 0.41, false);
      expect(hips.position.equals(position)).toBe(true);
      expect(hips.quaternion.equals(rotation)).toBe(true);
      actor.render("combat", 0);
      const loop = hips.position.clone();
      actor.render("combat", 0.58);
      actor.render("combat", 0);
      expect(hips.position.equals(loop)).toBe(true);
    } finally {
      actor.dispose();
      model.skeleton.dispose();
    }
  },
);

it("culls posed skin independently for the camera and shadows across a replay seek", async () => {
  const { model, options, hips } = fixture();
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute([0, 0, 0, 0.2, 0, 0, 0, 0.2, 0], 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new Float32BufferAttribute(new Float32Array(12), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new Float32BufferAttribute([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0], 4),
  );
  const skin = new SkinnedMesh(geometry, new MeshBasicMaterial()),
    gear = new Mesh(geometry, skin.material);
  skin.frustumCulled = gear.frustumCulled = false;
  model.scene.add(skin);
  skin.bind(model.skeleton);
  hips.add(gear);
  const actor = await createFittedCombatMotion(options);
  const bounds = createWorldShadowBounds();
  const camera = new Frustum().setFromProjectionMatrix(
    new Matrix4().makeOrthographic(8, 12, 1, -1, -1, 1),
  );
  const light = new Frustum().setFromProjectionMatrix(
    new Matrix4().makeOrthographic(0, 12, 1, -1, -1, 1),
  );
  try {
    expect(skin.frustumCulled).toBe(true);
    expect(gear.frustumCulled).toBe(false);
    for (const shadowsOff of [false, true]) {
      for (const pose of ["idle", "spellcast", "idle"] as const) {
        actor.render(pose, 0, false);
        actor.root.updateMatrixWorld(true);
        bounds(actor.root, shadowsOff);
        expect(camera.intersectsObject(skin)).toBe(pose === "spellcast");
        expect(skin.castShadow && light.intersectsObject(skin)).toBe(true);
      }
    }
  } finally {
    actor.dispose();
    model.skeleton.dispose();
    skin.material.dispose();
    geometry.dispose();
  }
});

it("keeps a forearm mirror clear of sheaths and the landing shoulder", () => {
  const mirror = {
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
    color: "silver",
    secondary: "gray",
    grip: "brown",
    trim: "gold",
  } as const;
  const sword = { socket: "RightStow", profile: "sword", color: "black" } as const;
  const look = {
    body: "male",
    parts: ["shirt", "pants", "boots"],
    hair: null,
    attachments: [sword, mirror],
  } as const;
  expect(fitsCombatOutfit(look, "drawn")).toBe(true);
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [mirror, sword] })).toBe(true);
  const spare = { ...sword, socket: "LeftStow" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "gray" } as const;
  expect(fittedPortraitClip("die", [mirror], look)).toBe("Die");
  expect(fitsCombatOutfit({ ...look, attachments: [spare, mirror] })).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, attachments: [mirror, spare, star] }, "throw"),
  ).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [mirror, mirror] })).toBe(false);
  expect(fitsCombatOutfit({ ...look, body: "female", attachments: [mirror] })).toBe(
    true,
  );
  expect(fitsCombatOutfit({ ...look, body: "female" }, "drawn")).toBe(true);
  expect(
    fitsCombatOutfit({ ...look, attachments: [sword, mirror, mirror] }, "drawn"),
  ).toBe(false);
});

it("draws one primary with a single spare regardless of layer order", () => {
  const sword = { socket: "RightStow", profile: "sword", color: "gray" } as const;
  const spare = { socket: "LeftStow", profile: "dagger", color: "black" } as const;
  const look = {
    body: "female",
    parts: ["shirt", "pants", "sandals"],
    hair: null,
    attachments: [spare, sword],
  } as const;
  expect(fitsCombatOutfit(look, "drawn")).toBe(true);
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [spare] }, "drawn")).toBe(false);
  expect(
    fitsCombatOutfit({ ...look, attachments: [spare, sword, spare] }, "drawn"),
  ).toBe(false);
});

it("checks hair clearance at the dagger mount used throughout a replay", () => {
  const blade = { socket: "RightStow", profile: "dagger", color: "gray" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const look = {
    body: "female",
    parts: ["shirt", "pants", "belt", "boots", "armarmour"],
    hair: { profile: "hairstyle-1cfcf00a94", color: "black" },
    attachments: [blade, star],
  } as const;
  expect(fitsCombatOutfit(look)).toBe(false);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  expect(fitsCombatOutfit(look, "drawn")).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [star] }, "drawn")).toBe(false);
  const offhand = { ...blade, socket: "LeftStow" } as const;
  for (const attachments of [[offhand], [blade, offhand], [blade, blade]])
    expect(fitsCombatOutfit({ ...look, attachments }, "drawn")).toBe(false);
});

it("keeps the replay casting arm clear of competing mounts and bulky headgear", () => {
  const look = {
    body: "male",
    parts: ["shirt", "pants", "sandals"],
    hair: null,
    dyes: {},
  } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const glasses = { socket: "Head", profile: "glasses", color: "black" } as const;
  expect(fitsCombatOutfit(look)).toBe(true);
  expect(fitsCombatOutfit(look, "throw")).toBe(false);
  for (const profile of ["dagger", "sword"] as const) {
    const blade = { socket: "LeftStow", profile, color: "black" } as const;
    const equipped = { ...look, attachments: [blade, star] };
    expect(fitsCombatOutfit(equipped)).toBe(true);
    expect(fitsCombatOutfit(equipped, "throw")).toBe(true);
    expect(fitsCombatOutfit({ ...look, attachments: [blade, blade] })).toBe(false);
    const primary = { ...blade, socket: "RightStow" } as const;
    expect(fitsCombatOutfit({ ...look, attachments: [primary] })).toBe(true);
    expect(fitsCombatOutfit({ ...look, attachments: [primary, star] }, "throw")).toBe(
      true,
    );
    expect(fitsCombatOutfit({ ...look, attachments: [primary, blade] })).toBe(
      profile === "sword",
    );
    expect(
      fitsCombatOutfit({
        ...equipped,
        hair: { profile: "hair-braid", color: "black" },
      }),
    ).toBe(false);
  }
  const swept = {
    ...look,
    hair: { profile: "hairstyle-1cfcf00a94", color: "black" },
    attachments: [star],
  } as const;
  expect(fitsCombatOutfit(swept, "throw")).toBe(true);
  expect(fitsCombatOutfit({ ...swept, body: "female" }, "throw")).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [star, glasses] })).toBe(true);
  expect(fitsCombatOutfit({ ...look, attachments: [star, star] })).toBe(false);
  for (const profile of ["beard-full", "beard-long"] as const) {
    const beard = { ...glasses, profile };
    const bearded = { ...look, attachments: [beard, star] };
    expect(fitsCombatOutfit(bearded, "throw")).toBe(true);
    expect(fittedPortraitClip("die", bearded.attachments, bearded)).toBe("Die");
    expect(fitsCombatOutfit({ ...bearded, attachments: [beard, beard] })).toBe(false);
    expect(
      fitsCombatOutfit({ ...bearded, hair: { profile: "hair-long", color: "black" } }),
    ).toBe(true);
  }
  expect(
    fitsCombatOutfit({
      ...look,
      hair: { profile: "hairstyle-9ccd189326", color: "black" },
    }),
  ).toBe(false);
  const guarded = {
    ...look,
    parts: [...look.parts, "gloves", "legarmour"],
  } as const;
  expect(fitsCombatOutfit(guarded)).toBe(true);
  expect(fitsCombatOutfit({ ...guarded, attachments: [star] }, "throw")).toBe(true);
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "armarmour"] })).toBe(true);
  expect(fitsCombatOutfit({ ...look, parts: [...look.parts, "plate"] })).toBe(false);
});

it("keeps the guard continuous across the wrap and clears its blend for a cast", async () => {
  const { hips, options } = fixture();
  const actor = await createFittedCombatMotion(options);
  try {
    const duration = actor.duration("combat");
    actor.render("combat", duration - 0.0001);
    const end = hips.position.x;
    actor.render("combat", duration);
    expect(hips.position.x).toBeCloseTo(end, 2);
    actor.render("combat", duration + 0.0001);
    expect(hips.position.x).toBeCloseTo(end, 2);
    actor.render("spellcast", 0, false);
    expect(hips.position.x).toBeCloseTo(6);
    actor.render("combat", duration - 0.0001);
    expect(hips.position.x).toBeCloseTo(end, 6);
  } finally {
    actor.dispose();
  }
});

it("samples the exact release after recovery, a detail switch and a backwards seek", async () => {
  const { model, hips, load, options } = fixture();
  const actor = await createFittedCombatMotion({ ...options, height: 110 });
  try {
    expect(load).toHaveBeenCalledWith(
      {
        ...options.look,
        baseMotion: "travel",
        combatHeight: 1.71,
        actionClips: [actions.female],
      },
      options.detail,
      options.signal,
      options.invalidate,
      options.onError,
      110,
    );
    const release = 0.22 + 41 / 30;
    const mark = actor.contact("spellcast")!;
    expect(mark * actor.duration("spellcast")).toBeCloseTo(release, 6);
    expect(actor.contact("hurt")).toBeUndefined();
    await actor.prepare("spellcast");
    expect(actor.readyFor("spellcast")).toBe(true);
    actor.render("spellcast", release, false);
    expect(hips.position.x).toBeCloseTo(6 + mark);
    actor.render("spellcast", 100, false);
    expect(hips.position.x).toBeCloseTo(7);
    actor.render("hurt", 0.4, false);
    expect(hips.position.x).toBeCloseTo(7.5);
    actor.setDetail("distant");
    expect(model.setDetail).toHaveBeenCalledWith("distant");
    actor.render("spellcast", release, false);
    expect(hips.position.x).toBeCloseTo(6 + mark);
    expect(model.sampleGarment).toHaveBeenLastCalledWith(mark, "feet", "spellcast");
    expect(actor.readyFor("die")).toBe(false);
    expect(actor.duration("die")).toBe(0);
    expect(actor.render("die", 0, false)).toBe(false);
    expect(hips.position.x).toBeCloseTo(6 + mark);
    expect(load).toHaveBeenCalledTimes(1);
  } finally {
    actor.dispose();
  }
});

it("blends gaits at matching footfalls and permits flight only while moving", async () => {
  const { hips, model, options } = fixture();
  const actor = await createFittedCombatMotion(options);
  try {
    expect(actor.strideLengths).toEqual(fittedStrideLengths.female);
    actor.render("combat", 3.75);
    expect(hips.position.x).toBeCloseTo(5.5);
    actor.render("walk", 2.5, true, {
      gait: "jog",
      blend: { gait: "sprint", weight: 0.25 },
    });
    const run = 3.5 + fittedStridePhase.jog;
    const sprint = 4.5 + fittedStridePhase.sprint;
    expect(hips.position.x).toBeCloseTo(run * 0.75 + sprint * 0.25);
    expect(model.sampleGarment).toHaveBeenLastCalledWith(0.5, "stride", "walk");
    actor.render("walk", 0);
    expect(hips.position.x).toBeCloseTo(2 + fittedStridePhase.walk);
    actor.render("idle", 1);
    expect(hips.position.x).toBeCloseTo(1.5);
    expect(model.sampleGarment).toHaveBeenLastCalledWith(0.5, "feet", "idle");
  } finally {
    actor.dispose();
  }
});

it("releases a single fitted actor on cancellation or incomplete motion data", async () => {
  const { model, controller, options } = fixture();
  const actor = await createFittedCombatMotion(options);
  new Group().add(actor.root);
  controller.abort();
  expect(actor.root.parent).toBeNull();
  expect(actor.readyFor("combat")).toBe(false);
  expect(actor.render("spellcast", 0)).toBe(false);
  actor.dispose();
  expect(model.dispose).toHaveBeenCalledTimes(1);
  model.animations = model.animations.filter(({ name }) => name !== "Hurt");
  await expect(
    createFittedCombatMotion({ ...options, signal: new AbortController().signal }),
  ).rejects.toThrow("Missing fitted motion Hurt");
  expect(model.dispose).toHaveBeenCalledTimes(2);
});

it("fetches only planned one-shots, pins jab contact and holds the last fall key on a seek", async () => {
  const { options, hips, model, load } = fixture();
  const actor = await createFittedCombatMotion({
    ...options,
    cues: new Set(["punch", "die"]),
  });
  try {
    expect(load.mock.calls[0]?.[0].actionClips).toEqual([
      actions.female,
      punches.female,
      falls.female,
    ]);
    expect(actor.readyFor("block")).toBe(false);
    expect(actor.jabGuard).toBeUndefined();
    expect(actor.contact("punch")).toBeCloseTo(14 / 32);
    actor.render("punch", 14 / 30, false);
    expect(hips.position.x).toBeCloseTo(8 + 14 / 32);
    expect(model.scene.position.x).toBeCloseTo(0);
    expect(model.scene.rotation.y).toBeCloseTo(0);
    expect(actor.duration("die")).toBeCloseTo(3.22);
    actor.render("die", 0.22, false);
    expect(hips.position.x).toBeCloseTo(10);
    actor.render("die", 3.22, false);
    expect(hips.position.x).toBeCloseTo(11);
    actor.render("die", 90);
    expect(hips.position.x).toBeCloseTo(11);
    actor.finishPoseBlend();
    expect(model.sampleGarment).toHaveBeenLastCalledWith(1, "fall", "die");
    actor.render("die", 1.72, false);
    expect(hips.position.x).toBeCloseTo(10.5);
    actor.render("combat", 0);
    expect(model.sampleGarment).toHaveBeenLastCalledWith(0, "feet", "combat");
  } finally {
    actor.dispose();
  }
});
it("keeps the jab continuous across the guard loop at every detail", async () => {
  const { options } = fixture();
  const m = await createFittedCombatMotion({ ...options, cues: new Set(["block"]) });
  try {
    expect(m.readyFor("block")).toBe(true);
    expect(m.jabGuard).toEqual({ male: 1.104, female: 1.058 });
    expect(m.readyFor("punch")).toBe(false);
    const cycle = m.duration("combat");
    for (const far of [false, true]) {
      const start = m.guardDistance("male", 0, "jab", far);
      expect(start).toBeCloseTo(1.495, 4);
      expect(m.guardDistance("male", cycle - 0.0001, "jab", far)).toBeCloseTo(start, 3);
      expect(m.guardDistance("male", (cycle * 47) / 48, "jab", far)).toBeCloseTo(
        1.5045,
        4,
      );
    }
    for (const far of [false, true]) {
      const start = m.guardDistance("male", 0, "punch", far);
      expect(start).toBeCloseTo(0.961, 4);
      expect(m.guardDistance("male", cycle - 0.0001, "punch", far)).toBeCloseTo(
        start,
        3,
      );
      expect(m.guardDistance("male", cycle / 3, "punch", far)).toBeCloseTo(1.03, 4);
    }
  } finally {
    m.dispose();
  }
});
it("meets the raised mirror without moving the lower punch or crossing the bracer", async () => {
  const { options } = fixture();
  const mirror = {
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
    color: "silver",
    secondary: "gray",
    grip: "brown",
    trim: "gold",
  } as const;
  const m = await createFittedCombatMotion({
    ...options,
    look: { ...options.look, parts: ["shirt", "armarmour"], attachments: [mirror] },
  });
  try {
    const cycle = m.duration("combat");
    for (const far of [false, true]) {
      expect(m.guardDistance("male", cycle / 3, "jab", far)).toBeCloseTo(1.48, 4);
      for (const [detail, reach] of [
        ["full", 1.471],
        ["medium", 1.46],
        ["distant", 1.454],
      ] as const) {
        expect(m.guardDistance("male", cycle / 3, "jab", far, detail)).toBeCloseTo(
          reach,
          4,
        );
        expect(m.guardDistance("male", cycle / 3, "punch", far, detail)).toBeCloseTo(
          1.03,
          4,
        );
      }
      expect(m.guardDistance("female", cycle / 3, "jab", far)).toBeCloseTo(1.416, 4);
      expect(m.guardDistance("male", cycle / 3, "punch", far)).toBeCloseTo(1.03, 4);
      expect(m.guardDistance("female", cycle / 3, "punch", far)).toBeCloseTo(0.93, 4);
      expect(m.guardDistance("male", 2 * cycle, "jab", far)).toBeCloseTo(1.539, 4);
    }
    expect(m.guardDistance("female", 0, "jab", false)).toBeCloseTo(1.505, 4);
    expect(m.guardDistance("female", 0, "jab", true)).toBeCloseTo(1.508, 4);
  } finally {
    m.dispose();
  }
});
it("meets the mask or high collar as the armoured guard turns", async () => {
  const { options } = fixture();
  const motion = await createFittedCombatMotion({
    ...options,
    look: {
      ...options.look,
      parts: ["kitsune-armor", "pants", "boots"],
      attachments: [{ socket: "Head", profile: "mask", color: "white" }],
    },
  });
  try {
    const cycle = motion.duration("combat");
    for (const far of [false, true]) {
      expect(motion.guardDistance("male", 0, "punch", far)).toBeCloseTo(0.983, 4);
      expect(motion.guardDistance("male", cycle / 3, "punch", far)).toBeCloseTo(
        1.06,
        4,
      );
      expect(motion.guardDistance("male", cycle, "punch", far)).toBeCloseTo(0.983, 4);
      expect(motion.guardDistance("female", cycle / 3, "punch", far)).toBeCloseTo(
        0.93,
        4,
      );
      expect(motion.guardDistance("male", 0, "jab", far)).toBeCloseTo(1.495, 4);
    }
  } finally {
    motion.dispose();
  }
});
it("meets the wooden cuff throughout the barrel guard cycle", async () => {
  const { options } = fixture();
  const m = await createFittedCombatMotion({
    ...options,
    look: { ...options.look, body: "male", parts: ["cooper-regalia"] },
  });
  try {
    const cycle = m.duration("combat");
    for (const far of [false, true]) {
      expect(m.guardDistance("male", 0, "jab", far)).toBeCloseTo(1.689, 4);
      expect(m.guardDistance("male", cycle / 2, "jab", far)).toBeCloseTo(1.502, 4);
      expect(m.guardDistance("female", cycle / 2, "jab", far)).toBeCloseTo(1.465, 4);
      expect(m.guardDistance("female", cycle, "jab", far)).toBeCloseTo(1.636, 4);
      expect(m.guardDistance("male", 0, "punch", far)).toBeCloseTo(0.994, 4);
    }
  } finally {
    m.dispose();
  }
});

it("tracks the open kimono and the layered robe in the male guard", async () => {
  for (const robe of ["celestial-wrap", "open-travel-kimono"] as const) {
    const { options } = fixture();
    const m = await createFittedCombatMotion({
      ...options,
      look: { ...options.look, body: "male", parts: ["pants", "boots", robe] },
    });
    try {
      const cycle = m.duration("combat");
      for (const far of [false, true]) {
        expect(m.guardDistance("male", 0, "jab", far)).toBeCloseTo(1.668, 4);
        expect(m.guardDistance("female", cycle / 2, "jab", far)).toBeCloseTo(1.484, 4);
        expect(m.guardDistance("male", cycle, "jab", far)).toBeCloseTo(1.668, 4);
        expect(m.guardDistance("male", 0, "punch", far)).toBeCloseTo(0.994, 4);
      }
    } finally {
      m.dispose();
    }
  }
});

it("meets the coat glove only as it crosses the cuff at close range", async () => {
  const { options } = fixture();
  const m = await createFittedCombatMotion({
    ...options,
    look: {
      ...options.look,
      body: "female",
      parts: ["pants", "boots", "long-sleeved-field-coat", "fingerless-gloves"],
    },
  });
  try {
    const cycle = m.duration("combat");
    for (const [body, phase, reach] of [
      ["male", 0.937, 0.02],
      ["female", 0.037, 0.01],
    ] as const) {
      const t = phase * cycle;
      expect(
        m.guardDistance(body, t, "jab", false) - m.guardDistance(body, t, "jab", true),
      ).toBeCloseTo(reach, 5);
      expect(m.guardDistance(body, cycle / 2, "jab", false)).toEqual(
        m.guardDistance(body, cycle / 2, "jab", true),
      );
      expect(m.guardDistance(body, t, "punch", false)).toEqual(
        m.guardDistance(body, t, "punch", true),
      );
    }
  } finally {
    m.dispose();
  }
});

it("meets the wide cuffs as they move in front of the guard", async () => {
  for (const robe of ["celestial-wrap", "open-travel-kimono"] as const) {
    const { options } = fixture();
    const m = await createFittedCombatMotion({
      ...options,
      look: { ...options.look, body: "female", parts: ["pants", "boots", robe] },
    });
    try {
      const cycle = m.duration("combat");
      for (const far of [false, true]) {
        expect(m.guardDistance("male", 0, "jab", far)).toBeCloseTo(1.564, 4);
        expect(m.guardDistance("female", cycle / 2, "jab", far)).toBeCloseTo(1.396, 4);
        expect(m.guardDistance("male", cycle, "jab", far)).toBeCloseTo(1.564, 4);
        expect(m.guardDistance("male", 0, "punch", far)).toBeCloseTo(0.961, 4);
      }
    } finally {
      m.dispose();
    }
  }
});

it("extends the jab spacing only at the distant bracer", async () => {
  const { options } = fixture();
  const m = await createFittedCombatMotion({
    ...options,
    look: { ...options.look, parts: ["shirt", "pants", "boots", "armarmour"] },
  });
  try {
    expect(m.guardDistance("male", 0, "jab", false)).toBeCloseTo(1.495, 4);
    expect(m.guardDistance("male", 0, "jab", true)).toBeCloseTo(1.525, 4);
    expect(m.guardDistance("female", 0, "jab", false)).toBeCloseTo(1.505, 4);
    expect(m.guardDistance("female", 0, "jab", true)).toBeCloseTo(1.508, 4);
    expect(m.guardDistance("male", 0, "punch", false)).toBeCloseTo(0.961, 4);
    expect(m.guardDistance("male", 0, "punch", true)).toBeCloseTo(0.961, 4);
  } finally {
    m.dispose();
  }
});
it("requires the measured equipment and body layout before sampling a fall", () => {
  const starter = {
    body: "male" as const,
    parts: ["shirt", "pants", "sandals"] as const,
    hair: null,
  };
  expect(fittedPortraitClip("die", [], starter)).toBe("Die");
  const kunai = {
    color: "gray",
    socket: "Hips",
    profile: "weapon-c8b41947d7",
  } as const;
  const equipped = {
    ...starter,
    parts: [...starter.parts, "legarmour", "gloves"],
    attachments: [kunai],
  } as const;
  expect(fitsCombatOutfit(equipped, "throw")).toBe(true);
  const boots = { ...equipped, parts: ["shirt", "pants", "boots", "belt"] } as const;
  expect(fitsCombatOutfit(boots, "throw")).toBe(true);
  for (const chest of ["kitsune-armor", "plate"] as const) {
    const armor = {
      ...equipped,
      parts: [chest, "pants", "legarmour", "armarmour", "beads", "footarmour", "belt"],
      attachments: [
        kunai,
        { socket: "Head", profile: "mask", color: "black", secondary: "white" },
      ],
    } as const;
    expect(fitsCombatOutfit(armor, "throw")).toBe(true);
    expect(
      fitsCombatOutfit({
        ...armor,
        attachments: [
          ...armor.attachments,
          { socket: "Head", profile: "beard-full", color: "black" },
        ],
      }),
    ).toBe(false);
    expect(fittedPortraitClip("die", armor.attachments, armor)).toBe("Die");
    expect(fitsCombatOutfit({ ...armor, parts: [...armor.parts, "boots"] })).toBe(
      false,
    );
    expect(fitsCombatOutfit({ ...armor, parts: [...armor.parts, "shirt"] })).toBe(
      false,
    );
  }
  expect(
    fittedPortraitClip("die", [kunai], {
      ...boots,
      parts: [...boots.parts, "armarmour"],
    }),
  ).toBe("Die");
  expect(fitsCombatOutfit({ ...boots, parts: [...boots.parts, "sandals"] })).toBe(
    false,
  );
  expect(fittedPortraitClip("die", equipped.attachments, equipped)).toBe("Die");
  expect(fittedPortraitClip("die", [kunai, kunai], equipped)).toBeUndefined();
  expect(
    fittedPortraitClip("die", [{ ...kunai, socket: "RightHand" }], equipped),
  ).toBeUndefined();
  expect(fittedPortraitClip("die", [])).toBeUndefined();
  expect(
    fittedPortraitClip("die", [], { ...starter, parts: ["shirt"] }),
  ).toBeUndefined();
  expect(
    fittedPortraitClip(
      "die",
      [{ socket: "RightHand", profile: "sword", color: "black" }],
      starter,
    ),
  ).toBeUndefined();
});

const throwingHand = (hips: Bone, skeleton: Skeleton) => {
  const bone = (parent: Bone, name: string, x: number, y: number) => {
    const part = new Bone();
    parent.add(part);
    part.name = name;
    part.position.set(x, y, 0);
    skeleton.bones.push(part);
    return part;
  };
  const hand = bone(hips, "RightHand", 0, 0);
  const index = bone(hand, "RightHandIndex1", 0.01, 0);
  const middle = bone(hand, "RightHandMiddle1", -0.01, 0);
  bone(index, "RightHandIndex2", 0, -0.025);
  bone(middle, "RightHandMiddle2", 0, -0.025);
  return { hand, index };
};

it("keeps the throwing grip on the moving fingers, then restores the belt on seek", async () => {
  const { model, hips, options } = fixture();
  const { hand, index } = throwingHand(hips, model.skeleton);
  const star = new Group();
  star.name = "Shuriken";
  hips.add(star);
  model.animations.push(new AnimationClip("StarThrow", 2.3, []));
  const actor = await createFittedCombatMotion({
    ...options,
    cues: new Set(["throw"]),
  });
  try {
    expect(actor.contact("throw")! * actor.duration("throw")).toBeCloseTo(0.775);
    actor.render("throw", 0.6, false);
    expect(star.parent).toBe(hand);
    const grip = star.position.clone();
    index.rotation.x = 0.4;
    actor.finishPoseBlend();
    expect(star.position.distanceTo(grip)).toBeGreaterThan(0.001);
    actor.render("throw", 0.775, false);
    expect(star.visible).toBe(false);
    actor.setStarEquipped?.(false);
    actor.render("combat", 0);
    expect(star.parent).toBe(hips);
    expect(star.visible).toBe(false);
    actor.setStarEquipped?.(true);
    actor.render("combat", 0);
    expect(star.visible).toBe(true);
    star.removeFromParent();
    const replacement = star.clone();
    hips.add(replacement);
    actor.render("throw", 0.4, false);
    expect(replacement.parent).toBe(hand);
    expect(replacement.visible).toBe(true);
  } finally {
    actor.dispose();
  }
});

it.each(["scarf", "fringe", "mantle"] as const)(
  "releases the quiver ahead of the bow over the %s and restores each on a seek",
  (mount) => {
    for (const profile of ["field-archer-bow", "archer-quiver"] as const) {
      const back = new Bone();
      back.position.y = 0.83;
      back.rotation.x = 0.2;
      const mesh = new Mesh();
      mesh.geometry.setAttribute(
        "position",
        new Float32BufferAttribute(
          [-0.17, 0.13, -0.04, 0.15, 0.03, -0.08, -0.13, -0.21, -0.03],
          3,
        ),
      );
      back.add(mesh);
      back.updateMatrixWorld(true);
      const pose = bindArcherFall(mesh, profile, mount, 1.8, true);
      const sample = (phase: number) => {
        pose(phase, new Matrix4(), -0.12);
        back.updateMatrixWorld(true);
        return mesh.matrixWorld.clone();
      };
      const rest = sample(0),
        releasing = sample(0.42),
        moving = sample(0.56),
        down = sample(1);
      const lowest = Math.min(
        ...[0, 1, 2].map(
          (i) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(down).y,
        ),
      );
      expect(lowest).toBeCloseTo(-0.12, 6);
      expect(releasing.equals(rest)).toBe(profile === "field-archer-bow");
      expect(moving.equals(down)).toBe(profile === "archer-quiver");
      expect(moving).not.toEqual(rest);
      expect(sample(0.42)).toEqual(releasing);
      expect(sample(0)).toEqual(rest);
      expect(sample(1)).toEqual(down);
    }
  },
);

it.each([false, true])(
  "folds the train onto the floor and restores its cut when seeking (wings %s)",
  (wings) => {
    const mesh = new Mesh();
    const pos = new Float32BufferAttribute(
      [-0.17, 0.13, -0.04, 0.15, 0.03, -0.08, -0.13, -0.21, -0.03],
      3,
    );
    mesh.geometry.setAttribute("position", pos);
    const pose = bindTrain(mesh, wings);
    const sample = (phase: number) => {
      pose(phase, new Matrix4(), -0.12);
      return Array.from(pos.array);
    };
    const rest = sample(0),
      part = sample(0.38),
      down = sample(1);
    for (let i = 0; i < pos.count; i++) expect(pos.getY(i)).toBeCloseTo(-0.118, 5);
    expect(part).not.toEqual(rest);
    expect(part).not.toEqual(down);
    expect(sample(0.38)).toEqual(part);
    expect(sample(0)).toEqual(rest);
    expect(sample(1)).toEqual(down);
  },
);
it("meets the lower barefoot jab without changing the punch", async () => {
  const { options } = fixture();
  const guard = await createFittedCombatMotion(options);
  try {
    for (const far of [false, true]) {
      const jab = guard.guardDistance("male", 0, "jab", far);
      expect(guard.guardDistance("male", 0, "jab", far, "full", true)).toBeCloseTo(
        jab + (far ? 0.017 : 0.029),
        5,
      );
      expect(guard.guardDistance("male", 0, "punch", far, "full", true)).toBe(
        guard.guardDistance("male", 0, "punch", far),
      );
    }
  } finally {
    guard.dispose();
  }
});
it("rests each slung weapon on the ground and restores its mount on a seek", () => {
  for (const profile of [
    "back-mounted-staff",
    "back-polearm",
    "swept-katana",
    "cask-hammer",
    "pyre-scythe",
  ] as const) {
    const back = new Bone();
    back.rotation.x = 0.2;
    back.position.y = 0.83;
    const mesh = new Mesh();
    mesh.scale.set(0.9, 1, 1.1);
    mesh.geometry.setAttribute(
      "position",
      new Float32BufferAttribute(
        [-0.17, 0.13, -0.04, 0.15, 0.03, -0.08, -0.13, -0.21, -0.03],
        3,
      ),
    );
    mesh.position.set(0, 0.04, -0.06);
    mesh.rotation.z = 0.31;
    back.add(mesh);
    back.updateMatrixWorld(true);
    const pose = bindBackFall(mesh, profile, 1.8);
    const sample = (phase: number) => {
      pose(phase, new Matrix4(), -0.12);
      back.updateMatrixWorld(true);
      return mesh.matrixWorld.clone();
    };
    const rest = sample(0);
    const moving = sample(0.54);
    const down = sample(1);
    const low = Math.min(
      ...[0, 1, 2].map(
        (i) => mesh.getVertexPosition(i, new Vector3()).applyMatrix4(down).y,
      ),
    );
    expect(low).toBeCloseTo(-0.12, 6);
    expect(down).not.toEqual(rest);
    expect(moving).not.toEqual(rest);
    expect(moving).not.toEqual(down);
    expect(sample(0.54)).toEqual(moving);
    expect(sample(0)).toEqual(rest);
    expect(sample(1)).toEqual(down);
  }
});

it.each(["cellar-apron", "ragged-serpent-cloak", "spiral-scout-wrap"] as const)(
  "meets the plated cuff over the %s on a reduced silhouette",
  async (coat) => {
    const { options } = fixture();
    const m = await createFittedCombatMotion({
      ...options,
      look: {
        ...options.look,
        body: "male",
        parts: ["pants", "boots", coat, "wrapped-forearm-plates", "gloves"],
      },
    });
    try {
      const t = m.duration("combat") / 4;
      expect(m.guardDistance("male", t, "jab", false)).toBeCloseTo(1.48, 4);
      expect(m.guardDistance("male", t, "jab", true)).toBeCloseTo(1.507, 4);
      expect(m.guardDistance("male", t, "punch", true)).toBe(
        m.guardDistance("male", t, "punch", false),
      );
    } finally {
      m.dispose();
    }
  },
);

it("lands back frames on their broad face and restores the socket when seeking", () => {
  for (const gear of [
    "maleFrame",
    "femaleFrame",
    "femaleFan",
    "femaleWheel",
  ] as const) {
    const back = new Bone();
    back.rotation.x = 0.2;
    back.position.y = 0.85;
    const frame = new Mesh();
    frame.geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, -0.21, 0, 0, -0.01], 3),
    );
    frame.position.set(0, 0.04, -0.06);
    frame.rotation.z = 0.3;
    back.add(frame);
    back.updateMatrixWorld(true);
    const rest = frame.matrix.clone();
    const pose = bindSocketFall(frame, gear, 1.8);
    const sample = (phase: number) => {
      pose(phase, new Matrix4(), -0.1);
      back.updateMatrixWorld(true);
      return frame.matrix.clone();
    };
    const down = sample(1);
    expect(
      frame.getVertexPosition(0, new Vector3()).applyMatrix4(frame.matrixWorld).y,
    ).toBeCloseTo(-0.1, 6);
    expect(
      frame.getVertexPosition(1, new Vector3()).applyMatrix4(frame.matrixWorld).y,
    ).toBeGreaterThan(0);
    if (gear === "femaleWheel")
      expect(frame.getWorldPosition(new Vector3()).x).toBeLessThan(0);
    const moving = sample(gear === "maleFrame" ? 0.54 : 0.33);
    if (gear === "femaleFan") {
      pose(0, new Matrix4(), -0.1);
      const baseline = bindSocketFall(frame, "femaleFrame", 1.8);
      baseline(0.33, new Matrix4(), -0.1);
      expect(moving.elements[13]).toBeGreaterThan(frame.position.y + 0.07);
    }
    expect(moving).not.toEqual(rest);
    expect(moving).not.toEqual(down);
    expect(sample(0)).toEqual(rest);
    expect(sample(1)).toEqual(down);
  }
});

it("keeps the instruments on a falling pack through a replay seek", () => {
  const back = new Bone();
  const pack = new Mesh();
  pack.geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0.12], 3));
  const tool = new Mesh();
  back.add(pack, tool);
  pack.position.set(0, -0.05, -0.1);
  pack.rotation.x = 0.4;
  tool.position.set(0.08, -0.01, -0.1);
  tool.rotation.z = 0.7;
  const local = () => {
    pack.updateMatrix();
    tool.updateMatrix();
    return pack.matrix.clone().invert().multiply(tool.matrix);
  };
  const attached = local();
  const mount = pack.position.clone();
  const release = bindPackFall(pack, [tool], 1.8);
  const pose = (phase: number) => {
    const body = new Matrix4();
    release(phase, body, 0);
    for (const [i, n] of local().elements.entries())
      expect(n).toBeCloseTo(attached.elements[i]!, 6);
    return pack.position.clone();
  };
  const down = pose(1);
  expect(down.y).toBeCloseTo(0.12);
  expect(pose(0.55)).not.toEqual(down);
  expect(pose(0)).toEqual(mount);
  expect(pose(1)).toEqual(down);
});

it("folds the scarf from its neckline without accumulating drift on seek", () => {
  const mesh = new Mesh();
  const pos = new Float32BufferAttribute([0, 0.1, 0, 0.1, -0.2, -0.12], 3);
  mesh.geometry.setAttribute("position", pos);
  const rest = pos.array.slice();
  const body = new Matrix4().makeTranslation(3, 2, -1);
  mesh.matrixWorld.copy(body);
  const fold = bindFieldScarf(mesh);
  fold(0.82, body, 0);
  expect(pos.getY(1)).toBeGreaterThanOrEqual(0);
  expect(pos.getY(0)).toBeCloseTo(0.1);
  const landed = pos.array.slice();
  fold(0.58, body, 0);
  expect(pos.array).not.toEqual(landed);
  fold(0, body, 0);
  expect(pos.array).toEqual(rest);
  fold(0.82, body, 0);
  expect(pos.array).toEqual(landed);
});

for (const [body, profile, cue, contactFrame, separation, femaleSeparation] of [
  ["male", "streamered-leaf-spear", "slash", 70, 1.26, 1.23],
  ["male", "caged-crystal-staff", "slash", 70, 1.24, 1.21],
  ["male", "dune-trident", "slash", 74, 1.64, 1.53],
  ["male", "tide-trident", "slash", 70, 1.28, 1.22],
  ["male", "conductor-fork", "slash", 71, 1.67, 1.5],
  ["male", "bell-hammer", "slash", 62, 0.98, 0.91],
  ["male", "warden-key", "slash", 71, 1.67, 1.5],
  ["male", "studded-war-club", "slash", 68, 1, 0.98],
  ["male", "notched-field-blade", "slash", 62, 0.87, 0.8],
  ["male", "cinder-sabre", "slash", 70, 0.96, 1.03],
  ["male", "sword-arming", "slash", 70, 1.01, 1.09],
  ["male", "weapon-c3921731e5", "slash", 70, 1.246, 1.23],
  ["male", "patrol-leaf-spear", "slash", 70, 1.26, 1.23],
  ["male", "leaf-spear", "slash", 70, 1.26, 1.23],
  ["female", "leaf-spear", "slash", 68, 1.14, 1.2],
  ["female", "jewel-staff", "slash", 68, 1.09, 1.16],
  ["female", "elemental-staff", "slash", 68, 1.11, 1.18],
  ["male", "spear", "slash", 69, 1.28, 1.28],
  ["female", "spear", "slash", 66, 1.175, 1.235],
  ["male", "paired-daggers", "slash", 82, 1.106, 1.1],
  ["female", "paired-daggers", "slash", 82, 1.023, 1.02],
  ["male", "fan", "slash", 63, 1.024, 0.943],
  ["female", "fan", "slash", 61, 1.108, 0.935],
  ["male", "trident", "slash", 69, 1.19, 1.26],
  ["male", "club", "slash", 65, 0.993, 0.901],
  ["male", "saber", "slash", 68, 1.1, 1.17],
  ["female", "saber", "slash", 66, 1.06, 1.1],
  ["male", "flail", "slash", 65, 0.992, 0.927],
  ["female", "flail", "slash", 64, 1.009, 0.898],
  ["male", "hachiwara", "slash", 66, 0.963, 0.868],
  ["female", "hachiwara", "slash", 61, 0.986, 0.858],
  ["male", "sickle", "slash", 62, 1.044, 0.918],
  ["female", "sickle", "slash", 61, 1.049, 0.894],
  ["male", "axe", "slash", 68, 1.094, 0.971],
  ["female", "axe", "slash", 65, 1.094, 0.971],
  ["male", "katana", "slash", 70, 1.26, 1.26],
  ["female", "katana", "slash", 68, 1.115, 1.115],
  ["male", "sword", "slash", 70, 1.26, 1.26],
  ["female", "sword", "slash", 68, 1.115, 1.115],
  ["male", "dagger", "slash", 82, 1.18, 1.18],
  ["female", "dagger", "thrust", 82, 1.034, 1.034],
  ["female", "dagger", "slash", 82, 1.034, 1.034],
] as const) {
  it(`keeps the ${body} ${profile} grip through guard, ${cue} and replay seeks`, async () => {
    const { model, load, options, hips } = fixture();
    const paired = profile === "paired-daggers";
    const sword = profile !== "dagger" && !paired;
    const watchSpear = profile === "streamered-leaf-spear";
    const staff = profile === "caged-crystal-staff";
    const pole =
      staff ||
      profile === "patrol-leaf-spear" ||
      profile === "leaf-spear" ||
      profile === "jewel-staff" ||
      profile === "elemental-staff" ||
      profile === "dune-trident" ||
      profile === "tide-trident" ||
      profile === "conductor-fork" ||
      profile === "bell-hammer" ||
      profile === "warden-key" ||
      profile === "studded-war-club" ||
      profile === "weapon-c3921731e5";
    const fieldBlade =
      profile === "notched-field-blade" ||
      profile === "cinder-sabre" ||
      profile === "sword-arming";
    const spear = watchSpear || profile === "spear";
    const katana = profile === "katana";
    const sickle = profile === "sickle";
    const fan = profile === "fan";
    const axe = profile === "axe";
    const strike = new AnimationClip(sword ? "Slash" : "Thrust", 2, [
      new NumberKeyframeTrack("Hips.position[x]", [0, 2], [11, 12]),
    ]);
    model.animations.push(strike);
    const lowStrike = profile === "katana" || (profile === "dagger" && cue === "slash");
    if (lowStrike)
      model.animations.push(
        new AnimationClip("kick", kickLength, [
          new NumberKeyframeTrack("Hips.position[x]", [0, kickLength], [16, 17]),
        ]),
      );
    const { hand } = throwingHand(hips, model.skeleton);
    hand.position.y = 0.6;
    const fingers: Bone[] = [];
    for (const side of paired ? ["Right", "Left"] : ["Right"])
      for (const digit of ["Index", "Middle", "Ring", "Pinky", "Thumb"]) {
        for (let joint = 1; joint <= 3; joint++) {
          const name = `${side}Hand${digit}${joint}`;
          const finger = model.skeleton.getBoneByName(name) ?? new Bone();
          finger.name = name;
          if (!finger.parent) model.scene.add(finger);
          fingers.push(finger);
          for (const clip of model.animations) {
            clip.tracks.push(
              new QuaternionKeyframeTrack(
                `${finger.name}.quaternion`,
                [0],
                (side === "Right" ? clip === strike : clip.name === "Punch")
                  ? [0.6, 0, 0, 0.8]
                  : [0, 0, 0, 1],
              ),
            );
          }
        }
      }
    const dyes = { color: "red", secondary: "gold", grip: "brown" } as const;
    const primary =
      profile === "conductor-fork" ||
      profile === "dune-trident" ||
      profile === "warden-key"
        ? ({ ...dyes, profile, socket: "Spine2" } as const)
        : profile === "sword" || profile === "katana" || profile === "dagger"
          ? ({ ...dyes, profile, socket: "RightStow", grip: "black" } as const)
          : ({ ...dyes, profile, socket: "RightStow" } as const);
    const stowed = primary.socket;
    const hook = body === "female" && sickle;
    const belt = {
      socket: "Hips",
      profile: hook ? "weapon-c8b41947d7" : "shuriken",
      color: "black",
    } as const;
    const ammo = new Mesh();
    ammo.name = hook ? "Kunai" : "Shuriken";
    hips.add(ammo);
    const weapon = new Mesh();
    weapon.name =
      profile === "weapon-c3921731e5"
        ? "WeaponC3921731E5"
        : profile
            .split("-")
            .map((p) => p[0]!.toUpperCase() + p.slice(1))
            .join("");
    weapon.geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0.01, 0, 0, -0.01], 3),
    );
    weapon.position.set(0.01, 0.02, 0.03);
    hand.add(weapon);
    const guardBlade = paired ? weapon.clone() : undefined;
    if (guardBlade) {
      const other = new Bone();
      other.name = "LeftHand";
      other.position.set(-0.4, 0.6, 0);
      other.add(guardBlade);
      hips.add(other);
      model.skeleton.bones.push(other);
    }
    const grip = weapon.position.clone();
    const outside = ["club", "saber", "flail", "trident", "hachiwara"].includes(
      profile,
    );
    const fallsOver = body === "male" || paired || spear || pole || outside;
    const cues = new Set<"slash" | "thrust" | "hurt" | "die" | "spellcast">([cue]);
    const casts = !watchSpear;
    if (casts) cues.add("spellcast");
    if (fallsOver) cues.add("die");
    const recoil =
      outside ||
      spear ||
      pole ||
      fieldBlade ||
      axe ||
      sickle ||
      fan ||
      katana ||
      (!sword && cue === "slash");
    const spare: FittedAttachment[] = watchSpear
      ? [
          {
            socket: "Spine2",
            profile: "long-field-scarf",
            color: "blue",
            secondary: "gold",
          } as const,
        ]
      : paired && body === "female"
        ? [
            { ...primary, socket: "LeftStow", profile: "fan" } as const,
            {
              ...primary,
              socket: "LeftForeArm",
              profile: "weapon-f08fab6aa1",
              trim: "gold",
            } as const,
          ]
        : hook || (spear && body === "female")
          ? [{ ...primary, socket: "LeftStow", profile: "katana" } as const]
          : axe || sickle || fan || spear || katana
            ? [{ ...primary, socket: "LeftStow", profile: "sword" } as const]
            : [];
    if (fan && body === "male") {
      spare.splice(
        0,
        1,
        { ...primary, profile: "whip", socket: "LeftStow" },
        { ...primary, profile: "bow", socket: "ReplicaStow" },
      );
    }
    if (body === "female" && profile === "sword")
      spare.push({ ...primary, profile: "bow", socket: "LeftStow", color: "blue" });
    if (body === "male" && paired)
      spare.push({ ...primary, profile: "spear", socket: "LeftStow", color: "brown" });
    if (staff)
      spare.push({ ...primary, profile: "foundry-crucible", socket: "LeftStow" });
    if (profile === "patrol-leaf-spear")
      spare.push({ ...primary, profile: "riveted-roundshield", socket: "LeftForeArm" });
    if (axe && body === "female")
      spare.push({
        ...primary,
        socket: "LeftForeArm",
        profile: "weapon-f08fab6aa1",
        trim: "gold",
      });
    if (recoil) cues.add("hurt");
    if (!paired && body === "female" && !sword && cue === "slash") cues.add("thrust");
    const actor = await createFittedCombatMotion({
      ...options,
      look: {
        ...options.look,
        body,
        parts: katana ? ["leather", "skirt", "pants", "boots"] : options.look.parts,
        attachments: [primary, ...spare, belt],
      },
      lowStrike,
      cues,
    });
    try {
      const prepared = load.mock.calls[0]?.[0];
      expect(prepared?.actionClips).toEqual([
        actions[body],
        blades[body],
        ...(paired ? [punches[body]] : []),
        ...(lowStrike ? [kicks[body]] : []),
        ...(recoil || fallsOver ? [falls[body]] : []),
      ]);
      expect(prepared?.attachments).toEqual([
        { ...primary, socket: "RightHand" },
        ...(paired
          ? [{ ...primary, profile: "paired-daggers", socket: "LeftHand" } as const]
          : []),
        ...spare.map(
          (item): FittedAttachment =>
            (item.profile === "bow" || (hook && item.profile === "katana")) &&
            item.socket === "LeftStow"
              ? { ...item, socket: "RightStow" }
              : item,
        ),
        belt,
      ]);
      expect(primary.socket).toBe(stowed);
      if (lowStrike) {
        const path = () => ({ x: 0, z: 0, yaw: 0, step: undefined, guardWeight: 0.1 });
        actor.render("slash", kickContact, false, undefined, path);
        expect(hips.position.x).toBeGreaterThan(15);
        expect(fingers[0]?.quaternion.x).toBeCloseTo(0.6);
        expect(weapon.parent).toBe(hand);
        actor.render("slash", kickContact, false);
        expect(hips.position.x).toBeCloseTo(11 + kickContact / 2);
      }
      actor.setStarEquipped?.(false);
      actor.render("combat", 0);
      expect(ammo.visible).toBe(false);
      actor.setStarEquipped?.(true);
      actor.render("combat", 0);
      expect(ammo.visible).toBe(true);
      if (axe && body === "female") {
        const phase = actor.duration("combat") / 3;
        for (const [level, distance] of [
          ["full", 1.471],
          ["medium", 1.46],
          ["distant", 1.454],
        ] as const) {
          expect(actor.guardDistance("male", phase, "jab", false, level)).toBeCloseTo(
            distance,
            4,
          );
          expect(actor.guardDistance("male", phase, "punch", false, level)).toBeCloseTo(
            1.03,
            4,
          );
        }
      }
      if (paired) {
        const cycle = actor.duration("combat");
        for (const far of [false, true]) {
          if (body === "male") {
            expect(actor.guardDistance("male", cycle * 0.94, "jab", far)).toBeCloseTo(
              1.675,
              4,
            );
            expect(actor.guardDistance("female", 0, "jab", far)).toBeCloseTo(
              far ? 1.587 : 1.596,
              4,
            );
            expect(actor.guardDistance("female", cycle / 2, "jab", far)).toBeCloseTo(
              1.435,
              4,
            );
          } else {
            expect(actor.guardDistance("male", cycle / 3, "jab", far)).toBeCloseTo(
              far ? 1.456 : 1.466,
              4,
            );
          }
        }
      }
      expect(actor.readyFor("spellcast")).toBe(casts);
      if (casts) {
        const release = 0.22 + 41 / 30;
        expect(actor.contact("spellcast")! * actor.duration("spellcast")).toBeCloseTo(
          release,
          6,
        );
        expect(actor.render("spellcast", release, false)).toBe(true);
        for (const finger of fingers) expect(finger.quaternion.x).toBeCloseTo(0.6);
        expect(weapon.position.distanceTo(grip)).toBeLessThan(1e-6);
      }
      expect(actor.readyFor("hurt")).toBe(sword || recoil);
      if (recoil) {
        expect(actor.duration("hurt")).toBeCloseTo(0.62);
        expect(actor.readyFor("die")).toBe(fallsOver);
        for (const t of [0.27, 0.62, 0.22]) {
          actor.render("hurt", t, false);
          expect(hips.position.x).toBeCloseTo(10 + Math.min(t, 0.32) / 3);
          for (const finger of fingers) expect(finger.quaternion.x).toBeCloseTo(0.6);
        }
      }
      expect(actor.bladeDistance?.("male")).toBe(separation);
      if (profile === "notched-field-blade")
        expect(actor.bladeStep).toEqual({ male: 0.26, female: 0.28 });
      if (profile === "bell-hammer")
        expect(actor.bladeStep).toEqual({ male: 0.24, female: 0.24 });
      if (profile === "studded-war-club")
        expect(actor.bladeStep).toEqual({ female: 0.06 });
      expect(actor.bladeDistance?.("female")).toBe(femaleSeparation);
      if (sickle || fan) {
        expect(actor.bladeDistance?.("male", 0.5)).toBeLessThan(separation);
        expect(actor.bladeStep?.female).toBe(0.09);
        expect(actor.bladeStep?.male).toBe(fan && body === "male" ? 0.06 : undefined);
      }
      expect(actor.readyFor("thrust")).toBe(cues.has("thrust"));
      expect(actor.readyFor("slash")).toBe(cues.has("slash"));
      if (cues.has("slash") && cues.has("thrust"))
        expect(actor.contact("thrust")).toBe(actor.contact("slash"));
      const impact = actor.duration(cue) * actor.contact(cue)!;
      expect(impact).toBeCloseTo(contactFrame / 120, 6);
      for (const pose of ["combat", cue, "walk", "combat", cue] as const) {
        expect(actor.render(pose, pose === cue ? impact : 0, pose !== cue)).toBe(true);
        if (pose === cue) expect(hips.position.x).toBeCloseTo(11 + impact / 2);
        for (const finger of fingers) expect(finger.quaternion.x).toBeCloseTo(0.6);
      }
      if (fallsOver) {
        actor.root.position.set(-2, 4, 5);
        actor.root.rotation.y = Math.PI / 3;
        const land = (t: number) => {
          actor.render("die", t, false);
          actor.finishPoseBlend?.();
          actor.root.updateMatrixWorld(true);
          return weapon.matrixWorld.clone();
        };
        const end = land(actor.duration("die"));
        if (guardBlade) {
          const left = guardBlade.matrixWorld.elements;
          expect(left[13]).toBeCloseTo(end.elements[13]!);
          expect(Math.abs(left[12]! - end.elements[12]!)).toBeGreaterThan(0.1);
        }
        expect(end.elements[13]).toBeCloseTo(4 + 0.01 * model.scene.scale.y);
        for (const finger of fingers) expect(finger.quaternion.x).toBeCloseTo(0);
        const midair = land(0.36);
        expect(midair.elements[13]).toBeGreaterThan(end.elements[13] + 0.5);
        expect(land(1.5).elements[12]).toBeCloseTo(end.elements[12]);
        if (katana) {
          // A seek must restore the mount before sampling the turn at the brow.
          const high = weapon.quaternion
            .clone()
            .setFromAxisAngle(new Vector3(0, 0, 1), -0.22);
          model.sampleGarment.mockImplementationOnce(() => {
            expect(weapon.position.distanceTo(grip)).toBeLessThan(1e-6);
            weapon.quaternion.copy(high);
          });
          actor.render("spellcast", 0.9, false);
          expect(weapon.quaternion.angleTo(high)).toBeLessThan(1e-6);
          land(1.5);
        }
        actor.render("combat", 0);
        expect(weapon.position.distanceTo(grip)).toBeLessThan(1e-6);
        if (guardBlade) expect(guardBlade.position.distanceTo(grip)).toBeLessThan(1e-6);
        for (const finger of fingers) expect(finger.quaternion.x).toBeCloseTo(0.6);
        expect(land(0.36).elements).toEqual(midair.elements);
      }
      const guard = model.animations.find((clip) => clip.name === "CastIdle");
      expect(guard?.tracks[1]?.values[0]).toBe(0);
      expect(load).toHaveBeenCalledTimes(1);
    } finally {
      actor.dispose();
    }
  });
}

it("takes the downward swing from its own clip and keeps the sword grip on seek", async () => {
  const { options, hips, model, load } = fixture();
  const slash = new AnimationClip("Slash", 2, []);
  const chop = new AnimationClip("Chop", 1.5, [
    new NumberKeyframeTrack("Hips.position[x]", [0, 1.5], [11, 14]),
  ]);
  model.animations.push(slash, chop);
  const fingers: Bone[] = [];
  for (const digit of ["Index", "Middle", "Ring", "Pinky", "Thumb"]) {
    for (const joint of [1, 2, 3]) {
      const finger = new Bone();
      finger.name = `RightHand${digit}${joint}`;
      model.scene.add(finger);
      fingers.push(finger);
      for (const clip of model.animations)
        clip.tracks.push(
          new QuaternionKeyframeTrack(
            `${finger.name}.quaternion`,
            [0],
            clip === slash ? [0.6, 0, 0, 0.8] : [0, 0, 0, 1],
          ),
        );
    }
  }
  const actor = await createFittedCombatMotion({
    ...options,
    look: {
      ...options.look,
      attachments: [{ profile: "sword", socket: "RightStow", color: "silver" }],
    },
    cues: new Set(["slash"]),
    downward: true,
  });
  try {
    const prepared = load.mock.calls[0]?.[0];
    expect(prepared?.downward).toBe(true);
    expect(prepared?.actionClips).toContainEqual(chops[options.look.body]);
    expect(actor.duration("slash")).toBeCloseTo(1.5);
    const strike = (at: number) => 11 + at * 2;
    const guard = (at: number) => 5 + (at - 0.74) / 1.5;
    for (const [at, expected] of [
      [0.65, strike(0.65)],
      [0.74, strike(0.74)],
      [0.86, (strike(0.86) + guard(0.86)) / 2],
      [1.3, guard(1.3)],
      [0.65, strike(0.65)],
    ] as const) {
      expect(actor.render("slash", at, false)).toBe(true);
      expect(hips.position.x).toBeCloseTo(expected);
      for (const finger of fingers) expect(finger.quaternion.x).toBeCloseTo(0.6);
    }
  } finally {
    actor.dispose();
  }
});

it("rejects a mismatched blade or an incompatible action before loading a model", async () => {
  const { options, load } = fixture();
  const dagger = { socket: "RightStow", profile: "dagger", color: "silver" } as const;
  const sword = { ...dagger, profile: "sword" } as const;
  for (const [primary, cue] of [
    [sword, "thrust"],
    [{ ...sword, profile: "axe", secondary: "gold", grip: "brown" }, "block"],
    [{ ...sword, profile: "axe", secondary: "gold", grip: "brown" }, "thrust"],
    [dagger, "block"],
    [dagger, "throw"],
    [sword, "punch"],
  ] as const) {
    await expect(
      createFittedCombatMotion({
        ...options,
        look: { ...options.look, attachments: [primary] },
        cues: new Set(["slash", cue]),
      }),
    ).rejects.toThrow("Incompatible blade motion");
  }
  expect(load).not.toHaveBeenCalled();
});

it("steps clear of the reindeer before the kick and returns to guard", () => {
  const distance = 4 / Math.sqrt(3);
  const target = { profile: "tundra-reindeer", id: "foe", sandals: true };
  for (const body of ["male", "female"] as const) {
    for (const detail of ["full", "medium", "distant"] as const) {
      const path = planKick(body, target, detail, 1 / 3, distance)!;
      expect(path(0.2).step).toBeDefined();
      const contact = path(kickContact);
      if (body === "male") expect(contact.x).toBeCloseTo(-0.042, 2);
      expect(contact.z).toBeGreaterThan(body === "male" ? 0.39 : 0.53);
      expect(path(kickLength)).toMatchObject({ x: 0, z: 0, yaw: 0 });
    }
  }
});

it("uses the measured shoe reach for each low guard and attacker body", () => {
  const distance = 4 / Math.sqrt(3);
  for (const [body, profile, offset] of [
    ["male", "triceranuggy", 0.004],
    ["female", "triceranuggy", 0.011],
    ["male", "baby-emerald", 0.011],
  ] as const) {
    const target = { profile, id: "foe", sandals: false };
    for (const detail of ["full", "medium", "distant"] as const) {
      const boot = planKick(body, target, detail, 0.999, distance)!;
      const sandal = planKick(
        body,
        { ...target, sandals: true },
        detail,
        0.999,
        distance,
      )!;
      // The step peaks just before the contact frame.
      expect(sandal(0.6).z - boot(0.6).z).toBeCloseTo(offset, 6);
      expect(boot(kickContact).z).toBeGreaterThan(0.25);
      expect(sandal(kickContact).z).toBeLessThan(0.43);
      expect(sandal(kickLength)).toEqual(boot(kickLength));
    }
  }
});

it.each([
  ["male", "thalmyr", 0.05, 0.004, 0.2],
  ["female", "thalmyr", 0.1, 0.008, 0.22],
  ["female", "baby-emerald", 0.13, 0, 0.54],
  ["female", "larry", 0.05, 0.011, 0.2],
  ["male", "aery", 0.12, 0.011, 0.35],
  ["female", "aery", 0.12, 0.011, 0.46],
] as const)(
  "returns the %s fighter to guard after stepping beside %s",
  (body, profile, lateral, reach, limit) => {
    const target = { profile, id: "foe", sandals: true };
    const distance = 4 / Math.sqrt(3);
    for (const detail of ["full", "medium", "distant"] as const) {
      const path = planKick(body, target, detail, 0.25, distance)!;
      const boot = planKick(
        body,
        { ...target, sandals: false },
        detail,
        0.25,
        distance,
      )!;
      expect(path(0.6).x).toBeCloseTo(lateral, 6);
      expect(path(0.6).z - boot(0.6).z).toBeCloseTo(reach, 6);
      expect(path(kickContact).z).toBeGreaterThan(0);
      expect(path(kickContact).z).toBeLessThan(limit);
      expect(path(0).x).toBeCloseTo(0, 6);
      expect(path(kickLength).x).toBeCloseTo(0, 6);
      expect(planKick(body, target, detail, 1.25, distance)?.(kickContact)).toEqual(
        path(kickContact),
      );
      expect(planKick(body, target, detail, 0.25, distance * 2)).toBeUndefined();
    }
  },
);

it("takes a walking step only for the measured long reaches", () => {
  const distance = 4 / Math.sqrt(3);
  for (const body of ["male", "female"] as const) {
    for (const profile of [
      "rust-ferret",
      "seal-charge",
      "sandstalker",
      "mutated-spider",
    ]) {
      const target = { profile, id: "foe", sandals: true };
      for (const detail of ["full", "medium", "distant"] as const) {
        const path = planKick(body, target, detail, 0.25, distance);
        if (!path) throw new Error("Missing step into range");
        expect(path(0.185).step?.weight).toBeGreaterThan(0);
        expect(path(kickLength - 0.235).step?.weight).toBeGreaterThan(0);
        for (const time of [0, 0.32, kickContact, 1, kickLength])
          expect(path(time).step).toBeUndefined();
        for (const time of [0, kickLength]) {
          expect(path(time).x).toBe(0);
          expect(path(time).z).toBe(0);
        }
        expect(path(kickContact).z).toBeGreaterThan(0.48);
        if (profile === "mutated-spider") {
          expect(path(0.6).x).toBeCloseTo(0.04, 6);
          expect(path(kickContact).z).toBeGreaterThan(body === "female" ? 0.72 : 0.63);
          expect(path(kickContact).z).toBeLessThan(body === "female" ? 0.78 : 0.7);
        } else expect(path(kickContact).z).toBeLessThan(0.73);
        expect(planKick(body, target, detail, 0.25, distance * 2)).toBeUndefined();
      }
    }
  }
});

it("tracks the rising crest and steps back on Isonade's closest approach", () => {
  const distance = 4 / Math.sqrt(3);
  for (const detail of ["full", "medium", "distant"] as const) {
    const target = { profile: "isonade", id: "foe", sandals: false };
    const near = planKick("male", target, detail, 1 / 12, distance)!;
    const far = planKick("male", target, detail, 0.75, distance)!;
    expect(near(0.6).x).toBeCloseTo(-0.025, 5);
    expect(near(0.6).z).toBeLessThan(0);
    expect(far(0.6).z).toBeGreaterThan(0.065);
    expect(far(0.6).z).toBeLessThan(0.08);
    expect(far(0)).toEqual(near(0));
    expect(far(kickLength)).toEqual(near(kickLength));
  }
});

it("keeps Baby Emerald outside the wrist mirror on the female guard", () => {
  const target = { profile: "baby-emerald", id: "foe", sandals: true };
  const counter = kickCounter("female", target);
  expect(counter?.mm).toEqual([1360]);
  expect(counter?.lateralMm).toBe(75);
  const step = planKick("female", target, "full", 0, 4 / Math.sqrt(3))!;
  expect(step(0.185).step?.weight).toBeGreaterThan(0);
  expect(step(0.6).step).toBeUndefined();
  expect(step(kickLength)).toMatchObject({ x: 0, z: 0, yaw: 0 });
});

it("steps across the raised coil and keeps the return clear of the guarding arm", () => {
  const distance = 4 / Math.sqrt(3);
  for (const body of ["male", "female"] as const) {
    for (const profile of ["titanboa", "uramaru"]) {
      const target = { profile, id: "foe", sandals: false };
      const counter = kickCounter(body, target);
      if (body === "female" && profile === "titanboa") {
        expect(counter).toEqual({ mm: [923], lateralMm: -90 });
      } else expect(counter?.mm[0]).toBeGreaterThan(1000);
      expect(counter?.mm[0]).toBeLessThan(1300);
      if (body === "male" && profile === "titanboa")
        expect(counter?.lateralMm).toBeGreaterThan(350);
      for (const detail of ["full", "medium", "distant"] as const) {
        const path = planKick(body, target, detail, 0, distance)!;
        const far = planKick(body, target, detail, 0.5, distance)!;
        expect(path(0.6).x).toBeGreaterThan(0.6);
        expect(path(0.6).z).not.toEqual(far(0.6).z);
        expect(path(0.185).step?.weight).toBeGreaterThan(0);
        expect(path(0.6).step).toBeUndefined();
        expect(path(kickLength)).toMatchObject({ x: 0, z: 0, yaw: 0 });
      }
    }
  }
});

it("loads a low strike only for a measured guard and rewinds without moving the idle pose", async () => {
  const { model, load, options, hips } = fixture();
  const target = { profile: "mommy-shark", id: "foe", sandals: true };
  const distance = 4 / Math.sqrt(3);
  const path = planKick("female", target, "medium", 0.75, distance)!;
  const mark = path(kickContact);
  expect(mark.z).toBeGreaterThan(0.1);
  expect(planKick("female", target, "medium", 1.75, distance)?.(kickContact)).toEqual(
    mark,
  );
  expect(planKick("female", target, "medium", 0, distance * 2)).toBeUndefined();
  expect(
    planKick("male", { ...target, profile: "unknown" }, "distant", 0, distance),
  ).toBeUndefined();
  for (const time of [0, kickLength]) {
    const point = path(time);
    expect(Math.abs(point.x) + Math.abs(point.z) + Math.abs(point.yaw)).toBeLessThan(
      1e-6,
    );
  }
  model.animations.push(
    new AnimationClip("kick", kickLength, [
      new NumberKeyframeTrack("Hips.position[x]", [0, kickLength], [12, 13]),
    ]),
  );
  const actor = await createFittedCombatMotion({
    ...options,
    cues: new Set(["punch"]),
    lowStrike: true,
  });
  try {
    expect(load.mock.calls[0]?.[0].actionClips).toEqual([
      actions.female,
      punches.female,
      kicks.female,
    ]);
    actor.render("punch", kickContact, false, undefined, path);
    const contact = hips.position.x;
    expect(contact).toBeGreaterThan(12);
    expect(model.scene.position.z).toBeCloseTo(mark.z);
    actor.render("punch", kickLength, false, undefined, path);
    expect(hips.position.x).toBeCloseTo(5);
    expect(model.scene.position.z).toBeCloseTo(0);
    actor.render("punch", kickContact, false, undefined, path);
    expect(hips.position.x).toBeCloseTo(contact);
    const step = planKick(
      "female",
      { ...target, profile: "sandstalker" },
      "medium",
      0.75,
      distance,
    )!;
    actor.render("punch", 0.185, false, undefined, step);
    const approach = hips.position.x;
    expect(approach).toBeLessThan(8);
    actor.render("punch", kickContact, false, undefined, step);
    expect(hips.position.x).toBeCloseTo(contact);
    actor.render("punch", kickLength - 0.235, false, undefined, step);
    expect(hips.position.x).toBeLessThan(5);
    actor.render("punch", 0.185, false, undefined, step);
    expect(hips.position.x).toBeCloseTo(approach);
    actor.render("punch", 0.185, false, undefined, path);
    expect(hips.position.x).toBeGreaterThan(12);
    const low = planKick(
      "male",
      { ...target, profile: "sandstalker" },
      "distant",
      0.75,
      distance,
    )!;
    actor.render("punch", 0.6, false, undefined, low);
    const angle = Math.PI / 90;
    expect(model.scene.rotation.x).toBeCloseTo(angle, 6);
    expect(model.scene.position.y).toBeCloseTo(0.35 * Math.sin(angle), 6);
    actor.finishPoseBlend?.();
    expect(model.scene.position.y).toBeCloseTo(0.35 * Math.sin(angle), 6);
    actor.render("punch", kickLength, false, undefined, low);
    expect(model.scene.rotation.x).toBe(0);
    expect(model.scene.position.y).toBe(0);
    actor.render("punch", 0.6, false, undefined, low);
    actor.render("combat", 0, true);
    expect(model.scene.rotation.x).toBe(0);
    expect(model.scene.position.y).toBe(0);
    actor.render("punch", 0, false);
    expect(hips.position.x).toBeCloseTo(8);
  } finally {
    actor.dispose();
  }
});

it("keeps the hook opposite the quiver through guard and throw", () => {
  const rig = {
    body: "male",
    hair: { profile: "hair-short", color: "black" },
    parts: ["shirt", "pants", "sandals"],
    dyes: {},
    attachments: [
      {
        socket: "RightStow",
        profile: "sickle",
        color: "steel",
        secondary: "black",
        grip: "red",
        mainHand: true,
      },
      {
        socket: "LeftStow",
        profile: "bow",
        color: "brown",
        secondary: "black",
        grip: "red",
      },
      { socket: "Hips", profile: "weapon-c8b41947d7", color: "gray" },
      { socket: "Head", profile: "bandana", color: "black" },
    ],
  } as const;
  for (const carry of ["combat", "throw", "volley"] as const) {
    const mounted = prepareCombatOutfit(rig, carry);
    expect(mounted?.attachments).toEqual([
      { ...rig.attachments[0], socket: "LeftStow" },
      { ...rig.attachments[1], socket: "RightStow" },
      ...rig.attachments.slice(2),
    ]);
  }
  expect(rig.attachments[0].socket).toBe("RightStow");
});

it("reserves both hands for a matched draw and keeps the quiver clear", () => {
  const wearer: SpriteAppearance = {
    version: 1,
    body: "female",
    layers: [
      { slot: "body", profile: "body", color: "tan" },
      { slot: "shirt", profile: "shirt", color: "red" },
      { slot: "legs", profile: "pants", color: "black" },
      { slot: "feet", profile: "sandals", color: "brown" },
      { slot: "head", profile: "head-soft", color: "tan" },
      { slot: "hair", profile: "hair-long", color: "brown" },
    ],
  };
  const dress = (...layers: SpriteAppearance["layers"]) => ({
    ...wearer,
    layers: wearer.layers.concat(layers),
  });
  const primary = { slot: "HAND_1", profile: "bow", color: "brown" };
  const secondary = { ...primary, slot: "HAND_2", mirror: true };
  expect(canShootBow(dress(primary))).toBe(true);
  expect(canShootBow(dress(secondary, { ...primary, profile: "armarmour" }))).toBe(
    true,
  );
  expect(canShootBow({ ...dress(primary), body: "male" })).toBe(true);
  const kunai = { slot: "THROWN", profile: "weapon-c8b41947d7", color: "gray" };
  for (const profile of ["sword", "axe", "dagger"]) {
    const spare = { ...secondary, profile };
    const pair = { ...dress(primary, spare), body: "male" as const };
    expect(canShootBow(pair)).toBe(true);
    expect(canShootBow(dress(primary, spare))).toBe(profile === "dagger");
    expect(canShootBow({ ...pair, layers: [...pair.layers, kunai] })).toBe(true);
    expect(canShootBow(dress(primary, spare, kunai))).toBe(false);
    expect(
      canShootBow({
        ...pair,
        layers: [primary, { ...spare, mirror: false }, ...wearer.layers],
      }),
    ).toBe(false);
    expect(canShootBow({ ...pair, layers: [...pair.layers, spare] })).toBe(false);
  }
  expect(canShootBow(dress(secondary, { ...secondary, profile: "dagger" }))).toBe(
    false,
  );
  const archer = {
    ...dress(secondary, { ...primary, profile: "armarmour" }),
    body: "male" as const,
  };
  expect(canShootBow(archer)).toBe(true);
  for (const [slot, profile] of [
    ["HEAD", "helmet-horned"],
    ["ITEM_1", "weapon-f08fab6aa1"],
    ["beard", "beard-full"],
    ["HAND_1", "sword"],
  ] as const) {
    expect(
      canShootBow({
        ...archer,
        layers: [...archer.layers, { slot, profile, color: "brown" }],
      }),
    ).toBe(false);
  }
  expect(canShootBow(dress({ ...secondary, mirror: false }))).toBe(false);
  expect(canShootBow(wearer)).toBe(false);
  expect(canShootBow(dress(primary, secondary))).toBe(false);
  const hook = { ...secondary, profile: "hachiwara" };
  expect(canShootBow(dress(primary, hook))).toBe(true);
  expect(canShootBow(dress(primary, hook, kunai))).toBe(false);
  const offHand = (profile: string, ...extras: SpriteAppearance["layers"]) => ({
    ...dress(secondary, { ...primary, profile }, ...extras),
    body: "male" as const,
  });
  const armour = { slot: "CHEST", profile: "kitsune-armor", color: "red" };
  const mainSword = { ...primary, profile: "sword" };
  const faceMask = { slot: "HEAD", profile: "mask", color: "black" };
  const maskedSword = dress(mainSword, secondary, armour, faceMask);
  expect(unarmedGuard(maskedSword, "stowed")).toBe(true);
  expect(canShootBow(maskedSword)).toBe(true);
  expect(canShootBow(dress(mainSword, secondary, armour, faceMask, kunai))).toBe(false);
  expect(canShootBow(offHand("hachiwara"))).toBe(true);
  expect(
    canShootBow(dress({ ...primary, profile: "paired-daggers" }, secondary, kunai)),
  ).toBe(true);
  expect(canShootBow(dress({ ...primary, profile: "paired-daggers" }, secondary))).toBe(
    false,
  );
  const carried = offHand("sword");
  expect(canShootBow(carried)).toBe(true);
  expect(canShootBow({ ...carried, layers: [...carried.layers].reverse() })).toBe(true);
  expect(canShootBow(offHand("sword", secondary))).toBe(false);
  expect(canShootBow(offHand("sword", { ...primary, profile: "armarmour" }))).toBe(
    false,
  );
  expect(canShootBow(offHand("spear", kunai))).toBe(true);
  expect(canShootBow(offHand("spear"))).toBe(false);
  expect(canShootBow(offHand("sickle", kunai))).toBe(false);
  expect(canShootBow({ ...carried, body: "female" })).toBe(false);
  const masked = dress(
    secondary,
    { ...primary, profile: "whip" },
    { slot: "FACE", profile: "mask", color: "red" },
  );
  expect(canShootBow(masked)).toBe(true);
  expect(canShootBow({ ...masked, layers: [...masked.layers, kunai] })).toBe(false);
  const mainBow = (profile: string, ...extras: SpriteAppearance["layers"]) => ({
    ...dress({ ...secondary, profile }, primary, ...extras),
    body: "male" as const,
  });
  const helm = { slot: "HEAD", profile: "helmet-horned", color: "black" };
  const mirror = { slot: "ITEM_1", profile: "weapon-f08fab6aa1", color: "gold" };
  for (const profile of ["bow", "sickle"]) {
    const pair = mainBow(profile);
    expect(canShootBow(pair)).toBe(true);
    expect(canShootBow({ ...pair, layers: [...pair.layers].reverse() })).toBe(true);
    expect(canShootBow(mainBow(profile, kunai))).toBe(false);
    expect(canShootBow(mainBow(profile, secondary))).toBe(false);
    expect(canShootBow(mainBow(profile, primary))).toBe(false);
    expect(canShootBow({ ...pair, body: "female" })).toBe(false);
  }
  expect(canShootBow(mainBow("katana", helm, kunai))).toBe(true);
  expect(canShootBow(mainBow("katana", helm))).toBe(false);
  expect(canShootBow(mainBow("armarmour", mirror))).toBe(true);
  expect(canShootBow(mainBow("gloves", helm))).toBe(true);
  expect(canShootBow(mainBow("whip", mirror))).toBe(true);
  expect(canShootBow(mainBow("whip", mirror, kunai))).toBe(true);
  expect(canShootBow(mainBow("fan", helm, kunai))).toBe(true);
  expect(canShootBow(mainBow("fan", helm))).toBe(false);
  const crown = { slot: "KEYSTONE", profile: "crown", color: "gold" };
  expect(canShootBow(mainBow("spear", kunai, crown))).toBe(true);
  expect(canShootBow(mainBow("fan", kunai, crown))).toBe(false);
  for (const profile of ["spear", "katana"]) {
    const pair = mainBow(profile);
    const cropped = pair.layers.map((l) =>
      l.slot === "hair" ? { ...l, profile: "hair-short" } : l,
    );
    expect(canShootBow(pair)).toBe(false);
    expect(canShootBow({ ...pair, layers: cropped })).toBe(true);
    expect(canShootBow(mainBow(profile, kunai))).toBe(true);
    expect(canShootBow({ ...pair, body: "female", layers: cropped })).toBe(false);
  }
  for (const profile of ["spear", "fan", "whip", "katana"]) {
    const spare = { ...secondary, profile };
    expect(canShootBow(dress(primary, spare, kunai))).toBe(false);
    expect(
      canShootBow({
        ...dress(primary, { ...spare, mirror: false }, kunai),
        body: "male",
      }),
    ).toBe(false);
  }
  expect(canShootBow(dress(primary, mirror))).toBe(false);
  const sword = { ...secondary, profile: "sword" };
  const katana = { ...secondary, profile: "katana" };
  const band = { ...helm, profile: "headband" };
  const hood = { ...helm, profile: "hood-horned" };
  const guard = { ...secondary, profile: "armarmour" };
  const shield = { ...mirror, slot: "ITEM_2", profile: "shield" };
  const bracer = { ...primary, profile: "armarmour" };
  const mask = { ...helm, profile: "mask" };
  const mirrored = dress(bracer, secondary, mirror, mask);
  const cropped = mirrored.layers.map((l) =>
    l.slot === "hair" ? { ...l, profile: "hair-short" } : l,
  );
  expect(canShootBow(mirrored)).toBe(false);
  expect(canShootBow({ ...mirrored, layers: cropped })).toBe(true);
  expect(canShootBow({ ...mirrored, body: "male" })).toBe(true);
  const crowned = {
    ...wearer,
    body: "male" as const,
    layers: [
      ...cropped.filter((l) => l.slot !== "HAND_1" && l !== mirror),
      shield,
      crown,
    ],
  };
  expect(canShootBow(crowned)).toBe(true);
  expect(canShootBow({ ...crowned, layers: [...crowned.layers, bracer] })).toBe(false);
  expect(canShootBow(dress(primary, mirror, sword, band))).toBe(true);
  expect(canShootBow(dress(primary, mirror, guard, shield, band))).toBe(true);
  expect(canShootBow(dress(primary, mirror, katana, helm))).toBe(true);
  expect(canShootBow(dress(primary, mirror, sword, hood, kunai))).toBe(true);
  expect(canShootBow(dress(primary, crown, katana, hood, kunai))).toBe(true);
  expect(canShootBow(dress(primary, crown, katana, hood))).toBe(false);
  expect(canShootBow(dress(primary, sword, mirror, helm))).toBe(false);
  expect(canShootBow(dress(primary, guard, shield, band))).toBe(false);
  expect(
    canShootBow({
      ...wearer,
      layers: [
        ...wearer.layers.filter(({ slot }) => slot !== "hair"),
        { slot: "hair", profile: "hair-short", color: "brown" },
        primary,
        { ...secondary, profile: "whip" },
        mirror,
      ],
    }),
  ).toBe(true);
  expect(
    canShootBow(dress(primary, { slot: "BACK", profile: "cloak", color: "navy" })),
  ).toBe(false);
});

it.each(["female", "male"] as const)(
  "samples the %s draw, release and recovery on one clock through hits, falls and rewinds",
  async (body) => {
    const { model, hips, options, load } = fixture();
    const entry = 0.28,
      release = entry + 31 / 30 + 0.125,
      period = 52 / 30;
    const clip = (name: string, duration: number, from: number) =>
      new AnimationClip(name, duration, [
        new NumberKeyframeTrack(
          "Hips.position[x]",
          [0, duration],
          [from, from + duration],
        ),
      ]);
    model.animations.push(clip("Draw", release, 0), clip("Shoot", period, entry));
    const mount = { show: vi.fn(), align: vi.fn(), dispose: vi.fn(), entry, release };
    vi.spyOn(archery, "bindCombatBow").mockResolvedValue(mount);
    throwingHand(hips, model.skeleton);
    const ammo = new Mesh();
    ammo.name = "Shuriken";
    hips.add(ammo);
    const m = await createFittedCombatMotion({
      ...options,
      look: {
        ...options.look,
        body,
        attachments: [
          {
            profile: "bow",
            socket: "RightStow",
            color: "blue",
            secondary: "gold",
            grip: "black",
          },
          { profile: "shuriken", socket: "Hips", color: "black" },
        ],
      },
      cues: new Set(["shoot", "die", "hurt"]),
    });
    expect(load.mock.calls[0]?.[0].actionClips).toContainEqual(bowClips[body]);
    expect(archery.bindCombatBow).toHaveBeenCalledWith(
      model.scene,
      options.signal,
      body,
    );
    m.setStarEquipped?.(false);
    const length = m.duration("shoot");
    expect(length).toBeCloseTo(entry + period, 6);
    expect((m.contact("shoot") ?? 0) * length).toBeCloseTo(release, 6);
    expect(m.readyFor("spellcast")).toBe(false);
    for (const t of [0, 0.9, release, release + 0.07, length]) {
      expect(m.render("shoot", t, false)).toBe(true);
      expect(hips.position.x).toBeCloseTo(t, 6);
      expect(mount.show).toHaveBeenLastCalledWith(t, "medium");
    }
    for (const cue of ["hurt", "die", "walk", "combat"] as const) {
      expect(m.render(cue, 0.1, false)).toBe(true);
      expect(mount.show).toHaveBeenLastCalledWith(undefined, "medium");
      expect(m.render("shoot", release, false)).toBe(true);
      expect(hips.position.x).toBeCloseTo(release, 6);
    }
    expect(ammo.visible).toBe(false);
    m.setStarEquipped?.(true);
    m.render("combat", 0);
    expect(ammo.visible).toBe(true);
    m.finishPoseBlend?.();
    expect(mount.align).toHaveBeenCalledTimes(1);
    m.dispose();
    m.dispose();
    expect(mount.dispose).toHaveBeenCalledTimes(1);
  },
);
