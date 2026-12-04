import {
  Box3,
  type BufferGeometry,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  SkinnedMesh,
  Vector3,
} from "three";
import { colorCharacterGeometry } from "@/libs/rendering/world3d/characterColors";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import { characterModelNodes } from "@/libs/rendering/world3d/modelNodes";
import {
  acquireCharacterModelProfile,
  readCharacterModelIndex,
} from "@/libs/rendering/world3d/modelProfile";
import { SILENT_BLADE_UNIT } from "@/libs/rendering/world3d/silentBladeCamp";
import { SB_KUNAI } from "@/libs/silentBlade/content";
import type { SbLevel } from "@/libs/silentBlade/level";
import type { SbKunai } from "@/libs/silentBlade/sim";

/** Share one rigid weapon geometry and material across every live throw, without loading a humanoid rig or an image. */
export const createSilentBladeProjectiles = async (
  level: SbLevel,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const container = new Group();
  const releases: (() => void)[] = [];
  let geometry: Mesh["geometry"] | undefined,
    material: MeshStandardMaterial | undefined,
    mesh: InstancedMesh | undefined,
    releaseLighting: (() => void) | undefined,
    disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    releaseLighting?.();
    mesh?.dispose();
    geometry?.dispose();
    material?.dispose();
    for (const release of releases) release();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const index = await readCharacterModelIndex();
    signal.throwIfAborted();
    const reference = index.profiles.shuriken?.manifest;
    if (!reference) throw new Error("Throwing weapon is unavailable");
    const profile = acquireCharacterModelProfile("shuriken", reference);
    releases.push(profile.release);
    const definition = await profile.resource;
    signal.throwIfAborted();
    const variant = definition.variants.male.main[0];
    const partDefinition = variant?.parts[0];
    if (variant?.parts.length !== 1 || !partDefinition || partDefinition.skinned)
      throw new Error("Throwing weapon must be a rigid part");
    const source = acquireModelMedia(variant.media);
    releases.push(source.release);
    const model = await source.resource;
    signal.throwIfAborted();
    const part = characterModelNodes(model).get(partDefinition.node);
    if (
      !(part instanceof Mesh) ||
      part instanceof SkinnedMesh ||
      !(part.material instanceof MeshStandardMaterial)
    )
      throw new Error("Throwing weapon geometry is unavailable");
    const owned: BufferGeometry = part.geometry.clone();
    geometry = owned;
    // Decode positions before fitting: normalized integer buffers cannot hold arbitrary physical coordinates.
    const sourcePositions = part.geometry.getAttribute("position"),
      positions = new Float32Array(sourcePositions.count * 3);
    for (let i = 0; i < sourcePositions.count; i++) {
      positions[i * 3] = sourcePositions.getX(i);
      positions[i * 3 + 1] = sourcePositions.getY(i);
      positions[i * 3 + 2] = sourcePositions.getZ(i);
    }
    owned.setAttribute("position", new Float32BufferAttribute(positions, 3));
    owned.computeBoundingBox();
    const bounds = owned.boundingBox ?? new Box3(),
      size = bounds.getSize(new Vector3()),
      centre = bounds.getCenter(new Vector3());
    const diameter = Math.max(size.x, size.y, size.z);
    if (!(diameter > 0) || !Number.isFinite(diameter))
      throw new Error("Throwing weapon has invalid bounds");
    owned.translate(-centre.x, -centre.y, -centre.z);
    const scale = (0.45 * SILENT_BLADE_UNIT) / diameter;
    owned.scale(scale, scale, scale);
    // A thrown star spins in the ground plane; its held socket transform has no role in flight.
    if (size.z <= size.x && size.z <= size.y) owned.rotateX(-Math.PI / 2);
    else if (size.x <= size.y) owned.rotateZ(Math.PI / 2);
    colorCharacterGeometry(owned, {
      base: definition.metadata.materialPalette?.silver,
    });
    owned.computeBoundingBox();
    owned.computeBoundingSphere();
    material = part.material.clone();
    material.metalness = 0.5;
    material.roughness = 0.36;
    // A guard cannot have more live throws than its lifetime divided by its firing interval, plus the boundary throw.
    const capacity = Math.max(
      1,
      level.guards.filter((g) => g.kind !== "hound").length *
        (Math.ceil(SB_KUNAI.lifeSeconds / SB_KUNAI.everySeconds) + 1),
    );
    const pool = new InstancedMesh(owned, material, capacity);
    mesh = pool;
    pool.instanceMatrix.setUsage(DynamicDrawUsage);
    pool.frustumCulled = false;
    pool.receiveShadow = true;
    pool.count = 0;
    container.add(pool);
    releaseLighting = configureWorldCloudMaterials(container);
    const matrix = new Matrix4(),
      position = new Vector3(),
      rotation = new Quaternion(),
      up = new Vector3(0, 1, 0),
      unit = new Vector3(1, 1, 1);
    return {
      container,
      dispose,
      /** Refill retained instance matrices; simulation coordinates and sub-tick interpolation stay authoritative. */
      update: (
        values: readonly SbKunai[],
        ahead: number,
        now: number,
        reduced: boolean,
        point: (x: number, y: number, above?: number, target?: Vector3) => Vector3,
      ) => {
        if (disposed) return;
        if (values.length > capacity)
          throw new Error(
            "Throwing weapon pool exceeds the simulation's live-throw limit",
          );
        rotation.setFromAxisAngle(up, reduced ? 0 : now / 45);
        for (const [i, k] of values.entries()) {
          point(k.x + k.vx * ahead, k.y + k.vy * ahead, 1, position);
          matrix.compose(position, rotation, unit);
          pool.setMatrixAt(i, matrix);
        }
        pool.count = values.length;
        pool.visible = values.length > 0;
        if (pool.count) pool.instanceMatrix.needsUpdate = true;
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
