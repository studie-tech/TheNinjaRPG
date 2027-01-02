import { Box3, type Camera, Frustum, Group, Matrix4, Vector3 } from "three";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import {
  createStreetBatch,
  type Face,
  type Point,
  type RGB,
} from "@/libs/rendering/world3d/streetBatch";
import { lantern as hangingLantern } from "@/libs/rendering/world3d/streetFittings";

import type { QuestChallengeTask } from "@/validators/objectives";

export type StreetCargo = {
  kind: keyof typeof cargoHalfWidth;
  x: number;
  y: number;
  z: number;
  yaw: number;
  cloth: "snow" | "sand" | "leaf";
};

export const cargoHalfWidth = {
  cart: 0.8,
  overturnedCart: 0.8,
  firewood: 0.51,
  supplies: 0.55,
  lantern: 0.18,
  win_kessen_challenge: 0.3,
  win_tower_defense: 0.3,
  win_chakra_storm: 0.3,
  win_silent_blade: 0.3,
  watchLamp: 0.4,
  coldLamp: 0.4,
  roadBell: 0.34,
  boundBell: 0.34,
  moonSignal: 0.62,
  soundingBuoy: 0.6,
  mooringBuoy: 0.6,
  oilFlask: 0.34,
  cat: 0.32,
  gingerCat: 0.32,
  chewedRail: 0.47,
  packGoat: 0.46,
  fieldComputer: 0.32,
  inkCase: 0.3,
  ledgerPacket: 0.35,
  auditDesk: 0.55,
  canalPost: 0.47,
  archiveFiles: 0.55,
  coalChute: 0.57,
  sealedCargo: 0.3,
  letterCrate: 0.52,
  seedPotatoes: 0.28,
  grainWall: 0.35,
  grainDrop: 0.35,
  passShutter: 0.85,
  passWindow: 0.85,
  raidStone: 0.35,
  recoveryStone: 0.35,
  blacksteelShard: 0.35,
  resonantFork: 0.35,
  shardCut: 0.35,
  signalBeacon: 0.325,
  darkBeacon: 0.325,
  clawMarks: 0.32,
  ironPlate: 0.3,
  supplyPost: 0.3,
  brokenPost: 0.3,
  chalkOne: 0.27,
  chalkTwo: 0.27,
  chalkThree: 0.27,
  chalkFour: 0.27,
  mapStand: 0.34,
  surveyDraft: 0.34,
  noticeBoard: 0.34,
  guardBoard: 0.34,
  penguin: 0.36,
  crestedPenguin: 0.36,
  royalPenguin: 0.36,
  iceCarving: 0.36,
  koiPond: 0.35,
  shrineFalls: 0.36,
  satchelFalls: 0.36,
  blossomBasket: 0.43,
  taggedBasket: 0.43,
  cutCherry: 0.6,
  savedCherry: 0.6,
  cornerChair: 0.35,
};
export const cargoHalfDepth = 0.38;

/** Cull street deliveries independently of the buildings beside them. */
export const createStreetCargo = (
  container: Group,
  items: StreetCargo[],
  shade?: FoundationShade,
) => {
  // Quest lamps burn even in daylight. Their standalone batch has no district shade.
  const light = shade?.light ?? {
    value: items.some(
      ({ kind }) =>
        kind === "watchLamp" || kind === "passWindow" || kind === "archiveFiles",
    )
      ? 1
      : 0,
  };
  const batch = createStreetBatch(container, "village-street-cargo", light);
  const eye = new Vector3(),
    inverse = new Matrix4(),
    clip = new Matrix4(),
    view = new Frustum();
  let reach = Infinity;
  for (const { x, y, z, yaw, kind, cloth } of items) {
    const transform = new Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    const station = kind === "passShutter" || kind === "passWindow";
    const cherry = kind === "cutCherry" || kind === "savedCherry";
    const buoy = kind === "soundingBuoy" || kind === "mooringBuoy";
    const w = cargoHalfWidth[kind];
    let depth = kind === "overturnedCart" ? 0.53 : cargoHalfDepth;
    let height = kind === "signalBeacon" ? 1.15 : 0.9;
    const centre = new Vector3(x, y + 0.4, z);
    if (buoy) {
      depth = 0.46;
      height = 1.2;
      centre.y = y + height / 2;
    } else if (kind === "letterCrate") {
      depth = 0.65;
      height = 0.97;
      centre.y = y + height / 2;
    } else if (kind === "archiveFiles" || kind === "coalChute") {
      depth = 0.48;
      height = kind === "archiveFiles" ? 1.22 : 0.94;
      centre.y = y + height / 2;
    } else if (cherry || kind === "auditDesk" || kind === "canalPost") {
      height = cherry ? 1.36 : 1.08;
      centre.y = y + height / 2;
    } else if (station || kind === "lantern") {
      depth = station ? 0.475 : w;
      height = station ? 2.08 : 0.58;
      centre.y = y + height / 2;
    }
    const bounds = new Box3(
      new Vector3(-w, 0, -depth),
      new Vector3(w, height, depth),
    ).applyMatrix4(transform);
    if (kind === "lantern") transform.scale(new Vector3(0.85, 0.85, 0.85));
    const shift = kind === "cart" ? -0.21 : 0;
    shade?.addContact(
      x + shift * Math.cos(yaw),
      z - shift * Math.sin(yaw),
      yaw,
      w + 0.28,
      depth + 0.37,
    );
    if (kind === "lantern") shade?.addLantern(x, z);
    const fabric = canvas[cloth];
    const show = (visible: boolean) =>
      eye.distanceToSquared(centre) < (reach + (visible ? 1 : 0)) ** 2 &&
      view.intersectsBox(bounds);
    if (kind === "overturnedCart") {
      // The loose parcel lands beside the shafts. The wheel rim and the tied
      // crate support the cart just past a quarter turn.
      const spill = new Matrix4().makeRotationY(-0.24).setPosition(0.49, 0, -0.22);
      batch.add(transform.clone().multiply(spill), show, (wall) =>
        parcel(wall(0, 1, 0, canvas.sand), 0, 0, 0.39, 0.31, 0.46, canvas.sand),
      );
      transform.multiply(
        new Matrix4().makeRotationX(-1.904).setPosition(0, 0.4956, 0.34),
      );
    }
    batch.add(transform, show, (wall) => {
      const face = wall(0, 1, 0, fabric);
      if (kind === "lantern" || kind === "watchLamp" || kind === "coldLamp")
        lantern(face, kind);
      else if (kind === "roadBell" || kind === "boundBell")
        roadBell(face, kind === "boundBell");
      else if (kind === "moonSignal") moonSignal(face);
      else if (buoy) soundingBuoy(face, kind === "soundingBuoy");
      else if (kind === "oilFlask") {
        oilFlask(face, 0.03, 0, 1);
        spareWicks(face);
      } else if (kind === "cat" || kind === "gingerCat")
        sittingCat(coatSurface(face), kind === "gingerCat");
      else if (kind === "chewedRail") chewedRail(face);
      else if (kind === "packGoat") packGoat(coatSurface(face));
      else if (
        kind === "penguin" ||
        kind === "crestedPenguin" ||
        kind === "royalPenguin"
      )
        penguin(coatSurface(face), kind);
      else if (kind === "fieldComputer") fieldComputer(face);
      else if (
        kind === "win_kessen_challenge" ||
        kind === "win_tower_defense" ||
        kind === "win_silent_blade" ||
        kind === "win_chakra_storm"
      )
        challengeCharm(face, kind);
      else if (kind === "inkCase") inkCase(face);
      else if (kind === "ledgerPacket") ledgerPacket(face);
      else if (kind === "auditDesk") auditDesk(face);
      else if (kind === "canalPost") canalPost(face);
      else if (kind === "archiveFiles") archiveFiles(face);
      else if (kind === "coalChute") coalChute(face);
      else if (kind === "sealedCargo") sealedCargo(face);
      else if (kind === "letterCrate") letterCrate(face);
      else if (kind === "seedPotatoes") seedPotatoes(face);
      else if (kind === "grainWall" || kind === "grainDrop")
        grainWall(face, kind === "grainDrop");
      else if (station) {
        passWindow(face, kind === "passWindow");
        hangingLantern(wall(0, 1, 0.225), 0.635, 1.62, 0.12, lacquer);
      } else if (kind === "raidStone" || kind === "recoveryStone")
        raidStone(face, kind === "recoveryStone");
      else if (
        kind === "blacksteelShard" ||
        kind === "resonantFork" ||
        kind === "shardCut"
      )
        shardCut(face, kind);
      else if (kind === "signalBeacon" || kind === "darkBeacon")
        beacon(face, kind === "signalBeacon");
      else if (
        kind === "clawMarks" ||
        kind === "ironPlate" ||
        kind === "supplyPost" ||
        kind === "brokenPost"
      )
        brokenPost(face, kind);
      else if (kind === "chalkOne") chalkPost(face, 1);
      else if (kind === "chalkTwo") chalkPost(face, 2);
      else if (kind === "chalkThree") chalkPost(face, 3);
      else if (kind === "chalkFour") chalkPost(face, 4);
      else if (kind === "mapStand" || kind === "surveyDraft")
        mapStand(face, kind === "mapStand");
      else if (kind === "noticeBoard" || kind === "guardBoard")
        noticeBoard(face, kind === "guardBoard");
      else if (kind === "iceCarving") iceCarving(face);
      else if (kind === "koiPond") koiPond(face);
      else if (kind === "shrineFalls" || kind === "satchelFalls")
        shrineFalls(face, kind === "satchelFalls");
      else if (kind === "blossomBasket" || kind === "taggedBasket")
        blossomBasket(face, kind === "taggedBasket");
      else if (cherry) cherryStump(face, kind === "savedCherry");
      else if (kind === "cornerChair") cornerChair(face);
      else if (kind === "firewood") woodpile(face);
      else if (kind === "cart" || kind === "overturnedCart")
        handcart(face, fabric, kind === "overturnedCart");
      else {
        // A new cargo kind needs its own geometry before it can appear on a map.
        kind satisfies "supplies";
        const stacked = Math.floor(x * 13 + z * 7) % 2 === 0;
        parcel(face, stacked ? 0 : -0.17, 0, 0.7, 0.54, 0.61, fabric);
        if (stacked) parcel(face, -0.1, 0.54, 0.36, 0.3, 0.41, straw);
        else parcel(face, 0.33, 0, 0.36, 0.33, 0.41, straw);
      }
    });
  }
  batch.prepare();
  return {
    dispose: batch.dispose,
    update: (camera: Camera, range = Infinity) => {
      if (!items.length) return;
      eye
        .copy(camera.position)
        .applyMatrix4(inverse.copy(container.matrixWorld).invert());
      view.setFromProjectionMatrix(
        clip
          .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
          .multiply(container.matrixWorld),
      );
      reach = range;
      batch.update();
    },
  };
};

const canvas: Record<StreetCargo["cloth"], RGB> = {
  snow: [18, 44, 91],
  sand: [135, 32, 12],
  leaf: [12, 58, 50],
};
const bark: RGB = [64, 28, 11],
  cut: RGB = [152, 78, 32],
  timber: RGB = [115, 55, 17],
  crate: RGB = [56, 23, 9],
  straw: RGB = [206, 144, 63],
  iron: RGB = [19, 16, 19],
  rope: RGB = [43, 18, 8];

/** Keep the same batch and UV budget for fur and feathers as the street props. */
const coatSurface =
  (face: Face): Face =>
  (colour, a, b, c, d, wrap) =>
    face(colour, a, b, c, d, wrap ?? "coat");

const joinRings = (
  surface: Face,
  colour: RGB,
  last: Point[],
  next: Point[],
  cap: boolean,
) => {
  last.forEach((p, i) => {
    const j = (i + 1) % last.length,
      b = last[j],
      c = next[j];
    if (b && c) surface(colour, p, b, c, cap ? undefined : next[i]);
  });
};

/** Give each cat a distinct silhouette and collar while sharing the same mesh budget. */
const sittingCat = (face: Face, ginger: boolean) => {
  const fur: RGB = ginger ? [225, 107, 28] : [101, 109, 127],
    ivory: RGB = [250, 247, 232],
    shale: RGB = ginger ? [160, 62, 16] : [57, 61, 76],
    charcoal: RGB = ginger ? [96, 33, 7] : [23, 24, 34],
    ink: RGB = [3, 2, 4],
    rose: RGB = [208, 54, 45],
    silk: RGB = ginger ? [17, 83, 169] : [212, 7, 5],
    gold: RGB = [255, 133, 16];
  // Successive elliptical sections shape the haunches, paws and face.
  const coat = (
    x: number,
    n: number,
    levels: [y: number, z: number, width: number, depth: number, colour?: RGB][],
    surface = face,
  ) => {
    let last: Point[] = [];
    for (const [y, z, w, d, colour = fur] of levels) {
      const next = Array.from({ length: n }, (_, i): Point => {
        const a = (2 * Math.PI * i) / n;
        return [x + w * Math.sin(a), y, z + d * Math.cos(a)];
      });
      joinRings(surface, colour, last, next, w === 0);
      last = next;
    }
  };
  const girth = ginger ? 1.27 : 1;
  coat(0, 12, [
    [0, -0.07, 0.11, 0.12],
    [0.09, -0.055, 0.145 * girth, 0.168 * girth, shale],
    [0.18, -0.027, 0.133 * girth, 0.161 * girth],
    [0.248, 0.018, 0.109 * girth, 0.118 * girth],
    [0.27, 0.034, 0.105, 0.109],
    [0.279, 0.034, 0.116, 0.118, ginger ? [6, 25, 82] : [135, 4, 2]],
    [0.314, 0.034, 0.117, 0.12, silk],
    [0.333, 0.034, 0.104, 0.107, silk],
    [0.387, 0.042, 0, 0],
  ]);
  coat(0, 8, [
    [0.219, 0.153, 0.014, 0.014],
    [0.233, 0.153, 0.032, 0.03, gold],
    [0.238, 0.153, 0.034, 0.032, bark],
    [0.26, 0.153, 0.034, 0.032, gold],
    [0.282, 0.153, 0.014, 0.014, gold],
    [0.294, 0.153, 0, 0, gold],
  ]);
  // A torn strand of basket weave catches under the blue collar.
  if (ginger) {
    face(
      straw,
      [0.049, 0.294, 0.133],
      [0.109, 0.205, 0.187],
      [0.128, 0.2, 0.187],
      [0.064, 0.295, 0.131],
    );
    face(
      ivory,
      [0.075, 0.265, 0.163],
      [0.085, 0.25, 0.175],
      [0.138, 0.257, 0.157],
      [0.133, 0.27, 0.147],
    );
    face(
      straw,
      [0.133, 0.27, 0.147],
      [0.138, 0.257, 0.157],
      [0.155, 0.276, 0.134],
      [0.153, 0.282, 0.127],
    );
    face(
      ivory,
      [0.08, 0.231, 0.18],
      [0.069, 0.217, 0.193],
      [0.111, 0.225, 0.19],
      [0.103, 0.24, 0.183],
    );
  }
  for (const s of [-1, 1]) {
    coat(s * 0.101, 8, [
      [0, -0.027, 0.055, 0.107],
      [0.046, -0.028, 0.068, 0.121, ivory],
      [0.111, -0.05, 0.071, 0.099],
      [0.168, -0.061, 0.053, 0.081],
      [0.199, -0.057, 0, 0],
    ]);
    coat(s * 0.054, 8, [
      [0, 0.133, 0.045, 0.052],
      [0.027, 0.134, 0.052, 0.067, ivory],
      [0.053, 0.115, 0.041, 0.045, ivory],
      [0.18, 0.089, 0.05, 0.049],
      [0.23, 0.061, 0.039, 0.042],
      [0.247, 0.052, 0, 0],
    ]);
  }
  // Ringed tail curls up beside the haunch.
  let last: Point[] = [];
  for (const [x, y, angle, r, colour] of [
    [0.08, 0.072, 0, 0.03, charcoal],
    [0.195, 0.072, 0.3, 0.035, charcoal],
    [0.246, 0.106, 1, 0.036, charcoal],
    [0.269, 0.168, 1.3, 0.036, fur],
    [0.281, 0.226, 1.5, 0.035, charcoal],
    [0.277, 0.273, 1.9, 0.034, fur],
    [0.25, 0.306, 2.7, 0.032, charcoal],
    [0.215, 0.308, 3.55, 0.028, charcoal],
    [0.19, 0.286, 4.1, 0.021, ivory],
    [0.186, 0.266, 4.7, 0, ivory],
  ] as const) {
    const next = Array.from({ length: 6 }, (_, i): Point => {
      const a = (i * Math.PI) / 3,
        edge = r * Math.cos(a);
      return [
        x - edge * Math.sin(angle),
        y + edge * Math.cos(angle),
        -0.07 - y * 0.3 + r * Math.sin(a),
      ];
    });
    joinRings(face, colour, last, next, r === 0);
    last = next;
  }
  // Lift the chin toward the person approaching and tip one ear.
  const tilt = new Matrix4()
    .makeRotationZ(-0.066)
    .multiply(new Matrix4().makeRotationX(-0.25))
    .setPosition(0, 0.418, 0.069);
  const point = new Vector3();
  const look = ([x, y, z]: Point): Point => {
    point.set(x, y - 0.418, z - 0.069).applyMatrix4(tilt);
    return [point.x, point.y, point.z];
  };
  const head: Face = (colour, a, b, c, d) =>
    face(colour, look(a), look(b), look(c), d && look(d));
  coat(
    0,
    16,
    [
      [0.308, 0.068, 0.073, 0.082],
      [0.341, 0.075, 0.135, 0.118, ivory],
      [0.391, 0.08, 0.169, 0.137],
      [0.444, 0.074, 0.158, 0.137],
      [0.502, 0.06, 0.131, 0.11],
      [0.536, 0.055, 0.083, 0.076],
      [0.55, 0.055, 0, 0],
    ],
    head,
  );
  for (const s of [-1, 1]) {
    const tip: Point = [s * 0.15, 0.606, 0.042],
      inner: Point = [s * 0.04, 0.49, 0.139],
      outer: Point = [s * 0.154, 0.445, 0.093],
      back: Point = [s * 0.092, 0.45, -0.021];
    const ear = ginger ? fur : s > 0 ? ivory : charcoal;
    head(ear, inner, outer, tip);
    head(ear, outer, back, tip);
    head(ear, back, inner, tip);
    head(
      rose,
      [s * 0.079, 0.506, 0.114],
      [s * 0.142, 0.481, 0.089],
      [s * 0.142, 0.579, 0.056],
    );
    // Let the eyes follow the cheek round to each side of the muzzle.
    const eye = (
      colour: RGB,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
    ) => {
      const rim = Array.from({ length: 8 }, (_, i): Point => {
        const u = w * Math.cos((i * Math.PI) / 4),
          v = h * Math.sin((i * Math.PI) / 4);
        return [x + u, y + v, z - s * u * 0.43 - v * 0.2];
      });
      rim.forEach((p, i) => {
        const q = rim[(i + 1) % rim.length];
        if (!q) return;
        head(colour, p, q, [x, y, z]);
        if (colour === ink) head(ink, p, q, [x, y, z - 0.027]);
      });
    };
    eye(ink, s * 0.073, 0.431, 0.2, 0.029, 0.033);
    eye(gold, s * 0.073, 0.426, 0.203, 0.024, 0.026);
    eye(ink, s * 0.071, 0.435, 0.204, 0.019, 0.026);
    eye(ivory, s * 0.071 - 0.006, 0.446, 0.204 + s * 0.003, 0.007, 0.008);
    for (const i of [-1, 0, 1]) {
      const y = 0.376 + i * 0.012;
      head(
        ink,
        [s * 0.057, y, 0.197],
        [s * 0.057, y + 0.006, 0.197],
        [s * (0.236 - Math.abs(i) * 0.013), y + i * 0.027, 0.166],
      );
    }
    coat(
      s * 0.021,
      8,
      [
        [0.344, 0.19, 0.015, 0.01],
        [0.369, 0.197, 0.038, 0.026, ivory],
        [0.387, 0.199, 0.034, 0.026, ivory],
        [0.406, 0.201, 0, 0, ivory],
      ],
      head,
    );
    const lip: Point = [s * 0.018, 0.36, 0.222],
      ridge: Point = [s * 0.018, 0.367, 0.225];
    head(ink, [0, 0.371, 0.227], lip, ridge, [0, 0.381, 0.23]);
    head(ink, lip, [s * 0.038, 0.372, 0.223], ridge);
    head(rose, [0, 0.386, 0.209], [s * 0.019, 0.393, 0.229], [0, 0.373, 0.233]);
  }
  head(rose, [-0.019, 0.393, 0.229], [0, 0.386, 0.209], [0.019, 0.393, 0.229]);
  head(rose, [-0.019, 0.393, 0.229], [0, 0.373, 0.233], [0.019, 0.393, 0.229]);
};

/** The exposed splinters and two strokes on the torn price tag are readable from the path. */
const chewedRail = (face: Face) => {
  for (const x of [-0.315, 0.315]) {
    plank(face, bark, x, 0, 0, 0.09, 0.6, 0.1);
    plank(face, cut, x, 0.6, 0, 0.094, 0.018, 0.104);
    plank(face, iron, x, 0, 0, 0.102, 0.09, 0.11);
    for (const y of [0.19, 0.47]) {
      plank(face, rope, x, y - 0.045, 0.053, 0.058, 0.1, 0.15);
      plank(face, straw, x, y, 0.054, 0.06, 0.015, 0.153);
    }
  }
  plank(face, timber, 0, 0.15, 0.075, 0.8, 0.087, 0.05);
  plank(face, timber, 0, 0.42, 0.075, 0.8, 0.051, 0.05);
  const splinters: [number, number][] = [
    [-0.16, 0.54],
    [-0.105, 0.502],
    [-0.08, 0.519],
    [-0.035, 0.478],
    [0, 0.501],
    [0.04, 0.481],
    [0.055, 0.522],
    [0.117, 0.54],
    [0.4, 0.54],
  ];
  let l = -0.4;
  let a = 0.54;
  for (const [r, b] of splinters) {
    for (const z of [0.05, 0.1])
      face(timber, [l, 0.471, z], [r, 0.471, z], [r, b, z], [l, a, z]);
    face(a === b ? cut : straw, [l, a, 0.05], [r, b, 0.05], [r, b, 0.1], [l, a, 0.1]);
    l = r;
    a = b;
  }
  for (const x of [-0.4, 0.4]) {
    face(cut, [x, 0.471, 0.05], [x, 0.54, 0.05], [x, 0.54, 0.1], [x, 0.471, 0.1]);
  }
  const yellow: RGB = [255, 193, 5],
    red: RGB = [159, 10, 4];
  face(
    yellow,
    [0.045, 0.483, 0.103],
    [0.156, 0.54, 0.104],
    [0.14, 0.336, 0.149],
    [-0.037, 0.377, 0.149],
  );
  face(yellow, [-0.037, 0.377, 0.149], [0.14, 0.336, 0.149], [0.023, 0.282, 0.158]);
  for (const y of [0.387, 0.427]) {
    const z = 0.15 - (y - 0.39) * 0.23;
    face(
      red,
      [0.02, y, z + 0.006],
      [0.124, y - 0.022, z + 0.012],
      [0.128, y - 0.003, z + 0.008],
      [0.026, y + 0.018, z + 0.002],
    );
  }
};

