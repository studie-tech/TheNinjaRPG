import type { Box3, Group, Matrix4, Mesh } from "three";
import {
  createStreetBatch,
  type Face,
  type Point,
  type RGB,
} from "@/libs/rendering/world3d/streetBatch";
import type { WindowLight } from "@/libs/rendering/world3d/structureWindows";
import {
  villagePortal,
  villagePortalLights,
} from "@/libs/rendering/world3d/villageArchitecture";

/** The street fixtures hang from measured window planes. A single sector
 * index follows the host buildings' visibility, without covering the road. */
export const createStreetFittings = (
  container: Group,
  light: { value: number },
  winter: boolean,
  shade: RGB = winter ? indigo : teal,
  portals = false,
) => {
  const batch = createStreetBatch(container, "village-street-fittings", light);
  return {
    ...batch,
    add: (site: Frontage, route: string, transform: Matrix4, panes: WindowLight[]) => {
      // Keep structural masonry with the building even when street decor fades.
      const steps = site.stairs;
      const gate =
        portals &&
        [
          "/academy",
          "/townhall",
          "/adminbuilding",
          "/auctionhouse",
          "/historybuilding",
          "/pets",
        ].includes(route);
      if (steps)
        batch.add(
          transform,
          () => !site.view.offscreen && site.view.pixels >= 24,
          (wall) => {
            const front = wall(0, 1, 0);
            if (route === "/colosseum") risers(front, steps, 0.14, 0.28, 0.06);
            else risers(front, steps);
            if (gate)
              villagePortal(front, steps.x, steps.y, steps.z - 0.16, steps.half);
            footings(front, wall(1, 0, 0), route, steps, site.visibleBounds);
          },
        );
      batch.add(
        transform,
        () => {
          const { view } = site;
          view.fittings = !view.offscreen && view.pixels >= (view.fittings ? 90 : 108);
          return view.fittings;
        },
        (wall) => {
          if (steps && gate)
            villagePortalLights(
              wall(0, 1, 0),
              steps.x,
              steps.y,
              steps.z - 0.16,
              steps.half,
            );
          const stall = [
            "/itemshop",
            "/ramenshop",
            "/blackmarket",
            "/auctionhouse",
          ].includes(route);
          const school = [
            "/academy",
            "/missionhall",
            "/traininggrounds",
            "/battlearena",
          ].includes(route);
          const clinic = route === "/hospital";
          const dye = clinic ? teal : stall ? vermilion : school ? indigo : plum;
          const bounds = site.visibleBounds;
          if (bounds && route === "/bank") {
            // Both wings have unbroken stone beneath the high clerestory.
            const depth = Math.max(Math.abs(bounds.min.x), bounds.max.x) - 0.13;
            for (const side of [-1, 1]) {
              const face = wall(side, 0, depth, indigo);
              standard(face, 0, 2.9, 0.47, indigo, "treasury");
              lantern(face, side * 1.14, 1.95, 0.15);
            }
            return;
          }
          if (bounds && route === "/colosseum") {
            // Keep the open entry arch clear. The other bays follow the curved terrace.
            for (let i = 1; i < 10; i++) {
              const angle = (i * Math.PI) / 5;
              const cloth = i % 2 ? vermilion : indigo;
              const face = wall(
                Math.sin(angle),
                Math.cos(angle),
                bounds.max.x + 0.05,
                cloth,
              );
              standard(face, 0, 3.1, 0.52, cloth, "crest");
            }
            return;
          }
          // Work on the outside wall of each wing. Leave the entrance elevation
          // and its authored service signs untouched.
          for (const direction of [-1, 1, 0]) {
            const windows = panes.filter(({ outward }) =>
              direction ? outward.x * direction > 0.99 : outward.z < -0.99,
            );
            if (windows.length < 2) continue;
            const depth = ({ point: p }: WindowLight) =>
              direction ? direction * p.x : -p.z;
            const along = ({ point: p }: WindowLight) =>
              direction ? -direction * p.z : -p.x;
            const plane = Math.max(...windows.map(depth));
            const row = windows
              .filter((w) => plane - depth(w) < 0.02)
              .sort((a, b) => along(a) - along(b));
            const first = row[0],
              last = row.at(-1);
            if (!first || !last || first === last) continue;
            const width = along(last) - along(first);
            if (width < 1.6 || width > 6.4) continue;
            // The sampled pane centres are 18 cm in front of the glazing.
            const face = wall(direction, direction ? 0 : -1, plane, dye);
            const neighbour = row[1];
            if (!neighbour) continue;
            const left = along(first) + first.width / 2,
              right = along(neighbour) - neighbour.width / 2;
            const centre = (left + right) / 2;
            const head = Math.min(
              first.point.y + first.height / 2,
              neighbour.point.y + neighbour.height / 2,
            );
            const hook = head + 0.12;
            if (right - left > 0.52 && (direction <= 0 || school)) {
              const half = Math.min(0.52, (right - left - 0.18) / 2);
              if (half > 0.16)
                standard(
                  face,
                  centre,
                  hook,
                  half,
                  dye,
                  clinic ? "clinic" : stall ? "market" : "crest",
                );
            } else if (right - left > 0.39) {
              lantern(face, centre, hook, Math.min(0.17, (right - left - 0.12) / 2));
            }
            if (!direction && (stall || clinic || school)) {
              const edge = along(first);
              const knot = (n: number): Point => [
                edge + width * n,
                head + 0.32 - 0.52 * n * (1 - n),
                0.05,
              ];
              for (const end of [0, 1]) {
                const [u, h] = knot(end);
                face(
                  rope,
                  [u, h - 0.026, -0.23],
                  [u, h - 0.026, 0.07],
                  [u, h + 0.026, 0.07],
                  [u, h + 0.026, -0.23],
                );
                face(
                  gold,
                  [u - 0.023, h - 0.026, 0.07],
                  [u + 0.023, h - 0.026, 0.07],
                  [u + 0.023, h + 0.026, 0.07],
                  [u - 0.023, h + 0.026, 0.07],
                );
              }
              const sections = Math.max(5, Math.round(width / 0.49));
              for (let i = 0; i < sections; i++) {
                const a = knot(i / sections),
                  b = knot((i + 1) / sections);
                face(
                  rope,
                  a,
                  b,
                  [b[0], b[1] - 0.019, b[2]],
                  [a[0], a[1] - 0.019, a[2]],
                );
                const x = (a[0] + b[0]) / 2;
                face(
                  [dye, ivory, vermilion, gold][i % 4] ?? dye,
                  [a[0] + 0.062, a[1], 0.05],
                  [x + 0.03, (a[1] + b[1]) / 2 - 0.19, 0.12],
                  [b[0] - 0.062, b[1], 0.05],
                );
              }
            }
            // The ink and service signs remain on the entrance. A short
            // split curtain shelters the side counter, clear of the lantern.
            const pane = direction > 0 ? first : last;
            if (direction && (stall || clinic || route === "/home" || school)) {
              const cloth = stall ? vermilion : shade;
              if (pane.width >= 0.66 && pane.width <= 2.2)
                awning(
                  wall(direction, 0, plane, cloth),
                  along(pane),
                  pane.point.y + pane.height * 0.5,
                  pane.width * 0.5 + 0.08,
                  cloth,
                  stall,
                );
            }
            if (direction && (direction < 0 || stall || clinic || route === "/home")) {
              sill(
                face,
                along(pane),
                pane.point.y - pane.height / 2 - 0.07,
                stall,
                winter,
              );
            }
          }
        },
      );
    },
  };
};
type Frontage = {
  view: { pixels: number; offscreen?: boolean; fittings: boolean };
  visibleBounds?: Box3;
  stairs?: Stairs;
};
type Stairs = { x: number; y: number; z: number; half: number; facadeZ?: number };

