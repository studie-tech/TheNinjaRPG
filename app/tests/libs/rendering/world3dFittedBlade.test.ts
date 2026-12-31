import { expect, it } from "bun:test";
import {
  Bone,
  BufferGeometry,
  Float32BufferAttribute,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Skeleton,
  Vector3,
} from "three";
import {
  drawFittedBlade,
  fittedPortraitClip,
} from "@/libs/rendering/world3d/fittedAppearance";
import {
  bindCastGrip,
  clearThrowBeard,
  fittedAttachmentMesh,
  wornFittedAttachments,
} from "@/libs/rendering/world3d/fittedAttachment";

import { bindBladeFall } from "@/libs/rendering/world3d/fittedBladeFall";
import { fittedOutfitVariant } from "@/libs/rendering/world3d/fittedGuard";
import {
  bindCombatSheath,
  bindFoxTail,
  bindSocketFall,
} from "@/libs/rendering/world3d/fittedStow";

import { bindFlail, bindWhip } from "@/libs/rendering/world3d/fittedWhip";

it("turns the blade past the brow and restores the same grip on a seek", () => {
  const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
  mesh.position.set(0.01, 0.04, -0.02);
  mesh.rotation.set(-0.2, 0.1, 0.9);
  const position = mesh.position.clone();
  const rest = mesh.quaternion.clone();
  expect(bindCastGrip(mesh, "male", "sword", undefined, false)).toBeUndefined();
  expect(bindCastGrip(mesh, "female", "dagger", "hair-cowlick", false)).toBeUndefined();
  for (const profile of ["sword", "katana", "paired-daggers", "dagger"] as const) {
    const sample = bindCastGrip(
      mesh,
      "male",
      profile,
      "hair-cowlick",
      profile !== "dagger",
    )!;
    sample(0.28, "spellcast");
    const high = mesh.quaternion.clone();
    expect(high.angleTo(rest)).toBeGreaterThan(0.2);
    sample(0.21, "spellcast");
    expect(mesh.quaternion.angleTo(rest)).toBeCloseTo(high.angleTo(rest) / 2, 6);
    sample(0.5, "spellcast");
    expect(mesh.quaternion.equals(rest)).toBe(true);
    sample(0.28, "spellcast");
    expect(mesh.quaternion.equals(high)).toBe(true);
    sample(0.28, "slash");
    expect(mesh.quaternion.equals(rest)).toBe(true);
    expect(mesh.position.equals(position)).toBe(true);
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it("clears the walking thigh and helmet without moving the dagger grip on seeks", () => {
  const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
  mesh.position.set(-0.02, 0.04, -0.02);
  mesh.rotateX(0.73);
  const position = mesh.position.clone();
  const start = mesh.quaternion.clone();
  const sample = bindCastGrip(mesh, "male", "dagger", undefined, true)!;
  sample(0.81, "walk");
  const walk = mesh.quaternion.clone();
  expect(walk.angleTo(start)).toBeGreaterThan(0.15);
  sample(0.28, "spellcast");
  const casting = mesh.quaternion.clone();
  expect(casting.angleTo(start)).toBeGreaterThan(walk.angleTo(start));
  sample(0.81, "walk");
  expect(mesh.quaternion.equals(walk)).toBe(true);
  sample(0.28, "spellcast");
  expect(mesh.quaternion.equals(casting)).toBe(true);
  for (const name of ["walk", "die", "slash", "combat"] as const) {
    sample(0.28, "spellcast");
    sample(0, name);
    expect(mesh.quaternion.equals(start)).toBe(true);
    expect(mesh.position.equals(position)).toBe(true);
  }
  mesh.geometry.dispose();
  mesh.material.dispose();
});

const sword = {
  socket: "RightStow",
  profile: "sword",
  color: "blue",
  grip: "black",
} as const;
const dagger = {
  socket: "LeftStow",
  profile: "dagger",
  color: "red",
  secondary: "gold",
} as const;
const spare = { ...dagger, socket: "WaistStow", color: "brown" } as const;

it("draws the equipped blade for each attack without changing the saved kit", () => {
  const kit = [spare, dagger, sword];
  expect(fittedPortraitClip("slash", kit)).toBe("Slash");
  expect(fittedPortraitClip("thrust", kit)).toBe("Thrust");
  expect(drawFittedBlade(kit, "Slash")).toEqual([
    spare,
    dagger,
    { ...sword, socket: "RightHand" },
  ]);
  expect(drawFittedBlade(kit, "Thrust")).toEqual([
    spare,
    { ...dagger, socket: "RightHand" },
    sword,
  ]);
  expect(kit.map((item) => item.socket)).toEqual([
    "WaistStow",
    "LeftStow",
    "RightStow",
  ]);
});

it("prefers the right sheath of a matching pair and can draw the waist spare", () => {
  const left = { ...sword, socket: "LeftStow", color: "red" } as const;
  const kit = [left, sword, spare];
  expect(drawFittedBlade(kit, "Slash")).toEqual([
    left,
    { ...sword, socket: "RightHand" },
    spare,
  ]);
  expect(drawFittedBlade([left], "Slash")).toEqual([{ ...left, socket: "RightHand" }]);
  expect(drawFittedBlade(kit, "Thrust")).toEqual([
    left,
    sword,
    { ...spare, socket: "RightHand" },
  ]);
});

it("uses the matching grip and leaves replica and opposite weapons in place", () => {
  const replica = {
    ...sword,
    profile: "sickle",
    secondary: "red",
    socket: "ReplicaStow",
  } as const;
  expect(fittedPortraitClip("slash", [replica])).toBeUndefined();
  for (const profile of [
    "katana",
    "axe",
    "saber",
    "sickle",
    "hachiwara",
    "club",
    "great-katana",
  ] as const) {
    const weapon = { ...sword, profile, secondary: "gold", trim: "red" } as const;
    const items = [replica, dagger, weapon];
    expect(fittedPortraitClip("slash", items)).toBe("Slash");
    expect(drawFittedBlade(items, "Slash")).toEqual([
      replica,
      dagger,
      { ...weapon, socket: "RightHand" },
    ]);
    expect(weapon.socket).toBe("RightStow");
  }
  const katana = { ...sword, profile: "katana", socket: "LeftStow" } as const;
  expect(drawFittedBlade([katana, sword], "Slash")).toEqual([
    katana,
    { ...sword, socket: "RightHand" },
  ]);
});

it("removes the back fastener from the held axe only, at each detail level", () => {
  const weapon = { ...sword, secondary: "gold", profile: "axe" } as const;
  for (const [total, held] of [
    [276, 256],
    [168, 148],
    [84, 72],
  ] as const) {
    const source = stowedBlade();
    const geometry = source.geometry;
    geometry.setIndex(Array.from({ length: total * 3 }, () => 0));
    for (const body of ["male", "female"] as const) {
      const drawn = fittedAttachmentMesh(source, body, {
        ...weapon,
        socket: "RightHand",
      });
      const carried = fittedAttachmentMesh(source, body, weapon);
      expect(drawn.mesh.geometry.index?.count).toBe(held * 3);
      expect(carried.mesh.geometry.index?.count).toBe(total * 3);
      expect(source.geometry.index?.count).toBe(total * 3);
      drawn.dispose();
      carried.dispose();
    }
    source.material.dispose();
    geometry.dispose();
  }
});

for (const [profile, body, counts] of [
  [
    "caged-crystal-staff",
    "male",
    [
      [398, 364],
      [262, 228],
      [156, 144],
    ],
  ],
  [
    "leaf-spear",
    "male",
    [
      [298, 264],
      [186, 152],
      [84, 72],
    ],
  ],
  [
    "leaf-spear",
    "female",
    [
      [298, 264],
      [186, 152],
      [84, 72],
    ],
  ],
  [
    "patrol-leaf-spear",
    "male",
    [
      [326, 292],
      [214, 180],
      [112, 100],
    ],
  ],
  [
    "jewel-staff",
    "female",
    [
      [298, 264],
      [186, 152],
      [120, 108],
    ],
  ],
  [
    "elemental-staff",
    "female",
    [
      [378, 344],
      [236, 202],
      [126, 114],
    ],
  ],
  [
    "notched-field-blade",
    "male",
    [
      [256, 222],
      [160, 126],
      [88, 76],
    ],
  ],
  [
    "sword-arming",
    "male",
    [
      [536, 388],
      [360, 244],
      [148, 108],
    ],
  ],
  [
    "cinder-sabre",
    "male",
    [
      [178, 144],
      [158, 124],
      [98, 86],
    ],
  ],
  [
    "weapon-c3921731e5",
    "male",
    [
      [422, 388],
      [308, 274],
      [150, 138],
    ],
  ],
  [
    "dune-trident",
    "male",
    [
      [592, 500],
      [388, 352],
      [252, 232],
    ],
  ],
  [
    "tide-trident",
    "male",
    [
      [492, 458],
      [378, 344],
      [168, 156],
    ],
  ],
  [
    "conductor-fork",
    "male",
    [
      [484, 392],
      [272, 236],
      [180, 160],
    ],
  ],
  [
    "bell-hammer",
    "male",
    [
      [518, 484],
      [402, 368],
      [196, 184],
    ],
  ],
  [
    "warden-key",
    "male",
    [
      [652, 528],
      [432, 388],
      [236, 208],
    ],
  ],
  [
    "studded-war-club",
    "male",
    [
      [542, 508],
      [364, 330],
      [148, 136],
    ],
  ],
] as const) {
  it(`seats the ${body} ${profile} in the hand and leaves the back mount on the strap`, () => {
    const mount =
      profile === "conductor-fork" ||
      profile === "dune-trident" ||
      profile === "warden-key"
        ? ({ profile, socket: "Spine2" } as const)
        : ({ profile, socket: sword.socket } as const);
    const staff = { ...sword, ...mount, secondary: "gold", trim: "gold" } as const;
    expect(drawFittedBlade([staff], "Slash")).toEqual([staff]);
    for (const [total, held] of counts) {
      const source = stowedBlade();
      source.geometry.setIndex(Array.from({ length: total * 3 }, () => 0));
      const original = source.geometry.getAttribute("position").array.slice();
      const gripped = fittedAttachmentMesh(source, body, {
        ...staff,
        socket: "RightHand",
      });
      const stowed = fittedAttachmentMesh(source, body, staff);
      try {
        expect(gripped.mesh.geometry.index?.count).toBe(held * 3);
        expect(stowed.mesh.geometry.index?.count).toBe(total * 3);
        expect(gripped.socket).toBe("RightHand");
        expect(stowed.socket).toBe("Spine2");
        expect(stowed.mesh.geometry.getAttribute("position").array).toEqual(original);
        if (mount.socket === "Spine2")
          expect(gripped.mesh.geometry.getAttribute("position").array).not.toEqual(
            original,
          );
      } finally {
        gripped.dispose();
        stowed.dispose();
        source.material.dispose();
        source.geometry.dispose();
      }
    }
  });
}

it("draws one short katana and releases just the spare from the rear strap", () => {
  const grip = {
    ...sword,
    profile: "paired-katana",
    secondary: "gold",
    socket: "RightHand",
  } as const;
  const rear = { ...grip, socket: "LeftStow" } as const;
  for (const [total, blade] of [
    [772, 370],
    [500, 234],
    [284, 130],
  ] as const) {
    const source = stowedBlade();
    source.geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0, 0, 0, -0.01, 0, 0, -0.04], 3),
    );
    source.geometry.setIndex(
      Array.from({ length: total * 3 }, (_, i) => Math.floor(i / (blade * 3))),
    );
    const attachments = [grip, rear];
    const worn = fittedAttachmentMesh(source, "male", rear);
    const main = fittedAttachmentMesh(source, "male", grip, { attachments });
    const other = fittedAttachmentMesh(source, "male", rear, { attachments });
    const index = other.mesh.geometry.index!;
    expect(main.mesh.geometry.index?.count).toBe(blade * 3);
    expect(main.mesh.geometry.index?.getX(blade * 3 - 1)).toBe(0);
    expect(index.count).toBe((total - blade) * 3);
    expect(index.getX(0)).toBe(1);
    expect(index.getX(blade * 3)).toBe(2);
    const frame = new Group();
    frame.add(other.mesh);
    frame.updateMatrixWorld(true);
    const drop = bindCombatSheath(
      other.mesh,
      "male",
      "paired-katana",
      1.81,
      "LeftStow",
    );
    drop(1, frame.matrixWorld, 0);
    expect(other.mesh.geometry.drawRange.count).toBe(blade * 3);
    expect(other.mesh.position.y).toBeCloseTo(0.01, 5);
    drop(0, frame.matrixWorld, 0);
    expect(other.mesh.geometry.drawRange.count).toBe(Infinity);
    expect(worn.mesh.geometry.index?.count).toBe(total * 3);
    expect(source.geometry.index?.count).toBe(total * 3);
    for (const item of [other, main, worn]) item.dispose();
    source.material.dispose();
    source.geometry.dispose();
  }
});