/** Keep the saddle in profile while the doe looks back at her pursuer. */
const packGoat = (face: Face) => {
  const coat: RGB = [151, 62, 18],
    honey: RGB = [199, 98, 36],
    ivory: RGB = [255, 247, 215],
    chestnut: RGB = [62, 17, 7],
    hoof: RGB = [16, 8, 7],
    ink: RGB = [2, 1, 2],
    red: RGB = [192, 5, 6],
    teal: RGB = [1, 103, 91],
    gold: RGB = [255, 149, 11];
  const shape = (
    surface: Face,
    n: number,
    levels: [x: number, y: number, z: number, w: number, d: number, colour: RGB][],
  ) => {
    let last: Point[] = [];
    for (const [x, y, z, w, d, colour] of levels) {
      const next = Array.from({ length: n }, (_, i): Point => {
        const a = (2 * Math.PI * i) / n;
        return [x + w * Math.sin(a), y, z + d * Math.cos(a)];
      });
      joinRings(surface, colour, last, next, !w);
      last = next;
    }
  };
  // Stagger the four dark hooves and bend the hocks back above the white socks.
  for (const side of [-1, 1]) {
    for (const hind of [false, true]) {
      const z = side * 0.079 - 0.02,
        x = hind ? -0.215 : 0.126,
        foot = x - 0.027 * side,
        knee = hind ? x - 0.046 : x - 0.015 * side;
      shape(face, 7, [
        [foot + 0.012, 0, z, 0.046, 0.036, hoof],
        [foot, 0.047, z, 0.032, 0.029, hoof],
        [foot - 0.012, 0.091, z, 0.027, 0.026, ivory],
        [knee, 0.166, z, 0.032, 0.029, ivory],
        [x, 0.265, z, hind ? 0.072 : 0.043, 0.044, coat],
        [x, 0.374, z, hind ? 0.086 : 0.065, 0.06, honey],
        [x, 0.454, z, 0, 0, honey],
      ]);
    }
  }
  shape(face, 14, [
    [-0.05, 0.215, -0.02, 0.1, 0.05, ivory],
    [-0.054, 0.256, -0.02, 0.229, 0.107, ivory],
    [-0.05, 0.351, -0.02, 0.283, 0.147, honey],
    [-0.054, 0.435, -0.02, 0.263, 0.129, coat],
    [-0.068, 0.48, -0.02, 0.206, 0.091, coat],
    [-0.08, 0.497, -0.02, 0, 0, coat],
  ]);
  shape(face, 7, [
    [-0.288, 0.374, -0.02, 0.021, 0.021, coat],
    [-0.345, 0.429, -0.02, 0.034, 0.049, chestnut],
    [-0.365, 0.479, -0.02, 0.031, 0.038, ivory],
    [-0.371, 0.532, -0.02, 0, 0, ivory],
  ]);
  // The blanket folds over the spine and flares over both flanks.
  for (const side of [-1, 1]) {
    let y = 0.515,
      z = -0.02;
    for (const [height, depth] of [
      [0.494, 0.101],
      [0.436, 0.146],
      [0.351, 0.158],
      [0.273, 0.156],
    ] as const) {
      const edge = side * depth - 0.02;
      face(
        red,
        [-0.23, y, z],
        [0.074, y, z],
        [0.074, height, edge],
        [-0.23, height, edge],
        height === 0.273 ? "hem" : undefined,
      );
      y = height;
      z = edge;
    }
  }
  // Gather the purse under a gold cord, with a square-holed coin on the front.
  shape(face, 10, [
    [-0.084, 0.251, 0.167, 0.037, 0.032, teal],
    [-0.084, 0.28, 0.17, 0.085, 0.054, [1, 48, 47]],
    [-0.084, 0.343, 0.17, 0.097, 0.067, teal],
    [-0.084, 0.403, 0.164, 0.051, 0.037, teal],
    [-0.084, 0.423, 0.164, 0.055, 0.041, gold],
    [-0.084, 0.464, 0.146, 0.077, 0.045, teal],
    [-0.084, 0.469, 0.146, 0, 0, [1, 48, 47]],
  ]);
  const coin = (i: number, hole: boolean, z = 0.24): Point => {
    const a = (i * Math.PI) / 4,
      r = hole ? (i % 2 ? 0.014 : 0.01) : 0.039;
    return [-0.084 + r * Math.cos(a), 0.335 + r * Math.sin(a), z];
  };
  for (let i = 0; i < 8; i++) {
    face(gold, coin(i, false), coin(i + 1, false), coin(i + 1, true), coin(i, true));
    face(
      straw,
      coin(i, false),
      coin(i + 1, false),
      coin(i + 1, false, 0.21),
      coin(i, false, 0.21),
    );
  }
  shape(face, 12, [
    [0.118, 0.31, 0, 0.092, 0.086, honey],
    [0.154, 0.429, 0.009, 0.107, 0.107, honey],
    [0.171, 0.47, 0.023, 0.094, 0.098, honey],
    [0.183, 0.511, 0.035, 0.096, 0.099, red],
    [0.191, 0.591, 0.044, 0.084, 0.084, ivory],
  ]);
  shape(face, 8, [
    [0.163, 0.366, 0.146, 0.014, 0.014, bark],
    [0.163, 0.392, 0.146, 0.02, 0.02, bark],
    [0.163, 0.393, 0.146, 0.053, 0.045, chestnut],
    [0.163, 0.411, 0.146, 0.053, 0.045, gold],
    [0.163, 0.449, 0.146, 0.034, 0.03, [202, 80, 5]],
    [0.163, 0.464, 0.146, 0.018, 0.018, gold],
    [0.163, 0.489, 0.117, 0.012, 0.012, bark],
  ]);

  const tilt = new Matrix4()
    .makeRotationY(0.46)
    .multiply(new Matrix4().makeRotationZ(-0.09))
    .multiply(new Matrix4().makeRotationX(-0.19))
    .setPosition(0.18, 0.597, 0.045);
  const point = new Vector3();
  const look = ([x, y, z]: Point): Point => {
    point.set(x, y, z).applyMatrix4(tilt);
    return [point.x, point.y, point.z];
  };
  const head: Face = (colour, a, b, c, d) =>
    face(colour, look(a), look(b), look(c), d && look(d));
  // The central two facets form a continuous white blaze down to the muzzle.
  const blaze: Face = (colour, a, b, c, d) =>
    head(a[2] > 0 && b[2] > 0 && a[0] * b[0] <= 0 ? ivory : colour, a, b, c, d);
  shape(blaze, 16, [
    [0, -0.16, 0.121, 0.028, 0.024, ivory],
    [0, -0.133, 0.114, 0.066, 0.067, ivory],
    [0, -0.084, 0.072, 0.079, 0.108, ivory],
    [0, -0.032, 0.022, 0.131, 0.119, honey],
    [0, 0.028, 0, 0.142, 0.128, coat],
    [0, 0.094, -0.005, 0.116, 0.106, coat],
    [0, 0.129, -0.014, 0.068, 0.066, honey],
    [0, 0.143, -0.016, 0, 0, honey],
  ]);
  for (const s of [-1, 1]) {
    shape(head, 8, [
      [s * 0.058, 0.096, -0.017, 0.036, 0.04, hoof],
      [s * 0.064, 0.144, -0.022, 0.031, 0.032, hoof],
      [s * 0.08, 0.189, -0.056, 0.025, 0.024, bark],
      [s * 0.109, 0.213, -0.102, 0.017, 0.016, bark],
      [s * 0.145, 0.227, -0.139, 0, 0, hoof],
    ]);
    const tip: Point = [s * 0.258, 0.08 + s * 0.034, -0.022],
      base: Point = [s * 0.087, 0.046, 0.02],
      top: Point = [s * 0.186, 0.112, 0.016],
      rim: Point = [s * 0.198, 0.003, 0.038],
      back: Point = [s * 0.159, 0.054, -0.045];
    const ear = [base, top, tip, rim],
      inset = ear.map(
        ([x, y, z]): Point => [x * 0.68 + s * 0.059, y * 0.68 + 0.02, z * 0.68 + 0.01],
      );
    joinRings(head, honey, ear, inset, false);
    joinRings(
      head,
      chestnut,
      ear,
      ear.map(() => back),
      true,
    );
    joinRings(
      head,
      [216, 53, 38],
      inset,
      ear.map((): Point => [s * 0.181, 0.065, 0]),
      true,
    );
    // Warm eyes, horizontal pupils and an off-centre glint.
    const eye = (colour: RGB, w: number, h: number, depth: number, lift = 0) => {
      const p = (u: number, v: number): Point => [
        s * (0.079 + u),
        0.012 + v + lift,
        depth - 0.64 * u - 0.22 * v,
      ];
      const edge = (i: number) =>
        p(w * Math.cos((i * Math.PI) / 4), h * Math.sin((i * Math.PI) / 4));
      for (let i = 0; i < 8; i++) {
        head(colour, edge(i), edge(i + 1), p(0, 0));
        if (colour === hoof)
          head(hoof, edge(i), edge(i + 1), [s * 0.079, 0.012, 0.063]);
      }
    };
    eye(hoof, 0.033, 0.036, 0.116);
    eye([245, 139, 29], 0.026, 0.027, 0.118, -0.002);
    eye(ink, 0.024, 0.009, 0.12);
    eye(ivory, 0.007, 0.007, 0.122, 0.011);
    const nose: Point = [0, -0.106, 0.19];
    head(
      hoof,
      nose,
      [0, -0.079, 0.184],
      [s * 0.042, -0.077, 0.169],
      [s * 0.028, -0.098, 0.188],
    );
    head(
      ink,
      [0, -0.123, 0.188],
      [0, -0.132, 0.188],
      [s * 0.035, -0.13, 0.178],
      [s * 0.054, -0.112, 0.158],
    );
  }
  // A creased strip of the yellow price tag hangs from the corner of her mouth.
  const paper: RGB = [255, 193, 5],
    stamp: RGB = [159, 10, 4];
  const lip: Point = [0.013, -0.127, 0.181],
    fold: Point = [0.079, -0.128, 0.219],
    lower: Point = [0.051, -0.169, 0.23];
  head(paper, lip, [0.049, -0.112, 0.154], fold, lower);
  head(paper, fold, [0.187, -0.16, 0.226], [0.172, -0.236, 0.239], lower);
  for (const x of [0.118, 0.143]) {
    head(
      stamp,
      [x, -0.155, 0.231],
      [x + 0.009, -0.159, 0.231],
      [x - 0.002, -0.194, 0.239],
      [x - 0.011, -0.19, 0.239],
    );
  }
};

/** Share the plumage and vary the silhouette so the birds read from across the snow. */
const penguin = (face: Face, kind: "penguin" | "crestedPenguin" | "royalPenguin") => {
  const crested = kind === "crestedPenguin",
    royal = kind === "royalPenguin";
  const navy: RGB = [3, 6, 15],
    slate: RGB = [8, 15, 32],
    ivory: RGB = [255, 244, 215],
    gold: RGB = [255, 129, 5],
    orange: RGB = [233, 49, 1],
    ink: RGB = [1, 1, 2],
    frost: RGB = [204, 229, 255],
    ice: RGB = [87, 136, 197];
  // Work from the back towards the chest. The white bib and heart-shaped
  // face share their edges with the dark feathers all the way around.
  const plumage = (
    surface: Face,
    y: number,
    back: number,
    levels: [z: number, width: number, height: number, colour: RGB, notch?: number][],
  ) => {
    let last: Point[] = [];
    for (const [z, w, h, colour, notch = 0] of levels) {
      const next = Array.from({ length: 16 }, (_, i): Point => {
        const a = (i * Math.PI) / 8,
          v = Math.cos(a),
          dip = notch * Math.max(0, v) ** 16;
        return [w * Math.sin(a), y + h * v - dip, z + dip * 0.55];
      });
      if (!last.length) {
        const pole = next.map((): Point => [0, y, back]);
        joinRings(surface, colour, next, pole, true);
      } else joinRings(surface, colour, last, next, w === 0);
      last = next;
    }
  };
  plumage(face, 0.24, -0.212, [
    [-0.181, 0.107, 0.117, slate],
    [-0.104, 0.172, 0.181, slate],
    [-0.025, 0.19, 0.213, navy],
    [0.062, 0.17, 0.194, navy],
    [0.115, 0.132, 0.161, navy],
    [0.157, 0.087, 0.104, ivory],
    [0.178, 0, 0, ivory],
  ]);
  // Tip the face up to meet the approaching player.
  const tilt = new Matrix4()
    .makeRotationZ(royal ? 0 : crested ? 0.14 : -0.09)
    .multiply(new Matrix4().makeRotationX(-0.26))
    .setPosition(0, 0.495, 0.037);
  const point = new Vector3();
  const look = ([x, y, z]: Point): Point => {
    point.set(x, y, z).applyMatrix4(tilt);
    return [point.x, point.y, point.z];
  };
  const head: Face = (colour, a, b, c, d) =>
    face(colour, look(a), look(b), look(c), d && look(d));
  plumage(head, 0, -0.162, [
    [-0.133, 0.107, 0.091, navy],
    [-0.076, 0.159, 0.138, navy],
    [0, 0.18, 0.155, navy],
    [0.055, 0.171, 0.146, navy],
    [0.099, 0.148, 0.121, navy, 0.07],
    [0.138, 0.103, 0.087, ivory, 0.047],
    [0.16, 0.052, 0.043, ivory, 0.019],
    [0.166, 0, 0, ivory],
  ]);
  for (const s of [-1, 1]) {
    if (crested) {
      // Swept cheek feathers fork into two slender gold tips above each eye.
      const root: Point = [s * 0.015, 0.058, 0.129],
        brow: Point = [s * 0.102, 0.119, 0.087],
        temple: Point = [s * 0.137, 0.074, 0.088],
        plume: Point = [s * 0.227, 0.158, -0.023];
      head(gold, root, brow, temple);
      head([255, 201, 34], brow, plume, temple);
      head(gold, temple, [s * 0.213, 0.099, -0.015], [s * 0.119, 0.05, 0.077]);
    }
    // A dark eye sits proud of the curved cheek, with a tiny catchlight.
    const eye = (x: number, y: number, z: number, r: number, colour: RGB) => {
      const rim = Array.from({ length: 10 }, (_, i): Point => {
        const a = (i * Math.PI) / 5,
          u = r * Math.cos(a);
        return [x + u, y + 1.18 * r * Math.sin(a), z - s * u * 0.43];
      });
      rim.forEach((p, i) => {
        const q = rim[(i + 1) % rim.length];
        if (!q) return;
        head(colour, p, q, [x, y, z + r * 0.28]);
        if (colour === ink) head(ink, p, q, [x, y, z - r]);
      });
    };
    eye(s * 0.076, 0.01, 0.156, 0.026, ink);
    eye(s * 0.076 - 0.006, 0.021, 0.164 + s * 0.003, 0.008, ivory);
    const tip: Point = [0, -0.048, 0.246],
      corner: Point = [s * 0.06, -0.033, 0.145];
    head(gold, corner, [0, 0.002, 0.157], tip);
    head(orange, corner, tip, [0, -0.077, 0.125]);

    // The king stands squarely with both flippers spread.
    let last: Point[] = [];
    for (const [x, y, z, w, d] of [
      [0.13, 0.37, 0.009, 0.012, 0.023],
      [0.177, 0.33, 0.012, 0.042, 0.075],
      [0.227, royal ? 0.29 : 0.265, 0.026, 0.041, 0.068],
      [royal ? 0.293 : 0.27, royal ? 0.238 : 0.18 - s * 0.021, 0.058, 0.026, 0.044],
      [royal ? 0.341 : 0.29, royal ? 0.21 : 0.123 - s * 0.036, 0.103, 0, 0],
    ] as const) {
      const next = Array.from({ length: 8 }, (_, i): Point => {
        const a = (i * Math.PI) / 4;
        return [s * x + w * Math.sin(a), y, z + d * Math.cos(a)];
      });
      joinRings(face, slate, last, next, !w);
      last = next;
    }
    // Scallop the webbing between the three toes.
    const toe = (i: number): Point => [
      s * (0.092 + i * 0.024),
      0.029,
      0.204 - (i % 2 ? 0.023 : 0) - 0.005 * i,
    ];
    const heel = (i: number): Point => [s * (0.067 + i * 0.012), 0.098, 0.033];
    const ground = ([x, , z]: Point): Point => [x, 0, z];
    for (let i = -3; i < 3; i++) {
      const a = toe(i),
        b = toe(i + 1);
      face(gold, a, b, heel(i + 1), heel(i));
      face(orange, a, b, ground(b), ground(a));
    }
    for (const i of [-3, 3]) {
      face(orange, toe(i), heel(i), ground(heel(i)), ground(toe(i)));
    }
    face(orange, heel(-3), heel(3), ground(heel(3)), ground(heel(-3)));
  }
  if (royal) return royalFinery(head, face);
  // Broken crust around the feet, low and open in front of the toes.
  for (const [x, z, w, d, h] of [
    [0, -0.02, 0.215, 0.181, 0.092],
    [-0.121, -0.127, 0.193, 0.157, 0.145],
    [0.093, -0.147, 0.164, 0.133, 0.111],
    [0.237, -0.012, 0.125, 0.106, 0.087],
    [-0.217, 0.079, 0.144, 0.105, 0.107],
    [-0.166, 0.177, 0.085, 0.076, 0.058],
    [0.182, 0.154, 0.072, 0.055, 0.052],
    [0.261, 0.159, 0.032, 0.029, 0.031],
  ] as const) {
    const edge = (i: number, r: number, y: number): Point => {
      const a = (i * Math.PI) / 3 + x * 8;
      return [x + Math.sin(a) * w * r, y, z + Math.cos(a) * d * r];
    };
    const rim = (i: number) => edge(i, 0.68, h * (i % 2 ? 0.65 : 0.82));
    for (let i = 0; i < 6; i++) {
      face(ice, edge(i, 1, 0), edge(i + 1, 1, 0), rim(i + 1), rim(i));
      face(frost, rim(i), rim(i + 1), [x, h, z]);
    }
  }
};

/** Split each ice point along its ridge to catch light without a transparent pass. */
const royalFinery = (head: Face, face: Face) => {
  const blue: RGB = [5, 65, 185],
    sky: RGB = [23, 164, 255],
    ice: RGB = [120, 232, 255],
    glint: RGB = [244, 255, 255];
  turn(head, 0, 0, 10, [
    [0.105, 0.091, blue],
    [0.124, 0.11, blue],
    [0.141, 0.113, sky],
    [0.15, 0.11, glint],
  ]);
  for (let i = 0; i < 10; i += 2) {
    const p = (step: number, y: number, r: number): Point => {
      const a = ((i + step) * Math.PI) / 5;
      return [r * Math.sin(a), y, r * Math.cos(a)];
    };
    const tip = p(0, i === 0 ? 0.274 : 0.239, 0.136),
      foot = p(0, 0.15, 0.11),
      ridge = p(0, 0.185, 0.127);
    for (const s of [-1, 1]) {
      const corner = p(s, 0.15, 0.11);
      head(s > 0 ? sky : blue, foot, corner, ridge);
      head(s > 0 ? glint : ice, ridge, corner, tip);
    }
  }
  const scarlet: RGB = [223, 6, 3],
    fold: RGB = [112, 2, 4],
    gilt: RGB = [255, 200, 30];
  turn(face, 0, 0, 12, [
    [0.317, 0.125, fold],
    [0.34, 0.17, fold],
    [0.385, 0.173, scarlet],
    [0.403, 0.147, [255, 24, 6]],
  ]);
  // Two scarf tails fan out under the stamped gold seal.
  face(
    fold,
    [0, 0.344, 0.181],
    [0.043, 0.32, 0.184],
    [0.049, 0.162, 0.18],
    [-0.022, 0.188, 0.19],
  );
  face(
    scarlet,
    [-0.04, 0.345, 0.184],
    [0.02, 0.306, 0.199],
    [-0.083, 0.17, 0.176],
    [-0.138, 0.218, 0.137],
  );
  const seal = frontRing(0.319, 10),
    rim = seal(0.047, 0.204),
    stamp = seal(0.036, 0.212);
  joinRings(face, brass, seal(0.047, 0.155), rim, false);
  joinRings(face, gilt, rim, stamp, false);
  capRing(face, [181, 65, 2], stamp, [0, 0.319, 0.212]);
  capRing(face, gilt, frontRing(0.319, 4)(0.026, 0.213), [0, 0.319, 0.221]);
};

const brass: RGB = [246, 139, 23],
  lacquer: RGB = [154, 9, 6];

// Chamfered corner posts frame the same paper panels on the shore and at watch posts.
const lantern = (face: Face, kind: "lantern" | "watchLamp" | "coldLamp") => {
  const shore = kind === "lantern",
    paper: RGB = kind === "coldLamp" ? [18, 24, 35] : [255, 183, 74],
    roof: RGB = shore ? [214, 231, 252] : lacquer,
    rim: RGB = shore ? [124, 156, 205] : brass,
    base: RGB = shore ? [42, 48, 69] : lacquer,
    x = shore ? 0 : -0.105,
    y = shore ? 0 : 0.13;
  if (!shore) {
    for (const foot of [-0.15, 0.15])
      plank(face, crate, x + foot, 0, 0, 0.079, 0.078, 0.365);
    plank(face, timber, x, 0.078, 0, 0.45, 0.052, 0.407);
    oilFlask(face, 0.231, 0.066, 0.64);
  }
  for (let i = 0; i < 4; i++) {
    const dx = Math.sin((i * Math.PI) / 2),
      dz = Math.cos((i * Math.PI) / 2);
    const p = (u: number, h: number, z: number): Point => [
      x + u * dz + z * dx,
      y + h,
      z * dz - u * dx,
    ];
    const side = (
      colour: RGB,
      base: number,
      lower: number,
      top: number,
      upper: number,
    ) =>
      face(
        colour,
        p(-lower, base, lower),
        p(lower, base, lower),
        p(upper, top, upper),
        p(-upper, top, upper),
      );
    side(base, 0, 0.159, 0.156, 0.17);
    if (!shore) {
      side(brass, 0.018, 0.162, 0.033, 0.163);
      face(
        brass,
        p(0, 0.056, 0.165),
        p(0.035, 0.091, 0.167),
        p(0, 0.126, 0.17),
        p(-0.035, 0.091, 0.167),
      );
    }
    side(rim, 0.156, 0.17, 0.18, 0.116);
    face(
      paper,
      p(-0.096, 0.17, 0.135),
      p(0.096, 0.17, 0.135),
      p(0.106, 0.47, 0.15),
      p(-0.106, 0.47, 0.15),
      kind === "coldLamp" ? undefined : 1,
    );
    face(
      crate,
      p(0.096, 0.17, 0.135),
      p(0.135, 0.17, 0.096),
      p(0.15, 0.47, 0.106),
      p(0.106, 0.47, 0.15),
    );
    side(iron, 0.45, 0.119, 0.48, 0.205);
    side(timber, 0.48, 0.205, 0.497, 0.205);
    side(rim, 0.497, 0.205, 0.525, 0.197);
    side(roof, 0.525, 0.197, 0.606, 0.038);
    face(
      shore ? base : brass,
      p(-0.038, 0.606, 0.038),
      p(0.038, 0.606, 0.038),
      p(0, 0.669, 0),
    );
  }
};

const turn = (
  face: Face,
  x: number,
  z: number,
  n: number,
  levels: [height: number, radius: number, colour: RGB, center?: number][],
) => {
  let last: Point[] = [];
  for (const [y, r, colour, center = x] of levels) {
    const next = Array.from({ length: n }, (_, i): Point => {
      const a = (2 * Math.PI * i) / n;
      return [center + r * Math.sin(a), y, z + r * Math.cos(a)];
    });
    joinRings(face, colour, last, next, !r);
    last = next;
  }
};

/** The cloth catches the striker against the right side of the bell. */
const roadBell = (face: Face, bound: boolean) => {
  const bronze: RGB = [147, 59, 5],
    shine: RGB = [255, 204, 69],
    patina: RGB = [13, 53, 45],
    pewter: RGB = [53, 48, 42];
  // Iron shoes and pinned crossbeam joints on a pair of broad wooden feet.
  for (const s of [-1, 1]) {
    const x = s * 0.238;
    plank(face, bark, x, 0, 0, 0.101, 0.058, 0.304);
    plank(face, timber, x, 0.058, 0, 0.071, 0.585, 0.083);
    plank(face, iron, x, 0.049, 0, 0.084, 0.073, 0.097);
    plank(face, brass, x, 0.108, 0, 0.086, 0.009, 0.099);
    plank(face, iron, x, 0.54, 0, 0.081, 0.088, 0.12);
    for (const y of [0.075, 0.583]) {
      const z = y < 0.1 ? 0.05 : 0.061;
      face(
        brass,
        [x - 0.017, y, z],
        [x, y + 0.017, z],
        [x + 0.017, y, z],
        [x, y - 0.017, z],
      );
    }
    // A diagonal knee brace meets the underside of the beam.
    const brace: Face = (colour, a, b, c, d) => {
      const skew = ([x, y, z]: Point): Point => [s * (0.232 - x), y + x, z];
      face(colour, skew(a), skew(b), skew(c), d && skew(d));
    };
    plank(brace, bark, 0.067, 0.41, 0, 0.127, 0.057, 0.053);
  }
  plank(face, bark, 0, 0.547, 0, 0.657, 0.073, 0.111);
  plank(face, cut, 0, 0.62, 0, 0.661, 0.009, 0.113);
  plank(face, iron, 0, 0.537, 0, 0.064, 0.096, 0.122);
  plank(face, bronze, 0, 0.519, 0, 0.069, 0.021, 0.063);
  // Follow the hollow profile from the throat down to the lip and back up the outside.
  turn(face, 0, 0, 16, [
    [0.45, 0.013, rope],
    [0.432, 0.073, rope],
    [0.31, 0.128, bark],
    [0.27, 0.153, bronze],
    [0.27, 0.172, shine],
    [0.284, 0.172, brass],
    [0.294, 0.165, shine],
    [0.319, 0.139, bronze],
    [0.328, 0.136, patina],
    [0.342, 0.134, shine],
    [0.421, 0.114, brass],
    [0.433, 0.116, bronze],
    [0.441, 0.113, shine],
    [0.481, 0.081, brass],
    [0.495, 0.035, shine],
    [0.503, 0.038, bronze],
    [0.525, 0.024, brass],
    [0.529, 0, brass],
  ]);
  // A row of raised lozenges catches the light on the skirt.
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const p = (u: number, y: number, r: number): Point => [
      r * Math.sin(a) + u * Math.cos(a),
      y,
      r * Math.cos(a) - u * Math.sin(a),
    ];
    for (const s of [-1, 1])
      face(
        s === 1 ? bronze : shine,
        p(0, 0.349, 0.134),
        p(s * 0.025, 0.381, 0.124),
        p(0, 0.415, 0.118),
      );
  }
  // The rod swings from a fixed pivot. Its weighted pull always hangs vertically.
  const x = bound ? 0.124 : 0,
    y = bound ? 0.19 : 0.16;
  turn(face, x, 0, 8, [
    [y - 0.14, 0.011, rope],
    [y - 0.132, 0.026, rope],
    [y - 0.11, 0.027, straw],
    [y - 0.099, 0.014, timber],
    [y - 0.042, 0.012, straw],
    [y - 0.038, 0.025, bronze],
    [y - 0.015, 0.044, iron],
    [y + 0.015, 0.044, pewter],
    [y + 0.04, 0.024, iron],
    [y + 0.043, 0.013, brass],
    [0.44, 0.013, iron, 0],
  ]);
  for (let i = 0; i < 3; i++) {
    const h = y - 0.096 + i * 0.017;
    face(
      timber,
      [x - 0.012, h, 0.013],
      [x + 0.012, h + 0.01, 0.013],
      [x + 0.012, h + 0.015, 0.013],
      [x - 0.012, h + 0.005, 0.013],
    );
  }
  if (!bound) return;
  // A wide blue wrap traps the weight. The two tails fall clear of the pull cord.
  const blue: RGB = [3, 47, 247],
    dark: RGB = [2, 10, 108],
    sky: RGB = [18, 132, 255];
  const band = (h: number): Point[] => [
    [0.076, h - 0.01, 0],
    [0.11, h - 0.006, 0.05],
    [0.264, h, 0.056],
    [0.285, h, 0.038],
    [0.285, h, -0.038],
    [0.264, h, -0.056],
    [0.11, h - 0.006, -0.05],
  ];
  joinRings(face, dark, band(0.174), band(0.184), false);
  joinRings(face, blue, band(0.184), band(0.215), false);
  joinRings(face, sky, band(0.215), band(0.222), false);
  const knot: Point = [0.229, 0.202, 0.093];
  face(blue, knot, [0.185, 0.155, 0.112], [0.166, 0.076, 0.123], [0.203, 0.1, 0.122]);
  face(dark, knot, [0.203, 0.1, 0.122], [0.231, 0.064, 0.131]);
  face(sky, knot, [0.285, 0.191, 0.082], [0.339, 0.137, 0.056], [0.299, 0.137, 0.087]);
  face(blue, knot, [0.299, 0.137, 0.087], [0.306, 0.095, 0.092]);
  plank(face, blue, 0.224, 0.17, 0.076, 0.071, 0.069, 0.046);
  face(
    sky,
    [0.189, 0.175, 0.101],
    [0.208, 0.17, 0.101],
    [0.254, 0.234, 0.101],
    [0.239, 0.239, 0.101],
  );
};

