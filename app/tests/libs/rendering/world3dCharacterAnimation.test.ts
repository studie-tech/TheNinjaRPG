import { expect, it } from "bun:test";
import {
  AnimationClip,
  AnimationMixer,
  Bone,
  Group,
  InterpolateDiscrete,
  InterpolateLinear,
  LoopOnce,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
} from "three";
import references from "@/drizzle/data/characterModels/animations.json";
import {
  composeCharacterGripMotion,
  composeCharacterOutfitMotion,
} from "@/libs/rendering/world3d/characterAnimation";
import { shieldTilt } from "@/libs/rendering/world3d/characterShield";
import type { CharacterModelGrip } from "@/validators/characterModel";
import { characterModelProfileValidator } from "@/validators/characterModel";

it.each(["idle", "crossbow"] as const)(
  "closes only the occupied fitted left hand during %s",
  (name) => {
    const tracks = ["hand1", "digit10", "tip13", "thumb1", "digit-10"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const empty = { motions: references.female, cloth: [] };
    const held = { ...empty, fittedLeftGrip: true };
    const fitted = composeCharacterOutfitMotion(clip, held);
    expect(composeCharacterOutfitMotion(clip, held)).toBe(fitted);
    expect(composeCharacterOutfitMotion(clip, empty)).toBe(clip);
    expect(fitted.tracks.find((track) => track.name === tracks[0]?.name)).toBe(
      tracks[0],
    );
    expect(fitted.tracks.find((track) => track.name === tracks[4]?.name)).toBe(
      tracks[4],
    );
    for (const bone of ["digit10", "tip13", "thumb1"]) {
      const track = fitted.tracks.find((track) => track.name === `${bone}.quaternion`);
      expect(track?.values.slice(0, 4)).toEqual(track?.values.slice(4));
      expect(track?.values[2]).toBeLessThan(bone === "thumb1" ? -0.05 : -0.55);
    }
    expect(fitted.tracks).toHaveLength(11);
    for (const action of ["combat", "shoot", "die"]) {
      const authored = new AnimationClip(action, 1, tracks);
      expect(composeCharacterOutfitMotion(authored, held)).toBe(authored);
    }
  },
);

it("wraps only the occupied main hand and preserves release and wrist motion", () => {
  const tracks = ["hand-1", "digit-10", "tip-13", "thumb-1", "digit10"].map(
    (bone) =>
      new QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        [0, 1],
        [0, 0, 0, 1, 0, 0, 0, 1],
      ),
  );
  const empty = { motions: references.male, cloth: [] };
  const held = { ...empty, fittedRightGrip: true };
  for (const name of ["idle", "walk", "combat", "block", "hurt", "slash", "thrust"]) {
    const clip = new AnimationClip(name, 1, tracks);
    const fitted = composeCharacterOutfitMotion(clip, held);
    expect(composeCharacterOutfitMotion(clip, held)).toBe(fitted);
    expect(composeCharacterOutfitMotion(clip, empty)).toBe(clip);
    const joint = (bone: string) =>
      fitted.tracks.find((track) => track.name === `${bone}.quaternion`);
    expect(joint("hand-1")).toBe(tracks[0]);
    expect(joint("digit10")).toBe(tracks[4]);
    expect(joint("digit-10")?.values[2]).toBeGreaterThan(0);
    expect(joint("tip-13")?.values[2]).toBeGreaterThan(0.7);
    expect(joint("thumb-1")?.values[2]).toBeGreaterThan(0);
    expect(fitted.tracks).toHaveLength(11);
    if (name === "idle") {
      const both = composeCharacterOutfitMotion(clip, {
        ...held,
        fittedLeftGrip: true,
      });
      expect(both.tracks).toHaveLength(19);
      expect(
        both.tracks.find((t) => t.name === "digit10.quaternion")?.values[2],
      ).toBeLessThan(0);
      expect(composeCharacterOutfitMotion(clip, held)).toBe(fitted);
    }
  }
  for (const name of ["punch", "shoot", "crossbow", "spellcast", "throw", "die"]) {
    const clip = new AnimationClip(name, 1, tracks);
    expect(composeCharacterOutfitMotion(clip, held)).toBe(clip);
    if (name === "crossbow" || name === "throw") {
      const sickle = composeCharacterOutfitMotion(clip, {
        ...held,
        rightCarry: "sickle",
      });
      expect(
        sickle.tracks.find((track) => track.name === "tip-13.quaternion")?.values[2],
      ).toBeGreaterThan(0.7);
      expect(sickle.tracks.find((track) => track.name === "hand-1.quaternion")).toBe(
        tracks[0],
      );
      expect(sickle.tracks.find((track) => track.name === "digit10.quaternion")).toBe(
        tracks[4],
      );
      expect(composeCharacterOutfitMotion(clip, held)).toBe(clip);
    }
  }
});

it("clears raised jewelry before kneeling and restores palm clearance before landing", () => {
  const values = Array.from({ length: 6 }, () => [0, 0, 0, 1]).flat();
  const elbow = new QuaternionKeyframeTrack(
    "elbow1.quaternion",
    [0, 0.2, 1.4, 1.65, 1.9, 2],
    values,
  );
  const fall = new AnimationClip("die", 2, [elbow]);
  const source = { motions: references.male, cloth: [], raisedJewelry: true };
  const fitted = composeCharacterOutfitMotion(fall, source);
  const corrected = fitted.tracks[0]?.values;
  expect(corrected?.slice(0, 4)).toEqual(elbow.values.slice(0, 4));
  expect(corrected?.[5]).toBeGreaterThan(0);
  expect(corrected?.[9]).toBe(corrected?.[5]);
  expect(corrected?.slice(12)).toEqual(elbow.values.slice(12));
  expect(composeCharacterOutfitMotion(fall, source)).toBe(fitted);
  const jacket = { ...source, gloveClearance: "male" as const, jacketGloves: true };
  const cuff = composeCharacterOutfitMotion(fall, jacket);
  expect(cuff.tracks[0]?.values.slice(16)).toEqual(
    composeCharacterOutfitMotion(fall, {
      ...jacket,
      raisedJewelry: false,
    }).tracks[0]?.values.slice(16),
  );
  expect(cuff.tracks[0]?.values.slice(16)).not.toEqual(elbow.values.slice(16));
  expect(Array.from(elbow.values)).toEqual(values);
  const idle = new AnimationClip("idle", 2, [elbow]);
  expect(composeCharacterOutfitMotion(idle, source)).toBe(idle);
  expect(composeCharacterOutfitMotion(fall, { ...source, raisedJewelry: false })).toBe(
    fall,
  );
});

it("clears gloves during the fall without changing the source clip or its endpoints", () => {
  const values = Array.from({ length: 5 }, () => [0, 0, 0, 1]).flat();
  const elbow = new QuaternionKeyframeTrack(
    "elbow1.quaternion",
    [0, 0.25, 0.45, 0.6, 1],
    values,
  );
  const clip = new AnimationClip("die", 1, [elbow]);
  const source = {
    motions: references.female,
    cloth: [],
    gloveClearance: "female" as const,
  };
  const fitted = composeCharacterOutfitMotion(clip, source);
  expect(fitted).toBe(composeCharacterOutfitMotion(clip, source));
  expect(clip.tracks[0]).toBe(elbow);
  expect([...elbow.values]).toEqual(values);
  const track = fitted.tracks[0];
  expect(track?.times).toEqual(elbow.times);
  expect(track?.values.slice(0, 4)).toEqual(elbow.values.slice(0, 4));
  expect(track?.values.slice(-4)).toEqual(elbow.values.slice(-4));
  expect(track?.values[9]).toBeGreaterThan(0);
  expect(
    composeCharacterOutfitMotion(clip, { ...source, gloveClearance: undefined }),
  ).toBe(clip);
  const idle = new AnimationClip("idle", 1, [elbow]);
  const loop = composeCharacterOutfitMotion(idle, source);
  expect(loop).not.toBe(idle);
  expect(loop.tracks[0]?.values.slice(0, 4)).toEqual(loop.tracks[0]?.values.slice(-4));
  expect(
    composeCharacterOutfitMotion(idle, { ...source, gloveClearance: "male" }),
  ).toBe(idle);
  const walk = new AnimationClip("walk", 1, [elbow]);
  expect(composeCharacterOutfitMotion(walk, source)).toBe(walk);
});

it("clears the brim while retaining punch reach and shared source tracks", () => {
  const identity = [0, 0, 0, 1];
  const tracks = ["elbow1", "elbow-1", "head"].map(
    (bone) =>
      new QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        [0, 0.8, 2],
        [...identity, ...identity, ...identity],
      ),
  );
  const source = {
    motions: references.male,
    cloth: [],
    armClearance: "punch" as const,
  };
  const punch = new AnimationClip("punch", 2, tracks);
  const fitted = composeCharacterOutfitMotion(punch, source);
  expect(fitted.tracks[0]?.values[6]).toBeLessThan(0);
  expect(fitted.tracks[1]?.values[2]).toBeGreaterThan(0);
  expect(fitted.tracks[1]?.values.slice(4, 8)).toEqual(tracks[1]?.values.slice(4, 8));
  expect(fitted.tracks[1]?.values.slice(-4)).toEqual(
    fitted.tracks[1]?.values.slice(0, 4),
  );
  expect(fitted.tracks[2]).toBe(tracks[2]);
  expect(tracks[0]?.values[6]).toBe(0);
  expect(composeCharacterOutfitMotion(punch, source)).toBe(fitted);
  expect(
    composeCharacterOutfitMotion(punch, { ...source, armClearance: undefined }),
  ).toBe(punch);
  const block = new AnimationClip("block", 2, tracks);
  expect(composeCharacterOutfitMotion(block, source)).toBe(block);
});

