import alea from "alea";
import { type Box3, type Group, MathUtils, Matrix4, Vector3 } from "three";
import { configureWorldFoliage } from "@/libs/rendering/world3d/foliage";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { acquirePlant } from "@/libs/rendering/world3d/plantGeometry";
import {
  createStreetBatch,
  type Point,
  type RGB,
} from "@/libs/rendering/world3d/streetBatch";
import { lantern } from "@/libs/rendering/world3d/streetFittings";

/** Leave a broad path up the stairs even on plots with an offset front door. */
export const homeScreenWidth = (bounds: Box3, side: number) => {
  const { min, max } = bounds;
  const spansPath = min.x < 0 && max.x > 0;
  const clearance = side > 0 ? max.x : -min.x;
  return Math.min(
    1.22,
    (max.x - min.x) * 0.2,
    spansPath ? Math.max(0.18, clearance - 0.36) : Infinity,
  );
};

/** Build a tiled hip roof and an open timber porch around each measured room.
 * Keep all roofs in a single draw and cut away just the occupied bay. */
export const createHomeArchitecture = (
  world: Group,
  rooms: ReadonlyMap<string, Box3>,
  snow: boolean,
  target: Vector3,
) => {
  const light = { value: 0 },
    batch = createStreetBatch(world, "home-pavilions", light);
  const litWindows: Vector3[] = [];
  const eye = new Vector3();
  const timber: RGB = [28, 12, 6],
    gilt: RGB = [181, 95, 24],
    slate: RGB = [6, 14, 30];
  // The courtyard wall closes the sightline below the distant trees.
  batch.add(
    new Matrix4(),
    () => true,
    (wall) => {
      const ground = wall(0, 1, 0);
      ground(
        snow ? [142, 164, 188] : [34, 54, 22],
        [-31, -0.13, -31],
        [-31, -0.13, 31],
        [31, -0.13, 31],
        [31, -0.13, -31],
      );
    },
  );
  // Leave the near side open whenever the camera swings beyond the boundary.
  for (const side of [-1, 1]) {
    for (const [dx, dz, edge] of [
      [side, 0, 10],
      [0, side, 9],
    ] as const) {
      batch.add(
        new Matrix4(),
        () => eye.x * dx + eye.z * dz < edge - 0.22,
        (wall) => {
          const face = wall(dx, dz, edge);
          for (let bay = -10; bay < 10; bay += 2) {
            const strip = (
              tone: RGB,
              bottom: number,
              top: number,
              offset: number,
              stone = false,
            ) =>
              face(
                tone,
                [bay, bottom, offset],
                [bay + 2, bottom, offset],
                [bay + 2, top, offset],
                [bay, top, offset],
                stone ? "stone" : undefined,
              );
            strip([54, 53, 53], -0.16, 0.43, 0, true);
            strip([146, 116, 88], 0.43, 1.27, 0);
            strip(timber, 1.27, 1.38, -0.045);
            strip(slate, 1.38, 1.47, -0.15);
            face(
              timber,
              [bay - 0.07, 0, -0.08],
              [bay + 0.07, 0, -0.08],
              [bay + 0.07, 1.38, -0.08],
              [bay - 0.07, 1.38, -0.08],
            );
            face(
              snow ? [172, 185, 223] : [15, 25, 40],
              [bay, 1.47, -0.15],
              [bay + 2, 1.47, -0.15],
              [bay + 2, 1.61, 0.09],
              [bay, 1.61, 0.09],
            );
          }
        },
      );
    }
  }
  for (const [id, bounds] of rooms) {
    const { min, max } = bounds,
      c = bounds.getCenter(new Vector3());
    const w = (max.x - min.x) * 0.5,
      d = (max.z - min.z) * 0.5,
      h = max.y + 0.23;
    const transform = new Matrix4().makeTranslation(c.x, 0, c.z);
    batch.add(
      transform,
      () => true,
      (wall) => {
        const back = wall(0, 1, -d + 0.24);
        const post = (x: number) =>
          back(
            timber,
            [x - 0.043, 0.11, 0],
            [x + 0.043, 0.11, 0],
            [x + 0.043, h - 0.13, 0],
            [x - 0.043, h - 0.13, 0],
          );
        for (const side of [-1, 1]) {
          post(side * (w - 0.2));
          const flank = wall(side, 0, w - 0.225);
          for (const y of [0.23, h - 0.39]) {
            flank(timber, [-d, y, 0], [d, y, 0], [d, y + 0.074, 0], [-d, y + 0.074, 0]);
          }
          const n = Math.ceil(d * 1.6);
          for (let i = 1; i < n; i++) {
            const p = d * ((2 * i) / n - 1);
            flank(
              timber,
              [p - 0.036, 0.1, 0],
              [p + 0.036, 0.1, 0],
              [p + 0.036, h - 0.12, 0],
              [p - 0.036, h - 0.12, 0],
            );
          }
        }
        post(0);
        for (const y of [0.2, h - 0.37])
          back(timber, [-w, y, 0], [w, y, 0], [w, y + 0.066, 0], [-w, y + 0.066, 0]);
        const face = wall(0, 1, d);
        const band = (
          tone: RGB,
          left: number,
          right: number,
          bottom: number,
          top: number,
          z: number,
          finish?: "paper",
        ) =>
          face(
            tone,
            [left, bottom, z],
            [right, bottom, z],
            [right, top, z],
            [left, top, z],
            finish,
          );
        band(timber, -w, w, h - 0.15, h, 0.03);
        band(gilt, -w, w, h - 0.12, h - 0.1, 0.034);
        for (const side of [-1, 1]) {
          // A recessed shoji screen with a wooden kick plate on each side of the entry.
          const x = side * (w - 0.1);
          const jamb = side * (w - homeScreenWidth(bounds, side));
          const left = Math.min(x, jamb),
            right = Math.max(x, jamb);
          band(timber, left, right, 0.095, h - 0.14, -0.04);
          band([63, 29, 12], left + 0.045, right - 0.045, 0.16, 0.44, -0.035);
          band(
            [168, 139, 94],
            left + 0.04,
            right - 0.04,
            0.51,
            h - 0.19,
            -0.032,
            "paper",
          );
          const divisions = Math.ceil((right - left) / 0.24);
          for (let i = 1; i < divisions; i++) {
            const bar = left + ((right - left) * i) / divisions;
            band(timber, bar - 0.013, bar + 0.013, 0.48, h - 0.17, -0.024);
          }
          for (let y = 0.74; y < h - 0.2; y += 0.23)
            band(timber, left, right, y - 0.011, y + 0.011, -0.02);
          band(timber, jamb - 0.042, jamb + 0.042, 0.085, h - 0.14, 0.01);
          band(gilt, jamb - 0.026, jamb + 0.026, 0.85, 0.96, 0.014);
          face(
            timber,
            [jamb, 0.09, 0.01],
            [jamb, 0.09, -0.09],
            [jamb, h, -0.09],
            [jamb, h, 0.01],
          );
          band(timber, x - 0.09, x + 0.09, 0.03, h, 0.05);
          for (const a of [-0.09, 0.09])
            face(
              [49, 21, 9],
              [x + a, 0.03, 0.05],
              [x + a, 0.03, -0.15],
              [x + a, h, -0.15],
              [x + a, h, 0.05],
            );
          band(slate, x - 0.12, x + 0.12, 0.02, 0.28, 0.06);
          band(gilt, x - 0.12, x + 0.12, 0.255, 0.28, 0.067);
          band(timber, x - 0.21, x + 0.21, h - 0.24, h - 0.14, 0.063);
          if (w > 1.3) {
            lantern(face, x, h - 0.18, 0.155);
            litWindows.push(new Vector3(c.x + x, h - 0.44, max.z + 0.14));
          }
        }
        if (id === "main" && w > 1.6) {
          const dye: RGB = snow ? [8, 27, 84] : [99, 7, 17];
          const cloth = wall(0, 1, d + 0.06, dye);
          for (const side of [-1, 1]) {
            if (homeScreenWidth(bounds, side) < 0.8) continue;
            const x = side * (w - 0.59);
            cloth(
              dye,
              [x - 0.23, h - 0.91, 0.02],
              [x + 0.23, h - 0.91, 0.02],
              [x + 0.23, h - 0.13, 0],
              [x - 0.23, h - 0.13, 0],
            );
            const y = h - 0.53;
            face(
              gilt,
              [x - 0.16, y, 0.09],
              [x, y - 0.21, 0.09],
              [x + 0.16, y, 0.09],
              [x, y + 0.21, 0.09],
            );
          }
        }
      },
    );
    batch.add(
      transform,
      (visible) => {
        const margin = visible ? 0.03 : 0.24;
        if (eye.y < h - 0.14) return true;
        const t =
          eye.y <= target.y
            ? 0
            : MathUtils.clamp((h - target.y) / (eye.y - target.y), 0, 1);
        return (
          Math.abs(target.x + (eye.x - target.x) * t - c.x) > w + 0.3 + margin ||
          Math.abs(target.z + (eye.z - target.z) * t - c.z) > d + 0.3 + margin
        );
      },
      (wall) => {
        const face = wall(0, 1, 0);
        const half = w + Math.min(0.3, w * 0.17),
          depth = d + Math.min(0.32, d * 0.2);
        // The underside belongs to the same cutaway as the tiles.
        const ceiling = h - 0.12;
        face(
          [47, 24, 14],
          [-w, ceiling, -d],
          [-w, ceiling, d],
          [w, ceiling, d],
          [w, ceiling, -d],
        );
        for (let i = 0; i < Math.ceil(d * 2); i++) {
          const z = -d + ((2 * i + 1) * d) / Math.ceil(d * 2);
          face(
            timber,
            [-w, ceiling - 0.064, z],
            [w, ceiling - 0.064, z],
            [w, ceiling, z],
            [-w, ceiling, z],
          );
          face(
            [34, 16, 8],
            [-w, ceiling - 0.064, z],
            [-w, ceiling - 0.064, z + 0.08],
            [w, ceiling - 0.064, z + 0.08],
            [w, ceiling - 0.064, z],
          );
        }
        const rise =
          Math.min(1.63, 0.65 * Math.min(half, depth)) + (id === "main" ? 0.32 : 0);
        const ridge = Math.max(0.12, half - depth * 0.79);
        for (const side of [-1, 1]) {
          const z = side * depth;
          // The shallow lower course flares away from the steeper crown.
          const eave = (u: number, t: number): Point => [
            u * (half + (ridge - half) * t),
            h + rise * (0.42 * t + 0.58 * t * t) + 0.115 * u ** 4 * (1 - t),
            z * (1 - t),
          ];
          const ribs = Math.ceil(half * 8);
          for (let i = 0; i < ribs; i++) {
            const a = (i * 2) / ribs - 1,
              b = ((i + 1) * 2) / ribs - 1;
            // Vary the exposed tile along the eaves. Adjacent courses share each edge.
            const frost = (u: number) =>
              snow ? 0.078 + 0.043 * Math.sin(u * 11) + 0.026 * Math.cos(u * 34) : 0;
            const start = frost(a),
              next = frost(b);
            const clay: RGB = i % 3 === 0 ? [12, 28, 51] : [9, 22, 43];
            if (snow) face(clay, eave(a, 0), eave(b, 0), eave(b, next), eave(a, start));
            const tile: RGB = snow
              ? i % 3 === 0
                ? [152, 178, 211]
                : [167, 188, 220]
              : clay;
            face(tile, eave(a, start), eave(b, next), eave(b, 0.31), eave(a, 0.31));
            face(tile, eave(a, 0.31), eave(b, 0.31), eave(b, 1), eave(a, 1));
            for (const [t, end] of [
              [0, 0.31],
              [0.31, 1],
            ] as const) {
              const lip = eave(a, t),
                tip = eave(a, end);
              lip[1] += snow ? 0.012 : 0.024;
              tip[1] += snow ? 0.012 : 0.024;
              face(
                snow ? [194, 218, 250] : [19, 40, 64],
                eave(a, t),
                lip,
                tip,
                eave(a, end),
              );
            }
            const edge = (u: number, drop: number): Point => {
              const p = eave(u, 0);
              p[1] -= drop;
              return p;
            };
            // Return the fascia to the lintel so the eaves also read from below.
            face(
              [37, 17, 9],
              edge(a, 0.115),
              edge(b, 0.115),
              [b * w, ceiling, side * d],
              [a * w, ceiling, side * d],
            );
            face(slate, edge(a, 0), edge(b, 0), edge(b, 0.09), edge(a, 0.09));
            face(gilt, edge(a, 0.09), edge(b, 0.09), edge(b, 0.115), edge(a, 0.115));
          }
          if (side === 1)
            face(
              slate,
              [-ridge, h + rise, 0],
              [ridge, h + rise, 0],
              [ridge + 0.13, h + rise + 0.12, 0],
              [-ridge - 0.13, h + rise + 0.12, 0],
            );
          for (const s of [-1, 1]) {
            const corner = eave(s, 0),
              peak = eave(s, 1);
            const seam = eave(s, 0.31);
            face(snow ? [154, 177, 204] : slate, corner, seam, [s * half, h, 0]);
            face(snow ? [154, 177, 204] : slate, seam, peak, [s * half, h, 0]);
            face(
              gilt,
              corner,
              [corner[0] + s * 0.08, corner[1] + 0.12, z],
              [corner[0] - s * 0.09, corner[1], z],
            );
          }
        }
      },
    );
  }
  batch.prepare();
  return {
    litWindows,
    dispose: batch.dispose,
    update: (position: Vector3, warmth: number) => {
      light.value = warmth;
      eye.copy(position);
      batch.update();
    },
  };
};

/** A shared, low-detail tree line surrounds the walkable plot from every bearing. */
export const homeTreeLine = (world: Group, climate: string) => {
  const snow = climate === "winter";
  const id = snow
    ? "tree.snow.pine-1"
    : climate === "arid"
      ? "tree.desert.palm-1"
      : "woodland.cedar-1";
  const plant = acquirePlant(id, 6, snow);
  if (!plant) return;
  const scene = plant.mesh;
  const coarse = plant.distant?.();
  if (coarse) {
    scene.geometry.dispose();
    scene.geometry = coarse;
  }
  const rng = alea("courtyard");
  const trees = Array.from({ length: 44 }, (_, i) => {
    const a = i * 2.4,
      r = 12 + rng() * 10,
      s = 0.64 + rng() * 0.92;
    return new Matrix4()
      .makeRotationY(a)
      .scale(new Vector3(s, s, s))
      .setPosition(r * Math.cos(a), -0.2, r * Math.sin(a));
  });
  const batch = instanceWorldModel(scene, trees, Infinity, 0.015);
  configureWorldFoliage(batch.container, id, snow);
  world.add(batch.container);
  return () => {
    batch.dispose();
    plant.release();
  };
};
