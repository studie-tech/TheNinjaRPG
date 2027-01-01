import { afterEach, expect, it, vi } from "bun:test";
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  CanvasTexture,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  Vector3,
} from "three";
import { createCharacterSilhouette } from "@/libs/rendering/world3d/characterSilhouette";
import {
  completeFittedAppearance,
  fittedAppearance,
  fittedPortraitClip,
} from "@/libs/rendering/world3d/fittedAppearance";
import {
  fittedAttachmentMesh,
  wornFittedAttachments,
} from "@/libs/rendering/world3d/fittedAttachment";
import {
  acquireFittedClothing,
  bindFittedDrape,
  bindFittedStride,
  fittedSoleHeight,
  neutralCloak,
  sharesFittedSkeleton,
  wornFittedParts,
} from "@/libs/rendering/world3d/fittedClothing";
import {
  dyeFittedPixels,
  dyeFittedSkin,
  wornFittedDyes,
} from "@/libs/rendering/world3d/fittedDyes";
import { fittedOutfitVariant } from "@/libs/rendering/world3d/fittedGuard";
import { wornFittedHair } from "@/libs/rendering/world3d/fittedHair";
import * as fittedPaint from "@/libs/rendering/world3d/fittedPaintClient";
import { foxTailPants, foxTailShorts } from "@/libs/rendering/world3d/foxEquipment";
import { worldNpcAppearances } from "@/libs/rendering/world3d/npcAppearances";

import { facialHairStyleProfiles, hairStyleProfiles } from "@/validators/register";

afterEach(() => vi.restoreAllMocks());

const layer = (clothing = false) => {
  const geometry = new BufferGeometry();
  geometry.setIndex([0, 1, 2]);
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  if (clothing)
    geometry.setAttribute(
      "color",
      new BufferAttribute(new Uint8Array(12).fill(127), 4, true),
    );
  const map = new CanvasTexture(document.createElement("canvas"));
  map.flipY = false;
  const mesh = new SkinnedMesh(geometry, new MeshStandardMaterial({ map }));
  const root = new Bone();
  root.name = "Hips";
  mesh.bind(new Skeleton([root]));
  mesh.userData.soleSamples = clothing ? [2] : [0, 1];
  return mesh;
};
it("measures the current footwear instead of assuming a fixed sole height", () => {
  const mesh = layer();
  const point = new Vector3();
  const scene = new Group();
  scene.add(mesh);
  scene.position.y = 5;
  const sample = vi
    .spyOn(mesh, "getVertexPosition")
    .mockImplementation((index, p) => p.set(0, [0.01, 0.02, -0.015][index]!, 0));
  expect(fittedSoleHeight(mesh, [0, 1], point, scene)).toBeCloseTo(0.01);
  expect(point.setFromMatrixPosition(mesh.matrixWorld).y).toBe(5);
  expect(fittedSoleHeight(mesh, [0, 1, 2], point)).toBeCloseTo(-0.015);
  expect(sample).toHaveBeenCalledTimes(5);
});

it("poses only the sole chains before rendering, including a change of weighted joints", () => {
  const scene = new Group();
  const skin = layer();
  const hips = new Bone(),
    foot = new Bone(),
    toe = new Bone(),
    hand = new Bone();
  scene.add(skin, hips);
  hips.add(foot, hand);
  foot.add(toe);
  skin.skeleton.dispose();
  skin.bind(new Skeleton([hips, foot, toe, hand]));
  const indices = new BufferAttribute(new Uint8Array([2, 1, 3, 0]), 4);
  skin.geometry.setAttribute("skinIndex", indices);
  skin.geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array([0.75, 0.25, 0, 0]), 4),
  );
  const soles = [0];
  const point = new Vector3();
  const refresh = vi.spyOn(hand, "updateMatrix");
  scene.position.set(1, -3, 5);
  scene.scale.setScalar(1.7);
  skin.position.y = -0.5;
  hips.rotation.x = 0.21;
  foot.position.y = -0.7;
  toe.position.set(0, -0.2, 0.14);
  hand.position.y = 1.2;
  const low = fittedSoleHeight(skin, soles, point, scene);
  expect(refresh).not.toHaveBeenCalled();
  scene.updateMatrixWorld(true);
  expect(low).toBe(skin.getVertexPosition(0, point).y);
  expect(refresh).toHaveBeenCalledTimes(1);

  indices.setX(0, 3);
  indices.needsUpdate = true;
  hand.position.y = 0.1;
  const changed = fittedSoleHeight(skin, soles, point, scene);
  expect(refresh).toHaveBeenCalledTimes(2);
  scene.updateMatrixWorld(true);
  expect(changed).toBe(skin.getVertexPosition(0, point).y);
  skin.geometry.dispose();
  skin.material.map?.dispose();
  skin.material.dispose();
  skin.skeleton.dispose();
});

it("samples each sole joint once per pose and follows bind, geometry and morph changes", () => {
  const mesh = layer();
  const root = new Bone(),
    toe = new Bone();
  root.add(toe);
  mesh.add(root);
  mesh.bind(new Skeleton([root, toe]));
  const geometry = mesh.geometry;
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint8Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]), 4),
  );
  const weights = new BufferAttribute(
    new Uint8Array([157, 98, 0, 0, 80, 174, 0, 0, 35, 220, 0, 0]),
    4,
    true,
  );
  geometry.setAttribute("skinWeight", weights);
  const soles = [0, 1, 2],
    point = new Vector3();
  const sample = () => {
    mesh.updateMatrixWorld(true);
    const expected = Math.min(...soles.map((i) => mesh.getVertexPosition(i, point).y));
    const last = point.clone();
    const transform = vi.spyOn(Matrix4.prototype, "multiplyMatrices");
    const result = fittedSoleHeight(mesh, soles, point);
    const calls = transform.mock.calls.length;
    transform.mockRestore();
    expect(result).toBe(expected);
    expect(point).toEqual(last);
    return calls;
  };
  mesh.position.set(-7, 1.3, 1.8);
  mesh.rotation.y = 0.72;
  toe.rotation.z = -0.42;
  expect(sample()).toBe(2);
  toe.position.y = -1.38;
  expect(sample()).toBe(2);
  mesh.bindMatrix.makeTranslation(0, 0.35, 0);
  expect(sample()).toBe(2);
  weights.setXY(1, 0.9, 0.1);
  weights.needsUpdate = true;
  expect(sample()).toBe(2);
  const next = geometry.clone();
  next.translate(0.1, 0.2, 0);
  mesh.geometry = next;
  expect(sample()).toBe(2);
  next.morphAttributes.position = [
    new BufferAttribute(new Float32Array([0, -3, 0, 0, 0, 0, 0, 0, 0]), 3),
  ];
  next.morphTargetsRelative = true;
  mesh.morphTargetInfluences = [0.5];
  sample();
  next.dispose();
  geometry.dispose();
  mesh.material.map?.dispose();
  mesh.material.dispose();
  mesh.skeleton.dispose();
});

it("requires free hands for guard without restricting walking or idle", () => {
  const headband = { socket: "Head", profile: "bandana", color: "red" } as const;
  expect(fittedPortraitClip("combat", [])).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [headband])).toBe("Unarmed");
  expect(fittedPortraitClip("spellcast", [headband])).toBe("Spellcast");
  expect(fittedPortraitClip("hurt", [headband])).toBe("Hurt");
  for (const socket of ["RightHand", "LeftHand"] as const) {
    const armed = [headband, { socket, profile: "katana", color: "black" }] as const;
    for (const action of ["combat", "block", "punch", "spellcast", "hurt"] as const)
      expect(fittedPortraitClip(action, armed)).toBeUndefined();
    expect(fittedPortraitClip("walk", armed)).toBe("Walk");
    expect(fittedPortraitClip("stand", armed)).toBe("Idle");
    expect(fittedPortraitClip("idle", armed)).toBe("Idle");
  }
});

it("keeps the jab clear of the chin, armour and the opposite shoulder", () => {
  const male = { body: "male", parts: ["shirt"], hair: null } as const;
  const female = { ...male, body: "female" } as const;
  const dye = { color: "red", secondary: "black", grip: "gray", trim: "white" };
  const mask = { ...dye, socket: "Head", profile: "mask" } as const;
  const cowl = { ...dye, socket: "Head", profile: "field-cowl" } as const;
  const blade = { ...dye, socket: "RightStow", profile: "sword" } as const;
  const bow = { ...dye, socket: "LeftStow", profile: "bow" } as const;
  expect(
    fittedPortraitClip("punch", [], { ...female, parts: ["crosswind-stole"] }),
  ).toBeUndefined();
  expect(fittedPortraitClip("punch", [])).toBeUndefined();
  expect(fittedPortraitClip("punch", [mask, cowl], male)).toBe("Punch");
  expect(fittedPortraitClip("punch", [cowl], male)).toBeUndefined();
  expect(fittedPortraitClip("punch", [blade], male)).toBe("Punch");
  expect(fittedPortraitClip("punch", [blade], female)).toBeUndefined();
  expect(fittedPortraitClip("punch", [bow], female)).toBe("Punch");
  expect(
    fittedPortraitClip("punch", [bow], {
      ...male,
      hair: { profile: "hair-long", color: "black" },
    }),
  ).toBeUndefined();
  expect(fittedPortraitClip("punch", [blade, blade], male)).toBeUndefined();
  expect(
    fittedPortraitClip("punch", [], { ...female, parts: ["plate"] }),
  ).toBeUndefined();
  const beard = { socket: "Head", profile: "beard-long", color: "black" } as const;
  const plain = { ...male, parts: ["shirt", "pants", "sandals"] } as const;
  expect(fittedPortraitClip("punch", [beard], plain)).toBe("Punch");
  expect(fittedPortraitClip("punch", [beard], { ...plain, body: "female" })).toBe(
    "Punch",
  );
  for (const collar of ["beads", "necklace", "scarf"] as const) {
    expect(
      fittedPortraitClip("punch", [beard], {
        ...plain,
        parts: [...plain.parts, collar],
      }),
    ).toBeUndefined();
  }
  expect(fittedPortraitClip("combat", [beard], plain)).toBe("Unarmed");
  for (const profile of ["lynx-cowl", "cross-visor"] as const) {
    const item = { ...dye, socket: "Head", profile } as const;
    expect(fittedPortraitClip("punch", [item], male)).toBeUndefined();
    expect(fittedPortraitClip("combat", [item], male)).toBe("Unarmed");
  }
});

it("gathers the loose fringe for a jab when the collar and fist are clear", () => {
  const shuriken = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const beard = { socket: "Head", profile: "beard-long", color: "black" } as const;
  for (const body of ["male", "female"] as const) {
    const look = {
      body,
      parts: ["shirt", "pants", "sandals"],
      hair: { profile: "hairstyle-0f0698794a", color: "black" },
    } as const;
    expect(fittedPortraitClip("punch", [shuriken], look)).toBe("Punch");
    expect(fittedPortraitClip("punch", [beard, shuriken], look)).toBeUndefined();
    expect(
      fittedPortraitClip("punch", [shuriken], {
        ...look,
        parts: [...look.parts, "scarf"],
      }),
    ).toBeUndefined();
  }
});

it("keeps the blocking arm clear of competing mounts", () => {
  const head = { socket: "Head", profile: "bandana", color: "red" } as const;
  const belt = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  const male = { body: "male", parts: ["shirt"], hair: null } as const;
  const female = { ...male, body: "female" } as const;
  const dye = { color: "red", secondary: "black", grip: "gray", trim: "white" };
  const bow = { ...dye, socket: "LeftStow", profile: "bow" } as const;
  const mirror = {
    ...dye,
    socket: "LeftForeArm",
    profile: "weapon-f08fab6aa1",
  } as const;
  const shield = { ...dye, socket: "RightForeArm", profile: "shield" } as const;
  const plain = { ...male, parts: ["shirt", "pants", "sandals"] } as const;
  expect(fittedPortraitClip("block", [shield, bow], plain)).toBe("Block");
  expect(
    fittedPortraitClip(
      "block",
      [shield, { socket: "Head", profile: "beard-long", color: "black" }],
      plain,
    ),
  ).toBeUndefined();
  for (const profile of ["katana", "sword"] as const) {
    const strap = { ...dye, socket: "RightStow", profile } as const;
    expect(fittedPortraitClip("block", [shield, strap], plain)).toBe("Block");
    expect(fittedPortraitClip("block", [shield, strap], male)).toBeUndefined();
    expect(
      fittedPortraitClip("block", [shield, { ...strap, socket: "LeftStow" }], plain),
    ).toBe("Block");
  }
  expect(fittedPortraitClip("block", [])).toBe("Block");
  expect(fittedPortraitClip("block", [head, belt, bow, mirror], female)).toBe("Block");
  for (const profile of ["dagger", "katana", "sword"] as const) {
    const right = { ...dye, socket: "RightStow", profile } as const;
    expect(fittedPortraitClip("block", [right], male)).toBe("Block");
    expect(fittedPortraitClip("block", [right], female)).toBeUndefined();
  }
  for (const extra of [
    { ...dye, socket: "Head", profile: "headwear-1937fffde3" },
    { ...dye, socket: "RightStow", profile: "hachiwara" },
    { ...dye, socket: "RightForeArm", profile: "shield" },
    { ...belt, profile: "weapon-c8b41947d7" },
  ] as const) {
    expect(fittedPortraitClip("block", [head, belt, extra], male)).toBeUndefined();
  }
  expect(
    fittedPortraitClip("block", [head], { ...male, parts: ["cooper-regalia"] }),
  ).toBeUndefined();
  const longHair = {
    ...female,
    hair: { profile: "hair-long", color: "black" },
  } as const;
  expect(fittedPortraitClip("block", [bow], longHair)).toBeUndefined();
  expect(fittedPortraitClip("combat", [bow], longHair)).toBe("Unarmed");
  expect(fittedPortraitClip("block", [bow, bow], male)).toBeUndefined();
});

it("uses the combat straps for raised hands while respecting collar and hip clearance", () => {
  const male = {
    body: "male",
    parts: ["shirt", "pants", "sandals"],
    hair: { profile: "hair-long", color: "black" },
  } as const;
  const female = { ...male, body: "female" } as const;
  const dye = { color: "red", secondary: "black", grip: "gray", trim: "white" };
  const hook = { ...dye, socket: "RightStow", profile: "hachiwara" } as const;
  const sword = { ...hook, profile: "sword" } as const;
  const bow = { ...dye, socket: "LeftStow", profile: "bow" } as const;
  const beard = { socket: "Head", profile: "beard-long", color: "black" } as const;
  for (const [action, clip] of [
    ["punch", "Punch"],
    ["block", "Block"],
  ] as const) {
    expect(fittedPortraitClip(action, [hook], female)).toBe(clip);
    expect(fittedPortraitClip(action, [sword], female)).toBe(clip);
    expect(fittedPortraitClip(action, [bow], male)).toBe(clip);
    expect(fittedPortraitClip(action, [hook, bow], female)).toBeUndefined();
    expect(fittedPortraitClip(action, [hook, hook], male)).toBeUndefined();
  }
  expect(
    fittedPortraitClip("punch", [beard, hook], {
      ...male,
      parts: [...male.parts, "beads"],
    }),
  ).toBeUndefined();
  const dagger = { ...hook, profile: "dagger" } as const;
  expect(fittedPortraitClip("block", [dagger], female)).toBe("Block");
  expect(
    fittedPortraitClip("block", [dagger], {
      ...female,
      hair: { profile: "hairstyle-1cfcf00a94", color: "black" },
    }),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("block", [dagger], {
      ...female,
      parts: [...female.parts, "belt"],
    }),
  ).toBe("Block");
});

