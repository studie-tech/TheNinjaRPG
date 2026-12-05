import alea from "alea";
import {
  BitmapText,
  Container,
  Graphics,
  getMaxFragmentPrecision,
  RenderLayer,
  TextStyle,
} from "pixi.js";
import { ID_SFX_MOVE, WORLD_DAY_BRIGHTNESS } from "@/drizzle/constants";
import type { GameAsset, UserData } from "@/drizzle/schema";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import { actionPointsAfterAction, calcActiveUser } from "@/libs/combat/actions";
import type { AggroDisplay } from "@/libs/combat/aggroDisplay";
import { COMBAT_SECONDS } from "@/libs/combat/constants";
import { type CombatHit, combatHits, type HitSeverity } from "@/libs/combat/playback";
import { getTurnControl } from "@/libs/combat/turn";
import type { CombatAction, ReturnedBattle } from "@/libs/combat/types";
import { findUser } from "@/libs/combat/util";
import { getWorldCycleBrightness } from "@/libs/dayNight";
import { hexGridHeightRatio, type TerrainHex } from "@/libs/hexgrid";
import type { MapAnchors } from "@/libs/mapAnchors";
import { getBackgroundColor } from "@/libs/rendering/biomes";
import {
  combatEffectAssetIds,
  combatEffectRenditions,
} from "@/libs/rendering/combatEffectAssets";
import {
  combatGridEdges,
  combatHighlightEdges,
  combatHighlightPlan,
} from "@/libs/rendering/combatHighlights";
import {
  type CombatHoverCursor,
  getHighlightTilesCacheKey,
  nextCombatHoverCursor,
} from "@/libs/rendering/combatHover";
import type { CombatPresentationAction } from "@/libs/rendering/combatPresentation";
import { findTransformation } from "@/libs/rendering/combatTransformation";
import {
  AMBIENT_FRAME_RATE,
  MAX_FRAME_RATE,
  STILL_FRAME_RATE,
} from "@/libs/rendering/frameLoop";
import { createMapControls } from "@/libs/rendering/mapControls";
import {
  createWorldSprites,
  fadeSceneryNearPositions,
} from "@/libs/rendering/primitives/sprites";
import { createHexTerrain } from "@/libs/rendering/primitives/terrain";
import { createGameRenderer, type GameFrame } from "@/libs/rendering/runtime";
import {
  combatFrameBounds,
  createCombatActors,
} from "@/libs/rendering/scenes/combatActors";
import {
  COMBAT_GROUND_EFFECT_Z_INDEX,
  createCombatEffects,
} from "@/libs/rendering/scenes/combatEffects";
import { createCombatFeedback } from "@/libs/rendering/scenes/combatFeedback";
import { createCombatPlayback } from "@/libs/rendering/scenes/combatPlayback";
import {
  combatKnockouts,
  combatStrikeAnnouncement,
  createCombatPresentation,
  STRIKE_ANNOUNCEMENT_LEAD_MS,
} from "@/libs/rendering/scenes/combatPresentation";
import { prepareCombatTerrain } from "@/libs/rendering/scenes/combatTerrain";
import { createCombatTransformation } from "@/libs/rendering/scenes/combatTransformation";
import { createRenderScope } from "@/libs/rendering/scope";
import { hexTerrainAt } from "@/libs/rendering/terrainData";
import { createWorldShadows } from "@/libs/rendering/worldShadows";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import { createWorldWeather } from "@/libs/rendering/worldWeather";
import {
  getWorldWeather,
  type WorldSky,
  type WorldWeather,
} from "@/libs/rendering/worldWeatherState";
import { sampleShadowWind, sampleWorldWind } from "@/libs/rendering/worldWind";
import { clamp } from "@/utils/math";

const NO_HITS: CombatHit[] = [];
const MAX_CAMERA_ZOOM = 3;
const SEVERITY_ORDER: Record<HitSeverity, number> = { light: 0, heavy: 1, crushing: 2 };

/** Without a frame for this long the page is not rendering, so nothing is replaying. */
const PRESENTATION_STALL_MS = 500;
/** The follow camera has arrived once it is this many screen pixels from its target. */
const CAMERA_SETTLED_PX = 0.5;

/**
 * Owns a battle canvas and awaits its initial actors and first effect synchronization,
 * which follows the battle's asset names. The field draws
 * from its first frame, with tinted terrain and fighter markers filling in as artwork arrives.
 * Reads live snapshots; refresh invalidates a paused scene after external changes.
 * Construction inputs (battle geometry, seed, viewport) require a new scene.
 */
