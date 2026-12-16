import { describe, expect, it } from "bun:test";
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  MeshStandardMaterial,
  Skeleton,
  SkinnedMesh,
  Vector3,
} from "three";
import { batchCharacterMeshes } from "@/libs/rendering/world3d/characterBatch";

const character = () => {
  const root = new Group(),
    bone = new Bone();
  root.add(bone);
  const skeleton = new Skeleton([bone]),
    material = new MeshStandardMaterial();
  const parts = [0, 1].map((x) => {
    const geometry = new BufferGeometry();
    geometry.setAttribute(
      "position",
      new BufferAttribute(new Float32Array([x, 0, 0, x + 0.5, 0, 0, x, 1, 0]), 3),
    );
    geometry.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(12), 4));
    geometry.setAttribute(
      "skinWeight",
      new BufferAttribute(new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]), 4),
    );
    const mesh = new SkinnedMesh(geometry, material);
    root.add(mesh);
    mesh.bind(skeleton);
    return mesh;
  });
  return { root, bone, skeleton, parts, material };
};

describe("3D character part batching", () => {
  it("preserves posed skinning and translated actor coordinates across merged parts", () => {
    const c = character();
    c.root.position.set(13, 2, -7);
    const batch = batchCharacterMeshes(c.root);
    const merged = batch.meshes[0];
    if (!merged) throw new Error("Expected a merged outfit");
    expect(batch.meshes.length).toBe(1);
    c.bone.rotation.z = 0.6;
    c.root.updateMatrixWorld(true);
    c.skeleton.update();
    for (const [partIndex, source] of c.parts.entries()) {
      for (let vertex = 0; vertex < 3; vertex++) {
        const from = new Vector3().fromBufferAttribute(
          source.geometry.getAttribute("position"),
          vertex,
        );
        source.localToWorld(source.applyBoneTransform(vertex, from));
        const index = partIndex * 3 + vertex;
        const to = new Vector3().fromBufferAttribute(
          merged.geometry.getAttribute("position"),
          index,
        );
        merged.localToWorld(merged.applyBoneTransform(index, to));
        expect(from.distanceTo(to)).toBeLessThan(1e-6);
        const expected = new Vector3()
          .fromBufferAttribute(source.geometry.getAttribute("position"), vertex)
          .applyAxisAngle(new Vector3(0, 0, 1), 0.6)
          .add(c.root.position);
        expect(to.distanceTo(expected)).toBeLessThan(1e-6);
      }
    }
    batch.dispose();
    batch.dispose();
    expect(c.parts.every((part) => part.visible)).toBe(true);
    expect(merged.parent).toBeNull();
    expect(c.parts[0]?.geometry.getAttribute("position").count).toBe(3);
  });

  it("retains the sampling surface when detaching permanent outfit parts", () => {
    const c = character();
    const [fabric, other] = c.parts;
    if (!fabric || !other) throw new Error("Missing test surfaces");
    const batch = batchCharacterMeshes(c.root);
    const detached = batch.detachSources([fabric]);
    expect(detached).toHaveLength(1);
    expect(detached[0]).toBe(other);
    expect(other.parent).toBeNull();
    expect(fabric.parent).toBe(c.root);
    expect(fabric.visible).toBe(false);
    expect(batch.meshes[0]?.geometry.getAttribute("position").count).toBe(6);
    batch.dispose();
    expect(fabric.visible).toBe(true);
    expect(other.parent).toBeNull();
    for (const part of c.parts) part.geometry.dispose();
    c.material.dispose();
    c.skeleton.dispose();
  });

  it("keeps independent materials separate instead of collapsing their dye selection", () => {
    const c = character();
    const second = c.parts[1];
    if (!second) throw new Error("Expected outfit part");
    second.material = new MeshStandardMaterial({ color: "red" });
    const batch = batchCharacterMeshes(c.root);
    expect(batch.meshes.length).toBe(0);
    expect(c.parts.every((part) => part.visible)).toBe(true);
    batch.dispose();
  });
});