it("uses the plated jab and keeps a loose outer sickle out of a shield block", () => {
  const plate = {
    body: "female",
    parts: ["pants", "boots", "plate", "armarmour"],
    hair: { profile: "hair-long", color: "black" },
  } as const;
  expect(fittedPortraitClip("punch", [], plate)).toBe("Punch");
  expect(
    fittedPortraitClip("punch", [], { ...plate, parts: [...plate.parts, "scarf"] }),
  ).toBeUndefined();
  const male = { ...plate, body: "male" } as const;
  const dye = { color: "red", secondary: "black", grip: "gray", trim: "white" };
  const shield = { ...dye, socket: "RightForeArm", profile: "shield" } as const;
  const sword = { ...dye, socket: "RightStow", profile: "sword" } as const;
  const sickle = { ...dye, socket: "LeftStow", profile: "sickle" } as const;
  expect(fittedPortraitClip("block", [shield, sword], male)).toBe("Block");
  expect(fittedPortraitClip("block", [shield, sword, sickle], male)).toBeUndefined();
});

it("keeps the jaw pivot available under a tucked fringe or a short trim", () => {
  const look = {
    body: "male",
    parts: ["shirt", "pants", "sandals"],
    hair: { profile: "hairstyle-9ccd189326", color: "red" },
  } as const;
  const beard = { profile: "beard-long", socket: "Head", color: "black" } as const;
  const trim = { ...beard, profile: "facial-hair-e5f850fd49" } as const;
  const star = { socket: "Hips", profile: "shuriken", color: "black" } as const;
  expect(fittedPortraitClip("punch", [beard, star], look)).toBe("Punch");
  expect(
    fittedPortraitClip("punch", [beard, star], {
      ...look,
      parts: [...look.parts, "beads"],
    }),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("punch", [trim], {
      ...look,
      hair: { profile: "hairstyle-ebae4419ab", color: "black" },
    }),
  ).toBe("Punch");
});

it("keeps the waist knife seated between opposing sheaths during both guard motions", () => {
  const armour = {
    body: "male",
    hair: null,
    parts: ["pants", "skirt", "footarmour", "plate", "necklace"],
  } as const;
  const dye = { color: "blue", secondary: "gold", grip: "brown", trim: "black" };
  const items = [
    { profile: "piercing", socket: "Head", color: "silver" },
    { ...dye, profile: "trident", socket: "RightStow" },
    { ...dye, profile: "katana", socket: "LeftStow" },
    { ...dye, profile: "helmet-horned", socket: "Head" },
    { profile: "mask", socket: "Head", color: "purple" },
    { ...dye, profile: "dagger", socket: "WaistStow" },
  ] as const;
  for (const [motion, clip] of [
    ["punch", "Punch"],
    ["block", "Block"],
  ] as const) {
    expect(fittedPortraitClip(motion, items, armour)).toBe(clip);
    expect(
      fittedPortraitClip(
        motion,
        items.filter((item) => item.socket !== "LeftStow"),
        armour,
      ),
    ).toBeUndefined();
  }
});

it("requires the full scarf and stow combination to clear the guard", () => {
  const scarf = {
    socket: "Spine2",
    profile: "long-field-scarf",
    color: "blue",
    secondary: "blue",
  } as const;
  const spear = {
    socket: "RightStow",
    profile: "streamered-leaf-spear",
    color: "blue",
    secondary: "brown",
    grip: "blue",
  } as const;
  const hood = {
    socket: "Head",
    profile: "watch-hood",
    color: "black",
    secondary: "blue",
  } as const;
  const watch = {
    body: "male",
    parts: ["watch-pauldrons", "draped-field-tabard"],
    hair: null,
  } as const;
  const rounded = { ...hood, profile: "rounded-hood" } as const;
  const visor = { ...hood, profile: "ridged-guard-visor" } as const;
  for (const shoulders of ["watch-pauldrons", "field-shoulder-guards"] as const) {
    const guard = {
      ...watch,
      parts: [shoulders, "lapped-guard-cuirass", "low-neck-wrap"],
    } as const;
    expect(fittedPortraitClip("hurt", [visor, scarf, rounded], guard)).toBe("Hurt");
    expect(fittedPortraitClip("hurt", [scarf, rounded], guard)).toBeUndefined();
    expect(fittedPortraitClip("hurt", [scarf, visor], guard)).toBeUndefined();
    expect(
      fittedPortraitClip("hurt", [scarf, rounded, visor, spear], guard),
    ).toBeUndefined();
    expect(
      fittedPortraitClip("hurt", [scarf, rounded, visor], { ...guard, body: "female" }),
    ).toBeUndefined();
    for (const missing of guard.parts) {
      expect(
        fittedPortraitClip("hurt", [scarf, rounded, visor], {
          ...guard,
          parts: guard.parts.filter((part) => part !== missing),
        }),
      ).toBeUndefined();
    }
  }
  expect(fittedPortraitClip("hurt", [scarf, hood, spear], watch)).toBe("Hurt");
  expect(
    fittedPortraitClip("hurt", [spear, scarf, hood], { ...watch, body: "female" }),
  ).toBeUndefined();
  expect(fittedPortraitClip("hurt", [scarf, spear], watch)).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", [scarf, hood, spear, spear], watch),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", [scarf, hood, spear], { ...watch, parts: [] }),
  ).toBeUndefined();
  expect(fittedPortraitClip("combat", [scarf])).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [spear, hood, scarf])).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [scarf, spear])).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [spear])).toBeUndefined();
  expect(fittedPortraitClip("combat", [scarf, spear, spear])).toBeUndefined();
  expect(
    fittedPortraitClip("combat", [scarf, { ...spear, socket: "LeftStow" }]),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("combat", [scarf, { ...spear, profile: "katana" }]),
  ).toBeUndefined();
  for (const action of ["hurt", "spellcast"] as const) {
    expect(fittedPortraitClip(action, [scarf, spear])).toBeUndefined();
    expect(fittedPortraitClip(action, [scarf])).toBeUndefined();
  }
});

it("fits the courier visor only on the complete masked uniform", () => {
  const courier = worldNpcAppearances.find(({ files }) =>
    files.includes("ai-sprite-20261018-gocAYWKP6NwO3YXFHfPV_-main-60ab311f15ee.webp"),
  );
  if (!courier) throw new Error("Missing courier appearance");
  const equipment = {
    category: "equipment" as const,
    replacesBodyParts: [],
    defaultColor: "gray",
    defaultEyes: "blue",
  };
  const look = fittedAppearance(courier.appearance, {
    designs: {
      "trousers-dc67cb83f6": { ...equipment, replacementSlots: ["legs"] },
      "shoes-eee79e3fc1": { ...equipment, replacementSlots: ["feet"] },
    },
  });
  expect(fittedOutfitVariant(look, look.attachments)?.courier).toBe(true);
  const uncovered = look.attachments.filter(({ profile }) => profile !== "mask");
  const variant = fittedOutfitVariant(look, uncovered);
  expect(variant?.mount).toBe("platedScarf");
  expect(variant?.courier).toBe(false);
});

it("keeps the armoured scarf specific to its mask and shoulder plates", () => {
  const scarf = {
    socket: "Spine2",
    profile: "long-field-scarf",
    color: "blue",
    secondary: "gray",
  } as const;
  const mask = {
    socket: "Head",
    profile: "mask",
    color: "black",
    secondary: "gold",
  } as const;
  const blade = { socket: "RightStow", profile: "katana", color: "gray" } as const;
  const armour = {
    body: "male",
    hair: { profile: "hair-long", color: "black" },
    parts: ["segmented-field-vest", "armarmour", "lacquer-pauldrons", "gloves"],
  } as const;
  const kit = [scarf, blade, mask];
  expect(fittedOutfitVariant(armour, kit)?.mount).toBe("armouredScarf");
  expect(fittedPortraitClip("hurt", kit, armour)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", [scarf, blade], armour)).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", kit, { ...armour, parts: ["segmented-field-vest"] }),
  ).toBeUndefined();
});

it("keeps a scarf clear of the stowed katana for compatible hair cuts", () => {
  const scarf = {
    socket: "Spine2",
    profile: "long-field-scarf",
    color: "blue",
    secondary: "gray",
  } as const;
  const sword = { socket: "RightStow", profile: "katana", color: "gray" } as const;
  for (const profile of [null, "hair-long", "hair-windswept"] as const) {
    const wardrobe = {
      body: "male",
      hair: profile && { profile, color: "red" },
      parts: [],
    } as const;
    expect(fittedPortraitClip("combat", [sword, scarf], wardrobe)).toBe("Unarmed");
    expect(fittedPortraitClip("hurt", [scarf, sword], wardrobe)).toBeUndefined();
    expect(
      fittedPortraitClip("combat", [scarf, scarf, sword], wardrobe),
    ).toBeUndefined();
  }
  const long = {
    body: "female",
    hair: { profile: "hairstyle-0f0698794a", color: "black" },
    parts: [],
  } as const;
  expect(fittedPortraitClip("combat", [scarf, sword], long)).toBeUndefined();
  const tails = { ...long, parts: ["sash", "duelist-tails"] } as const;
  expect(fittedPortraitClip("combat", [scarf, sword], tails)).toBe("Unarmed");
  const armoured = {
    ...tails,
    parts: [...tails.parts, "sleeved-segmented-cuirass", "armarmour"],
  } as const;
  expect(fittedPortraitClip("hurt", [scarf, sword], tails)).toBeUndefined();
  expect(fittedPortraitClip("hurt", [scarf, sword], armoured)).toBe("Hurt");
  expect(fittedOutfitVariant(armoured, [sword, scarf])?.hair).toBe("longScarf");
  expect(
    fittedPortraitClip("combat", [scarf, sword], {
      ...tails,
      parts: [...tails.parts, "cloak"],
    }),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("combat", [scarf, sword], { ...tails, body: "male" }),
  ).toBeUndefined();
  const reaper = { ...scarf, profile: "silk-reaper" } as const;
  expect(fittedPortraitClip("combat", [scarf, reaper], long)).toBeUndefined();
  expect(
    fittedPortraitClip("combat", [scarf, reaper], { ...long, parts: ["cloak"] }),
  ).toBe("Unarmed");
});

it("permits recoil with the isolated right-hand flame and keeps both grips distinct", () => {
  const flame = {
    socket: "RightHand",
    profile: "single-hand-flames",
    color: "red",
    secondary: "gold",
  } as const;
  expect(fittedPortraitClip("combat", [flame])).toBe("Unarmed");
  expect(fittedPortraitClip("hurt", [flame])).toBe("Hurt");
  expect(fittedPortraitClip("spellcast", [flame])).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", [{ ...flame, socket: "LeftHand" }]),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", [flame, { ...flame, socket: "LeftHand" }]),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", [{ ...flame, profile: "flame-fists" }]),
  ).toBeUndefined();
});

it("requires the matching hair and cloak around the wheel and both daggers", () => {
  const wheel = {
    socket: "Spine2",
    profile: "radiant-wheel",
    color: "gold",
    secondary: "green",
  } as const;
  const left = { socket: "LeftStow", profile: "dagger", color: "silver" } as const;
  const right = { ...left, socket: "RightStow" } as const;
  const wardrobe = {
    body: "female",
    hair: { profile: "hair-wavy", color: "black" },
    parts: ["plain-travel-cloak"],
  } as const;
  const items = [wheel, left, right];
  expect(fittedPortraitClip("combat", items, wardrobe)).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [left, wheel, right], wardrobe)).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [wheel, left, left], wardrobe)).toBeUndefined();
  expect(
    fittedPortraitClip("combat", items, { ...wardrobe, body: "male" }),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("combat", items, { ...wardrobe, hair: null }),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("combat", items, { ...wardrobe, parts: [] }),
  ).toBeUndefined();
  expect(fittedPortraitClip("hurt", items, wardrobe)).toBeUndefined();
  const wrapped = {
    ...wardrobe,
    parts: ["plain-travel-cloak", "celestial-wrap"],
  } as const;
  expect(fittedPortraitClip("hurt", items, wrapped)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", [wheel, left, left], wrapped)).toBeUndefined();
  const lantern = {
    socket: "LeftStow",
    profile: "ceremonial-lantern",
    color: "gold",
    secondary: "brown",
    grip: "black",
    trim: "gold",
  } as const;
  const lights = [wheel, lantern];
  const loose = { ...wardrobe, parts: ["celestial-wrap"] } as const;
  expect(fittedPortraitClip("hurt", lights, loose)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", lights, { ...loose, hair: null })).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", lights, { ...loose, body: "male" }),
  ).toBeUndefined();
  expect(fittedPortraitClip("hurt", lights, wardrobe)).toBeUndefined();
  expect(
    fittedPortraitClip(
      "hurt",
      [...lights, { socket: "Head", profile: "mask", color: "red" }],
      loose,
    ),
  ).toBeUndefined();
});

it("checks each bracket of a loaded tank before opening the guard", () => {
  const dye = {
    color: "gray",
    secondary: "silver",
    grip: "red",
    trim: "black",
  } as const;
  const scarf = { ...dye, socket: "Spine2", profile: "long-field-scarf" } as const;
  const pack = { ...dye, socket: "Spine2", profile: "industrial-tank-pack" } as const;
  const gauge = { ...dye, socket: "Spine2", profile: "prism-gauge" } as const;
  const right = {
    ...dye,
    socket: "RightStow",
    profile: "inspection-canister",
  } as const;
  const left = { ...dye, socket: "LeftStow", profile: "ampoule-toolcase" } as const;
  const all = [pack, scarf, gauge, right, left];
  const carrier = {
    body: "male",
    hair: { profile: "hair-short", color: "black" },
    parts: ["long-sleeved-field-coat"],
  } as const;
  expect(fittedPortraitClip("hurt", all, carrier)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", all, { ...carrier, hair: null })).toBeUndefined();
  expect(fittedPortraitClip("hurt", [...all, pack], carrier)).toBeUndefined();
  expect(fittedPortraitClip("hurt", [...all].reverse(), carrier)).toBe("Hurt");
  expect(fittedPortraitClip("combat", all)).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [...all].reverse())).toBe("Unarmed");
  expect(fittedPortraitClip("combat", [...all, gauge])).toBeUndefined();
  expect(fittedPortraitClip("combat", [pack, scarf, right, left])).toBeUndefined();
  expect(
    fittedPortraitClip("combat", [
      pack,
      scarf,
      right,
      left,
      { ...gauge, profile: "furnace-gauge" },
    ]),
  ).toBeUndefined();
  expect(fittedPortraitClip("hurt", all)).toBeUndefined();
  expect(fittedPortraitClip("spellcast", all)).toBeUndefined();
});

