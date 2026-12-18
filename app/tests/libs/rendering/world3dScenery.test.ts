import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
} from "three";
import { SB_PROP_ART } from "@/drizzle/constants";
import { createHexGrid } from "@/libs/hexgrid";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import * as media from "@/libs/rendering/world3d/modelMedia";
import { createWorldScenery } from "@/libs/rendering/world3d/scenery";
import published from "@/libs/rendering/world3d/scenery.json";
import * as layout from "@/libs/rendering/world3d/sceneryLayout";
import {
  type WorldSceneryCatalog,
  worldSceneryLayout,
} from "@/libs/rendering/world3d/sceneryLayout";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createTreeTrunks } from "@/libs/rendering/world3d/treeTrunks";
import { WORLD_ASSET_SOURCES } from "@/libs/rendering/worldAssetSources";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { deferred } from "../../setup/deferred";

const ground = () =>
  createHexGrid(40, 4, 4, { x: 137, y: -93 }).map((tile) => {
    tile.terrace = 2;
    return tile;
  });
const reference = {
  url: "https://uploadthing.b-cdn.net/f/test-scenery",
  sha256: "a".repeat(64),
  bytes: 10,
  decodedBytes: 20,
};
const catalog = (): WorldSceneryCatalog => ({
  version: 1,
  sources: [
    {
      image: WORLD_ASSET_SOURCES["/world-art/woodland-village.webp"]!.image,
      frame: { x: 1, y: 2, width: 3, height: 4 },
      profile: "tree",
    },
  ],
  models: { tree: { media: reference, displayHeight: 2, randomRotation: true } },
});
const description = (
  patch: Partial<WorldSpriteDescription> = {},
): WorldSpriteDescription => ({
  id: "oak",
  kind: "decoration",
  image: "/world-art/woodland-village.webp",
  frame: { x: 1, y: 2, width: 3, height: 4 },
  x: 0,
  y: 0,
  groundY: 0,
  size: 10,
  ...patch,
});
afterEach(() => vi.restoreAllMocks());

