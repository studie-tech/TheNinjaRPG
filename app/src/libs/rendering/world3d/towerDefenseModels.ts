import type { Object3D } from "three";
import {
  Box3,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  Quaternion,
  Vector3,
} from "three";
import { characterContactGeometry } from "@/libs/rendering/world3d/characterSilhouette";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { createWorldModelInstances } from "@/libs/rendering/world3d/modelInstances";
import {
  acquireModelMedia,
  type ModelMediaReference,
} from "@/libs/rendering/world3d/modelMedia";
import { projectileDetail } from "@/libs/rendering/world3d/projectileDetail";
import { TD_TICK_SECONDS } from "@/libs/towerDefense/balance";
import type { TdSentry } from "@/libs/towerDefense/content";
import {
  type TdEnemy,
  type TdEvent,
  type TdState,
  tdSentryPosition,
} from "@/libs/towerDefense/sim";

/** Immutable native assemblies used by sentries and the bounded projectile pools. */
export type TowerDefenseModelReferences = Record<
  TdSentry | "projectile-kunai" | "projectile-bomb" | "shuriken",
  ModelMediaReference
>;

export const TOWER_DEFENSE_HERO_HEIGHT = 1.9;
const enemyHeight = 1.6;
const flightDiameter = 0.55;
// Reserve space aft of the blade centre for the releasing fingers and forearm guard.
const bladeLead = 0.74;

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
    for (const lease of leases) lease.release(signal);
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
      const pool = createProjectilePool(source, art);
      pools.set(art, pool);
      container.add(pool.container);
    }
    const arrow = createArrow();
    const arrows = createProjectilePool(arrow, "arrow");
    pools.set("arrow", arrows);
    container.add(arrows.container);
    const position = new Vector3(),
      target = new Vector3(),
      matrix = new Matrix4(),
      rotation = new Quaternion(),
      up = new Vector3(0, 1, 0),
      bladeNormal = new Vector3(),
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
      /** Keep the equipped paint independent of grip visibility and later gear detail swaps. */
      equipKnife: (item: Mesh, view: Vector3) => {
        if (disposed || pools.has("blade") || Array.isArray(item.material)) return;
        // Three clones the palette but omits the fitted lighting hooks.
        const material = item.material.clone();
        material.onBeforeCompile = item.material.onBeforeCompile;
        material.customProgramCacheKey = item.material.customProgramCacheKey;
        const blade = new Mesh(characterContactGeometry(item.geometry), material);
        bladeNormal.copy(view).normalize();
        const pool = createProjectilePool(blade, "blade");
        pools.set("blade", pool);
        container.add(pool.container);
      },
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
        enemies: ReadonlyMap<
          number,
          { x: number; y: number; enemy?: Pick<TdEnemy, "kind"> }
        >,
        hero: { x: number; y: number },
        hand?: Vector3,
      ) => {
        if (disposed || flights.length >= 160 || state.tick >= event.due) return;
        const hostile = event.type === "enemyShot",
          targetId = hostile ? -1 : event.targetId,
          to = targetId === -1 ? hero : (enemies.get(targetId) ?? event);
        // Continue a bounce at the preceding impact, even if the victim
        // has already left the scene by the time the event is presented.
        const bounce = !hostile && event.from === "ricochet";
        const from = hostile || bounce ? (enemies.get(event.sourceId) ?? event) : event;
        const held =
          hostile || event.from === "hero" || event.from === "clone" ? hand : undefined;
        if (held) position.copy(held);
        else
          point(
            from.x,
            from.y,
            hostile ? 1.8 : bounce ? enemyHeight : TOWER_DEFENSE_HERO_HEIGHT,
            position,
          );
        let art: FlightArt = !hostile && pools.has("blade") ? "blade" : "shuriken";
        if (hostile && enemies.get(event.sourceId)?.enemy?.kind === "archer")
          art = "arrow";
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
        const destination = point(
          to.x,
          to.y,
          hostile ? TOWER_DEFENSE_HERO_HEIGHT : enemyHeight,
        );
        const shooter = !hostile && event.from === "hero" ? hero : from;
        flights.push({
          art,
          from: position.clone(),
          to: destination,
          clearance:
            held && art === "blade"
              ? bladeClearance(
                  held,
                  destination,
                  point(shooter.x, shooter.y, 0, target),
                )
              : undefined,
          targetId,
          // A sampled grip belongs to the displayed frame, which can
          // already be partway through the launch tick.
          start: held ? undefined : state.tick,
          due: event.due,
          color:
            art === "arrow"
              ? 0xffffff
              : hostile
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
        pixelsPerMetre = Infinity,
      ) => {
        if (disposed) return;
        for (const pool of pools.values()) {
          pool.begin();
          pool.updateDetail?.(flightDiameter * pixelsPerMetre);
        }
        for (let i = flights.length - 1; i >= 0; i--) {
          const flight = flights[i];
          if (!flight) continue;
          if (tick >= flight.due) {
            flights.splice(i, 1);
            continue;
          }
          flight.start ??= tick;
          const phase = Math.max(
            0,
            (tick - flight.start) / (flight.due - flight.start),
          );
          const to = flight.targetId === -1 ? hero : enemies.get(flight.targetId);
          if (to)
            point(
              to.x,
              to.y,
              flight.targetId === -1 ? TOWER_DEFENSE_HERO_HEIGHT : enemyHeight,
              flight.to,
            );
          if (flight.targetId === -1) {
            // Damage follows the hero through a blink. Steer from the last
            // displayed position and velocity to arrive on the same tick.
            const remaining = flight.due - flight.start;
            const offset = direction.subVectors(flight.to, flight.from);
            if (!flight.velocity) {
              flight.velocity = offset.clone().divideScalar(remaining);
              if (flight.art === "arrow") {
                flight.velocity.y += 0.5 * 9.81 * TD_TICK_SECONDS ** 2 * remaining;
              }
            }
            // Constant acceleration over the remaining flight. Re-evaluating
            // this parabola gives the same path at any frame rate for a fixed aim.
            const velocity = flight.velocity;
            offset.addScaledVector(velocity, -remaining);
            position
              .copy(flight.from)
              .addScaledVector(velocity, phase * remaining)
              .addScaledVector(offset, phase * phase);
            velocity.addScaledVector(offset, (2 * phase) / remaining);
            flight.from.copy(position);
            flight.start = Math.max(flight.start, tick);
          } else position.lerpVectors(flight.from, flight.to, phase);
          if (flight.art === "arrow" && flight.velocity) {
            rotation.setFromUnitVectors(
              forward,
              direction.copy(flight.velocity).normalize(),
            );
          } else if (flight.art === "blade") {
            // Local +Z points toward the target. Keep the wide face toward the camera.
            rotation.setFromRotationMatrix(
              matrix.lookAt(flight.to, flight.from, bladeNormal),
            );
            if (flight.clearance) {
              direction.subVectors(flight.to, flight.from);
              const lead = Math.min(bladeLead, direction.length() * 0.88);
              position.addScaledVector(direction.normalize(), lead * (1 - phase));
              const { bend } = flight.clearance;
              if (bend) {
                const u = (position.dot(bend.forward) - bend.centre) / 1.6;
                position.addScaledVector(
                  bend.offset,
                  Math.max(0, 1 - u * u) ** 2 *
                    MathUtils.smoothstep(1 - phase, 0, 0.36),
                );
              }
            }
          } else if (flight.art === "projectile-bomb") {
            position.y += Math.sin(phase * Math.PI) * 2.5;
            rotation.setFromAxisAngle(up, reduced ? 0 : now / 180);
          } else if (flight.art === "projectile-kunai")
            rotation.setFromUnitVectors(
              forward,
              direction.subVectors(flight.to, flight.from).normalize(),
            );
          else rotation.setFromAxisAngle(up, reduced ? 0 : now / 45);
          // Aim for a one-pixel shaft at map scale. Keep the point, length
          // and flight path fixed as the camera moves closer.
          const width =
            flight.art === "arrow"
              ? MathUtils.clamp(8 / Math.max(1, pixelsPerMetre), 0.22, 1)
              : 1;
          scale.set(width, width, 1);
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

/** Bend a cross-body release around the thrower. Freeze the side at launch so homing cannot swap sides. */
const bladeClearance = (hand: Vector3, to: Vector3, centre: Vector3) => {
  const forward = new Vector3().subVectors(to, hand);
  const range = forward.length();
  forward.y = 0;
  forward.normalize();
  const offset = new Vector3(forward.z, 0, -forward.x);
  const across = hand.dot(offset) - centre.dot(offset);
  const inward = centre.dot(forward) - hand.dot(forward);
  if (range <= 0.6 || inward <= 0.18 || Math.abs(across) >= 0.73) return {};
  offset.multiplyScalar((across < 0 ? -0.9 : 0.9) - across);
  return { bend: { forward, offset, centre: centre.dot(forward) } };
};

/** The point is the impact anchor. Keep the red barbs and flights legible at map scale. */
const createArrow = () => {
  const positions = [0, 0, 0],
    colors = [1, 0.9, 0.6],
    indices: number[] = [];
  const section = (z: number, radius: number, tint: number) => {
    const color = new Color(tint);
    const start = positions.length / 3;
    for (let side = 0; side < 3; side++) {
      const angle = (side * (2 * Math.PI)) / 3;
      positions.push(radius * Math.cos(angle), radius * Math.sin(angle), z);
      colors.push(color.r, color.g, color.b);
      const a = start + side,
        b = start + ((side + 1) % 3);
      if (start === 1) indices.push(0, a, b);
      else indices.push(a - 3, a, b, b, b - 3, a - 3);
    }
  };
  section(-0.3, 0.22, 0xff3532);
  section(-0.23, 0.074, 0x40172e);
  section(-0.84, 0.074, 0x69223a);
  section(-1.09, 0.16, 0xff5038);
  const end = positions.length / 3;
  indices.push(end - 1, end - 2, end - 3);
  const geometry = new BufferGeometry();
  geometry.name = "arrow";
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return new Mesh(geometry, new MeshBasicMaterial({ vertexColors: true }));
};

const createProjectilePool = (source: Object3D, art: FlightArt) => {
  const sourceBounds = new Box3().setFromObject(source),
    size = sourceBounds.getSize(new Vector3()),
    centre = sourceBounds.getCenter(new Vector3()),
    normalization = new Matrix4();
  source.updateWorldMatrix(true, true);
  const handheld = art === "shuriken" || art === "blade";
  if (handheld) {
    const diameter = Math.max(size.x, size.y, size.z);
    if (!(diameter > 0)) throw new Error("Projectile has invalid dimensions");
    normalization.makeTranslation(-centre.x, -centre.y, -centre.z);
    const scale = flightDiameter / diameter;
    normalization.premultiply(new Matrix4().makeScale(scale, scale, scale));
    if (art === "blade")
      normalization.premultiply(
        new Matrix4().makeBasis(
          new Vector3(0, 0, 1),
          new Vector3(1, 0, 0),
          new Vector3(0, 1, 0),
        ),
      );
    else if (size.z <= size.x && size.z <= size.y)
      normalization.premultiply(new Matrix4().makeRotationX(-Math.PI / 2));
    else if (size.x <= size.y)
      normalization.premultiply(new Matrix4().makeRotationZ(Math.PI / 2));
  }
  const detail = handheld ? projectileDetail(source) : undefined;
  const pool = createWorldModelInstances(detail?.model ?? source, 160, normalization);
  return {
    ...pool,
    updateDetail: detail?.update,
    dispose: () => {
      pool.dispose();
      detail?.dispose();
      if (source instanceof Mesh && (art === "arrow" || art === "blade")) {
        source.material.dispose();
        if (art === "arrow") source.geometry.dispose();
      }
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
type FlightArt =
  | "arrow"
  | "blade"
  | "shuriken"
  | "projectile-kunai"
  | "projectile-bomb";
type Flight = {
  art: FlightArt;
  clearance?: ReturnType<typeof bladeClearance>;
  from: Vector3;
  to: Vector3;
  targetId: number;
  velocity?: Vector3;
  start: number | undefined;
  due: number;
  color: number;
};
