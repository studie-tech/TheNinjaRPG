import { expect, it } from "bun:test";
import { Bone, Group, PerspectiveCamera, Vector3 } from "three";
import {
  footfallsFor,
  footPan,
  footPosition,
  plantedFeet,
} from "@/libs/rendering/world3d/footfalls";

it("follows all four pup paws across a loop and drops missed contacts after a stall", () => {
  const steps = footfallsFor("sad-puppy");
  const paws = [];
  for (let frame = 1; frame <= 100; frame++) {
    const strike = plantedFeet(steps, (frame - 1) / 100, frame / 100);
    if (strike) paws.push(strike[1]);
  }
  expect(paws).toEqual([20, 11, 17, 14]);
  expect(plantedFeet(steps, 0.96, 2.35)?.[1]).toBe(20);
  expect(plantedFeet(steps, 2.35, 2.35)).toBeUndefined();
  expect(plantedFeet(footfallsFor("jellyfish"), 0, 2)).toBeUndefined();
});

it("groups simultaneous spider contacts and follows the live joints through a turn", () => {
  const rig = new Group();
  const steps = footfallsFor("mutated-spider");
  expect(steps).toHaveLength(2);
  expect(new Set(steps.flatMap((row) => row.slice(1))).size).toBe(8);
  const feet = plantedFeet(steps, 0.3, 0.5);
  for (const id of feet?.slice(1) ?? []) {
    const bone = new Bone();
    bone.name = `bone_${id}`;
    bone.position.x = id;
    rig.add(bone);
  }
  const at = new Vector3();
  const origin = new Vector3();
  footPosition(at, rig, feet, origin);
  expect(at.x).toBeCloseTo((6 + 2 + 12) / 3);
  const camera = new PerspectiveCamera();
  expect(footPan(at, origin, camera)).toBeGreaterThan(0);
  rig.rotation.y = Math.PI;
  footPosition(at, rig, feet, origin);
  expect(footPan(at, origin, camera)).toBeLessThan(0);
  camera.rotation.y = Math.PI;
  camera.updateMatrixWorld();
  expect(footPan(at, origin, camera)).toBeGreaterThan(0);
});

it("uses the current paws when a detail swap replaces the skeleton inside a moving actor", () => {
  const rig = new Group();
  rig.position.x = 47;
  const at = new Vector3();
  const strike = plantedFeet(footfallsFor("sad-puppy"), 0.3, 0.35);
  for (const x of [0.2, 0.15]) {
    const paw = new Bone();
    paw.name = "bone_20";
    paw.position.x = x;
    rig.clear().add(paw);
    expect(footPosition(at, rig, strike, rig.position).x).toBeCloseTo(47 + x);
  }
});
