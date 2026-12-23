import { expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Vector3,
} from "three";
import {
  createSectorVisibility,
  placeTravelSector,
} from "@/libs/rendering/world3d/sectorVisibility";
import { createWorldShadowBounds } from "@/libs/rendering/world3d/shadowBounds";

it("reuses rigid shadow bounds while a sector moves in and out of view", () => {
  const scene = new Scene();
  const sector = new Group();
  const rock = new Mesh(new BoxGeometry(2, 2, 2));
  rock.castShadow = true;
  rock.position.set(1, 2, 3);
  sector.add(rock);
  scene.add(sector);
  const measure = createWorldShadowBounds();
  const bounds = placeTravelSector(sector, new Vector3(30, 0, -8));
  const traverse = vi.spyOn(rock, "traverseVisible");
  expect(measure(scene).min.toArray()).toEqual([30, 1, -6]);
  placeTravelSector(sector, new Vector3(-10, 0, 4), bounds);
  expect(measure(scene).max.toArray()).toEqual([-8, 3, 8]);
  expect(measure(scene, true).isEmpty()).toBeTrue();
  sector.visible = false;
  expect(measure(scene).isEmpty()).toBeTrue();
  expect(traverse).not.toHaveBeenCalled();
});

it("keeps static transforms across updates, including authored matrices and sector recentering", () => {
  const scene = new Scene(),
    sector = new Group(),
    moving = new Group();
  scene.matrixAutoUpdate = false;
  scene.add(sector, moving);
  const object = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
  object.matrixAutoUpdate = false;
  object.matrix.makeTranslation(0, 3, 0);
  sector.add(object);
  const bounds = placeTravelSector(sector, new Vector3(30, 0, -8));
  expect(bounds.containsPoint(new Vector3(0, 3, 0))).toBeTrue();
  expect(object.getWorldPosition(new Vector3()).toArray()).toEqual([30, 3, -8]);
  const update = vi.spyOn(object, "updateMatrixWorld");
  moving.position.x = 9;
  scene.updateMatrixWorld();
  expect(update).not.toHaveBeenCalled();
  expect(moving.matrixWorld.elements[12]).toBe(9);
  expect(object.matrixWorld.elements[13]).toBe(3);
  placeTravelSector(sector, new Vector3(11, 0, 12), bounds);
  expect(object.matrixWorld.elements[12]).toBe(11);
  expect(object.matrixWorld.elements[14]).toBe(12);
  scene.position.x = 4;
  scene.updateMatrix();
  scene.updateMatrixWorld();
  expect(object.matrixWorld.elements[12]).toBe(15);
  scene.updateMatrixWorld(true);
  expect(update).toHaveBeenCalledTimes(3);
  update.mockRestore();
});

it("tests the complete sector before instance compaction and restores visibility between passes", () => {
  const sector = new Group();
  const trees = new InstancedMesh(new BoxGeometry(), new MeshBasicMaterial(), 2);
  trees.setMatrixAt(1, new Matrix4().makeTranslation(-20, 0, 0));
  sector.add(trees);
  const bounds = placeTravelSector(sector, new Vector3(20, 0, -8));
  trees.count = 1;
  const camera = new PerspectiveCamera(50, 1, 0.1, 100),
    light = new OrthographicCamera(-2, 2, 2, -2, 0.1, 100);
  const pass = createSectorVisibility();
  pass.begin(camera);
  expect(pass.include(sector, bounds)).toBeTrue();
  placeTravelSector(sector, new Vector3(50, 0, -8), bounds);
  pass.begin(camera);
  expect(pass.include(sector, bounds)).toBeFalse();
  expect(sector.visible).toBeFalse();
  light.position.x = 30;
  light.updateMatrixWorld();
  pass.begin(camera, light);
  expect(pass.include(sector, bounds)).toBeTrue();
  camera.userData.worldReflection = true;
  pass.begin(camera, light);
  expect(pass.include(sector, bounds)).toBeFalse();
  pass.restore();
  expect(sector.visible).toBeTrue();
  sector.visible = false;
  pass.begin(camera);
  pass.include(sector, bounds);
  pass.restore();
  expect(sector.visible).toBeFalse();
});
