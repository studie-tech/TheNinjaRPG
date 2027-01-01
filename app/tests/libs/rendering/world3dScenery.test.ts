import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  ReplaceStencilOp,
  Vector3,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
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
import { insideTravelCell } from "@/libs/sector-map/footing";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { deferred } from "../../setup/deferred";
import { compile } from "../../setup/standardShader";

const campPropUrls = {
  "hut-ground-wide":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJmVt36oHE4IMO5Goa7cgLxPJ0VC6lU8vbt1Ap",
  "hut-ground-tall":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJTNvDnG5IU29dZYJPoOKSh5vmlqatMub3EigH",
  "hut-desert-wide":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJn4xbu2mojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  "hut-desert-tall":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJzm1GDHemvaQu94EYJs8HpxVzofny6iPtbgCZ",
  "hut-snow-wide":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJU2ZZ6FILCIhwPniJ69VxpvAbTDWkOyGzS8rM",
  "hut-snow-tall":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ8OG4fwkkp45TvAnoIBa0rtCf1lbyXYjVKQ2q",
  crate:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJOGBEAOUVHevxIThUauQkGJEBY3D2cPqy8f5s",
  "crates-wide":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJg32JbWwcU9cpECTimBdjaqbNn7vQsxGR1wLk",
  "bush-ground":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJq72nJmdkOZgJQ8mGRcdx3SsWvPelyYFTt5Vn",
  "bush-snow":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJndIJt0mojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  "bush-desert":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJtLDnYAUYJDfpFXWm3nrcPluEtIZqyLkaSV1j",
  pouch:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJ61C1UvDfT5pyNCaUruzhPtAJqb8Kj9mc1nlH",
  campfire:
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJnBe7egmojJ0EqeDCvBrNmZaXVdY97gSpOWiA",
  "lantern-post":
    "https://uploadthing.b-cdn.net/f/Hzww9EQvYURJbPWJCSAtYUndMi56GkX19q0A4PzyeIloBrEa",
};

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

  it.each(["dry-grass", "dry-twigs"])(
    "keeps %s in front of boots without a player outline on the blades",
    async (profile) => {
      const grid = ground();
      const tile = grid.toArray()[0]!;
      tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
      const source = published.sources.find((entry) =>
        entry.profile.startsWith(`ground-detail.${profile}-`),
      )!;
      const sprite = description({
        image: source.image,
        frame: source.frame,
        x: tile.x,
        groundY: tile.y,
      });
      const scenery = await createWorldScenery(
        [sprite],
        grid,
        new AbortController().signal,
      );
      try {
        const draws: Mesh[] = [];
        scenery.container.traverse((node) => {
          if (node instanceof Mesh && node.receiveShadow) draws.push(node);
        });
        expect(draws.length).toBeGreaterThan(0);
        for (const mesh of draws) {
          const material = mesh.material as MeshStandardMaterial;
          expect(material.stencilWrite).toBeTrue();
          expect(material.stencilZPass).toBe(ReplaceStencilOp);
          expect(material.stencilRef).toBe(255);
          expect(mesh.renderOrder).toBe(4);
        }
      } finally {
        scenery.dispose();
      }
    },
  );

  it.each(["woodland.golden-tree", "ground-detail.fern"])(
    "grounds %s on the shared field when contacts are enabled",
    async (profile) => {
      const grid = ground();
      const entry = published.sources.find((source) =>
        source.profile.startsWith(`${profile}-`),
      )!;
      const result = worldSceneryLayout([], grid, published);
      const catalog: WorldSceneryCatalog = published;
      result.groups.set(entry.profile, {
        matrices: [new Matrix4()],
        definition: catalog.models[entry.profile]!,
      });
      vi.spyOn(layout, "worldSceneryLayout").mockReturnValue(result);
      const shade = createFoundationShade([], new Vector3())!;
      const scenery = await createWorldScenery(
        [],
        grid,
        new AbortController().signal,
        16,
        {
          sector: 226,
          shade,
          roads: getVillageRoadLayout(grid, new Set()),
          sites: [],
          walls: new Set(),
          anchors: [],
        },
      );
      try {
        expect(scenery.missingAssets).toBe(0);
        expect(shade.texture.image.data).toBeNull();
        expect(
          shade.contactTexture()?.image.data?.some((value) => value > 0),
        ).toBeTrue();
      } finally {
        scenery.dispose();
        shade.texture.dispose();
      }
    },
  );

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
    const props = Object.entries(campPropUrls);
    const result = worldSceneryLayout(
      props.map(([id, image]) =>
        description({
          id,
          image,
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
  it.each(["woodland.oak-a", "woodland.cedar-b", "tree.desert.palm-a"])(
    "varies %s crown heights without moving roots, widening trunks or resizing village trees",
    (profile) => {
      const grid = ground(),
        tile = grid.toArray()[0]!,
        definitions = catalog();
      definitions.sources[0]!.profile = profile;
      definitions.models[profile] = definitions.models.tree!;
      const trees = ["a", "b", "c"].map((id) =>
        description({ id, x: tile.x, groundY: tile.y }),
      );
      const poses = () =>
        worldSceneryLayout(trees, grid, definitions).groups.get(profile)!.matrices;
      tile.zone = "village";
      const original = poses();
      tile.zone = "wilderness";
      const grove = poses();
      expect(poses()).toEqual(grove);
      expect(new Set(grove.map((pose) => pose.elements[5])).size).toBe(grove.length);
      for (const [i, pose] of grove.entries()) {
        const base = original[i]!;
        const height = pose.elements[5]!;
        expect(height).toBeGreaterThanOrEqual(0.55 * base.elements[5]!);
        expect(height).toBeLessThanOrEqual(1.15 * base.elements[5]!);
        const lean = Math.hypot(pose.elements[4], pose.elements[6]);
        expect(lean).toBeGreaterThan(0);
        expect(lean).toBeLessThanOrEqual(
          height * (profile.startsWith("tree.") ? 0.115 : 0.065),
        );
        const expected = base.clone();
        expected.elements[4] = pose.elements[4];
        expected.elements[5] = height;
        expected.elements[6] = pose.elements[6];
        expect(pose.elements).toEqual(expected.elements);
      }
    },
  );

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
it.each(["woodland.rocks", "woodland.stones"])(
  "binds the stone shader to %s in village gardens",
  async (profile) => {
    const grid = ground(),
      tile = grid.toArray()[0]!;
    const entry = published.sources.find((source) =>
      source.profile.startsWith(`${profile}-`),
    )!;
    const sprite = description({
      kind: "garden",
      image: entry.image,
      frame: entry.frame,
      x: tile.x,
      groundY: tile.y,
    });
    const source = sourceModel();
    source.material.vertexColors = true;
    source.geometry.setAttribute(
      "color",
      source.geometry.getAttribute("position").clone(),
    );
    vi.spyOn(media, "acquireModelMedia").mockReturnValue({
      resource: Promise.resolve({ scene: source.scene }) as ReturnType<
        typeof media.acquireModelMedia
      >["resource"],
      release: vi.fn(),
    });
    const scenery = await createWorldScenery(
      [sprite],
      grid,
      new AbortController().signal,
    );
    try {
      const mesh = scenery.container
        .getObjectsByProperty("receiveShadow", true)
        .find((node) => node.visible);
      if (!(mesh instanceof Mesh)) throw Error("Missing garden stone");
      expect(compile(mesh.material).uniforms.stoneSnow?.value).toBeFalse();
      expect(compile(source.material).uniforms.stoneSnow).toBeUndefined();
    } finally {
      scenery.dispose();
      source.geometry.dispose();
      source.material.dispose();
    }
  },
);

it("keeps a single terrain sampler on procedural cactus batches", async () => {
  const grid = ground();
  const result = worldSceneryLayout([], grid, catalog());
  result.groups.set("cactus.saguaro-dry", {
    matrices: [new Matrix4()],
    definition: { media: reference, displayHeight: 2, randomRotation: true },
  });
  vi.spyOn(layout, "worldSceneryLayout").mockReturnValue(result);
  const scenery = await createWorldScenery([], grid, new AbortController().signal);
  try {
    let checked = false;
    scenery.container.traverseVisible((part) => {
      if (!(part instanceof Mesh) || !(part.material instanceof MeshStandardMaterial))
        return;
      const { fragmentShader } = compile(part.material);
      expect(fragmentShader).toContain("vCactus");
      expect(
        fragmentShader.match(/uniform sampler2D worldTerrainSurface;/g),
      ).toHaveLength(1);
      checked = true;
    });
    expect(checked).toBe(true);
  } finally {
    scenery.dispose();
  }
});

it("rotates the ground footprint of a scaled stone cluster around its offset base", async () => {
  const grid = ground();
  const result = worldSceneryLayout([], grid, catalog());
  const placement = new Matrix4()
    .makeRotationY(Math.PI / 2)
    .scale(new Vector3(1.5, 1, 0.8))
    .setPosition(7, 0, -6);
  result.groups.set("rock.large", {
    matrices: [placement],
    definition: { media: reference, displayHeight: 2, randomRotation: true },
  });
  vi.spyOn(layout, "worldSceneryLayout").mockReturnValue(result);
  const source = sourceModel();
  source.scene.position.x = 16;
  const stone = source.scene.children[0]!;
  stone.position.set(1, 1, 0.5);
  stone.scale.x = 2;
  const raised = stone.clone();
  raised.position.set(5, 3, 7);
  source.scene.add(raised);
  vi.spyOn(media, "acquireModelMedia").mockImplementation(() => ({
    resource: Promise.resolve({ scene: source.scene }) as ReturnType<
      typeof media.acquireModelMedia
    >["resource"],
    release: vi.fn(),
  }));
  const shade = createFoundationShade([], new Vector3())!;
  const contact = vi.spyOn(shade, "addContact");
  const scenery = await createWorldScenery([], grid, new AbortController().signal, 16, {
    sector: 226,
    shade,
    roads: getVillageRoadLayout(grid, new Set()),
    sites: [],
    walls: new Set(),
    anchors: [],
  });
  expect(scenery.missingAssets).toBe(0);
  expect(contact).toHaveBeenCalledTimes(1);
  const [x, z, yaw, rx, rz] = contact.mock.calls[0]!;
  expect(x).toBeCloseTo(7.4);
  expect(z).toBeCloseTo(-7.5);
  expect(yaw).toBeCloseTo(Math.PI / 2);
  expect(rx).toBeGreaterThan(2 * rz);
  expect(shade.texture.image.data).toBeNull();
  scenery.dispose();
  shade.texture.dispose();
  source.geometry.dispose();
  source.material.dispose();
});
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
  for (const release of releases) {
    expect(release).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledWith(controller.signal);
  }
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

it("keeps the walker clear of a trunk across sector shifts", () => {
  const sector = new Vector3(10, 0, -12);
  const trees = createTreeTrunks(sector);
  trees.add([new Matrix4().makeTranslation(3, 0, 2)], 7);
  const center = { x: 13, z: -10 };
  const left = { x: 12.4, z: -10 };
  expect(trees.blocksStep(left, { x: 12.6, z: -10 })).toBeTrue();
  expect(trees.blocksStep(left, { x: 14, z: -10 })).toBeTrue();
  expect(trees.blocksStep(center, left)).toBeFalse();
  expect(trees.blocksStep(left, { x: 12.52, z: -9 })).toBeFalse();
  expect(trees.standingOffset(center, { x: 0, z: 0 }).x).toBeGreaterThan(0.5);
  sector.x = 2;
  expect(trees.blocksStep(left, center)).toBeFalse();
});

it("makes room for the quarry beneath a low crown while keeping walking room unchanged", () => {
  const trees = createTreeTrunks(new Vector3(10, 0, -12));
  trees.add([new Matrix4().makeTranslation(3, 0, 2)], 7);
  const target = { x: 14, z: -10 };
  const centre = { x: 0, z: 0 };
  expect(trees.standingOffset(target, centre)).toEqual(centre);
  const clear = trees.standingOffset(target, centre, { x: 17, z: -10 });
  expect(clear.x).toBeGreaterThan(1.6);
  expect(clear.z).toBe(0);
  expect(insideTravelCell(clear)).toBeTrue();
});

it("keeps a second tree out of the landing under two broad crowns", () => {
  const centre = { x: 0, z: 0 };
  for (const order of [
    [-1.14, 2.15],
    [2.15, -1.14],
  ]) {
    const trees = createTreeTrunks(new Vector3());
    for (const x of order) trees.add([new Matrix4().makeTranslation(x, 0, 0)], 7);
    const clear = trees.standingOffset(centre, centre, { x: 0, z: 3.46 });
    expect(insideTravelCell(clear)).toBeTrue();
    for (const x of order)
      expect(Math.hypot(clear.x - x, clear.z)).toBeGreaterThan(2.1);
  }
});

it("checks each tree's scaled height in world space for an airborne stride", () => {
  const sector = new Vector3(10, 2, -12);
  const trees = createTreeTrunks(sector);
  trees.add([new Matrix4().makeScale(1, 0.5, 1).setPosition(3, 1, 2)], 8);
  const from = { x: 12, z: -10 };
  const to = { x: 16, z: -10 };
  expect(trees.blocksStep(from, to, 6.99)).toBeTrue();
  expect(trees.blocksStep(from, to, 7)).toBeFalse();
  trees.add([new Matrix4().makeTranslation(5, 1, 2)], 8);
  expect(trees.blocksStep(from, to, 7)).toBeTrue();
  expect(trees.blocksStep(from, to, 11)).toBeFalse();
  sector.y += 1;
  expect(trees.blocksStep(from, to, 11)).toBeTrue();
});

it("shortens the camera arm for an intervening trunk, leaving the far side and canopy clear", () => {
  const sector = new Vector3(10, 0, -12);
  const trees = createTreeTrunks(sector);
  trees.add([new Matrix4().makeTranslation(3, 0, 2)], 7);
  const eye = new Vector3(13, 2, -6);
  const target = new Vector3(13, 1.25, -13);
  // An off-axis tree masks the speaker in a fixed shot but must not interrupt a sprint.
  const path = new Vector3(14.1, 1.25, -13);
  const lens = new Vector3(14.1, 5, -6);
  expect(trees.cameraLimit(path, lens)).toBe(1);
  expect(trees.cameraLimit(path, lens, true)).toBeLessThan(1);
  const near = new Vector3(13, 1.25, -11.5);
  expect(trees.cameraLimit(near, eye, true)).toBeLessThan(1);
  const limit = trees.cameraLimit(target, eye);
  expect(limit).toBeGreaterThan(0);
  expect(target.clone().lerp(eye, limit).z).toBeLessThan(-10.28);
  // A tree behind the avatar still has an overhanging crown.
  expect(trees.cameraLimit(new Vector3(13, 1.25, -9.4), eye)).toBe(1);
  expect(trees.cameraLimit(target, new Vector3(13, 2, -12))).toBe(1);
  expect(trees.cameraLimit(new Vector3(13, 8, -11), new Vector3(13, 9, -6))).toBe(1);
  expect(trees.cameraLimit(new Vector3(13, 1.25, -10.5), eye)).toBeGreaterThan(0.99);
  sector.x += 0.6;
  expect(trees.cameraLimit(target, eye)).toBeGreaterThan(limit);
  expect(trees.cameraLimit(target, eye)).toBeLessThan(1);
  sector.x += 1;
  expect(trees.cameraLimit(target, eye)).toBe(1);
});

it("grounds the outer stones of a rock cluster where an authored anchor meets a step", () => {
  const grid = ground(),
    high = grid.getHex({ col: 1, row: 1 })!,
    low = grid.getHex({ col: 1, row: 2 })!;
  const source = published.sources.find((entry) =>
    entry.profile.startsWith("rock.sand-"),
  )!;
  const sprite = description({
    image: source.image,
    frame: source.frame,
    x: high.x * 0.51 + low.x * 0.49,
    groundY: high.y * 0.51 + low.y * 0.49,
  });
  const position = () =>
    worldSceneryLayout([sprite], grid, published).groups.get(source.profile)!
      .matrices[0]!.elements;
  const [beforeX, beforeZ] = [position()[12], position()[14]];
  low.terrace = 0;
  const after = position(),
    centre = worldGroundPoint(high, high.width);
  expect(after[13]).toBeCloseTo(worldGroundHeight(high));
  expect(Math.hypot(after[12] - centre.x, after[14] - centre.z)).toBeLessThan(
    Math.hypot(beforeX - centre.x, beforeZ - centre.z) - 0.2,
  );
});
