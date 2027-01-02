import alea from "alea";
import { Direction, type Grid } from "honeycomb-grid";
import { Int8BufferAttribute, Matrix4, Uint8BufferAttribute, Vector3 } from "three";
import type { TerrainHex } from "@/libs/hexgrid";
import { isWorldTree } from "@/libs/rendering/world3d/sceneryLayout";
import type { SectorDressing } from "@/libs/rendering/world3d/sectorDressing";
import {
  sectorGroundPoint,
  WORLD_HEX_RADIUS,
  worldGroundHeight,
  worldGroundPoint,
} from "@/libs/rendering/world3d/terrain";
import { plantBuilder, type RGB } from "@/libs/rendering/world3d/treeDetail";
import { getSectorTileKey } from "@/libs/sector-map/validation";

/** Resolve each trunk once, only when a nearby patch asks for cover. */
export const createVergeShelter = (
  grid: Grid<TerrainHex>,
  groups: ReadonlyMap<string, { matrices: readonly Matrix4[]; locationId?: string }>,
) => {
  const trunks: (readonly Matrix4[])[] = [];
  for (const [id, group] of groups) {
    if (!group.locationId && (isWorldTree(id) || id.startsWith("cactus.")))
      trunks.push(group.matrices);
  }
  let roots: Map<TerrainHex, Matrix4[]> | undefined;
  return (tile: TerrainHex) => {
    if (!roots) {
      roots = new Map();
      for (const group of trunks) {
        for (const matrix of group) {
          const m = matrix.elements;
          const root = grid.pointToHex(
            sectorGroundPoint({ x: m[12], z: m[14] }, grid.hexPrototype.width),
            { allowOutside: false },
          );
          if (!root) continue;
          const tileRoots = roots.get(root);
          if (tileRoots) tileRoots.push(matrix);
          else roots.set(root, [matrix]);
        }
      }
      trunks.length = 0;
    }
    return roots.get(tile);
  };
};

const directions = [
  Direction.N,
  Direction.NE,
  Direction.SE,
  Direction.S,
  Direction.SW,
  Direction.NW,
];

/** Prefer the neighbouring step a little way around the tile, clear of the parent clump. */
const vergeEdge = (grid: Grid<TerrainHex>, tile: TerrainHex, start: number) => {
  let edge: number | undefined;
  let best = Infinity;
  const height = worldGroundHeight(tile);
  for (const [i, direction] of directions.entries()) {
    const neighbour = grid.neighborOf(tile, direction, { allowOutside: false });
    if (
      !neighbour ||
      neighbour.spec?.isWater ||
      worldGroundHeight(neighbour) === height
    )
      continue;
    const angle = (i * Math.PI) / 3;
    const offset = Math.abs(0.42 - Math.cos(angle - start));
    if (offset < best) {
      edge = angle;
      best = offset;
    }
  }
  return edge;
};

/** Small satellite plants follow a visible wild clump. Keep the whole root
 * on its own terrace, outside the footpath through the middle of the hex. */