it("allows recoil with a single stowed blade while keeping spellcast separate", () => {
  const blade = {
    profile: "notched-field-blade",
    socket: "RightStow",
    color: "gold",
    secondary: "brown",
    grip: "gray",
  } as const;
  expect(fittedPortraitClip("combat", [blade])).toBe("Unarmed");
  expect(fittedPortraitClip("hurt", [blade])).toBe("Hurt");
  expect(fittedPortraitClip("spellcast", [blade])).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", [{ ...blade, socket: "LeftStow" }]),
  ).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", [blade, { ...blade, socket: "LeftStow" }]),
  ).toBeUndefined();
});

it("treats a mantle and paired cleavers as one guard loadout", () => {
  const mantle = {
    profile: "frayed-shoulder-mantle",
    socket: "Spine2",
    color: "black",
    secondary: "blue",
  } as const;
  const left = {
    profile: "ice-cleaver",
    socket: "LeftStow",
    color: "ice",
    secondary: "frost",
    grip: "black",
  } as const;
  const right = { ...left, socket: "RightStow" } as const;
  expect(fittedPortraitClip("combat", [left, mantle, right])).toBe("Unarmed");
  expect(fittedPortraitClip("hurt", [left, mantle, right])).toBeUndefined();
  expect(fittedPortraitClip("combat", [left, mantle])).toBeUndefined();
  expect(fittedPortraitClip("combat", [left, mantle, left])).toBeUndefined();
});

for (const profile of ["shuriken", "weapon-c8b41947d7"] as const) {
  it(`keeps ${profile} in guard only while secured at the waist`, () => {
    for (const body of ["male", "female"] as const) {
      const gear = wornFittedAttachments({
        version: 1,
        body,
        layers: [
          { profile: "bandana", slot: "HEAD", color: "red" },
          { profile, slot: "THROWN", color: "gray" },
        ],
      });
      expect(gear).toContainEqual({ profile, socket: "Hips", color: "gray" });
      expect(fittedPortraitClip("combat", gear)).toBe("Unarmed");
      expect(
        fittedPortraitClip("combat", [
          ...gear,
          { profile: "katana", socket: "LeftStow", color: "gray" },
        ]),
      ).toBe("Unarmed");
    }
    for (const socket of ["LeftHand", "RightHand"] as const)
      expect(
        fittedPortraitClip("combat", [{ profile, socket, color: "gray" }]),
      ).toBeUndefined();
  });
}

it("supports independent sheaths on both shoulders with an optional belt weapon", () => {
  for (const profile of ["sword", "dagger"] as const) {
    for (const socket of ["LeftStow", "RightStow"] as const) {
      const blade = { profile, socket, color: "red" };
      expect(fittedPortraitClip("combat", [blade])).toBe("Unarmed");
      for (const thrown of ["shuriken", "weapon-c8b41947d7"] as const) {
        const belt = { profile: thrown, socket: "Hips", color: "gray" } as const;
        expect(fittedPortraitClip("combat", [blade, belt])).toBe("Unarmed");
        expect(fittedPortraitClip("combat", [belt, blade])).toBe("Unarmed");
        expect(fittedPortraitClip("combat", [belt, blade, belt])).toBeUndefined();
      }
      expect(
        fittedPortraitClip("combat", [
          blade,
          { ...blade, socket: socket === "LeftStow" ? "RightStow" : "LeftStow" },
        ]),
      ).toBe("Unarmed");
      expect(
        fittedPortraitClip("combat", [{ ...blade, socket: "RightHand" }]),
      ).toBeUndefined();
    }
  }
  expect(
    fittedPortraitClip("combat", [
      { profile: "dagger", socket: "WaistStow", color: "gray" },
    ]),
  ).toBeUndefined();
});

it("keeps a forearm mirror, one stowed weapon and a belt weapon in the guard", () => {
  const mirror = { profile: "weapon-f08fab6aa1", slot: "ITEM_1", color: "silver" };
  const star = { profile: "shuriken", slot: "THROWN", color: "gray" };
  for (const body of ["male", "female"] as const) {
    for (const profile of ["sword", "dagger", "bow", "axe"]) {
      for (const slot of ["HAND_1", "HAND_2"]) {
        const layers = [mirror, { profile, slot, color: "black" }, star];
        const gear = wornFittedAttachments({ version: 1, body, layers });
        const right = slot === "HAND_1" || (body === "female" && profile === "bow");
        expect(gear.map((item) => item.socket).sort()).toEqual([
          "Hips",
          "LeftForeArm",
          right ? "RightStow" : "LeftStow",
        ]);
        expect(fittedPortraitClip("combat", gear)).toBe("Unarmed");
        expect(fittedPortraitClip("combat", [...gear].reverse())).toBe("Unarmed");
        for (const duplicate of gear)
          expect(fittedPortraitClip("combat", [...gear, duplicate])).toBeUndefined();
      }
    }
    for (const layer of [
      { profile: "gem-rim-roundshield", slot: "HAND_1" },
      { profile: "riveted-roundshield", slot: "HAND_2" },
    ]) {
      const gear = wornFittedAttachments({
        version: 1,
        body,
        layers: [mirror, { ...layer, color: "blue" }],
      });
      expect(gear).toHaveLength(2);
      expect(fittedPortraitClip("combat", gear)).toBeUndefined();
    }
  }
});

it("keeps dyes with paired weapons when clearing the belt kunai", () => {
  const kunai = { profile: "weapon-c8b41947d7", slot: "THROWN", color: "gray" };
  const axe = { profile: "axe", slot: "HAND_2", color: "blue" };
  for (const body of ["male", "female"] as const) {
    for (const profile of ["bow", "saber"]) {
      const weapon = { profile, slot: "HAND_1", color: "red" };
      for (const layers of [
        [weapon, kunai],
        [kunai, weapon],
        [kunai, axe, weapon],
        [weapon, axe, kunai],
      ]) {
        const gear = wornFittedAttachments({ version: 1, body, layers });
        expect(gear).toHaveLength(layers.length);
        expect(gear.find((item) => item.profile === profile)).toMatchObject({
          socket: body === "male" ? "LeftStow" : "RightStow",
          color: "red",
        });
        if (layers.includes(axe))
          expect(gear.find((item) => item.profile === "axe")).toMatchObject({
            socket: body === "male" ? "RightStow" : "LeftStow",
            color: "blue",
          });
        expect(fittedPortraitClip("combat", gear)).toBe("Unarmed");
      }
      const star = wornFittedAttachments({
        version: 1,
        body,
        layers: [weapon, axe, { ...kunai, profile: "shuriken" }],
      });
      expect(star.map((item) => item.socket)).toEqual([
        "RightStow",
        "LeftStow",
        "Hips",
      ]);
    }
  }
});

it("moves only the male belt kunai aside when both weapon tips cross the waist", () => {
  const source = sheathSource();
  const kunai = { profile: "weapon-c8b41947d7", slot: "THROWN", color: "gray" };
  for (const body of ["male", "female"] as const) {
    for (const right of ["bow", "saber"]) {
      for (const left of ["bow", "saber"]) {
        const pair = [
          { profile: right, slot: "HAND_1", color: "red" },
          { profile: left, slot: "HAND_2", color: "blue" },
        ];
        for (const layers of [
          [...pair, kunai],
          [kunai, ...pair.slice().reverse()],
        ]) {
          const gear = wornFittedAttachments({ version: 1, body, layers });
          expect(gear.find((x) => x.socket === "RightStow")?.color).toBe("red");
          expect(gear.find((x) => x.socket === "LeftStow")?.color).toBe("blue");
          const belt = gear.find((x) => x.socket === "Hips");
          if (belt?.profile !== kunai.profile) throw new Error("Missing kunai");
          const normal = fittedAttachmentMesh(source, body, {
            profile: "weapon-c8b41947d7",
            socket: "Hips",
            color: "gray",
          });
          const stowed = fittedAttachmentMesh(source, body, belt);
          const delta = stowed.mesh.position.clone().sub(normal.mesh.position);
          expect(delta.x).toBeCloseTo(body === "male" ? -0.042 / 1.81 : 0, 6);
          expect(stowed.mesh.quaternion.equals(normal.mesh.quaternion)).toBe(true);
          expect(fittedPortraitClip("combat", gear)).toBe("Unarmed");
          stowed.dispose();
          normal.dispose();
        }
      }
    }
  }
  source.geometry.dispose();
  source.material.dispose();
});

it("keeps a cloak or tail clear of low weapon tips without excluding the replica bow", () => {
  const layers = [
    { slot: "body", profile: "body", color: "light" },
    { slot: "head", profile: "head-hard", color: "light" },
  ];
  const read = (...worn: typeof layers) =>
    completeFittedAppearance(
      { body: "male", version: 1, layers: [...layers, ...worn] },
      { designs: {} },
    );
  const cloak = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
  const tail = { slot: "LEGS", profile: foxTailPants, color: "brown" };
  const dagger = { slot: "HAND_2", profile: "dagger", color: "silver" };
  expect(
    read(cloak, dagger, {
      slot: "ITEM_1",
      profile: "bow",
      color: "brown",
    })?.attachments.some((x) => x.socket === "ReplicaStow"),
  ).toBe(true);
  for (const profile of ["bow", "saber"]) {
    const weapon = { slot: "HAND_1", profile, color: "brown" };
    expect(
      read(tail, weapon)?.attachments.find((x) => x.profile === profile)?.socket,
    ).toBe("LeftStow");
    expect(read(tail, weapon, dagger)).toBeUndefined();
    expect(read(cloak, weapon)).toBeUndefined();
    expect(read(cloak, { ...weapon, slot: "HAND_2" })).toBeUndefined();
  }
});

it("uses independent forearm, replica and spare dagger mounts in guard", () => {
  const hands = [
    { profile: "katana", slot: "HAND_1", color: "gray" },
    { profile: "sickle", slot: "HAND_2", color: "black" },
  ];
  for (const body of ["male", "female"] as const) {
    const gear = wornFittedAttachments({
      version: 1,
      body,
      layers: [
        ...hands,
        { profile: "weapon-f08fab6aa1", slot: "ITEM_1", color: "gray" },
        { profile: "shield", slot: "ITEM_2", color: "gray" },
        { profile: "bow", slot: "ITEM_3", color: "gray" },
        { profile: "dagger", slot: "THROWN", color: "black" },
      ],
    });
    expect(gear.map((item) => item.socket)).toEqual([
      "RightStow",
      "LeftStow",
      "LeftForeArm",
      "RightForeArm",
      "ReplicaStow",
      "WaistStow",
    ]);
    expect(fittedPortraitClip("combat", gear)).toBe("Unarmed");
    for (const item of gear)
      expect(fittedPortraitClip("combat", [item, ...gear])).toBeUndefined();
  }
});

it("paints each worn profile once in consistent order and supports empty slots", () => {
  const layers = ["sandals", "pants", "shirt", "pants", "hair-short"].map(
    (profile) => ({ profile, color: "red" }),
  );
  expect(wornFittedParts({ body: "female", version: 1, layers })).toEqual([
    "shirt",
    "pants",
    "sandals",
  ]);
  expect(wornFittedParts({ body: "male", version: 1, layers: [] })).toEqual([]);
});
it("preserves shared body geometry, map and sole samples across repeated equipment swaps", () => {
  const drawImage = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage,
  } as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
  const body = layer(),
    sandals = layer(true);
  const shared = vi.spyOn(body.geometry, "dispose");
  for (let i = 0; i < 2; i++) {
    const worn = acquireFittedClothing(body, [sandals]);
    expect(worn.soleSamples).toEqual([0, 1, 5]);
    expect(worn.geometry.getAttribute("color").getX(0)).toBe(1);
    expect(worn.geometry.getAttribute("color").getX(5)).toBeCloseTo(127 / 255);
    expect(worn.map).not.toBe(body.material.map);
    worn.dispose();
    const bare = acquireFittedClothing(body, []);
    expect(bare.soleSamples).toEqual([0, 1]);
    expect(bare.geometry).toBe(body.geometry);
    expect(bare.map === body.material.map).toBe(true);
    bare.dispose();
  }
  expect(drawImage).toHaveBeenCalledTimes(4);
  expect(shared).not.toHaveBeenCalled();
  expect(body.geometry.hasAttribute("color")).toBe(false);
});
it("rejects foreign bind poses and invalid contact indices", () => {
  const base = layer(),
    other = layer(true);
  expect(sharesFittedSkeleton(base, other)).toBe(true);
  other.skeleton.boneInverses[0]?.makeTranslation(1, 0, 0);
  expect(sharesFittedSkeleton(base, other)).toBe(false);
  base.userData.soleSamples = [3];
  expect(() => acquireFittedClothing(base, [])).toThrow("foot contact");
});

it("retains a shared atlas until the last equipped actor releases it", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
  const torso = layer(),
    top = layer(true);
  const first = acquireFittedClothing(torso, [top], {}),
    second = acquireFittedClothing(torso, [top], {});
  expect(first.map).toBe(second.map);
  const release = vi.spyOn(second.map, "dispose");
  first.dispose();
  first.dispose();
  expect(release).not.toHaveBeenCalled();
  second.dispose();
  second.dispose();
  expect(release).toHaveBeenCalledTimes(1);
});

it.each(["distant", "medium", "full"] as const)(
  "fits only the %s jab plate front without adding geometry",
  (detail) => {
    vi.spyOn(fittedPaint, "createFittedAtlas").mockResolvedValue(undefined);
    const body = layer(),
      plate = layer(true);
    plate.userData.profile = "plate";
    const source = plate.geometry.getAttribute("position");
    source.setZ(0, 0.085);
    source.setZ(1, 0.065);
    const ordinary = acquireFittedClothing(body, [plate], {}, [], undefined, detail);
    const guard = acquireFittedClothing(
      body,
      [plate],
      {},
      [],
      undefined,
      detail,
      true,
      undefined,
      "plate",
    );
    const pos = guard.geometry.getAttribute("position");
    expect(pos.count).toBe(ordinary.geometry.getAttribute("position").count);
    expect(guard.geometry.index?.count).toBe(ordinary.geometry.index?.count);
    expect(pos.getZ(0)).toBe(0);
    expect(pos.getZ(4)).toBeCloseTo(0.065, 5);
    expect(pos.getZ(3)).toBeCloseTo(
      detail === "full" ? 0.085 : detail === "medium" ? 0.0816 : 0.07735,
      5,
    );
    expect(ordinary.geometry.getAttribute("position").getZ(3)).toBeCloseTo(0.085, 5);
    expect(source.getZ(0)).toBeCloseTo(0.085, 5);
    ordinary.dispose();
    guard.dispose();
  },
);

