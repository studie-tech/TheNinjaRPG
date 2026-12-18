import alea from "alea";
import type { Grid } from "honeycomb-grid";
import type { Camera, Object3D } from "three";
import {
  Box3,
  BoxGeometry,
  Group,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  RingGeometry,
  Vector3,
} from "three";
import { IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import {
  combatFootprintDistance,
  combatFootprintRadius,
  combatFootprintScale,
  occupiesCombatTile,
} from "@/libs/combat/footprint";
import { stillInBattle } from "@/libs/combat/inBattle";
import { CUE_IMPACT, type HitSeverity } from "@/libs/combat/playback";
import { isClone } from "@/libs/combat/summon";
import type { ReturnedUserState } from "@/libs/combat/types";
import { getEffectiveCurPool, getFacingOpponent } from "@/libs/combat/util";
import { PathCalculator, type TerrainHex } from "@/libs/hexgrid";
import { walkDuration, walkProgress } from "@/libs/rendering/animation";
import { createCombatMaxPoolCache } from "@/libs/rendering/combatMaxPools";
import type { GameFrame } from "@/libs/rendering/runtime";
import type { CombatActorSnapshot } from "@/libs/rendering/scenes/combat";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { scheduleActorRetry } from "@/libs/rendering/world3d/actorRetry";
import markers from "@/libs/rendering/world3d/battlefieldMarkers.json";
import { loadWorldBillboard } from "@/libs/rendering/world3d/billboard";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import {
  characterWalkCycles,
  createTravelPose,
  createTravelTurn,
} from "@/libs/rendering/world3d/characterWalk";
import {
  type CombatMeterFighter,
  createWorldCombatMeters,
} from "@/libs/rendering/world3d/combatMeters";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import {
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterModelDetail } from "@/validators/characterModel";
import type { SpriteAction } from "@/validators/characterSprites";

const REACTIONS = {
  light: { ms: 300, reach: 0.18 },
  heavy: { ms: 380, reach: 0.28 },
  crushing: { ms: 500, reach: 0.4 },
};
/** Enlarge combat silhouettes and held equipment within their logical hexes for readable targeting. */
const CHARACTER_SCALE = 1.5;

// Attackers can approach along any of the six hex edges. Measure only the
// central strip of each approach so a spread wing cannot stop a frontal hit.
// Each axis covers a pair of opposing sides. Sample once in the combat pose.
const meleeDirections = Array.from({ length: 3 }, (_, index) => {
  const angle = (index * Math.PI) / 3;
  return { x: Math.sin(angle), z: Math.cos(angle) };
});

const measureMeleeTarget = (root: Object3D, bounds: Box3) => {
  const depths = new Float32Array(6);
  const point = new Vector3();
  root.updateMatrixWorld(true);
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh)) return;
    const count = mesh.geometry.getAttribute("position").count;
    for (let vertex = 0; vertex < count; vertex++) {
      mesh.getVertexPosition(vertex, point).applyMatrix4(mesh.matrixWorld);
      bounds.expandByPoint(point);
      if (point.y < 0.25 || point.y > 1.6) continue;
      for (let i = 0; i < meleeDirections.length; i++) {
        const axis = meleeDirections[i];
        if (!axis) continue;
        if (Math.abs(point.x * axis.z - point.z * axis.x) > 0.22) continue;
        const projection = point.x * axis.x + point.z * axis.z;
        const side = projection >= 0 ? i : i + 3;
        depths[side] = Math.max(depths[side] ?? 0, Math.abs(projection));
      }
    }
  });
  return depths;
};

// Every occupied hex of a large opponent refers to the same body. Aim at
// the nearest surface at striking height, even when the selected hex is empty.
// The target pose is sampled once per melee cue, never during the lunge.
const largeTargetDirection = (attacker: Fighter, target: Fighter, scale: number) => {
  const model = target.visual?.motion?.root;
  if (!model) return;
  model.updateWorldMatrix(true, true);
  // Sample in battlefield coordinates even if the facing for this frame
  // has not yet been applied to the target's scene node.
  const toField = new Matrix4()
    .makeRotationY(target.yaw)
    .scale(target.art.scale)
    .setPosition(target.root.position)
    .multiply(new Matrix4().copy(model.matrixWorld).invert());
  const transform = new Matrix4(),
    point = new Vector3(),
    direction = new Vector3();
  let nearest = Infinity;
  model.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh)) return;
    transform.multiplyMatrices(toField, mesh.matrixWorld);
    const count = mesh.geometry.getAttribute("position").count;
    for (let i = 0; i < count; i++) {
      mesh
        .getVertexPosition(i, point)
        .applyMatrix4(transform)
        .sub(attacker.root.position);
      // Prefer the attacker's hand-height band over a closer toe or horn.
      const vertical = Math.max(0, scale - point.y, point.y - 1.6 * scale);
      const score = point.x ** 2 + point.z ** 2 + 100 * vertical ** 2;
      if (score < nearest) {
        nearest = score;
        direction.set(point.x, 0, point.z);
      }
    }
  });
  return Number.isFinite(nearest) ? direction : undefined;
};

