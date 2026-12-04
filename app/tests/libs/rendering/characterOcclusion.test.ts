import { expect, it, vi } from "bun:test";
import {
  Bone,
  BoxGeometry,
  GreaterDepth,
  Group,
  Mesh,
  MeshBasicMaterial,
  Skeleton,
  SkinnedMesh,
} from "three";
import { createCharacterOcclusion } from "@/libs/rendering/world3d/characterOcclusion";

it("shares the current physical rig and equipment, updates world transforms and releases only its own materials", () => {
  const actor = new Group(),
    bone = new Bone(),
    geometry = new BoxGeometry(),
    material = new MeshBasicMaterial(),
    skin = new SkinnedMesh(geometry, material),
    weapon = new Mesh(geometry, material);
  actor.add(bone, skin);
  bone.add(weapon);
  actor.updateMatrixWorld(true);
  const skeleton = new Skeleton([bone]);
  skin.bind(skeleton);
  actor.position.set(1, 2, 3);
  weapon.position.x = 2;
  const sourceGeometry = vi.spyOn(geometry, "dispose"),
    sourceMaterial = vi.spyOn(material, "dispose"),
    sourceSkeleton = vi.spyOn(skeleton, "dispose"),
    highlight = createCharacterOcclusion(actor);
  highlight.render();
  expect(highlight.container.children).toHaveLength(2);
  const ghost = highlight.container.children.find(
    (part) => part instanceof SkinnedMesh,
  ) as SkinnedMesh;
  expect(ghost.skeleton).toBe(skeleton);
  expect(ghost.geometry).toBe(geometry);
  expect(ghost.matrix.elements[12]).toBe(1);
  expect(ghost.material).not.toBe(material);
  expect((ghost.material as MeshBasicMaterial).depthFunc).toBe(GreaterDepth);
  const ghostMaterial = vi.spyOn(ghost.material as MeshBasicMaterial, "dispose");
  weapon.visible = false;
  actor.position.x = 4;
  highlight.render();
  expect(highlight.container.children).toHaveLength(1);
  expect(weapon.renderOrder).toBe(0);
  expect(material.stencilWrite).toBe(true);
  expect(ghost.matrix.elements[12]).toBe(4);
  highlight.dispose();
  highlight.dispose();
  expect(ghostMaterial).toHaveBeenCalledTimes(1);
  expect(sourceGeometry).not.toHaveBeenCalled();
  expect(sourceMaterial).not.toHaveBeenCalled();
  expect(sourceSkeleton).not.toHaveBeenCalled();
  expect(material.stencilWrite).toBe(false);
  expect(skin.renderOrder).toBe(0);
  vi.restoreAllMocks();
  geometry.dispose();
  material.dispose();
  skeleton.dispose();
});