it("shares raised weapon clearance between plate and wide hats", () => {
  const identity = [0, 0, 0, 1];
  const tracks = ["elbow1", "elbow-1", "head"].map(
    (bone) =>
      new QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        [0, 0.22, 0.8, 1],
        [...identity, ...identity, ...identity, ...identity],
      ),
  );
  const source = {
    motions: references.male,
    cloth: [],
    armClearance: "weapon" as const,
  };
  for (const name of ["block", "thrust", "shoot", "throw", "crossbow"]) {
    const clip = new AnimationClip(name, 1, tracks);
    const fitted = composeCharacterOutfitMotion(clip, source);
    expect(
      composeCharacterOutfitMotion(clip, { ...source, armClearance: "punch" }),
    ).toBe(clip);
    expect(
      composeCharacterOutfitMotion(clip, { ...source, armClearance: undefined }),
    ).toBe(clip);
    expect(composeCharacterOutfitMotion(clip, source)).toBe(fitted);
    expect(fitted.tracks[2]).toBe(tracks[2]);
    for (const i of [0, 1]) {
      const moves =
        name === "throw" ||
        name === "crossbow" ||
        (i === 0 ? name === "thrust" : name !== "thrust");
      const values = fitted.tracks[i]?.values;
      expect(values?.[7] === 1).toBe(!moves);
      if (!moves) expect(fitted.tracks[i]).toBe(tracks[i]);
      expect(tracks[i]?.values[7]).toBe(1);
    }
  }
});