it("shares dyed clothing by shape and shares paint across face shapes", () => {
  const atlas = vi.spyOn(fittedPaint, "createFittedAtlas").mockResolvedValue(undefined);
  const body = layer(),
    top = layer(true);
  top.userData.profile = "shirt";
  const blue = acquireFittedClothing(body, [top], { shirt: [[40, 60, 180]] });
  const red = acquireFittedClothing(body, [top], { shirt: [[180, 60, 40]] });
  const other = acquireFittedClothing(body, [top], { shirt: [[180, 60, 40]] }, [], {
    body: "male",
    contour: [0.3, 0.2, 0.1, 0],
  });
  expect(atlas).toHaveBeenCalledTimes(2);
  expect(blue.geometry).toBe(red.geometry);
  expect(blue.map).not.toBe(red.map);
  expect(red.geometry).not.toBe(other.geometry);
  expect(red.map).toBe(other.map);
  const releaseSurface = vi.spyOn(blue.geometry, "dispose");
  const releasePaint = vi.spyOn(red.map, "dispose");
  red.dispose();
  red.dispose();
  expect(releaseSurface).not.toHaveBeenCalled();
  expect(releasePaint).not.toHaveBeenCalled();
  blue.dispose();
  expect(releaseSurface).toHaveBeenCalledTimes(1);
  expect(releasePaint).not.toHaveBeenCalled();
  other.dispose();
  expect(releasePaint).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  "prepares a local atlas before the first distant draw (failed transfer %s)",
  async (posted) => {
    const canvas = document.createElement("canvas");
    const atlas = vi.spyOn(fittedPaint, "createFittedAtlas").mockResolvedValue(canvas);
    const hair = new SphereGeometry(0.1, 22, 16);
    hair.deleteAttribute("uv");
    const wearer = acquireFittedClothing(
      layer(),
      [layer(true)],
      {},
      [],
      undefined,
      "distant",
      true,
      { height: 28, hair },
    );
    const figure = new Mesh(hair, new MeshBasicMaterial());
    figure.name = "Hair";
    const silhouette = createCharacterSilhouette(undefined, true);
    try {
      if (posted)
        expect(atlas.mock.calls[0]?.[3]?.()?.inputs.length).toBeGreaterThan(0);
      await wearer.ready;
      silhouette.update(figure, 28);
      expect(figure.geometry.index!.count).toBeLessThan(hair.index!.count);
      expect(figure.geometry.attributes.position).toBe(hair.attributes.position);
    } finally {
      silhouette.restore();
      wearer.dispose();
      figure.material.dispose();
      hair.dispose();
    }
  },
);

it("prepares active wearers of one queued atlas once per size and hair shape", async () => {
  const atlas = vi.spyOn(fittedPaint, "createFittedAtlas").mockResolvedValue(undefined);
  const body = layer(),
    top = layer(true);
  const locks = new SphereGeometry(1, 22, 16);
  locks.deleteAttribute("uv");
  const fringe = locks.clone();
  const acquire = (height: number, hair = locks) =>
    acquireFittedClothing(body, [top], {}, [], undefined, "distant", true, {
      height,
      hair,
    });
  const gone = acquire(48);
  const active = [acquire(28), acquire(29), acquire(14), acquire(28, fringe)];
  try {
    gone.dispose();
    expect(atlas).toHaveBeenCalledTimes(1);
    const prepare = atlas.mock.calls[0]?.[3];
    const batch = prepare?.();
    expect(batch?.inputs).toHaveLength(3);
    expect(batch?.inputs.map((cut) => cut.strandError)).toEqual([0.12, 0.08, 0.12]);
    expect(prepare?.()).toBeUndefined();
    await Promise.all(active.map((wearer) => wearer.ready));
  } finally {
    for (const wearer of active) wearer.dispose();
    locks.dispose();
    fringe.dispose();
  }
});

it("promotes a shared atlas only while a replacement still needs it", () => {
  const atlas = vi.spyOn(fittedPaint, "createFittedAtlas").mockResolvedValue(undefined);
  const body = layer(),
    top = layer(true);
  const detail = acquireFittedClothing(body, [top], {}, [], undefined, "full", false);
  const priority = atlas.mock.calls[0]?.[2];
  expect(priority?.initialUsers).toBe(0);
  const first = acquireFittedClothing(body, [top], {});
  const second = acquireFittedClothing(body, [top], {});
  expect(atlas).toHaveBeenCalledTimes(1);
  expect(first.ready).toBe(detail.ready);
  expect(priority?.initialUsers).toBe(2);
  first.dispose();
  first.dispose();
  expect(priority?.initialUsers).toBe(1);
  second.dispose();
  expect(priority?.initialUsers).toBe(0);
  detail.dispose();
});
it("resolves the last visible clothing layer and honours regional dye precedence", () => {
  const base = { version: 1, body: "male" } as const;
  const shirt = { profile: "shirt", color: "black" };
  const layers = [shirt, { ...shirt, color: "white" }];
  expect(wornFittedDyes({ ...base, layers })).toEqual({});
  const override = {
    ...shirt,
    materialColors: { cloth: "green", top: "blue", wraps: "red", leather: "gray" },
  };
  const dyes = wornFittedDyes({ ...base, layers: [...layers, override] });
  expect(dyes.shirt).toEqual([
    [54, 91, 130],
    [150, 60, 75],
    [106, 112, 122],
  ]);
  const pixels = new Uint8ClampedArray([
    230, 230, 230, 190, 32, 32, 32, 255, 68, 68, 68, 255, 77, 80, 40, 255, 75, 82, 91,
    0,
  ]);
  dyeFittedPixels(
    pixels,
    new Uint8ClampedArray([
      255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 0, 0, 0, 255, 255, 255, 255, 255,
    ]),
    "shirt",
    dyes.shirt ?? [],
  );
  expect([...pixels]).toEqual([
    54, 91, 130, 190, 150, 60, 75, 255, 106, 112, 122, 255, 77, 80, 40, 255, 75, 82, 91,
    0,
  ]);
});

it("keeps a bald look hairless and resolves style independently from dye", () => {
  const base = { version: 1, body: "female" } as const;
  expect(wornFittedHair({ ...base, layers: [] })).toBeNull();
  const layer = { slot: "hair", profile: "hair-long", color: "white" };
  expect(wornFittedHair({ ...base, layers: [layer] })).toEqual({
    profile: "hair-long",
    color: "white",
  });
});

it("stows only supported thrown equipment and respects metal overrides", () => {
  const base = { version: 1, body: "male" } as const;
  const layer = {
    profile: "weapon-c8b41947d7",
    slot: "THROWN",
    color: "red",
    materialColors: { metal: "silver" },
  };
  expect(wornFittedAttachments({ ...base, layers: [layer] })).toEqual([
    { profile: "weapon-c8b41947d7", socket: "Hips", color: "silver" },
  ]);
  expect(
    wornFittedAttachments({
      ...base,
      layers: [
        { ...layer, slot: "HAND_1" },
        { ...layer, profile: "unknown" },
      ],
    }),
  ).toEqual([]);
  expect(wornFittedAttachments({ ...base, layers: [] })).toEqual([]);
  expect(
    wornFittedAttachments({
      ...base,
      layers: [
        { profile: "glasses", color: "black", slot: "glasses" },
        { profile: "piercing", color: "silver", slot: "piercing" },
        { profile: "piercing", color: "blue", slot: "KEYSTONE" },
      ],
    }),
  ).toEqual([
    { profile: "glasses", socket: "Head", color: "black" },
    { profile: "piercing", socket: "Head", color: "blue" },
  ]);
});

it("winds the guard hand flames down on a fall and restores the pulse on a seek", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array([0, 1]), 2));
  geometry.setAttribute(
    "color",
    new BufferAttribute(new Float32Array([1, 1, 1, 1]), 4),
  );
  const source = new Mesh(geometry, new MeshBasicMaterial());
  for (const [profile, socket] of [
    ["flame-fists", "LeftHand"],
    ["flame-fists", "RightHand"],
    ["single-hand-flames", "RightHand"],
  ] as const) {
    const choice = { profile, socket, color: "orange", secondary: "red" } as const;
    const combat = fittedAttachmentMesh(source, "male", choice, { combatHeight: 1.81 });
    const travel = fittedAttachmentMesh(source, "male", choice);
    try {
      combat.animate?.(0.18, "combat");
      const guard = combat.mesh.scale.clone();
      expect(guard.x).toBeLessThan(travel.mesh.scale.x);
      expect(combat.mesh.castShadow).toBe(false);
      combat.animate?.(0.18, "die");
      expect(combat.mesh.scale.x).toBeGreaterThan(0);
      expect(combat.mesh.scale.x).toBeLessThan(guard.x);
      combat.animate?.(0.9, "die");
      expect(combat.mesh.visible).toBe(false);
      travel.animate?.(0.9, "die");
      expect(travel.mesh.visible).toBe(true);
      combat.animate?.(0.18, "combat");
      expect(combat.mesh.visible).toBe(true);
      expect(combat.mesh.scale).toEqual(guard);
    } finally {
      combat.dispose();
      travel.dispose();
    }
  }
});

it("keeps the same shuriken dye on the belt and in hand without tinting engraved shadows or glints", () => {
  const geometry = new BufferGeometry();
  const paint = new BufferAttribute(
    new Uint16Array([
      0, 0, 0, 65535, 8192, 8192, 8192, 65535, 65535, 65535, 65535, 65535,
    ]),
    4,
    true,
  );
  geometry.setAttribute("color", paint);
  const source = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
  const star = { profile: "shuriken", socket: "Hips", color: "red" } as const;
  const belt = fittedAttachmentMesh(source, "male", star);
  const hand = fittedAttachmentMesh(source, "female", { ...star, socket: "RightHand" });
  const color = belt.mesh.geometry.getAttribute("color");
  expect(hand.mesh.geometry.getAttribute("color").array).toEqual(color.array);
  expect(color.getX(1)).toBeGreaterThan(paint.getX(1));
  expect(color.getY(1)).toBeLessThan(paint.getY(1));
  for (const c of [0, 1, 2]) {
    expect(color.getComponent(0, c)).toBe(0);
    expect(color.getComponent(2, c)).toBe(1);
  }
  expect(geometry.getAttribute("color")).toBe(paint);
  for (const dye of ["gray", "original", "unknown"]) {
    const plain = fittedAttachmentMesh(source, "male", { ...star, color: dye });
    expect(plain.mesh.geometry).toBe(geometry);
    plain.dispose();
  }
  belt.dispose();
  hand.dispose();
});

it("keeps the handle and other wearers unchanged when dyeing a blade", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("uv", new BufferAttribute(new Float32Array([0, 0, 1, 0]), 2));
  geometry.setAttribute(
    "color",
    new BufferAttribute(new Float32Array(6).fill(0.25), 3),
  );
  const source = new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
  const weapon = { profile: "weapon-c8b41947d7", socket: "Hips" } as const;
  const red = fittedAttachmentMesh(source, "female", { ...weapon, color: "red" });
  const gray = fittedAttachmentMesh(source, "female", { ...weapon, color: "gray" });
  const color = red.mesh.geometry.getAttribute("color");
  expect(color.getX(0)).toBeCloseTo(0.25, 4);
  expect(color.getX(1)).toBeGreaterThan(0.25);
  expect(color.getY(1)).toBeLessThan(0.25);
  expect(gray.mesh.geometry).toBe(geometry);
  expect(gray.mesh.geometry.getAttribute("color").getX(1)).toBe(0.25);
  const bone = new Bone();
  bone.add(red.mesh, gray.mesh);
  red.dispose();
  expect(bone.children).toEqual([gray.mesh]);
  gray.dispose();
  expect(bone.children).toHaveLength(0);
});

it("preserves authored eyes when absent and resolves skin and eyes independently", () => {
  const base = { version: 1, body: "male" } as const;
  const body = { profile: "body", slot: "body", color: "olive" };
  const head = { profile: "head-hard", slot: "head", color: "olive", eyes: "white" };
  expect(wornFittedDyes({ ...base, layers: [head, body] })).toEqual({
    skin: [170, 147, 109],
    eyes: [218, 215, 207],
  });
  expect(wornFittedDyes({ ...base, layers: [{ ...head, eyes: "red" }] })).toEqual({});
  expect(
    wornFittedDyes({ ...base, body: "female", layers: [{ ...head, eyes: "blue" }] }),
  ).toEqual({});
  expect(wornFittedDyes({ ...base, layers: [{ ...body, color: "light" }] })).toEqual(
    {},
  );
});

it("respects open toes, cuffs, iris highlights and alpha at skin boundaries", () => {
  const paint = new Uint8ClampedArray([
    246, 194, 167, 155, 246, 194, 167, 200, 246, 194, 167, 1, 90, 90, 90, 255, 255, 255,
    255, 255,
  ]);
  const mask = new Uint8ClampedArray([
    255, 0, 1, 255, 0, 0, 255, 255, 255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 255,
  ]);
  const worn = paint.slice();
  const dyes = { skin: [113, 80, 63], eyes: [54, 91, 130] } as const;
  dyeFittedSkin(worn, mask, dyes, true, true);
  expect([...worn]).toEqual([
    246, 194, 167, 155, 113, 80, 63, 200, 113, 80, 63, 1, 54, 91, 130, 255, 255, 255,
    255, 255,
  ]);
  dyeFittedSkin(paint, mask, dyes, false, false);
  expect([...paint.slice(0, 8)]).toEqual([113, 80, 63, 155, 246, 194, 167, 200]);
});

it("fits only the visible forehead wrap, with the cloth dye on its own socket", () => {
  const wrap = {
    profile: "bandana",
    color: "black",
    slot: "bandana",
    materialColors: { cloth: "blue", metal: "gold" },
  };
  const look = { version: 1 as const, body: "female" as const, layers: [wrap] };
  const catalog = {
    designs: {
      headband: {
        category: "equipment" as const,
        replacementSlots: ["bandana" as const],
        replacesBodyParts: [],
        defaultEyes: "blue",
        defaultColor: "gray",
      },
    },
  };
  expect(fittedAppearance(look, catalog).attachments).toEqual([
    { profile: "bandana", socket: "Head", color: "blue" },
  ]);
  expect(
    fittedAppearance(
      { ...look, layers: [wrap, { profile: "headband", color: "gold", slot: "HEAD" }] },
      catalog,
    ).attachments,
  ).toEqual([
    { profile: "headband", color: "gold", secondary: "silver", socket: "Head" },
  ]);
});

it("opens both lids around the eye line and leaves the back of the head untouched", () => {
  for (const body of ["male", "female"] as const) {
    const original = layer();
    const point = original.geometry.getAttribute("position");
    const eye = body === "male" ? 168.65 / 181 : 156.9 / 171;
    point.setXYZ(0, 0.018, eye + 0.005, 0.05);
    point.setXYZ(1, 0.018, eye - 0.005, 0.05);
    point.setXYZ(2, 0.018, eye - 0.005, -0.05);
    const fitted = acquireFittedClothing(original, [], {}, [], {
      body,
      contour: [0, 0, 0, 0],
    });
    const result = fitted.geometry.getAttribute("position");
    expect(result.getY(0)).toBeGreaterThan(point.getY(0));
    expect(result.getY(1)).toBeLessThan(point.getY(1));
    expect((result.getY(0) + result.getY(1)) / 2).toBeCloseTo(eye, 6);
    expect(result.getY(2)).toBe(point.getY(2));
    fitted.dispose();
  }
});