it("requires a matching stowed blade and a free grip", () => {
  for (const socket of ["LeftStow", "RightStow"] as const) {
    const blade = { ...dagger, socket };
    const clip = fittedPortraitClip("slash", [blade]);
    expect(clip).toBe("Thrust");
    expect(drawFittedBlade([blade], "Thrust")).toEqual([
      { ...blade, socket: "RightHand" },
    ]);
  }
  expect(
    fittedPortraitClip("slash", [
      dagger,
      { ...sword, profile: "bow", secondary: "gold" },
    ]),
  ).toBeUndefined();
  expect(fittedPortraitClip("slash", [spare])).toBeUndefined();
  expect(fittedPortraitClip("thrust", [sword])).toBeUndefined();
  expect(fittedPortraitClip("thrust", [spare])).toBeUndefined();
  expect(fittedPortraitClip("slash", [sword, sword])).toBeUndefined();
  expect(
    fittedPortraitClip("slash", [{ ...sword, profile: "bow", secondary: "gold" }]),
  ).toBeUndefined();
  for (const socket of ["RightHand", "LeftHand"] as const) {
    const kit = [sword, dagger, { ...sword, socket }];
    expect(fittedPortraitClip("slash", kit)).toBeUndefined();
    expect(fittedPortraitClip("thrust", kit)).toBeUndefined();
  }
});

