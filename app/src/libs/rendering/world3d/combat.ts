import alea from "alea";
import { Box3, Color, FogExp2, MathUtils, Mesh, MOUSE, TOUCH, Vector3 } from "three";
import { TRAVEL_SFX_URL } from "@/drizzle/constants";
import { actionPointsAfterAction, calcActiveUser } from "@/libs/combat/actions";
import { COMBAT_SECONDS } from "@/libs/combat/constants";
import { stillInBattle } from "@/libs/combat/inBattle";
import { combatHits, type HitSeverity } from "@/libs/combat/playback";
import { getTurnControl } from "@/libs/combat/turn";
import { getWorldCycleBrightness } from "@/libs/dayNight";
import { hexGridHeightRatio, stackedHexWidths, type TerrainHex } from "@/libs/hexgrid";
import { getBackgroundColor } from "@/libs/rendering/biomes";
import { createCombatEffectSync } from "@/libs/rendering/combatEffectPlan";
import { combatHighlightPlan } from "@/libs/rendering/combatHighlights";
import { hoveredCombatant, nextCombatHoverCursor } from "@/libs/rendering/combatHover";
import {
  combatKnockouts,
  combatStrikeAnnouncement,
  STRIKE_ANNOUNCEMENT_LEAD_MS,
} from "@/libs/rendering/combatPresentation";
import { findTransformation } from "@/libs/rendering/combatTransformation";
import {
  AMBIENT_FRAME_RATE,
  renderingFrames,
  STILL_FRAME_RATE,
} from "@/libs/rendering/frameLoop";
import type {
  CombatHover,
  CombatPresented,
  CombatSceneOptions,
  CombatSceneSnapshot,
} from "@/libs/rendering/scenes/combat";
import { createCombatPlayback } from "@/libs/rendering/scenes/combatPlayback";
import {
  activityDockTop,
  watchTravelViewport,
} from "@/libs/rendering/scenes/travelViewport";
import { generateFieldTerrain } from "@/libs/rendering/sectorGenerationClient";
import { reportRendererFailure } from "@/libs/rendering/telemetry";
import { createWorldCombatActors } from "@/libs/rendering/world3d/combatActors";
import { createWorldCombatEffects } from "@/libs/rendering/world3d/combatEffects";
import { createWorldCombatFeedback } from "@/libs/rendering/world3d/combatFeedback";
import { createWorldCombatPresentation } from "@/libs/rendering/world3d/combatPresentation";
import {
  createWorldCombatTerrain,
  prepareCombatScenery,
  prepareWorldCombatTerrain,
} from "@/libs/rendering/world3d/combatTerrain";
import { createWorldCombatTransformation } from "@/libs/rendering/world3d/combatTransformation";
import {
  createChaseCamera,
  travelPixelsPerMetre,
} from "@/libs/rendering/world3d/exploration";
import {
  configureMapControls,
  isMapPanKey,
  mapPointerStart,
  mapTapRadius,
} from "@/libs/rendering/world3d/mapControls";
import {
  lightOutdoorScene,
  outdoorSunlight,
  prepareOutdoorLight,
} from "@/libs/rendering/world3d/outdoorLight";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { instanceWorldScenery, sceneryRange } from "@/libs/rendering/world3d/scenery";
import { createSectorSky } from "@/libs/rendering/world3d/sky";
import {
  buildWorldTerrain,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldWeather3d } from "@/libs/rendering/world3d/weather";
import { landscapeClimate } from "@/libs/rendering/world3d/winterLandscape";
import { getWorldWeather } from "@/libs/rendering/worldWeatherState";

const MAX_STEP_MS = 100;

