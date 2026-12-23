import { expect, it, vi } from "bun:test";
import {
  DataTexture,
  Mesh,
  PerspectiveCamera,
  Raycaster,
  RepeatWrapping,
  Scene,
  ShaderMaterial,
  Vector3,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { buildWorldRoadLayout } from "@/libs/rendering/world3d/roadLayout";
import models from "@/libs/rendering/world3d/scenery.json";
import { worldSceneryLayout } from "@/libs/rendering/world3d/sceneryLayout";
import { createSectorSky } from "@/libs/rendering/world3d/sky";
import structures from "@/libs/rendering/world3d/structures.json";
import {
  buildWorldTerrain,
  sectorGroundPoint,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { isWinterLandscape } from "@/libs/rendering/world3d/winterLandscape";
import { createWinterQuay } from "@/libs/rendering/world3d/winterQuay";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { compile } from "../../setup/standardShader";

it("keeps a cold coastal settlement's reclaimed pads snowy without changing the map", () => {
  const grid = createHexGrid(40, 5, 1, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(tile.col === 0 ? "ice" : "dessert");
    tile.battleBiome = tile.col === 0 ? "ice" : "ocean";
    tile.level = 0.5;
    tile.terrace = 0;
    return tile;
  });
  const tile = grid.toArray()[3]!,
    authored = tile.spec;
  expect(isWinterLandscape(grid)).toBe(true);
  const height = worldGroundHeight(tile),
    data = buildWorldTerrain(grid);
  const index = data.solid.tileIndices.indexOf(3);
  expect(data.solid.colours[9 * index + 2]).toBeGreaterThan(0.5);
  expect(tile.spec).toBe(authored);
  expect(worldGroundHeight(tile)).toBe(height);
  grid.toArray()[0]!.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
  expect(isWinterLandscape(grid)).toBe(false);
  const warm = buildWorldTerrain(grid);
  expect(warm.solid.colours[9 * warm.solid.tileIndices.indexOf(3) + 2]).toBeLessThan(
    0.4,
  );
});

it("leaves bare ice between paved thresholds while preserving route nodes", async () => {
  const grid = createHexGrid(40, 3, 1, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(tile.col === 1 ? "ice" : "snow");
    tile.terrace = 0;
    return tile;
  });
  const nodes = new Set(["0,0", "1,0", "2,0"]);
  const data = await buildWorldRoadLayout(grid, nodes, 296);
  expect(data.positions.length).toBeGreaterThan(0);
  for (let i = 0; i < data.indices.length; i += 3) {
    const centroid = (axis: number) =>
      [0, 1, 2].reduce(
        (total, j) => total + data.positions[data.indices[i + j]! * 3 + axis]!,
        0,
      ) / 3;
    const x = centroid(0),
      z = centroid(2);
    const tile = grid.pointToHex(sectorGroundPoint({ x, z }, grid.hexPrototype.width));
    expect(tile.spec?.key).toBe("snow");
  }
  expect(nodes.size).toBe(3);
});

it("grounds new trees and understory on the dry corners of occupied pads even in a wilderness zone", () => {
  const coordinates = [
    [3, 3],
    [8, 3],
    [13, 3],
    [3, 9],
    [8, 9],
    [13, 9],
  ] as const;
  const grid = createHexGrid(40, 18, 14, { x: 0, y: 0 }).map((tile) => {
    const pad = coordinates.some(
      ([x, y]) => Math.abs(tile.row - y) <= 1 && Math.abs(tile.col - x) <= 1,
    );
    tile.hasStructure = pad;
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(pad ? "snow" : "ice");
    tile.battleBiome = "ice";
    tile.zone = "wilderness";
    tile.terrace = 0;
    return tile;
  });
  const sites = coordinates.map(([col, row], i) => {
    const tile = grid.getHex({ col, row })!;
    return {
      point: { ...worldGroundPoint(tile, tile.width), y: 0 },
      yaw: 0,
      structureIds: [String(i)],
      definition: structures.structures["horizon/academy"],
    };
  });
  const roads = getVillageRoadLayout(
    grid,
    new Set(coordinates.map(([x, y]) => `${x},${y}`)),
  );
  const { groups } = worldSceneryLayout([], grid, models, {
    sector: 296,
    sites,
    roads,
    walls: new Set(),
    anchors: [],
  });
  expect([...groups.keys()].some((id) => id.startsWith("tree.snow.pine"))).toBe(true);
  for (const [id, group] of groups) {
    for (const { elements: m } of group.matrices) {
      const tile = grid.pointToHex(
        sectorGroundPoint({ x: m[12], z: m[14] }, grid.hexPrototype.width),
      );
      expect(tile.spec?.key, id).toBe("snow");
    }
  }
});

