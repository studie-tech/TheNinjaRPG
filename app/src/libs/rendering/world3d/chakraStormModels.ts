import {
  Box3,
  type Camera,
  Frustum,
  Group,
  IcosahedronGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Sphere,
  Vector3,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { type CsState, csSicklePositions } from "@/libs/chakraStorm/sim";
import { CHAKRA_STORM_UNIT } from "@/libs/rendering/world3d/chakraStormTerrain";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import {
  acquireModelMedia,
  type ModelMediaReference,
} from "@/libs/rendering/world3d/modelMedia";
import { projectileDetail } from "@/libs/rendering/world3d/projectileDetail";

export type ChakraStormModelReferences = Record<
  Pickup | "gale-sickle" | "stone-fang" | "shuriken",
  ModelMediaReference
>;

/** Share physical pickup, crescent, stone and projectile geometry without per-object rigs or sprite textures. */
export const createChakraStormModels = async (
  references: ChakraStormModelReferences,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const container = new Group(),
    pools = new Map<string, ReturnType<typeof createWorldModelInstances>>(),
    leases: ReturnType<typeof acquireModelMedia>[] = [],
    energyGeometry = energyBall(),
    frustum = new Frustum(),
    bound = new Sphere(),
    view = new Matrix4(),
    energyMaterial = new MeshStandardMaterial({
      color: 0xffffff,
      emissive: 0x141414,
      roughness: 0.35,
    }),
    matrix = new Matrix4(),
    q = new Quaternion(),
    up = new Vector3(0, 1, 0),
    scale = new Vector3(),
    position = new Vector3();
  let starDetail: ReturnType<typeof projectileDetail>;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    for (const pool of pools.values()) pool.dispose();
    const mode = signal.aborted ? "cancelQueued" : undefined;
    for (const lease of leases) lease.release(mode);
    starDetail?.dispose();
    energyGeometry.dispose();
    energyMaterial.dispose();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  try {
    const results = await Promise.allSettled(
      Object.entries(references).map(async ([id, reference]) => {
        const lease = acquireModelMedia(reference);
        leases.push(lease);
        const model = await lease.resource;
        signal.throwIfAborted();
        const bounds = new Box3().setFromObject(model.scene),
          size = bounds.getSize(new Vector3()),
          centre = bounds.getCenter(new Vector3()),
          diameter = Math.max(size.x, size.y, size.z);
        if (!(diameter > 0) || !Number.isFinite(diameter))
          throw new Error("Chakra Storm model has invalid dimensions");
        const normalization = new Matrix4().makeTranslation(
          -centre.x,
          id === "gale-sickle" || id === "shuriken" ? -centre.y : -bounds.min.y,
          -centre.z,
        );
        normalization.premultiply(
          new Matrix4().makeScale(1 / diameter, 1 / diameter, 1 / diameter),
        );
        if (id === "shuriken") {
          if (size.z <= size.x && size.z <= size.y)
            normalization.premultiply(new Matrix4().makeRotationX(-Math.PI / 2));
          else if (size.x <= size.y)
            normalization.premultiply(new Matrix4().makeRotationZ(Math.PI / 2));
        }
        const detail = id === "shuriken" ? projectileDetail(model.scene) : undefined;
        if (detail) starDetail = detail;
        const pool = createWorldModelInstances(
          detail?.model ?? model.scene,
          16,
          normalization,
        );
        pools.set(id, pool);
        container.add(pool.container);
      }),
    );
    signal.throwIfAborted();
    for (const result of results) if (result.status === "rejected") throw result.reason;
    const energy = createWorldModelInstances(
      new Mesh(energyGeometry, energyMaterial),
      32,
    );
    pools.set("energy", energy);
    container.add(energy.container);
    let cull = false;
    const add = (
      id: string,
      x: number,
      y: number,
      above: number,
      diameter: number,
      yaw: number,
      tint: number,
      point: Point,
    ) => {
      const pool = pools.get(id);
      if (!pool) throw new Error("Chakra Storm model is unavailable");
      const at = point(x, y, above, position);
      if (cull) {
        // Grounded pickups use their bottom pivot. The farthest possible corner
        // is one full height and half a width and depth from this pivot.
        bound.center.copy(at);
        bound.radius = diameter * Math.sqrt(1.5);
        if (!frustum.intersectsSphere(bound)) return false;
      }
      q.setFromAxisAngle(up, yaw);
      scale.setScalar(diameter);
      pool.add(matrix.compose(at, q, scale), tint);
      return true;
    };
    return {
      container,
      dispose,
      render: (
        state: CsState,
        ahead: number,
        now: number,
        reduced: boolean,
        point: Point,
        hero: { x: number; y: number },
        pixelsPerMetre = Infinity,
        camera?: Camera,
      ) => {
        // These rigid batches receive light but never cast offscreen shadows.
        cull = !!camera;
        if (camera)
          frustum.setFromProjectionMatrix(
            view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
          );
        const counts = new Map<string, number>(),
          reserve = (id: string, count = 1) =>
            counts.set(id, (counts.get(id) ?? 0) + count),
          sickles = state.over ? [] : csSicklePositions(state),
          next =
            !state.draft && !state.over
              ? csSicklePositions(state, state.tick + 1)
              : sickles,
          gale = state.jutsu.find((entry) => entry.id === "gale");
        for (const orb of state.orbs) reserve(chakraStormPickupLook(orb).art);
        for (const projectile of state.projectiles)
          reserve(projectile.kind === "shuriken" ? "shuriken" : "energy");
        for (const field of state.fields)
          if (field.kind === "stone") reserve("stone-fang", field.pull ? 11 : 7);
        reserve("gale-sickle", sickles.length);
        for (const [id, pool] of pools) pool.begin(counts.get(id) ?? 0);
        for (const orb of state.orbs) {
          const look = chakraStormPickupLook(orb),
            bob = reduced ? 0 : Math.sin(now / 220 + orb.id) * 0.07 * CHAKRA_STORM_UNIT;
          add(
            look.art,
            orb.x,
            orb.y,
            0.18 + bob,
            look.size * CHAKRA_STORM_UNIT,
            reduced ? 0 : Math.sin(now / 700 + orb.id) * 0.25,
            0xffffff,
            point,
          );
        }
        let largestStar = 0;
        for (const projectile of state.projectiles) {
          const star = projectile.kind === "shuriken",
            size = star
              ? projectile.awakened
                ? 0.7
                : 0.55
              : projectile.kind === "comet"
                ? projectile.awakened
                  ? 0.38
                  : 0.28
                : 0.23,
            tint = star
              ? projectile.awakened
                ? 0xffe9a8
                : 0xffffff
              : projectile.kind === "comet"
                ? projectile.awakened
                  ? 0xffd36b
                  : 0xff7a1a
                : projectile.kind === "wisp"
                  ? 0x8be4ff
                  : 0xd04cff;
          const drawn = add(
            star ? "shuriken" : "energy",
            projectile.x + projectile.vx * ahead,
            projectile.y + projectile.vy * ahead,
            1.15,
            size * CHAKRA_STORM_UNIT,
            reduced ? 0 : now / 50,
            tint,
            point,
          );
          if (drawn && star) largestStar = Math.max(largestStar, size);
        }
        // An offscreen awakened star must not raise the detail of the whole batch.
        if (largestStar)
          starDetail?.update(largestStar * CHAKRA_STORM_UNIT * pixelsPerMetre);
        sickles.forEach((sickle, index) => {
          const after = next[index] ?? sickle;
          add(
            "gale-sickle",
            hero.x + sickle.x - state.hero.x + (after.x - sickle.x) * ahead,
            hero.y + sickle.y - state.hero.y + (after.y - sickle.y) * ahead,
            1.15,
            (gale?.awakened ? 1 : 0.75) * CHAKRA_STORM_UNIT,
            reduced ? 0 : -now / 120,
            gale?.awakened ? 0xaaffcc : 0xffffff,
            point,
          );
        });
        for (const field of state.fields)
          if (field.kind === "stone") {
            const spikes = field.pull ? 11 : 7;
            for (let i = 0; i < spikes; i++) {
              const angle = (i * Math.PI * 2) / spikes,
                reach = field.radius * (i % 2 === 0 ? 0.55 : 0.25),
                rise = reduced ? 0.8 : 0.7 + 0.2 * Math.abs(Math.sin(now / 140 + i));
              add(
                "stone-fang",
                field.x + Math.cos(angle) * reach,
                field.y + Math.sin(angle) * reach,
                0,
                rise * CHAKRA_STORM_UNIT,
                angle,
                field.pull ? 0xffe1ae : 0xffffff,
                point,
              );
            }
          }
        for (const pool of pools.values()) pool.commit();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

// The untextured sphere has matching normals on either side of the UV seam.
const energyBall = () => {
  const shape = new IcosahedronGeometry(1, 1);
  shape.deleteAttribute("uv");
  const shared = mergeVertices(shape);
  shape.dispose();
  return shared;
};

/** Value tiers retain their distinctive geometry, scale and semantic glow rather than only changing hue. */
export const chakraStormPickupLook = (
  orb: Pick<CsState["orbs"][number], "kind" | "value">,
): { art: Pickup; size: number; glow: number } => {
  if (orb.kind === "onigiri") return { art: "onigiri", size: 0.7, glow: 0x9dffb0 };
  if (orb.kind === "scroll") return { art: "scroll", size: 0.95, glow: 0xffd36b };
  if (orb.kind === "talisman") return { art: "talisman", size: 0.8, glow: 0x8fd3ff };
  if (orb.value >= 20) return { art: "chakraGold", size: 0.72, glow: 0xffd36b };
  if (orb.value >= 5) return { art: "chakraPurple", size: 0.6, glow: 0xc08cff };
  if (orb.value >= 2) return { art: "chakraGreen", size: 0.5, glow: 0x6dffa0 };
  return { art: "chakraBlue", size: 0.42, glow: 0x5fb8ff };
};

type Pickup =
  | "chakraBlue"
  | "chakraGreen"
  | "chakraPurple"
  | "chakraGold"
  | "onigiri"
  | "scroll"
  | "talisman";
type Point = (x: number, y: number, above?: number, target?: Vector3) => Vector3;