/** Find the first stone tread in building space, including off-axis steps.
 * The amphitheatre has a lower and shallower set of treads. */
export const readStoneStairs = (
  surfaces: Mesh[],
  entry: { x: number; y: number; z: number },
  route?: string,
): Stairs | undefined => {
  const top = route === "/colosseum" ? 0.225 : 0.27;
  const depth = route === "/colosseum" ? 0.34 : 0.42;
  for (const mesh of surfaces) {
    if (
      Array.isArray(mesh.material) ||
      mesh.material.name !== "masonry-timber-and-roof"
    )
      continue;
    const pos = mesh.geometry.getAttribute("position"),
      normal = mesh.geometry.getAttribute("normal");
    const m = mesh.matrixWorld.elements;
    if (!pos || !normal || m[1] || m[2] || m[4] || m[6] || m[8] || m[9]) continue;
    let left = Infinity,
      right = -Infinity,
      front = -Infinity,
      back = Infinity,
      facadeZ = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i) * m[5] + m[13];
      // Include the awnings and eaves above the stairs in the camera envelope.
      if (y > entry.y + 0.8) facadeZ = Math.max(facadeZ, pos.getZ(i) * m[10] + m[14]);
      if (Math.abs(y - entry.y - top) > 0.003 || normal.getY(i) < 0.99) continue;
      const z = pos.getZ(i) * m[10] + m[14];
      if (z < entry.z - 1.6 || z > entry.z + 0.01) continue;
      const x = pos.getX(i) * m[0] + m[12];
      if (Math.abs(x - entry.x) > 1.4) continue;
      left = Math.min(left, x);
      right = Math.max(right, x);
      front = Math.max(front, z);
      back = Math.min(back, z);
    }
    if (
      Math.abs(front - back - depth) < 0.01 &&
      Math.abs((left + right) * 0.5 - entry.x) < 0.01 &&
      right - left > 1.8
    )
      return {
        x: entry.x,
        y: entry.y,
        z: front,
        half: (right - left) * 0.5,
        facadeZ: Number.isFinite(facadeZ) ? facadeZ : undefined,
      };
  }
};

