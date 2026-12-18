import alea from "alea";
import {
  BoxGeometry,
  CircleGeometry,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  type Object3D,
} from "three";
import {
  IMG_AVATAR_DEFAULT,
  IMG_SECTOR_VS_ICON,
  SECTOR_WALK_STEP_MS,
} from "@/drizzle/constants";
import {
  type WanderConfig,
  type WanderLeg,
  wanderClock,
  wanderLeg,
  wanderProgress,
  wanderSpots,
} from "@/libs/overworldWander";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import {
  type TravelActorHit,
  type TravelActorPlacement,
  type TravelActorsSnapshot,
  travelActorPlacements,
  travelAvatar,
} from "@/libs/rendering/travelPlacements";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { scheduleActorRetry } from "@/libs/rendering/world3d/actorRetry";
import { loadWorldBillboard } from "@/libs/rendering/world3d/billboard";
import { characterModelYaw } from "@/libs/rendering/world3d/characterAnimation";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createCharacterOcclusion } from "@/libs/rendering/world3d/characterOcclusion";
import {
  characterWalkCycles,
  createTravelPose,
  createTravelSteering,
  createTravelTurn,
  type TravelStride,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import {
  sectorGroundPoint,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import {
  type Footing,
  insideTravelCell,
  type SectorFooting,
} from "@/libs/sector-map/footing";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { npcWalkPose } from "@/libs/storyScene";
import { villageDutyPursuitPosition } from "@/libs/villageDuty";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterModelDetail } from "@/validators/characterModel";

/** Retain independently posed 3D actors through presence and movement updates; only appearance edits rebuild geometry. */
export const createWorldTravelActors = (options: {
  sources?: CharacterModelSources;
  signal: AbortSignal;
  pixelsPerMetre?: (point: { x: number; y: number; z: number }) => number;
  turnTarget?: () => number | undefined;
  footing?: (id: string) => SectorFooting | undefined;
  blocked?: (from: SectorFooting, to: Footing) => boolean;
  invalidate: () => void;
  point: (
    sector: number,
    x: number,
    y: number,
  ) => { x: number; y: number; z: number } | null;
  /** Deck support is evaluated after crowd offsets, so nearby water stays at its own height. */
  surface?: (x: number, z: number, height: number) => number;
  /** Camera-space sphere membership includes preload/retention padding in physical metres. */
  near: (point: { x: number; y: number; z: number }, radius: number) => boolean;
  map: (duty: boolean) => NormalizedSectorMap | undefined;
}) => {
  options.signal.throwIfAborted();
  const container = new Group();
  const records = new Map<string, Actor>();
  const contacts = createGroundContacts(container);
  const geometry = new BoxGeometry(0.65, 1.9, 0.65);
  const material = new MeshBasicMaterial({ visible: false });
  let snapshot: (TravelActorsSnapshot & { thirdPerson?: boolean }) | undefined;
  let disposed = false;
  const cancelLoad = (record: Actor) => {
    record.retry?.cancel();
    record.retry = undefined;
    record.pending?.abort();
    record.pending = undefined;
  };
  const clearVisual = (record: Actor) => {
    record.occlusion?.dispose();
    record.occlusion = undefined;
    if (record.model) {
      record.model.dispose();
      record.pose = createTravelPose();
      record.turn = createTravelTurn();
      record.steering = undefined;
    }
    record.fallback?.dispose();
    record.model = undefined;
    record.fallback = undefined;
    record.modelSignature = undefined;
  };
  const unload = (record: Actor) => {
    cancelLoad(record);
    clearVisual(record);
  };
  const release = (record: Actor) => {
    unload(record);
    record.root.removeFromParent();
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const record of records.values()) release(record);
    records.clear();
    contacts.dispose();
    geometry.dispose();
    material.dispose();
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const load = async (record: Actor) => {
    const controller = new AbortController();
    record.pending = controller;
    const { signal } = controller;
    const user = record.placement.user;
    const portrait = user ? travelAvatar(user) : IMG_AVATAR_DEFAULT;
    const showImage = async (url: string) => {
      const fallback = await loadWorldBillboard(url, 1.8, signal);
      if (signal.aborted) {
        fallback.dispose();
        return;
      }
      record.fallback?.dispose();
      record.fallback = fallback;
      record.root.add(fallback.sprite);
      options.invalidate();
    };
    let triedPortrait = false;
    try {
      const appearance = user && resolveWorldActorAppearance(user);
      if (appearance) {
        const model = await createCharacterModelMotion({
          appearance,
          travel: true,
          animation: "idle",
          detail: record.detail,
          signal,
          sources: options.sources,
          invalidate: options.invalidate,
          onError: (error) =>
            reportRendererFailure(error, { surface: "travel", phase: "init" }),
        });
        // Avoid exposing a bind pose when an outfit changes mid-stride.
        if (record.model && record.moving && !signal.aborted)
          await model.prepare("walk");
        if (signal.aborted) {
          model.dispose();
          return;
        }
        // The idle pose also covers a missing optional walk clip.
        model.render("idle", 0);
        clearVisual(record);
        record.model = model;
        record.modelSignature = record.signature;
        record.root.add(model.root);
        if (!model.readyFor("walk")) void model.prepare("walk");
        options.invalidate();
        return;
      }
      const image =
        record.placement.objective?.image ??
        (record.placement.battleId ? IMG_SECTOR_VS_ICON : portrait);
      triedPortrait = image === portrait;
      await showImage(image);
    } catch (error) {
      if (signal.aborted) return;
      reportRendererFailure(error, { surface: "travel", phase: "init" });
      // Keep the substitute while a model or objective marker is retried.
      if (!triedPortrait && !record.fallback && !record.model) {
        try {
          await showImage(portrait);
        } catch (error) {
          if (!signal.aborted)
            reportRendererFailure(error, { surface: "travel", phase: "init" });
        }
      }
      if (!signal.aborted) record.retry = scheduleActorRetry(options.invalidate);
    } finally {
      if (record.pending === controller) record.pending = undefined;
    }
  };
  return {
    container,
    dispose,
    records,
    /** Reconcile filtered identities and retain stable scatter offsets while geometry is loading. */
    sync: (next: TravelActorsSnapshot & { thirdPerson?: boolean }) => {
      if (disposed) return;
      snapshot = next;
      const placements = travelActorPlacements(
        next,
        new Map([...records].map(([key, record]) => [key, record.placement])),
      );
      const wanted = new Set(placements.map((placement) => placement.key));
      for (const [key, record] of records)
        if (!wanted.has(key)) {
          release(record);
          records.delete(key);
        }
      for (const placement of placements) {
        const scale = Math.max(0.25, Math.min(4, placement.user?.npcScale ?? 1));
        const appearance =
          placement.user && resolveWorldActorAppearance(placement.user);
        const signature = canonicalJson([
          appearance,
          placement.user?.userId,
          !!placement.user?.isMasked,
          // A profile and its presence packet can supply different portrait URLs
          // for the same rig. Only a billboard uses the portrait as its visual.
          !appearance && placement.user ? travelAvatar(placement.user) : undefined,
          placement.objective?.image,
          placement.battleId,
        ]);
        let record = records.get(placement.key);
        // Keep the walk clock and visible rig only for the same unmasked traveller.
        // NPC placement keys can be reassigned to another character.
        if (
          record &&
          (record.signature === signature ||
            (record.model &&
              appearance &&
              placement.user &&
              !placement.user.isMasked &&
              record.placement.user?.userId === placement.user.userId))
        ) {
          if (record.signature !== signature) {
            cancelLoad(record);
            record.signature = signature;
          }
          record.placement = placement;
          record.root.scale.setScalar(scale);
          continue;
        }
        if (record) release(record);
        const root = new Group();
        const proxy = new Mesh(geometry, material);
        proxy.position.y = 0.95;
        proxy.userData.actorKey = placement.key;
        root.add(proxy);
        record = {
          root,
          proxy,
          placement,
          signature,
          moving: false,
          gait: 0,
          speed: 0,
          stride: travelStride(0),
          idlePhase: alea(placement.key)(),
          pose: createTravelPose(),
          turn: createTravelTurn(),
          lastNear: 0,
          yaw: 0,
          turnAt: performance.now() + 3000 + Math.random() * 4000,
        };
        root.scale.setScalar(scale);
        records.set(placement.key, record);
        container.add(root);
      }
    },
    /** Move along published edges without another query or path search, at the same clock as travel. */
    update: (
      now: number,
      delta: number,
      reducedMotion: boolean,
      motionSteps?: TravelActorsSnapshot["motionSteps"],
      clock = Date.now(),
    ) => {
      if (!snapshot) return false;
      let moving = false;
      contacts.begin(records.size);
      const viewer =
        snapshot.thirdPerson && snapshot.viewer
          ? options.footing?.(snapshot.viewer.userId)
          : undefined;

      for (const record of records.values()) {
        const placement = record.placement;
        const user = placement.user;
        const step =
          (motionSteps ?? snapshot.motionSteps)?.get(user?.userId ?? "") ??
          (motionSteps ?? snapshot.motionSteps)?.get(placement.key);
        const own = !!user && user.userId === snapshot.viewer?.userId;
        // A tile change and a presence refresh can land on adjacent frames.
        // Read both the centre and the offset from the same local sample.
        const local = own && !step ? viewer : undefined;
        const cell = local ?? placement.tile;
        const sector = local?.sector ?? snapshot.sector;
        const base = options.point(sector, cell.col, cell.row);
        if (!base) continue;
        const sample =
          local ?? (user && !user.isNpc ? options.footing?.(user.userId) : undefined);
        const precise =
          sample &&
          sample.sector === (step?.to.sector ?? sector) &&
          sample.col === (step?.to.x ?? cell.col) &&
          sample.row === (step?.to.y ?? cell.row);
        let offset = precise
          ? sample
          : worldGroundPoint(placement.offset, placement.tile.width);
        if (precise || step) record.steppingAside = false;
        if (
          viewer &&
          viewer.sector === snapshot.sector &&
          viewer.col === placement.tile.col &&
          viewer.row === placement.tile.row &&
          !own &&
          !precise &&
          !step &&
          user &&
          !user.npcWander &&
          !user.npcWalk &&
          Math.hypot(viewer.x - offset.x, viewer.z - offset.z) < 0.72
        ) {
          const next = spaceBesideViewer(
            viewer,
            offset,
            record,
            records,
            options.blocked,
          );
          if (next) {
            offset = next;
            placement.offset = sectorGroundPoint(next, placement.tile.width);
            record.steppingAside = record.placed;
          }
        }
        let x = base.x + offset.x,
          y = base.y,
          z = base.z + offset.z;
        let walking = false;
        if (step) {
          const from = options.point(step.from.sector, step.from.x, step.from.y);
          const to = options.point(step.to.sector, step.to.x, step.to.y);
          if (from && to) {
            const progress = reducedMotion
              ? 1
              : Math.max(0, Math.min(1, (now - step.startedAt) / SECTOR_WALK_STEP_MS));
            if (record.edge?.startedAt !== step.startedAt) {
              const continueOffset = record.placed && (precise || record.precise);
              record.edge = {
                startedAt: step.startedAt,
                x: continueOffset ? record.root.position.x : from.x + offset.x,
                z: continueOffset ? record.root.position.z : from.z + offset.z,
              };
            }
            const dx = to.x + offset.x - record.edge.x,
              dz = to.z + offset.z - record.edge.z;
            x = record.edge.x + dx * progress;
            y = from.y + (to.y - from.y) * progress;
            z = record.edge.z + dz * progress;
            walking = progress < 1;
            if (walking && Math.hypot(dx, dz) > 0.001) record.yaw = Math.atan2(dx, dz);
          }
        }
        if (!step && (precise || record.steppingAside) && record.placed) {
          const previous = record.root.position;
          const dx = x - previous.x,
            dz = z - previous.z;
          const distance = Math.hypot(dx, dz);
          if (record.steppingAside && (distance < 0.0001 || distance > 4))
            record.steppingAside = false;
          if (distance > 0.0001 && distance <= 4) {
            // Remote packets are sparse. Walk to each new sample without delaying local input.
            const share =
              own || reducedMotion ? 1 : Math.min(1, (delta * 5) / distance);
            if (share === 1) record.steppingAside = false;
            x = previous.x + dx * share;
            z = previous.z + dz * share;
            walking = !reducedMotion;
            const pivot = local ? options.turnTarget?.() : undefined;
            record.yaw = pivot ?? Math.atan2(dx, dz);
          }
        }
        const walkingOnFoot = local && record.placed && record.precise;
        record.placed = true;
        record.precise = !!precise;
        const wander = user?.npcWander;
        if (wander) {
          const map = options.map(!!user.isVillageDuty);
          if (map) {
            if (record.roam?.map !== map || record.roam.wander !== wander) {
              record.roam = {
                map,
                wander,
                config: {
                  ...wander,
                  spots: wanderSpots(
                    map,
                    wander.anchor,
                    wander.radius,
                    wander.wildOnly,
                    wander.villageOnly,
                  ),
                },
                cycle: NaN,
              };
            }
            const roam = record.roam;
            const { cycle, into } = wanderClock(roam.config, clock);
            if (roam.cycle !== cycle) {
              roam.cycle = cycle;
              roam.leg = wanderLeg(roam.config, user.npcMember ?? 0, cycle);
            }
            const leg = roam.leg;
            const pursuit =
              wander.pursuit && villageDutyPursuitPosition(wander.pursuit, clock);
            const from = pursuit
              ? options.point(snapshot.sector, pursuit.from.x, pursuit.from.y)
              : leg && options.point(snapshot.sector, leg.from.x, leg.from.y);
            const to = pursuit
              ? options.point(snapshot.sector, pursuit.to.x, pursuit.to.y)
              : leg && options.point(snapshot.sector, leg.to.x, leg.to.y);
            const via =
              !pursuit && leg?.via
                ? options.point(snapshot.sector, leg.via.x, leg.via.y)
                : null;
            const walked = pursuit
              ? pursuit.progress
              : leg
                ? wanderProgress(leg, into)
                : 0;
            const progress = reducedMotion ? Math.round(walked) : walked;
            if (from && to) {
              const a = via ? Math.hypot(via.x - from.x, via.z - from.z) : 1;
              const b = via ? Math.hypot(to.x - via.x, to.z - via.z) : 0;
              const distance = progress * (a + b);
              const start = via && distance > a ? via : from;
              const end = via && distance <= a ? via : to;
              const t = via
                ? distance <= a
                  ? distance / (a || 1)
                  : (distance - a) / (b || 1)
                : progress;
              x = start.x + (end.x - start.x) * t;
              y = start.y + (end.y - start.y) * t;
              z = start.z + (end.z - start.z) * t;
              walking = walked > 0 && walked < 1;
              if (walking) record.yaw = Math.atan2(end.x - start.x, end.z - start.z);
              if (!pursuit && leg) {
                const member = {
                  x: leg.fromOffset.x + (leg.toOffset.x - leg.fromOffset.x) * progress,
                  y: leg.fromOffset.y + (leg.toOffset.y - leg.fromOffset.y) * progress,
                };
                const hex = snapshot.grid.getHex({ col: leg.to.x, row: leg.to.y });
                if (hex) {
                  const ground = snapshot.grid.pointToHex(
                    {
                      x: hex.x + member.x * hex.width,
                      y: hex.y + member.y * hex.height,
                    },
                    { allowOutside: false },
                  );
                  if (
                    ground &&
                    !ground.spec?.isWater &&
                    !ground.blocked &&
                    !ground.hasStructure
                  ) {
                    const delta = worldGroundPoint(
                      { x: member.x * hex.width, y: member.y * hex.height },
                      hex.width,
                    );
                    x += delta.x;
                    z += delta.z;
                    if (progress === 1) y = worldGroundHeight(ground);
                  }
                }
              }
            }
          }
        }
        // Scripted story walks use the same server-corrected clock as speech and progression.
        const script = user?.npcWalk;
        if (script) {
          const pose = npcWalkPose(script, clock);
          const from = pose && options.point(snapshot.sector, pose.from.x, pose.from.y);
          const to = pose && options.point(snapshot.sector, pose.to.x, pose.to.y);
          if (pose && from && to) {
            const progress = reducedMotion ? Math.round(pose.progress) : pose.progress;
            x = from.x + (to.x - from.x) * progress;
            y = from.y + (to.y - from.y) * progress;
            z = from.z + (to.z - from.z) * progress;
            walking = pose.isMoving && !reducedMotion;
            record.yaw = pose.isMoving
              ? Math.atan2(to.x - from.x, to.z - from.z)
              : characterModelYaw(script.facing ?? 2);
          }
        }
        if (!precise && !script && !walking && !reducedMotion && now >= record.turnAt) {
          record.yaw += ((Math.random() < 0.5 ? -1 : 1) * Math.PI) / 3;
          record.turnAt = now + 3000 + Math.random() * 4000;
        }
        if (walking) record.turnAt = now + 3000;
        y = options.surface?.(x, z, y) ?? y;
        // Smooth a single terrace or shoreline step without easing teleports.
        if (walkingOnFoot && !reducedMotion && delta > 0) {
          const previous = record.root.position;
          const rise = Math.abs(y - previous.y);
          if (
            rise > 0.001 &&
            rise <= 0.45 &&
            Math.hypot(x - previous.x, z - previous.z) < 0.6
          ) {
            y = MathUtils.damp(previous.y, y, 24, delta);
            moving = true;
          }
        }
        const body = record.model?.humanBody;
        const controlled = walkingOnFoot && !!body && !reducedMotion;
        if (!walking) {
          record.stride = travelStride(0);
          record.speed = 0;
        }
        if (walking && (record.moving || controlled)) {
          const previous = record.root.position;
          const distance = Math.hypot(x - previous.x, z - previous.z);
          // Limit cadence on fast pursuits and clock corrections without delaying arrival.
          if (body && delta > 0) {
            // Filter gait changes while keeping foot plants tied to distance.
            const speed = distance / (record.root.scale.y * delta);
            // Carry the run through the low-speed instant of a pivot.
            const pivot =
              controlled &&
              record.model &&
              Math.cos(record.yaw - record.model.root.rotation.y) < 0.6;
            record.speed = MathUtils.damp(
              record.speed,
              speed,
              pivot && speed < record.speed ? 6 : 24,
              delta,
            );
            record.stride = travelStride(record.speed);
          }
          record.gait += characterWalkCycles(
            distance,
            record.root.scale.y,
            delta,
            body,
            record.stride,
          );
        }
        record.root.position.set(x, y, z);
        const centre = { x, y: y + 1, z };

        const near = options.near(centre, 4);
        const retained = own || options.near(centre, 10);
        record.root.visible = near;
        if (retained) record.lastNear = now;
        if (!retained && now - record.lastNear > 5000) unload(record);
        record.detail = characterModelDetail(
          1.8 * record.root.scale.y * (options.pixelsPerMetre?.(centre) ?? Infinity),
          record.detail,
        );
        if (
          (own || near) &&
          now >= (record.retry?.at ?? 0) &&
          !record.pending &&
          record.modelSignature !== record.signature &&
          (!record.fallback || record.retry)
        ) {
          record.retry?.cancel();
          record.retry = undefined;
          void load(record);
        }
        record.steering?.restore();
        if (controlled && near) {
          record.steering ??= createTravelSteering();
        } else if (record.model) {
          const turning = record.turn(
            record.model.root,
            record.yaw,
            now,
            reducedMotion || !near || !!record.steering,
          );
          record.steering = undefined;
          moving ||= turning;
        }
        if (record.occlusion) record.occlusion.container.visible = own && near;
        if (near && record.model) {
          const model = record.model;
          contacts.add(x, y, z, record.root.scale.y);
          model.setDetail(record.detail);
          const blending = record.pose(
            model.root,
            walking,
            now,
            reducedMotion,
            () =>
              walking
                ? model.render(
                    "walk",
                    reducedMotion ? 0 : record.gait * model.duration("walk"),
                    true,
                    record.stride,
                  )
                : model.render(
                    "idle",
                    reducedMotion
                      ? 0
                      : now / 1000 + record.idlePhase * model.duration("idle"),
                  ),
            // Show a full stride pose before a short player edge ends.
            step && walking && !script && !wander
              ? SECTOR_WALK_STEP_MS / 2
              : controlled
                ? walking
                  ? 115
                  : 170
                : undefined,
          );
          if (record.steering?.apply(model.root, record.yaw, record.speed, delta))
            moving = true;
          moving ||= blending;
          // Only the viewer gets a depth-tested silhouette, reusing its posed meshes and rig.
          if (own) {
            if (!record.occlusion) {
              record.occlusion = createCharacterOcclusion(record.model.root);
              container.add(record.occlusion.container);
            }
            record.occlusion.render();
          }
        }
        record.moving = walking;
        moving ||= walking && near;
      }
      contacts.finish();
      return moving;
    },
    /** Cheap fixed-volume picks avoid testing every skinned triangle on pointer movement. */
    hit: (object: Object3D): TravelActorHit | null => {
      const record = records.get(object.userData.actorKey);
      if (!record) return null;
      const p = record.placement,
        user = p.user;
      return {
        key: p.key,
        type: p.questId ? "questMarker" : p.battleId ? "battleMarker" : "avatar",
        userId: user?.userId,
        npcPlacementId: user?.npcPlacementId,
        npcCopy: user?.npcCopy,
        battleId: p.battleId,
        questId: p.questId,
        longitude: p.tile.col,
        latitude: p.tile.row,
      };
    },
  };
};

/** Only occupants without a reported position can give the viewer walking room. */
const spaceBesideViewer = (
  viewer: SectorFooting,
  offset: Footing,
  actor: Actor,
  records: Map<string, Actor>,
  blocked?: (from: SectorFooting, to: Footing) => boolean,
) => {
  const tile = actor.placement.tile;
  const from = { ...viewer, ...offset };
  const angle = Math.atan2(offset.z - viewer.z, offset.x - viewer.x);
  for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
    const yaw = angle + (turn * Math.PI) / 4;
    const target = {
      x: viewer.x + Math.cos(yaw) * 0.94,
      z: viewer.z + Math.sin(yaw) * 0.94,
    };
    if (!insideTravelCell(target) || blocked?.(from, target)) continue;
    let occupied = false;
    for (const other of records.values()) {
      if (
        other === actor ||
        other.placement.tile !== tile ||
        other.placement.user?.userId === undefined
      )
        continue;
      const at = worldGroundPoint(other.placement.offset, tile.width);
      if (Math.hypot(at.x - target.x, at.z - target.z) < 0.68) {
        occupied = true;
        break;
      }
    }
    if (!occupied) return target;
  }
};