export const createCombatScene = async (options: {
  characterCatalog?: CharacterCatalog;
  mount: HTMLElement;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  getSnapshot: () => CombatSceneSnapshot;
  onTap: (tile: TerrainHex | undefined, character?: CombatHover) => void;
  onHover: (hover: CombatHover | null) => void;
  onZoom: (zoom: number) => void;
  /** Immediate view state for camera controls; saved zoom keeps its existing debounce and bounds. */
  onCameraChange?: (view: CombatCameraView) => void;
  /** Artwork can invalidate a paused field before its initial readiness promise resolves. */
  onInvalidateReady?: (invalidate: () => void) => void;
  /** The field reached another step of a replay, or caught up with the live battle. */
  onPresent?: (presented: CombatPresented) => void;
  play: (url: string, volume: number) => void;
  initialZoom: number;
  interactive?: boolean;
  /** Editor previews keep display density; combat playback follows the player quality policy. */
  surface?: "combat" | "battlefield-preview";
  lightLayout: boolean;
  seed?: string;
  viewport?: { width: number; magnify?: number };
  focus?: { x: number; y: number };
  showInitialAppearance?: boolean;
  staticActors?: boolean;
  /** Preview clock: consumes delta milliseconds and returns absolute scene milliseconds. */
  advance?: (deltaMs: number) => number;
  /** What overlays hold on to; the field reports where its tiles lie as the camera moves. */
  anchors?: MapAnchors;
}) => {
  const initial = options.getSnapshot(),
    ratio = hexGridHeightRatio(initial.battle.width, initial.battle.height);
  const game = await createGameRenderer({
    ...options,
    surface: options.surface ?? "combat",
    touchAction: options.interactive === false ? "auto" : "none",
    width: options.viewport
      ? options.viewport.width * (options.viewport.magnify ?? 1)
      : undefined,
    height: (width) => width * ratio,
    background: getBackgroundColor(initial.battle.background).color,
    backgroundAlpha: 0.5,
  });
  game.setAnimating(false);
  try {
    const width = options.viewport?.width ?? game.renderer.width;
    const data = prepareCombatTerrain(
      width,
      initial.battle,
      alea(options.seed ?? initial.battle.id),
      options.lightLayout,
    );
    const world = new Container();
    // Packed geometry decoding needs highp; mediump devices use the primitives' ambient lighting.
    const shadows =
      getMaxFragmentPrecision() === "highp"
        ? createWorldShadows(game, world)
        : undefined;
    const lightingLayer = shadows?.container ?? new Container();
    const weather = createWorldWeather(game, options.lightLayout);
    const terrainLayer = new RenderLayer(),
      groundLayer = new RenderLayer(),
      depthLayer = new RenderLayer({ sortableChildren: true }),
      uiLayer = new RenderLayer();
    const [terrain, emptyArt] = await Promise.all([
      createHexTerrain(game, data.terrain, false, { deferTextures: true }),
      createWorldSprites(game, [], shadows),
    ]);
    let art = emptyArt;
    if (game.isDisposed()) throw new DOMException("Combat cancelled", "AbortError");
    if (shadows) game.own(shadows.registerTerrain(terrain.container, data.terrain));
    const labels = new Container({ label: "combat-grid-labels" });
    const outlineLayers = new Map(
      // Highlight strokes sit on recessed water faces (-0.5) or on level arena ground (0).
      [-0.5, 0].map((layer) => {
        const graphics = new Graphics({
          label: "combat-grid-outlines",
          zIndex: layer < 0 ? 3.5 : 5.5,
        });
        // Higher opaque faces cover recessed strokes, just as they cover water and dirt.
        terrain.container.addChild(graphics);
        return [layer, graphics] as const;
      }),
    );
    // The optional hex grid sits just beneath the targeting strokes on each face layer.
    const gridLayers = new Map(
      [-0.5, 0].map((layer) => {
        const graphics = new Graphics({
          label: "combat-hex-outlines",
          zIndex: layer < 0 ? 3.4 : 5.4,
          visible: false,
        });
        terrain.container.addChild(graphics);
        return [layer, graphics] as const;
      }),
    );
    terrain.container.sortableChildren = true;
    // Tile markings share the ground plane, beneath physical fighters and scenery.
    const fighterBackdrop = new Container();
    lightingLayer.addChild(
      terrainLayer,
      groundLayer,
      labels,
      fighterBackdrop,
      depthLayer,
    );
    const actors = createCombatActors(
      game,
      data.grid,
      () => {
        const snapshot = options.getSnapshot();
        const move = snapshot.assets.find((asset) => asset.id === ID_SFX_MOVE);
        if (snapshot.active && snapshot.sound && move?.url)
          options.play(move.url, snapshot.volume * 0.75);
      },
      shadows,
      { ground: groundLayer, world: depthLayer, ui: uiLayer },
    );
    const effects = createCombatEffects(game, data.grid, options.play);
    const firstTile = data.grid.toArray()[0];
    const feedback = createCombatFeedback(firstTile?.height ?? width / 20);
    game.own(feedback.dispose);
    const presentation = createCombatPresentation();
    game.own(presentation.dispose);
    const transformation = createCombatTransformation(
      firstTile ?? { width: width / 20, height: width / 20 },
      actors,
      (id, gain) => {
        const snapshot = options.getSnapshot();
        const sound = snapshot.assets.find((asset) => asset.id === id);
        if (snapshot.active && snapshot.sound && sound?.url)
          options.play(sound.url, snapshot.volume * gain);
      },
    );
    game.own(transformation.dispose);
    // Static ground artwork lies on the hex surface: above flat faces, below grid outlines,
    // and (via the lit ground layer) beneath fighters and upright scenery.
    effects.ground.zIndex = COMBAT_GROUND_EFFECT_Z_INDEX;
    terrain.container.addChild(effects.ground);
    let hasLabels = false;
    /** Grid numbers are opt-in; their glyphs share one bitmap font once first shown. */
    const showLabels = (visible: boolean) => {
      labels.visible = visible;
      if (!visible || hasLabels) return;
      hasLabels = true;
      const style = new TextStyle({
        fontFamily: "Arial Narrow, Arial",
        fontSize: 18,
        fill: "white",
      });
      for (const tile of data.grid) {
        if (!tile.name) continue;
        const text = new BitmapText({ text: tile.name, style });
        text.anchor.set(0.5);
        text.alpha = 0.3;
        const factor = (Math.max(tile.height, tile.width) * 0.2) / 18;
        text.scale.set(factor, -factor);
        // Centered on the tile's visible face, so each number reads as its own hex.
        const face = data.terrain.faceOffsets.get(`${tile.col},${tile.row}`) ?? 0;
        text.position.set(tile.x, tile.y + face);
        labels.addChild(text);
      }
    };
    let outlineEdges: ReturnType<typeof combatGridEdges> | null = null,
      outlineScale = 0;
    /** Hex outlines are opt-in; like targeting strokes they stay one pixel wide at every zoom. */
    const showOutlines = (visible: boolean) => {
      for (const graphics of gridLayers.values()) graphics.visible = visible;
      if (!visible || outlineScale === scale()) return;
      outlineScale = scale();
      // Edges are fixed for the battle; a zoom only restrokes them.
      outlineEdges ??= combatGridEdges(data.grid, data.terrain.faceOffsets);
      for (const graphics of gridLayers.values()) graphics.clear();
      for (const { layer, points } of outlineEdges) {
        const graphics = gridLayers.get(layer);
        if (!graphics || !points.length) continue;
        for (let index = 0; index < points.length; index += 4)
          graphics
            .moveTo(points[index] ?? 0, points[index + 1] ?? 0)
            .lineTo(points[index + 2] ?? 0, points[index + 3] ?? 0);
        graphics.stroke({ color: 0x000000, alpha: 0.35, width: 1 / outlineScale });
      }
    };
    // Physical fighters and scenery share painter ordering; meters and controls remain unlit.
    // Ambient terrain draws from its earlier owner so fallback contacts remain above its opaque faces.
    // Terrain's face z-indices are local to its stack; ground props sort only against other ground art.
    if (shadows) terrainLayer.attach(...terrain.container.children);
    terrainLayer.sortRenderLayerChildren();
    art.attachLayers({ ground: groundLayer, world: depthLayer, ui: uiLayer });
    world.addChild(
      terrain.container,
      art.container,
      lightingLayer,
      weather.container,
      uiLayer,
      actors.container,
      effects.container,
      feedback.container,
      transformation.container,
    );
    fighterBackdrop.addChild(transformation.behind);
    game.stage.addChild(world, presentation.container);
    let frameBounds = combatFrameBounds(
      initial.battle,
      data.grid,
      width,
      width * ratio,
    );
    let zoom =
      frameBounds.minimumZoom < 1 && !options.focus
        ? frameBounds.minimumZoom
        : Math.max(1, Math.min(MAX_CAMERA_ZOOM, options.initialZoom));
    let camera = options.focus ?? {
      x: (frameBounds.minX + frameBounds.maxX) / 2,
      y: (frameBounds.minY + frameBounds.maxY) / 2,
    };
    let hasManualZoom = false;
    let hasManualCamera = false,
      followedPosition = "";
    let clock = 0,
      dirty = true,
      seekPending = false,
      fightersSettled = false,
      effectsKnown = false,
      effectsShown = false,
      effectArtPreloaded = false;
    let effectsReady: Promise<unknown> = Promise.resolve();
    /** Settles with the first effect synchronization, which needs the battle's asset names. */
    let settleFirstEffects: (ready: Promise<unknown>) => void = () => {};
    const firstEffectsReady = new Promise<unknown>((resolve) => {
      settleFirstEffects = resolve;
    });
    // A scene closed before its asset names arrive still settles.
    game.own(() => settleFirstEffects(Promise.resolve()));
    let wasMoving = false;
    let previous: CombatSceneSnapshot | null = null,
      highlightKey = "",
      hoverKey = "";
    /** References the last highlight pass read; unchanged frames skip its turn check. */
    let highlightInputs: unknown[] = [];
    const invalidateHighlights = () => {
      highlightKey = "";
      highlightInputs = [];
    };
    let desiredCursor: CombatHoverCursor = "default";
    let zoomTimer: ReturnType<typeof setTimeout> | null = null;
    const scale = () => (game.renderer.width / width) * zoom;
    /** Keep both camera positions and follow targets within the reachable viewport bounds. */
    const clampCamera = (point: typeof camera) => {
      const s = scale(),
        halfWidth = game.renderer.width / (2 * s),
        halfHeight = game.renderer.height / (2 * s);
      return {
        x:
          frameBounds.maxX - frameBounds.minX <= halfWidth * 2
            ? (frameBounds.minX + frameBounds.maxX) / 2
            : clamp(
                point.x,
                frameBounds.minX + halfWidth,
                frameBounds.maxX - halfWidth,
              ),
        y:
          frameBounds.maxY - frameBounds.minY <= halfHeight * 2
            ? (frameBounds.minY + frameBounds.maxY) / 2
            : clamp(
                point.y,
                frameBounds.minY + halfHeight,
                frameBounds.maxY - halfHeight,
              ),
      };
    };
    const transform = () => {
      const s = scale();
      // Keep the viewport on the battlefield when dragging, zooming or resizing.
      if (!options.focus) camera = clampCamera(camera);
      world.scale.set(s, -s);
      world.position.set(
        game.renderer.width / 2 -
          (camera.x + feedback.shake.x + transformation.shake.x) * s,
        game.renderer.height / 2 +
          (camera.y + feedback.shake.y + transformation.shake.y) * s,
      );
    };
    /**
     * Report every tile an overlay holds on to in the canvas's CSS pixels, standing where a
     * figure on it would, as the sector map reports its tiles. A field has no sectors, so a
     * tile anchor's sector is not read.
     */
    const reportAnchors = () => {
      const { anchors } = options;
      if (!anchors) return;
      const s = scale(),
        { width, height } = game.renderer;
      for (const [id, { anchor }] of anchors.wanted()) {
        const tile =
          anchor.kind === "tile"
            ? data.grid.getHex({ col: anchor.x, row: anchor.y })
            : undefined;
        if (!tile) {
          anchors.report(id, null);
          continue;
        }
        const centre =
          tile.y + (data.terrain.faceOffsets.get(`${tile.col},${tile.row}`) ?? 0);
        anchors.report(id, {
          x: world.position.x + tile.x * s,
          foot: world.position.y - (centre - tile.height / 2) * s,
          top: world.position.y - (centre + tile.height / 2) * s,
          tile: tile.height * s,
          width,
          height,
        });
      }
    };
    if (options.anchors) {
      const stop = options.anchors.onWanted(() => game.invalidate());
      game.own(() => void stop());
    }
    const tileAt = (x: number, y: number) =>
      hexTerrainAt(
        data.grid,
        data.terrain.faceOffsets,
        camera.x + (x - game.renderer.width / 2) / scale(),
        camera.y + (game.renderer.height / 2 - y) / scale(),
      );
    const publishCamera = () =>
      options.onCameraChange?.({
        zoom,
        minimumZoom: frameBounds.minimumZoom,
        maximumZoom: MAX_CAMERA_ZOOM,
      });
    const saveZoom = () => {
      if (zoomTimer !== null) clearTimeout(zoomTimer);
      zoomTimer = setTimeout(() => {
        // Enlarged bounds reopen fitted; their manual zoom stays within this scene.
        if (frameBounds.minimumZoom === 1) options.onZoom(zoom);
      }, 300);
    };
    const zoomBy = (factor: number) => {
      if (!Number.isFinite(factor) || factor <= 0 || game.isDisposed()) return;
      const next = Math.max(
        frameBounds.minimumZoom,
        Math.min(MAX_CAMERA_ZOOM, zoom * factor),
      );
      if (next === zoom) return;
      hasManualZoom = true;
      zoom = next;
      if (zoom === frameBounds.minimumZoom) hasManualCamera = false;
      transform();
      invalidateHighlights();
      publishCamera();
      saveZoom();
      game.invalidate();
    };
    const resetCamera = () => {
      if (game.isDisposed()) return;
      zoom = frameBounds.minimumZoom;
      camera = {
        x: (frameBounds.minX + frameBounds.maxX) / 2,
        y: (frameBounds.minY + frameBounds.maxY) / 2,
      };
      hasManualZoom = false;
      hasManualCamera = false;
      transform();
      invalidateHighlights();
      publishCamera();
      saveZoom();
      game.invalidate();
    };
    publishCamera();
    const canPan = () => !options.focus && zoom > frameBounds.minimumZoom;
    const controls = createMapControls(game, {
      enabled: () => options.interactive !== false,
      tap: (x, y) => {
        const tile = tileAt(x, y) ?? undefined;
        const actor = tile ? actors.hit(x, y) : null;
        const bounds = actor ? game.canvas.getBoundingClientRect() : null;
        options.onTap(
          tile,
          actor && bounds
            ? {
                tileKey: `${actor.tile.col},${actor.tile.row}`,
                userId: actor.userId,
                position: {
                  x: bounds.left + (x * bounds.width) / game.renderer.width,
                  y: bounds.top + (y * bounds.height) / game.renderer.height,
                },
              }
            : undefined,
        );
      },
      pan: (dx, dy) => {
        if (!canPan()) return;
        hasManualCamera = true;
        camera = { x: camera.x - dx / scale(), y: camera.y + dy / scale() };
        transform();
      },
      zoom: zoomBy,
    });
    game.setResize(() => {
      transform();
      invalidateHighlights();
    });
    // An action's announcement plays first; its fighter winds up as the ribbon leaves.
    const playback = createCombatPlayback(initial.battle, {
      announce: (frame, now) => {
        // A knockout landed by the previous action takes the ribbon; its strike waits for nothing.
        if (combatKnockouts(lastPresented.battle, playback.presented()).length)
          return 0;
        const event = combatStrikeAnnouncement(
          frame,
          options.getSnapshot().presentationAction,
        );
        return event && presentation.show([event], now)
          ? STRIKE_ANNOUNCEMENT_LEAD_MS
          : 0;
      },
    });
    let lastFrameAt = 0;
    let lastPresented: CombatPresented = { battle: initial.battle };
    /** Future effect art downloads behind the fighters and effects already on the field. */
    const preloadEffectArt = () => {
      const snapshot = previous;
      if (effectArtPreloaded || !fightersSettled || !effectsKnown || !snapshot) return;
      effectArtPreloaded = true;
      const preloads = createRenderScope(game);
      const textureIds = new Set(snapshot.battle.extraState.textureAssets ?? []);
      const authoredEffects = [
        ...snapshot.battle.groundEffects,
        ...snapshot.battle.usersEffects,
        ...snapshot.actions.flatMap((action) => action.effects),
        ...Object.values(snapshot.battle.extraState.jutsus ?? {}).flatMap(
          (jutsu) => jutsu.effects,
        ),
        ...Object.values(snapshot.battle.extraState.items ?? {}).flatMap(
          (item) => item.effects,
        ),
      ];
      void Promise.allSettled(
        snapshot.assets
          .filter((asset) => textureIds.has(asset.id) && asset.image)
          .flatMap((asset) =>
            combatEffectRenditions(asset, authoredEffects).map((width) =>
              preloads.assets.texture(asset.image, width),
            ),
          ),
      ).then(() => preloads.dispose());
    };
    let framingBattle: ReturnedBattle | undefined;
    let framingAspects = "";
    const updateFraming = (battle: ReturnedBattle) => {
      if (options.focus) return;
      const aspects = actors.frameAspectRatios();
      const signature = JSON.stringify([...aspects]);
      if (framingBattle === battle && framingAspects === signature) return;
      framingBattle = battle;
      framingAspects = signature;
      const next = combatFrameBounds(battle, data.grid, width, width * ratio, aspects);
      // Keep space reserved while a defeated form and its successor are being presented.
      const nextBounds = {
        minX: Math.min(frameBounds.minX, next.minX),
        minY: Math.min(frameBounds.minY, next.minY),
        maxX: Math.max(frameBounds.maxX, next.maxX),
        maxY: Math.max(frameBounds.maxY, next.maxY),
        minimumZoom: 1,
      };
      nextBounds.minimumZoom = Math.min(
        1,
        width / (nextBounds.maxX - nextBounds.minX),
        (width * ratio) / (nextBounds.maxY - nextBounds.minY),
      );
      if (JSON.stringify(nextBounds) === JSON.stringify(frameBounds)) return;
      zoom =
        hasManualCamera || hasManualZoom
          ? Math.max(
              nextBounds.minimumZoom,
              Math.min(
                MAX_CAMERA_ZOOM,
                (zoom * nextBounds.minimumZoom) / frameBounds.minimumZoom,
              ),
            )
          : nextBounds.minimumZoom;
      if (!hasManualCamera)
        camera = {
          x: (nextBounds.minX + nextBounds.maxX) / 2,
          y: (nextBounds.minY + nextBounds.maxY) / 2,
        };
      frameBounds = nextBounds;
      publishCamera();
      transform();
      invalidateHighlights();
    };
    const sync = (snapshot: CombatSceneSnapshot, seek = false) => {
      updateFraming(snapshot.battle);
      actors.sync(
        {
          battle: snapshot.battle,
          viewer: snapshot.viewer,
          aggro: snapshot.aggro,
        },
        seek,
      );
      fadeSceneryNearPositions(
        art.entries,
        data.grid,
        snapshot.battle.usersState
          .filter((user) => user.curHealth > 0 && !user.fledBattle)
          .map((user) => ({ col: user.longitude, row: user.latitude })),
      );
      // Loaded rows are ready even in previews; confirmed IDs also include missing assets.
      const knownIds = new Set([
        ...snapshot.requestedIds,
        ...snapshot.assets.map((asset) => asset.id),
      ]);
      const known = [
        ...combatEffectAssetIds([
          ...snapshot.battle.groundEffects,
          ...snapshot.battle.usersEffects,
        ]),
        ...(snapshot.battle.extraState.textureAssets ?? []),
        ...(snapshot.battle.extraState.sfxAssets ?? []),
      ].every((id) => knownIds.has(id));
      // Effects present before their first painted frame appear without replaying their arrival,
      // including those whose asset list reaches the scene after it has started drawing.
      if (known) {
        effectsReady = effects.sync(
          { ...snapshot, sound: snapshot.active && snapshot.sound },
          seek || (!effectsShown && !options.showInitialAppearance),
        );
        if (!effectsKnown) settleFirstEffects(effectsReady);
        effectsKnown = true;
      } else if (snapshot.assetsFailed) {
        // Missing metadata must not hold the field; a retry synchronizes effects once known.
        settleFirstEffects(Promise.resolve());
      }
      dirty = false;
      previous = snapshot;
      invalidateHighlights();
      preloadEffectArt();
    };
    sync(initial);
    const fightersReady = Promise.all([actors.ready(), firstEffectsReady]);
    void fightersReady.then(
      () => {
        fightersSettled = true;
        preloadEffectArt();
      },
      () => undefined,
    );
    // Optional border scenery downloads after the fighters and active effects it would delay.
    const sceneryReady = fightersReady
      .then(() => createWorldSprites(game, data.scenery, shadows))
      .then((next) => {
        if (game.isDisposed()) return;
        const position = world.getChildIndex(art.container);
        art.dispose();
        art = next;
        world.addChildAt(art.container, position);
        art.attachLayers({ ground: groundLayer, world: depthLayer, ui: uiLayer });
        // The frame owns initial-appearance suppression, including effects arriving before first paint.
        dirty = true;
        game.invalidate();
      })
      .catch((error: unknown) => {
        if (!game.isDisposed())
          console.warn("Combat scenery unavailable; fighters remain usable", error);
      });

    game.own(() => {
      if (zoomTimer !== null) clearTimeout(zoomTimer);
    });
    const drawHighlights = (
      snapshot: CombatSceneSnapshot,
      hovered: TerrainHex | null,
    ) => {
      const settled = !!snapshot.settled;
      const hoveredTile = settled ? null : hovered;
      const action = settled ? undefined : snapshot.action;
      // The active actor only changes with the battle or once its round deadline passes.
      const expired =
        !settled &&
        Date.now() -
          snapshot.timeDiff -
          new Date(snapshot.battle.roundStartAt).getTime() >=
          COMBAT_SECONDS * 1000;
      const inputs = [
        snapshot.battle,
        snapshot.userId,
        action?.id,
        snapshot.actions,
        snapshot.timeDiff,
        snapshot.revision,
        settled,
        expired,
        hoveredTile?.name,
        scale(),
      ];
      if (
        inputs.length === highlightInputs.length &&
        inputs.every((input, index) => input === highlightInputs[index])
      )
        return;
      highlightInputs = inputs;
      const user = snapshot.battle.usersState.find(
        (user) => user.userId === snapshot.userId,
      );
      const active =
        !settled && user
          ? calcActiveUser(snapshot.battle, user.userId, snapshot.timeDiff, {
              precomputedUserId: user.userId,
              precomputedActions: snapshot.actions,
            }).actor
          : undefined;
      const sessionUserId = snapshot.viewer?.userId;
      const canUse =
        !settled &&
        !!user &&
        active?.userId === user.userId &&
        (!sessionUserId ||
          getTurnControl(active, sessionUserId, snapshot.battle).isUserTurn) &&
        actionPointsAfterAction(user, snapshot.battle, action).canAct;
      const key =
        getHighlightTilesCacheKey({
          actionId: action?.id,
          battleVersion: snapshot.battle.version,
          userId: snapshot.userId,
          longitude: user?.longitude ?? 0,
          latitude: user?.latitude ?? 0,
          canUseTile: canUse,
          hoverTileName: hoveredTile?.name ?? "",
        }) + JSON.stringify([snapshot.revision ?? 0, scale(), settled]);
      if (key === highlightKey) return;
      highlightKey = key;
      for (const graphics of outlineLayers.values()) graphics.clear();
      const plan = combatHighlightPlan({
        grid: data.grid,
        battle: snapshot.battle,
        user,
        action,
        actions: snapshot.actions,
        hovered: hoveredTile,
        canUse,
        timeDiff: snapshot.timeDiff,
        targetTiles: snapshot.targetTiles,
        sessionUserId,
      });
      for (const { layer, color, points } of combatHighlightEdges(
        plan.edges,
        data.terrain.faceOffsets,
      )) {
        const graphics = outlineLayers.get(layer);
        if (!graphics) continue;
        for (let index = 0; index < points.length; index += 4)
          graphics
            .moveTo(points[index] ?? 0, points[index + 1] ?? 0)
            .lineTo(points[index + 2] ?? 0, points[index + 3] ?? 0);
        graphics.stroke({ color, width: 1 / scale() });
      }
      terrain.setTints(plan.tints);
      desiredCursor = plan.valid ? "pointer" : "default";
    };
    const updateFrame = (sourceFrame: GameFrame, capture = false) => {
      const frame = game.visualEffects.spriteAnimations
        ? sourceFrame
        : { ...sourceFrame, reducedMotion: true };
      const snapshot = options.getSnapshot();
      clock =
        !capture && options.advance
          ? options.advance(frame.delta * 1000)
          : clock + frame.delta * 1000;
      if (options.advance || capture) {
        game.animation.uniforms.uTime = frame.reducedMotion ? 0 : clock / 1000;
        game.animation.update();
      }
      lastFrameAt = performance.now();
      const seeking = seekPending;
      seekPending = false;
      playback.receive(snapshot.battle);
      const instant =
        seeking ||
        frame.reducedMotion ||
        !snapshot.active ||
        capture ||
        !!options.staticActors ||
        !!options.advance;
      if (instant) presentation.clear();
      // A transformation holds the field: replays queue behind it, input stays live.
      const presented =
        transformation.isPlaying() && !instant
          ? playback.presented()
          : playback.tick({
              now: clock,
              instant,
              moving: wasMoving,
              cue: actors.cue,
              projectilesArrived: effects.projectilesArrived,
            });
      let landedKnockout = false;
      if (!instant && presented !== lastPresented.battle) {
        const announcements = combatKnockouts(lastPresented.battle, presented);
        landedKnockout = announcements.some((event) => event.kind === "knockout");
        presentation.show(announcements, clock);
      }
      // The final health and log line are visible, but rewards wait for the knockout cue.
      const logVersion =
        playback.logVersion() ??
        (presentation.isFinishing()
          ? landedKnockout
            ? (snapshot.recordedVersion ?? lastPresented.battle.version)
            : (lastPresented.logVersion ?? lastPresented.battle.version)
          : undefined);
      let hits: CombatHit[] = NO_HITS;
      const arrival = instant
        ? undefined
        : findTransformation(lastPresented.battle, presented);
      if (
        presented !== lastPresented.battle ||
        logVersion !== lastPresented.logVersion
      ) {
        // Taken on every change, so lines never outlive the frames that landed them.
        const logged = playback.takeHits();
        // Previews and catch-up reads redraw a result without anything landing.
        if (
          !seeking &&
          snapshot.active &&
          !capture &&
          !options.staticActors &&
          !options.advance
        )
          hits = combatHits(lastPresented.battle, presented, logged);
        lastPresented = { battle: presented, logVersion };
        options.onPresent?.(lastPresented);
      }
      const view = { ...snapshot, battle: presented };
      if (
        dirty ||
        !previous ||
        view.battle !== previous.battle ||
        view.battle.version !== previous.battle.version ||
        snapshot.revision !== previous.revision ||
        snapshot.assets !== previous.assets ||
        snapshot.aggro !== previous.aggro ||
        snapshot.viewer !== previous.viewer ||
        snapshot.active !== previous.active ||
        snapshot.sound !== previous.sound ||
        snapshot.volume !== previous.volume
      )
        sync(view, seeking);
      if (seeking) {
        feedback.reset();
        transformation.reset();
      }
      if (arrival) transformation.start(arrival);
      const struck = new Map<string, { x: number; y: number; severity: HitSeverity }>();
      for (const { userId, amount, severity } of hits) {
        const head = actors.headPosition(userId);
        if (!head) continue;
        const direction = actors.hitDirection(userId, playback.actorId(userId));
        feedback.show({
          userId,
          amount,
          severity,
          x: head.x,
          y: head.y,
          dirX: direction.x,
        });
        const strongest = struck.get(userId)?.severity;
        if (
          amount < 0 &&
          (!strongest || SEVERITY_ORDER[severity] > SEVERITY_ORDER[strongest])
        )
          struck.set(userId, { ...direction, severity });
      }
      // One reaction per fighter, however many logged lines struck it.
      for (const [userId, { severity, ...direction }] of struck)
        actors.react(userId, direction, severity);
      showLabels(snapshot.showGridNumbers);
      showOutlines(snapshot.showHexOutlines);
      const pointer = controls.dragging() ? null : controls.pointer();
      const tile = pointer ? tileAt(pointer.x, pointer.y) : null;
      const actor = pointer ? actors.hit(pointer.x, pointer.y) : null;
      const effect = pointer ? effects.hit(pointer.x, pointer.y) : null;
      const hoverUser =
        actor?.userId ??
        (tile
          ? findUser(view.battle.usersState, tile.col, tile.row)?.userId
          : undefined);
      if (seeking || options.staticActors) actors.snap(seeking);
      const moving = actors.animate(frame, snapshot.userId, hoverUser, scale());
      updateFraming(view.battle);
      wasMoving = moving;
      effects.animate(
        clock,
        seeking || frame.reducedMotion,
        moving,
        effect?.id ?? null,
      );
      feedback.animate(clock, frame.reducedMotion, scale());
      presentation.animate(
        clock,
        frame.reducedMotion,
        game.renderer.width,
        game.renderer.height,
        snapshot.presentationTopInset ?? 0,
      );
      transformation.animate(clock, scale(), {
        x: camera.x,
        y: camera.y,
        halfWidth: game.renderer.width / (2 * scale()),
        halfHeight: game.renderer.height / (2 * scale()),
      });
      const user = snapshot.battle.usersState.find(
        (user) => user.userId === snapshot.userId,
      );
      const position = `${snapshot.userId}:${user?.longitude}:${user?.latitude}`;
      if (position !== followedPosition) {
        followedPosition = position;
        if (!controls.dragging()) hasManualCamera = false;
      }
      let cameraSettled = true;
      if (zoom > 1.5 && !options.focus && !hasManualCamera) {
        const tile =
          user && data.grid.getHex({ col: user.longitude, row: user.latitude });
        const actor = actors.container.getChildByLabel(snapshot.userId);
        if (tile && actor) {
          // Follow the rendered position so a long move cannot leave its walk cycle offscreen.
          const target = clampCamera({
            x: actor.x + tile.width / 2,
            y: actor.y + tile.height / 2,
          });
          const amount = frame.reducedMotion ? 1 : 1 - 0.9 ** (frame.delta * 60);
          camera = {
            x: camera.x + (target.x - camera.x) * amount,
            y: camera.y + (target.y - camera.y) * amount,
          };
          cameraSettled =
            Math.hypot(target.x - camera.x, target.y - camera.y) * scale() <
            CAMERA_SETTLED_PX;
        }
      }
      transform();
      reportAnchors();
      const breeze = sampleWorldWind(sourceFrame, scale(), game.visualEffects.wind);
      art.animate(frame, scale(), null, breeze);
      const lightDate =
        snapshot.lightDate ??
        (snapshot.cycleEnabled
          ? new Date(Date.now() - snapshot.timeDiff - (snapshot.sky?.shiftMs ?? 0))
          : null);
      weather.update(
        sourceFrame,
        snapshot.weather ??
          // A field without weather, such as an arena indoors, has none of the tutorial's.
          (snapshot.battle.background === "default" ? null : snapshot.sky?.weather) ??
          getWorldWeather(
            snapshot.battle.background,
            snapshot.weatherTime ?? Number.NaN,
          ),
        world.position,
        lightDate ? getWorldCycleBrightness(lightDate) : WORLD_DAY_BRIGHTNESS,
        scale(),
      );
      if (shadows)
        shadows.update(
          worldSunlight(lightDate, 60_000),
          {
            minX: camera.x - game.renderer.width / (2 * scale()),
            maxX: camera.x + game.renderer.width / (2 * scale()),
            minY: camera.y - game.renderer.height / (2 * scale()),
            maxY: camera.y + game.renderer.height / (2 * scale()),
          },
          sampleShadowWind(sourceFrame, scale(), game.visualEffects.wind),
        );
      else {
        const brightness =
          game.visualEffects.dayNight && lightDate
            ? getWorldCycleBrightness(lightDate)
            : WORLD_DAY_BRIGHTNESS;
        terrain.setLighting(brightness);
        art.setLighting(brightness);
        actors.setLighting(brightness);
      }
      drawHighlights(snapshot, tile);
      let cursor = nextCombatHoverCursor(desiredCursor, document.body.style.cursor);
      const isInteractive = options.interactive !== false;
      const isPannable = isInteractive && canPan();
      if (snapshot.settled && isInteractive) {
        cursor = isPannable && controls.dragging() ? "grabbing" : "pointer";
      } else if (isPannable && document.body.style.cursor !== "wait") {
        if (controls.dragging()) cursor = "grabbing";
        else if (desiredCursor === "default") cursor = "grab";
      }
      // Each write invalidates style and fires attribute observers; publish changes only.
      if (game.canvas.style.cursor !== cursor) game.canvas.style.cursor = cursor;
      const hoverTile = actor?.tile ?? tile;
      const hasGround =
        !snapshot.settled &&
        hoverTile &&
        view.battle.groundEffects.some(
          (effect) =>
            effect.longitude === hoverTile.col && effect.latitude === hoverTile.row,
        );
      const hover =
        !snapshot.settled &&
        pointer &&
        hoverTile &&
        snapshot.inspect &&
        (actor || hoverUser || hasGround)
          ? {
              tileKey: `${hoverTile.col},${hoverTile.row}`,
              userId: actor?.userId ?? hoverUser,
              position: { x: pointer.clientX, y: pointer.clientY },
            }
          : null;
      const nextHover = hover
        ? `${hover.tileKey}:${hover.userId}:${hover.position.x},${hover.position.y}`
        : "";
      if (nextHover !== hoverKey) {
        hoverKey = nextHover;
        options.onHover(hover);
      }
      if (effectsKnown) effectsShown = true;
      // Turns spend most of their time waiting, so idle fields slow to their decorative motion;
      // battle updates, input and loaded artwork invalidate the scene and present at once.
      const isAnimating =
        moving ||
        playback.isPlaying() ||
        transformation.isPlaying() ||
        presentation.isPlaying() ||
        feedback.active() > 0 ||
        actors.isAnimating() ||
        effects.isPlaying() ||
        controls.dragging() ||
        !cameraSettled;
      const isFrozen =
        frame.reducedMotion &&
        (sourceFrame.reducedMotion ||
          (!game.visualEffects.weather && !game.visualEffects.wind));
      game.setAnimating(
        snapshot.active,
        isAnimating || options.advance || weather.isFalling()
          ? MAX_FRAME_RATE
          : isFrozen
            ? STILL_FRAME_RATE
            : Math.max(
                AMBIENT_FRAME_RATE,
                actors.clipFrameRate(),
                effects.clipFrameRate(),
              ),
      );
    };
    options.onInvalidateReady?.(() => {
      dirty = true;
      game.invalidate();
    });
    game.setUpdate(updateFrame);
    game.setAnimating(initial.active);
    game.invalidate();
    // Autonomous turns wait for the scene, so it resolves once its fighters and active effects
    // can be seen; a turn landing earlier would lose its effects' arrival.
    await fightersReady;
    return {
      dispose: game.dispose,
      grid: data.grid,
      canvas: game.canvas,
      /** Camera buttons and map gestures use the same bounded zoom behavior. */
      zoomBy,
      /** Restore the entire field, including oversized fighters, and clear manual panning. */
      resetCamera,
      /** Samples scene milliseconds after pending actor/effect art settles; does not advance gameplay. */
      renderAt: async (timeMs: number) => {
        if (game.isDisposed()) return;
        clock = Math.max(0, timeMs);
        sync(options.getSnapshot());
        await Promise.all([actors.ready(), effectsReady, sceneryReady]);
        if (game.isDisposed()) return;
        updateFrame({ now: clock, delta: 0, reducedMotion: false }, true);
        game.renderer.render({ container: game.stage });
      },
      /** Present the current snapshot in place, discarding queued actions and transient visuals. */
      seek: () => {
        seekPending = true;
        dirty = true;
        game.invalidate();
      },
      refresh: () => {
        dirty = true;
        game.invalidate();
      },
      /** Actions are still replaying; a stalled render loop must not hold up the battle. */
      isPresenting: () =>
        (playback.isPlaying() ||
          transformation.isPlaying() ||
          presentation.isFinishing()) &&
        performance.now() - lastFrameAt < PRESENTATION_STALL_MS,
    };
  } catch (error) {
    game.dispose();
    throw error;
  }
};
/** Absolute camera scale and the fit bounds used to show a relative zoom percentage. */
export type CombatCameraView = {
  zoom: number;
  minimumZoom: number;
  maximumZoom: number;
};

