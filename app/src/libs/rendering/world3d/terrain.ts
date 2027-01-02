import type { Grid } from "honeycomb-grid";
import { HEX_ASPECT_RATIO } from "@/drizzle/constants";
import type { TerrainHex } from "@/libs/hexgrid";
import { type LinearColor, linearRenderColor } from "@/libs/rendering/color";
import { LAND_STEP, SEABED_STEP } from "@/libs/rendering/terrainElevation";
import { terrainBuffers } from "@/libs/rendering/world3d/terrainBuffers";
import { isWinterLandscape } from "@/libs/rendering/world3d/winterLandscape";
import { resolveWorldTerrainColors } from "@/libs/rendering/worldArt";
import { WORLD_HEX_RADIUS } from "@/libs/sector-map/footing";
import { BUILTIN_TERRAINS_BY_KEY, type TerrainSpec } from "@/libs/sector-map/terrains";
import { getNeighborCoordinates, getSectorTileKey } from "@/libs/sector-map/validation";

/** Metres from a hex centre to its corner; a cell leaves room for human-scale structures. */
export { WORLD_HEX_RADIUS };

/** Recover equilateral ground coordinates: east is +X, north is -Z and height is +Y. */
export const worldGroundPoint = (
  point: { x: number; y: number },
  hexWidth: number,
) => ({
  x: (point.x * 2 * WORLD_HEX_RADIUS) / hexWidth,
  z: (-point.y * Math.sqrt(3) * WORLD_HEX_RADIUS) / (hexWidth * HEX_ASPECT_RATIO),
});

/** Clockwise hex footprint shared by the rendered surface and its targeting overlays. */
export const worldGroundCorners = (tile: TerrainHex) => {
  const points = tile.corners.map((point) => worldGroundPoint(point, tile.width));
  // Clockwise ground-plane triangles have upward normals in Three's Y-up world.
  const area = points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    if (!q) return sum;
    return sum + p.x * q.z - q.x * p.z;
  }, 0);
  if (area > 0) points.reverse();
  return points;
};

/** Shared edges cancel on the perimeter, even where neighbouring terraces differ. */
export const worldGroundEdges = (
  selections: { tile: TerrainHex; color?: number }[],
  perimeter: boolean,
) => {
  const edges = new Map<
    string,
    { points: [number, number, number, number, number, number]; color: number }
  >();
  for (const { tile, color = 0 } of selections) {
    const height = worldGroundHeight(tile) + 0.045;
    const points = worldGroundCorners(tile);
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      const key = [a, b]
        .map((point) => `${Math.round(point.x * 1e5)},${Math.round(point.z * 1e5)}`)
        .sort()
        .join("/");
      if (perimeter && edges.delete(key)) continue;
      edges.set(perimeter ? key : `${height}/${key}`, {
        points: [a.x, height, a.z, b.x, height, b.z],
        color,
      });
    }
  }
  return edges.values();
};

/** Map a physical ground contact back into the authored sector grid. */
export const sectorGroundPoint = (point: { x: number; z: number }, width: number) => ({
  x: (point.x * width) / (2 * WORLD_HEX_RADIUS),
  y: (-point.z * width * HEX_ASPECT_RATIO) / (Math.sqrt(3) * WORLD_HEX_RADIUS),
});

export const WORLD_WATER_DROP = 0.18;

/** Terrain and actors share this physical height, including the recessed water surface. */
export const worldGroundHeight = (tile: TerrainHex) =>
  tile.spec?.isWater
    ? -WORLD_WATER_DROP
    : Math.max(0, tile.terrace ?? 0) * (tile.terraceRise ?? LAND_STEP * Math.sqrt(3));

/** Solid terrain elevation keeps bridge supports on the same seabed as the visible water pass. */
export const worldTerrainHeight = (tile: TerrainHex) =>
  tile.spec?.isWater
    ? worldGroundHeight(tile) -
      Math.max(1, -(tile.terrace ?? -1)) * SEABED_STEP * Math.sqrt(3)
    : worldGroundHeight(tile);

type Ground = { grid: Grid<TerrainHex>; roads: ReadonlySet<string>; winter: boolean };
type BorderTile = {
  col: number;
  row: number;
  tile: TerrainHex;
  winter: boolean;
  road: boolean;
};
export type TerrainBorder = ReadonlyMap<string, BorderTile>;