it("requires shoulder and belt clearance even when the grip is free", () => {
  const katana = { ...sword, profile: "katana" } as const;
  const visor = {
    socket: "Head",
    profile: "cross-visor",
    color: "black",
    secondary: "gold",
  } as const;
  const belt = {
    body: "male",
    hair: null,
    parts: ["field-sash-pouch", "field-armguards"],
  } as const;
  expect(fittedPortraitClip("slash", [visor, katana])).toBeUndefined();
  expect(fittedPortraitClip("slash", [katana], belt)).toBeUndefined();
  expect(
    fittedPortraitClip("slash", [katana], { ...belt, parts: ["field-armguards"] }),
  ).toBe("Slash");
  const scarf = {
    socket: "Spine2",
    profile: "long-field-scarf",
    color: "black",
    secondary: "gold",
  } as const;
  const coat = {
    body: "male",
    hair: { profile: "hair-windswept", color: "black" },
    parts: ["duelist-tails", "left-lapped-pauldron"],
  } as const;
  expect(fittedPortraitClip("slash", [scarf, katana], coat)).toBe("Slash");
  expect(fittedPortraitClip("slash", [scarf, katana, dagger], coat)).toBeUndefined();
});

it("keeps the crested chin plate out of the raised sword arm", () => {
  const helm = {
    socket: "Head",
    profile: "headwear-85d99e4047",
    color: "gray",
    secondary: "gold",
  } as const;
  expect(fittedPortraitClip("slash", [helm, sword])).toBeUndefined();
  expect(fittedPortraitClip("combat", [helm, sword])).toBe("Unarmed");
});

it.each([
  ["male", "Slash"],
  ["male", "Thrust"],
  ["female", "Slash"],
] as const)(
  "sweeps only the %s beard ends during %s and supports reverse scrubbing",
  (body, blade) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, -0.01, 0.06, 0, -0.1, 0.06], 3),
    );
    const source = new Mesh(geometry, new MeshBasicMaterial());
    const style = { socket: "Head", profile: "beard-long", color: "original" } as const;
    const idle = fittedAttachmentMesh(source, body, style);
    const attack = fittedAttachmentMesh(source, body, style, { blade });
    const sample = (index: number) =>
      attack.mesh.getVertexPosition(index, new Vector3());
    const root = sample(0),
      tip = sample(1);
    attack.animate?.(blade === "Slash" ? 0.46 : 0.325);
    expect(sample(0).distanceTo(root)).toBeLessThan(1e-6);
    expect(sample(1).distanceTo(tip)).toBeGreaterThan(0.01);
    expect(idle.mesh.getVertexPosition(1, new Vector3())).toEqual(tip);
    expect(geometry.morphAttributes.position).toBeUndefined();
    for (const time of [1, 0]) {
      attack.animate?.(time);
      expect(sample(1)).toEqual(tip);
    }
    idle.dispose();
    attack.dispose();
    source.material.dispose();
    geometry.dispose();
  },
);

it.each([
  "beard-full",
  "beard-long",
  "facial-hair-e5f850fd49",
  "facial-hair-f471dfa0a1",
  "facial-hair-de1a02c754",
] as const)(
  "lifts the %s tips at recoil without moving the roots or sharing the deformation",
  (profile) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, -0.01, 0.06, 0, -0.1, 0.06], 3),
    );
    const source = new Mesh(geometry, new MeshBasicMaterial());
    const style = { socket: "Head", profile, color: "original" } as const;
    const combat = fittedAttachmentMesh(source, "male", style, { combatHeight: 1.81 });
    const sample = (index: number) =>
      combat.mesh.getVertexPosition(index, new Vector3());
    const root = sample(0),
      tip = sample(1);
    combat.animate?.(0.21, "hurt");
    const lifted = sample(1);
    expect(lifted.distanceTo(tip)).toBeGreaterThan(0.001);
    expect(sample(0)).toEqual(root);
    expect(source.geometry.morphAttributes.position).toBeUndefined();
    combat.animate?.(0.21, "combat");
    expect(sample(1)).toEqual(tip);
    const mesh = combat.mesh;
    const brush = () =>
      clearThrowBeard(mesh, mesh.localToWorld(new Vector3(-0.046, -0.117, 0.053)));
    brush();
    expect(sample(0)).toEqual(root);
    expect(sample(1).distanceTo(tip) > 0.001).toBe(profile !== "beard-full");
    combat.animate?.(0.21, "combat");
    clearThrowBeard(mesh, mesh.localToWorld(new Vector3(-0.056, -0.116, -0.105)));
    expect(sample(1)).toEqual(tip);
    combat.animate?.(0.21, "hurt");
    brush();
    expect(sample(1)).toEqual(lifted);
    combat.dispose();
    source.material.dispose();
    geometry.dispose();
  },
);

it("keeps the scabbard pinned while the arm rises during a cast", () => {
  const source = stowedBlade();
  for (const profile of ["sword", "katana"] as const) {
    const weapon = { ...sword, profile };
    const sheath = fittedAttachmentMesh(source, "male", weapon, {
      stowMotion: "Spellcast",
      attachments: [weapon, dagger],
    });
    const sample = (x: number, depth = 0) =>
      new Vector3(x, 0, depth)
        .applyQuaternion(sheath.mesh.quaternion)
        .add(sheath.mesh.position);
    const pin = sample(0.106, -0.05);
    const grip = sample(-0.045);
    const turn = sheath.mesh.quaternion.clone();
    sheath.animate?.(0.34);
    const raised = sample(-0.045);
    expect(raised.distanceTo(grip)).toBeGreaterThan(0.035);
    expect(sample(0.106, -0.05).distanceTo(pin)).toBeLessThan(0.003001);
    for (const phase of [1, 0.1, 0.75, 0]) {
      sheath.animate?.(phase);
      expect(sample(-0.045).distanceTo(grip)).toBeLessThan(0.000001);
      expect(sheath.mesh.quaternion.equals(turn)).toBe(true);
      sheath.animate?.(0.34);
      expect(sample(-0.045).distanceTo(raised)).toBeLessThan(0.000001);
    }
    sheath.dispose();
  }
  source.geometry.dispose();
  source.material.dispose();
});

const mirror = {
  profile: "weapon-f08fab6aa1",
  socket: "LeftForeArm",
  color: "silver",
  secondary: "gold",
  grip: "black",
  trim: "gold",
} as const;

it("turns the mirror away from the floor for combat and keeps the travel mount", () => {
  const source = stowedBlade();
  const travel = fittedAttachmentMesh(source, "male", mirror);
  const guard = fittedAttachmentMesh(source, "male", mirror, { combatHeight: 1.81 });
  const slash = fittedAttachmentMesh(source, "male", mirror, { blade: "Slash" });
  const thrust = fittedAttachmentMesh(source, "male", mirror, { blade: "Thrust" });
  try {
    expect(guard.mesh.position.x).toBeCloseTo(0.048465, 5);
    expect(guard.mesh.quaternion.angleTo(travel.mesh.quaternion)).toBeCloseTo(
      (65 * Math.PI) / 180,
      3,
    );
    for (const { mesh } of [slash, thrust]) {
      expect(mesh.position).toEqual(guard.mesh.position);
      expect(mesh.quaternion.equals(guard.mesh.quaternion)).toBe(true);
    }
  } finally {
    for (const mount of [travel, guard, slash, thrust]) mount.dispose();
    source.geometry.dispose();
    source.material.dispose();
  }
});