export const createUndergrowth = (
  id: string,
  grid: Grid<TerrainHex>,
  plan: SectorDressing,
  range: number,
  shelter?: ReturnType<typeof createVergeShelter>,
) => {
  if (
    plan.sites.length ||
    plan.roads.nodes.length ||
    !/^ground-detail\.(grass|dry-grass|desert-sprig|flowers|dry-twigs|pebbles|sand-pebbles|leaves)-/.test(
      id,
    )
  )
    return;
  const sand = /^ground-detail\.(dry-grass|desert-sprig|dry-twigs|sand-pebbles)-/.test(
    id,
  );
  const stones = id.includes("pebbles-");
  const dryFlowers = id.startsWith("ground-detail.dry-twigs-");
  const accent = stones || dryFlowers || id.startsWith("ground-detail.leaves-");
  const flowers = id.startsWith("ground-detail.flowers-");
  const bouquet = flowers || id.startsWith("ground-detail.desert-sprig-");
  const limit = (WORLD_HEX_RADIUS * Math.sqrt(3)) / 2 - 0.18;
  return {
    range,
    patch: plan.shade?.sceneryOnly ? plan.shade.createPatch() : undefined,
    capacity: stones ? 3 : accent ? 6 : flowers ? 16 : 64,
    shoots: (root: Matrix4) => {
      const m = root.elements;
      const tile = grid.pointToHex(
        sectorGroundPoint({ x: m[12], z: m[14] }, grid.hexPrototype.width),
        { allowOutside: false },
      );
      if (
        tile?.zone !== "wilderness" ||
        tile.spec?.key !== (sand ? "dessert" : "ground") ||
        tile.blocked ||
        tile.hasStructure ||
        tile.authored?.decoration === false ||
        plan.walls.has(getSectorTileKey(tile.col, tile.row)) ||
        plan.anchors.some((a) => a.x === tile.col && a.y === tile.row)
      )
        return [];
      const centre = worldGroundPoint(tile, tile.width);
      const random = alea(plan.sector, m[12], m[14]);
      const start = Math.atan2(m[12] - centre.x, m[14] - centre.z);
      const direction = random() < 0.5 ? -1 : 1;
      const out: Matrix4[] = [];
      const trees = shelter?.(tile);
      // The last trunk anchors the pattern, but every trunk needs clearance.
      const tree = trees?.at(-1)?.elements;
      const y = worldGroundHeight(tile);
      const edge = tree ? undefined : vergeEdge(grid, tile, start);
      // Spend the existing instance allowance on denser verges and leave
      // open patches between them instead of rimming every hex in grass.
      const sheltered = !!tree || edge !== undefined;
      let count = 0;
      if (flowers) count = 2;
      else if (!accent) {
        if (sheltered) count = sand ? 5 : 7;
        else if (random() >= 0.52) count = sand ? 2 : 3;
      }
      const place = (x: number, z: number, spread: number, rise: number) => {
        out.push(
          new Matrix4()
            .makeRotationY(random() * 2 * Math.PI)
            .scale(new Vector3(spread, rise, spread))
            .setPosition(centre.x + x, y, centre.z + z),
        );
      };
      // Let the larger clumps follow the parent and trail off along
      // the contour. The smaller shoots lean out into the gaps.
      const bend = 0.11 + random() * 0.15;
      // Narrow the flower clusters and lift the cups above the spreading grass.
      const sweep = bouquet
        ? 0.12 + random() * 0.18
        : sand
          ? 0.16 + random() * 0.18
          : 0.27 + random() * 0.38;
      const largest = flowers ? 0.74 : 0.86;
      const parent = Math.hypot(m[12] - centre.x, m[14] - centre.z);
      for (let i = 0; i < count; i++) {
        const t = i / (count - 1);
        const a =
          start +
          direction *
            (i === 1
              ? -bend
              : bend + (flowers ? 0.29 : t) * sweep + (random() - 0.5) * 0.16);
        const scale = largest - 0.21 * t + (random() - 0.5) * 0.18;
        // Flatten the outer shoots into the verge. The root must fit between
        // the clear centre and the bevel even on the widest fan of grass.
        const spread = bouquet
          ? scale * 0.98
          : sand
            ? scale * 1.33
            : Math.min(1.28, scale * (1.49 + 0.15 * t));
        const reach = spread * (flowers ? 0.07 : 0.31);
        const radius = Math.max(
          0.75 + reach,
          Math.min(limit - reach, parent + (random() - 0.55) * 0.71),
        );
        const rise = bouquet
          ? sand
            ? 1.41 - 0.44 * t
            : 1.03 - 0.23 * t
          : sand
            ? 1.11 - 0.29 * t
            : (i % 2 ? 0.89 : 1.05) - 0.42 * t;
        place(
          Math.sin(a) * radius,
          Math.cos(a) * radius,
          spread,
          scale * rise * (sheltered ? 1.28 : 0.86),
        );
      }
      if (!tree && edge === undefined) return out;
      // Follow the side of the trunk facing this patch, or trail along
      // the step away from the original growth. Leave the opposite rim open.
      const along = Math.sin(start - (edge ?? 0));
      const side = Math.abs(along) < 0.6 ? -Math.sign(along) : Math.sign(along);
      const n = stones || flowers ? 1 : accent ? 2 : 3;
      const trunkAngle = tree ? Math.atan2(m[12] - tree[12], m[14] - tree[14]) : 0;
      const turn = 0.55 + random() * 0.69;
      for (let i = 0; i < n; i++) {
        const size = accent
          ? (dryFlowers ? 0.48 : 0.31) * (1 - i * 0.17) * (0.81 + random() * 0.48)
          : (flowers ? 0.51 : 0.82) * (1 - i * 0.15) * (0.82 + random() * 0.39);
        const reach = size * (stones ? 0.72 : accent ? 0.62 : flowers ? 0.07 : 0.18);
        let x: number, z: number;
        const overlaps = (base: Matrix4["elements"]) =>
          Math.hypot(x + centre.x - base[12], z + centre.z - base[14]) < 0.29 + reach;
        if (tree) {
          const angle = trunkAngle + direction * (turn + i * 0.43);
          const distance = 0.57 + random() * 0.24;
          x = tree[12] - centre.x + Math.sin(angle) * distance;
          z = tree[14] - centre.z + Math.cos(angle) * distance;
          const radius = Math.hypot(x, z);
          if (radius < 0.05) continue;
          const factor =
            Math.max(0.76 + reach, Math.min(limit - reach, radius)) / radius;
          x *= factor;
          z *= factor;
          if (overlaps(tree)) continue;
        } else if (edge !== undefined) {
          const offset = side * (0.59 - i * 0.24 + (random() - 0.5) * 0.19);
          const depth = limit + 0.11 - reach - random() * 0.19;
          x = Math.sin(edge) * depth + Math.cos(edge) * offset;
          z = Math.cos(edge) * depth - Math.sin(edge) * offset;
        } else break;
        // Offshoots share the parent's culling, so stay within its vicinity.
        if (Math.hypot(x + centre.x - m[12], z + centre.z - m[14]) > 2.26) continue;
        // The red and yellow cups need to clear the grass around the ledge.
        const rise = dryFlowers
          ? 1.1 + 0.26 * random()
          : accent
            ? 0.58 + 0.35 * random()
            : 0.75 + 0.33 * random();
        if (
          trees &&
          trees.length > 1 &&
          trees.some(({ elements }) => elements !== tree && overlaps(elements))
        ) {
          // Consume this shoot's rotation so other trunks can't shift later samples.
          random();
          continue;
        }
        place(x, z, size, size * rise);
      }
      // Two shorter tufts trail off on the open side of a stepped patch.
      if (edge !== undefined && !accent && !flowers) {
        const angle = start + (Math.sign(along) || direction) * (1.32 + 0.2 * random());
        for (let i = 0; i < 2; i++) {
          const r = 1.03 + 0.18 * random();
          const a = angle + i * 0.27 * direction;
          const size = 0.81 - i * 0.23;
          place(
            Math.sin(a) * r,
            Math.cos(a) * r,
            size,
            size * (0.69 + 0.29 * random()),
          );
        }
      }
      return out;
    },
  };
};