it("separates paired weapons without changing the striking elbow or shared clips", () => {
  const times = [0, 0.25, 0.6, 1];
  for (const name of ["slash", "crossbow"]) {
    const tracks = ["elbow1", "elbow-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          times,
          times.flatMap(() => [0, 0, 0, 1]),
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const fit = (armClearance: "weapon" | "paired") =>
      composeCharacterOutfitMotion(clip, {
        motions: references.male,
        cloth: [],
        armClearance,
      });
    const single = fit("weapon");
    const pair = fit("paired");
    expect(fit("weapon")).toBe(single);
    expect(fit("paired")).toBe(pair);
    expect(pair.tracks[1]?.values).toEqual(single.tracks[1]?.values);
    const left = pair.tracks[0]?.values;
    expect(left?.[4]).toBeGreaterThan(0.2);
    expect(tracks[0]?.values[4]).toBe(0);
    if (name === "slash") {
      expect(single).toBe(clip);
      expect(left?.[0]).toBe(0);
      expect(left?.[8]).toBe(0);
    }
  }
});

it.each(["punch", "throw", "shoot"])(
  "clears the off-hand fan independently of the drawing arm during %s",
  (name) => {
    const tracks = ["elbow1", "elbow-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const fit = (leftCarry?: "fan") =>
      composeCharacterOutfitMotion(clip, {
        motions: references.male,
        cloth: [],
        armClearance: "paired",
        raisedGrip: "staff",
        leftCarry,
      });
    const ordinary = fit();
    const fan = fit("fan");
    expect(fit()).toBe(ordinary);
    expect(fit("fan")).toBe(fan);
    expect(fan.tracks[1]?.values).toEqual(ordinary.tracks[1]?.values);
    if (name === "shoot") expect(fan).toBe(ordinary);
    else expect(fan.tracks[0]?.values).not.toEqual(ordinary.tracks[0]?.values);
  },
);

it.each(["punch", "thrust", "hurt"])(
  "keeps the paired lantern outside the blade during %s",
  (name) => {
    const tracks = ["arm1", "arm-1", "hand1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const base = {
      motions: references.male,
      cloth: [],
      armClearance: "paired" as const,
    };
    const ordinary = composeCharacterOutfitMotion(clip, base);
    const lamp = composeCharacterOutfitMotion(clip, { ...base, raisedGrip: "lantern" });
    expect(lamp.tracks[0]?.values[1]).toBeGreaterThan(0);
    expect(lamp.tracks[1]).toBe(ordinary.tracks[1]);
    expect(lamp.tracks[2]).toBe(ordinary.tracks[2]);
    expect(composeCharacterOutfitMotion(clip, base)).toBe(ordinary);
  },
);

it("keeps the lamp guard and raised grips separate when sharing a motion", () => {
  for (const name of ["block", "shoot", "throw"]) {
    const tracks = ["elbow1", "elbow-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const fit = (raisedGrip?: "staff" | "wide" | "lantern") =>
      composeCharacterOutfitMotion(clip, {
        motions: references.male,
        cloth: [],
        armClearance: "paired",
        raisedGrip,
      });
    const ordinary = fit();
    const staff = fit("staff");
    const fan = fit("wide");
    const lamp = fit("lantern");
    expect(fit()).toBe(ordinary);
    expect(fit("staff")).toBe(staff);
    expect(fit("wide")).toBe(fan);
    expect(fit("lantern")).toBe(lamp);
    if (name === "block") {
      expect(lamp.tracks[0]?.values).not.toEqual(ordinary.tracks[0]?.values);
      expect(lamp.tracks[1]?.values).toEqual(ordinary.tracks[1]?.values);
      expect(staff).toBe(ordinary);
      expect(fan).toBe(ordinary);
    } else {
      expect(lamp).toBe(ordinary);
      expect(staff.tracks[1]?.values).not.toEqual(ordinary.tracks[1]?.values);
      if (name === "shoot")
        expect(fan.tracks[1]?.values).not.toEqual(staff.tracks[1]?.values);
      else expect(fan).toBe(ordinary);
    }
  }
});

it("guides the supporting cleaver and the striking spear independently", () => {
  for (const name of ["slash", "thrust"]) {
    const tracks = ["arm1", "arm-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const sources = { motions: references.male, cloth: [] };
    const spear = composeCharacterOutfitMotion(clip, {
      ...sources,
      rightCarry: "spear",
    });
    const cleaver = composeCharacterOutfitMotion(clip, {
      ...sources,
      leftCarry: "cleaver",
    });
    expect(spear.tracks[0]).toBe(tracks[0]);
    expect(cleaver.tracks[1]).toBe(tracks[1]);
    if (name === "slash") expect(spear.tracks[1]?.values[2]).toBeLessThan(0);
    if (name === "thrust") expect(cleaver.tracks[0]?.values[2]).toBeGreaterThan(0);
  }
});

it("keeps the bow and blade independently clear without changing the draw", () => {
  for (const name of ["idle", "walk", "hurt", "shoot"]) {
    const tracks = ["arm1", "arm-1", "elbow1", "elbow-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const sources = { motions: references.male, cloth: [] };
    const mixed = {
      ...sources,
      leftCarry: "bow" as const,
      rightCarry: "blade" as const,
    };
    const spear = composeCharacterOutfitMotion(clip, {
      ...sources,
      rightCarry: "spear",
    });
    if (name === "walk" || name === "hurt") {
      expect(spear.tracks[1]?.values[2]).toBeLessThan(0);
      expect(spear.tracks[0]).toBe(tracks[0]);
    } else expect(spear.tracks).toEqual(clip.tracks);
    const adjusted = composeCharacterOutfitMotion(clip, mixed);
    const swapped = composeCharacterOutfitMotion(clip, {
      ...sources,
      leftCarry: "blade",
      rightCarry: "bow",
    });
    expect(composeCharacterOutfitMotion(clip, mixed)).toBe(adjusted);
    expect(composeCharacterOutfitMotion(clip, sources)).toBe(clip);
    if (name === "shoot") {
      expect(adjusted).toBe(clip);
      expect(swapped).toBe(clip);
      continue;
    }
    if (name === "idle") {
      expect(adjusted.tracks[0]).toBe(tracks[0]);
      expect(swapped.tracks[1]).toBe(tracks[1]);
    } else {
      expect(adjusted.tracks[0]?.values[2]).toBeGreaterThan(0);
      expect(swapped.tracks[1]?.values[2]).toBeLessThan(0);
    }
    expect(adjusted.tracks[3]).toBe(tracks[3]);
    expect(swapped.tracks[2]).toBe(tracks[2]);
    expect(swapped.tracks[3]).not.toBe(tracks[3]);
    expect(adjusted.tracks[1]?.values[2]).toBeLessThan(0);
    expect(swapped.tracks[0]?.values[2]).toBeGreaterThan(0);
    if (name === "hurt") expect(adjusted.tracks[2]).toBe(tracks[2]);
    else expect(adjusted.tracks[2]).not.toBe(tracks[2]);
  }
});

it.each([
  ["block", "hand1"],
  ["spellcast", "elbow-1"],
  ["thrust", "elbow-1"],
  ["punch", "hand-1"],
  ["throw", "hand-1"],
  ["slash", "hand-1"],
])("clears the carried bow during %s independently of the blade", (name, joint) => {
  const tracks = ["arm1", "arm-1", "elbow1", "elbow-1", "hand1", "hand-1"].map(
    (bone) =>
      new QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        [0, 0.2, 0.7, 1],
        Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat(),
      ),
  );
  const clip = new AnimationClip(name, 1, tracks);
  const sources = { motions: references.male, cloth: [] };
  for (const left of [true, false]) {
    const fit = () =>
      composeCharacterOutfitMotion(clip, {
        ...sources,
        leftCarry: left ? "bow" : "blade",
        rightCarry: left ? "blade" : "bow",
      });
    const adjusted = fit();
    expect(fit()).toBe(adjusted);
    for (const [index, track] of tracks.entries()) {
      const changed =
        left === (joint === "hand1") && track.name === `${joint}.quaternion`;
      const castingArm =
        name === "spellcast" &&
        track.name === (left ? "arm-1.quaternion" : "arm1.quaternion");
      const guardingBlade =
        name === "block" && !left && track.name === "arm1.quaternion";
      const bowArm = track.name === (left ? "arm1.quaternion" : "arm-1.quaternion");
      if (bowArm && name === "thrust" && !left) {
        expect(adjusted.tracks[index]?.values.slice(0, 8)).toEqual(
          track.values.slice(0, 8),
        );
        expect(adjusted.tracks[index]?.values[10]).toBeLessThan(0);
      } else if (bowArm && (name === "slash" || (left && name === "punch"))) {
        const values = adjusted.tracks[index]?.values;
        expect(values?.slice(0, 4)).not.toEqual(track.values.slice(0, 4));
        if (!left) expect(values?.slice(8)).toEqual(track.values.slice(8));
      } else if (name === "slash" && !left && track.name === "arm1.quaternion") {
        const values = adjusted.tracks[index]?.values;
        expect(values?.slice(0, 8)).toEqual(track.values.slice(0, 8));
        expect(values?.[10]).toBeGreaterThan(0);
        expect(values?.slice(12)).toEqual(track.values.slice(12));
      } else if (changed || castingArm || guardingBlade) {
        const values = adjusted.tracks[index]?.values;
        expect(values?.slice(4, 8)).not.toEqual(track.values.slice(4, 8));
        if (name === "slash") expect(values?.slice(8)).toEqual(track.values.slice(8));
      } else expect(adjusted.tracks[index]).toBe(track);
    }
  }
  expect(composeCharacterOutfitMotion(clip, sources)).toBe(clip);
});

it.each([
  ["shoot", "hand-1", { rightCarry: "spear" }],
  ["shoot", "hand-1", { rightCarry: "longStaff" }],
  ["shoot", "hand-1", { rightCarry: "polearm" }],
  ["slash", "hand-1", { rightCarry: "staff" }],
  ["block", "hand1", { leftCarry: "spear" }],
  ["block", "hand1", { leftCarry: "polearm" }],
  ["punch", "hand-1", { rightCarry: "shield", shieldArm: -1 }],
  ["crossbow", "hand-1", { rightCarry: "shield", shieldArm: -1 }],
  ["thrust", "hand1", { leftCarry: "cloakedShield", shieldArm: 1 }],
  ["spellcast", "hand1", { leftCarry: "cloakedShield", shieldArm: 1 }],
] as const)("turns only the carrying wrist during %s on %s", (name, joint, carry) => {
  const tracks = ["hand1", "hand-1", "arm1", "arm-1"].map(
    (bone) =>
      new QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        [0, 0.2, 0.8, 1],
        [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
      ),
  );
  const clip = new AnimationClip(name, 1, tracks);
  const base = { motions: references.male, cloth: [] };
  const fit = () => composeCharacterOutfitMotion(clip, { ...base, ...carry });
  const adjusted = fit();
  expect(fit()).toBe(adjusted);
  for (const [index, track] of tracks.entries()) {
    if (track.name !== `${joint}.quaternion`) {
      expect(adjusted.tracks[index]).toBe(track);
      continue;
    }
    const values = adjusted.tracks[index]?.values;
    expect(values).not.toEqual(track.values);
    if (name === "shoot") expect(values?.slice(0, 8)).toEqual(track.values.slice(0, 8));
    if (name === "slash") expect(values?.slice(8)).toEqual(track.values.slice(8));
  }
  expect(composeCharacterOutfitMotion(clip, base)).toBe(clip);
});

it("keeps a carried fan clear on its own side through swing recovery", () => {
  for (const name of ["idle", "walk", "hurt", "slash", "die"]) {
    const tracks = ["arm1", "arm-1", "elbow1", "elbow-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 0.5, 1],
          [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const sources = { motions: references.male, cloth: [] };
    const left = composeCharacterOutfitMotion(clip, { ...sources, leftCarry: "fan" });
    const right = composeCharacterOutfitMotion(clip, { ...sources, rightCarry: "fan" });
    if (name === "slash" || name === "die") {
      if (name === "die") {
        expect(left.tracks[2]?.values[1]).toBeGreaterThan(0);
        expect(left.tracks[2]?.values.slice(8)).toEqual(tracks[2]?.values.slice(8));
        expect(right.tracks[1]?.values[2]).toBeLessThan(0);
        expect(right.tracks[0]).toBe(tracks[0]);
        expect(
          composeCharacterOutfitMotion(clip, {
            ...sources,
            armClearance: "paired",
            rightCarry: "fan",
          }),
        ).toBe(
          composeCharacterOutfitMotion(clip, { ...sources, armClearance: "paired" }),
        );
      } else {
        expect(left).toBe(clip);
        expect(right.tracks[1]?.values.slice(0, 8)).toEqual(
          tracks[1]?.values.slice(0, 8),
        );
        expect(right.tracks[1]?.values[10]).toBeLessThan(0);
        expect(right.tracks[0]).toBe(tracks[0]);
      }
      continue;
    }
    expect(left.tracks[0]?.values[2]).toBeGreaterThan(0);
    expect(right.tracks[1]?.values[2]).toBeLessThan(0);
    expect(left.tracks[1]).toBe(tracks[1]);
    expect(right.tracks[0]).toBe(tracks[0]);
    expect(right.tracks.slice(2)).toEqual(tracks.slice(2));
    expect(composeCharacterOutfitMotion(clip, { ...sources, rightCarry: "fan" })).toBe(
      right,
    );
    expect(tracks[0]?.values[2]).toBe(0);
    expect(tracks[1]?.values[2]).toBe(0);
  }
});

it("clears a cloaked shield on release without redirecting the sword", () => {
  for (const name of ["idle", "walk", "hurt", "block", "slash", "die"]) {
    const tracks = ["arm1", "arm-1", "elbow1", "elbow-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const sources = { motions: references.male, cloth: [] };
    const paired = composeCharacterOutfitMotion(clip, {
      ...sources,
      leftCarry: "cloakedShield",
      rightCarry: "cloakedBlade",
    });
    const reverse = composeCharacterOutfitMotion(clip, {
      ...sources,
      leftCarry: "cloakedBlade",
      rightCarry: "shield",
    });
    if (name === "die") {
      const plain = composeCharacterOutfitMotion(clip, {
        ...sources,
        leftCarry: "shield",
      });
      expect(paired.tracks[0]?.values.slice(0, 4)).not.toEqual(
        plain.tracks[0]?.values.slice(0, 4),
      );
      expect(paired.tracks[0]?.values.slice(4)).toEqual(
        plain.tracks[0]?.values.slice(4),
      );
      expect(paired.tracks.slice(1)).toEqual(plain.tracks.slice(1));
      expect(reverse).toBe(clip);
      continue;
    }
    if (name === "block" || name === "slash") {
      expect(paired).toBe(
        composeCharacterOutfitMotion(clip, { ...sources, leftCarry: "shield" }),
      );
      expect(reverse).toBe(clip);
      continue;
    }
    expect(paired.tracks[0]?.values[2]).toBeGreaterThan(0);
    expect(paired.tracks[1]?.values[2]).toBeLessThan(0);
    expect(reverse.tracks[0]?.values[2]).toBeGreaterThan(0);
    if (name === "hurt") {
      expect(reverse.tracks[1]).toBe(tracks[1]);
      expect(reverse.tracks[3]?.values[0]).toBeGreaterThan(0);
    } else {
      expect(reverse.tracks[1]?.values[2]).toBeLessThan(0);
      expect(reverse.tracks[3]).toBe(tracks[3]);
    }
    expect(tracks[1]?.values[2]).toBe(0);
  }
});

it.each([
  ["spellcast", "cloakedDagger", "cloakedDagger", ["arm1", "arm-1"]],
  ["spellcast", undefined, "staff", ["arm-1"]],
  ["punch", undefined, "staff", ["hand-1"]],
  ["idle", undefined, "shuriken", ["arm-1"]],
  ["walk", undefined, "shuriken", ["arm-1"]],
  ["hurt", undefined, "shuriken", []],
  ["block", undefined, "fan", ["arm-1"]],
  ["block", undefined, "heavy", ["arm-1"]],
  ["block", "paired", "paired", ["arm1"]],
  ["die", "paired", "paired", ["arm1"]],
  ["die", "cloakedBlade", "cloakedBlade", ["arm1"]],
  ["die", "axe", "axe", ["arm1", "hand1"]],
  ["block", "blade", "fan", ["arm1"]],
  ["block", "club", undefined, ["arm1"]],
  ["block", "whip", undefined, []],
  ["thrust", "whip", undefined, ["hand1"]],
  ["punch", undefined, "whip", ["hand-1"]],
  ["shoot", undefined, "whip", ["hand-1"]],
  ["walk", "dagger", undefined, ["arm1"]],
  ["walk", "blade", undefined, ["arm1"]],
  ["die", "blade", undefined, ["arm1"]],
  ["die", "katana", undefined, ["arm1"]],
  ["block", "katana", undefined, ["arm1"]],
  ["spellcast", "katana", undefined, ["arm1"]],
  ["die", "club", undefined, ["arm1"]],
  ["die", "whip", undefined, ["arm1"]],
  ["thrust", undefined, "polearm", ["arm-1"]],
  ["block", undefined, "staff", ["elbow-1"]],
  ["die", undefined, "staff", ["elbow-1"]],
  ["block", "crucible", "staff", ["arm1"]],
  ["punch", "crucible", "staff", ["hand-1"]],
  ["block", "cleaver", "axe", ["hand1", "hand-1"]],
  ["block", "axe", "axe", ["hand1", "hand-1"]],
  ["block", "axe", "short", ["hand1"]],
  ["combat", "cloakedDagger", "cloakedDagger", ["arm1"]],
  ["slash", "cloakedDagger", "cloakedDagger", ["arm1"]],
  ["block", "cloakedDagger", "cloakedDagger", ["arm1"]],
  ["die", "cloakedDagger", "cloakedDagger", ["arm1"]],
  ["die", "dagger", "dagger", ["hand1"]],
  ["die", undefined, "bow", ["hand-1"]],
  ["hurt", "blade", undefined, ["arm1", "hand1"]],
  ["die", "dagger", undefined, []],
  ["die", "cleaver", "axe", ["arm1", "hand1"]],
  ["die", undefined, "broadsword", ["hand-1"]],
  ["punch", undefined, "sickle", ["elbow-1"]],
  ["walk", undefined, "sickle", ["arm-1", "hand-1"]],
  ["slash", "cloakedDagger", "blade", []],
  ["die", "case", "short", ["arm1", "hand1"]],
  ["block", "case", "short", ["elbow-1", "hand-1"]],
  ["spellcast", "case", "short", ["hand-1"]],
  ["shoot", "case", "short", ["arm-1", "hand-1"]],
  ["shoot", undefined, "blade", ["arm-1"]],
  ["block", undefined, "blade", ["arm-1"]],
  ["block", "fan", "blade", []],
  ["block", "axe", "blade", ["arm-1", "hand1"]],
  ["spellcast", "blade", "blade", ["arm1", "arm-1"]],
  ["spellcast", undefined, "longStaff", ["arm-1"]],
  ["walk", undefined, "longStaff", ["arm-1", "elbow-1"]],
  ["hurt", undefined, "spear", ["arm-1"]],
  ["shoot", undefined, "staff", ["elbow-1", "hand-1"]],
  ["walk", undefined, "dagger", ["arm-1", "hand-1"]],
  ["die", "lantern", undefined, ["arm1"]],
  ["combat", "lantern", undefined, ["arm1"]],
  ["slash", "lantern", undefined, ["arm1"]],
  ["thrust", "axe", "axe", ["hand1"]],
  ["spellcast", "axe", "short", ["hand1"]],
  ["spellcast", undefined, "shield", ["arm-1", "hand-1"]],
  ["die", undefined, "shield", ["hand-1"]],
  ["die", "axe", undefined, ["hand1"]],
  ["die", "spear", undefined, ["arm1", "elbow1", "hand1"]],
  ["die", "polearm", undefined, ["arm1", "elbow1", "hand1"]],
  ["die", "sickle", undefined, ["elbow1", "hand1"]],
  ["die", "fan", undefined, ["elbow1", "hand1"]],
  ["die", "saber", undefined, ["elbow1", "hand1"]],
  ["die", "flail", undefined, ["elbow1", "hand1"]],
  ["block", "sickle", "short", ["hand1"]],
  ["block", "flail", undefined, ["hand1"]],
  ["block", "saber", undefined, []],
  ["thrust", "sickle", "short", ["hand1"]],
] as const)(
  "fits %s with %s and %s without changing the other joints",
  (name, leftCarry, rightCarry, joints) => {
    const bones = ["arm1", "arm-1", "elbow1", "elbow-1", "hand1", "hand-1", "digit10"];
    const tracks = bones.map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 0.5, 0.8, 1],
          [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const base = { motions: references.male, cloth: [] };
    const outfit = { ...base, leftCarry, rightCarry };
    const fitted = composeCharacterOutfitMotion(clip, outfit);
    for (const [i, bone] of bones.entries()) {
      const values = fitted.tracks[i]?.values;
      if (!joints.some((joint) => joint === bone)) {
        expect(fitted.tracks[i]).toBe(tracks[i]);
        continue;
      }
      const recovery = name === "shoot" && (rightCarry === "staff" || bone === "arm-1");
      const offset = recovery ? 8 : 4;
      expect(values?.slice(offset, offset + 4)).not.toEqual(
        tracks[i]?.values.slice(offset, offset + 4),
      );
      if (recovery) expect(values?.slice(0, 8)).toEqual(tracks[i]?.values.slice(0, 8));
      if (name === "die") expect(values?.slice(8)).toEqual(tracks[i]?.values.slice(8));
      if (name === "shoot" && bone !== "arm-1") {
        expect(values?.slice(0, 4)).toEqual(tracks[i]?.values.slice(0, 4));
        expect(values?.slice(12)).toEqual(tracks[i]?.values.slice(12));
      }
    }
    expect(composeCharacterOutfitMotion(clip, outfit)).toBe(fitted);
    expect(composeCharacterOutfitMotion(clip, base)).toBe(clip);
  },
);

it.each([
  ["shoot", undefined, "shuriken", ["hand-1"]],
  ["crossbow", undefined, "shuriken", ["hand-1"]],
  ["die", "dagger", "shuriken", ["elbow1", "elbow-1", "hand-1"]],
  ["die", "whip", "bow", ["elbow1"]],
  ["block", "bow", undefined, ["elbow1"]],
  ["punch", "spear", "bow", ["arm1"]],
  ["spellcast", "axe", "sickle", ["hand1"]],
  ["thrust", "spear", "bow", ["elbow1"]],
  ["hurt", "spear", "axe", ["elbow1"]],
  ["hurt", "fan", "bow", ["elbow1"]],
  ["slash", "blade", undefined, ["elbow1"]],
  ["slash", "cloakedBlade", "fan", ["elbow1"]],
  ["thrust", "spear", "axe", []],
  ["die", "katana", undefined, ["elbow1"]],
  ["die", "blade", undefined, ["hand1"]],
  ["block", "blade", "axe", ["hand-1"]],
  ["hurt", "axe", "sickle", ["hand1"]],
  ["throw", undefined, "shuriken", []],
] as const)(
  "fits plate during %s with %s and %s",
  (name, leftCarry, rightCarry, joints) => {
    const tracks = ["arm1", "elbow1", "elbow-1", "hand1", "hand-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 0.25, 0.6, 1],
          Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat(),
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const base = { motions: references.male, cloth: [], leftCarry, rightCarry };
    const plain = composeCharacterOutfitMotion(clip, base);
    const outfit = { ...base, plateArmor: true };
    const plated = composeCharacterOutfitMotion(clip, outfit);
    expect(composeCharacterOutfitMotion(clip, outfit)).toBe(plated);
    for (const [i, track] of tracks.entries()) {
      if (joints.some((joint) => track.name === `${joint}.quaternion`)) {
        if (name === "slash") {
          const values = plated.tracks[i]?.values;
          expect(values?.slice(0, 8)).toEqual(plain.tracks[i]?.values.slice(0, 8));
          expect(values?.slice(8, 12)).not.toEqual(
            plain.tracks[i]?.values.slice(8, 12),
          );
          expect(values?.slice(12)).toEqual(plain.tracks[i]?.values.slice(12));
          continue;
        }
        expect(plated.tracks[i]?.values.slice(4, 8)).not.toEqual(
          plain.tracks[i]?.values.slice(4, 8),
        );
        if (name === "die")
          expect(plated.tracks[i]?.values.slice(8)).toEqual(
            plain.tracks[i]?.values.slice(8),
          );
      } else if (plain.tracks[i] === track) {
        expect(plated.tracks[i]).toBe(track);
      } else {
        // Bow adjustments run on both clips and clone the grip track for each.
        expect(plated.tracks[i]).toEqual(plain.tracks[i]);
      }
    }
  },
);

it.each([
  ["cloakedBlade", "cloakedBlade"],
  ["blade", "bow"],
] as const)(
  "clears the trailing %s during recovery with %s",
  (leftCarry, rightCarry) => {
    const tracks = ["arm1", "arm-1", "hand1", "hand-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 0.5, 0.7, 1],
          Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat(),
        ),
    );
    const clip = new AnimationClip("slash", 1, tracks);
    const fitted = composeCharacterOutfitMotion(clip, {
      motions: references.male,
      cloth: [],
      leftCarry,
      rightCarry,
    });
    const values = fitted.tracks[0]?.values;
    expect(values?.slice(0, 8)).toEqual(tracks[0]?.values.slice(0, 8));
    expect(values?.[10]).toBeGreaterThan(0);
    expect(values?.slice(12)).toEqual(tracks[0]?.values.slice(12));
    const ordinary = composeCharacterOutfitMotion(clip, {
      motions: references.male,
      cloth: [],
      rightCarry,
    });
    expect(fitted.tracks.slice(1)).toEqual(ordinary.tracks.slice(1));
  },
);

it.each(["longStaff", "polearm"] as const)(
  "lifts the %s clear of the robe only during the backswing",
  (rightCarry) => {
    const tracks = ["arm-1", "hand-1", "elbow-1", "arm1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 0.2, 0.5, 1],
          Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat(),
        ),
    );
    const clip = new AnimationClip("slash", 1, tracks);
    const fitted = composeCharacterOutfitMotion(clip, {
      motions: references.male,
      cloth: [],
      rightCarry,
    });
    for (const [i, track] of tracks.entries()) {
      if (i >= 2) {
        expect(fitted.tracks[i]).toBe(track);
        continue;
      }
      const values = fitted.tracks[i]?.values;
      expect(values?.slice(0, 4)).toEqual(track.values.slice(0, 4));
      expect(values?.slice(4, 8)).not.toEqual(track.values.slice(4, 8));
      expect(values?.slice(8)).toEqual(track.values.slice(8));
    }
  },
);

it("keeps a staff clear of the carried crucible without moving the fingers or attack", () => {
  for (const name of ["idle", "walk", "hurt", "thrust", "block", "die"]) {
    const tracks = ["arm1", "arm-1", "hand1", "hand-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const sources = {
      motions: references.male,
      cloth: [],
      leftCarry: "crucible" as const,
      rightCarry: "staff" as const,
    };
    const paired = composeCharacterOutfitMotion(clip, sources);
    if (name === "block" || name === "die") {
      expect(paired.tracks[0]).not.toBe(tracks[0]);
      expect(paired.tracks.slice(1)).toEqual(tracks.slice(1));
      continue;
    }
    if (name === "thrust") {
      expect(paired).toBe(clip);
      continue;
    }
    expect(paired.tracks[0]?.values[2]).toBeGreaterThan(0);
    expect(paired.tracks[1]?.values[2]).toBeLessThan(0);
    expect(paired.tracks[2]).toBe(tracks[2]);
    expect(paired.tracks[3]).toBe(tracks[3]);
    expect(composeCharacterOutfitMotion(clip, sources)).toBe(paired);
    expect(tracks[0]?.values[2]).toBe(0);
    expect(tracks[1]?.values[2]).toBe(0);
  }
});

it("turns only the fitted round shield wrist and preserves shared clips", () => {
  const sources = {
    motions: references.male,
    cloth: [],
    leftCarry: "roundshield" as const,
  };
  for (const name of [
    "idle",
    "combat",
    "slash",
    "thrust",
    "shoot",
    "crossbow",
    "hurt",
    "walk",
    "die",
  ]) {
    const tracks = ["hand1", "hand-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 1],
          [0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const fitted = composeCharacterOutfitMotion(clip, sources);
    expect(composeCharacterOutfitMotion(clip, sources)).toBe(fitted);
    expect(fitted.tracks[1]).toBe(tracks[1]);
    expect(Array.from(tracks[0]?.values ?? [])).toEqual([0, 0, 0, 1, 0, 0, 0, 1]);
    const ordinary = composeCharacterOutfitMotion(clip, {
      ...sources,
      leftCarry: "shield",
      carriedLoad: true,
    });
    expect(ordinary.tracks[0]).toBe(tracks[0]);
    if (name === "die") {
      expect(fitted.tracks[0]?.values[2]).toBeLessThan(-0.05);
      expect(fitted.tracks[0]?.values.slice(4)).toEqual(tracks[0]?.values.slice(4));
    } else if (name === "walk") {
      expect(fitted.tracks[0]).toBe(tracks[0]);
    } else {
      const values = fitted.tracks[0]?.values;
      if (!values) throw new Error("Missing round shield wrist track");
      for (const offset of [0, 4]) {
        const wrist = new Quaternion().fromArray(values, offset);
        expect(wrist.length()).toBeCloseTo(1, 6);
        expect(wrist.z).toBeLessThan(-0.05);
      }
    }
  }
});

it("lifts the shield on recovery and keeps the carrying arm clear during locomotion", () => {
  for (const name of ["idle", "walk", "shoot", "slash"]) {
    const tracks = ["arm1", "arm-1"].map(
      (bone) =>
        new QuaternionKeyframeTrack(
          `${bone}.quaternion`,
          [0, 0.5, 1],
          [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1],
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const sources = {
      motions: references.male,
      cloth: [],
      armClearance: "weapon" as const,
    };
    const ordinary = composeCharacterOutfitMotion(clip, sources);
    const loaded = { ...sources, raisedGrip: "shield" as const, carriedLoad: true };
    const adjusted = composeCharacterOutfitMotion(clip, loaded);
    expect(composeCharacterOutfitMotion(clip, loaded)).toBe(adjusted);
    expect(composeCharacterOutfitMotion(clip, sources)).toBe(ordinary);
    if (name === "shoot") {
      expect(adjusted.tracks[0]).toBe(tracks[0]);
      const arm = adjusted.tracks[1]?.values;
      expect(arm?.[4]).toBe(0);
      expect(arm?.[8]).toBeLessThan(-0.3);
      expect(ordinary.tracks[1]?.values[8]).toBe(0);
    } else if (name === "slash") expect(adjusted).toBe(ordinary);
    else {
      expect(adjusted.tracks[0]?.values[2]).toBeGreaterThan(0.1);
      expect(adjusted.tracks[1]).toBe(tracks[1]);
    }
  }
});

it("clears the off-hand blade during windup without redirecting the thrust", () => {
  const times = [0, 0.25, 0.43, 0.55, 1];
  const tracks = ["elbow1", "elbow-1", "arm1", "arm-1"].map(
    (bone) =>
      new QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        times,
        times.flatMap(() => [0, 0, 0, 1]),
      ),
  );
  const clip = new AnimationClip("thrust", 1, tracks);
  const fitted = composeCharacterOutfitMotion(clip, {
    motions: references.female,
    cloth: [],
    armClearance: "weapon",
  });
  const guard = fitted.tracks[0];
  if (!guard) throw new Error("Missing supporting elbow");
  const poses = times.map((_, i) => new Quaternion().fromArray(guard.values, i * 4));
  const [start, windup, easing, impact, end] = poses;
  if (!start || !windup || !easing || !impact || !end)
    throw new Error("Missing thrust key");
  expect(windup.y).toBeGreaterThan(0.35);
  expect(easing.y).toBeGreaterThan(start.y);
  expect(easing.y).toBeLessThan(windup.y);
  expect(impact.toArray()).toEqual(start.toArray());
  expect(end.toArray()).toEqual(start.toArray());
  for (const i of [1, 2, 3]) expect(fitted.tracks[i]).toBe(tracks[i]);
});

it.each(["spear", "longStaff"] as const)(
  "preserves the %s thrust until recovery",
  (rightCarry) => {
    const track = new QuaternionKeyframeTrack(
      "arm-1.quaternion",
      [0, 0.48, 0.64, 1],
      Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat(),
    );
    const clip = new AnimationClip("thrust", 1, [track]);
    const sources = { motions: references.male, cloth: [], rightCarry };
    const fit = composeCharacterOutfitMotion(clip, sources);
    expect(fit.tracks[0]?.values.slice(0, 8)).toEqual(track.values.slice(0, 8));
    expect(fit.tracks[0]?.values[10]).toBeLessThan(-0.06);
    expect(
      composeCharacterOutfitMotion(clip, { ...sources, rightCarry: "staff" }),
    ).toBe(clip);
  },
);

it.each(["bow", "shield", "crucible", "cleaver", "lantern"] as const)(
  "keeps the off-hand %s outside the knees until the hand opens",
  (item) => {
    const tracks = ["arm1", "arm-1"].map(
      (joint) =>
        new QuaternionKeyframeTrack(
          `${joint}.quaternion`,
          [0, 0.22, 0.4, 0.55, 1],
          Array.from({ length: 5 }, () => [0, 0, 0, 1]).flat(),
        ),
    );
    const clip = new AnimationClip("die", 1, tracks);
    const sources = { motions: references.female, cloth: [] };
    const adjusted = composeCharacterOutfitMotion(clip, {
      ...sources,
      ...(item === "lantern" ? { raisedGrip: item } : { leftCarry: item }),
    });
    const arm = adjusted.tracks[0]?.values;
    expect(arm?.[5]).toBeGreaterThan(0.2);
    if (item === "bow") expect(arm?.[6]).toBeGreaterThan(0.2);
    else expect(arm?.[4]).toBeLessThan(-0.15);
    expect(arm?.[9]).toBeLessThan(arm?.[5] ?? 0);
    expect(arm?.slice(12)).toEqual(tracks[0]?.values.slice(12));
    expect(adjusted.tracks[1]).toBe(tracks[1]);
    expect(composeCharacterOutfitMotion(clip, { ...sources, rightCarry: "bow" })).toBe(
      clip,
    );
  },
);

it("clears the fallback shield at defeat without changing the opening or landing", () => {
  const tracks = ["upperarm_l", "upperarm_r"].map(
    (joint) =>
      new QuaternionKeyframeTrack(
        `${joint}.quaternion`,
        [0, 0.1, 0.22, 0.55, 1],
        Array.from({ length: 5 }, () => [0, 0, 0, 1]).flat(),
      ),
  );
  const clip = new AnimationClip("die", 1, tracks);
  const sources = {
    motions: references.female,
    cloth: [],
    leftCarry: "shield" as const,
  };
  const adjusted = composeCharacterOutfitMotion(clip, sources);
  const arm = adjusted.tracks[0]?.values;
  expect(arm?.slice(0, 4)).toEqual(tracks[0]?.values.slice(0, 4));
  expect(arm?.[9]).toBeLessThan(-0.2);
  expect(arm?.[10]).toBeGreaterThan(0.3);
  expect(arm?.slice(4, 8)).toEqual(arm?.slice(8, 12));
  expect(arm?.slice(12)).toEqual(tracks[0]?.values.slice(12));
  expect(adjusted.tracks[1]).toBe(tracks[1]);
  expect(composeCharacterOutfitMotion(clip, sources)).toBe(adjusted);
  expect(
    composeCharacterOutfitMotion(clip, { ...sources, leftCarry: "bow" }).tracks[0],
  ).toBe(tracks[0]);
});

it("guides the off-hand blade through release and restores the authored landing", () => {
  const sources = {
    motions: references.male,
    cloth: [],
    armClearance: "paired" as const,
  };
  for (const name of ["die", "idle", "thrust"]) {
    const tracks = ["elbow1", "elbow-1"].map(
      (joint) =>
        new QuaternionKeyframeTrack(
          `${joint}.quaternion`,
          [0, 0.22, 0.55, 1],
          Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat(),
        ),
    );
    const clip = new AnimationClip(name, 1, tracks);
    const ordinary = composeCharacterOutfitMotion(clip, sources);
    const release = { ...sources, releaseLeft: true };
    const adjusted = composeCharacterOutfitMotion(clip, release);
    expect(composeCharacterOutfitMotion(clip, release)).toBe(adjusted);
    expect(composeCharacterOutfitMotion(clip, sources)).toBe(ordinary);
    if (name !== "die") {
      expect(adjusted).toBe(ordinary);
      continue;
    }
    const left = adjusted.tracks[0]?.values;
    expect(left?.[4]).toBeLessThan(0);
    expect(left?.[5]).toBeGreaterThan(0.3);
    expect(left?.slice(8)).toEqual(tracks[0]?.values.slice(8));
    expect(adjusted.tracks[1]?.values).toEqual(ordinary.tracks[1]?.values);
    expect(tracks[0]?.values[5]).toBe(0);
  }
});

it("opens independent grips at rest and restores both elbows after release", () => {
  const tracks = ["elbow1", "elbow-1"].map(
    (bone) =>
      new QuaternionKeyframeTrack(
        `${bone}.quaternion`,
        [0, 0.22, 0.6, 1],
        Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat(),
      ),
  );
  for (const name of ["idle", "die"]) {
    const clip = new AnimationClip(name, 1, tracks);
    const source = { motions: references.male, cloth: [] };
    const fitted = composeCharacterOutfitMotion(clip, {
      ...source,
      armClearance: "weapon",
    });
    expect(fitted.tracks[0]?.values[5]).toBeGreaterThan(0);
    expect(fitted.tracks[1]?.values[5]).toBeLessThan(0);
    for (const track of fitted.tracks) {
      expect(track.values[1]).toBe(track.values[5]);
      expect(track.values[9]).toBe(name === "die" ? 0 : (track.values[1] ?? 0));
      expect(track.values[13]).toBe(track.values[9] ?? 0);
    }
    expect(composeCharacterOutfitMotion(clip, source)).toBe(clip);
  }
});

it("restores shuriken release reach without sharing the long-weapon throwing pose", () => {
  const values = Array.from({ length: 5 }, () => [0, 0, 0, 1]).flat();
  const tracks = ["elbow1", "elbow-1", "hand-1"].map(
    (bone) =>
      new QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 0.2, 0.5, 0.82, 1], values),
  );
  const clip = new AnimationClip("throw", 1, tracks);
  const base = { motions: references.male, cloth: [] };
  const star = composeCharacterOutfitMotion(clip, { ...base, armClearance: "throw" });
  const blade = composeCharacterOutfitMotion(clip, { ...base, armClearance: "weapon" });
  expect(star).not.toBe(blade);
  for (const [i, track] of star.tracks.slice(0, 2).entries()) {
    expect(track.values.slice(8, 12)).toEqual(new Float32Array([0, 0, 0, 1]));
    expect(track.values[3]).toBeLessThan(1);
    expect(track.values[19]).toBeLessThan(1);
    expect(blade.tracks[i]?.values[11]).toBeLessThan(1);
  }
  const wrist = star.tracks[2]?.values;
  for (const i of [0, 1, 3, 4]) {
    expect(wrist?.[4 * i]).toBeCloseTo(0);
    expect(wrist?.[4 * i + 1]).toBeCloseTo(0);
    expect(wrist?.[4 * i + 3]).toBeCloseTo(1);
  }
  expect(wrist?.[8]).toBeGreaterThan(0);
  expect(wrist?.[9]).toBeLessThan(0);
  expect(blade.tracks[2]).toBe(tracks[2]);
  expect(composeCharacterOutfitMotion(clip, { ...base, armClearance: "throw" })).toBe(
    star,
  );
  expect(composeCharacterOutfitMotion(clip, base)).toBe(clip);
});

it("keeps the shield facing forward through the block on either arm", () => {
  const values = Array.from({ length: 4 }, () => [0, 0, 0, 1]).flat();
  const tracks = [
    "arm1",
    "elbow1",
    "hand1",
    "arm-1",
    "elbow-1",
    "hand-1",
    "chest",
    "finger1",
  ].map(
    (bone) =>
      new QuaternionKeyframeTrack(`${bone}.quaternion`, [0, 0.42, 0.68, 1], values),
  );
  const block = new AnimationClip("block", 1, tracks);
  const slash = new AnimationClip("slash", 1, tracks);
  for (const shieldArm of [-1, 1] as const) {
    const source = { motions: references.male, cloth: [], shieldArm };
    const guard = composeCharacterOutfitMotion(block, source);
    expect(composeCharacterOutfitMotion(block, source)).toBe(guard);
    expect(composeCharacterOutfitMotion(slash, source)).toBe(slash);
    expect(guard.tracks[6]).toBe(tracks[6]);
    expect(guard.tracks[7]).toBe(tracks[7]);
    for (let frame = 0; frame < 4; frame++) {
      const facing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.63);
      for (const joint of ["arm", "elbow", "hand"]) {
        const track = guard.tracks.find(
          (t) => t.name === `${joint}${shieldArm}.quaternion`,
        );
        if (!track) throw new Error("Missing guard joint");
        facing.multiply(new Quaternion().fromArray(track.values, frame * 4));
      }
      if (frame === 1 && shieldArm === 1) {
        const elbow = guard.tracks[1];
        if (!elbow) throw new Error("Missing shield elbow");
        const direction = new Vector3(0, -1, 0).applyQuaternion(
          new Quaternion().fromArray(elbow.values, frame * 4),
        );
        expect(-direction.y).toBeGreaterThan(0.79);
      }
      facing.multiply(shieldTilt(shieldArm));
      expect(new Vector3(shieldArm, 0, 0).applyQuaternion(facing).z).toBeCloseTo(1, 5);
    }
  }
  const round = {
    motions: references.male,
    cloth: [],
    leftCarry: "roundshield" as const,
  };
  for (const clip of [block, new AnimationClip("spellcast", 1, tracks)]) {
    const guard = composeCharacterOutfitMotion(clip, round);
    expect(composeCharacterOutfitMotion(clip, round)).toBe(guard);
    expect(guard.tracks[6]).toBe(tracks[6]);
    expect(guard.tracks[7]).toBe(tracks[7]);
    if (clip.name === "spellcast") {
      for (const i of [3, 4, 5]) expect(guard.tracks[i]).toBe(tracks[i]);
      const lift = guard.tracks[0]?.values;
      expect(lift?.slice(0, 4)).toEqual(lift?.slice(-4));
      expect(lift?.slice(0, 4)).not.toEqual(lift?.slice(4, 8));
    } else {
      expect(guard.tracks[3]).not.toBe(tracks[3]);
    }
    for (let frame = 0; frame < 4; frame++) {
      const facing = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -0.75);
      for (const track of guard.tracks.slice(0, 3)) {
        facing.multiply(new Quaternion().fromArray(track.values, frame * 4));
      }
      const normal = new Vector3(1, 0, 0).applyQuaternion(facing);
      expect(normal.z).toBeGreaterThan(0.96);
      expect(normal.y).toBeGreaterThan(0.24);
    }
  }
  for (const track of tracks) expect(Array.from(track.values)).toEqual(values);
});

it("keeps both sleeves clear of the belt without changing the walking loop", () => {
  const arms = ["arm1.quaternion", "arm-1.quaternion"].map(
    (name) => new QuaternionKeyframeTrack(name, [0, 1], [0, 0, 0, 1, 0, 0, 0, 1]),
  );
  const walk = new AnimationClip("walk", 1, arms);
  const source = {
    motions: references.female,
    cloth: [],
    walkClearance: "regular" as const,
  };
  const fitted = composeCharacterOutfitMotion(walk, source);
  expect(fitted).toBe(composeCharacterOutfitMotion(walk, source));
  const skirt = { ...source, walkClearance: "wide" as const };
  const wider = composeCharacterOutfitMotion(walk, skirt);
  expect(wider.tracks[0]?.values[2] ?? 0).toBeGreaterThan(
    fitted.tracks[0]?.values[2] ?? 0,
  );
  expect(composeCharacterOutfitMotion(walk, source)).toBe(fitted);
  const idle = new AnimationClip("idle", 1, arms);
  expect(composeCharacterOutfitMotion(idle, skirt)).toBe(idle);
  for (const name of ["die", "block", "slash"]) {
    const action = new AnimationClip(name, 1, arms);
    expect(composeCharacterOutfitMotion(action, skirt)).toBe(action);
  }
  for (const track of wider.tracks)
    expect(track.values.slice(0, 4)).toEqual(track.values.slice(-4));
  const male = { motions: references.male, cloth: [], gloveClearance: "male" as const };
  expect(composeCharacterOutfitMotion(idle, male)).toBe(idle);
  expect(composeCharacterOutfitMotion(idle, { ...male, wideIdle: true })).not.toBe(
    idle,
  );
  expect(fitted.tracks[0]?.values[2]).toBeGreaterThan(0);
  expect(fitted.tracks[1]?.values[2]).toBeLessThan(0);
  for (const track of fitted.tracks)
    expect(track.values.slice(0, 4)).toEqual(track.values.slice(-4));
  expect(arms[0]?.values[2]).toBe(0);
  expect(
    composeCharacterOutfitMotion(walk, { ...source, walkClearance: undefined }),
  ).toBe(walk);
});

it("keeps jacket elbow adjustments separate from shared belt and body clips", () => {
  const values = Array.from({ length: 5 }, () => [0, 0, 0, 1]).flat();
  const times = [0, 0.25, 0.5, 0.75, 1];
  const tracks = ["elbow1", "elbow-1"].map(
    (name) => new QuaternionKeyframeTrack(`${name}.quaternion`, times, values),
  );
  const source = {
    motions: references.female,
    cloth: [],
    gloveClearance: "female" as const,
  };
  const jacket = { ...source, jacketGloves: true };
  const fall = new AnimationClip("die", 1, tracks);
  const waist = composeCharacterOutfitMotion(fall, source);
  const fitted = composeCharacterOutfitMotion(fall, jacket);
  const sash = { ...jacket, sash: true };
  const early = composeCharacterOutfitMotion(fall, sash);
  expect(early).toBe(composeCharacterOutfitMotion(fall, sash));
  expect(early.tracks[0]?.values[5] ?? 0).toBeGreaterThan(
    fitted.tracks[0]?.values[5] ?? 0,
  );
  expect(early.tracks[0]?.values.slice(-4)).toEqual(fitted.tracks[0]?.values.slice(-4));
  expect(early.tracks[1]).toBe(tracks[1]);
  expect(fitted).toBe(composeCharacterOutfitMotion(fall, jacket));
  expect(waist).toBe(composeCharacterOutfitMotion(fall, source));
  expect(fitted.tracks[0]?.values.slice(-4)).not.toEqual(
    waist.tracks[0]?.values.slice(-4),
  );
  expect(fitted.tracks[1]).toBe(tracks[1]);
  const block = new AnimationClip("block", 1, tracks);
  const lifted = composeCharacterOutfitMotion(block, jacket);
  expect(lifted.tracks[0]).toBe(tracks[0]);
  expect(lifted.tracks[1]?.values[9]).toBeLessThan(0);
  expect(composeCharacterOutfitMotion(block, source)).toBe(block);
  expect(
    composeCharacterOutfitMotion(block, { ...jacket, gloveClearance: "male" }),
  ).toBe(block);
  for (const track of tracks) expect([...track.values]).toEqual(values);
});

it("settles the jacket cuff after the palm clears the ground during a fall", () => {
  const rest = [0, 0, 0, 1];
  const times = [0, 0.84, 0.88, 0.94, 1];
  const elbow = new QuaternionKeyframeTrack(
    "elbow1.quaternion",
    times,
    times.flatMap(() => rest),
  );
  const fall = new AnimationClip("die", 1, [elbow]);
  for (const body of ["male", "female"] as const) {
    for (const sash of [false, true]) {
      const fitted = composeCharacterOutfitMotion(fall, {
        motions: references[body],
        cloth: [],
        gloveClearance: body,
        jacketGloves: true,
        sash,
      });
      const values = fitted.tracks[0]?.values ?? [];
      expect([...values.slice(4, 12)]).toEqual([...rest, ...rest]);
      const angle = (index: number) =>
        new Quaternion().fromArray(values, index * 4).angleTo(new Quaternion());
      expect(angle(3)).toBeCloseTo(angle(4) / 2, 5);
      expect(angle(4)).toBeCloseTo((Math.hypot(12, 4) * Math.PI) / 180, 5);
    }
  }
});

it("keeps independent held fingers closed across gestures and restores authored defeat poses", () => {
  const root = new Group(),
    right = new Bone(),
    left = new Bone(),
    wrist = new Bone(),
    closed = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1.2),
    open = [0, 0, 0, 1],
    grip: CharacterModelGrip = [{ bone: "index_01_r", rotation: closed.toArray() }],
    offhand: CharacterModelGrip = [{ bone: "index_01_l", rotation: closed.toArray() }];
  right.name = "index_01_r";
  left.name = "index_01_l";
  wrist.name = "hand_r";
  root.add(wrist, left);
  wrist.add(right);
  const clip = new AnimationClip("spellcast", 1, [
      new QuaternionKeyframeTrack("index_01_r.quaternion", [0, 1], [...open, ...open]),
      new QuaternionKeyframeTrack("index_01_l.quaternion", [0, 1], [...open, ...open]),
      new QuaternionKeyframeTrack(
        "hand_r.quaternion",
        [0, 1],
        [...open, ...closed.toArray()],
      ),
    ]),
    single = composeCharacterGripMotion(clip, [grip]),
    paired = composeCharacterGripMotion(clip, [grip, offhand]),
    defeat = new AnimationClip("die", 1, clip.tracks),
    mixer = new AnimationMixer(root);
  const pose = (motion: AnimationClip, time: number) => {
    mixer.stopAllAction();
    mixer.clipAction(motion).play();
    mixer.setTime(time);
  };
  try {
    pose(single, 0.5);
    expect(right.quaternion.angleTo(closed)).toBeLessThan(0.0001);
    expect(left.quaternion.angleTo(new Quaternion())).toBeLessThan(0.0001);
    expect(wrist.quaternion.angleTo(new Quaternion().slerp(closed, 0.5))).toBeLessThan(
      0.0001,
    );
    pose(paired, 0.5);
    expect(left.quaternion.angleTo(closed)).toBeLessThan(0.0001);
    pose(composeCharacterGripMotion(defeat, [grip, offhand]), 0.5);
    expect(right.quaternion.angleTo(new Quaternion())).toBeLessThan(0.0001);
    pose(single, 0.5);
    expect(right.quaternion.angleTo(closed)).toBeLessThan(0.0001);
    expect(left.quaternion.angleTo(new Quaternion())).toBeLessThan(0.0001);
    expect(composeCharacterGripMotion(clip, [offhand, grip])).toBe(paired);
    expect(composeCharacterGripMotion(clip, [])).toBe(clip);
    expect(composeCharacterGripMotion(defeat, [grip])).toBe(defeat);
    expect(single.tracks).toHaveLength(clip.tracks.length);
    expect(clip.tracks[0]!.values).toEqual(new Float32Array([...open, ...open]));
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
  }
});

it("blends a wrist correction with authored motion, preserves its grip and returns at the boundaries", () => {
  const root = new Group(),
    hand = new Bone(),
    finger = new Bone(),
    weapon = new Group();
  hand.name = "hand_r";
  finger.name = "index_01_r";
  weapon.position.set(0, 0, 0.3);
  root.add(hand);
  hand.add(finger, weapon);
  const turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.8),
    adjustment = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -Math.PI / 18),
    closed = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 1),
    identity = [0, 0, 0, 1] as const,
    clip = new AnimationClip("hurt", 1, [
      new QuaternionKeyframeTrack(
        "hand_r.quaternion",
        [0, 1],
        [...identity, ...turn.toArray()],
      ),
      new QuaternionKeyframeTrack(
        "index_01_r.quaternion",
        [0, 1],
        [...identity, ...identity],
      ),
    ]),
    grip: CharacterModelGrip = [
      { bone: "index_01_r", rotation: closed.toArray() },
      {
        bone: "hand_r",
        offsets: {
          hurt: [
            { phase: 0, rotation: [...identity] },
            { phase: 0.2, rotation: adjustment.toArray() },
            { phase: 0.4, rotation: adjustment.toArray() },
            { phase: 0.8, rotation: [...identity] },
            { phase: 1, rotation: [...identity] },
          ],
        },
      },
    ],
    result = composeCharacterGripMotion(clip, [grip]),
    mixer = new AnimationMixer(root),
    point = new Vector3();
  const sourceValues = clip.tracks[0]!.values.slice();
  try {
    for (let frame = 0; frame <= 240; frame++) {
      const time = frame / 240,
        weight =
          time < 0.2 ? time / 0.2 : time < 0.4 ? 1 : Math.max(0, (0.8 - time) / 0.4),
        expected = new Quaternion()
          .slerp(turn, time)
          .multiply(new Quaternion().slerp(adjustment, weight));
      mixer.stopAllAction();
      const action = mixer.clipAction(result).reset().setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      mixer.setTime(time);
      root.updateMatrixWorld(true);
      expect(hand.quaternion.clone().normalize().angleTo(expected)).toBeLessThan(
        0.0002,
      );
      expect(finger.quaternion.clone().normalize().angleTo(closed)).toBeLessThan(
        0.0001,
      );
      expect(
        weapon
          .getWorldPosition(point)
          .distanceTo(weapon.position.clone().applyQuaternion(expected)),
      ).toBeLessThan(0.0001);
    }
    expect(clip.tracks[0]!.values).toEqual(sourceValues);
    expect(composeCharacterGripMotion(clip, [grip])).toBe(result);
    const rest = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), 0.1),
      restingGrip: CharacterModelGrip = grip.map((joint) =>
        "offsets" in joint ? { ...joint, restRotation: rest.toArray() } : joint,
      );
    mixer.stopAllAction();
    mixer.clipAction(composeCharacterGripMotion(clip, [restingGrip])).play();
    mixer.setTime(0.3);
    expect(
      hand.quaternion
        .clone()
        .normalize()
        .angleTo(new Quaternion().slerp(turn, 0.3).multiply(rest).multiply(adjustment)),
    ).toBeLessThan(0.0002);
    expect(finger.quaternion.clone().normalize().angleTo(closed)).toBeLessThan(0.0001);
    const idle = new AnimationClip("idle", 1, clip.tracks),
      wristOnly: CharacterModelGrip = [grip[1]!];
    expect(composeCharacterGripMotion(idle, [wristOnly])).toBe(idle);
    const defeat = new AnimationClip("die", 1, clip.tracks);
    expect(composeCharacterGripMotion(defeat, [grip])).toBe(defeat);
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(root);
  }
});