const winterLanding = () =>
  createHexGrid(40, 3, 3, { x: 0, y: 0 }).map((tile) => {
    const pad = tile.col === 1 && tile.row === 1;
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(
      pad ? "snow" : tile.col === 0 ? "ocean" : "ice",
    );
    tile.hasStructure = pad;
    tile.terrace = 0;
    tile.level = 0.5;
    return tile;
  });

it("opens only the crossed quay edge at a diagonal bridge landing", () => {
  const grid = winterLanding();
  const roads = new Set(["0,1", "1,1"]);
  const { quay } = buildWorldTerrain(grid, roads);
  expect(quay).toHaveLength(5);
  const [a, b] = getVillageRoadLayout(grid, roads).nodes.map((node) =>
    worldGroundPoint(node.tile, node.tile.width),
  );
  expect(
    quay.some(
      (edge) =>
        Math.hypot(
          edge.a.x + edge.b.x - a!.x - b!.x,
          edge.a.z + edge.b.z - a!.z - b!.z,
        ) < 0.001,
    ),
  ).toBeFalse();
});

it("continues a single decorative quay around a snow pad without intercepting terrain picks", () => {
  const grid = winterLanding();
  const { quay } = buildWorldTerrain(grid);
  expect(quay).toHaveLength(6);
  const mesh = createWinterQuay(quay);
  if (!mesh) throw new Error("Missing winter border");
  const p = mesh.geometry.getAttribute("position");
  expect(p.count).toBe(60);
  const uv = mesh.geometry.getAttribute("uv");
  const reversed = createWinterQuay([...quay].reverse())!;
  const reversedUv = reversed.geometry.getAttribute("uv");
  const offsets = new Set<number>();
  for (const [i, { a, b, centre }] of quay.entries()) {
    const n = i * 10;
    offsets.add(uv.getX(n));
    expect(uv.getX(n)).toBe(reversedUv.getX((quay.length - i - 1) * 10));
    expect([3, 4, 5]).toContain(uv.getX(n + 1) - uv.getX(n));
    const dx = (a.x + b.x) * 0.5 - centre.x,
      dz = (a.z + b.z) * 0.5 - centre.z;
    for (const j of [6, 8]) {
      const normalDistance =
        ((p.getX(n + j) - a.x) * dx + (p.getZ(n + j) - a.z) * dz) / Math.hypot(dx, dz);
      expect(normalDistance).toBeGreaterThan(0.01);
      expect(normalDistance).toBeLessThan(0.02);
    }
  }
  expect(offsets.size).toBe(6);
  reversed.geometry.dispose();
  reversed.material.dispose();
  expect(mesh.geometry.index?.count).toBe(144);
  expect(mesh.geometry.getAttribute("normal").getY(2)).toBeGreaterThan(0.7);
  const ray = new Raycaster(
    new Vector3(p.getX(2), 10, p.getZ(2)),
    new Vector3(0, -1, 0),
  );
  expect(ray.intersectObject(mesh)).toHaveLength(0);
  mesh.geometry.dispose();
  mesh.material.dispose();
});