/** One opaque patch per ground-detail instance, including its smaller shoots.
 * Keep even the outer blades rooted inside the original planting footprint. */
export const createGroundCover = (id: string, height: number) => {
  if (/^ground-detail\.(sand-|snow-)?pebbles-/.test(id)) return vergeStones(id, height);
  if (id.startsWith("ground-detail.fern-")) return fern(height);
  if (/^ground-detail\.(dry-grass|desert-sprig)-/.test(id))
    return desertTuft(id.startsWith("ground-detail.desert-sprig-"), height);
  if (id.startsWith("ground-detail.grass-")) {
    const mesh = plantBuilder();
    const bladeUV: number[] = [];
    const foot: RGB = [6, 15, 3];
    const tip: RGB = [190, 207, 48];
    const leaf: RGB = [63, 109, 15];
    blades(mesh, 0, 0, height * 0.57, 6, foot, leaf, tip, 1, bladeUV);
    blades(mesh, -0.102, 0.077, height * 0.38, 2, foot, leaf, tip, 1, bladeUV);
    blades(mesh, 0.105, -0.076, height * 0.29, 2, foot, leaf, tip, 1, bladeUV);
    return grassGeometry(mesh, bladeUV);
  }
  if (/^ground-detail\.(moss|leaves|dry-twigs)-/.test(id)) {
    const dry = id.startsWith("ground-detail.dry-");
    const litter = id.startsWith("ground-detail.leaves-");
    const mesh = floweringPatch();
    const foot: RGB = dry ? [46, 20, 5] : [11, 22, 4];
    const edge: RGB = dry ? [167, 92, 16] : litter ? [77, 64, 7] : [32, 69, 11];
    const tip: RGB = dry ? [232, 189, 63] : litter ? [169, 115, 31] : [97, 132, 22];
    for (let i = 0; i < 3; i++) {
      const x = (i - 1) * 0.43,
        z = i === 1 ? 0.16 : -0.13;
      const rise = height * (dry ? 1.57 : litter ? 0.42 : 0.78);
      blades(mesh, x, z, rise * (1.12 - i * 0.17), 6, foot, edge, tip);
      if (!litter)
        blossom(
          mesh,
          x + 0.07,
          z - 0.07,
          rise * (1.43 - i * 0.2),
          0.105,
          dry ? (i === 0 ? [255, 185, 18] : [255, 81, 12]) : [247, 241, 185],
        );
    }
    return mesh.finish();
  }
};

