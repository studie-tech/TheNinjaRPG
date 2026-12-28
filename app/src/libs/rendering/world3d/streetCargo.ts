import { Box3, type Camera, Frustum, type Group, Matrix4, Vector3 } from "three";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import {
  createStreetBatch,
  type Face,
  type Point,
  type RGB,
} from "@/libs/rendering/world3d/streetBatch";

export type StreetCargo = {
  kind: "cart" | "overturnedCart" | "firewood" | "supplies" | "lantern";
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
};
export const cargoHalfDepth = 0.38;

/** Cull street deliveries independently of the buildings beside them. */
export const createStreetCargo = (
  container: Group,
  items: StreetCargo[],
  shade?: FoundationShade,
) => {
  const batch = createStreetBatch(container, "village-street-cargo", shade?.light);
  const eye = new Vector3(),
    inverse = new Matrix4(),
    clip = new Matrix4(),
    view = new Frustum();
  let reach = Infinity;
  for (const { x, y, z, yaw, kind, cloth } of items) {
    const transform = new Matrix4().makeRotationY(yaw).setPosition(x, y, z);
    const w = cargoHalfWidth[kind],
      depth =
        kind === "lantern" ? w : kind === "overturnedCart" ? 0.53 : cargoHalfDepth,
      height = kind === "lantern" ? 0.58 : 0.9,
      centre = new Vector3(x, y + (kind === "lantern" ? 0.29 : 0.4), z);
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
      if (kind === "lantern") snowLantern(face);
      else if (kind === "firewood") woodpile(face);
      else if (kind === "cart" || kind === "overturnedCart")
        handcart(face, fabric, kind === "overturnedCart");
      else {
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

// Chamfered corner posts frame four paper panels. The panels share the
// street lantern's UV band, light level and painted ribs.
const snowLantern = (face: Face) => {
  const paper: RGB = [255, 183, 74],
    snow: RGB = [214, 231, 252],
    rim: RGB = [124, 156, 205],
    slate: RGB = [42, 48, 69];
  for (let i = 0; i < 4; i++) {
    const dx = Math.sin((i * Math.PI) / 2),
      dz = Math.cos((i * Math.PI) / 2);
    const p = (x: number, y: number, z: number): Point => [
      x * dz + z * dx,
      y,
      z * dz - x * dx,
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
    side(slate, 0, 0.159, 0.156, 0.17);
    side(rim, 0.156, 0.17, 0.18, 0.116);
    face(
      paper,
      p(-0.096, 0.17, 0.135),
      p(0.096, 0.17, 0.135),
      p(0.106, 0.47, 0.15),
      p(-0.106, 0.47, 0.15),
      1,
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
    side(snow, 0.525, 0.197, 0.606, 0.038);
    face(slate, p(-0.038, 0.606, 0.038), p(0.038, 0.606, 0.038), [0, 0.669, 0]);
  }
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

const handcart = (face: Face, fabric: RGB, tipped: boolean) => {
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
      face(
        iron,
        edge(i, 0.252),
        edge(i + 1, 0.252),
        edge(i + 1, 0.252, 0.047),
        edge(i, 0.252, 0.047),
      );
      face(
        iron,
        edge(i, 0.252),
        edge(i + 1, 0.252),
        edge(i + 1, 0.207),
        edge(i, 0.207),
      );
      if (i < 4)
        face(
          cut,
          edge(i - 0.09, 0.213),
          edge(i + 0.09, 0.213),
          edge(i + 3.91, 0.213),
          edge(i + 4.09, 0.213),
        );
    }
    face(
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
