import { describe, expect, it } from "bun:test";
import type { VillageStructure } from "@/drizzle/schema";
import { createHexGrid } from "@/libs/hexgrid";
import { sectorSpriteDescriptions } from "@/libs/rendering/sectorSprites";
import scenery from "@/libs/rendering/world3d/scenery.json";
import { worldSceneryLayout } from "@/libs/rendering/world3d/sceneryLayout";
import { worldStructureLayout } from "@/libs/rendering/world3d/structureLayout";
import { resolveWorldDecoration } from "@/libs/rendering/worldArt";
import { WORLD_STRUCTURE_ART } from "@/libs/rendering/worldStructures";
import {
  DECORATION_ASSETS_BY_KEY,
  type DecorationAsset,
} from "@/libs/sector-map/decorations";
import {
  createGenericStructure,
  createShrineStructure,
} from "@/libs/sector-map/structures";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import {
  type NormalizedSectorMap,
  SECTOR_MAP_OBJECT_TYPES,
} from "@/libs/sector-map/types";
import type { MapLocation } from "@/validators/mapLocation";
import { sectorMap } from "../../setup/sectorMap";

const grid = {
  getHex: ({ col, row }: { col: number; row: number }) => {
    if (!Number.isFinite(col) || !Number.isFinite(row))
      throw new Error("Invalid coordinates");
    return { col, row, x: col * 20, y: row * 20, width: 20, height: 20 };
  },
} as never;
const location: MapLocation = {
  id: "tower",
  sector: 724,
  longitude: 3,
  latitude: 4,
  name: "Tower",
  description: "A tower.",
  assetId: "art",
  scale: 1,
};
const asset = { id: "art", imageUrl: "tower.png", renderScale: 2.4 };
const objects = [{ id: "tree", type: "decoration", x: 3, y: 4, assetKey: "tree" }];
const descriptions = (
  locations: MapLocation[],
  assets = [asset],
  mapObjects = objects,
  structures: VillageStructure[] = [],
) =>
  sectorSpriteDescriptions({
    grid,
    map: { sector: 0, objects: mapObjects } as NormalizedSectorMap,
    structures,
    wall: null,
    lightLayout: false,
    locations,
    mapAssets: assets,
    decorations: new Map([
      [
        "tree",
        { key: "tree", filepath: "tree.png", renderScale: 2 } as DecorationAsset,
      ],
    ]),
  });

const desertDecoration = (
  object: NormalizedSectorMap["objects"][number],
  water?: { col: number; row: number },
  filepath?: string,
  anchors: NormalizedSectorMap["anchors"] = [],
) => {
  const grid = createHexGrid(40, 26, 26, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(
      tile.col === water?.col && tile.row === water.row ? "ocean" : "dessert",
    );
    return tile;
  });
  const registered = DECORATION_ASSETS_BY_KEY.get(object.assetKey!)!;
  const sprites = sectorSpriteDescriptions({
    grid,
    map: { sector: 0, objects: [object], anchors } as NormalizedSectorMap,
    structures: [],
    wall: null,
    lightLayout: false,
    decorations: new Map([
      [registered.key, filepath ? { ...registered, filepath } : registered],
    ]),
  });
  return { grid, sprite: sprites.find((sprite) => sprite.id === object.id)! };
};