it("keeps the approved body immutable and fits the jaw only once per look", () => {
  const original = layer();
  const point = original.geometry.getAttribute("position");
  point.setXYZ(0, 0.02, 1.6865 / 1.81, 0.05);
  point.setXYZ(1, 0.02, 1.61 / 1.81, 0.04);
  point.setXYZ(2, 0.03, 0.4, 0.03);
  const appearance = (profile: string) =>
    fittedAppearance(
      { version: 1, body: "male", layers: [{ slot: "head", profile, color: "light" }] },
      { designs: {} },
    ).face;
  expect(appearance("head-hard")).toBeUndefined();
  const parts = (profile: string) =>
    acquireFittedClothing(original, [], {}, [], appearance(profile));
  const narrow = parts("head-sharp"),
    same = parts("head-sharp"),
    round = parts("head-round");
  expect(narrow.geometry).toBe(same.geometry);
  expect(narrow.geometry.getAttribute("position").getX(0)).toBe(point.getX(0));
  expect(narrow.geometry.getAttribute("position").getX(1)).toBeLessThan(point.getX(1));
  expect(round.geometry.getAttribute("position").getX(1)).toBeGreaterThan(
    point.getX(1),
  );
  expect(round.geometry.getAttribute("position").getX(2)).toBe(point.getX(2));
  expect(point.getX(1)).toBeCloseTo(0.02, 6);
  for (const x of [narrow, round, same]) x.dispose();
});

it("keeps a single mask, hides the beard and dyes the plate separately from the band", () => {
  const layers = [
    { profile: "mask", color: "purple", slot: "ITEM_1" },
    { profile: "mask", color: "white", slot: "HEAD" },
    { profile: "beard-stubble", color: "red", slot: "beard" },
    {
      profile: "headband",
      color: "black",
      slot: "ITEM_2",
      materialColors: { secondary: "gold" },
    },
  ];
  const look = fittedAppearance(
    { version: 1, body: "male", layers },
    {
      designs: {
        mask: {
          category: "equipment",
          replacesBodyParts: [],
          replacementSlots: ["beard"],
          defaultEyes: "blue",
          defaultColor: "gray",
        },
      },
    },
  );
  expect(look.attachments).toEqual([
    { profile: "mask", color: "white", socket: "Head" },
    { profile: "headband", color: "black", secondary: "gold", socket: "Head" },
  ]);
  expect(look.marks).toEqual([]);
});

it("applies plate, binding and trim colours to one bilateral armour layer", () => {
  const look = {
    body: "male",
    version: 1,
    layers: [
      { profile: "armarmour", color: "gray" },
      {
        profile: "armarmour",
        color: "black",
        materialColors: { metal: "silver", cloth: "red", trim: "gold" },
      },
    ],
  } as const;
  const gear = { ...look, layers: [...look.layers] };
  expect(wornFittedParts(gear)).toEqual(["armarmour"]);
  expect(wornFittedDyes(gear).armarmour).toEqual([
    [174, 185, 192],
    [150, 60, 75],
    [199, 165, 92],
  ]);
});

it("keeps the bowstring off the casting arm without displacing another weapon", () => {
  const bow = {
    slot: "HAND_2",
    profile: "bow",
    color: "brown",
    materialColors: { wood: "black", metal: "blue", leather: "red" },
  };
  const load = (second?: string, hat?: string) =>
    wornFittedAttachments({
      version: 1,
      body: "female",
      layers: [
        bow,
        ...(second ? [{ slot: "HAND_1", profile: second, color: "silver" }] : []),
        ...(hat ? [{ slot: "HEAD", profile: hat, color: "gold" }] : []),
      ],
    });
  const carried = {
    profile: "bow",
    socket: "RightStow",
    color: "black",
    secondary: "blue",
    grip: "red",
  } as const;
  expect(load()).toEqual([carried]);
  for (const profile of ["sword", "katana", "paired-daggers", "whip"]) {
    const pair = load(profile);
    expect(pair).toHaveLength(2);
    expect(pair).toContainEqual(carried);
    expect(pair).toContainEqual(
      expect.objectContaining({ profile, socket: "LeftStow" }),
    );
  }
  for (const gear of [
    load("dagger"),
    load("hachiwara"),
    load("katana", "crown"),
    load("sword", "helmet-horned"),
  ]) {
    expect(gear).toContainEqual({ ...carried, socket: "LeftStow" } as const);
    expect(gear).toContainEqual(expect.objectContaining({ socket: "RightStow" }));
  }
});

it("reserves each blade mount before placing a thrown dagger", () => {
  const blade = { slot: "HAND_1", profile: "sword", color: "black" };
  const spare = { slot: "THROWN", profile: "dagger", color: "gray" };
  const second = {
    ...blade,
    slot: "HAND_2",
    materialColors: { metal: "blue", trim: "red", leather: "black" },
  };
  const look = { body: "female", version: 1 } as const;
  expect(wornFittedAttachments({ ...look, layers: [spare, blade] })).toEqual([
    {
      profile: "sword",
      socket: "RightStow",
      color: "black",
      secondary: "gold",
      grip: "brown",
    },
    {
      profile: "dagger",
      thrown: true,
      socket: "LeftStow",
      color: "gray",
      secondary: "gold",
      grip: "brown",
    },
  ]);
  expect(wornFittedAttachments({ ...look, layers: [blade, second] })[1]).toEqual({
    profile: "sword",
    socket: "LeftStow",
    color: "blue",
    secondary: "red",
    grip: "black",
  });
});

const sheathSource = () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([0.06, 0, 0.065, 0, 0, -0.07, 0.04, -0.075, 0]),
      3,
    ),
  );
  geometry.setAttribute(
    "uv",
    new BufferAttribute(new Float32Array([1, 0, 0, 1, 0, 0]), 2),
  );
  geometry.setAttribute(
    "uv1",
    new BufferAttribute(new Float32Array([0, 0, 0, 0, 1, 0]), 2),
  );
  geometry.setAttribute(
    "color",
    new BufferAttribute(new Float32Array(9).fill(0.25), 3),
  );
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
};

it("retains grip coverage only on the dyed grip, without changing the source", () => {
  const source = sheathSource();
  const sword = fittedAttachmentMesh(source, "female", {
    profile: "katana",
    socket: "RightStow",
    color: "black",
    grip: "brown",
  });
  try {
    const mask = sword.mesh.geometry.getAttribute("gripDye");
    expect([mask.getX(0), mask.getX(1), mask.getX(2)]).toEqual([0, 0, 1]);
    expect(source.geometry.hasAttribute("gripDye")).toBe(false);
    expect(source.geometry.hasAttribute("uv1")).toBe(true);
  } finally {
    sword.dispose();
    source.geometry.dispose();
    source.material.dispose();
  }
});

it("offsets the left dagger clear of the tied ponytail at full stride", () => {
  const source = sheathSource();
  const dagger = { profile: "dagger", socket: "LeftStow", color: "black" } as const;
  const base = fittedAttachmentMesh(source, "female", dagger);
  const tied = fittedAttachmentMesh(source, "female", dagger, {
    mountKey: "hair-tied",
  });
  expect(tied.mesh.position.x - base.mesh.position.x).toBeCloseTo(0.008, 6);
  expect(tied.mesh.quaternion.equals(base.mesh.quaternion)).toBe(true);
  for (const mount of [base, tied]) mount.dispose();
});

it("fits a long hairstyle without moving the other sheath or changing its mount", () => {
  const source = sheathSource();
  const hair = "hairstyle-0f0698794a";
  const sword = { profile: "katana", socket: "RightStow", color: "black" } as const;
  const plain = fittedAttachmentMesh(source, "female", sword);
  const fitted = fittedAttachmentMesh(source, "female", sword, { mountKey: hair });
  const short = fittedAttachmentMesh(source, "female", sword, {
    mountKey: "hair-short",
  });
  expect(fitted.socket).toBe("Spine2");
  expect(fitted.mesh.position.z).toBeGreaterThan(plain.mesh.position.z);
  expect(fitted.mesh.quaternion.equals(plain.mesh.quaternion)).toBeTrue();
  expect(plain.mesh.position.equals(short.mesh.position)).toBeTrue();
  for (const mount of [plain, fitted, short]) mount.dispose();
});

it("angles the right sword clear of long hair only over the matching cloak", () => {
  const source = sheathSource();
  const hair = "hairstyle-0f0698794a";
  const sword = { profile: "sword", socket: "RightStow", color: "black" } as const;
  const plain = fittedAttachmentMesh(source, "female", sword, { overCloak: true });
  const fitted = fittedAttachmentMesh(source, "female", sword, {
    overCloak: true,
    mountKey: hair,
  });
  expect(fitted.socket).toBe("Spine2");
  expect(fitted.mesh.position.y).toBeLessThan(plain.mesh.position.y);
  expect(fitted.mesh.quaternion.angleTo(plain.mesh.quaternion)).toBeCloseTo(0.145, 4);
  expect(fitted.mesh.scale.equals(plain.mesh.scale)).toBeTrue();
  plain.dispose();
  fitted.dispose();
  for (const [body, socket, overCloak] of [
    ["female", "RightStow", false],
    ["female", "LeftStow", true],
    ["male", "RightStow", true],
  ] as const) {
    const item = { ...sword, socket };
    const normal = fittedAttachmentMesh(source, body, item, { overCloak });
    const long = fittedAttachmentMesh(source, body, item, {
      overCloak,
      mountKey: hair,
    });
    expect(long.mesh.position.equals(normal.mesh.position)).toBeTrue();
    expect(long.mesh.quaternion.equals(normal.mesh.quaternion)).toBeTrue();
    normal.dispose();
    long.dispose();
  }
});

it("places sheaths on the spine with independent grip, blade and trim dyes", () => {
  const source = sheathSource();
  const geometry = source.geometry;
  const blade = fittedAttachmentMesh(source, "male", {
    profile: "sword",
    socket: "RightStow",
    color: "blue",
    secondary: "gold",
    grip: "black",
  });
  expect(blade.socket).toBe("Spine2");
  const colors = blade.mesh.geometry.getAttribute("color");
  expect(colors.getZ(0)).toBeGreaterThan(colors.getX(0));
  expect(colors.getX(1)).toBeGreaterThan(colors.getZ(1));
  expect(colors.getY(2)).toBeLessThan(0.1);
  expect(geometry.getAttribute("color").getY(2)).toBe(0.25);
  for (const body of ["male", "female"] as const) {
    for (const socket of ["LeftStow", "RightStow"] as const) {
      const dagger = { profile: "dagger", socket, color: "silver" } as const;
      const plain = fittedAttachmentMesh(source, body, dagger);
      const cloaked = fittedAttachmentMesh(source, body, dagger, { overCloak: true });
      expect(cloaked.socket).toBe("Spine2");
      expect(cloaked.mesh.position.z).toBeLessThan(plain.mesh.position.z);
      expect(Math.sign(cloaked.mesh.position.x)).toBe(socket === "LeftStow" ? 1 : -1);
      plain.dispose();
      cloaked.dispose();
    }
  }
  blade.dispose();
});

it("uses the complete look or hands the entire outfit back to the catalogue", () => {
  const body = { slot: "body", profile: "body", color: "light" };
  const head = { slot: "head", profile: "head-soft", color: "light", eyes: "blue" };
  const shirt = { slot: "shirt", profile: "shirt", color: "white" };
  const appearance = {
    version: 1 as const,
    body: "female" as const,
    layers: [body, head, shirt],
  };
  const catalog = { designs: {} };
  expect(completeFittedAppearance(appearance, catalog)?.parts).toEqual(["shirt"]);
  for (const invalid of [
    { ...body, profile: "creature" },
    { ...head, profile: "unknown-head" },
    { ...head, eyes: "unknown" },
    { ...shirt, color: "unknown" },
    { slot: "hair", profile: "unknown-style", color: "red" },
    { slot: "CHEST", profile: "other-armour", color: "green" },
  ]) {
    const layers = [
      ...appearance.layers.filter((layer) => layer.slot !== invalid.slot),
      invalid,
    ];
    expect(
      completeFittedAppearance({ ...appearance, layers }, catalog),
    ).toBeUndefined();
  }
  const replacement = { profile: "plate", slot: "CHEST", color: "gray" };
  expect(
    completeFittedAppearance(
      {
        ...appearance,
        layers: [body, head, { ...shirt, profile: "other-shirt" }, replacement],
      },
      {
        designs: {
          plate: {
            category: "equipment",
            replacesBodyParts: [],
            replacementSlots: ["shirt"],
            defaultColor: "gray",
            defaultEyes: "blue",
          },
        },
      },
    )?.parts,
  ).toEqual(["plate"]);
});

it("mounts both shields without displacing either sword, ignoring duplicate shields", () => {
  const mirror = {
    profile: "weapon-f08fab6aa1",
    slot: "ITEM_1",
    color: "original",
    materialColors: { cloth: "original", trim: "original" },
  };
  const sword = {
    profile: "katana",
    slot: "HAND_1",
    color: "black",
    materialColors: { metal: "original" },
  };
  const result = wornFittedAttachments({
    version: 1,
    body: "male",
    layers: [
      mirror,
      {
        profile: "shield",
        slot: "ITEM_2",
        color: "blue",
        materialColors: { secondary: "red" },
      },
      { ...mirror, slot: "ITEM_3" },
      sword,
      { ...sword, slot: "HAND_2" },
    ],
  });
  expect(result).toEqual([
    {
      profile: "weapon-f08fab6aa1",
      socket: "LeftForeArm",
      color: "silver",
      secondary: "gray",
      grip: "brown",
      trim: "gold",
    },
    {
      profile: "shield",
      socket: "RightForeArm",
      color: "blue",
      secondary: "gray",
      grip: "brown",
      trim: "red",
    },
    {
      profile: "katana",
      socket: "RightStow",
      color: "black",
      secondary: "gold",
      grip: "brown",
    },
    {
      profile: "katana",
      socket: "LeftStow",
      color: "black",
      secondary: "gold",
      grip: "brown",
    },
  ]);
});

it("paints neck jewellery above chest pieces and below scarf cloth", () => {
  const worn = {
    version: 1 as const,
    body: "female" as const,
    layers: [
      { profile: "scarf", color: "red", materialColors: { cloth: "blue" } },
      { profile: "necklace", color: "gray", materialColors: { metal: "gold" } },
      { profile: "plate", color: "gray" },
      { profile: "beads", color: "white" },
    ],
  };
  expect(wornFittedParts(worn)).toEqual(["plate", "necklace", "beads", "scarf"]);
  const dyes = wornFittedDyes(worn);
  expect(dyes.necklace).toEqual([[199, 165, 92]]);
  expect(dyes.scarf).toEqual([[54, 91, 130]]);
});

