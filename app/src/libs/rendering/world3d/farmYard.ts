import {
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PlaneGeometry,
  Quaternion,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import { FARM_PLOT_COLUMNS } from "@/drizzle/constants";
import {
  FARM_PLOT_SPACING,
  FARM_SOIL_HEIGHT,
} from "@/libs/rendering/scenes/farmLayout";
import { createFarmBeds } from "@/libs/rendering/world3d/farmBeds";
import { createFarmBorder } from "@/libs/rendering/world3d/farmBorder";
import { createFarmOrchard } from "@/libs/rendering/world3d/farmOrchard";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import {
  acquireModelMedia,
  type ModelMediaReference,
} from "@/libs/rendering/world3d/modelMedia";
import { configurePropSurface } from "@/libs/rendering/world3d/propSurface";
import { configureWorldTerrainSurface } from "@/libs/rendering/world3d/terrainSurface";
import type { WorldDetails } from "@/libs/visualEffects";
import type { FarmPlotState } from "@/validators/farming";

/** The fenced working yard is fixed to the playable rows, including a partial final row. */
export const createFarmYard = async (
  references: Record<"fence" | "potting-shed", ModelMediaReference>,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const leases = (["fence", "potting-shed"] as const).map((key) =>
      acquireModelMedia(references[key]),
    ),
    container = new Group();
  const terrain = createFarmLawn();
  const lamp = { value: 0 },
    border = createFarmBorder(terrain.material, lamp),
    beds = createFarmBeds(),
    orchard = createFarmOrchard(lamp);
  container.add(terrain, border.mesh, beds.mesh, orchard.mesh);
  const pools: ReturnType<typeof createWorldModelInstances>[] = [];
  let disposed = false,
    laidOut = -1;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const lease of leases) lease.release(signal);
    for (const pool of pools) pool.dispose();
    beds.dispose();
    orchard.dispose();
    border.dispose();
    terrain.geometry.dispose();
    terrain.material.dispose();
    container.removeFromParent();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const sources = await Promise.all(leases.map((lease) => lease.resource));
    signal.throwIfAborted();
    for (const [i, source] of sources.entries()) {
      const pool = createWorldModelInstances(
        source.scene,
        i === 0 ? 64 : 1,
        undefined,
        configurePropSurface,
      );
      pools.push(pool);
      pool.container.traverse((part) => {
        if (!(part instanceof InstancedMesh)) return;
        part.castShadow = true;
        if (i === 1 && part.material instanceof MeshStandardMaterial)
          border.lightShed(part.material);
      });
      container.add(pool.container);
    }
    const [fence, shed] = pools;
    if (!fence || !shed) throw new Error("Farm yard is incomplete");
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
        scenery: WorldDetails["scenery"],
        plots: readonly FarmPlotState[],
        glow: number,
      ) => {
        border.mesh.visible = scenery !== "sparse";
        lamp.value = glow;
        beds.render(total, expansion, hovered, plots);
        const half =
          (Math.max(1, Math.ceil(total / FARM_PLOT_COLUMNS)) * FARM_PLOT_SPACING) / 2;
        orchard.arrange(half, scenery);
        if (total === laidOut) return;
        laidOut = total;
        border.arrange(total, half);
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

/** The fixed farm camera only sees flat dry ground. The two triangles use
 * the shared meadow shader and receive shadows without casting their own. */
export const createFarmLawn = () => {
  const geometry = new PlaneGeometry(96, 96).rotateX(-Math.PI / 2);
  const count = geometry.getAttribute("position").count;
  geometry.setAttribute(
    "bank",
    new Uint8BufferAttribute(new Uint8Array(count).fill(255), 1, true),
  );
  geometry.setAttribute(
    "transition",
    new Uint8BufferAttribute(new Uint8Array(count * 4), 4, true),
  );
  const material = new MeshStandardMaterial({ color: 0x7d9254, roughness: 0.96 });
  configureWorldTerrainSurface(material);
  const mesh = new Mesh(geometry, material);
  mesh.name = "farm-lawn";
  mesh.position.y = -FARM_SOIL_HEIGHT;
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  return mesh;
};