describe("physical scenery layout", () => {
  it("keeps every published frame bound to its intended scenery model", () => {
    const grid = ground();
    const tile = grid.toArray()[0]!;
    const catalog: WorldSceneryCatalog = published;
    for (const source of catalog.sources) {
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get(
        source.profile.startsWith("ice.floe-") ? "ocean" : "ground",
      );
      const sprite = description({
        image: source.image,
        frame: source.frame,
        x: tile.x,
        groundY: tile.y,
      });
      const result = worldSceneryLayout([sprite], grid, catalog);
      expect(result.missingAssets).toBe(0);
      const group = result.groups.get(source.profile);
      expect(group?.definition).toBe(catalog.models[source.profile]);
      expect(group?.matrices).toHaveLength(1);
    }
  });

  it("keeps ice floes off solid ground", () => {
    const grid = ground(),
      tile = grid.toArray()[0]!;
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
    const source = published.sources.find((entry) =>
      entry.profile.startsWith("ice.floe-"),
    )!;
    const sprite = description({
      image: source.image,
      frame: source.frame,
      x: tile.x,
      groundY: tile.y,
    });
    const result = worldSceneryLayout([sprite], grid, published);
    expect(result.missingAssets).toBe(0);
    expect(result.groups.size).toBe(0);
  });

  it("resolves every static camp prop through its exact artwork identity", () => {
    const grid = ground(),
      tile = grid.toArray()[0]!;
    const props = Object.entries(SB_PROP_ART).filter(
      ([id]) => !id.startsWith("hound-"),
    );
    const result = worldSceneryLayout(
      props.map(([id, art]) =>
        description({
          id,
          image: art.url,
          frame: undefined,
          x: tile.x,
          groundY: tile.y,
          size: tile.height,
        }),
      ),
      grid,
      published,
    );
    expect(result.missingAssets).toBe(0);
    expect(result.groups.size).toBe(props.length);
    for (const [profile, { definition, matrices }] of result.groups) {
      expect(profile.startsWith("camp.")).toBe(true);
      expect(matrices).toHaveLength(1);
      expect(new Vector3().setFromMatrixScale(matrices[0]!).x).toBeGreaterThan(0);
      expect(definition.media.url.startsWith("https://uploadthing.b-cdn.net/f/")).toBe(
        true,
      );
      expect(definition.media.sha256).toMatch(/^[a-f0-9]{64}$/);
    }
  });
  it("keeps authored ground offsets and raised contacts independent of the sprite's painted anchor", () => {
    const grid = ground(),
      tile = grid.toArray()[5]!;
    const contact = { x: tile.x + 0.2 * tile.width, y: tile.y - 0.05 * tile.height };
    const result = worldSceneryLayout(
      [description({ groundPoint: contact, groundY: tile.y + 100 })],
      grid,
      catalog(),
    );
    expect(result.missingAssets).toBe(0);
    const matrix = result.groups.get("tree")!.matrices[0]!;
    const at = new Vector3().setFromMatrixPosition(matrix),
      expected = worldGroundPoint(contact, tile.width);
    expect(at.toArray()).toEqual([expected.x, worldGroundHeight(tile), expected.z]);
    for (const scale of new Vector3().setFromMatrixScale(matrix).toArray())
      expect(scale).toBeCloseTo(0.5, 12);
  });
  it("matches CDN aliases and exact source frames while leaving edited artwork unresolved", () => {
    const grid = ground(),
      tile = grid.toArray()[0]!;
    const base = description({ x: tile.x, groundY: tile.y });
    const url = WORLD_ASSET_SOURCES["/world-art/woodland-village.webp"]!.image.replace(
      "ui0arpl8sm.ufs.sh",
      "uploadthing.b-cdn.net",
    );
    const result = worldSceneryLayout(
      [
        base,
        { ...base, id: "alias", image: `${url}?width=256` },
        { ...base, id: "edit", image: "https://example.com/custom.webp" },
        { ...base, id: "crop", frame: { ...base.frame!, width: 9 } },
        { ...base, id: "building", kind: "structure" },
      ],
      grid,
      catalog(),
    );
    expect(result.groups.get("tree")?.matrices).toHaveLength(2);
    expect(result.missingAssets).toBe(2);
  });
  it("uses stable natural rotations and calibrated projected extents for flat scenery", () => {
    const grid = ground(),
      tile = grid.toArray()[0]!,
      definitions = catalog();
    const source = description({ x: tile.x, groundY: tile.y });
    const first = worldSceneryLayout([source], grid, definitions).groups.get("tree")!
      .matrices[0]!;
    const second = worldSceneryLayout([source], grid, definitions).groups.get("tree")!
      .matrices[0]!;
    expect(first.elements).toEqual(second.elements);
    expect(first.elements).not.toEqual(
      worldSceneryLayout([{ ...source, id: "other" }], grid, definitions).groups.get(
        "tree",
      )!.matrices[0]!.elements,
    );
    definitions.models.tree!.displayHeight = 0;
    expect(worldSceneryLayout([source], grid, definitions).missingAssets).toBe(1);
  });
  it("keeps destination artwork facing forward with separate owners and excludes its overlay pins", () => {
    const grid = ground(),
      tile = grid.toArray()[0]!,
      base = description({ x: tile.x, groundY: tile.y }),
      result = worldSceneryLayout(
        [
          base,
          {
            ...base,
            id: "location:first",
            kind: "questStructure",
            locationId: "first",
          },
          {
            ...base,
            id: "location:second",
            kind: "questStructure",
            locationId: "second",
          },
          {
            ...base,
            id: "location-pin:first",
            kind: "questStructure",
            locationId: "first",
            image: "https://example.com/pin.webp",
          },
        ],
        grid,
        catalog(),
      );
    expect(result.missingAssets).toBe(0);
    expect(result.groups.size).toBe(3);
    expect(result.groups.get("tree")?.locationId).toBeUndefined();
    for (const id of ["first", "second"]) {
      const owner = [...result.groups.values()].find(
        (group) => group.locationId === id,
      )!;
      expect(owner.matrices).toHaveLength(1);
      expect(
        new Vector3(0, 0, 1).transformDirection(owner.matrices[0]!).toArray(),
      ).toEqual([0, 0, 1]);
    }
    expect(
      worldSceneryLayout(
        [
          {
            ...base,
            id: "location:changed",
            kind: "questStructure",
            locationId: "changed",
            image: "https://example.com/changed.webp",
          },
        ],
        grid,
        catalog(),
      ).missingAssets,
    ).toBe(1);
  });
});