/** Local contact planes measured on the shared building kits. The first
 * tread distinguishes regional layouts that serve the same route. On the
 * right wall the horizontal coordinate runs from the front towards the rear. */
const footings = (
  front: Face,
  right: Face,
  route: string,
  steps: Stairs,
  bounds?: Box3,
) => {
  const at = (z: number, x = 0) =>
    Math.abs(steps.z - z) < 0.01 && Math.abs(steps.x - x) < 0.01;
  const pair = (x: number, back: number, z: number, half: number, top: number) => {
    for (const sign of [-1, 1]) plinth(front, sign * x, back, z, half, top);
  };
  switch (route) {
    case "/historybuilding":
      if (at(4.23, 1.85)) {
        // The three memorials step around the corner beside the offset door.
        plinth(front, 3.61, 2.76, 3.8, 0.83, 0.62);
        // Dress the coplanar joint of each round cap and shaft with a stone face.
        for (let i = 0; i < 3; i++) {
          const x = 3.1 + 0.48 * i,
            z = 3.71 - 0.23 * i,
            y = 1.876 + 0.206 * i;
          const slate: RGB = [47, 49, 48];
          front(
            slate,
            [x - 0.235, 0.78, z],
            [x + 0.235, 0.78, z],
            [x + 0.235, y, z],
            [x - 0.235, y, z],
          );
          // Continue the face along the six facets of the arch.
          for (let j = 0; j < 6; j++) {
            const rim = (angle: number): Point => [
              x + 0.235 * Math.cos(angle),
              y + 0.235 * Math.sin(angle),
              z,
            ];
            front(
              slate,
              [x, y, z],
              rim((j * Math.PI) / 6),
              rim(((j + 1) * Math.PI) / 6),
            );
          }
          const crest = (r: number, depth: number, color: RGB) =>
            front(
              color,
              [x, y - r, depth],
              [x + r * 0.7, y, depth],
              [x, y + r, depth],
              [x - r * 0.7, y, depth],
            );
          crest(0.165, z + 0.005, gold);
          crest(0.13, z + 0.01, [20, 23, 26]);
        }
        plinth(front, -2.7, 2.9, 3.7, 0.67, 0.72);
      }
      break;
    case "/souvenirs":
      if (at(4.18)) {
        pair(2.34, 2.85, 3.7, 0.83, 0.68);
        plinth(right, -0.4, 3.44, 4.73, 1.75, 0.71);
      }
      break;
    case "/auctionhouse":
      if (at(4.18)) {
        plinth(front, -2.67, 2.85, 3.64, 0.53, 0.64);
        plinth(right, -0.5, 3.55, 5.18, 1.62, 0.71);
      } else if (at(4.13)) pair(2.54, 2.8, 4.05, 0.98, 0.77);
      break;
    case "/blackmarket":
      if (at(3.83)) {
        plinth(front, -2.16, 2.5, 3.23, 0.47, 0.64);
        plinth(front, -2.17, 3.21, 3.9, 0.38, 0.14);
        plinth(front, 2.17, 2.5, 3.91, 0.91, 0.68);
      }
      break;
    case "/academy":
    case "/hospital":
      if (at(4.08)) pair(2.4, 2.7, 3.36, 0.94, 0.67);
      break;
    case "/home":
      if (at(3.46)) pair(2, 2.15, 3.08, 0.19, 0.57);
      break;
    case "/chakraStorm":
      if (at(3.68)) plinth(front, -2.2, 2.35, 3.2, 0.6, 0.73);
      break;
    case "/missionhall":
      if (at(4.02)) plinth(right, 1.1, 3.45, 4.55, 1.84, 0.14);
      break;
    case "/traininggrounds":
      if (at(3.62)) pair(1.77, 2.3, 2.8, 0.35, 0.57);
      else if (at(3.83) && bounds && bounds.max.x > 4) {
        plinth(front, -1.8, 2.5, 3.07, 0.35, 0.57);
        plinth(right, 0.4, 2.86, 4.29, 1.96, 0.59);
      } else if (at(3.83)) {
        // The narrow training yard has two dummies in place of a side wing.
        plinth(front, -1.15, 2.5, 3.05, 0.32, 0.57);
        plinth(front, 1.55, 2.5, 3.05, 0.35, 0.57);
      }
      break;
    case "/ramenshop":
      if (at(3.66)) pair(2.15, 2.35, 3.23, 0.64, 0.06);
      break;
    case "/warehouse":
      if (at(4.63)) {
        plinth(front, -3.03, 3.3, 3.96, 0.27, 0.63);
        pair(2.07, 3.3, 4.46, 0.73, 0.06);
      }
      break;
  }
};

