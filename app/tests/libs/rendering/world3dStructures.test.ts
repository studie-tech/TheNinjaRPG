import { describe, expect, it } from "bun:test";
import alea from "alea";
import { Vector3 } from "three";
import { WAR_SHRINE_IMAGE_BY_BIOME } from "@/drizzle/constants";
import { createHexGrid } from "@/libs/hexgrid";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import {
  fitStructureFoundations,
  insideStructure,
  STRUCTURE_CLEARANCE,
  structureFootprint,
  worldStructureLayout,
  worldStructureMatrix,
} from "@/libs/rendering/world3d/structureLayout";
import published from "@/libs/rendering/world3d/structures.json";
import {
  sectorGroundPoint,
  worldGroundCorners,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { WORLD_STRUCTURE_ART } from "@/libs/rendering/worldStructures";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import {
  createGenericStructure,
  createShrineStructure,
} from "@/libs/sector-map/structures";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import { transformImageUrl } from "@/utils/image";
import { sectorMap } from "../../setup/sectorMap";

const grid = () =>
  createHexGrid(40, 4, 4, { x: 137, y: -93 }).map((tile) => {
    tile.terrace = 3;
    return tile;
  });
const structure = (id = "academy") => ({
  ...published.structures["akikaze/academy"],
  id,
  longitude: 2,
  latitude: 2,
  image: published.structures["akikaze/academy"].sourceImage,
  hasPage: 1,
  worldArt: null,
});

describe("3D structure placement", () => {
  it("resolves every settlement service to its own model through the CDN alias", () => {
    const ground = grid();
    for (const [id, definition] of Object.entries(published.structures)) {
      const { x, z, width, depth } = definition.footprint;
      expect([x, z, width, depth].every(Number.isFinite)).toBeTrue();
      expect(width).toBeGreaterThan(0);
      expect(depth).toBeGreaterThan(0);
      const art = WORLD_STRUCTURE_ART[id] ?? definition;
      const [site] = worldStructureLayout(
        [
          {
            ...structure(id),
            route: art.route,
            image: transformImageUrl(art.sourceImage),
          },
        ],
        ground,
      );
      expect(site?.definition).toBe(definition);
    }
    for (const id of Object.keys(WORLD_STRUCTURE_ART)) {
      expect(Object.hasOwn(published.structures, id)).toBe(true);
    }
  });

  it("puts each approach anchor on the service tile with the entrance facing south", () => {
    const tile = grid().toArray()[0]!;
    const point = { ...worldGroundPoint(tile, tile.width), y: worldGroundHeight(tile) };
    for (const definition of Object.values(published.structures)) {
      const { entrance } = definition;
      const matrix = worldStructureMatrix(point, entrance);
      const arrival = new Vector3(entrance.x, entrance.y, entrance.z).applyMatrix4(
        matrix,
      );
      expect(arrival.distanceTo(new Vector3(point.x, point.y, point.z))).toBeLessThan(
        1e-8,
      );
      const south = new Vector3(0, 0, 1).transformDirection(matrix);
      expect(south.distanceTo(new Vector3(0, 0, 1))).toBeLessThan(1e-8);
      expect(new Vector3(0, 0, 0).applyMatrix4(matrix).z).toBeLessThan(point.z);
    }
  });

  it.each(["ocean", "ice", "ground"] as const)(
    "levels the whole rotated academy on %s and preserves the surrounding terrain",
    (terrain) => {
      const map = sectorMap(15, 15, () => ({ terrain, battleBiome: terrain }));
      const registry = mergeTerrainSpecs([]);
      const academy = createGenericStructure({
        ...structure(),
        name: "Academy",
        longitude: 7,
        latitude: 7,
      });
      const { grid, baseBiome } = prepareSectorGrid(
        1024,
        alea(1),
        1,
        [academy],
        map,
        registry,
        null,
      );
      for (const tile of grid) {
        if (tile.hasStructure) continue;
        tile.terrace = terrain === "ground" ? 2 : -1;
        tile.frozen = terrain === "ice";
      }
      const site = worldStructureLayout([academy], grid)[0]!;
      site.yaw = Math.PI / 4;
      fitStructureFoundations(grid, [site], baseBiome, registry);
      const { entrance, footprint } = site.definition!;
      const transform = worldStructureMatrix(site.point, entrance, site.yaw);
      for (const side of [-1, 1]) {
        for (const end of [-1, 1]) {
          const corner = new Vector3(
            footprint.x + (side * footprint.width) / 2,
            0,
            footprint.z + (end * footprint.depth) / 2,
          ).applyMatrix4(transform);
          const tile = grid.pointToHex(
            sectorGroundPoint(corner, grid.getHex({ col: 7, row: 7 })!.width),
            { allowOutside: false },
          )!;
          expect(tile.hasStructure).toBeTrue();
          expect(worldGroundHeight(tile)).toBe(site.point.y);
          expect(tile.frozen).toBeFalsy();
          expect(tile.spec?.key).toBe(
            terrain === "ice" ? "snow" : terrain === "ocean" ? "dessert" : "ground",
          );
          expect(tile.authored?.terrain).toBe(terrain);
        }
      }
      const distant = grid.getHex({ col: 0, row: 0 })!;
      expect(distant.spec?.key).toBe(terrain);
      expect(distant.terrace).toBe(terrain === "ground" ? 2 : -1);
    },
  );

  it.each([6, 7])(
    "keeps an offshore shrine in a single ring of hexes in column %i",
    (x) => {
      const map = sectorMap(
        15,
        15,
        () => ({ terrain: "ocean", battleBiome: "ocean" }),
        { anchors: [{ key: "shrine.default", x, y: 7 }] },
      );
      const registry = mergeTerrainSpecs([]);
      const shrine = createShrineStructure(map, 0);
      const { grid, baseBiome } = prepareSectorGrid(
        1024,
        alea(1),
        0,
        [shrine],
        map,
        registry,
        null,
      );
      const sites = worldStructureLayout([shrine], grid);
      expect(sites[0]?.definition?.route).toBe("/shrine");
      fitStructureFoundations(grid, sites, baseBiome, registry);
      expect(grid.toArray().filter((tile) => !tile.spec?.isWater)).toHaveLength(7);
    },
  );

  it("renders one campus while preserving every co-located destination", () => {
    const sites = worldStructureLayout(
      [structure("academy"), structure("other-service")],
      grid(),
    );
    expect(sites).toHaveLength(1);
    expect(sites[0]!.structureIds).toEqual(["academy", "other-service"]);
    expect(sites[0]!.definition?.route).toBe("/academy");
    const tile = grid().getHex({ col: 2, row: 2 })!;
    expect(sites[0]!.point).toEqual({
      ...worldGroundPoint(tile, tile.width),
      y: worldGroundHeight(tile),
    });
  });

  it("excludes non-visual services and off-map storage without reporting missing models", () => {
    const sites = worldStructureLayout(
      [
        { ...structure("walls"), hasPage: 0 },
        { ...structure("storage"), latitude: -1, longitude: -1 },
      ],
      grid(),
    );
    expect(sites).toHaveLength(0);
  });

  it.each([...new Set(Object.values(WAR_SHRINE_IMAGE_BY_BIOME))])(
    "keeps the dungeon destination when its entrance uses %s",
    (image) => {
      const dungeon = {
        ...structure("dungeon-trial"),
        route: "/dungeon",
        image: transformImageUrl(image),
      };
      const [site] = worldStructureLayout([dungeon], grid());
      expect(site?.definition?.sourceImage).toBe(image);
      expect(site?.structureIds).toEqual(["dungeon-trial"]);
      expect(dungeon.route).toBe("/dungeon");
    },
  );

  it("leaves custom dungeon art to the location renderer", () => {
    const dungeon = { ...structure("dungeon-trial"), route: "/dungeon" };
    expect(worldStructureLayout([{ ...dungeon, hasPage: 0 }], grid())).toEqual([]);
    expect(worldStructureLayout([dungeon], grid())[0]?.definition).toBeUndefined();
  });

  it("does not assign another building's model after its image or service changes", () => {
    const [image, route, cdn] = worldStructureLayout(
      [
        { ...structure("image"), image: "https://example.com/custom.webp" },
        { ...structure("route"), longitude: 0, route: "/hospital" },
        {
          ...structure("cdn"),
          longitude: 1,
          image: `${transformImageUrl(structure().image)}?width=256`,
        },
      ],
      grid(),
    );
    expect(image?.definition).toBeUndefined();
    expect(route?.definition).toBeUndefined();
    expect(cdn?.definition?.route).toBe("/academy");
  });
});

it("reserves manually rotated buildings, including zero, while planning their neighbours", () => {
  const ground = createHexGrid(40, 18, 18, { x: 0, y: 0 });
  const a = structure("a");
  const b = { ...structure("b"), longitude: 11 };
  const c = { ...structure("c"), latitude: 12 };
  const streets = {
    roads: new Set<string>(),
    walls: new Set<string>(),
    rotations: new Map([
      ["a", 0],
      ["b", 105],
    ]),
  };
  for (const order of [[a, b, c], [c, b, a], [b]]) {
    const sites = worldStructureLayout(order, ground, streets);
    for (const site of sites) {
      const expected = streets.rotations.get(site.structureIds[0]!);
      if (expected !== undefined)
        expect(site.yaw).toBeCloseTo((expected * Math.PI) / 180);
    }
    expect(sites).toHaveLength(order.length);
  }
});

it("varies village facades while keeping off-axis doors on their service tiles", () => {
  const ground = createHexGrid(40, 18, 18, { x: 0, y: 0 });
  const houses = [
    [3, 3],
    [3, 12],
    [12, 3],
    [12, 12],
  ].map(([x, y], i) => ({ ...structure(String(i)), longitude: x!, latitude: y! }));
  const streets = {
    roads: new Set(["4,3", "11,3", "4,12", "11,12"]),
    walls: new Set<string>(),
  };
  const sites = worldStructureLayout(houses, ground, streets);
  expect(new Set(sites.map((s) => s.yaw)).size).toBeGreaterThan(1);
  expect(
    worldStructureLayout([...houses].reverse(), ground, streets).reverse(),
  ).toEqual(sites);
  for (const { point, yaw } of sites) {
    const door = { x: 0.72, y: 0.14, z: 3.4 };
    const doorstep = new Vector3()
      .copy(door)
      .applyMatrix4(worldStructureMatrix(point, door, yaw));
    expect(doorstep.distanceTo(point)).toBeLessThan(0.00001);
  }
});

it("keeps a full hex of approach clear between closely spaced doors", () => {
  const ground = createHexGrid(40, 20, 20, { x: 0, y: 0 });
  const services = [8, 10].map((latitude) => ({
    ...structure(String(latitude)),
    longitude: 7,
    latitude,
  }));
  const sites = worldStructureLayout(services, ground, {
    roads: new Set(),
    walls: new Set(),
  });
  expect(sites).toHaveLength(2);
  for (const site of sites) {
    const other = sites.find((entry) => entry !== site);
    if (!other?.definition) throw new Error("Missing neighbouring structure");
    const box = structureFootprint(other.point, other.definition, other.yaw);
    for (let i = 0; i < 20; i++)
      expect(
        insideStructure(
          box,
          site.point.x + Math.sin(site.yaw) * i * 0.2,
          site.point.z + Math.cos(site.yaw) * i * 0.2,
          STRUCTURE_CLEARANCE,
        ),
      ).toBeFalse();
  }
});

it("keeps a standing position in a spawn hex behind a service", () => {
  const ground = createHexGrid(40, 20, 20, { x: 0, y: 0 });
  const services = [8, 12].map((latitude) => ({
    ...structure(String(latitude)),
    longitude: 7,
    latitude,
  }));
  const sites = worldStructureLayout(services, ground, {
    roads: new Set(),
    walls: new Set(),
    spawns: new Set(["7,9"]),
  });
  const corners = worldGroundCorners(ground.getHex({ col: 7, row: 9 })!);
  expect(
    corners.some((p) =>
      sites.every(
        ({ point, definition, yaw }) =>
          definition &&
          !insideStructure(
            structureFootprint(point, definition, yaw),
            p.x,
            p.z,
            STRUCTURE_CLEARANCE,
          ),
      ),
    ),
  ).toBeTrue();
});

it("projects contact shade from the turned foundation and leaves the outer border clear", () => {
  const template = Object.values(published.structures)[0];
  if (!template) throw new Error("Missing structure");
  const origin = { x: 22, z: -11, y: 0 };
  const definition = {
    ...template,
    footprint: { x: template.entrance.x, z: template.entrance.z, width: 10, depth: 2 },
  };
  const site = { definition, yaw: Math.PI / 2, structureIds: ["home"], point: origin };
  expect(createFoundationShade([])).toBeUndefined();
  const shade = createFoundationShade([site]);
  if (!shade) throw new Error("Missing shade");
  const { data, width, height } = shade.texture.image;
  if (!data) throw new Error("Missing contact shade pixels");
  const at = (x: number, z: number, channel = 0) => {
    const i = Math.floor((origin.x + x - shade.bounds.x) * shade.bounds.z * width);
    const j = Math.floor((origin.z + z - shade.bounds.y) * shade.bounds.w * height);
    return data[(j * width + i) * 2 + channel];
  };
  expect(at(0, 4)).toBeGreaterThan(90);
  expect(at(4, 0)).toBe(0);
  expect(at(1, 0)).toBeGreaterThan(0);
  expect(data[0]).toBe(0);
  expect(data.byteLength).toBe(width * height * 2);
  const red = data.filter((_, index) => index % 2 === 0);
  const light = new Vector3(origin.x, 1.45, origin.z);
  const outward = new Vector3(1, 0, 0);
  shade.addWindow(light, 0.7, outward, 1.4);
  // A beam cast in +X lights the pane area on either side of the frame.
  expect(at(1.05, 0.36, 1)).toBeGreaterThan(at(1.05, 0, 1)!);
  expect(at(1.05, 0.36, 1)).toBeGreaterThan(at(-1.05, 0.36, 1)!);
  const cast = data.slice();
  shade.addWindow(light, 0.4, outward, 1.4);
  expect(data).toEqual(cast);
  expect(data.filter((_, index) => index % 2 === 0)).toEqual(red);
  expect(data.some((value, i) => i % 2 === 1 && value > 150)).toBeTrue();
  expect(data[1]).toBe(0);
  const reach = at(1.82, 0.35, 1)!;
  const indoors = at(-1.35, 0.35, 1);
  expect(shade.winterLight.value).toBe(0);
  shade.addWindow(light, 0.7, outward, 1.4, true);
  expect(shade.winterLight.value).toBe(1);
  expect(at(1.82, 0.35, 1)).toBeGreaterThan(reach + 10);
  expect(at(-1.35, 0.35, 1)).toBe(indoors);
  expect(at(2.45, 0.35, 1)).toBe(0);
  expect(data.filter((_, index) => index % 2 === 0)).toEqual(red);
  const green = data.filter((_, index) => index % 2 === 1);
  shade.addContact(origin.x + 4, origin.z, Math.PI / 2, 1.52, 0.47);
  expect(at(4, 0)).toBeGreaterThan(120);
  expect(at(4, 0.75)).toBeGreaterThan(40);
  expect(at(4.75, 0)).toBe(0);
  expect(data.filter((_, index) => index % 2 === 1)).toEqual(green);
  shade.texture.dispose();
});