const sourceModel = () => {
  const scene = new Group(),
    geometry = new BoxGeometry(1, 2, 1),
    material = new MeshStandardMaterial();
  scene.add(new Mesh(geometry, material));
  return { scene, geometry, material };
};
it("keeps each destination clickable when shared artwork is split into spatial instance cells", async () => {
  const grid = ground(),
    tiles = [grid.toArray()[0]!, grid.toArray()[15]!, grid.toArray()[7]!],
    result = worldSceneryLayout(
      tiles.map((tile, index) =>
        description({
          id: index < 2 ? `location:${index}` : "decoration",
          kind: index < 2 ? "questStructure" : "decoration",
          locationId: index < 2 ? String(index) : undefined,
          x: tile.x,
          groundY: tile.y,
        }),
      ),
      grid,
      catalog(),
    );
  vi.spyOn(layout, "worldSceneryLayout").mockReturnValue(result);
  const source = sourceModel(),
    release = vi.fn();
  vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
    resource: Promise.resolve({ scene: source.scene }) as ReturnType<
      typeof media.acquireModelMedia
    >["resource"],
    release,
  }));
  const scenery = await createWorldScenery(
    [],
    grid,
    new AbortController().signal,
    0.01,
  );
  scenery.container.updateMatrixWorld(true);
  for (const [index, tile] of tiles.entries()) {
    const point = worldGroundPoint(tile, tile.width),
      ray = new Raycaster(
        new Vector3(point.x, worldGroundHeight(tile) + 10, point.z),
        new Vector3(0, -1, 0),
      ),
      hit = ray.intersectObject(scenery.container, true)[0];
    expect(hit).toBeDefined();
    let owner: string | undefined;
    for (let node = hit?.object; node; node = node.parent ?? undefined)
      owner ??= node.userData.locationId;
    expect(owner).toBe(index < 2 ? String(index) : undefined);
  }
  expect(scenery.missingAssets).toBe(0);
  scenery.dispose();
  expect(release).toHaveBeenCalledTimes(3);
  source.geometry.dispose();
  source.material.dispose();
});
it("releases active and pending leases on cancellation without disposing shared source geometry", async () => {
  const definitions = catalog(),
    grid = ground(),
    tile = grid.toArray()[0]!;
  const result = worldSceneryLayout(
    [description({ x: tile.x, groundY: tile.y })],
    grid,
    definitions,
  );
  result.groups.set("second", { ...result.groups.get("tree")! });
  vi.spyOn(layout, "worldSceneryLayout").mockReturnValue(result);
  const source = sourceModel(),
    held = deferred<{ scene: Group }>(),
    releases = [vi.fn(), vi.fn()];
  let calls = 0;
  vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
    resource: (calls
      ? held.promise
      : Promise.resolve({ scene: source.scene })) as ReturnType<
      typeof media.acquireModelMedia
    >["resource"],
    release: releases[calls++]!,
  }));
  const controller = new AbortController();
  const loading = createWorldScenery([], grid, controller.signal);
  await Promise.resolve();
  const disposed = vi.fn();
  source.geometry.addEventListener("dispose", disposed);
  source.material.addEventListener("dispose", disposed);
  controller.abort();
  held.resolve({ scene: source.scene });
  await expect(loading).rejects.toThrow();
  expect(releases[0]).toHaveBeenCalledTimes(1);
  expect(releases[1]).toHaveBeenCalledTimes(1);
  expect(disposed).not.toHaveBeenCalled();
  source.geometry.dispose();
  source.material.dispose();
});
it("keeps successful scenery when another model cannot load and reports the affected placements", async () => {
  const grid = ground(),
    tile = grid.toArray()[0]!,
    result = worldSceneryLayout(
      [description({ x: tile.x, groundY: tile.y })],
      grid,
      catalog(),
    );
  result.groups.set("second", {
    ...result.groups.get("tree")!,
    matrices: [result.groups.get("tree")!.matrices[0]!.clone()],
  });
  result.missingAssets = 1;
  vi.spyOn(layout, "worldSceneryLayout").mockReturnValue(result);
  const source = sourceModel(),
    release = vi.fn();
  let calls = 0;
  vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
    resource: (calls++
      ? Promise.reject(new Error("Missing asset"))
      : Promise.resolve({ scene: source.scene })) as ReturnType<
      typeof media.acquireModelMedia
    >["resource"],
    release,
  }));
  const scenery = await createWorldScenery([], grid, new AbortController().signal);
  expect(scenery.container.children).toHaveLength(1);
  expect(scenery.missingAssets).toBe(2);
  scenery.dispose();
  scenery.dispose();
  expect(release).toHaveBeenCalledTimes(2);
  source.geometry.dispose();
  source.material.dispose();
});

it("keeps regional clusters deterministic, clear of reserved terrain", () => {
  const grid = createHexGrid(40, 18, 18, { x: 0, y: 0 }).map((tile) => {
    tile.battleBiome = "ice";
    return tile;
  });
  const plan = {
    sector: 177,
    sites: [],
    roads: { nodes: [], segments: [] },
    walls: new Set<string>(),
    anchors: [],
  };
  const sample = () => worldSceneryLayout([], grid, published, plan).groups;
  const clusters = sample();
  expect(clusters.size).toBeGreaterThan(1);
  expect([...clusters.keys()].every((id) => id.includes("snow"))).toBeTrue();
  expect(sample()).toEqual(clusters);
  for (const tile of grid) plan.walls.add(`${tile.col},${tile.row}`);
  expect(sample().size).toBe(0);
});

it("keeps the walker and camera clear of a trunk across sector shifts", () => {
  const sector = new Vector3(10, 0, -12);
  const trees = createTreeTrunks(sector);
  trees.add([new Matrix4().makeTranslation(3, 0, 2)], 7);
  const center = { x: 13, z: -10 };
  const left = { x: 12.4, z: -10 };
  expect(trees.blocksStep(left, { x: 12.6, z: -10 })).toBeTrue();
  expect(trees.blocksStep(center, left)).toBeFalse();
  expect(trees.blocksStep(left, { x: 12.52, z: -9 })).toBeFalse();
  expect(trees.standingOffset(center, { x: 0, z: 0 }).x).toBeGreaterThan(0.5);
  const camera = new Raycaster(new Vector3(13, 1.3, -13), new Vector3(0, 0, 1), 0, 4);
  expect(camera.intersectObject(trees.obstacle)[0]?.distance).toBeCloseTo(2.72);
  camera.ray.origin.y = 10;
  expect(camera.intersectObject(trees.obstacle)).toHaveLength(0);
  sector.x = 2;
  camera.ray.origin.y = 1.3;
  expect(camera.intersectObject(trees.obstacle)).toHaveLength(0);
  expect(trees.blocksStep(left, center)).toBeFalse();
});