const paletteFor = (tile: TerrainHex, winter: boolean) => {
  const spec = tile.spec;
  if (!spec) throw new Error("3D terrain requires resolved tile materials");
  return winter && tile.battleBiome === "ocean" && !spec.isWater
    ? (BUILTIN_TERRAINS_BY_KEY.get("snow") ?? spec)
    : spec;
};

const landColourBand = (level: number) => (level < 0.45 ? 0 : level < 0.8 ? 1 : 2);

/** Include all owners of a mixed corner, even across a diagonal sector boundary.
 * Uniform runs need no extra samples or rebuild when the window moves. */
export const worldTerrainBorder = (
  ground: Ground,
  width: number,
  height: number,
  neighbour: (dx: number, dy: number) => Ground | undefined,
) => {
  const border = new Map<string, BorderTile>();
  for (const tile of ground.grid) {
    if (tile.col > 0 && tile.col < width - 1 && tile.row > 0 && tile.row < height - 1)
      continue;
    const outside: BorderTile[] = [];
    let mixed = false;
    const palette = paletteFor(tile, ground.winter);
    const band =
      palette.isWater || palette.key === "ice" ? undefined : landColourBand(tile.level);
    for (const { x, y } of getNeighborCoordinates({ x: tile.col, y: tile.row })) {
      const dx = Math.floor(x / width),
        dy = Math.floor(y / height);
      const owner = dx || dy ? neighbour(dx, dy) : ground;
      const other = owner?.grid.getHex({ col: x - dx * width, row: y - dy * height });
      if (!other || !owner) continue;
      if (
        palette.key !== paletteFor(other, owner.winter).key ||
        (band !== undefined && band !== landColourBand(other.level)) ||
        tile.frozen !== other.frozen ||
        worldTerrainHeight(tile) !== worldTerrainHeight(other)
      )
        mixed = true;
      if (dx || dy)
        outside.push({
          col: x,
          row: y,
          tile: other,
          winter: owner.winter,
          road: owner.winter && owner.roads.has(getSectorTileKey(other.col, other.row)),
        });
    }
    if (mixed)
      for (const sample of outside)
        border.set(getSectorTileKey(sample.col, sample.row), sample);
  }
  const revision = JSON.stringify(
    Array.from(border, ([position, { tile, winter, road }]) => [
      position,
      paletteFor(tile, winter).key,
      tile.level,
      worldTerrainHeight(tile),
      tile.frozen,
      road,
    ]),
  );
  return { border, revision };
};

/**
 * One colour mesh per solid/water pass, with only exposed cliff faces. Triangle ownership
 * preserves exact elevated-hex picking without per-tile objects or a second hit-test plane.
 */