it("keeps the casting arm clear of stowed long weapons without unpinning the strap", () => {
  const source = stowedBlade();
  const spear = {
    ...sword,
    secondary: "silver",
    profile: "spear",
    socket: "LeftStow",
  } as const;
  const axe = { ...spear, profile: "axe" } as const;
  const club = { ...sword, secondary: "silver", profile: "club" } as const;
  const free = fittedAttachmentMesh(source, "male", spear, { stowMotion: "Spellcast" });
  const guarded = fittedAttachmentMesh(source, "male", spear, {
    stowMotion: "Spellcast",
    attachments: [spear, mirror],
  });
  const broad = fittedAttachmentMesh(source, "female", axe, {
    stowMotion: "Spellcast",
  });
  const paired = fittedAttachmentMesh(source, "female", axe, {
    stowMotion: "Spellcast",
    attachments: [axe, sword],
  });
  const right = fittedAttachmentMesh(source, "male", club, { stowMotion: "Spellcast" });
  for (const item of [free, guarded, broad, paired, right]) {
    const mesh = item.mesh;
    const pin = () =>
      new Vector3(0, 0, item === broad ? -0.052 : item === paired ? -0.047 : -0.05)
        .applyQuaternion(mesh.quaternion)
        .add(mesh.position);
    const anchor = pin(),
      rest = mesh.quaternion.clone();
    item.animate?.(0.34);
    expect(mesh.quaternion.angleTo(rest)).toBeGreaterThan(0.12);
    expect(pin().distanceTo(anchor)).toBeLessThan(0.003001);
    item.animate?.(0.65);
    expect(mesh.quaternion.equals(rest)).toBe(item !== broad && item !== paired);
    item.animate?.(1);
    expect(mesh.quaternion.equals(rest)).toBe(true);
    item.animate?.(0.34);
  }
  expect(free.mesh.quaternion.angleTo(guarded.mesh.quaternion)).toBeGreaterThan(0.1);
  for (const item of [free, guarded, broad, paired, right]) item.dispose();
  source.geometry.dispose();
  source.material.dispose();
});

it("lets the casting strap turn over cloth while respecting a rigid mantle", () => {
  const source = stowedBlade();
  const cloak = fittedAttachmentMesh(
    source,
    "male",
    { ...sword, profile: "katana" },
    { stowMotion: "Spellcast", parts: ["hooded-cloak"], overCloak: true },
  );
  const mantle = fittedAttachmentMesh(source, "female", sword, {
    stowMotion: "Spellcast",
    parts: ["reef-mantle"],
    overCloak: true,
  });
  const rest = cloak.mesh.quaternion.clone();
  cloak.animate?.(0.35);
  expect(cloak.mesh.quaternion.angleTo(rest)).toBeGreaterThan(0.2);
  expect(mantle.animate).toBeUndefined();
  const plated = fittedAttachmentMesh(source, "female", sword, {
    stowMotion: "Spellcast",
    parts: ["reef-mantle", "reef-pauldrons"],
    overCloak: true,
  });
  const start = plated.mesh.quaternion.clone();
  plated.animate?.(0.35);
  expect(plated.mesh.quaternion.angleTo(start)).toBeGreaterThan(0.4);
  plated.animate?.(1);
  expect(plated.mesh.quaternion.angleTo(start)).toBeLessThan(0.00001);
  plated.dispose();
  cloak.dispose();
  mantle.dispose();
  source.geometry.dispose();
  source.material.dispose();
});

it("pivots the short and long grips about their own fastenings over shoulder plates", () => {
  const source = stowedBlade();
  for (const [profile, shoulders, pin] of [
    ["sword", "lacquer-pauldrons", 0.106],
    ["katana", "road-shoulders", 0.106],
    ["dagger", "shoulders-41990342d7", 0.055],
  ] as const) {
    const item = fittedAttachmentMesh(
      source,
      "male",
      { ...sword, profile },
      { stowMotion: "Spellcast", parts: [shoulders] },
    );
    const anchor = () =>
      new Vector3(pin, 0, -0.05)
        .applyQuaternion(item.mesh.quaternion)
        .add(item.mesh.position);
    const rest = anchor();
    const turn = item.mesh.quaternion.clone();
    item.animate?.(0.34);
    expect(item.mesh.quaternion.angleTo(turn)).toBeGreaterThan(0.4);
    expect(anchor().distanceTo(rest)).toBeLessThan(0.003001);
    item.dispose();
  }
  source.geometry.dispose();
  source.material.dispose();
});

it("keeps the left bow out of the hair until the head turns back", () => {
  const source = stowedBlade();
  const bow = { ...sword, profile: "bow", secondary: "white" } as const;
  const left = fittedAttachmentMesh(
    source,
    "male",
    { ...bow, socket: "LeftStow" },
    { stowMotion: "Spellcast" },
  );
  const right = fittedAttachmentMesh(source, "male", bow, { stowMotion: "Spellcast" });
  for (const item of [left, right]) {
    const rest = item.mesh.quaternion.clone();
    const pin = () =>
      new Vector3(0.003, 0, -0.064)
        .applyQuaternion(item.mesh.quaternion)
        .add(item.mesh.position);
    const anchor = pin();
    item.animate?.(0.33);
    expect(item.mesh.quaternion.angleTo(rest)).toBeGreaterThan(0.15);
    expect(pin().distanceTo(anchor)).toBeLessThan(0.003001);
    item.animate?.(0.68);
    expect(item.mesh.quaternion.equals(rest)).toBe(item === right);
    item.animate?.(1);
    expect(item.mesh.quaternion.equals(rest)).toBe(true);
    item.dispose();
  }
  source.geometry.dispose();
  source.material.dispose();
});

it("pivots the sheathed blade about its strap on recoil and resets on seek", () => {
  const source = stowedBlade();
  const travelling = fittedAttachmentMesh(source, "male", sword);
  const cloaked = fittedAttachmentMesh(source, "male", sword, {
    stowMotion: "Hurt",
    overCloak: true,
  });
  const lifted = fittedAttachmentMesh(source, "male", sword, {
    stowMotion: "Hurt",
    mountKey: "mantleBlade",
  });
  const spare = fittedAttachmentMesh(
    source,
    "male",
    { ...sword, socket: "LeftStow" },
    { stowMotion: "Hurt" },
  );
  for (const other of [travelling, cloaked, lifted, spare]) {
    expect(other.animate).toBeUndefined();
    other.dispose();
  }
  for (const attachments of [[sword], [sword, dagger]]) {
    const sheath = fittedAttachmentMesh(source, "male", sword, {
      stowMotion: "Hurt",
      attachments,
    });
    const sample = (x: number) =>
      new Vector3(x, 0, 0)
        .applyQuaternion(sheath.mesh.quaternion)
        .add(sheath.mesh.position);
    const pin = sample(0.112),
      tip = sample(0.42);
    sheath.animate?.(0.26);
    expect(sample(0.112).distanceTo(pin)).toBeLessThanOrEqual(0.004001);
    expect(sample(0.112).x).toBeCloseTo(pin.x, 6);
    expect(sample(0.112).y).toBeCloseTo(pin.y, 6);
    const out = sample(0.42);
    expect(out.distanceTo(tip)).toBeGreaterThan(0.03);
    sheath.animate?.(1);
    expect(sample(0.42).distanceTo(tip)).toBeLessThan(1e-6);
    sheath.animate?.(0.26);
    expect(sample(0.42).distanceTo(out)).toBeLessThan(1e-6);
    sheath.animate?.(0);
    expect(sample(0.42).distanceTo(tip)).toBeLessThan(1e-6);
    sheath.dispose();
  }
  source.geometry.dispose();
  source.material.dispose();
});

