import alea from "alea";
import type { Grid } from "honeycomb-grid";
import { Container, RenderLayer } from "pixi.js";
import { SECTOR_WALK_STEP_MS } from "@/drizzle/constants";
import type { MapAsset, VillageStructure } from "@/drizzle/schema";
import type { CharacterCatalog } from "@/libs/characterSprites/catalog";
import type { TerrainHex } from "@/libs/hexgrid";
import { hexGridHeightRatio } from "@/libs/hexgrid";
import type { MapAnchor, MapAnchors } from "@/libs/mapAnchors";
import {
  type WanderLeg,
  type WanderTile,
  wanderClock,
  wanderLeg,
  wanderProgress,
  wanderSpots,
} from "@/libs/overworldWander";
import { createBakedVillageLighting } from "@/libs/rendering/bakedVillageLighting";
import { getBackgroundColor } from "@/libs/rendering/biomes";
import {
  AMBIENT_FRAME_RATE,
  MAX_FRAME_RATE,
  STILL_FRAME_RATE,
} from "@/libs/rendering/frameLoop";
import { createMapControls } from "@/libs/rendering/mapControls";
import { createWorldSprites } from "@/libs/rendering/primitives/sprites";
import { createHexTerrain } from "@/libs/rendering/primitives/terrain";
import { createProjectedWorldLighting } from "@/libs/rendering/projectedWorldLighting";
import {
  createGameRenderer,
  type GameFrame,
  type GameRenderer,
} from "@/libs/rendering/runtime";
import {
  createTravelActors,
  type TravelActorHit,
  type TravelActorMovement,
  type TravelActorsSnapshot,
  travelActorKey,
} from "@/libs/rendering/scenes/travelActors";
import { travelSectorKey } from "@/libs/rendering/scenes/travelData";
import { createTravelPath } from "@/libs/rendering/scenes/travelPath";
import {
  travelViewportHeight,
  watchTravelViewport,
} from "@/libs/rendering/scenes/travelViewport";
import { createRenderScope } from "@/libs/rendering/scope";
import {
  applySectorTiles,
  type TerrainResultKey,
} from "@/libs/rendering/sectorGeneration";
import { createSectorGenerator } from "@/libs/rendering/sectorGenerationClient";
import type { WorldSpriteDescription } from "@/libs/rendering/sectorSprites";
import { type HexTerrainData, hexTerrainAt } from "@/libs/rendering/terrainData";
import { standingOffset } from "@/libs/rendering/terrainElevation";
import { boundsOverlap, type WorldBounds } from "@/libs/rendering/visibility";
import { worldSunlight } from "@/libs/rendering/worldSunlight";
import { createWorldWeather } from "@/libs/rendering/worldWeather";
import { getWorldWeather, type WorldWeather } from "@/libs/rendering/worldWeatherState";
import {
  MAX_SMALL_WORLD_WIND,
  MAX_WORLD_WIND,
  sampleWorldWind,
} from "@/libs/rendering/worldWind";
import type { DecorationAsset } from "@/libs/sector-map/decorations";
import { WORLD_LANDMARKS } from "@/libs/sector-map/landmarks";
import type { WindowNav } from "@/libs/sector-map/navigation";
import { prepareSectorGrid } from "@/libs/sector-map/sector-grid";
import type { TerrainSpec } from "@/libs/sector-map/terrains";
import type { NormalizedSectorMap } from "@/libs/sector-map/types";
import { planVillageWallWindow } from "@/libs/sector-map/village-walls";
import { npcWalkPose } from "@/libs/storyScene";
import { getBiomeFromTileType } from "@/libs/travel";
import {
  villageDutyNavigationMap,
  villageDutyPursuitPosition,
} from "@/libs/villageDuty";
import { clamp } from "@/utils/math";
import type { CharacterDirection } from "@/validators/characterSprites";
import type { MapLocation } from "@/validators/mapLocation";

/** Neighbouring sectors join seamlessly, so their terrain draws no outline between them. */
const SECTOR_OUTLINES = false;
/** Furthest out the sector camera zooms. */
const TRAVEL_MIN_ZOOM = 0.8;
/** Furthest in the sector camera zooms, including close tutorial encounters. */
export const TRAVEL_MAX_ZOOM = 5;
/** Keep the initial character scale readable across compact and wide map canvases. */
export const travelDefaultZoom = (width: number) =>
  clamp((2.4 * 600) / Math.max(1, width), TRAVEL_MIN_ZOOM, TRAVEL_MAX_ZOOM);
/** Scene-owned providers change only at the authored-village boundary, so other crossings retain their window. */
export const travelLightingMode = (sector: number) =>
  sector === WORLD_LANDMARKS.find((village) => village.name === "Akikaze")?.sector
    ? "baked"
    : "projected";

/**
 * Owns retained sector scopes. Initialization awaits the current sector's terrain;
 * scenery loads independently. updateWindow reconciles the remaining sectors and edits.
 */
