import type { Sprite } from "three";
import {
  Box3,
  BufferGeometry,
  CylinderGeometry,
  Frustum,
  Group,
  Line,
  LineBasicMaterial,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Sphere,
  Vector2,
  Vector3,
} from "three";
import type { PathCalculator, TerrainHex } from "@/libs/hexgrid";
import type { MapAnchor } from "@/libs/mapAnchors";
import { AMBIENT_FRAME_RATE, renderingFrames } from "@/libs/rendering/frameLoop";
import type {
  TravelPick,
  TravelSceneOptions,
  TravelSnapshot,
} from "@/libs/rendering/scenes/travel";
import { TRAVEL_MAX_ZOOM, TRAVEL_MIN_ZOOM } from "@/libs/rendering/scenes/travel";
import {
  createReaderArrival,
  travelSectorKey,
} from "@/libs/rendering/scenes/travelData";
import {
  travelViewportHeight,
  watchTravelViewport,
} from "@/libs/rendering/scenes/travelViewport";
import { groundedSectorKey } from "@/libs/rendering/sectorGeneration";
import { createSectorGenerator } from "@/libs/rendering/sectorGenerationClient";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import type { TravelMotionStep } from "@/libs/rendering/travelPlacements";
import { createBoundaryVeil } from "@/libs/rendering/world3d/boundaryVeil";
import {
  createChaseCamera,
  createSectorWalker,
  createTravelCompass,
  travelPixelsPerMetre,
} from "@/libs/rendering/world3d/exploration";
import {
  clearMapSightLine,
  configureMapControls,
  isMapPanKey,
  mapPointerStart,
  mapTapRadius,
} from "@/libs/rendering/world3d/mapControls";
import {
  createTravelMinimap,
  type MinimapView,
} from "@/libs/rendering/world3d/minimap";
import {
  lightOutdoorScene,
  prepareOutdoorLight,
  villageLightLevel,
} from "@/libs/rendering/world3d/outdoorLight";
import { createResourceSites } from "@/libs/rendering/world3d/resourceSites";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { sceneryRange } from "@/libs/rendering/world3d/scenery";
import {
  createWorldSector,
  prepareWorldSectorGround,
} from "@/libs/rendering/world3d/sector";
import {
  createSectorVisibility,
  placeTravelSector,
} from "@/libs/rendering/world3d/sectorVisibility";
import { createSectorSky } from "@/libs/rendering/world3d/sky";
import { createSprintLines } from "@/libs/rendering/world3d/sprintLines";
import { structureProjectionHeight } from "@/libs/rendering/world3d/structures";
import {
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
  worldTerrainBorder,
} from "@/libs/rendering/world3d/terrain";
import {
  createWorldTravelActors,
  type TravelFooting,
  travelActorAnchor,
} from "@/libs/rendering/world3d/travelActors";
import { createTravelJump, stepRise } from "@/libs/rendering/world3d/travelJump";
import { footfallSurface } from "@/libs/rendering/world3d/travelSounds";
import {
  arcPastTrunk,
  type SprintTrunk,
  sprintLookAhead,
} from "@/libs/rendering/world3d/treeTrunks";
import {
  createVillagePointLights,
  setVillageLampLight,
} from "@/libs/rendering/world3d/villageLamps";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import { getWorldWeather } from "@/libs/rendering/worldWeatherState";
import {
  clipFooting,
  type Footing,
  type FootingEvent,
  type SectorFooting,
  sameTravelCell,
  type TravelCell,
} from "@/libs/sector-map/footing";
import type { WindowNav } from "@/libs/sector-map/navigation";
import type { SectorCoordinate } from "@/libs/sector-map/types";
import { getSectorTileKey } from "@/libs/sector-map/validation";
import { polarDirection } from "@/libs/sector-map/world-grid";
import { getBiomeFromTileType, isTravelKeyBlocked } from "@/libs/travel";
import { villageDutyNavigationMap } from "@/libs/villageDuty";