it("gives the katana room for the skirt, the long coat and a second grip on the female rig", () => {
  const source = stowedBlade();
  const katana = { ...sword, profile: "katana" } as const;
  const samples = [
    fittedAttachmentMesh(source, "female", katana, { stowMotion: "Hurt" }),
    fittedAttachmentMesh(source, "female", katana, {
      stowMotion: "Hurt",
      parts: ["skirt"],
    }),
    fittedAttachmentMesh(source, "female", katana, {
      stowMotion: "Hurt",
      parts: ["duelist-tails"],
      mountKey: "hairstyle-0f0698794a",
    }),
    fittedAttachmentMesh(source, "female", katana, {
      stowMotion: "Hurt",
      attachments: [katana, dagger],
    }),
  ];
  const tips = samples.map((sample, i) => {
    const tip = () =>
      new Vector3(0.425, 0, 0)
        .applyQuaternion(sample.mesh.quaternion)
        .add(sample.mesh.position);
    const rest = tip();
    sample.animate?.(0.22);
    const early = tip();
    sample.animate?.(0.35);
    const late = tip();
    expect(late.distanceTo(rest)).toBeGreaterThan(0.03);
    if (i === 1 || i === 2) expect(late.distanceTo(early)).toBeGreaterThan(0.025);
    else expect(late.distanceTo(early)).toBeLessThan(1e-6);
    sample.animate?.(0);
    expect(tip().distanceTo(rest)).toBeLessThan(1e-6);
    sample.dispose();
    return late;
  });
  const [plain, , , paired] = tips;
  if (!plain || !paired) throw new Error("Missing stowed blade");
  expect(plain.distanceTo(paired)).toBeGreaterThan(0.03);
  source.geometry.dispose();
  source.material.dispose();
});

const stowedBlade = () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute([0, 0, 0], 3));
  geometry.setAttribute("color", new Float32BufferAttribute([0.3, 0.3, 0.3], 3));
  geometry.setAttribute("uv", new Float32BufferAttribute([0, 0], 2));
  geometry.setAttribute("uv1", new Float32BufferAttribute([0, 0], 2));
  return new Mesh(geometry, new MeshBasicMaterial());
};

it("keeps the large katana clear with the blade helmet but rejects the hanging hood", () => {
  const source = stowedBlade();
  const blade = { ...sword, profile: "great-katana", secondary: "black" } as const;
  const helmet = {
    color: "black",
    secondary: "blue",
    socket: "Head",
    profile: "blade-helm",
  } as const;
  const guard = {
    body: "male",
    hair: null,
    parts: ["plate", "ragged-guard-sash"],
  } as const;
  expect(fittedPortraitClip("hurt", [helmet, blade], guard)).toBe("Hurt");
  expect(
    fittedPortraitClip("hurt", [blade, { ...helmet, profile: "hood-sack" }], guard),
  ).toBeUndefined();
  expect(fittedPortraitClip("hurt", [blade, helmet, dagger], guard)).toBeUndefined();
  const sheath = fittedAttachmentMesh(source, "male", blade, {
    stowMotion: "Hurt",
    parts: guard.parts,
  });
  const bind = sheath.mesh.quaternion.clone();
  sheath.animate?.(0.26);
  expect(bind.angleTo(sheath.mesh.quaternion)).toBeGreaterThan(0.2);
  sheath.animate?.(0);
  expect(bind.angleTo(sheath.mesh.quaternion)).toBeLessThan(1e-6);
  sheath.dispose();
  source.geometry.dispose();
  source.material.dispose();
});

it("keeps the same hair clearance when either blade leaves its scabbard", () => {
  const wardrobe = {
    body: "female",
    hair: { profile: "hair-long", color: "black" },
    parts: ["shirt"],
  } as const;
  const katana = { ...sword, profile: "katana" } as const;
  const second = { ...sword, socket: "LeftStow" } as const;
  expect(fittedOutfitVariant(wardrobe, [katana, second])?.hair).toBe("longSword");
  expect(
    fittedOutfitVariant(wardrobe, [{ ...katana, socket: "RightHand" }, second])?.hair,
  ).toBe("longSword");
  expect(
    fittedOutfitVariant(wardrobe, [katana, { ...second, socket: "RightHand" }])?.hair,
  ).toBe("longSword");
  expect(fittedOutfitVariant(wardrobe, [katana])?.hair).toBeUndefined();
  expect(
    fittedOutfitVariant({ ...wardrobe, body: "male" }, [katana, second])?.hair,
  ).toBeUndefined();
});

it("lands a pair of swords or a sword and dagger on separate paths", () => {
  const outfit = {
    body: "male",
    hair: null,
    parts: ["shirt", "pants", "boots"],
  } as const;
  const left = { ...sword, socket: "LeftStow" } as const;
  for (const weapon of [left, dagger]) {
    expect(fittedPortraitClip("die", [weapon], outfit)).toBe("Die");
    expect(fittedPortraitClip("die", [weapon, sword], outfit)).toBe("Die");
    expect(
      fittedPortraitClip("die", [weapon], {
        ...outfit,
        hair: { profile: "hair-braid", color: "black" },
      }),
    ).toBeUndefined();
  }
  expect(fittedPortraitClip("die", [sword], outfit)).toBe("Die");
  const primary = { ...dagger, socket: "RightStow" } as const;
  const swept = {
    ...outfit,
    body: "female",
    hair: { profile: "hairstyle-1cfcf00a94", color: "black" },
  } as const;
  expect(fittedPortraitClip("die", [primary], outfit)).toBe("Die");
  expect(fittedPortraitClip("die", [primary], swept)).toBeUndefined();
  expect(fittedPortraitClip("die", [sword], swept)).toBe("Die");
});

