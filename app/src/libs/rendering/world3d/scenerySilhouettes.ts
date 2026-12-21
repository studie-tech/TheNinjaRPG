import { Mesh, type Object3D } from "three";
import { placeBarrels } from "@/libs/rendering/world3d/plantGeometry";
import {
  type Point,
  plantBuilder,
  type RGB,
} from "@/libs/rendering/world3d/treeDetail";

/** Small shapes in the source mesh's coordinates, including its material and wind attributes. */
export const scenerySilhouette = (id: string, source: Object3D) => {
  const pine = id.startsWith("tree.snow.pine-");
  const cedar = id.startsWith("woodland.cedar-");
  const gold = id.startsWith("woodland.golden-tree-");
  const oak = gold || id.startsWith("woodland.oak-");
  const barrel = /^cactus\.(barrel|cluster)-/.test(id);
  const cactus = id.startsWith("cactus.saguaro-");
  const rock = /^rock\.(grey|sand|slate)-/.test(id);
  if (!pine && !cedar && !oak && !cactus && !barrel && !rock) return;
  const mesh =
    source instanceof Mesh
      ? source
      : source.children.length === 1
        ? source.children[0]
        : undefined;
  if (!(mesh instanceof Mesh)) return;
  const geometry = mesh.geometry;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  const bounds = geometry.boundingBox;
  if (!bounds) return;
  const { point, positions, indices, finish } = plantBuilder();
  const stem = (
    path: [x: number, y: number, r: number, lean?: number][],
    sides: number,
    colour: RGB,
  ) => {
    for (const [tier, [x, y, r, lean = 0]] of path.entries()) {
      const start = positions.length / 3;
      for (let j = 0; j < sides; j++) {
        const a = (j * 2 * Math.PI) / sides;
        const here = point(
            [
              x + Math.cos(a) * r * Math.cos(lean),
              y - Math.cos(a) * r * Math.sin(lean),
              Math.sin(a) * r,
            ],
            colour,
          ),
          next = start + ((j + 1) % sides);
        if (tier)
          indices.push(here - sides, here, next, here - sides, next, next - sides);
        if (tier === path.length - 1 && j > 0 && j < sides - 1)
          indices.push(start, next, here);
      }
    }
  };
  // Alternate high and low points around the outline so the same fan carries
  // a lit crest and a shaded underside from street level and overhead.
  const lobe = (
    [x, y, z]: Point,
    [rx, ry, rz]: Point,
    angle: number,
    top: RGB,
    edge: RGB,
    shade: RGB,
    needles = false,
  ) => {
    const apex = point(
      [x + (needles ? 0 : 0.109 * rx * Math.sin(angle)), y + ry, z],
      top,
    );
    const bottom = point([x, y - ry, z], shade);
    for (let i = 0; i < 6; i++) {
      const a = angle + (i * Math.PI) / 3;
      const r = needles && i % 2 ? 0.915 : 1;
      const rise = needles ? (i % 2 ? -0.51 : -0.98) : i % 2 ? -0.284 : 0.284;
      const here = point(
        [x + Math.cos(a) * rx * r, y + ry * rise, z + Math.sin(a) * rz * r],
        i % 2 === 0 && needles ? shade : edge,
      );
      const next = i === 5 ? bottom + 1 : here + 1;
      indices.push(apex, next, here, bottom, here, next);
    }
  };
  const height = bounds.max.y;
  if (rock) {
    // Published stones use different node transforms and palettes. Sample
    // their compressed local geometry once so each batch keeps its tint.
    const color = geometry.getAttribute("color");
    if (!color?.count) return;
    let r = 0,
      g = 0,
      b = 0;
    for (let i = 0; i < color.count; i++) {
      r += color.getX(i);
      g += color.getY(i);
      b += color.getZ(i);
    }
    const tone = (scale: number): RGB => [
      (r * scale) / color.count,
      (g * scale) / color.count,
      (b * scale) / color.count,
    ];
    const stone = (
      x: number,
      y: number,
      z: number,
      rx: number,
      ry: number,
      rz: number,
    ) => lobe([x, y, z], [rx, ry, rz], x + 0.12, tone(255), tone(233), tone(169));
    if (id.startsWith("rock.slate-")) {
      stem(
        [
          [0, -0.87, 0.695],
          [-0.06, 0.451, 0.547],
          [0.021, 1, 0.074],
        ],
        5,
        tone(253),
      );
      stone(-0.664, -0.82, 0.27, 0.26, 0.18, 0.24);
      stone(0.528, -0.793, -0.19, 0.32, 0.207, 0.27);
    } else {
      stone(-0.05, 0, 0, 0.79, 0.61, 0.72);
      stone(-0.62, -0.23, 0.15, 0.38, 0.31, 0.3);
      stone(0.57, -0.2, -0.07, 0.43, 0.34, 0.33);
    }
  } else if (barrel) {
    // At a few pixels wide the ribs read as alternating bands of colour.
    // Split the rim to keep the flower's red out of the green shoulders.
    placeBarrels(id, (x, z, scale) => {
      const sides = scale === 1 ? 8 : 5;
      const tip = point([x, 1.44 * scale, z], [255, 143, 24]);
      const rings: [height: number, radius: number, light: RGB, dark: RGB][] = [
        [-0.018, 0.302, [9, 31, 10], [3, 12, 7]],
        [0.466, 0.519, [20, 59, 10], [3, 14, 7]],
        [0.927, 0.46, [37, 69, 9], [7, 25, 9]],
        [1.192, 0.184, [63, 94, 15], [15, 46, 9]],
      ];
      const rim: Point[] = [];
      for (const [tier, [height, radius, light, dark]] of rings.entries()) {
        const start = positions.length / 3;
        for (let j = 0; j < sides; j++) {
          const a = (2 * Math.PI * j) / sides + 0.08 + x;
          const p: Point = [
            x + Math.cos(a) * radius * scale,
            height * scale,
            z + Math.sin(a) * radius * scale,
          ];
          const here = point(p, j % 2 ? dark : light);
          const next = start + ((j + 1) % sides);
          if (tier)
            indices.push(here - sides, here, next, here - sides, next, next - sides);
          if (tier === rings.length - 1) rim.push(p);
        }
      }
      const start = positions.length / 3;
      for (const [j, p] of rim.entries()) {
        const here = point(p, [218, 27, 21]);
        indices.push(tip, start + ((j + 1) % sides), here);
      }
    });
  } else if (cactus) {
    const green: RGB = [20, 54, 14];
    stem(
      [
        [0, 0, 0.191],
        [0, 2.69, 0.226],
        [0, 2.986, 0.139],
      ],
      5,
      green,
    );
    for (const sign of [-1, 1]) {
      const elbow = sign > 0 ? 1.24 : 0.97;
      const end = sign > 0 ? 2.37 : 1.98;
      stem(
        [
          [0.111 * sign, elbow, 0.151, sign * 1.53],
          [0.488 * sign, elbow + 0.084, 0.18, sign * 0.834],
          [0.614 * sign, elbow + 0.36, 0.15],
          [0.614 * sign, end, 0.122],
        ],
        4,
        green,
      );
    }
  } else if (oak) {
    const top: RGB = gold ? [152, 141, 29] : [96, 125, 18],
      edge: RGB = gold ? [101, 93, 15] : [45, 77, 12],
      shade: RGB = gold ? [47, 46, 8] : [12, 36, 9];
    stem(
      [
        [0, 0, 0.36],
        [-0.107, 3.54, 0.198],
      ],
      4,
      [37, 20, 11],
    );
    const centres: Point[] = [
      [1.17, 3.51, 0.38],
      [0.13, 3.17, 0.99],
      [-1.21, 3.72, 0.32],
      [-0.56, 3.4, -0.9],
      [0.91, 3.2, -0.78],
      [0.47, 4.76, -0.13],
      [-0.57, 4.55, 0.13],
    ];
    for (const [i, p] of centres.entries())
      lobe(
        p,
        i < 5 ? [1.32, 1.04, 1.31] : [1.46, 1.33, 1.44],
        i * 1.83,
        top,
        edge,
        shade,
      );
  } else {
    stem(
      [
        [0, -0.04, 0.24],
        [0, 3.82, 0.118],
      ],
      3,
      [35, 17, 8],
    );
    const light: RGB = pine ? [175, 207, 238] : [22, 57, 38],
      edge: RGB = pine ? [91, 152, 188] : [15, 42, 27];
    for (let i = 0; i < 6; i++) {
      const radius = 2.14 - i * 0.337;
      lobe(
        [0, height - 4.58 + 0.79 * i, 0],
        [radius, 0.97 - i * 0.068, radius],
        i * 2.39,
        light,
        edge,
        [7, 24, 20],
        true,
      );
    }
  }
  return finish();
};