it("keeps a resting wrist grip through clip boundaries without resampling constant corrections", () => {
  const hand = new Bone(),
    weapon = new Group(),
    rest = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 9),
    turn = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), 0.6),
    source = new AnimationClip("idle", 1, [
      new QuaternionKeyframeTrack(
        "hand_r.quaternion",
        [0, 0.5, 1],
        [0, 0, 0, 1, ...turn.toArray(), 0, 0, 0, 1],
      ),
    ]),
    grip: CharacterModelGrip = [
      { bone: "hand_r", restRotation: rest.toArray(), offsets: {} },
    ],
    fitted = composeCharacterGripMotion(source, [grip]),
    mixer = new AnimationMixer(hand);
  hand.name = "hand_r";
  weapon.position.set(0, 0, 0.4);
  hand.add(weapon);
  try {
    for (const time of [0, 0.125, 0.5, 0.875, 1]) {
      mixer.stopAllAction();
      const action = mixer.clipAction(fitted).reset().setLoop(LoopOnce, 1);
      action.clampWhenFinished = true;
      action.play();
      mixer.setTime(time);
      hand.updateMatrixWorld(true);
      const expected = new Quaternion()
        .slerp(turn, 1 - Math.abs(time * 2 - 1))
        .multiply(rest);
      expect(hand.quaternion.clone().normalize().angleTo(expected)).toBeLessThan(
        0.0001,
      );
      expect(
        weapon
          .getWorldPosition(new Vector3())
          .distanceTo(weapon.position.clone().applyQuaternion(expected)),
      ).toBeLessThan(0.0001);
    }
    expect(fitted.tracks[0]!.times).toEqual(source.tracks[0]!.times);
    expect(composeCharacterGripMotion(source, [grip])).toBe(fitted);
    expect(
      composeCharacterGripMotion(new AnimationClip("die", 1, source.tracks), [grip])
        .tracks,
    ).toBe(source.tracks);
    expect(source.tracks[0]!.values.slice(0, 4)).toEqual(
      new Float32Array([0, 0, 0, 1]),
    );
  } finally {
    mixer.stopAllAction();
    mixer.uncacheRoot(hand);
  }
});