export const createTravelScene = async (options: {
  characterCatalog?: CharacterCatalog;
  mount: HTMLElement;
  signal: AbortSignal;
  lightLayout: boolean;
  getSnapshot: () => TravelSnapshot;
  onError: (error: unknown) => void;
  /** Runs when sector terrain is usable, possibly before scenery or this factory finishes. */
  onReady: () => void;
  /** Client coordinates let DOM overlays open beside the tapped artwork. */
  onTap: (hit: TravelPick, client: { x: number; y: number }) => void;
  /** Touch selects through onTap; a missing pointer preserves DOM actions while entering them. */
  onHover: (
    structureId: string | null,
    locationId: string | null,
    pointerType: string | null,
  ) => void;
  onZoom: (zoom: number) => void;
  /** What overlays hold on to; the scene reports where those things stand as they move. */
  anchors?: MapAnchors;
  initialZoom: number;
  resolution?: number;
}) => {
  const logicalWidth = 1024;
  const displayRatio = () => {
    const map = options.getSnapshot().window[0]?.map;
    return map ? hexGridHeightRatio(map.width, map.height) : 0.7;
  };
  const game = await createGameRenderer({
    ...options,
    surface: "travel",
    characterCrowd: true,
    backgroundAlpha: 0.5,
    height: (width) =>
      options.mount.closest<HTMLElement>("[data-travel-viewport]")?.clientHeight ||
      (options.mount.closest('[data-world-expanded="true"]')
        ? window.innerHeight
        : travelViewportHeight(
            options.mount,
            width * displayRatio(),
            Math.min(window.innerHeight * 0.6, 600),
            { hasRowBelow: true },
          )),
  });
  game.own(watchTravelViewport(game.fit));
  game.canvas.style.filter = "none";
  try {
    // The camera moves this group without repacking unchanged descendant transforms.
    const world = new Container({ isRenderGroup: true }),
      terrainLayer = new Container(),
      terrainDrawLayer = new RenderLayer(),
      artLayer = new Container(),
      groundArtLayer = new RenderLayer(),
      actorGroundLayer = new RenderLayer(),
      depthLayer = new RenderLayer(),
      uiLayer = new RenderLayer();
    terrainDrawLayer.label = "travel-terrain";
    groundArtLayer.label = "travel-ground-art";
    actorGroundLayer.label = "travel-actor-ground";
    depthLayer.label = "travel-depth";
    uiLayer.label = "travel-overlay";
    const bakedVillage = travelLightingMode(options.getSnapshot().sector) === "baked";
    const bakedLighting = bakedVillage
      ? createBakedVillageLighting(game, world)
      : undefined;
    const shadows = bakedLighting ?? createProjectedWorldLighting(game, world);
    const lightingLayer = shadows.container;
    const weather = createWorldWeather(game, options.lightLayout);
    const sceneryBounds = new WeakMap<Container, WorldBounds>();
    const route = createTravelPath(),
      actors = createTravelActors(
        game,
        { ground: actorGroundLayer, depth: depthLayer, overlay: uiLayer },
        shadows,
        sceneryBounds,
      );
    game.own(route.dispose);
    // The route appears on the first tap; its program is linked before that frame.
    game.compileShaders(route.shader);
    // Sector scopes own artwork while terrain, scenery and actors share one lit world.
    lightingLayer.addChild(
      terrainDrawLayer,
      groundArtLayer,
      actorGroundLayer,
      actors.groundEffects.shadows,
      actors.groundEffects.lights,
      route.container,
      depthLayer,
    );
    world.addChild(
      terrainLayer,
      artLayer,
      lightingLayer,
      weather.container,
      uiLayer,
      actors.container,
    );
    game.stage.addChild(world);
    const sectors = new Map<number, TravelSector>();
    const movements = new Map<string, TravelActorMovement>();
    let sceneryScale = Number.NaN;
    /** Scenery currently painted over the viewer's actor. */
    const covering = new Set<Container>();
    /** Faded or easing scenery, with the opacity each sprite returns to. */
    const revealed = new Map<Container, number>();
    let covered: { bounds: WorldBounds; depth: number; art: number } | null = null,
      artRevision = 0;
    /** Scenery that can cover a figure, per placed art set: ground details and character art never do. */
    const candidatesByArt = new WeakMap<
      TravelSector["art"],
      TravelSector["art"]["entries"]
    >();
    const revealCandidates = (art: TravelSector["art"]) => {
      let candidates = candidatesByArt.get(art);
      if (!candidates) {
        candidates = art.entries.filter(
          (entry) => !entry.description.small && !entry.character,
        );
        candidatesByArt.set(art, candidates);
      }
      return candidates;
    };
    /** Ease scenery that hides the viewer translucent, and back once the viewer has moved on. */
    const revealViewer = (frame: GameFrame, userId: string | undefined) => {
      const body = userId ? actors.body(userId) : undefined;
      if (!sameCover(covered, body, artRevision)) {
        covered = body ? { ...body, art: artRevision } : null;
        covering.clear();
        if (body)
          for (const rendered of sectors.values()) {
            const { x, y } = rendered.position;
            // Sector-local extent of the body, so each placed sprite is tested without allocating.
            const minX = body.bounds.minX - x,
              maxX = body.bounds.maxX - x,
              minY = body.bounds.minY - y,
              maxY = body.bounds.maxY - y;
            if (
              maxX < -rendered.margin ||
              minX > logicalWidth + rendered.margin ||
              maxY < -rendered.margin ||
              minY > rendered.height + rendered.margin
            )
              continue;
            for (const entry of revealCandidates(rendered.art)) {
              if (entry.sprite.zIndex <= body.depth) continue;
              const { bounds } = entry;
              if (
                bounds.maxX < minX ||
                bounds.minX > maxX ||
                bounds.maxY < minY ||
                bounds.minY > maxY
              )
                continue;
              covering.add(entry.sprite);
            }
          }
      }
      for (const sprite of covering)
        if (!revealed.has(sprite)) revealed.set(sprite, sprite.alpha);
      if (!revealed.size) return;
      const blend = frame.reducedMotion ? 1 : -Math.expm1(-REVEAL_RATE * frame.delta);
      for (const [sprite, opacity] of revealed) {
        if (sprite.destroyed) {
          revealed.delete(sprite);
          continue;
        }
        const target = covering.has(sprite) ? opacity * REVEAL_OPACITY : opacity;
        if (sprite.alpha === target) {
          if (target === opacity) revealed.delete(sprite);
          continue;
        }
        const alpha = sprite.alpha + (target - sprite.alpha) * blend;
        sprite.alpha = Math.abs(target - alpha) < 0.01 ? target : alpha;
        game.invalidate();
      }
    };
    // Sectors leaving the window are freed one per task: destroying a sector's sprites and
    // meshes is long work, and a crossing retires a whole row of them.
    const retiring = new Map<number, TravelSector>();
    let retiringTimer: ReturnType<typeof setTimeout> | null = null;
    const disposeRetired = () => {
      retiringTimer = null;
      const next = retiring.entries().next().value;
      if (!next) return;
      retiring.delete(next[0]);
      next[1].scope.dispose();
      if (retiring.size) retiringTimer = setTimeout(disposeRetired, 0);
    };
    const retireSector = (id: number, sector: TravelSector) => {
      retiring.set(id, sector);
      retiringTimer ??= setTimeout(disposeRetired, 0);
    };
    game.own(() => {
      if (retiringTimer !== null) clearTimeout(retiringTimer);
      for (const sector of retiring.values()) sector.scope.dispose();
      retiring.clear();
    });
    /** Lights a sector's terrain mesh and interleaves it with every sector's terrain by row. */
    const showTerrain = (
      terrainScope: GameRenderer,
      terrain: TravelSector["terrain"],
      data: HexTerrainData,
      position: { x: number; y: number },
      dy: number,
    ) => {
      // The lit world supplies ambient color to neutral terrain and scenery together.
      terrain.setLighting(1);
      terrainScope.own(shadows.registerTerrain(terrain.container, data));
      terrain.container.position.copyFrom(position);
      terrain.setOrigin(position.x, position.y);
      terrain.setDepthBias(sectorDepthBias(dy));
      terrainLayer.addChild(terrain.container);
      // Interleave sector depths while retaining each sector's transform and ownership.
      terrainDrawLayer.attach(...terrain.container.children);
      terrainDrawLayer.sortRenderLayerChildren();
    };
    /** Keep draw order global while retained sector scopes continue owning their sprites. */
    const placeArt = (art: TravelSector["art"], position: { x: number; y: number }) => {
      sceneryScale = Number.NaN;
      artRevision++;
      art.attachLayers(
        { ground: groundArtLayer, world: depthLayer, ui: uiLayer },
        position.y,
      );
      for (const { sprite, bounds, description, character } of art.entries) {
        if (description.motion || character || description.shadowCaster === "character")
          continue;
        const wind =
          description.wind == null
            ? 0
            : description.small
              ? MAX_SMALL_WORLD_WIND
              : MAX_WORLD_WIND;
        // Fixed poses share the culling envelope, translated with their sector and swept by every gust.
        sceneryBounds.set(sprite, {
          minX: bounds.minX + position.x - wind,
          maxX: bounds.maxX + position.x + wind,
          minY: bounds.minY + position.y,
          maxY: bounds.maxY + position.y,
        });
      }
    };
    const pending = new Set<GameRenderer>();
    const generator = createSectorGenerator();
    let currentSceneryReady: Promise<void> = Promise.resolve();
    let generation = 0,
      disposed = false,
      zoom = options.initialZoom;
    let camera: { x: number; y: number } | null = null;
    let hasManualCamera = false;
    let actorsDirty = true,
      lastPath: string | null = null,
      hover = "",
      hoverTarget = "";
    let lastActorSnapshot: TravelSnapshot | null = null;
    let lastActorSyncAt = Number.NEGATIVE_INFINITY;
    let lastShowAmbient: boolean | undefined;
    const wanderSpotCache = new Map<string, WanderTile[]>();
    /** Each roaming member's current walk in world points; rebuilt only when its cycle moves on. */
    const wanderWalks = new Map<string, WanderWalk>();
    let wanderSpotsMap: NormalizedSectorMap | undefined;
    let isStill = false;
    /** The rate the latest frame requested, which paces the interval up to the next one. */
    let requestedRate = MAX_FRAME_RATE;
    let lastFrameInputs: ReturnType<typeof travelFrameInputs> | null = null;
    let zoomTimer: ReturnType<typeof setTimeout> | null = null;
    let actorSyncTimer: ReturnType<typeof setTimeout> | null = null;
    const scale = () => (game.renderer.width / logicalWidth) * zoom;
    const transform = (constrain = false) => {
      const s = scale();
      if (constrain && hasManualCamera && camera && sectors.size) {
        const entries = [...sectors.values()];
        const minX = Math.min(...entries.map((entry) => entry.position.x)),
          maxX = Math.max(...entries.map((entry) => entry.position.x + logicalWidth)),
          minY = Math.min(...entries.map((entry) => entry.position.y)),
          maxY = Math.max(...entries.map((entry) => entry.position.y + entry.height));
        const halfWidth = Math.min(game.renderer.width / (2 * s), (maxX - minX) / 2),
          halfHeight = Math.min(game.renderer.height / (2 * s), (maxY - minY) / 2);
        camera.x = clamp(camera.x, minX + halfWidth, maxX - halfWidth);
        camera.y = clamp(camera.y, minY + halfHeight, maxY - halfHeight);
      }
      world.scale.set(s, -s);
      // Move the whole map on backing pixels so nearest-sampled wall joints stay stable.
      // Quality changes density through a resize, which repeats this snap.
      const { resolution } = game.renderer;
      world.position.set(
        Math.round((game.renderer.width / 2 - (camera?.x ?? 0) * s) * resolution) /
          resolution,
        Math.round((game.renderer.height / 2 + (camera?.y ?? 0) * s) * resolution) /
          resolution,
      );
    };
    game.setResize(() => transform(true));
    /** Where an anchor stands in window coordinates, as the actors' `stance` gives it. */
    const anchorStance = (anchor: MapAnchor) => {
      if (anchor.kind === "actor") return actors.stance(anchor.key);
      if (anchor.kind === "objective") return actors.questMarker();
      const entry = sectors.get(anchor.sector);
      const tile = entry?.grid.getHex({ col: anchor.x, row: anchor.y });
      if (!entry || !tile) return undefined;
      const y = -tile.center.y + standingOffset(tile) + entry.position.y;
      return {
        x: -tile.center.x + tile.width / 2 + entry.position.x,
        y,
        top: y + tile.height,
        size: tile.height,
      };
    };
    if (options.anchors) {
      const stop = options.anchors.onWanted(() => game.invalidate());
      game.own(() => void stop());
    }
    /** Report every anchor an overlay holds on to in the canvas's CSS pixels. */
    const reportAnchors = () => {
      const { anchors } = options;
      if (!anchors) return;
      const s = scale(),
        { width, height } = game.renderer;
      for (const [id, { anchor }] of anchors.wanted()) {
        const stance = anchorStance(anchor);
        anchors.report(
          id,
          stance
            ? {
                x: world.position.x + stance.x * s,
                foot: world.position.y - stance.y * s,
                top: world.position.y - stance.top * s,
                tile: stance.size * s,
                width,
                height,
              }
            : null,
        );
      }
    };
    const pick = (x: number, y: number): TravelPick => {
      const snapshot = options.getSnapshot(),
        s = scale();
      const wx = (x - world.position.x) / s;
      const wy = (world.position.y - y) / s;
      let tile: TravelPick["tile"] = null;
      for (const [sector, entry] of sectors) {
        const hit = hexTerrainAt(
          entry.grid,
          entry.data.faceOffsets,
          wx - entry.position.x,
          wy - entry.position.y,
        );
        if (hit) {
          tile = { sector, hex: hit };
          break;
        }
      }
      let structureId: string | null = null,
        locationId: string | null = null;
      const current = sectors.get(snapshot.sector);
      const entries = current?.art.entries ?? [];
      for (let index = entries.length - 1; index >= 0; index--) {
        const entry = entries[index];
        if (!entry?.description.structureId && !entry?.description.locationId) continue;
        if (entry.containsPoint?.(x, y)) {
          structureId ??= entry.description.structureId ?? null;
          locationId ??= entry.description.locationId ?? null;
        }
      }
      return { tile, structureId, locationId, actor: actors.hit(x, y) };
    };
    const controls = createMapControls(game, {
      enabled: () => {
        const snapshot = options.getSnapshot();
        return snapshot.enabled && sectors.has(snapshot.sector);
      },
      tap: (x, y, client) => options.onTap(pick(x, y), client),
      // The frame draws the hover highlight, cursor and route preview of this target.
      hoverChanged: (x, y) =>
        (options.getSnapshot().enabled ? pickTarget(pick(x, y)) : "") !== hoverTarget,
      pan: (dx, dy) => {
        if (!camera) return;
        hasManualCamera = true;
        camera.x -= dx / scale();
        camera.y += dy / scale();
        transform(true);
      },
      zoom: (factor) => {
        zoom = clamp(zoom * factor, TRAVEL_MIN_ZOOM, TRAVEL_MAX_ZOOM);
        transform(true);
        if (zoomTimer !== null) clearTimeout(zoomTimer);
        zoomTimer = setTimeout(() => options.onZoom(zoom), 300);
      },
    });
    const setBackground = (map: NormalizedSectorMap) => {
      game.setBackground(
        getBackgroundColor(map.tiles[0]?.battleBiome ?? "ground").color,
      );
    };
    // Account refreshes do not change terrain topology; retain the field's per-sector results.
    let shoreline: {
      key: string;
      keys: Map<number, TerrainResultKey>;
    } | null = null;
    /** Latest request wins; completed sectors remain usable until departure or successful replacement. */
    const updateWindow = async (initial = false) => {
      for (const scope of pending) scope.dispose();
      pending.clear();
      const token = ++generation,
        snapshot = options.getSnapshot();
      const center = snapshot.window.find((entry) => entry.dx === 0 && entry.dy === 0);
      if (!center) return;
      const first = sectors.get(center.sector);
      if (!first && sectors.size > 0) {
        camera = null;
        hasManualCamera = false;
      }
      const mapWidth = center.map.width,
        mapHeight = center.map.height;
      const hexWidth = logicalWidth / (mapWidth - 0.25 * (mapWidth - 1));
      const spanX = mapWidth * hexWidth * 0.75,
        spanY = mapHeight * hexWidth * 0.5;
      const anchor = first?.position ?? { x: 0, y: 0 };
      // Bound coordinate growth after long journeys; shift the camera with the world.
      const rebase = Math.abs(anchor.x) > spanX * 60 || Math.abs(anchor.y) > spanY * 60;
      if (rebase && camera) {
        camera.x -= anchor.x;
        camera.y -= anchor.y;
      }
      const origin = rebase ? { x: 0, y: 0 } : anchor;
      const wanted = new Map(snapshot.window.map((entry) => [entry.sector, entry]));
      for (const [id, entry] of sectors)
        if (!wanted.has(id)) {
          sectors.delete(id);
          retireSector(id, entry);
        }
      // A sector walking back into the window replaces its retiring self at once.
      for (const id of wanted.keys()) {
        retiring.get(id)?.scope.dispose();
        retiring.delete(id);
      }
      // Load the current sector first, then neighbors. Each completed sector is immediately usable.
      const ordered = snapshot.window
        .filter((entry) => !initial || entry.sector === snapshot.sector)
        .sort(
          (a, b) =>
            Number(b.sector === snapshot.sector) - Number(a.sector === snapshot.sector),
        );
      const wallPlans = planVillageWallWindow(snapshot.window);
      // One terrain field spans the same aligned grid as travel, without changing its navigation.
      const hasTerrainField = !options.lightLayout;
      const sources = snapshot.window.map((entry) => {
        const locations = snapshot.locations.filter(
          (location) => location.sector === entry.sector,
        );
        return {
          dx: entry.dx,
          dy: entry.dy,
          sourceKey: travelSectorKey(
            entry,
            snapshot.libraryVersion,
            options.lightLayout,
            locations,
            wallPlans.get(entry.sector)?.foundationKeys,
          ),
          source: {
            sector: entry.sector,
            map: entry.map,
            structures: entry.structures,
            villageType: entry.villageType,
            globalTileType: entry.globalTileType,
            locations,
          },
        };
      });
      const sourceKeys = new Map(
        sources.map((entry) => [entry.source.sector, entry.sourceKey]),
      );
      const windowKey = JSON.stringify([
        hasTerrainField,
        sources.map((entry) => [
          entry.source.sector,
          entry.dx,
          entry.dy,
          entry.sourceKey,
        ]),
      ]);
      if (!shoreline || shoreline.key !== windowKey) {
        const keys = await generator.window({
          key: windowKey,
          logicalWidth,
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
        shoreline = { key: windowKey, keys };
      }
      const terrainResults = shoreline.keys;
      for (const entry of ordered) {
        if (disposed || token !== generation) return;
        const sourceKey = sourceKeys.get(entry.sector);
        if (sourceKey === undefined) continue;
        // A retained sector keeps its artwork while its own terrain results are unchanged.
        const terrainResult = terrainResults.get(entry.sector);
        const hasField = hasTerrainField && !!terrainResult;
        // Scenery stands on the sector's own terraces; its edge walls also read the tiles
        // across its borders, which change whenever the window moves past it.
        const artKey = sourceKey + (hasField ? `terrain:${terrainResult.inside}` : "");
        const key = artKey + (hasField ? `|${terrainResult.edge}` : "");
        const position = {
          x: origin.x + entry.dx * spanX,
          y: origin.y + entry.dy * spanY,
        };
        if (entry.sector === snapshot.sector)
          void bakedLighting?.preloadField(sourceKey, position);
        if (disposed || token !== generation) return;
        const existing = sectors.get(entry.sector);
        if (existing?.key === key) {
          // A crossing keeps a retained sector's world position but changes its row in the
          // window, which orders sector terrain back to front.
          existing.terrain.setDepthBias(sectorDepthBias(entry.dy));
          // Unchanged sectors keep their placement; re-placing every sprite costs a frame.
          if (
            existing.position.x !== position.x ||
            existing.position.y !== position.y
          ) {
            existing.position = position;
            existing.terrain.container.position.copyFrom(position);
            existing.terrain.setOrigin(position.x, position.y);
            existing.art.container.position.copyFrom(position);
            placeArt(existing.art, position);
          }
          // A retained neighbor may become occupied before the previous sector finishes its artwork.
          if (entry.sector === snapshot.sector)
            currentSceneryReady = existing.startScenery();
          continue;
        }
        // Only the edge changed: rebuild the terrain mesh under the sector's retained scenery.
        if (existing?.artKey === artKey && hasField) {
          if (!initial) {
            await yieldToFrame(game);
            if (disposed || token !== generation) return;
          }
          let data: HexTerrainData;
          try {
            const built = await generator.sector({
              window: windowKey,
              sector: entry.sector,
              artKey,
              edgeOnly: true,
            });
            if (
              disposed ||
              token !== generation ||
              sectors.get(entry.sector) !== existing
            )
              return;
            applySectorTiles(existing.grid, built.tiles);
            data = built.data;
          } catch (error) {
            if (!disposed && token === generation) throw error;
            return;
          }
          const terrainScope = createRenderScope(existing.scope);
          let terrain: TravelSector["terrain"];
          try {
            terrain = await createHexTerrain(terrainScope, data, SECTOR_OUTLINES);
          } catch (error) {
            // Retiring the sector or disposing the scene cancels its pending terrain.
            terrainScope.dispose();
            if (!disposed && token === generation) throw error;
            return;
          }
          if (
            disposed ||
            token !== generation ||
            sectors.get(entry.sector) !== existing
          ) {
            terrainScope.dispose();
            return;
          }
          existing.terrainScope.dispose();
          showTerrain(terrainScope, terrain, data, existing.position, entry.dy);
          Object.assign(existing, { key, data, terrain, terrainScope });
          const cached = cachedSectorData.get(entry.sector);
          if (cached?.artKey === artKey) Object.assign(cached, { key, data });
          if (
            existing.position.x !== position.x ||
            existing.position.y !== position.y
          ) {
            existing.position = position;
            terrain.container.position.copyFrom(position);
            terrain.setOrigin(position.x, position.y);
            existing.art.container.position.copyFrom(position);
            placeArt(existing.art, position);
          }
          if (entry.sector === snapshot.sector)
            currentSceneryReady = existing.startScenery();
          game.invalidate();
          continue;
        }
        // Each rebuilt sector is its own task, so the map keeps presenting frames while a
        // crossing builds the new edge of the window.
        if (!initial) {
          await yieldToFrame(game);
          if (disposed || token !== generation) return;
        }
        const scope = createRenderScope(game);
        pending.add(scope);
        try {
          const cached = cachedSectorData.get(entry.sector);
          let grid: Grid<TerrainHex>;
          let descriptions: WorldSpriteDescription[];
          let data: HexTerrainData;
          if (cached?.key === key) {
            grid = cached.grid;
            descriptions = cached.descriptions;
            data = cached.data;
          } else {
            const built = await generator.sector({
              window: windowKey,
              sector: entry.sector,
              artKey,
              edgeOnly: false,
            });
            if (disposed || token !== generation) {
              scope.dispose();
              return;
            }
            // Grids are cheap to prepare here; generation only adds the tile values it derives.
            const reusable = sectors.get(entry.sector) ?? cached;
            grid =
              reusable?.sourceKey === sourceKey
                ? reusable.grid
                : prepareSectorGrid(
                    logicalWidth,
                    alea(entry.sector + 1),
                    entry.globalTileType,
                    entry.structures,
                    entry.map,
                    snapshot.terrains,
                    entry.villageType,
                    wallPlans.get(entry.sector) ?? null,
                  ).grid;
            applySectorTiles(grid, built.tiles);
            descriptions = built.descriptions ?? [];
            data = built.data;
          }
          // Retain only CPU scenery data across navigation; each scene owns its GPU resources.
          cachedSectorData.delete(entry.sector);
          cachedSectorData.set(entry.sector, {
            key,
            artKey,
            sourceKey,
            grid,
            data,
            descriptions,
          });
          while (cachedSectorData.size > 9) {
            const oldest = cachedSectorData.keys().next().value;
            if (oldest === undefined) break;
            cachedSectorData.delete(oldest);
          }
          // Artwork and material maps must not hold walking or live actors behind a loading screen.
          const loadScenery = () => {
            if (scope.isDisposed())
              return Promise.resolve({
                error: new DOMException("Scenery cancelled", "AbortError"),
              });
            return createWorldSprites(scope, descriptions, shadows, true).then(
              (art) => ({ art }),
              (error: unknown) => ({ error }),
            );
          };
          // One promise races priority completion with occupation, so promotion cannot install art twice.
          let promoteScenery!: () => void;
          const promoted = new Promise<void>((resolve) => {
            promoteScenery = resolve;
          });
          // The occupied sector's artwork gets bandwidth and decoding time before the surrounding window.
          const scenery =
            entry.sector === snapshot.sector
              ? loadScenery()
              : Promise.race([currentSceneryReady, promoted]).then(loadScenery);
          const startScenery = () => {
            promoteScenery();
            return scenery.then(() => {});
          };
          if (entry.sector === snapshot.sector)
            currentSceneryReady = scenery.then(() => {});
          const terrainScope = createRenderScope(scope);
          const [terrain, art] = await Promise.all([
            createHexTerrain(terrainScope, data, SECTOR_OUTLINES),
            createWorldSprites(scope, [], shadows, true),
          ]);
          if (disposed || token !== generation) {
            scope.dispose();
            return;
          }
          if (!sectors.size && entry.sector === snapshot.sector) {
            const tile = grid.getHex({ col: snapshot.col, row: snapshot.row });
            if (tile)
              camera = {
                x: -tile.center.x + tile.width / 2 + position.x,
                y: -tile.center.y + tile.height / 2 + position.y,
              };
            transform();
            setBackground(entry.map);
          }
          showTerrain(terrainScope, terrain, data, position, entry.dy);
          art.container.position.copyFrom(position);
          artLayer.addChild(art.container);
          placeArt(art, position);
          existing?.scope.dispose();
          const installed: TravelSector = {
            key,
            artKey,
            sourceKey,
            scope,
            terrainScope,
            grid,
            data,
            terrain,
            art,
            startScenery,
            position,
            height:
              logicalWidth * hexGridHeightRatio(entry.map.width, entry.map.height),
            margin: (grid.toArray()[0]?.width ?? 50) * 3,
          };
          sectors.set(entry.sector, installed);
          void scenery
            .then((result) => {
              // Artwork may finish after navigation or a replacement of this sector.
              if (scope.isDisposed() || sectors.get(entry.sector) !== installed) return;
              if ("error" in result) {
                // Terrain and live actors remain usable; the next scene retries the artwork.
                console.warn("Travel scenery unavailable", result.error);
                return;
              }
              installed.art.dispose();
              installed.art = result.art;
              result.art.container.position.copyFrom(installed.position);
              artLayer.addChild(result.art.container);
              placeArt(result.art, installed.position);
              game.invalidate();
            })
            .catch((error: unknown) => {
              if (!scope.isDisposed()) options.onError(error);
            });
          // A ready callback may reconcile immediately; cancellation must only dispose uninstalled scopes.
          pending.delete(scope);
          actorsDirty = true;
          lastPath = null;
          game.invalidate();
          options.onReady();
          // Yield between sectors so input and already-loaded scenery can render.
          await new Promise<void>((resolve) => setTimeout(resolve, 0));
        } catch (error) {
          scope.dispose();
          if (!disposed && token === generation) throw error;
        } finally {
          pending.delete(scope);
        }
      }
      const activeMap = options
        .getSnapshot()
        .window.find((entry) => entry.sector === options.getSnapshot().sector)?.map;
      if (activeMap) setBackground(activeMap);
    };
    // Presence and movement arrive through refs; poll their identities without redrawing a frozen map.
    const snapshotTimer = setInterval(() => {
      if (disposed || !isStill) return;
      try {
        const inputs = travelFrameInputs(options.getSnapshot());
        if (inputs.some((input, index) => input !== lastFrameInputs?.[index]))
          game.invalidate();
      } catch (error) {
        game.dispose();
        options.onError(error);
      }
    }, 100);
    game.own(() => {
      disposed = true;
      generation++;
      clearInterval(snapshotTimer);
      if (zoomTimer !== null) clearTimeout(zoomTimer);
      if (actorSyncTimer !== null) clearTimeout(actorSyncTimer);
    });
    game.setUpdate((sourceFrame) => {
      const frame = game.visualEffects.spriteAnimations
        ? sourceFrame
        : { ...sourceFrame, reducedMotion: true };
      const snapshot = options.getSnapshot(),
        entry = sectors.get(snapshot.sector);
      const isPreparing = snapshot.viewer?.status === "TRAVEL";
      const isFrozen =
        frame.reducedMotion &&
        (sourceFrame.reducedMotion ||
          (!game.visualEffects.weather && !game.visualEffects.wind));
      // Frozen motion leaves only lighting, which follows the world clock over minutes.
      const isLit =
        game.visualEffects.sunlight ||
        game.visualEffects.dayNight ||
        game.visualEffects.localLights;
      isStill = isPreparing || isFrozen;
      const isContinuous = !isPreparing && (!isFrozen || isLit);
      const pacedRate = requestedRate;
      lastFrameInputs = travelFrameInputs(snapshot);
      if (isPreparing || !entry) {
        requestedRate = isFrozen ? STILL_FRAME_RATE : MAX_FRAME_RATE;
        game.setAnimating(isContinuous, requestedRate);
        return;
      }
      movements.clear();
      for (const [userId, step] of snapshot.motionSteps ?? []) {
        const from = sectors.get(step.from.sector),
          to = sectors.get(step.to.sector);
        const a = from?.grid.getHex({ col: step.from.x, row: step.from.y });
        const b = to?.grid.getHex({ col: step.to.x, row: step.to.y });
        if (!from || !to || !a || !b) continue;
        const progress = frame.reducedMotion
          ? 1
          : Math.max(
              0,
              Math.min(1, (frame.now - step.startedAt) / SECTOR_WALK_STEP_MS),
            );
        const ax = -a.center.x + from.position.x,
          ay = -a.center.y + standingOffset(a) + from.position.y;
        const bx = -b.center.x + to.position.x,
          by = -b.center.y + standingOffset(b) + to.position.y;
        movements.set(userId, {
          x: ax + (bx - ax) * progress - entry.position.x,
          y: ay + (by - ay) * progress - entry.position.y,
          to: { x: bx - entry.position.x, y: by - entry.position.y },
          direction: progress < 1 ? step.direction : null,
          facing: step.facing,
        });
      }
      // Roaming NPCs follow the shared wander timeline on the server-corrected clock.
      const wanderEntry = snapshot.window.find((w) => w.sector === snapshot.sector);
      const wanderMap = wanderEntry?.map;
      const dutyMap =
        wanderEntry &&
        villageDutyNavigationMap(wanderEntry.map, wanderEntry.structures);
      if (dutyMap !== wanderSpotsMap) {
        wanderSpotsMap = dutyMap;
        wanderSpotCache.clear();
        wanderWalks.clear();
      }
      const clock = snapshot.weatherTime ?? Date.now();
      /** Walk an NPC between two tiles; reduced motion stands it on the nearer one. */
      const walkBetween = (
        actorKey: string,
        pose: { from: WanderTile; to: WanderTile; progress: number; isMoving: boolean },
        standing?: CharacterDirection,
      ) => {
        const from = entry.grid.getHex({ col: pose.from.x, row: pose.from.y });
        const to = entry.grid.getHex({ col: pose.to.x, row: pose.to.y });
        if (!from || !to) return false;
        const progress = frame.reducedMotion
          ? Math.round(pose.progress)
          : pose.progress;
        movements.set(actorKey, {
          x: -from.center.x + (-to.center.x + from.center.x) * progress,
          y:
            -from.center.y +
            standingOffset(from) +
            (-to.center.y + standingOffset(to) + from.center.y - standingOffset(from)) *
              progress,
          direction: pose.isMoving && !frame.reducedMotion ? "horizontal" : null,
          facing: to.center.x > from.center.x ? 1 : -1,
          standing,
        });
        return true;
      };
      for (const user of wanderMap ? snapshot.users : []) {
        if (user.npcWalk) {
          const pose = npcWalkPose(user.npcWalk, clock);
          if (pose) walkBetween(travelActorKey(user), pose, user.npcWalk.facing ?? 2);
          continue;
        }
        const wander = user.npcWander;
        if (!wander || !wanderMap) continue;
        const actorKey = travelActorKey(user);
        if (wander.pursuit) {
          const pose = villageDutyPursuitPosition(wander.pursuit, clock);
          if (
            pose &&
            walkBetween(actorKey, {
              ...pose,
              isMoving: pose.progress > 0 && pose.progress < 1,
            })
          )
            continue;
        }
        const key = `${wander.seed}:${wander.anchor.x}:${wander.anchor.y}:${wander.radius}:${wander.wildOnly}:${wander.villageOnly ?? false}`;
        let spots = wanderSpotCache.get(key);
        if (!spots) {
          spots = wanderSpots(
            user.isVillageDuty ? (dutyMap ?? wanderMap) : wanderMap,
            wander.anchor,
            wander.radius,
            wander.wildOnly,
            wander.villageOnly,
          );
          wanderSpotCache.set(key, spots);
        }
        const config = { ...wander, spots };
        const { cycle, into } = wanderClock(config, clock);
        let walk = wanderWalks.get(actorKey);
        if (
          walk?.wander.seed !== wander.seed ||
          walk.wander.anchor.x !== wander.anchor.x ||
          walk.wander.anchor.y !== wander.anchor.y ||
          walk.wander.radius !== wander.radius ||
          walk.wander.wildOnly !== wander.wildOnly ||
          walk.wander.villageOnly !== wander.villageOnly ||
          walk.cycle !== cycle
        ) {
          const leg = wanderLeg(config, user.npcMember ?? 0, cycle);
          const point = (tile: WanderTile, offset: WanderTile) => {
            const hex = entry.grid.getHex({ col: tile.x, row: tile.y });
            if (!hex) return null;
            // A herd member's offset from its leader's land spot pulls in rather than stand in
            // water, and stands on the terrace of the tile it ends up on.
            let share = 1,
              ground = hex;
            for (; share > 0; share -= 0.5) {
              const under = entry.grid.pointToHex(
                {
                  x: hex.x + offset.x * hex.width * share,
                  y: hex.y + offset.y * hex.height * share,
                },
                { allowOutside: false },
              );
              if (!under?.spec?.isWater) {
                ground = under ?? hex;
                break;
              }
            }
            return {
              x: -hex.center.x + offset.x * hex.width * share,
              y: -hex.center.y + offset.y * hex.height * share + standingOffset(ground),
            };
          };
          walk = {
            wander,
            cycle,
            leg,
            from: point(leg.from, leg.fromOffset),
            to: point(leg.to, leg.toOffset),
            via: leg.via ? point(leg.via, { x: 0, y: 0 }) : null,
          };
          wanderWalks.set(actorKey, walk);
        }
        const { from, to, via } = walk;
        if (!from || !to) continue;
        const walked = wanderProgress(walk.leg, into);
        const progress = frame.reducedMotion ? Math.round(walked) : walked;
        const at = alongWalk(from, via, to, progress);
        movements.set(actorKey, {
          x: at.x,
          y: at.y,
          direction:
            walked > 0 && walked < 1 && !frame.reducedMotion ? "horizontal" : null,
          facing: to.x < from.x ? 1 : -1,
        });
      }
      let isGliding = false;
      const tile = entry.grid.getHex({ col: snapshot.col, row: snapshot.row });
      if (tile) {
        const movement = movements.get(snapshot.viewer?.userId ?? "");
        const viewer = {
          x: (movement?.x ?? -tile.center.x) + tile.width / 2 + entry.position.x,
          y:
            (movement?.y ?? -tile.center.y + standingOffset(tile)) +
            tile.height / 2 +
            entry.position.y,
        };
        // Halfway between the viewer and the middle of the focus, from its foot to its top.
        const focus = snapshot.cameraFocus && anchorStance(snapshot.cameraFocus);
        const target = focus
          ? {
              x: (viewer.x + focus.x) / 2,
              y: (viewer.y + (focus.y + focus.top) / 2) / 2,
            }
          : viewer;
        if (!camera) camera = target;
        else if (!hasManualCamera) {
          // Exponential follow has the same response at every frame rate; reduced motion centers immediately.
          const blend = frame.reducedMotion ? 1 : -Math.expm1(-8 * frame.delta);
          camera.x += (target.x - camera.x) * blend;
          camera.y += (target.y - camera.y) * blend;
          if (Math.hypot(target.x - camera.x, target.y - camera.y) * scale() < 0.1)
            camera = target;
          // A still scene presents only when invalidated, so a glide asks for its next frame.
          else {
            isGliding = true;
            game.invalidate();
          }
        }
      }
      transform();
      actors.container.position.copyFrom(entry.position);
      const halfWidth = game.renderer.width / (2 * scale());
      const halfHeight = game.renderer.height / (2 * scale());
      // Actor culling uses sector-local world coordinates, independent of camera zoom and sector offset.
      if (camera)
        actors.setViewport(
          {
            minX: camera.x - halfWidth - entry.position.x,
            maxX: camera.x + halfWidth - entry.position.x,
            minY: camera.y - halfHeight - entry.position.y,
            maxY: camera.y + halfHeight - entry.position.y,
          },
          scale(),
        );
      const actorSnapshot: TravelActorsSnapshot = {
        ...snapshot,
        grid: entry.grid,
        showAmbient: game.visualEffects.wildlife,
      };
      // Every walking step bumps the revision; positions between syncs come from the
      // published steps, so a crowd reconciles its actors a few times a second.
      if (
        actorsDirty ||
        !lastActorSnapshot ||
        (snapshot.actorRevision !== lastActorSnapshot.actorRevision &&
          sourceFrame.now - lastActorSyncAt >= ACTOR_SYNC_MS) ||
        snapshot.sector !== lastActorSnapshot.sector ||
        snapshot.viewer !== lastActorSnapshot.viewer ||
        snapshot.showUsers !== lastActorSnapshot.showUsers ||
        snapshot.bracketFilter !== lastActorSnapshot.bracketFilter ||
        snapshot.friendlyAttack !== lastActorSnapshot.friendlyAttack ||
        snapshot.wars !== lastActorSnapshot.wars ||
        snapshot.unmarkedObjectiveIds !== lastActorSnapshot.unmarkedObjectiveIds ||
        game.visualEffects.wildlife !== lastShowAmbient
      ) {
        actorsDirty = false;
        lastActorSyncAt = sourceFrame.now;
        lastActorSnapshot = snapshot;
        lastShowAmbient = game.visualEffects.wildlife;
        actors.sync(actorSnapshot);
      } else if (
        snapshot.actorRevision !== lastActorSnapshot.actorRevision &&
        actorSyncTimer === null
      ) {
        // A still scene presents only when invalidated, so a revision held back by the
        // throttle asks for the frame that reconciles it.
        actorSyncTimer = setTimeout(
          () => {
            actorSyncTimer = null;
            game.invalidate();
          },
          ACTOR_SYNC_MS - (sourceFrame.now - lastActorSyncAt),
        );
      }
      const breeze = sampleWorldWind(sourceFrame, scale(), game.visualEffects.wind);
      const viewport = camera
        ? {
            minX: camera.x - halfWidth,
            maxX: camera.x + halfWidth,
            minY: camera.y - halfHeight,
            maxY: camera.y + halfHeight,
          }
        : null;
      const refreshDetails = sceneryScale !== scale();
      for (const rendered of sectors.values()) {
        const bounds = {
          minX: rendered.position.x,
          maxX: rendered.position.x + logicalWidth,
          minY: rendered.position.y,
          maxY: rendered.position.y + rendered.height,
        };
        const visible = !viewport || boundsOverlap(bounds, viewport, rendered.margin);
        rendered.art.setRenderable(visible);
        // Terrain needs only one tile of edge clearance; tall scenery retains its wider margin.
        rendered.terrain.container.renderable =
          !viewport || boundsOverlap(bounds, viewport, rendered.margin / 3);
        if (camera)
          rendered.art.setViewport(
            {
              minX: camera.x - halfWidth - rendered.position.x,
              maxX: camera.x + halfWidth - rendered.position.x,
              minY: camera.y - halfHeight - rendered.position.y,
              maxY: camera.y + halfHeight - rendered.position.y,
            },
            Math.max(6, game.renderer.width * 0.0035) / scale(),
          );
        if (visible || refreshDetails)
          rendered.art.animate(frame, scale(), null, breeze);
      }
      // Apply this frame's light before posing shadows, including single-frame preview changes.
      const sun = worldSunlight(snapshot.lightDate, 60_000);
      actors.setSun(
        game.visualEffects.sunlight && game.visualEffects.shadows ? sun : null,
        !bakedLighting,
      );
      // Zoom can reclassify foreground scenery before actor contact order is resolved.
      actors.animate(frame, movements, !isStill, pacedRate);
      revealViewer(frame, snapshot.viewer?.userId);
      sceneryScale = scale();
      const pointer = controls.pointer();
      let hoverTile: TravelPick["tile"] = null;
      if (!pointer || !snapshot.enabled || controls.dragging()) {
        hoverTarget = "";
        actors.hover(null);
        if (hover !== "") {
          hover = "";
          options.onHover(null, null, pointer?.pointerType ?? null);
        }
        const cursor = controls.dragging() ? "grabbing" : "default";
        if (game.canvas.style.cursor !== cursor) game.canvas.style.cursor = cursor;
      } else {
        const hit = pick(pointer.x, pointer.y);
        hoverTarget = pickTarget(hit);
        hoverTile = hit.tile;
        actors.hover(hit.actor?.key ?? null);
        const hoverKey = `${hit.structureId}:${hit.locationId}:${pointer.pointerType}`;
        if (hoverKey !== hover) {
          hover = hoverKey;
          options.onHover(hit.structureId, hit.locationId, pointer.pointerType);
        }
        if (document.body.style.cursor !== "wait") {
          const cursor =
            hit.actor || hit.locationId || hit.structureId ? "pointer" : "default";
          if (game.canvas.style.cursor !== cursor) game.canvas.style.cursor = cursor;
        }
      }
      const selected = snapshot.routeTarget;
      const selectedTile =
        selected &&
        sectors.get(selected.sector)?.grid.getHex({
          col: selected.x,
          row: selected.y,
        });
      const isTravelling =
        selected &&
        (selected.sector !== snapshot.sector ||
          selected.x !== snapshot.col ||
          selected.y !== snapshot.row ||
          movements.has(snapshot.viewer?.userId ?? ""));
      const goal = !snapshot.enabled
        ? null
        : isTravelling && selectedTile
          ? { sector: selected.sector, hex: selectedTile }
          : hoverTile;
      const nav = snapshot.nav;
      const key =
        goal && !goal.hex.blocked
          ? `${snapshot.sector}:${snapshot.col},${snapshot.row}:${goal.sector}:${goal.hex.col},${goal.hex.row}:${generation}`
          : "";
      if (key !== lastPath) {
        lastPath = key;
        const points: { x: number; y: number }[] = [];
        const startEntry = snapshot.window.find(
          (candidate) => candidate.sector === snapshot.sector,
        );
        const goalEntry = snapshot.window.find(
          (candidate) => candidate.sector === goal?.sector,
        );
        const start =
          startEntry &&
          nav?.toUnified(startEntry.dx, startEntry.dy, snapshot.col, snapshot.row);
        const end =
          goalEntry &&
          goal &&
          nav?.toUnified(goalEntry.dx, goalEntry.dy, goal.hex.col, goal.hex.row);
        const path =
          key && start && end ? nav?.pathFinder.getShortestPath(start, end) : null;
        if (path && nav)
          for (const hex of path) {
            const local = nav.fromUnified(hex);
            const targetSector = snapshot.window.find(
              (candidate) => candidate.dx === local.dx && candidate.dy === local.dy,
            );
            const rendered = targetSector && sectors.get(targetSector.sector);
            const target = rendered?.grid.getHex({ col: local.col, row: local.row });
            if (!rendered || !target) {
              points.length = 0;
              break;
            }
            const offset =
              rendered.data.faceOffsets.get(`${target.col},${target.row}`) ?? 0;
            points.push({
              x: -target.center.x + target.width * 0.5 + rendered.position.x,
              y: -target.center.y + target.height * 0.5 + offset + rendered.position.y,
            });
          }
        route.set(points, tile?.width ?? 50);
      }
      route.animate(frame, actors.feet(snapshot.viewer?.userId ?? ""), scale());
      reportAnchors();
      const currentWeather =
        snapshot.weather ??
        getWorldWeather(
          getBiomeFromTileType(
            snapshot.window.find((region) => region.sector === snapshot.sector)
              ?.globalTileType ?? 1,
          ),
          snapshot.weatherTime ?? Number.NaN,
        );
      weather.update(
        sourceFrame,
        currentWeather,
        world.position,
        snapshot.brightness,
        scale(),
      );
      // Raindrops ring open water only while the rain itself is drawn.
      const rain =
        game.visualEffects.weather &&
        !sourceFrame.reducedMotion &&
        currentWeather.kind === "rain" &&
        Number.isFinite(currentWeather.intensity)
          ? currentWeather.intensity
          : 0;
      for (const rendered of sectors.values()) rendered.terrain.setRain(rain);
      // World lighting excludes the canvas UI and the actors' identity markers.
      bakedLighting?.blendSun(worldSunlight(snapshot.lightDate));
      if (viewport) shadows.update(sun, viewport, breeze);
      for (const rendered of sectors.values()) {
        rendered.art.setLighting(snapshot.brightness);
      }
      actors.setLighting(snapshot.brightness);
      requestedRate = travelFrameRate({
        isFrozen,
        isMoving:
          actors.isMoving() ||
          isGliding ||
          controls.dragging() ||
          revealed.size > 0 ||
          weather.isFalling(),
        clipFrameRate: actors.clipFrameRate(),
      });
      game.setAnimating(isContinuous, requestedRate);
    });
    await updateWindow(true);
    // A crossing delivers the new window, its dungeons and its quest placements separately;
    // requests that arrive together reconcile the window once.
    let windowRequest: Promise<void> | null = null;
    const requestWindowUpdate = () => {
      windowRequest ??= new Promise<void>((resolve) =>
        setTimeout(resolve, WINDOW_UPDATE_COALESCE_MS),
      ).then(() => {
        windowRequest = null;
        return disposed ? undefined : updateWindow();
      });
      return windowRequest;
    };
    return {
      dispose: game.dispose,
      setPaused: game.setPaused,
      sectors,
      fit: game.fit,
      updateWindow: requestWindowUpdate,
      setBackground,
      /** Resolves once the viewer's sector has its scenery, or never had any to wait for. */
      sceneryReady: () => currentSceneryReady,
      /** Whether scenery would be painted over a figure standing on a tile of a sector. */
      isTileCovered: (sector: number, at: { x: number; y: number }) => {
        const rendered = sectors.get(sector);
        const tile = rendered?.grid.getHex({ col: at.x, row: at.y });
        if (!rendered || !tile) return false;
        const left = -tile.center.x,
          foot = -tile.center.y + standingOffset(tile);
        return revealCandidates(rendered.art).some(
          ({ bounds }) =>
            bounds.minY <= foot &&
            bounds.maxY > foot &&
            bounds.minX < left + tile.width &&
            bounds.maxX > left,
        );
      },
      /** Client-space artwork bounds for DOM actions that follow pan, zoom and resize. */
      structureBounds: (id: string) => {
        const entry = sectors
          .get(options.getSnapshot().sector)
          ?.art.entries.find((entry) => entry.description.structureId === id);
        if (!entry) return null;
        const bounds = entry.sprite.getBounds();
        const canvas = game.canvas.getBoundingClientRect();
        const sx = canvas.width / game.renderer.width;
        const sy = canvas.height / game.renderer.height;
        return new DOMRect(
          canvas.left + bounds.x * sx,
          canvas.top + bounds.y * sy,
          bounds.width * sx,
          bounds.height * sy,
        );
      },
      /** Resume smooth character tracking after inspecting the map with a drag. */
      recenter: () => {
        hasManualCamera = false;
        game.invalidate();
      },
      clearHighlights: () => {
        lastPath = null;
        route.set([], 0);
        game.invalidate();
      },
    };
  } catch (error) {
    game.dispose();
    throw error;
  }
};
export type TravelWindowEntry = {
  sector: number;
  dx: number;
  dy: number;
  map: NormalizedSectorMap;
  structures: VillageStructure[];
  villageType: string | null;
  globalTileType: number;
};
export type TravelSnapshot = Omit<TravelActorsSnapshot, "grid"> & {
  /** Increment for user/presence changes; users-array identity alone does not reconcile actors. */
  actorRevision: number;
  window: TravelWindowEntry[];
  nav: WindowNav | null;
  col: number;
  row: number;
  enabled: boolean;
  /** Committed destination takes precedence over hover while the journey is in progress. */
  routeTarget?: { sector: number; x: number; y: number } | null;
  /** Ungated world-clock brightness; ambient and contact-shadow consumers apply their own preference. */
  brightness: number;
  motionSteps?: ReadonlyMap<
    string,
    import("@/libs/rendering/scenes/travelActors").TravelMotionStep
  >;
  /** Server-corrected cycle clock; null disables cycle-dependent directional lighting. */
  lightDate?: Date | null;
  /** Local visual override; the server-corrected live clock supplies regional weather otherwise. */
  weather?: WorldWeather | null;
  weatherTime?: number;
  decorations: Map<string, DecorationAsset>;
  terrains: Map<string, TerrainSpec>;
  /** Change when terrain, decoration or map-asset content changes to invalidate static artwork. */
  libraryVersion: string;
  locations: MapLocation[];
  mapAssets: Pick<MapAsset, "id" | "imageUrl" | "renderScale">[];
  /** Kept in view with the viewer: the camera follows the point halfway between them. */
  cameraFocus?: MapAnchor | null;
};
export type TravelPick = {
  tile: { sector: number; hex: TerrainHex } | null;
  actor: TravelActorHit | null;
  structureId: string | null;
  locationId: string | null;
};
export type TravelScene = Awaited<ReturnType<typeof createTravelScene>>;
type TravelSector = {
  margin: number;
  height: number;
  key: string;
  /** The source and the sector's own terraces: what its scenery depends on. */
  artKey: string;
  sourceKey: string;
  scope: GameRenderer;
  /** Owns the terrain mesh alone, so an edge-only rebuild replaces it under retained scenery. */
  terrainScope: GameRenderer;
  position: { x: number; y: number };
  grid: Grid<TerrainHex>;
  data: HexTerrainData;
  terrain: Awaited<ReturnType<typeof createHexTerrain>>;
  art: Awaited<ReturnType<typeof createWorldSprites>>;
  startScenery: () => Promise<void>;
};

type WanderPoint = { x: number; y: number };
type WanderWalk = {
  wander: NonNullable<TravelSnapshot["users"][number]["npcWander"]>;
  cycle: number;
  leg: WanderLeg;
  from: WanderPoint | null;
  to: WanderPoint | null;
  via: WanderPoint | null;
};

/**
 * Standing still, the map plays only slow decorative motion (wind, water, idle loops), so it
 * presents at the ambient rate or a faster visible loop's own rate. Walks on screen, camera
 * glides, drags, scenery fades and falling weather present at the full rate; frozen motion
 * leaves only lighting. Invalidations (zoom, ref updates, loaded artwork) still present at once.
 */
export const travelFrameRate = (state: {
  isFrozen: boolean;
  isMoving: boolean;
  clipFrameRate: number;
}) =>
  state.isFrozen
    ? STILL_FRAME_RATE
    : state.isMoving
      ? MAX_FRAME_RATE
      : Math.max(AMBIENT_FRAME_RATE, state.clipFrameRate);
/** Position along a walk, through `via` when the direct line was blocked. */
const alongWalk = (
  from: { x: number; y: number },
  via: { x: number; y: number } | null,
  to: { x: number; y: number },
  progress: number,
) => {
  if (!via)
    return {
      x: from.x + (to.x - from.x) * progress,
      y: from.y + (to.y - from.y) * progress,
    };
  const first = Math.hypot(via.x - from.x, via.y - from.y),
    second = Math.hypot(to.x - via.x, to.y - via.y);
  const along = progress * (first + second);
  if (along <= first || !second) {
    const t = first ? along / first : 1;
    return { x: from.x + (via.x - from.x) * t, y: from.y + (via.y - from.y) * t };
  }
  const t = (along - first) / second;
  return { x: via.x + (to.x - via.x) * t, y: via.y + (to.y - via.y) * t };
};

/** Identify everything a frame draws for the pointer's target: tile, actor and art. */
const pickTarget = ({ tile, actor, structureId, locationId }: TravelPick) =>
  `${tile?.sector}:${tile?.hex.col},${tile?.hex.row}:${actor?.key}:${structureId}:${locationId}`;

/** Capture ref-driven changes that need a frame even when decorative animation and lighting are disabled. */
const travelFrameInputs = (snapshot: TravelSnapshot) =>
  [
    snapshot.actorRevision,
    snapshot.sector,
    snapshot.viewer,
    snapshot.users,
    snapshot.col,
    snapshot.row,
    snapshot.window,
    snapshot.showUsers,
    snapshot.bracketFilter,
    snapshot.friendlyAttack,
    snapshot.wars,
    snapshot.unmarkedObjectiveIds,
    snapshot.nav,
    snapshot.enabled,
    snapshot.brightness,
    snapshot.routeTarget?.sector,
    snapshot.routeTarget?.x,
    snapshot.routeTarget?.y,
  ] as const;

/**
 * Retain CPU terrain and descriptions for up to nine sectors across navigation.
 * Live users and renderer resources stay scene-local; insertion order controls eviction.
 */
const cachedSectorData = new Map<
  number,
  {
    key: string;
    artKey: string;
    sourceKey: string;
    grid: Grid<TerrainHex>;
    data: HexTerrainData;
    descriptions: WorldSpriteDescription[];
  }
>();

/** Actor revisions reconcile at most this often; published steps animate positions between. */
const ACTOR_SYNC_MS = 100;

/** Window update requests arriving within this many milliseconds share one reconciliation. */
const WINDOW_UPDATE_COALESCE_MS = 50;

/** Hands the main thread back until the scene has presented a frame, or a task boundary without one. */
const yieldToFrame = (game?: Pick<GameRenderer, "afterFrame">) =>
  game?.afterFrame?.() ?? new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Whether the viewer's body and the placed artwork are unchanged since covering scenery was found. */
const sameCover = (
  previous: { bounds: WorldBounds; depth: number; art: number } | null,
  body: { bounds: WorldBounds; depth: number } | undefined,
  art: number,
) =>
  previous && body
    ? previous.art === art &&
      previous.depth === body.depth &&
      previous.bounds.minX === body.bounds.minX &&
      previous.bounds.maxX === body.bounds.maxX &&
      previous.bounds.minY === body.bounds.minY &&
      previous.bounds.maxY === body.bounds.maxY
    : !previous && !body;

/** Opacity factor of scenery painted over the viewer's own actor. */
const REVEAL_OPACITY = 0.45;
/** Exponential easing rate, per second, of scenery fading over and back from the viewer. */
const REVEAL_RATE = 10;

/** Sectors further back paint first, so raised terraces along a border cover the sector behind. */
const sectorDepthBias = (dy: number) => -dy * 0.001;