it("reserves the accessory bow mount even when both hands are occupied", () => {
  const appearance = {
    version: 1 as const,
    body: "female" as const,
    layers: [
      { profile: "bow", slot: "ITEM_2", color: "blue" },
      {
        profile: "bow",
        slot: "HAND_1",
        color: "brown",
        materialColors: { metal: "silver", wood: "black" },
      },
      {
        profile: "axe",
        slot: "HAND_2",
        color: "gray",
        materialColors: { wood: "orange" },
      },
    ],
  };
  const items = wornFittedAttachments(appearance);
  expect(items).toEqual([
    {
      profile: "bow",
      socket: "ReplicaStow",
      color: "blue",
      secondary: "gray",
      grip: "brown",
    },
    {
      profile: "bow",
      socket: "RightStow",
      color: "black",
      secondary: "silver",
      grip: "brown",
    },
    {
      profile: "axe",
      socket: "LeftStow",
      color: "gray",
      secondary: "orange",
      grip: "gray",
    },
  ]);
});

it("seats a single crown on visible headgear, thick hair or the bare scalp", () => {
  const crown = { profile: "crown", slot: "ITEM_1", color: "original" };
  const hair = { profile: "hair-messy", slot: "hair", color: "black" };
  const helmet = {
    profile: "helmet-horned" as const,
    slot: "HEAD",
    color: "brown",
    materialColors: { trim: "red", leather: "black" },
  };
  const body = "male" as const;
  const version = 1 as const;
  const seated = { profile: "crown", color: "gold", socket: "Head" } as const;
  expect(
    wornFittedAttachments({
      version,
      body,
      layers: [crown, helmet, { ...crown, slot: "ITEM_2" }],
    }),
  ).toEqual([
    { ...seated, fit: "helmet-horned" },
    { profile: helmet.profile, color: "red", secondary: "black", socket: "Head" },
  ]);
  expect(wornFittedAttachments({ version, body, layers: [crown, hair] })).toEqual([
    { ...seated, fit: "thick" },
  ]);
  for (const [profile, fit] of [
    ["hairstyle-9ccd189326", "thick"],
    ["hairstyle-ebae4419ab", "thick"],
    ["hairstyle-8364558bdd", "high"],
    ["hairstyle-d9e536d1a4", "high"],
    ["hairstyle-94444cd664", "tufted"],
  ] as const) {
    const layers = [crown, { ...hair, profile }];
    expect(wornFittedAttachments({ version, body: "female", layers })).toEqual([
      { ...seated, fit },
    ]);
    expect(
      wornFittedAttachments({ version, body, layers: [...layers, helmet] })[0],
    ).toEqual({ ...seated, fit: "helmet-horned" });
  }
  expect(wornFittedAttachments({ version, body, layers: [crown] })).toEqual([
    { ...seated, fit: "base" },
  ]);
});

it("shares the selected hair colour across painted and sculpted beards", () => {
  const withBeard = (profile: string) =>
    fittedAppearance(
      {
        version: 1,
        body: "male",
        layers: [{ profile, color: "red", slot: "beard" }],
      },
      { designs: {} },
    );
  const short = withBeard("facial-hair-1e7afc3ddf");
  expect(short.attachments).toHaveLength(0);
  expect(short.marks).toEqual([{ profile: "facial-hair-1e7afc3ddf", color: "red" }]);
  const pointed = withBeard("facial-hair-9529f249a0");
  expect(pointed.marks).toHaveLength(0);
  expect(pointed.attachments).toEqual([
    { profile: "facial-hair-9529f249a0", color: "red", socket: "Head" },
  ]);
});

it("keeps an accessory sickle separate and uses the fan and trident paint channels", () => {
  const attachments = wornFittedAttachments({
    version: 1,
    body: "female",
    layers: [
      { profile: "sickle", slot: "ITEM_1", color: "blue" },
      {
        profile: "fan",
        slot: "HAND_1",
        color: "original",
        materialColors: { cloth: "white", secondary: "gold" },
      },
      {
        profile: "trident",
        slot: "HAND_2",
        color: "silver",
        materialColors: { metal: "gray", trim: "blue", wood: "red" },
      },
    ],
  });
  expect(attachments).toEqual([
    {
      profile: "sickle",
      socket: "ReplicaStow",
      color: "blue",
      secondary: "gray",
      grip: "gray",
    },
    {
      profile: "fan",
      socket: "RightStow",
      color: "white",
      secondary: "gold",
      grip: "gray",
    },
    {
      profile: "trident",
      socket: "LeftStow",
      color: "gray",
      secondary: "blue",
      grip: "red",
    },
  ]);
});

it("opens only the fitted vent during a stride and keeps the body and neighbouring pieces fixed", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
  const body = layer(),
    vent = layer(true),
    sleeve = layer(true);
  const target = new BufferAttribute(
    new Float32Array([0.01, 0, 0, 0, 0, 0, 0, 0, 0]),
    3,
  );
  target.name = "Stride";
  vent.geometry.morphTargetsRelative = true;
  vent.geometry.morphAttributes.position = [target];
  vent.updateMorphTargets();
  const outfit = acquireFittedClothing(body, [sleeve, vent, layer(true)]);
  const offset = outfit.geometry.morphAttributes.position?.[0];
  expect(offset?.count).toBe(12);
  for (let i = 0; i < 12; i++) expect(offset?.getX(i)).toBeCloseTo(i === 6 ? 0.01 : 0);
  expect(vent.geometry.morphAttributes.position?.[0]).toBe(target);
  expect(body.geometry.morphAttributes.position).toBeUndefined();
  const left = new Bone(),
    right = new Bone();
  left.name = "LeftLeg";
  right.name = "RightLeg";
  const mesh = new SkinnedMesh(outfit.geometry);
  mesh.bind(new Skeleton([left, right]));
  const sample = bindFittedStride(mesh);
  expect(sample).toBeDefined();
  for (const [a, b, weight] of [
    [0, 0, 0],
    [12, -28, 0.5],
    [120, 0, 1],
    [0, 0, 0],
  ] as const) {
    left.rotation.x = (a * Math.PI) / 180;
    right.rotation.x = (b * Math.PI) / 180;
    sample?.();
    expect(mesh.morphTargetInfluences?.[0]).toBeCloseTo(weight);
  }
  expect(vent.morphTargetInfluences?.[0]).toBe(0);
  outfit.dispose();
});

it("pairs a shadow skin with its blank face and keeps eye emission independent of the iris dye", () => {
  const body = { slot: "body", profile: "shadow-body", color: "shadow" };
  const head = { slot: "head", profile: "shadow-head", color: "shadow", eyes: "blue" };
  const eyes = { slot: "EYES", profile: "glowing-eyes", color: "tide-azure" };
  const read = (layers: (typeof body)[]) =>
    completeFittedAppearance({ body: "male", version: 1, layers }, { designs: {} });
  expect(read([body, head, eyes])?.dyes).toEqual({
    shadow: true,
    skin: [32, 35, 51],
    glow: [42, 138, 238],
  });
  expect(read([body, head])?.dyes.glow).toBeUndefined();
  expect(read([body, { ...head, profile: "head-hard" }])).toBeUndefined();
  expect(read([body, head, { ...eyes, color: "unknown" }])).toBeUndefined();
});

it("fits headgear around the eyes without shifting the collar or reshaping shared models", () => {
  const source = sheathSource();
  const points = source.geometry.getAttribute("position");
  const helmet = fittedAttachmentMesh(source, "male", {
    socket: "Head",
    profile: "headwear-85d99e4047",
    color: "black",
    secondary: "gold",
  });
  const hood = fittedAttachmentMesh(source, "female", {
    socket: "Head",
    profile: "hood",
    color: "gray",
  });
  for (const item of [helmet, hood]) {
    const fit = item.mesh.geometry.getAttribute("position");
    expect(fit.getX(0)).toBeLessThan(points.getX(0));
    expect(fit.getZ(0)).toBe(points.getZ(0));
    expect(fit.getZ(1)).toBeGreaterThan(points.getZ(1));
    expect(fit.getX(2)).toBe(points.getX(2));
    expect(fit.getZ(2)).toBe(0);
    item.dispose();
  }
  expect(points.getX(0)).toBeCloseTo(0.06, 6);
});

it("fits headwear to a worn bow and preserves the crowned brim and other mounts", () => {
  const source = sheathSource();
  const bow = {
    profile: "bow",
    socket: "RightStow",
    color: "brown",
    secondary: "gray",
    grip: "black",
  } as const;
  const crown = {
    profile: "crown",
    fit: "wide-hat",
    socket: "Head",
    color: "gold",
  } as const;
  for (const [body, profile, moves] of [
    ["male", "wide-hat", true],
    ["male", "hood", true],
    ["female", "helmet-horned", true],
    ["female", "wide-hat", false],
    ["female", "hood", false],
    ["male", "helmet-horned", false],
  ] as const) {
    const hat = { profile, socket: "Head", color: "gray" } as const;
    const plain = fittedAttachmentMesh(source, body, hat);
    const archer = fittedAttachmentMesh(source, body, hat, { attachments: [hat, bow] });
    const crossbow = fittedAttachmentMesh(source, body, hat, {
      attachments: [{ ...bow, profile: "crossbow" }, hat],
    });
    const crowned = fittedAttachmentMesh(source, body, hat, {
      attachments: [bow, crown, hat],
    });
    expect(archer.mesh.position.equals(plain.mesh.position)).toBe(!moves);
    expect(archer.mesh.scale.equals(plain.mesh.scale)).toBeTrue();
    expect(crossbow.mesh.position.equals(plain.mesh.position)).toBeTrue();
    expect(crossbow.mesh.quaternion.equals(plain.mesh.quaternion)).toBeTrue();
    const expected = profile === "wide-hat" ? plain : archer;
    expect(crowned.mesh.position.equals(expected.mesh.position)).toBeTrue();
    expect(crowned.mesh.quaternion.equals(expected.mesh.quaternion)).toBeTrue();
    for (const item of [plain, archer, crossbow, crowned]) item.dispose();
  }
});

it("seats a crown over a raised hood and folds the hood under a wide brim", () => {
  const hood = { slot: "CHEST", profile: "hooded-cloak", color: "black" };
  const hat = { slot: "HEAD", profile: "wide-hat", color: "white" };
  const crown = { slot: "ITEM_2", profile: "crown", color: "gold" };
  const worn = (layers: (typeof hood)[]) =>
    wornFittedAttachments({ body: "male", version: 1, layers });
  const raised = worn([crown, hood]);
  expect(raised.map((x) => x.profile)).toEqual(["crown", "hood"]);
  expect(raised[0]).toMatchObject({ fit: "hood" });
  const folded = worn([hood, crown, hat]);
  expect(folded.map((x) => x.profile)).toEqual(["crown", "wide-hat"]);
  expect(folded[0]).toMatchObject({ fit: "wide-hat" });
});

it("uses the supplied fox hair cut with the saved dye and preserves the matching garment", () => {
  const ear = "ce0mFLGVHWramfRoOzc-g";
  const tail = "yT1hFiwBqw7ZTu3eQOW9P";
  const look = fittedAppearance(
    {
      version: 1,
      body: "male",
      layers: [
        { slot: "HEAD", profile: ear, color: "prismatic" },
        { slot: "LEGS", profile: tail, color: "prismatic" },
        { slot: "HAND_1", profile: "bow", color: "brown" },
      ],
    },
    { designs: {} },
  );
  expect(look.parts).toEqual(["pants"]);
  expect(look.hair).toEqual({ profile: "hair-ponytail", color: "black" });
  expect(look.attachments).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ profile: tail, color: "prismatic", socket: "Hips" }),
      expect.objectContaining({ profile: ear, color: "prismatic", socket: "Head" }),
      expect.objectContaining({ profile: "bow", socket: "LeftStow" }),
    ]),
  );
});

it("extends undead skin to the head while retaining the chosen eyes", () => {
  const look = completeFittedAppearance(
    {
      version: 1,
      body: "male",
      layers: [
        { slot: "body", profile: "body", color: "green" },
        { slot: "head", profile: "head-hard", color: "light", eyes: "yellow" },
      ],
    },
    { designs: {} },
  );
  expect(look?.dyes.skin).toEqual([99, 160, 119]);
  expect(look?.dyes.eyes).toBeDefined();
  expect(look?.marks).toEqual([]);
});

it("keeps the original skin and hair on either side of an equipment replacement", () => {
  const body = { slot: "body", profile: "body", color: "blue" };
  const head = { slot: "head", profile: "head-soft", color: "light" };
  const hair = { slot: "HAIR", profile: "hair-low-knot", color: "black" };
  const a = {
    version: 1 as const,
    body: "female" as const,
    layers: [body, head, hair],
  };
  const look = completeFittedAppearance(a, { designs: {} });
  expect(look?.hair?.profile).toBe("hair-low-knot");
  expect(look?.marks).toEqual([{ profile: "face-mask" }]);
  expect(look?.dyes.skin).toEqual([97, 191, 239]);
  const mask = { slot: "HEAD", profile: "chapel-helm", color: "obsidian" };
  const hidden = completeFittedAppearance(
    { ...a, layers: [body, head, hair, mask] },
    {
      designs: {
        "chapel-helm": {
          category: "equipment",
          replacesBodyParts: [],
          replacementSlots: ["hair", "head"],
          defaultColor: "gray",
          defaultEyes: "blue",
        },
      },
    },
  );
  expect(hidden?.hair).toBeNull();
  expect(hidden?.attachments).toEqual([
    expect.objectContaining({ profile: "chapel-helm", socket: "Head" }),
  ]);
  expect(
    completeFittedAppearance({ ...a, layers: [body, hair] }, { designs: {} }),
  ).toBeUndefined();
});

it("resolves each named dye using only the design that owns it", () => {
  const piece = {
    category: "equipment" as const,
    replacesBodyParts: [],
    replacementSlots: [],
    defaultColor: "gray",
    defaultEyes: "blue",
  };
  const layer = {
    color: "gray",
    materialColors: { trim: "gilt", secondary: "constructor" },
  };
  const look = completeFittedAppearance(
    {
      version: 1,
      body: "male",
      layers: [
        { slot: "body", profile: "body", color: "light" },
        { slot: "head", profile: "head-hard", color: "light" },
        { slot: "shirt", profile: "field-wrap-top", ...layer },
        { slot: "CHEST", profile: "water-wrap-tunic", ...layer },
      ],
    },
    {
      designs: {
        "field-wrap-top": { ...piece, materialPalette: { gilt: [1, 0, 0] } },
        "water-wrap-tunic": { ...piece, materialPalette: { gilt: [0, 1, 0] } },
      },
    },
  );
  expect(look?.dyes["field-wrap-top"]?.[1]).toBeUndefined();
  expect(look?.dyes["field-wrap-top"]?.[2]).toEqual([255, 0, 0]);
  expect(look?.dyes["water-wrap-tunic"]?.[2]).toEqual([0, 255, 0]);
  expect(layer.materialColors.trim).toBe("gilt");
});