it("bounds the complete resting wrist pose and animation adjustment on its own hand", () => {
  const attachment =
      characterModelProfileValidator.shape.variants.shape.male.shape.main.element.shape
        .attachments.element,
    rest = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 9),
    rotation = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 9),
    grip = { bone: "hand_r", restRotation: rest.toArray(), offsets: {} },
    value = { node: "Socket", bone: "hand_r", grip: [grip] };
  expect(attachment.safeParse(value).success).toBe(true);
  expect(attachment.safeParse({ ...value, bone: "hand_l" }).success).toBe(false);
  expect(
    attachment.safeParse({ ...value, grip: [{ ...grip, restRotation: [1, 0, 0, 0] }] })
      .success,
  ).toBe(false);
  expect(
    attachment.safeParse({
      ...value,
      grip: [
        {
          ...grip,
          offsets: {
            hurt: [
              { phase: 0, rotation: [0, 0, 0, 1] },
              { phase: 0.5, rotation: rotation.toArray() },
              { phase: 1, rotation: [0, 0, 0, 1] },
            ],
          },
        },
      ],
    }).success,
  ).toBe(false);
});

it("rejects wrist adjustments without a usable authored hand track", () => {
  const grip: CharacterModelGrip = [
      {
        bone: "hand_r",
        offsets: {
          hurt: [
            { phase: 0, rotation: [0, 0, 0, 1] },
            { phase: 0.5, rotation: [0, 0, 0, 1] },
            { phase: 1, rotation: [0, 0, 0, 1] },
          ],
        },
      },
    ],
    stepped = new QuaternionKeyframeTrack(
      "hand_r.quaternion",
      [0, 1],
      [0, 0, 0, 1, 0, 0, 0, 1],
      InterpolateDiscrete,
    );
  for (const clip of [
    new AnimationClip("hurt", 1, []),
    new AnimationClip("hurt", 1, [stepped]),
    new AnimationClip("hurt", 0, [stepped.clone().setInterpolation(InterpolateLinear)]),
  ])
    expect(() => composeCharacterGripMotion(clip, [grip])).toThrow(
      "Wrist offsets need an authored linear hand rotation track.",
    );
});