/** Present battle snapshots on physical terrain; the shared playback queue remains authoritative for visual action timing. */
export const createWorldCombatScene = async (options: CombatSceneOptions) => {
  options.signal.throwIfAborted();
  const owner = new AbortController();
  const initial = options.getSnapshot();
  const fieldHeight = (width: number) =>
    width * hexGridHeightRatio(initial.battle.width, initial.battle.height);
  const captureWidth = options.viewport
    ? options.viewport.width * (options.viewport.magnify ?? 1)
    : undefined;
  const frameFighters = options.initialZoom === null;
  const data = prepareWorldCombatTerrain(
    initial.battle,
    alea(options.seed ?? initial.battle.id),
    options.lightLayout,
    options.fillViewport,
  );
  const opening = frameFighters
    ? formationAngle(
        initial,
        data.grid,
        options.fillViewport ? options.mount : undefined,
      )
    : new Vector3(0, 40, 35);
  // Keep small boards synchronous. On a viewport-sized field, place fighters
  // while the worker builds the surrounding ground, before owning a WebGL context.
  const lesson =
    initial.battle.extraState.combatLesson || initial.battle.extraState.tutorialGuided;
  const place = () =>
    prepareCombatScenery(data, opening, lesson ? initial.battle.usersState : undefined);
  const [buffers, { layout, positions }] = options.fillViewport
    ? await Promise.all([
        generateFieldTerrain(data.surface, options.signal),
        Promise.resolve().then(place),
      ])
    : ([buildWorldTerrain(data.surface), place()] as const);
  options.signal.throwIfAborted();
  const game = createWorldScene({
    ...options,
    stencil: true,
    worldBattle: frameFighters,
    surface: options.surface ?? "combat",
    signal: owner.signal,
    width: captureWidth,
    height: options.fillViewport
      ? () => Math.max(1, options.mount.clientHeight)
      : fieldHeight,
  });
  let cleanup = () => {
    owner.abort();
    game.dispose();
  };
  try {
    const terrain = createWorldCombatTerrain(data, buffers);
    cleanup = () => {
      terrain.dispose();
      owner.abort();
      game.dispose();
    };
    const preferences = game.visualEffects;
    const landscape = frameFighters ? landscapeClimate(data.grid) : undefined;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    let disposed = false,
      dirty = true,
      seeking = false,
      capturing = false;
    let clock = 0,
      lastAt = 0,
      lastFrameAt = -Infinity,
      moving = false;
    let unsubscribeFrame: (() => void) | undefined;
    let previous: CombatSceneSnapshot | undefined;
    let presented: CombatPresented = { battle: initial.battle };
    let effectsKnown = false,
      effectsShown = false,
      effectsReady: Promise<void> = Promise.resolve();
    let settleEffects: () => void = () => {};
    const firstEffects = new Promise<void>((resolve) => {
      settleEffects = resolve;
    });
    const playback = createCombatPlayback(initial.battle, {
      announce: (frame, now) => {
        if (combatKnockouts(presented.battle, playback.presented()).length) return 0;
        const event = combatStrikeAnnouncement(
          frame,
          options.getSnapshot().presentationAction,
        );
        return event && presentation.show([event], now)
          ? STRIKE_ANNOUNCEMENT_LEAD_MS
          : 0;
      },
    });
    const optionalFailure = (error: unknown) =>
      reportRendererFailure(error, {
        surface: options.surface ?? "combat",
        phase: "init",
      });
    const playSound = (id: string, gain = 1) => {
      const snapshot = options.getSnapshot();
      const sound = snapshot.assets.find((asset) => asset.id === id);
      if (snapshot.active && snapshot.sound && sound?.url)
        options.play(sound.url, snapshot.volume * gain);
    };
    // Detached previews have no layout box. Keep magnification in logical pixels
    // so model detail accounts for the drawing buffer density only once.
    const captureSize =
      captureWidth === undefined
        ? undefined
        : { width: captureWidth, height: fieldHeight(captureWidth) };
    const measureViewport = () => {
      const rect = game.canvas.getBoundingClientRect();
      return captureSize && (!rect.width || !rect.height) ? captureSize : rect;
    };
    // Only a viewport with surrounding terrain has room for street-level views.
    const chase =
      frameFighters && options.fillViewport
        ? createChaseCamera(
            game.canvas,
            Math.atan2(opening.x, opening.z),
            wake,
            undefined,
            {
              pan: true,
              groundRadius: () => data.cameraMargin,
            },
          )
        : undefined;
    if (chase) owner.signal.addEventListener("abort", chase.dispose, { once: true });
    const view = chase?.camera ?? game.camera;
    const orbit = chase?.orbit ?? game.controls;
    const boom = chase?.orbit.object ?? game.camera;
    const pixelsPerMetre = () =>
      chase
        ? travelPixelsPerMetre(view, viewport.height, orbit.target)
        : (viewport.height * game.camera.zoom) / (game.camera.top - game.camera.bottom);
    const actors = createWorldCombatActors({
      positions,
      camera: view,
      modelCeiling: () => game.detail.models,
      modelPixelRatio: () => game.modelPixelRatio,
      sources: options.sources,
      fittedFighters: options.fittedFighters,
      pixelsPerMetre,
      grid: data.grid,
      signal: owner.signal,
      invalidate: wake,
      onStep: (clip) => {
        const { active, sound, volume } = options.getSnapshot();
        if (active && sound && volume > 0 && !document.hidden)
          options.play(TRAVEL_SFX_URL, volume * clip.volume, clip);
      },
      onError: optionalFailure,
    });
    const effects = createWorldCombatEffects({
      grid: data.grid,
      signal: owner.signal,
      invalidate: wake,
      onError: optionalFailure,
      play: options.play,
      position: actors.position,
      projectileOrigin: actors.projectileOrigin,
    });
    const feedback = createWorldCombatFeedback({
      meterHeightPixels: actors.meterHeightPixels,
      signal: owner.signal,
      invalidate: wake,
      onError: optionalFailure,
    });
    game.scene.add(
      terrain.container,
      actors.container,
      effects.container,
      feedback.container,
    );
    const bounds = new Box3().setFromObject(
      options.fillViewport ? terrain.board : terrain.container,
    );
    game.fit(bounds, opening);
    let autoFrame = frameFighters,
      framed = false;
    game.camera.zoom = Math.max(MIN_COMBAT_ZOOM, Math.min(3, options.initialZoom ?? 1));
    game.camera.updateProjectionMatrix();
    const fieldCentre = game.controls.target.clone();
    const background = getBackgroundColor(initial.battle.background).color;
    const clearSky = new Color(background),
      moonSky = new Color("#253859"),
      sky = clearSky.clone();
    game.scene.background = sky;
    const horizon = chase && createSectorSky(game.scene, owner.signal);
    // Blend the distant scenery into the sky at low orbit angles.
    const haze = new FogExp2(background, 0);
    game.scene.fog = haze;
    const weather = createWorldWeather3d({
      scene: game.scene,
      signal: owner.signal,
      lightLayout: options.lightLayout,
      invalidate: wake,
      onError: optionalFailure,
    });
    const point = (tile: TerrainHex) => {
      const at = worldGroundPoint(tile, tile.width);
      return new Vector3(at.x, worldGroundHeight(tile), at.z);
    };
    if (options.focus) {
      // Preview focus arrives in its logical pixel grid, before magnification or physical projection.
      const units =
        (4 * stackedHexWidths(initial.battle.width)) /
        Math.max(1, options.viewport?.width ?? options.mount.clientWidth);
      const tile = data.grid.pointToHex(
        { x: options.focus.x * units, y: options.focus.y * units },
        { allowOutside: false },
      );
      if (tile) {
        const shift = point(tile).sub(game.controls.target);
        game.controls.target.add(shift);
        game.camera.position.add(shift);
      }
    }
    game.controls.enabled = options.interactive !== false;
    configureMapControls(game.controls);
    // Primary taps select hexes. One finger pans, two orbit and pinch.
    game.controls.mouseButtons.MIDDLE = MOUSE.ROTATE;
    game.controls.touches.TWO = TOUCH.DOLLY_ROTATE;
    const resetOrbit = () => {
      if (!chase) return;
      orbit.target.copy(fieldCentre);
      boom.position.copy(opening).setLength(12).add(fieldCentre);
      orbit.update();
      chase.follow(orbit.target, performance.now(), undefined, true);
    };
    if (chase) {
      game.setPerspective(chase.camera);
      chase.setEnabled(options.interactive !== false);
    }
    game.controls.minZoom = Math.min(1, game.camera.zoom);
    game.controls.maxZoom = frameFighters ? 5 : 3;
    game.canvas.setAttribute(
      "aria-label",
      chase && !initial.userId
        ? "Three-dimensional battle replay. Drag or use Q and E to rotate. Right-drag or use arrows to pan. Scroll or pinch to zoom."
        : chase
          ? "Three-dimensional battlefield. Select an action, then a hex. Drag to rotate, right-drag or use arrows to pan. Unassigned Q and E keys rotate. Scroll or pinch to zoom."
          : initial.recordedVersion !== undefined
            ? "Three-dimensional battle replay. Drag to pan, right or middle drag to orbit. Scroll or pinch to zoom."
            : "Three-dimensional battlefield. Select an action, then a hex. Drag to pan, right or middle drag to orbit. Arrow keys pan, Shift + arrows rotate. Scroll or pinch to zoom.",
    );
    game.canvas.style.touchAction = options.interactive === false ? "auto" : "none";
    const overlay = document.createElement("div");
    overlay.setAttribute("aria-hidden", "true");
    overlay.style.cssText =
      "position:absolute;inset:0;pointer-events:none;overflow:hidden";
    const priorPosition = options.mount.style.position;
    const ownsPosition = getComputedStyle(options.mount).position === "static";
    if (ownsPosition) options.mount.style.position = "relative";
    options.mount.appendChild(overlay);
    const presentation = createWorldCombatPresentation(overlay);
    const transformation = createWorldCombatTransformation({
      overlay,
      signal: owner.signal,
      position: actors.position,
      transform: actors.transform,
      sounds: playSound,
    });
    game.scene.add(transformation.container);
    cleanup = () => {
      overlay.remove();
      terrain.dispose();
      owner.abort();
      game.dispose();
      options.mount.style.position = priorPosition;
    };
    const labels = new Map<TerrainHex, HTMLSpanElement>();
    let scenery: Awaited<ReturnType<typeof instanceWorldScenery>> | undefined;
    let sceneryReady: Promise<void> = Promise.resolve();
    game.setBeforeRender((camera, shadow) => {
      scenery?.updateCulling(
        camera,
        shadow,
        sceneryRange(game.detail.scenery),
        game.canvas.height,
      );
    });
    let pointer: { clientX: number; clientY: number } | undefined;
    const pointers = new Map<number, { x: number; y: number; canTap: boolean }>();
    let multi = false,
      dragging = false,
      manualCamera = false;
    let hoverKey = "",
      highlightInputs: unknown[] = [],
      desiredCursor: "pointer" | "default" = "default";
    let publishedZoom = game.camera.zoom;
    let fittedDistance = 1;
    let followed = "";
    let cameraTurn = 0;
    const announcementOccupants: { top: number; bottom: number }[] = [];
    const shake = new Vector3(),
      right = new Vector3(),
      up = new Vector3();
    const towardEye = new Vector3();
    const projectedBounds = new Box3();
    const halfField = bounds.getSize(new Vector3()).multiplyScalar(0.5);
    const pan = new Vector3();
    const clampPan = () => {
      if (chase) {
        // The pivot is at torso height, above the ground-only board bounds.
        pan.copy(orbit.target).clamp(bounds.min, bounds.max).sub(orbit.target).setY(0);
        orbit.target.add(pan);
        boom.position.add(pan);
        return;
      }
      const { camera, controls } = game;
      const { min, max } = projectedBounds
        .copy(bounds)
        .applyMatrix4(camera.matrixWorldInverse);
      const limitX = Math.max(
        0,
        (max.x - min.x - (camera.right - camera.left) / camera.zoom) / 2,
      );
      const limitY = Math.max(
        0,
        (max.y - min.y - (camera.top - camera.bottom) / camera.zoom) / 2,
      );
      pan.subVectors(controls.target, fieldCentre);
      const x = MathUtils.clamp(pan.dot(right), -limitX, limitX);
      const y = MathUtils.clamp(pan.dot(up), -limitY, limitY);
      // OrbitControls pans on the ground. Recover its horizontal pivot from the
      // two screen axes so repeated vertical drags cannot creep along the view ray.
      pan.crossVectors(camera.up, right);
      pan.multiplyScalar(y / pan.dot(up)).addScaledVector(right, x);
      // A rotated battlefield leaves empty corners in its projected bounding box.
      pan.divideScalar(
        Math.max(1, Math.abs(pan.x) / halfField.x, Math.abs(pan.z) / halfField.z),
      );
      pan.add(fieldCentre).sub(controls.target);
      controls.target.add(pan);
      camera.position.add(pan);
    };
    let viewport = measureViewport();
    let lessonInset = 0;
    // Measure the dock only on layout changes. A full-window lesson can cover the near fighter.
    const fitLesson = () => {
      const field = game.canvas.getBoundingClientRect();
      const top = activityDockTop(field, field.top);
      lessonInset = top === null ? 0 : field.bottom - top + 12;
      wake();
    };
    const project = (at: Vector3) => {
      const width = viewport.width || game.canvas.width;
      const height = viewport.height || game.canvas.height;
      const p = at.clone().project(view);
      return {
        x: ((p.x + 1) * width) / 2,
        y: ((1 - p.y) * height) / 2,
        depth: p.z,
      };
    };
    // Keep portrait framing stable as roster cards expand and collapse.
    const battleTopInset = (snapshot: CombatSceneSnapshot) =>
      (snapshot.presentationTopInset ?? 0) +
      (options.fillViewport && snapshot.userId && viewport.width < viewport.height
        ? 90
        : 0);
    // Cards can sit beside or below the clock. Only announcements need to
    // clear the full height of both teams, including expanded fighter details.
    let teams = new Set<HTMLElement>();
    let teamInset = 0,
      measuredBottom: number | undefined,
      measuredHeader: number | undefined;
    const fitTeams = () => {
      if (!teamObserver) return;
      // Full window mounts and removes the replay teams around the same field.
      const current = new Set(
        options.mount
          .closest(".world-battle")
          ?.querySelectorAll<HTMLElement>(".battle-team"),
      );
      for (const team of teams) if (!current.has(team)) teamObserver.unobserve(team);
      // Leave one compact announcement and clearance on both sides. Apply both
      // scroll limits before reading the visible card heights.
      const bottom = `${(measuredBottom ?? 0) + 40}px`;
      for (const team of current) {
        if (!teams.has(team)) teamObserver.observe(team);
        if (team.style.getPropertyValue("--team-bottom") !== bottom)
          team.style.setProperty("--team-bottom", bottom);
      }
      teamInset = 0;
      for (const team of current) {
        const height = team.offsetHeight;
        if (height) teamInset = Math.max(teamInset, team.offsetTop + height + 6);
      }
      teams = current;
    };
    const teamObserver = options.fillViewport
      ? new ResizeObserver(fitTeams)
      : undefined;
    if (teamObserver) {
      teamObserver.observe(options.mount);
      owner.signal.addEventListener("abort", () => teamObserver.disconnect(), {
        once: true,
      });
    }
    // Use the standing positions so lunges, recoil and camera shake never steer the view.
    const frameFormation = (
      destination: Vector3,
      snapshot: CombatSceneSnapshot,
      blend: number,
    ) => {
      const { camera } = game;
      if (!viewport.height || !viewport.width) return;
      right.setFromMatrixColumn(view.matrixWorld, 0);
      up.setFromMatrixColumn(view.matrixWorld, 1);
      towardEye.setFromMatrixColumn(view.matrixWorld, 2);
      let nearest = -Infinity,
        farthest = Infinity;
      let minX = Infinity,
        minY = Infinity,
        maxY = -Infinity,
        maxX = -Infinity;
      for (const actor of actors.records.values()) {
        if (!actor.root.visible || !actor.hud.visible) continue;
        const radius = Math.max(1, actor.modelRadius) * actor.art.scale.x;
        const foot = actor.root.position,
          x = foot.dot(right),
          y = foot.dot(up);
        const crown = actor.head.dot(up) - actor.art.position.dot(up);
        if (chase) {
          nearest = Math.max(
            nearest,
            foot.dot(towardEye) + radius,
            actor.head.dot(towardEye) - actor.art.position.dot(towardEye),
          );
          farthest = Math.min(farthest, foot.dot(towardEye) - radius);
        }
        minX = Math.min(minX, x - radius);
        maxX = Math.max(maxX, x + radius);
        minY = Math.min(minY, y - radius);
        maxY = Math.max(maxY, crown, y + radius);
      }
      if (!Number.isFinite(minX)) return;
      // A lesson may mark an empty retreat hex outside the current formation.
      if (options.anchors)
        for (const { anchor } of options.anchors.wanted().values()) {
          if (anchor.kind !== "tile") continue;
          const tile = data.grid.getHex({ col: anchor.x, row: anchor.y });
          if (!tile) continue;
          const centre = point(tile);
          const x = centre.dot(right),
            y = centre.dot(up);
          if (chase) {
            nearest = Math.max(nearest, centre.dot(towardEye) + WORLD_HEX_RADIUS);
            farthest = Math.min(farthest, centre.dot(towardEye) - WORLD_HEX_RADIUS);
          }
          minX = Math.min(minX, x - WORLD_HEX_RADIUS);
          maxX = Math.max(maxX, x + WORLD_HEX_RADIUS);
          minY = Math.min(minY, y - WORLD_HEX_RADIUS);
          maxY = Math.max(maxY, y + WORLD_HEX_RADIUS);
        }
      const upper = Math.min(0.33, (battleTopInset(snapshot) + 16) / viewport.height);
      const lower = Math.max(
        // Leave at least a fifth of a short screen available for the formation.
        Math.min(0.8 - upper, lessonInset / viewport.height),
        Math.min(0.33, ((snapshot.presentationBottomInset ?? 0) + 2) / viewport.height),
      );
      if (chase) {
        // Put the orbit pivot inside the formation. A screen-space fit alone can
        // leave it metres behind the fighters and send them off screen on rotation.
        destination
          .addScaledVector(right, (minX + maxX) / 2 - destination.dot(right))
          .addScaledVector(up, (minY + maxY) / 2 - destination.dot(up))
          .addScaledVector(
            towardEye,
            (nearest + farthest) / 2 - destination.dot(towardEye),
          );
        const { width, height } = viewport;
        const span = Math.max(
          ((maxX - minX + 1.6) * height) / (0.94 * width),
          (maxY - minY + 1.2) / (1 - upper - lower),
        );
        const fit = chase.fitDistance(span, (nearest - farthest) / 2);
        const current = orbit.getDistance();
        const distance =
          fit < current - 0.002 ? MathUtils.lerp(current, fit, blend) : fit;
        boom.position.sub(orbit.target).setLength(distance).add(orbit.target);
        fittedDistance = distance;
        const offset = ((lower - upper) * height) / 2;
        const lens = chase.camera.view;
        if (lens?.offsetY !== offset || lens.width !== width || lens.height !== height)
          chase.camera.setViewOffset(width, height, 0, offset, width, height);
        framed = true;
        return distance - fit > 0.002;
      }
      const width = camera.right - camera.left,
        height = camera.top - camera.bottom;
      // Fit in camera axes, leaving room to select a neighbouring hex. Zoom out
      // immediately for arrivals and ease in as the formation closes.
      const fit = Math.min(
        game.controls.maxZoom,
        (width * 0.94) / (maxX - minX + 1.6),
        (height * (1 - upper - lower)) / (maxY - minY + 1.2),
      );
      const zoom =
        fit > camera.zoom + 0.002 ? camera.zoom + (fit - camera.zoom) * blend : fit;
      if (Math.abs(zoom - camera.zoom) > 0.00001) {
        game.controls.minZoom = Math.min(game.controls.minZoom, zoom);
        camera.zoom = publishedZoom = zoom;
        camera.updateProjectionMatrix();
        publishCamera();
      }
      const dx = (minX + maxX) / 2 - destination.dot(right);
      const dy =
        (minY + maxY) / 2 +
        ((upper - lower) * height) / (2 * zoom) -
        destination.dot(up);
      destination.addScaledVector(right, dx).addScaledVector(up, dy);
      framed = true;
      return fit - zoom > 0.002;
    };
    let occupied = 0;
    const reserve = (top: number, bottom: number) => {
      const band = announcementOccupants[occupied] ?? { top: 0, bottom: 0 };
      band.top = top - 6;
      band.bottom = bottom + 6;
      announcementOccupants[occupied++] = band;
    };
    const reserveNumber = (centre: Vector3, halfHeight: number) => {
      const y = project(centre).y;
      reserve(y - halfHeight, y + halfHeight);
    };
    const reportAnchors = () => {
      if (!options.anchors) return;
      const width = viewport.width || game.canvas.width;
      const height = viewport.height || game.canvas.height;
      for (const [id, { anchor }] of options.anchors.wanted()) {
        const tile =
          anchor.kind === "tile"
            ? data.grid.getHex({ col: anchor.x, row: anchor.y })
            : undefined;
        if (!tile) {
          options.anchors.report(id, null);
          continue;
        }
        const at = point(tile),
          foot = project(at),
          top = project(at.clone().add(new Vector3(0, 1.9, 0)));
        const polygon = tile.corners.map((corner) => {
          const p = worldGroundPoint(corner, tile.width);
          return project(new Vector3(p.x, at.y, p.z));
        });
        options.anchors.report(id, {
          x: foot.x,
          foot: foot.y,
          top: top.y,
          tile: Math.max(
            1,
            Math.max(...polygon.map((p) => p.y)) - Math.min(...polygon.map((p) => p.y)),
          ),
          width,
          height,
          polygon,
        });
      }
    };
    const pick = (
      at: { clientX: number; clientY: number },
      guided: CombatSceneSnapshot["guidedTile"],
    ) => {
      // Hover runs before pose sampling. Update the pick volumes without
      // traversing every skeleton, socket and garment a second time.
      const proxies = actors.proxies();
      for (const proxy of proxies) proxy.updateWorldMatrix(true, false);
      terrain.container.updateMatrixWorld();
      scenery?.container.updateMatrixWorld();
      effects.container.updateMatrixWorld();
      const ray = game.rayAt(at);
      const terrainTile = terrain.pick(ray);
      const cover = effects.barrierHit(ray.ray);
      // In an angled view the player's shoulders can cover the centre of the lesson's target.
      const onGuide =
        guided && terrainTile?.col === guided.col && terrainTile.row === guided.row;
      const body = onGuide ? undefined : ray.intersectObjects(proxies, false)[0];
      const obstacle =
        (body || cover) &&
        ray
          .intersectObjects(
            [terrain.container, ...(scenery ? [scenery.container] : [])],
            true,
          )
          .find((hit) => hit.object instanceof Mesh);
      const barrier =
        cover && (!obstacle || cover.distance <= obstacle.distance + 0.01)
          ? cover
          : undefined;
      // A proxy is cheap to pick, but a cliff or upright prop still hides a body behind it.
      const actor =
        body &&
        (!barrier || body.distance <= barrier.distance) &&
        (!obstacle || body.distance <= obstacle.distance + 0.01)
          ? actors.hit(body.object)
          : null;
      // A tall barrier can project onto the next row. Pick the face before the floor behind it.
      const tile = (!actor && barrier?.tile) || terrainTile;
      // Preserve the aimed hex within a fighter's footprint. Its center can be out of range.
      const occupant =
        tile &&
        (!(body || barrier) || actor) &&
        hoveredCombatant(presented.battle.usersState, tile.col, tile.row);
      return {
        tile,
        actor:
          tile && occupant && (!actor || actor.userId === occupant.userId)
            ? { userId: occupant.userId, tile }
            : actor,
        effect: !actor && barrier ? barrier : effects.hit(ray.ray),
      };
    };
    const syncEffects = createCombatEffectSync(effects.sync);
    const sync = (snapshot: CombatSceneSnapshot, seek = false) => {
      actors.sync(
        {
          battle: snapshot.battle,
          viewer: snapshot.viewer,
          aggro: snapshot.aggro,
          recordedVersion: snapshot.recordedVersion,
          completedFighters: snapshot.completedFighters,
          recordedPrevious: snapshot.recordedPrevious,
        },
        seek,
      );
      const ready = syncEffects(
        snapshot,
        seek,
        !effectsShown && !options.showInitialAppearance,
      );
      if (ready) {
        effectsReady = ready;
        if (!effectsKnown) void effectsReady.then(settleEffects, settleEffects);
        effectsKnown = true;
      } else if (snapshot.assetsFailed) {
        // The replay exposes its retry control; missing metadata must not hold the native field.
        settleEffects();
      }
      previous = snapshot;
      dirty = false;
      highlightInputs = [];
    };
    const noTargets: ReturnType<typeof combatHighlightPlan> = {
      tints: new Map(),
      edges: [],
      valid: false,
    };
    const highlights = (snapshot: CombatSceneSnapshot, tile: TerrainHex | null) => {
      if (snapshot.settled) {
        highlightInputs.length = 0;
        terrain.highlight(noTargets);
        desiredCursor = options.interactive === false ? "default" : "pointer";
        return;
      }
      const expired =
        Date.now() -
          snapshot.timeDiff -
          new Date(snapshot.battle.roundStartAt).getTime() >=
        COMBAT_SECONDS * 1000;
      const inputs = [
        snapshot.battle,
        snapshot.userId,
        snapshot.viewer?.userId,
        snapshot.action,
        snapshot.actions,
        snapshot.revision,
        snapshot.timeDiff,
        snapshot.targetTiles,
        tile,
        expired,
      ];
      if (
        inputs.length === highlightInputs.length &&
        inputs.every((value, i) => value === highlightInputs[i])
      )
        return;
      highlightInputs = inputs;
      const user = snapshot.battle.usersState.find(
        (user) => user.userId === snapshot.userId,
      );
      const active =
        user &&
        calcActiveUser(snapshot.battle, user.userId, snapshot.timeDiff, {
          precomputedUserId: user.userId,
          precomputedActions: snapshot.actions,
        }).actor;
      const sessionUserId = snapshot.viewer?.userId;
      const canUse =
        !!user &&
        active?.userId === user.userId &&
        (!sessionUserId ||
          getTurnControl(active, sessionUserId, snapshot.battle).isUserTurn) &&
        actionPointsAfterAction(user, snapshot.battle, snapshot.action).canAct;
      const plan = combatHighlightPlan({
        grid: data.grid,
        battle: snapshot.battle,
        user,
        action: snapshot.action,
        actions: snapshot.actions,
        hovered: tile,
        canUse,
        timeDiff: snapshot.timeDiff,
        targetTiles: snapshot.targetTiles,
        sessionUserId,
      });
      terrain.highlight(plan);
      desiredCursor = plan.valid ? "pointer" : "default";
    };
    let labelsVisible = false;
    const updateLabels = (visible: boolean) => {
      if (!visible) {
        if (labelsVisible) {
          for (const label of labels.values()) label.style.display = "none";
          labelsVisible = false;
        }
        return;
      }
      labelsVisible = true;
      if (!labels.size)
        for (const tile of data.grid)
          if (tile.name) {
            const label = document.createElement("span");
            label.textContent = tile.name;
            label.style.cssText =
              "position:absolute;left:0;top:0;font:10px Arial,sans-serif;color:#fff;opacity:.5;text-shadow:0 1px 2px #000;white-space:nowrap";
            overlay.appendChild(label);
            labels.set(tile, label);
          }
      const { width, height } = viewport;
      for (const [tile, label] of labels) {
        const p = project(point(tile));
        const shown =
          p.depth >= -1 &&
          p.depth <= 1 &&
          p.x >= 0 &&
          p.x <= width &&
          p.y >= 0 &&
          p.y <= height;
        const display = shown ? "" : "none";
        if (label.style.display !== display) label.style.display = display;
        if (shown) {
          const transform = `translate(${Math.round(p.x)}px,${Math.round(p.y)}px) translate(-50%,-50%)`;
          if (label.style.transform !== transform) label.style.transform = transform;
        }
      }
    };
    const sample = (
      elapsedMs: number,
      capture = false,
      frame?: { now: number; startedAt: number },
    ) => {
      let stepMs = Math.min(MAX_STEP_MS, elapsedMs);
      if (options.advance && !capture) clock = options.advance(stepMs);
      const snapshot = options.getSnapshot();
      viewport = measureViewport();
      const reduced = motion.matches || !preferences.spriteAnimations;
      const seek = seeking;
      seeking = false;
      const skipTransition =
        seek ||
        !snapshot.active ||
        capture ||
        !!options.staticActors ||
        !!options.advance;
      const instant = skipTransition || reduced;
      playback.receive(snapshot.battle, snapshot.recordedHits);
      if (!instant) stepMs += playback.catchUpMs(elapsedMs, MAX_STEP_MS);
      if (!options.advance && !capture) clock += stepMs;
      const delta = stepMs / 1000;
      const held = transformation.isPlaying() && !instant;
      const shown = held
        ? presented.battle
        : playback.tick({
            now: clock,
            instant,
            moving,
            cue: actors.cue,
            timing: actors.cueTiming,
            contact: actors.contact,
            finishCue: actors.finishCue,
            projectilesArrived: effects.projectilesArrived,
          });
      if (instant) presentation.clear();
      let landedKnockout = false;
      if (!instant && shown !== presented.battle) {
        const announcements = combatKnockouts(presented.battle, shown);
        landedKnockout = announcements.some((event) => event.kind === "knockout");
        presentation.show(announcements, clock);
      }
      // Final health is visible while the knockout cue holds replay rewards on the field.
      const logVersion = held
        ? presented.logVersion
        : (playback.logVersion() ??
          (presentation.isFinishing()
            ? landedKnockout
              ? (snapshot.recordedVersion ?? presented.battle.version)
              : (presented.logVersion ?? presented.battle.version)
            : undefined));
      const arrival =
        skipTransition || shown === presented.battle
          ? undefined
          : findTransformation(presented.battle, shown);
      const hits =
        shown !== presented.battle || logVersion !== presented.logVersion
          ? (() => {
              const landed = playback.takeHits();
              const result = instant ? [] : combatHits(presented.battle, shown, landed);
              presented = { battle: shown, logVersion };
              options.onPresent?.(presented);
              return result;
            })()
          : [];
      const presentedSnapshot = { ...snapshot, battle: shown };
      if (
        dirty ||
        !previous ||
        shown !== previous.battle ||
        snapshot.revision !== previous.revision ||
        snapshot.assets !== previous.assets ||
        snapshot.requestedIds !== previous.requestedIds ||
        snapshot.assetsFailed !== previous.assetsFailed ||
        snapshot.viewer !== previous.viewer ||
        snapshot.aggro !== previous.aggro ||
        snapshot.active !== previous.active ||
        snapshot.sound !== previous.sound ||
        snapshot.volume !== previous.volume
      )
        sync(presentedSnapshot, seek);
      if (seek) feedback.reset();
      if (instant) transformation.reset();
      if (arrival?.transformation) {
        if (reduced)
          actors.transform(arrival.userId, arrival.transformation.fromUserId);
        else transformation.start(arrival, clock);
      }
      const struck = new Map<string, { x: number; z: number; severity: HitSeverity }>();
      for (const hit of hits) {
        const head = actors.headPosition(hit.userId);
        if (!head) continue;
        const direction = actors.hitDirection(hit.userId, playback.actorId(hit.userId));
        feedback.show({
          ...hit,
          x: head.x,
          y: head.y,
          z: head.z,
          dirX: direction.x,
          dirZ: direction.z,
        });
        const old = struck.get(hit.userId);
        if (hit.amount < 0 && (!old || SEVERITY[hit.severity] > SEVERITY[old.severity]))
          struck.set(hit.userId, { ...direction, severity: hit.severity });
      }
      for (const [id, { severity, ...direction }] of struck)
        actors.react(id, direction, severity, clock);
      // Remove the previous frame's kick before controls and picking read the physical camera.
      view.position.sub(shake);
      if (!chase) orbit.target.sub(shake);
      shake.set(0, 0, 0);
      const picked =
        pointer && !dragging && !snapshot.settled
          ? pick(pointer, snapshot.guidedTile)
          : undefined;
      const tile = picked?.actor?.tile ?? picked?.tile ?? null;
      const hoveredId = picked?.actor?.userId;
      const scale = Math.max(0.001, pixelsPerMetre());
      if (seek || options.staticActors) actors.snap(seek);
      moving = actors.update(
        { now: clock, delta, reducedMotion: reduced, instant: skipTransition },
        snapshot.userId,
        hoveredId,
        view,
        scale,
      );
      effects.animate({
        now: clock,
        reducedMotion: seek || reduced,
        moving,
        hoveredId: picked?.effect?.id ?? null,
        camera: view,
        pixelsPerMetre: scale,
      });
      const announcing = presentation.isPlaying() || transformation.isPlaying();
      occupied = 0;
      feedback.animate(
        clock,
        reduced,
        scale,
        view,
        viewport,
        announcing ? reserveNumber : undefined,
      );
      if (announcing)
        for (const user of shown.usersState) {
          if (user.hidden) continue;
          const head = actors.headPosition(user.userId),
            foot = actors.position(user.userId);
          if (!head || !foot) continue;
          reserve(
            project(head).y - actors.meterHeightPixels(user.userId),
            project(foot).y,
          );
        }
      announcementOccupants.length = occupied;
      // Both insets start at the canvas bottom. Fit the rails even between
      // announcements, including when a taller clock moves them without a resize.
      const bottomInset =
        Math.max(lessonInset, snapshot.presentationBottomInset ?? 0) || undefined;
      if (
        teamObserver &&
        (measuredHeader !== snapshot.presentationTopInset ||
          measuredBottom !== bottomInset)
      ) {
        measuredHeader = snapshot.presentationTopInset;
        measuredBottom = bottomInset;
        fitTeams();
      }
      const topInset = Math.max(battleTopInset(snapshot), teamInset);
      presentation.animate(
        clock,
        reduced,
        viewport.width,
        viewport.height,
        topInset,
        announcementOccupants,
        bottomInset,
      );
      transformation.animate(
        clock,
        viewport,
        topInset,
        announcementOccupants,
        bottomInset,
      );
      const subjectId = snapshot.replayActorId ?? snapshot.userId;
      const subject = snapshot.replayActorId
        ? shown.usersState.find((user) => user.userId === subjectId && !user.hidden)
        : snapshot.battle.usersState.find((user) => user.userId === subjectId);
      const positionKey = `${subjectId}:${subject?.longitude}:${subject?.latitude}`;
      if (positionKey !== followed || seek) {
        followed = positionKey;
        if (!dragging && (seek || snapshot.recordedVersion === undefined))
          manualCamera = false;
      }
      if (cameraTurn) chase?.rotate(cameraTurn, delta);
      let following = false;
      if (
        !manualCamera &&
        !options.focus &&
        (!frameFighters || (autoFrame && !snapshot.settled))
      ) {
        const target =
          !autoFrame && game.camera.zoom > 1.5 && subject
            ? actors.position(subjectId)
            : undefined;
        const destination = (target ?? fieldCentre).clone();
        // Replay targets use the log's logical grid. Project the same hex on the rendered terrain.
        const aim = target && snapshot.replayActorId && snapshot.targetTiles?.[0];
        if (aim) {
          const tile = data.grid.getHex({ col: aim.col, row: aim.row });
          if (tile) {
            // Long shots can span more than a zoomed viewport. Keep the caster in frame.
            const offset = point(tile).sub(destination).multiplyScalar(0.5);
            destination.add(offset.clampLength(0, viewport.height / (4 * scale)));
          }
        }
        destination.x = Math.max(bounds.min.x, Math.min(bounds.max.x, destination.x));
        destination.z = Math.max(bounds.min.z, Math.min(bounds.max.z, destination.z));
        // The first presented frame, paused recordings and seeks have no lead-in.
        const blend =
          !reduced && !seek && snapshot.active && (!autoFrame || framed)
            ? -Math.expm1(-8 * delta)
            : 1;
        if (autoFrame) following = !!frameFormation(destination, snapshot, blend);
        const shift = destination.sub(orbit.target);
        following ||= shift.lengthSq() > 0.000001;
        shift.multiplyScalar(blend);
        orbit.target.add(shift);
        boom.position.add(shift);
      }
      if (!chase) {
        orbit.update();
        view.updateMatrixWorld(true);
        right.setFromMatrixColumn(view.matrixWorld, 0);
        up.setFromMatrixColumn(view.matrixWorld, 1);
      }
      if (!options.focus && (manualCamera || (frameFighters && !autoFrame))) clampPan();
      if (chase) {
        const easing = chase.follow(
          orbit.target,
          frame?.now ?? performance.now(),
          undefined,
          autoFrame || !snapshot.active || motion.matches,
        );
        following ||= easing || cameraTurn !== 0;
        if (options.onCameraChange) publishCamera();
        // Only a shallow sightline reaches the edge of the surrounding terrain.
        haze.density = MathUtils.lerp(
          1.95 / data.cameraMargin,
          0.006,
          MathUtils.smoothstep(view.matrixWorld.elements[9], 0.16, 0.61),
        );
        right.setFromMatrixColumn(view.matrixWorld, 0);
        up.setFromMatrixColumn(view.matrixWorld, 1);
      }
      shake
        .copy(right)
        .multiplyScalar(feedback.shake.x + transformation.shake.x)
        .addScaledVector(up, feedback.shake.y + transformation.shake.y);
      if (!chase) orbit.target.add(shake);
      view.position.add(shake);
      view.updateMatrixWorld(true);
      const lightDate =
        snapshot.lightDate ??
        (snapshot.cycleEnabled
          ? new Date(Date.now() - snapshot.timeDiff - (snapshot.sky?.shiftMs ?? 0))
          : null);
      const sun = landscape
        ? prepareOutdoorLight(game, lightDate, true)
        : outdoorSunlight(preferences.dayNight ? lightDate : null);
      const brightness =
        preferences.dayNight && lightDate ? getWorldCycleBrightness(lightDate) : 1;
      const climate =
        snapshot.weather ??
        (snapshot.battle.background === "default" ? null : snapshot.sky?.weather) ??
        getWorldWeather(snapshot.battle.background, snapshot.weatherTime ?? Number.NaN);
      weather.update({
        frame: { now: clock, delta, reducedMotion: motion.matches },
        weather: climate,
        camera: view,
        target: orbit.target,
        enabled: preferences.weather,
        brightness,
        quality: game.quality,
        breezy: preferences.wind,
        sun,
        shadows: preferences.shadows && preferences.sunlight,
        pixelsPerMetre: scale,
      });
      horizon?.(
        chase?.camera,
        sun,
        preferences.weather ? climate : undefined,
        motion.matches || !preferences.wind ? 0 : clock / 1000,
        game.detail.sky === "simple"
          ? "low"
          : game.quality === "high"
            ? "high"
            : "balanced",
        landscape,
      );
      lightOutdoorScene(game, orbit.target, sun, weather.light, brightness, landscape);
      sky.copy(moonSky).lerp(clearSky, sun.day);
      // Keep tactical silhouettes distinct on dark tiles at night.
      game.lighting.ambient.intensity += (1 - sun.day) * 0.18;
      terrain.showGrid(snapshot.showHexOutlines);
      highlights(snapshot, tile);
      reportAnchors();
      updateLabels(snapshot.showGridNumbers);
      const cursor =
        dragging && document.body.style.cursor !== "wait"
          ? "grabbing"
          : nextCombatHoverCursor(desiredCursor, document.body.style.cursor);
      if (game.canvas.style.cursor !== cursor) game.canvas.style.cursor = cursor;
      const ground =
        tile &&
        shown.groundEffects.some(
          (effect) => effect.longitude === tile.col && effect.latitude === tile.row,
        );
      const hover: CombatHover | null =
        pointer && tile && snapshot.inspect && (picked?.actor || hoveredId || ground)
          ? {
              tileKey: `${tile.col},${tile.row}`,
              userId: hoveredId,
              position: { x: pointer.clientX, y: pointer.clientY },
            }
          : null;
      const key = hover
        ? `${hover.tileKey}:${hover.userId}:${hover.position.x},${hover.position.y}`
        : "";
      if (key !== hoverKey) {
        hoverKey = key;
        options.onHover(hover);
      }
      if (effectsKnown) effectsShown = true;
      const animating =
        moving ||
        playback.isPlaying() ||
        transformation.isPlaying() ||
        actors.isAnimating() ||
        effects.isPlaying() ||
        presentation.isPlaying() ||
        feedback.active() > 0 ||
        dragging ||
        following;
      // Foliage and weather share ambient pacing; gameplay motion retains full-rate presentation.
      const nextRate =
        !snapshot.active && !cameraTurn
          ? 0
          : animating || options.advance
            ? Number(game.detail.frameRate)
            : reduced
              ? STILL_FRAME_RATE
              : Math.min(
                  Number(game.detail.frameRate),
                  Math.max(AMBIENT_FRAME_RATE, effects.clipFrameRate()),
                );
      game.renderNow(frame ? { ...frame, rate: nextRate } : undefined);
      return nextRate;
    };
    let rate = Number(game.detail.frameRate),
      presentedAt = -Infinity;
    const tick = (now: number) => {
      if (disposed || !game.isActive() || capturing) {
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
        return;
      }
      if (now - presentedAt < renderingFrames.minimumInterval(rate)) return;
      const elapsedMs = Math.max(0, now - (lastAt || now));
      lastAt = now;
      lastFrameAt = performance.now();
      try {
        rate = sample(elapsedMs, false, { now, startedAt: lastFrameAt });
      } catch (error) {
        dispose();
        options.onError(error);
        return;
      }
      presentedAt = now;
      if (!rate) {
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
      }
    };
    function wake() {
      if (disposed || !game.isActive() || capturing) {
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
        return;
      }
      // Paused replays unsubscribe after each draw. Keep the last presentation
      // time across wakes so continuous input still respects the frame budget.
      rate = Number(game.detail.frameRate);
      if (!unsubscribeFrame) {
        lastAt = performance.now();
        unsubscribeFrame = renderingFrames.subscribe(tick);
      }
    }
    const changed = () => {
      if (chase) autoFrame = false;
      if (publishedZoom !== game.camera.zoom) {
        autoFrame = false;
        publishedZoom = game.camera.zoom;
        publishCamera();
      }
      wake();
    };
    // The perspective lens zooms by moving its boom. Report 100% at the
    // automatic fit and only notify the toolbar when the visible value changes.
    let lastView:
      | { percent: number; canZoomIn: boolean; canZoomOut: boolean }
      | undefined;
    const publishCamera = () => {
      if (chase) {
        const distance = orbit.getDistance();
        const zoom = fittedDistance / distance;
        const minimumZoom = fittedDistance / orbit.maxDistance;
        const maximumZoom = fittedDistance / orbit.minDistance;
        const percent = Math.round(zoom * 100);
        const canZoomIn = zoom < maximumZoom;
        const canZoomOut = zoom > minimumZoom;
        if (
          lastView?.percent === percent &&
          lastView.canZoomIn === canZoomIn &&
          lastView.canZoomOut === canZoomOut
        )
          return;
        lastView = { percent, canZoomIn, canZoomOut };
        options.onCameraChange?.({ zoom, minimumZoom, maximumZoom });
        return;
      }
      options.onCameraChange?.({
        zoom: game.camera.zoom,
        minimumZoom: game.controls.minZoom,
        maximumZoom: game.controls.maxZoom,
      });
    };
    const zoomBy = (factor: number) => {
      if (disposed || !Number.isFinite(factor) || factor <= 0) return;
      if (chase) {
        const distance = MathUtils.clamp(
          orbit.getDistance() / factor,
          orbit.minDistance,
          orbit.maxDistance,
        );
        boom.position.sub(orbit.target).setLength(distance).add(orbit.target);
        changed();
        return;
      }
      game.camera.zoom = Math.max(
        game.controls.minZoom,
        Math.min(game.controls.maxZoom, game.camera.zoom * factor),
      );
      game.camera.updateProjectionMatrix();
      changed();
    };
    const resetCamera = () => {
      if (disposed) return;
      shake.set(0, 0, 0);
      game.fit(bounds, opening);
      resetOrbit();
      game.camera.zoom = game.controls.minZoom;
      game.camera.updateProjectionMatrix();
      manualCamera = false;
      changed();
      autoFrame = frameFighters;
      framed = false;
    };
    const keyDown = (event: KeyboardEvent) => {
      if (isMapPanKey(orbit, event)) manualCamera = true;
    };
    const updatePointer = (event: PointerEvent) => {
      pointer = multi ? undefined : { clientX: event.clientX, clientY: event.clientY };
      wake();
    };
    const tapRadius = (event: PointerEvent) =>
      mapTapRadius(!!chase && event.pointerType === "mouse");
    const pointerDown = (event: PointerEvent) => {
      const start = mapPointerStart(orbit, event);
      if (!start) return;
      pointers.set(event.pointerId, start);
      if (pointers.size > 1) multi = true;
      // A stationary touch can open inspection without ever sending a move.
      updatePointer(event);
    };
    const pointerMove = (event: PointerEvent) => {
      for (const start of pointers.values())
        if (
          Math.hypot(event.clientX - start.x, event.clientY - start.y) >=
          tapRadius(event)
        )
          dragging = manualCamera = true;
      updatePointer(event);
    };
    const pointerUp = (event: PointerEvent) => {
      const start = pointers.get(event.pointerId);
      pointers.delete(event.pointerId);
      if (
        start?.canTap &&
        Math.hypot(event.clientX - start.x, event.clientY - start.y) <
          tapRadius(event) &&
        !multi &&
        !dragging &&
        options.interactive !== false &&
        options.getSnapshot().active
      ) {
        if (options.getSnapshot().settled) {
          options.onTap(undefined);
        } else {
          const hit = pick(event, options.getSnapshot().guidedTile),
            tile = hit.actor?.tile ?? hit.tile;
          if (tile)
            options.onTap(
              tile,
              hit.actor
                ? {
                    tileKey: `${tile.col},${tile.row}`,
                    userId: hit.actor.userId,
                    position: { x: event.clientX, y: event.clientY },
                  }
                : undefined,
            );
        }
      }
      if (!pointers.size) multi = dragging = false;
      wake();
    };
    const pointerCancel = (event: PointerEvent) => {
      pointers.delete(event.pointerId);
      if (!pointers.size) multi = dragging = false;
      wake();
    };
    const pointerLeave = () => {
      pointer = undefined;
      if (hoverKey) {
        hoverKey = "";
        options.onHover(null);
      }
      wake();
    };
    const visibility = () => {
      lastAt = 0;
      if (!game.isActive()) {
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
      } else {
        seeking = true;
        wake();
      }
    };
    game.setOnChange(() => {
      if (!game.isActive()) {
        unsubscribeFrame?.();
        unsubscribeFrame = undefined;
      } else wake();
    });
    const unsubscribeAnchors = options.anchors?.onWanted(wake);
    const inputs = () => {
      const s = options.getSnapshot();
      return [
        s.battle,
        s.userId,
        s.timeDiff,
        s.lightDate,
        s.weather,
        s.sky,
        s.revision,
        s.assets,
        s.requestedIds,
        s.assetsFailed,
        s.action,
        s.actions,
        s.viewer,
        s.active,
        s.inspect,
        s.sound,
        s.volume,
        s.showGridNumbers,
        s.showHexOutlines,
      ];
    };
    let lastInputs: unknown[] = [];
    const timer = setInterval(() => {
      if (disposed || document.hidden) return;
      const next = inputs();
      if (next.some((value, i) => value !== lastInputs[i])) {
        lastInputs = next;
        try {
          // Initial media readiness must settle even without an offscreen playback subscription.
          if (!effectsKnown) sync(options.getSnapshot());
          wake();
        } catch (error) {
          dispose();
          options.onError(error);
        }
      }
    }, 100);
    resetOrbit();
    orbit.addEventListener("change", changed);
    game.canvas.addEventListener("keydown", keyDown);
    for (const [name, handler] of [
      ["pointerdown", pointerDown],
      ["pointermove", pointerMove],
      ["pointerup", pointerUp],
      ["pointercancel", pointerCancel],
      ["pointerleave", pointerLeave],
    ] as const)
      game.canvas.addEventListener(name, handler);
    document.addEventListener("visibilitychange", visibility);
    motion.addEventListener("change", wake);
    options.signal.addEventListener("abort", dispose, { once: true });
    cleanup = dispose;
    let stopLessonFit: (() => void) | undefined;
    if (chase && initial.userId && lesson) {
      stopLessonFit = watchTravelViewport(fitLesson);
      fitLesson();
    }
    function dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribeFrame?.();
      unsubscribeAnchors?.();
      stopLessonFit?.();
      clearInterval(timer);
      owner.abort();
      game.dispose();
      terrain.dispose();
      scenery?.dispose();
      overlay.remove();
      presentation.dispose();
      if (ownsPosition && options.mount.style.position === "relative")
        options.mount.style.position = priorPosition;
      orbit.removeEventListener("change", changed);
      game.canvas.removeEventListener("keydown", keyDown);
      for (const [name, handler] of [
        ["pointerdown", pointerDown],
        ["pointermove", pointerMove],
        ["pointerup", pointerUp],
        ["pointercancel", pointerCancel],
        ["pointerleave", pointerLeave],
      ] as const)
        game.canvas.removeEventListener(name, handler);
      document.removeEventListener("visibilitychange", visibility);
      motion.removeEventListener("change", wake);
      options.signal.removeEventListener("abort", dispose);
      for (const [id] of options.anchors?.wanted() ?? [])
        options.anchors?.report(id, null);
      settleEffects();
    }
    try {
      if (!chase) publishCamera();
      options.onInvalidateReady?.(() => {
        if (disposed) return;
        dirty = true;
        wake();
      });
      sync(initial);
      wake();
      const first = Promise.all([actors.ready(), firstEffects]);
      sceneryReady = first
        .then(async () => {
          owner.signal.throwIfAborted();
          scenery = await instanceWorldScenery(layout, data.surface, owner.signal);
          if (owner.signal.aborted) {
            scenery.dispose();
            return;
          }
          game.scene.add(scenery.container);
          wake();
        })
        .catch((error: unknown) => {
          if (!owner.signal.aborted) optionalFailure(error);
        });
      const aborted = new Promise<void>((resolve) =>
        owner.signal.addEventListener("abort", () => resolve(), { once: true }),
      );
      await Promise.race([first, aborted]);
      owner.signal.throwIfAborted();
      return {
        grid: data.grid,
        canvas: game.canvas,
        dispose,
        zoomBy,
        resetCamera,
        /** Sample held rotation keys on the rendering clock, independently of keyboard repeat. */
        setCameraTurn: (direction: number) => {
          if (!chase || disposed || direction === cameraTurn) return;
          cameraTurn = direction;
          wake();
        },
        /** Recorded seeks replace the presented state without replaying hits or sounds. */
        seek: () => {
          seeking = dirty = true;
          wake();
        },
        refresh: () => {
          dirty = true;
          wake();
        },
        isPresenting: () =>
          (playback.isPlaying() ||
            transformation.isPlaying() ||
            presentation.isFinishing()) &&
          performance.now() - lastFrameAt < 500,
        /** Sample an absolute presentation time after all currently referenced artwork settles. */
        renderAt: async (timeMs: number) => {
          if (disposed) return;
          capturing = true;
          clock = Math.max(0, timeMs);
          try {
            sample(0, true);
            await Promise.race([
              Promise.all([
                actors.ready(),
                effectsReady,
                sceneryReady,
                feedback.ready(),
                weather.ready(),
              ]),
              aborted,
            ]);
            if (!disposed) sample(0, true);
          } finally {
            capturing = false;
            lastAt = performance.now();
            wake();
          }
        },
        get missingAssets() {
          return (
            actors.missingAssets +
            effects.missingAssets +
            feedback.missingAssets +
            weather.missingAssets +
            (scenery?.missingAssets ?? 0)
          );
        },
      };
    } catch (error) {
      dispose();
      throw error;
    }
  } catch (error) {
    cleanup();
    throw error;
  }
};