/** Render the live travel window with physical terrain, authored models and independently animated occupants. */
export const createWorldTravelScene = async (options: TravelSceneOptions) => {
  const game = createWorldScene({
    ...options,
    stencil: true,
    surface: "travel",
    height: () =>
      options.mount.closest<HTMLElement>("[data-travel-viewport]")?.clientHeight ||
      travelViewportHeight(options.mount, 300, 640, { hasRowBelow: true }),
  });
  // The Three patch keeps recently released shader programs across sector changes.
  // Materials, geometry and textures still retire with their sector.
  Object.assign(game.renderer, { idleProgramLimit: 32 });
  // Keep the scene root still so updating actors does not dirty every static sector transform.
  game.scene.matrixAutoUpdate = false;
  const visibility = createSectorVisibility();
  let viewportHeight = 1;
  const remote = new Map<string, TravelFooting & FootingEvent>();
  let chase: ReturnType<typeof createChaseCamera> | undefined;
  const screenCamera = () => chase?.camera ?? game.camera;
  const pixelsPerMetre = (
    point: { x: number; y: number; z: number },
    upright = false,
  ) => travelPixelsPerMetre(screenCamera(), viewportHeight, point, upright);
  const generator = createSectorGenerator();
  const sky = createSectorSky(game.scene, options.signal);
  const weather = createWorldWeather3d({
    scene: game.scene,
    signal: options.signal,
    lightLayout: options.lightLayout,
    invalidate: () => wake(),
    onError: (error) =>
      reportRendererFailure(error, { surface: "travel", phase: "init" }),
  });
  const sectors = new Map<number, Sector>();
  const minimap = createTravelMinimap(sectors);
  let groundRadius = (_target?: Vector3) => Infinity;
  const grounds = new Map<
    number,
    { key: string; ground: ReturnType<typeof prepareWorldSectorGround> }
  >();
  let windowLight = 0;
  const streetLights = createVillagePointLights(game.scene, options.signal);
  const pending = new Set<AbortController>();
  const effects = game.visualEffects;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const view = new Frustum(),
    viewMatrix = new Matrix4(),
    finalViewMatrix = new Matrix4(),
    sphere = new Sphere(),
    projectionPoint = new Vector3(),
    focusPoint = new Vector3(),
    focusBounds = new Box3();
  const markerGeometry = new CylinderGeometry(0.25, 0.35, 1, 6);
  const markerMaterial = new MeshStandardMaterial({ color: "#b49851", roughness: 0.8 });
  // Draw after opaque terrain so it cannot overwrite the depth-tested route.
  const lineMaterial = new LineBasicMaterial({
    color: "#67ead4",
    transparent: true,
    depthWrite: false,
  });
  const route = new Line(new BufferGeometry(), lineMaterial);
  route.visible = false;
  const compass = createTravelCompass();
  let northMarker: HTMLSpanElement | null = null;
  let northYaw: number | undefined;
  const placeNorth = () => {
    if (!northMarker || northYaw === undefined) return;
    northMarker.style.setProperty("--north", `${northYaw}rad`);
    // Follow the stick when a conversation hides the map controls.
    northMarker.style.visibility = "inherit";
  };
  const lines = createSprintLines();

  let disposed = false,
    paused = false,
    generation = 0,
    last = 0,
    lastHover = -Infinity;
  let unsubscribeFrame: (() => void) | undefined,
    presentedAt = -Infinity,
    rate = Number(game.detail.frameRate),
    dirty = true;
  let viewerId: string | undefined;
  let previewSector: number | undefined;
  const crossing = {
    root: { position: new Vector3() },
    closeUp: false,
    isCrossing: true,
    runIn: undefined as Vector3 | undefined,
    progress: 0,
  };
  let framedLesson: MapAnchor | undefined;
  const readerArrival = createReaderArrival();
  let framedSign: { x: number; y: number } | undefined;
  let manualCamera = false,
    actorSignature: unknown[] = [],
    hovered: TravelPick | undefined;
  let routeLandmarks: TravelSnapshot["landmarks"];
  let routeResidents: TravelSnapshot["residents"];
  let routeFinder: TravelSnapshot["localPathFinder"];
  let routePath: TravelSnapshot["routePath"];
  let routeKey = "",
    pointer: { clientX: number; clientY: number; pointerType: string } | undefined;
  let actorHover: string | null | undefined;
  const groundPoint = (sector: number, x: number, y: number) => {
    const entry = sectors.get(sector),
      tile = entry?.model.grid.getHex({ col: x, row: y });
    if (!entry || !tile) return null;
    const at = worldGroundPoint(tile, tile.width);
    return {
      x: at.x + entry.model.container.position.x,
      y: worldGroundHeight(tile),
      openWater: !!tile.spec?.isWater && !tile.frozen,
      z: at.z + entry.model.container.position.z,
    };
  };
  const veil = createBoundaryVeil(groundPoint, options.onAreaEdgeChange);
  game.scene.add(route, compass.group, lines.mesh, veil.mesh);
  const surface = (x: number, z: number, height: number) => {
    let ground = height;
    for (const entry of sectors.values()) {
      const offset = entry.model.container.position;
      const deck = entry.model.roads.heightAt(x - offset.x, z - offset.z);
      if (deck !== undefined) ground = Math.max(ground, deck + offset.y);
    }
    return ground;
  };
  const point = (sector: number, x: number, y: number) => {
    const foot = groundPoint(sector, x, y);
    return foot ? { ...foot, y: surface(foot.x, foot.z, foot.y) } : null;
  };
  const resources = createResourceSites(point);
  game.scene.add(resources.group);
  const leap = createTravelJump();
  const jump = () => {
    const snapshot = options.getSnapshot();
    if (
      !chase ||
      paused ||
      !game.isActive() ||
      !snapshot.enabled ||
      snapshot.motionSteps?.has(snapshot.viewer?.userId ?? "")
    )
      return;
    leap.request();
    wake();
  };
  // Most route edges touch a single sector. Reject the rest before testing
  // individual trunks, transformed foundations or wall segments.
  const overlaps = ({ bounds, model }: Sector, from: Footing, to: Footing) => {
    const { x, z } = model.container.position;
    return (
      Math.max(from.x, to.x) >= x + bounds.min.x &&
      Math.min(from.x, to.x) <= x + bounds.max.x &&
      Math.max(from.z, to.z) >= z + bounds.min.z &&
      Math.min(from.z, to.z) <= z + bounds.max.z
    );
  };
  const wallTop = (from: Footing, to: Footing) => {
    let top: number | undefined;
    for (const entry of sectors.values()) {
      if (!overlaps(entry, from, to)) continue;
      const { model } = entry;
      const wall = model.walls.obstacle?.(from, to, model.container.position);
      if (wall !== undefined) top = Math.max(top ?? -Infinity, wall);
    }
    return top;
  };
  const solid = (from: Footing, to: Footing, feet?: number) => {
    for (const entry of sectors.values()) {
      if (!overlaps(entry, from, to)) continue;
      const { model } = entry;
      if (model.structures.blocksStep(from, to, feet)) {
        // Only a physical stride reaches the wall. Route and steering probes
        // run without a foot height and must never grant an extra impulse.
        if (feet !== undefined) leap.pushOffWall();
        return true;
      }
      if (model.scenery.trunks.blocksStep(from, to, feet)) return true;
    }
    return false;
  };
  const blocked = (from: SectorFooting, to: Footing, feet?: number) => {
    const base = groundPoint(from.sector, from.col, from.row);
    if (!base) return true;
    const start = { x: base.x + from.x, z: base.z + from.z };
    const target = { x: base.x + to.x, z: base.z + to.z };
    const wall = wallTop(start, target);
    return (
      (wall !== undefined && (feet === undefined || wall > feet + 0.15)) ||
      solid(start, target, feet)
    );
  };
  const standingOffset = (
    { sector, col, row }: TravelCell,
    approach?: SectorCoordinate,
  ) => {
    const ground = groundPoint(sector, col, row);
    const model = sectors.get(sector)?.model;
    if (ground && model)
      return model.scenery.trunks.standingOffset(
        ground,
        model.structures.standingOffset(ground),
        approach ? groundPoint(sector, approach.x, approach.y) : undefined,
      );
  };
  // Bend only this stride. The held heading stays independent of
  // the turn, so the runner straightens out as soon as the trunk is clear.
  const steerSprint = (from: SectorFooting, to: Footing) => {
    const base = groundPoint(from.sector, from.col, from.row);
    const stride = Math.hypot(to.x - from.x, to.z - from.z);
    if (!base || !stride) return to;
    const dx = (to.x - from.x) / stride,
      dz = (to.z - from.z) / stride;
    const start = { x: base.x + from.x, z: base.z + from.z };
    const end = {
      x: start.x + dx * sprintLookAhead,
      z: start.z + dz * sprintLookAhead,
    };
    let tree: SprintTrunk | undefined;
    for (const entry of sectors.values()) {
      if (overlaps(entry, start, end))
        tree = entry.model.scenery.trunks.sprintTrunk(start, dx, dz, tree);
    }
    if (!tree) return to;
    const preferred = tree.side > 0 ? -1 : 1;
    for (const direction of [preferred, -preferred]) {
      // Check the gap alongside the trunk before committing to that side.
      const offset = tree.side + direction * tree.clearance;
      const x = start.x + dx * tree.ahead - dz * offset;
      const z = start.z + dz * tree.ahead + dx * offset;
      const a = { x: x - dx * tree.radius, z: z - dz * tree.radius };
      const b = { x: x + dx * tree.radius, z: z + dz * tree.radius };
      if (solid(a, b) || wallTop(a, b) !== undefined) {
        if (Math.abs(tree.side) >= tree.radius) return to;
        continue;
      }
      const angle = arcPastTrunk(tree, stride, direction);
      // Starting against bark can require a sideways step. Limit it to
      // the gap even when the first frame after idle covers a full tile.
      const sine = Math.sin(angle);
      const distance = Math.min(stride, Math.abs(offset / sine));
      const forward = Math.cos(angle) * distance,
        across = sine * distance;
      return {
        x: from.x + dx * forward - dz * across,
        z: from.z + dz * forward + dx * across,
      };
    }
    return to;
  };
  const walker = createSectorWalker(
    { ...options, hasSector: (sector) => sectors.has(sector) },
    wake,
    (from, to) => blocked(from, to, leap.feet()),
    standingOffset,
    (from, to) => {
      if (!options.onDoor || !leap.grounded()) return false;
      const base = groundPoint(from.sector, from.col, from.row);
      if (!base) return false;
      const id = sectors
        .get(from.sector)
        ?.model.structures.doorAt(
          { x: base.x + from.x, z: base.z + from.z },
          { x: base.x + to.x, z: base.z + to.z },
        );
      return !!id && options.onDoor(id);
    },
    leap,
    steerSprint,
  );
  const waypoint = (cell: TravelCell, start?: SectorFooting) => {
    const base = groundPoint(cell.sector, cell.col, cell.row);
    if (!base) return;
    const offset = start && sameTravelCell(cell, start) ? start : standingOffset(cell);
    return {
      x: base.x + (offset?.x ?? 0),
      z: base.z + (offset?.z ?? 0),
      openWater: base.openWater,
    };
  };
  /** Route the centres actually visited, including the first partial stride.
   * Players may vault walls. Guides and carts need a gate. */
  const routeFilter = (
    space: number | WindowNav,
    own = true,
    snapshot = options.getSnapshot(),
    groundOnly = false,
  ) => {
    if (!snapshot.thirdPerson && !groundOnly) return;
    const samples = new Map<TerrainHex, NonNullable<ReturnType<typeof waypoint>>>();
    const start = own ? walker.point() : undefined;
    const at = (tile: TerrainHex) => {
      const cached = samples.get(tile);
      if (cached) return cached;
      let cell: TravelCell;
      if (typeof space === "number")
        cell = { sector: space, col: tile.col, row: tile.row };
      else {
        const { dx, dy, col, row } = space.fromUnified(tile);
        const sector = space.sectorAt(dx, dy);
        if (sector === undefined) return;
        cell = { sector, col, row };
      }
      if (own && snapshot.walkArea?.(cell) === false) return;
      const p = waypoint(cell, start);
      if (p) samples.set(tile, p);
      return p;
    };
    return (
      from: TerrainHex,
      to: TerrainHex,
      originalPath?: ReadonlySet<TerrainHex>,
    ) => {
      const a = at(from),
        b = at(to);
      return (
        !!a &&
        !!b &&
        !solid(a, b) &&
        (!originalPath || !b.openWater || originalPath.has(to)) &&
        ((!groundOnly && !originalPath) || wallTop(a, b) === undefined)
      );
    };
  };
  /** Keep detours short and permit only water tiles already on the path. When a lane is too
   * crowded, pass a resident before resorting to walking through a solid prop. */
  const walkPath = (
    finder: PathCalculator,
    start: TerrainHex,
    end: TerrainHex,
    snapshot = options.getSnapshot(),
    groundOnly = false,
  ) => {
    const canWalk = routeFilter(snapshot.sector, true, snapshot, groundOnly);
    const path = finder.getShortestPath(start, end, canWalk);
    if (
      !canWalk ||
      !path ||
      path.length < 3 ||
      (!snapshot.landmarks?.length && !snapshot.residents?.length)
    )
      return path;
    const occupied = new Set<TerrainHex>();
    const reserve = (col: number, row: number) => {
      const tile = finder.grid.getHex({ col, row });
      if (tile && tile !== start && tile !== end) occupied.add(tile);
    };
    for (const { x, y } of snapshot.landmarks ?? []) reserve(x, y);
    const crossesPost = path.some((tile) => occupied.has(tile));
    const props = crossesPost ? new Set(occupied) : undefined;
    for (const person of snapshot.residents ?? []) {
      if (person.sector === snapshot.sector) reserve(person.longitude, person.latitude);
    }
    if (!crossesPost && !path.some((tile) => occupied.has(tile))) return path;
    // A* counts interior tiles twice and endpoints once. Allow three extra
    // steps at the cheapest rate, even when a longer diversion exists.
    const budget =
      2 * path.reduce((sum, tile) => sum + tile.cost, 0) -
      start.cost -
      end.cost +
      3 * finder.minStepCost;
    const originalPath = new Set(path);
    const detour = (avoid: Set<TerrainHex>) => {
      const clear = finder.getShortestPath(
        start,
        end,
        (a, b) => !avoid.has(b) && canWalk(a, b, originalPath),
        budget,
      );
      return clear && clear.length <= path.length + 3 ? clear : undefined;
    };
    return (
      detour(occupied) ??
      (props && props.size < occupied.size ? detour(props) : undefined) ??
      path
    );
  };
  const vault = (
    from: TravelMotionStep["from"],
    to: TravelMotionStep["to"],
    own: boolean,
  ) => {
    if (!options.getSnapshot().thirdPerson) return;
    const a = waypoint(
      { sector: from.sector, col: from.x, row: from.y },
      own ? walker.point() : undefined,
    );
    const b = waypoint({ sector: to.sector, col: to.x, row: to.y });
    if (!a || !b) return;
    const launch = own ? leap.feet() : undefined;
    const top = wallTop(a, b) ?? launch;
    if (top !== undefined) return { top, launch, duration: 540 };
  };
  const tileAt = (model: Sector["model"], x: number, z: number) => {
    const origin = model.container.position;
    return model.grid.pointToHex(
      sectorGroundPoint(
        { x: x - origin.x, z: z - origin.z },
        model.grid.hexPrototype.width,
      ),
      { allowOutside: false },
    );
  };
  const actors = createWorldTravelActors({
    sources: options.sources,
    onMovementSound: options.onMovementSound,
    screenCamera,
    pixelsPerMetre: (point, upright, marker) =>
      pixelsPerMetre(point, upright) * (marker ? 1 : game.modelPixelRatio),
    modelCeiling: () => game.detail.models,
    footContacts: () => game.detail.contacts === "on",
    solid: (from, to) => solid(from, to) || wallTop(from, to) !== undefined,
    guidePath: (cell, destination) => {
      const snapshot = options.getSnapshot();
      const finder = snapshot.localPathFinder;
      if (!finder || snapshot.sector !== cell.sector) return;
      const start = finder.grid.getHex({ col: cell.col, row: cell.row });
      const end = finder.grid.getHex({ col: destination.x, row: destination.y });
      if (!start || !end) return;
      const path = walkPath(finder, start, end, snapshot, true);
      // Only the two edges immediately ahead are needed before the player changes tiles.
      return path
        ?.slice(1, 3)
        .flatMap(({ col, row }) => waypoint({ sector: cell.sector, col, row }) ?? []);
    },
    trailHeight: (sector, x, z) => {
      const model = sectors.get(sector)?.model;
      if (!model) return;
      const tile = tileAt(model, x, z);
      return tile && worldGroundHeight(tile) + model.container.position.y;
    },
    trackSurface: (sector, x, y, z) => {
      // Resolve the planted foot, which can be across the bank from the body.
      const model = sectors.get(sector)?.model;
      if (!model) return;
      const origin = model.container.position;
      const local = { x: x - origin.x, z: z - origin.z };
      const tile = tileAt(model, x, z);
      if (
        !tile?.spec ||
        Math.abs(worldGroundHeight(tile) + origin.y - y) > 0.002 ||
        model.roads.heightAt(local.x, local.z) !== undefined
      )
        return;
      return footfallSurface(tile, model.structures.climate === "winter");
    },
    zoomingOut: () => chase?.zoomingOut() ?? false,
    approachPixelsPerMetre: (point) =>
      (chase?.approachPixelsPerMetre(point, viewportHeight) ?? 0) *
      game.modelPixelRatio,
    blocked,
    standingOffset,
    flight: (delta, point, ground) => {
      let support: number | undefined;
      const feet = leap.feet();
      if (feet !== undefined) {
        // Filter each layer before choosing the highest reachable landing.
        const ceiling = feet + stepRise;
        const wall = wallTop(point, point);
        if (wall !== undefined && wall <= ceiling) support = wall;
        for (const entry of sectors.values()) {
          if (!overlaps(entry, point, point)) continue;
          const crown = entry.model.scenery.trunks.crownHeight(point);
          if (crown !== undefined && crown <= ceiling)
            support = Math.max(support ?? -Infinity, crown);
          const roof = entry.model.structures.roofHeight(point, ceiling);
          if (roof !== undefined) support = Math.max(support ?? -Infinity, roof);
        }
      }
      return leap.advance(delta, ground, support);
    },
    footing: (id) => (id === viewerId ? walker.point() : remote.get(id)),
    turnTarget: walker.turnTarget,
    speakerFacing: (x, z, yaw) => chase?.speakerFacing(x, z, yaw) ?? yaw,
    obscuresSpeaker: (foot) => chase?.obscuresSpeaker(foot) ?? false,
    signal: options.signal,
    invalidate: wake,
    point: groundPoint,
    surface,
    near: (point, radius) => {
      sphere.center.set(point.x, point.y, point.z);
      sphere.radius = radius;
      return view.intersectsSphere(sphere);
    },
    map: (duty) => {
      const snapshot = options.getSnapshot(),
        entry = snapshot.window.find((e) => e.sector === snapshot.sector);
      return (
        entry &&
        (duty ? villageDutyNavigationMap(entry.map, entry.structures) : entry.map)
      );
    },
  });
  game.scene.add(actors.container);
  const projectBounds = (bounds: Box3, rect = game.canvas.getBoundingClientRect()) => {
    if (bounds.isEmpty()) return null;
    const min = { x: Infinity, y: Infinity },
      max = { x: -Infinity, y: -Infinity };
    for (const x of [bounds.min.x, bounds.max.x])
      for (const y of [bounds.min.y, bounds.max.y])
        for (const z of [bounds.min.z, bounds.max.z]) {
          const p = projectionPoint.set(x, y, z).project(screenCamera());
          if (p.z < -1 || p.z > 1) continue;
          const sx = rect.left + ((p.x + 1) * rect.width) / 2,
            sy = rect.top + ((1 - p.y) * rect.height) / 2;
          min.x = Math.min(min.x, sx);
          min.y = Math.min(min.y, sy);
          max.x = Math.max(max.x, sx);
          max.y = Math.max(max.y, sy);
        }
    return Number.isFinite(min.x)
      ? new DOMRect(min.x, min.y, max.x - min.x, max.y - min.y)
      : null;
  };
  const firstObjective = () => {
    for (const actor of actors.records.values())
      if (actor.placement.questId) return actor;
  };
  // Only the image under the lesson's spotlight can cover an intervening roof.
  // Leave the standing tile, physical props and every other actor depth-tested.
  let guided: { image: Sprite; proxy: Mesh } | undefined;
  const guideObjective = (snapshot: TravelSnapshot) => {
    const marker =
      snapshot.cameraFocus?.kind === "objective" && sectors.has(snapshot.sector)
        ? firstObjective()
        : undefined;
    const image = marker?.fallback?.sprite;
    if (guided?.image === image) return;
    if (guided) {
      guided.image.material.depthTest = guided.image.material.depthWrite = true;
      guided.image.renderOrder = 0;
      guided = undefined;
    }
    if (marker && image) {
      image.material.depthTest = image.material.depthWrite = false;
      image.renderOrder = 10;
      guided = { image, proxy: marker.proxy };
    }
  };
  /** Physical standing positions also drive speech, lessons and the conversation camera. */
  const anchorPose = (anchor: MapAnchor) => {
    if (anchor.kind === "structure") return null;
    if (anchor.kind !== "tile") {
      const record =
        anchor.kind === "actor" ? actors.records.get(anchor.key) : firstObjective();
      if (!record) return null;
      const pose = travelActorAnchor(record);
      if (anchor.kind === "actor" && anchor.height !== undefined)
        pose.height = anchor.height;
      return pose;
    }
    const foot = point(anchor.sector, anchor.x, anchor.y);
    return foot
      ? {
          foot,
          height: 1.9,
          tile: sectors
            .get(anchor.sector)
            ?.grid.getHex({ col: anchor.x, row: anchor.y }),
        }
      : null;
  };
  const doorPoint = new Vector3();
  const reportAnchors = () => {
    const anchors = options.anchors;
    if (!anchors?.wanted().size) return;
    const rect = game.canvas.getBoundingClientRect();
    const { width, height } = rect;
    const project = (at: { x: number; y: number; z: number }) => {
      const p = new Vector3(at.x, at.y, at.z).project(screenCamera());
      return {
        x: ((p.x + 1) * width) / 2,
        y: ((1 - p.y) * height) / 2,
        behind: p.z > 1,
      };
    };
    for (const [id, { anchor }] of anchors.wanted()) {
      if (anchor.kind === "structure") {
        const entry = sectors.get(anchor.sector);
        let door = entry?.model.structures.doorFor(
          anchor.id,
          doorPoint,
          screenCamera().position,
        );
        if (!door && entry) {
          const marker = entry.markers.children.find((child) =>
            child.userData.structureIds?.includes(anchor.id),
          );
          if (marker) {
            marker.updateWorldMatrix(true, false);
            door = new Box3().setFromObject(marker).getCenter(doorPoint);
          }
        }
        const p = door && projectionPoint.copy(door).project(screenCamera());
        if (door && p && Math.abs(p.z) <= 1) {
          const y = ((1 - p.y) * height) / 2;
          anchors.report(id, {
            x: ((p.x + 1) * width) / 2,
            foot: y,
            top: y,
            tile:
              travelPixelsPerMetre(screenCamera(), height, door) *
              Math.sqrt(3) *
              WORLD_HEX_RADIUS,
            width,
            height,
          });
        } else anchors.report(id, null);
        continue;
      }
      const pose = anchorPose(anchor);
      if (!pose) {
        anchors.report(id, null);
        continue;
      }
      const foot = project(pose.foot);
      // A pin faces the camera. Its height above its pivot is not foreshortened
      // by the camera tilt like the height of a standing figure.
      const pin = anchor.kind === "objective" ? guided?.image : undefined;
      const base = pin?.parent;
      const top =
        pin && base
          ? project(base.position).y -
            travelPixelsPerMetre(screenCamera(), height, base.position) *
              base.scale.y *
              pin.scale.y *
              (1 - pin.center.y)
          : project({ ...pose.foot, y: pose.foot.y + pose.height }).y;
      const tileBack = project({ ...pose.foot, z: pose.foot.z - Math.sqrt(3) });
      const tileFront = project({ ...pose.foot, z: pose.foot.z + Math.sqrt(3) });
      const tile = pose.tile;
      const centre = tile && worldGroundPoint(tile, tile.width);
      const polygon =
        tile && centre
          ? tile.corners.map((corner) => {
              const at = worldGroundPoint(corner, tile.width);
              return project({
                x: pose.foot.x + at.x - centre.x,
                y: pose.foot.y,
                z: pose.foot.z + at.z - centre.z,
              });
            })
          : undefined;
      anchors.report(id, {
        x: foot.x,
        behind: foot.behind,
        foot: foot.y,
        top,
        tile: Math.max(
          1,
          Math.hypot(tileFront.x - tileBack.x, tileFront.y - tileBack.y),
        ),
        width,
        height,
        polygon,
      });
    }
  };
  const rayBounds = new Box3();
  const pick = (
    event: { clientX: number; clientY: number },
    ground: boolean,
    snapshot: TravelSnapshot,
  ): TravelPick => {
    const ray = game.rayAt(event);
    const proxies = actors.proxies(snapshot.sector);
    for (const proxy of proxies) proxy.updateWorldMatrix(true, false);
    const roots = [...sectors.values()].flatMap(({ model, markers, bounds }) => {
      // Markers are independent of the static landscape bounds.
      markers.updateMatrixWorld();
      if (
        !bounds.isEmpty() &&
        !ray.ray.intersectsBox(
          rayBounds.copy(bounds).translate(model.container.position),
        )
      )
        return [markers];
      model.container.updateMatrixWorld();
      return [
        model.terrain.container,
        model.structures.container,
        model.scenery.container,
        model.walls.container,
        markers,
      ];
    });
    const hits = ray.intersectObjects([...proxies, ...roots, resources.group], true);
    // A turn or an arrival may have dismissed the spotlight since the last frame.
    const pin = snapshot.cameraFocus?.kind === "objective" ? guided?.proxy : undefined;
    // Check the roster only for a masked player under the pointer. The next hit may be an entrance or objective.
    const first =
      (pin && hits.find(({ object }) => object === pin)?.object) ??
      hits.find(({ object }) => {
        const key = object.userData.actorKey;
        if (!key) return true;
        const user = actors.records.get(key)?.placement.user;
        return (
          !user?.isMasked || user.isNpc || options.canPickMaskedPlayer(user.userId)
        );
      })?.object;
    const resource = first?.userData.resource as
      | NonNullable<TravelSnapshot["resources"]>[number]
      | undefined;
    if (resource) {
      const hex = sectors
        .get(resource.sector)
        ?.model.grid.getHex({ col: resource.x, row: resource.y });
      if (hex)
        return {
          actor: null,
          locationId: null,
          structureId: null,
          tile: { sector: resource.sector, hex },
        };
    }
    const actor = first ? actors.hit(first) : null;
    let structureId: string | null = null,
      locationId: string | null = null;
    for (let node = first; node; node = node.parent ?? undefined) {
      structureId ??= node.userData.structureId ?? null;
      locationId ??= node.userData.locationId ?? null;
      // The same shrine ID can occur in two sectors. A roof can also project across their border.
      if (
        (structureId || locationId) &&
        node.userData.sector !== undefined &&
        node.userData.sector !== snapshot.sector
      ) {
        structureId = locationId = null;
        break;
      }
    }
    // At street level the ground behind a solid local entrance can be several tiles away.
    if (!ground || locationId) return { tile: null, actor, structureId, locationId };
    let tile: TravelPick["tile"] = null;
    const terrainHit = hits.find(
      (hit) => hit.object.name === "world-terrain" || hit.object.name === "world-water",
    );
    for (let node = terrainHit?.object; node; node = node.parent ?? undefined) {
      const sector = node.userData.sector as number | undefined;
      if (sector === undefined) continue;
      const hex = sectors.get(sector)?.model.terrain.tileAtHit(terrainHit);
      const centre = hex && groundPoint(sector, hex.col, hex.row);
      if (hex && centre && terrainHit)
        tile = {
          sector,
          hex,
          offset: clipFooting({
            x: terrainHit.point.x - centre.x,
            z: terrainHit.point.z - centre.z,
          }),
        };
      break;
    }
    return { tile, actor, structureId, locationId };
  };
  const updateHover = (snapshot: TravelSnapshot, canPick: boolean) => {
    hovered =
      pointer && canPick && !suppressTap
        ? pick(pointer, !chase || chase.clickToMove(), snapshot)
        : undefined;
    options.onHover(
      hovered?.structureId ?? null,
      hovered?.locationId ?? null,
      pointer?.pointerType ?? null,
    );
    const key = hovered?.actor?.key ?? null;
    if (pointer && key !== actorHover) {
      actorHover = key;
      options.onActorHover(key, pointer.pointerType);
    }
    updateCursor();
  };
  const setRoute = (snapshot: TravelSnapshot) => {
    // The walker retains its destination at arrival, when hover can preview a new route.
    const selected = snapshot.routeTarget;
    // A predicted stride is already underfoot. Computing a second route to
    // its acknowledgement can search the whole window for a jump-only landing.
    const travelling =
      selected &&
      !walker.isLanding({
        sector: selected.sector,
        col: selected.x,
        row: selected.y,
      }) &&
      (selected.sector !== snapshot.sector ||
        selected.x !== snapshot.col ||
        selected.y !== snapshot.row ||
        snapshot.motionSteps?.has(snapshot.viewer?.userId ?? ""));
    const target = travelling
      ? selected
      : hovered?.tile
        ? {
            sector: hovered.tile.sector,
            x: hovered.tile.hex.col,
            y: hovered.tile.hex.row,
          }
        : null;
    const key =
      snapshot.enabled && target
        ? `${snapshot.sector}:${snapshot.col},${snapshot.row}:${target.sector}:${target.x},${target.y}:${generation}:${snapshot.thirdPerson}`
        : "";
    const finder =
      target?.sector === snapshot.sector && snapshot.thirdPerson
        ? snapshot.localPathFinder
        : null;
    const walk = travelling && finder ? snapshot.routePath : undefined;
    if (
      key === routeKey &&
      (!key ||
        (routeLandmarks === snapshot.landmarks &&
          routeResidents === snapshot.residents &&
          routeFinder === finder &&
          routePath === walk))
    )
      return false;
    routeLandmarks = snapshot.landmarks;
    routeResidents = snapshot.residents;
    routeFinder = finder;
    routePath = walk;
    routeKey = key;
    const points: Vector3[] = [];
    const nav = snapshot.nav;
    let path: TerrainHex[] | undefined;
    if (key && target && finder) {
      const start = finder.grid.getHex({ col: snapshot.col, row: snapshot.row });
      const end = finder.grid.getHex({ col: target.x, row: target.y });
      if (start && end) {
        // The marker follows a fixed path through the crowd. Draw the remaining
        // edges instead of searching again at every step. Hex identity excludes
        // a replaced grid, a different destination or an off-path correction.
        const index = walk?.at(-1) === end ? walk.indexOf(start) : -1;
        path =
          walk && index >= 0
            ? walk.slice(index)
            : walkPath(finder, start, end, snapshot);
      }
    } else if (key && target && nav) {
      const from = nav.offsetOf(snapshot.sector),
        to = nav.offsetOf(target.sector);
      const start = from && nav.toUnified(from.dx, from.dy, snapshot.col, snapshot.row);
      const end = to && nav.toUnified(to.dx, to.dy, target.x, target.y);
      if (start && end)
        path = nav.pathFinder.getShortestPath(
          start,
          end,
          routeFilter(nav, true, snapshot),
        );
    }
    if (path)
      for (const hex of path) {
        const offset = !finder && nav ? nav.fromUnified(hex) : undefined;
        const local = offset ?? hex;
        const sector = offset ? nav?.sectorAt(offset.dx, offset.dy) : snapshot.sector;
        const p = sector === undefined ? null : point(sector, local.col, local.row);
        if (p && sector !== undefined) {
          const at = snapshot.thirdPerson
            ? waypoint({ sector, col: local.col, row: local.row }, walker.point())
            : undefined;
          points.push(new Vector3(at?.x ?? p.x, p.y + 0.08, at?.z ?? p.z));
        }
      }
    route.geometry.dispose();
    route.geometry = new BufferGeometry().setFromPoints(points);
    route.visible = points.length > 1;
    return true;
  };
  // The chase camera casts three short rays on every stride. Ignore whole
  // sectors beyond the arm before descending into their terrain and walls.
  const obstacles: Group[] = [];
  const cameraObstacles = (target: Vector3, reach: number) => {
    obstacles.length = 0;
    for (const { model, bounds } of sectors.values()) {
      if (
        bounds.distanceToPoint(
          probeTarget.copy(target).sub(model.container.position),
        ) <= reach
      )
        obstacles.push(model.terrain.container, model.walls.container);
    }
    return obstacles;
  };
  const probeTarget = new Vector3();
  const cameraLimit = (target: Vector3, eye: Vector3, framingProp = false) => {
    // The orbit raycasts the walls, but a dialogue shot places its eye independently.
    // Reject a blocked shoulder so the shot can switch sides or rise above the prop.
    if (framingProp && wallTop(target, eye) !== undefined) return 0;
    let fraction = 1;
    for (const entry of sectors.values()) {
      if (overlaps(entry, target, eye))
        fraction = Math.min(
          fraction,
          entry.model.structures.cameraLimit(target, eye),
          entry.model.scenery.trunks.cameraLimit(target, eye, framingProp),
          framingProp ? entry.model.scenery.sightLine(target, eye) : 1,
        );
    }
    return fraction;
  };
  const tick = (now: number) => {
    if (disposed || paused || !game.isActive()) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      return;
    }
    const hoverDue = now - lastHover >= 100;
    // A still map can wait for the trailing pointer pick without presenting extra frames.
    if (!dirty && !rate && !hoverDue) return;
    const requestedRate = dirty || !rate ? Number(game.detail.frameRate) : rate;
    if (now - presentedAt < renderingFrames.minimumInterval(requestedRate)) return;
    dirty = false;
    const measuring = game.measuring;
    const startedAt = measuring ? performance.now() : 0;
    try {
      const snapshot = options.getSnapshot(),
        entry = sectors.get(snapshot.sector);
      resources.sync(snapshot.resources, entry);
      const delta = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
      last = now;
      const reduced = motion.matches || !effects.spriteAnimations;
      const work = resources.update(snapshot.weatherTime ?? Date.now(), reduced);
      viewerId = snapshot.viewer?.userId;
      viewportHeight =
        game.canvas.clientHeight || game.canvas.getBoundingClientRect().height;
      const switchedView = !!entry && !!snapshot.thirdPerson !== !!chase;
      if (snapshot.thirdPerson && !chase && entry) {
        chase = createChaseCamera(
          game.canvas,
          game.controls.getAzimuthalAngle(),
          wake,
          cameraLimit,
          { groundRadius: (target) => groundRadius(target) },
        );
        game.setPerspective(chase.camera);
        game.canvas.setAttribute(
          "aria-label",
          "Third-person travel. Left-drag to look around. Use WASD or the stick to move, Shift to sprint, and Space to jump. Jump again in the air or against a building to climb. Zoom out to click a destination. Touch users can tap to move at any zoom.",
        );
        manualCamera = false;
      } else if (!snapshot.thirdPerson && chase) {
        chase.dispose();
        chase = undefined;
        game.setPerspective();
        game.canvas.setAttribute("aria-label", mapLabel);
        manualCamera = false;
      }
      const turn = snapshot.enabled && chase ? walker.turn() : 0;
      if (turn) chase?.rotate(turn, delta);
      const routing = !!snapshot.motionSteps?.has(viewerId ?? "");
      if (!chase || routing) leap.reset();
      const driving =
        entry && walker.update(snapshot, now, delta, chase?.yaw() ?? 0, routing);
      const local = chase && !routing ? walker.point() : undefined;
      const pendingSector = local && walker.previewSector(snapshot.sector);
      const preview =
        pendingSector !== undefined && sectors.has(pendingSector)
          ? pendingSector
          : undefined;
      if (preview !== previewSector) {
        previewSector = preview;
        options.onWindowPreview?.(
          preview === undefined
            ? undefined
            : { from: snapshot.sector, sector: preview },
        );
      }
      // The first actor pass already selects detail and culls against this camera.
      // Start on the viewer's footing before requesting any models.
      const initialFoot = switchedView && chase ? walker.point() : undefined;
      const initialBase =
        initialFoot &&
        groundPoint(initialFoot.sector, initialFoot.col, initialFoot.row);
      if (initialFoot && initialBase && chase) {
        const x = initialBase.x + initialFoot.x,
          z = initialBase.z + initialFoot.z;
        chase.follow(
          { x, y: surface(x, z, initialBase.y), z },
          now,
          cameraObstacles,
          reduced,
        );
      }
      const camera = screenCamera();
      camera.updateMatrixWorld(true);
      view.setFromProjectionMatrix(
        viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      let actorsChanged = false;
      if (entry) {
        const next = [
          snapshot.actorRevision,
          snapshot.sector,
          snapshot.viewer,
          snapshot.showUsers,
          snapshot.hideBattleMarkers,
          snapshot.bracketFilter,
          snapshot.unmarkedObjectiveIds,
          snapshot.resources,
          snapshot.quarry,
          snapshot.speaker,
          effects.wildlife,
          entry.model.grid,
          snapshot.col,
          snapshot.row,
        ];
        // A still map can sleep after one frame, so consume actor changes on that frame.
        actorsChanged = next.some((value, index) => value !== actorSignature[index]);
        if (actorsChanged) {
          actorSignature = next;
          if (remote.size) {
            const visible = new Set(snapshot.users.map((user) => user.userId));
            for (const id of remote.keys()) if (!visible.has(id)) remote.delete(id);
          }
          actors.sync({
            ...snapshot,
            grid: entry.model.grid,
            showAmbient: effects.wildlife,
          });
        }
      }
      const pickup =
        !routing && !driving && !snapshot.travelling && !snapshot.speaker
          ? snapshot.pickup
          : undefined;
      const viewer = actors.records.get(`user:${viewerId}`);
      // Start along the camera axis before movement or an encounter sets the pose.
      if (switchedView && chase && viewer) viewer.yaw = chase.yaw() + Math.PI;
      const activeActors = actors.update(
        now,
        delta,
        reduced,
        snapshot.motionSteps,
        snapshot.weatherTime,
        pickup,
      );
      guideObjective(snapshot);
      // Impulses and landings can occur without any horizontal movement.
      if (leap.pending()) walker.shareFooting(snapshot, now);
      const own =
        viewer?.root.position ?? point(snapshot.sector, snapshot.col, snapshot.row);
      // Hold small, hands-on details in view until the player advances the dialogue.
      const detail = snapshot.speaker?.key ?? pickup?.key;
      const site = detail ? actors.landmark(detail) : undefined;
      const speaker =
        snapshot.speaker && !(snapshot.speaker.showDetail && site?.closeUp)
          ? actors.records.get(snapshot.speaker.key)
          : undefined;
      const focus = snapshot.cameraFocus && anchorPose(snapshot.cameraFocus);
      // Aim once per lesson target. Movement and manual orbit then keep control.
      const lesson = snapshot.cameraFocus;
      // Use the two-subject camera while the chase crosses the player's path.
      // Stay on the action while the ambusher loads instead of cutting to empty ground.
      const awaitingActor =
        lesson?.kind === "actor" &&
        (lesson.key === snapshot.speaker?.key || !!lesson.crossing) &&
        !speaker?.model &&
        !speaker?.fallback;
      const run = lesson?.crossing;
      const cast = run?.smokeCast;
      // Keep the landing site framed across the handoff from tile to actor,
      // even when the actor's first snapshot has not arrived yet.
      const clock = snapshot.weatherTime ?? now;
      const revealing = cast && clock < cast.impactAt + 800;
      const frameCrossing =
        (lesson?.isCrossing || awaitingActor || revealing) &&
        (cast ? point(snapshot.sector, cast.target.x, cast.target.y) : focus?.foot);
      if (frameCrossing) {
        crossing.root.position.copy(frameCrossing);
        const first = run?.tiles[0];
        const start = first && point(snapshot.sector, first.x, first.y);
        if (run && start) {
          crossing.runIn ??= new Vector3();
          crossing.runIn.copy(start);
          crossing.progress = MathUtils.clamp(
            (clock - run.startAt) / ((run.tiles.length - 1) * run.stepMs),
            0,
            1,
          );
          // Follow the extra stride, then pan back with the projectile.
          if (cast) {
            const plant = cast.startAt - run.stepMs;
            crossing.progress +=
              0.5 *
              MathUtils.smoothstep(clock, plant - 640, plant) *
              (1 -
                MathUtils.smoothstep(clock, cast.releaseAt - 40, cast.impactAt + 90));
          }
        } else crossing.runIn = undefined;
      }
      if (!lesson || !focus || frameCrossing) framedLesson = undefined;
      else if (
        own &&
        !manualCamera &&
        !snapshot.speaker &&
        (lesson.kind !== framedLesson?.kind ||
          (lesson.kind === "actor" &&
            framedLesson.kind === "actor" &&
            lesson.key !== framedLesson.key) ||
          (lesson.kind === "tile" &&
            framedLesson.kind === "tile" &&
            (lesson.x !== framedLesson.x ||
              lesson.y !== framedLesson.y ||
              lesson.sector !== framedLesson.sector)))
      ) {
        if (chase)
          chase.faceQuarry(
            own,
            focus.foot,
            actors.records.values(),
            entry?.model.scenery.sightLine,
          );
        else if (lesson.kind === "actor")
          clearMapSightLine(game.controls, own, focus.foot, cameraLimit);
        framedLesson = lesson;
      }
      // Turn once on arrival. Manual orbit remains free while the hunter inspects the scene.
      const sign =
        !manualCamera &&
        !snapshot.routeTarget?.readerQuestId &&
        snapshot.huntSign?.sector === snapshot.sector
          ? snapshot.huntSign
          : undefined;
      const quarry = snapshot.quarry ?? sign;
      if (!quarry) {
        const reader =
          snapshot.routeTarget?.readerQuestId &&
          readerArrival(
            snapshot,
            manualCamera || !!turn || !!snapshot.speaker,
            !!chase &&
              !!own &&
              !snapshot.cameraFocus &&
              !routing &&
              !driving &&
              !viewer?.speed &&
              !snapshot.travelling,
          );
        if (framedSign) chase?.releaseQuarry();
        if (reader && own) {
          const position = actors.records.get(reader)?.root.position;
          if (position)
            chase?.faceQuarry(
              own,
              position,
              actors.records.values(),
              entry?.model.scenery.sightLine,
            );
        }
        framedSign = undefined;
      } else if (
        chase &&
        own &&
        !snapshot.cameraFocus &&
        !snapshot.speaker &&
        !routing &&
        !driving &&
        !turn &&
        !viewer?.speed &&
        !snapshot.travelling
      ) {
        const { track, target } = quarry;
        const approach = snapshot.quarry?.approach;
        const stop =
          snapshot.col === track.x && snapshot.row === track.y
            ? snapshot.quarry
              ? track
              : target
            : approach && snapshot.col === approach.x && snapshot.row === approach.y
              ? approach
              : undefined;
        if (stop && framedSign !== stop) {
          const destination = point(snapshot.sector, target.x, target.y);
          if (destination) {
            if (actors.quarryOffset) {
              destination.x += actors.quarryOffset.x;
              destination.z += actors.quarryOffset.z;
            }
            chase.faceQuarry(
              own,
              destination,
              actors.records.values(),
              undefined,
              !snapshot.quarry,
            );
            framedSign = stop;
          }
        }
      }
      let cameraMoving = switchedView;
      if (own && chase) {
        if (!initialBase)
          cameraMoving =
            chase.follow(
              own,
              now,
              cameraObstacles,
              reduced || !!snapshot.speaker?.startInCloseUp,
              snapshot.enabled ? viewer?.speed : 0,
              leap.lift() ?? viewer?.lift,
              // Aim at the post while the model loads so detail selection uses
              // the dialogue distance even for a remote Mission Hall briefing.
              frameCrossing ? undefined : speaker?.root.position,
              speaker && !frameCrossing
                ? undefined
                : (site ??
                    (frameCrossing ? crossing : undefined) ??
                    (work &&
                    work.site.x === snapshot.col &&
                    work.site.y === snapshot.row &&
                    !routing &&
                    !driving
                      ? work
                      : undefined)),
              site?.closeUp && !snapshot.speaker?.company?.length
                ? speaker?.yaw
                : undefined,
              snapshot.speaker?.holdAt !== undefined ? speaker?.model?.root : undefined,
              snapshot.speaker?.company?.length,
              site?.root,
            ) || switchedView;
        // Keep the guided player visible through branches without hiding solid trunks.
        chase.camera.userData.guideDepth =
          lesson && !snapshot.speaker && !frameCrossing
            ? Math.min(7, chase.camera.position.distanceTo(chase.target))
            : 0;
        if (!initialBase && (speaker?.model || speaker?.fallback))
          snapshot.speaker?.onFramed?.();
      } else if (own && !manualCamera) {
        const target = focus
          ? new Vector3(
              (own.x + focus.foot.x) / 2,
              (own.y + focus.foot.y + focus.height / 2) / 2,
              (own.z + focus.foot.z) / 2,
            )
          : new Vector3(own.x, own.y, own.z);
        cameraMoving = target.distanceToSquared(game.controls.target) > 0.000001;
        const shift = target
          .sub(game.controls.target)
          .multiplyScalar(reduced ? 1 : -Math.expm1(-8 * delta));
        game.camera.position.add(shift);
        game.controls.target.add(shift);
        game.controls.update();
      }
      // Movement uses the final orbit heading, including an automatic turn on entry.
      const yaw = chase?.yaw();
      if (northYaw !== yaw) {
        northYaw = yaw;
        placeNorth();
      }
      if (own)
        minimap.draw(
          own,
          yaw ?? game.controls.getAzimuthalAngle(),
          snapshot.sector,
          focus?.foot,
        );
      const pulsing = veil.update(
        local,
        snapshot.nav?.height ?? 0,
        now,
        walker.boundaryAt(),
        reduced,
        snapshot.walkArea,
        entry?.model,
        leap.supportHeight(),
      );
      lines.update(now, chase?.sprintIntensity() ?? 0);
      if (viewer && chase)
        compass.update(
          viewer.root.position,
          viewer.yaw,
          pixelsPerMetre(viewer.root.position),
        );
      else compass.group.visible = false;
      game.camera.updateMatrixWorld(true);
      let targetZoom = preferredZoom;
      if (!chase && own && focus && !manualCamera) {
        const bounds = focusBounds
          .makeEmpty()
          .expandByPoint(focusPoint.set(own.x, own.y, own.z))
          .expandByPoint(focusPoint.set(own.x, own.y + 1.9, own.z))
          .expandByPoint(focusPoint.set(focus.foot.x, focus.foot.y, focus.foot.z))
          .expandByPoint(
            focusPoint.set(focus.foot.x, focus.foot.y + focus.height, focus.foot.z),
          )
          .expandByScalar(WORLD_HEX_RADIUS);
        const box = projectBounds(bounds);
        const rect = game.canvas.getBoundingClientRect();
        // Orthographic screen extents scale linearly with zoom. Fit against the
        // player's preference even when the last speaker needed a wider frame.
        if (box && rect.width && rect.height) {
          const fit = Math.min(
            (rect.width * 0.8) / box.width,
            (rect.height * 0.8) / box.height,
          );
          targetZoom = Math.max(
            game.controls.minZoom,
            Math.min(preferredZoom, game.camera.zoom * fit),
          );
        }
      }
      if (!manualCamera && Math.abs(targetZoom - game.camera.zoom) > 0.000001) {
        // Reveal a distant target immediately. Ease back as the cast closes in.
        const gap = targetZoom - game.camera.zoom;
        const easing = !reduced && gap > 0.001;
        if (easing) cameraMoving = true;
        displayedZoom = easing
          ? game.camera.zoom + gap * -Math.expm1(-8 * delta)
          : targetZoom;
        game.camera.zoom = displayedZoom;
        game.camera.updateProjectionMatrix();
      }
      const target = chase?.target ?? game.controls.target;
      const direction = prepareOutdoorLight(game, snapshot.lightDate ?? null, !!chase);
      const biome =
        entry?.biome ??
        getBiomeFromTileType(
          snapshot.window.find((region) => region.sector === snapshot.sector)
            ?.globalTileType ?? 1,
        );
      const climate =
        snapshot.weather ?? getWorldWeather(biome, snapshot.weatherTime ?? Number.NaN);
      const landscape = entry?.model.structures.climate;
      weather.update({
        frame: { now, delta, reducedMotion: motion.matches },
        weather: climate,
        mistClimate:
          game.detail.sky === "detailed" &&
          (landscape === "arid" || (landscape === "temperate" && biome === "ground"))
            ? landscape
            : undefined,
        quality: game.quality,
        breezy: effects.wind,
        camera,
        target,
        enabled: effects.weather,
        brightness: snapshot.brightness,
        sun: direction,
        shadows: effects.shadows && effects.sunlight,
        pixelsPerMetre: pixelsPerMetre(target),
      });
      sky(
        chase?.camera,
        direction,
        effects.weather ? climate : undefined,
        motion.matches || !effects.wind ? 0 : now / 1000,
        game.detail.sky === "simple"
          ? "low"
          : game.quality === "high"
            ? "high"
            : "balanced",
        entry?.model.grid,
        entry?.model.structures.atmosphere,
      );
      lightOutdoorScene(
        game,
        target,
        direction,
        weather.light,
        effects.dayNight ? snapshot.brightness : 1,
        landscape,
      );
      // Fade in bounce with the dialogue camera so backlit faces and clues stay readable.
      if (chase)
        game.lighting.ambient.intensity +=
          chase.dialogueFocus() * (1 - direction.day) * 0.3;
      windowLight = effects.localLights ? villageLightLevel(direction, landscape) : 0;
      streetLights(
        sectors.values(),
        target,
        chase && game.quality !== "low" ? windowLight : 0,
        game.detail.materials === "detailed",
      );
      const ambientMotion =
        weather.isMoving() ||
        (!reduced &&
          [...actors.records.values()].some(
            (record) =>
              record.root.visible &&
              (record.model ||
                record.placement.battleId ||
                record.placement.user?.npcWander ||
                record.placement.user?.npcWalk),
          ));
      // Interaction stays full-rate; slow ambient poses and weather share the decorative cadence.
      const activeMotion = driving || turn || activeActors || cameraMoving || pulsing;
      rate = activeMotion
        ? Number(game.detail.frameRate)
        : ambientMotion
          ? AMBIENT_FRAME_RATE
          : 0;
      // A snap can finish after actor culling. Run one more pass with the final view.
      if (!rate && chase) {
        finalViewMatrix.multiplyMatrices(
          camera.projectionMatrix,
          camera.matrixWorldInverse,
        );
        if (!finalViewMatrix.equals(viewMatrix)) rate = Number(game.detail.frameRate);
      }
      // Pick the actor volumes and camera used for this presentation. Even a stationary
      // pointer needs a trailing pick if the view settles inside the hover interval.
      const refreshHover = hoverDue || switchedView || (!rate && actorsChanged);
      if (entry && refreshHover) {
        lastHover = now;
        // Keep the latest pointer position for the first pick after walking settles.
        updateHover(snapshot, snapshot.enabled && !(chase && driving));
        setRoute(snapshot);
      }
      game.renderNow(
        measuring
          ? {
              now,
              startedAt,
              rate,
              activeMotion: !!activeMotion,
              detail: game.detail,
              sector: snapshot.sector,
              biome,
              view: chase ? "third-person" : "overview",
            }
          : { now, startedAt, rate },
      );
      reportAnchors();
      presentedAt = now;
      const waitingForHover = entry && pointer && !refreshHover;
      if (!rate && !waitingForHover) {
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
      }
    } catch (error) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      options.onError(error);
    }
  };
  function wake() {
    dirty = true;
    subscribeFrame();
  }
  function subscribeFrame() {
    if (disposed || paused || !game.isActive()) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      return;
    }
    if (!unsubscribeFrame) {
      last = 0;
      unsubscribeFrame = renderingFrames.subscribe(tick);
    }
  }
  game.setOnChange(wake);
  game.setBeforeRender((camera, shadow, casters) => {
    const coverRange = sceneryRange(game.detail.scenery);
    const reflection = camera.userData.worldReflection === true;
    // The stencil cue belongs to the player camera. A hidden limb should
    // never paint a cyan outline in the lake.
    const viewer = actors.records.get(`user:${viewerId}`);
    if (viewer?.occlusion)
      viewer.occlusion.container.visible = !reflection && viewer.root.visible;
    const pixelHeight = reflection
      ? (game.renderer.getRenderTarget()?.height ?? game.canvas.height)
      : game.canvas.height;
    const projectionHeight = reflection
      ? pixelHeight
      : structureProjectionHeight(game.detail.scenery, viewportHeight, pixelHeight);
    const density = (point: Vector3) =>
      travelPixelsPerMetre(camera, projectionHeight, point);
    visibility.begin(camera, game.lighting.sun.castShadow ? shadow : undefined);
    for (const { model, bounds } of sectors.values()) {
      if (!visibility.include(model.container, bounds)) continue;
      model.structures.updateDetail(
        density,
        windowLight,
        camera.position,
        reflection,
        camera,
      );
      setVillageLampLight(model.scenery.container, windowLight);
      model.scenery.updateCulling(camera, shadow, coverRange, pixelHeight, casters);
      model.walls.updateCulling(camera, shadow, casters);
    }
  }, visibility.restore);
  const planWindow = () => {
    const snapshot = options.getSnapshot();
    const center = snapshot.window.find((e) => e.dx === 0 && e.dy === 0);
    if (!center) return;
    const sources = snapshot.window.map((entry) => {
      const locations = snapshot.locations.filter(
        (location) => location.sector === entry.sector,
      );
      const sourceKey = travelSectorKey(
        entry,
        snapshot.libraryVersion,
        options.lightLayout,
        locations,
      );
      return {
        dx: entry.dx,
        dy: entry.dy,
        source: { ...entry, locations, sourceKey },
      };
    });
    return { snapshot, center, sources };
  };
  const loadWindow = async (
    { snapshot, center, sources }: NonNullable<ReturnType<typeof planWindow>>,
    initial: boolean,
  ) => {
    const token = ++generation;
    for (const controller of pending) controller.abort();
    pending.clear();
    const windowController = new AbortController();
    pending.add(windowController);
    try {
      const {
        tiles: windowTiles,
        wallPlans,
        settlements,
      } = await generator.window(
        {
          logicalWidth: 1024,
          lightLayout: options.lightLayout,
          library: {
            version: snapshot.libraryVersion,
            terrains: snapshot.terrains,
            decorations: snapshot.decorations,
            mapAssets: snapshot.mapAssets,
          },
          entries: sources,
          nav: snapshot.nav,
        },
        windowController.signal,
      );
      if (disposed || token !== generation) return;
      const anchor =
        sectors.get(center.sector)?.model.container.position.clone() ?? new Vector3();
      const wanted = new Set(snapshot.window.map((e) => e.sector));
      for (const [id, entry] of sectors)
        if (!wanted.has(id)) {
          entry.controller.abort();
          entry.model.dispose();
          entry.markers.removeFromParent();
          sectors.delete(id);
        }
      // A crossing can move the player before the window recentres. Measure from
      // their tile to the nearest edge of each sector in the same units as the camera.
      const current =
        sources.find((s) => s.source.sector === snapshot.sector) ?? center;
      const { width, height } = center.map;
      const distance = ({ dx, dy }: (typeof sources)[number]) => {
        const x = (dx - current.dx) * width - snapshot.col - 0.5;
        const y = (dy - current.dy) * height - snapshot.row - 0.5;
        return Math.hypot(
          1.5 * Math.max(0, x, -x - width),
          Math.sqrt(3) * Math.max(0, y, -y - height),
        );
      };
      for (const id of grounds.keys()) if (!wanted.has(id)) grounds.delete(id);
      const layouts = [];
      let slice = performance.now();
      for (const source of sources.sort((a, b) => distance(a) - distance(b))) {
        const data = source.source,
          tiles = windowTiles.get(data.sector);
        if (tiles === undefined)
          throw new Error(`Sector ${data.sector} is not part of the requested window`);
        const wallPlan = wallPlans.get(data.sector);
        const groundKey = groundedSectorKey(data.sourceKey, wallPlan?.foundationKeys);
        const key = `${groundKey}:${tiles}`;
        const input = {
          tiles,
          globalTileType: data.globalTileType,
          settlement: settlements?.get(data.sector),
          wallPlan,
          data: {
            ...data,
            decorationAssets: snapshot.decorations,
            terrainRegistry: snapshot.terrains,
            mapAssets: snapshot.mapAssets,
          },
        };
        let layout = grounds.get(data.sector);
        if (layout?.key !== key) {
          layout = { key, ground: prepareWorldSectorGround(input) };
          grounds.set(data.sector, layout);
          if (!initial && performance.now() - slice > 5) {
            await new Promise<void>((resolve) => setTimeout(resolve, 0));
            if (disposed || token !== generation) return;
            slice = performance.now();
          }
        }
        layouts.push({ ...source, input, groundKey, ...layout });
      }
      const byOffset = new Map(
        layouts.map(({ dx, dy, ground }) => [getSectorTileKey(dx, dy), ground]),
      );
      const spanX = width * WORLD_HEX_RADIUS * 1.5;
      const spanZ = height * Math.sqrt(3) * WORLD_HEX_RADIUS;
      // Track real ground independently of prop readiness. Include unpublished
      // neighbours and the lag between a border crossing and its new window.
      const gaps = new Map<string, Box3>();
      const pole = polarDirection(center.sector);
      const first = byOffset
        .get(getSectorTileKey(0, 0))
        ?.grid.getHex({ col: 0, row: 0 });
      if (!first) throw new Error("Missing central terrain in the travel window");
      const origin = worldGroundPoint(first, first.width);
      const left = anchor.x + origin.x - 0.75 * WORLD_HEX_RADIUS;
      const south = anchor.z + origin.z + (Math.sqrt(3) * WORLD_HEX_RADIUS) / 4;
      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          if (pole && dy === pole) continue;
          const x = left + dx * spanX,
            z = south - dy * spanZ;
          gaps.set(
            getSectorTileKey(dx, dy),
            new Box3(
              new Vector3(x, -Infinity, z - spanZ),
              new Vector3(x + spanX, Infinity, z),
            ),
          );
        }
      }
      groundRadius = (target) => {
        // One neighbouring sector at every heading keeps the zoom steady
        // through a crossing. Leave room for the zigzag hex perimeter.
        if (!target) return Math.min(spanX, spanZ) - WORLD_HEX_RADIUS;
        let radius = Math.min(
          target.x - left + spanX,
          left + 2 * spanX - target.x,
          south + spanZ - target.z,
          target.z - south + 2 * spanZ,
        );
        for (const gap of gaps.values())
          radius = Math.min(radius, gap.distanceToPoint(target));
        return radius - WORLD_HEX_RADIUS;
      };
      // Share a single main-thread budget across concurrent builds. Network
      // waits in one sector must never hold up another sector's terrain.
      let work = Promise.resolve();
      const yieldToFrame = () => {
        work = work.then(async () => {
          if (disposed || token !== generation || performance.now() - slice < 5) return;
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
          slice = performance.now();
        });
        return work;
      };
      const batch = initial ? layouts.slice(0, 1) : layouts;
      const install = async (source: (typeof batch)[number]) => {
        if (disposed || token !== generation) return;
        const data = source.source;
        const seam = worldTerrainBorder(source.ground, width, height, (dx, dy) =>
          byOffset.get(getSectorTileKey(source.dx + dx, source.dy + dy)),
        );

        const position = new Vector3(
          anchor.x + source.dx * spanX,
          0,
          anchor.z - source.dy * spanZ,
        );
        const previous = sectors.get(data.sector);
        const offset = getSectorTileKey(source.dx, source.dy);
        if (previous) gaps.delete(offset);
        if (previous?.key === source.key && previous.seam === seam.revision) {
          placeTravelSector(previous.model.container, position, previous.bounds);
          previous.markers.position.copy(position);
          return;
        }
        // Transfer finished vertex buffers before allocating any scene resources.
        const direction = polarDirection(data.sector);
        const terrain = await generator.terrain(
          source.ground.grid,
          source.ground.roads,
          seam.border,
          {
            signal: windowController.signal,
            yieldToFrame: initial ? undefined : yieldToFrame,
            scenery:
              previous?.key === source.key || options.lightLayout
                ? undefined
                : {
                    sector: data.sector,
                    key: source.groundKey,
                    sites: source.ground.sites,
                  },
            cap: direction
              ? { direction, width, height, sector: data.sector }
              : undefined,
          },
        );
        if (disposed || token !== generation) return;
        if (previous?.key === source.key) {
          previous.model.replaceSurface(terrain);
          previous.seam = seam.revision;
          previous.bounds = placeTravelSector(previous.model.container, position);
          previous.markers.position.copy(position);
          game.invalidate();
          return;
        }
        const controller = new AbortController();
        pending.add(controller);
        const model = await createWorldSector({
          yieldToFrame: initial
            ? undefined
            : async () => {
                await yieldToFrame();
                controller.signal.throwIfAborted();
              },
          onTerrainReady:
            previous || initial
              ? undefined
              : (root) => {
                  root.position.copy(position);
                  game.scene.add(root);
                  gaps.delete(offset);
                  wake();
                },
          signal: controller.signal,
          lightLayout: options.lightLayout,
          ...source.input,
          ground: source.ground,
          terrain,
        }).finally(() => pending.delete(controller));
        if (disposed || token !== generation) {
          controller.abort();
          model.dispose();
          return;
        }
        previous?.controller.abort();
        previous?.model.dispose();
        previous?.markers.removeFromParent();
        gaps.delete(offset);
        // Freeze culling and shadow bounds in sector-local coordinates.
        const bounds = placeTravelSector(model.container, position);
        model.container.userData.sector = data.sector;
        const markers = new Group();
        markers.userData.sector = data.sector;
        markers.position.copy(position);
        for (const site of model.sites)
          if (!site.definition) {
            const marker = new Mesh(markerGeometry, markerMaterial);
            marker.position.set(site.point.x, site.point.y + 0.5, site.point.z);
            marker.userData.structureId = site.structureIds[0];
            marker.userData.structureIds = site.structureIds;
            markers.add(marker);
          }
        for (const location of data.locations) {
          // A loaded entrance owns picking. Only missing artwork needs a marker.
          if (
            model.scenery.container.children.some(
              (child) => child.userData.locationId === location.id,
            )
          )
            continue;
          const tile = model.grid.getHex({
            col: location.longitude,
            row: location.latitude,
          });
          if (!tile) continue;
          const p = worldGroundPoint(tile, tile.width),
            marker = new Mesh(markerGeometry, markerMaterial);
          marker.position.set(p.x, worldGroundHeight(tile) + 0.5, p.z);
          marker.userData.locationId = location.id;
          markers.add(marker);
        }
        if (!model.container.parent) game.scene.add(model.container);
        game.scene.add(markers);
        minimap.invalidate();
        if (
          game.quality === "high" ||
          game.renderer.extensions.has("KHR_parallel_shader_compile")
        )
          game.prepareSector(
            model.container,
            controller.signal,
            () => rate > AMBIENT_FRAME_RATE,
          );
        sectors.set(data.sector, {
          key: source.key,
          seam: seam.revision,
          biome: getBiomeFromTileType(data.globalTileType ?? 1),
          model,
          bounds,
          grid: model.grid,
          markers,
          controller,
        });
        // A crossing can make a neighbour active while its scenery is loading.
        const active = options.getSnapshot();
        if (data.sector === active.sector) {
          if (!previous) {
            const center =
              point(active.sector, active.col, active.row) ??
              new Box3().setFromObject(model.container).getCenter(new Vector3());
            // Frame a walkable neighbourhood, independent of the sector's total size.
            // The same local volume gives nearby characters readable scale and sharper shadows.
            game.fit(
              new Box3(
                new Vector3(center.x - 36, center.y, center.z - 36),
                new Vector3(center.x + 36, center.y + 5, center.z + 36),
              ),
              new Vector3(0, 40, 35),
            );
            game.camera.zoom = displayedZoom = preferredZoom;
            game.camera.updateProjectionMatrix();
            manualCamera = false;
          }
          actorSignature = [];
          options.onReady();
          wake();
        }
        game.invalidate();
        if (initial) {
          // The current sector is usable before independent neighbours finish loading.
          void requestWindowUpdate().catch(options.onError);
        }
      };
      await Promise.all(batch.map(install));
    } catch (error) {
      windowController.abort();
      if (!disposed && token === generation) throw error;
    } finally {
      pending.delete(windowController);
    }
  };
  // Presence and quest responses may arrive while neighbours are being built.
  // An unchanged window can await the same work without cancelling loaded art.
  let landscape: { key: string; ready: Promise<void> } | undefined;
  const updateWindow = async (initial = false) => {
    const plan = planWindow();
    if (!plan) return;
    if (initial) return loadWindow(plan, true);
    const key = JSON.stringify(
      plan.sources.map(({ dx, dy, source }) => [dx, dy, source.sourceKey]),
    );
    if (landscape?.key === key) return landscape.ready;
    const ready = loadWindow(plan, false);
    landscape = { key, ready };
    try {
      await ready;
    } catch (error) {
      if (landscape?.ready === ready) landscape = undefined;
      throw error;
    }
  };
  let windowRequest: Promise<void> | null = null;
  let currentSceneryReady: Promise<void> = Promise.resolve();
  const requestWindowUpdate = () => {
    // Presence, locations and a crossing's window arrive together; reconcile their latest snapshot once.
    windowRequest ??= new Promise<void>((resolve) => setTimeout(resolve, 50)).then(
      () => {
        windowRequest = null;
        return disposed ? undefined : updateWindow();
      },
    );
    currentSceneryReady = windowRequest;
    return windowRequest;
  };
  const down = new Map<
    number,
    { x: number; y: number; look: boolean; canTap: boolean }
  >();
  const mouseLook = (event: PointerEvent) =>
    event.pointerType === "mouse" && !!chase && !chase.clickToMove();
  const updateCursor = () => {
    game.canvas.style.cursor =
      down.size && chase
        ? "grabbing"
        : hovered?.actor || hovered?.structureId || hovered?.locationId
          ? "pointer"
          : chase && !chase.clickToMove()
            ? "grab"
            : "default";
  };
  // Once a pan or pinch starts, returning to the origin must not select a tile.
  let suppressTap = false;
  const pointerDown = (event: PointerEvent) => {
    const start = mapPointerStart(game.controls, event);
    if (!start) return;
    down.set(event.pointerId, { ...start, look: mouseLook(event) });
    updateCursor();
    if (down.size > 1) suppressTap = true;
  };
  const pointerEnd = (event: PointerEvent) => {
    const start = down.get(event.pointerId);
    down.delete(event.pointerId);
    if (
      start?.canTap &&
      event.type === "pointerup" &&
      !suppressTap &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) <
        mapTapRadius(start.look)
    ) {
      const snapshot = options.getSnapshot();
      if (snapshot.enabled) {
        // An interaction can still target a character, doorway or quest. Never
        // fall through to its ground tile if either end was a camera gesture.
        const hit = pick(event, !start.look && !mouseLook(event), snapshot);
        options.onActorHover(hit.actor?.key ?? null, event.pointerType);
        options.onTap(hit);
      }
    }
    if (!down.size && suppressTap) {
      suppressTap = false;
      lastHover = -Infinity;
      wake();
    }
    updateCursor();
  };
  const pointerMove = (event: PointerEvent) => {
    pointer = {
      clientX: event.clientX,
      clientY: event.clientY,
      pointerType: event.pointerType,
    };
    const start = down.get(event.pointerId);
    if (
      start &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) >=
        mapTapRadius(start.look)
    ) {
      suppressTap = true;
      manualCamera = true;
    }
    // Hover alone needs a trailing pick, but the scene can stay still until it is due.
    if (start || event.buttons) wake();
    else subscribeFrame();
  };
  const pointerLeave = () => {
    pointer = undefined;
    const hadTile = hovered?.tile;
    hovered = undefined;
    game.canvas.style.cursor = "default";
    if (hadTile && setRoute(options.getSnapshot())) game.invalidate();
    // Crossing into the action buttons keeps selection until the next canvas pick.
    actorHover = undefined;
    options.onHover(null, null, null);
    options.onActorHover(null, null);
  };
  const changed = () => {
    if (displayedZoom !== game.camera.zoom) {
      displayedZoom = preferredZoom = game.camera.zoom;
      if (zoomTimer) clearTimeout(zoomTimer);
      zoomTimer = setTimeout(() => options.onZoom(preferredZoom), 300);
    }
    wake();
  };
  let preferredZoom = options.initialZoom;
  let displayedZoom = preferredZoom;
  let zoomTimer: ReturnType<typeof setTimeout> | undefined;
  configureMapControls(game.controls);
  game.controls.minZoom = TRAVEL_MIN_ZOOM;
  game.controls.maxZoom = TRAVEL_MAX_ZOOM;
  const mapLabel =
    "Three-dimensional world map. Drag to pan, right-drag to rotate; scroll or pinch to zoom.";
  game.canvas.setAttribute("aria-label", mapLabel);
  const keyDown = (event: KeyboardEvent) => {
    if (isMapPanKey(game.controls, event)) manualCamera = true;
  };
  const drive = (event: KeyboardEvent) => {
    if (
      !chase ||
      paused ||
      !game.isActive() ||
      isTravelKeyBlocked(event) ||
      !options.getSnapshot().enabled
    )
      return;
    const key = event.key.toLowerCase();
    if (key === " ") {
      event.preventDefault();
      if (!event.repeat) jump();
      return;
    }
    if (key === "shift") {
      walker.key(key);
      return;
    }
    if (!["w", "a", "s", "d", "q", "e"].includes(key)) return;
    event.preventDefault();
    if (!event.repeat) {
      // Once steering starts, Space belongs to the map even after using a HUD button.
      game.canvas.focus({ preventScroll: true });
      walker.key(key);
    }
  };
  // The first drag can focus the canvas while WASD is already held.
  const focusIn = (event: FocusEvent) => {
    if (event.target !== game.canvas) walker.stop();
  };
  document.addEventListener("keydown", drive, true);
  window.addEventListener("keyup", walker.release);
  window.addEventListener("blur", walker.stop);
  document.addEventListener("visibilitychange", walker.stop);
  document.addEventListener("focusin", focusIn);
  game.controls.addEventListener("change", changed);
  game.canvas.addEventListener("keydown", keyDown);
  game.canvas.addEventListener("pointerdown", pointerDown);
  game.canvas.addEventListener("pointerup", pointerEnd);
  game.canvas.addEventListener("pointermove", pointerMove);
  game.canvas.addEventListener("pointerleave", pointerLeave);
  game.canvas.addEventListener("pointercancel", pointerEnd);
  document.addEventListener("visibilitychange", wake);
  motion.addEventListener("change", wake);
  const stopAnchors = options.anchors?.onWanted(wake);
  const stopViewport = watchTravelViewport(() => {
    game.resize();
    wake();
  });
  let lastInputs: unknown[] = [];
  const snapshotTimer = setInterval(() => {
    if (disposed || paused || !game.isActive()) return;
    const snapshot = options.getSnapshot();
    const next = [
      snapshot.actorRevision,
      snapshot.sector,
      snapshot.viewer,
      snapshot.col,
      snapshot.row,
      snapshot.enabled,
      snapshot.thirdPerson,
      snapshot.walkArea,
      snapshot.travelling,
      snapshot.showUsers,
      snapshot.hideBattleMarkers,
      snapshot.bracketFilter,
      snapshot.motionSteps,
      snapshot.cameraFocus,
      snapshot.huntSign,
      snapshot.quarry,
      snapshot.speaker,
      snapshot.unmarkedObjectiveIds,
      snapshot.resources,
      snapshot.pickup?.key,
      snapshot.weather,
      effects.sunlight || effects.dayNight || effects.weather
        ? Math.floor((snapshot.weatherTime ?? Date.now()) / 1000)
        : 0,
    ];
    if (
      next.some((value, index) => value !== lastInputs[index]) ||
      (!rate &&
        (motion.matches || !effects.spriteAnimations) &&
        actors.patrolChanged(snapshot.weatherTime ?? Date.now()))
    ) {
      lastInputs = next;
      wake();
    } else if (!rate && !dirty) {
      walker.shareFooting(snapshot, performance.now());
    }
  }, 100);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    generation++;
    if (previewSector !== undefined) options.onWindowPreview?.(undefined);
    unsubscribeFrame?.();
    unsubscribeFrame = undefined;
    clearInterval(snapshotTimer);
    if (zoomTimer) clearTimeout(zoomTimer);
    for (const controller of pending) controller.abort();
    for (const entry of sectors.values()) {
      entry.controller.abort();
      entry.model.dispose();
      entry.markers.removeFromParent();
    }
    sectors.clear();
    document.removeEventListener("keydown", drive, true);
    window.removeEventListener("keyup", walker.release);
    window.removeEventListener("blur", walker.stop);
    document.removeEventListener("visibilitychange", walker.stop);
    document.removeEventListener("focusin", focusIn);
    chase?.dispose();
    compass.dispose();
    lines.dispose();
    veil.dispose();
    actors.dispose();
    resources.dispose();
    weather.dispose();
    markerGeometry.dispose();
    markerMaterial.dispose();
    route.geometry.dispose();
    lineMaterial.dispose();
    stopAnchors?.();
    stopViewport();
    for (const [id] of options.anchors?.wanted() ?? [])
      options.anchors?.report(id, null);
    game.controls.removeEventListener("change", changed);
    document.removeEventListener("visibilitychange", wake);
    motion.removeEventListener("change", wake);
    game.canvas.removeEventListener("keydown", keyDown);
    game.canvas.removeEventListener("pointerdown", pointerDown);
    game.canvas.removeEventListener("pointerup", pointerEnd);
    game.canvas.removeEventListener("pointermove", pointerMove);
    game.canvas.removeEventListener("pointerleave", pointerLeave);
    game.canvas.removeEventListener("pointercancel", pointerEnd);
    options.signal.removeEventListener("abort", dispose);
    game.dispose();
  };
  options.signal.addEventListener("abort", dispose, { once: true });
  try {
    await updateWindow(true);
    options.signal.throwIfAborted();
    wake();
  } catch (error) {
    dispose();
    throw error;
  }
  return {
    dispose,
    sectors,
    setMinimap: (view: MinimapView | null) => {
      minimap.attach(view);
      if (view) wake();
    },
    setNorthMarker: (marker: HTMLSpanElement | null) => {
      northMarker = marker;
      placeNorth();
    },
    walker,
    jump,
    vault,
    routeFilter,
    walkPath,
    receiveFooting: (event: FootingEvent) => {
      if ((remote.get(event.userId)?.at ?? -Infinity) >= event.at) return;
      // Server timestamps order events. Play short arcs on the same monotonic
      // clock as routed movement, independent of profile clock skew.
      const { jump, ...point } = event;
      remote.set(
        event.userId,
        jump ? { ...point, jump: { receivedAt: performance.now(), ...jump } } : point,
      );
      // Filtered players keep their latest offset for the next roster sync.
      if (actors.records.has(`user:${event.userId}`)) wake();
    },
    forgetFooting: (id: string, cell?: TravelCell, movedAt?: number) => {
      const current = remote.get(id);
      if (!current) return;
      // A timed return to the same tile can arrive before the outbound move.
      if (cell && movedAt === undefined && sameTravelCell(current, cell)) return;
      // A stop can reach us before intermediate tiles of the same walk.
      if (
        cell?.sector === current.sector &&
        movedAt !== undefined &&
        current.at > movedAt
      )
        return;
      remote.delete(id);
      return current;
    },
    updateWindow: requestWindowUpdate,
    setPaused: (value: boolean) => {
      paused = value;
      game.setPaused(value);
      if (paused) {
        walker.stop();
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
      } else wake();
    },
    recenter: (faceLesson = false) => {
      if (faceLesson) framedLesson = undefined;
      manualCamera = false;
      wake();
    },
    reAnchor: () => {
      actorSignature = [];
      routeKey = "";
      route.visible = false;
      hovered = undefined;
      wake();
    },
    actorBounds: (key: string) => {
      const record = actors.records.get(key);
      return record?.root.visible
        ? projectBounds(new Box3().setFromObject(record.proxy))
        : null;
    },
    /** The current sector is installed only after its scenery owners have settled. */
    sceneryReady: () => currentSceneryReady,
    /** Test actual scene triangles along the camera ray, including instanced scenery. */
    /** Screen a short follow route from just behind the player's shoulder. */
    clearApproach: (
      sector: number,
      from: { x: number; y: number },
      to: { x: number; y: number },
      company = 0,
    ) => {
      const a = point(sector, from.x, from.y);
      const b = point(sector, to.x, to.y);
      if (!a || !b) return false;
      // Check the whole line of feet, including the space occupied by guests.
      if (company) {
        // Leave room to turn the group around the post if the camera switches shoulders.
        for (let i = 0; i < 4; i++) {
          const angle = (i * Math.PI) / 2;
          const at = {
            x: b.x + 1.65 * Math.cos(angle),
            z: b.z + 1.65 * Math.sin(angle),
          };
          if (solid(b, at) || wallTop(b, at) !== undefined) return false;
        }
        // The camera is free to orbit the speaker, even if the player is behind a wall.
        return true;
      }
      const subject = new Vector3(b.x, b.y + 1, b.z);
      const eye = new Vector3(a.x, a.y + 2, a.z).lerp(subject, -0.45);
      return cameraLimit(subject, eye, true) === 1;
    },
    isTileCovered: (
      sector: number,
      at: { x: number; y: number },
      check: "footing" | "sightline" = "sightline",
    ) => {
      const foot = point(sector, at.x, at.y);
      if (!foot) return false;
      // Story figures and their markers stand at the centre, even where a walker
      // would step aside to clear the edge of a building or a trunk.
      const offset = standingOffset({ sector, col: at.x, row: at.y });
      if (offset?.x || offset?.z) return true;
      if (check === "footing") return false;
      game.scene.updateMatrixWorld(true);
      game.camera.updateMatrixWorld(true);
      const obstacles = [...sectors.values()].flatMap((entry) => [
        entry.model.terrain.container,
        entry.model.structures.container,
        entry.model.scenery.container,
        entry.model.walls.container,
      ]);
      const ray = new Raycaster();
      // A narrow eave can cross the knees while leaving the feet and chest visible.
      return [0.1, 0.5, 0.9, 1.7].some((height) => {
        const target = new Vector3(foot.x, foot.y + height, foot.z);
        const projected = target.clone().project(screenCamera());
        ray.setFromCamera(new Vector2(projected.x, projected.y), screenCamera());
        ray.far = Math.max(
          0,
          target.clone().sub(ray.ray.origin).dot(ray.ray.direction) - 0.1,
        );
        return ray.intersectObjects(obstacles, true).length > 0;
      });
    },
  };
};

type Sector = {
  biome: ReturnType<typeof getBiomeFromTileType>;
  bounds: Box3;
  key: string;
  seam: string;
  model: Awaited<ReturnType<typeof createWorldSector>>;
  grid: Awaited<ReturnType<typeof createWorldSector>>["grid"];
  markers: Group;
  controller: AbortController;
};