/** A glazed oil flask with a brass foot, drop inlay, loop handle and sealed stopper. */
const oilFlask = (face: Face, x: number, z: number, scale: number) => {
  const glaze: RGB = [6, 74, 73],
    dark: RGB = [3, 26, 34],
    p = (u: number, y: number, v: number): Point => [
      x + u * scale,
      y * scale,
      z + v * scale,
    ];
  let last: Point[] = [];
  for (const [y, radius, colour] of [
    [0, 0.102, dark],
    [0.026, 0.113, brass],
    [0.085, 0.157, dark],
    [0.103, 0.157, brass],
    [0.239, 0.157, glaze],
    [0.255, 0.157, brass],
    [0.312, 0.133, glaze],
    [0.369, 0.061, glaze],
    [0.435, 0.061, dark],
    [0.449, 0.08, brass],
    [0.47, 0.08, brass],
    [0.47, 0.046, dark],
    [0.516, 0.055, lacquer],
    [0.53, 0, brass],
  ] as const) {
    const next = Array.from({ length: 10 }, (_, i) => {
      const a = ((i + 0.5) * Math.PI) / 5;
      return p(radius * Math.sin(a), y, radius * Math.cos(a));
    });
    joinRings(face, colour, last, next, radius === 0);
    last = next;
  }
  for (const side of [-1, 1]) {
    const d = (u: number, h: number) => p(u, h, side * 0.151);
    face(brass, d(0, 0.222), d(0.033, 0.163), d(0.019, 0.133), d(0, 0.127));
    face(brass, d(0, 0.222), d(-0.033, 0.163), d(-0.019, 0.133), d(0, 0.127));
  }
  // Sweep a rectangular grip from the neck back into the shoulder.
  last = [];
  for (const [u, h, du, dh] of [
    [0.047, 0.41, 0, 0.019],
    [0.19, 0.422, 0.007, 0.018],
    [0.236, 0.379, 0.018, 0.007],
    [0.236, 0.273, 0.018, -0.008],
    [0.14, 0.2, 0.011, -0.015],
  ] as const) {
    const next = [
      p(u - du, h - dh, -0.021),
      p(u + du, h + dh, -0.021),
      p(u + du, h + dh, 0.021),
      p(u - du, h - dh, 0.021),
    ];
    joinRings(face, brass, last, next, false);
    last = next;
  }
};

const spareWicks = (face: Face) => {
  const linen: RGB = [247, 215, 149],
    hem: RGB = [187, 131, 63];
  const fold = (y: number, length: number): [Point, Point, Point, Point] => [
    [-0.267, y, 0.035 + length],
    [-0.137, y, 0.035 + length],
    [-0.137, y, 0.035 - length],
    [-0.267, y, 0.035 - length],
  ];
  // Round the folds where the flat wicks turn back under the red binding.
  let last = fold(0, 0.097);
  for (const low of [0, 0.036, 0.072]) {
    for (const [rise, length, colour] of [
      [0.01, 0.113, hem],
      [0.026, 0.113, linen],
      [0.036, 0.097, linen],
    ] as const) {
      const next = fold(low + rise, length);
      joinRings(face, colour, last, next, false);
      last = next;
    }
  }
  face(linen, ...last);
  plank(face, lacquer, -0.202, 0, 0.035, 0.136, 0.113, 0.049);
  plank(face, brass, -0.202, 0.113, 0.035, 0.037, 0.01, 0.035);
};

const plank = (
  face: Face,
  colour: RGB,
  x: number,
  y: number,
  z: number,
  width: number,
  h: number,
  depth: number,
) => {
  const a = x - width * 0.5,
    b = x + width * 0.5,
    c = z - depth * 0.5,
    d = z + depth * 0.5,
    t = y + h;
  face(colour, [a, y, d], [b, y, d], [b, t, d], [a, t, d]);
  face(colour, [b, y, c], [a, y, c], [a, t, c], [b, t, c]);
  face(colour, [a, t, d], [b, t, d], [b, t, c], [a, t, c]);
  for (const x of [a, b]) face(colour, [x, y, c], [x, y, d], [x, t, d], [x, t, c]);
  if (y > 0) face(colour, [a, y, d], [b, y, d], [b, y, c], [a, y, c]);
};

/** The brand and the survey use the same pass, including the cleft in the right summit. */
const twinPeaks = (face: Face, x: number, y: number, z: number) => {
  const p = (u: number, v: number): Point => [x + u, y + v, z];
  const ink: RGB = [17, 7, 5],
    shade: RGB = [52, 23, 12];
  face(ink, p(-0.122, 0), p(-0.061, 0.112), p(-0.074, 0));
  face(shade, p(-0.074, 0), p(-0.061, 0.112), p(-0.016, 0));
  face(ink, p(0.016, 0), p(0.054, 0.132), p(0.07, 0.099), p(0.051, 0));
  face(shade, p(0.051, 0), p(0.07, 0.099), p(0.086, 0.117), p(0.128, 0));
};

/** A lacquered travel stand with a paper charm. The cutouts read from either
 * approach and the cross-foot leaves room for the character on the same tile. */
const challengeCharm = (face: Face, kind: QuestChallengeTask) => {
  const paper: RGB = [255, 208, 112],
    red: RGB = [182, 29, 12];
  const silk =
    kind === "win_chakra_storm"
      ? canvas.snow
      : kind === "win_tower_defense"
        ? canvas.sand
        : kind === "win_kessen_challenge"
          ? canvas.leaf
          : iron;
  for (const x of [-0.14, 0.14]) {
    plank(face, bark, x, 0, 0, 0.08, 0.065, 0.37);
    plank(face, timber, x, 0.06, 0, 0.047, 0.78, 0.052);
  }
  plank(face, cut, 0, 0.12, 0, 0.41, 0.075, 0.07);
  plank(face, bark, 0, 0.805, 0, 0.57, 0.058, 0.091);
  for (const x of [-0.22, 0.22]) {
    plank(face, straw, x, 0.798, 0, 0.046, 0.072, 0.102);
    plank(face, red, x, 0.63, 0, 0.027, 0.17, 0.035);
  }
  plank(face, silk, 0, 0.285, 0, 0.384, 0.52, 0.085);
  plank(face, straw, 0, 0.278, 0, 0.405, 0.026, 0.098);
  // One embossed symbol, shared between both faces of the sign.
  const mark = (x: number, y: number, width: number, h: number, ink = paper) =>
    plank(face, ink, x, y, 0, width, h, 0.096);
  if (kind === "win_kessen_challenge") {
    mark(-0.066, 0.457, 0.115, 0.206);
    mark(0.066, 0.395, 0.115, 0.206);
    plank(face, red, 0.066, 0.43, 0, 0.049, 0.051, 0.103);
  } else if (kind === "win_tower_defense") {
    mark(0, 0.389, 0.142, 0.165);
    mark(0, 0.554, 0.26, 0.047);
    for (const x of [-0.1, 0, 0.1]) mark(x, 0.601, 0.059, 0.067);
    plank(face, bark, 0, 0.389, 0, 0.054, 0.095, 0.103);
  } else if (kind === "win_chakra_storm") {
    mark(0, 0.543, 0.28, 0.078);
    mark(-0.012, 0.621, 0.141, 0.052);
    for (const z of [-0.05, 0.05])
      face(paper, [-0.031, 0.539, z], [0.033, 0.539, z], [-0.065, 0.382, z]);
  } else {
    mark(0, 0.39, 0.035, 0.089, red);
    mark(0, 0.479, 0.182, 0.031);
    for (const z of [-0.05, 0.05])
      face(paper, [-0.042, 0.51, z], [0.042, 0.51, z], [0, 0.716, z]);
  }
};

const inkCase = (face: Face) => {
  const brass: RGB = [219, 128, 25],
    cedar: RGB = [191, 99, 39],
    cord: RGB = [6, 5, 85];
  // Two skids carry the short planked step.
  for (const s of [-1, 1]) {
    plank(face, crate, s * 0.205, 0, 0, 0.081, 0.078, 0.402);
    plank(face, timber, 0, 0.078, s * 0.103, 0.6, 0.064, 0.202);
  }
  plank(face, cedar, 0, 0.142, 0, 0.524, 0.229, 0.312);
  plank(face, bark, 0, 0.371, 0, 0.53, 0.083, 0.318);
  plank(face, brass, 0, 0.454, 0, 0.518, 0.012, 0.306);
  plank(face, cut, 0, 0.466, 0, 0.495, 0.013, 0.283);
  for (const s of [-1, 1]) {
    const x = s * 0.242;
    for (const y of [0.143, 0.411]) {
      plank(face, brass, x, y, 0, 0.052, 0.044, 0.326);
      plank(face, crate, x, y + 0.015, 0.164, 0.014, 0.014, 0.005);
    }
    plank(face, brass, s * 0.093 - 0.034, 0.479, 0, 0.052, 0.021, 0.066);
    plank(face, rope, s * 0.093 - 0.034, 0.5, 0, 0.027, 0.078, 0.034);
  }
  plank(face, rope, -0.034, 0.578, 0, 0.214, 0.035, 0.045);
  twinPeaks(face, -0.077, 0.193, 0.158);

  // The binding crosses the lid seam under a raised, unbroken wax seal.
  plank(face, cord, 0, 0.355, 0, 0.541, 0.032, 0.329);
  for (const x of [0.114, 0.15]) {
    plank(face, cord, x, 0.142, 0, 0.027, 0.343, 0.336);
    for (let i = 0; i < 6; i++) {
      const y = 0.149 + i * 0.026;
      face(
        [15, 16, 136],
        [x - 0.013, y, 0.169],
        [x + 0.013, y + 0.014, 0.169],
        [x + 0.013, y + 0.022, 0.169],
        [x - 0.013, y + 0.008, 0.169],
      );
    }
  }
  waxSeal(face, 0.132, 0.37, 0.187);
};

/** A raised wax rim surrounds a pressed four-point mark. */
const waxSeal = (face: Face, x: number, y: number, z: number) => {
  const ring = (r: number, depth: number) =>
    Array.from({ length: 16 }, (_, i): Point => {
      const a = (i * Math.PI) / 8;
      const radius = r * (i % 2 ? 0.95 : 1);
      return [x + radius * Math.cos(a), y + radius * Math.sin(a), depth];
    });
  const lip = ring(0.073, z + 0.005),
    stamp = ring(0.056, z);
  joinRings(face, [104, 1, 2], ring(0.078, z - 0.033), lip, false);
  joinRings(face, [255, 18, 8], lip, stamp, false);
  capRing(face, [228, 3, 5], stamp, [x, y, z]);
  for (const s of [-1, 1]) {
    const tip: Point = [x, y + s * 0.047, z + 0.002];
    for (const side of [-1, 1]) {
      face(
        s * side > 0 ? [88, 1, 2] : [255, 54, 6],
        [x, y, z + 0.003],
        tip,
        [x + side * 0.011, y + s * 0.011, z + 0.003],
        [x + side * 0.041, y, z + 0.002],
      );
    }
  }
};

const seedPotatoes = (face: Face) => {
  const violet: RGB = [92, 9, 204],
    lilac: RGB = [171, 49, 255],
    russet: RGB = [149, 61, 19],
    ochre: RGB = [211, 105, 39],
    shoot: RGB = [134, 203, 54];
  // Two slats on each long face, with the packing visible through the gaps.
  plank(face, rope, 0, 0, 0, 0.484, 0.19, 0.286);
  for (const s of [-1, 1]) {
    plank(face, timber, s * 0.256, 0, 0, 0.028, 0.228, 0.34);
    plank(face, timber, 0, 0, s * 0.156, 0.484, 0.092, 0.026);
    plank(face, cut, 0, 0.109, s * 0.156, 0.484, 0.103, 0.026);
    for (const y of [0.049, 0.194]) {
      const x = s * 0.221;
      face(
        iron,
        [x, y - 0.008, 0.17],
        [x + 0.008, y, 0.17],
        [x, y + 0.008, 0.17],
        [x - 0.008, y, 0.17],
      );
    }
  }
  // The merchant ties the violet cord on the front slat.
  plank(face, violet, 0, 0.142, 0, 0.56, 0.033, 0.358);
  turn(face, 0.038, 0.185, 6, [
    [0.119, 0.017, violet],
    [0.145, 0.04, violet],
    [0.181, 0.035, lilac],
    [0.198, 0, violet],
  ]);
  for (const s of [-1, 1]) {
    const x = 0.038 + s * 0.076;
    face(
      violet,
      [0.038, 0.16, 0.19],
      [x, 0.08, 0.204],
      [x - s * 0.031, 0.05, 0.208],
      [0.038, 0.12, 0.19],
    );
    face(
      lilac,
      [x, 0.08, 0.204],
      [x + s * 0.009, 0.031, 0.222],
      [x - s * 0.031, 0.05, 0.208],
    );
  }

  // Tilt the tubers against their neighbours, leaving two sprouting on top.
  for (const [x, y, z, tilt, skin, sprout] of [
    [-0.16, 0.22, -0.07, 0.2, ochre, 0],
    [0, 0.225, -0.075, -0.3, russet, 0],
    [0.16, 0.22, -0.068, 0.1, ochre, 0],
    [-0.16, 0.223, 0.064, -0.23, russet, 0],
    [0, 0.215, 0.071, 0.2, ochre, 0],
    [0.16, 0.22, 0.067, -0.27, russet, 0],
    [-0.086, 0.314, -0.046, 0.21, russet, -1],
    [0.082, 0.317, 0.043, -0.26, ochre, 1],
  ] as const) {
    const p = (u: number, v: number, w: number): Point => [
      x + u,
      y + v + tilt * u,
      z + w + tilt * u,
    ];
    const ring = (v: number, r: number) =>
      Array.from({ length: 7 }, (_, i) => {
        const a = (i * Math.PI * 2) / 7;
        return p(0.083 * r * Math.sin(a), v, 0.067 * r * Math.cos(a));
      });
    const base = ring(-0.044, 0.74),
      waist = ring(0, 1),
      shoulder = ring(0.046, 0.75);
    if (sprout) capRing(face, timber, base, p(0, -0.068, 0));
    joinRings(face, skin, base, waist, false);
    joinRings(face, skin, waist, shoulder, false);
    capRing(face, skin, shoulder, p(0.011, 0.067, 0));
    // Dark eyes sit on the sloping facets of the skin.
    const eye = (u: number, v: number) =>
      p(u, v, 0.069 - 0.389 * Math.abs(u) - 0.364 * v);
    const side = tilt < 0 ? 1 : -1;
    for (const [a, b, r] of [
      [-0.028, 0.018, 0.007],
      [0.013, 0.034, 0.005],
      [0.035, 0.009, 0.009],
    ] as const) {
      const u = side * a,
        v = b + tilt * 0.01;
      face(rope, eye(u - r, v), eye(u, v + r), eye(u + r, v), eye(u, v - r * 0.65));
    }
    if (!sprout) continue;
    const tip = x + sprout * 0.024,
      h = y + (sprout < 0 ? 0.14 : 0.104);
    turn(face, x, z, 5, [
      [y + 0.055, 0.014, straw],
      [h, 0.012, [221, 225, 118], tip],
      [h + 0.041, 0, shoot, tip],
    ]);
    for (const s of [-1, 1]) {
      face(
        sprout === s ? [87, 173, 32] : shoot,
        [tip, h - 0.002, z],
        [tip + s * 0.029, h + 0.046, z - 0.018],
        [tip + s * 0.065, h + (s === sprout ? 0.032 : 0.065), z],
        [tip + s * 0.031, h + 0.013, z + 0.025],
      );
    }
  }
};

