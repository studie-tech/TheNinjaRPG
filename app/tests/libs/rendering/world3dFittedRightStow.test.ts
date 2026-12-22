import { expect, it } from "bun:test";
import { Bone, Mesh, Vector3 } from "three";
import {
  bindRightStow,
  turnThrowSword,
} from "@/libs/rendering/world3d/fittedRightStow";

const sword = { socket: "RightStow", profile: "sword", color: "black" } as const;
const dagger = { ...sword, profile: "dagger" } as const;

for (const [body, weapon] of [
  ["male", sword],
  ["female", sword],
  ["male", { ...sword, profile: "katana" }],
] as const) {
  it(`keeps the ${body} ${weapon.profile} on its upper strap across throws and seeks`, () => {
    const mesh = new Mesh();
    mesh.position.set(0.01, 0.02, -0.07);
    mesh.rotation.set(0.7, -0.2, 0.5);
    const sample = bindRightStow(mesh, body, weapon, []);
    const rest = mesh.position.clone();
    const orientation = mesh.quaternion.clone();
    const anchor = () =>
      new Vector3(0.112, 0, 0).applyQuaternion(mesh.quaternion).add(mesh.position);
    const pin = anchor();
    sample(0.3, "throw");
    expect(mesh.quaternion.angleTo(orientation)).toBeGreaterThan(
      body === "male" ? 0.3 : 0.1,
    );
    expect(anchor().distanceTo(pin)).toBeLessThan(1e-8);
    const raised = mesh.position.clone();
    for (const motion of ["hurt", "spellcast"] as const) {
      sample(0.3, motion);
      expect(mesh.position.distanceTo(raised)).toBeGreaterThan(0.001);
      sample(0.3, "throw");
      expect(mesh.position).toEqual(raised);
      sample(0.5, "combat");
      expect(mesh.position).toEqual(rest);
      expect(mesh.quaternion.equals(orientation)).toBe(true);
    }
  });
}

it("gives the dagger a small amount of lateral travel during casting", () => {
  const mesh = new Mesh();
  const sample = bindRightStow(mesh, "male", dagger, []);
  sample(0.3, "spellcast");
  expect(mesh.position.x).toBeCloseTo(-0.0045, 6);
  sample(0.5, "throw");
  expect(mesh.position.x).toBe(0);
});

it("keeps the adjusted female mount through guard and leaves landing to the fall", () => {
  for (const blade of [sword, dagger]) {
    const mesh = new Mesh();
    const sample = bindRightStow(mesh, "female", blade, []);
    const rest = mesh.position.clone();
    const rotation = mesh.quaternion.clone();
    expect(rest.y).toBeLessThan(0);
    mesh.position.set(0.3, -0.2, -1.3);
    mesh.rotateX(1);
    const landed = mesh.quaternion.clone();
    sample(0.8, "die");
    expect(mesh.position.toArray()).toEqual([0.3, -0.2, -1.3]);
    expect(mesh.quaternion.equals(landed)).toBe(true);
    sample(0, "block");
    expect(mesh.position).toEqual(rest);
    expect(mesh.quaternion.equals(rotation)).toBe(true);
  }
});

it("clears the buckle during a block without accumulating travel", () => {
  const mesh = new Mesh();
  const sample = bindRightStow(mesh, "female", dagger, ["belt"]);
  const rest = mesh.position.clone();
  sample(0, "block");
  expect(mesh.position).toEqual(rest);
  sample(0.03, "block");
  expect(mesh.position.z).toBeCloseTo(rest.z - 0.0045, 6);
  for (const phase of [0.06, 0.6, 0.2]) {
    sample(phase, "block");
    expect(mesh.position.z).toBeCloseTo(rest.z - 0.009, 6);
  }
  sample(0, "combat");
  expect(mesh.position).toEqual(rest);
});

it("keeps a charged sword off the elbow as the arm blends back to guard", () => {
  const mesh = new Mesh();
  const spine = new Bone();
  const shoulder = new Bone();
  const arm = new Bone();
  const elbow = new Bone();
  elbow.name = "RightForeArm";
  elbow.position.z = -0.12;
  spine.add(mesh, shoulder);
  shoulder.add(arm);
  arm.add(elbow);
  const sample = bindRightStow(mesh, "male", sword, [], true);
  const rest = mesh.quaternion.clone();
  sample(0.33, "throw");
  const lifted = mesh.quaternion.clone();
  expect(lifted.angleTo(rest)).toBeGreaterThan(0.3);
  for (const motion of ["hurt", "combat", "spellcast", "die"] as const) {
    sample(0, motion);
    expect(mesh.quaternion.angleTo(lifted)).toBeLessThan(1e-6);
  }
  arm.rotateY(Math.PI / 3);
  sample(0, "die");
  const halfway = mesh.quaternion.angleTo(rest);
  expect(halfway).toBeGreaterThan(0);
  expect(halfway).toBeLessThan(lifted.angleTo(rest));
  arm.rotateY(Math.PI / 3);
  sample(0, "die");
  expect(mesh.quaternion.angleTo(rest)).toBeLessThan(1e-6);
});

it("gives a moving throw the same signed strap angles in degrees", () => {
  const lifts: number[][] = [];
  const record = (x: number, y: number, z: number) => lifts.push([x, y, z]);
  turnThrowSword("male", 0.3, record);
  turnThrowSword("female", 0.3, record);
  expect(lifts).toEqual([
    [-5, -16, -14],
    [0, 0, -8],
  ]);
});

it.each([sword, dagger, { ...sword, profile: "katana" }] as const)(
  "restores the $profile shoulder mount between bow shots and on replay seek",
  (weapon) => {
    const mesh = new Mesh();
    mesh.position.set(-0.09, 0.08, -0.06);
    mesh.rotation.set(0.7, -0.2, 0.5);
    const sample = bindRightStow(mesh, "male", weapon, []);
    const rest = mesh.position.clone();
    const orientation = mesh.quaternion.clone();
    const anchor = () =>
      new Vector3(weapon.profile === "dagger" ? 0.055 : 0.112, 0, 0)
        .applyQuaternion(mesh.quaternion)
        .add(mesh.position);
    const pin = anchor();
    sample(0.3, "shoot");
    const aimed = mesh.position.clone();
    const aimedRotation = mesh.quaternion.clone();
    expect(anchor().x).toBeGreaterThan(pin.x);
    expect(anchor().z).toBeLessThan(pin.z);
    expect(anchor().distanceTo(pin)).toBeLessThan(0.035);
    expect(aimedRotation.angleTo(orientation)).toBeGreaterThan(0.2);
    sample(0.7, "shoot");
    expect(mesh.position.distanceTo(aimed)).toBeLessThan(1e-8);
    sample(0, "combat");
    expect(mesh.position.equals(rest)).toBe(true);
    expect(mesh.quaternion.equals(orientation)).toBe(true);
    sample(0.3, "shoot");
    expect(mesh.position.equals(aimed)).toBe(true);
    expect(mesh.quaternion.equals(aimedRotation)).toBe(true);
  },
);
