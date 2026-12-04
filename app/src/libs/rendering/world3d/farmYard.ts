import { Group, InstancedMesh, Matrix4, Quaternion, Vector3 } from "three";
import { FARM_PLOT_COLUMNS } from "@/drizzle/constants";
import {
  FARM_PLOT_SPACING,
  FARM_SOIL_HEIGHT,
  farmPlotPosition,
} from "@/libs/rendering/scenes/farmLayout";
import { prepareWorldArenaTerrain } from "@/libs/rendering/world3d/arenaTerrain";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import {
  acquireModelMedia,
  type ModelMediaReference,
} from "@/libs/rendering/world3d/modelMedia";
import { createWorldTerrainMesh } from "@/libs/rendering/world3d/terrainMesh";

/** A level working yard sits within a raised hex landscape; beds and fences retain their physical scale. */
export const createFarmYard = async (
  references: Record<"soil" | "fence" | "potting-shed", ModelMediaReference>,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const leases = (["soil", "fence", "potting-shed"] as const).map((key) =>
      acquireModelMedia(references[key]),
    ),
    container = new Group();
  const plan = prepareWorldArenaTerrain({
      biome: "ground",
      half: 8,
      margin: 10,
      unit: 1,
      seed: "farm-yard",
      ponds: [],
      blocks: [],
    }),
    terrain = createWorldTerrainMesh(plan.data);
  terrain.container.scale.setScalar(plan.scale);
  terrain.container.position.copy(plan.offset);
  terrain.container.position.y -= plan.height(0, 0) + FARM_SOIL_HEIGHT;
  container.add(terrain.container);
  const pools: ReturnType<typeof createWorldModelInstances>[] = [];
  let disposed = false,
    laidOut = -1;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const lease of leases) lease.release();
    for (const pool of pools) pool.dispose();
    terrain.dispose();
    container.removeFromParent();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const sources = await Promise.all(leases.map((lease) => lease.resource));
    signal.throwIfAborted();
    for (const [i, source] of sources.entries()) {
      const pool = createWorldModelInstances(source.scene, i === 1 ? 64 : 20);
      pools.push(pool);
      pool.container.traverse((part) => {
        if (part instanceof InstancedMesh) part.castShadow = true;
      });
      container.add(pool.container);
    }
    const [soil, fence, shed] = pools;
    if (!soil || !fence || !shed) throw new Error("Farm yard is incomplete");
    const matrix = new Matrix4(),
      q = new Quaternion(),
      up = new Vector3(0, 1, 0),
      pos = new Vector3(),
      scale = new Vector3(1, 1, 1);
    return {
      container,
      dispose,
      /** Reuse every bed buffer; only a plot-count change rebuilds the surrounding fence placement. */
      render: (
        total: number,
        expansion: ReadonlyMap<number, number>,
        hovered: number | null,
      ) => {
        soil.begin(total);
        for (let slot = 0; slot < total; slot++) {
          const at = farmPlotPosition(slot, total),
            size = expansion.get(slot) ?? 1;
          pos.set(at.x, 0, at.y);
          q.identity();
          scale.set(size, Math.max(0.01, size), size);
          soil.add(
            matrix.compose(pos, q, scale),
            slot === hovered ? 0xe2f7d3 : 0xffffff,
          );
        }
        soil.commit();
        if (total === laidOut) return;
        laidOut = total;
        const half =
          (Math.max(1, Math.ceil(total / FARM_PLOT_COLUMNS)) * FARM_PLOT_SPACING) / 2;
        fence.begin(64);
        scale.set(1, 1, 1);
        for (let i = 0; i < 12; i++) {
          pos.set(i - 5.5, -FARM_SOIL_HEIGHT, -half - 4);
          q.identity();
          fence.add(matrix.compose(pos, q, scale));
        }
        const count = Math.ceil(half * 2 + 5);
        for (const side of [-1, 1])
          for (let i = 0; i < count; i++) {
            pos.set(side * 6, -FARM_SOIL_HEIGHT, -half - 3.5 + i);
            q.setFromAxisAngle(up, Math.PI / 2);
            fence.add(matrix.compose(pos, q, scale));
          }
        fence.commit();
        shed.begin(1);
        pos.set(-3.7, -FARM_SOIL_HEIGHT, -half - 1.9);
        q.identity();
        shed.add(matrix.compose(pos, q, scale));
        shed.commit();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
