import { type Box3, type Group, Matrix4, Vector3 } from "three";
import {
  createStreetBatch,
  type Face,
  type Point,
  type RGB,
} from "@/libs/rendering/world3d/streetBatch";
import { WORLD_LANDMARKS } from "@/libs/sector-map/landmarks";

// Linear pigments, in the same byte space as the street fittings.
const gold: RGB = [212, 113, 24],
  ink: RGB = [7, 5, 8],
  paper: RGB = [226, 151, 66],
  ivory: RGB = [208, 178, 132],
  lacquer: RGB = [114, 13, 6];
const villages = {
  Hyorin: {
    roof: [10, 19, 37],
    wood: [1.9, 0.55, 0.51],
    cloth: [113, 7, 9],
    tower: "snow",
  },
  "Wake Island": {
    roof: [9, 33, 51],
    wood: [2.56, 0.63, 0.39],
    cloth: [176, 15, 6],
    tower: "gate",
    canopy: [1, 0.34, 0.49],
  },
  Horizon: {
    roof: [123, 31, 16],
    wood: [1.51, 1.21, 0.93],
    cloth: [11, 75, 119],
    tower: "castle",
  },
  "Freedom State": {
    roof: [25, 12, 43],
    wood: [0.87, 0.5, 1.4],
    cloth: [67, 14, 114],
    tower: "spire",
    atmosphere: "wisteria",
    canopy: [0.55, 0.19, 1],
  },
  Akikaze: {
    roof: [14, 13, 23],
    wood: [2.01, 0.71, 0.54],
    cloth: [124, 12, 5],
    tower: "gallery",
  },
  Syndicate: {
    roof: [42, 28, 21],
    wood: [0.81, 0.9, 1.22],
    cloth: [24, 21, 28],
    tower: "watch",
  },
  Akasumi: {
    roof: [6, 36, 39],
    wood: [1.85, 0.85, 0.58],
    cloth: [153, 23, 5],
    tower: "sail",
    canopy: [1, 0.42, 0.045],
  },
  Tsukimori: {
    roof: [18, 25, 48],
    wood: [0.85, 0.83, 1.5],
    cloth: [77, 11, 45],
    tower: "moon",
    atmosphere: "moonlight",
    canopy: [1, 0.19, 0.41],
  },
  Shirohana: {
    roof: [117, 41, 20],
    wood: [1.88, 1.37, 1.06],
    cloth: [4, 89, 85],
    tower: "dome",
  },
} satisfies Partial<Record<(typeof WORLD_LANDMARKS)[number]["name"], Village>>;

type Village = {
  roof: RGB;
  wood: RGB;
  cloth: RGB;
  tower:
    | "snow"
    | "gate"
    | "castle"
    | "spire"
    | "gallery"
    | "watch"
    | "sail"
    | "moon"
    | "dome";
  canopy?: RGB;
  atmosphere?: "moonlight" | "wisteria";
};

/** Only named settlements own a skyline. Campaign maps and hideouts keep their local climate. */
export const villageArchitecture = (sector: number): Village | undefined => {
  const site = WORLD_LANDMARKS.find((v) => v.sector === sector);
  return site && Object.hasOwn(villages, site.name)
    ? villages[site.name as keyof typeof villages]
    : undefined;
};

