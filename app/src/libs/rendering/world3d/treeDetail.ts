import alea from "alea";
import { BufferGeometry, Float32BufferAttribute, Uint8BufferAttribute } from "three";

/** Build both levels from the same branch anchors, in model metres. */
export const treeProfile = (id: string) => {
  if (/^tree\.desert\.palm(?:\.(leaning|young))?-/.test(id))
    return (distant: boolean) => palm(id, distant);
  const gold = id.startsWith("woodland.golden-tree-");
  if (gold || id.startsWith("woodland.oak-"))
    return (distant: boolean) => broadleaf(gold, distant);
};

const radial = (
  centre: Point,
  angle: number,
  radius: number,
  height: number,
  side = 0,
): Point => [
  centre[0] + Math.cos(angle) * radius - Math.sin(angle) * side,
  centre[1] + height,
  centre[2] + Math.sin(angle) * radius + Math.cos(angle) * side,
];

const treeBuilder = () => {
  const mesh = plantBuilder();
  const { point, indices } = mesh;
  const stem = (
    base: Point,
    top: Point,
    foot: number,
    tip: number,
    sides: number,
    light: RGB,
    shade: RGB,
  ) => {
    const start = mesh.positions.length / 3;
    for (let i = 0; i < sides; i++) {
      const angle = (i * Math.PI * 2) / sides;
      const tone = i % 3 === 0 ? shade : light;
      const a = point(radial(base, angle, foot, 0), tone);
      const b = point(radial(top, angle, tip, 0), tone);
      const c = i + 1 === sides ? start : b + 1;
      indices.push(a, b, c + 1, a, c + 1, c);
    }
  };
  return { ...mesh, stem };
};

