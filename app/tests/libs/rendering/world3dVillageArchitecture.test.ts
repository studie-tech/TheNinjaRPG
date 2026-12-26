import { expect, it } from "bun:test";
import { Box3, Group, Mesh, Raycaster, Vector3 } from "three";
import {
  fitVillageRoof,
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
    const point = house.worldToLocal(hit.point);
    expect(point.y).toBeGreaterThan(7.1);
    expect(box.containsPoint(point)).toBeTrue();
    roof?.dispose();
    expect(house.children).toHaveLength(0);
    expect(
      fitVillageRoof(house, "/shrine", box, district, { value: 0 }),
    ).toBeUndefined();
  }
  expect(profiles.size).toBe(9);
  expect(villageArchitecture(0)).toBeUndefined();
});