export const buildWorldTerrain = (
  grid: Grid<TerrainHex>,
  roads?: ReadonlySet<string>,
  border?: TerrainBorder,
  cap?: { direction: number; width: number; height: number; sector: number },
) => {
  const tiles = grid.toArray();
  const winter = isWinterLandscape(tiles);
  const transition: number[] = [];
  const solid = buffer(transition),
    water = buffer();
  const shoreline: [Point, Point][] = [],
    iceEdge: [Point, Point][] = [];
  type Edge = { surface: Surface; adjacent: (Surface | undefined)[]; index: number };
  const edges = new Map<number, Map<number, Edge>>();
  const ice: IceCell[] = [];
  const quay: { a: Point; b: Point; centre: Point; y: number; water: boolean }[] = [];
  const seabed = linearRenderColor("#687d78");
  const wetSide = linearRenderColor("#566d67");
  const drySide = linearRenderColor("#77745e");
  const seaColour = linearRenderColor(winter ? "#336487" : "#5c9b9d");
  // Tiles share immutable swatches within this build, including custom palettes.
  const palettes = new Map<TerrainSpec, [LinearColor, LinearColor, LinearColor]>();
  const visit = (tile: TerrainHex, outside?: BorderTile) => {
    const palette = paletteFor(tile, outside?.winter ?? winter);
    let colour = seabed;
    if (!palette.isWater) {
      let colours = palettes.get(palette);
      if (!colours) {
        const [low, mid, high] = resolveWorldTerrainColors(palette);
        colours = [
          linearRenderColor(low),
          linearRenderColor(mid),
          linearRenderColor(high),
        ];
        palettes.set(palette, colours);
      }
      colour = colours[landColourBand(tile.level)];
    }
    const surface: Surface = {
      key: palette.key,
      water: palette.isWater,
      frozen: !!tile.frozen,
      road:
        outside?.road ?? (winter && !!roads?.has(getSectorTileKey(tile.col, tile.row))),
      top: worldTerrainHeight(tile),
      colour,
    };
    const points = worldGroundCorners(
      outside ? grid.createHex({ col: outside.col, row: outside.row }) : tile,
    );
    // Pair each loaded edge once. Unloaded neighbours never create a shore.
    const adjacent = Array<Surface | undefined>(points.length).fill(undefined);
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      // Each edge of a regular hex grid has a unique midpoint. Sum the
      // quantized endpoints so either winding finds the same pair of keys.
      const x = Math.round(a.x * 1e5) + Math.round(b.x * 1e5);
      const z = Math.round(a.z * 1e5) + Math.round(b.z * 1e5);
      let column = edges.get(x);
      if (!column) {
        if (outside) continue;
        column = new Map();
        edges.set(x, column);
      }
      const match = column.get(z);
      if (match) {
        adjacent[i] = match.surface;
        match.adjacent[match.index] = surface;
        if (surface.water !== match.surface.water) shoreline.push([a, b]);
        else if (surface.water && surface.frozen !== match.surface.frozen)
          iceEdge.push([a, b]);
        column.delete(z);
      } else if (!outside) column.set(z, { surface, adjacent, index: i });
    }
    return { tile, surface, points, adjacent };
  };
  // Only actual tiles are returned to picking and navigation. The apron shares
  // their materials and passes, including the ice reflection and shoreline masks.
  const surfaces = cap ? [...tiles] : tiles;
  const depth = 12;
  if (cap) {
    const { direction, width, height, sector } = cap;
    const edge = direction > 0 ? height - 1 : 0;
    for (let row = 1; row <= depth; row++) {
      for (let col = 0; col < width; col++) {
        const source = grid.getHex({ col, row: edge });
        if (!source) continue;
        const tile = grid.createHex({ col, row: edge + direction * row });
        // Carry the actual shoreline into the cap, breaking it up into low snow drifts.
        const x = sector * width + col;
        const drift = Math.sin(x * 0.53 + row * 0.36) + Math.cos(x * 0.21 - row * 0.86);
        if (row === 1 || row <= 2 + drift) {
          tile.spec = source.spec;
          tile.battleBiome = source.battleBiome;
          tile.level = source.level;
          tile.terrace = source.terrace;
          tile.terraceRise = source.terraceRise;
          tile.frozen = source.frozen;
        } else {
          const snow = row < depth - 1 && drift > 1;
          tile.spec = BUILTIN_TERRAINS_BY_KEY.get(snow ? "snow" : "ice");
          tile.level = 0.5;
          tile.terrace = snow ? Math.round((drift - 1) * 2) : 0;
        }
        surfaces.push(tile);
      }
    }
  }
  const cells = surfaces.map((tile) => visit(tile));
  // Complete unmatched edges only. Foreign tiles never own geometry or hits.
  if (border) for (const sample of border.values()) visit(sample.tile, sample);
  const bankDistance = shoreline.length ? shoreDistance(shoreline) : undefined,
    frostDistance = iceEdge.length ? shoreDistance(iceEdge) : undefined;
  for (const [index, cell] of cells.entries()) {
    const { tile, adjacent, surface } = cell;
    const points = groundPalette(cell.points, surface, adjacent);
    const { top, colour } = surface;
    const center = worldGroundPoint(tile, tile.width);
    const side = surface.water ? wetSide : drySide;
    const rim = surface.water
      ? undefined
      : terrainRim(points, center, surface, adjacent);
    // The same byte carries the distance to the bank on liquid and to the thaw line on ice.
    const distanceToShore = surface.frozen ? frostDistance : bankDistance;
    const shoreSamples =
      surface.water && distanceToShore ? points.map(distanceToShore) : undefined;
    const hub = { ...center, y: top };
    const waterHeight = surface.water ? worldGroundHeight(tile) : top;
    const frozen = surface.key === "ice" || (surface.water && surface.frozen);
    // Shore and palette transitions own their vertex bytes. Only plain
    // grass or sand tops can carry an exposed-edge mask there.
    const dry =
      !rim && !surface.water && (surface.key === "ground" || surface.key === "dessert");
    let banks = 0,
      feet = 0;
    if (frozen || dry) {
      // Encode the six directions independently of the grid's corner order.
      for (const [i, neighbour] of adjacent.entries()) {
        if (
          !neighbour ||
          neighbour.key === "ice" ||
          (neighbour.water && neighbour.frozen) ||
          (dry && (neighbour.water || Math.abs(top - neighbour.top) <= 1e-5))
        )
          continue;
        const a = points[i],
          b = points[(i + 1) % points.length];
        if (!a || !b) continue;
        const x = (a.x + b.x) / 2 - center.x,
          z = (a.z + b.z) / 2 - center.z;
        let bit: number;
        if (Math.abs(x) < 0.001) bit = z > 0 ? 1 : 2;
        else if (x > 0) bit = z > 0 ? 4 : 8;
        else bit = z > 0 ? 16 : 32;
        if (dry && top < neighbour.top) feet |= bit;
        else banks |= bit;
      }
    }
    if (frozen)
      ice.push({ ...center, y: waterHeight, banks, tile: index, water: surface.water });
    const lip = dry && (banks || feet) ? { ...center, banks, feet } : undefined;
    const waterCenter =
      distanceToShore && shoreSamples?.some((sample) => sample < 1)
        ? { ...center, y: waterHeight, shore: distanceToShore(center) }
        : undefined;
    for (let i = 0; i < points.length; i++) {
      const a = points[i],
        b = points[(i + 1) % points.length];
      if (!a || !b) continue;
      // Uniform hexes need only four triangles. A fan keeps the centre of a transition tile unchanged.
      const root = i < points.length - 2 ? points[points.length - 1] : undefined;
      const start = rim?.[i],
        end = rim?.[(i + 1) % points.length];
      if (start && end) {
        // A dry edge can have wet corners at both ends, or meet two different materials.
        if (
          !start.shore &&
          ((start.inset && end.inset) ||
            (!start.blend && start.lip.tint && end.lip.tint))
        ) {
          const mid = {
            x: (a.x + b.x) / 2,
            y: top,
            z: (a.z + b.z) / 2,
            tint: start.blend ? averageColour(colour, adjacent[i]?.colour) : undefined,
          };
          triangle(solid, hub, start.lip, mid, colour, index);
          triangle(solid, hub, mid, end.lip, colour, index);
        } else triangle(solid, hub, start.lip, end.lip, colour, index);
      } else if (root)
        triangle(
          solid,
          { ...root, y: top },
          { ...a, y: top },
          { ...b, y: top },
          colour,
          index,
          lip,
        );
      const neighbour = adjacent[i];
      if (
        winter &&
        tile.hasStructure &&
        !surface.water &&
        surface.key !== "ice" &&
        (neighbour?.water || neighbour?.key === "ice") &&
        // A lane joining these adjacent hexes needs an opening in the raised coping.
        !(surface.road && neighbour.road)
      )
        quay.push({ a, b, centre: center, y: top, water: neighbour.water });
      // Beyond the last uniform row a pair of triangles per exposed edge
      // carries the world-space ice texture all the way into atmospheric fog.
      if (
        cap &&
        !neighbour &&
        index >= surfaces.length - cap.width &&
        (a.z + b.z - 2 * center.z) * cap.direction < -0.001 &&
        // At a sector seam only the outer column owns the diagonal.
        (Math.abs(a.z - b.z) < 0.001 || (tile.col & 1) === (cap.direction > 0 ? 1 : 0))
      ) {
        const far = -cap.direction * 360;
        const outerA = { x: a.x, y: top, z: far };
        const outerB = { x: b.x, y: top, z: far };
        triangle(solid, { ...a, y: top }, outerA, { ...b, y: top }, colour, index);
        triangle(solid, { ...b, y: top }, outerA, outerB, colour, index);
        continue;
      }
      const bottom = neighbour?.top ?? -2.2;
      if (top > bottom + 1e-5) {
        const edgeA = start?.edge ?? { ...a, y: top };
        const edgeB = end?.edge ?? { ...b, y: top };
        if (start && end) {
          // The same strip closes the small end caps on a stepped cliff.
          if (start.inset) triangle(solid, start.lip, edgeA, end.lip, colour, index);
          if (end.inset) triangle(solid, end.lip, edgeA, edgeB, colour, index);
        }
        const stepped = neighbour && !neighbour.water;
        const footA = { ...a, y: bottom - (stepped && start?.inset ? bankDrop : 0) };
        const footB = { ...b, y: bottom - (stepped && end?.inset ? bankDrop : 0) };
        const ledge = stepped && !surface.water ? { top, bottom } : undefined;
        const rock = ledge ? colour : side;
        triangle(solid, edgeA, footA, edgeB, rock, index, ledge);
        triangle(solid, edgeB, footA, footB, rock, index, ledge);
      }
      if (surface.water) {
        // Liquid and melting ice share the same underlying basin colour.
        const tint = seaColour;
        const y = waterHeight;
        if (waterCenter && shoreSamples && distanceToShore) {
          // Midpoints preserve open channels where separate banks meet the ends of an edge.
          const middle = { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2, y };
          const mid = { ...middle, shore: distanceToShore(middle) };
          triangle(
            water,
            waterCenter,
            { ...a, y, shore: shoreSamples[i] },
            mid,
            tint,
            index,
          );
          triangle(
            water,
            waterCenter,
            mid,
            { ...b, y, shore: shoreSamples[(i + 1) % points.length] },
            tint,
            index,
          );
        } else if (root) {
          triangle(water, { ...root, y }, { ...a, y }, { ...b, y }, tint, index);
        }
      }
    }
  }
  return {
    ...terrainBuffers(solid, water, new Uint8Array(transition), ice, surfaces),
    ice,
    quay,
    tiles,
  };
};