const initialYaw = (user: ReturnedUserState) =>
  user.direction === "left" ? -Math.PI / 2 : Math.PI / 2;

/** Own independently posed fighters, movement/cue clocks and one shared resource/defeated-marker batch. */
export const createWorldCombatActors = (options: {
  sources?: CharacterModelSources;
  grid: Grid<TerrainHex>;
  pixelsPerMetre?: () => number;
  signal: AbortSignal;
  invalidate: () => void;
  onStep: () => void;
  /** Optional media errors retain usable actors/targets and contribute to missingAssets. */
  onError: (error: unknown) => void;
}) => {
  options.signal.throwIfAborted();
  const container = new Group(),
    records = new Map<string, Fighter>(),
    heldForms = new Set<string>(),
    pending = new Set<Promise<void>>(),
    paths = new PathCalculator(options.grid),
    maxima = createCombatMaxPoolCache(),
    meters = createWorldCombatMeters(),
    screenUp = new Vector3(),
    proxyGeometry = new BoxGeometry(0.75, 2, 0.75),
    proxyMaterial = new MeshBasicMaterial({ visible: false }),
    ringGeometry = new RingGeometry(0.38, 0.42, 32),
    distantRingGeometry = new RingGeometry(0.34, 0.42, 32);
  container.add(meters.container);
  let snapshot: CombatActorSnapshot | undefined,
    disposed = false,
    animatedAt = 0,
    animating = false,
    expiry = Infinity,
    calculatedAt = 0;
  let graveLease: ReturnType<typeof acquireModelMedia> | undefined,
    graveSource: Awaited<ReturnType<typeof acquireModelMedia>["resource"]> | undefined,
    graves: ReturnType<typeof instanceWorldModel> | undefined,
    graveKey = "",
    graveRetry = 0,
    graveFailed = false;
  const track = (promise: Promise<void>) => {
    pending.add(promise);
    void promise.then(
      () => pending.delete(promise),
      () => pending.delete(promise),
    );
    return promise;
  };
  const point = (tile: TerrainHex) => {
    const at = worldGroundPoint(tile, tile.width);
    return new Vector3(at.x, worldGroundHeight(tile), at.z);
  };
  const release = (record: Fighter) => {
    if (record.arrival) heldForms.delete(record.arrival.fromId);
    record.retry?.cancel();
    record.root.visible = false;
    record.pending?.abort();
    record.visual?.controller.abort();
    record.ring.material.dispose();
    record.root.removeFromParent();
    meters.remove(record.user.userId);
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const record of records.values()) release(record);
    records.clear();
    graves?.dispose();
    graveLease?.release();
    meters.dispose();
    proxyGeometry.dispose();
    proxyMaterial.dispose();
    ringGeometry.dispose();
    distantRingGeometry.dispose();
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const loadGrave = () => {
    if (graveLease || disposed || performance.now() < graveRetry) return;
    const lease = acquireModelMedia(markers.defeated);
    graveLease = lease;
    track(
      lease.resource
        .then((source) => {
          if (!disposed) {
            graveSource = source;
            graveFailed = false;
            options.invalidate();
          }
        })
        .catch((error: unknown) => {
          if (disposed) return;
          lease.release();
          graveLease = undefined;
          graveFailed = true;
          graveRetry = performance.now() + 30000;
          options.onError(error);
        }),
    );
  };
  const load = (record: Fighter) => {
    record.retry?.cancel();
    record.retry = undefined;
    record.pending?.abort();
    const controller = new AbortController();
    record.pending = controller;
    const user = record.user,
      appearance = resolveWorldActorAppearance(user);
    track(
      (async () => {
        let visual: Fighter["visual"];
        const portrait = user.avatar || IMG_AVATAR_DEFAULT;
        if (appearance) {
          try {
            const motion = await createCharacterModelMotion({
              sources: options.sources,
              appearance,
              animation: "combat",
              detail: characterModelDetail(
                1.8 *
                  CHARACTER_SCALE *
                  combatFootprintScale(record.user) *
                  (options.pixelsPerMetre?.() ?? Infinity),
              ),
              signal: controller.signal,
              invalidate: options.invalidate,
              onError: options.onError,
            });
            visual = { controller, motion };
            motion.render("combat", 0);
            // Small shared clips warm behind the complete fighter rather than delaying readiness.
            for (const animation of ["walk", "hurt", "die"] as const)
              void motion.prepare(animation);
            if (record.cue) void motion.prepare(record.cue.animation);
          } catch (error) {
            if (controller.signal.aborted) return;
            visual?.motion?.dispose();
            visual = undefined;
            options.onError(error);
          }
        }
        // A portrait is permanent for an unmapped actor, temporary for a failed model.
        // Leave an existing substitute on screen until its replacement has loaded.
        if (!visual && !(appearance && record.visual?.portrait === portrait)) {
          try {
            const fallback = await loadWorldBillboard(portrait, 2.4, controller.signal);
            visual = { controller, fallback, portrait };
          } catch (error) {
            if (!controller.signal.aborted) options.onError(error);
          }
        }
        if (
          disposed ||
          controller.signal.aborted ||
          records.get(user.userId) !== record
        ) {
          controller.abort();
          visual?.motion?.dispose();
          visual?.fallback?.dispose();
          return;
        }
        record.pending = undefined;
        record.missing = appearance ? !visual?.motion : !visual;
        if (!visual) controller.abort();
        if (record.missing) record.retry = scheduleActorRetry(options.invalidate);
        if (visual) {
          record.visual?.controller.abort();
          record.visual = visual;
          const art = visual.motion?.root ?? visual.fallback?.sprite;
          if (art) {
            const bounds = new Box3();
            record.meleeDepths = visual.motion?.meleeReach
              ? measureMeleeTarget(art, bounds)
              : undefined;
            if (!record.meleeDepths) bounds.setFromObject(art);
            record.modelHeight = bounds.isEmpty() ? 2 : Math.max(1.7, bounds.max.y);
            record.modelRadius = bounds.isEmpty()
              ? 0
              : Math.max(bounds.max.x - bounds.min.x, bounds.max.z - bounds.min.z) / 2;
            record.art.add(art);
          }
        }
        options.invalidate();
      })(),
    );
  };
  const updateMeters = (record: Fighter) => {
    if (!snapshot) return;
    const user = record.user,
      pools = maxima(user, snapshot.battle, snapshot.battle.usersEffects),
      threat = snapshot.aggro?.get(user.userId);
    meters.set(user.userId, {
      health: getEffectiveCurPool(user, "Health") / pools.health,
      stamina:
        pools.stamina === undefined
          ? undefined
          : getEffectiveCurPool(user, "Stamina") / pools.stamina,
      chakra:
        pools.chakra === undefined
          ? undefined
          : getEffectiveCurPool(user, "Chakra") / pools.chakra,
      threat: threat?.ratio,
      highest: threat?.isHighest,
    });
  };
  const sync = (next: CombatActorSnapshot, seek = false) => {
    if (disposed) return;
    if (seek) heldForms.clear();
    snapshot = next;
    // A replay seek never needs the departing form. During playback the scene
    // registers the handoff after sync, so keep its existing rig until update.
    const sources = next.battle.usersState.filter(
      (user) =>
        !user.hidden && (!user.leftBattle || (!seek && records.has(user.userId))),
    );
    const wanted = new Set(sources.map((user) => user.userId));
    for (const [id, record] of records)
      if (!wanted.has(id)) {
        release(record);
        records.delete(id);
      }
    for (const source of sources) {
      const user =
          source.userId === next.viewer?.userId
            ? { ...source, ...next.viewer }
            : source,
        tile = options.grid.getHex({ col: user.longitude, row: user.latitude });
      if (!tile) continue;
      let record = records.get(user.userId);
      if (!record) {
        if (!seek && !stillInBattle(user)) continue;
        const root = new Group(),
          art = new Group(),
          head = new Vector3(),
          proxy = new Mesh(proxyGeometry, proxyMaterial),
          ring = new Mesh(
            ringGeometry,
            new MeshBasicMaterial({
              color: 0xf0c56b,
              transparent: true,
              depthWrite: false,
            }),
          );
        root.name = user.userId;
        root.userData.actorId = user.userId;
        root.position.copy(point(tile));
        proxy.position.y = 1;
        art.scale.setScalar(CHARACTER_SCALE);
        ring.scale.setScalar(CHARACTER_SCALE);
        ring.rotation.x = -Math.PI / 2;
        ring.position.y = 0.012;
        root.add(proxy, ring, art);
        container.add(root);
        record = {
          root,
          art,
          proxy,
          ring,
          user,
          tile,
          target: tile,
          head,
          hud: { id: user.userId, head, visible: true, show: false },
          modelHeight: 2,
          modelRadius: 0,
          phase: alea(user.userId)() * 2,
          pose: createTravelPose(),
          turn: createTravelTurn(),
          yaw: initialYaw(user),
          signature: "",
          missing: false,
          lastCue: user.spriteAction?.id,
          deathAt: seek && !stillInBattle(user) ? -Infinity : undefined,
        };
        records.set(user.userId, record);
      }
      record.user = user;
      if (user.leftBattle) continue;
      const scale = CHARACTER_SCALE * combatFootprintScale(user);
      record.art.scale.setScalar(scale);
      record.ring.scale.setScalar(scale);
      if (seek) record.arrival = undefined;
      const appearance = resolveWorldActorAppearance(user),
        signature = canonicalJson(appearance ?? user.avatar ?? IMG_AVATAR_DEFAULT);
      if (signature !== record.signature) {
        record.signature = signature;
        load(record);
      }
      if (user.spriteAction && user.spriteAction.id !== record.lastCue) {
        record.lastCue = user.spriteAction.id;
        record.cue = user.spriteAction;
        record.cueAt = undefined;
        record.approach = undefined;
        if (record.visual?.motion)
          void record.visual.motion.prepare(user.spriteAction.animation);
      }
      if (record.target !== tile) {
        record.target = tile;
        const path = paths.getShortestPath(record.tile, tile) ?? [],
          tiles = path[0] === record.tile ? path.slice(1) : path;
        record.walk = makeWalk(
          record.root.position,
          tiles.length ? tiles : [tile],
          point,
          record.walk?.cycles,
        );
      }
      const opponent = getFacingOpponent(user, next.battle.usersState),
        opponentTile =
          opponent &&
          options.grid.getHex({ col: opponent.longitude, row: opponent.latitude });
      if (opponentTile && !record.walk && !record.cue) {
        const to = point(opponentTile).sub(record.root.position);
        if (to.lengthSq() > 1e-8) record.yaw = Math.atan2(to.x, to.z);
      }
      if (!stillInBattle(user) && user.isOriginal && !user.risesAgain) loadGrave();
      updateMeters(record);
    }
    expiry = Infinity;
    calculatedAt = Date.now();
    for (const effect of next.battle.usersEffects ?? [])
      if (effect.timedBuffExpiresAt && effect.timedBuffExpiresAt > calculatedAt)
        expiry = Math.min(expiry, effect.timedBuffExpiresAt);
  };
  return {
    container,
    records,
    sync,
    dispose,
    ready: () => Promise.all([...pending]),
    get missingAssets() {
      return (
        [...records.values()].filter(
          (record) => record.missing || record.visual?.motion?.hasMissingAnimations(),
        ).length + Number(graveFailed)
      );
    },
    proxies: () =>
      [...records.values()]
        .filter((record) => record.root.visible && record.proxy.visible)
        .map((record) => record.proxy),
    hit: (object: Object3D) => {
      for (let node: Object3D | null = object; node; node = node.parent) {
        const record = records.get(node.userData.actorId);
        if (record?.root.visible && record.proxy.visible)
          return { userId: record.user.userId, tile: record.target };
      }
      return null;
    },
    position: (id: string) => records.get(id)?.root.position,
    /** Keep the preceding form standing until the replacement's rig and arrival motion are ready. */
    transform: (id: string, fromId: string) => {
      const record = records.get(id);
      if (!record) return;
      // If another wave supersedes a form before it ever appeared, transfer
      // its hold to the new arrival. The skipped rig can be released normally.
      const source = records.get(fromId);
      const pending = source?.arrival;
      const visibleId =
        pending && pending.startedAt === undefined ? pending.fromId : fromId;
      if (source && pending) source.arrival = undefined;
      heldForms.add(visibleId);
      record.arrival = { fromId: visibleId, waitingAt: animatedAt };
      record.cue = undefined;
      record.reaction = undefined;
      if (record.visual?.motion) void record.visual.motion.prepare("spellcast");
    },
    meterHeightPixels: meters.heightPixels,
    headPosition: (id: string) =>
      records.get(id)?.root.visible ? records.get(id)?.head.clone() : undefined,
    hitDirection: (id: string, attackerId?: string) => {
      const target = records.get(id),
        attacker = attackerId && records.get(attackerId);
      const direction =
        target && attacker
          ? target.root.position.clone().sub(attacker.root.position)
          : new Vector3();
      direction.y = 0;
      direction.normalize();
      return { x: direction.x, z: direction.z };
    },
    react: (id: string, direction: { x: number; z: number }, severity: HitSeverity) => {
      const record = records.get(id);
      if (!record?.root.visible) return;
      record.reaction = { at: animatedAt, ...direction, severity };
      if (record.visual?.motion) void record.visual.motion.prepare("hurt");
    },
    cue: (id: string, cueId: string) => {
      const record = records.get(id);
      if (!record?.root.visible || record.cue?.id !== cueId) return 1;
      const duration = record.visual?.motion?.duration(record.cue.animation) ?? 0;
      // A pending model still has a windup to play. A settled portrait or failed
      // load has no animation clock, so playback can land the impact immediately.
      if (record.cueAt === undefined)
        return record.visual?.motion || (!record.visual && record.pending) ? 0 : 1;
      return duration
        ? Math.min(1, (animatedAt - record.cueAt) / (duration * 1000))
        : 1;
    },
    /** Settle movement and transient clocks after recorded seeks without changing authoritative battle state. */
    snap: (settle = false) => {
      if (settle) {
        heldForms.clear();
        meters.settle();
      }
      for (const record of records.values()) {
        record.tile = record.target;
        record.walk = undefined;
        record.snapPose = true;
        record.root.position.copy(point(record.target));
        if (settle) {
          record.arrival = undefined;
          settleAction(record);
          record.lastCue = record.user.spriteAction?.id;
          // A seek with no visible opponent must not inherit a later path's heading.
          record.yaw = initialYaw(record.user);
          record.art.position.set(0, 0, 0);
        }
        const opponent =
            snapshot && getFacingOpponent(record.user, snapshot.battle.usersState),
          tile =
            opponent &&
            options.grid.getHex({ col: opponent.longitude, row: opponent.latitude });
        if (tile) {
          const to = point(tile).sub(record.root.position);
          if (to.lengthSq() > 1e-8) record.yaw = Math.atan2(to.x, to.z);
        }
      }
    },
    isAnimating: () => animating,
    /** Sample movement, attacks, falls and resources on the combat presentation clock. */
    update: (
      frame: GameFrame,
      selectedId: string,
      hoveredId: string | undefined,
      camera: Camera,
      pixelsPerMetre: number,
    ) => {
      if (disposed || !snapshot) return false;
      animatedAt = frame.now;
      animating = false;
      let moving = false;
      const clock = Date.now();
      if (clock >= expiry || clock < calculatedAt) {
        for (const record of records.values()) updateMeters(record);
        expiry = Infinity;
        calculatedAt = clock;
        for (const effect of snapshot.battle.usersEffects ?? [])
          if (effect.timedBuffExpiresAt && effect.timedBuffExpiresAt > clock)
            expiry = Math.min(expiry, effect.timedBuffExpiresAt);
      }
      camera.updateWorldMatrix(true, false);
      screenUp.setFromMatrixColumn(camera.matrixWorld, 1).normalize();
      // Use the inner half of the span for the head and shoulders so extended
      // arms and weapons do not push the bars far above the fighter.
      const viewDepth = Math.hypot(screenUp.x, screenUp.z) / 2,
        clearance = Math.max(0.25, 4 / Math.max(0.001, pixelsPerMetre));
      const hud: CombatMeterFighter[] = [],
        fallen: Fighter[] = [];
      // Resolve replacements before visibility so source/arrival iteration order cannot produce an empty frame.
      for (const record of records.values()) {
        const arrival = record.arrival;
        if (!arrival) continue;
        // Keep the source visible while loading, even if the arrival pose is skipped.
        if (frame.reducedMotion) arrival.skipped = true;
        // A slow handoff can outlast the transformation banner. Let the next
        // action own the pose as soon as the replacement is visible.
        if (
          (record.visual || record.missing) &&
          (arrival.skipped ||
            record.cue ||
            record.walk ||
            record.reaction ||
            !stillInBattle(record.user))
        ) {
          heldForms.delete(arrival.fromId);
          record.arrival = undefined;
          continue;
        }
        if (arrival.startedAt !== undefined) continue;
        const ready =
          record.visual &&
          (!record.visual.motion || record.visual.motion.readyFor("spellcast"));
        if (
          ready ||
          record.missing ||
          (record.visual && frame.now - arrival.waitingAt >= 2000)
        ) {
          arrival.startedAt = frame.now;
          heldForms.delete(arrival.fromId);
        } else if (record.visual?.motion)
          void record.visual.motion.prepare("spellcast");
      }
      for (const record of records.values()) {
        const { user, root, art, visual } = record,
          scale = CHARACTER_SCALE * combatFootprintScale(user),
          alive = stillInBattle(user),
          held = heldForms.has(user.userId),
          standing = held || alive || (user.isOriginal && user.risesAgain);
        if (user.leftBattle && !held) {
          release(record);
          records.delete(user.userId);
          continue;
        }
        root.visible = !user.hidden;
        if (record.retry && !record.pending && performance.now() >= record.retry.at)
          load(record);
        const walk = record.walk;
        if (walk) {
          walk.elapsed += frame.delta * 1000;
          const travelled = frame.reducedMotion
            ? walk.total
            : walkProgress(walk.elapsed / walk.duration, walk.duration) * walk.total;
          // Follow eased path distance, including waypoints crossed between frames.
          walk.cycles += characterWalkCycles(
            travelled - walk.travelled,
            scale,
            frame.delta,
          );
          walk.travelled = travelled;
          let stepped = false;
          while (
            walk.reached < walk.tiles.length &&
            travelled >= (walk.lengths[walk.reached] ?? 0)
          ) {
            const tile = walk.tiles[walk.reached++];
            if (tile) {
              record.tile = tile;
              stepped = true;
            }
          }
          const from = walk.points[walk.reached],
            to = walk.points[walk.reached + 1];
          if (from && to) {
            const start = walk.lengths[walk.reached - 1] ?? 0,
              end = walk.lengths[walk.reached] ?? walk.total,
              share = end > start ? (travelled - start) / (end - start) : 1;
            root.position.lerpVectors(from, to, share);
            record.yaw = Math.atan2(to.x - from.x, to.z - from.z);
          } else {
            root.position.copy(point(record.target));
            record.tile = record.target;
            record.walk = undefined;
          }
          if (stepped && root.visible) options.onStep();
        }
        moving ||= !!record.walk;
        if (frame.reducedMotion) settleAction(record);
        // A fatal counter interrupts the attack at its current displacement.
        // Return to the tile during the fall, before the body reaches the ground.
        if (!standing && record.cue) {
          if (record.approach) record.approach.copy(art.position);
          record.cue = undefined;
          record.cueAt = undefined;
        }
        const motion = visual?.motion,
          cue = record.cue;
        if (
          cue &&
          !record.walk &&
          record.cueAt === undefined &&
          visual &&
          (!motion || motion.readyFor(cue.animation))
        ) {
          // A preceding hit must not consume the windup of a counterattack.
          record.reaction = undefined;
          record.cueAt = frame.now;
          const target = options.grid.getHex({ col: cue.longitude, row: cue.latitude });
          if (target) {
            const direction = point(target).sub(root.position);
            const reach = motion?.meleeReach;
            const attack = cue.animation;
            if (
              (attack === "slash" || attack === "thrust" || attack === "punch") &&
              reach !== "stationary" &&
              Math.abs(direction.y) < 0.1
            ) {
              let separation = reach ? reach[attack] * scale : CHARACTER_SCALE;
              let surface: Vector3 | undefined;
              for (const other of records.values()) {
                if (
                  other === record ||
                  other.walk ||
                  other.user.leftBattle ||
                  !stillInBattle(other.user)
                )
                  continue;
                if (combatFootprintRadius(other.user) > 0) {
                  if (!occupiesCombatTile(other.user, cue.longitude, cue.latitude))
                    continue;
                  if (
                    combatFootprintDistance(user, other.user) === 1 &&
                    Math.abs(root.position.y - other.root.position.y) < 0.1
                  )
                    surface = largeTargetDirection(record, other, scale);
                  break;
                }
                if (other.target !== target || !other.meleeDepths) continue;
                const angle =
                  Math.atan2(direction.x, direction.z) + Math.PI - other.yaw;
                const side = (Math.round((angle * 3) / Math.PI) + 6) % 6;
                const depth = other.meleeDepths[side] ?? 0;
                // The authored lunge already includes room for a human target.
                separation +=
                  Math.max(0, depth - (reach ? 0.3 : 0.62)) * CHARACTER_SCALE;
                break;
              }
              if (surface) {
                direction.copy(surface);
                // Strike the surface itself instead of allowing for a target's centre.
                separation = reach
                  ? Math.max(0, separation - 0.3 * scale)
                  : 0.88 * scale;
              }
              const distance = Math.hypot(direction.x, direction.z);
              if (
                (surface || distance <= WORLD_HEX_RADIUS * 2.01) &&
                distance > separation
              ) {
                const advance = surface
                  ? distance - separation
                  : Math.min(WORLD_HEX_RADIUS, distance - separation);
                record.approach = direction.clone().multiplyScalar(advance / distance);
              }
            }
            if (direction.lengthSq() > 1e-8)
              record.yaw = Math.atan2(direction.x, direction.z);
          }
        }
        const duration = cue && motion ? motion.duration(cue.animation) * 1000 : 0,
          acting =
            !!cue && record.cueAt !== undefined && frame.now - record.cueAt < duration;
        if (alive) record.deathAt = undefined;
        else if (
          !standing &&
          record.deathAt === undefined &&
          (!motion || motion.readyFor("die"))
        )
          record.deathAt = frame.now;
        const deathDuration = motion ? motion.duration("die") * 1000 : 0,
          falling =
            !standing &&
            record.deathAt !== undefined &&
            !frame.reducedMotion &&
            frame.now - record.deathAt < deathDuration;
        const grave =
          !standing &&
          record.deathAt !== undefined &&
          !falling &&
          user.isOriginal &&
          !!graveSource;
        art.visible =
          (!!standing ||
            falling ||
            (!!visual && record.deathAt === undefined) ||
            (!grave && user.isOriginal)) &&
          (!record.arrival || record.arrival.startedAt !== undefined);
        if (grave && root.visible) fallen.push(record);
        record.proxy.scale.set(
          grave ? 1 : scale,
          grave ? 0.55 : scale,
          grave ? 1 : scale,
        );
        record.proxy.position.y = grave ? 0.55 : scale;
        record.proxy.visible =
          ((!!visual && (art.visible || grave)) || record.missing) &&
          (!record.arrival || record.arrival.startedAt !== undefined);
        art.position.set(0, 0, 0);
        if (!standing && record.approach && !frame.reducedMotion) {
          const elapsed = frame.now - (record.deathAt ?? frame.now);
          const remaining = Math.max(0, 1 - Math.max(0, elapsed) / 180);
          art.position.copy(record.approach).multiplyScalar(remaining * remaining);
          if (!remaining) record.approach = undefined;
        } else if (acting && cue && record.approach && !frame.reducedMotion) {
          const progress = Math.max(
              0,
              (frame.now - (record.cueAt ?? frame.now)) / duration,
            ),
            impact = CUE_IMPACT[cue.animation] ?? 0.5,
            // Reserve the initial windup for the weapon and pull clear of the target after contact.
            phase =
              progress < impact
                ? (progress / impact) ** 1.25
                : ((1 - progress) / (1 - impact)) ** 1.25,
            share = phase * phase * (3 - 2 * phase);
          art.position.copy(record.approach).multiplyScalar(share);
        }
        const hit = record.reaction,
          reaction = hit && REACTIONS[hit.severity],
          reactionElapsed = hit ? frame.now - hit.at : 0,
          reacting =
            !!hit &&
            reactionElapsed <
              Math.max(reaction?.ms ?? 0, (motion?.duration("hurt") ?? 0) * 1000);
        if (
          hit &&
          reaction &&
          reacting &&
          motion?.meleeReach !== "stationary" &&
          !frame.reducedMotion
        ) {
          const progress = reactionElapsed / reaction.ms,
            share =
              progress < 0.2 ? progress / 0.2 : Math.max(0, (1 - progress) / 0.8) ** 2;
          art.position.x += hit.x * share * reaction.reach;
          art.position.z += hit.z * share * reaction.reach;
        }
        record.proxy.position.x = art.position.x;
        record.proxy.position.z = art.position.z;
        if (motion && art.visible) {
          record.detail = characterModelDetail(
            1.8 * scale * pixelsPerMetre,
            record.detail,
          );
          motion.setDetail(record.detail);
          // A zoom or hit can supersede the grip requested at sync. Keep the
          // windup queued until its layout is ready at the current detail.
          if (standing && cue && !record.walk && record.cueAt === undefined)
            void motion.prepare(cue.animation);
          const arriving = record.arrival?.startedAt !== undefined,
            animation = arriving
              ? "spellcast"
              : !standing
                ? "die"
                : record.walk
                  ? "walk"
                  : reacting
                    ? "hurt"
                    : acting && cue
                      ? cue.animation
                      : "combat",
            elapsed = arriving
              ? frame.now - (record.arrival?.startedAt ?? frame.now)
              : animation === "die"
                ? frame.now - (record.deathAt ?? frame.now)
                : reacting
                  ? reactionElapsed
                  : acting
                    ? frame.now - (record.cueAt ?? frame.now)
                    : frame.now + record.phase * 1000;
          const walking = animation === "walk" && !!record.walk;
          const loop = animation === "combat" || animation === "walk";
          const seconds =
            animation === "walk" && record.walk
              ? record.walk.cycles * motion.duration("walk")
              : Number.isFinite(elapsed)
                ? elapsed / 1000
                : motion.duration(animation);
          const snap = frame.reducedMotion || !!record.snapPose;
          // Only ease locomotion. Timed cues and replay seeks require the exact sampled pose.
          const turning = record.turn(
            motion.root,
            record.yaw,
            frame.now,
            snap || !walking,
          );
          const blending = record.pose(
            motion.root,
            walking,
            frame.now,
            snap || !loop,
            () =>
              motion.render(animation, frame.reducedMotion && loop ? 0 : seconds, loop),
          );
          record.snapPose = false;
          animating ||= turning || blending;
        }
        const clone = isClone(user),
          selected = selectedId === user.userId,
          hovered = hoveredId === user.userId;
        record.ring.geometry =
          record.detail === "distant" ? distantRingGeometry : ringGeometry;
        record.ring.visible =
          root.visible &&
          art.visible &&
          alive &&
          (selected || hovered || clone || record.missing);
        record.ring.material.color.setHex(
          record.missing ? 0xd97706 : clone ? 0xd1d5db : selected ? 0xf5ab37 : 0x73dee9,
        );
        record.ring.material.opacity =
          selected && !frame.reducedMotion
            ? 0.75 + Math.sin((frame.now * Math.PI) / 900) * 0.2
            : 0.8;
        record.head.copy(root.position);
        record.head.x += art.position.x;
        record.head.z += art.position.z;
        // The far shoulder projects above the crown when looking down on a bulky
        // fighter. A foot-anchored portrait always faces the camera instead.
        const projectedHeight = visual?.fallback
          ? visual.fallback.sprite.scale.y
          : record.modelHeight * screenUp.y + record.modelRadius * viewDepth;
        record.head.addScaledVector(screenUp, projectedHeight * scale + clearance);
        record.hud.visible = root.visible && art.visible && alive;
        record.hud.show = selected || hovered;
        hud.push(record.hud);
        animating ||= acting || falling || reacting || (!!record.arrival && !!visual);
        if (
          record.arrival?.startedAt !== undefined &&
          frame.now - record.arrival.startedAt >=
            (motion?.duration("spellcast") ?? 0) * 1000
        )
          record.arrival = undefined;
        if (cue && record.cueAt !== undefined && !acting) {
          record.cue = undefined;
          record.cueAt = undefined;
          record.approach = undefined;
        }
      }
      const key = JSON.stringify(
        fallen.map((record) => [record.user.userId, ...record.root.position.toArray()]),
      );
      if (graveSource && key !== graveKey) {
        graveKey = key;
        graves?.dispose();
        graves = instanceWorldModel(
          graveSource.scene,
          fallen.map((record) =>
            new Matrix4().makeTranslation(
              record.root.position.x,
              record.root.position.y,
              record.root.position.z,
            ),
          ),
        );
        container.add(graves.container);
      }
      animating =
        meters.render(
          hud,
          camera,
          pixelsPerMetre,
          frame.delta * 1000,
          frame.reducedMotion,
        ) || animating;
      return moving;
    },
  };
};

