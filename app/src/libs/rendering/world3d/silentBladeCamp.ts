import alea from "alea";
import { createNoise2D } from "simplex-noise";
import { Box3, Group, Matrix4, PointLight, Vector3 } from "three";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import { createHexGrid } from "@/libs/hexgrid";
import {
  fieldObstacleDescription,
  getProceduralTerrain,
  proceduralDecoration,
} from "@/libs/rendering/proceduralBiomes";
import { arenaFieldLevel } from "@/libs/rendering/scenes/towerDefenseTerrain";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import { silentBladeOpenSpot } from "@/libs/rendering/silentBladePresentation";
import { terrainFrost } from "@/libs/rendering/terrainData";
import {
  applyTerrainField,
  createTerrainField,
} from "@/libs/rendering/terrainElevation";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { createWorldScenery } from "@/libs/rendering/world3d/scenery";
import published from "@/libs/rendering/world3d/scenery.json";
import type { WorldSceneryCatalog } from "@/libs/rendering/world3d/sceneryLayout";
import {
  buildWorldTerrain,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { SB_REGION_INFO } from "@/libs/silentBlade/content";
import type { SbLevel } from "@/libs/silentBlade/level";

/** Simulation distances are isotropic metres; compressed map-pixel Y never becomes an actor coordinate. */
export const SILENT_BLADE_UNIT = 1.5;

/** Prepare regular physical hexes without altering the continuous simulation's walkable camp. */
export const prepareSilentBladeCamp = (level: SbLevel) => {
  const biome = SB_REGION_INFO[level.region].biome,
    reach = level.half + 8;
  const columns = Math.ceil((2 * reach) / 0.75),
    rows = Math.ceil((2 * reach) / (Math.sqrt(3) / 2));
  const grid = createHexGrid(100, columns, rows, { x: 0, y: 0 });
  const middle = grid.getHex({
    col: Math.floor(columns / 2),
    row: Math.floor(rows / 2),
  });
  if (!middle) throw new Error("The camp has no ground");
  const width = middle.width,
    yUnit = (width * HEX_ASPECT_RATIO * 2) / Math.sqrt(3);
  const nativeCentre = worldGroundPoint(middle, width),
    scale = SILENT_BLADE_UNIT / (2 * WORLD_HEX_RADIUS);
  const terrainPoint = (x: number, y: number) => ({
    x: middle.x + x * width,
    y: middle.y + y * yUnit,
  });
  const simulationPoint = (p: { x: number; y: number }) => ({
    x: (p.x - middle.x) / width,
    y: (p.y - middle.y) / yUnit,
  });
  const random = alea(`silentBlade:${level.key}`),
    noise = createNoise2D(random),
    detail = createNoise2D(random);
  const scenery: WorldSpriteDescription[] = [];
  const field = { half: level.half, ponds: level.ponds, obstacles: [] };
  for (const tile of grid) {
    const at = simulationPoint(tile);
    tile.level = arenaFieldLevel(
      field,
      biome,
      noise(at.x * 0.04, at.y * 0.04) / 2 + 0.5,
      at,
    );
    tile.assetStrength = detail(at.x * 0.04, at.y * 0.04) / 2 + 0.5;
    tile.spec = getProceduralTerrain(tile, biome).spec;
    const inside = Math.max(Math.abs(at.x), Math.abs(at.y)) < level.half + 1;
    const prop = proceduralDecoration(random, tile.spec.key, tile, inside).description;
    if (prop && (!prop.small || random() < 0.4)) scenery.push(prop);
  }
  const cells = new Map(
    [...grid].map((tile) => {
      const at = simulationPoint(tile),
        spec = tile.spec;
      if (!spec) throw new Error("The camp has no terrain material");
      return [
        tile,
        {
          isWater: spec.isWater,
          frost: terrainFrost(spec.key),
          flat: Math.max(Math.abs(at.x), Math.abs(at.y)) < level.half + 1,
          relief: tile.level * 2 - 1,
        },
      ] as const;
    }),
  );
  applyTerrainField(
    grid,
    createTerrainField(grid, cells),
    (tile) => !!tile.spec?.isWater,
  );
  for (const [i, block] of level.blocks.entries()) {
    if (block.kind !== "tree" && block.kind !== "rock") continue;
    const p = terrainPoint(block.x, block.y);
    scenery.push(
      fieldObstacleDescription(
        block.kind,
        biome,
        random(),
        p.x,
        p.y,
        middle.height,
        `block:${i}`,
      ),
    );
  }
  const height = (x: number, y: number) => {
    const tile = grid.pointToHex(terrainPoint(x, y), { allowOutside: false });
    return tile ? worldGroundHeight(tile) * scale : 0;
  };
  return {
    grid,
    scenery,
    data: buildWorldTerrain(grid),
    scale,
    offset: new Vector3(-nativeCentre.x * scale, 0, -nativeCentre.z * scale),
    terrainPoint,
    simulationPoint,
    height,
    point: (x: number, y: number, above = 0, target = new Vector3()) =>
      target.set(x * SILENT_BLADE_UNIT, height(x, y) + above, -y * SILENT_BLADE_UNIT),
  };
};

/** Own terrain and instanced camp props; block extents, rather than painted sprite anchors, determine fitting. */
export const createWorldSilentBladeCamp = async (
  level: SbLevel,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const plan = prepareSilentBladeCamp(level),
    container = new Group(),
    ground = new Group();
  ground.scale.setScalar(plan.scale);
  ground.position.copy(plan.offset);
  container.add(ground);
  const terrain = createWorldTerrainMesh(plan.data);
  ground.add(terrain.container);
  const catalogue: WorldSceneryCatalog = published;
  const leases: ReturnType<typeof acquireModelMedia>[] = [],
    batches: ReturnType<typeof instanceWorldModel>[] = [];
  const requests = new Map<string, Placement[]>();
  const add = (id: string, p: Placement) => {
    let group = requests.get(id);
    if (!group) {
      group = [];
      requests.set(id, group);
    }
    group.push(p);
  };
  const style =
    level.region === "hyorin"
      ? "snow"
      : SB_REGION_INFO[level.region].biome === "dessert"
        ? "desert"
        : "ground";
  const random = alea(`silentBlade:decor:${level.key}`);
  for (const block of level.blocks) {
    if (block.kind === "hut") {
      add(`hut-${style}-${block.hw >= block.hh ? "wide" : "tall"}`, {
        x: block.x,
        y: block.y,
        width: block.hw * 2,
        depth: block.hh * 2,
        height: 3,
      });
      if (random() < 0.7)
        add("lantern-post", {
          x: block.x + (block.x > 0 ? -1 : 1) * (block.hw + 0.35),
          y: block.y - block.hh + 0.1,
          height: 2,
        });
    } else if (block.kind === "crate")
      add(block.hw > 0.6 ? "crates-wide" : "crate", {
        x: block.x,
        y: block.y,
        width: block.hw * 2,
        depth: block.hh * 2,
      });
  }
  for (const bush of level.bushes)
    add(`bush-${style}`, {
      x: bush.x,
      y: bush.y,
      width: bush.radius * 2,
      depth: bush.radius * 2,
    });
  const fire = silentBladeOpenSpot(level, random);
  if (fire) add("campfire", { ...fire, height: 0.65 });
  requests.set("pouch", []);
  let scenery: Awaited<ReturnType<typeof createWorldScenery>> | undefined;
  let pouchSource:
    | Awaited<ReturnType<typeof acquireModelMedia>["resource"]>
    | undefined;
  let pouches: ReturnType<typeof instanceWorldModel> | undefined,
    pouchKey = "",
    disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    pouches?.dispose();
    terrain.dispose();
    scenery?.dispose();
    for (const batch of batches) batch.dispose();
    for (const lease of leases) lease.release();
    container.removeFromParent();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const results = await Promise.allSettled([
      createWorldScenery(plan.scenery, plan.grid, signal, Infinity).then((model) => {
        scenery = model;
        // Missing cover would leave an invisible obstacle that still blocks bodies and sight.
        if (model.missingAssets) throw new Error("Camp scenery is unavailable");
        ground.add(model.container);
      }),
      ...[...requests].map(async ([id, placements]) => {
        const definition = catalogue.models[`camp.${id}`];
        if (!definition) throw new Error(`Camp model is unavailable: ${id}`);
        const lease = acquireModelMedia(definition.media);
        leases.push(lease);
        const source = await lease.resource;
        signal.throwIfAborted();
        if (id === "pouch") {
          pouchSource = source;
          return;
        }
        const box = new Box3().setFromObject(source.scene);
        const batch = instanceWorldModel(
          source.scene,
          placements.map((p) => campModelPlacement(box, p, plan)),
          Infinity,
          definition.wind,
        );
        batches.push(batch);
        container.add(batch.container);
      }),
    ]);
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    if (fire) {
      const light = new PointLight(0xffb04c, 1.5, 5, 2);
      light.position.copy(plan.point(fire.x, fire.y, 0.6));
      container.add(light);
    }
    return {
      ...plan,
      container,
      dispose,
      missingAssets: scenery?.missingAssets ?? 0,
      /** Rebuild the small pickup batch only when a pouch appears or is collected, reusing its media lease. */
      syncPouches: (values: readonly { id: number; x: number; y: number }[]) => {
        const key = values.map((p) => p.id).join(",");
        if (disposed || key === pouchKey || !pouchSource) return;
        pouchKey = key;
        pouches?.dispose();
        const box = new Box3().setFromObject(pouchSource.scene);
        pouches = instanceWorldModel(
          pouchSource.scene,
          values.map((p) => campModelPlacement(box, { ...p, height: 0.55 }, plan)),
        );
        container.add(pouches.container);
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** Fit a model's complete horizontal silhouette inside its simulation rectangle, keeping its base on the ground. */
export const campModelPlacement = (
  bounds: Box3,
  p: Placement,
  plan: Pick<ReturnType<typeof prepareSilentBladeCamp>, "point">,
) => {
  const size = bounds.getSize(new Vector3()),
    centre = bounds.getCenter(new Vector3());
  const sx = p.width
    ? (p.width * SILENT_BLADE_UNIT) / size.x
    : (p.height ?? 1) / size.y;
  const sz = p.depth ? (p.depth * SILENT_BLADE_UNIT) / size.z : sx;
  const sy = p.height ? p.height / size.y : Math.min(sx, sz);
  const point = plan.point(p.x, p.y);
  return new Matrix4()
    .makeScale(sx, sy, sz)
    .setPosition(
      point.x - centre.x * sx,
      point.y - bounds.min.y * sy,
      point.z - centre.z * sz,
    );
};

type Placement = {
  x: number;
  y: number;
  width?: number;
  depth?: number;
  height?: number;
};
