import { line } from "honeycomb-grid";
import {
  Box3,
  BufferGeometry,
  Color,
  LineBasicMaterial,
  LineSegments,
  Vector3,
} from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { villageCast } from "@/libs/quest/villageCast";
import type { CharacterModelSources } from "@/libs/rendering/world3d/modelProfile";
import {
  lightOutdoorScene,
  outdoorSunlight,
} from "@/libs/rendering/world3d/outdoorLight";
import { createWorldScene } from "@/libs/rendering/world3d/scene";
import { sceneryRange } from "@/libs/rendering/world3d/scenery";
import {
  createWorldSector,
  type SectorPreviewData,
} from "@/libs/rendering/world3d/sector";
import {
  insideStructure,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";
import {
  worldGroundCorners,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { createWorldTravelActors } from "@/libs/rendering/world3d/travelActors";
import { brushCells } from "@/libs/sector-map/editing";
import type { SectorCoordinate } from "@/libs/sector-map/types";
import { getSectorTileKey, postCells } from "@/libs/sector-map/validation";

export type SectorTool = "inspect" | "paint" | "place" | "erase" | "move";
export interface SectorEditing {
  tool: SectorTool;
  grid: boolean;
  wide: boolean;
  selected?: SectorCoordinate;
  onPostCheck?: (map: SectorPreviewData["map"], problem?: string) => void;
  onFacings?: (angles: Map<string, number>) => void;
  onStroke: (cells: SectorCoordinate[], structureId?: string) => void;
  onHover: (cell?: SectorCoordinate) => void;
}

/** Keep one camera and WebGL context across edits. Swap in a complete landscape only once its assets are ready. */
export const createWorldSectorPreview = async (options: {
  mount: HTMLElement;
  sources?: CharacterModelSources;
  signal: AbortSignal;
  onError: (error: unknown) => void;
  data: SectorPreviewData;
  onMissingAssets: (count: number) => void;
  editing?: SectorEditing;
}) => {
  const { signal } = options;
  let editing = options.editing;
  const game = createWorldScene({
    ...options,
    surface: "sector-preview",
    height: editing ? () => options.mount.clientHeight : undefined,
  });
  const { camera, controls, canvas } = game;
  game.scene.background = new Color("#101d2c");
  game.scene.fog = null;
  let data = options.data;
  let sector: Awaited<ReturnType<typeof createWorldSector>> | undefined;
  let pending: AbortController | undefined;
  let cast: ReturnType<typeof createWorldTravelActors> | undefined;
  const point = (_sector: number, x: number, y: number) => {
    const tile = sector?.grid.getHex({ col: x, row: y });
    return tile
      ? {
          ...worldGroundPoint(tile, tile.width),
          y: worldGroundHeight(tile),
          openWater: !!tile.spec?.isWater && !tile.frozen,
        }
      : null;
  };
  const syncCast = () => {
    if (!sector) return;
    const hall = data.structures?.find((s) => s.route === "/missionhall");
    const { actors, visitors, landmarks } = villageCast(data.map, hall);
    // Staff need to check placement even without a live assignment.
    actors.push(...visitors.values());
    if (!cast && !actors.length && !landmarks.length) return;
    if (!cast) {
      cast = createWorldTravelActors({
        signal,
        sources: options.sources,
        point,
        map: () => data.map,
        near: () => true,
        invalidate: game.invalidate,
        pixelsPerMetre: () =>
          Math.abs(camera.projectionMatrix.elements[5]) * canvas.height * 0.5,
      });
      game.scene.add(cast.container);
    }
    cast.sync({
      users: actors,
      landmarks,
      sector: data.sector,
      viewer: undefined,
      grid: sector.grid,
      showUsers: true,
      bracketFilter: null,
      unmarkedObjectiveIds: new Set(),
    });
  };
  const outline = (color: number, opacity: number, order: number) => {
    const line = new LineSegments(
      new BufferGeometry(),
      new LineBasicMaterial({
        color,
        opacity,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
      }),
    );
    line.renderOrder = order;
    line.visible = false;
    game.scene.add(line);
    return line;
  };
  const grid = outline(0xcbe4f3, 0.28, 100);
  const focus = outline(0xffbf4b, 1, 101);
  const cursor = outline(0xffffff, 0.95, 102);
  // Show the real rotated footprint and point out from the entrance, even behind a roof.
  const buildingOutline = (cell: SectorCoordinate) => {
    const building = data.structures?.find(
      (s) => s.longitude === cell.x && s.latitude === cell.y,
    );
    const site =
      building && sector?.sites.find((s) => s.structureIds.includes(building.id));
    if (!site?.definition) return;
    const { point, yaw, definition } = site;
    const box = structureFootprint(point, definition, yaw);
    const at = (x: number, z: number) =>
      new Vector3(
        box.x + x * box.dz + z * box.dx,
        point.y + 0.1,
        box.z - x * box.dx + z * box.dz,
      );
    const w = box.halfWidth + 0.18,
      h = box.halfDepth + 0.18;
    const entrance = (x: number, z: number) =>
      new Vector3(
        point.x + x * box.dz + z * box.dx,
        point.y + 0.1,
        point.z - x * box.dx + z * box.dz,
      );
    const tip = entrance(0, 2.4);
    return [
      at(-w, -h),
      at(w, -h),
      at(w, -h),
      at(w, h),
      at(w, h),
      at(-w, h),
      at(-w, h),
      at(-w, -h),
      entrance(0, 0),
      tip,
      tip,
      entrance(0.7, 1.5),
      tip,
      entrance(-0.7, 1.5),
    ];
  };
  const draw = (line: typeof grid, cells: Iterable<SectorCoordinate>) => {
    const points: Vector3[] = [];
    for (const cell of cells) {
      const tile = sector?.grid.getHex({ col: cell.x, row: cell.y });
      if (!tile) continue;
      const bounds = line === focus && buildingOutline(cell);
      if (bounds) {
        points.push(...bounds);
        continue;
      }
      const corners = worldGroundCorners(tile).map(
        (p) => new Vector3(p.x, worldGroundHeight(tile) + 0.04, p.z),
      );
      for (const [i, p] of corners.entries()) points.push(p, corners[(i + 1) % 6] ?? p);
    }
    line.visible = points.length > 0;
    line.geometry.dispose();
    line.geometry = new BufferGeometry().setFromPoints(points);
    game.invalidate();
  };
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    pending?.abort();
    cast?.dispose();
    sector?.dispose();
    for (const line of [grid, focus, cursor]) {
      line.geometry.dispose();
      line.material.dispose();
    }
    game.dispose();
    signal.removeEventListener("abort", dispose);
  };
  signal.addEventListener("abort", dispose, { once: true });
  const home = () => {
    if (!sector) return;
    camera.zoom = canvas.width > canvas.height * 1.12 ? 1.13 : 1.04;
    game.fit(new Box3().setFromObject(sector.container), new Vector3(10, 43, 41));
    game.invalidate();
  };
  const zoom = (factor: number) => {
    camera.zoom = Math.max(
      controls.minZoom,
      Math.min(controls.maxZoom, camera.zoom * factor),
    );
    camera.updateProjectionMatrix();
    game.invalidate();
  };
  const highlight = () => draw(focus, editing?.selected ? [editing.selected] : []);
  const refreshGrid = () => draw(grid, editing?.grid ? data.map.tiles : []);
  const build = async (next: SectorPreviewData) => {
    pending?.abort();
    const controller = new AbortController();
    pending = controller;
    try {
      const fresh = await createWorldSector({ data: next, signal: controller.signal });
      if (controller.signal.aborted) {
        fresh.dispose();
        return;
      }
      const first = !sector;
      sector?.dispose();
      sector = fresh;
      syncCast();
      // Logical hex reachability cannot see a rotated building extending over another tile.
      if (editing?.onPostCheck) {
        const boxes = fresh.sites.flatMap((s) =>
          s.definition ? [structureFootprint(s.point, s.definition, s.yaw)] : [],
        );
        const blocked = next.map.anchors.find(
          (a) =>
            a.post &&
            postCells(a).some((cell) => {
              const p = point(next.sector, cell.x, cell.y);
              return p && boxes.some((box) => insideStructure(box, p.x, p.z, 0.65));
            }),
        );
        editing.onPostCheck(
          next.map,
          blocked ? `Move ${blocked.key} clear of the building footprint.` : undefined,
        );
      }
      editing?.onFacings?.(
        new Map(
          fresh.sites.flatMap(({ structureIds, yaw }) =>
            structureIds.map((id) => [id, Math.round((yaw * 180) / Math.PI)] as const),
          ),
        ),
      );
      options.onMissingAssets(fresh.missingAssets);
      game.scene.add(fresh.container);
      if (first) home();
      refreshGrid();
      highlight();
      game.invalidate();
    } catch (error) {
      if (!controller.signal.aborted) throw error;
    } finally {
      if (pending === controller) pending = undefined;
    }
  };
  const noon = outdoorSunlight();
  const updateLight = () => lightOutdoorScene(game, controls.target, noon);
  game.setOnChange(updateLight);
  game.setBeforeRender((view, shadow) => {
    cast?.update(performance.now(), 0, true);
    const detail = game.detail.scenery;
    const density = Math.abs(view.projectionMatrix.elements[5]) * canvas.height * 0.5;
    sector?.structures.updateDetail(
      () => density * (detail === "sparse" ? 0.67 : detail === "dense" ? 1.24 : 1),
      0,
      view.position,
      false,
      view,
    );
    sector?.scenery.updateCulling(view, shadow, sceneryRange(detail), canvas.height);
    sector?.walls.updateCulling(view, shadow);
  });
  // Let OrbitControls handle navigation. A brush owns only a primary stroke, never a camera drag.
  if (editing) {
    const pick = (event: PointerEvent) => {
      const tile = sector?.terrain.pick(game.rayAt(event));
      return tile ? { x: tile.col, y: tile.row } : undefined;
    };
    const stroke = new Map<string, SectorCoordinate>();
    let start: PointerEvent | undefined;
    let building: string | undefined;
    let hover: SectorCoordinate | undefined;
    const trace = (cell?: SectorCoordinate) => {
      if (cell?.x === hover?.x && cell?.y === hover?.y) return;
      const previous = hover;
      hover = cell;
      editing?.onHover(cell);
      if (cell && start && editing?.tool !== "inspect") {
        if (editing?.tool === "move") stroke.clear();
        // Browser pointer events can span several hexes during a quick drag.
        else if (previous && sector) {
          const path = sector.grid.traverse(
            line<TerrainHex>({
              start: { col: previous.x, row: previous.y },
              stop: { col: cell.x, row: cell.y },
            }),
          );
          for (const tile of path)
            stroke.set(getSectorTileKey(tile.col, tile.row), {
              x: tile.col,
              y: tile.row,
            });
        }
        stroke.set(getSectorTileKey(cell.x, cell.y), cell);
      }
      const path = stroke.size ? [...stroke.values()] : cell ? [cell] : [];
      draw(cursor, editing?.wide ? brushCells(data.map, path, true).values() : path);
    };
    const reset = () => {
      start = undefined;
      building = undefined;
      stroke.clear();
      hover = undefined;
      editing?.onHover();
      draw(cursor, []);
    };
    canvas.addEventListener(
      "pointerdown",
      (event) => {
        if (!event.isPrimary) {
          reset();
          return;
        }
        if (event.button !== 0 || event.altKey || !editing || !sector) return;
        start = event;
        if (editing.tool === "inspect") {
          const hits = game
            .rayAt(event)
            .intersectObject(sector.structures.container, true);
          for (let node = hits[0]?.object; node; node = node.parent ?? undefined) {
            if (node.userData.structureId) {
              building = node.userData.structureId;
              break;
            }
          }
          return;
        }
        event.stopImmediatePropagation();
        canvas.setPointerCapture(event.pointerId);
        hover = undefined;
        trace(pick(event));
      },
      { signal, capture: true },
    );
    canvas.addEventListener(
      "pointermove",
      (event) => {
        if (
          !event.isPrimary ||
          (event.buttons && (!start || editing?.tool === "inspect"))
        )
          return;
        trace(pick(event));
      },
      { signal },
    );
    canvas.addEventListener(
      "pointerup",
      (event) => {
        if (!start || start.pointerId !== event.pointerId || !editing) return;
        const cell = pick(event);
        if (editing.tool === "inspect") {
          if (
            Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 5
          ) {
            const structure = data.structures?.find((s) => s.id === building);
            const target = structure
              ? { x: structure.longitude, y: structure.latitude }
              : cell;
            if (target) editing.onStroke([target], building);
          }
        } else {
          trace(cell);
          if (stroke.size && (cell || editing.tool !== "move"))
            editing.onStroke([...stroke.values()]);
        }
        reset();
      },
      { signal },
    );
    canvas.addEventListener("pointercancel", reset, { signal });
    canvas.addEventListener(
      "pointerleave",
      () => {
        if (!start) reset();
      },
      { signal },
    );
  }
  try {
    await build(data);
    signal.throwIfAborted();
    updateLight();
    return {
      dispose,
      home,
      zoom,
      focusPost(key: string) {
        const anchor =
          data.map.anchors.find((a) => a.key === key) ??
          (key === "officer"
            ? data.structures?.find((s) => s.route === "/missionhall")
            : undefined);
        if (!anchor) return;
        const at =
          "longitude" in anchor
            ? point(data.sector, anchor.longitude, anchor.latitude)
            : point(data.sector, anchor.x, anchor.y);
        if (!at) return;
        home();
        const offset = camera.position.clone().sub(controls.target);
        controls.target.set(at.x, at.y, at.z);
        camera.position.copy(controls.target).add(offset);
        controls.update();
        zoom(5);
      },
      update(next: SectorPreviewData, mode?: SectorEditing) {
        const previous = editing;
        editing = mode;
        canvas.style.cursor = mode && mode.tool !== "inspect" ? "crosshair" : "grab";
        if (data !== next) {
          data = next;
          void build(next).catch(options.onError);
        } else {
          if (previous?.grid !== mode?.grid) refreshGrid();
          if (previous?.selected !== mode?.selected) highlight();
        }
      },
    };
  } catch (error) {
    dispose();
    throw error;
  }
};