const palm = (id: string, distant: boolean) => {
  const { stem, point, positions, indices, finish } = treeBuilder();
  const young = id.includes(".young-");
  const height = young ? 3.13 : 5.33;
  const span = young ? 0.82 : 1;
  const lean = id.includes(".leaning-") ? 1.29 : 0.16;
  const trunk = (t: number): Point => [lean * t, height * t, 0];
  const bark: RGB = [78, 40, 15],
    cut: RGB = [42, 20, 7];
  const crown = trunk(1);
  // Trunks wrap the unit circle. Fronds carry length along the stem and distance from the edge.
  const paint: number[] = [];
  if (distant) stem(trunk(0), crown, 0.17, 0.13, 6, bark, cut);
  else {
    const random = alea(id);
    const rings = young ? 7 : 10,
      sides = 7;
    // Keep an unbroken radial normal at the seam, even on leaning trunks.
    // The local unit circle wraps the shed frond scars around that axis.
    for (let i = 0; i <= rings; i++) {
      const t = (i - 0.39 * Math.sin((2 * Math.PI * i) / rings)) / rings;
      const radius =
        0.155 +
        0.028 * Math.cos(t * 2 * Math.PI) +
        0.014 * (i % 2) +
        (i === 0 || i === rings ? 0.074 : 0);
      const first = positions.length / 3;
      for (let j = 0; j < sides; j++) {
        const angle = ((j + i * 0.33 + random() * 0.15) * 2 * Math.PI) / sides;
        const lift = i === 0 || i === rings ? 0 : (random() - 0.5) * 0.11;
        const tone = 36 + random() * 28;
        const a = point(
          radial(trunk(t), angle, radius + (random() - 0.5) * 0.023, lift),
          [tone, tone * 0.48, tone * 0.22],
        );
        paint.push(
          Math.round(127 + Math.cos(angle) * 126),
          Math.round(127 + Math.sin(angle) * 126),
        );
        if (i === rings) continue;
        const b = first + ((j + 1) % sides);
        indices.push(a, a + sides, b, b, a + sides, b + sides);
      }
    }
    // Taper the flare into folded roots that meet the trunk below ground.
    for (let i = 0; i < 5; i++) {
      const angle = (i + random() * 0.21) * Math.PI * 0.4;
      const rise = 0.37 + random() * 0.21;
      const a = point(radial(trunk(rise / height), angle, 0.169, 0), [52, 23, 9]);
      const b = point(radial(trunk(0), angle, 0.139, -0.018, 0.132), cut);
      const c = point(radial(trunk(0), angle, 0.147, -0.018, -0.117), cut);
      const tip = point(
        radial(trunk(0), angle, 0.385 + random() * 0.13, -0.022, 0.067),
        [35, 18, 9],
      );
      const knee = point(
        radial(trunk(0), angle, 0.322, 0.08 + 0.01 * i, 0.035),
        [60, 31, 14],
      );
      indices.push(a, b, knee, knee, b, tip, a, knee, c, knee, tip, c);
      paint.push(0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
    }
    // Dry, turned-back frond bases at the crown.
    for (let i = 0; i < 4; i++) {
      const angle = i * Math.PI * 0.5;
      const a = point(radial(crown, angle, 0.15, -0.47), cut);
      const b = point(radial(crown, angle, 0.21, -0.235, 0.125), bark);
      const c = point(radial(crown, angle, 0.21, -0.235, -0.125), bark);
      const tip = point(radial(crown, angle, 0.35, -0.175), [99, 56, 16]);
      indices.push(a, b, tip, a, tip, c);
      paint.push(0, 0, 0, 0, 0, 0, 0, 0);
    }
  }
  // Stagger the short crown above the older, longer leaves. Both levels
  // use the same arch, including the curled tips that define the outline.
  for (let i = 0; i < 12; i++) {
    const upper = i >= 7,
      angle = upper ? ((i - 7) * Math.PI * 2) / 5 + 1.16 : (i * Math.PI * 2) / 7;
    const reach = span * (upper ? 1.6 + 0.05 * (i % 3) : 1.88 + 0.08 * (i % 3));
    const drop = upper ? 0.26 + 0.07 * (i % 3) : 0.87 - 0.08 * (i % 3);
    const bend = Math.sin(i * 2.83 + 0.3);
    const lift = upper ? 0.75 : 0.49;
    const frond = (t: number, w = 0): Point => {
      const curve = t * (1 - t);
      const rise = 4 * lift * curve - drop * t - Math.abs(w) * 0.48;
      // Young fronds curl upward. Older ones reach out, then hang
      // lower and twist slightly under their own weight.
      const turn = upper
        ? 0.08 - t * (0.15 - bend * 0.09)
        : 0.45 - t * (0.58 - bend * 0.13);
      // Fan the older fronds out around the crown. Keep the low tips and
      // vertical clearance fixed on both sides of the distance transition.
      const fan = 1 + curve * (upper ? 0.54 : 1.1);
      return radial(
        crown,
        angle,
        t * reach + 0.47 * curve,
        rise + t * turn - (upper ? 0 : 0.08) * (1 - t),
        w * span * fan + bend * t * t * 0.14,
      );
    };
    const ridge: RGB = upper ? [89, 128, 24] : [42, 87, 22];
    const edge: RGB = upper ? [28, 73, 16] : [9, 43, 14];
    const root = point(frond(0), edge),
      tip = point(frond(1), ridge);
    if (distant) {
      const mid = point(frond(0.43), ridge);
      const a = point(frond(0.55, 0.32), edge),
        b = point(frond(0.55, -0.32), edge);
      indices.push(root, a, mid, root, mid, b, mid, a, tip, mid, tip, b);
      continue;
    }
    // Fold each pair of leaflets onto a common midrib. Leave narrow
    // splits along the outer edges, tapering to a single tip.
    const segments = upper ? 7 : 8;
    const roll = 0.21 * Math.sin(i * 2.35);
    const gold: RGB = upper ? [74, 113, 14] : [35, 76, 11];
    const blade = (t: number, width: number, tone: RGB) => {
      const curve = Math.sin(t * Math.PI);
      const side = width * curve * (upper ? 0.57 - 0.22 * t : 0.34 + 0.11 * curve);
      const p = frond(t + 0.08 * Math.abs(width) * curve * (1.4 - t), side);
      p[1] += roll * side;
      paint.push(Math.round(255 * t), Math.round(255 - 254 * Math.abs(width)));
      return point(p, tone);
    };
    paint.push(0, 255, 255, 255);
    // Spend the segments on curvature. Two deep notches per edge
    // carry the silhouette when the fine leaflet shader is off.
    const spine: number[] = [];
    for (let j = 1; j < segments; j++) spine.push(blade(j / segments, 0, ridge));
    for (const sign of [-1, 1]) {
      const face = (a: number, b: number, c: number) => {
        if (sign > 0) indices.push(a, b, c);
        else indices.push(a, c, b);
      };
      let previous = root,
        from = root;
      for (const [step, to] of spine.entries()) {
        const j = step + 1;
        const t = j / segments;
        const cut = j === 2 || j === segments - 2;
        const outer = blade(cut ? t - 0.027 : t, sign, cut ? gold : edge);
        if (j > 1) face(from, previous, outer);
        face(from, outer, to);
        from = to;
        previous = outer;
        if (cut) {
          const split = 0.63 + 0.145 * Math.sin(i * 3.47 + 2.42 * j + sign);
          const notch = blade(t, sign * split, edge);
          previous = blade(t + 0.019, sign, edge);
          face(to, outer, notch);
          face(to, notch, previous);
        }
      }
      face(from, previous, tip);
    }
  }
  const geometry = finish();
  if (paint.length)
    geometry.setAttribute("uv", new Uint8BufferAttribute(paint, 2, true));
  return geometry;
};

const broadleaf = (gold: boolean, distant: boolean) => {
  const { stem, point, positions, indices, finish } = treeBuilder();
  const crowns: [start: number, end: number, centre: Point][] = [];
  // Zero UVs identify the opaque core and trunk.
  const blades: number[] = [];
  const bark: RGB = [49, 26, 13],
    shade: RGB = [24, 12, 7];
  const foot: Point = [0, -0.025, 0],
    fork: Point = [-0.12, 1.86, 0.04],
    centre: Point = [0.11, 4.87, -0.1];
  if (distant) stem(foot, fork, 0.36, 0.25, 5, bark, shade);
  else {
    const waist: Point = [0.073, 0.5, 0.044];
    stem(foot, waist, 0.376, 0.294, 9, bark, shade);
    stem(waist, fork, 0.294, 0.259, 9, bark, shade);
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI * i) / 3;
      const end = point(radial(foot, angle, 0.74 + 0.16 * (i % 2), 0), shade);
      const a = point(radial(foot, angle, 0.3, 0, 0.15), shade),
        b = point(radial(foot, angle, 0.3, 0, -0.15), shade);
      const tip = point(radial(waist, angle, 0.16, -0.013), bark);
      const mid = point(radial(foot, angle, 0.57, 0.125), bark);
      indices.push(end, mid, a, end, b, mid, a, mid, tip, mid, b, tip);
    }
  }
  stem(fork, centre, 0.27, 0.12, distant ? 5 : 8, bark, shade);
  const leaves = alea("oak-leaves");
  // Offset layers around the fork to leave occasional gaps between boughs.
  const clusters: Point[] = [
    [1.32, 3.54, 0.41],
    [0.12, 3.13, 1.03],
    [-1.28, 3.83, 0.43],
    [-0.61, 3.33, -0.94],
    [0.85, 3.08, -0.83],
  ];
  // The two broad upper lobes share the outline of the four overlapping branch tips.
  if (distant) clusters.push([0.49, 4.85, -0.13], [-0.57, 4.56, 0.12]);
  else
    clusters.push(
      [0.57, 4.35, 0.49],
      [-0.71, 4.74, 0.35],
      [-0.35, 4.42, -0.75],
      [0.29, 5.14, -0.2],
    );
  for (const [i, base] of clusters.entries()) {
    const yaw = Math.atan2(base[2], base[0]);
    const radius = distant && i >= 5 ? 1.31 : 1.14 + 0.023 * (i % 3);
    const height = distant && i >= 5 ? 1.291 : 0.941 + 0.018 * Math.sin(i * 2);
    if (i < 5) {
      if (distant) stem(fork, base, 0.148, 0.096, 3, bark, shade);
      else {
        const elbow = radial(fork, yaw, 0.73, 0.68 + 0.23 * (i % 2), 0.129);
        stem(fork, elbow, 0.159, 0.128, 5, bark, shade);
        stem(elbow, base, 0.128, 0.077, 5, bark, shade);
      }
    }
    if (!distant && i >= 5 && i < 8)
      stem([0, 2.69, 0], base, 0.114, 0.06, 4, bark, shade);
    const light: RGB = gold
      ? [152, 141, 29]
      : [84 + (i % 3) * 8, 113 + (i % 3) * 7, 18];
    const green: RGB = gold ? [101, 93, 15] : [37 + (i % 3) * 7, 71 + (i % 3) * 6, 12];
    const dark: RGB = gold ? [47, 46, 8] : [12, 36, 9];
    // Stagger the ring axes between boughs and keep each sunny crest uppermost.
    const tilt = (distant ? 0.53 : 0.36) * Math.cos(i * 1.73),
      cos = Math.cos(tilt),
      sin = Math.sin(tilt);
    const crown = (angle: number, r: number, y: number): Point => {
      const x = Math.cos(angle) * r,
        z = Math.sin(angle) * r;
      return radial(
        base,
        yaw,
        radius * (x * cos + y * sin),
        height * (y * cos - x * sin),
        radius * z,
      );
    };
    const apex = point(crown(0, 0, distant ? 1.06 : 0.766), light);
    const underside = point(crown(0, 0, distant ? -0.932 : -0.722), dark);
    const rim = underside + 1;
    // A slightly wider five-sided rim keeps the distant crown rounded.
    const count = distant ? 5 : 7;
    const step = (Math.PI * 2) / count;
    const bud = (angle: number, r: number, y: number) => {
      const p = crown(angle, r, y);
      const rise = p[1] - base[1];
      point(p, rise > 0.63 ? light : rise > -0.16 ? green : dark);
    };
    for (let k = 0; k < count; k++) {
      const angle = 1.523 * i + k * step;
      const spread = (distant ? 0.969 : 0.552) + 0.028 * Math.sin(3 * k + i);
      bud(angle, spread, -0.411 + 0.09 * Math.sin(3.21 * k + i));
      bud(angle + step * 0.5, spread * 0.973, 0.46 + 0.108 * Math.cos(2.84 * k + i));
    }
    for (let k = 0; k < count; k++) {
      const here = rim + k * 2,
        next = rim + ((k + 1) % count) * 2;
      indices.push(
        underside,
        here,
        next,
        here,
        here + 1,
        next,
        here + 1,
        next + 1,
        next,
        apex,
        next + 1,
        here + 1,
      );
    }
    if (!distant) {
      // Root the sprays inside the lobe and omit inward leaves under the crest.
      const sprays = 28;
      for (let j = 0; j < sprays; j++) {
        const angle = 1.523 * i + j * 2.39996;
        const t = (2 * (j + 0.5)) / sprays - 1;
        if (Math.cos(angle) < -0.47 && i < clusters.length - 1 && Math.abs(t) < 0.66)
          continue;
        const root = crown(angle, 0.448 * Math.sqrt(1 - t * t), t * 0.585);
        const y = root[1] - base[1];
        const baseTone = y > 0.35 ? light : y > -0.11 ? green : dark;
        const tipTone = y > 0.08 ? light : green;
        const direction = angle + yaw + (leaves() - 0.5) * 1.38;
        const reach = 0.437 + leaves() * 0.193 + 0.118 * Math.abs(t);
        const rise = 0.424 * t - 0.128 + 0.67 * (leaves() - 0.5);
        const roll = 1.98 * (leaves() - 0.5) - 0.16;
        const width = 0.384 + leaves() * 0.133;
        const curl = 0.032 + leaves() * 0.037;
        const edge = (r: number, w: number, tone: RGB) => {
          const index = point(
            radial(
              root,
              direction,
              r * reach,
              r * rise + w * roll * width + 4 * r * (1 - r) * curl,
              w * width,
            ),
            tone,
          );
          blades[index * 2] = Math.round(127 + 126 * w);
          blades[index * 2 + 1] = Math.round(1 + r * 254);
          return index;
        };
        const a = edge(0, 0, baseTone);
        const b = edge(0.198, 0.67, baseTone);
        const c = edge(0.664, 0.95, tipTone);
        const d = edge(1, 0.035, tipTone);
        const e = edge(0.65, -0.95, tipTone);
        const f = edge(0.18, -0.67, baseTone);
        indices.push(a, b, f, b, c, f, c, e, f, c, d, e);
      }
      crowns.push([apex, positions.length / 3, base]);
    }
  }
  const geometry = finish();
  if (distant) return geometry;
  geometry.setAttribute("uv", new Uint8BufferAttribute(blades, 2, true));
  // Continuity across each clump keeps lighting independent of the leaf folds.
  const vertices = geometry.getAttribute("position");
  const normals = geometry.getAttribute("normal");
  for (const [start, end, centre] of crowns) {
    for (let i = start; i < end; i++) {
      const x = vertices.getX(i) - centre[0];
      const y = vertices.getY(i) - centre[1] + 0.17;
      const z = vertices.getZ(i) - centre[2];
      const k = 1 / Math.hypot(x, y, z);
      normals.setXYZ(i, x * k, y * k, z * k);
    }
  }
  return geometry;
};

/** A single indexed mesh carries per-vertex pigment for the wind and colour passes. */
export const plantBuilder = () => {
  const positions: number[] = [],
    colours: number[] = [],
    indices: number[] = [];
  const point = ([x, y, z]: Point, colour: RGB) => {
    const i = positions.length / 3;
    positions.push(x, y, z);
    colours.push(...colour);
    return i;
  };
  const branch = (angle: number, h: number) => {
    const dx = Math.cos(angle),
      dz = Math.sin(angle);
    return (r: number, w: number, fall: number): Point => [
      r * dx - w * dz,
      h - fall,
      r * dz + w * dx,
    ];
  };
  const finish = () => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new Uint8BufferAttribute(colours, 3, true));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    return geometry;
  };
  return { point, branch, indices, positions, finish };
};
export type Point = [number, number, number];
export type RGB = [number, number, number];