/** Close the rear too, since corner displays can extend past the side wall. */
const plinth = (
  face: Face,
  x: number,
  back: number,
  front: number,
  half: number,
  top: number,
) => {
  const rear = back - 0.015;
  const course = (tone: RGB, w: number, z: number, y: number, high: number) => {
    const wrap = y < 0 && high > 0.1 ? "stone" : undefined;
    const a = x - w,
      b = x + w;
    face(tone, [a, y, z], [b, y, z], [b, high, z], [a, high, z], wrap);
    face(tone, [b, y, rear], [a, y, rear], [a, high, rear], [b, high, rear], wrap);
    for (const edge of [a, b])
      face(
        tone,
        [edge, y, rear],
        [edge, y, z],
        [edge, high, z],
        [edge, high, rear],
        wrap,
      );
  };
  const lip = Math.max(-0.02, top - 0.09);
  if (lip > 0) course([40, 42, 44], half - 0.04, front - 0.035, -0.02, lip);
  course([62, 61, 59], half, front, lip, top);
  face(
    [77, 76, 75],
    [x - half, top, front],
    [x + half, top, front],
    [x + half, top, rear],
    [x - half, top, rear],
  );
};

const risers = (
  face: Face,
  { x, y, z, half }: Stairs,
  rise = 0.16,
  run = half > 1.1 ? 0.36 : 0.34,
  taper = half > 1.1 ? 0.04 : 0.05,
) => {
  const stone: RGB = [44, 54, 56];
  for (let i = 0; i < 3; i++) {
    const w = half - 0.06 - i * taper,
      a = x - w,
      b = x + w;
    const front = z - 0.04 - i * run,
      back = z - 4 * run;
    const low = y + (i === 0 ? -0.015 : 0.06 + i * rise),
      high = y + 0.06 + (i + 1) * rise;
    face(stone, [a, low, front], [b, low, front], [b, high, front], [a, high, front]);
    for (const edge of [a, b])
      face(
        stone,
        [edge, low, back],
        [edge, low, front],
        [edge, high, front],
        [edge, high, back],
      );
  }
};
const indigo: RGB = [5, 18, 57],
  plum: RGB = [71, 9, 29],
  teal: RGB = [4, 54, 51],
  vermilion: RGB = [146, 14, 9];
