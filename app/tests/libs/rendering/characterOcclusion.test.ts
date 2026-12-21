import { expect, it, vi } from "bun:test";
import {
  BackSide,
  Bone,
  BoxGeometry,
  Group,
  IncrementStencilOp,
  KeepStencilOp,
  Mesh,
  MeshBasicMaterial,
  NotEqualStencilFunc,
  ReplaceStencilOp,
  Skeleton,
  SkinnedMesh,
} from "three";
import {
  characterStencilClear,
  createCharacterOcclusion,
  markCharacterForeground,
} from "@/libs/rendering/world3d/characterOcclusion";

it("keeps background, grass and visible player samples clear through overlapping clothing", () => {
  const actor = new Group(),
    geometry = new BoxGeometry(),
    player = new MeshBasicMaterial(),
    grass = new MeshBasicMaterial();
  markCharacterForeground(grass);
  actor.add(new Mesh(geometry, player));
  const mask = createCharacterOcclusion(actor);
  mask.render();
  const volume = mask.container.children[0] as Mesh<BoxGeometry, MeshBasicMaterial>;
  const paint = volume.material;
  expect(paint.side).toBe(BackSide);
  expect(paint.depthTest).toBeFalse();
  expect(paint.depthWrite).toBeFalse();
  expect(paint.stencilFunc).toBe(NotEqualStencilFunc);
  expect(paint.stencilZPass).toBe(KeepStencilOp);
  expect(player.stencilZFail).toBe(IncrementStencilOp);
  expect(player.stencilZPass).toBe(ReplaceStencilOp);
  expect(grass.stencilZFail).toBe(KeepStencilOp);
  const reveals = (value: number) =>
    (value & paint.stencilFuncMask) !== (paint.stencilRef & paint.stencilFuncMask);
  expect(reveals(characterStencilClear)).toBeFalse();
  expect(reveals(player.stencilRef)).toBeFalse();
  expect(reveals(grass.stencilRef)).toBeFalse();
  for (let n = 1; n <= 64; n++) {
    expect(reveals(characterStencilClear + n)).toBeTrue();
    expect(reveals(Math.min(255, player.stencilRef + n))).toBeFalse();
  }
  mask.dispose();
  geometry.dispose();
  player.dispose();
  grass.dispose();
});

it("resolves one volume per traveller and restores materials when layers change", () => {
  const actor = new Group(),
    bone = new Bone(),
    geometry = new BoxGeometry(),
    material = new MeshBasicMaterial(),
    trim = new MeshBasicMaterial(),
    skin = new SkinnedMesh(geometry, material),
    weapon = new Mesh(geometry, [material, trim]);
  actor.add(bone, skin);
  bone.add(weapon);
  actor.updateMatrixWorld(true);
  const skeleton = new Skeleton([bone]);
  skin.bind(skeleton);
  actor.position.set(1, 2, 3);
  const sourceGeometry = vi.spyOn(geometry, "dispose"),
    sourceMaterial = vi.spyOn(material, "dispose"),
    sourceSkeleton = vi.spyOn(skeleton, "dispose"),
    highlight = createCharacterOcclusion(actor);
  highlight.render();
  expect(highlight.container.children).toHaveLength(1);
  const volume = highlight.container.children[0] as Mesh<
    BoxGeometry,
    MeshBasicMaterial
  >;
  const release = vi.spyOn(volume.geometry, "dispose");
  expect(volume.geometry.index?.count).toBe(36);
  expect(highlight.container.matrix.elements[12]).toBe(1);
  expect(trim.stencilZFail).toBe(IncrementStencilOp);
  weapon.layers.disableAll();
  highlight.render();
  expect(weapon.renderOrder).toBe(0);
  expect(trim.stencilZFail).toBe(KeepStencilOp);
  expect(material.stencilWrite).toBeTrue();
  skin.visible = false;
  highlight.render();
  expect(volume.visible).toBeFalse();
  expect(material.stencilWrite).toBeFalse();
  weapon.layers.enable(0);
  actor.position.x = 4;
  highlight.render();
  expect(highlight.container.matrix.elements[12]).toBe(4);
  expect(highlight.container.children).toEqual([volume]);
  expect(volume.visible).toBeTrue();
  highlight.dispose();
  highlight.dispose();
  expect(release).toHaveBeenCalledTimes(1);
  expect(sourceGeometry).not.toHaveBeenCalled();
  expect(sourceMaterial).not.toHaveBeenCalled();
  expect(sourceSkeleton).not.toHaveBeenCalled();
  expect(material.stencilWrite).toBe(false);
  expect(trim.stencilZFail).toBe(KeepStencilOp);
  expect(weapon.renderOrder).toBe(0);
  vi.restoreAllMocks();
  geometry.dispose();
  material.dispose();
  trim.dispose();
  skeleton.dispose();
});