type Patch = ReturnType<typeof plantBuilder>;

/** Record offsets from each flower's own centre. The rim can curl in the
 * close pass without moving its stem or splitting a mixed clump into draws. */
export const floweringPatch = () => {
  const mesh = plantBuilder();
  const spans: [number, number][] = [];
  return {
    ...mesh,
    cup: (centre: number) => spans.push([centre, mesh.positions.length / 3]),
    finish: () => {
      const geometry = mesh.finish();
      if (spans.length) {
        const points = geometry.getAttribute("position");
        // Signed offsets in 1.25 mm steps. Stems and leaves stay at zero.
        const offsets = new Int8BufferAttribute(points.count * 2, 2);
        for (const [centre, end] of spans)
          for (let i = centre + 1; i < end; i++)
            offsets.setXY(
              i,
              Math.round(800 * (points.getX(i) - points.getX(centre))),
              Math.round(800 * (points.getZ(i) - points.getZ(centre))),
            );
        geometry.setAttribute("petalOffset", offsets);
      }
      return geometry;
    },
  };
};

// One byte across and one from root to tip. The crease stays on the blade
// through wind, rotation and the non-uniform scaling of small clusters.
const grassGeometry = (mesh: Patch, bladeUV: number[]) => {
  const geometry = mesh.finish();
  geometry.setAttribute("grassBlade", new Uint8BufferAttribute(bladeUV, 2, true));
  return geometry;
};

/** Each slender blade shares both buried corners with its neighbours.
 * Leave a pair of taller folded blades in the centre of each dry tuft. */