const gold: RGB = [204, 117, 29],
  ivory: RGB = [231, 202, 132],
  rope: RGB = [52, 27, 11],
  timber: RGB = [28, 12, 6],
  paper: RGB = [255, 155, 28];

const awning = (
  face: Face,
  x: number,
  head: number,
  half: number,
  dye: RGB,
  striped: boolean,
) => {
  const lip = head + 0.065;
  const front = 0.235;
  // Two triangular timber stays touch the wall behind the glazing plane.
  for (const sign of [-1, 1]) {
    const end = x + sign * half;
    face(
      timber,
      [end, head - 0.09, -0.23],
      [end, head + 0.29, -0.23],
      [end, lip, front],
    );
  }
  for (let i = 0; i < 3; i++) {
    const a = x + half * ((2 * i) / 3 - 1),
      b = x + half * ((2 * (i + 1)) / 3 - 1);
    const colour = striped && i === 1 ? ivory : dye;
    const flap = lip - Math.min(0.18, half * 0.32) + (i === 1 ? 0.03 : 0);
    face(
      colour,
      [a, head + 0.29, -0.23],
      [b, head + 0.29, -0.23],
      [b, lip, front],
      [a, lip, front],
    );
    face(
      colour,
      [a, lip, front],
      [b, lip, front],
      [b - 0.014, flap, front + 0.026],
      [a + 0.014, flap, front + 0.026],
      "hem",
    );
  }
};

