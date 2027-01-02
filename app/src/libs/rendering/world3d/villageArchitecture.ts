import alea from "alea";
import {
  Box3,
  type Frustum,
  type Group,
  Matrix4,
  Ray,
  Sphere,
  Triangle,
  Vector3,
} from "three";
import {
  createStreetBatch,
  type Face,
  type Point,
  type RGB,
} from "@/libs/rendering/world3d/streetBatch";
import type { Footing } from "@/libs/sector-map/footing";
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

// Only switch indices when the projected size crosses a band. Each outpost
// has its own distance even though the entire archipelago shares one draw.
const landmarkBatch = (
  container: Group,
  kind: "roof" | "islets",
  light: { value: number },
) => {
  const batch = createStreetBatch(
    container,
    kind === "roof" ? "Village roof" : "Horizon islets",
    light,
    kind,
  );
  const centres: { point: Vector3; near: boolean }[] = [];
  // Enclose the tallest finial and deepest outpost, including building scale.
  const bounds = new Sphere(new Vector3(), 12);
  const world = bounds.center;
  return {
    add: (matrix: Matrix4, build: (face: Face, near: boolean) => void) => {
      const site = { point: new Vector3().setFromMatrixPosition(matrix), near: true };
      centres.push(site);
      for (const near of [true, false])
        batch.add(
          matrix,
          () => site.near === near,
          (wall) => build(wall(0, 1, 0), near),
        );
    },
    prepare: () => {
      const mesh = batch.prepare();
      batch.update();
      return mesh;
    },
    updateDetail: (density: (point: Vector3) => number, view?: Frustum) => {
      let changed = false;
      for (const site of centres) {
        world.copy(site.point).applyMatrix4(container.matrixWorld);
        // Perspective density spikes as offscreen roofs cross the camera plane.
        const pixels = view && !view.intersectsSphere(bounds) ? 0 : density(world);
        const near = !Number.isFinite(pixels) || pixels >= (site.near ? 17 : 22);
        if (near !== site.near) {
          site.near = near;
          changed = true;
        }
      }
      if (changed) batch.update();
    },
    dispose: batch.dispose,
  };
};

type Finish = Exclude<Parameters<Face>[5], number> | "lantern";
const finish = (dye: RGB): Parameters<Face>[5] =>
  dye === paper ? "paper" : dye === ivory ? "plaster" : dye === gold ? "metal" : "wood";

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
    levels: (readonly [number, number, RGB, number?, Finish?])[],
  ) => {
    let last: Point[] = [];
    for (const [y, r, dye, lift, surface] of levels) {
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
            surface === "lantern" ? i : (surface ?? finish(dye)),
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
    capped = true,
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
      face(color, low[i], low[j], high[j], high[i], finish(color));
    }
    if (!capped) return;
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
  const flag = (x: number, y: number, z: number, dye: RGB, near = true) => {
    if (!near) {
      face(
        ink,
        [x - 0.04, y - 1.42, z],
        [x + 0.04, y - 1.42, z],
        [x + 0.04, y, z],
        [x - 0.04, y, z],
      );
      face(
        dye,
        [x, y - 0.8, z],
        [x + 1.8, y - 0.61, z],
        [x + 1.85, y, z],
        [x, y, z],
        "hem",
      );
      return;
    }
    beam(ink, x, y - 1.42, z, 0.03, 1.56, 0.03);
    stack(x, z, 4, [
      [y + 0.05, 0.075, gold],
      [y + 0.21, 0, gold],
    ]);
    const p = (u: number, t: number): Point => [
      x + u,
      y + t - 0.12 * Math.sin(u * 2.7),
      z + 0.21 * Math.sin(u * 2.95),
    ];
    face(dye, p(0, -0.8), p(0.93, -0.75), p(0.93, 0), p(0, 0), "hem");
    face(dye, p(0.93, -0.75), p(1.86, -0.65), p(1.45, -0.39));
    face(dye, p(0.93, -0.75), p(1.45, -0.39), p(0.93, 0));
    face(dye, p(0.93, 0), p(1.45, -0.39), p(1.93, -0.06));
  };
  return { stack, beam, finial, flag };
};

