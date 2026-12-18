import { describe, expect, it } from "bun:test";
import { Vector3 } from "three";
import { WAR_SHRINE_IMAGE_BY_BIOME } from "@/drizzle/constants";
import { createHexGrid } from "@/libs/hexgrid";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import {
  worldStructureLayout,
  worldStructureMatrix,
} from "@/libs/rendering/world3d/structureLayout";
import published from "@/libs/rendering/world3d/structures.json";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { WORLD_STRUCTURE_ART } from "@/libs/rendering/worldStructures";
import { transformImageUrl } from "@/utils/image";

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
  const at = (x: number, z: number) => {
    const i = Math.floor((origin.x + x - shade.bounds.x) * shade.bounds.z * width);
    const j = Math.floor((origin.z + z - shade.bounds.y) * shade.bounds.w * height);
    return data[j * width + i];
  };
  expect(at(0, 4)).toBeGreaterThan(90);
  expect(at(4, 0)).toBe(0);
  expect(at(1, 0)).toBeGreaterThan(0);
  expect(data[0]).toBe(0);
  shade.texture.dispose();
});