const bankWidth = 0.15;
const bankDrop = 0.075;

// Shade adjoining level ground continuously. Each corner has the same two or
// three owners in every tile, so an elevation tint never draws a polygon edge.
const groundPalette = (
  points: Point[],
  surface: Surface,
  adjacent: (Surface | undefined)[],
) => {
  if (surface.water || surface.key === "ice") return points;
  const match = (other?: Surface) =>
    other?.top === surface.top && other.key === surface.key ? other.colour : undefined;
  if (
    !adjacent.some((other) => {
      const tint = match(other);
      return (
        tint &&
        (tint.r !== surface.colour.r ||
          tint.g !== surface.colour.g ||
          tint.b !== surface.colour.b)
      );
    })
  )
    return points;
  return points.map((point, i) => ({
    ...point,
    ground: averageColour(
      surface.colour,
      match(adjacent[i]),
      match(adjacent[(i + points.length - 1) % points.length]),
    ),
  }));
};

/** Keep the waterline on the hex. At a shared corner the lip follows
 * the common land edge so both banks end at the same point. */
const terrainRim = (
  points: Point[],
  center: Point,
  surface: Surface,
  adjacent: (Surface | undefined)[],
) => {
  const { top, colour } = surface;
  const blends = (other?: Surface) =>
    other?.top === top && !other.water && other.key !== surface.key;
  if (!adjacent.some((other) => other?.water || blends(other))) return undefined;
  return points.map((a, i) => {
    const previous = (i + points.length - 1) % points.length;
    const next = adjacent[i],
      prev = adjacent[previous];
    const shore = !!next?.water,
      before = !!prev?.water;
    const inset = before || shore;
    const toward =
      before && shore
        ? center
        : (points[shore ? previous : (i + 1) % points.length] ?? a);
    const t = inset ? bankWidth / WORLD_HEX_RADIUS : 0;
    const blend = blends(next);
    // All owners of a three-way join must agree on the colour at its corner.
    const tint =
      blend || blends(prev)
        ? averageColour(
            colour,
            next?.top === top ? next.colour : undefined,
            prev?.top === top ? prev.colour : undefined,
          )
        : undefined;
    return {
      shore,
      inset,
      blend,
      lip: {
        x: a.x + (toward.x - a.x) * t,
        y: top,
        z: a.z + (toward.z - a.z) * t,
        shore: inset ? t : 1,
        ground: a.ground,
        tint,
      },
      edge: { ...a, y: top - (inset ? bankDrop : 0), shore: inset ? 0 : 1, tint },
    };
  });
};

