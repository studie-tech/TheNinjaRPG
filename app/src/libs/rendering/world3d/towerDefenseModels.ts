import type { Object3D } from "three";
import {
  Box3,
  Color,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  Quaternion,
  Vector3,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import {
  acquireModelMedia,
  type ModelMediaReference,
} from "@/libs/rendering/world3d/modelMedia";
import type { TdSentry } from "@/libs/towerDefense/content";
import { type TdEvent, type TdState, tdSentryPosition } from "@/libs/towerDefense/sim";

/** Immutable native assemblies used by sentries and the bounded projectile pools. */
export type TowerDefenseModelReferences = Record<
  TdSentry | "projectile-kunai" | "projectile-bomb" | "shuriken",
  ModelMediaReference
>;

/** Retain real aiming pivots and muzzle anchors; flights share geometry while keeping independent transforms. */
export const createTowerDefenseModels = async (
  references: TowerDefenseModelReferences,
  signal: AbortSignal,
) => {
  signal.throwIfAborted();
  const container = new Group(),
    sources = new Map<string, Object3D>(),
    leases: ReturnType<typeof acquireModelMedia>[] = [],
    sentries = new Map<number, Sentry>(),
    pools = new Map<FlightArt, ProjectilePool>(),
    flights: Flight[] = [];
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    container.removeFromParent();
    for (const sentry of sentries.values()) sentry.release();
    for (const pool of pools.values()) pool.dispose();
    for (const lease of leases) lease.release();
    flights.length = 0;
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
        sources.set(id, model.scene);
      }),
    );
    for (const result of results) if (result.status === "rejected") throw result.reason;
    signal.throwIfAborted();
    for (const art of ["shuriken", "projectile-kunai", "projectile-bomb"] as const) {
      const source = sources.get(art);
      if (!source) throw new Error("Tower defense projectile is unavailable");
      const pool = createProjectilePool(source, art === "shuriken");
      pools.set(art, pool);
      container.add(pool.container);
    }
    const position = new Vector3(),
      target = new Vector3(),
      matrix = new Matrix4(),
      rotation = new Quaternion(),
      up = new Vector3(0, 1, 0),
      forward = new Vector3(0, 0, 1),
      direction = new Vector3(),
      scale = new Vector3(1, 1, 1);
    const aim = (record: Sentry, to: Vector3) => {
      if (!record.aiming) return;
      record.root.getWorldPosition(position);
      record.aiming.rotation.y = Math.atan2(to.x - position.x, to.z - position.z);
      record.root.updateMatrixWorld(true);
    };
    return {
      container,
      dispose,
      /** The electrical discharge shares the rod crystal's authored anchor and the post's upgrade scale. */
      discharge: (x: number, y: number) => {
        for (const [slot, record] of sentries) {
          const at = tdSentryPosition(slot);
          if (record.type === "rod" && Math.hypot(at.x - x, at.y - y) < 0.01)
            return record.root.localToWorld(new Vector3(0, 2.16, 0));
        }
        return undefined;
      },
      /** Rebuild only changed slots; level upgrades preserve each rotating head's facing. */
      sync: (
        state: TdState,
        point: Point,
        enemies: ReadonlyMap<number, { x: number; y: number }>,
      ) => {
        if (disposed) return;
        for (const [slot, record] of sentries)
          if (state.sentries[slot]?.type !== record.type) {
            record.root.removeFromParent();
            record.release();
            sentries.delete(slot);
          }
        for (const [slot, value] of state.sentries.entries()) {
          if (!value) continue;
          let record = sentries.get(slot);
          if (!record) {
            const template = sources.get(value.type);
            if (!template) throw new Error("Tower defense sentry is unavailable");
            const root = template.clone(true);
            root.traverse((node) => {
              if (node instanceof Mesh) node.castShadow = node.receiveShadow = true;
            });
            const at = tdSentryPosition(slot);
            root.position.copy(point(at.x, at.y));
            record = {
              root,
              type: value.type,
              aiming: root.getObjectByName("aiming"),
              release: configureWorldCloudMaterials(root),
            };
            if ((value.type === "kunai" || value.type === "mortar") && !record.aiming)
              throw new Error("Sentry aiming pivot is unavailable");
            sentries.set(slot, record);
            container.add(root);
          }
          record.root.scale.setScalar(1 + Math.min(0.2, value.level * 0.01));
          const at = tdSentryPosition(slot);
          let nearest: { x: number; y: number } | undefined,
            distance = Infinity;
          for (const enemy of enemies.values()) {
            const d = (enemy.x - at.x) ** 2 + (enemy.y - at.y) ** 2;
            if (d < distance) {
              distance = d;
              nearest = enemy;
            }
          }
          if (nearest) aim(record, point(nearest.x, nearest.y, 1.4, target));
        }
      },
      /** Due ticks, target identity and collision remain owned by the deterministic simulation. */
      launch: (
        event: Extract<TdEvent, { type: "throw" | "enemyShot" }>,
        state: TdState,
        point: Point,
        enemies: ReadonlyMap<number, { x: number; y: number }>,
        hero: { x: number; y: number },
      ) => {
        if (disposed || flights.length >= 160) return;
        const hostile = event.type === "enemyShot",
          targetId = hostile ? -1 : event.targetId,
          to = targetId === -1 ? hero : (enemies.get(targetId) ?? event);
        const from = hostile ? (enemies.get(event.sourceId) ?? event) : event;
        point(from.x, from.y, hostile ? 1.8 : 1.9, position);
        let art: FlightArt = "shuriken";
        if (event.type === "throw" && event.from === "sentry") {
          art = event.element === "fire" ? "projectile-bomb" : "projectile-kunai";
          for (const [slot, record] of sentries) {
            const at = tdSentryPosition(slot);
            if (Math.hypot(at.x - event.x, at.y - event.y) > 0.01) continue;
            aim(record, point(to.x, to.y, 1.5, target));
            if (record.aiming) {
              position.set(
                0,
                record.type === "mortar" ? 0.616 : 0.27,
                record.type === "mortar" ? 0.462 : 0.9,
              );
              record.aiming.localToWorld(position);
            }
            break;
          }
        }
        flights.push({
          art,
          from: position.clone(),
          to: point(to.x, to.y, targetId === -1 ? 1.9 : 1.6),
          targetId,
          start: state.tick,
          due: event.due,
          color: hostile
            ? 0xff6666
            : event.type === "throw" && event.crit
              ? 0xffed94
              : 0xffffff,
        });
      },
      /** Refill retained instance buffers and keep homing throws attached to presented actor positions. */
      render: (
        tick: number,
        now: number,
        reduced: boolean,
        point: Point,
        enemies: ReadonlyMap<number, { x: number; y: number }>,
        hero: { x: number; y: number },
      ) => {
        if (disposed) return;
        for (const pool of pools.values()) pool.begin();
        for (let i = flights.length - 1; i >= 0; i--) {
          const flight = flights[i];
          if (!flight) continue;
          const phase = Math.max(
            0,
            (tick - flight.start) / Math.max(0.5, flight.due - flight.start),
          );
          if (phase >= 1) {
            flights.splice(i, 1);
            continue;
          }
          const to = flight.targetId === -1 ? hero : enemies.get(flight.targetId);
          if (to) point(to.x, to.y, flight.targetId === -1 ? 1.9 : 1.6, flight.to);
          position.lerpVectors(flight.from, flight.to, phase);
          if (flight.art === "projectile-bomb") {
            position.y += Math.sin(phase * Math.PI) * 2.5;
            rotation.setFromAxisAngle(up, reduced ? 0 : now / 180);
          } else if (flight.art === "projectile-kunai")
            rotation.setFromUnitVectors(
              forward,
              direction.subVectors(flight.to, flight.from).normalize(),
            );
          else rotation.setFromAxisAngle(up, reduced ? 0 : now / 45);
          pools
            .get(flight.art)
            ?.add(matrix.compose(position, rotation, scale), flight.color);
        }
        for (const pool of pools.values()) pool.commit();
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};

/** All pieces retain their authored local transforms; only the held star is re-centred for flight. */
const createProjectilePool = (source: Object3D, star: boolean) => {
  const container = new Group(),
    parts: { mesh: InstancedMesh; local: Matrix4 }[] = [],
    sourceBounds = new Box3().setFromObject(source),
    size = sourceBounds.getSize(new Vector3()),
    centre = sourceBounds.getCenter(new Vector3()),
    normalization = new Matrix4(),
    temporary = new Matrix4(),
    color = new Color();
  source.updateWorldMatrix(true, true);
  if (star) {
    const diameter = Math.max(size.x, size.y, size.z);
    if (!(diameter > 0)) throw new Error("Throwing star has invalid dimensions");
    normalization.makeTranslation(-centre.x, -centre.y, -centre.z);
    normalization.premultiply(
      new Matrix4().makeScale(0.55 / diameter, 0.55 / diameter, 0.55 / diameter),
    );
    if (size.z <= size.x && size.z <= size.y)
      normalization.premultiply(new Matrix4().makeRotationX(-Math.PI / 2));
    else if (size.x <= size.y)
      normalization.premultiply(new Matrix4().makeRotationZ(Math.PI / 2));
  }
  source.traverseVisible((part) => {
    if (!(part instanceof Mesh)) return;
    const mesh = new InstancedMesh(part.geometry, part.material, 160);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.setColorAt(0, color);
    mesh.instanceColor?.setUsage(DynamicDrawUsage);
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.receiveShadow = true;
    parts.push({ mesh, local: normalization.clone().multiply(part.matrixWorld) });
    container.add(mesh);
  });
  const release = configureWorldCloudMaterials(container);
  let count = 0;
  return {
    container,
    begin: () => {
      count = 0;
    },
    add: (matrix: Matrix4, tint: number) => {
      if (count >= 160) return;
      for (const part of parts) {
        part.mesh.setMatrixAt(count, temporary.multiplyMatrices(matrix, part.local));
        part.mesh.setColorAt(count, color.setHex(tint));
      }
      count++;
    },
    commit: () => {
      for (const { mesh } of parts) {
        mesh.count = count;
        mesh.visible = count > 0;
        if (count) {
          mesh.instanceMatrix.needsUpdate = true;
          if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
        }
      }
    },
    dispose: () => {
      release();
      for (const { mesh } of parts) mesh.dispose();
      container.removeFromParent();
    },
  };
};

type Point = (x: number, y: number, above?: number, target?: Vector3) => Vector3;
type Sentry = {
  root: Object3D;
  type: TdSentry;
  aiming?: Object3D;
  release: () => void;
};
type ProjectilePool = ReturnType<typeof createProjectilePool>;
type FlightArt = "shuriken" | "projectile-kunai" | "projectile-bomb";
type Flight = {
  art: FlightArt;
  from: Vector3;
  to: Vector3;
  targetId: number;
  start: number;
  due: number;
  color: number;
};