// The lower gallery and the clerestory share the same octagonal drum.
// Keep a single strip of glazing in the silhouette mesh.
const citadel = (
  face: Face,
  v: Village,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  near: boolean,
) => {
  const { stack, flag } = masonry(face);
  const e = y + h,
    tip = e + r * 1.96;
  if (near) {
    stack(x, z, 8, [
      [y, r, ivory],
      [e - 2.52, r, ivory],
      [e - 2.44, r * 1.07, ink],
      [e - 2.33, r * 1.07, v.roof],
      [e - 2.28, r * 1.07, gold],
      [e - 2.21, r, ivory],
      [e - 1.12, r, ivory, 0, "lancet"],
      [e - 1.05, r * 1.07, ink],
      [e - 0.91, r * 1.13, v.roof, 0, "tile"],
      [e - 0.85, r * 1.12, gold],
      [e - 0.78, r, ink],
      [e - 0.18, r, paper],
      [e - 0.08, r * 1.12, ink],
      [e + 0.03, r * 1.28, v.roof],
      [e + 0.085, r * 1.29, gold],
      [e + 0.16, r * 1.31, ink],
      [e + 0.34, r * 1.04, v.roof, 0, "tile"],
      [e + 0.78, r * 0.78, v.roof, 0, "tile"],
      [tip - 0.22, 0.13, v.roof, 0, "tile"],
      [tip - 0.16, 0.16, gold],
      [tip, 0.055, gold],
      [tip, 0, gold],
    ]);
  } else {
    stack(x, z, 8, [
      [y, r, ivory],
      [e - 2.21, r, ivory],
      [e - 1.12, r, ivory, 0, "lancet"],
      [e - 0.78, r, ink],
      [e - 0.18, r, paper],
      [e + 0.14, r * 1.3, ink],
      ...(h > 4 ? [[e + 0.78, r * 0.78, v.roof, 0, "tile"] as const] : []),
      [tip, 0, v.roof, 0, "tile"],
    ]);
  }
  if (x >= 0) flag(x, tip + 0.84, z, v.cloth, near);
  if (h > 5) {
    // Hang the standard on the two broad front facets, clear of the turrets.
    for (const side of [-1, 1]) {
      const p = (u: number, t: number): Point => [
        x + side * r * (0.361 + u * 0.924),
        e + t,
        z + r * (0.872 - u * 0.383),
      ];
      face(
        v.cloth,
        p(-0.218, -4.01),
        p(0.218, -4.01),
        p(0.218, -2.39),
        p(-0.218, -2.39),
        "hem",
      );
      face(gold, p(-0.222, -4.01), p(0.222, -4.01), p(0, -4.22), undefined, "metal");
    }
  }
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
  const batch = landmarkBatch(instance, "roof", light);
  const top = bounds.max.y - (v.tower === "watch" && central ? 0.68 : 0);
  const origin = bounds.getCenter(new Vector3());
  batch.add(
    new Matrix4().makeTranslation(origin.x, top, origin.z - 0.43),
    (face, near) => {
      const { stack, beam, finial, flag } = masonry(face);
      const major = central || seat;
      const width = major ? 1.86 : 1.28;
      const roof = v.roof;
      if (v.tower === "castle") {
        citadel(
          face,
          v,
          0,
          -3.12,
          0,
          width * 0.91,
          central ? 6.5 : seat ? 5.6 : 4.1,
          near,
        );
        if (major)
          for (const s of [-1, 1])
            citadel(face, v, s * (seat ? 3 : 1.87), -3.18, 0.65, 0.76, 4.23, near);
        return;
      }
      if (v.tower === "dome") {
        const dome = (x: number, r: number, h: number) => {
          if (!near) {
            stack(x, 0, 8, [
              [-2.15, r * 0.85, ivory],
              [h - 2.58, r * 0.85, ivory],
              [h - 2, r * 0.85, v.cloth, 0, "frieze"],
              [h - 0.9, r * 0.85, ivory, 0, "lancet"],
              [h - 0.68, r * 0.84, ink],
              [h - 0.25, r * 0.84, paper],
              [h, r, gold],
              [h + r * 0.52, r * 1.14, roof, 0, "copper"],
              [h + r * 0.91, r * 0.96, roof, 0, "copper"],
              [h + r * 1.2, r * 0.61, roof, 0, "copper"],
              [h + r * 1.39, r * 0.27, v.cloth, 0, "copper"],
              [h + r * 1.61, 0.09, gold],
              [h + r * 1.61 + 1.3, 0, gold],
            ]);
            return;
          }
          stack(x, 0, r > 1 ? 16 : 8, [
            [-2.15, r * 0.85, ivory],
            [h - 2.65, r * 0.85, ivory],
            [h - 2.58, r * 0.89, gold],
            [h - 2.21, r * 0.89, v.cloth, 0, "frieze"],
            [h - 2.12, r * 0.92, v.cloth],
            [h - 2, r * 0.85, gold],
            [h - 0.9, r * 0.85, ivory, 0, "lancet"],
            [h - 0.78, r, gold],
            [h - 0.68, r * 0.84, ink],
            [h - 0.25, r * 0.84, paper],
            [h - 0.17, r * 0.96, ivory],
            [h, r, gold],
            [h + 0.1, r, ink],
            [h + r * 0.29, r * 1.11, roof, 0, "copper"],
            [h + r * 0.52, r * 1.14, roof, 0, "copper"],
            [h + r * 0.91, r * 0.96, roof, 0, "copper"],
            [h + r * 1.2, r * 0.61, roof, 0, "copper"],
            [h + r * 1.39, r * 0.27, v.cloth, 0, "copper"],
            [h + r * 1.61, 0.09, gold],
          ]);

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
          for (let i = 0; i < 5; i += near ? 1 : 2) {
            const h = ground * (0.49 - 0.25 * Math.sin(i * 1.21 + side)) + 0.43;
            const rock: RGB = i % 2 ? [29, 32, 49] : [19, 23, 36];
            if (!near) {
              stack(x, i * 0.93 - 2.27, 4, [
                [ground, 0.62, rock],
                [h, 0, rock, 0, "cliff"],
              ]);
              continue;
            }
            stack(x - side * (i % 2) * 0.28, i * 0.93 - 2.27, 5, [
              [ground, 0.62, rock],
              [h - 0.51, 0.54, rock, 0, "cliff"],
              [h - 0.18, 0.44, [44, 47, 63], 0, "cliff"],
              [h, 0.02, rock],
            ]);
          }
        }
        // Open guard shelter under a canvas fly.
        const h = major ? 2.45 : 1.75;
        for (const side of [-1, 1]) {
          const z = side * width;
          face(
            lacquer,
            [-0.48, -1.32, z],
            [0.48, -1.32, z],
            [0.48, 0.78, z],
            [-0.48, 0.78, z],
            "hem",
          );
          if (!near) {
            const u = z * 0.64;
            face(
              ink,
              [u - 0.024, h - 0.79, z],
              [u + 0.024, h - 0.79, z],
              [u + 0.024, h - 0.19, z],
              [u - 0.024, h - 0.19, z],
            );
            face(
              paper,
              [u - 0.18, h - 1.15, z],
              [u + 0.18, h - 1.15, z],
              [u + 0.18, h - 0.79, z],
              [u - 0.18, h - 0.79, z],
              "paper",
            );
            face(
              ink,
              [-width, 0.77, z],
              [width, 0.77, z],
              [width, 0.87, z],
              [-width, 0.87, z],
            );
            face(
              ink,
              [z, 0.77, -width],
              [z, 0.77, width],
              [z, 0.87, width],
              [z, 0.87, -width],
            );
          }
        }
        if (!near) {
          for (const x of [-width, width])
            for (const z of [-width, width])
              stack(x, z, 3, [
                [-3.15, 0.17, ink],
                [h, 0.14, ink],
              ]);
          beam(roof, 0, 0.17, 0, width + 0.3, 0.16, width + 0.3);
          stack(0, 0, 8, [
            [h - 0.21, width * 1.25, ink, 0.05],
            [h, width * 1.25, lacquer, 0.05],
            [h + 0.92, 0, v.cloth, 0.01, "tent"],
          ]);
          flag(0, h + 2.14, 0, lacquer, false);
          return;
        }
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
          for (const x of [-width, width]) {
            beam(gold, x, 0.69, z, 0.13, 0.06, 0.13);
            beam(roof, x, h - 0.28, z, 0.19, 0.09, 0.19);
          }
          for (const direction of [-1, 1]) {
            const a = direction * width;
            face(
              roof,
              [a, h - 0.84, z],
              [a, h - 0.66, z],
              [a * 0.62, h - 0.16, z],
              [a * 0.52, h - 0.16, z],
            );
            face(
              roof,
              [z, h - 0.84, a],
              [z, h - 0.66, a],
              [z, h - 0.16, a * 0.62],
              [z, h - 0.16, a * 0.52],
            );
          }
          const u = side * width * 0.64;
          beam(ink, u, h - 0.78, z, 0.022, 0.59, 0.022);
          stack(u, z, 6, [
            [h - 1.23, 0.1, ink],
            [h - 1.15, 0.19, ink],
            [h - 0.79, 0.19, paper],
            [h - 0.71, 0.1, gold],
          ]);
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
          [h + 0.06, width * 1.26, gold, 0.05],
          [h + 0.33, width * 0.66, v.cloth, 0.12, "tent"],
          [h + 0.92, 0, v.cloth, 0.01, "tent"],
        ]);
        flag(0, h + 2.14, 0, lacquer, near);
        return;
      }
      if (v.tower === "sail" && market) {
        beam(ink, 0, -1.7, 0, 0.062, 5.82, 0.093);
        flag(0, 4.27, 0, v.cloth, near);
        for (const side of [-1, 1]) {
          if (near) beam(lacquer, side * 1.82, 2.27, 0, 0.088, 0.26, 0.092);
          if (near) beam(gold, side * 1.82, 2.54, 0, 0.1, 0.07, 0.1);
          face(
            v.cloth,
            [0, 1.28, 0.071],
            [side * 1.47, 2.28, 0.071],
            [side * 1.47, 2.34, 0.071],
            [0, 2.34, 0.071],
            "silk",
          );
        }
        beam(ink, 0, 2.4, 0, 1.84, 0.069, 0.069);
        for (const x of [-1.52, -0.79, 0.79, 1.52]) {
          const drop = Math.abs(x) > 0.95 ? 0.65 : 1.63;
          if (!near) {
            face(
              ink,
              [x - 0.025, 2.4, 0],
              [x + 0.025, 2.4, 0],
              [x + 0.025, 2.24 - drop, 0],
              [x - 0.025, 2.24 - drop, 0],
            );
            face(
              paper,
              [x - 0.19, 1.87 - drop, 0],
              [x + 0.19, 1.87 - drop, 0],
              [x + 0.19, 2.31 - drop, 0],
              [x - 0.19, 2.31 - drop, 0],
              "paper",
            );
            continue;
          }
          beam(ink, x, 2.39 - drop, 0, 0.022, drop, 0.022);
          beam(lacquer, x, 1.5 - drop, 0, 0.035, 0.34, 0.035);
          beam(gold, x, 1.72 - drop, 0, 0.057, 0.08, 0.057);
          stack(x, 0, 8, [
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
        beam(timber, 0, y, 0, w, h, w, false);
        if (near && i === 0) {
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
                  "plaster",
                );
              }
            face(
              paper,
              glass(-w * 0.86, e - 0.89),
              glass(w * 0.86, e - 0.89),
              glass(w * 0.86, e - 0.19),
              glass(-w * 0.86, e - 0.19),
              "screen",
            );
            if (i > 0 && v.tower !== "spire") {
              face(
                v.cloth,
                p(-w, y + 0.05),
                p(w, y + 0.05),
                p(w, e - 1.07),
                p(-w, e - 1.07),
                "frieze",
              );
            }
            const rail = t * 1.25;
            const post = (u: number, b: number): Point =>
              axis ? [rail, b, u] : [u, b, rail];
            if (!near) {
              const span = w * 1.3;
              face(
                timber,
                post(-span, e - 0.6),
                post(span, e - 0.6),
                post(span, e - 0.52),
                post(-span, e - 0.52),
              );
              const corner = axis ? -rail : rail;
              face(
                timber,
                post(corner - 0.065, e - 1),
                post(corner + 0.065, e - 1),
                post(corner + 0.065, e - 0.52),
                post(corner - 0.065, e - 0.52),
              );
              if (v.tower === "gate" || v.tower === "sail") {
                const a = t * 1.45 * 0.96,
                  b = axis ? -a : a;
                face(
                  paper,
                  [a - 0.135, e - 0.19, b],
                  [a + 0.135, e - 0.19, b],
                  [a + 0.135, e + 0.25, b],
                  [a - 0.135, e + 0.25, b],
                  "paper",
                );
              }
              continue;
            }
            for (const x of [-w * 0.63, 0, w * 0.63]) {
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
            beam(
              timber,
              rail,
              e - 0.98,
              axis ? -rail : rail,
              0.065,
              0.51,
              0.065,
              false,
            );
          }
        }
        const r = w * (v.tower === "gallery" ? 1.6 : 1.45);
        const last = i === tiers - 1;
        const covering = snow ? "snow" : "tile";
        if (!near) {
          stack(0, 0, 8, [
            [e - 0.08, w, ink, 0.01],
            [e + 0.21, r, ink, 0.32],
            [e + 1.13, last ? 0.13 : w * 0.74, roof, 0.012, covering],
          ]);
          y = e + 0.89;
          continue;
        }
        // Corner shoes and pendants accent the lifted hips.
        for (const x of [-1, 1])
          for (const z of [-1, 1]) {
            const u = x * r,
              t = z * r;
            if (v.tower === "spire" || v.tower === "gate") {
              stack(u, t, 4, [
                [e + 0.4, 0.081, gold],
                [e + 0.97, 0, gold],
              ]);
              if (v.tower === "spire") continue;
            } else
              stack(u, t, 4, [
                [e + 0.42, 0.091, gold],
                [e + 0.68, 0.071, gold],
                [e + 0.82, 0, gold],
              ]);

            const drop = v.tower === "gallery" ? 0.78 : 0.54;
            if (v.tower === "gate" || v.tower === "sail") {
              stack(u * 0.96, t * 0.96, 4, [
                [e - drop, 0.04, v.cloth],
                [e - 0.19, 0.138, ink],
                [e + 0.12, 0.138, paper],
                [e + 0.21, 0.047, gold],
                [e + 0.45, 0.02, ink],
              ]);
              continue;
            }
            stack(u * 0.96, t * 0.96, 4, [
              [e - drop, 0.019, gold],
              [e - drop + 0.27, 0.089, v.cloth],
              [e + 0.39, 0.022, gold],
            ]);
          }
        if (i > 0 && v.tower !== "spire") {
          beam(gold, 0, y + 0.15, 0, w * 1.02, 0.04, w * 1.02);
        }
        stack(0, 0, 8, [
          [e - 0.08, w, ink, 0.01],
          [e + 0.11, r, ink, 0.32],
          [e + 0.19, r, gold, 0.32],
          [e + 0.28, r, roof, 0.32],
          [e + 0.61, r * 0.59, roof, 0.085, covering],
          [e + 1.13, last ? 0.13 : w * 0.74, roof, 0.012, covering],
        ]);
        y = e + 0.89;
      }
      if (v.tower === "sail") flag(0, y + 1.6, 0, v.cloth, near);
      else if (v.tower === "moon") {
        // A crescent of hammered brass rests on the ridge pin.
        finial(0, y + 0.18, 0, 0.81);
        const point = (i: number, inner: boolean): Point => {
          const a = Math.PI * (0.18 + i * 0.164);
          return [
            Math.sin(a) * (inner ? 0.54 : 0.64),
            y + 1.28 + Math.cos(a) * (inner ? 0.45 : 0.64) + (inner ? 0.16 : 0),
            0,
          ];
        };
        for (let i = 0; i < 10; i++)
          face(
            gold,
            point(i, false),
            point(i + 1, false),
            point(i + 1, true),
            point(i, true),
            "metal",
          );
      } else if (near) finial(0, y + 0.18, 0, v.tower === "spire" ? 2.4 : 1.3);
      else
        stack(0, 0, 4, [
          [y + 0.18, 0.15, gold],
          [y + (v.tower === "spire" ? 2.58 : 1.48), 0, gold],
        ]);
    },
  );
  const roof = batch.prepare();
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