const desertTuft = (flowering: boolean, height: number) => {
  const mesh = floweringPatch();
  const { point, indices } = mesh;
  const bladeUV: number[] = [];
  const root: RGB = [18, 14, 4];
  const tip: RGB = flowering ? [178, 161, 41] : [171, 183, 41];
  const mid: RGB = [99, 123, 22];
  const spray = (x: number, z: number, turn: number, n: number) => {
    const start = mesh.positions.length / 3;
    for (let i = 0; i < n; i++) {
      const a = turn + (i * 2 * Math.PI) / n;
      if (!flowering) bladeUV.push(i % 2 ? 255 : 0, 0);
      point([x + 0.067 * Math.sin(a), -0.026, z + 0.058 * Math.cos(a)], root);
    }
    for (let i = 0; i < n; i++) {
      const a = turn + ((i + 0.5) * 2 * Math.PI) / n;
      const arc = 0.5 + 0.5 * Math.cos(a * 2.7 + i);
      const reach = 0.136 + 0.137 * arc;
      const h =
        height * ((flowering ? 0.399 : 0.465) - 0.21 * arc + 0.049 * Math.sin(i * 1.6));
      const end = point(
        [x + Math.sin(a) * reach + 0.026, h, z + Math.cos(a) * reach],
        i % 3 ? tip : mid,
      );
      if (!flowering) bladeUV.push(128, 255);
      indices.push(start + i, start + ((i + 1) % n), end);
    }
  };
  if (flowering) {
    spray(0, 0, 0.71, 7);
    // The stalks fork from the same buried root.
    const a = point([-0.014, -0.024, -0.004], root);
    const b = point([0.014, -0.024, 0.004], root);
    const bloom = (x: number, z: number, rise: number, r: number, pigment: RGB) => {
      const stem: RGB = [68, 86, 19];
      const c = point([x + 0.01, rise, z - 0.085 * x], stem);
      const d = point([x - 0.01, rise, z + 0.085 * x], stem);
      indices.push(a, b, c, a, c, d);
      const centre = point([x, rise, z], [246, 122, 15]);
      for (let j = 0; j < 4; j++) {
        const angle = (j * Math.PI) / 2 + x * 7;
        const petal = (a: number, h: number) =>
          point(
            [
              x + r * Math.sin(a),
              rise + r * (h + 0.24 * Math.cos(a + 0.9)),
              z + r * Math.cos(a),
            ],
            pigment,
          );
        indices.push(centre, petal(angle, 0.27), petal(angle + 1.19, 0.47));
      }
      mesh.cup(centre);
    };
    bloom(0.119, 0.042, height * 0.512, 0.123, [252, 55, 14]);
    bloom(-0.107, -0.113, height * 0.401, 0.099, [252, 213, 74]);
  } else {
    spray(-0.062, 0.037, 0.66, 6);
    spray(0.071, -0.056, 2.38, 6);
    blades(mesh, 0, 0, height * 0.58, 4, root, mid, tip, 1, bladeUV);
  }
  return flowering ? mesh.finish() : grassGeometry(mesh, bladeUV);
};

/** Stagger leaf lengths and bend the tips outwards around each crown. */
const blades = (
  { point, indices }: Patch,
  x: number,
  z: number,
  h: number,
  n: number,
  foot: RGB,
  leaf: RGB,
  tip: RGB,
  reach = 1,
  bladeUV?: number[],
) => {
  const length = Math.min(1, h * 2.7) * reach;
  // Alternate a curved ribbon and a fine blade. The broad blade
  // carries the bend while its neighbour fills the dark basal gap.
  for (let i = 0; i < n; i++) {
    const a = 2.4 * i + x * 7 + z * 3.4;
    const dx = Math.cos(a),
      dz = Math.sin(a);
    const spread = (i + 1) / n;
    const r = (0.135 + 0.211 * spread) * length;
    // Short, sheltered crowns need a broader leaf to show between stones.
    const w =
      (i % 2 ? 0.018 : 0.027) * (0.69 + length * 0.53) * (1 + 1.24 * (1 - reach));
    const rise = h * (1.04 - 0.355 * spread + 0.076 * Math.cos(a * 2));
    const base = (side: number) =>
      point([x + dx * 0.017 - side * dz, -0.022, z + dz * 0.017 + side * dx], foot);
    const left = base(w),
      right = base(-w);
    // Shorten the outer meadow leaves and bring their shoulders up
    // towards the tips so the cluster fans out as it meets the soil.
    const arch = bladeUV ? 0.12 + 0.21 * spread + 0.09 * dz : 0;
    const end = point(
      [x + r * dx + 0.09 * h, rise * (1 - arch), z + r * dz],
      i % 5 === 1 ? leaf : tip,
    );
    bladeUV?.push(0, 0, 255, 0, 128, 255);
    if (i % 2) {
      indices.push(left, right, end);
      continue;
    }
    const shoulder = (side: number, t: number) =>
      point(
        [
          x + dx * r * t - w * side * dz,
          rise * (0.45 + 0.12 * side - arch * side * 0.22),
          z + dz * r * t + w * side * dx,
        ],
        leaf,
      );
    const p = shoulder(0.92, 0.31 + arch * 0.56),
      q = shoulder(-0.88, 0.093 + arch * 0.59);
    bladeUV?.push(0, 143, 255, 89);
    indices.push(left, right, p, p, right, q, p, q, end);
  }
};

