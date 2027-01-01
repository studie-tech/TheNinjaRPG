import type { GlobeQuestGoal } from "@/libs/mapLocations";
import { type MinimapMarker, minimapSymbols } from "@/libs/minimapMarkers";
import type { createWorldSector } from "@/libs/rendering/world3d/sector";
import { structureFootprint } from "@/libs/rendering/world3d/structureLayout";
import { WORLD_HEX_RADIUS, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import type { Footing } from "@/libs/sector-map/footing";
import { getSectorCompassBearing } from "@/libs/travelCompass";

type Model = Awaited<ReturnType<typeof createWorldSector>>;
type Sectors = ReadonlyMap<
  number,
  { model: Model; bounds: { min: Footing; max: Footing } }
>;
export type MinimapView = {
  canvas: HTMLCanvasElement;
  goals: readonly GlobeQuestGoal[];
  markers: readonly MinimapMarker[];
  northUp: boolean;
  guiding: boolean;
};

const radius = 80;
const scale = 2.4;
const tau = Math.PI * 2;

/** Cache the actual walkable terrain and obstacle footprints, local to the sector's moving origin. */
const paintSector = (model: Model) => {
  const tiles = model.grid.toArray();
  const first = tiles[0];
  if (!first) return;
  const start = worldGroundPoint(first, first.width);
  const x = start.x - WORLD_HEX_RADIUS;
  let z = start.z;
  let right = x;
  let bottom = z;
  const cells = tiles.map((tile) => {
    const p = worldGroundPoint(tile, tile.width);
    right = Math.max(right, p.x);
    z = Math.min(z, p.z);
    bottom = Math.max(bottom, p.z);
    return { tile, ...p };
  });
  z -= WORLD_HEX_RADIUS;
  const paper = document.createElement("canvas");
  const width = Math.ceil(right - x + WORLD_HEX_RADIUS);
  const height = Math.ceil(bottom - z + WORLD_HEX_RADIUS);
  paper.width = width * 3;
  paper.height = height * 3;
  const ctx = paper.getContext("2d");
  if (!ctx) return;
  ctx.scale(3, 3);
  ctx.translate(-x, -z);
  // Overlap by half a pixel to seal antialiased seams between adjoining hexes.
  const hex = new Path2D();
  for (let i = 0; i < 6; i++)
    hex.lineTo(
      (WORLD_HEX_RADIUS + 0.1) * Math.cos((i * tau) / 6),
      (WORLD_HEX_RADIUS + 0.1) * Math.sin((i * tau) / 6),
    );
  hex.closePath();
  for (const cell of cells) {
    const { tile, x, z } = cell;
    const key = tile.spec?.key;
    ctx.fillStyle =
      tile.frozen || key === "ice"
        ? "#8ab7bd"
        : tile.spec?.isWater
          ? "#346d80"
          : key === "snow"
            ? "#d2dad0"
            : key === "dessert"
              ? "#d4ab77"
              : tile.zone === "village"
                ? "#adab76"
                : key === "ground"
                  ? "#84985f"
                  : (tile.spec?.swatchColor ?? "#879665");
    ctx.translate(x, z);
    ctx.fill(hex);
    ctx.fillStyle = "rgba(36,49,32,0.10)";
    for (let i = 0; i < (tile.terrace ?? 0); i++) ctx.fill(hex);
    ctx.translate(-x, -z);
  }
  for (const tree of model.scenery.trunks.positions) {
    ctx.fillStyle = "#365d46";
    ctx.beginPath();
    ctx.arc(tree.x, tree.z, 1.35, 0, tau);
    ctx.fill();
    ctx.fillStyle = "#588052";
    ctx.beginPath();
    ctx.arc(tree.x - 0.2, tree.z - 0.3, 1, 0, tau);
    ctx.fill();
  }
  ctx.lineCap = "round";
  for (const { a, b, bridge } of model.streets) {
    const from = worldGroundPoint(a, a.tile.width);
    const to = worldGroundPoint(b, b.tile.width);
    ctx.strokeStyle = bridge ? "#e5aa66" : "#e4d3a2";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(from.x, from.z);
    ctx.lineTo(to.x, to.z);
    ctx.stroke();
  }
  ctx.fillStyle = "#493e39";
  for (const wall of model.walls.panels ?? []) {
    ctx.save();
    ctx.translate(wall.x, wall.z);
    ctx.rotate(-wall.angle);
    ctx.fillRect(-wall.span / 2 - 0.15, -0.54, wall.span + 0.3, 1.08);
    ctx.restore();
  }
  for (const { point, definition, yaw } of model.sites) {
    if (!definition) continue;
    const box = structureFootprint(point, definition, yaw);
    ctx.save();
    ctx.translate(box.x, box.z);
    ctx.rotate(-yaw);
    const w = box.halfWidth,
      h = box.halfDepth;
    ctx.fillStyle = "#423431";
    ctx.fillRect(-w, -h, 2 * w, 2 * h);
    ctx.fillStyle = "#aa573c";
    ctx.fillRect(-w + 0.4, -h + 0.4, 2 * w - 0.8, 2 * h - 0.8);
    ctx.fillStyle = "#e29b5d";
    ctx.fillRect(-w + 0.4, -h + 0.4, 2 * w - 0.8, h - 0.4);
    ctx.restore();
  }
  return { paper, x, z, width, height };
};

/** Camera yaw rotates north clockwise on the HUD. A distant destination stays on the rim. */
export const minimapPin = (
  dx: number,
  dz: number,
  rotation: number,
  zoom = scale,
  kind?: MinimapMarker["kind"],
) => {
  const distance = Math.hypot(dx, dz) * zoom;
  const angle = Math.atan2(dx, -dz) + rotation;
  // Badges can reach the last visible tile. Direction arrows need room below north.
  const edge = distance > (kind ? radius - 11 : radius - 23);
  const reach = edge ? radius - (kind ? 26 : 23) : distance;
  return {
    x: Math.sin(angle) * reach,
    y: -Math.cos(angle) * reach,
    angle,
    edge,
  };
};

/** Blit visible sector charts on the existing travel clock. No extra scene, frame loop or React updates. */
export const createTravelMinimap = (sectors: Sectors) => {
  const charts = new WeakMap<Model, ReturnType<typeof paintSector>>();
  const symbols = new Map<string, Path2D>();
  const occupied: { x: number; y: number }[] = [];
  let view: MinimapView | null = null;
  let previousSector: number | undefined;
  let previousX = 0,
    previousZ = 0,
    previousYaw = 0,
    previousTargetX: number | undefined,
    previousTargetZ: number | undefined;
  return {
    attach(next: MinimapView | null) {
      view = next;
      previousSector = undefined;
    },
    invalidate() {
      previousSector = undefined;
    },
    draw(player: Footing, yaw: number, sector: number, focus?: Footing) {
      if (!view) return;
      const { canvas, northUp, goals, guiding, markers } = view;
      const target = guiding ? focus : undefined;
      // Ignore subpixel drift without allocating a render key for every frame.
      if (
        sector === previousSector &&
        Math.abs(player.x - previousX) < 0.08 &&
        Math.abs(player.z - previousZ) < 0.08 &&
        Math.abs(yaw - previousYaw) < 0.003 &&
        target?.x === previousTargetX &&
        target?.z === previousTargetZ
      )
        return;
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      previousSector = sector;
      previousX = player.x;
      previousZ = player.z;
      previousYaw = yaw;
      previousTargetX = target?.x;
      previousTargetZ = target?.z;
      const rotation = northUp ? 0 : yaw;
      ctx.setTransform(2, 0, 0, 2, 160, 160);
      ctx.fillStyle = "#233d45";
      ctx.fillRect(-radius, -radius, 160, 160);
      ctx.save();
      ctx.rotate(rotation);
      const zoom = guiding ? 4 : scale;
      ctx.scale(zoom, zoom);
      const range = radius / zoom;
      for (const {
        model,
        bounds: { min, max },
      } of sectors.values()) {
        // Bounds are local even when a window crossing translates the sector root.
        const origin = model.container.position;
        const x = origin.x - player.x,
          z = origin.z - player.z;
        if (
          min.x + x > range ||
          max.x + x < -range ||
          min.z + z > range ||
          max.z + z < -range
        )
          continue;
        let chart = charts.get(model);
        if (!chart) {
          chart = paintSector(model);
          if (!chart) continue;
          charts.set(model, chart);
        }
        ctx.drawImage(chart.paper, x + chart.x, z + chart.z, chart.width, chart.height);
      }
      ctx.restore();
      const shade = ctx.createRadialGradient(0, 0, 38, 0, 0, 80);
      shade.addColorStop(0, "#15182000");
      shade.addColorStop(1, "#171421a8");
      ctx.fillStyle = shade;
      ctx.fillRect(-80, -80, 160, 160);
      ctx.save();
      ctx.rotate(rotation - yaw);
      ctx.fillStyle = "#fff6ca48";
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, 49, -2.14, -1);
      ctx.fill();
      ctx.restore();
      // Draw quests first. Keep service badges clear of objectives, the player and one another.
      occupied.length = 0;
      const mark = (dx: number, dz: number, marker?: MinimapMarker) => {
        const kind = marker?.kind;
        const pin = minimapPin(dx, dz, rotation, zoom, kind);
        if (kind) {
          if (pin.edge && !marker?.showBearing) return;
          if (pin.x ** 2 + pin.y ** 2 < 16 ** 2) return;
          for (const other of occupied)
            if ((other.x - pin.x) ** 2 + (other.y - pin.y) ** 2 < 17 ** 2) return;
        }
        occupied.push(pin);
        ctx.save();
        ctx.translate(pin.x, pin.y);
        if (kind && !pin.edge) {
          const symbol = minimapSymbols[kind];
          let path = symbols.get(kind);
          if (!path) {
            path = new Path2D(symbol.path);
            symbols.set(kind, path);
          }
          ctx.fillStyle = "#121c2c";
          ctx.strokeStyle = symbol.color;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.arc(0, 0, 8.5, 0, tau);
          ctx.fill();
          ctx.stroke();
          ctx.fillStyle = symbol.color;
          ctx.fill(path);
          ctx.restore();
          return;
        }
        ctx.strokeStyle = kind ? "#121c2c" : "#4a2617";
        ctx.lineWidth = 2;
        ctx.fillStyle = minimapSymbols[kind ?? "quests"].color;
        if (pin.edge) {
          ctx.rotate(pin.angle);
          ctx.beginPath();
          ctx.moveTo(0, -8);
          ctx.lineTo(8, 5);
          ctx.lineTo(0, 2);
          ctx.lineTo(-8, 5);
          ctx.closePath();
          ctx.stroke();
          ctx.fill();
        } else {
          ctx.rotate(Math.PI / 4);
          const size = Math.hypot(pin.x, pin.y) < 10 ? 10 : 6;
          ctx.fillRect(-size, -size, size * 2, size * 2);
          ctx.strokeRect(-size, -size, size * 2, size * 2);
        }
        ctx.restore();
      };
      const locate = (goal: GlobeQuestGoal | MinimapMarker) => {
        const marker = "kind" in goal ? goal : undefined;
        const model = sectors.get(goal.sector)?.model;
        const tile = goal.tile && model?.grid.getHex(goal.tile);
        if (tile && model) {
          const p = worldGroundPoint(tile, tile.width);
          mark(
            p.x + model.container.position.x - player.x,
            p.z + model.container.position.z - player.z,
            marker,
          );
        } else {
          if (marker && goal.tile) return;
          const bearing = getSectorCompassBearing(sector, goal.sector);
          if (!bearing || bearing.arrived) return;
          const angle = (bearing.angle * Math.PI) / 180;
          mark(100 * Math.sin(angle), -100 * Math.cos(angle), marker);
        }
      };
      for (const goal of goals) locate(goal);
      const north = { x: 72 * Math.sin(rotation), y: -72 * Math.cos(rotation) };
      occupied.push(north);
      for (const marker of markers) locate(marker);
      if (target) mark(target.x - player.x, target.z - player.z);
      ctx.save();
      ctx.rotate(rotation - yaw);
      ctx.beginPath();
      ctx.moveTo(0, -10);
      ctx.lineTo(7, 8);
      ctx.lineTo(0, 5);
      ctx.lineTo(-7, 8);
      ctx.closePath();
      ctx.lineJoin = "round";
      ctx.lineWidth = 2;
      ctx.strokeStyle = "#212330";
      ctx.stroke();
      ctx.fillStyle = "#fff9df";
      ctx.fill();
      ctx.restore();
      ctx.translate(north.x, north.y);
      ctx.fillStyle = "#41291f";
      ctx.beginPath();
      ctx.arc(0, 0, 8, 0, tau);
      ctx.fill();
      ctx.fillStyle = "#ffe5a0";
      ctx.font = "bold 12px sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("N", 0, 4);
    },
  };
};