const averageColour = (base: LinearColor, a?: LinearColor, b?: LinearColor) => {
  const n = 1 + (a ? 1 : 0) + (b ? 1 : 0);
  return {
    r: (base.r + (a?.r ?? 0) + (b?.r ?? 0)) / n,
    g: (base.g + (a?.g ?? 0) + (b?.g ?? 0)) / n,
    b: (base.b + (a?.b ?? 0) + (b?.b ?? 0)) / n,
  };
};

/** Index only the short coastal band, so inland oceans do not scan the sector's entire coastline. */
const shoreDistance = (segments: readonly (readonly [Point, Point])[]) => {
  const reach = 1.25,
    cell = WORLD_HEX_RADIUS * 2,
    buckets = new Map<string, (readonly [Point, Point])[]>();
  for (const segment of segments) {
    const [a, b] = segment;
    for (
      let x = Math.floor((Math.min(a.x, b.x) - reach) / cell);
      x <= Math.floor((Math.max(a.x, b.x) + reach) / cell);
      x++
    )
      for (
        let z = Math.floor((Math.min(a.z, b.z) - reach) / cell);
        z <= Math.floor((Math.max(a.z, b.z) + reach) / cell);
        z++
      ) {
        const key = `${x},${z}`;
        const bucket = buckets.get(key) ?? [];
        bucket.push(segment);
        buckets.set(key, bucket);
      }
  }
  return (point: Point) => {
    let nearest = reach * reach;
    for (const [a, b] of buckets.get(
      `${Math.floor(point.x / cell)},${Math.floor(point.z / cell)}`,
    ) ?? []) {
      const dx = b.x - a.x,
        dz = b.z - a.z,
        t = Math.max(
          0,
          Math.min(
            1,
            ((point.x - a.x) * dx + (point.z - a.z) * dz) / (dx * dx + dz * dz),
          ),
        );
      nearest = Math.min(
        nearest,
        (point.x - a.x - t * dx) ** 2 + (point.z - a.z - t * dz) ** 2,
      );
    }
    return Math.sqrt(nearest) / reach;
  };
};