describe("sector scenery recipes", () => {
  it.each([
    ["cactus.barrel", 5, 20, -0.01, 0, 5, 21],
    ["cactus.saguaro", 1, 3, 0.12, 0, 2, 3],
    ["cactus.cluster", 21, 11, -0.11, 0, 21, 10],
    ["cactus.saguaro", 1, 3, 0, 0.2, 2, 3],
  ] as const)(
    "keeps %s at its authored contact when its offset would cluster it over water",
    (assetKey, x, y, offsetX, offsetY, col, row) => {
      const { grid, sprite } = desertDecoration(
        { id: "cactus", type: "decoration", assetKey, x, y, offsetX, offsetY },
        { col, row },
      );
      const tile = grid.getHex({ col: x, row: y })!;
      expect(sprite.groundPoint).toEqual({
        x: tile.x + tile.width * offsetX,
        y: tile.y + tile.height * offsetY,
      });
      expect(grid.pointToHex(sprite.groundPoint!)?.spec?.isWater).toBe(false);
      const native = worldSceneryLayout([sprite], grid, scenery);
      expect(native.missingAssets).toBe(0);
      expect([...native.groups.values()][0]?.matrices[0]?.elements[13]).toBe(0);
    },
  );
  it("keeps a nearby cactus from clustering onto a quest post", () => {
    const { grid, sprite } = desertDecoration(
      {
        id: "cactus",
        type: "decoration",
        assetKey: "cactus.barrel",
        x: 8,
        y: 5,
        offsetX: -0.08,
      },
      undefined,
      undefined,
      [{ key: "lane", x: 9, y: 6, post: { side: 1, prop: "cat" } }],
    );
    const tile = grid.getHex({ col: 8, row: 5 })!;
    expect(sprite.groundPoint).toEqual({ x: tile.x - tile.width * 0.08, y: tile.y });
  });
  it("retains dry clustering and applies authored offsets once", () => {
    const { grid, sprite } = desertDecoration({
      id: "cactus",
      type: "decoration",
      assetKey: "cactus.saguaro",
      x: 1,
      y: 3,
      offsetX: 0.12,
      offsetY: 0.1,
    });
    const tile = grid.getHex({ col: 1, row: 3 })!,
      center = grid.getHex({ col: 2, row: 2 })!;
    expect(sprite.groundPoint).toEqual({
      x: tile.x + (center.x - tile.x) * 0.6 + tile.width * 0.12,
      y: tile.y + (center.y - tile.y) * 0.6 + tile.height * 0.1,
    });
  });
  it("keeps a rejected patch anchor unchanged even when its offset contact is dry", () => {
    const { grid, sprite } = desertDecoration(
      {
        id: "cactus",
        type: "decoration",
        assetKey: "cactus.cluster",
        x: 19,
        y: 8,
        offsetX: 0.07,
      },
      { col: 18, row: 9 },
    );
    const tile = grid.getHex({ col: 19, row: 8 })!;
    expect(sprite.groundPoint).toEqual({
      x: tile.x + tile.width * 0.07,
      y: tile.y,
    });
  });
  it("preserves custom desert artwork and its authored contact", () => {
    const { grid, sprite } = desertDecoration(
      {
        id: "custom-cactus",
        type: "decoration",
        assetKey: "cactus.saguaro",
        x: 1,
        y: 3,
        offsetX: 0.12,
        offsetY: 0.1,
      },
      undefined,
      "custom-cactus.webp",
    );
    const tile = grid.getHex({ col: 1, row: 3 })!;
    expect(sprite).toMatchObject({
      image: "custom-cactus.webp",
      groundPoint: { x: tile.x + tile.width * 0.12, y: tile.y + tile.height * 0.1 },
    });
    expect(sprite.frame).toBeUndefined();
  });
  it("places a synthetic wilderness shrine only in the native structure layout", () => {
    const structure = createShrineStructure(sectorMap(12, 12), 1);
    expect(worldStructureLayout([structure], grid)).toMatchObject([
      {
        structureIds: ["sector-shrine"],
        definition: { route: "/shrine", sourceImage: structure.image },
      },
    ]);
    expect(descriptions([], [], [], [structure])).toEqual([]);
  });
  it("clears one forecourt for imported faction artwork outside themed settlements", () => {
    const art = {
      ...WORLD_STRUCTURE_ART["syndicate/bank"]!,
      sourceImage: "uploaded-faction-bank.webp",
      filepath: "uploaded-faction-atlas.webp",
    };
    const structure = {
      ...createGenericStructure({
        name: "Bank",
        route: art.route,
        image: art.sourceImage,
        longitude: 3,
        latitude: 4,
      }),
      worldArt: art,
    };
    const map = sectorMap(12, 12);
    const ground = createHexGrid(40, map.width, map.height, { x: 0, y: 0 }).map(
      (tile) => {
        tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
        return tile;
      },
    );
    const draw = (structures: VillageStructure[]) =>
      sectorSpriteDescriptions({
        grid: ground,
        map,
        structures,
        roads: new Set(),
        decorations: new Map(),
        lightLayout: false,
        wall: null,
      });
    const unknown = { ...structure, id: "unknown", worldArt: null };
    const townHall = WORLD_STRUCTURE_ART["syndicate/townhall"]!;
    const shared = {
      ...unknown,
      id: "hall",
      route: townHall.route,
      image: townHall.sourceImage,
    };
    const open = draw([]);
    const cleared = draw([structure]);
    expect(draw([unknown])).toEqual(open);
    expect(cleared.length).toBeLessThan(open.length);
    expect(draw([unknown, structure, shared])).toEqual(cleared);
  });
  it("keeps only grouped quest entrances in depth order in light layout", () => {
    const sprites = sectorSpriteDescriptions({
      grid,
      map: { sector: 0, objects } as NormalizedSectorMap,
      structures: [],
      wall: null,
      lightLayout: true,
      locations: [
        { ...location, id: "lower", latitude: 2 },
        { ...location, latitude: 7 },
        { ...location, latitude: 7, id: "active", active: true },
      ],
      mapAssets: [asset],
      decorations: new Map([
        ["tree", { key: "tree", filepath: "tree.png", renderScale: 2 }],
      ]),
    });
    expect(sprites.map((sprite) => sprite.locationId)).toEqual(["active", "lower"]);
  });
  it("uses the active objective's building for co-located objectives", () => {
    const sprites = descriptions([
      location,
      { ...location, id: "watchtower", active: true },
    ]);
    expect(sprites).toHaveLength(1);
    expect(sprites[0]).toMatchObject({
      locationId: "watchtower",
      size: 48,
      anchorY: 0.85,
    });
  });
  it("changes art without changing the authored entrance or mutating its source", () => {
    const before = structuredClone(location);
    const first = descriptions([location]),
      second = descriptions([location], [{ ...asset, imageUrl: "replacement.png" }]);
    expect(first[0]?.image).toBe("tower.png");
    expect(second).toEqual([{ ...first[0]!, image: "replacement.png" }]);
    expect(location).toEqual(before);
  });
  it("keeps the arrival tile clear when the artwork is unavailable", () => {
    expect(descriptions([location], [])).toEqual([]);
  });
  it.each([
    "cactus.barrel",
    "cactus.cluster",
    "cactus.saguaro",
    "grass.flower",
    "grass.pebble",
    "grass.sprout",
    "grass.tuft",
    "ice.floe",
    "rock.grey",
    "rock.sand",
    "rock.slate",
    "tree.green.round",
    "tree.green.tall",
    "tree.green.wide",
    "tree.snow.pine",
  ])(
    "keeps the quest entrance and owner fixed when replacing native %s artwork",
    (key) => {
      const registered = DECORATION_ASSETS_BY_KEY.get(key)!;
      const tile = { col: 3, row: 4, x: 60, y: 80, width: 20, height: 20 };
      const destinationGrid = {
        getHex: () => tile,
        pointToHex: () => tile,
      } as never;
      const draw = (imageUrl: string) =>
        sectorSpriteDescriptions({
          grid: destinationGrid,
          map: { sector: 0, objects: [] } as unknown as NormalizedSectorMap,
          structures: [],
          wall: null,
          lightLayout: true,
          locations: [{ ...location, scale: 1.7 }],
          mapAssets: [{ ...asset, key, imageUrl }],
          decorations: new Map([[key, registered]]),
        });
      const sprites = draw(registered.filepath);
      const artwork = resolveWorldDecoration(registered);
      expect(sprites[0]).toMatchObject({
        image: artwork.filepath,
        frame: artwork.frame,
        x: 60,
        y: 82,
        groundY: 80,
        locationId: location.id,
        size: 20 * asset.renderScale * 1.7 * (artwork.heightScale ?? 1),
      });
      const native = worldSceneryLayout(sprites, destinationGrid, scenery);
      expect(native.missingAssets).toBe(0);
      expect([...native.groups.values()].map((group) => group.locationId)).toEqual([
        location.id,
      ]);
      const replacement = draw("creator-replacement.webp");
      expect(replacement[0]).toMatchObject({
        image: "creator-replacement.webp",
        size: 20 * asset.renderScale * 1.7,
        locationId: location.id,
        x: 60,
        groundY: 80,
      });
      expect(replacement[0]?.frame).toBeUndefined();
    },
  );
  it("restores overlapping decoration after its private entrance ends", () => {
    expect(descriptions([location]).some((sprite) => sprite.id === "tree")).toBe(false);
    expect(descriptions([]).some((sprite) => sprite.id === "tree")).toBe(true);
  });
  it("skips drafts with invalid coordinates", () => {
    const draft = { ...location, longitude: Number.NaN };
    expect(descriptions([draft, location])).toEqual(descriptions([location]));
  });
  it("orders scenery by its ground contact", () => {
    const sprites = descriptions(
      [],
      [asset],
      [objects[0]!, { ...objects[0]!, id: "far-tree", y: 9 }],
    );
    expect(sprites.map((sprite) => sprite.id)).toEqual(["far-tree", "tree"]);
  });
  it("ignores authored non-decoration objects while preserving quest locations", () => {
    const authored = SECTOR_MAP_OBJECT_TYPES.filter(
      (type) => type !== "decoration",
    ).map((type) => ({
      id: type,
      type,
      x: 3,
      y: 4,
      assetKey: "building.png",
    }));
    expect(descriptions([location], [asset], authored)).toEqual(
      descriptions([location]),
    );
  });
});