/** A loose stone sits back from the lip of the course below it. */
const grainWall = (face: Face, hasBox: boolean) => {
  const slate: RGB = [51, 56, 58],
    granite: RGB = [87, 85, 76],
    mortar: RGB = [14, 15, 17],
    linen: RGB = [209, 146, 73],
    rice: RGB = [252, 235, 185];
  const block = (
    left: number,
    right: number,
    base: number,
    top: number,
    z: number,
    colour: RGB,
    rear = -0.15,
  ) => {
    const rim = (depth: number, d: number): [Point, Point, Point, Point] => [
      [left + d, base + d, depth],
      [right - d, base + 0.7 * d, depth],
      [right - d, top - d, depth],
      [left + 0.6 * d, top - 0.7 * d, depth],
    ];
    const front = rim(z, 0.018),
      edge = rim(z - 0.014, 0.002),
      back = rim(rear, 0.002);
    face(colour, ...front);
    joinRings(face, colour, front, edge, false);
    joinRings(face, colour, edge, back, false);
    face(slate, ...back);
  };
  plank(face, mortar, 0, 0, -0.09, 0.59, 0.5, 0.066);
  block(-0.31, -0.116, 0, 0.148, 0.01, slate);
  block(-0.116, 0.095, 0, 0.148, 0.017, granite);
  block(0.095, 0.314, 0, 0.148, 0.008, slate);
  block(-0.315, 0.036, 0.148, 0.31, 0, granite);
  block(0.036, 0.307, 0.148, 0.31, 0.006, slate);
  block(-0.307, -0.139, 0.31, 0.554, 0.008, slate);
  block(-0.13, 0.12, 0.31, 0.512, -0.043, granite);
  block(0.144, 0.309, 0.31, 0.567, 0, granite);
  block(-0.133, 0.132, 0.249, 0.312, 0.192, slate, -0.026);
  face(granite, [-0.29, 0.49, 0.009], [-0.257, 0.54, 0.009], [-0.234, 0.537, 0.009]);
  face(slate, [0.2, 0.545, 0.001], [0.218, 0.55, 0.001], [0.243, 0.475, 0.001]);
  face(slate, [0.243, 0.475, 0.001], [0.234, 0.484, 0.001], [0.207, 0.432, 0.001]);

  // The left sack is cinched shut. The right one has its rim folded over the rice.
  for (const x of [-0.232, 0.232]) {
    turn(face, x, 0.117, 8, [
      [0, 0.076, cut],
      [0.035, 0.102, straw],
      [0.087, 0.108, linen],
      [0.103, 0.108, bark],
      [0.21, 0.102, linen],
    ]);
  }
  turn(face, -0.232, 0.117, 8, [
    [0.21, 0.102, linen],
    [0.27, 0.084, linen],
    [0.316, 0.028, straw, -0.244],
    [0.336, 0.026, rope, -0.244],
    [0.38, 0.055, linen, -0.259],
    [0.365, 0, cut, -0.259],
  ]);
  turn(face, 0.232, 0.117, 8, [
    [0.21, 0.102, linen],
    [0.223, 0.109, cut],
    [0.251, 0.109, straw],
    [0.254, 0.094, linen],
    [0.24, 0.09, bark],
    [0.265, 0.053, rice],
    [0.272, 0, rice],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      x = 0.232 + 0.052 * Math.sin(a),
      z = 0.117 + 0.052 * Math.cos(a);
    face(
      straw,
      [x - 0.012, 0.266, z],
      [x, 0.269, z - 0.005],
      [x + 0.012, 0.266, z],
      [x, 0.269, z + 0.005],
    );
  }
  if (!hasBox) return;
  // The folded corner projects from the gap to the right of the loose block.
  const fold: Point = [0.091, 0.518, 0.004],
    tip: Point = [0.023, 0.478, 0.019];
  face([255, 253, 232], tip, fold, [0.135, 0.487, -0.059], [0.134, 0.414, -0.057]);
  face([205, 178, 122], tip, fold, [0.05, 0.456, 0.019]);
  plank(face, crate, 0, 0.31, 0.084, 0.218, 0.091, 0.145);
  plank(face, rope, 0, 0.401, 0.084, 0.223, 0.009, 0.15);
  plank(face, bark, 0, 0.41, 0.084, 0.223, 0.032, 0.15);
  for (const x of [-0.076, 0.076])
    plank(face, brass, x, 0.31, 0.084, 0.017, 0.136, 0.157);
  plank(face, brass, 0, 0.369, 0.162, 0.036, 0.049, 0.013);
  plank(face, iron, 0, 0.382, 0.17, 0.009, 0.015, 0.005);
};

/** Both shutters fold against the jambs when the pass office opens. */
const passWindow = (face: Face, open: boolean) => {
  const slate: RGB = [52, 59, 64],
    roof: RGB = [5, 28, 33],
    glaze: RGB = [12, 57, 57],
    cedar: RGB = [183, 85, 25];
  // Keep the inlaid boards and screen lattice flush with their backing.
  const panel = (colour: RGB, x: number, y: number, z: number, w: number, h: number) =>
    face(colour, [x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z]);
  const stone: Face = (colour, a, b, c, d) => face(colour, a, b, c, d, "stone");
  plank(stone, slate, 0, 0, -0.035, 1.38, 0.34, 0.62);
  plank(face, [83, 87, 86], 0, 0.34, -0.035, 1.43, 0.05, 0.67);
  plank(face, crate, 0, 0.39, -0.045, 1.32, 0.39, 0.54);
  for (let i = -4; i <= 4; i++)
    panel(i % 2 ? bark : timber, i * 0.123 - 0.059, 0.43, 0.228, 0.118, 0.3);
  plank(face, bark, 0, 0.76, 0.05, 1.5, 0.07, 0.8);
  plank(face, cedar, 0, 0.83, 0.05, 1.52, 0.026, 0.82);
  plank(face, crate, 0, 0.856, -0.3, 1.26, 0.78, 0.052);
  plank(face, bark, 0, 1.585, -0.045, 1.48, 0.115, 0.65);
  plank(face, crate, 0, 1.7, 0, 1.56, 0.042, 0.71);
  for (const s of [-1, 1]) {
    const x = s * 0.62;
    plank(face, bark, x, 0.39, -0.057, 0.114, 1.21, 0.536);
    plank(face, timber, x, 0.39, 0.201, 0.134, 1.21, 0.1);
    for (const y of [0.39, 1.49]) {
      plank(face, iron, x, y, 0.201, 0.146, 0.094, 0.11);
      plank(face, brass, x, y + 0.03, 0.201, 0.15, 0.027, 0.116);
    }

    // The tiles flare at the eaves and narrow towards the ridge.
    const tile = (u: number, t: number, lift = 0): Point => [
      u * (0.85 - 0.31 * t),
      1.77 + 0.24 * t ** 1.5 + 0.065 * u ** 4 * (1 - t) + lift,
      s * 0.475 * (1 - t),
    ];
    for (let i = 0; i < 10; i++) {
      const a = i / 5 - 1,
        b = a + 0.2;
      const clay = i % 2 ? roof : glaze;
      face(iron, tile(a, 0), tile(b, 0), tile(b, 0, -0.05), tile(a, 0, -0.05));
      face(
        brass,
        tile(a, 0, -0.05),
        tile(b, 0, -0.05),
        tile(b, 0, -0.063),
        tile(a, 0, -0.063),
      );
      face(
        crate,
        tile(a, 0, -0.063),
        tile(b, 0, -0.063),
        [b * 0.76, 1.72, s * 0.34],
        [a * 0.76, 1.72, s * 0.34],
      );
      for (const [low, high] of [
        [0, 0.42],
        [0.42, 1],
      ] as const) {
        face(clay, tile(a, low), tile(b, low), tile(b, high), tile(a, high));
        face(
          glaze,
          tile(a, low),
          tile(a + 0.025, low, 0.018),
          tile(a + 0.025, high, 0.018),
          tile(a, high),
        );
        face(
          roof,
          tile(a + 0.025, low, 0.018),
          tile(a + 0.05, low),
          tile(a + 0.05, high),
          tile(a + 0.025, high, 0.018),
        );
      }
    }
    for (const end of [-1, 1]) {
      const hip: Point = [end * 0.85, 1.776, 0];
      face(roof, hip, tile(end, 0), tile(end, 0.42));
      face(glaze, hip, tile(end, 0.42), tile(end, 1));
      face(iron, hip, tile(end, 0), tile(end, 0, -0.063), [end * 0.85, 1.71, 0]);
      face(
        crate,
        [end * 0.85, 1.71, 0],
        tile(end, 0, -0.063),
        [end * 0.76, 1.72, s * 0.34],
        [end * 0.76, 1.72, 0],
      );
    }
  }
  plank(face, roof, 0, 1.99, 0, 1.21, 0.07, 0.115);
  for (const x of [-0.56, 0.56]) plank(face, brass, x, 1.982, 0, 0.033, 0.098, 0.122);

  // Leave a sightline through the horizontal gap to the bar inside the window.
  for (const s of [-1, 1]) {
    const width = open ? 0.126 : 0.545;
    const x = s * (0.555 - width / 2);
    for (const y of [0.856, 1.302]) {
      plank(face, crate, x, y, 0.095, width, 0.284, 0.056);
      const boards = open ? 1 : 4;
      for (let i = 0; i < boards; i++) {
        const w = width / boards;
        panel(i % 2 ? timber : cut, x - width / 2 + i * w, y, 0.126, w - 0.007, 0.284);
      }
      const strap = y < 1 ? 0.916 : 1.455;
      plank(face, bark, x, strap, 0.14, width, 0.064, 0.042);
      for (const edge of [-1, 1])
        panel(
          brass,
          x + edge * (width / 2 - 0.032) - 0.013,
          strap + 0.014,
          0.164,
          0.026,
          0.036,
        );
    }
    plank(face, bark, s * 0.534, 0.856, 0.126, 0.044, 0.73, 0.04);
  }
  if (!open) {
    plank(face, lacquer, 0, 1.16, 0, 1.15, 0.104, 0.094);
    for (const x of [-0.362, -0.09, 0.09, 0.362])
      plank(face, brass, x, 1.151, 0, 0.046, 0.122, 0.112);
    return;
  }

  // A warm paper screen behind the counter shares the lantern's light.
  face(
    straw,
    [-0.54, 0.86, -0.27],
    [0.54, 0.86, -0.27],
    [0.54, 1.59, -0.27],
    [-0.54, 1.59, -0.27],
    "paper",
  );
  for (const x of [-0.37, -0.185, 0, 0.185, 0.37])
    panel(bark, x - 0.009, 0.856, -0.265, 0.018, 0.74);
  for (const y of [1.045, 1.23, 1.415]) panel(bark, -0.54, y, -0.261, 1.08, 0.02);

  // The open register slopes towards the road, with a bookmark over the sill.
  openRegister(face, -0.08, 0.856, 0.44, 1);
  face(
    lacquer,
    [-0.097, 0.888, 0.466],
    [-0.063, 0.888, 0.466],
    [-0.063, 0.915, 0.36],
    [-0.097, 0.915, 0.36],
  );
  face(
    lacquer,
    [-0.097, 0.888, 0.466],
    [-0.063, 0.888, 0.466],
    [-0.066, 0.708, 0.473],
    [-0.1, 0.733, 0.473],
  );
};

/** A sloping writing board keeps the clerk’s open ledger facing the road. */
const auditDesk = (face: Face) => {
  const walnut: RGB = [29, 8, 4],
    mahogany: RGB = [68, 17, 7];
  for (const s of [-1, 1]) {
    const x = s * 0.404;
    plank(face, walnut, x, 0, 0, 0.113, 0.05, 0.58);
    plank(face, mahogany, x, 0.05, 0.18, 0.078, 0.545, 0.082);
    plank(face, mahogany, x, 0.05, -0.18, 0.078, 0.815, 0.082);
    plank(face, brass, s * 0.071, 0.473, 0.254, 0.03, 0.04, 0.049);
  }
  plank(face, walnut, 0, 0.18, -0.18, 0.933, 0.068, 0.056);
  plank(face, walnut, 0, 0.416, 0.053, 0.752, 0.142, 0.34);
  plank(face, mahogany, 0, 0.436, 0.23, 0.672, 0.103, 0.028);
  plank(face, brass, 0, 0.48, 0.28, 0.172, 0.024, 0.024);
  const p = ([x, y, z]: Point): Point => [
    x,
    0.78 + 0.8 * (y - 0.065) - 0.6 * z,
    0.6 * (y - 0.065) + 0.8 * z,
  ];
  const desk: Face = (colour, a, b, c, d) => face(colour, p(a), p(b), p(c), d && p(d));
  plank(desk, walnut, 0, 0.001, 0, 1.08, 0.064, 0.712);
  plank(desk, mahogany, 0, 0.065, 0.334, 1.08, 0.05, 0.045);
  openRegister(desk, 0, 0.065, 0.29, 2, "audit");
};

const openRegister = (
  face: Face,
  x: number,
  y: number,
  z: number,
  scale: number,
  style: "plain" | "autumn" | "audit" = "plain",
) => {
  const paper: RGB = [255, 237, 177],
    audit = style === "audit",
    slope = audit ? 0 : style === "autumn" ? 0.56 : 0.23;
  plank(
    face,
    audit ? [6, 12, 24] : lacquer,
    x,
    y,
    z - 0.144 * scale,
    0.45 * scale,
    0.024 * scale,
    0.306 * scale,
  );
  for (const s of [-1, 1]) {
    const base = (u: number, v: number): Point => [
      x + s * u * scale,
      y + 0.024 * scale,
      z - v * scale,
    ];
    const page = (u: number, v: number, lift = 0): Point => [
      x + s * u * scale,
      y + scale * (0.035 + 0.12 * u + slope * v + lift),
      z - v * scale,
    ];
    face(paper, page(0, 0), page(0.21, 0), page(0.21, 0.286), page(0, 0.286));
    face(straw, page(0, 0), page(0.21, 0), base(0.21, 0), base(0, 0));
    face(cut, page(0.21, 0), page(0.21, 0.286), base(0.21, 0.286), base(0.21, 0));
    if (style !== "plain")
      face(straw, base(0, 0.286), base(0.21, 0.286), page(0.21, 0.286), page(0, 0.286));
    if (style === "autumn" && s > 0) {
      // The lobes of the maple stamp meet at the base of its stem.
      const centre = page(0.105, 0.111, 0.003);
      for (const side of [-1, 1]) {
        const leaf = (u: number, v: number) => page(0.105 + u * side, v, 0.003);
        const orange: RGB = side > 0 ? [244, 38, 2] : [255, 75, 4];
        face(orange, centre, leaf(0, 0.248), leaf(0.025, 0.169));
        face(
          lacquer,
          centre,
          leaf(0.025, 0.169),
          leaf(0.079, 0.207),
          leaf(0.051, 0.135),
        );
        face(
          orange,
          centre,
          leaf(0.051, 0.135),
          leaf(0.096, 0.134),
          leaf(0.041, 0.087),
        );
      }
      face(
        lacquer,
        page(0.1, 0.112, 0.004),
        page(0.11, 0.112, 0.004),
        page(0.101, 0.041, 0.004),
        page(0.089, 0.041, 0.004),
      );
      continue;
    }
    const seals = audit && s > 0,
      margin = seals ? 0.059 : 0.034;
    if (audit)
      face(
        iron,
        page(0, 0, 0.001),
        page(0.003, 0, 0.001),
        page(0.003, 0.286, 0.001),
        page(0, 0.286, 0.001),
      );
    for (let i = 0; i < 5; i++) {
      const v = 0.055 + 0.042 * i;
      const stroke = (start: number, end: number) =>
        face(
          iron,
          page(start, v, 0.002),
          page(end, v, 0.002),
          page(end, v + 0.009, 0.002),
          page(start, v + 0.009, 0.002),
        );
      if (audit) {
        stroke(margin, 0.102 + ((i + s + 3) % 3) * 0.016);
        stroke(0.151, i % 2 ? 0.17 : 0.183);
      } else stroke(margin, i % 2 ? 0.13 : 0.173);
      if (seals) {
        const stamp = (u: number, dv: number, lift = 0.002) =>
          page(0.031 + u, v + 0.004 + dv, lift);
        face(
          [228, 6, 1],
          stamp(-0.016, -0.016),
          stamp(0.016, -0.016),
          stamp(0.016, 0.016),
          stamp(-0.016, 0.016),
        );
        face(
          paper,
          stamp(-0.008, 0, 0.003),
          stamp(0, 0.008, 0.003),
          stamp(0.008, 0, 0.003),
          stamp(0, -0.008, 0.003),
        );
      }
    }
  }
};

const frontRing =
  (y: number, sides: number, x = 0) =>
  (r: number, z: number) =>
    Array.from({ length: sides }, (_, i): Point => {
      const angle = (2 * i * Math.PI) / sides;
      return [x + r * Math.cos(angle), y + r * Math.sin(angle), z];
    });

/** A lit index rests above a half-open drawer of tied rolls. */
const archiveFiles = (face: Face) => {
  const chestnut: RGB = [67, 17, 7],
    walnut: RGB = [29, 8, 4],
    bronze: RGB = [153, 64, 10],
    vellum: RGB = [255, 227, 154],
    cord: RGB = [221, 4, 2];
  plank(face, walnut, 0, 0, -0.09, 1, 0.092, 0.508);
  plank(face, walnut, 0, 0.092, -0.118, 0.928, 0.632, 0.446);
  plank(face, chestnut, 0, 0.105, 0.116, 0.838, 0.235, 0.067);
  for (const s of [-1, 1]) {
    const x = s * 0.458;
    plank(face, chestnut, x, 0.092, -0.09, 0.075, 0.632, 0.508);
    for (const y of [0.092, 0.65])
      plank(face, bronze, x, y, -0.09, 0.082, 0.074, 0.521);
    for (const h of [0.111, 0.318])
      plank(face, brass, s * 0.33, h, 0.151, 0.16, 0.014, 0.01);
    plank(face, walnut, s * 0.399, 0.35, 0.244, 0.036, 0.153, 0.3);
  }
  plank(face, walnut, 0, 0.35, 0.25, 0.79, 0.033, 0.29);
  plank(face, chestnut, 0, 0.346, 0.397, 0.846, 0.16, 0.049);
  // A black keyhole cuts into the brass escutcheon between the pulls.
  const disc = frontRing(0.426, 12);
  const lip = disc(0.069, 0.441);
  joinRings(face, bronze, disc(0.079, 0.42), lip, false);
  capRing(face, brass, lip, [0, 0.426, 0.441]);
  capRing(face, iron, disc(0.02, 0.443), [0, 0.426, 0.443]);
  face(
    iron,
    [-0.008, 0.417, 0.445],
    [0.008, 0.417, 0.445],
    [0.017, 0.378, 0.445],
    [-0.017, 0.378, 0.445],
  );
  for (const x of [-0.265, 0.265]) {
    for (const s of [-1, 1])
      plank(face, bronze, x + s * 0.071, 0.411, 0.435, 0.036, 0.045, 0.044);
    plank(face, brass, x, 0.403, 0.458, 0.176, 0.025, 0.025);
  }
  for (let i = -2; i <= 2; i++) {
    const top = 0.697 + i * 0.009 - (i % 2 ? 0.042 : 0);
    turn(face, i * 0.148, i % 2 ? 0.29 : 0.235, 8, [
      [0.383, 0.067, vellum],
      [0.538, 0.067, i % 2 ? vellum : straw],
      [0.585, 0.071, cord],
      [top, 0.064, vellum],
      [top, 0.033, straw],
      [top - 0.018, 0, bark],
    ]);
  }
  plank(face, walnut, 0, 0.724, -0.09, 1.08, 0.059, 0.548);
  plank(face, bronze, 0, 0.742, -0.09, 1.084, 0.012, 0.552);
  openRegister(face, -0.143, 0.783, 0.152, 1.44, "autumn");
  const p = ([x, y, z]: Point): Point => [
    0.353 + 0.62 * x,
    0.783 + 0.62 * y,
    0.62 * z - 0.071,
  ];
  lantern(
    (colour, a, b, c, d, wrap) => face(colour, p(a), p(b), p(c), d && p(d), wrap),
    "lantern",
  );
};

/** The uphill lid clears the mouth of a timber-lined chute. */
const coalChute = (face: Face) => {
  const coal: RGB = [3, 3, 6],
    sheen: RGB = [18, 19, 28],
    steel: RGB = [37, 40, 47],
    stud: RGB = [121, 127, 128];
  // The frame and its iron straps follow the same pitch as the boards.
  const pitch = (z: number) => 0.64 + 0.39 * z;
  const p = ([x, y, z]: Point): Point => [x, y + pitch(z), z];
  const lid: Face = (colour, a, b, c, d) => face(colour, p(a), p(b), p(c), d && p(d));
  plank(face, [1, 1, 2], 0, 0, -0.316, 0.948, pitch(-0.3), 0.032);
  plank(face, coal, 0, 0, -0.04, 0.932, 0.038, 0.548);
  for (let i = -3; i <= 3; i++)
    plank(lid, i % 2 ? timber : bark, i * 0.16, 0.001, 0, 0.158, 0.072, 0.696);
  plank(face, crate, 0, pitch(0.349) - 0.052, 0.312, 1.118, 0.054, 0.075);
  plank(face, steel, 0, 0.716, 0.347, 0.22, 0.133, 0.042);
  plank(face, stud, 0, 0.752, 0.389, 0.052, 0.054, 0.056);
  const hoop = frontRing(0.685, 10);
  joinRings(face, steel, hoop(0.106, 0.377), hoop(0.106, 0.41), false);
  joinRings(face, stud, hoop(0.106, 0.41), hoop(0.072, 0.41), false);
  joinRings(face, steel, hoop(0.072, 0.41), hoop(0.072, 0.377), false);
  for (const s of [-1, 1]) {
    const x = s * 0.466;
    for (const z of [-0.278, 0.247]) {
      plank(face, timber, x, 0, z, 0.115, pitch(z + 0.053), 0.106);
      plank(face, steel, x, 0, z, 0.135, 0.128, 0.123);
    }
    for (let i = 0; i < 4; i++) {
      const z = i * 0.109 - 0.183;
      plank(face, i % 2 ? bark : crate, x, 0, z, 0.089, pitch(z + 0.055), 0.109);
    }
    plank(lid, steel, x, 0.062, 0, 0.115, 0.043, 0.71);
    plank(face, steel, x, 0.544, 0.307, 0.122, 0.177, 0.032);
    plank(face, steel, x, 0.721, 0.338, 0.122, 0.159, 0.042);
    for (const y of [0.062, 0.601, 0.805]) {
      const z = y < 0.1 ? 0.311 : y < 0.7 ? 0.325 : 0.361;
      face(
        stud,
        [x - 0.028, y, z],
        [x, y + 0.028, z],
        [x + 0.028, y, z],
        [x, y - 0.028, z],
      );
    }
    for (const z of [-0.26, 0, 0.26])
      lid(
        stud,
        [x - 0.027, 0.107, z],
        [x, 0.107, z + 0.027],
        [x + 0.027, 0.107, z],
        [x, 0.107, z - 0.027],
      );
  }
  stoneChips(face, coal, sheen, 0.108, 1.8, 1.42);
  stoneChips(face, coal, sheen, 0.032, 2.26, 1.12);
};

/** The drop side opens independently of the nailed battens across the lid. */
const letterCrate = (face: Face) => {
  const cedar: RGB = [176, 90, 31],
    steel: RGB = [58, 60, 67],
    shadow: RGB = [15, 6, 3];
  plank(face, crate, 0, 0.058, -0.2, 1.032, 0.128, 0.62);
  plank(face, shadow, 0, 0.186, -0.32, 0.86, 0.56, 0.354);
  plank(face, bark, 0, 0.746, -0.2, 1.04, 0.092, 0.64);
  for (let i = 0; i < 4; i++)
    plank(face, i % 2 ? cedar : cut, 0, 0.838, 0.04 - i * 0.16, 1.04, 0.064, 0.154);
  const drop = ([x, y, z]: Point): Point => [
    x,
    0.18 + 0.968 * (y - 0.045) - 0.25 * z,
    0.11 + 0.25 * (y - 0.045) + 0.968 * z,
  ];
  const panel: Face = (rgb, a, b, c, d) =>
    face(rgb, drop(a), drop(b), drop(c), d && drop(d));
  for (let i = 0; i < 3; i++)
    plank(panel, i % 2 ? cut : timber, 0, 0.001, 0.091 + i * 0.182, 0.83, 0.044, 0.178);
  for (const s of [-1, 1]) {
    const x = s * 0.468;
    plank(face, bark, s * 0.405, 0, -0.2, 0.11, 0.058, 0.608);
    plank(face, timber, x, 0.186, -0.2, 0.092, 0.56, 0.616);
    face(
      cut,
      [s * 0.515, 0.186, -0.508],
      [s * 0.515, 0.186, 0.108],
      [s * 0.515, 0.746, 0.108],
      [s * 0.515, 0.746, -0.508],
      "crate",
    );
    plank(face, timber, s * 0.405, 0.902, -0.2, 0.115, 0.051, 0.64);
    for (const z of [-0.446, -0.2, 0.046])
      turn(face, s * 0.405, z, 8, [
        [0.953, 0.034, iron],
        [0.965, 0.029, iron],
        [0.966, 0, steel],
      ]);
    capRing(face, iron, frontRing(0.792, 8, x)(0.026, 0.121), [x, 0.792, 0.127]);
    // The pair of short iron straps bridges the joint at the sill.
    const hinge = s * 0.293;
    plank(panel, bark, hinge, 0.045, 0.316, 0.076, 0.031, 0.454);
    plank(panel, iron, hinge, 0.045, 0.054, 0.079, 0.016, 0.105);
    plank(face, steel, hinge, 0.164, 0.119, 0.116, 0.043, 0.044);
  }
  // Lean the letter against the dark back so the folds face the approach.
  const p = ([x, y, z]: Point): Point => [
    x,
    0.191 + 0.9 * y + 0.436 * z,
    0.077 - 0.436 * y + 0.9 * z,
  ];
  const paper: Face = (rgb, a, b, c, d) => face(rgb, p(a), p(b), p(c), d && p(d));
  const ivory: RGB = [255, 242, 195];
  plank(paper, [213, 162, 85], 0, 0.001, 0, 0.676, 0.487, 0.025);
  for (const s of [-1, 1]) {
    paper(
      ivory,
      [s * 0.338, 0.018, 0.014],
      [s * 0.338, 0.488, 0.014],
      [0, 0.229, 0.014],
    );
  }
  paper(
    [245, 212, 145],
    [-0.338, 0.001, 0.016],
    [0.338, 0.001, 0.016],
    [0, 0.225, 0.016],
  );
  paper([98, 48, 16], [-0.338, 0.488, 0.018], [0.338, 0.488, 0.018], [0, 0.188, 0.018]);
  paper(ivory, [-0.338, 0.488, 0.02], [0.338, 0.488, 0.02], [0, 0.214, 0.02]);
  waxSeal(paper, 0, 0.226, 0.045);
};

const sealedCargo = (face: Face) => {
  const cedar: RGB = [190, 101, 38],
    cord: RGB = [8, 5, 6],
    twist: RGB = [34, 20, 15];
  // The runners leave room for the return of the rope under the crate.
  plank(face, crate, 0, 0.036, 0, 0.546, 0.475, 0.332);
  for (let i = 0; i < 4; i++) {
    const wood = i % 2 ? cedar : cut;
    plank(face, wood, 0, 0.092 + i * 0.09, 0, 0.448, 0.085, 0.342);
    plank(face, wood, 0, 0.514, 0.135 - i * 0.09, 0.564, 0.032, 0.087);
  }
  for (const s of [-1, 1]) {
    const x = s * 0.247;
    plank(face, bark, x, 0, 0, 0.068, 0.036, 0.35);
    plank(face, timber, x, 0.092, 0, 0.07, 0.36, 0.36);
    face(
      cut,
      [s * 0.283, 0.092, -0.18],
      [s * 0.283, 0.092, 0.18],
      [s * 0.283, 0.452, 0.18],
      [s * 0.283, 0.452, -0.18],
      "crate",
    );
    for (const y of [0.031, 0.45]) {
      plank(face, iron, x, y, 0, 0.082, 0.068, 0.368);
      for (const z of [-0.185, 0.185]) {
        face(
          brass,
          [x, y + 0.016, z],
          [x + 0.018, y + 0.034, z],
          [x, y + 0.052, z],
          [x - 0.018, y + 0.034, z],
        );
      }
    }
  }
  for (const y of [0.032, 0.452]) plank(face, timber, 0, y, 0, 0.562, 0.062, 0.36);

  // Two taut loops meet beneath the wax. Carry the twist over the lid.
  plank(face, cord, 0, 0.362, 0, 0.6, 0.032, 0.384);
  plank(face, cord, 0.105, 0.016, 0, 0.032, 0.546, 0.406);
  for (let i = 0; i < 14; i++) {
    const x = -0.29 + i * 0.042,
      y = 0.023 + i * 0.039,
      z = -0.199 + i * 0.028;
    face(
      twist,
      [x, 0.363, 0.193],
      [x + 0.02, 0.393, 0.193],
      [x + 0.032, 0.393, 0.193],
      [x + 0.012, 0.363, 0.193],
    );
    face(
      twist,
      [0.09, y, 0.204],
      [0.12, y + 0.018, 0.204],
      [0.12, y + 0.03, 0.204],
      [0.09, y + 0.012, 0.204],
    );
    face(
      twist,
      [0.09, 0.563, z],
      [0.12, 0.563, z + 0.015],
      [0.12, 0.563, z + 0.024],
      [0.09, 0.563, z + 0.009],
    );
  }
  // The same lightning mark is branded into the boards and pressed into the wax.
  const bolt = (colour: RGB, x: number, y: number, z: number, r: number) => {
    const p = (a: number, b: number): Point => [x + a * r, y + b * r, z];
    const left = p(-0.74, -0.13),
      right = p(0.74, 0.13),
      upper = p(0.09, 0.13),
      lower = p(-0.09, -0.13);
    face(colour, p(0.58, 1), left, upper);
    face(colour, left, lower, right, upper);
    face(colour, lower, p(-0.58, -1), right);
  };
  bolt([6, 3, 3], -0.101, 0.225, 0.173, 0.112);
  const ring = (radius: number, z: number) =>
    Array.from({ length: 20 }, (_, i): Point => {
      const a = (i * Math.PI) / 10;
      const r = radius * (1 + 0.04 * Math.sin(7 * a));
      return [0.105 + r * Math.cos(a), 0.378 + r * Math.sin(a), z];
    });
  const outer = ring(0.104, 0.212),
    lip = ring(0.094, 0.236),
    stamp = ring(0.074, 0.227);
  joinRings(face, [104, 2, 1], ring(0.098, 0.17), outer, false);
  joinRings(face, [246, 8, 2], outer, lip, false);
  joinRings(face, [255, 31, 5], lip, stamp, false);
  joinRings(face, [226, 4, 2], stamp, ring(0, 0.227), true);
  bolt([82, 1, 1], 0.105, 0.378, 0.229, 0.059);
};

const capRing = (face: Face, colour: RGB, rim: Point[], centre: Point) =>
  joinRings(
    face,
    colour,
    rim,
    rim.map(() => centre),
    true,
  );

const surfaceVeins =
  (
    face: Face,
    point: (x: number, y: number, lift: number) => Point,
    layers: [scale: number, lift: number, colour: RGB][],
  ) =>
  (path: [x: number, y: number, width: number][]) => {
    for (const [scale, lift, colour] of layers) {
      for (const [i, [x, y, width]] of path.entries()) {
        const next = path[i + 1];
        if (!next) break;
        const [u, v, w] = next;
        face(
          colour,
          point(x - width * scale, y, lift),
          point(u - w * scale, v, lift),
          w ? point(u + w * scale, v, lift) : point(x + width * scale, y, lift),
          w && width ? point(x + width * scale, y, lift) : undefined,
        );
      }
    }
  };

const stoneChips = (
  face: Face,
  basalt: RGB,
  ash: RGB,
  offset = 0,
  scale = 1,
  spread = 1,
) => {
  for (const [side, depth, radius] of [
    [-0.233, 0.161, 0.081],
    [-0.13, 0.203, 0.039],
    [0.007, 0.114, 0.073],
    [0.088, 0.148, 0.035],
    [0.23, 0.017, 0.087],
    [0.164, 0.073, 0.053],
  ] as const) {
    const x = side * spread,
      z = depth * spread + offset,
      size = radius * scale;
    const base = Array.from({ length: 5 }, (_, i): Point => {
      const angle = x * 19 + (2 * Math.PI * i) / 5;
      return [x + size * Math.cos(angle), 0, z + size * Math.sin(angle)];
    });
    const top = base.map(
      ([u, , v], i): Point => [
        x + 0.78 * (u - x),
        size * (i % 2 ? 0.46 : 0.68),
        z + 0.71 * (v - z),
      ],
    );
    joinRings(face, basalt, base, top, false);
    capRing(face, ash, top, [x, size, z]);
  }
};

/** A second strip on the same crosspiece calls the stretcher crew forward. */
const raidStone = (face: Face, safe: boolean) => {
  const basalt: RGB = [17, 15, 23],
    ash: RGB = [50, 45, 54],
    char: RGB = [5, 3, 9];
  // The strike runs down the sloping fracture plane between the chipped edges.
  const rock = (x: number, y: number, lift = 0): Point => [
    x,
    y,
    0.134 - 0.22 * y - 0.18 * x + lift,
  ];
  const rim = [
    rock(-0.283, 0),
    rock(-0.016, 0),
    rock(0.029, 0.131),
    rock(0.018, 0.327),
    rock(-0.031, 0.432),
    rock(-0.115, 0.406),
    rock(-0.19, 0.54),
    rock(-0.27, 0.492),
    rock(-0.299, 0.345),
    rock(-0.285, 0.229),
  ];
  const shoulder = rim.map(
    ([x, y, z], i): Point => [x * 1.17 + 0.023, y * (i % 2 ? 1.05 : 1.1), z - 0.051],
  );
  const back = rim.map(([x, y], i): Point => [x, y * 0.92, i % 2 ? -0.17 : -0.141]);
  capRing(face, basalt, rim, rock(-0.14, 0.235));
  joinRings(face, ash, rim, shoulder, false);
  joinRings(face, basalt, shoulder, back, false);
  capRing(face, char, back, [-0.14, 0.235, -0.17]);

  // Taper the bright vein and its scorched margins together at each fork.
  const fissure = surfaceVeins(face, rock, [
    [2.4, 0.001, char],
    [1, 0.002, [91, 4, 246]],
    [0.4, 0.003, [196, 81, 255]],
  ]);
  fissure([
    [-0.19, 0.54, 0],
    [-0.154, 0.389, 0.014],
    [-0.207, 0.329, 0.019],
    [-0.172, 0.314, 0.011],
    [-0.114, 0.253, 0.016],
    [-0.16, 0.218, 0.014],
    [-0.11, 0.155, 0.008],
    [-0.119, 0.124, 0.007],
    [-0.076, 0.043, 0],
  ]);
  fissure([
    [-0.154, 0.389, 0.008],
    [-0.228, 0.418, 0.007],
    [-0.264, 0.473, 0],
  ]);
  fissure([
    [-0.114, 0.253, 0.009],
    [-0.061, 0.314, 0.01],
    [-0.04, 0.303, 0.007],
    [0.003, 0.347, 0],
  ]);
  fissure([
    [-0.16, 0.218, 0.009],
    [-0.244, 0.174, 0.011],
    [-0.277, 0.089, 0],
  ]);
  fissure([
    [-0.061, 0.314, 0.006],
    [-0.069, 0.363, 0.004],
    [-0.102, 0.403, 0],
  ]);
  fissure([
    [-0.11, 0.155, 0.006],
    [-0.06, 0.121, 0.005],
    [-0.023, 0.124, 0],
  ]);
  stoneChips(face, basalt, ash);

  plank(face, bark, 0.185, 0, 0.013, 0.051, 0.626, 0.05);
  plank(face, cut, 0.185, 0.533, 0.055, 0.31, 0.045, 0.044);
  for (const s of [-1, 1]) {
    const z = 0.083 + s * 0.004,
      x = 0.185 + s * 0.026,
      u = 0.185 - s * 0.026;
    face(
      straw,
      [x - 0.008, 0.53, z],
      [x + 0.008, 0.53, z],
      [u + 0.008, 0.581, z],
      [u - 0.008, 0.581, z],
    );
    face(
      straw,
      [u - 0.008, 0.581, z],
      [u + 0.008, 0.581, z],
      [u + 0.008, 0.581, -0.01],
      [u - 0.008, 0.581, -0.01],
    );
  }
  // Loop each strip over the rail, gather it, then open a fold down to a torn hem.
  const strip = (x: number, hem: number) => {
    const ivory: RGB = [255, 249, 218],
      shade: RGB = [181, 190, 202],
      edge: RGB = [68, 61, 64];
    let last: Point[] = [];
    for (const [offset, y, z, w] of [
      [0, 0.533, 0.026, 0.032],
      [0, 0.586, 0.026, 0.038],
      [0, 0.586, 0.082, 0.038],
      [0, 0.517, 0.089, 0.026],
      [0.014, 0.463, 0.107, 0.048],
      [0.033, 0.374, 0.122, 0.051],
      [0.028, 0.297, 0.105, 0.051],
      [0.012, 0.246, 0.076, 0.05],
      [0.032, hem, 0.092, 0.052],
    ] as const) {
      const row = [-1, -0.88, 0.26, 0.87, 1].map(
        (t, i): Point => [
          x + offset + t * w,
          y + (y === hem ? (i === 2 ? 0.047 : t * 0.014) : 0),
          z + (i === 2 ? 0.014 : 0),
        ],
      );
      for (const [i, colour] of [edge, ivory, shade, edge].entries()) {
        const a = last[i],
          b = last[i + 1],
          c = row[i + 1];
        if (a && b && c) face(colour, a, b, c, row[i]);
      }
      last = row;
    }
  };
  strip(0.099, 0.177);
  if (safe) strip(0.265, 0.153);
};

/** The weight of the alarm bell pulls both spans down to the knot at its crown. */
const alarmBell = (
  face: Face,
  z: number,
  [left, knot, right]: [left: number, knot: number, right: number],
  sides: number,
) => {
  const red: RGB = [230, 6, 3],
    gold: RGB = [255, 202, 68];
  const cord = (x: number, y: number): Point[] => [
    [x, y - 0.013, z],
    [x, y, z - 0.013],
    [x, y + 0.013, z],
    [x, y, z + 0.013],
  ];
  for (const x of [left, right]) {
    joinRings(face, red, cord(x, 0.297), cord(knot, 0.249), false);
  }
  turn(face, knot, z, sides, [
    [0.052, 0.005, iron],
    [0.068, 0.023, brass],
    [0.085, 0.008, gold],
    [0.16, 0.009, iron],
    [0.128, 0.038, bark],
    [0.122, 0.073, bark],
    [0.129, 0.076, gold],
    [0.138, 0.071, brass],
    [0.144, 0.058, gold],
    [0.153, 0.056, bark],
    [0.189, 0.048, brass],
    [0.211, 0.03, gold],
    [0.216, 0.013, brass],
    [0.235, 0.012, lacquer],
    [0.245, 0.029, red],
    [0.26, 0.021, lacquer],
    [0.271, 0, red],
  ]);
};

/** The striped float stays moored when the sealed tube and its two lashings come free. */
const soundingBuoy = (face: Face, hasTube: boolean) => {
  const vermilion: RGB = [223, 7, 3],
    white: RGB = [255, 249, 220],
    patina: RGB = [13, 61, 55],
    bronze: RGB = [117, 61, 18],
    hemp: RGB = [211, 131, 46];
  // The staves flare across the waterline and meet the metal hoops at the shoulder.
  const rim = (i: number, y: number, r: number): Point => [
    r * Math.sin((i * Math.PI) / 6),
    y,
    r * Math.cos((i * Math.PI) / 6),
  ];
  for (let i = 0; i < 12; i++) {
    const j = i + 1;
    const board = (colour: RGB, y: number, r: number, h: number, w: number) =>
      face(colour, rim(i, y, r), rim(j, y, r), rim(j, h, w), rim(i, h, w));
    board(i % 2 ? bark : crate, 0, 0.361, 0.133, 0.446);
    board(i % 2 ? timber : cut, 0.133, 0.446, 0.235, 0.446);
    board(patina, 0.235, 0.446, 0.264, 0.449);
    board(i % 2 ? cut : timber, 0.264, 0.449, 0.322, 0.362);
    board(i % 2 ? cut : straw, 0.322, 0.362, 0.322, 0.222);
  }
  turn(face, 0, 0, 12, [
    [0.322, 0.246, iron],
    [0.358, 0.246, patina],
    [0.372, 0.219, bronze],
    [0.498, 0.198, vermilion],
    [0.639, 0.161, white],
    [0.781, 0.128, vermilion],
    [0.889, 0.118, white],
    [0.894, 0.139, bronze],
    [0.934, 0.139, patina],
    [0.957, 0.096, bronze],
    [0.957, 0, iron],
  ]);
  for (const [x, y, sides, outer, inner] of [
    [0, 1.048, 12, 0.138, 0.081],
    [0.417, 0.284, 8, 0.099, 0.056],
  ] as const) {
    const eye = frontRing(y, sides, x);
    joinRings(face, bronze, eye(outer, -0.035), eye(outer, 0.035), false);
    joinRings(face, patina, eye(inner, -0.035), eye(inner, 0.035), false);
    for (const z of [-0.035, 0.035])
      joinRings(face, patina, eye(outer, z), eye(inner, z), false);
  }

  // Keep the cross section normal to each line as it turns around the hardware.
  const layRope = (path: Point[], radius: number, twist = 0) => {
    const line = path.map(([x, y, z]) => new Vector3(x, y, z));
    const point = new Vector3();
    const tangent = new Vector3(),
      across = new Vector3(1, 0, 0),
      normal = new Vector3();
    let last: Point[] = [];
    for (const [i, p] of line.entries()) {
      tangent.subVectors(line[i + 1] ?? p, line[i - 1] ?? p).normalize();
      across.addScaledVector(tangent, -across.dot(tangent)).normalize();
      normal.crossVectors(tangent, across);
      const next = Array.from({ length: 5 }, (_, j): Point => {
        const a = (j * 2 * Math.PI) / 5 + i * twist;
        return point
          .copy(p)
          .addScaledVector(across, radius * Math.cos(a))
          .addScaledVector(normal, radius * Math.sin(a))
          .toArray();
      });
      joinRings(face, hemp, last, next, false);
      last = next;
    }
  };
  // Splice the hawser around the left side of the eye, clear of the seal.
  layRope(
    [
      [-0.561, 0.016, 0.151],
      [-0.505, 0.217, 0.142],
      [-0.416, 0.423, 0.122],
      [-0.292, 0.69, 0.096],
      [-0.197, 0.928, 0.054],
      [-0.162, 1.032, 0.064],
      [-0.107, 1.059, 0.084],
      [-0.052, 1.066, 0.061],
      [-0.04, 1.066, 0],
      [-0.052, 1.066, -0.07],
      [-0.122, 1.047, -0.087],
      [-0.167, 1.002, -0.059],
      [-0.202, 0.934, 0.049],
    ],
    0.039,
    0.36,
  );
  if (!hasTube) return;

  const indigo: RGB = [6, 12, 72];
  // The brass ferrules cap a lacquer cylinder. The seal bridges the right cap and body.
  const tube = (x: number, r: number) =>
    Array.from({ length: 10 }, (_, i): Point => {
      const a = (i * Math.PI) / 5;
      return [x, 0.404 + r * Math.sin(a), 0.326 + r * Math.cos(a)];
    });
  joinRings(face, indigo, tube(-0.253, 0.085), tube(0.253, 0.085), false);
  for (const s of [-1, 1]) {
    const lip = tube(s * 0.249, 0.097),
      end = tube(s * 0.325, 0.074);
    joinRings(face, brass, tube(s * 0.237, 0.085), lip, false);
    joinRings(face, bronze, lip, tube(s * 0.31, 0.097), false);
    joinRings(face, brass, tube(s * 0.31, 0.097), end, false);
    capRing(face, indigo, end, [s * 0.325, 0.404, 0.326]);
  }
  const seal = frontRing(0.404, 10, 0.226);
  const edge = seal(0.058, 0.444);
  joinRings(face, lacquer, seal(0.062, 0.387), edge, false);
  capRing(face, vermilion, edge, [0.226, 0.404, 0.444]);
  face(
    brass,
    [0.226, 0.442, 0.446],
    [0.25, 0.404, 0.446],
    [0.226, 0.366, 0.446],
    [0.202, 0.404, 0.446],
  );

  for (const x of [-0.119, 0.119]) {
    layRope(
      [
        [x, 0.332, 0.214],
        [x, 0.426, 0.224],
        [x, 0.496, 0.279],
        [x, 0.508, 0.345],
        [x, 0.471, 0.409],
        [x, 0.414, 0.433],
        [x, 0.256, 0.433],
        [x, 0.127, 0.432],
        [x, 0.039, 0.383],
      ],
      0.026,
    );
  }
};

/** The two crescents face the full moon above the trip cord. */
const moonSignal = (face: Face) => {
  const ebony: RGB = [12, 6, 8],
    ivory: RGB = [255, 242, 188],
    leg = 0.537;
  plank(face, bark, 0, 0.732, 0, 1.24, 0.079, 0.102);
  plank(face, cut, 0, 0.811, 0, 1.24, 0.014, 0.104);
  for (const x of [-leg, leg]) {
    plank(face, bark, x, 0, 0, 0.096, 0.061, 0.47);
    for (const side of [-1, 1]) {
      const splay = ([u, y, z]: Point): Point => [u, y, z + side * (0.78 - y) * 0.22];
      plank(
        (colour, a, b, c, d) =>
          face(colour, splay(a), splay(b), splay(c), d && splay(d)),
        timber,
        x,
        0.061,
        0,
        0.073,
        0.68,
        0.071,
      );
    }
    plank(face, iron, x, 0.716, 0, 0.089, 0.12, 0.119);
    face(
      brass,
      [x, 0.74, 0.061],
      [x - 0.028, 0.775, 0.061],
      [x, 0.81, 0.061],
      [x + 0.028, 0.775, 0.061],
    );
    plank(face, lacquer, x, 0.271, 0.111, 0.092, 0.052, 0.102);
  }
  alarmBell(face, 0.143, [-leg, 0, leg], 8);

  const y = 0.501;
  for (const side of [-1, 0, 1]) {
    const x = side * 0.331;
    plank(face, straw, x, 0.735, 0, 0.038, 0.099, 0.121);
    plank(face, straw, x, 0.626, 0.054, 0.035, 0.121, 0.015);
    const ring = frontRing(y, 18, x);
    const back = ring(0.152, -0.003),
      rim = ring(0.152, 0.047),
      board = ring(0.142, 0.057);
    capRing(face, bark, back, [x, y, -0.003]);
    joinRings(face, bark, back, rim, false);
    joinRings(face, cut, rim, board, false);
    capRing(face, ebony, board, [x, y, 0.057]);
    if (!side) {
      capRing(face, ivory, ring(0.108, 0.059), [x, y, 0.059]);
      continue;
    }
    // Both arcs meet at the tips. Only the intervening sections need four vertices.
    const extent = 1.99;
    const arc = (i: number, inner = false): Point => {
      const angle = (i / 7 - 1) * (inner ? Math.PI - extent : extent);
      const offset = inner ? 2 * Math.cos(extent) : 0;
      return [
        x + side * (0.112 * (Math.cos(angle) + offset) - 0.012),
        y + 0.112 * Math.sin(angle),
        0.059,
      ];
    };
    face(ivory, arc(0), arc(1), arc(1, true));
    for (let i = 1; i < 13; i++)
      face(ivory, arc(i), arc(i + 1), arc(i + 1, true), arc(i, true));
    face(ivory, arc(13), arc(14), arc(13, true));
  }
};

/** The cord and bell hang from the stone and stay in place as the cleft is emptied. */
const shardCut = (
  face: Face,
  kind: "blacksteelShard" | "resonantFork" | "shardCut",
) => {
  const slate: RGB = [52, 50, 54],
    granite: RGB = [114, 110, 102],
    gold: RGB = [255, 202, 68];
  const profile: Point[] = [
    [0.009, 0, 0.167],
    [0.23, 0, 0.146],
    [0.286, 0.123, 0.126],
    [0.255, 0.29, 0.096],
    [0.205, 0.367, 0.076],
    [0.147, 0.376, 0.056],
    [0.106, 0.421, 0.064],
    [0.068, 0.313, 0.108],
    [0.091, 0.24, 0.131],
    [0.038, 0.168, 0.145],
    [0.046, 0.112, 0.155],
  ];
  for (const s of [-1, 1]) {
    const rim = profile.map(([x, h, z]): Point => {
      const y = s > 0 ? 1.24 * h : h;
      return [s * x + 0.028 - 0.16 * y, y, z];
    });
    const shoulder = rim.map(([x, y, z]): Point => [x * 1.12, y * 1.08, z - 0.066]);
    const back = rim.map(([x, y], i): Point => [x, y * 0.9, i % 2 ? -0.162 : -0.19]);
    capRing(face, [83, 80, 78], rim, [s * 0.169, 0.195, 0.17]);
    joinRings(face, granite, rim, shoulder, false);
    joinRings(face, slate, shoulder, back, false);
    capRing(face, slate, back, [s * 0.162, 0.192, -0.193]);
  }
  stoneChips(face, slate, granite, 0.09, 0.7);

  for (const x of [-0.185, 0.2]) {
    plank(face, iron, x, 0.285, 0.162, 0.027, 0.03, 0.2);
    plank(face, lacquer, x, 0.27, 0.24, 0.049, 0.054, 0.03);
    plank(face, iron, x, 0.278, 0.26, 0.04, 0.044, 0.015);
  }
  alarmBell(face, 0.246, [-0.185, 0.122, 0.2], 10);
  if (kind === "shardCut") return;
  if (kind === "resonantFork") {
    // Three gold windings sit above the cord, just below the bend.
    const x = -0.028,
      z = 0.074;
    turn(face, x, z, 6, [
      [0.032, 0.028, iron],
      [0.311, 0.031, iron],
      [0.323, 0.037, gold],
      [0.336, 0.031, brass],
      [0.348, 0.037, gold],
      [0.361, 0.031, brass],
      [0.373, 0.037, gold],
      [0.386, 0.031, brass],
      [0.412, 0.031, iron],
    ]);
    // Mirror each half of the U, following the inner edge with a violet inlay.
    for (const s of [-1, 1]) {
      const p = (u: number, y: number, lift = 0): Point => [
        x + s * u,
        y,
        z + 0.026 + lift,
      ];
      const section = (
        a: number,
        y: number,
        b: number,
        h: number,
      ): [Point, Point, Point, Point] => [
        p(a, y),
        p(b, h),
        p(b, h, -0.052),
        p(a, y, -0.052),
      ];
      const base = section(0, 0.385, 0, 0.437),
        bend = section(0.055, 0.401, 0.022, 0.445),
        tine = section(0.094, 0.448, 0.042, 0.467),
        edge = section(0.094, 0.657, 0.042, 0.657),
        tip = section(0.085, 0.674, 0.051, 0.674);
      joinRings(face, iron, base, bend, false);
      joinRings(face, iron, bend, tine, false);
      joinRings(face, iron, tine, edge, false);
      joinRings(face, [58, 52, 94], edge, tip, false);
      face([146, 104, 221], ...tip);
      surfaceVeins(face, p, [[1, 0.001, [193, 148, 255]]])([
        [0.018, 0.425, 0],
        [0.056, 0.461, 0.008],
        [0.056, 0.632, 0.008],
        [0.069, 0.657, 0],
      ]);
    }
    return;
  }

  // The broad face is matte. A narrow, lighter bevel follows the broken edges.
  const metal = (x: number, y: number, lift = 0): Point => [
    x + 0.028 - 0.16 * y,
    y,
    0.13 - 0.2 * y + lift,
  ];
  const blade = [
    metal(-0.027, 0.126),
    metal(0.044, 0.23),
    metal(0.067, 0.588),
    metal(0.009, 0.616),
    metal(-0.089, 0.659),
    metal(-0.074, 0.415),
  ];
  const bevel = blade.map(([x, y, z]): Point => [1.2 * x + 0.007, y, z - 0.018]);
  const back = blade.map(([x, y, z]): Point => [x, y, z - 0.081]);
  capRing(face, [4, 4, 8], blade, metal(0, 0.38));
  joinRings(face, [45, 54, 72], blade, bevel, false);
  joinRings(face, iron, bevel, back, false);
  capRing(face, iron, back, metal(0, 0.38, -0.081));
  const vein = surfaceVeins(face, metal, [[1, 0.001, [59, 23, 89]]]);
  vein([
    [-0.059, 0.644, 0],
    [-0.015, 0.551, 0.012],
    [-0.04, 0.502, 0.01],
    [0.018, 0.418, 0.014],
    [-0.013, 0.391, 0.01],
    [0.007, 0.309, 0.009],
    [-0.022, 0.206, 0],
  ]);
  vein([
    [-0.015, 0.551, 0.008],
    [0.027, 0.558, 0.006],
    [0.054, 0.592, 0],
  ]);
  vein([
    [-0.013, 0.391, 0.008],
    [-0.048, 0.374, 0.006],
    [-0.06, 0.342, 0],
  ]);
  vein([
    [0.018, 0.418, 0.008],
    [0.047, 0.456, 0],
  ]);
};

/** The cap and violet signal lift away together, leaving the cut and its gold marks. */
const beacon = (face: Face, lit: boolean) => {
  const steel: RGB = [6, 8, 15],
    slate: RGB = [31, 39, 57],
    recess: RGB = [1, 1, 3],
    bronze: RGB = [104, 45, 6],
    gold: RGB = [255, 195, 53];
  const rim = (y: number, w: number, bevel = 0.05): Point[] => {
    const a = w - bevel;
    return [
      [a, y, w],
      [w, y, a],
      [w, y, -a],
      [a, y, -w],
      [-a, y, -w],
      [-w, y, -a],
      [-w, y, a],
      [-a, y, w],
    ];
  };
  const foot = rim(0.08, 0.325, 0.09),
    step = rim(0.13, 0.286),
    base = rim(0.15, 0.265),
    shoulder = rim(0.85, 0.195),
    crown = rim(0.9, 0.16),
    socket = rim(0.9, 0.103, 0.006),
    floor = rim(0.815, 0.103, 0.006);
  joinRings(face, steel, rim(0, 0.325, 0.09), foot, false);
  joinRings(face, slate, foot, step, false);
  joinRings(face, bronze, step, base, false);
  joinRings(face, slate, shoulder, crown, false);
  joinRings(face, steel, crown, socket, false);
  joinRings(face, recess, socket, floor, false);
  capRing(face, recess, floor, [0, 0.815, 0]);

  // Follow the taper of the front face and recess the signal between two bevels.
  const p = (x: number, y: number, lift = 0): Point => [x, y, 0.28 - 0.1 * y + lift];
  const groove = (y: number): [Point, Point, Point, Point] => [
    p(-0.057, y),
    p(-0.038, y, -0.024),
    p(0.038, y, -0.024),
    p(0.057, y),
  ];
  const low = groove(0.15),
    high = groove(0.85);
  joinRings(face, steel, [...base, ...low], [...shoulder, ...high], false);
  face(slate, ...low);
  face(recess, ...high);
  for (const s of [-1, 1]) {
    for (const y of [0.39, 0.52, 0.65]) {
      const end = s * (y === 0.52 ? 0.16 : 0.136);
      face(
        gold,
        p(s * 0.068, y - 0.016, 0.002),
        p(end, y - 0.016, 0.002),
        p(end - s * 0.018, y + 0.016, 0.002),
        p(s * 0.068, y + 0.016, 0.002),
      );
    }
  }
  const layers: [number, number, RGB][] = [[1, -0.023, recess]];
  if (lit) layers.push([1, -0.021, [121, 4, 255]], [0.45, -0.018, [220, 96, 255]]);
  const seam = surfaceVeins(face, p, layers);
  seam([
    [0, 0.175, 0],
    [0, 0.25, 0.038],
    [0, 0.75, 0.038],
    [0, 0.825, 0],
  ]);
  if (!lit) return;
  // The brass loop stands proud of the cap so fingers can hook underneath.
  const lip = rim(0.916, 0.21),
    edge = rim(0.952, 0.21),
    lid = rim(1.01, 0.119, 0.03);
  joinRings(face, bronze, crown, lip, false);
  joinRings(face, gold, lip, edge, false);
  joinRings(face, brass, edge, lid, false);
  capRing(face, gold, lid, [0, 1.01, 0]);
  for (const x of [-0.081, 0.081]) plank(face, brass, x, 1.01, 0, 0.033, 0.1, 0.05);
  plank(face, gold, 0, 1.11, 0, 0.23, 0.04, 0.056);
};

/** Keep the tally on the broad face, clear of the chipped corners. */
const chalkPost = (face: Face, count: 1 | 2 | 3 | 4) => {
  const slate: RGB = [18, 26, 34],
    edge: RGB = [56, 68, 77],
    dust: RGB = [139, 151, 149];
  const p = (x: number, y: number, lift = 0): Point => [x, y, 0.161 - 0.14 * y + lift];
  const rim = [
    p(-0.233, 0),
    p(0.23, 0),
    p(0.212, 0.443),
    p(0.153, 0.517),
    p(0.064, 0.523),
    p(0.031, 0.547),
    p(-0.143, 0.565),
    p(-0.21, 0.512),
    p(-0.205, 0.269),
  ];
  const shoulder = rim.map(
    ([x, y, z], i): Point => [1.14 * x, y * 1.06, z - (i % 2 ? 0.046 : 0.029)],
  );
  const back = shoulder.map(
    ([x, y], i): Point => [x * 0.96, y * 0.95, i % 2 ? -0.153 : -0.126],
  );
  capRing(face, slate, rim, p(0, 0.28));
  joinRings(face, edge, rim, shoulder, false);
  joinRings(face, slate, shoulder, back, false);
  capRing(face, slate, back, [0, 0.28, -0.14]);
  stoneChips(face, slate, edge, 0.068, 0.47, 0.77);
  face(edge, p(-0.187, 0.53, 0.001), p(-0.157, 0.552, 0.001), p(-0.114, 0.493, 0.001));
  face(edge, p(0.223, 0.081, 0.001), p(0.218, 0.132, 0.001), p(0.116, 0.082, 0.001));

  const chalk = surfaceVeins(face, p, [
    [1.22, 0.001, dust],
    [1, 0.002, [255, 255, 235]],
  ]);
  const strokes = Math.min(count, 3);
  for (let i = 0; i < strokes; i++) {
    const x = (i - (strokes - 1) / 2) * 0.112,
      y = 0.115 + (i % 2) * 0.022;
    chalk([
      [x - 0.029, y, 0.009],
      [x - 0.025, y + 0.013, 0.018],
      [x + 0.007 * (i - 1), 0.308, 0.016],
      [x + 0.011, 0.377, 0.021],
      [x + 0.028, 0.46 - 0.012 * i, 0.015],
      [x + 0.023, 0.474 - 0.012 * i, 0.012],
    ]);
    // Loose grains catch at the edges of each stroke and fall below it.
    for (let j = 0; j < 19; j++) {
      const grain = 0.007 * Math.cos(2.4 * j + i),
        v = y - 0.056 + j * 0.021,
        u = x + (v - 0.3) * 0.17 + 0.028 * Math.sin(8 * j + i);
      face(
        dust,
        p(u, v, 0.003),
        p(u + grain, v, 0.003),
        p(u + 0.004, v + 2 * grain, 0.003),
      );
    }
  }
  if (count === 4)
    chalk([
      [-0.191, 0.418, 0],
      [-0.142, 0.377, 0.038],
      [0.03, 0.273, 0.029],
      [0.153, 0.202, 0.036],
      [0.199, 0.166, 0],
    ]);
};

/** The splintered crown stays behind when the plate or supplies are taken. */
const brokenPost = (
  face: Face,
  kind: "clawMarks" | "ironPlate" | "supplyPost" | "brokenPost",
) => {
  const marker = kind === "clawMarks";
  const w = marker ? 0.078 : 0.117;
  const split = [
    [-1, 0.547],
    [-0.71, 0.604],
    [-0.5, 0.467],
    [-0.28, 0.514],
    [0.08, 0.413],
    [0.37, 0.621],
    [0.47, 0.536],
    [0.85, 0.584],
    [1, 0.504],
  ] as const;
  // Follow the torn fibres from the dark heartwood to the exposed cut.
  for (const [i, [b, v]] of split.entries()) {
    const r = w * b,
      previous = split[i - 1];
    if (Math.abs(b) === 1)
      face(
        bark,
        [r * 0.88, 0, 0.086],
        [r, v, 0.086],
        [r, v, -0.086],
        [r * 0.88, 0, -0.086],
      );
    if (!previous) continue;
    const [a, u] = previous,
      x = w * a;
    for (const z of [-0.086, 0.086]) {
      face(
        i % 3 ? timber : cut,
        [x * 0.88, 0, z],
        [r * 0.88, 0, z],
        [r, v, z],
        [x, u, z],
      );
    }
    face(
      i % 2 ? straw : cut,
      [x, u, 0.086],
      [r, v, 0.086],
      [r, v, -0.086],
      [x, u, -0.086],
    );
    if (i % 2) {
      face(bark, [x, u, 0.087], [r, v, 0.087], [x + (r - x) * 0.73, u - 0.196, 0.087]);
    }
  }
  plank(face, iron, 0, 0.062, 0, 2 * w + 0.022, 0.066, 0.19);
  for (const s of [-1, 1])
    plank(face, cut, s * w * 0.68, 0.085, 0.096, 0.021, 0.021, 0.009);
  stoneChips(face, [42, 37, 34], [92, 82, 72], 0.018, 0.65, 0.69);
  if (marker) clawMarks(face);
  if (kind === "ironPlate") ironPlate(face);
  if (kind === "supplyPost") fuelBundle(face);
};

const fuelBundle = (face: Face) => {
  const glaze: RGB = [10, 5, 16],
    wax: RGB = [121, 6, 235],
    red: RGB = [232, 6, 3],
    gold: RGB = [255, 202, 68];
  for (const [x, h] of [
    [-0.144, 0.34],
    [0, 0.395],
    [0.144, 0.365],
  ] as const) {
    turn(face, x, 0.175, 8, [
      [0, 0.064, iron],
      [0.016, 0.07, straw],
      [h - 0.052, 0.07, glaze],
      [h - 0.041, 0.072, straw],
      [h - 0.012, 0.072, wax],
      [h, 0.06, [181, 56, 255]],
      [h, 0, wax],
    ]);
    // Let the sealing wax run down over each rim.
    face(
      wax,
      [x, h - 0.017, 0.25],
      [x + 0.025, h - 0.028, 0.24],
      [x, h - 0.083, 0.248],
      [x - 0.025, h - 0.028, 0.24],
    );
  }
  // The cord wraps the outer cylinders and dips under the bell's weight.
  const cord = (y: number): Point[] => [
    [0.036, y - 0.02, 0.302],
    [0.144, y, 0.251],
    [0.198, y, 0.229],
    [0.22, y, 0.175],
    [0.198, y, 0.121],
    [0.144, y, 0.099],
    [-0.144, y, 0.099],
    [-0.198, y, 0.121],
    [-0.22, y, 0.175],
    [-0.198, y, 0.229],
    [-0.144, y, 0.251],
  ];
  joinRings(face, lacquer, cord(0.18), cord(0.191), false);
  joinRings(face, red, cord(0.191), cord(0.211), false);
  turn(face, 0.036, 0.302, 8, [
    [0.035, 0.006, iron],
    [0.05, 0.016, brass],
    [0.062, 0.005, gold],
    [0.103, 0.005, iron],
    [0.089, 0.052, bark],
    [0.102, 0.052, gold],
    [0.114, 0.038, brass],
    [0.143, 0.031, brass],
    [0.161, 0.011, gold],
    [0.18, 0.023, lacquer],
    [0.197, 0, red],
  ]);
};

const clawMarks = (face: Face) => {
  const oak: RGB = [176, 88, 30];
  const rim = [
    [-0.29, 0.266, 0.16],
    [0.209, 0.266, 0.16],
    [0.309, 0.4, 0.16],
    [0.209, 0.534, 0.16],
    [-0.29, 0.534, 0.16],
    [-0.239, 0.463, 0.16],
  ] satisfies [Point, ...Point[]];
  const back = rim.map(([x, y]): Point => [x, y, 0.082]);
  capRing(face, bark, back, [0, 0.4, 0.082]);
  joinRings(face, cut, rim, back, false);
  face(oak, rim[1], rim[2], rim[3]);
  face(oak, rim[0], [-0.2, 0.266, 0.16], [-0.082, 0.534, 0.16], rim[5]);
  face(oak, rim[5], [-0.082, 0.534, 0.16], rim[4]);
  face(oak, [0.082, 0.266, 0.16], rim[1], rim[3], [0.2, 0.534, 0.16]);
  for (const x of [-0.215, 0.193])
    plank(face, iron, x, 0.386, 0.161, 0.025, 0.025, 0.012);

  // Each talon folds a pale lip of wood back from a violet-stained hollow.
  const layers: RGB[] = [oak, straw, bark, [112, 6, 211], rope, cut, oak];
  for (const s of [-1, 0, 1]) {
    let last: Point[] = [];
    for (const [t, f] of [
      [0, 0.05],
      [0.22 + 0.059 * s, 0.58],
      [0.63 - 0.057 * s, 1],
      [0.9 - 0.065 * s, 0.65],
      [1, 0.04],
    ] as const) {
      const x = 0.094 * s + 0.118 * t - 0.059,
        y = 0.266 + t * 0.268;
      const width = f * (1 - 0.12 * s);
      const p = (a: number, z: number): Point => [
        x + a * width - 0.006 * f,
        y,
        0.16 + z * f,
      ];
      const row: Point[] = [
        [x - 0.047, y, 0.16],
        p(-0.035, 0),
        p(-0.024, 0.007),
        p(-0.009, -0.019),
        p(0.009, -0.019),
        p(0.024, 0.005),
        p(0.034, 0),
        [x + 0.047, y, 0.16],
      ];
      for (const [i, colour] of layers.entries()) {
        const a = last[i],
          b = last[i + 1],
          c = row[i + 1];
        if (a && b && c) face(colour, a, b, c, row[i]);
      }
      last = row;
    }
  }
};

const ironPlate = (face: Face) => {
  // The curled gold rim wraps the splinter. Keep the branching seam on the flat crest.
  const p = (x: number, y: number, lift = 0): Point => [
    x,
    y,
    0.207 - 0.19 * (y - 0.43) + 0.06 * x + lift,
  ];
  const outline = [
    [-0.228, -0.035],
    [-0.138, -0.133],
    [-0.061, -0.188],
    [0.064, -0.117],
    [0.184, -0.101],
    [0.209, 0.063],
    [0.094, 0.165],
    [-0.071, 0.21],
    [-0.182, 0.119],
  ] as const;
  const ring = (scale: number, lift: number) =>
    outline.map(([x, y]) => p(x * scale, 0.43 + y * scale, lift));
  const back = ring(1, -0.11),
    outer = ring(1, -0.063),
    lip = ring(0.955, -0.048),
    trim = ring(0.864, -0.043),
    crest = ring(0.677, 0);
  capRing(face, iron, back, p(0, 0.43, -0.11));
  joinRings(face, [32, 15, 4], back, outer, false);
  joinRings(face, [145, 72, 8], outer, lip, false);
  joinRings(face, [254, 163, 32], lip, trim, false);
  joinRings(face, [23, 13, 38], trim, crest, false);
  capRing(face, [6, 3, 14], crest, p(0, 0.43));
  const seam = surfaceVeins(face, p, [
    [1.85, 0.001, [44, 3, 91]],
    [1, 0.002, [130, 11, 255]],
    [0.32, 0.003, [221, 103, 255]],
  ]);
  seam([
    [-0.041, 0.306, 0],
    [-0.033, 0.372, 0.013],
    [-0.005, 0.417, 0.015],
    [-0.057, 0.461, 0.013],
    [-0.083, 0.518, 0],
  ]);
  seam([
    [-0.005, 0.417, 0.015],
    [0.042, 0.464, 0.016],
    [0.034, 0.492, 0.01],
    [0.071, 0.532, 0],
  ]);
};

/** A loose stone pins the wallet against a broken flagstone, exposing the stained page. */
const ledgerPacket = (face: Face) => {
  const slate: RGB = [43, 48, 57],
    granite: RGB = [96, 101, 105],
    indigo: RGB = [5, 10, 64],
    fold: RGB = [10, 22, 111],
    paper: RGB = [255, 227, 164],
    rule: RGB = [126, 80, 46],
    stamp: RGB = [193, 5, 3],
    ink: RGB = [1, 1, 2];
  const outline = [
    [-0.65, 1],
    [0.69, 1],
    [1, 0.42],
    [0.92, -0.79],
    [0.45, -1],
    [-0.76, -0.92],
    [-1, -0.48],
    [-0.94, 0.59],
  ] as const;
  const slab = (x: number, y: number, z: number, w: number, d: number, tilt = 0) =>
    outline.map(([u, v]): Point => [x + u * w, y + tilt * u, z + v * d]);
  const base = slab(0, 0.064, 0, 0.332, 0.218);
  const step = slab(0, 0.084, 0, 0.307, 0.196);
  joinRings(face, slate, slab(0, 0, 0, 0.314, 0.209), base, false);
  joinRings(face, granite, base, step, false);
  joinRings(face, granite, step, slab(0, 0.084, 0, 0, 0), true);
  const back = slab(-0.02, 0.425, -0.176, 0.269, 0.063, -0.041);
  joinRings(face, slate, slab(-0.012, 0.083, -0.048, 0.298, 0.154), back, false);
  joinRings(face, granite, back, slab(-0.02, 0.425, -0.176, 0, 0), true);
  const chip = slab(-0.203, 0.207, 0.132, 0.108, 0.097, -0.024);
  const top = slab(-0.216, 0.261, 0.111, 0.083, 0.067, -0.023);
  joinRings(face, slate, slab(-0.205, 0.084, 0.126, 0.103, 0.074), chip, false);
  joinRings(face, granite, chip, top, false);
  joinRings(face, [135, 135, 125], top, slab(-0.216, 0.261, 0.111, 0, 0), true);

  // The waxed cloth folds up around the lower edge of the loose sheets.
  const p = ([x, y, z]: Point): Point => [
    x + 0.026,
    0.071 + 0.8 * y + 0.6 * z,
    0.166 - 0.6 * y + 0.8 * z,
  ];
  const wallet: Face = (colour, a, b, c, d) =>
    face(colour, p(a), p(b), p(c), d && p(d));
  plank(wallet, indigo, 0, 0.013, 0, 0.5, 0.375, 0.042);
  plank(wallet, straw, 0, 0.109, 0.026, 0.412, 0.486, 0.01);
  const edge = 0.202;
  plank(wallet, paper, 0, 0.106, 0.034, 2 * edge, 0.5, 0.006);
  for (const s of [-1, 1]) {
    const upper: Point = [s * 0.252, 0.261, 0.051],
      lower: Point = [s * 0.252, 0.018, 0.046];
    wallet(fold, lower, upper, [s * 0.249, 0.349, 0.016], [s * 0.249, 0.014, -0.015]);
    wallet(s > 0 ? fold : indigo, lower, upper, [0, 0.16, 0.061], [0, 0.021, 0.059]);
    wallet(
      [24, 42, 147],
      upper,
      [0, 0.16, 0.061],
      [0, 0.15, 0.064],
      [s * 0.252, 0.25, 0.055],
    );
    wallet(fold, lower, [0, 0.157, 0.068], [0, 0.018, 0.062]);
    for (let i = 0; i < 5; i++) {
      const x = s * (0.052 + i * 0.039),
        y = 0.161 + 0.016 * i,
        z = 0.062 - 0.0015 * i;
      wallet(
        [53, 67, 182],
        [x, y, z],
        [x + s * 0.023, y + 0.009, z],
        [x + s * 0.023, y + 0.014, z],
        [x, y + 0.005, z],
      );
    }
  }
  plank(wallet, bark, 0, 0.088, 0.067, 0.506, 0.034, 0.015);
  plank(wallet, straw, 0.093, 0.077, 0.079, 0.059, 0.055, 0.012);
  plank(wallet, bark, 0.093, 0.088, 0.086, 0.037, 0.033, 0.005);
  plank(wallet, straw, 0.093, 0.097, 0.09, 0.01, 0.021, 0.005);
  for (const x of [0.151, 0.182, 0.213])
    plank(wallet, rope, x, 0.1, 0.076, 0.011, 0.011, 0.003);

  const mark = (colour: RGB, x: number, y: number, w: number, h: number, z: number) =>
    wallet(colour, [x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z]);
  // Ruled columns and groups of short entries leave the ink ring legible.
  for (let column = 0; column < 6; column++) {
    const x = -0.18 + 0.071 * column;
    mark(rule, x, 0.262, 0.004, 0.314, 0.039);
    if (column === 5) continue;
    mark(bark, x + 0.014, 0.542, 0.046, 0.012, 0.04);
    for (let row = 0; row < 5; row++) {
      if (column > 2 || (column === 0 && row === 0)) continue;
      mark(
        bark,
        x + 0.013,
        0.306 + row * 0.045,
        0.022 + 0.011 * ((row + column) % 3),
        0.009,
        0.04,
      );
    }
  }
  for (const y of [0.519, 0.575]) mark(rule, -0.18, y, 0.359, 0.005, 0.039);
  mark(stamp, -0.167, 0.249, 0.093, 0.094, 0.043);
  mark(paper, -0.155, 0.261, 0.069, 0.07, 0.045);
  mark(stamp, -0.144, 0.271, 0.015, 0.048, 0.047);
  mark(stamp, -0.119, 0.272, 0.022, 0.019, 0.047);
  mark(stamp, -0.119, 0.301, 0.022, 0.018, 0.047);

  // Both ends meet the long edge so the adjoining sheet can complete the circle.
  const arc = (i: number, outer: boolean): Point => {
    const t = i / 18,
      a = Math.PI * (0.5 + t),
      pool = Math.sin(Math.PI * t),
      r = outer ? 0.099 + 0.002 * pool * Math.sin(i * 4) : 0.089 - 0.01 * pool;
    return [
      edge + r * Math.cos(a),
      0.407 + r * Math.sin(a),
      i === 0 || i === 18 ? 0.0374 : 0.042,
    ];
  };
  for (let i = 0; i < 18; i++)
    wallet(ink, arc(i, false), arc(i, true), arc(i + 1, true), arc(i + 1, false));
  for (const [x, y, r] of [
    [0.102, 0.376, 0.011],
    [0.077, 0.39, 0.007],
    [0.082, 0.355, 0.005],
    [0.162, 0.303, 0.007],
  ] as const)
    wallet(
      ink,
      [x - r, y, 0.045],
      [x, y + r, 0.045],
      [x + r, y, 0.045],
      [x, y - 1.3 * r, 0.045],
    );
};

const mapStand = (face: Face, finished: boolean) => {
  const vellum: RGB = [255, 219, 142],
    route: RGB = [183, 9, 3];
  for (const s of [-1, 1]) {
    plank(face, bark, s * 0.17, 0, 0, 0.069, 0.057, 0.383);
    plank(face, timber, s * 0.17, 0.057, -0.025, 0.051, 0.451, 0.057);
    plank(face, straw, s * 0.17, 0.268, -0.025, 0.055, 0.017, 0.061);
  }
  plank(face, bark, 0, 0.192, -0.025, 0.394, 0.052, 0.045);
  // Lay out the open scroll in the plane of the sloping desk.
  const p = ([x, y, z]: Point): Point => [
    x,
    0.343 + 0.8 * y + 0.6 * z,
    0.153 - 0.6 * y + 0.8 * z,
  ];
  const desk: Face = (colour, a, b, c, d) => face(colour, p(a), p(b), p(c), d && p(d));
  plank(desk, crate, 0, 0.001, -0.024, 0.664, 0.437, 0.048);
  plank(desk, vellum, 0, 0.024, 0.003, 0.602, 0.39, 0.006);
  for (const y of [0.034, 0.404]) {
    const roll = (x: number, radius = 0.028) =>
      Array.from({ length: 8 }, (_, i): Point => {
        const a = (i * Math.PI) / 4;
        return [x, y + radius * Math.cos(a), 0.028 + radius * Math.sin(a)];
      });
    joinRings(desk, vellum, roll(-0.303), roll(0.303), false);
    for (const s of [-1, 1]) {
      joinRings(desk, straw, roll(s * 0.303), roll(s * 0.329), false);
      joinRings(desk, bark, roll(s * 0.329), roll(s * 0.329, 0), true);
    }
  }
  // The left leaf shows the approach. The ridge profile and shelter fill the right leaf.
  twinPeaks(desk, -0.154, 0.17, 0.009);
  plank(desk, straw, 0, 0.048, 0.007, 0.005, 0.34, 0.002);
  let left: Point = [-0.25, 0.101, 0.012],
    right: Point = [-0.24, 0.087, 0.012];
  for (const [x, y, tilt] of [
    [-0.205, 0.122, 0.007],
    [-0.17, 0.135, 0.004],
    [-0.154, 0.17, 0],
    [-0.147, 0.216, 0],
    [-0.158, 0.259, 0],
    [-0.15, 0.307, 0.004],
    [-0.11, 0.333, 0.007],
    [-0.047, 0.345, 0.007],
  ] as const) {
    const a: Point = [x - 0.007, y + tilt, 0.012],
      b: Point = [x + 0.007, y - tilt, 0.012];
    desk(route, left, right, b, a);
    left = a;
    right = b;
  }
  for (const [u, v] of [
    [-0.245, 0.094],
    [-0.047, 0.345],
  ] as const)
    desk(
      route,
      [u - 0.019, v, 0.013],
      [u, v + 0.019, 0.013],
      [u + 0.019, v, 0.013],
      [u, v - 0.019, 0.013],
    );
  for (const [x, y] of [
    [-0.265, 0.294],
    [-0.243, 0.321],
    [-0.224, 0.296],
    [-0.073, 0.091],
    [-0.051, 0.114],
    [-0.097, 0.118],
  ] as const) {
    desk([5, 61, 40], [x - 0.014, y, 0.01], [x, y + 0.032, 0.01], [x + 0.014, y, 0.01]);
  }
  if (!finished) return;
  const ink: RGB = [21, 9, 6];
  let from: Point = [0.021, 0.178, 0.011];
  for (const [x, y] of [
    [0.08, 0.305],
    [0.137, 0.211],
    [0.19, 0.35],
    [0.213, 0.303],
    [0.232, 0.328],
    [0.28, 0.181],
  ] as const) {
    desk(
      ink,
      from,
      [x, y, 0.011],
      [x, y - 0.027, 0.011],
      [from[0], from[1] - 0.027, 0.011],
    );
    from = [x, y, 0.011];
  }
  // An unfilled square marks the refuge directly beneath the cleft.
  plank(desk, ink, 0.213, 0.121, 0.01, 0.075, 0.075, 0.003);
  plank(desk, vellum, 0.213, 0.137, 0.014, 0.043, 0.043, 0.003);
};

/** The stuck number key is legible in the scene without a texture or a second draw. */
const fieldComputer = (face: Face) => {
  const patina: RGB = [51, 65, 69],
    screen: RGB = [2, 14, 17],
    phosphor: RGB = [89, 255, 190],
    keys: RGB = [182, 170, 130];
  parcel(face, 0, 0, 0.62, 0.39, 0.45, canvas.sand);
  plank(face, iron, 0, 0.394, 0, 0.53, 0.048, 0.35);
  plank(face, patina, 0, 0.442, -0.125, 0.53, 0.32, 0.07);
  plank(face, iron, 0, 0.462, -0.09, 0.49, 0.28, 0.012);
  plank(face, screen, 0, 0.478, -0.083, 0.46, 0.252, 0.007);
  for (const sign of [-1, 1]) {
    plank(face, straw, sign * 0.2, 0.428, -0.08, 0.056, 0.024, 0.046);
    plank(face, iron, sign * 0.24, 0.41, 0.172, 0.03, 0.022, 0.016);
  }
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 10; col++) {
      plank(
        face,
        keys,
        col * 0.046 - 0.207,
        0.442,
        row * 0.046 - 0.032,
        0.032,
        0.016,
        0.031,
      );
    }
  }
  plank(face, keys, -0.02, 0.442, 0.125, 0.23, 0.016, 0.037);
  // Keep the sunken key in front so the grass stays visible at a low camera angle.
  plank(face, [255, 12, 4], 0.179, 0.442, 0.128, 0.086, 0.009, 0.058);
  face(
    [84, 171, 20],
    [0.219, 0.445, 0.14],
    [0.257, 0.526, 0.133],
    [0.216, 0.446, 0.115],
  );
  face(
    [132, 198, 33],
    [0.219, 0.445, 0.14],
    [0.255, 0.481, 0.16],
    [0.257, 0.526, 0.133],
  );
  // Paint a single seven-digit order in the upper half of the glass.
  const mark = (x: number, y: number, w: number, h: number) =>
    face(
      phosphor,
      [x, y, -0.078],
      [x + w, y, -0.078],
      [x + w, y + h, -0.078],
      [x, y + h, -0.078],
    );
  mark(-0.19, 0.6, 0.012, 0.069);
  for (let i = 0; i < 6; i++) {
    const x = i * 0.059 - 0.152;
    mark(x, 0.6, 0.01, 0.069);
    mark(x + 0.032, 0.6, 0.01, 0.069);
    mark(x + 0.01, 0.6, 0.022, 0.01);
    mark(x + 0.01, 0.659, 0.022, 0.01);
  }
  mark(-0.19, 0.525, 0.04, 0.011);
};