const buffer = (transition?: number[]) => ({
  transition,
  positions: [] as number[],
  colours: [] as number[],
  tileIndices: [] as number[],
  shore: [] as number[],
});
const triangle = (
  target: ReturnType<typeof buffer>,
  a: Vertex,
  b: Vertex,
  c: Vertex,
  colour: LinearColor,
  tile: number,
  ledge?:
    | { top: number; bottom: number }
    | { x: number; z: number; banks: number; feet: number },
) => {
  for (const p of [a, b, c]) {
    target.positions.push(p.x, p.y, p.z);
    if (target.transition) {
      const tint = p.tint;
      // Keep local corner coordinates exact across every triangle of a hex.
      // Dry edges use six bits each. Mark lower banks with bit 6 so blue
      // exceeds alpha, which is impossible on a premultiplied tint.
      if (ledge && "banks" in ledge)
        target.transition.push(
          128 + Math.round(((p.x - ledge.x) * 126) / WORLD_HEX_RADIUS),
          128 + Math.round(((p.z - ledge.z) * 252) / (Math.sqrt(3) * WORLD_HEX_RADIUS)),
          ledge.banks | (ledge.feet ? 64 : 0),
          ledge.feet,
        );
      else if (ledge)
        target.transition.push(
          Math.min(255, Math.round((ledge.top - p.y) * 100)),
          Math.min(255, Math.round(Math.max(0, p.y - ledge.bottom) * 100)),
          255,
          0,
        );
      else if (tint)
        target.transition.push(
          Math.round(tint.r * 255),
          Math.round(tint.g * 255),
          Math.round(tint.b * 255),
          255,
        );
      else target.transition.push(0, 0, 0, 0);
    }
    target.shore.push(Math.round((p.shore ?? 1) * 255));
    const pigment = p.ground && a.y === b.y && b.y === c.y ? p.ground : colour;
    target.colours.push(pigment.r, pigment.g, pigment.b);
  }
  target.tileIndices.push(tile);
};
type IceCell = Point & { y: number; banks: number; tile: number; water: boolean };

type Surface = {
  top: number;
  key: string;
  water: boolean;
  frozen: boolean;
  road: boolean;
  colour: LinearColor;
};
type Point = { x: number; z: number; ground?: LinearColor };
type Vertex = Point & { y: number; shore?: number; tint?: LinearColor };
export type WorldTerrainData = ReturnType<typeof buildWorldTerrain>;
