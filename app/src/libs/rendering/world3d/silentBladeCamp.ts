import alea from "alea";
import { Box3, Group, Matrix4, PointLight, Vector3 } from "three";
import { silentBladeOpenSpot } from "@/libs/rendering/silentBladePresentation";
import {
  arenaDressing,
  createWorldArenaTerrain,
  prepareWorldArenaTerrain,
} from "@/libs/rendering/world3d/arenaTerrain";
import { createCameraSightLine } from "@/libs/rendering/world3d/cameraSightLine";
import { configureWorldFoliage } from "@/libs/rendering/world3d/foliage";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { finishPropBatch } from "@/libs/rendering/world3d/propSurface";
import published from "@/libs/rendering/world3d/scenery.json";
import type { WorldSceneryCatalog } from "@/libs/rendering/world3d/sceneryLayout";
import { SB_REGION_INFO } from "@/libs/silentBlade/content";
import type { SbLevel } from "@/libs/silentBlade/level";
import type { SbBlock } from "@/libs/silentBlade/nav";

/** Simulation distances are isotropic metres; compressed map-pixel Y never becomes an actor coordinate. */
export const SILENT_BLADE_UNIT = 1.5;

/** Prepare regular physical hexes without altering the continuous simulation's walkable camp. */
export const prepareSilentBladeCamp = (level: SbLevel) =>
  prepareWorldArenaTerrain({
    biome: SB_REGION_INFO[level.region].biome,
    half: level.half,
    unitsPerHex: 2,
    margin: 28,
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
    container = new Group();
  const sight = createCameraSightLine();
  const cover = level.blocks.map((block) => {
    const w = block.hw * SILENT_BLADE_UNIT,
      d = block.hh * SILENT_BLADE_UNIT;
    const h = block.kind === "hut" ? 3 : block.kind === "tree" ? 4 : 1.45;
    return {
      frame: new Matrix4()
        .makeRotationY(campYaw(block))
        .setPosition(plan.point(block.x, block.y)),
      bounds: new Box3(new Vector3(-w, 0, -d), new Vector3(w, h, d)),
    };
  });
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
        ...block,
        width: block.hw * 2,
        depth: block.hh * 2,
        height: 3,
      });
      if (random() < 0.7) {
        const { x: c, y: s } = block.axis ?? { x: 1, y: 0 };
        const u = (block.x * c + block.y * s > 0 ? -1 : 1) * (block.hw + 0.35),
          v = -block.hh + 0.1;
        add("lantern-post", {
          x: block.x + c * u - s * v,
          y: block.y + s * u + c * v,
          height: 2,
        });
      }
    } else if (block.kind === "crate")
      add(block.hw > 0.6 ? "crates-wide" : "crate", {
        ...block,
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
  let terrain: Awaited<ReturnType<typeof createWorldArenaTerrain>> | undefined;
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
    terrain?.dispose();
    for (const batch of batches) batch.dispose();
    for (const lease of leases) lease.release(signal);
    container.removeFromParent();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const results = await Promise.allSettled([
      createWorldArenaTerrain(
        () => ({
          ...plan,
          dressing: arenaDressing(
            plan,
            Math.floor(alea(level.key)() * 0xffffffff),
            (x, y) => Math.max(Math.abs(x), Math.abs(y)) < level.half + 2,
          ),
        }),
        signal,
        "Camp",
      ).then((model) => {
        terrain = model;
        container.add(model.container);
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
        if (definition.wind)
          configureWorldFoliage(batch.container, `camp.${id}`, id === "bush-snow");
        else finishPropBatch(batch.container);
        batches.push(batch);
        container.add(batch.container);
      }),
    ]);
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    if (!terrain) throw new Error("Camp scenery is unavailable");
    const light = fire ? new PointLight(0xffb04c, 1.5, 5, 2) : undefined;
    if (fire && light) {
      light.position.copy(plan.point(fire.x, fire.y, 0.6));
      container.add(light);
    }
    return {
      ...plan,
      container,
      dispose,
      updateCulling: terrain.updateCulling,
      cameraLimit(target: Vector3, eye: Vector3) {
        let limit = 1;
        for (const { frame, bounds } of cover)
          limit = Math.min(limit, sight(target, eye, frame, bounds));
        return limit;
      },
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
        finishPropBatch(pouches.container);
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
  // Centre before turning so off-centre source pivots cannot shift cover.
  return new Matrix4()
    .makeRotationY(campYaw(p))
    .setPosition(point)
    .multiply(
      new Matrix4()
        .makeScale(sx, sy, sz)
        .setPosition(-centre.x * sx, -bounds.min.y * sy, -centre.z * sz),
    );
};

const campYaw = ({ axis }: Placement) => (axis ? Math.atan2(axis.y, axis.x) : 0);

type Placement = {
  axis?: SbBlock["axis"];
  x: number;
  y: number;
  width?: number;
  depth?: number;
  height?: number;
};
