import { describe, expect, it } from "bun:test";
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  Matrix4,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import {
  blendCharacterHem,
  characterPartGeometry,
} from "@/libs/rendering/world3d/modelGeometry";

const part = () => {
  const root = new Group(),
    hip = new Bone(),
    hand = new Bone();
  hip.name = "hip";
  hand.name = "hand";
  hand.position.y = 1;
  hip.add(hand);
  root.add(hip);
  root.updateMatrixWorld(true);
  const decode = new Matrix4().makeScale(2, 2, 2).setPosition(0.5, 0.2, 0);
  const bones = [hip, hand];
  const inverse = bones.map((bone) => bone.matrixWorld.clone().invert());
  const canonical = new Skeleton(bones, inverse);
  const sourceSkin = new Skeleton(
    [hand, hip],
    [inverse[1], inverse[0]].map((matrix) => {
      if (!matrix) throw new Error("Missing fixture inverse");
      return matrix.clone().multiply(decode);
    }),
  );
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Uint16Array([0, 0, 0, 65535, 0, 0, 0, 65535, 0]), 3, true),
  );
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint8Array([0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 0]), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(
      new Uint8Array([255, 0, 0, 0, 255, 0, 0, 0, 255, 0, 0, 0]),
      4,
      true,
    ),
  );
  const source = new SkinnedMesh(geometry, new MeshStandardMaterial());
  root.add(source);
  source.bind(sourceSkin, new Matrix4());
  return { root, hip, hand, source, canonical };
};

describe("3D modular bind space", () => {
  it.each([undefined, 0])(
    "preserves explicit dye region %s or its body-region fallback without editing the source",
    (region) => {
      const c = part();
      c.source.geometry.setAttribute(
        "_body_region",
        new BufferAttribute(new Uint8Array(3).fill(3), 1),
      );
      if (region !== undefined)
        c.source.geometry.setAttribute(
          "_dye_region",
          new BufferAttribute(new Uint8Array(3).fill(region), 1),
        );
      const geometry = characterPartGeometry(c.source, c.root, c.canonical);
      expect(geometry.getAttribute("_dye_region").getX(0)).toBe(region ?? 3);
      expect(c.source.geometry.hasAttribute("_dye_region")).toBe(region !== undefined);
      geometry.dispose();
    },
  );

  it("decodes quantized positions and joint ordering without changing posed vertices", () => {
    const c = part();
    const geometry = characterPartGeometry(c.source, c.root, c.canonical);
    expect(geometry.getAttribute("position").getX(1)).toBeCloseTo(2.5, 6);
    expect(geometry.getAttribute("skinIndex").getX(0)).toBe(1);
    expect(geometry.getAttribute("skinIndex").getX(2)).toBe(0);
    expect(c.source.geometry.getAttribute("position").normalized).toBe(true);
    const dressed = new SkinnedMesh(geometry, c.source.material);
    c.root.add(dressed);
    dressed.bind(c.canonical, new Matrix4());
    c.root.position.set(13, 2, -7);
    c.hand.rotation.z = 0.6;
    c.root.updateMatrixWorld(true);
    for (let vertex = 0; vertex < 3; vertex++) {
      const a = new Vector3().fromBufferAttribute(
        c.source.geometry.getAttribute("position"),
        vertex,
      );
      c.source.localToWorld(c.source.applyBoneTransform(vertex, a));
      const b = new Vector3().fromBufferAttribute(
        geometry.getAttribute("position"),
        vertex,
      );
      dressed.localToWorld(dressed.applyBoneTransform(vertex, b));
      expect(a.distanceTo(b)).toBeLessThan(1e-5);
    }
    geometry.dispose();
  });

  it("rejects a mismatched rest pose instead of stretching clothes onto another rig", () => {
    const c = part();
    const inverse = c.canonical.boneInverses[1];
    if (!inverse) throw new Error("Missing fixture inverse");
    inverse.elements[13] = -1.5;
    expect(() => characterPartGeometry(c.source, c.root, c.canonical)).toThrow(
      "canonical rest pose",
    );
  });

  it("rejects fractional and overflowing labels rather than truncating them into another dye or body region", () => {
    const c = part();
    for (const [name, value] of [
      ["_dye_channel", 1.5],
      ["_surface", 9],
      ["_body_region", 8],
    ] as const) {
      c.source.geometry.setAttribute(
        name,
        new BufferAttribute(new Float32Array(3).fill(value), 1),
      );
      expect(() => characterPartGeometry(c.source, c.root, c.canonical)).toThrow(
        "bounded integer codes",
      );
      c.source.geometry.deleteAttribute(name);
    }
  });
});

it("shares the hem across a stride while leaving the waist, sides and cloth controls alone", () => {
  const skeleton = new Skeleton(
    ["leg1", "panel", "base", "leg-1"].map((name) => {
      const bone = new Bone();
      bone.name = name;
      return bone;
    }),
  );
  const geometry = new BufferGeometry();
  const positions = [
    [0, 0.3, 0],
    [-0.06, 0.3, 0],
    [0.06, 0.3, 0],
    [0, 1, 0],
    [0.24, 0.4, 0],
    [0, 0.3, 0],
    [0, 0.4, 0],
  ];
  const joints = new BufferAttribute(
    new Uint16Array([2, 3, 0, 2, 0, 1, 2].flatMap((joint) => [joint, 0, 0, 0])),
    4,
  );
  const weights = new BufferAttribute(
    new Float32Array(positions.flatMap(() => [1, 0, 0, 0])),
    4,
  );
  const extra = new BufferAttribute(new Float32Array(positions.length * 4), 4);
  extra.setW(6, 0.25);
  weights.setX(6, 0.75);
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(positions.flat()), 3),
  );
  geometry.setAttribute("skinIndex", joints);
  geometry.setAttribute("skinWeight", weights);
  geometry.setAttribute("skinWeight1", extra);
  const used = new Set<number>();
  blendCharacterHem(geometry, skeleton, used);
  expect(used).toEqual(new Set([0, 2, 3]));
  expect([...joints.array.slice(0, 4)]).toEqual([2, 3, 0, 0]);
  expect([...weights.array.slice(0, 4)]).toEqual([0, 0.5, 0.5, 0]);
  expect(weights.getY(1)).toBeGreaterThan(0.5);
  expect(weights.getY(1)).toBeCloseTo(weights.getZ(2));
  expect(weights.getZ(1)).toBeCloseTo(weights.getY(2));
  for (let i = 0; i < 3; i++)
    expect(weights.getX(i) + weights.getY(i) + weights.getZ(i)).toBeCloseTo(1);
  expect([3, 4, 5, 6].map((i) => joints.getX(i))).toEqual([2, 0, 1, 2]);
  expect([3, 4, 5, 6].map((i) => weights.getX(i))).toEqual([1, 1, 1, 0.75]);
});