it("rejects wrist offsets that jump at boundaries, target the other hand or exceed their bounds", () => {
  const attachment =
      characterModelProfileValidator.shape.variants.shape.male.shape.main.element.shape
        .attachments.element,
    frames = [
      { phase: 0, rotation: [0, 0, 0, 1] },
      {
        phase: 0.5,
        rotation: new Quaternion()
          .setFromAxisAngle(new Vector3(1, 0, 0), 0.2)
          .toArray(),
      },
      { phase: 1, rotation: [0, 0, 0, 1] },
    ],
    value = {
      node: "Socket",
      bone: "hand_r",
      grip: [{ bone: "hand_r", offsets: { hurt: frames } }],
    };
  expect(attachment.safeParse(value).success).toBe(true);
  expect(attachment.safeParse({ ...value, bone: "hand_l" }).success).toBe(false);
  for (const invalid of [
    frames.map((f) => ({ ...f, rotation: frames[1]!.rotation })),
    [frames[0], frames[1], frames[1], frames[2]],
    [frames[0], { phase: 0.5, rotation: [1, 0, 0, 0] }, frames[2]],
  ])
    expect(
      attachment.safeParse({
        ...value,
        grip: [{ bone: "hand_r", offsets: { hurt: invalid } }],
      }).success,
    ).toBe(false);
  expect(
    attachment.safeParse({
      ...value,
      grip: [{ bone: "hand_r", offsets: { die: frames } }],
    }).success,
  ).toBe(false);
});

it("rejects unsafe finger rotations, cross-hand bindings and duplicate targets", () => {
  const attachment =
      characterModelProfileValidator.shape.variants.shape.male.shape.main.element.shape
        .attachments.element,
    valid = {
      node: "Dagger socket",
      bone: "hand_r",
      grip: [{ bone: "index_01_r", rotation: [0, 0, 0, 1] }],
    };
  expect(attachment.safeParse(valid).success).toBe(true);
  expect(attachment.safeParse({ ...valid, bone: "hand_l" }).success).toBe(false);
  expect(attachment.safeParse({ ...valid, bone: "head" }).success).toBe(false);
  expect(
    attachment.safeParse({ ...valid, grip: [...valid.grip, ...valid.grip] }).success,
  ).toBe(false);
  expect(
    attachment.safeParse({
      ...valid,
      grip: [{ bone: "hand_r", rotation: [0, 0, 0, 1] }],
    }).success,
  ).toBe(false);
  expect(
    attachment.safeParse({
      ...valid,
      grip: [{ bone: "index_01_r", rotation: [0, 0, 0, 2] }],
    }).success,
  ).toBe(false);
});