it("keeps the two tool stows independent of the tank and both hand effects", () => {
  const gear = wornFittedAttachments({
    version: 1,
    body: "male",
    layers: [
      { slot: "BACK", profile: "industrial-tank-pack", color: "brown" },
      { slot: "HAND_1", profile: "inspection-canister", color: "gray" },
      { slot: "HAND_2", profile: "ampoule-toolcase", color: "gray" },
      { slot: "HAND_EFFECT", profile: "flame-fists", color: "orange" },
    ],
  });
  expect(gear.map((x) => x.socket)).toEqual([
    "Spine2",
    "RightStow",
    "LeftStow",
    "RightHand",
    "LeftHand",
  ]);
});

it("gives sculpted locks a separate dye and uses the skull cut only under a skeletal head", () => {
  const body = { slot: "body", profile: "body", color: "light" };
  const hair = { slot: "hair", profile: "hair-flowing", color: "black" };
  const look = (profile: string) =>
    completeFittedAppearance(
      {
        body: "male",
        version: 1,
        layers: [
          body,
          hair,
          { slot: "head", profile, color: "light" },
          { slot: "beard", profile: "tide-beard", color: "white" },
        ],
      },
      { designs: {} },
    );
  expect(look("head-hard")?.beard).toEqual({ profile: "tide-beard", color: "white" });
  expect(look("head-hard")?.hair?.profile).toBe("hair-flowing");
  expect(look("skeletal-visage")?.hair).toEqual({
    profile: "hair-flowing-skull",
    color: "black",
  });
});

it("culls overlapping collars and cuffs without losing either moving panel", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as ReturnType<HTMLCanvasElement["getContext"]>);
  const flap = (id: string, count: number, off: number) => {
    const m = layer(true);
    m.userData.profile = id;
    m.geometry.setIndex(Array.from({ length: 3 * count }, (_, i) => i % 3));
    const delta = new BufferAttribute(
      new Float32Array([off, 0, 0, 0, 0, 0, 0, 0, 0]),
      3,
    );
    delta.name = "Stride";
    m.geometry.morphTargetsRelative = true;
    m.geometry.morphAttributes.position = [delta];
    m.updateMorphTargets();
    return m;
  };
  const robe = flap("ceremonial-wrap", 220 + 384 + 889, 0.08);
  const sash = flap("hanging-side-sash", 56, 0.06);
  const bracer = layer(true);
  bracer.userData.profile = "armarmour";
  const collar = layer(true);
  collar.userData.profile = "neck-wrap";
  const outfit = acquireFittedClothing(layer(), [robe, bracer, collar, sash]);
  const delta = outfit.geometry.morphAttributes.position?.[0];
  expect(delta?.count).toBe(15);
  expect(delta?.getX(3)).toBeCloseTo(0.08);
  expect(delta?.getX(12)).toBeCloseTo(0.06);
  expect(outfit.geometry.index?.count).toBe(3 * (3 + 2 * (889 + 56)));
  expect(robe.geometry.index?.count).toBe(3 * (220 + 384 + 889));
  outfit.dispose();
});

it("resolves every selectable hairstyle and beard on both bodies", () => {
  for (const body of ["male", "female"] as const) {
    const fit = (slot: string, profile: string) =>
      completeFittedAppearance(
        {
          version: 1,
          body,
          layers: [
            { slot: "body", profile: "body", color: "light" },
            { slot: "head", profile: "head-hard", color: "light" },
            { slot, profile, color: "brown" },
          ],
        },
        { designs: {} },
      );
    for (const profile of Object.values(hairStyleProfiles)) {
      expect(fit("hair", profile)?.hair).toEqual({ profile, color: "brown" });
    }
    for (const profile of Object.values(facialHairStyleProfiles)) {
      const look = fit("beard", profile);
      expect(look).toBeDefined();
      expect([...(look?.marks ?? []), ...(look?.attachments ?? [])]).toEqual([
        expect.objectContaining({ profile, color: "brown" }),
      ]);
    }
  }
});

it("uses the skinned mask's own hair after replacing the face and hairstyle", () => {
  for (const [profile, color] of [
    ["thread-doll-mask", "umber"],
    ["peach-spirit", "plum"],
  ] as const) {
    const look = completeFittedAppearance(
      {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light" },
          { slot: "HAIR", profile: "hair-long", color: "black" },
          { slot: "HEAD", profile, color },
        ],
      },
      {
        designs: {
          [profile]: {
            category: "equipment",
            replacesBodyParts: [],
            replacementSlots: ["hair", "head"],
            defaultColor: color,
            defaultEyes: "blue",
          },
        },
      },
    );
    expect(look?.hair).toEqual({ profile, color });
    expect(look?.attachments).toEqual([]);
  }
});

it("keeps the mask and band independent outside the enclosed mechanical suit", () => {
  const look = (addTrousers: boolean) =>
    completeFittedAppearance(
      {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light" },
          {
            slot: "HEAD",
            profile: "headband-tied",
            color: "blue",
            materialColors: { cloth: "blue" },
          },
          {
            slot: "FACE",
            profile: "smooth-face-mask",
            color: "black",
            materialColors: { gem: "blue", trim: "silver" },
          },
          ...(addTrousers
            ? [{ slot: "legs", profile: "panelled-field-trousers", color: "gray" }]
            : []),
        ],
      },
      { designs: {} },
    );
  expect(look(false)?.attachments.map((x) => x.profile)).toEqual([
    "headband-tied",
    "smooth-face-mask",
  ]);
  expect(look(false)?.dyes.skin).toBeUndefined();
  expect(look(true)?.attachments).toEqual([
    { profile: "relay-helm", socket: "Head", color: "silver", secondary: "blue" },
  ]);
  expect(look(true)?.dyes.skin).toEqual([56, 62, 82]);
});

it("applies feature replacements to slotless crew looks", () => {
  const saved = {
    version: 1 as const,
    body: "male" as const,
    layers: [
      { slot: "body", profile: "body", color: "light" },
      { slot: "head", profile: "head-hard", color: "light" },
      { profile: "hair-short", color: "red" },
    ],
  };
  const designs = {
    "hair-short": {
      category: "hair" as const,
      defaultColor: "black",
      defaultEyes: "blue",
      replacesBodyParts: [],
      replacementSlots: [],
    },
    helmet: {
      category: "headgear" as const,
      defaultColor: "gray",
      defaultEyes: "blue",
      replacesBodyParts: [],
      replacementSlots: ["hair" as const],
    },
  };
  expect(completeFittedAppearance(saved, { designs })?.hair?.color).toBe("red");
  const clothed = completeFittedAppearance(
    {
      ...saved,
      layers: [...saved.layers, { profile: "helmet", slot: "HEAD", color: "gray" }],
    },
    { designs },
  );
  expect(clothed?.hair).toBeNull();
  expect(clothed?.attachments[0]?.profile).toBe("helmet");
});

it("wraps the watch veil into its hood and keeps paired blades on opposite hips", () => {
  const look = (hood: boolean) =>
    completeFittedAppearance(
      {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "shadow-body", color: "shadow" },
          { slot: "head", profile: "shadow-head", color: "shadow" },
          { slot: "FACE", profile: "mask", color: "black" },
          { slot: "EYES", profile: "glowing-eyes", color: "blue" },
          ...(hood
            ? [
                { slot: "HEAD", profile: "rounded-hood", color: "black" },
                { slot: "HAND_1", profile: "streamered-leaf-spear", color: "blue" },
              ]
            : [
                { slot: "hair", profile: "hairstyle-fc1d81d2e1", color: "black" },
                { slot: "BACK", profile: "frayed-shoulder-mantle", color: "black" },
                { slot: "HAND_1", profile: "frost-crescent-cleaver", color: "ice" },
                {
                  slot: "HAND_2",
                  profile: "frost-crescent-cleaver",
                  color: "ice",
                  mirror: true,
                },
              ]),
        ],
      },
      { designs: {} },
    );
  const hood = look(true);
  expect(
    hood?.attachments.filter((x) => x.socket === "Head").map((x) => x.profile),
  ).toEqual(["watch-hood"]);
  const guard = look(false);
  expect(guard?.hair?.profile).toBe("hair-high-tail");
  expect(
    guard?.attachments
      .filter((x) => x.profile === "ice-cleaver")
      .map((x) => x.socket)
      .sort(),
  ).toEqual(["LeftStow", "RightStow"]);
});

it("stows the paired Hachiwara on independent sockets on both bodies", () => {
  for (const body of ["male", "female"] as const) {
    const attachments = wornFittedAttachments({
      version: 1,
      body,
      layers: [
        { slot: "HAND_1", profile: "hachiwara", color: "black" },
        { slot: "HAND_2", profile: "hachiwara", color: "black", mirror: true },
      ],
    });
    expect(attachments.map((item) => item.socket)).toEqual(["RightStow", "LeftStow"]);
    expect(attachments.map((item) => item.profile)).toEqual(["hachiwara", "hachiwara"]);
    expect(fittedPortraitClip("combat", attachments)).toBe("Unarmed");
  }
});

it("fits the sealed hood, paper seals and arm plates as one set without replacing an ordinary mask", () => {
  const look = (chest: string, shorts = false) =>
    completeFittedAppearance(
      {
        version: 1,
        body: "male",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-hard", color: "light" },
          { slot: "CHEST", profile: chest, color: "black" },
          ...(shorts ? [{ slot: "LEGS", profile: foxTailShorts, color: "gray" }] : []),
          { slot: "HEAD", profile: "hood", color: "black" },
          { slot: "FACE", profile: "mask", color: "black" },
          { slot: "WAIST", profile: "hanging-side-sash", color: "blue" },
          { slot: "ARMS", profile: "wrapped-forearm-plates", color: "black" },
        ],
      },
      { designs: {} },
    );
  const sealed = look("tidebound-travel-coat");
  expect(look("tidebound-travel-coat", true)?.dyes.shorts?.[2]).toEqual(
    sealed?.dyes.skin,
  );
  expect(sealed?.attachments.map((x) => x.profile)).toEqual([
    "shoal-cowl",
    "seal-tags",
  ]);
  expect(sealed?.attachments[1]).toMatchObject({ socket: "Spine2", color: "blue" });
  expect(sealed?.parts).toContain("watch-pauldrons");
  expect(sealed?.parts).toContain("watch-bracers");
  const open = look("wind-robe");
  expect(open?.attachments.map((x) => x.profile)).toEqual(["field-cowl", "mask"]);
  expect(open?.dyes.skin).not.toEqual(sealed?.dyes.skin);
});

it("uses the court and ceremonial hems only for the matching outfits", () => {
  const worn = (profile: string, color: string, extra?: string) =>
    completeFittedAppearance(
      {
        version: 1,
        body: "female",
        layers: [
          { slot: "body", profile: "body", color: "light" },
          { slot: "head", profile: "head-soft", color: "light" },
          { slot: "CHEST", profile, color },
          ...(extra ? [{ slot: "HANDS", profile: extra, color: "blue" }] : []),
        ],
      },
      { designs: {} },
    );
  expect(worn("court-coat", "brown")?.parts).toEqual(["court-coat"]);
  expect(worn("court-coat", "black")?.parts).toEqual(["court-tailcoat"]);
  expect(worn("court-coat", "red")?.parts).toEqual(["court-tailcoat"]);
  const wrap = worn("ceremonial-wrap", "blue");
  const long = worn("ceremonial-wrap", "blue", "gloves");
  expect(wrap?.parts).toEqual(["ceremonial-wrap"]);
  expect(long?.parts).toContain("celestial-wrap");
  expect(long?.dyes["celestial-wrap"]).toEqual(wrap?.dyes["ceremonial-wrap"]);
});
it("checks the cowl, mounted tool and hair as one outfit for recoil", () => {
  const cowl = {
    socket: "Head",
    profile: "shoal-cowl",
    color: "black",
    secondary: "gray",
  } as const;
  const guard = {
    body: "male",
    hair: null,
    parts: ["watch-pauldrons", "tidebound-travel-coat"],
  } as const;
  const tools = [
    { socket: "Spine2", profile: "seal-tags", color: "blue", secondary: "gold" },
    {
      socket: "RightStow",
      profile: "wayfinder-compass-spike-kit",
      color: "blue",
      secondary: "gold",
      grip: "black",
      trim: "brown",
    },
    {
      socket: "RightStow",
      profile: "oathkeeper-lantern-kit",
      color: "blue",
      secondary: "gold",
      grip: "black",
      trim: "brown",
    },
  ] as const;
  for (const tool of tools) {
    expect(fittedPortraitClip("hurt", [cowl, tool], guard)).toBe("Hurt");
    expect(fittedPortraitClip("hurt", [tool], guard)).toBeUndefined();
    expect(fittedPortraitClip("hurt", [cowl, tool, tool], guard)).toBeUndefined();
    expect(
      fittedPortraitClip("hurt", [cowl, tool], { ...guard, body: "female" }),
    ).toBeUndefined();
    expect(
      fittedPortraitClip("hurt", [cowl, tool], {
        ...guard,
        hair: { profile: "hair-short", color: "black" },
      }),
    ).toBeUndefined();
  }
});