// Join successive outlines, sharing the same profile for roof lips, folded
// canvas, lantern rooms and copper domes. The square profile lifts the hips.
const masonry = (face: Face) => {
  const ring = (
    x: number,
    z: number,
    y: number,
    r: number,
    n: number,
    lift: number,
  ): Point[] =>
    Array.from({ length: n }, (_, i) => {
      const a = (i * 2 * Math.PI) / n;
      const corner = n === 8 && lift !== 0 && i % 2 === 1;
      const radius = corner ? r * Math.SQRT2 : r;
      return [
        x + Math.cos(a) * radius,
        y + (corner ? lift : 0),
        z + Math.sin(a) * radius,
      ];
    });
  const stack = (
    x: number,
    z: number,
    n: number,
    levels: [number, number, RGB, number?][],
  ) => {
    let last: Point[] = [];
    for (const [y, r, dye, lift] of levels) {
      const next = ring(x, z, y, r, n, lift ?? 0);
      last.forEach((a, i) => {
        const j = (i + 1) % n,
          b = last[j],
          c = next[i],
          d = next[j];
        if (b && c && d)
          face(
            dye,
            b,
            a,
            c,
            r === 0 ? undefined : d,
            dye === paper ? "paper" : undefined,
          );
      });
      last = next;
    }
  };
  const beam = (
    color: RGB,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
  ) => {
    const rect = (t: number): [Point, Point, Point, Point] => [
      [x - w, t, z - d],
      [x + w, t, z - d],
      [x + w, t, z + d],
      [x - w, t, z + d],
    ];
    const low = rect(y),
      high = rect(y + h);
    for (const i of [0, 1, 2, 3] as const) {
      const j = ([1, 2, 3, 0] as const)[i];
      face(color, low[i], low[j], high[j], high[i]);
    }
    face(color, high[3], high[2], high[1], high[0]);
    face(color, ...low);
  };
  const finial = (x: number, y: number, z: number, h: number) =>
    stack(x, z, 6, [
      [y, 0.19, ink],
      [y + 0.2, 0.12, gold],
      [y + 0.35, 0.2, gold],
      [y + 0.53, 0.09, gold],
      [y + h, 0, gold],
    ]);
  const flag = (x: number, y: number, z: number, dye: RGB) => {
    beam(ink, x, y - 1.6, z, 0.036, 1.8, 0.036);
    face(
      dye,
      [x, y - 0.76, z],
      [x + 0.85, y - 0.85, z + 0.18],
      [x + 0.85, y - 0.1, z + 0.18],
      [x, y, z],
      "hem",
    );
    face(
      dye,
      [x + 0.85, y - 0.85, z + 0.18],
      [x + 1.9, y - 0.36, z - 0.08],
      [x + 0.85, y - 0.1, z + 0.18],
    );
  };
  return { stack, beam, finial, flag };
};

// Set the openings just outside the apothem of each octagonal drum.
const lancets = (face: Face, x: number, y: number, z: number, r: number) => {
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * Math.PI) / 4,
      c = Math.cos(a),
      s = Math.sin(a);
    const p = (u: number, h: number, d = 0.927): Point => [
      x + r * (d * c - u * s),
      y + h,
      z + r * (d * s + u * c),
    ];
    face(ink, p(-0.15, 0), p(0.15, 0), p(0.15, 0.69), p(-0.15, 0.69));
    face(ink, p(-0.15, 0.69), p(0.15, 0.69), p(0, 0.92));
    face(
      paper,
      p(-0.086, 0.1, 0.931),
      p(0.086, 0.1, 0.931),
      p(0.086, 0.63, 0.931),
      p(-0.086, 0.63, 0.931),
      "paper",
    );
  }
};

const citadel = (
  face: Face,
  v: Village,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
) => {
  const { stack, flag } = masonry(face);
  stack(x, z, 8, [
    [y, r, ivory],
    [y + h - 2.52, r, ivory],
    [y + h - 2.44, r * 1.07, ink],
    [y + h - 2.32, r * 1.07, gold],
    [y + h - 2.1, r, ivory],
    [y + h - 1.08, r, ivory],
    [y + h - 0.96, r * 1.09, v.roof],
    [y + h - 0.86, r * 1.03, gold],
    [y + h - 0.8, r, ink],
    [y + h - 0.2, r, paper],
    [y + h, r * 1.13, ivory],
    [y + h + 0.12, r * 1.28, ink],
    [y + h + 0.36, r * 1.06, v.roof],
    [y + h + r * 1.96, 0.07, v.roof],
    [y + h + r * 1.96 + 0.18, 0, gold],
  ]);
  lancets(face, x, y + h - 2.21, z, r);
  flag(x, y + h + r * 1.96 + 0.82, z, v.cloth);
};

/** Build the upper storeys in the model's own coordinates so roof contact,
 * door transforms, shadows and reflection culling agree on rotated plots. */