/** The roof colour is the route clue. Sealed orders and practice sheets share the same frame. */
const noticeBoard = (face: Face, guard: boolean) => {
  const tile: RGB = guard ? [154, 19, 9] : [12, 57, 123],
    trim: RGB = guard ? [240, 85, 32] : [27, 119, 195],
    paper: RGB = [251, 218, 147],
    wax: RGB = [201, 12, 7];

  for (const s of [-1, 1]) {
    const x = s * 0.248;
    plank(face, bark, x, 0, 0, 0.05, 0.77, 0.065);
    plank(face, iron, x, 0, 0, 0.068, 0.092, 0.084);
    plank(face, straw, x, 0.079, 0, 0.07, 0.01, 0.085);
    for (let i = 0; i < 4; i++) {
      const d = s * (0.012 + 0.026 * i);
      plank(face, tile, 0, 0.789 - i * 0.017, d, 0.56 + i * 0.026, 0.022, 0.028);
      for (const end of [-1, 1])
        plank(
          face,
          trim,
          end * (0.28 + i * 0.013),
          0.799 - i * 0.017,
          d,
          0.02,
          0.019,
          0.029,
        );
    }
  }
  for (const y of [0.287, 0.68]) plank(face, cut, 0, y, 0, 0.576, 0.032, 0.079);
  plank(face, iron, 0, 0.81, 0, 0.6, 0.026, 0.043);
  for (let i = 0; i < 5; i++)
    plank(face, i % 2 ? timber : crate, 0, 0.319 + i * 0.072, 0, 0.45, 0.07, 0.041);
  // Fine marks sit on the front plane of each notice.
  const ink = (colour: RGB, x: number, y: number, w: number, h: number, z: number) =>
    face(colour, [x, y, z], [x + w, y, z], [x + w, y + h, z], [x, y + h, z]);
  for (let j = 0; j < 3; j++) {
    const x = (j - 1) * 0.143,
      y = 0.369 + (j === 1 ? 0.043 : 0);
    ink(paper, x - 0.062, y, 0.124, 0.23, 0.023);
    ink(straw, x - 0.012, y + 0.205, 0.024, 0.017, 0.025);
    for (let i = 0; i < 4; i++) {
      ink(
        iron,
        x - 0.042,
        y + 0.16 - i * 0.027,
        0.084 - j * 0.008 - i * 0.006,
        0.009,
        0.025,
      );
    }
    ink(wax, x + 0.013, y + 0.013, 0.035, 0.034, 0.025);
    ink(paper, x + 0.022, y + 0.022, 0.017, 0.016, 0.026);
  }
};