/** The battle on the field and the newest log version it has reached while replaying. */
export type CombatPresented = { battle: ReturnedBattle; logVersion?: number };
export type CombatHover = {
  tileKey: string;
  userId?: string;
  /** Client pixels for positioning DOM tooltips. */
  position: { x: number; y: number };
};
export type CombatSceneSnapshot = {
  battle: ReturnedBattle;
  userId: string;
  viewer?: Pick<UserData, "userId" | "avatar" | "avatarLight" | "username">;
  action?: CombatAction;
  /** The battle is decided and holding its result on the field; a tap skips the replay. */
  settled?: boolean;
  /** Public performed-action details, bound to the exact cue the scene presents. */
  presentationAction?: CombatPresentationAction;
  /** Saved action version for recordings without live playback steps. */
  recordedVersion?: number;
  /** Keep action announcements below screen-space battlefield controls. */
  presentationTopInset?: number;
  actions: CombatAction[];
  timeDiff: number;
  /** Public/static previews stay at noon unless the world cycle is explicitly enabled. */
  cycleEnabled?: boolean;
  /** Authorized local previews affect scenery without advancing battle time. */
  lightDate?: Date | null;
  weather?: WorldWeather | null;
  /** The sky a player in the tutorial sees in place of the world's. */
  sky?: WorldSky | null;
  /** Live weather is independent of the day/night preference; static previews omit this clock. */
  weatherTime?: number;
  assets: GameAsset[];
  requestedIds: ReadonlySet<string>;
  /** Failed metadata releases readiness without creating artwork-less effect records. */
  assetsFailed?: boolean;
  aggro?: AggroDisplay;
  active: boolean;
  sound: boolean;
  volume: number;
  showGridNumbers: boolean;
  showHexOutlines: boolean;
  inspect: boolean;
  /** Change for in-place preview edits that preserve battle identity/version. */
  revision?: number;
  targetTiles?: TerrainHex[];
};