export const fitVillageRoof = (
  instance: Group,
  route: string,
  bounds: Box3,
  v: Village,
  light: { value: number },
) => {
  const central = route === "/academy" || route === "/adminbuilding";
  const seat = route === "/townhall";
  const market = route === "/auctionhouse" || route === "/itemshop";
  if (
    !central &&
    !seat &&
    route !== "/missionhall" &&
    route !== "/bank" &&
    !(market && v.tower === "sail")
  )
    return;
  const batch = createStreetBatch(instance, "Village roof", light);
  const top = bounds.max.y - (v.tower === "watch" && central ? 0.68 : 0);
  const origin = bounds.getCenter(new Vector3());
  batch.add(
    new Matrix4().makeTranslation(origin.x, top, origin.z - 0.43),
    () => true,
    (wall) => {
      const face = wall(0, 1, 0);
      const { stack, beam, finial, flag } = masonry(face);
      const major = central || seat;
      const width = major ? 1.86 : 1.28;
      const roof = v.roof;
      if (v.tower === "castle") {
        citadel(face, v, 0, -2.32, 0, width * 0.91, central ? 5.7 : seat ? 4.8 : 3.3);
        if (major)
          for (const s of [-1, 1])
            citadel(face, v, s * (seat ? 3 : 1.87), -2.75, 0.65, 0.76, 3.8);
        return;
      }
      if (v.tower === "dome") {
        const dome = (x: number, r: number, h: number) => {
          stack(x, 0, 8, [
            [-2.15, r * 0.85, ivory],
            [h - 2.2, r * 0.85, ivory],
            [h - 2.12, r * 0.92, v.cloth],
            [h - 2, r * 0.85, gold],
            [h - 0.9, r * 0.85, ivory],
            [h - 0.78, r, gold],
            [h - 0.68, r * 0.84, ink],
            [h - 0.25, r * 0.84, paper],
            [h - 0.17, r * 0.96, ivory],
            [h, r, gold],
            [h + 0.1, r, ink],
            [h + r * 0.52, r * 1.14, roof],
            [h + r * 0.91, r * 0.96, roof],
            [h + r * 1.39, r * 0.27, roof],
            [h + r * 1.61, 0.09, gold],
          ]);
          lancets(face, x, h - 1.99, 0, r * 0.85);
          finial(x, h + r * 1.61, 0, 1.3);
        };
        dome(0, width, central ? 2.45 : 1.4);
        if (seat) for (const s of [-1, 1]) dome(s * 3.48, 0.93, 0.8);
        return;
      }
      if (v.tower === "watch") {
        // Basalt buttresses grow from the blind corners of the foundation,
        // keeping the centre of the facade and stair approach clear.
        const ground = bounds.min.y - top;
        for (const side of [-1, 1]) {
          const x = side * ((bounds.max.x - bounds.min.x) * 0.5 - 0.62);
          for (let i = 0; i < 5; i++) {
            const h = ground * (0.49 - 0.25 * Math.sin(i * 1.21 + side)) + 0.43;
            const rock: RGB = i % 2 ? [29, 32, 49] : [19, 23, 36];
            stack(x - side * (i % 2) * 0.28, i * 0.93 - 2.27, 5, [
              [ground, 0.62, rock],
              [h - 0.51, 0.54, rock],
              [h - 0.18, 0.44, [44, 47, 63]],
              [h, 0.02, rock],
            ]);
          }
        }
        // Open guard shelter under a canvas fly.
        const h = major ? 2.45 : 1.75;
        // The legs meet the pitched roof at different heights.
        for (const x of [-width, width])
          for (const z of [-width, width]) beam(ink, x, -3.15, z, 0.14, 3.47, 0.14);
        beam(roof, 0, 0.17, 0, width + 0.3, 0.16, width + 0.3);
        for (const side of [-1, 1]) {
          for (const z of [-width, width]) {
            beam(ink, side * width, 0.32, z, 0.079, h - 0.3, 0.079);
            beam(lacquer, side * width, h - 0.45, z, 0.089, 0.2, 0.089);
          }
          const z = side * width;
          face(
            lacquer,
            [-0.48, -1.32, z],
            [0.48, -1.32, z],
            [0.48, 0.78, z],
            [-0.48, 0.78, z],
            "hem",
          );
          for (const x of [-0.78, 0, 0.78]) {
            beam(ink, x, 0.3, z, 0.053, 0.5, 0.053);
            beam(ink, z, 0.3, x, 0.053, 0.5, 0.053);
          }
          beam(ink, 0, 0.77, width * side, width, 0.1, 0.07);
          beam(ink, width * side, 0.77, 0, 0.07, 0.1, width);
        }
        stack(0, 0, 8, [
          [h - 0.21, width * 1.25, ink, 0.05],
          [h, width * 1.25, lacquer, 0.05],
          [h + 0.92, 0.07, v.cloth, 0.01],
        ]);
        flag(0, h + 2.14, 0, lacquer);
        return;
      }
      if (v.tower === "sail" && market) {
        beam(ink, 0, -1.7, 0, 0.093, 5.82, 0.093);
        flag(0, 4.27, 0, v.cloth);
        beam(ink, 0, 2.4, 0, 1.84, 0.069, 0.069);
        for (const x of [-1.52, -0.79, 0.79, 1.52]) {
          const drop = Math.abs(x) > 0.95 ? 0.65 : 1.1;
          beam(ink, x, 2.39 - drop, 0, 0.022, drop, 0.022);
          stack(x, 0, 6, [
            [1.83 - drop, 0.12, ink],
            [1.89 - drop, 0.21, ink],
            [2.29 - drop, 0.21, paper],
            [2.39 - drop, 0.1, ink],
          ]);
        }
        return;
      }
      const snow = v.tower === "snow";
      const tiers = central
        ? { spire: 4, gallery: 2, moon: 2, sail: 1, snow: 3, gate: 3 }[v.tower]
        : seat && v.tower !== "sail"
          ? 2
          : 1;
      let y = central ? -3.49 : -2.85;
      for (let i = 0; i < tiers; i++) {
        const w = width * (1 - 0.12 * i) * (v.tower === "spire" ? 0.84 : 1);
        const h = i === 0 ? 3.04 : v.tower === "spire" ? 1.22 : 1.74;
        const timber =
          v.tower === "gallery" || snow || v.tower === "gate" || v.tower === "sail"
            ? lacquer
            : ink;
        const e = y + h;
        // The lantern floor has a projecting walk and an open railing.
        beam(timber, 0, y, 0, w, h, w);
        if (i === 0) {
          beam(ink, 0, e - 1.42, 0, w * 1.07, 0.15, w * 1.07);
          beam(gold, 0, e - 1.26, 0, w * 1.07, 0.058, w * 1.07);
        }
        beam(ink, 0, e - 1.04, 0, w * 1.31, 0.13, w * 1.31);
        for (const side of [-1, 1]) {
          const t = w * side;
          for (const axis of [0, 1]) {
            const p = (x: number, b: number): Point =>
              axis ? [t * 1.019, b, x] : [x, b, t * 1.019];
            const glass = (x: number, b: number): Point =>
              axis ? [t * 1.006, b, x] : [x, b, t * 1.006];
            // Match the plaster panels below the ridge, leaving exposed corner posts.
            if (i === 0)
              for (const x of [-0.61, 0, 0.61]) {
                const left = (x - 0.25) * w,
                  right = (x + 0.25) * w;
                face(
                  ivory,
                  p(left, y + 0.03),
                  p(right, y + 0.03),
                  p(right, e - 1.44),
                  p(left, e - 1.44),
                );
              }
            face(
              paper,
              glass(-w * 0.86, e - 0.89),
              glass(w * 0.86, e - 0.89),
              glass(w * 0.86, e - 0.19),
              glass(-w * 0.86, e - 0.19),
              "paper",
            );
            for (let j = -2; j <= 2; j++) {
              const m = j * w * 0.32;
              face(
                timber,
                p(m - 0.05, e - 0.91),
                p(m + 0.05, e - 0.91),
                p(m + 0.05, e - 0.18),
                p(m - 0.05, e - 0.18),
              );
            }
            const rail = t * 1.25;
            for (const x of [-w * 0.63, 0, w * 0.63]) {
              const post = (u: number, b: number): Point =>
                axis ? [rail, b, u] : [u, b, rail];
              face(
                timber,
                post(x - 0.04, e - 1),
                post(x + 0.04, e - 1),
                post(x + 0.04, e - 0.52),
                post(x - 0.04, e - 0.52),
              );
            }
            beam(
              timber,
              axis ? rail : 0,
              e - 0.6,
              axis ? 0 : rail,
              axis ? 0.05 : w * 1.3,
              0.08,
              axis ? w * 1.3 : 0.05,
            );
            beam(timber, rail, e - 0.98, axis ? -rail : rail, 0.065, 0.51, 0.065);
          }
        }
        const r = w * (v.tower === "gallery" ? 1.6 : 1.45);
        const last = i === tiers - 1;
        stack(0, 0, 8, [
          [e - 0.08, w, ink, 0.01],
          [e + 0.11, r, ink, 0.32],
          [e + 0.19, r, gold, 0.32],
          [e + 0.28, r, roof, 0.32],
          [e + 0.61, r * 0.59, snow ? ivory : roof, 0.085],
          [e + 1.13, last ? 0.13 : w * 0.74, snow ? [178, 203, 231] : roof, 0.012],
        ]);
        y = e + 0.89;
      }
      if (v.tower === "sail") flag(0, y + 1.6, 0, v.cloth);
      else finial(0, y + 0.18, 0, v.tower === "spire" ? 2.4 : 1.3);
    },
  );
  const roof = batch.prepare(true);
  if (roof) {
    roof.geometry.computeBoundingBox();
    if (roof.geometry.boundingBox) bounds.union(roof.geometry.boundingBox);
  }
  return batch;
};