const standard = (
  face: Face,
  x: number,
  top: number,
  w: number,
  dye: RGB,
  emblem: "treasury" | "clinic" | "market" | "crest",
) => {
  const treasury = emblem === "treasury";
  const bottom = top - 1.11;
  const band = (colour: RGB, a: number, b: number, y: number, h: number, z: number) => {
    face(colour, [x + a, y - h, z], [x + b, y - h, z], [x + b, y, z], [x + a, y, z]);
  };
  for (const sign of [-1, 1]) {
    const u = x + sign * w * 0.68;
    face(
      rope,
      [u, top, treasury ? -0.35 : -0.23],
      [u, top, 0.02],
      [u, top + 0.045, 0.02],
      [u, top + 0.045, treasury ? -0.35 : -0.23],
    );
  }
  band(gold, -w - 0.07, w + 0.07, top + 0.04, 0.046, 0.014);
  band(dye, -w, w, top, top - bottom, 0);
  band(gold, -w, w, bottom + 0.055, 0.055, 0.005);
  band(ivory, -w, w, bottom + 0.11, 0.015, 0.005);
  const r = Math.min(w * 0.67, 0.25),
    y = top - 0.47;
  if (treasury) {
    const edge = (i: number, radius: number): Point => [
      x + Math.cos((i * Math.PI) / 4) * radius,
      y + Math.sin((i * Math.PI) / 4) * radius,
      0.009,
    ];
    for (let i = 0; i < 8; i++)
      face(gold, edge(i, r), edge(i + 1, r), edge(i + 1, r * 0.48), edge(i, r * 0.48));
    band(ivory, -r * 0.22, r * 0.22, y + r * 0.22, r * 0.44, 0.012);
  } else if (emblem === "clinic") {
    band(ivory, -r, r, y + r * 0.28, r * 0.56, 0.009);
    band(ivory, -r * 0.28, r * 0.28, y + r, 2 * r, 0.011);
  } else if (emblem === "market") {
    for (const d of [-1, 1]) band(ivory, -r, r, y + d * r * 0.64, r * 0.26, 0.01);
    band(ivory, -r * 0.26, r * 0.26, y + r * 0.25, r * 0.5, 0.01);
  } else {
    for (const d of [-1, 1]) {
      face(
        ivory,
        [x + d * r, y, 0.01],
        [x, y + r * 0.24, 0.01],
        [x, y, 0.01],
        [x, y - r * 0.24, 0.01],
      );
      face(
        gold,
        [x, y + d * r * 1.52, 0.016],
        [x + r * 0.23, y, 0.016],
        [x, y + d * r * 0.12, 0.016],
        [x - r * 0.23, y, 0.016],
      );
    }
  }
};

export const lantern = (face: Face, x: number, y: number, r: number, dye = paper) => {
  face(
    timber,
    [x - 0.115, y - 0.19, -0.078],
    [x + 0.115, y - 0.19, -0.078],
    [x + 0.115, y + 0.15, -0.078],
    [x - 0.115, y + 0.15, -0.078],
  );
  face(
    gold,
    [x - 0.024, y + 0.1, -0.076],
    [x, y + 0.13, -0.076],
    [x + 0.024, y + 0.1, -0.076],
    [x, y + 0.082, -0.076],
  );
  for (const d of [-1, 1]) {
    const u = x + d * 0.042;
    face(
      timber,
      [u, y, -0.28],
      [u, y, 0.24],
      [u, y + 0.07, 0.24],
      [u, y + 0.07, -0.28],
    );
    const v = y + 0.035 + d * 0.035;
    face(
      rope,
      [x - 0.042, v, -0.28],
      [x + 0.042, v, -0.28],
      [x + 0.042, v, 0.24],
      [x - 0.042, v, 0.24],
    );
  }
  face(
    gold,
    [x - 0.042, y, 0.24],
    [x + 0.042, y, 0.24],
    [x + 0.042, y + 0.07, 0.24],
    [x - 0.042, y + 0.07, 0.24],
  );
  const edge = (i: number, h: number, width = 1): Point => [
    x + Math.cos((i * Math.PI) / 3) * r * width,
    y + h,
    0.14 + Math.sin((i * Math.PI) / 3) * r * width,
  ];
  for (let i = 0; i < 6; i++) {
    face(
      dye,
      edge(i, -0.49),
      edge(i + 1, -0.49),
      edge(i + 1, -0.06),
      edge(i, -0.06),
      i,
    );
    for (const dir of [-1, 1]) {
      const lid = dir > 0 ? 0 : -0.55;
      const rim = lid - 0.06 * dir;
      face(
        timber,
        edge(i, lid, 0.68),
        edge(i + 1, lid, 0.68),
        edge(i + 1, rim),
        edge(i, rim),
      );
      if (i % 3 === 0)
        face(
          rope,
          edge(i, lid, 0.68),
          edge(i + 1, lid, 0.68),
          edge(i + 2, lid, 0.68),
          edge(i + 3, lid, 0.68),
        );
    }
  }
  face(
    vermilion,
    [x - 0.018, y - 0.54, 0.14],
    [x + 0.018, y - 0.54, 0.14],
    [x + 0.043, y - 0.69, 0.14],
    [x - 0.043, y - 0.69, 0.14],
  );
};