it("lands the axe and flail flat without balancing on the mounting tabs", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0.2, 0, -0.013, 0.2, 0.14, -0.013, -0.2, 0, 0.013, 0, 0, -0.09],
      3,
    ),
  );
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  const body = new Group();
  const spine = new Group();
  body.add(spine);
  spine.add(mesh);
  mesh.scale.setScalar(0.9);
  mesh.position.set(0.04, -0.007, -0.09);
  const rest = mesh.position.clone();
  for (const [weapon, full, held] of [
    ["axe", 276, 256],
    ["axe", 168, 148],
    ["axe", 84, 72],
    ["flail", 332, 298],
    ["flail", 248, 214],
    ["flail", 98, 86],
  ] as const) {
    geometry.setIndex(
      Array.from({ length: full * 3 }, (_, i) => (i < held * 3 ? i % 3 : 3)),
    );
    mesh.position.copy(rest);
    const sample = bindCombatSheath(mesh, "male", weapon, 1.8, "LeftStow");
    const mounted = mesh.position.clone();
    const at = (phase: number) => {
      spine.position.y = 1 - phase;
      spine.rotation.z = phase;
      body.updateMatrixWorld(true);
      sample(phase, body.matrixWorld, 0);
      body.updateMatrixWorld(true);
      return mesh.getVertexPosition(0, new Vector3()).applyMatrix4(mesh.matrixWorld);
    };
    const falling = at(0.52);
    const landed = at(1);
    expect(geometry.drawRange.count).toBe(held * 3);
    expect(landed.y).toBeCloseTo(0, 6);
    expect(at(0.7).distanceTo(landed)).toBeLessThan(1e-6);
    expect(at(0.52).distanceTo(falling)).toBeLessThan(1e-6);
    at(0);
    expect(geometry.drawRange.count).toBe(Infinity);
    expect(mesh.position.distanceTo(mounted)).toBeLessThan(1e-9);
  }
  geometry.dispose();
  mesh.material.dispose();
});

for (const guard of [
  "maleShield",
  "femaleShield",
  "femaleMirror",
  "femaleStaff",
] as const) {
  it(`rests the released ${guard} independently of the socket and restores its mount on seek`, () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute([0, 0, 0.02, 0, 0.05, 0, 0, 0, -0.035], 3),
    );
    const root = new Group();
    const arm = new Group();
    const mesh = new Mesh(geometry, new MeshBasicMaterial());
    root.add(arm);
    arm.add(mesh);
    mesh.position.set(-0.05, -0.07, 0.02);
    mesh.rotation.set(0, -1.5, 0.1);
    mesh.scale.setScalar(0.98);
    const rest = mesh.position.clone();
    const mount = mesh.quaternion.clone();
    const sample = bindSocketFall(mesh, guard, 1.8);
    const at = (phase: number) => {
      arm.position.y = 1 - phase;
      arm.rotation.x = phase;
      root.updateMatrixWorld(true);
      sample(phase, root.matrixWorld, 0.04);
      root.updateMatrixWorld(true);
      return mesh.getVertexPosition(0, new Vector3()).applyMatrix4(mesh.matrixWorld);
    };
    const middle =
      guard === "femaleStaff" ? 0.32 : guard === "maleShield" ? 0.67 : 0.51;
    const falling = at(middle);
    const landed = at(1);
    expect(landed.y).toBeCloseTo(0.04, 6);
    expect(landed.x > 0).toBe(guard === "femaleMirror" || guard === "femaleStaff");
    expect(at(0.75).distanceTo(landed)).toBeLessThan(1e-6);
    expect(at(middle).distanceTo(falling)).toBeLessThan(1e-6);
    at(0);
    expect(mesh.position.equals(rest)).toBe(true);
    expect(mesh.quaternion.equals(mount)).toBe(true);
    geometry.dispose();
    mesh.material.dispose();
  });
}

it("settles the sheath independently of the spine and restores its mount on rewind", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [-0.07, -0.023, 0.01, 0.22, 0.018, 0, 0.13, 0.024, 0.016],
      3,
    ),
  );
  geometry.setIndex(Array.from({ length: 720 }, (_, i) => i % 3));
  const mesh = new Mesh(geometry, new MeshBasicMaterial());
  const world = new Group(),
    body = new Group(),
    spine = new Group();
  world.add(body);
  body.add(spine);
  spine.add(mesh);
  world.rotation.y = 1.6;
  world.position.set(12, 5, -2);
  mesh.scale.setScalar(0.97);
  const position = mesh.position.set(0.03, 0.12, -0.07).clone();
  mesh.rotation.set(0.22, -0.43, 0.93);
  const rotation = mesh.quaternion.clone();
  for (const rig of ["male", "female"] as const)
    for (const blade of ["sword", "dagger"] as const) {
      for (const socket of ["LeftStow", "RightStow"] as const) {
        const sample = bindCombatSheath(mesh, rig, blade, 1.8, socket);
        const at = (phase: number, y: number) => {
          body.position.y = y;
          spine.position.set(phase, 0.43, 0.09);
          spine.rotation.set(0.2, phase, 0.6);
          world.updateMatrixWorld(true);
          sample(phase, body.matrixWorld, -y);
          world.updateMatrixWorld(true);
          return mesh
            .getVertexPosition(0, new Vector3())
            .applyMatrix4(mesh.matrixWorld);
        };
        sample(0, body.matrixWorld, 0, 0.2);
        const shift =
          socket === "LeftStow" && rig === "female" && blade === "dagger" ? 0.003 : 0;
        expect(mesh.position.z).toBeCloseTo(position.z - shift, 8);
        sample(0, body.matrixWorld, 0, 0.2);
        expect(mesh.position.z).toBeCloseTo(position.z - shift, 8);
        sample(0, body.matrixWorld, 0, 0.4);
        expect(mesh.position.distanceTo(position)).toBeLessThan(1e-9);
        if (rig === "female" && socket === "LeftStow" && blade === "sword") {
          at(0.33, 0.15);
          expect(geometry.drawRange.count).toBe(648);
          at(0.32, 0.15);
          expect(geometry.drawRange.count).toBe(Infinity);
        }
        const falling = at(0.39, 0.15);
        const landed = at(1, 0.21);
        expect(landed.y).toBeCloseTo(world.position.y, 6);
        expect(geometry.drawRange.count).toBe(648);
        expect(at(0.88, 0.09).distanceTo(landed)).toBeLessThan(1e-6);
        expect(at(0.39, 0.15).distanceTo(falling)).toBeLessThan(1e-6);
        at(0, 0.1);
        expect(geometry.drawRange.count).toBe(Infinity);
        expect(mesh.position.distanceTo(position)).toBeLessThan(1e-9);
        expect(mesh.quaternion.angleTo(rotation)).toBeLessThan(1e-6);
      }
    }
  geometry.dispose();
  mesh.material.dispose();
});

it("rests the drawn axe on its visible face and restores the hand mount on rewind", () => {
  const root = new Group();
  const hand = new Bone();
  hand.name = "RightHand";
  hand.position.y = 1;
  root.add(hand);
  const geometry = new BufferGeometry();
  // The last vertex belongs to the stowed strap and is absent from the drawn faces.
  geometry.setAttribute(
    "position",
    new Float32BufferAttribute(
      [0, 0, -0.01, 0.1, 0, 0.02, 0, 0.1, 0.02, 0, 0, -0.25],
      3,
    ),
  );
  geometry.setIndex([0, 1, 2]);
  const axe = new Mesh(geometry, new MeshBasicMaterial());
  axe.name = "Axe";
  hand.add(axe);
  const skeleton = new Skeleton([hand]);
  try {
    const sample = bindBladeFall(root, skeleton, "Slash", "Axe");
    sample(2);
    const low = () =>
      Math.min(
        ...[0, 1, 2].map(
          (i) => axe.localToWorld(axe.getVertexPosition(i, new Vector3())).y,
        ),
      );
    expect(low()).toBeCloseTo(0, 6);
    hand.position.y = 0.36;
    sample(3);
    expect(low()).toBeCloseTo(0, 6);
    const reduced = geometry.clone();
    reduced.getAttribute("position").setZ(0, -0.006);
    axe.geometry = reduced;
    sample(3);
    expect(low()).toBeCloseTo(0, 6);
    axe.geometry = geometry;
    reduced.dispose();
    sample(2);
    expect(low()).toBeCloseTo(0, 6);
    sample();
    expect(axe.position.length()).toBeCloseTo(0, 6);
    expect(axe.quaternion.w).toBeCloseTo(1, 6);
  } finally {
    geometry.dispose();
    axe.material.dispose();
    skeleton.dispose();
  }
});

