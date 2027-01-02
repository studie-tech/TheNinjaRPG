import alea from "alea";
import {
  BoxGeometry,
  type Camera,
  CapsuleGeometry,
  Group,
  MathUtils,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Object3D,
  OctahedronGeometry,
  Vector3,
} from "three";
import { IMG_AVATAR_DEFAULT, SECTOR_WALK_STEP_MS } from "@/drizzle/constants";
import { anonymousSpriteAppearance } from "@/libs/characterSprites/anonymous";
import {
  type WanderConfig,
  type WanderLeg,
  WILDLIFE_TURN_MS,
  wanderClock,
  wanderLeg,
  wanderProgress,
  wanderSpots,
} from "@/libs/overworldWander";
import { AMBIENT_FRAME_RATE } from "@/libs/rendering/frameLoop";
import type { TravelSnapshot } from "@/libs/rendering/scenes/travel";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import {
  type StoryLandmark,
  type TravelActorHit,
  type TravelActorPlacement,
  type TravelActorsSnapshot,
  travelActorPlacements,
  travelAvatar,
} from "@/libs/rendering/travelPlacements";
import { resolveWorldActorAppearance } from "@/libs/rendering/world3d/actorAppearance";
import { scheduleActorRetry } from "@/libs/rendering/world3d/actorRetry";
import {
  clashBlades,
  createBattleMarkers,
} from "@/libs/rendering/world3d/battleMarker";
import { loadWorldBillboard } from "@/libs/rendering/world3d/billboard";
import { characterModelYaw } from "@/libs/rendering/world3d/characterAnimation";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";
import { createCharacterModelMotion } from "@/libs/rendering/world3d/characterMotion";
import { createCharacterOcclusion } from "@/libs/rendering/world3d/characterOcclusion";
import { hasFittedBody } from "@/libs/rendering/world3d/characterRig";
import {
  bindIdlePivot,
  characterWalkCycles,
  createTravelPose,
  createTravelSteering,
  createTravelTurn,
  type StrideLengths,
  sprintSweep,
  type TravelStride,
  travelStride,
} from "@/libs/rendering/world3d/characterWalk";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { starRelease } from "@/libs/rendering/world3d/fittedThrow";
import {
  footfallsFor,
  footPan,
  footPosition,
  plantedFeet,
} from "@/libs/rendering/world3d/footfalls";
import { createGroundContacts } from "@/libs/rendering/world3d/groundContacts";
import { acquireModelMedia } from "@/libs/rendering/world3d/modelMedia";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import { configurePropSurface } from "@/libs/rendering/world3d/propSurface";
import { resourceOffset, strokePeriod } from "@/libs/rendering/world3d/resourceSites";
import scenery from "@/libs/rendering/world3d/scenery.json";
import { createSmokeCast, smokeLifetime } from "@/libs/rendering/world3d/smokeCast";
import {
  createMovingCart,
  createStreetCargo,
} from "@/libs/rendering/world3d/streetCargo";
import {
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  WORLD_WATER_DROP,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import {
  type AirPose,
  projectTravelJump,
  type TravelFlight,
  vaultProgress,
} from "@/libs/rendering/world3d/travelJump";
import {
  footfallSound,
  gatheringSound,
  jumpSound,
  type TravelSound,
} from "@/libs/rendering/world3d/travelSounds";
import {
  createTravelTracks,
  type TrackSurface,
} from "@/libs/rendering/world3d/travelTracks";
import { wildlifeSegment, wildlifeWalk } from "@/libs/rendering/world3d/wildlife";
import {
  type Footing,
  insideTravelCell,
  type JumpSample,
  type SectorFooting,
  sameTravelCell,
  type TravelCell,
} from "@/libs/sector-map/footing";
import type { NormalizedSectorMap, SectorCoordinate } from "@/libs/sector-map/types";
import type { SectorUser } from "@/libs/sector-map/world-types";
import { companionFooting, npcWalkPose, storyPlacementId } from "@/libs/storyActors";
import { villageDutyPursuitPosition } from "@/libs/villageDuty";
import { canonicalJson } from "@/utils/canonicalJson";
import type { CharacterModelDetail } from "@/validators/characterModel";

export type TravelFooting = SectorFooting & {
  walking?: boolean;
  jump?: JumpSample & { receivedAt: number };
};

// ANBU keep their interaction permissions even when the viewer sees only their uniform.
const anbuUniform = canonicalJson(anonymousSpriteAppearance(true));
const frozenIdleFrame = -1;
const idleTurnMs = 640;
const nextIdleTurn = (now: number) => now + 5000 + Math.random() * 6000;

const landmarkModels = {
  gate: "woodland.torii-cf278a6d6e",
  well: "oasis.well-7d1fa9ae55",
  crates: "camp.crates-wide",
  campfire: "camp.campfire",
} as const;

const usesLandmarkModel = (
  kind: StoryLandmark["kind"],
): kind is keyof typeof landmarkModels => kind in landmarkModels;

// Hand-built props face their approach at life size unless they need extra
// room in a close-up or share the tile with a resident.
const waystation = { scale: 1, beside: 1.28, detailScale: 2.8, detailFocus: 0.7 };
const cherryStump = { scale: 1, beside: 1.15, detailScale: 1.75, detailFocus: 0.43 };
const buoy = { scale: 1, draft: 0.105, detailScale: 1.64, detailFocus: 0.35 };
const landmarkPlacement: Partial<
  Record<
    StoryLandmark["kind"],
    {
      scale: number;
      draft?: number;
      beside?: number;
      detailScale?: number;
      detailFocus?: number;
      yaw?: number;
      x?: number;
      z?: number;
    }
  >
> = {
  gate: { scale: 0.86, yaw: 0.1, x: -0.58, z: -1.52 },
  well: { scale: 0.78, yaw: 0.48, x: -1.24, z: -1.22 },
  crates: { scale: 0.9, yaw: 0.25, x: -0.35, z: -0.45 },
  blossomBasket: { scale: 0.84 },
  taggedBasket: { scale: 0.84 },
  cutCherry: cherryStump,
  savedCherry: cherryStump,
  archiveFiles: { scale: 1, beside: 1.15, detailScale: 1.7, detailFocus: 0.39 },
  auditDesk: { scale: 1, beside: 1, detailScale: 1.73, detailFocus: 0.34 },
  canalPost: { scale: 1, beside: 0.96, detailScale: 1.52, detailFocus: 0.28 },
  coalChute: { scale: 1, beside: 1.15, detailScale: 1.8, detailFocus: 0.32 },
  letterCrate: { scale: 1, detailScale: 1.82, detailFocus: 0.15 },
  moonSignal: { scale: 1, beside: 1.15, detailScale: 1.7, detailFocus: 0.28 },
  soundingBuoy: buoy,
  mooringBuoy: buoy,
  cart: { scale: 0.9, beside: 1.15, detailScale: 2.5 },
  passShutter: waystation,
  passWindow: waystation,
  cat: { scale: 1.08 },
  fieldComputer: { scale: 0.86 },
  darkBeacon: { scale: 0.6 },
  signalBeacon: { scale: 0.6 },
  mapStand: { scale: 0.92 },
  surveyDraft: { scale: 0.92 },
  noticeBoard: { scale: 0.8 },
  guardBoard: { scale: 0.8 },
  watchLamp: { scale: 0.84 },
  coldLamp: { scale: 0.84 },
  oilFlask: { scale: 1.16 },
  seedPotatoes: { scale: 1.08 },
  gingerCat: { scale: 1.08 },
  chewedRail: { scale: 0.91 },
  packGoat: { scale: 0.8 },
  royalPenguin: { scale: 0.91, detailFocus: 0.22 },
  iceCarving: { scale: 0.88 },
  cornerChair: { scale: 0.78 },
  campfire: { scale: 0.45, yaw: 0.3, x: -0.75, z: 0.72 },
  firewood: { scale: 1.5, yaw: 0.35, x: -0.75, z: -0.65 },
  // Keep the wheel beside the resident's shoulder when approached from the south.
  overturnedCart: { scale: 1.38, yaw: -0.03, x: 0.06, z: 1.11 },
};

/** Keep the collection visible beside the player while they stand on the target. */
const COLLECTION_OFFSET = 0.88;
const PIN_HEIGHT = 2;

/** Retain independently posed 3D actors through presence and movement updates; only appearance edits rebuild geometry. */
export const createWorldTravelActors = (options: {
  sources?: CharacterModelSources;
  signal: AbortSignal;
  footContacts?: () => boolean;
  trackSurface?: TrackSurface;
  screenCamera?: () => Camera;
  onMovementSound?: (sound: TravelSound) => void;
  modelCeiling?: () => CharacterModelDetail;
  zoomingOut?: () => boolean;
  approachPixelsPerMetre?: (point: { x: number; y: number; z: number }) => number;
  pixelsPerMetre?: (
    point: { x: number; y: number; z: number },
    upright: boolean,
    marker: boolean,
  ) => number;
  turnTarget?: () => number | undefined;
  speakerFacing?: (x: number, z: number, yaw: number) => number;
  obscuresSpeaker?: (foot: Vector3) => boolean;
  footing?: (id: string) => TravelFooting | undefined;
  standingOffset?: (
    cell: TravelCell,
    approach?: SectorCoordinate,
  ) => Footing | undefined;
  flight?: (delta: number, point: Footing, ground: number) => TravelFlight;
  blocked?: (from: SectorFooting, to: Footing) => boolean;
  invalidate: () => void;
  point: (
    sector: number,
    x: number,
    y: number,
  ) => { x: number; y: number; z: number; openWater: boolean } | null;
  /** Deck support is evaluated after crowd offsets, so nearby water stays at its own height. */
  surface?: (x: number, z: number, height: number) => number;
  /** Free-moving party members may be on a different tile from the viewer. */
  trailHeight?: (sector: number, x: number, z: number) => number | undefined;
  solid?: (from: Footing, to: Footing) => boolean;
  guidePath?: (
    cell: TravelCell,
    destination: SectorCoordinate,
  ) => Footing[] | undefined;
  /** Camera-space sphere membership includes preload/retention padding in physical metres. */
  near: (point: { x: number; y: number; z: number }, radius: number) => boolean;
  map: (duty: boolean) => NormalizedSectorMap | undefined;
}) => {
  options.signal.throwIfAborted();
  const container = new Group();
  // Placements use world coordinates. A fixed parent avoids forcing every
  // held pose to recompute its joint transforms on camera-only frames.
  container.matrixAutoUpdate = false;
  const records = new Map<string, Actor>();
  const waterClock = { value: 0 };
  // The translucent water sheet sorts by sector centre. Draw contacts after it at every yaw.
  const contacts = createGroundContacts(container, 1, waterClock);
  const strikePoint = new Vector3();
  // Bound crowd noise without stealing contacts from the player or story actors.
  let crowdBudget = 4;
  let lastRefill = 0;
  let lastStrike = -1;
  let quarryOffset: Footing | undefined;
  let facedQuarry: SectorCoordinate | undefined;
  let working: NonNullable<TravelActorsSnapshot["resources"]>[number] | undefined;
  let tracks: ReturnType<typeof createTravelTracks> | undefined;
  // Rounded shoulders let taps beside a close character reach figures behind it.
  const characterGeometry = new CapsuleGeometry(0.325, 1.25, 2, 8);
  // Three can reject rays outside the box before testing the capsule triangles.
  characterGeometry.computeBoundingBox();
  const markerProxyGeometry = new BoxGeometry(0.65, 1.9, 0.65);
  const material = new MeshBasicMaterial({ visible: false });
  let battles: ReturnType<typeof createBattleMarkers> | undefined;
  let markerGeometry: OctahedronGeometry | undefined;
  let markerMaterial: MeshLambertMaterial | undefined;
  let snapshot: (TravelActorsSnapshot & { thirdPerson?: boolean }) | undefined;
  let disposed = false;
  const patrolHeldAt = (key: string) =>
    snapshot?.speaker?.key === key ? snapshot.speaker.holdAt : undefined;
  const cancelLoad = (record: Actor) => {
    record.retry?.cancel();
    record.retry = undefined;
    record.pending?.controller.abort();
    record.pending = undefined;
  };
  const clearVisual = (record: Actor) => {
    record.occlusion?.dispose();
    record.occlusion = undefined;
    if (record.model) {
      record.model.dispose();
      record.pose = createTravelPose();
      record.poseFrame = undefined;
      record.turn = createTravelTurn();
      record.pivot = undefined;
      record.steering = undefined;
    }
    record.marker?.removeFromParent();
    record.marker = undefined;
    record.fallback?.dispose();
    record.model = undefined;
    record.toes = undefined;
    record.fallback = undefined;
    record.modelSignature = undefined;
  };
  const unload = (record: Actor) => {
    cancelLoad(record);
    clearVisual(record);
  };
  const release = (record: Actor) => {
    unload(record);
    record.smoke?.dispose();
    record.cart?.dispose();
    record.root.removeFromParent();
  };
  const mountLandmark = (root: Group, kind: StoryLandmark["kind"]) => {
    const prop = landmarkPlacement[kind];
    root.scale.setScalar(prop?.scale ?? 1);
    root.rotation.y = prop?.yaw ?? 0;
    if (!usesLandmarkModel(kind)) {
      // The landmark root owns the transform and camera target for the whole prop.
      return createStreetCargo(root, [
        { kind, x: 0, y: 0, z: 0, yaw: 0, cloth: kind === "cart" ? "sand" : "leaf" },
      ]).dispose;
    }
    const lease = acquireModelMedia(scenery.models[landmarkModels[kind]].media);
    let releaseLighting: (() => void) | undefined;
    void lease.resource
      .then(({ scene }) => {
        if (!root.parent) return;
        const instance = scene.clone();
        releaseLighting = configureWorldCloudMaterials(instance, configurePropSurface);
        root.add(instance);
        options.invalidate();
      })
      .catch((error) => {
        if (root.parent)
          reportRendererFailure(error, { surface: "travel", phase: "init" });
      });
    return () => {
      releaseLighting?.();
      lease.release();
    };
  };
  // Props outlive changes of speaker and actor LOD. Release only when their anchor leaves the scene.
  const landmarks = new Map<
    string,
    {
      kind: StoryLandmark["kind"];
      root: Group;
      release: () => void;
      closeUp: boolean;
      detailScale?: number;
      detailFocus?: number;
    }
  >();
  const landmarkPosition = (key: string) => landmarks.get(key)?.root.position;
  const syncLandmarks = (sector: number, sites: readonly StoryLandmark[]) => {
    for (const [key, prop] of landmarks) {
      if (sites.some((site) => site.key === key && site.kind === prop.kind)) continue;
      prop.root.removeFromParent();
      prop.release();
      landmarks.delete(key);
    }
    for (const site of sites) {
      const point = options.point(sector, site.x, site.y);
      if (!point) continue;
      const prop = landmarkPlacement[site.kind];
      let root = landmarks.get(site.key)?.root;
      if (!root) {
        root = new Group();
        landmarks.set(site.key, {
          kind: site.kind,
          closeUp: site.facing !== undefined,
          detailScale: prop?.detailScale,
          detailFocus: prop?.detailFocus,
          root,
          release: mountLandmark(root, site.kind),
        });
        container.add(root);
      }
      const post =
        site.facing !== undefined
          ? clearPost(point, characterModelYaw(site.facing), options.solid)
          : undefined;
      if (post) root.rotation.y = post.yaw;
      // Large props share space with a resident only at staffed posts. Keep
      // unattended wells on their own tile, clear of lamps on adjacent roads.
      const offset = site.besideMarker
        ? COLLECTION_OFFSET
        : site.besideResident && site.facing !== undefined
          ? (prop?.beside ?? 0.9)
          : 0;
      const centre = site.kind === "well" && !site.besideResident;
      const x =
        (post ?? point).x +
        (centre ? 0 : (prop?.x ?? 0)) +
        offset * Math.cos(root.rotation.y);
      const z =
        (post ?? point).z +
        (centre ? 0 : (prop?.z ?? 0)) -
        offset * Math.sin(root.rotation.y);
      const height = options.surface?.(x, z, point.y) ?? point.y;
      // Only the open water sheet can take a hull below its surface. Ice and decks are solid.
      const draft = point.openWater && height === point.y ? (prop?.draft ?? 0) : 0;
      root.position.set(x, height - draft, z);
    }
  };
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    for (const record of records.values()) release(record);
    records.clear();
    for (const prop of landmarks.values()) {
      prop.root.removeFromParent();
      prop.release();
    }
    landmarks.clear();
    contacts.dispose();
    tracks?.dispose();
    battles?.dispose();
    markerGeometry?.dispose();
    markerMaterial?.dispose();
    characterGeometry.dispose();
    markerProxyGeometry.dispose();
    material.dispose();
    container.removeFromParent();
    options.signal.removeEventListener("abort", dispose);
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  const load = async (record: Actor, height: number) => {
    const controller = new AbortController();
    const pending: NonNullable<Actor["pending"]> = { controller };
    record.pending = pending;
    const { signal } = controller;
    const user = record.placement.user;
    const portrait = user ? travelAvatar(user) : IMG_AVATAR_DEFAULT;
    const showImage = async (url: string) => {
      const fallback = await loadWorldBillboard(url, 1.8, signal);
      if (signal.aborted) {
        fallback.dispose();
        return;
      }
      clearVisual(record);
      record.fallback = fallback;
      record.root.add(fallback.sprite);
      options.invalidate();
    };
    const invalidate = () => {
      // A decoded mesh or clip must bind on the very next presentation.
      record.poseFrame = undefined;
      options.invalidate();
    };
    let triedPortrait = false;
    try {
      const appearance = user && resolveWorldActorAppearance(user);
      if (appearance) {
        pending.detail = record.detail;
        const model = await loadTravelModel({
          appearance,
          height,
          signal,
          detail: pending.detail,
          sources: options.sources,
          masked: user?.isMasked,
          inGuard: !!record.placement.duelSide,
          invalidate,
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
        model.render(record.placement.duelSide ? "combat" : "idle", 0);
        clearVisual(record);
        record.model = model;
        record.modelSignature = record.signature;
        record.root.add(model.root);
        if (!record.placement.duelSide && !model.readyFor("walk"))
          void model.prepare("walk");
        if (record.placement.user?.npcWalk?.smokeCast) void model.prepare("throw");
        options.invalidate();
        return;
      }
      if (record.placement.duelSide) return;
      const image = record.placement.objective?.image ?? portrait;
      triedPortrait = image === portrait;
      await showImage(image);
    } catch (error) {
      if (signal.aborted) return;
      pending.detail = undefined;
      reportRendererFailure(error, { surface: "travel", phase: "init" });
      // The pin remains usable if a guard model cannot load.
      if (record.placement.duelSide) {
        record.retry = scheduleActorRetry(options.invalidate);
        return;
      }
      // Keep the substitute while a model or objective marker is retried.
      if (!triedPortrait && !record.fallback && !record.model) {
        try {
          await showImage(portrait);
        } catch (error) {
          if (!signal.aborted)
            reportRendererFailure(error, { surface: "travel", phase: "init" });
        }
      }
      if (signal.aborted) return;
      record.retry = scheduleActorRetry(options.invalidate);
      // A selectable actor still needs a visible location when both CDN requests fail.
      if (!record.model && !record.fallback && !record.marker) {
        markerGeometry ??= new OctahedronGeometry(0.32);
        markerMaterial ??= new MeshLambertMaterial({
          color: 0xffc75c,
          emissive: 0x924400,
          flatShading: true,
        });
        record.marker = new Mesh(markerGeometry, markerMaterial);
        record.marker.scale.y = 1.8;
        record.marker.position.y = 0.95;
        record.root.add(record.marker);
        options.invalidate();
      }
    } finally {
      if (record.pending === pending) record.pending = undefined;
    }
  };
  return {
    container,
    dispose,
    records,
    get quarryOffset() {
      return quarryOffset;
    },
    landmark: (key: string) => landmarks.get(key),
    /** A resting reduced-motion scene only needs a new frame at a patrol step. */
    patrolChanged: (clock: number) => {
      for (const { placement, roam } of records.values()) {
        const wander = placement.user?.npcWander;
        if (!wander || !roam?.leg) continue;
        const pursuit =
          wander.pursuit && villageDutyPursuitPosition(wander.pursuit, clock);
        const heldAt = patrolHeldAt(placement.key);
        const { cycle, into } = wanderClock(roam.config, heldAt ?? clock);
        if (!pursuit && cycle !== roam.cycle) return true;
        const progress = pursuit?.progress ?? wanderProgress(roam.leg, into);
        const path = pursuit ?? roam.leg;
        if (roam.snapped !== (progress < 0.5 ? path.from : path.to)) return true;
      }
      return false;
    },
    /** Reconcile filtered identities and retain stable scatter offsets while geometry is loading. */
    sync: (next: TravelActorsSnapshot & { thirdPerson?: boolean }) => {
      if (disposed) return;
      const site = next.resources?.find((site) => site.timer);
      if (working?.timer?.id !== site?.timer?.id) lastStrike = -1;
      working = site;
      // Only the last footprint needs space for the creature's silhouette. Keep
      // the adjustment on its own tile and reuse it through presence refreshes.
      if (next.quarry !== snapshot?.quarry || next.grid !== snapshot?.grid) {
        const target = next.quarry?.target;
        quarryOffset = target
          ? options.standingOffset?.(
              {
                sector: next.sector,
                col: target.x,
                row: target.y,
              },
              next.quarry?.approach,
            )
          : undefined;
      }
      snapshot = next;
      const { actors: placements, landmarks: sites } = travelActorPlacements(
        next,
        new Map([...records].map(([key, record]) => [key, record.placement])),
      );
      // Collection props share the rendering lifecycle of posts, but never block a route.
      if (landmarks.size || sites.length) syncLandmarks(next.sector, sites);
      const wanted = new Set(placements.map((placement) => placement.key));
      for (const [key, record] of records)
        if (!wanted.has(key)) {
          release(record);
          records.delete(key);
        }
      for (const placement of placements) {
        const placementScale = Math.max(
          0.25,
          Math.min(4, placement.user?.npcScale ?? 1),
        );
        const appearance =
          placement.user && resolveWorldActorAppearance(placement.user);
        const profile = appearance?.layers.find(
          (layer) => layer.slot === "body",
        )?.profile;
        const animal =
          placement.user?.npcInteractionType === "AMBIENT"
            ? wildlifeWalk(profile ?? "", placementScale)
            : undefined;
        const scale = animal?.scale ?? placementScale;
        const upright = !!appearance && hasFittedBody(appearance);
        const signature = canonicalJson([
          appearance,
          placement.user?.userId,
          !!placement.user?.isMasked,
          // A profile and its presence packet can supply different portrait URLs
          // for the same rig. Only a billboard uses the portrait as its visual.
          !appearance && placement.user ? travelAvatar(placement.user) : undefined,
          placement.objective?.hasProp ? null : placement.objective?.image,
          placement.battleId,
        ]);
        let record = records.get(placement.key);
        const facing = placement.user?.npcWalk?.facing;
        const at =
          facing !== undefined &&
          placement.user?.npcPlacementId?.startsWith(storyPlacementId("post:"))
            ? options.point(next.sector, placement.tile.col, placement.tile.row)
            : undefined;
        const post =
          at && facing !== undefined
            ? clearPost(at, characterModelYaw(facing), options.solid)
            : undefined;
        // Keep the walk clock and visible rig only for the same unmasked traveller.
        // NPC placement keys can be reassigned to another character.
        if (
          record &&
          (record.signature === signature ||
            (record.model &&
              appearance &&
              placement.user &&
              !placement.user.isMasked &&
              record.placement.user?.userId === placement.user.userId &&
              canonicalJson(appearance) !== anbuUniform))
        ) {
          if (record.signature !== signature) {
            cancelLoad(record);
            record.signature = signature;
          }
          if (
            placement.user?.npcWalk?.smokeCast &&
            !record.placement.user?.npcWalk?.smokeCast
          )
            void record.model?.prepare("throw");
          record.placement = placement;
          record.post = post;
          record.upright = upright;
          record.animal = animal;
          record.steps = footfallsFor(profile);
          record.root.scale.setScalar(scale);
          continue;
        }
        if (record) release(record);
        const root = new Group();
        const proxy = new Mesh(
          placement.user ? characterGeometry : markerProxyGeometry,
          material,
        );
        proxy.position.y = 0.95;
        // A map pin is square. Keep its hit area on the pin as the camera moves.
        if (isMapPin(placement)) {
          const { height, width } = markerProxyGeometry.parameters;
          proxy.scale.set(height / width, 1, height / width);
        }
        // The prop replaces the billboard. Tapping the prop or the tile still opens the quest.
        if (placement.objective?.hasProp) {
          proxy.position.x = COLLECTION_OFFSET / 2;
          proxy.scale.x = 1 + COLLECTION_OFFSET / markerProxyGeometry.parameters.width;
        }
        proxy.userData.actorKey = placement.key;
        root.add(proxy);
        const idlePhase = alea(placement.key)();
        record = {
          root,
          post,
          proxy,
          placement,
          signature,
          upright,
          animal,
          moving: false,
          gait: 0,
          steps: footfallsFor(profile),
          speed: 0,
          sweep: 0,
          stride: travelStride(0),
          idlePhase,
          pose: createTravelPose(),
          turn: createTravelTurn(),
          lastNear: 0,
          // A crowd arriving in the same snapshot should not all face south.
          yaw:
            animal || (placement.user && placement.user.userId !== next.viewer?.userId)
              ? idlePhase * 2 * Math.PI
              : 0,
          turnAt: nextIdleTurn(performance.now()),
        };
        configureActorTransforms(record);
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
      pickup?: TravelSnapshot["pickup"],
    ) => {
      if (!snapshot) return false;
      let fullRate = false;
      let dutyMap: NormalizedSectorMap | undefined,
        fieldMap: NormalizedSectorMap | undefined,
        group: Actor["roam"];
      const ceiling = options.modelCeiling?.();
      // The short framing wait gives the speaker priority in the shared model queue.
      // It ends on readiness or timeout, including when a download never settles.
      const speaker = snapshot.speaker;
      const lead = speaker?.company?.length ? records.get(speaker.key) : undefined;
      const framing =
        speaker?.onFramed && !speaker.showDetail && records.has(speaker.key);
      let showTracks = false;
      const showFeet = ceiling === "full" && options.footContacts?.();
      // Share the scene cadence, including its lower idle rate.
      waterClock.value = reducedMotion ? 0 : (now % 1800) / 1800;
      contacts.begin(records.size * (showFeet ? 3 : 1));
      const viewer =
        snapshot.thirdPerson && snapshot.viewer
          ? options.footing?.(snapshot.viewer.userId)
          : undefined;

      const listener = records.get(`user:${snapshot.viewer?.userId}`)?.root.position;
      crowdBudget = Math.min(4, crowdBudget + Math.max(0, now - lastRefill) * 0.012);
      lastRefill = now;
      const pickupTile =
        pickup && clock >= pickup.start && clock < pickup.deadline
          ? records.get(pickup.key)?.placement.tile
          : undefined;
      const collecting =
        pickupTile &&
        viewer &&
        !speaker &&
        viewer.sector === snapshot.sector &&
        pickupTile.col === viewer.col &&
        pickupTile.row === viewer.row
          ? pickup
          : undefined;
      const workId =
        collecting?.key ??
        (viewer &&
        working &&
        !speaker &&
        working.sector === viewer.sector &&
        working.x === viewer.col &&
        working.y === viewer.row
          ? working.timer?.id
          : undefined);
      const quarry = snapshot.quarry;
      const subject =
        quarry &&
        viewer &&
        viewer.sector === snapshot.sector &&
        !speaker &&
        quarry.approach.x === viewer.col &&
        quarry.approach.y === viewer.row
          ? quarry.target
          : undefined;
      if (!subject || workId) facedQuarry = undefined;
      for (const record of records.values()) {
        const placement = record.placement;
        const user = placement.user;
        const { duelSide } = placement;
        const step = user && !duelSide ? motionSteps?.get(user.userId) : undefined;
        const own = !!user && user.userId === snapshot.viewer?.userId;
        // The controlled avatar needs a stride even when decorative motion is paused.
        const animateTravel = !reducedMotion || (own && !!snapshot.thirdPerson);
        // A tile change and a presence refresh can land on adjacent frames.
        // Read both the centre and the offset from the same local sample.
        const local = own && !step ? viewer : undefined;
        const cell = local ?? placement.tile;
        const sector = local?.sector ?? snapshot.sector;
        const base = options.point(sector, cell.col, cell.row);
        if (!base) continue;
        const sample =
          local ??
          (user && !duelSide && !user.isNpc
            ? options.footing?.(user.userId)
            : undefined);
        const precise =
          sample &&
          sample.sector === (step?.to.sector ?? sector) &&
          sample.col === (step?.to.x ?? cell.col) &&
          sample.row === (step?.to.y ?? cell.row);
        // A batched sprint may still be traversing the intermediate tiles.
        const shared =
          !own && (precise || (step && step.to.sector === sample?.sector))
            ? sample?.jump
            : undefined;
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
          !duelSide &&
          !user.npcWander &&
          !user.npcWalk &&
          (workId || (subject && !user.isNpc)
            ? record.clearedView !== (workId ?? subject)
            : Math.hypot(viewer.x - offset.x, viewer.z - offset.z) < 0.72)
        ) {
          // Keep the worker's reach or the hunter's line of sight clear. Try once
          // per approach, even if every suitable place on a crowded tile is taken.
          record.clearedView = workId ?? subject;
          const target = collecting
            ? landmarkPosition(collecting.key)
            : subject && !workId && !user.isNpc
              ? options.point(sector, subject.x, subject.y)
              : undefined;
          // A trunk can shift the quarry off centre. Give the camera the same
          // sightline the hunter faces, even with another player on this tile.
          const landing = collecting ? undefined : quarryOffset;
          const direction = target
            ? {
                x: target.x + (landing?.x ?? 0) - base.x,
                z: target.z + (landing?.z ?? 0) - base.z,
              }
            : workId
              ? resourceOffset
              : undefined;
          const next = spaceBesideViewer(
            viewer,
            offset,
            record,
            records,
            options.blocked,
            direction,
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
        // The landmark has its own heading and offset. Reach towards its
        // actual position only while the player stands on the marked tile.
        const available = own && !step && !snapshot.speaker;
        const prop =
          available &&
          pickup &&
          sector === snapshot.sector &&
          pickupTile?.col === cell.col &&
          pickupTile.row === cell.row
            ? landmarkPosition(pickup.key)
            : undefined;
        const field =
          available &&
          working?.sector === sector &&
          working.x === cell.col &&
          working.y === cell.row
            ? working.timer
            : undefined;
        const work = prop ? pickup : field;
        const mining =
          work &&
          !prop &&
          (working?.appearance.kind === "ore" ||
            working?.appearance.kind === "crystal");
        const elapsed = work ? clock - work.start : 0;
        const stroke = work ? elapsed / strokePeriod(!!mining) : 0;
        const weight =
          work && !reducedMotion
            ? MathUtils.smoothstep(elapsed, 0, 410) *
              MathUtils.smoothstep(work.deadline - clock, 0, 320)
            : 0;
        if (work) {
          // A manual arrival may stop at the edge of the hex. Bring both feet into reach.
          const center = reducedMotion ? 1 : MathUtils.smoothstep(elapsed, 0, 280);
          x = MathUtils.lerp(x, base.x, center);
          z = MathUtils.lerp(z, base.z, center);
        }
        const localStride = own && !!precise && !!record.placed && animateTravel;
        let walking = false;
        let air: AirPose | undefined;
        record.lift = 0;
        // An ordinary walking arrival is a sparse position sample. Keep its
        // approach continuous across the end of the short routed step.
        const onFoot = !own && precise && sample.walking && !shared && !step?.vault;
        if (step && !onFoot) {
          const from = options.point(step.from.sector, step.from.x, step.from.y);
          const to = options.point(step.to.sector, step.to.x, step.to.y);
          if (from && to) {
            if (!precise && snapshot.thirdPerson)
              offset =
                options.standingOffset?.({
                  sector: step.to.sector,
                  col: step.to.x,
                  row: step.to.y,
                }) ?? offset;
            const phase = !animateTravel
              ? 1
              : Math.max(
                  0,
                  Math.min(
                    1,
                    (now - step.startedAt) /
                      (step.vault?.duration ?? SECTOR_WALK_STEP_MS),
                  ),
                );
            const progress = step.vault ? vaultProgress(phase) : phase;
            if (record.edge?.startedAt !== step.startedAt) {
              const continueOffset =
                record.placed && (precise || record.precise || !!snapshot.thirdPerson);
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
            if (step.vault && !shared && phase < 1) {
              // A click from a rooftop starts at the player's actual height.
              const launch = step.vault.launch ?? from.y;
              const lift = Math.max(
                1 + (launch - to.y) / 4,
                step.vault.top + 1.65 - (launch + to.y) / 2,
              );
              const flight =
                launch + (to.y - launch) * phase + 4 * phase * (1 - phase) * lift;
              record.lift = Math.max(0, flight - y);
              y += record.lift;
              air = { phase, second: false };
            }
            z = record.edge.z + dz * progress;
            // The final sample can land before the route publishes its next edge.
            // Keep the stride through that frame if the viewer still travelled.
            walking =
              phase < 1 ||
              (localStride &&
                Math.hypot(x - record.root.position.x, z - record.root.position.z) >
                  0.0001);
            if (walking && Math.hypot(dx, dz) > 0.001) record.yaw = Math.atan2(dx, dz);
          }
        } else if ((precise || record.steppingAside) && record.placed) {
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
            walking = animateTravel;
            const pivot = local ? options.turnTarget?.() : undefined;
            record.yaw = pivot ?? Math.atan2(dx, dz);
          }
        }
        const walkingOnFoot = local && record.placed && record.precise;
        const wasPlaced = record.placed;
        record.placed = true;
        record.precise = !!precise;
        const animal = record.animal;
        const wander = user?.npcWander;
        if (wander) {
          if (user.isVillageDuty) dutyMap ??= options.map(true);
          else fieldMap ??= options.map(false);
          const map = user.isVillageDuty ? dutyMap : fieldMap;
          if (map) {
            // Group members share reachable tiles, but each walks its own leg.
            // A live pursuit can change independently of the underlying route.
            const config = matchingRoute(record.roam, map, wander, animal?.stepMs) ??
              matchingRoute(group, map, wander, animal?.stepMs) ?? {
                seed: wander.seed,
                stepMs: animal?.stepMs,
                radius: wander.radius,
                anchor: { ...wander.anchor },
                wildOnly: wander.wildOnly,
                villageOnly: wander.villageOnly,
                spots: wanderSpots(
                  map,
                  wander.anchor,
                  wander.radius,
                  wander.wildOnly,
                  wander.villageOnly,
                ),
              };
            if (!record.roam || record.roam.config !== config)
              record.roam = { map, config, cycle: NaN };
            const roam = record.roam;
            group = roam;
            const heldAt = patrolHeldAt(placement.key);
            const { cycle, into } = wanderClock(roam.config, heldAt ?? clock);
            if (roam.cycle !== cycle) {
              roam.cycle = cycle;
              roam.leg = wanderLeg(roam.config, user.npcMember ?? 0, cycle);
              roam.offsets = user.npcMember
                ? herdOffsets(snapshot.grid, roam.leg)
                : undefined;
            }
            const leg = roam.leg;
            const pursuit =
              wander.pursuit && villageDutyPursuitPosition(wander.pursuit, clock);
            const path = pursuit ?? leg;
            const offsets = pursuit ? undefined : roam.offsets;
            const from =
              path &&
              offsetPoint(
                options.point(snapshot.sector, path.from.x, path.from.y),
                offsets?.from,
              );
            const to =
              path &&
              offsetPoint(
                options.point(snapshot.sector, path.to.x, path.to.y),
                offsets?.to,
              );
            const via =
              !pursuit && leg?.via
                ? offsetPoint(
                    options.point(snapshot.sector, leg.via.x, leg.via.y),
                    offsets?.via,
                  )
                : null;
            if (from && to && path) {
              const a = via ? Math.hypot(via.x - from.x, via.z - from.z) : 1;
              const b = via ? Math.hypot(to.x - via.x, to.z - via.z) : 0;
              const split = a / (a + b || 1);
              let second: boolean, t: number, facing: boolean;
              if (animal && leg && !pursuit && !reducedMotion) {
                ({ second, progress: t, facing } = wildlifeSegment(leg, into, split));
                walking = t > 0 && t < 1;
              } else {
                const walked =
                  pursuit?.progress ?? (leg ? wanderProgress(leg, into) : 0);
                const progress = reducedMotion ? Math.round(walked) : walked;
                if (reducedMotion) roam.snapped = progress === 0 ? path.from : path.to;
                second = progress > split;
                t = second ? (progress - split) / (1 - split) : progress / (split || 1);
                facing = walked > 0 && walked < 1;
                walking = facing && !reducedMotion;
              }
              const start = second && via ? via : from;
              const end = !second && via ? via : to;
              x = start.x + (end.x - start.x) * t;
              y = start.y + (end.y - start.y) * t;
              z = start.z + (end.z - start.z) * t;
              if (heldAt !== undefined || (start.x === end.x && start.z === end.z))
                walking = false;
              else if (facing)
                record.yaw = Math.atan2(end.x - start.x, end.z - start.z);
            }
          }
        }
        // Scripted story walks use the same server-corrected clock as speech and progression.
        const script = user?.npcWalk;
        const cast = reducedMotion ? undefined : script?.smokeCast;
        if (script?.lead && listener) {
          const { destination, cart } = script.lead;
          const tile = records.get(`user:${snapshot.viewer?.userId}`)?.placement.tile;
          const origin = viewer ?? (tile && { sector, col: tile.col, row: tile.row });
          if (
            origin &&
            (!record.guide ||
              !sameTravelCell(origin, record.guide.cell) ||
              record.guide.destination.x !== destination.x ||
              record.guide.destination.y !== destination.y)
          ) {
            record.guide = {
              cell: origin,
              destination,
              path: options.guidePath?.(origin, destination) ?? [],
            };
          }
          const previous = record.root.position;
          // Wait one stride ahead at a bend. When no route is open the guide
          // stays put until the player reaches a tile with a clear approach.
          const target =
            guideFooting(listener, record.guide?.path, cart, options.solid) ??
            (wasPlaced ? previous : companionFooting([], listener, 0));
          const dx = target.x - previous.x,
            dz = target.z - previous.z;
          const gap = Math.hypot(dx, dz);
          const snap = !wasPlaced || gap > 10 || reducedMotion;
          const speed = 3.6 + Math.max(0, gap - 0.4) * 12;
          const amount = snap || !gap ? 1 : Math.min(1, (delta * speed) / gap);
          x = previous.x + dx * amount;
          z = previous.z + dz * amount;
          y = options.trailHeight?.(sector, x, z) ?? listener.y;
          walking = !snap && gap > 0.035;
          if (walking) record.yaw = Math.atan2(dx, dz);
          else if (snap) record.yaw = Math.atan2(x - listener.x, z - listener.z);
          if (cart) {
            record.cart ??= createMovingCart(record.root);
            const cx = x - Math.sin(record.yaw) * 1.12;
            const cz = z - Math.cos(record.yaw) * 1.12;
            const ground = options.trailHeight?.(sector, cx, cz) ?? y;
            const rise =
              (options.surface?.(cx, cz, ground) ?? ground) -
              (options.surface?.(x, z, y) ?? y);
            record.cart.move(record.yaw, snap ? 0 : gap * amount, rise);
          }
        } else if (script?.follow !== undefined && listener) {
          record.trail ??= [];
          const target = companionFooting(record.trail, listener, script.follow);
          // Walk off the centre line so the follower never fills the chase camera.
          const behindX = target.x - listener.x,
            behindZ = target.z - listener.z;
          const gapBehind = Math.hypot(behindX, behindZ);
          if (gapBehind > 0.5 && record.trail.length > 1) {
            const side = (script.follow % 2 === 0 ? -1.2 : 1.2) / gapBehind;
            const beside = {
              x: target.x + behindZ * side,
              z: target.z - behindX * side,
            };
            if (!options.solid?.(target, beside)) {
              target.x = beside.x;
              target.z = beside.z;
            }
          }
          const previous = record.root.position;
          const dx = target.x - previous.x,
            dz = target.z - previous.z;
          const gap = Math.hypot(dx, dz);
          const snap = !wasPlaced || gap > 10 || reducedMotion;
          const amount = snap ? 1 : 1 - Math.exp(-delta * 15);
          x = previous.x + dx * amount;
          z = previous.z + dz * amount;
          y = options.trailHeight?.(sector, x, z) ?? listener.y;
          walking = !snap && gap > 0.035;
          if (walking) record.yaw = Math.atan2(dx, dz);
          else if (snap) record.yaw = Math.atan2(listener.x - x, listener.z - z);
        } else if (record.post) {
          x = record.post.x;
          z = record.post.z;
          record.yaw = record.post.yaw;
        } else if (script) {
          record.trail = undefined;
          const pose = npcWalkPose(script, clock);
          const from = pose && options.point(snapshot.sector, pose.from.x, pose.from.y);
          const to = pose && options.point(snapshot.sector, pose.to.x, pose.to.y);
          if (pose && from && to) {
            const progress = reducedMotion ? Math.round(pose.progress) : pose.progress;
            const huntTarget =
              quarry?.placementId && quarry.placementId === user?.npcPlacementId
                ? quarry.target
                : undefined;
            const shift =
              huntTarget && pose.to.x === huntTarget.x && pose.to.y === huntTarget.y
                ? quarryOffset
                : undefined;
            const dx = to.x - from.x + (shift?.x ?? 0);
            const dz = to.z - from.z + (shift?.z ?? 0);
            const stride = pose.from === pose.to ? 1 : progress;
            x = from.x + dx * stride;
            y = from.y + (to.y - from.y) * progress;
            z = from.z + dz * stride;
            walking = pose.isMoving && !reducedMotion;
            record.yaw = pose.isMoving
              ? Math.atan2(dx, dz)
              : characterModelYaw(script.facing ?? 2);
            if (cast && !pose.isMoving && clock >= script.startAt) {
              const aim = options.point(snapshot.sector, cast.target.x, cast.target.y);
              if (aim) record.yaw = Math.atan2(aim.x - x, aim.z - z);
            }
          }
        }
        // Guests share the speaker's footing, clear of the player's approach tile.
        if (!script?.lead) record.guide = undefined;
        if (record.cart && !script?.lead?.cart) {
          record.cart.dispose();
          record.cart = undefined;
        }
        // The same spacing drives the group camera in both authored and guided scenes.
        const guest = lead ? (speaker?.company?.indexOf(placement.key) ?? -1) : -1;
        if (guest >= 0 && lead) {
          const at = lead.root.position;
          const heading = listener
            ? Math.atan2(listener.x - at.x, listener.z - at.z)
            : lead.yaw;
          const yaw = options.speakerFacing?.(at.x, at.z, heading) ?? heading;
          const side = guest === 0 ? 1 : -1;
          x = at.x + side * Math.cos(yaw);
          z = at.z - side * Math.sin(yaw);
          y = at.y;
          record.yaw = yaw - side * 0.32;
          walking = false;
        }
        // Both guards share the pin's ground anchor, independent of the spectator's camera.
        if (duelSide) {
          x += duelSide * 0.78;
          record.yaw = (-duelSide * Math.PI) / 2;
        }
        // A look around is local to the pose. Never advance travel, footprints
        // or a scripted facing, and let an arriving move interrupt the step.
        if (
          !user ||
          duelSide ||
          animal ||
          precise ||
          script ||
          walking ||
          reducedMotion ||
          step
        ) {
          record.idleTurn = undefined;
          if (walking) record.turnAt = now + 5000 + record.idlePhase * 6000;
        } else if (now >= record.turnAt) {
          const arc = (Math.random() < 0.5 ? -1 : 1) * (0.63 + Math.random() * 0.43);
          record.idleTurn = { arc, start: now, from: record.yaw };
          record.turnAt = nextIdleTurn(now);
        }
        // Turn both partners toward each other without moving either off their post.
        if (
          snapshot.speaker &&
          !walking &&
          (own || snapshot.speaker.key === placement.key)
        ) {
          const partner = own
            ? (records.get(snapshot.speaker.key)?.root.position ??
              landmarkPosition(snapshot.speaker.key))
            : records.get(`user:${snapshot.viewer?.userId}`)?.root.position;
          if (partner) {
            record.idleTurn = undefined;
            // A distant briefing opens from the staffed window's approach. Turning
            // towards a listener across town can put the shutter between their faces.
            const post = own ? undefined : landmarks.get(placement.key);
            const dx = partner.x - x;
            const dz = partner.z - z;
            record.yaw =
              post?.closeUp && dx * dx + dz * dz > (3 * WORLD_HEX_RADIUS) ** 2
                ? post.root.rotation.y
                : Math.atan2(dx, dz);
            if (!own && (!post || lead) && options.speakerFacing)
              record.yaw = options.speakerFacing(x, z, record.yaw);
          }
        }
        if (work && !walking && !air) {
          record.idleTurn = undefined;
          record.yaw = prop
            ? Math.atan2(prop.x - x, prop.z - z)
            : Math.atan2(resourceOffset.x, resourceOffset.z);
          if (clock < work.deadline) {
            fullRate ||= !reducedMotion;
            const strike = Math.floor(stroke - (mining ? 0.61 : 0.5));
            if (!prop && strike > lastStrike) {
              lastStrike = strike;
              options.onMovementSound?.(gatheringSound(!!mining, strike));
            }
          }
        }
        // On a stationary arrival there may be no last step to give the hunter a
        // heading. Face the actual resting spot once, leaving the next stride free.
        if (
          local &&
          subject &&
          !work &&
          !walking &&
          !air &&
          (facedQuarry?.x !== subject.x || facedQuarry.y !== subject.y)
        ) {
          const target = options.point(sector, subject.x, subject.y);
          if (target) {
            record.idleTurn = undefined;
            record.yaw = Math.atan2(
              target.x + (quarryOffset?.x ?? 0) - x,
              target.z + (quarryOffset?.z ?? 0) - z,
            );
            facedQuarry = subject;
          }
        }
        const pivot = record.idleTurn;
        if (pivot) {
          record.yaw =
            pivot.from +
            pivot.arc * MathUtils.smoothstep(now - pivot.start, 0, idleTurnMs);
          if (now - pivot.start >= idleTurnMs) record.idleTurn = undefined;
        }
        y = options.surface?.(x, z, y) ?? y;
        const ground = y;
        const flight: TravelFlight | undefined = local
          ? options.flight?.(delta, { x, z }, ground)
          : shared
            ? projectTravelJump(shared, (now - shared.receivedAt) / 1000, ground)
            : undefined;
        if (flight) {
          y = flight.y;
          air = flight.pose;
          if (air) record.lift = Math.max(0, y - ground);
        }
        // Smooth a single terrace or shoreline step without easing teleports.
        if (walkingOnFoot && !air && !reducedMotion && delta > 0) {
          const previous = record.root.position;
          const rise = Math.abs(y - previous.y);
          if (
            rise > 0.001 &&
            rise <= 0.45 &&
            Math.hypot(x - previous.x, z - previous.z) < 0.6
          ) {
            y = MathUtils.damp(previous.y, y, 24, delta);
            fullRate = true;
          }
        }
        const body = record.model?.humanBody;
        const controlled = walkingOnFoot && !!body && !reducedMotion;
        if (!walking) {
          record.stride = travelStride(0);
          record.speed = 0;
        }
        const previousGait = record.gait;
        if (walking && (record.moving || localStride || (animal && wasPlaced))) {
          const previous = record.root.position;
          const distance = Math.hypot(x - previous.x, z - previous.z);
          // Limit cadence on fast pursuits and clock corrections without delaying arrival.
          if ((body || own) && delta > 0) {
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
            if (body) record.stride = travelStride(record.speed);
          }
          record.gait += animal
            ? distance / animal.stride
            : characterWalkCycles(
                distance,
                record.root.scale.y,
                delta,
                body,
                record.stride,
                record.model?.strideLengths,
              );
        }
        // Idle turns can advance the pose below, but never count as a walking step.
        const gait = record.gait;
        // Idle and takeoff crossfade from the last visible pose. Give extended
        // arms time to return even when a collision stops movement instantly.
        const extended = record.sweep > 0.4;
        record.sweep =
          walking && !air && !reducedMotion && record.model?.groundPose
            ? sprintSweep(record.sweep, record.speed, delta)
            : 0;
        const pin = isMapPin(placement);
        record.root.position.set(x, pin ? y + PIN_HEIGHT : y, z);
        const centre = { x, y: pin ? y + PIN_HEIGHT : y + 1, z };

        // Keep the speaker loading even when the previous camera cannot see the post.
        const speaking = guest >= 0 || speaker?.key === placement.key;
        const near =
          speaking ||
          (options.near(centre, 4) &&
            !(snapshot.speaker && options.obscuresSpeaker?.(record.root.position)));
        const retained = own || near || options.near(centre, 10);
        record.root.visible = near;
        if (air && (own || near)) fullRate = true;
        if (retained) record.lastNear = now;
        if (!retained && now - record.lastNear > 5000) unload(record);
        if (!near) record.poseFrame = undefined;
        // Keep the pin and its pick volume readable independently of model resolution.
        const density =
          options.pixelsPerMetre?.(centre, record.upright, pin) ?? Infinity;
        if (pin && Number.isFinite(density) && density > 0) {
          const projected = 1.8 * density;
          record.root.scale.setScalar(MathUtils.clamp(projected, 24, 40) / projected);
        }
        if (pin && placement.battleId) {
          if (near) {
            if (!record.marker) {
              battles ??= createBattleMarkers();
              record.marker = battles.create();
              record.root.add(record.marker);
            }
            const camera = options.screenCamera?.();
            if (camera) record.marker.quaternion.copy(camera.quaternion);
            clashBlades(record.marker, now, record.idlePhase, reducedMotion);
          }
          continue;
        }
        if (pin && placement.objective) {
          // A player standing underneath can reopen the objective by tapping their tile.
          const lift = PIN_HEIGHT / record.root.scale.y;
          const { height } = markerProxyGeometry.parameters;
          record.proxy.scale.y = 1 + lift / height;
          record.proxy.position.y = (height - lift) / 2;
        }
        const height = 1.8 * record.root.scale.y * density;
        // At map scale the seal alone covers the pair. Avoid loading unseen rigs.
        if (duelSide && height < 24) {
          record.root.visible = false;
          continue;
        }
        // Request the close-up tier once instead of aborting each intermediate
        // download as the camera moves in from across the village.
        record.detail =
          framing && speaking && !record.model
            ? (ceiling ?? "full")
            : characterModelDetail(height, record.detail, ceiling);
        const stale = record.pending?.detail && record.pending.detail !== record.detail;
        if (own || near) {
          const missing =
            (!duelSide || !!user?.spriteAppearance) &&
            !placement.objective?.hasProp &&
            !record.pending &&
            record.modelSignature !== record.signature &&
            (!record.fallback || record.retry) &&
            now >= (record.retry?.at ?? 0);
          if ((stale || missing) && (!framing || speaking)) {
            cancelLoad(record);
            void load(record, height);
          }
        } else if (stale && !retained && now - record.lastNear > 250) {
          // Allow a quick camera reversal. Beyond the retention margin a
          // superseded size need not compete with visible actors for decodes.
          cancelLoad(record);
        }
        if (script?.revealAt !== undefined && clock < script.revealAt) {
          record.root.visible = false;
          continue;
        }
        // Small patrols can share the scenery cadence. Only use their projected
        // size here, since a nearby guard may also have a low-detail mesh.
        const ambient =
          !reducedMotion &&
          !own &&
          (user?.isNpc || user?.isVillageDuty) &&
          !script &&
          !step &&
          !wander?.pursuit &&
          height > 0 &&
          height <= 32;
        record.steering?.restore();
        if (controlled && near) {
          record.steering ??= createTravelSteering();
        } else if (record.model) {
          const before = record.model.root.rotation.y;
          const turning = record.turn(
            record.model.root,
            record.yaw,
            now,
            reducedMotion || !near || !!record.steering || !!pivot,
            animal ? WILDLIFE_TURN_MS : undefined,
            // A herd follows a fixed heading per stretch, so even small turns can ease.
            animal ? 0 : undefined,
          );
          if (animal && turning && !walking) {
            // Short pivot steps keep the paws moving as the body changes heading.
            const arc = record.model.root.rotation.y - before;
            record.gait += Math.abs(Math.atan2(Math.sin(arc), Math.cos(arc))) / Math.PI;
            walking = true;
          }
          record.steering = undefined;
          fullRate ||= (turning || (!!record.idleTurn && near)) && !ambient;
        }
        if (record.occlusion)
          record.occlusion.container.visible = own && near && !snapshot.speaker;
        if (near && record.model) {
          const model = record.model;
          if (!air) contacts.add(x, y, z, record.root.scale.y);
          // Hold a sharper outfit while zooming out. On approach, start the
          // final upgrade early if the actor will fill enough of the screen.
          if (record.detail !== "medium" || ceiling !== "full") {
            model.setDetail(record.detail, height);
          } else if (!options.zoomingOut?.()) {
            const density = options.approachPixelsPerMetre?.(centre) ?? 0;
            const requestedHeight = Math.max(
              height,
              1.8 * record.root.scale.y * density,
            );
            model.setDetail(characterModelDetail(requestedHeight, "medium"), height);
          }
          // Spread distant samples across frames. Keep root motion, gait, turns,
          // contacts and hit volumes on the scene clock regardless of pose rate.
          // Grounded rigs invalidate on detail swaps. Other models apply them in render.
          const frame =
            !own &&
            !reducedMotion &&
            record.detail === "distant" &&
            characterModelDetail(height, record.detail) === "distant"
              ? Math.floor(
                  (now * AMBIENT_FRAME_RATE) / (walking ? 1000 : 2000) +
                    record.idlePhase,
                )
              : reducedMotion && model.groundPose && !walking
                ? frozenIdleFrame
                : undefined;
          if (
            frame === undefined ||
            frame !== record.poseFrame ||
            walking !== record.moving
          ) {
            record.poseFrame = frame;
            record.idleWorld = undefined;
            let blendMs: number | undefined;
            if (air) blendMs = extended ? 165 : 85;
            else if (!walking && extended) blendMs = 235;
            // Show a full stride pose before a short player edge ends.
            else if (step && walking && !script && !wander)
              blendMs = SECTOR_WALK_STEP_MS / 2;
            else if (controlled) blendMs = walking ? 115 : 170;
            const throwing =
              cast &&
              clock >= cast.startAt &&
              clock <= cast.impactAt + 100 &&
              !walking &&
              model.readyFor("throw");
            const rest = duelSide ? "combat" : "idle";
            const blending = record.pose(
              model.root,
              throwing ? "throw" : air && !reducedMotion ? "air" : walking,
              now,
              reducedMotion,
              () => {
                record.pivot?.restore();
                if (throwing)
                  return model.render(
                    "throw",
                    (starRelease * (clock - cast.startAt)) /
                      (cast.releaseAt - cast.startAt),
                    false,
                  );
                return air && !reducedMotion && model.groundPose
                  ? // Follow the airborne part of a stride from push-off to the leading foot plant.
                    model.render(
                      "walk",
                      (0.035 + 0.39 * air.phase) * model.duration("walk"),
                      true,
                      { gait: "sprint" },
                    )
                  : walking
                    ? model.render(
                        "walk",
                        record.gait * model.duration("walk"),
                        true,
                        record.sweep
                          ? { ...record.stride, sweep: record.sweep }
                          : record.stride,
                      )
                    : model.render(
                        rest,
                        reducedMotion
                          ? 0
                          : now / 1000 + record.idlePhase * model.duration(rest),
                      );
              },
              blendMs,
            );
            const turn = record.idleTurn;
            if (turn && model.groundPose && height > 48 && !air) {
              record.pivot ??= bindIdlePivot(model.root);
              record.pivot?.apply(turn.arc, (now - turn.start) / idleTurnMs);
            }
            if (weight && !walking && !air) model.work?.(!!mining, stroke % 1, weight);
            model.groundPose?.(
              blending || (!!turn && !!record.pivot),
              reducedMotion ? undefined : air,
            );
            if (blending) {
              record.poseFrame = undefined;
              fullRate ||= !ambient;
            }
          }
          if (
            !reducedMotion &&
            snapshot.speaker?.key === placement.key &&
            !snapshot.speaker.silent
          ) {
            const elapsed = (now - snapshot.speaker.since) / 1000;
            if (elapsed >= 0 && elapsed < 3.6) {
              model.speak?.(elapsed);
              fullRate = true;
            }
          }
          if (record.steering?.apply(model.root, record.yaw, record.speed, delta))
            fullRate = true;
          // Only the viewer records hidden fragments in the stencil.
          if (own && !snapshot.speaker) {
            if (!record.occlusion) {
              record.occlusion = createCharacterOcclusion(record.model.root);
              container.add(record.occlusion.container);
            }
            record.occlusion.render();
          }
          if (
            own &&
            showFeet &&
            snapshot.thirdPerson &&
            !reducedMotion &&
            options.trackSurface
          ) {
            // Keep the launch point and preceding footprints alive throughout the arc.
            const impulse = flight?.impulse;
            showTracks = true;
            if (impulse || (walking && !air && record.detail === "full"))
              tracks ??= createTravelTracks(container, options.trackSurface);
            if (impulse) tracks?.jump(sector, x, z, impulse, record.root.scale.y, now);
          }
          if (!air && showFeet && model.groundPose && record.detail === "full") {
            // The tile distinguishes water from ice. The resolved height excludes decks.
            const water =
              snapshot.thirdPerson &&
              user &&
              !user.isNpc &&
              base.openWater &&
              y === -WORLD_WATER_DROP;
            if ((own && height > 176) || water) {
              record.toes ??= ["LeftToeBase", "RightToeBase"].map((name) =>
                model.root.getObjectByName(name),
              );
              for (const [side, toe] of record.toes.entries()) {
                if (!toe?.parent) continue;
                // The viewer's stencil already updated its joints. For nearby
                // players on water only the two leg chains need current matrices.
                if (!own) toe.updateWorldMatrix(true, false);
                const scale = record.root.scale.y;
                const contact = contacts.foot(toe, toe.parent, y, scale, height, water);
                if (own && showTracks)
                  tracks?.foot(
                    side,
                    walking ? contact : undefined,
                    sector,
                    y,
                    scale,
                    now,
                  );
              }
            }
          }
        }
        if (user && options.onMovementSound && listener) {
          const launch = flight?.impulse || (step?.vault && air && !record.airborne);
          const landed = !air && !!record.airborne;
          const feet =
            !air && now - (record.lastLanding ?? -Infinity) > 115
              ? plantedFeet(record.steps, previousGait, gait)
              : undefined;
          const priority =
            own ||
            user.isStoryActor ||
            (quarry?.placementId && quarry.placementId === user.npcPlacementId);
          if ((launch || landed || feet) && (priority || crowdBudget >= 1)) {
            const point = footPosition(
              strikePoint,
              near ? record.model?.root : undefined,
              feet,
              record.root.position,
            );
            const distance = own ? 0 : point.distanceTo(listener);
            if (distance < 24) {
              if (!priority) crowdBudget--;
              const sound: TravelSound = launch
                ? jumpSound(!!flight?.impulse?.midair)
                : footfallSound(
                    options.trackSurface?.(
                      sector,
                      point.x,
                      flight?.y ?? ground,
                      point.z,
                    ),
                    feet && feet.length > 1
                      ? record.steps.indexOf(feet)
                      : Math.floor(gait * 2),
                    record.speed,
                    landed,
                  );
              if (!own) {
                sound.volume *=
                  (priority ? 0.86 : 0.56) *
                  (1 - MathUtils.smoothstep(distance, 2, 24));
                if (record.steps.length > 2) {
                  sound.rate *= MathUtils.clamp(1.15 / record.root.scale.y, 0.85, 1.4);
                  sound.volume *= 0.72;
                }
              }
              if (options.screenCamera)
                sound.pan = footPan(point, listener, options.screenCamera());
              options.onMovementSound(sound);
            }
          }
          if (landed) record.lastLanding = now;
          record.airborne = !!air;
        }
        if (
          cast &&
          clock >= cast.startAt &&
          clock < cast.impactAt + smokeLifetime &&
          options.screenCamera
        ) {
          if (!record.smoke || record.smoke.cue !== cast) {
            const target = options.point(snapshot.sector, cast.target.x, cast.target.y);
            if (target) {
              record.smoke?.dispose();
              record.smoke = createSmokeCast(cast, target);
              container.add(record.smoke.container);
            }
          }
          record.smoke?.draw(clock, options.screenCamera(), record.root);
          fullRate = true;
        } else if (record.smoke) {
          record.smoke.dispose();
          record.smoke = undefined;
        }
        record.moving = walking;
        fullRate ||= walking && near && !ambient;
      }
      contacts.finish();
      tracks?.update(now, showTracks);
      return fullRate;
    },
    /** Cheap fixed-volume picks avoid testing every skinned triangle on pointer movement. */
    proxies: (sector = snapshot?.sector) =>
      // A crossing can replace the active sector before the next cast is ready.
      sector !== snapshot?.sector
        ? []
        : [...records.values()]
            .filter(
              ({ root, placement: { user, objective }, model, fallback, marker }) =>
                root.visible &&
                // Story figures handle their own taps even when their interaction defaults to AMBIENT.
                (user?.npcInteractionType !== "AMBIENT" || user.isStoryActor) &&
                !(user?.isVillageDuty && user.isMasked) &&
                (!snapshot?.viewer || user?.userId !== snapshot.viewer.userId) &&
                (model || fallback || marker || objective?.hasProp),
            )
            .map((record) => record.proxy),
    hit: (object: Object3D): TravelActorHit | null => {
      const record = records.get(object.userData.actorKey);
      if (!record) return null;
      const p = record.placement,
        user = p.user;
      return {
        key: p.key,
        type: p.questId ? "questMarker" : p.battleId ? "battleMarker" : "avatar",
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

/** Only image pins float above the crowd. Physical quest props stay on their tile. */
const isMapPin = (placement: TravelActorPlacement) =>
  (!!placement.battleId && !placement.user) ||
  (!!placement.objective && !placement.objective.hasProp);

/** Map guidance spans the ground under a floating image and its full visible height. */
export const travelActorAnchor = ({
  root,
  placement,
}: Pick<Actor, "root" | "placement">) => {
  const lift = isMapPin(placement) ? PIN_HEIGHT : 0;
  const { position } = root;
  return {
    foot: lift ? { x: position.x, y: position.y - lift, z: position.z } : position,
    height: lift + 1.9 * root.scale.y,
    tile: placement.tile,
  };
};

/** Keep picks and markers current between samples of a distant idle pose. */
const configureActorTransforms = (record: Actor) => {
  const { root, proxy } = record;
  const update = root.updateMatrixWorld;
  const world = new Matrix4();
  root.updateMatrixWorld = (force) => {
    if (!root.visible) {
      root.updateWorldMatrix(false, false);
      proxy.updateMatrixWorld(true);
      return;
    }
    const idle =
      !record.moving && record.poseFrame !== undefined ? record.model?.root : undefined;
    if (!force && idle && record.idleWorld) {
      // Include turns, scale, ground height and placement in the comparison.
      root.updateWorldMatrix(false, false);
      idle.updateWorldMatrix(false, false);
      if (record.idleWorld.equals(idle.matrixWorld)) {
        for (const child of root.children)
          if (child !== idle) child.updateMatrixWorld(true);
        return;
      }
    }
    update.call(root, force);
    if (idle) record.idleWorld = world.copy(idle.matrixWorld);
  };
};

/** Validate each end at its own tile so a follower's offset survives the route boundary. */
const herdOffsets = (grid: TravelActorsSnapshot["grid"], leg: WanderLeg) => {
  const offset = (tile: WanderLeg["from"], member: WanderLeg["fromOffset"]) => {
    if (!member.x && !member.y) return;
    const hex = grid.getHex({ col: tile.x, row: tile.y });
    if (!hex) return;
    const x = member.x * hex.width,
      y = member.y * hex.height;
    const ground = grid.pointToHex(
      { x: hex.x + x, y: hex.y + y },
      { allowOutside: false },
    );
    const at = worldGroundPoint({ x, y }, hex.width);
    if (ground && !ground.spec?.isWater && !ground.blocked && !ground.hasStructure)
      return { ...at, y: worldGroundHeight(ground) };
    // Keep the follower inside the leader's hex at the shore without stacking them.
    const inset = (WORLD_HEX_RADIUS * 0.7) / Math.hypot(at.x, at.z);
    return { x: at.x * inset, y: worldGroundHeight(hex), z: at.z * inset };
  };
  return {
    from: offset(leg.from, leg.fromOffset),
    via: leg.via ? offset(leg.via, leg.fromOffset) : undefined,
    to: offset(leg.to, leg.toOffset),
  };
};

const offsetPoint = (
  at: (Footing & { y: number }) | null,
  offset?: Footing & { y: number },
) => (at && offset ? { x: at.x + offset.x, y: offset.y, z: at.z + offset.z } : at);

/** Refreshes can replace a presence packet without changing the roaming area. */
const matchingRoute = (
  roam: Actor["roam"],
  map: NormalizedSectorMap,
  wander: NonNullable<SectorUser["npcWander"]>,
  stepMs?: number,
) => {
  if (roam?.map !== map) return;
  const { config } = roam;
  return config.stepMs === stepMs &&
    config.seed === wander.seed &&
    config.radius === wander.radius &&
    config.wildOnly === wander.wildOnly &&
    config.villageOnly === wander.villageOnly &&
    config.anchor.x === wander.anchor.x &&
    config.anchor.y === wander.anchor.y
    ? config
    : undefined;
};

/** Only occupants without a reported position can give the viewer walking room. */
const spaceBesideViewer = (
  viewer: SectorFooting,
  offset: Footing,
  actor: Actor,
  records: Map<string, Actor>,
  blocked?: (from: SectorFooting, to: Footing) => boolean,
  direction?: Footing,
) => {
  const tile = actor.placement.tile;
  const from = { ...viewer, ...offset };
  const angle = direction
    ? Math.atan2(-direction.z, -direction.x)
    : Math.atan2(offset.z - viewer.z, offset.x - viewer.x);
  const radius = direction ? 1.56 : 0.94;
  for (const turn of direction ? [0, 2, -2, 1, -1] : [0, 1, -1, 2, -2, 3, -3, 4]) {
    const yaw = angle + (turn * Math.PI) / 4;
    const target = {
      x: (direction ? 0 : viewer.x) + Math.cos(yaw) * radius,
      z: (direction ? 0 : viewer.z) + Math.sin(yaw) * radius,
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

/** A rotated building can cover an adjacent resident or prop. Keep the same
 * approach tile and face it from the nearest clear angle on the street. */
function clearPost(
  point: Footing,
  yaw: number,
  solid?: (from: Footing, to: Footing) => boolean,
) {
  const spacing = WORLD_HEX_RADIUS * Math.sqrt(3);
  const approach = {
    x: point.x + Math.sin(yaw) * spacing,
    z: point.z + Math.cos(yaw) * spacing,
  };
  if (solid?.(approach, point)) {
    for (const turn of [0, 1, -1, 2, -2]) {
      const angle = yaw + turn * (Math.PI / 6);
      const spot = {
        x: approach.x - Math.sin(angle) * 2.3,
        z: approach.z - Math.cos(angle) * 2.3,
        yaw: angle,
      };
      if (!solid(approach, spot)) return spot;
    }
  }
  return { x: point.x, z: point.z, yaw };
}

/** Follow the local path instead of pointing through a building at the destination. */
function guideFooting(
  listener: Footing,
  path: Footing[] | undefined,
  cart: boolean,
  solid?: (from: Footing, to: Footing) => boolean,
) {
  if (!path?.length) return;
  let from = listener;
  let ahead = cart ? 3.4 : 2.6;
  for (const point of path) {
    const dx = point.x - from.x,
      dz = point.z - from.z;
    const gap = Math.hypot(dx, dz);
    const fraction = gap > ahead ? ahead / gap : 1;
    const target = { x: from.x + dx * fraction, z: from.z + dz * fraction };
    if (from !== listener && solid?.(listener, target)) return from;
    if (fraction < 1) return target;
    ahead -= gap;
    from = point;
  }
  return from;
}

type Actor = {
  root: Group;
  post?: ReturnType<typeof clearPost>;
  proxy: Mesh;
  placement: TravelActorPlacement;
  upright: boolean;
  animal?: ReturnType<typeof wildlifeWalk>;
  signature: string;
  placed?: boolean;
  precise?: boolean;
  steppingAside?: boolean;
  clearedView?: string | SectorCoordinate;
  edge?: { startedAt: number; x: number; z: number };
  pending?: { controller: AbortController; detail?: CharacterModelDetail };
  modelSignature?: string;
  model?: TravelActorModel;
  toes?: (Object3D | undefined)[];
  occlusion?: ReturnType<typeof createCharacterOcclusion>;
  detail?: CharacterModelDetail;
  marker?: Mesh;
  fallback?: Awaited<ReturnType<typeof loadWorldBillboard>>;
  trail?: { x: number; z: number }[];
  guide?: { cell: TravelCell; destination: SectorCoordinate; path: Footing[] };
  cart?: ReturnType<typeof createMovingCart>;
  moving: boolean;
  gait: number;
  steps: ReturnType<typeof footfallsFor>;
  airborne?: boolean;
  lastLanding?: number;
  speed: number;
  sweep: number;
  lift?: number;
  stride: TravelStride;
  steering?: ReturnType<typeof createTravelSteering>;
  idlePhase: number;
  smoke?: ReturnType<typeof createSmokeCast>;
  pose: ReturnType<typeof createTravelPose>;
  poseFrame?: number;
  idleWorld?: Matrix4;
  turn: ReturnType<typeof createTravelTurn>;
  lastNear: number;
  retry?: ReturnType<typeof scheduleActorRetry>;
  yaw: number;
  turnAt: number;
  idleTurn?: { start: number; arc: number; from: number };
  pivot?: ReturnType<typeof bindIdlePivot>;
  roam?: {
    map: NormalizedSectorMap;
    config: WanderConfig & { wildOnly: boolean };
    cycle: number;
    leg?: WanderLeg;
    offsets?: ReturnType<typeof herdOffsets>;
    snapped?: WanderLeg["from"];
  };
};

/** Use the equipped travel rig when available, retaining published motion for other looks. */
export const loadTravelModel = async (
  options: Omit<
    Parameters<typeof createCharacterModelMotion>[0],
    "animation" | "travel"
  > & { masked?: boolean; inGuard?: boolean },
): Promise<TravelActorModel> => {
  const { appearance, signal, sources, height, detail, invalidate, onError } = options;
  // On a shadow elemental the flames form the silhouette. Use the same full
  // model as combat, since the fitted travel rig mounts the aura at the feet.
  const elemental =
    appearance.layers.some((l) => l.profile === "shadow-body") &&
    appearance.layers.some((l) => l.profile === "flame-aura");
  if (hasFittedBody(appearance) && !options.masked && !elemental) {
    try {
      const [{ createTravelRig }, { readFittedAppearance }] = await Promise.all([
        import("@/libs/rendering/world3d/travelRig"),
        import("@/libs/rendering/world3d/fittedAppearance"),
      ]);
      const look = await readFittedAppearance(appearance, signal, sources);
      if (look)
        return await createTravelRig(look, signal, {
          inGuard: options.inGuard,
          detail: detail ?? "full",
          height: height ?? 0,
          invalidate,
          onError,
        });
    } catch (error) {
      signal.throwIfAborted();
      onError(error);
    }
  }
  return createCharacterModelMotion({
    ...options,
    animation: options.inGuard ? "combat" : "idle",
    travel: true,
  });
};

export type TravelActorModel = Pick<
  Awaited<ReturnType<typeof createCharacterModelMotion>>,
  | "root"
  | "humanBody"
  | "render"
  | "duration"
  | "readyFor"
  | "prepare"
  | "setDetail"
  | "dispose"
> & {
  speak?: (seconds: number) => void;
  strideLengths?: StrideLengths;
  work?: (mine: boolean, phase: number, weight: number) => void;
  groundPose?: (blending: boolean, air?: AirPose) => void;
};