const sill = (face: Face, x: number, y: number, trade: boolean, winter: boolean) => {
  const front = 0.28;
  face(
    timber,
    [x - 0.53, y - 0.17, front],
    [x + 0.53, y - 0.17, front],
    [x + 0.53, y, front],
    [x - 0.53, y, front],
  );
  face(
    rope,
    [x - 0.53, y, -0.22],
    [x - 0.53, y, front],
    [x + 0.53, y, front],
    [x + 0.53, y, -0.22],
  );
  for (const d of [-1, 1]) {
    const u = x + d * 0.53;
    face(
      timber,
      [u, y - 0.17, -0.22],
      [u, y - 0.17, front],
      [u, y, front],
      [u, y, -0.22],
    );
  }
  face(
    rope,
    [x - 0.54, y + 0.026, front + 0.012],
    [x + 0.54, y + 0.026, front + 0.012],
    [x + 0.54, y - 0.011, front + 0.012],
    [x - 0.54, y - 0.011, front + 0.012],
  );
  for (const d of [-1, 1]) {
    const u = x + d * 0.41;
    face(
      gold,
      [u - 0.018, y - 0.17, front + 0.005],
      [u + 0.018, y - 0.17, front + 0.005],
      [u + 0.018, y, front + 0.005],
      [u - 0.018, y, front + 0.005],
    );
  }
  for (let i = 0; i < 5; i++) {
    const u = x + (i - 2) * 0.204,
      h = y + 0.1 + ((i * 11) % 4) * 0.026;
    if (trade) {
      const body = i % 2 ? gold : vermilion;
      face(
        body,
        [u - 0.079, y, 0.236],
        [u + 0.079, y, 0.236],
        [u + 0.064, h, 0.185],
        [u - 0.064, h, 0.185],
      );
      face(
        ivory,
        [u - 0.064, h, 0.185],
        [u + 0.064, h, 0.185],
        [u + 0.064, h, 0.054],
        [u - 0.064, h, 0.054],
      );
    } else {
      const phase = i * 2.4 + x;
      const shadow: RGB = winter ? [4, 33, 25] : [11, 42, 14];
      const bright: RGB = winter ? [10, 65, 36] : [36, 76, 11];
      for (const d of [-1, 1]) {
        if ((i === 0 && d < 0) || (i === 4 && d > 0)) continue;
        const rise = h + Math.sin(phase + d) * 0.043;
        const tip: Point = [
          u + d * (0.146 + 0.042 * Math.cos(phase)),
          rise,
          0.22 + 0.09 * Math.sin(phase),
        ];
        const base: Point = [u, y, 0.132];
        const fold: Point = [u + d * 0.058, rise - 0.017, 0.17];
        face(shadow, base, fold, tip);
        face(bright, base, tip, [u + d * 0.138, h - 0.061, 0.27]);
      }
      if (i % 2) continue;
      const centre = u + 0.037 * Math.sin(phase),
        top = h + 0.012,
        radius = 0.059 + Math.sin(phase) * 0.014;
      const petal = (j: number): Point => {
        const angle = (j * Math.PI) / 5 + phase;
        const length = j % 2 ? radius : radius * 0.53;
        const rise = Math.sin(angle) * length;
        return [
          centre + Math.cos(angle) * length,
          top + rise,
          0.219 - rise * 0.67 + (j % 2) * 0.017,
        ];
      };
      for (let j = 0; j < 10; j++) {
        const light = (j + i) % 3 === 0;
        const colour: RGB =
          winter || i === 2
            ? light
              ? [231, 35, 18]
              : vermilion
            : light
              ? [255, 238, 193]
              : ivory;
        face(colour, petal(j), petal(j + 1), [centre, top, 0.2]);
      }
      face(
        gold,
        [centre - 0.017, top - 0.006, 0.24],
        [centre, top + 0.018, 0.222],
        [centre + 0.017, top - 0.006, 0.24],
      );
    }
  }
};