it("releases carried gear flat on the floor, then rewinds to the strapped pose", () => {
  for (const [body, socket, weapon, mounted, free, unpin] of [
    ["female", "LeftStow", "trident", 390, 356],
    ["female", "RightStow", "saber", 226, 192],
    ["female", "RightStow", "spear", 341, 307],
    ["female", "RightStow", "spear", 197, 163],
    ["female", "RightStow", "spear", 104, 92],
    ["male", "LeftStow", "club", 262, 228],
    ["male", "LeftStow", "saber", 226, 192],
    ["male", "LeftStow", "bow", 408, 388],
    ["male", "RightStow", "bow", 196, 176],
    ["female", "RightStow", "bow", 120, 108, 0.28],
    ["male", "RightStow", "axe", 276, 256],
    ["female", "RightStow", "axe", 276, 256],
    ["female", "LeftStow", "axe", 276, 256],
    ["female", "LeftStow", "whip", 128, 116],
    ["male", "LeftStow", "sickle", 188, 154, 0.455],
    ["female", "LeftStow", "fan", 220, 200, 0.32],
    ["female", "RightStow", "paired-daggers", 402, 382],
    ["male", "RightStow", "fan", 220, 200],
    ["male", "RightStow", "hachiwara", 462, 370],
    ["female", "LeftStow", "hachiwara", 286, 242],
    ["female", "RightStow", "hachiwara", 132, 108],
  ] as const) {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new Float32BufferAttribute(
        [-0.17, 0, -0.005, 0.26, 0, 0.005, 0.06, 0.055, 0.001, 0, 0, -0.07],
        3,
      ),
    );
    geometry.setIndex(
      Array.from({ length: mounted * 3 }, (_, i) => (i < free * 3 ? i % 3 : 3)),
    );
    const mesh = new Mesh(geometry, new MeshBasicMaterial());
    const spine = new Group();
    spine.add(mesh);
    spine.position.y = 0.5;
    spine.updateMatrixWorld(true);
    const sample = bindCombatSheath(mesh, body, weapon, 1.8, socket);
    const rest = mesh.position.clone();
    const turn = mesh.quaternion.clone();
    const frame = new Group();
    if (unpin !== undefined) {
      sample(unpin - 0.005, frame.matrixWorld, 0);
      expect(geometry.drawRange.count).toBe(Infinity);
      sample(unpin + 0.005, frame.matrixWorld, 0);
      expect(geometry.drawRange.count).toBe(free * 3);
    }
    sample(1, frame.matrixWorld, 0);
    mesh.updateMatrixWorld(true);
    expect(geometry.drawRange.count).toBe(free * 3);
    expect(
      mesh.getVertexPosition(0, new Vector3()).applyMatrix4(mesh.matrixWorld).y,
    ).toBeCloseTo(0, 6);
    sample(0, frame.matrixWorld, 0);
    expect(geometry.drawRange.count).toBe(Infinity);
    expect(mesh.position.distanceTo(rest)).toBeLessThan(1e-8);
    expect(mesh.quaternion.angleTo(turn)).toBeLessThan(1e-6);
    geometry.dispose();
    mesh.material.dispose();
  }
});

it.each([
  ["bow", "sword", 196, 240, 176, 216, "LeftStow"],
  ["axe", "spear", 276, 341, 256, 307, "RightStow"],
] as const)(
  "releases the %s and %s in order and rewinds both straps",
  (right, left, rightCount, leftCount, rightFree, leftFree, first) => {
    const rig = new Group();
    const setup = (socket: "LeftStow" | "RightStow") => {
      const primary = socket === "RightStow";
      const geometry = new BufferGeometry();
      geometry.setAttribute(
        "position",
        new Float32BufferAttribute(
          [-0.07, -0.02, -0.008, 0.22, 0.018, 0.02, 0.13, 0.024, 0.016],
          3,
        ),
      );
      geometry.setIndex(
        Array.from({ length: 3 * (primary ? rightCount : leftCount) }, (_, i) => i % 3),
      );
      const mesh = new Mesh(geometry, new MeshBasicMaterial());
      rig.add(mesh);
      const sample = bindCombatSheath(
        mesh,
        "male",
        primary ? right : left,
        1.8,
        socket,
        primary ? left : right,
      );
      return {
        mesh,
        sample,
        rest: mesh.position.clone(),
        socket,
        free: primary ? rightFree : leftFree,
      };
    };
    const main = setup("RightStow"),
      spare = setup("LeftStow");
    for (const phase of [0.42, 1, 0]) {
      for (const { mesh, sample, rest, socket, free } of [main, spare]) {
        sample(phase, rig.matrixWorld, 0);
        const released = phase === 1 || (phase === 0.42 && socket === first);
        expect(mesh.geometry.drawRange.count).toBe(released ? 3 * free : Infinity);
        if (!phase) expect(mesh.position.distanceTo(rest)).toBeLessThan(1e-8);
      }
      if (phase === 1)
        expect(
          Math.abs(main.mesh.position.x - spare.mesh.position.x) * 1.8,
        ).toBeGreaterThan(0.25);
    }
    for (const { mesh } of [main, spare]) {
      mesh.geometry.dispose();
      mesh.material.dispose();
    }
  },
);