/** Frame the approach from the edges of the lowest stair, inside the reserved plot. */
export const villagePortal = (
  face: Face,
  x: number,
  y: number,
  z: number,
  half: number,
) => {
  const { beam, stack } = masonry(face);
  for (const side of [-1, 1]) {
    const u = x + side * (half + 0.13);
    stack(u, z, 8, [
      [y - 0.21, 0.19, ink],
      [y + 0.44, 0.19, ink],
      [y + 0.48, 0.16, gold],
      [y + 3.46, 0.13, lacquer],
      [y + 3.55, 0.18, gold],
    ]);
    beam(ink, u, y + 3.55, z, 0.21, 0.11, 0.21);
  }
  beam(lacquer, x, y + 2.64, z, half + 0.61, 0.19, 0.102);
  beam(lacquer, x, y + 2.81, z, 0.17, 0.62, 0.11);
  beam(gold, x, y + 2.85, z + 0.125, 0.15, 0.46, 0.032);
  beam(ink, x, y + 2.91, z + 0.16, 0.11, 0.34, 0.018);
  beam(lacquer, x, y + 3.33, z, half + 0.83, 0.24, 0.14);
  beam(ink, x, y + 3.57, z, half + 0.9, 0.16, 0.22);
};

/** Horizon's airborne outposts sit well above the streets, independent of
 * the walkable buildings. All their surfaces share a single sector draw. */
