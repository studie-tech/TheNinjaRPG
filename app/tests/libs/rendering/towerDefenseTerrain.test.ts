import { describe, expect, it } from "bun:test";
import published from "@/libs/rendering/world3d/scenery.json";
import {
  isWorldTree,
  worldSceneryLayout,
} from "@/libs/rendering/world3d/sceneryLayout";
import {
  prepareWorldTowerDefenseTerrain,
  TOWER_DEFENSE_UNIT,
} from "@/libs/rendering/world3d/towerDefenseTerrain";
import { TD_SPAWN_RADIUS } from "@/libs/towerDefense/balance";

describe("tower defense terrain", () => {
  it.each(["a", "b", "c", "d", "e", "f"])(
    "frames an open fighting circle with sector ground cover for seed %s",
    (seed) => {
      const field = prepareWorldTowerDefenseTerrain(seed);
      for (const y of [-50, 50]) {
        for (const x of [-14, 14]) {
          const corner = field.terrainPoint(x, y);
          expect(field.grid.pointToHex(corner, { allowOutside: false })).toBeDefined();
        }
      }
      const { groups, missingAssets } = worldSceneryLayout(
        field.scenery,
        field.grid,
        published,
        field.dressing,
      );
      expect(missingAssets).toBe(0);
      const quadrants = new Set<number>();
      for (const [id, group] of groups) {
        if (!isWorldTree(id) && !id.startsWith("rock.")) continue;
        for (const { elements: m } of group.matrices) {
          const x = m[12] * field.scale + field.offset.x,
            z = m[14] * field.scale + field.offset.z;
          const radius = Math.hypot(x, z) / TOWER_DEFENSE_UNIT;
          expect(radius, id).toBeGreaterThan(TD_SPAWN_RADIUS);
          if (isWorldTree(id) && radius < TD_SPAWN_RADIUS + 7)
            quadrants.add(Math.floor((Math.atan2(z, x) * 2) / Math.PI));
        }
      }
      expect(quadrants.size).toBe(4);
      // Sector maps hold about one grass tuft or pebble per five tiles.
      const perTile =
        field.scenery.filter((entry) => entry.small).length / field.grid.size;
      expect(perTile).toBeGreaterThan(0.1);
      expect(perTile).toBeLessThan(0.3);
    },
  );
});