const pink: RGB = [255, 34, 96],
  blush: RGB = [255, 103, 158],
  pearl: RGB = [255, 202, 217],
  rose: RGB = [189, 5, 37],
  green: RGB = [27, 85, 24];

const blossomBasket = (face: Face, tagged: boolean) => {
  // Torn corner caught under the sprigs on the right of the ribbon.
  if (tagged) {
    const paper: RGB = [255, 193, 5];
    face(
      paper,
      [0.09, 0.33, 0.234],
      [0.22, 0.291, 0.21],
      [0.201, 0.162, 0.272],
      [0.064, 0.2, 0.298],
    );
    face(paper, [0.064, 0.2, 0.298], [0.201, 0.162, 0.272], [0.104, 0.119, 0.317]);
    for (const y of [0.193, 0.221]) {
      const z = 0.308 - (y - 0.19) * 0.46;
      face(
        [159, 10, 4],
        [0.091, y, z],
        [0.173, y - 0.022, z - 0.005],
        [0.176, y - 0.008, z - 0.012],
        [0.094, y + 0.014, z - 0.007],
      );
    }
  }
  const reed: RGB = [176, 79, 19],
    honey: RGB = [246, 147, 42],
    indigo: RGB = [12, 14, 73],
    leaf: RGB = [88, 156, 35];
  // Alternate which upright passes over each course of willow.
  const rim = (i: number, y: number, r: number): Point => [
    r * Math.sin((i * Math.PI) / 8),
    y,
    r * 0.75 * Math.cos((i * Math.PI) / 8),
  ];
  for (let i = 0; i < 16; i++) {
    const band = (colour: RGB, y: number, r: number, h: number, t: number) =>
      face(colour, rim(i, y, r), rim(i + 1, y, r), rim(i + 1, h, t), rim(i, h, t));
    band(bark, 0, 0.224, 0.025, 0.237);
    for (let row = 0; row < 5; row++) {
      const y = 0.025 + row * 0.043,
        r = 0.237 + row * 0.016;
      band((i + row) % 2 ? reed : cut, y, r, y + 0.043, r + 0.016);
      if ((i + row) % 2) continue;
      face(
        straw,
        rim(i - 0.14, y, r + 0.002),
        rim(i + 0.14, y, r + 0.002),
        rim(i + 0.14, y + 0.043, r + 0.018),
        rim(i - 0.14, y + 0.043, r + 0.018),
      );
    }
    band(bark, 0.24, 0.317, 0.253, 0.335);
    band(honey, 0.253, 0.335, 0.28, 0.335);
    band(straw, 0.28, 0.335, 0.291, 0.302);
    band(green, 0.291, 0.302, 0.363, 0.19);
    face(green, rim(i, 0.363, 0.19), rim(i + 1, 0.363, 0.19), [0, 0.413, 0]);
  }
  // Bow the split cane behind the flowers and bind the grip in indigo.
  let last: Point[] = [];
  for (let i = 0; i <= 14; i++) {
    const angle = (i * Math.PI) / 14,
      grip = i >= 6 && i <= 8;
    const next = Array.from({ length: 6 }, (_, j): Point => {
      const a = (j * Math.PI) / 3,
        r = grip ? 0.027 : 0.02,
        edge = r * Math.cos(a);
      return [
        (0.312 + edge) * Math.cos(angle),
        0.264 + (0.41 + edge) * Math.sin(angle),
        -0.084 * Math.sin(angle) + r * Math.sin(a),
      ];
    });
    joinRings(face, i === 7 || i === 8 ? indigo : straw, last, next, false);
    last = next;
  }
  for (const s of [-1, 1]) {
    face(
      indigo,
      [s * 0.167, 0.294, 0.237],
      [0, 0.302, 0.268],
      [0.039, 0.08, 0.248],
      [s * 0.128, 0.175, 0.242],
      "hem",
    );
    // Fold each leaf along its midrib and let the sprigs spill over the lip.
    for (const [x, y, z, dx, dy, dz] of [
      [0.126, 0.35, 0.166, 0.105, -0.17, 0.089],
      [0.2, 0.35, 0.14, 0.136, -0.141, 0.054],
      [0.14, 0.35, 0.193, -0.065, -0.193, 0.097],
      [0.108, 0.33, -0.08, 0.154, 0.169, -0.078],
      [0.162, 0.33, -0.12, 0.172, 0.085, 0.06],
    ] as const) {
      const base: Point = [s * x, y, z],
        ridge: Point = [s * (x + dx / 2), y + dy / 2 + 0.03, z + dz / 2 + 0.04],
        tip: Point = [s * (x + dx), y + dy, z + dz];
      for (const side of [-1, 1]) {
        const edge: Point = [
          ridge[0] + s * side * dy * 0.25,
          ridge[1] - side * dx * 0.25 - 0.017,
          ridge[2] - 0.022,
        ];
        face(side > 0 ? green : leaf, ridge, base, edge, tip);
      }
    }
  }

  for (const [x, y, z, radius, yaw, tilt, turn, colour] of [
    [-0.148, 0.421, -0.034, 0.115, -0.27, 0.56, 0.31, blush],
    [0.026, 0.455, -0.03, 0.112, 0.21, 0.64, -0.23, pink],
    [0.195, 0.408, 0.007, 0.102, 0.77, 0.63, 0.32, blush],
    [-0.231, 0.356, 0.178, 0.109, -0.53, 0.44, 0.52, pink],
    [-0.084, 0.394, 0.181, 0.112, 0.08, 0.71, 0.07, pearl],
    [0.078, 0.386, 0.192, 0.105, 0.47, 0.52, -0.46, blush],
    [0.241, 0.358, 0.187, 0.119, 0.72, 0.32, -0.17, pearl],
    [0.008, 0.287, 0.282, 0.095, 0.29, 0.18, 0.48, pink],
    [-0.36, 0.006, 0.125, 0.07, 0, Math.PI / 2, 0.28, blush],
  ] as const) {
    const stem: Point | undefined = y > radius ? [x * 0.6, 0.318, z * 0.56] : undefined;
    blossom(face, [x, y, z], radius, yaw, tilt, turn, colour, stem);
  }
};