export const horizonIslets = (
  container: Group,
  v: Village,
  light: { value: number },
) => {
  const sky = createStreetBatch(container, "Horizon islets", light);
  sky.add(
    new Matrix4(),
    () => true,
    (wall) => {
      const face = wall(0, 1, 0),
        { stack } = masonry(face);
      const stone: RGB = [113, 71, 38],
        moss: RGB = [38, 78, 17];
      for (const [x, y, z, r] of [
        [15, 21, -61, 4.6],
        [59, 24, -65, 5.8],
        [34, 27, -84, 3.6],
        [67, 21, -48, 2.6],
      ] as const) {
        stack(x, z, 9, [
          [y - r * 1.48, 0.06, stone],
          [y - r * 0.79, r * 0.55, [75, 43, 23]],
          [y - r * 0.6, r * 0.57, stone],
          [y - r * 0.56, r * 0.76, [89, 54, 30]],
          [y - r * 0.4, r * 0.86, stone],
          [y - r * 0.33, r * 0.93, [150, 89, 51]],
          [y - r * 0.29, r * 0.93, [89, 54, 30]],
          [y - 0.43, r, stone],
          [y - 0.21, r * 1.04, moss],
          [y, r * 0.9, moss],
          [y, 0, moss],
        ]);
        for (let i = 0; i < 9; i++) {
          const a = (i * 2 * Math.PI) / 9,
            u = x + r * 0.78 * Math.cos(a),
            w = z + r * 0.78 * Math.sin(a);
          const size = 0.64 + 0.29 * Math.sin(i * 4);
          stack(u, w, 5, [
            [y - r * (0.53 + size * 0.6), 0.04, stone],
            [y - 0.4, r * 0.27, stone],
            [y - 0.06, r * 0.24, moss],
            [y + size * 0.54, r * 0.27, [39, 78, 21]],
            [y + size, r * 0.19, [61, 112, 23]],
            [y + size + 0.26, 0, moss],
          ]);
        }
        citadel(face, v, x, y - 0.1, z, r * 0.32, Math.max(2.6, r * 0.91));
        if (r > 4) citadel(face, v, x - r * 0.41, y - 0.1, z + r * 0.21, 0.69, 2.65);
      }
    },
  );
  sky.prepare();
  return sky;
};