it("keeps the tail seated when a replay seeks across the sheath release", () => {
  const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
  mesh.position.set(0, -0.019, -0.035);
  mesh.rotateY(-0.07);
  const seat = mesh.position.clone();
  const frame = new Matrix4();
  const { walking, sample } = bindFoxTail(mesh, "female");
  const rest = mesh.quaternion.clone();
  const stride = walking.slice();
  sample(0.32, frame);
  const swept = mesh.quaternion.clone();
  sample(1, frame);
  expect(mesh.quaternion.angleTo(swept)).toBeGreaterThan(0.5);
  expect(swept.angleTo(rest)).toBeGreaterThan(1);
  sample(0.32, frame);
  expect(mesh.quaternion.angleTo(swept)).toBeLessThan(1e-6);
  sample(0, frame);
  expect(mesh.quaternion.angleTo(rest)).toBeLessThan(1e-6);
  expect(mesh.position).toEqual(seat);
  expect(walking.slice()).toEqual(stride);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it("holds the brush orientation relative to the body while the hips turn", () => {
  const hips = new Bone();
  const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
  hips.add(mesh);
  mesh.position.set(0, -0.019, -0.035);
  const seat = mesh.position.clone();
  const { sample } = bindFoxTail(mesh, "male");
  const frame = new Matrix4().makeRotationY(0.35);
  const rest = mesh.quaternion.clone();
  sample(1, frame);
  const landed = mesh.quaternion.clone();
  hips.rotateX(0.7);
  hips.updateMatrixWorld();
  sample(0, frame);
  expect(mesh.quaternion.angleTo(rest)).toBeLessThan(1e-6);
  sample(1, frame);
  expect(
    hips.quaternion.clone().multiply(mesh.quaternion).angleTo(landed),
  ).toBeLessThan(1e-6);
  expect(mesh.position).toEqual(seat);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it.each([
  [332, 52, 136, 20, 4],
  [206, 52, 72, 13, 3],
  [116, 36, 33, 8, 3],
] as const)(
  "keeps the handle fixed and rewinds the lash at %i held faces",
  (faces, grip, start, segments, sides) => {
    const root = new Group();
    const weapon = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
    const shaftEnd = start + 4;
    const position = new Float32BufferAttribute(new Float32Array((start + 8) * 3), 3);
    for (let i = 0; i < 4; i++) {
      position.setXYZ(start + i, 0, 0, 0);
      position.setXYZ(shaftEnd + i, 0.07, 0, 0);
    }
    const indices = new Array<number>(faces * 3).fill(0);
    indices.fill(start, (faces - grip - 20) * 3, (faces - 20) * 3);
    indices.splice(
      (faces - 22) * 3,
      6,
      shaftEnd,
      shaftEnd + 1,
      shaftEnd + 2,
      shaftEnd,
      shaftEnd + 2,
      shaftEnd + 3,
    );
    weapon.geometry.setAttribute("position", position);
    weapon.geometry.setIndex(indices);
    root.add(weapon);
    weapon.position.y = 1.2;
    const pitches = [-0.95, 0.03, 0.14, 0.48, undefined, 1.53, 1.68, 1.77];
    const descending = pitches.map((dip) => {
      const copy = weapon.clone();
      copy.geometry = weapon.geometry.clone();
      root.add(copy);
      const { sample } = bindWhip(copy, true, dip);
      return { geometry: copy.geometry, sample, dip };
    });
    const lash = bindWhip(weapon);
    expect(lash.gripIndices).toBe(grip * 3);
    expect(weapon.geometry.index?.count).toBe((grip + segments * sides * 2) * 3);
    const at = (t: number) => {
      lash.sample(root, t);
      return new Vector3().fromBufferAttribute(position, segments * sides);
    };
    const idle = at(0);
    const cast = at(0.6);
    let height = cast.y;
    for (const { geometry, sample, dip } of descending) {
      sample(root, 0.6);
      const points = geometry.getAttribute("position");
      const tipY = points.getY(segments * sides);
      if (dip !== undefined && dip < 0) expect(tipY).toBeGreaterThan(cast.y + 0.3);
      else expect(tipY).toBeLessThan(height);
      if (dip === undefined) expect(tipY).toBeLessThan(cast.y - 0.45);
      height = Math.min(height, tipY);
      expect(points.getX(shaftEnd)).toBeCloseTo(0.07, 6);
      const ringCenter = (i: number) => {
        const center = new Vector3();
        for (let j = 0; j < sides; j++)
          center.add(new Vector3().fromBufferAttribute(points, i * sides + j));
        return center.divideScalar(sides);
      };
      for (let i = 1; i <= segments; i++)
        expect(ringCenter(i).distanceTo(ringCenter(i - 1))).toBeCloseTo(
          0.806 / segments,
          6,
        );
      for (const t of [1.15, 0]) {
        sample(root, t);
        const tip = new Vector3().fromBufferAttribute(points, segments * sides);
        expect(tip.distanceTo(at(t))).toBeLessThan(1e-6);
      }
      geometry.dispose();
    }
    expect(cast.y - idle.y).toBeGreaterThan(0.45);
    expect(cast.x).toBeGreaterThan(0.65);
    expect(position.getX(shaftEnd)).toBeCloseTo(0.07, 6);
    expect(at(0).distanceTo(idle)).toBeLessThan(1e-6);
    expect(at(0.6).distanceTo(cast)).toBeLessThan(1e-6);
    weapon.position.y = 0.011;
    at(0);
    for (let i = 0; i < (segments + 1) * sides; i++)
      expect(position.getY(i) + weapon.position.y).toBeGreaterThan(-1e-6);
    weapon.geometry.dispose();
    weapon.material.dispose();
  },
);

it("draws the equipped saber when a belt knife crosses the shoulder straps", () => {
  const items = wornFittedAttachments({
    version: 1,
    body: "male",
    layers: [
      { slot: "HAND_1", profile: "saber", color: "blue" },
      { slot: "HAND_2", profile: "sword", color: "silver", mirror: true },
      { slot: "THROWN", profile: "weapon-c8b41947d7", color: "silver" },
    ],
  });
  const blade = items.find((item) => item.profile === "saber");
  expect(blade?.socket).toBe("LeftStow");
  const grip = drawFittedBlade(items, "Slash");
  expect(grip.find((item) => item.socket === "RightHand")).toMatchObject({
    profile: "saber",
    color: blade?.color,
  });
  expect(grip.find((item) => item.profile === "sword")?.socket).toBe("RightStow");
});

it("pivots the trident through a high cast without leaving the palm", () => {
  const mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
  mesh.position.set(0.03, -0.05, -0.08);
  mesh.rotation.set(0.21, -0.74, 0.94);
  mesh.scale.setScalar(0.9);
  const palm = () => mesh.localToWorld(new Vector3(0.218, 0, 0));
  const rest = palm(),
    q = mesh.quaternion.clone();
  const cast = bindCastGrip(mesh, "male", "trident", undefined, true)!;
  cast(0.3, "spellcast");
  expect(q.angleTo(mesh.quaternion)).toBeGreaterThan(0.2);
  expect(palm().distanceTo(rest)).toBeLessThan(1e-6);
  cast(0.3, "combat");
  expect(q.equals(mesh.quaternion)).toBe(true);
  expect(palm().distanceTo(rest)).toBeLessThan(1e-6);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it.each([
  [298, 108, 124, 188],
  [214, 60, 76, 140],
  [86, 8, 24, 64],
] as const)(
  "swings the flail from its eye and restores the guard on rewind at %i faces",
  (faces, grip, head, end) => {
    const root = new Group(),
      mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial());
    root.add(mesh);
    mesh.position.y = 1;
    const points = new Float32BufferAttribute(new Float32Array(end * 3), 3);
    points.setXYZ(head, 0.08, 0, 0);
    points.setXYZ(grip, -0.06, 0, 0);
    mesh.geometry.setAttribute("position", points);
    mesh.geometry.setIndex(new Array<number>(faces * 3).fill(0));
    const { sample } = bindFlail(mesh);
    const at = (t: number) => {
      sample(root, t);
      expect(points.getX(grip)).toBeCloseTo(-0.06);
      expect(points.getY(grip)).toBe(0);
      return new Vector3().fromBufferAttribute(points, head);
    };
    const low = at(0),
      high = at(0.55);
    expect(low.y).toBeLessThan(-0.06);
    expect(high.y).toBeCloseTo(0, 6);
    expect(high.x).toBeCloseTo(0.08);
    expect(at(0).distanceTo(low)).toBeLessThan(1e-6);
    mesh.position.y = 0.02;
    expect(at(0).distanceTo(high)).toBeLessThan(1e-6);
    mesh.geometry.dispose();
    mesh.material.dispose();
  },
);
