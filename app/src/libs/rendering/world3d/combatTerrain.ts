import {
  BufferAttribute,
  BufferGeometry,
  Color,
  LineBasicMaterial,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
} from "three";
import type { ReturnedBattle } from "@/libs/combat/types";
import { stackedHexWidths, type TerrainHex } from "@/libs/hexgrid";
import type { combatHighlightPlan } from "@/libs/rendering/combatHighlights";
import { prepareCombatField } from "@/libs/rendering/scenes/combatTerrain";
import { terrainFrost } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
} from "@/libs/rendering/terrainElevation";
import {
  buildWorldTerrain,
  WORLD_HEX_RADIUS,
  WORLD_WATER_DROP,
  worldGroundCorners,
  worldGroundHeight,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";

/** Preserve seeded battle navigation while resolving physical terraces, water and scenery contacts. */
export const prepareWorldCombatTerrain = (
  battle: ReturnedBattle,
  prng: () => number,
  lightLayout: boolean,
) => {
  const width = 2 * WORLD_HEX_RADIUS * stackedHexWidths(battle.width);
  const field = prepareCombatField(width, battle, prng, lightLayout);
  const cells = new Map(
    [...field.grid].map((tile) => {
      const look = field.looks.get(`${tile.col},${tile.row}`);
      if (!look) throw new Error("Combat terrain look is missing");
      tile.spec = look.spec;
      // Use the same stride to climb a bank or a land terrace.
      tile.terraceRise = WORLD_WATER_DROP;
      return [
        tile,
        {
          isWater: look.spec.isWater,
          frost: terrainFrost(look.spec.key),
          relief: tile.level * 2 - 1,
        },
      ] as const;
    }),
  );
  applyTerrainField(
    field.grid,
    createTerrainField(field.grid, cells, { singleStep: true }),
    (tile) => !!tile.spec?.isWater,
  );
  return {
    grid: field.grid,
    terrain: buildWorldTerrain(field.grid),
    scenery: field.scenery,
  };
};

/** Own terrain picking and bounded highlight passes without copying or recolouring the terrain buffers. */
export const createWorldCombatTerrain = (
  data: ReturnType<typeof prepareWorldCombatTerrain>,
) => {
  const terrain = createWorldTerrainMesh(data.terrain);
  const grid = new LineSegments(
    outlineGeometry([...data.grid].map((tile) => ({ tile, color: 0x22302a }))),
    new LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
      opacity: 0.35,
    }),
  );
  grid.name = "combat-hex-grid";
  grid.renderOrder = 9;
  grid.visible = false;
  const outlines = new LineSegments(
    new BufferGeometry(),
    new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
  );
  outlines.name = "combat-target-outlines";
  outlines.renderOrder = 11;
  const fills = new Mesh(
    new BufferGeometry(),
    new MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      depthWrite: false,
    }),
  );
  fills.name = "combat-target-fills";
  // Target overlays clear ground decals and surface clips; depth testing still keeps them behind fighters.
  fills.renderOrder = 10;
  terrain.container.add(grid, fills, outlines);
  let disposed = false;
  let previous: ReturnType<typeof combatHighlightPlan> | undefined;
  return {
    container: terrain.container,
    pick: terrain.pick,
    /** Grid visibility follows the player's preference without rebuilding its fixed geometry. */
    showGrid: (visible: boolean) => {
      grid.visible = visible;
    },
    /** Target fills and edges sit on each tile's visible face, including recessed water and raised land. */
    highlight: (plan: ReturnType<typeof combatHighlightPlan>) => {
      if (disposed || previous === plan) return;
      previous = plan;
      const edges = outlineGeometry(plan.edges),
        surface = highlightGeometry(data.terrain, plan.tints);
      outlines.geometry.dispose();
      fills.geometry.dispose();
      outlines.geometry = edges;
      fills.geometry = surface;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const object of [grid, fills, outlines]) {
        object.geometry.dispose();
        object.material.dispose();
      }
      terrain.dispose();
    },
  };
};

/** Shared borders at the same elevation are emitted once; the latest targeting colour owns an edge. */
const outlineGeometry = (selections: { tile: TerrainHex; color: number }[]) => {
  const edges = new Map<string, { points: number[]; color: number }>();
  for (const { tile, color } of selections) {
    const height = worldGroundHeight(tile) + 0.045;
    const points = worldGroundCorners(tile);
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      const key = [a, b]
        .map((point) => `${Math.round(point.x * 1e5)},${Math.round(point.z * 1e5)}`)
        .sort()
        .join("/");
      edges.set(`${height}/${key}`, {
        points: [a.x, height, a.z, b.x, height, b.z],
        color,
      });
    }
  }
  const positions: number[] = [],
    colours: number[] = [];
  const tint = new Color();
  for (const edge of edges.values()) {
    positions.push(...edge.points);
    tint.setHex(edge.color);
    colours.push(tint.r, tint.g, tint.b, tint.r, tint.g, tint.b);
  }
  return new BufferGeometry()
    .setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
    .setAttribute("color", new BufferAttribute(new Float32Array(colours), 3));
};

/** A transparent top-face pass leaves the reusable solid/water geometry and cliff colours untouched. */
const highlightGeometry = (
  terrain: ReturnType<typeof buildWorldTerrain>,
  tints: ReturnType<typeof combatHighlightPlan>["tints"],
) => {
  const positions: number[] = [],
    colours: number[] = [];
  const color = new Color();
  // Fill the complete outlined footprint at combat height, including sloping banks.
  for (const tile of terrain.tiles) {
    const tint = tints.get(`${tile.col},${tile.row}`);
    if (!tint) continue;
    const points = worldGroundCorners(tile),
      height = worldGroundHeight(tile) + 0.04;
    const root = points[0];
    if (!root) continue;
    color.set(tint.color);
    for (let i = 1; i < points.length - 1; i++) {
      const a = points[i],
        b = points[i + 1];
      if (!a || !b) continue;
      for (const point of [root, a, b]) {
        positions.push(point.x, height, point.z);
        colours.push(color.r, color.g, color.b, tint.strength);
      }
    }
  }
  return new BufferGeometry()
    .setAttribute("position", new BufferAttribute(new Float32Array(positions), 3))
    .setAttribute("color", new BufferAttribute(new Float32Array(colours), 4));
};