/** Skipped actions stay finished when motion resumes. A fallen fighter
 * holds its last pose until the marker loads or the battle restores health. */
const settleAction = (record: Fighter) => {
  record.cue = undefined;
  record.cueAt = undefined;
  record.approach = undefined;
  record.reaction = undefined;
  record.deathAt = stillInBattle(record.user) ? undefined : -Infinity;
};

/** One acceleration curve covers the whole physical path, including every raised waypoint. */
const makeWalk = (
  from: Vector3,
  tiles: TerrainHex[],
  point: (tile: TerrainHex) => Vector3,
  cycles = 0,
) => {
  const points = [from.clone(), ...tiles.map(point)];
  let total = 0;
  const lengths = tiles.map((_, index) => {
    const a = points[index],
      b = points[index + 1];
    total += a && b ? a.distanceTo(b) : 0;
    return total;
  });
  return {
    tiles,
    points,
    lengths,
    total,
    cycles,
    travelled: 0,
    reached: 0,
    elapsed: 0,
    duration: walkDuration(tiles.length),
  };
};

type Fighter = {
  root: Group;
  art: Group;
  proxy: Mesh<BoxGeometry, MeshBasicMaterial>;
  ring: Mesh<RingGeometry, MeshBasicMaterial>;
  user: ReturnedUserState;
  tile: TerrainHex;
  target: TerrainHex;
  head: Vector3;
  hud: CombatMeterFighter;
  modelHeight: number;
  modelRadius: number;
  meleeDepths?: Float32Array;
  detail?: CharacterModelDetail;
  phase: number;
  pose: ReturnType<typeof createTravelPose>;
  turn: ReturnType<typeof createTravelTurn>;
  snapPose?: boolean;
  yaw: number;
  signature: string;
  pending?: AbortController;
  visual?: {
    controller: AbortController;
    motion?: Awaited<ReturnType<typeof createCharacterModelMotion>>;
    portrait?: string;
    fallback?: Awaited<ReturnType<typeof loadWorldBillboard>>;
  };
  missing: boolean;
  retry?: ReturnType<typeof scheduleActorRetry>;
  walk?: ReturnType<typeof makeWalk>;
  lastCue?: string;
  cue?: SpriteAction;
  cueAt?: number;
  approach?: Vector3;
  deathAt?: number;
  arrival?: {
    fromId: string;
    waitingAt: number;
    startedAt?: number;
    skipped?: boolean;
  };
  reaction?: { at: number; x: number; z: number; severity: HitSeverity };
};