it("lights filtered quay powder with the scene grain and existing shadow pass", () => {
  const mesh = createWinterQuay(buildWorldTerrain(winterLanding()).quay)!;
  const source = mesh.material;
  const release = configureWorldCloudMaterials(mesh);
  try {
    const shader = compile(mesh.material);
    expect(shader.uniforms.worldHigh?.value).toBeFalse();
    expect(
      shader.fragmentShader.match(/texture2D\(worldTerrainSurface,/g),
    ).toHaveLength(2);
    expect(shader.fragmentShader).toContain("if (worldHigh && closeStone)");
    expect(shader.fragmentShader).toContain("dFdx(vWorldCloudPosition)");
    expect(shader.fragmentShader).toContain("worldCloudLight()");
  } finally {
    release();
    source.dispose();
    mesh.geometry.dispose();
  }
});

it("supports a rotated wall over recessed water without paving adjacent level ice", () => {
  const grid = winterLanding();
  const { quay } = buildWorldTerrain(grid);
  const doorway = grid.getHex({ col: 1, row: 1 })!;
  const point = {
    ...worldGroundPoint(doorway, doorway.width),
    y: worldGroundHeight(doorway),
  };
  const site = {
    point,
    structureIds: ["academy"],
    definition: structures.structures["horizon/academy"],
  };
  for (const [col, supported] of [
    [0, true],
    [2, false],
  ] as const) {
    const tile = grid.getHex({ col, row: 1 })!;
    const { x, z } = worldGroundPoint(tile, tile.width);
    const yaw = Math.atan2(point.x - x, point.z - z);
    const mesh = createWinterQuay(quay, [{ ...site, yaw }])!;
    const down = new Raycaster(new Vector3(x, 2, z), new Vector3(0, -1, 0));
    // Inspect the surface itself without changing decorative hit testing.
    const drawn = new Mesh(mesh.geometry, mesh.material);
    const top = down.intersectObject(drawn)[0];
    expect(!!top).toBe(supported);
    if (top) expect(top.point.y).toBeGreaterThan(point.y);
    expect(down.intersectObject(mesh)).toHaveLength(0);
    expect(worldGroundHeight(tile)).toBe(supported ? -0.18 : 0);
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("blends the horizon between snowy and sandy sectors and releases its shared profile", () => {
  const grid = (key: string) =>
    createHexGrid(40, 3, 2, { x: 0, y: 0 }).map((tile) => {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get(key);
      tile.battleBiome = key === "dessert" ? "dessert" : "snow";
      return tile;
    });
  const scene = new Scene(),
    owner = new AbortController(),
    camera = new PerspectiveCamera();
  const sky = createSectorSky(scene, owner.signal),
    sun = worldSunlight();
  const ice = grid("ice"),
    sand = grid("dessert");
  sky(camera, sun, undefined, 1, "low", ice);
  const mesh = scene.getObjectByName("sector-sky");
  if (!(mesh instanceof Mesh && mesh.material instanceof ShaderMaterial))
    throw new Error("Missing skyline");
  const uniforms = mesh.material.uniforms;
  const profile = uniforms.skyline?.value;
  if (!(profile instanceof DataTexture)) throw new Error("Missing ridge profile");
  const disposed = vi.spyOn(profile, "dispose");
  expect(profile.wrapS).toBe(RepeatWrapping);
  expect(profile.image.data?.byteLength).toBeLessThanOrEqual(8192);
  expect(uniforms.quality?.value).toBe(0);
  expect(uniforms.snowline?.value).toBe(0);
  sky(camera, sun, undefined, 1.1, "high", sand);
  expect(uniforms.arid?.value).toBeGreaterThan(0);
  expect(uniforms.arid?.value).toBeLessThan(1);
  sky(camera, sun, undefined, 2, "high", sand);
  expect(uniforms.arid?.value).toBe(1);
  expect(uniforms.quality?.value).toBe(2);
  sky(camera, sun, undefined, 0, "balanced", ice);
  expect(uniforms.arid?.value).toBe(0);
  expect(uniforms.skyline?.value).toBe(profile);
  owner.abort();
  expect(disposed).toHaveBeenCalledTimes(1);
  expect(scene.children).toHaveLength(0);
});