/** A leaning stem and cupped petals share one nectar-coloured centre. */
const blossom = (
  { point, indices, cup }: ReturnType<typeof floweringPatch>,
  x: number,
  z: number,
  h: number,
  r: number,
  pigment: RGB,
  petals: 4 | 5 = 5,
) => {
  const stem: RGB = [52, 81, 11];
  const low = point([x - 0.037, -0.018, z - 0.057], stem);
  const side = point([x - 0.017, -0.018, z - 0.044], stem);
  const high = point([x - 0.008, h, z - 0.005], stem);
  const end = point([x + 0.008, h, z + 0.005], stem);
  indices.push(low, side, high, high, side, end);
  const centre = point([x, h, z], [239, 115, 6]);
  for (let j = 0; j < petals; j++) {
    const a = j * ((Math.PI * 2) / petals) + x * 4;
    const petal = (angle: number, length: number) =>
      point(
        [
          x + length * Math.sin(angle),
          h + r * (0.34 + 0.319 * Math.cos(angle + 1.1) + 0.156 * Math.sin(3 * angle)),
          z + length * Math.cos(angle),
        ],
        pigment,
      );
    if (petals === 4) {
      // Broad shoulders keep the cup legible from a low camera angle.
      const left = petal(a, r * 0.79);
      const outer = petal(a + 0.69, 1.12 * r);
      const right = petal(a + 1.35, r * 0.81);
      indices.push(centre, left, outer, centre, outer, right);
    } else indices.push(centre, petal(a, r * 0.84), petal(a + 1.05, r * 0.87));
  }
  cup(centre);
};

const fern = (height: number) => {
  const mesh = floweringPatch();
  const { branch, point, indices } = mesh;
  const stem: RGB = [7, 40, 13];
  for (let i = 0; i < 5; i++) {
    const arm = branch(i * 2.39, 0);
    const reach = 0.29 + 0.08 * i;
    const h = height * (0.61 - 0.089 * i);
    const tip: RGB = i % 2 ? [61, 133, 33] : [121, 165, 32];
    let a = point(arm(0, -0.015, 0.02), stem);
    let b = point(arm(0, 0.015, 0.02), stem);
    for (let j = 1; j <= 4; j++) {
      const t = j / 5;
      const y = h * t * (1.71 - 0.71 * t);
      const r = reach * t;
      const u = point(arm(r, -0.013, -y), stem);
      const v = point(arm(r, 0.013, -y), stem);
      const width = 0.17 - 0.088 * t;
      const left = point(arm(r + 0.079, -width, -y - 0.019), tip);
      const right = point(arm(r + 0.048, width, -y - 0.047), tip);
      indices.push(a, b, u, u, b, v, a, u, left, b, right, v);
      a = u;
      b = v;
    }
    indices.push(a, b, point(arm(reach, 0, -h), tip));
  }
  blossom(mesh, -0.29, 0.12, 0.47, 0.105, [163, 104, 245]);
  blossom(mesh, -0.36, -0.078, 0.34, 0.097, [196, 154, 253]);
  return mesh.finish();
};

/** Low, overlapping stones with a shared frost line and grass growing out of
 * the crevices. Keep the whole cluster inside the pebble profile's footprint. */
