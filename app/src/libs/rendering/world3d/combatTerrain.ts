import alea from "alea";
import { Grid } from "honeycomb-grid";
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
import { proceduralDecoration } from "@/libs/rendering/proceduralBiomes";
import { prepareCombatField } from "@/libs/rendering/scenes/combatTerrain";
import { terrainFrost } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
} from "@/libs/rendering/terrainElevation";
import published from "@/libs/rendering/world3d/scenery.json";
import {
  isWorldTree,
  worldSceneryLayout,
} from "@/libs/rendering/world3d/sceneryLayout";
import {
  WORLD_HEX_RADIUS,
  WORLD_WATER_DROP,
  type WorldTerrainData,
  worldGroundCorners,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";

/** Preserve seeded battle navigation while resolving physical terraces, water and scenery contacts. */
export const prepareWorldCombatTerrain = (
  battle: ReturnedBattle,
  prng: () => number,
  lightLayout: boolean,
  fillViewport = false,
) => {
  const width = 2 * WORLD_HEX_RADIUS * stackedHexWidths(battle.width);
  const field = prepareCombatField(width, battle, prng, lightLayout);
  const cells = new Map(
    [...field.grid].map((tile) => {
      const { spec } = tile;
      if (!spec) throw new Error("Combat terrain material is missing");
      // Use the same stride to climb a bank or a land terrace.
      tile.terraceRise = WORLD_WATER_DROP;
      return [
        tile,
        {
          isWater: spec.isWater,
          frost: terrainFrost(spec.key),
          relief: tile.level * 2 - 1,
        },
      ] as const;
    }),
  );
  applyTerrainField(
    field.grid,
    createTerrainField(cells, { singleStep: true }),
    (tile) => !!tile.spec?.isWater,
  );
  // The spectator terrain shares the biome noise, but never consumes gameplay
  // randomness or enters the grid used for range, picking and pathfinding.
  const border = fillViewport ? 17 : 0;
  const surface = fillViewport ? new Grid(field.grid) : field.grid;
  if (fillViewport) {
    const random = alea(battle.id, "surroundings");
    const apron: TerrainHex[] = [];
    for (let row = -border; row < battle.height + border; row++) {
      for (let col = -border; col < battle.width + border; col++) {
        if (field.grid.getHex({ col, row })) continue;
        const tile = surface.createHex({ col, row });
        const key = field.sample(tile);
        const distance = Math.max(
          -col,
          -row,
          col - battle.width + 1,
          row - battle.height + 1,
        );
        // Keep the boundary legible. Sparse distant props share the arena's instance batches.
        if (!lightLayout && distance > 1 && random() < 1.5 / distance) {
          const { description } = proceduralDecoration(random, key, tile);
          if (description) field.scenery.push(description);
        }
        tile.terraceRise = WORLD_WATER_DROP;
        tile.frozen = key === "ice";
        apron.push(tile);
      }
    }
    surface.setHexes(apron);
  }
  return {
    grid: field.grid,
    surface,
    // Flat-top columns are the tighter spacing. Reserve the ragged outer hexes
    // and a step of relief so the camera never frames the side of the mesh.
    cameraMargin: Math.max(0, border - 2) * 1.5 * WORLD_HEX_RADIUS,
    scenery: field.scenery,
  };
};

/** Resolve scenery before the first pose so late model loads never move a fighter.
 * Keep the logical tile, range checks and target overlays at their original coordinates. */
export const prepareCombatScenery = (
  data: Pick<
    ReturnType<typeof prepareWorldCombatTerrain>,
    "grid" | "scenery" | "surface"
  >,
  eye: { x: number; y: number; z: number },
  guidedFighters: { longitude: number; latitude: number }[] = [],
) => {
  const layout = worldSceneryLayout(data.scenery, data.surface, published);
  const obstacles: CombatObstacle[] = [];
  const length = Math.hypot(eye.x, eye.z);
  const forwardX = length ? eye.x / length : 0,
    forwardZ = length ? eye.z / length : 0,
    reachPerMetre = length / eye.y;
  // Project each tree onto this terrace along the opening sightline. A crown
  // can reach across hexes, but a steep view clears it sooner. Rocks and
  // cacti need only their base clearance.
  const gapTo = (o: CombatObstacle, x: number, z: number, ground: number) => {
    const dx = o.x - x,
      dz = o.z - z;
    const reach = o.top === undefined ? 0 : Math.max(0, o.top - ground) * reachPerMetre;
    const along = Math.min(reach, Math.max(0, dx * forwardX + dz * forwardZ));
    return Math.hypot(dx - along * forwardX, dz - along * forwardZ) - o.radius;
  };
  const maxOffset = WORLD_HEX_RADIUS * 0.55;
  // A canopy on the approach can hide both the fighter and the lesson's target.
  // Reserve one stride around each start once, without changing movement costs.
  const starts = guidedFighters.flatMap(({ longitude, latitude }) => {
    const tile = data.grid.getHex({ col: longitude, row: latitude });
    return tile
      ? [{ ...worldGroundPoint(tile, tile.width), y: worldGroundHeight(tile) }]
      : [];
  });
  for (const [id, { definition, matrices }] of layout.groups) {
    const tree = isWorldTree(id);
    if (!tree && !id.startsWith("rock.") && !id.startsWith("cactus.")) continue;
    for (let i = matrices.length - 1; i >= 0; i--) {
      const m = matrices[i]!.elements;
      const height = definition.displayHeight * Math.hypot(m[0], m[2]);
      // Leave space for a wide fighting stance and the root flare or stone cluster.
      const radius = tree ? 0.95 + height * 0.12 : 0.8 + Math.min(1, height * 0.6);
      const top = tree ? m[13] + definition.displayHeight * m[5] : undefined;
      const obstacle = { x: m[12], z: m[14], radius, top };
      if (
        tree &&
        starts.some((at) => gapTo(obstacle, at.x, at.z, at.y) < WORLD_HEX_RADIUS * 2)
      ) {
        matrices.splice(i, 1);
        continue;
      }
      obstacles.push(obstacle);
    }
  }
  const positions = new Map<TerrainHex, { x: number; z: number }>();
  if (obstacles.length)
    for (const tile of data.grid) {
      const centre = worldGroundPoint(tile, tile.width);
      const ground = worldGroundHeight(tile);
      const nearby = obstacles.filter(
        (o) => gapTo(o, centre.x, centre.z, ground) < maxOffset,
      );
      if (!nearby.length) continue;
      const clearance = (x: number, z: number) => {
        let gap = Infinity;
        for (const o of nearby) gap = Math.min(gap, gapTo(o, x, z, ground));
        return gap;
      };
      let best = clearance(centre.x, centre.z);
      if (best >= 0) continue;
      // Search from the centre out. Even in a dense grove the feet and selection
      // ring stay inside the hex, with the largest clearance available.
      for (const radius of [maxOffset / 2, maxOffset]) {
        for (let i = 0; i < 12; i++) {
          const angle = (i * Math.PI) / 6;
          const x = centre.x + Math.sin(angle) * radius,
            z = centre.z + Math.cos(angle) * radius;
          const gap = clearance(x, z);
          if (gap > best) {
            best = gap;
            positions.set(tile, { x, z });
          }
        }
        if (best >= 0) break;
      }
    }
  return { layout, positions };
};

/** Own terrain picking and bounded highlight passes without copying or recolouring the terrain buffers. */
export const createWorldCombatTerrain = (
  data: ReturnType<typeof prepareWorldCombatTerrain>,
  buffers: WorldTerrainData,
) => {
  const terrain = createWorldTerrainMesh(buffers);
  const cells = [...data.grid].map((tile) => ({ tile, color: 0x22302a }));
  const grid = new LineSegments(
    outlineGeometry(cells),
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
  const layers = [grid, fills, outlines];
  if (data.surface !== data.grid) {
    const boundary = new LineSegments(
      outlineGeometry(cells, true),
      new LineBasicMaterial({
        color: 0xffda83,
        transparent: true,
        opacity: 0.94,
        depthWrite: false,
      }),
    );
    boundary.name = "combat-boundary";
    boundary.renderOrder = 10;
    layers.push(boundary);
  }
  // Only meshes can block a pick. Three.js also tests hidden lines during recursive raycasts.
  for (const layer of layers) {
    if (layer instanceof LineSegments) layer.raycast = () => {};
  }
  terrain.container.add(...layers);
  let disposed = false;
  let previous: ReturnType<typeof combatHighlightPlan> | undefined;
  return {
    container: terrain.container,
    board: grid,
    pick: (ray: Parameters<typeof terrain.pick>[0]) => {
      const tile = terrain.pick(ray);
      return tile && data.grid.hasHex(tile) ? tile : null;
    },
    /** Grid visibility follows the player's preference without rebuilding its fixed geometry. */
    showGrid: (visible: boolean) => {
      grid.visible = visible;
    },
    /** Target fills and edges sit on each tile's visible face, including recessed water and raised land. */
    highlight: (plan: ReturnType<typeof combatHighlightPlan>) => {
      if (disposed || previous === plan) return;
      previous = plan;
      const edges = outlineGeometry(plan.edges),
        surface = highlightGeometry(data.grid, plan.tints);
      outlines.geometry.dispose();
      fills.geometry.dispose();
      outlines.geometry = edges;
      fills.geometry = surface;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const object of layers) {
        object.geometry.dispose();
        object.material.dispose();
      }
      terrain.dispose();
    },
  };
};

/** Shared borders at the same elevation are emitted once; the latest targeting colour owns an edge. */
const outlineGeometry = (
  selections: { tile: TerrainHex; color: number }[],
  perimeter = false,
) => {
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
      // Two neighbouring hexes cancel even across a terrace step.
      if (perimeter && edges.delete(key)) continue;
      edges.set(perimeter ? key : `${height}/${key}`, {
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
  grid: Grid<TerrainHex>,
  tints: ReturnType<typeof combatHighlightPlan>["tints"],
) => {
  const positions: number[] = [],
    colours: number[] = [];
  const color = new Color();
  // Fill the complete outlined footprint at combat height, including sloping banks.
  for (const tile of grid) {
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

type CombatObstacle = { x: number; z: number; radius: number; top?: number };
