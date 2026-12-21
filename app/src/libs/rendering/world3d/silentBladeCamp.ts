import alea from "alea";
import { Box3, Group, Matrix4, PointLight, Vector3 } from "three";
import { silentBladeOpenSpot } from "@/libs/rendering/silentBladePresentation";
import { createArenaScenery } from "@/libs/rendering/world3d/arenaScenery";
import { prepareWorldArenaTerrain } from "@/libs/rendering/world3d/arenaTerrain";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import published from "@/libs/rendering/world3d/scenery.json";
import type { WorldSceneryCatalog } from "@/libs/rendering/world3d/sceneryLayout";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";
import { SB_REGION_INFO } from "@/libs/silentBlade/content";
import type { SbLevel } from "@/libs/silentBlade/level";

/** Simulation distances are isotropic metres; compressed map-pixel Y never becomes an actor coordinate. */
export const SILENT_BLADE_UNIT = 1.5;

/** Prepare regular physical hexes without altering the continuous simulation's walkable camp. */
export const prepareSilentBladeCamp = (level: SbLevel) =>
  prepareWorldArenaTerrain({
    biome: SB_REGION_INFO[level.region].biome,
    half: level.half,
    seed: `silentBlade:${level.key}`,
    ponds: level.ponds,
    blocks: level.blocks,
    unit: SILENT_BLADE_UNIT,
  });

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
  let scenery: Awaited<ReturnType<typeof createArenaScenery>> | undefined;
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
      createArenaScenery(plan, signal).then((model) => {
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
    if (!scenery) throw new Error("Camp scenery is unavailable");
    const light = fire ? new PointLight(0xffb04c, 1.5, 5, 2) : undefined;
    if (fire && light) {
      light.position.copy(plan.point(fire.x, fire.y, 0.6));
      container.add(light);
    }
    return {
      ...plan,
      container,
      dispose,
      missingAssets: scenery.missingAssets,
      updateCulling: scenery.updateCulling,
      setLocalLights(enabled: boolean) {
        if (light) light.visible = enabled;
      },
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