/** Keep the suspended lights with the nearby shop fittings. */
export const villagePortalLights = (
  face: Face,
  x: number,
  y: number,
  z: number,
  half: number,
) => {
  const { beam, stack } = masonry(face);
  for (const side of [-1, 1]) {
    const u = x + side * (half + 0.55);
    const outer = side * (half + 0.9);
    face(
      gold,
      [x + outer, y + 3.625, z + 0.224],
      [x, y + 3.596, z + 0.224],
      [x, y + 3.635, z + 0.224],
      [x + outer, y + 3.664, z + 0.224],
    );
    beam(gold, u, y + 3.33, z, 0.032, 0.24, 0.155);
    beam(ink, u, y + 3.07, z, 0.017, 0.26, 0.017);
    stack(u, z, 6, [
      [y + 2.55, 0.083, ink],
      [y + 2.65, 0.161, ink],
      [y + 2.99, 0.161, paper, 0, "lantern"],
      [y + 3.08, 0.073, ink],
    ]);
    beam(lacquer, u, y + 2.32, z, 0.024, 0.24, 0.024);
  }
};

/** Horizon's outposts share a draw, but keep their detailed landing surfaces
 * in island space while the renderer compacts individual silhouettes. */
export const horizonIslets = (
  container: Group,
  v: Village,
  light: { value: number },
) => {
  const sky = landmarkBatch(container, "islets", light);
  const normal = new Vector3();
  const towers: Box3[] = [];
  const islands: { x: number; y: number; z: number; r: number; tops: Triangle[] }[] =
    [];
  for (const [x, y, z, r] of [
    [15, 21, -61, 4.6],
    [59, 24, -65, 5.8],
    [34, 27, -84, 3.6],
    [67, 21, -48, 2.6],
  ] as const) {
    const tops: Triangle[] = [];
    islands.push({ x, y, z, r, tops });
    const triangle = (p: Point, q: Point, t: Point) => {
      const top = new Triangle(new Vector3(...p), new Vector3(...q), new Vector3(...t));
      if (top.getNormal(normal).y > 0.01) tops.push(top);
    };
    sky.add(new Matrix4().makeTranslation(x, y, z), (face, near) => {
      // Only the turf, terrace and towers carry weight. Leave ivy, trees and
      // suspended rock faces out so they can't catch a player from below.
      const surface: Face = (colour, a, b, c, d, wrap) => {
        face(colour, a, b, c, d, wrap);
        if (!near || wrap === "hem" || wrap === undefined) return;
        triangle(a, b, c);
        if (d) triangle(c, d, a);
      };
      const { stack } = masonry(face);
      const stone: RGB = [102, 72, 57],
        shale: RGB = [59, 46, 46],
        grass: RGB = [56, 97, 26];
      // Fault lines run through several beds. Offset the root and vary the
      // outline of each stratum without leaving cracks between its faces.
      const random = alea(x, z);
      const facets = near ? 16 : 8;
      const rim = Array.from({ length: 16 }, () => 0.82 + 0.26 * random());
      let prev: Point[] = [];
      const bed = (h: number, width: number, colour: RGB, green = false) => {
        const ring: Point[] = Array.from({ length: facets }, (_, i) => {
          const a = (i * 2 * Math.PI) / facets;
          const radius =
            r * width * ((rim[(i * 16) / facets] ?? 1) + 0.09 * (random() - 0.5));
          return [
            radius * Math.cos(a) + r * h * 0.14,
            r * (h + width * (random() - 0.5) * (green ? 0.056 : 0.153)),
            radius * Math.sin(a) - r * h * 0.073,
          ];
        });
        prev.forEach((p, i) => {
          const j = (i + 1) % facets,
            b = prev[j],
            c = ring[i],
            d = ring[j];
          if (b && c && d && p[0] === b[0] && p[2] === b[2]) {
            face(colour, b, c, d, undefined, "cliff");
          } else if (b && c && d)
            (green ? surface : face)(
              colour,
              b,
              p,
              c,
              width === 0 ? undefined : d,
              green ? "moss" : "cliff",
            );
        });
        prev = ring;
      };
      bed(-1.48, 0, shale);
      if (near) {
        bed(-1.16, 0.23, shale);
        bed(-1.04, 0.31, stone);
        bed(-0.95, 0.36, shale);
        bed(-0.81, 0.59, stone);
        bed(-0.72, 0.62, [146, 88, 49]);
        bed(-0.64, 0.58, shale);
      } else bed(-0.81, 0.59, stone);
      bed(-0.49, 0.79, stone);
      if (near) {
        bed(-0.4, 0.84, shale);
        bed(-0.36, 0.94, stone);
      }
      bed(-0.112, 1, stone);
      if (near) bed(-0.06, 1.04, [24, 54, 18], true);
      bed(0, 0.94, grass, true);
      bed(0, 0, grass, true);
      if (!near) {
        // Preserve the hanging rock silhouette with open, three-sided spurs.
        for (let i = 0; i < 6; i++) {
          const a = i * 2.4;
          stack(r * 0.75 * Math.cos(a), r * 0.75 * Math.sin(a), 3, [
            [-0.13, r * 0.24, stone],
            [-r * (0.46 + 0.43 * random()), 0, shale, 0, "cliff"],
          ]);
        }
      } else {
        for (let i = 0; i < 11; i++) {
          const a = i * 2.4,
            u = r * 0.84 * Math.cos(a),
            w = r * 0.84 * Math.sin(a);
          const size = r * (0.127 + 0.126 * random()),
            drop = r * (0.35 + 0.59 * random());
          stack(u, w, 4, [
            [-drop, 0.013, stone],
            [-drop * 0.66, size * 0.82, shale, 0, "cliff"],
            [-0.22, size, stone, 0, "cliff"],
            [0.032, size * 1.12, grass, 0, "moss"],
            [size * 0.24, 0, [85, 119, 23], 0, "moss"],
          ]);
          if (i % 3 === 0) {
            const d = drop * 0.78;
            stack(u * 0.74, w * 0.74, 4, [
              [-d * 1.72, 0.009, stone],
              [-d * 1.25, size * 0.53, shale, 0, "cliff"],
              [-0.36, size * 0.74, stone, 0, "cliff"],
            ]);
          }
          // Ragged curtains of ivy follow the exposed stone.
          for (let j = 0; j < 3; j++) {
            const angle = a + j * 0.38 - 0.43;
            const vine = (t: number, d: number): Point => [
              u + Math.cos(angle) * size * (1.02 - t * 0.17) + d * Math.sin(angle),
              0.018 - t * drop,
              w + Math.sin(angle) * size * (1.02 - t * 0.17) - d * Math.cos(angle),
            ];
            const end = 0.25 + random() * 0.64;
            const shade: RGB = [24, 49 + Math.round(random() * 49), 13];
            const bend = end * 0.48;
            face(
              shade,
              vine(0, -0.135),
              vine(0, 0.15),
              vine(bend, 0.081),
              vine(bend, -0.03),
              "moss",
            );
            face(
              shade,
              vine(bend, -0.03),
              vine(bend, 0.081),
              vine(end, -0.048),
              undefined,
              "moss",
            );
            face(
              shade,
              vine(bend, 0.12),
              vine(bend - 0.08, -0.09),
              vine(bend + 0.12, 0.057),
              undefined,
              "moss",
            );
          }
        }
        // A stepped stone terrace follows the rim of the outpost.
        masonry(surface).stack(0, 0, 12, [
          [-0.26, r * 0.63, shale],
          [0.14, r * 0.66, stone, 0, "cliff"],
          [0.23, r * 0.65, ivory],
          [0.23, 0, stone, 0, "cliff"],
        ]);
        for (let i = 0; i < 12; i += 2) {
          const a = (Math.PI * i) / 6,
            u = r * 0.61 * Math.cos(a),
            w = r * 0.61 * Math.sin(a);
          stack(u, w, 4, [
            [0.19, 0.114, ivory],
            [0.65, 0.105, ivory],
            [0.72, 0.135, gold],
            [0.8, 0, v.roof],
          ]);
        }
        stack(0, 0, 12, [
          [0.51, r * 0.61, ink],
          [0.61, r * 0.61, v.roof],
        ]);
      }
      for (const a of [-0.5, 0.29, 3.54, 4.12, 2.77]) {
        const u = 0.765 * r * Math.cos(a),
          w = 0.765 * r * Math.sin(a),
          s = r * (0.135 + 0.049 * Math.sin(a * 4));
        if (!near) {
          stack(u, w, 4, [
            [-0.13, s, ink],
            [s * 3.47, 0, [27, 65, 21], 0, "moss"],
          ]);
          continue;
        }
        stack(u, w, 3, [
          [-0.27, 0.078, ink],
          [s * 1.1, 0.056, ink],
        ]);
        for (let i = 0; i < 3; i++) {
          const base = s * (0.48 + i * 0.81),
            radius = s * (1.12 - 0.25 * i);
          const leaf = (j: number): Point => {
            const angle = (j * Math.PI) / 4 + a + i;
            const size = radius * (j % 2 ? 0.58 : 1);
            return [
              u + size * Math.cos(angle),
              base + (j % 2 ? 0.35 : 0) * s,
              w + size * Math.sin(angle),
            ];
          };
          for (let k = 0; k < 8; k++) {
            const tip: Point = [u, base + s * 1.51, w];
            face(
              [12 + i * 9, 49 + i * 17, 32],
              leaf(k),
              leaf(k + 1),
              tip,
              undefined,
              "moss",
            );
          }
        }
      }
      const tower = (u: number, w: number, radius: number, height: number) => {
        citadel(surface, v, u, -0.17, w, radius, height, near);
        // Keep the chase camera clear of the walls without boxing in the deck.
        if (near)
          towers.push(
            new Box3(
              new Vector3(x + u - radius, y, z + w - radius),
              new Vector3(x + u + radius, y + height, z + w + radius),
            ),
          );
      };
      tower(0, 0, r * 0.32, Math.max(2.6, r * 0.91));
      if (r > 4) tower(-r * 0.41, r * 0.21, 0.69, 2.65);
    });
  }
  sky.prepare();
  const ray = new Ray(new Vector3(), new Vector3(0, -1, 0));
  const local = new Vector3(),
    hit = new Vector3();
  return {
    ...sky,
    towers,
    // Streets and roofs beneath the islands stay open. Once at rim height,
    // the same tower faces support landings and stop a stride into the wall.
    heightAt(point: Footing, ceiling: number) {
      container.worldToLocal(local.set(point.x, 0, point.z));
      for (const { x, y, z, r, tops } of islands) {
        const dx = local.x - x,
          dz = local.z - z;
        if (ceiling + local.y < y - 0.25 || dx * dx + dz * dz > (r * 1.2) ** 2)
          continue;
        ray.origin.set(dx, 2 * r + 2, dz);
        let height: number | undefined;
        for (const { a, b, c } of tops) {
          if (ray.intersectTriangle(a, b, c, true, hit))
            height = Math.max(height ?? -Infinity, hit.y);
        }
        if (height !== undefined)
          return container.localToWorld(local.set(local.x, y + height, local.z)).y;
      }
    },
  };
};