/** One batched falloff under the feet keeps actors grounded in shade and at night. */
const createGroundContacts = (container: Group) => {
  const shape = new CircleGeometry(1, 16).rotateX(-Math.PI / 2);
  const colours = new Float32BufferAttribute(
    new Float32Array(shape.getAttribute("position").count * 4),
    4,
  );
  colours.setXYZW(0, 0.014, 0.01, 0.024, 0.46);
  shape.setAttribute("color", colours);
  const material = new MeshBasicMaterial({
    transparent: true,
    vertexColors: true,
    depthWrite: false,
    toneMapped: false,
  });
  const transform = new Matrix4();
  const batch = (size: number) => {
    const mesh = new InstancedMesh(shape, material, size);
    mesh.frustumCulled = false;
    mesh.count = 0;
    container.add(mesh);
    return mesh;
  };
  let mesh = batch(8);
  return {
    begin: (size: number) => {
      if (size > mesh.instanceMatrix.count) {
        mesh.removeFromParent();
        mesh.dispose();
        mesh = batch(2 ** Math.ceil(Math.log2(size)));
      }
      mesh.count = 0;
    },
    add: (x: number, y: number, z: number, scale: number) => {
      transform.makeScale(0.55 * scale, 1, 0.5 * scale).setPosition(x, y + 0.016, z);
      mesh.setMatrixAt(mesh.count++, transform);
    },
    finish: () => {
      mesh.visible = mesh.count > 0;
      if (mesh.visible) mesh.instanceMatrix.needsUpdate = true;
    },
    dispose: () => {
      mesh.removeFromParent();
      mesh.dispose();
      shape.dispose();
      material.dispose();
    },
  };
};

type Actor = {
  root: Group;
  proxy: Mesh;
  placement: TravelActorPlacement;
  signature: string;
  placed?: boolean;
  precise?: boolean;
  steppingAside?: boolean;
  edge?: { startedAt: number; x: number; z: number };
  pending?: AbortController;
  modelSignature?: string;
  model?: Awaited<ReturnType<typeof createCharacterModelMotion>>;
  occlusion?: ReturnType<typeof createCharacterOcclusion>;
  detail?: CharacterModelDetail;
  fallback?: Awaited<ReturnType<typeof loadWorldBillboard>>;
  moving: boolean;
  gait: number;
  speed: number;
  stride: TravelStride;
  steering?: ReturnType<typeof createTravelSteering>;
  idlePhase: number;
  pose: ReturnType<typeof createTravelPose>;
  turn: ReturnType<typeof createTravelTurn>;
  lastNear: number;
  retry?: ReturnType<typeof scheduleActorRetry>;
  yaw: number;
  turnAt: number;
  roam?: {
    map: NormalizedSectorMap;
    wander: NonNullable<TravelActorPlacement["user"]>["npcWander"];
    config: WanderConfig;
    cycle: number;
    leg?: WanderLeg;
  };
};
