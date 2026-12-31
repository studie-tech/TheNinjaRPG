import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import alea from "alea";
import sharp from "sharp";
import { boundsOverlap, worldSpriteBounds } from "@/libs/rendering/visibility";
import {
  insideStructure,
  planWorldSettlement,
  STRUCTURE_CLEARANCE,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";
import { WORLD_HEX_RADIUS } from "@/libs/rendering/world3d/terrain";
import {
  WORLD_ASSET_SOURCES,
  worldAssetSource,
} from "@/libs/rendering/worldAssetSources";
import {
  resolveWorldStructure,
  WORLD_STRUCTURE_ANCHOR_Y,
  WORLD_STRUCTURE_ART,
} from "@/libs/rendering/worldStructures";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import {
  createGenericStructure,
  createShrineStructure,
} from "@/libs/sector-map/structures";
import { mergeTerrainSpecs } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { villageLayouts } from "../../setup/villageLayouts";
import { worldArtDirectory, worldArtFile } from "../../setup/worldArt";

const migration = readFileSync(
  new URL("../../../drizzle/migrations/0132_mighty_thor.sql", import.meta.url),
  "utf8",
);
const plots = [
  ...migration.matchAll(
    /UNION ALL SELECT (NULL|'[^']+'), '([^']+)', (\d+), (\d+), (\d+), (\d+), '([^']+)'/g,
  ),
].map(([, village, route, x, y, nextX, nextY, image]) => ({
  village: village === "NULL" ? null : village!.slice(1, -1),
  route,
  x: Number(x),
  y: Number(y),
  nextX: Number(nextX),
  nextY: Number(nextY),
  image,
}));

describe("canonical village plots", () => {
  it("guards published artwork and saved coordinates while keeping arrival and hospital plots fixed", () => {
    expect(plots).toHaveLength(23);
    expect(migration).toContain(
      "s.`longitude` = plots.oldLongitude AND s.`latitude` = plots.oldLatitude AND s.`image` = CAST(plots.image AS BINARY)",
    );
    for (const plot of plots) {
      expect(
        Object.values(WORLD_STRUCTURE_ART).some(
          (art) =>
            art.route === plot.route &&
            (plot.village === null || art.village === plot.village),
        ),
      ).toBe(true);
      expect(plot.image).toBeTruthy();
      expect(["", "/hospital", "/alliancehall"]).not.toContain(plot.route!);
      expect(plot.nextX).toBeGreaterThanOrEqual(3);
      expect(plot.nextX).toBeLessThanOrEqual(22);
      expect(plot.nextY).toBeGreaterThanOrEqual(3);
      expect(plot.nextY).toBeLessThanOrEqual(22);
    }
    expect(
      plots
        .filter((plot) => plot.village === null)
        .map((plot) => plot.route)
        .sort(),
    ).toEqual(["/academy", "/battlearena"]);
    expect(migration).toContain("v.`type` IN ('HIDEOUT', 'STRONGHOLD')");
  });

  for (const layout of villageLayouts) {
    const map: NormalizedSectorMap = {
      formatVersion: 1,
      sector: layout.sector,
      name: layout.name,
      width: 26,
      height: 26,
      tiles: Array.from({ length: 676 }, (_, i) => ({
        x: i % 26,
        y: Math.floor(i / 26),
        terrain: "ground",
        walkCost: 1,
        blocked: false,
        zone: "village",
        battleBiome: "ground",
      })),
      objects: [],
      anchors: [{ key: "shrine.default", x: 13, y: 5 }],
      exits: [],
    };
    const structures = layout.structures.map(([route, x, y]) => {
      const art = Object.values(WORLD_STRUCTURE_ART).find(
        (art) => art.village === layout.name && art.route === route,
      )!;
      const move = plots.find(
        (plot) =>
          plot.village === layout.name &&
          plot.route === route &&
          plot.x === x &&
          plot.y === y,
      );
      return createGenericStructure({
        name: route,
        route,
        image: art.sourceImage,
        longitude: move?.nextX ?? x,
        latitude: move?.nextY ?? y,
      });
    });
    structures.push(createShrineStructure(map, 1));
    const { grid } = prepareSectorGrid(
      1000,
      alea(1),
      1,
      structures,
      map,
      mergeTerrainSpecs([]),
      null,
    );
    it(`keeps ${layout.name} service entrances clear of neighbouring buildings`, () => {
      const { sites } = planWorldSettlement(grid, structures, map, null);
      expect(sites).toHaveLength(structures.length);
      for (const site of sites) {
        expect(site.definition).toBeDefined();
        const footprint = structureFootprint(site.point, site.definition!, site.yaw);
        for (const other of sites) {
          if (other === site) continue;
          expect(
            insideStructure(
              footprint,
              other.point.x,
              other.point.z,
              WORLD_HEX_RADIUS + STRUCTURE_CLEARANCE,
            ),
          ).toBeFalse();
        }
      }
    });

    const sprites = structures.map((structure) => {
      const tile = grid.getHex({ col: structure.longitude, row: structure.latitude })!;
      const art = resolveWorldStructure(structure.image, structure.route)!;
      const size = tile.height * art.height;
      const bounds = worldSpriteBounds({
        x: tile.x,
        y: tile.y,
        width: (size * art.frame.width) / art.frame.height,
        height: size,
        anchorX: 0.5,
        anchorY: WORLD_STRUCTURE_ANCHOR_Y,
        rotation: 0,
      });
      return {
        route: structure.route,
        image: art.filepath,
        frame: art.frame,
        size,
        bounds,
      };
    });
    const pairs = sprites.flatMap((a, index) =>
      sprites
        .slice(index + 1)
        .filter((b) => boundsOverlap(a.bounds, b.bounds))
        .map((b) => ({ a, b, ab: a.bounds, bb: b.bounds })),
    );
    it(`keeps ${layout.name} building envelopes from substantially obscuring each other`, () => {
      for (const { a, b, ab, bb } of pairs) {
        const overlap =
          Math.max(0, Math.min(ab.maxX, bb.maxX) - Math.max(ab.minX, bb.minX)) *
          Math.max(0, Math.min(ab.maxY, bb.maxY) - Math.max(ab.minY, bb.minY));
        expect(
          overlap /
            Math.min((ab.maxX - ab.minX) * a.size, (bb.maxX - bb.minX) * b.size),
        ).toBeLessThan(0.15);
      }
    });

    it.skipIf(!worldArtDirectory)(
      `keeps ${layout.name} painted facades and roof silhouettes distinct`,
      async () => {
        const images = new Map(
          await Promise.all(
            [...new Set(sprites.map((sprite) => sprite.image))].map(async (image) => {
              const key = Object.keys(WORLD_ASSET_SOURCES).find(
                (key) => worldAssetSource(key) === worldAssetSource(image),
              )!;
              return [
                image,
                await sharp(worldArtFile(key))
                  .ensureAlpha()
                  .raw()
                  .toBuffer({ resolveWithObject: true }),
              ] as const;
            }),
          ),
        );
        const step = grid.toArray()[0]!.height / 32;
        for (const { a, b, ab, bb } of pairs) {
          let covered = 0;
          for (
            let y = Math.max(ab.minY, bb.minY) + step / 2;
            y < Math.min(ab.maxY, bb.maxY);
            y += step
          )
            for (
              let x = Math.max(ab.minX, bb.minX) + step / 2;
              x < Math.min(ab.maxX, bb.maxX);
              x += step
            ) {
              const isOpaque = (sprite: typeof a, bounds: typeof ab) => {
                const { data, info } = images.get(sprite.image)!,
                  frame = sprite.frame;
                const u = Math.floor(
                  ((x - bounds.minX) / (bounds.maxX - bounds.minX)) * frame.width,
                );
                const v = Math.floor(((bounds.maxY - y) / sprite.size) * frame.height);
                return data[((frame.y + v) * info.width + frame.x + u) * 4 + 3]! >= 128;
              };
              if (isOpaque(a, ab) && isOpaque(b, bb)) covered++;
            }
          const overlap =
            (covered * step * step) /
            Math.min((ab.maxX - ab.minX) * a.size, (bb.maxX - bb.minX) * b.size);
          expect(overlap, `${a.route} / ${b.route}`).toBeLessThan(0.005);
        }
      },
    );
  }
});