const vergeStones = (id: string, height: number) => {
  const mesh = floweringPatch();
  const { point, indices, finish } = mesh;
  const winter = id.startsWith("ground-detail.snow-");
  const sand = id.startsWith("ground-detail.sand-");
  const random = alea("verge", id);
  const base: RGB = sand ? [51, 22, 14] : [15, 20, 17],
    rock: RGB = sand ? [119, 68, 44] : winter ? [41, 37, 44] : [50, 53, 56],
    cap: RGB = winter ? [186, 211, 233] : sand ? [225, 160, 88] : [105, 112, 78];
  const layers: number[] = [];
  const stone = (x: number, z: number, r: number, h: number, n: number) => {
    const bevel = n > 4;
    const rings = bevel ? 3 : 2;
    const start = mesh.positions.length / 3;
    const turn = random() * 2 * Math.PI;
    // Span the crest directly between the two high corners. Slope
    // both shoulders down toward the lower chips to break up the rim.
    for (let i = 0; i < n; i++) {
      const radius = r * (0.83 + 0.22 * random());
      const angle = turn + ((i + random() * 0.19) * 2 * Math.PI) / n;
      const dx = radius * Math.sin(angle),
        dz = radius * Math.cos(angle) * 0.8;
      const foot = point([x + dx, -0.05 - r * 0.16, z + dz], base);
      layers.push(1);
      if (bevel) {
        const rise = 0.31 + 0.18 * random();
        const shade = 0.84 + 0.26 * Math.sin(angle * 2.5);
        point(
          [x + dx * 0.96, rise * h, z + dz * 0.96],
          [rock[0] * shade, rock[1] * shade, rock[2] * shade],
        );
        layers.push(Math.round(255 * rise));
      }
      const shoulder = bevel ? 0.59 : 0.475;
      const u = dx * shoulder + r * 0.104;
      const v = dz * shoulder - r * 0.088;
      const across = (i * 2 * Math.PI) / n;
      const rise =
        0.88 -
        (bevel ? 0.114 : 0.246) * Math.abs(Math.sin(across)) +
        0.04 * Math.cos(across);
      const band = 0.68 + 0.3 * Math.cos(across) ** 2;
      point([x + u, rise * h, z + v], [cap[0] * band, cap[1] * band, cap[2] * band]);
      layers.push(Math.round(255 * rise));
      const next = i === n - 1 ? start : foot + rings;
      for (let j = 0; j < rings - 1; j++) {
        const a = foot + j,
          b = next + j;
        indices.push(a, b, a + 1, a + 1, b, b + 1);
      }
      if (i > 0 && i < n - 1)
        indices.push(start + rings - 1, foot + rings - 1, next + rings - 1);
    }
  };
  stone(-0.21, 0.052, 0.38, height * 0.81, 6);
  stone(0.17, 0.098, 0.262, height * 0.51, winter ? 5 : 4);
  stone(-0.465, 0.155, 0.158, height * 0.24, 4);
  stone(0.042, -0.213, 0.185, height * 0.38, 3);

  // A pair of chips leads away from the scree. Only their tops are visible.
  for (const [x, z, r] of [
    [0.485, -0.066, 0.095],
    [0.61, -0.23, 0.049],
  ] as const) {
    const top = point([x, r * 0.76, z], cap);
    const a = point([x - r, -0.018, z - r * 0.5], rock);
    const b = point([x, -0.018, z + r], rock);
    const c = point([x + r, -0.018, z - r * 0.71], rock);
    layers.push(255, 1, 1, 1);
    indices.push(a, b, top, b, c, top, c, a, top);
  }
  const straw: RGB = winter ? [219, 138, 39] : sand ? [158, 113, 42] : [108, 134, 30];
  const tip: RGB = winter ? cap : sand ? [242, 188, 61] : [197, 212, 51];
  // Grow against the outside shoulders so the stone doesn't bury the blades.
  blades(mesh, 0.274, 0.279, height * 0.75, 4, base, straw, tip, 0.54);
  blades(mesh, -0.446, -0.19, height * 0.78, 4, base, straw, tip, 0.53);
  blades(mesh, 0.336, -0.103, height * 0.63, 4, base, straw, tip, 0.77);
  if (!winter) {
    // Separate the two cups on the low shoulder and set a lighter flower
    // above the opposite tuft. Leave the central stone face exposed.
    blossom(
      mesh,
      0.334,
      0.286,
      height * 0.77,
      0.127,
      sand ? [255, 74, 13] : [252, 248, 224],
      4,
    );
    blossom(
      mesh,
      -0.248,
      -0.323,
      height * 0.82,
      0.109,
      sand ? [255, 193, 26] : [255, 195, 249],
      4,
    );
    blossom(
      mesh,
      -0.487,
      -0.231,
      height * 0.71,
      0.138,
      sand ? [255, 62, 16] : [180, 95, 255],
      4,
    );
  }
  // Zero marks neighbouring flowers and grass in the same draw.
  const geometry = finish();
  const layer = new Uint8BufferAttribute(
    geometry.getAttribute("position").count,
    1,
    true,
  );
  layer.array.set(layers);
  geometry.setAttribute("stoneLayer", layer);
  return geometry;
};
