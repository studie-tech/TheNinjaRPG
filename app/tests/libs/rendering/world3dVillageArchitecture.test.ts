import { expect, it } from "bun:test";
import {
  Box3,
  Frustum,
  Group,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  Vector3,
} from "three";
import {
  fitVillageRoof,
  horizonIslets,
  villageArchitecture,
} from "@/libs/rendering/world3d/villageArchitecture";
import { WORLD_LANDMARKS } from "@/libs/sector-map/landmarks";

it("keeps local roof contact and culling bounds aligned after rotating a village building", () => {
  const profiles = new Set<string>();
  for (const { sector, name } of WORLD_LANDMARKS) {
    const district = villageArchitecture(sector);
    if (!district) continue;
    profiles.add(district.tower);
    const house = new Group();
    house.position.set(13, 0, -29);
    house.rotation.y = Math.PI / 3;
    house.scale.y = 1.12;
    house.updateMatrixWorld();
    const box = new Box3(new Vector3(-3.8, 0, -3.1), new Vector3(3.8, 7.1, 4.1));
    const route = name === "Wake Island" ? "/adminbuilding" : "/academy";
    const roof = fitVillageRoof(house, route, box, district, { value: 0 });
    const mesh = house.children[0];
    if (!(mesh instanceof Mesh)) throw new Error(name);
    expect(mesh.castShadow).toBeTrue();
    expect(mesh.geometry.index.count / 3).toBeLessThan(1500);
    expect(box.min.toArray()).toEqual([-3.8, 0, -3.1]);
    expect(box.max.x).toBe(3.8);
    expect(box.max.z).toBe(4.1);
    house.updateMatrixWorld();
    const origin = house.localToWorld(new Vector3(0.35, box.max.y + 1, 0.16));
    const hit = new Raycaster(origin, new Vector3(0, -1, 0)).intersectObject(house)[0];
    if (!hit) throw new Error(name);
    const point = house.worldToLocal(hit.point.clone());
    expect(point.y).toBeGreaterThan(7.1);
    expect(box.containsPoint(point)).toBeTrue();
    if (!roof) throw new Error(name);
    const close = mesh.geometry.drawRange.count;
    roof.updateDetail(() => 12);
    const distant = mesh.geometry.drawRange.count;
    expect(distant).toBeLessThan(close / 2);
    const landing = new Raycaster(origin, new Vector3(0, -1, 0)).intersectObject(
      house,
    )[0];
    expect(landing?.point.y).toBeCloseTo(hit.point.y, 5);
    expect(mesh.geometry.drawRange.count).toBe(distant);
    roof.updateDetail(() => 21);
    expect(mesh.geometry.drawRange.count).toBe(distant);
    roof.updateDetail(() => 40);
    expect(mesh.geometry.drawRange.count).toBe(close);
    roof.dispose();
    expect(house.children).toHaveLength(0);
    expect(
      fitVillageRoof(house, "/shrine", box, district, { value: 0 }),
    ).toBeUndefined();
  }
  expect(profiles.size).toBe(9);
  expect(villageArchitecture(0)).toBeUndefined();
});

it("reduces the floating outposts independently in the sector's world frame", () => {
  const village = villageArchitecture(301);
  if (!village) throw new Error("Missing Horizon");
  const sector = new Group();
  sector.position.x = 100;
  sector.updateMatrixWorld();
  const sky = horizonIslets(sector, village, { value: 1 });
  expect(sector.children).toHaveLength(1);
  const mesh = sector.children[0];
  if (!(mesh instanceof Mesh)) throw new Error("Missing outposts");
  const close = mesh.geometry.drawRange.count;
  sky.updateDetail((point) => (point.x < 130 ? 40 : 8));
  const mixed = mesh.geometry.drawRange.count;
  sky.updateDetail(() => 8);
  const far = mesh.geometry.drawRange.count;
  expect(far).toBeLessThan(mixed);
  expect(mixed).toBeLessThan(close);
  expect(far / 3).toBeLessThan(1000);
  // Turning past the camera plane must not promote a distant, invisible island.
  const camera = new PerspectiveCamera(60, 1, 0.1, 200);
  const view = new Frustum().setFromProjectionMatrix(camera.projectionMatrix);
  sky.updateDetail(() => 100, view);
  expect(mesh.geometry.drawRange.count).toBe(far);
  camera.position.set(140, 24, 30);
  camera.updateMatrixWorld();
  view.setFromProjectionMatrix(
    camera.projectionMatrix.clone().multiply(camera.matrixWorldInverse),
  );
  sky.updateDetail(() => 100, view);
  expect(mesh.geometry.drawRange.count).toBe(close);
  sky.dispose();
  expect(sector.children).toHaveLength(0);
});
