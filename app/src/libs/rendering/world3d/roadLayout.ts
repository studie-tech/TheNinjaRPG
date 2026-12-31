import type { Path64, Paths64, PolyPath64 } from "clipper2-ts";
import {
  booleanOpWithPolyTree,
  ClipType,
  EndType,
  FillRule,
  inflatePaths,
  isPositive,
  JoinType,
  PolyTree64,
  simplifyPaths,
} from "clipper2-ts";
import { type Grid, ring } from "honeycomb-grid";
import type { MultiPolygon, Pair, Polygon } from "polygon-clipping";
import { ShapeUtils, Triangle, Vector2, Vector3 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { type LinearColor, linearRenderColor } from "@/libs/rendering/color";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import {
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
  worldTerrainHeight,
} from "@/libs/rendering/world3d/terrain";
import { isWinterLandscape } from "@/libs/rendering/world3d/winterLandscape";
import { resolveWorldTerrainColors, VILLAGE_ART } from "@/libs/rendering/worldArt";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";

/** Clip narrow village lanes to their physical cells; boardwalks retain real plank edges and a walkable deck. */
export const buildWorldRoadBuffers = async (
  grid: Grid<TerrainHex>,
  roads: ReadonlySet<string>,
  sector: number,
  options: {
    entrances?: readonly { x: number; z: number }[];
    signal?: AbortSignal;
    layout?: ReturnType<typeof getVillageRoadLayout>;
  } = {},
) => {
  const { signal, entrances = [] } = options;
  signal?.throwIfAborted();
  let slice = performance.now();
  const yieldWork = async () => {
    signal?.throwIfAborted();
    if (signal && performance.now() - slice >= 4) {
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      signal?.throwIfAborted();
      slice = performance.now();
    }
  };
  const layout = options.layout ?? getVillageRoadLayout(grid, roads),
    cells = new Map<
      TerrainHex,
      { paths: Polygon[]; bridges: Polygon[]; angle: number }
    >(),
    positions: number[] = [],
    pathsByHeight = new Map<number, MultiPolygon>(),
    colours: number[] = [],
    decks: { col: number; row: number; triangles: Triangle[]; height: number }[] = [],
    width = grid.toArray()[0]?.width ?? 1,
    palette = VILLAGE_ART[sector]?.roads ?? ["#a39273", "#b3a282", "#8a795f"],
    winter = isWinterLandscape(grid),
    pathColour = linearRenderColor(winter ? "#b3adb0" : palette[1]),
    snow = winter && BUILTIN_TERRAINS_BY_KEY.get("snow"),
    verge = snow ? linearRenderColor(resolveWorldTerrainColors(snow)[1]) : pathColour,
    wood = ["#9c8256", "#a68b60", "#947b53"].map(linearRenderColor);
  const add = (points: Pair[], tiles: TerrainHex[], bridge: boolean, angle = 0) => {
    const candidates = new Set(
      tiles.flatMap((tile) => [
        tile,
        ...grid.traverse(ring({ center: tile, radius: 1 })),
      ]),
    );
    // Integer 0.1 mm ground coordinates keep shared hex cuts coincident across successive boolean joins.
    const encode = ([x, y]: Pair): Pair => {
      const p = worldGroundPoint({ x, y }, width);
      return [Math.round(p.x * precision), Math.round(p.z * precision)];
    };
    const polygon: Polygon = [points.map(encode)];
    for (const tile of candidates) {
      const boundary: Polygon = [
        tile.corners.map((point) => encode([point.x, point.y])),
      ];
      const clipped = clip(ClipType.Intersection, [polygon], [boundary]);
      if (!clipped.length) continue;
      let cell = cells.get(tile);
      if (!cell) {
        cell = { paths: [], bridges: [], angle };
        cells.set(tile, cell);
      }
      const onDeck = bridge || !!tile.spec?.isWater;
      (onDeck ? cell.bridges : cell.paths).push(...clipped);
      if (onDeck) cell.angle = angle;
    }
  };
  for (const node of layout.nodes) {
    await yieldWork();
    const radius = node.tile.width * (node.bridge ? 0.18 : 0.16);
    add(
      Array.from({ length: 8 }, (_, side): Pair => {
        const angle = (side * Math.PI) / 4;
        return [
          node.x + Math.cos(angle) * radius,
          node.y + Math.sin(angle) * radius * 0.5,
        ];
      }),
      [node.tile],
      node.bridge,
    );
  }
  // Three adjoining lanes form a single paved junction. The segment order
  // gives each triangle a unique first corner, including on a dense grid.
  type Node = (typeof layout.nodes)[number];
  const exits = new Map<Node, Set<Node>>();
  for (const { a, b, bridge } of layout.segments) {
    if (bridge || a.bridge || b.bridge) continue;
    const outgoing = exits.get(a) ?? new Set<Node>();
    outgoing.add(b);
    exits.set(a, outgoing);
  }
  for (const [a, neighbours] of exits) {
    await yieldWork();
    for (const b of neighbours)
      for (const c of exits.get(b) ?? []) {
        if (neighbours.has(c))
          add(
            [
              [a.x, a.y],
              [b.x, b.y],
              [c.x, c.y],
            ],
            [a.tile, b.tile, c.tile],
            false,
          );
      }
  }
  for (const { a, b, bridge, halfWidth } of layout.segments) {
    await yieldWork();
    const dx = b.x - a.x,
      dy = (b.y - a.y) * 2,
      length = Math.hypot(dx, dy),
      px = (-dy / length) * halfWidth,
      py = (dx / length) * halfWidth * 0.5;
    add(
      [
        [a.x - px, a.y - py],
        [a.x + px, a.y + py],
        [b.x + px, b.y + py],
        [b.x - px, b.y - py],
      ],
      [a.tile, b.tile],
      bridge,
      Math.atan2(
        worldGroundPoint(b, b.tile.width).z - worldGroundPoint(a, a.tile.width).z,
        worldGroundPoint(b, b.tile.width).x - worldGroundPoint(a, a.tile.width).x,
      ),
    );
  }
  // Native door anchors are physical stair feet; the shared projected forecourt can land farther along the lane.
  for (const entrance of entrances) {
    await yieldWork();
    const point = sectorGroundPoint(entrance, width);
    const tile = grid.pointToHex(point, { allowOutside: false });
    if (!tile) continue;
    const radius = width * 0.26;
    add(
      Array.from({ length: 8 }, (_, side): Pair => {
        const a = (side * Math.PI) / 4;
        return [point.x + Math.cos(a) * radius, point.y + Math.sin(a) * radius * 0.5];
      }),
      [tile],
      false,
    );
    const nearest = layout.nodes.reduce<
      { node: (typeof layout.nodes)[number]; distance: number } | undefined
    >((best, node) => {
      const p = worldGroundPoint(node, width),
        distance = Math.hypot(p.x - entrance.x, p.z - entrance.z);
      return !best || distance < best.distance ? { node, distance } : best;
    }, undefined);
    if (!nearest || nearest.distance < 0.01 || nearest.distance > WORLD_HEX_RADIUS * 5)
      continue;
    const end = nearest.node,
      dx = end.x - point.x,
      dy = (end.y - point.y) * 2,
      length = Math.hypot(dx, dy),
      halfWidth = width * 0.16,
      px = (-dy / length) * halfWidth,
      py = (dx / length) * halfWidth * 0.5;
    add(
      [
        [point.x - px, point.y - py],
        [point.x + px, point.y + py],
        [end.x + px, end.y + py],
        [end.x - px, end.y - py],
      ],
      [tile, end.tile],
      false,
      Math.atan2(
        worldGroundPoint(end, width).z - entrance.z,
        worldGroundPoint(end, width).x - entrance.x,
      ),
    );
  }
  const physical = (polygon: Polygon) =>
    polygon.map((contour) =>
      contour.slice(0, -1).map(([x, z]): Pair => [x / precision, z / precision]),
    );
  for (const [tile, cell] of cells) {
    await yieldWork();
    const height = worldGroundHeight(tile);
    const bridges = join(cell.bridges);
    // Foot traffic crosses bare ice directly. Raised bridge decks and their
    // support volumes remain part of the continuous walking surface.
    if (cell.paths.length && !tile.spec?.isWater && tile.spec?.key !== "ice") {
      const joined = join(cell.paths),
        paths = bridges.length ? clip(ClipType.Difference, joined, bridges) : joined;
      const surface = pathsByHeight.get(height) ?? [];
      surface.push(...paths);
      pathsByHeight.set(height, surface);
    }
    if (!bridges.length) continue;
    const polygons = bridges.map(physical),
      deck = Math.max(height + 0.008, -0.04);
    decks.push({
      col: tile.col,
      row: tile.row,
      triangles: polygons.flatMap(triangulate),
      height: deck,
    });
    // One global plank lattice keeps joints aligned when a crossing passes a hex edge.
    const axis = { x: Math.cos(cell.angle), z: Math.sin(cell.angle) },
      side = { x: -axis.z, z: axis.x },
      points = polygons.flat(2),
      projections = polygons
        .flat()
        .flatMap((contour) => contour.map(([x, z]) => x * axis.x + z * axis.z)),
      cross = polygons
        .flat()
        .flatMap((contour) => contour.map(([x, z]) => x * side.x + z * side.z)),
      from = Math.floor(Math.min(...projections) / 0.22),
      to = Math.ceil(Math.max(...projections) / 0.22),
      left = Math.min(...cross) - 0.01,
      right = Math.max(...cross) + 0.01;
    if (!points.length) continue;
    if (tile.spec?.isWater) {
      const timber = linearRenderColor("#69513b"),
        base = worldTerrainHeight(tile) + 0.015;
      for (const cross of [left + 0.14, right - 0.14]) {
        const beam: Pair[] = [
          [from * 0.22, cross - 0.045],
          [to * 0.22, cross - 0.045],
          [to * 0.22, cross + 0.045],
          [from * 0.22, cross + 0.045],
        ];
        const rectangle: Polygon = [
          beam.map(
            ([u, v]): Pair => [
              Math.round((axis.x * u + side.x * v) * precision),
              Math.round((axis.z * u + side.z * v) * precision),
            ],
          ),
        ];
        for (const polygon of clip(ClipType.Intersection, bridges, [rectangle]))
          appendSurface(
            physical(polygon),
            deck - 0.07,
            timber,
            positions,
            colours,
            0.12,
          );
        for (
          let post = Math.ceil((from * 0.22) / 2);
          post <= Math.floor((to * 0.22) / 2);
          post++
        ) {
          const u = post * 2,
            x = axis.x * u + side.x * cross,
            z = axis.z * u + side.z * cross,
            half = 0.065;
          const square: Polygon = [
            [
              [x - half, z - half],
              [x + half, z - half],
              [x + half, z + half],
              [x - half, z + half],
            ].map(
              ([px = 0, pz = 0]): Pair => [
                Math.round(px * precision),
                Math.round(pz * precision),
              ],
            ),
          ];
          for (const polygon of clip(ClipType.Intersection, bridges, [square])) {
            const surface = physical(polygon),
              outer = surface[0];
            if (
              !outer ||
              Math.abs(ShapeUtils.area(outer.map(([px, pz]) => new Vector2(px, pz)))) <
                half * half * 2.8
            )
              continue;
            appendSurface(
              surface,
              deck - 0.07,
              timber,
              positions,
              colours,
              Math.max(0, deck - 0.07 - base),
            );
          }
        }
      }
    }
    for (let plank = from; plank < to; plank++) {
      const a = plank * 0.22 + 0.006,
        b = (plank + 1) * 0.22 - 0.006;
      const bounds: Pair[] = [
        [a, left],
        [b, left],
        [b, right],
        [a, right],
      ];
      const strip: Polygon = [
        bounds.map(
          ([u, v]): Pair => [
            Math.round((axis.x * u + side.x * v) * precision),
            Math.round((axis.z * u + side.z * v) * precision),
          ],
        ),
      ];
      for (const polygon of clip(ClipType.Intersection, bridges, [strip]))
        appendSurface(
          physical(polygon),
          deck,
          wood[((plank % wood.length) + wood.length) % wood.length] ?? pathColour,
          positions,
          colours,
          0.07,
        );
    }
  }
  // Join paths at the same elevation before tracing the worn strip.
  // An internal hex cut or a branch in the road must not acquire a verge.
  // Preserve hard deck edges and share all coplanar lane vertices.
  const indices = Array.from({ length: positions.length / 3 }, (_, i) => i);
  const paving = Array<number>(indices.length).fill(0);
  for (const [height, paths] of pathsByHeight) {
    await yieldWork();
    // Discard sub-millimetre intermediate corners left by clipping long
    // collinear runs against the grid before constructing the inset.
    const outline = simplifyPaths(paths64(join(paths)), 4);
    const inset = inflatePaths(
      outline,
      -(winter ? 0.34 : 0.26) * precision,
      JoinType.Miter,
      EndType.Polygon,
    );
    const vertices = new Map<string, number>();
    const paint = (polygons: MultiPolygon, weight: number) => {
      // Carry the snowfield tint at the rim even when fine surface shading is off.
      const colour = weight === 2 ? verge : pathColour;
      for (const polygon of polygons) {
        for (const triangle of triangulate(physical(polygon))) {
          for (const point of [triangle.a, triangle.b, triangle.c]) {
            const key = `${point.x},${point.z}`;
            let index = vertices.get(key);
            if (index === undefined) {
              index = paving.length;
              vertices.set(key, index);
              positions.push(point.x, height + 0.008, point.z);
              colours.push(colour.r, colour.g, colour.b);
              paving.push(weight);
            }
            indices.push(index);
          }
        }
      }
    };
    // Inset vertices keep weight one when the outer strip reuses them.
    paint(combinePaths(ClipType.Union, inset, []), 1);
    const start = indices.length;
    paint(combinePaths(ClipType.Difference, outline, inset), 2);
    followVerge(indices, start, positions, paving);
  }
  signal?.throwIfAborted();
  return {
    winter,
    paving: new Uint8Array(paving),
    indices:
      paving.length > 65535 ? new Uint32Array(indices) : new Uint16Array(indices),
    positions: new Float32Array(positions),
    colours: new Float32Array(colours),
    decks,
  };
};

type RoadArgs = Parameters<typeof buildWorldRoadBuffers>;

/** Bind transferred bridge footprints to the live grid used by the controller. */
export const buildWorldRoadLayout = async (
  grid: RoadArgs[0],
  roads: RoadArgs[1],
  sector: number,
  options?: RoadArgs[3] & {
    buffers?: Awaited<ReturnType<typeof buildWorldRoadBuffers>>;
  },
) => {
  options?.signal?.throwIfAborted();
  const data =
    options?.buffers ?? (await buildWorldRoadBuffers(grid, roads, sector, options));
  const width = grid.toArray()[0]?.width ?? 1;
  const decks = new Map<TerrainHex, { triangles: Triangle[]; height: number }>();
  for (const { col, row, height, triangles } of data.decks) {
    const tile = grid.getHex({ col, row });
    if (tile)
      decks.set(tile, {
        height,
        triangles: options?.buffers
          ? triangles.map((t) => new Triangle().copy(t))
          : triangles,
      });
  }
  const foot = new Vector3(),
    nearFoot = new Vector3();
  return {
    ...data,
    /** Resolve only the deck below the exact foot point; adjacent water keeps its own surface. */
    heightAt: (x: number, z: number) => {
      if (!decks.size) return undefined;
      const tile = grid.pointToHex(sectorGroundPoint({ x, z }, width), {
        allowOutside: false,
      });
      const deck = tile && decks.get(tile);
      if (!deck) return undefined;
      foot.set(x, 0, z);
      return deck.triangles.some(
        (triangle) =>
          triangle.containsPoint(foot) ||
          triangle.closestPointToPoint(foot, nearFoot).distanceToSquared(foot) <=
            0.0005 ** 2,
      )
        ? deck.height
        : undefined;
    },
  };
};

/** At a bend a long diagonal can connect three outer corners and pinch
 * the gradient to a line. Flip it across the strip inside convex pairs.
 * Each flip consumes one flat triangle without moving a boundary vertex. */
const followVerge = (
  indices: number[],
  start: number,
  points: number[],
  paving: number[],
) => {
  const next = (i: number) => (i % 3 === 2 ? i - 2 : i + 1);
  const flat = new Map<number, number>();
  const edges: number[] = [];
  const n = paving.length;
  for (let i = start; i < indices.length; i++) {
    const a = indices[i],
      b = indices[next(i)],
      c = indices[next(next(i))];
    if (
      a === undefined ||
      b === undefined ||
      c === undefined ||
      paving[a] !== paving[b]
    )
      continue;
    if (paving[a] === paving[c]) flat.set(a * n + b, i);
    else edges.push(i);
  }
  const face = new Triangle(),
    normal = new Vector3();
  const facesUp = (a: number, b: number, c: number) => {
    face.a.fromArray(points, a * 3);
    face.b.fromArray(points, b * 3);
    face.c.fromArray(points, c * 3);
    return face.getNormal(normal).y > 0;
  };
  // ABC and BAD share a same-colour edge AB. Replace it with CD and
  // check the two newly exposed edges AD and DB along the bend.
  for (const i of edges) {
    const a = indices[i],
      b = indices[next(i)],
      c = indices[next(next(i))];
    if (a === undefined || b === undefined || c === undefined) continue;
    const j = flat.get(b * n + a);
    if (j === undefined) continue;
    const d = indices[next(next(j))];
    if (d === undefined || !facesUp(a, d, c) || !facesUp(b, c, d)) continue;
    flat.delete(b * n + a);
    flat.delete(a * n + d);
    flat.delete(d * n + b);
    indices[next(i)] = d;
    indices[next(j)] = c;
    edges.push(i, next(next(j)));
  }
};

const appendSurface = (
  polygon: Polygon,
  height: number,
  colour: LinearColor,
  positions: number[],
  colours: number[],
  thickness = 0,
) => {
  const contours = polygon.map((contour) => contour.map(([x, z]) => new Vector2(x, z))),
    outer = contours[0];
  if (!outer?.length) return;
  const triangle = (a: number[], b: number[], c: number[]) => {
    positions.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) colours.push(colour.r, colour.g, colour.b);
  };
  for (const face of triangulate(polygon))
    triangle(
      [face.a.x, height, face.a.z],
      [face.b.x, height, face.b.z],
      [face.c.x, height, face.c.z],
    );
  if (!thickness) return;
  for (const [index, contour] of contours.entries()) {
    const ordered =
      ShapeUtils.isClockWise(contour) === (index === 0)
        ? contour
        : [...contour].reverse();
    for (const [i, a] of ordered.entries()) {
      const b = ordered[(i + 1) % ordered.length];
      if (!b) continue;
      triangle([a.x, height, a.y], [a.x, height - thickness, a.y], [b.x, height, b.y]);
      triangle(
        [b.x, height, b.y],
        [a.x, height - thickness, a.y],
        [b.x, height - thickness, b.y],
      );
    }
  }
};