const SEVERITY: Record<HitSeverity, number> = { light: 0, heavy: 1, crushing: 2 };

/** Look across the formation instead of lining up the fighters behind one another.
 * Choose the diagonal once so moving or summoning a fighter never spins the board. */
const formationAngle = (
  snapshot: CombatSceneSnapshot,
  grid: ReturnType<typeof prepareWorldCombatTerrain>["grid"],
  field?: HTMLElement,
) => {
  const centre = new Vector3();
  const feet = [];
  let viewer: ReturnType<typeof worldGroundPoint> | undefined;
  for (const user of snapshot.battle.usersState) {
    if (user.hidden || user.leftBattle || !stillInBattle(user)) continue;
    const tile = grid.getHex({ col: user.longitude, row: user.latitude });
    if (!tile) continue;
    const foot = worldGroundPoint(tile, tile.width);
    feet.push(foot);
    if (user.userId === (snapshot.userId || snapshot.replayActorId)) viewer = foot;
    centre.x += foot.x;
    centre.z += foot.z;
  }
  centre.divideScalar(feet.length || 1);
  // Put the player in the left foreground. On tall screens use the depth of
  // the field for long duels, keeping adjacent targets far enough apart to tap.
  if (!snapshot.userId) viewer ??= feet[0];
  if (field && viewer && feet.length === 2) {
    const dx = viewer.x - centre.x,
      dz = viewer.z - centre.z;
    const distance = Math.hypot(dx, dz);
    if (distance > 0) {
      const aspect = field.clientWidth / Math.max(1, field.clientHeight);
      // A guided duel shares the height of a phone with the instructor's panel.
      const side =
        snapshot.userId &&
        (snapshot.battle.extraState.combatLesson ||
          snapshot.battle.extraState.tutorialGuided)
          ? 0.88
          : MathUtils.clamp(
              Math.max(aspect * 0.46, WORLD_HEX_RADIUS / distance),
              0.32,
              0.88,
            );
      const depth = Math.sqrt(1 - side * side);
      return new Vector3(
        dx * depth + dz * side,
        distance * 0.42,
        dz * depth - dx * side,
      )
        .normalize()
        .multiplyScalar(59);
    }
  }
  // The axis with greater spread gets more screen width. The sign of
  // the covariance tells which diagonal puts the fighters side by side.
  let covariance = 0,
    spread = 0;
  for (const foot of feet) {
    const dx = foot.x - centre.x,
      dz = foot.z - centre.z;
    covariance += dx * dz;
    spread += dx * dx - dz * dz;
  }
  const sign = covariance < 0 ? 1 : -1;
  return spread < 0 ? new Vector3(sign * 39, 38, 23) : new Vector3(sign * 23, 38, 39);
};

// A compact board can have controls covering a third of its height.
const MIN_COMBAT_ZOOM = 0.75;