it("keeps the tailored mantle clear of a pair of cleavers on the high-tail outfit", () => {
  const right = {
    socket: "RightStow",
    profile: "ice-cleaver",
    color: "ice",
    secondary: "frost",
    grip: "black",
    trim: "black",
  } as const;
  const left = { ...right, socket: "LeftStow" } as const;
  const mantle = {
    socket: "Spine2",
    profile: "frayed-shoulder-mantle",
    color: "black",
    secondary: "gray",
  } as const;
  const guard = {
    body: "male",
    hair: { profile: "hair-high-tail", color: "black" },
    parts: ["watch-pauldrons", "draped-field-tabard"],
  } as const;
  const kit = [mantle, left, right];
  expect(fittedPortraitClip("hurt", kit, guard)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", [mantle, right], guard)).toBeUndefined();
  expect(fittedPortraitClip("hurt", kit, { ...guard, hair: null })).toBeUndefined();
  expect(fittedPortraitClip("hurt", kit, { ...guard, parts: [] })).toBeUndefined();
  expect(fittedPortraitClip("hurt", kit, { ...guard, body: "female" })).toBeUndefined();
});

it("distinguishes a field cowl from the plated and unarmoured scarf mounts", () => {
  const cowl = {
    socket: "Head",
    profile: "field-cowl",
    color: "blue",
    secondary: "gold",
  } as const;
  const scarf = {
    socket: "Spine2",
    profile: "long-field-scarf",
    color: "black",
    secondary: "blue",
  } as const;
  const pair = {
    socket: "RightStow",
    profile: "paired-katana",
    color: "silver",
    secondary: "gold",
    grip: "black",
    trim: "black",
  } as const;
  const sword = { socket: "RightStow", profile: "sword", color: "silver" } as const;
  const guard = {
    body: "male",
    hair: null,
    parts: ["scarf", "lacquer-pauldrons"],
  } as const;
  expect(fittedPortraitClip("hurt", [pair, scarf], guard)).toBe("Hurt");
  expect(
    fittedPortraitClip("hurt", [pair, scarf], { ...guard, parts: ["scarf"] }),
  ).toBeUndefined();
  expect(fittedPortraitClip("hurt", [scarf, sword], guard)).toBeUndefined();
  expect(fittedPortraitClip("hurt", [cowl, scarf, sword], guard)).toBe("Hurt");
  expect(
    fittedPortraitClip("hurt", [cowl, scarf, sword, sword], guard),
  ).toBeUndefined();
});

it("pairs a raised katana mount with the ember cowl and flared shoulder plates", () => {
  const cowl = {
    socket: "Head",
    profile: "ember-cowl",
    color: "black",
    secondary: "red",
  } as const;
  const fire = {
    socket: "Ground",
    profile: "flame-aura",
    color: "red",
    secondary: "yellow",
  } as const;
  const sword = { socket: "RightStow", profile: "katana", color: "gold" } as const;
  const wearer = { body: "male", hair: null, parts: ["flare-pauldrons"] } as const;
  const kit = [cowl, fire, sword];
  expect(fittedPortraitClip("hurt", kit, wearer)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", [fire, sword], wearer)).toBeUndefined();
  expect(fittedPortraitClip("hurt", kit, { ...wearer, parts: [] })).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", kit, { ...wearer, body: "female" }),
  ).toBeUndefined();
});

it("keeps the high ponytail and ice mask above the cloak scarf during recoil", () => {
  const scarf = {
    socket: "Spine2",
    profile: "long-field-scarf",
    color: "black",
    secondary: "blue",
  } as const;
  const mask = {
    socket: "Head",
    profile: "ice-mask",
    color: "blue",
    secondary: "silver",
  } as const;
  const blade = {
    socket: "RightStow",
    profile: "ice-katana",
    color: "silver",
    secondary: "gold",
    grip: "black",
    trim: "black",
  } as const;
  const guard = {
    body: "male",
    hair: { profile: "hair-high-tail", color: "black" },
    parts: ["ragged-serpent-cloak", "left-lapped-pauldron"],
  } as const;
  const kit = [scarf, mask, blade];
  expect(fittedPortraitClip("hurt", kit, guard)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", [scarf, blade], guard)).toBeUndefined();
  expect(fittedPortraitClip("hurt", [...kit, scarf], guard)).toBeUndefined();
  expect(fittedPortraitClip("hurt", kit, { ...guard, hair: null })).toBeUndefined();
  expect(
    fittedPortraitClip("hurt", kit, { ...guard, parts: ["ragged-serpent-cloak"] }),
  ).toBeUndefined();
  expect(fittedPortraitClip("hurt", kit, { ...guard, body: "female" })).toBeUndefined();
});

it("selects the scarf mount from the helmet, armour and carried tools together", () => {
  const dye = { color: "black", secondary: "blue" } as const;
  const scarf = { ...dye, socket: "Spine2", profile: "long-field-scarf" } as const;
  const helm = { ...dye, socket: "Head", profile: "relay-helm" } as const;
  const plate = { body: "male", hair: null, parts: ["plate"] } as const;
  expect(fittedOutfitVariant(plate, [scarf, helm])?.mount).toBe("watchScarf");
  expect(fittedPortraitClip("hurt", [scarf], plate)).toBeUndefined();
  expect(fittedPortraitClip("hurt", [scarf, helm], plate)).toBe("Hurt");
  const kit = [
    { ...helm, profile: "hood" },
    { ...helm, profile: "smooth-face-mask" },
    scarf,
    { ...dye, socket: "RightStow", profile: "dagger" },
  ] as const;
  const coat = {
    ...plate,
    parts: ["edged-field-coat", "neck-wrap", "wrapped-forearm-plates"],
  } as const;
  expect(fittedOutfitVariant(coat, kit)?.mount).toBe("hoodScarf");
  expect(fittedPortraitClip("hurt", [...kit].reverse(), coat)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", kit, plate)).toBeUndefined();
  expect(fittedPortraitClip("hurt", [...kit, helm], coat)).toBeUndefined();
});

it("keeps the crystal staff on the raised mount over a cloak", () => {
  const dye = { color: "black", secondary: "gold" } as const;
  const items = [
    { ...dye, socket: "Head", profile: "skeletal-visage" },
    { ...dye, socket: "Spine2", profile: "blossom-wheel" },
    { ...dye, socket: "RightStow", profile: "caged-crystal-staff", grip: "black" },
  ] as const;
  const wrap = {
    body: "male",
    hair: { profile: "hair-flowing-skull", color: "black" },
    parts: ["celestial-wrap"],
  } as const;
  const cloak = {
    ...wrap,
    parts: ["celestial-wrap", "field-shoulder-guards", "ragged-serpent-cloak"],
  } as const;
  expect(fittedOutfitVariant(wrap, items)?.mount).toBe("fieldCarry");
  expect(fittedPortraitClip("hurt", items, wrap)).toBe("Hurt");
  expect(fittedOutfitVariant(cloak, items)?.mount).toBeUndefined();
  expect(fittedOutfitVariant(cloak, items)?.hair).toBe("staffCloak");
  expect(fittedPortraitClip("hurt", items, cloak)).toBe("Hurt");
  expect(fittedPortraitClip("hurt", items, { ...cloak, hair: null })).toBeUndefined();
  expect(fittedOutfitVariant(wrap, items)?.hair).toBeUndefined();
  expect(fittedPortraitClip("combat", items, cloak)).toBe("Unarmed");
});

it("pins the back strap while the loose hem trails the jab", () => {
  const source = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([0, 0.2, 0, 0, 0.3, -0.17, 0, 0.69, -0.08]),
    3,
  );
  source.setAttribute("position", position);
  const skin = new SkinnedMesh(source);
  const bones = ["Spine2", "LeftLeg", "RightLeg", "LeftForeArm"].map((name) => {
    const bone = new Bone();
    bone.name = name;
    return bone;
  });
  skin.bind(new Skeleton(bones));
  const cloak = bindFittedDrape(skin, 1, {
    cloak: { start: 1, count: 2 },
    strapped: true,
  });
  const live = skin.geometry.getAttribute("position");
  const spine = bones[0];
  if (!spine) throw new Error("Missing spine");
  spine.rotation.x = 0.85;
  cloak.sample(false, undefined, 0, 0, 0.45);
  expect(live.getZ(1)).toBeGreaterThan(position.getZ(1));
  expect(live.getZ(2)).toBe(position.getZ(2));
  cloak.sample(false, undefined, 0, 0, 1);
  expect(live.array).toEqual(position.array);
  cloak.dispose();
});

it("gathers only the wearer's loose cloak above the floor and restores the standing cut", () => {
  const source = new BufferGeometry();
  const position = new BufferAttribute(
    new Float32Array([0, 0.2, 0, 0, 0.3, -0.17, 0, 0.9, -0.08]),
    3,
  );
  source.setAttribute("position", position);
  const skin = new SkinnedMesh(source);
  const bones = ["Spine2", "LeftLeg", "RightLeg", "LeftForeArm"].map((name) => {
    const bone = new Bone();
    bone.name = name;
    return bone;
  });
  skin.bind(new Skeleton(bones));
  const cloak = bindFittedDrape(skin, 1, { cloak: { start: 1, count: 2 } });
  const live = skin.geometry.getAttribute("position");
  const spine = bones[0];
  if (!spine) throw new Error("Missing spine");
  spine.rotation.x = 0.85;
  cloak.sample(false, undefined, 0, 0, 0.45);
  const midJab = live.getZ(1);
  expect(midJab).toBeGreaterThan(position.getZ(1));
  expect(live.getZ(2)).toBe(position.getZ(2));
  cloak.sample(false, undefined, 0, 0, 1);
  expect(live.array).toEqual(position.array);
  cloak.sample(false, undefined, 0, 0, 0.45);
  expect(live.getZ(1)).toBe(midJab);
  spine.rotation.x = 0;
  cloak.sample(false, 0.5);
  expect(live.getY(1)).toBeGreaterThan(0.5);
  expect(live.getY(2)).toBe(position.getY(2));
  expect(live.getY(0)).toBe(position.getY(0));
  expect(neutralCloak(skin.geometry)).toBe(source);
  expect(position.getY(1)).toBeCloseTo(0.3);
  cloak.sample(false);
  expect(live.array).toEqual(position.array);
  cloak.dispose();
});

it("fans the duelist tails around their clasp, leaving the coat free to land and rewind", () => {
  const geometry = new BufferGeometry();
  const rest = new BufferAttribute(
    new Float32Array([0, 0.6, 0, 0, 0.26, 0, -0.05, 0.56, -0.1, -0.05, 0.25, -0.2]),
    3,
  );
  geometry.setAttribute("position", rest);
  geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(16), 4));
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(
      new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
      4,
    ),
  );
  const skin = new SkinnedMesh(geometry),
    hips = new Bone();
  skin.add(hips);
  skin.bind(new Skeleton([hips]));
  const panels = bindFittedDrape(skin, 1, {
    skirt: { start: 1, count: 1 },
    tails: { start: 2, count: 2 },
  });
  const pos = skin.geometry.getAttribute("position");
  panels.sample(false, 0.28, 0, 0.6);
  expect(pos.getX(3)).toBeLessThan(-0.25);
  expect(pos.getY(3)).toBeGreaterThan(0.28);
  expect(pos.getX(2)).toBe(rest.getX(2));
  expect(pos.getY(1)).toBeGreaterThan(0.28);
  const landed = pos.array.slice();
  panels.sample(false);
  expect(pos.array).toEqual(rest.array);
  panels.sample(false, 0.28, 0, 0.6);
  expect(pos.array).toEqual(landed);
  panels.dispose();
});

it("folds only the open knee panel on the downward stroke and releases it on seek", () => {
  const geometry = new BufferGeometry();
  const rest = new BufferAttribute(
    new Float32Array([
      0.1, 0.33, 0, -0.1, 0.33, 0, 0.031, 0.335, -0.077, 0.12, 0.25, 0, 0.1, 0.44, 0,
    ]),
    3,
  );
  geometry.setAttribute("position", rest);
  const stride = new BufferAttribute(new Float32Array(15), 3);
  stride.setXYZ(2, 0.092, 0, 0.047);
  geometry.morphAttributes.position = [stride];
  geometry.morphTargetsRelative = true;
  const skin = new SkinnedMesh(geometry);
  const hips = new Bone();
  skin.add(hips);
  skin.bind(new Skeleton([hips]));
  skin.morphTargetInfluences = [1];
  const drape = bindFittedDrape(skin, 1, { cutPanel: { start: 1, count: 4 } });
  const position = skin.geometry.getAttribute("position");
  const strike = () => drape.sample(false, undefined, 0, 0, undefined, 0.63);
  strike();
  expect(position.getX(2)).toBeLessThan(0.012);
  expect(position.getY(2)).toBeGreaterThan(rest.getY(2));
  for (const i of [0, 1, 3, 4]) {
    expect(new Vector3().fromBufferAttribute(position, i)).toEqual(
      new Vector3().fromBufferAttribute(rest, i),
    );
  }
  const folded = position.array.slice();
  drape.sample(false);
  expect(position.array).toEqual(rest.array);
  strike();
  expect(position.array).toEqual(folded);
  expect(skin.morphTargetInfluences[0]).toBe(1);
  drape.dispose();
});

it("lands a robe across two moving joints and releases it on recovery", () => {
  const geometry = new BufferGeometry();
  const rest = new BufferAttribute(
    new Float32Array([0, 0.2, 0, 0, 0.25, 0, 0, 0.8, 0]),
    3,
  );
  geometry.setAttribute("position", rest);
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint16Array([0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0]), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 0.4, 0.6, 0, 0, 1, 0, 0, 0]), 4),
  );
  const skin = new SkinnedMesh(geometry),
    left = new Bone(),
    right = new Bone(),
    point = new Vector3();
  skin.add(left, right);
  skin.bind(new Skeleton([left, right]));
  const skirt = bindFittedDrape(skin, 1, { skirt: { start: 1, count: 2 } });
  const live = skin.geometry.getAttribute("position");
  for (const angle of [0.8, -0.6, 0.4]) {
    right.rotation.z = angle;
    skin.updateMatrixWorld(true);
    skirt.sample(false, 0.29);
    const y = skin.getVertexPosition(1, point).y;
    expect(y).toBeGreaterThan(0.29);
    expect(y).toBeLessThan(0.302);
    expect(live.getY(0)).toEqual(rest.getY(0));
    expect(live.getY(2)).toEqual(rest.getY(2));
    expect(rest.getY(1)).toBe(0.25);
  }
  skirt.sample(false);
  expect(live.array).toEqual(rest.array);
  skirt.dispose();
  geometry.dispose();
});

it("gathers the front pleat only while the hands cross the lap", () => {
  const geometry = new BufferGeometry();
  const rest = new BufferAttribute(
    new Float32Array([0, 0.1, 0, 0.006, 0.415, 0.05, 0.006, 0.415, -0.05]),
    3,
  );
  geometry.setAttribute("position", rest);
  geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(12), 4));
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  const skin = new SkinnedMesh(geometry),
    leg = new Bone();
  skin.add(leg);
  skin.bind(new Skeleton([leg]));
  const skirt = bindFittedDrape(skin, 1, { skirt: { start: 1, count: 2 } });
  const live = skin.geometry.getAttribute("position");
  skirt.sample(false, 0, 1);
  expect(live.getX(1)).toBeGreaterThan(rest.getX(1));
  expect(live.getY(1)).toBeGreaterThan(rest.getY(1));
  expect(live.getZ(1)).toBeLessThan(rest.getZ(1));
  expect(live.getY(2)).toEqual(rest.getY(2));
  expect(live.getY(0)).toEqual(rest.getY(0));
  skirt.sample(false, 0);
  expect(live.array).toEqual(rest.array);
  skirt.dispose();
  geometry.dispose();
});

it("shapes both cheeks symmetrically and rounds the chin on both rigs", () => {
  for (const body of ["male", "female"] as const) {
    const original = layer();
    const p = original.geometry.getAttribute("position");
    const eye = body === "male" ? 168.65 / 181 : 156.9 / 171;
    p.setXYZ(0, -0.02, eye - 0.012, 0.045);
    p.setXYZ(1, 0.02, eye - 0.012, 0.045);
    p.setXYZ(2, 0, eye - 0.055, 0.044);
    const fit = acquireFittedClothing(original, [], {}, [], {
      body,
      contour: [0, 0, 0, 0],
    });
    const result = fit.geometry.getAttribute("position");
    expect(result.getZ(0)).toBeGreaterThan(p.getZ(0));
    expect(result.getZ(1)).toBe(result.getZ(0));
    expect(result.getX(1)).toBe(-result.getX(0));
    expect(result.getZ(2)).toBeLessThan(p.getZ(2));
    expect(result.getY(2)).toBeGreaterThan(p.getY(2));
    fit.dispose();
  }
});