const triangulate = (polygon: Polygon) => {
  const contours = polygon.map((contour) => contour.map(([x, z]) => new Vector2(x, z))),
    points = contours.flat(),
    outer = contours[0];
  if (!outer?.length) return [];
  return ShapeUtils.triangulateShape(outer, contours.slice(1)).flatMap((face) => {
    const [a, b, c] = face.map((index) => points[index]);
    if (!a || !b || !c) return [];
    const triangle = new Triangle(
      new Vector3(a.x, 0, a.y),
      new Vector3(b.x, 0, b.y),
      new Vector3(c.x, 0, c.y),
    );
    if (triangle.getArea() < 1e-10) return [];
    if (triangle.getNormal(new Vector3()).y < 0)
      [triangle.b, triangle.c] = [triangle.c, triangle.b];
    return [triangle];
  });
};

const join = (polygons: Polygon[]) =>
  polygons.length ? clip(ClipType.Union, polygons) : [];

const precision = 10_000;

const clip = (
  operation: ClipType,
  subject: MultiPolygon,
  clipping: MultiPolygon = [],
): MultiPolygon => combinePaths(operation, paths64(subject), paths64(clipping));

const paths64 = (polygons: MultiPolygon): Paths64 =>
  polygons.flatMap((polygon) =>
    polygon.map((contour, index) => {
      const path = contour.map(([x, y]) => ({ x, y }));
      return isPositive(path) === (index === 0) ? path : path.reverse();
    }),
  );
const combinePaths = (operation: ClipType, subject: Paths64, clipping: Paths64) => {
  const tree = new PolyTree64();
  booleanOpWithPolyTree(operation, subject, clipping, tree, FillRule.NonZero);
  const result: MultiPolygon = [];
  const ring = (path: Path64): Pair[] => {
    const points = path.map(({ x, y }): Pair => [x, y]);
    const first = points[0];
    if (first) points.push([...first]);
    return points;
  };
  const collect = (parent: PolyPath64) => {
    for (let i = 0; i < parent.count; i++) {
      const node = parent.child(i);
      if (node.polygon && !node.isHole) {
        const polygon: Polygon = [ring(node.polygon)];
        for (let child = 0; child < node.count; child++) {
          const hole = node.child(child);
          if (hole.polygon && hole.isHole) polygon.push(ring(hole.polygon));
        }
        result.push(polygon);
      }
      collect(node);
    }
  };
  collect(tree);
  return result;
};
