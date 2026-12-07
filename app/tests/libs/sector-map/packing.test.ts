import { describe, expect, it } from "bun:test";
import superjson from "superjson";
import {
  type PackedSectorMap,
  packSectorMap,
  unpackSectorMap,
} from "@/libs/sector-map/packing";
import type {
  NormalizedSectorMap,
  NormalizedSectorObject,
} from "@/libs/sector-map/types";
import { sectorMap } from "../../setup/sectorMap";

describe("sector map packing", () => {
  it("unpacks a published-style map to exactly the stored map", () => {
    const map = publishedStyleMap();
    expect(throughWire(map)).toStrictEqual(map);
  });

  it("stores each distinct tile and object kind once", () => {
    const packed = packSectorMap(publishedStyleMap());
    expect(packed.tileKinds).toHaveLength(4);
    expect(packed.objectKinds).toHaveLength(5);
    expect(packed.tileCoordinates).toBeUndefined();
    expect(packed.objectIds).toBeUndefined();
  });

  it("keeps every optional object field, including offsets without a scale", () => {
    const objects: NormalizedSectorObject[] = [
      {
        id: "1",
        type: "structure",
        x: 1,
        y: 2,
        route: "/bank",
        anchorKey: "structure.bank",
      },
      { id: "2", type: "decoration", x: 0, y: 0, assetKey: "rock", offsetY: -0.25 },
      {
        id: "3",
        type: "decoration",
        x: 3,
        y: 1,
        assetKey: "rock",
        offsetX: 0,
        scale: 0,
      },
      { id: "4", type: "exit", x: 3, y: 3, anchorKey: "exit.east" },
      {
        id: "5",
        type: "landmark",
        x: 2,
        y: 2,
        assetKey: "statue",
        scale: 1.5,
        offsetX: 0.125,
        offsetY: 0.5,
      },
    ];
    const map = sectorMap(4, 4, undefined, { objects });
    expect(throughWire(map)).toStrictEqual(map);
  });

  it("keeps object ids and tile order that do not follow the defaults", () => {
    const grid = sectorMap(3, 2, (x) => (x === 1 ? { zone: "road" } : {}));
    const map: NormalizedSectorMap = {
      ...grid,
      tiles: [...grid.tiles].reverse(),
      objects: [
        {
          id: "terrain-decoration-1-0",
          type: "decoration",
          x: 1,
          y: 0,
          assetKey: "tuft",
        },
        { id: "7", type: "anchor", x: 0, y: 0, anchorKey: "spawn.default" },
      ],
    };
    const packed = packSectorMap(map);
    expect(packed.tileCoordinates).toHaveLength(12);
    expect(packed.objectIds).toEqual(["terrain-decoration-1-0", "7"]);
    expect(throughWire(map)).toStrictEqual(map);
  });

  it("unpacks an empty map", () => {
    const map = sectorMap(0, 0, undefined, { anchors: [] });
    expect(throughWire(map)).toStrictEqual(map);
  });

  it("rejects a packing it does not know", () => {
    const packed = packSectorMap(sectorMap(1, 1));
    expect(() =>
      unpackSectorMap({ ...packed, packing: 2 } as unknown as PackedSectorMap),
    ).toThrow("Unsupported sector map packing 2");
  });
});

/** Pack, send through the tRPC transformer and unpack, as the travel client does. */
const throughWire = (map: NormalizedSectorMap) =>
  unpackSectorMap(
    superjson.parse<PackedSectorMap>(superjson.stringify(packSectorMap(map))),
  );

/**
 * A map shaped like the published ones: a full row-major grid of a few terrain
 * kinds, one anchor per key, then decorations with authored size and offsets.
 */
const publishedStyleMap = (): NormalizedSectorMap => {
  const width = 26;
  const height = 26;
  const assets = ["grass.tuft", "tree.green.tall", "tree.green.round"];
  const anchors = [
    { key: "spawn.default", x: 13, y: 7 },
    { key: "shrine.default", x: 13, y: 5 },
  ];
  const decorations = Array.from({ length: 400 }, (_, i) => {
    const assetKey = assets[i % assets.length] as string;
    return {
      type: "decoration" as const,
      x: i % width,
      y: Math.floor(i / width),
      assetKey,
      anchorKey: assetKey,
      scale: Math.round((0.9 + (i % 13) / 10) * 100) / 100,
      offsetX: ((i % 21) - 10) / 100,
    };
  });
  return sectorMap(
    width,
    height,
    (x, y) => {
      if (y === 0)
        return { terrain: "water", zone: "water", blocked: true, walkCost: 4 };
      if (x === 13) return { zone: "road" };
      if ((x + y) % 11 === 0) return { decoration: false };
      return {};
    },
    {
      sector: 724,
      name: "Published Style Sector",
      anchors,
      metadata: {
        importedAt: "2026-07-22T08:19:01.346Z",
        source: "tiled",
        sourceHash: "54f994588986807c",
        tiledVersion: "1.10",
      },
      objects: [
        ...anchors.map(({ key, x, y }) => ({
          type: "anchor" as const,
          x,
          y,
          anchorKey: key,
        })),
        ...decorations,
      ].map((object, i) => ({ id: String(i + 1), ...object })),
    },
  );
};