/** Cup the five split-tipped petals around a raised golden centre. */
const blossom = (
  face: Face,
  centre: Point,
  radius: number,
  yaw: number,
  tilt: number,
  turn: number,
  colour: RGB,
  stem?: Point,
) => {
  const [x, y, z] = centre;
  const gold: RGB = [255, 166, 6];
  const point = new Vector3();
  const bloom = new Matrix4()
    .makeRotationY(yaw)
    .multiply(new Matrix4().makeRotationX(-tilt))
    .setPosition(x, y, z);
  for (let i = 0; i < 5; i++) {
    const angle = turn + (i * Math.PI * 2) / 5,
      dx = Math.sin(angle),
      dy = Math.cos(angle);
    const p = (r: number, w: number, h: number): Point => {
      point
        .set(dx * r + dy * w, dy * r - dx * w, h)
        .multiplyScalar(radius)
        .applyMatrix4(bloom);
      return [point.x, point.y, point.z];
    };
    for (const s of [-1, 1]) {
      const fold = p(0.38, 0, 0.02),
        edge = p(0.55, s * 0.34, 0.12);
      face(colour === pearl ? blush : rose, [x, y, z], fold, edge);
      face(
        s > 0 ? colour : colour === pink ? blush : pearl,
        fold,
        edge,
        p(0.93, s * 0.21, 0.19),
        p(0.81, 0, 0.13),
      );
    }
    const a = p(0.178, -0.129, 0.051),
      b = p(0.178, 0.129, 0.051);
    face(gold, a, b, p(0, 0, 0.29));
    if (stem) face(green, a, b, stem);
  }
};

/** A single live shoot forks over the cut face. Only its binding changes. */
const cherryStump = (face: Face, saved: boolean) => {
  const wood: RGB = [228, 149, 73],
    rind: RGB = [48, 18, 19],
    barkLight: RGB = [89, 39, 28],
    sap: RGB = [81, 72, 17];
  // Fluted roots taper to the bark rim. Tip the saw cut towards the approach.
  const point = (i: number, radius: number, y: number, flare = 0): Point => {
    const a = (i * Math.PI) / 7,
      r = radius * (1 + 0.044 * Math.sin(3 * a)) + (i % 2 ? 0 : flare),
      z = r * Math.cos(a);
    return [-0.102 + r * Math.sin(a), y * (1 - 0.24 * z), z];
  };
  const ring = (radius: number) =>
    Array.from({ length: 14 }, (_, i) => point(i, radius, 0.546));
  let rim = ring(0.229);
  for (const [i, edge] of rim.entries()) {
    const j = (i + 1) % rim.length;
    const a = point(i, 0.225, 0.196, 0.038),
      b = point(j, 0.225, 0.196, 0.038),
      c = point(j, 0.229, 0.546);
    const colour = i % 3 === 0 ? barkLight : i % 2 ? bark : rind;
    face(
      i % 2 ? rind : bark,
      point(i, 0.264, 0, 0.105),
      point(j, 0.264, 0, 0.105),
      b,
      a,
    );
    face(colour, a, b, c, edge);
    // Narrow horizontal lenticels on the upper bark.
    const angle = (i * Math.PI) / 7;
    const mark = (u: number, v: number): Point => {
      const axis = (k: 0 | 1 | 2) => a[k] * (1 - v) + c[k] * u + edge[k] * (v - u);
      return [
        axis(0) + 0.002 * Math.sin(angle),
        axis(1),
        axis(2) + 0.002 * Math.cos(angle),
      ];
    };
    const h = 0.63 + (i % 3) * 0.112;
    face(
      cut,
      mark(0.08, h),
      mark(0.4, h - 0.018),
      mark(h - 0.03, h),
      mark(0.3, h + 0.016),
    );
    if (i % 2) face(barkLight, mark(0.04, 0.39), mark(0.2, 0.352), mark(0.37, 0.37));
  }
  for (const [radius, colour] of [
    [0.202, barkLight],
    [0.157, wood],
    [0.143, cut],
    [0.093, wood],
    [0.081, cut],
  ] as const) {
    const next = ring(radius);
    joinRings(face, colour, rim, next, false);
    rim = next;
  }
  capRing(face, wood, rim, [-0.102, 0.546, 0]);

  const shoot = 0.19,
    z = 0.075;
  turn(face, shoot, z, 8, [
    [0.341, 0.079, rind, 0.048],
    [0.548, 0.067, barkLight],
    [0.79, 0.049, sap],
    [0.916, 0.038, sap, 0.085],
    [1.052, 0.028, sap, 0.14],
    [1.214, 0.012, green, 0.058],
  ]);
  turn(face, 0.095, z, 6, [
    [0.902, 0.041, sap],
    [1.028, 0.04, sap, -0.18],
    [1.063, 0.022, green, -0.394],
  ]);
  turn(face, 0.138, z, 6, [
    [1.041, 0.037, sap],
    [1.111, 0.024, sap, 0.311],
    [1.207, 0.011, green, 0.454],
  ]);
  // Fold each pair of leaves along its midrib and spread the flowers in depth.
  for (const [x, y] of [
    [-0.318, 1.05],
    [-0.09, 0.989],
    [0.1, 1.128],
    [0.349, 1.138],
  ] as const) {
    for (const s of [-1, 1]) {
      const start: Point = [x, y, z],
        ridge: Point = [x + 0.075 * s, y + 0.044, z - s * 0.07],
        tip: Point = [x + 0.163 * s, y + 0.058, z - s * 0.132];
      face(green, ridge, start, [ridge[0], y - 0.022, ridge[2]], tip);
      face([92, 161, 29], ridge, start, [ridge[0], y + 0.084, ridge[2] - 0.025], tip);
    }
  }
  blossom(face, [-0.394, 1.067, 0.15], 0.14, -0.32, 0.37, 0.2, pink, [
    -0.394,
    1.063,
    z,
  ]);
  blossom(face, [-0.226, 1.12, -0.008], 0.122, 0.47, 0.7, 0.4, blush, [
    -0.18,
    1.028,
    z,
  ]);
  blossom(face, [-0.09, 0.988, 0.203], 0.119, 0.4, 0.28, 0.1, pink, [-0.09, 0.988, z]);
  blossom(face, [0.059, 1.214, 0.141], 0.129, -0.2, 0.28, 0.61, blush, [
    0.058,
    1.214,
    z,
  ]);
  blossom(face, [0.302, 1.094, 0.194], 0.139, 0.33, 0.39, 0.4, pink, [0.311, 1.111, z]);
  blossom(face, [0.47, 1.21, 0.008], 0.117, 0.84, 0.54, 0, blush, [0.454, 1.207, z]);
  blossom(face, [0.068, 1.117, -0.112], 0.122, -1.42, 0.48, 0.2, pink, [
    0.095,
    1.14,
    z,
  ]);

  if (!saved) {
    // Three continuous turns with a dark groove between the strands.
    const red: RGB = [246, 4, 3],
      shadow: RGB = [107, 1, 3];
    const coil = (i: number, r: number, dy: number): Point => {
      const angle = (i * Math.PI) / 4;
      return [
        shoot + r * Math.sin(angle),
        0.599 + i * 0.0065 + dy,
        z + r * Math.cos(angle),
      ];
    };
    for (let i = 0; i < 24; i++) {
      const j = i + 1;
      face(
        shadow,
        coil(i, 0.05, -0.026),
        coil(j, 0.05, -0.026),
        coil(j, 0.09, -0.014),
        coil(i, 0.09, -0.014),
      );
      face(
        red,
        coil(i, 0.09, -0.014),
        coil(j, 0.09, -0.014),
        coil(j, 0.09, 0.014),
        coil(i, 0.09, 0.014),
      );
      face(
        red,
        coil(i, 0.09, 0.014),
        coil(j, 0.09, 0.014),
        coil(j, 0.05, 0.026),
        coil(i, 0.05, 0.026),
      );
    }
    turn(face, shoot, 0.174, 6, [
      [0.467, 0.019, red, 0.304],
      [0.568, 0.022, red, 0.284],
      [0.659, 0.02, red],
      [0.688, 0.044, shadow],
      [0.718, 0.042, red],
      [0.771, 0.017, red],
    ]);
    return;
  }

  const bamboo: RGB = [135, 161, 28],
    linen: RGB = [255, 247, 215],
    fold: RGB = [199, 157, 107],
    stake = 0.34;
  turn(face, stake, z, 8, [
    [0, 0.04, bamboo],
    [0.959, 0.04, bamboo],
    [0.959, 0.029, wood],
    [0.946, 0.028, sap],
    [0.946, 0, rind],
  ]);
  for (const y of [0.157, 0.45, 0.873])
    turn(face, stake, z, 8, [
      [y, 0.04, sap],
      [y + 0.012, 0.049, sap],
      [y + 0.03, 0.041, straw],
    ]);
  // The broad sling holds both stems and falls in two loose ends below the knot.
  const sling = (h: number): Point[] => [
    [shoot - 0.074, h, z],
    [shoot - 0.05, h, z + 0.054],
    [shoot, h, z + 0.07],
    [stake, h + 0.024, z + 0.052],
    [stake + 0.043, h + 0.024, z + 0.031],
    [stake + 0.043, h + 0.024, z - 0.031],
    [stake, h + 0.024, z - 0.052],
    [shoot, h, z - 0.07],
    [shoot - 0.05, h, z - 0.054],
  ];
  joinRings(face, fold, sling(0.6), sling(0.62), false);
  joinRings(face, linen, sling(0.62), sling(0.746), false);
  const knot: Point = [0.265, 0.683, 0.18];
  for (const s of [-1, 1]) {
    face(
      linen,
      knot,
      [0.265, 0.638, 0.132],
      [0.265 + 0.05 * s, 0.69, 0.124],
      [0.265, 0.73, 0.132],
    );
    face(
      linen,
      knot,
      [0.265 + 0.081 * s, 0.63, 0.171],
      [0.265 + 0.128 * s, 0.502, 0.208],
      [0.265 + 0.053 * s, 0.532, 0.202],
    );
  }
};

const breakingWave = (face: Face, colour: RGB, y: number, z: number, scale = 1) => {
  const p = (u: number, v: number): Point => [u * scale, y + v * scale, z];
  face(colour, p(-0.15, 0.008), p(-0.07, 0.038), p(-0.008, 0.01));
  face(colour, p(-0.07, 0.038), p(-0.028, 0.089), p(-0.014, 0.042), p(-0.008, 0.01));
  face(colour, p(-0.028, 0.089), p(0.024, 0.104), p(0.009, 0.067), p(-0.014, 0.042));
  face(colour, p(0.024, 0.104), p(0.064, 0.082), p(0.038, 0.066), p(0.009, 0.067));
  face(colour, p(0.064, 0.082), p(0.052, 0.042), p(0.038, 0.066));
  face(colour, p(-0.008, 0.01), p(-0.014, 0.042), p(0.018, 0.016));
  face(colour, p(-0.008, 0.01), p(0.024, 0), p(0.105, 0.025), p(0.018, 0.016));
  face(colour, p(0.024, 0), p(0.15, 0.01), p(0.105, 0.025));
  face(colour, p(0.077, 0.045), p(0.091, 0.074), p(0.104, 0.063));
};

/** The old level gauge remains legible below the four pinned service tags. */
const canalPost = (face: Face) => {
  const slate: RGB = [17, 26, 34],
    edge: RGB = [61, 77, 84],
    dark: RGB = [5, 9, 14],
    chalk: RGB = [218, 234, 210];
  plank(face, slate, 0, 0, 0, 0.94, 0.068, 0.52);
  plank(face, edge, 0, 0.068, 0, 0.88, 0.045, 0.437);
  const p = (x: number, y: number, lift = 0.002): Point => [x, y, 0.148 + lift];
  const rim = [
    p(-0.373, 0.11, 0),
    p(0.374, 0.11, 0),
    p(0.362, 0.814, 0),
    p(0.303, 0.93, 0),
    p(0.112, 0.991, 0),
    p(-0.078, 1, 0),
    p(-0.267, 0.943, 0),
    p(-0.345, 0.872, 0),
    p(-0.371, 0.485, 0),
  ];
  const bevel = rim.map(
    ([x, y], i): Point => [1.12 * x, 1.05 * y, i % 2 ? 0.086 : 0.112],
  );
  const back = bevel.map(([x, y]): Point => [x * 0.96, y * 0.97, -0.164]);
  capRing(face, slate, rim, p(0, 0.56, 0));
  joinRings(face, edge, rim, bevel, false);
  joinRings(face, slate, bevel, back, false);
  capRing(face, dark, back, [0, 0.56, -0.164]);
  const crack = surfaceVeins(face, p, [[1, 0.001, dark]]);
  crack([
    [-0.267, 0.943, 0.013],
    [-0.253, 0.882, 0.007],
    [-0.214, 0.865, 0],
  ]);
  crack([
    [0.353, 0.363, 0],
    [0.291, 0.305, 0.005],
    [0.313, 0.286, 0.009],
    [0.265, 0.112, 0.017],
  ]);
  breakingWave(face, [3, 92, 250], 0.741, 0.15, 1.93);
  face(chalk, p(-0.158, 0.156), p(-0.145, 0.156), p(-0.145, 0.447), p(-0.158, 0.447));
  for (let i = 0; i < 7; i++) {
    const y = 0.156 + i * 0.046,
      end = i % 2 ? 0.004 : 0.145;
    face(chalk, p(-0.145, y), p(end, y), p(end, y + 0.015), p(-0.145, y + 0.015));
  }
  for (const x of [-0.24, -0.08, 0.08, 0.24]) {
    const tag = [
      p(x - 0.036, 0.498),
      p(x + 0.036, 0.498),
      p(x + 0.058, 0.52),
      p(x + 0.058, 0.667),
      p(x + 0.031, 0.694),
      p(x - 0.031, 0.694),
      p(x - 0.058, 0.667),
      p(x - 0.058, 0.52),
    ];
    const lip = tag.map(([u, v]): Point => [x + 0.88 * (u - x), 0.06 + 0.9 * v, 0.172]);
    joinRings(face, [154, 77, 10], tag, lip, false);
    capRing(face, brass, lip, [x, 0.596, 0.176]);
    capRing(face, iron, frontRing(0.652, 8, x)(0.016, 0.177), [x, 0.652, 0.186]);
    for (const y of [0.55, 0.577]) {
      const end = x + (y < 0.57 ? 0.012 : 0.031);
      face(
        bark,
        p(x - 0.03, y, 0.029),
        p(end, y, 0.029),
        p(end, y + 0.009, 0.029),
        p(x - 0.03, y + 0.009, 0.029),
      );
    }
  }
};

const cornerChair = (face: Face) => {
  const lacquer: RGB = [23, 6, 4],
    worn: RGB = [93, 34, 11],
    silk: RGB = [122, 3, 5],
    hem: RGB = [74, 2, 4],
    gold: RGB = [255, 151, 22];

  // The rear legs run up to the crest rail. Bind the low stretchers
  // just inside the legs, with the rope turning over the top of each bar.
  for (const s of [-1, 1]) {
    const x = s * 0.26,
      z = s * 0.225;
    plank(face, lacquer, x, 0, 0.225, 0.074, 0.31, 0.074);
    plank(face, lacquer, x, 0, -0.225, 0.074, 0.68, 0.074);
    plank(face, lacquer, x, 0.135, 0, 0.046, 0.05, 0.4);
    plank(face, bark, 0, 0.135, z, 0.46, 0.05, 0.046);
    for (const end of [-1, 1]) {
      for (const turn of [-1, 0, 1]) {
        const u = end * 0.18 + turn * 0.022;
        const outer = z + s * 0.027,
          inner = z - s * 0.027;
        const top = (x: number, z: number): Point => [x, 0.189, z];
        face(
          straw,
          top(u, outer),
          top(u + 0.018, outer),
          top(u + 0.018, inner),
          top(u, inner),
        );
        for (const edge of [outer, inner])
          face(
            straw,
            [u - 0.01, 0.134, edge],
            [u + 0.008, 0.134, edge],
            top(u + 0.018, edge),
            top(u, edge),
          );
      }
    }
  }
  plank(face, lacquer, 0, 0.31, 0.01, 0.65, 0.07, 0.565);
  plank(face, lacquer, 0, 0.68, -0.225, 0.7, 0.15, 0.1);
  plank(face, worn, 0, 0.83, -0.225, 0.68, 0.012, 0.09);

  // A breaking wave in gold leaf on the side facing the approach.
  const p = (x: number, y: number): Point => [x, y, -0.173];
  for (const s of [-1, 1]) {
    const x = s * 0.26;
    face(straw, p(x, 0.733), p(x + 0.022, 0.755), p(x, 0.777), p(x - 0.022, 0.755));
    face(worn, p(0.35 * s, 0.83), p(0.23 * s + 0.055, 0.83), p(0.35 * s, 0.817));
    face(
      worn,
      [s * 0.325, 0.38, 0.294],
      [s * 0.241 - 0.04, 0.38, 0.294],
      [s * 0.325, 0.365, 0.294],
    );
  }
  face(worn, [0.29, 0.374, 0.294], [0.19, 0.37, 0.294], [0.298, 0.363, 0.294]);
  face(worn, [-0.297, 0.287, 0.264], [-0.285, 0.26, 0.264], [-0.297, 0.204, 0.264]);
  breakingWave(face, gold, 0.706, -0.173);

  // Chamfer the cushion corners and swell the seam around the gold piping.
  const rim: [number, number][] = [
    [-0.8, 1],
    [0.8, 1],
    [1, 0.8],
    [1, -0.8],
    [0.8, -1],
    [-0.8, -1],
    [-1, -0.8],
    [-1, 0.8],
  ];
  let last: Point[] = [];
  for (const [y, w, d, colour] of [
    [0.38, 0.275, 0.207, silk],
    [0.412, 0.307, 0.234, hem],
    [0.43, 0.307, 0.234, gold],
    [0.469, 0.27, 0.198, silk],
    [0.48, 0, 0, silk],
  ] as const) {
    const next = rim.map(([x, z]): Point => [x * w, y, 0.055 + z * d]);
    joinRings(face, colour, last, next, w === 0);
    last = next;
  }
};

const iceCarving = (face: Face) => {
  const frost: RGB = [237, 253, 255],
    ice: RGB = [113, 211, 255],
    sky: RGB = [50, 154, 240],
    blue: RGB = [18, 83, 171],
    deep: RGB = [7, 37, 94];

  // Low timber stand with a narrow gilded band below the slab.
  for (const x of [-0.25, 0.25]) plank(face, crate, x, 0, 0, 0.09, 0.12, 0.33);
  plank(face, bark, 0, 0.068, 0, 0.65, 0.042, 0.355);
  plank(face, straw, 0, 0.11, 0, 0.695, 0.017, 0.395);
  plank(face, rope, 0, 0.127, 0, 0.72, 0.047, 0.41);

  // The cut ridges meet beneath the flower. Stagger the snow line on each face.
  for (const [x, z, width, top] of [
    [-0.174, 0.017, 0.145, 0.37],
    [0.163, 0.014, 0.152, 0.337],
    [-0.012, -0.035, 0.199, 0.51],
  ] as const) {
    const peak: Point = [x, top, z];
    const edge = (i: number, t: number): Point => [
      x + Math.sin((i * Math.PI) / 3) * width * t,
      top + (0.174 - top) * t,
      z + Math.cos((i * Math.PI) / 3) * 0.14 * t,
    ];
    for (let i = 0; i < 6; i++) {
      const a = edge(i, i % 2 ? 0.27 : 0.45),
        b = edge(i + 1, i % 2 ? 0.45 : 0.27);
      face(i % 2 ? ice : frost, a, b, peak);
      face(i % 2 ? sky : blue, edge(i, 1), edge(i + 1, 1), b, a);
    }
  }

  // Tilt the Heart of Kuraokami toward the approach. Cut a white bevel
  // along each petal in two staggered rings around a crystal centre.
  const bloom = new Matrix4()
    .makeRotationY(0.18)
    .multiply(new Matrix4().makeRotationX(-0.36))
    .setPosition(-0.012, 0.489, -0.035);
  const point = new Vector3();
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6,
      dx = Math.sin(angle),
      dy = Math.cos(angle);
    const p = (r: number, w: number, h: number): Point => {
      point.set(dx * r + dy * w, dy * r - dx * w, h).applyMatrix4(bloom);
      return [point.x, point.y, point.z];
    };
    const [length, width, height, lift] =
      i % 2
        ? ([0.263, 0.07, 0.03, 0.065] as const)
        : ([0.169, 0.048, 0.094, 0.146] as const);
    const root = p(0, 0, height - 0.03),
      ridge = p(length * 0.54, 0, height + 0.042),
      tip = p(length, 0, lift),
      back = p(length * 0.56, 0, height - 0.041);
    for (const s of [-1, 1]) {
      const edge = p(length * 0.59, s * width, height),
        lip = p(length * 0.59, s * (width - 0.011), height + 0.011);
      face(s > 0 ? blue : sky, root, ridge, lip);
      face(s > 0 ? ice : sky, ridge, tip, lip);
      face(frost, root, lip, edge);
      face(frost, lip, tip, edge);
      face(deep, root, edge, back);
      face(blue, back, edge, tip);
    }
    const a = p(0.046, 0, 0.122),
      b = p(0.046 * Math.cos(Math.PI / 6), 0.023, 0.122);
    face(i % 2 ? blue : deep, p(0, 0, 0), a, b);
    face(i % 2 ? frost : ice, a, b, p(0, 0, 0.168));
  }
};

