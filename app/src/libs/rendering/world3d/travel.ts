import {
  Box3,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Frustum,
  Group,
  Line,
  LineBasicMaterial,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  MOUSE,
  PointLight,
  Raycaster,
  type Scene,
  Sphere,
  TOUCH,
  Vector2,
  Vector3,
} from "three";
import type { MapAnchor } from "@/libs/mapAnchors";
import {
  AMBIENT_FRAME_RATE,
  MAX_FRAME_RATE,
  renderingFrames,
} from "@/libs/rendering/frameLoop";
import type {
  TravelPick,
  TravelSceneOptions,
  TravelSnapshot,
} from "@/libs/rendering/scenes/travel";
import { TRAVEL_MAX_ZOOM } from "@/libs/rendering/scenes/travel";
import { travelSectorKey } from "@/libs/rendering/scenes/travelData";
import {
  travelViewportHeight,
  watchTravelViewport,
} from "@/libs/rendering/scenes/travelViewport";
import { createSectorGenerator } from "@/libs/rendering/sectorGenerationClient";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import {
  createChaseCamera,
  createSectorWalker,
  createTravelCompass,
} from "@/libs/rendering/world3d/exploration";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { createWorldSector } from "@/libs/rendering/world3d/sector";
import { createSectorSky } from "@/libs/rendering/world3d/sky";
import {
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTravelActors } from "@/libs/rendering/world3d/travelActors";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import { getWorldWeather } from "@/libs/rendering/worldWeatherState";
import {
  clipFooting,
  type Footing,
  type FootingEvent,
  type SectorFooting,
} from "@/libs/sector-map/footing";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { planVillageWallWindow } from "@/libs/sector-map/village-walls";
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
      (options.mount.closest('[data-world-expanded="true"]')
        ? window.innerHeight
        : travelViewportHeight(options.mount, 300, 640, { hasRowBelow: true })),
  });
  let viewportHeight = 1;
  const remote = new Map<string, FootingEvent>();
  let chase: ReturnType<typeof createChaseCamera> | undefined;
  const screenCamera = () => chase?.camera ?? game.camera;
  const pixelsPerMetre = (point: { x: number; y: number; z: number }) => {
    const height = viewportHeight;
    if (!chase)
      return (height * game.camera.zoom) / (game.camera.top - game.camera.bottom);
    const camera = chase.camera;
    const distance = Math.hypot(
      camera.position.x - point.x,
      camera.position.y - point.y,
      camera.position.z - point.z,
    );
    return (
      height / (2 * Math.max(distance, 1) * Math.tan((camera.fov * Math.PI) / 360))
    );
  };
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
  const daylight = new Color("#c5deeb"),
    moonlight = new Color("#8fa6e4");
  let windowLight = 0;
  const streetLights = lightVillage(game.scene, options.signal);
  const pending = new Set<AbortController>();
  const effects = game.visualEffects;
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  const view = new Frustum(),
    viewMatrix = new Matrix4(),
    sphere = new Sphere(),
    projectionPoint = new Vector3(),
    focusPoint = new Vector3(),
    focusBounds = new Box3();
  const markerGeometry = new CylinderGeometry(0.25, 0.35, 1, 6);
  const markerMaterial = new MeshStandardMaterial({ color: "#b49851", roughness: 0.8 });
  const lineMaterial = new LineBasicMaterial({ color: "#67ead4", depthWrite: false });
  const route = new Line(new BufferGeometry(), lineMaterial);
  const compass = createTravelCompass();
  game.scene.add(route, compass.group);
  let disposed = false,
    paused = false,
    generation = 0,
    last = 0,
    lastSync = -Infinity;
  let unsubscribeFrame: (() => void) | undefined,
    presentedAt = -Infinity,
    rate = MAX_FRAME_RATE,
    dirty = true;
  let viewerId: string | undefined;
  let syncedCol: number | undefined, syncedRow: number | undefined;
  let manualCamera = false,
    actorSignature: unknown[] = [],
    hovered: TravelPick | undefined;
  let routeKey = "",
    pointer: { clientX: number; clientY: number; pointerType: string } | undefined;
  let actorHover: string | null = null;
  const groundPoint = (sector: number, x: number, y: number) => {
    const entry = sectors.get(sector),
      tile = entry?.model.grid.getHex({ col: x, row: y });
    if (!entry || !tile) return null;
    const at = worldGroundPoint(tile, tile.width);
    return {
      x: at.x + entry.model.container.position.x,
      y: worldGroundHeight(tile),
      z: at.z + entry.model.container.position.z,
    };
  };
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
  const stepRay = new Raycaster();
  const blocked = (from: SectorFooting, to: Footing) => {
    const base = groundPoint(from.sector, from.col, from.row);
    if (!base) return true;
    const x = base.x + from.x,
      z = base.z + from.z;
    stepRay.ray.origin.set(x, surface(x, z, base.y) + 0.9, z);
    stepRay.ray.direction.set(to.x - from.x, 0, to.z - from.z);
    stepRay.far = stepRay.ray.direction.length() + 0.25;
    stepRay.ray.direction.normalize();
    const target = { x: base.x + to.x, z: base.z + to.z };
    for (const { model } of sectors.values()) {
      if (
        model.structures.blocksStep(stepRay.ray.origin, target) ||
        model.scenery.trunks.blocksStep(stepRay.ray.origin, target) ||
        stepRay.intersectObject(model.walls.container, true).length
      )
        return true;
    }
    return false;
  };
  const walker = createSectorWalker(options, wake, blocked, ({ sector, col, row }) => {
    const ground = groundPoint(sector, col, row);
    const model = sectors.get(sector)?.model;
    if (ground && model)
      return model.scenery.trunks.standingOffset(
        ground,
        model.structures.standingOffset(ground),
      );
  });
  const detailDensity = (point: { x: number; y: number; z: number }) =>
    pixelsPerMetre(point) * (game.quality === "high" ? 1.24 : 1);
  // Retain window frames and railings across the street even on short displays.
  const structureDensity = (point: Vector3) =>
    detailDensity(point) * Math.max(1, 600 / viewportHeight);
  const actors = createWorldTravelActors({
    sources: options.sources,
    pixelsPerMetre: (point) =>
      detailDensity(point) * (game.quality === "low" ? 0.56 : 1),
    blocked,
    footing: (id) => (id === viewerId ? walker.point() : remote.get(id)),
    signal: options.signal,
    invalidate: () => {
      game.invalidate();
      wake();
    },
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
  const projectBounds = (bounds: Box3) => {
    if (bounds.isEmpty()) return null;
    const rect = game.canvas.getBoundingClientRect();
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
  /** Physical standing positions also drive speech, lessons and the conversation camera. */
  const anchorPose = (anchor: MapAnchor) => {
    if (anchor.kind !== "tile") {
      const record =
        anchor.kind === "actor"
          ? actors.records.get(anchor.key)
          : [...actors.records.values()].find((entry) => entry.placement.questId);
      if (!record) return null;
      return {
        foot: record.root.position,
        height: 1.9 * record.root.scale.y,
        tile: anchor.kind === "objective" ? record.placement.tile : undefined,
      };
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
  const reportAnchors = () => {
    const anchors = options.anchors;
    if (!anchors) return;
    const { width, height } = game.canvas.getBoundingClientRect();
    const project = (at: { x: number; y: number; z: number }) => {
      const p = new Vector3(at.x, at.y, at.z).project(screenCamera());
      return { x: ((p.x + 1) * width) / 2, y: ((1 - p.y) * height) / 2 };
    };
    for (const [id, { anchor }] of anchors.wanted()) {
      const pose = anchorPose(anchor);
      if (!pose) {
        anchors.report(id, null);
        continue;
      }
      const foot = project(pose.foot);
      const top = project({ ...pose.foot, y: pose.foot.y + pose.height });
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
        foot: foot.y,
        top: top.y,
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
  const pick = (event: { clientX: number; clientY: number }): TravelPick => {
    const ray = game.rayAt(event);
    game.scene.updateMatrixWorld(true);
    const proxies = [...actors.records.values()]
      .filter((record) => record.root.visible && (record.model || record.fallback))
      .map((record) => record.proxy);
    const roots = [...sectors.values()].flatMap((entry) => [
      entry.model.terrain.container,
      entry.model.structures.container,
      entry.model.scenery.container,
      entry.markers,
    ]);
    const hits = ray.intersectObjects([...proxies, ...roots], true);
    let tile: TravelPick["tile"] = null;
    const terrainHit = hits.find(
      (hit) => hit.object.name === "world-terrain" || hit.object.name === "world-water",
    );
    for (let node = terrainHit?.object; node; node = node.parent ?? undefined) {
      const sector = node.userData.sector as number | undefined;
      if (sector === undefined) continue;
      const hex = sectors.get(sector)?.model.terrain.pick(ray);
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
    const first = hits[0]?.object;
    const actor = first ? actors.hit(first) : null;
    let structureId: string | null = null,
      locationId: string | null = null;
    for (let node = first; node; node = node.parent ?? undefined) {
      structureId ??= node.userData.structureId ?? null;
      locationId ??= node.userData.locationId ?? null;
    }
    return { tile, actor, structureId, locationId };
  };
  const updateHover = () => {
    const snapshot = options.getSnapshot();
    hovered = pointer && snapshot.enabled ? pick(pointer) : undefined;
    options.onHover(
      hovered?.structureId ?? null,
      hovered?.locationId ?? null,
      pointer?.pointerType ?? null,
    );
    const key = hovered?.actor?.key ?? null;
    if (key !== actorHover) {
      actorHover = key;
      options.onActorHover(key, pointer?.pointerType ?? null);
    }
    game.canvas.style.cursor =
      hovered?.actor || hovered?.structureId || hovered?.locationId
        ? "pointer"
        : "default";
  };
  const setRoute = (snapshot: TravelSnapshot) => {
    const target =
      snapshot.routeTarget ??
      (hovered?.tile
        ? {
            sector: hovered.tile.sector,
            x: hovered.tile.hex.col,
            y: hovered.tile.hex.row,
          }
        : null);
    const key =
      snapshot.enabled && target
        ? `${snapshot.sector}:${snapshot.col},${snapshot.row}:${target.sector}:${target.x},${target.y}:${generation}`
        : "";
    if (key === routeKey) return;
    routeKey = key;
    const points: Vector3[] = [];
    const nav = snapshot.nav,
      from = snapshot.window.find((e) => e.sector === snapshot.sector),
      to = snapshot.window.find((e) => e.sector === target?.sector);
    const start = from && nav?.toUnified(from.dx, from.dy, snapshot.col, snapshot.row);
    const end = to && target && nav?.toUnified(to.dx, to.dy, target.x, target.y);
    const path =
      key && start && end ? nav?.pathFinder.getShortestPath(start, end) : null;
    if (path && nav)
      for (const hex of path) {
        const local = nav.fromUnified(hex),
          sector = nav.sectorAt(local.dx, local.dy),
          p = sector === undefined ? null : point(sector, local.col, local.row);
        if (p) points.push(new Vector3(p.x, p.y + 0.08, p.z));
      }
    route.geometry.dispose();
    route.geometry = new BufferGeometry().setFromPoints(points);
    route.visible = points.length > 1;
  };
  const tick = (now: number) => {
    if (disposed || paused || !game.isActive()) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      return;
    }
    if (!dirty && now - presentedAt < renderingFrames.minimumInterval(rate)) return;
    dirty = false;
    const startedAt = performance.now();
    try {
      const snapshot = options.getSnapshot(),
        entry = sectors.get(snapshot.sector);
      const delta = last ? Math.min(0.1, Math.max(0, (now - last) / 1000)) : 0;
      last = now;
      const reduced = motion.matches || !effects.spriteAnimations;
      viewerId = snapshot.viewer?.userId;
      viewportHeight =
        game.canvas.clientHeight || game.canvas.getBoundingClientRect().height;
      const switchedView = !!entry && !!snapshot.thirdPerson !== !!chase;
      if (snapshot.thirdPerson && !chase && entry) {
        chase = createChaseCamera(game.canvas, game.controls.getAzimuthalAngle(), wake);
        game.setPerspective(chase.camera);
        game.canvas.setAttribute(
          "aria-label",
          "Third-person travel. Drag to look around, scroll or pinch for an overhead view, use WASD or tap to move, hold Shift to sprint.",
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
      const driving = entry && walker.update(snapshot, now, delta, chase?.yaw() ?? 0);
      const camera = screenCamera();
      camera.updateMatrixWorld(true);
      view.setFromProjectionMatrix(
        viewMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
      );
      if (
        entry &&
        (now - lastSync >= 100 ||
          snapshot.col !== syncedCol ||
          snapshot.row !== syncedRow ||
          switchedView)
      ) {
        lastSync = now;
        syncedCol = snapshot.col;
        syncedRow = snapshot.row;
        const next = [
          snapshot.actorRevision,
          snapshot.sector,
          snapshot.viewer,
          snapshot.showUsers,
          snapshot.bracketFilter,
          snapshot.unmarkedObjectiveIds,
          effects.wildlife,
          entry.model.grid,
          snapshot.col,
          snapshot.row,
        ];
        if (next.some((value, index) => value !== actorSignature[index])) {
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
        if (chase && driving && pointer) pointerLeave();
        else updateHover();
        setRoute(snapshot);
      }
      const moving = actors.update(
        now,
        delta,
        reduced,
        snapshot.motionSteps,
        snapshot.weatherTime,
      );
      const viewer = actors.records.get(`user:${viewerId}`);
      const own =
        viewer?.root.position ?? point(snapshot.sector, snapshot.col, snapshot.row);
      const focus = snapshot.cameraFocus && anchorPose(snapshot.cameraFocus);
      let cameraMoving = switchedView;
      if (own && chase) {
        cameraMoving =
          chase.follow(
            own,
            now,
            () =>
              [...sectors.values()].flatMap(({ model }) => [
                model.terrain.container,
                model.structures.container,
                model.walls.container,
                model.scenery.trunks.obstacle,
                ...model.scenery.container.children.filter(
                  (child) => child.userData.locationId,
                ),
              ]),
            reduced,
          ) || switchedView;
        if (switchedView && viewer) viewer.yaw = chase.yaw() + Math.PI;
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
      reportAnchors();
      const target = chase?.target ?? game.controls.target;
      const sun = worldSunlight(effects.dayNight ? snapshot.lightDate : null);
      const climate =
        snapshot.weather ??
        getWorldWeather(
          getBiomeFromTileType(
            snapshot.window.find((region) => region.sector === snapshot.sector)
              ?.globalTileType ?? 1,
          ),
          snapshot.weatherTime ?? Number.NaN,
        );
      weather.update({
        frame: { now, delta, reducedMotion: motion.matches },
        weather: climate,
        quality: game.quality,
        breezy: effects.wind,
        camera,
        target,
        enabled: effects.weather,
        brightness: snapshot.brightness,
        sun,
        shadows: effects.shadows && effects.sunlight,
        pixelsPerMetre: pixelsPerMetre(target),
      });
      sky(
        chase?.camera,
        sun,
        effects.weather ? climate : undefined,
        motion.matches || !effects.wind ? 0 : now / 1000,
        game.quality,
      );
      const ambient = effects.dayNight ? snapshot.brightness : 1;
      // Sky fill keeps dark clothing readable when the directional light is below the horizon.
      const dark = effects.dayNight ? 1 - sun.day : 0;
      game.lighting.ambient.color.copy(daylight).lerp(moonlight, dark);
      game.lighting.ambient.intensity =
        (0.65 + ambient * 1.35) * weather.light.ambient * (1 - 0.36 * dark);
      windowLight = effects.localLights ? dark : 0;
      streetLights(
        sectors,
        target,
        effects.localLights && chase && game.quality !== "low" ? dark : 0,
      );
      game.lighting.sun.intensity = effects.sunlight
        ? (0.1 + sun.day * 2.9) * weather.light.sun
        : 0;
      game.lighting.sun.target.position.copy(target);
      game.lighting.sun.position
        .copy(target)
        // Logical north is -Z on the physical ground plane; elevation is Three's Y axis.
        .add(new Vector3(sun.x * 45, sun.z * 45, -sun.y * 45));
      game.setShadows(effects.shadows && effects.sunlight && sun.day > 0.02);
      const ambientMotion =
        weather.isMoving() ||
        (!reduced &&
          [...actors.records.values()].some(
            (record) =>
              record.root.visible &&
              (record.model ||
                record.placement.user?.npcWander ||
                record.placement.user?.npcWalk),
          ));
      // Interaction stays full-rate; slow ambient poses and weather share the decorative cadence.
      rate =
        driving || turn || moving || cameraMoving
          ? MAX_FRAME_RATE
          : ambientMotion
            ? AMBIENT_FRAME_RATE
            : 0;
      game.renderNow({ now, startedAt, rate });
      presentedAt = now;
      if (!rate) {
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
    if (disposed || paused || !game.isActive()) {
      unsubscribeFrame?.();
      unsubscribeFrame = undefined;
      return;
    }
    dirty = true;
    if (!unsubscribeFrame) {
      last = 0;
      unsubscribeFrame = renderingFrames.subscribe(tick);
    }
  }
  game.setOnChange(wake);
  game.setBeforeRender((camera, shadow) => {
    const coverRange = game.quality === "low" ? 20 : game.quality === "high" ? 58 : 34;
    for (const { model } of sectors.values()) {
      model.structures.updateDetail(structureDensity, windowLight);
      model.scenery.updateCulling(camera, shadow, coverRange);
    }
  });
  const updateWindow = async (initial = false) => {
    const token = ++generation,
      snapshot = options.getSnapshot();
    for (const controller of pending) controller.abort();
    pending.clear();
    try {
      const center = snapshot.window.find((e) => e.dx === 0 && e.dy === 0);
      if (!center) return;
      const wallPlans = planVillageWallWindow(
        snapshot.window.map((e) => ({
          sector: e.sector,
          dx: e.dx,
          dy: e.dy,
          map: e.map,
          structures: e.structures,
          villageType: e.villageType,
        })),
      );
      const sources = snapshot.window.map((entry) => ({
        dx: entry.dx,
        dy: entry.dy,
        sourceKey: travelSectorKey(
          entry,
          snapshot.libraryVersion,
          options.lightLayout,
          snapshot.locations.filter((l) => l.sector === entry.sector),
          wallPlans.get(entry.sector)?.foundationKeys,
        ),
        source: {
          ...entry,
          locations: snapshot.locations.filter((l) => l.sector === entry.sector),
        },
      }));
      const key = JSON.stringify(
        sources.map((e) => [e.source.sector, e.dx, e.dy, e.sourceKey]),
      );
      const keys = await generator.window({
        key,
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
      });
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
      for (const source of sources.sort((a, b) => distance(a) - distance(b))) {
        if (disposed || token !== generation) return;
        const data = source.source,
          resultKey = keys.get(data.sector),
          revision = `${source.sourceKey}:${resultKey?.inside}:${resultKey?.edge}`;
        const position = new Vector3(
          anchor.x + source.dx * center.map.width * WORLD_HEX_RADIUS * 1.5,
          0,
          anchor.z - source.dy * center.map.height * Math.sqrt(3) * WORLD_HEX_RADIUS,
        );
        const previous = sectors.get(data.sector);
        if (previous?.key === revision) {
          previous.model.container.position.copy(position);
          previous.markers.position.copy(position);
          continue;
        }
        const generated = await generator.sector({
          window: key,
          sector: data.sector,
          artKey: revision,
          edgeOnly: false,
        });
        if (disposed || token !== generation) return;
        const controller = new AbortController();
        pending.add(controller);
        const model = await createWorldSector({
          signal: controller.signal,
          compactScenery: true,
          lightLayout: options.lightLayout,
          tiles: generated.tiles,
          globalTileType: data.globalTileType,
          wallPlan: wallPlans.get(data.sector),
          data: {
            ...data,
            decorationAssets: snapshot.decorations,
            terrainRegistry: snapshot.terrains,
            mapAssets: snapshot.mapAssets,
          },
        }).finally(() => pending.delete(controller));
        if (disposed || token !== generation) {
          controller.abort();
          model.dispose();
          return;
        }
        previous?.controller.abort();
        previous?.model.dispose();
        previous?.markers.removeFromParent();
        model.container.position.copy(position);
        model.container.userData.sector = data.sector;
        const markers = new Group();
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
        game.scene.add(model.container, markers);
        sectors.set(data.sector, {
          key: revision,
          model,
          grid: model.grid,
          markers,
          controller,
        });
        if (data.sector === snapshot.sector) {
          if (!previous) {
            const center =
              point(snapshot.sector, snapshot.col, snapshot.row) ??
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
          return;
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    } catch (error) {
      if (!disposed && token === generation) throw error;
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
  const down = new Map<number, { x: number; y: number }>();
  // Once a pan or pinch starts, returning to the origin must not select a tile.
  const tapRadius = 6;
  let suppressTap = false;
  const pointerDown = (event: PointerEvent) => {
    if (event.pointerType !== "touch" && event.button !== 0) return;
    down.set(event.pointerId, { x: event.clientX, y: event.clientY });
    if (down.size > 1) suppressTap = true;
  };
  const pointerUp = (event: PointerEvent) => {
    const start = down.get(event.pointerId);
    down.delete(event.pointerId);
    if (
      start &&
      !suppressTap &&
      Math.hypot(event.clientX - start.x, event.clientY - start.y) < tapRadius &&
      options.getSnapshot().enabled
    ) {
      const hit = pick(event);
      options.onActorHover(hit.actor?.key ?? null, event.pointerType);
      options.onTap(hit, { x: event.clientX, y: event.clientY });
    }
    if (!down.size) suppressTap = false;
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
      Math.hypot(event.clientX - start.x, event.clientY - start.y) >= tapRadius
    ) {
      suppressTap = true;
      manualCamera = true;
    }
    wake();
  };
  const pointerLeave = () => {
    pointer = undefined;
    actorHover = null;
    options.onHover(null, null, null);
    options.onActorHover(null, null);
  };
  const pointerCancel = (event: PointerEvent) => {
    down.delete(event.pointerId);
    if (!down.size) suppressTap = false;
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
  game.controls.mouseButtons.LEFT = MOUSE.PAN;
  game.controls.mouseButtons.RIGHT = MOUSE.ROTATE;
  game.controls.touches.ONE = TOUCH.PAN;
  game.controls.touches.TWO = TOUCH.DOLLY_PAN;
  game.controls.screenSpacePanning = false;
  game.controls.minZoom = 0.8;
  game.controls.maxZoom = TRAVEL_MAX_ZOOM;
  const mapLabel =
    "Three-dimensional world map. Drag to pan, right-drag to rotate; scroll or pinch to zoom.";
  game.canvas.setAttribute("aria-label", mapLabel);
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
    if (key === "shift") {
      walker.key(key);
      return;
    }
    if (!["w", "a", "s", "d", "q", "e"].includes(key)) return;
    event.preventDefault();
    walker.key(key);
  };
  document.addEventListener("keydown", drive, true);
  window.addEventListener("keyup", walker.release);
  window.addEventListener("blur", walker.stop);
  document.addEventListener("visibilitychange", walker.stop);
  document.addEventListener("focusin", walker.stop);
  game.controls.addEventListener("change", changed);
  game.canvas.addEventListener("pointerdown", pointerDown);
  game.canvas.addEventListener("pointerup", pointerUp);
  game.canvas.addEventListener("pointermove", pointerMove);
  game.canvas.addEventListener("pointerleave", pointerLeave);
  game.canvas.addEventListener("pointercancel", pointerCancel);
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
      snapshot.travelling,
      snapshot.showUsers,
      snapshot.bracketFilter,
      snapshot.motionSteps,
      snapshot.cameraFocus,
      snapshot.unmarkedObjectiveIds,
      snapshot.weather,
      effects.sunlight || effects.dayNight || effects.weather
        ? Math.floor((snapshot.weatherTime ?? Date.now()) / 1000)
        : 0,
    ];
    if (next.some((value, index) => value !== lastInputs[index])) {
      lastInputs = next;
      wake();
    }
  }, 100);
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    generation++;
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
    document.removeEventListener("focusin", walker.stop);
    chase?.dispose();
    compass.dispose();
    actors.dispose();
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
    game.canvas.removeEventListener("pointerdown", pointerDown);
    game.canvas.removeEventListener("pointerup", pointerUp);
    game.canvas.removeEventListener("pointermove", pointerMove);
    game.canvas.removeEventListener("pointerleave", pointerLeave);
    game.canvas.removeEventListener("pointercancel", pointerCancel);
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
    walker,
    receiveFooting: (event: FootingEvent) => {
      if ((remote.get(event.userId)?.at ?? -Infinity) >= event.at) return;
      remote.set(event.userId, event);
      wake();
    },
    forgetFooting: (id: string, sector: number, col: number, row: number) => {
      const current = remote.get(id);
      if (
        current &&
        (sector !== current.sector || col !== current.col || row !== current.row)
      )
        remote.delete(id);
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
    fit: game.resize,
    setBackground: (_map: NormalizedSectorMap) => {
      actorSignature = [];
      wake();
    },
    resetCamera: () => {
      const viewer = actors.records.get(`user:${viewerId}`);
      chase?.reset((viewer?.yaw ?? Math.PI) + Math.PI);
    },
    recenter: () => {
      manualCamera = false;
      wake();
    },
    clearHighlights: () => {
      routeKey = "";
      route.visible = false;
      hovered = undefined;
      game.invalidate();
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
    isTileCovered: (sector: number, at: { x: number; y: number }) => {
      const foot = point(sector, at.x, at.y);
      if (!foot) return false;
      game.scene.updateMatrixWorld(true);
      game.camera.updateMatrixWorld(true);
      const obstacles = [...sectors.values()].flatMap((entry) => [
        entry.model.terrain.container,
        entry.model.structures.container,
        entry.model.scenery.container,
        entry.model.walls.container,
      ]);
      const ray = new Raycaster();
      // A low roof edge can hide the feet while leaving the torso clear, or the reverse.
      return [0.1, 0.9, 1.7].some((height) => {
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
    structureBounds: (id: string) => {
      for (const entry of sectors.values()) {
        let found: Group | Mesh | undefined;
        entry.model.structures.container.traverse((o) => {
          if (o.userData.structureIds?.includes(id)) found = o as Group;
        });
        entry.markers.traverse((o) => {
          if (o.userData.structureIds?.includes(id)) found = o as Mesh;
        });
        if (found) return projectBounds(new Box3().setFromObject(found));
      }
      return null;
    },
  };
};

type Sector = {
  key: string;
  model: Awaited<ReturnType<typeof createWorldSector>>;
  grid: Awaited<ReturnType<typeof createWorldSector>>["grid"];
  markers: Group;
  controller: AbortController;
};

// Limit local light evaluation to nearby lamps, independent of village size.
const lightVillage = (scene: Scene, signal: AbortSignal) => {
  const lights = [new PointLight(0xffad52, 0, 6, 2), new PointLight(0xffb965, 0, 6, 2)];
  const point = new Vector3();
  for (const light of lights) light.visible = false;
  scene.add(...lights);
  signal.addEventListener(
    "abort",
    () => {
      for (const light of lights) {
        light.removeFromParent();
        light.dispose();
      }
    },
    { once: true },
  );
  return (sectors: ReadonlyMap<number, Sector>, target: Vector3, night: number) => {
    for (const light of lights) light.visible = night > 0;
    if (!night) return;
    const [first, second] = lights;
    if (!first || !second) return;
    let near = 100,
      far = 100;
    for (const { model } of sectors.values()) {
      for (const local of model.scenery.lanterns) {
        point.copy(local).add(model.container.position);
        const d = point.distanceToSquared(target);
        if (d >= far) continue;
        if (d < near) {
          second.position.copy(first.position);
          far = near;
          first.position.copy(point);
          near = d;
        } else {
          second.position.copy(point);
          far = d;
        }
      }
    }
    first.intensity = night * 6.4 * Math.min(1, (100 - near) / 50);
    second.intensity = night * 6.4 * Math.min(1, (100 - far) / 50);
  };
};