/** Only the satchel and its strap leave the dry ledge when the chart is recovered. */
const shrineFalls = (face: Face, satchel: boolean) => {
  const slate: RGB = [29, 34, 41],
    granite: RGB = [68, 77, 80],
    dry: RGB = [123, 123, 106],
    moss: RGB = [47, 105, 12],
    deep: RGB = [2, 48, 59],
    water: RGB = [1, 92, 102],
    aqua: RGB = [16, 173, 192],
    foam: RGB = [183, 250, 254];
  const level = 0.09;
  const pool = (r: number, y: number) =>
    Array.from({ length: 16 }, (_, i): Point => {
      const a = (i * Math.PI) / 8;
      return [0.349 * r * Math.sin(a), y, 0.278 * r * Math.cos(a)];
    });
  let rim = pool(0.93, 0);
  for (const [r, y, colour] of [
    [1, 0.065, slate],
    [0.985, 0.094, granite],
    [0.911, 0.094, dry],
    [0.91, level, slate],
    [0.81, level, deep],
    [0, level, water],
  ] as const) {
    const next = pool(r, y);
    joinRings(face, colour, rim, next, !r);
    rim = next;
  }
  // Chipped slabs with a flat crown. Moss spills over the upper bevel.
  const outline = [
    [-0.64, 1],
    [0.68, 1],
    [1, 0.42],
    [0.91, -0.83],
    [0.23, -1],
    [-0.82, -0.79],
    [-1, 0.37],
  ] as const;
  const stone = (
    x: number,
    z: number,
    w: number,
    d: number,
    base: number,
    top: number,
    cap: RGB,
  ) => {
    const edge = (r: number, y: number, slope = 0) =>
      outline.map(([u, v]): Point => [x + u * w * r, y + u * slope, z + v * d * r]);
    const shoulder = edge(
        1,
        top - Math.min(0.046, (top - base) * 0.47),
        Math.sin(72 * x) * 0.018,
      ),
      crown = edge(0.81, top);
    joinRings(face, cap === moss ? slate : granite, edge(0.87, base), shoulder, false);
    joinRings(face, cap, shoulder, crown, false);
    joinRings(face, cap, crown, edge(0, top), true);
  };
  stone(-0.109, -0.102, 0.21, 0.188, 0, 0.232, slate);
  stone(-0.132, -0.156, 0.183, 0.146, 0.211, 0.389, granite);
  stone(-0.15, -0.185, 0.145, 0.088, 0.358, 0.541, slate);
  stone(0.14, -0.037, 0.191, 0.145, 0.076, 0.274, dry);
  stone(0.007, -0.17, 0.083, 0.073, 0.222, 0.455, moss);
  stone(-0.247, -0.118, 0.069, 0.095, 0.44, 0.587, moss);
  stone(-0.254, 0.003, 0.082, 0.092, 0.147, 0.406, moss);
  stone(-0.253, 0.102, 0.067, 0.062, 0.08, 0.201, moss);
  stone(-0.018, 0.023, 0.057, 0.06, 0.192, 0.304, moss);
  stone(-0.012, 0.123, 0.043, 0.047, 0.083, 0.174, slate);
  stone(0.116, 0.112, 0.06, 0.047, 0.082, 0.19, moss);
  stone(0.24, 0.106, 0.057, 0.052, 0.083, 0.149, granite);
  for (const [x, y, z] of [
    [-0.246, 0.574, -0.124],
    [-0.26, 0.389, 0.018],
    [0.006, 0.447, -0.176],
    [0.133, 0.184, 0.13],
  ] as const)
    for (let i = -2; i <= 2; i++) {
      const tip: Point = [
        x + 0.029 * i,
        y + 0.075 - i * i * 0.009,
        z + Math.sin(i * 2) * 0.035,
      ];
      face(
        i % 2 ? [95, 152, 16] : [12, 69, 21],
        [x - 0.011, y, z],
        [x + 0.011, y, z],
        tip,
      );
    }

  // A thin sheet bends over each lip and breaks into white tongues as it lands.
  for (const [x, y, z, bottom, width] of [
    [-0.143, 0.541, -0.097, 0.389, 0.102],
    [-0.128, 0.389, -0.01, 0.232, 0.134],
    [-0.118, 0.232, 0.086, level, 0.155],
  ] as const) {
    for (let i = 0; i < 7; i++) {
      const p = (j: number, h: number, d: number, spread = 1): Point => [
        x + (j / 7 - 0.5) * width * spread,
        h,
        z + d,
      ];
      const j = i + 1,
        crest = (k: number) =>
          p(k, bottom + 0.026 + Math.sin(k * 2.7 + y * 31) * 0.013, 0.041, 1.08);
      face(
        water,
        p(i, y + 0.006, -0.066),
        p(j, y + 0.006, -0.066),
        p(j, y + 0.006, 0),
        p(i, y + 0.006, 0),
      );
      face(
        i % 3 ? aqua : foam,
        p(i, y + 0.006, 0),
        p(j, y + 0.006, 0),
        p(j, y - 0.021, 0.023),
        p(i, y - 0.021, 0.023),
      );
      face(
        i % 3 ? aqua : [68, 207, 222],
        p(i, y - 0.021, 0.023),
        p(j, y - 0.021, 0.023),
        crest(j),
        crest(i),
      );
      face(
        foam,
        crest(i),
        crest(j),
        p(j, bottom + 0.008, 0.066, 1.24),
        p(i, bottom + 0.008, 0.066, 1.24),
      );
    }
  }
  for (const s of [-1, 1]) {
    const x = -0.118 + s * 0.078;
    face(
      foam,
      [x, level, 0.126],
      [x + s * 0.019, level + 0.05, 0.138],
      [x + s * 0.022, level, 0.148],
    );
    face(
      aqua,
      [x, level + 0.003, 0.15],
      [-0.115, level + 0.003, 0.177],
      [-0.115, level + 0.003, 0.188],
    );
  }
  // A single maple leaf rides on the far side of the foam.
  for (let i = -2; i <= 2; i++) {
    const leaf = (k: number, r: number): Point => [
      0.151 + r * Math.sin(k * 0.8),
      level + 0.009 + r * 0.72 * Math.cos(k * 0.8),
      0.193 - r * 0.74 * Math.cos(k * 0.8),
    ];
    face(
      i % 2 ? [255, 53, 3] : [224, 13, 3],
      [0.151, level + 0.007, 0.211],
      leaf(i - 0.5, 0.021),
      leaf(i, 0.045),
      leaf(i + 0.5, 0.021),
    );
  }
  if (!satchel) return;

  const leather: RGB = [135, 39, 7],
    flap: RGB = [204, 75, 13],
    seam: RGB = [60, 13, 3],
    brass: RGB = [255, 163, 26],
    scarlet: RGB = [221, 3, 7],
    paper: RGB = [255, 225, 164];
  // Round the gussets, then fold the front down to a brass clasp.
  const bag = (w: number, y: number, d: number) =>
    outline.map(([x, z]): Point => [0.158 + x * w, y, 0.013 + z * d]);
  let last = bag(0.124, 0.274, 0.064);
  for (const [w, y, d, colour] of [
    [0.15, 0.304, 0.084, seam],
    [0.154, 0.444, 0.076, leather],
    [0.141, 0.464, 0.061, seam],
    [0, 0.473, 0, leather],
  ] as const) {
    const next = bag(w, y, d);
    joinRings(face, colour, last, next, !w);
    last = next;
  }
  for (const s of [-1, 1]) {
    const x = 0.158 + s * 0.138,
      corner: Point = [x, 0.399, 0.105],
      tip: Point = [0.158, 0.356, 0.114];
    face(
      flap,
      [0.158, 0.493, 0.013],
      [x, 0.485, 0.013],
      [x, 0.46, 0.101],
      [0.158, 0.468, 0.107],
    );
    face(flap, [0.158, 0.468, 0.107], [x, 0.46, 0.101], corner, tip);
    face(seam, corner, tip, [0.158, 0.343, 0.111], [x, 0.386, 0.102]);
    face(leather, [x, 0.485, 0.013], [x, 0.46, 0.101], corner, [x, 0.392, 0.013]);
    for (let i = 0; i < 6; i++) {
      const u = 0.158 + s * (0.04 + i * 0.016),
        h = 0.38 + i * 0.005,
        z = 0.113 - i * 0.001;
      face(
        straw,
        [u, h, z],
        [u + s * 0.009, h + 0.003, z],
        [u + s * 0.009, h + 0.007, z],
        [u, h + 0.004, z],
      );
    }
    plank(face, brass, 0.158 + s * 0.113, 0.43, 0.109, 0.016, 0.016, 0.012);
    plank(face, brass, 0.158 + s * 0.024, 0.336, 0.122, 0.009, 0.048, 0.012);
    plank(face, brass, 0.158, 0.355 + s * 0.022, 0.122, 0.056, 0.009, 0.012);
  }
  plank(face, seam, 0.158, 0.314, 0.109, 0.038, 0.08, 0.014);
  plank(face, brass, 0.158, 0.346, 0.124, 0.009, 0.03, 0.011);
  const brand = ([x, y]: Point): Point => [
    0.158 + 0.36 * x,
    0.405 + 0.36 * y,
    0.113 - 0.021 * y,
  ];
  twinPeaks(
    (colour, a, b, c, d) => face(colour, brand(a), brand(b), brand(c), d && brand(d)),
    0,
    0,
    0,
  );

  // An open roll of survey paper tied in blue thread.
  const roll = (u: number, r: number) =>
    Array.from({ length: 10 }, (_, i): Point => {
      const a = (i * Math.PI) / 5,
        v = r * Math.cos(a);
      return [
        0.053 + u - v * 0.43,
        0.43 + 0.43 * u + v,
        -0.026 + 0.18 * u + r * Math.sin(a),
      ];
    });
  for (const [a, b, colour] of [
    [0, 0.15, paper],
    [0.15, 0.172, canvas.snow],
    [0.172, 0.25, paper],
  ] as const)
    joinRings(face, colour, roll(a, 0.04), roll(b, 0.04), false);
  joinRings(face, straw, roll(0.25, 0.04), roll(0.25, 0.027), false);
  joinRings(face, crate, roll(0.25, 0.027), roll(0.232, 0), true);

  // Thread the loose end between the stones, just clear of the water.
  let left: Point = [0.031, 0.452, 0.106],
    right: Point = [0.059, 0.43, 0.107];
  for (const [x, y, z] of [
    [0.007, 0.409, 0.111],
    [0.014, 0.291, 0.123],
    [0.045, 0.171, 0.14],
    [0.067, 0.113, 0.202],
  ] as const) {
    const a: Point = [x - 0.021, y, z],
      b: Point = [x + 0.021, y, z + 0.006];
    face(scarlet, left, right, b, a);
    face(
      [109, 2, 4],
      right,
      b,
      [b[0] + 0.002, b[1], b[2] - 0.006],
      [right[0] + 0.002, right[1], right[2] - 0.006],
    );
    left = a;
    right = b;
  }
  for (const y of [0.217, 0.244, 0.271])
    plank(
      face,
      seam,
      0.014 + (0.291 - y) * 0.26,
      y,
      0.128 + (0.291 - y) * 0.14,
      0.009,
      0.009,
      0.003,
    );
};

const koiPond = (face: Face) => {
  const stone: RGB = [67, 74, 81],
    slate: RGB = [32, 38, 48],
    rim: RGB = [141, 146, 141],
    water: RGB = [3, 65, 77],
    deep: RGB = [3, 43, 53],
    foam: RGB = [146, 238, 242],
    bamboo: RGB = [126, 117, 24],
    node: RGB = [58, 60, 10];
  const level = 0.226;
  // A shadow under the coping stones and a dark waterline give the basin depth.
  const edge = (i: number, r: number, y: number): Point => [
    r * Math.cos((i * Math.PI) / 6),
    y,
    r * Math.sin((i * Math.PI) / 6),
  ];
  for (let i = 0; i < 12; i++) {
    const band = (colour: RGB, r: number, y: number, s: number, h: number) =>
      face(colour, edge(i, r, y), edge(i + 1, r, y), edge(i + 1, s, h), edge(i, s, h));
    band(slate, 0.288, 0, 0.288, 0.028);
    band(stone, 0.288, 0.028, 0.317, 0.045);
    face(
      stone,
      edge(i, 0.317, 0.045),
      edge(i + 1, 0.317, 0.045),
      edge(i + 1, 0.317, 0.181),
      edge(i, 0.317, 0.181),
      "stone",
    );
    band(slate, 0.317, 0.181, 0.35, 0.194);
    band(i % 3 ? stone : slate, 0.35, 0.194, 0.35, 0.232);
    band(rim, 0.35, 0.232, 0.34, 0.244);
    band(i % 2 ? rim : [112, 121, 124], 0.34, 0.244, 0.27, 0.244);
    band(stone, 0.27, 0.244, 0.263, level);
    band(deep, 0.263, level, 0.24, level);
    face(water, edge(i, 0.24, level), edge(i + 1, 0.24, level), [0, level, 0]);
  }

  // Hollow bamboo fed by an upright at the far edge. The stream curves
  // away from the mouth into two broken rings on the water.
  const along = (d: number, y: number, w: number): Point => [
    -0.248 + 0.8 * d - 0.6 * w,
    y,
    -0.183 + 0.6 * d + 0.8 * w,
  ];
  for (let i = 0; i < 8; i++) {
    const stalk = (j: number, y: number): Point => [
      -0.248 + 0.03 * Math.cos((j * Math.PI) / 4),
      y,
      -0.183 + 0.03 * Math.sin((j * Math.PI) / 4),
    ];
    const tube = (j: number, d: number, r: number) =>
      along(
        d,
        0.465 - d * 0.2 + r * Math.cos((j * Math.PI) / 4),
        r * Math.sin((j * Math.PI) / 4),
      );
    const next = i + 1;
    for (const [low, high, colour] of [
      [0.238, 0.332, bamboo],
      [0.332, 0.348, node],
      [0.348, 0.42, bamboo],
      [0.42, 0.487, rope],
      [0.487, 0.54, bamboo],
    ] as const)
      face(colour, stalk(i, low), stalk(next, low), stalk(next, high), stalk(i, high));
    face(straw, stalk(i, 0.54), stalk(next, 0.54), along(0, 0.54, 0));
    for (const [start, end, colour] of [
      [-0.025, 0.092, bamboo],
      [0.092, 0.104, node],
      [0.104, 0.17, bamboo],
    ] as const)
      face(
        colour,
        tube(i, start, 0.026),
        tube(next, start, 0.026),
        tube(next, end, 0.026),
        tube(i, end, 0.026),
      );
    face(
      straw,
      tube(i, 0.17, 0.026),
      tube(next, 0.17, 0.026),
      tube(next, 0.17, 0.018),
      tube(i, 0.17, 0.018),
    );
    face(rope, tube(i, 0.17, 0.018), tube(next, 0.17, 0.018), along(0.17, 0.431, 0));
    const ripple = (j: number, r: number) =>
      along(
        0.205 + r * Math.cos((j * Math.PI) / 4),
        level + 0.002,
        r * Math.sin((j * Math.PI) / 4),
      );
    const r = i % 4 === 0 ? 0.028 : 0.046;
    face(
      foam,
      ripple(i, r),
      ripple(next, r),
      ripple(next, r + 0.007),
      ripple(i, r + 0.007),
    );
  }
  for (const side of [-1, 1]) {
    const w = 0.011 * side;
    const colour: RGB = side > 0 ? foam : [40, 172, 202];
    face(
      colour,
      along(0.17, 0.43, w),
      along(0.17, 0.437, 0),
      along(0.194, 0.406, 0),
      along(0.19, 0.403, w),
    );
    face(
      colour,
      along(0.19, 0.403, w),
      along(0.194, 0.406, 0),
      along(0.21, level, 0),
      along(0.2, level, w),
    );
  }

  // Notched lily pads, with a small bloom on the nearest one.
  for (const [x, z, r, angle] of [
    [-0.06, 0.194, 0.032, 2.4],
    [0.015, 0.19, 0.045, 0.25],
    [0.184, -0.048, 0.039, 1.2],
  ] as const) {
    const leaf = (i: number): Point => [
      x + r * Math.cos(angle + (i * Math.PI) / 4),
      level + 0.004,
      z + r * Math.sin(angle + (i * Math.PI) / 4),
    ];
    for (let i = 0; i < 7; i++)
      face(i < 4 ? [66, 131, 18] : [34, 92, 12], leaf(i), leaf(i + 1), [
        x,
        level + 0.009,
        z,
      ]);
  }
  for (let i = 0; i < 6; i++) {
    const petal = (t: number, r: number, h: number): Point => [
      0.015 + r * Math.cos((t * Math.PI) / 3),
      level + h,
      0.19 + r * Math.sin((t * Math.PI) / 3),
    ];
    const centre: Point = [0.015, level + 0.012, 0.19];
    const tip = petal(i, 0.028, 0.03);
    face([239, 51, 106], centre, petal(i - 0.5, 0.015, 0.011), tip);
    face([255, 158, 193], centre, petal(i + 0.5, 0.015, 0.011), tip);
  }

  // Broad white and vermilion patches follow the fish's curved backs.
  // Keep the forked tails and side fins distinct at the low viewing angle.
  const white: RGB = [255, 249, 215],
    orange: RGB = [255, 34, 2];
  for (const [x, z, angle, nose] of [
    [0.056, -0.133, 0.05, orange],
    [-0.115, 0.073, -2.99, white],
    [0.095, 0.068, -0.62, orange],
  ] as const) {
    const p = (d: number, w: number, y = 0.004): Point => [
      x + d * Math.cos(angle) - w * Math.sin(angle),
      level + y,
      z + d * Math.sin(angle) + w * Math.cos(angle),
    ];
    for (const s of [-1, 1]) {
      face(white, p(-0.054, 0.014), p(-0.095, 0.014 + s * 0.033), p(-0.076, 0.014));
      face(white, p(0.027, s * 0.02), p(-0.008, s * 0.05), p(-0.011, s * 0.023));
      const tail = p(-0.063, 0.012 + s * 0.007),
        tip = p(0.085, s * 0.012);
      const flank = p(-0.021, s * 0.023),
        gill = p(0.021 + 0.012 * s, s * 0.03);
      const cheek = p(0.058, s * 0.026);
      face(orange, tail, flank, p(-0.032, 0, 0.011), p(-0.063, 0.012, 0.006));
      face(white, flank, gill, p(0.009, -0.002, 0.014), p(-0.032, 0, 0.011));
      face(orange, gill, cheek, p(0.043, 0, 0.015), p(0.009, -0.002, 0.014));
      face(nose, cheek, tip, p(0.085, 0, 0.008), p(0.043, 0, 0.015));
      face(
        iron,
        p(0.056, s * 0.019, 0.009),
        p(0.069, s * 0.017, 0.01),
        p(0.064, s * 0.012, 0.012),
      );
    }
  }
};

const parcel = (
  face: Face,
  x: number,
  y: number,
  w: number,
  h: number,
  d: number,
  fabric: RGB,
) => {
  const half = w * 0.5,
    edge = d * 0.5,
    top = y + h;
  // Both ends face the road on some deliveries. Paint the slats, braces
  // and rivets on each panel and wrap a continuous cloth over all four edges.
  for (const side of [-1, 1]) {
    const z = side * edge,
      end = x + side * half;
    face(
      crate,
      [x - half, y, z],
      [x + half, y, z],
      [x + half, top, z],
      [x - half, top, z],
      "crate",
    );
    face(
      crate,
      [end, y, -edge],
      [end, y, edge],
      [end, top, edge],
      [end, top, -edge],
      "crate",
    );
    face(
      fabric,
      [end, top, -edge],
      [end, top, edge],
      [end + side * 0.012, top - h * 0.24, edge * 0.85],
      [end + side * 0.016, top - h * 0.14, -edge * 0.8],
    );
    face(
      fabric,
      [x - half, top, z],
      [x + half, top, z],
      [x + half * 0.87, top - h * 0.22, z + 0.012 * side],
      [x - half * 0.85, top - h * 0.45, z + 0.02 * side],
    );
    for (const p of [-0.54, 0.54]) {
      const u = x + p * half;
      face(
        straw,
        [u - 0.014, y, z + side * 0.029],
        [u + 0.014, y, z + side * 0.029],
        [u + 0.014, top + 0.004, z + side * 0.01],
        [u - 0.014, top + 0.004, z + side * 0.01],
      );
    }
  }
  face(
    fabric,
    [x - half, top, -edge],
    [x + half, top, -edge],
    [x + half, top, edge],
    [x - half, top, edge],
  );
  for (const p of [-0.54, 0.54]) {
    const u = x + p * half;
    face(
      straw,
      [u - 0.014, top + 0.004, -edge - 0.01],
      [u + 0.014, top + 0.004, -edge - 0.01],
      [u + 0.014, top + 0.004, edge + 0.01],
      [u - 0.014, top + 0.004, edge + 0.01],
    );
  }
};

/** Pull the same loaded cart seen at the posts, pivoting both wheels about the axle. */
export function createMovingCart(parent: Group) {
  const root = new Group();
  const bed = new Group();
  const axle = new Group();
  const radius = 0.252;
  const body = createStreetBatch(bed, "cart-bed");
  const wheels = createStreetBatch(axle, "cart-wheels");
  const centre = new Matrix4().makeTranslation(0.3, -radius, 0);
  body.add(
    centre,
    () => true,
    (frame) => {
      wheels.add(
        centre,
        () => true,
        (rim) => {
          handcart(
            frame(0, 1, 0, canvas.sand),
            canvas.sand,
            false,
            rim(0, 1, 0, canvas.sand),
          );
        },
      );
    },
  );
  body.prepare();
  wheels.prepare();
  bed.rotation.z = 0.43;
  root.add(bed, axle);
  parent.add(root);
  return {
    move: (yaw: number, distance: number, rise: number) => {
      root.rotation.y = yaw - Math.PI / 2;
      root.position.set(-Math.sin(yaw) * 1.12, radius + rise, -Math.cos(yaw) * 1.12);
      axle.rotation.z -= distance / radius;
    },
    dispose: () => {
      body.dispose();
      wheels.dispose();
      root.removeFromParent();
    },
  };
}

const handcart = (face: Face, fabric: RGB, tipped: boolean, wheel = face) => {
  plank(face, bark, -0.24, 0.23, 0, 1.05, 0.08, 0.56);
  plank(face, rope, 0.2, 0, 0, 0.066, 0.23, 0.39);
  plank(face, iron, -0.3, 0.215, 0, 0.076, 0.076, 0.702);
  for (const side of [-1, 1]) {
    plank(face, timber, 0.49, 0.24, side * 0.215, 0.6, 0.046, 0.048);
    const x = -0.3,
      z = side * 0.35;
    const edge = (i: number, r: number, inset = 0): Point => [
      x + Math.cos((i * Math.PI) / 4) * r,
      0.252 + Math.sin((i * Math.PI) / 4) * r,
      z - side * inset,
    ];
    for (let i = 0; i < 8; i++) {
      wheel(
        iron,
        edge(i, 0.252),
        edge(i + 1, 0.252),
        edge(i + 1, 0.252, 0.047),
        edge(i, 0.252, 0.047),
      );
      wheel(
        iron,
        edge(i, 0.252),
        edge(i + 1, 0.252),
        edge(i + 1, 0.207),
        edge(i, 0.207),
      );
      if (i < 4)
        wheel(
          cut,
          edge(i - 0.09, 0.213),
          edge(i + 0.09, 0.213),
          edge(i + 3.91, 0.213),
          edge(i + 4.09, 0.213),
        );
    }
    wheel(
      straw,
      [x - 0.043, 0.21, z + side * 0.002],
      [x + 0.043, 0.21, z + side * 0.002],
      [x + 0.043, 0.294, z + side * 0.002],
      [x - 0.043, 0.294, z + side * 0.002],
    );
  }
  parcel(face, -0.46, 0.31, 0.52, 0.45, 0.5, fabric);
  if (!tipped) parcel(face, 0.016, 0.31, 0.39, 0.31, 0.46, straw);
};

const woodpile = (face: Face) => {
  const wrap = [
    [-0.25, 0.002],
    [-0.332, 0.143],
    [-0.085, 0.572],
    [0.085, 0.572],
    [0.332, 0.143],
    [0.25, 0.002],
  ] as const;
  for (const z of [-0.2, 0.2]) {
    let start = wrap[0] as readonly [number, number];
    for (const end of wrap.slice(1)) {
      const [x, y] = start,
        [u, v] = end;
      face(
        straw,
        [x, y, z - 0.018],
        [u, v, z - 0.018],
        [u, v, z + 0.018],
        [x, y, z + 0.018],
      );
      start = end;
    }
  }
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.163;
    const h = i === 1 ? 0.423 : 0.143;
    const d = 0.31 + 0.026 * i;
    const edge = (j: number, z: number): Point => [
      x + Math.cos((j * Math.PI) / 3) * 0.165,
      h + Math.sin((j * Math.PI) / 3) * 0.165,
      z,
    ];
    for (const sign of [-1, 1]) {
      const z = sign * (d + 0.001);
      face(bark, [x - 0.02, h, z], [x + 0.013, h - 0.022, z], [x + 0.14, h + 0.03, z]);
    }
    for (let j = 0; j < 6; j++) {
      face(
        j % 2 ? bark : rope,
        edge(j, -d),
        edge(j + 1, -d),
        edge(j + 1, d),
        edge(j, d),
      );
      for (const z of [-d, d]) face(cut, edge(j, z), edge(j + 1, z), [x, h, z]);
    }
  }
};
