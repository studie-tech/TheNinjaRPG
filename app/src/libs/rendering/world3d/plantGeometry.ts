import alea from "alea";
import {
  type BufferGeometry,
  DoubleSide,
  FrontSide,
  Mesh,
  MeshStandardMaterial,
  Uint8BufferAttribute,
} from "three";
import {
  createGroundCover,
  floweringPatch,
} from "@/libs/rendering/world3d/groundCover";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";
import {
  type Point,
  plantBuilder,
  type RGB,
  treeProfile,
} from "@/libs/rendering/world3d/treeDetail";

/** These profiles share their geometry across all instances in a sector.
 * Destinations with their own pick surface always keep the authored model. */
export const acquirePlant = (id: string, height: number, winter: boolean) => {
  const pine = id.startsWith("tree.snow.pine-");
  const cedar = id.startsWith("woodland.cedar-");
  const tree = treeProfile(id);
  let geometry: BufferGeometry;
  if (pine || cedar) geometry = pineGeometry(height, false, pine);
  else if (tree) geometry = tree(false);
  else if (/^cactus\.(saguaro|barrel|cluster)-/.test(id)) geometry = cactusGeometry(id);
  else if (winter && id.startsWith("woodland.flower-bush-")) geometry = berryGeometry();
  else if (id.startsWith("ground-detail.flowers-")) geometry = createVergeFlowers();
  else if (id.startsWith("ground-detail.")) {
    const cover = createGroundCover(id, height);
    if (!cover) return;
    geometry = cover;
  } else if (
    id === "camp.bush-desert" ||
    id === "camp.bush-snow" ||
    id === "camp.bush-ground"
  )
    geometry = shrub(id);
  else return;
  const mesh = new Mesh(
    geometry,
    new MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.96,
      side: pine || cedar ? FrontSide : DoubleSide,
    }),
  );
  if (id.startsWith("cactus.")) paintCactus(mesh.material);
  return {
    mesh,
    resource: Promise.resolve({ scene: mesh }),
    distant:
      pine || cedar
        ? () => pineGeometry(height, true, pine)
        : tree
          ? () => tree(true)
          : undefined,
    release: () => {
      mesh.geometry.dispose();
      mesh.material.dispose();
    },
  };
};

/** A snow pillow and a separate, darker spray of needles share the outer
 * edge of each branch. Stagger the whorls to break up the cone in profile. */
const pineGeometry = (height: number, distant: boolean, snowy: boolean) => {
  const random = alea("fir");
  const sprays: number[] = [];
  const { point, branch, indices, positions, finish } = plantBuilder();
  const stem = (base: number, foot: number, top: number, tip: number, bark: RGB) => {
    const n = distant ? 6 : 9;
    for (let i = 0; i < n; i++) {
      const a = branch((i * 2 * Math.PI) / n, base),
        b = branch(((i + 1) * 2 * Math.PI) / n, base);
      const p = point(a(foot, 0, 0), bark),
        q = point(b(foot, 0, 0), bark);
      const s = point(a(tip, 0, base - top), bark),
        r = point(b(tip, 0, base - top), bark);
      indices.push(p, s, r, p, r, q);
    }
  };
  const snow: RGB = snowy ? [174, 207, 238] : [22, 57, 38],
    needles: RGB = [7, 24, 20],
    bark: RGB = [33, 15, 8];
  stem(-0.06, 0.21, 6.39, 0.034, bark);
  if (!distant) stem(-0.06, 0.47, 0.143, 0.199, snowy ? snow : bark);
  // Keep the wide lower tiers aligned. Fewer tips suffice near the peak.
  const levels = distant ? [8, 8, 7, 5, 4, 4, 3, 3, 3] : [8, 8, 7, 6, 6, 6, 5, 4, 4];
  for (const [tier, count] of levels.entries()) {
    const progress = tier / (levels.length - 1);
    const origin = 2.31 + progress * (5.07 - 0.88 * progress);
    const spread = 1.99 - 1.64 * progress;
    const turn = tier * 2.39;
    if (distant) {
      const peak = point([0, origin, 0], snow);
      const centre = point([0, origin - 1.08, 0], needles);
      const start = positions.length / 3;
      for (let j = 0; j < count * 2; j++) {
        const a = turn + ((j + (random() - 0.5) * 0.27) * Math.PI) / count;
        const tip = branch(a, origin)(
          spread * (j % 2 ? 0.972 : 0.67) * (0.9 + random() * 0.22),
          0,
          (0.59 + spread * 0.405) * (j % 2 ? 1 : 0.722) * (0.88 + 0.32 * random()),
        );
        const edge = point(
          tip,
          j % 2 ? needles : snowy ? [83, 133, 166] : [12, 35, 28],
        );
        const next = j + 1 === count * 2 ? start : edge + 1;
        indices.push(peak, next, edge, centre, edge, next);
      }
      continue;
    }
    for (let j = 0; j < count; j++) {
      const angle = turn + ((j + random() * 0.23) * 2 * Math.PI) / count;
      const arm = branch(angle, origin - random() * 0.38 * (1 - progress * progress));
      const reach = spread * (0.76 + 0.32 * random());
      const width = (reach * 2.83) / count;
      const drop = 0.52 + reach * (0.175 + random() * 0.13);
      const bend = (random() - 0.5) * 0.42;
      const roll = (random() - 0.5) * 0.34;
      // The needle pattern follows the bough through wind and rotation.
      const bud = (
        r: number,
        w: number,
        d: number,
        colour: RGB,
        region: "core" | "rim" | "tip" = "core",
      ) => {
        sprays.push(Math.round(127 + w * 120), Math.round(r * 235));
        return point(
          arm(reach * r, width * (w + bend * r), drop * (d + w * roll)),
          // Pine pigment comes from the shader. Red measures distance
          // toward the bud, green the outer rim and blue snow coverage.
          [region === "tip" ? 32 : 0, region === "core" ? 1 : 32, colour[2]],
        );
      };
      const hub = 0.44 - progress * 0.12;
      const pillow = bud(hub, 0, 0.17 + 0.03 * progress, snow);
      const shade = bud(hub, 0, 0.63, needles);
      const start = bud(0, 0, 0, progress === 1 ? snow : needles);
      // A shared outline closes both sides of the branch. Shorter upper
      // branches carry fewer drooping sprays than the broad lower skirts.
      const tips = 6 - Math.min(3, Math.floor((tier + (j % 2)) / 2));
      bud(0.3, 0.72, 0.37, snow, "rim");
      for (let k = 0; k < 2 * tips - 1; k++) {
        const tip = k % 2 === 0;
        const w = (1 - (k + (random() - 0.5) * 0.22) / (tips - 1)) * 0.99;
        const sweep = 1 - w * w;
        // Tuck the notches toward the shared hub so neither fan folds back.
        const radius = (tip ? 0.82 : 0.6 - 0.1 * progress) + 0.18 * random();
        const r = hub + (0.65 + 0.43 * sweep - hub) * radius;
        // The broad lower boughs lift along the spine and hang at the
        // sides. Turn the central buds down toward the crown.
        const droop = progress * (0.32 * sweep - 0.16);
        const d = tip
          ? 0.92 - 0.19 * sweep + droop + random() * 0.29
          : 0.63 - 0.11 * sweep + droop + random() * 0.21;
        bud(r, w * radius, d, tip ? needles : snow, tip ? "tip" : "rim");
      }
      const end = bud(0.29, -0.74, 0.33, snow, "rim");
      for (let edge = start; edge <= end; edge++) {
        const next = edge === end ? start : edge + 1;
        indices.push(pillow, edge, next, shade, next, edge);
      }
    }
  }
  const scale = height / 6.5;
  const geometry = finish().scale(scale, scale, scale);
  if (sprays.length) {
    const uv = new Uint8Array((positions.length / 3) * 2);
    uv.set(sprays, uv.length - sprays.length);
    geometry.setAttribute("uv", new Uint8BufferAttribute(uv, 2, true));
  }
  return geometry;
};

/** Each fork carries one or two berries above the winter leaves. */
const berryGeometry = () => {
  const { point, branch, indices, finish } = plantBuilder();
  const random = alea("berries");
  const bark: RGB = [41, 15, 17];
  const connect = (a: number, b: number) => {
    for (const offset of [0, 2]) {
      const p = a + offset,
        q = b + offset;
      indices.push(p, p + 1, q, q, p + 1, q + 1);
    }
  };
  for (let i = 0; i < 6; i++) {
    const arm = branch(i * 2.39, 0);
    const reach = 0.136 + i * 0.073;
    const h = 1.103 - reach * 0.71 - random() * 0.191;
    const foot = 0.029 + (i % 3) * 0.037;
    const splay = i % 2 ? 1 : -1;
    const fork = 0.42 + random() * 0.14;
    const start = h * fork;
    const x = reach * fork * 0.86;
    // Crossed blades keep the fine twig tips legible edge-on.
    const stem = (r: number, w: number, y: number, width: number) => {
      const first = point(arm(r - width, w, -y), bark);
      point(arm(r + width, w, -y), bark);
      point(arm(r, w - width, -y), bark);
      point(arm(r, w + width, -y), bark);
      return first;
    };
    const footRing = stem(foot, 0, -0.031, 0.021);
    const joint = stem(x, 0, start, 0.014);
    connect(footRing, joint);
    for (const twig of [false, true]) {
      const r = twig ? x + 0.138 : reach;
      const side = (twig ? 0.064 + 0.142 * random() : -0.083) * splay;
      const top = twig ? h * (0.781 + random() * 0.17) : h;
      connect(joint, stem(r, side, top, 0.008));
      // Anchor leaves and fruit along the centre of each tapered stem.
      for (let k = 0; k < (twig ? 1 : 3); k++) {
        const lower = !twig && !k;
        const t = twig ? 0.63 : k ? k * 0.358 : 0.462;
        const level = lower ? -0.031 + (start + 0.031) * t : start + (top - start) * t;
        const root = lower ? foot + (x - foot) * t : x + (r - x) * t;
        const z = lower ? 0 : side * t;
        const w = k % 2 ? -splay : splay;
        const span = (lower ? 0.205 : 0.142) + 0.055 * random();
        const rise = span * (0.276 + random() * 0.426);
        const leaf: RGB = lower ? [31, 23, 24] : [119, 8, 11];
        const tip: RGB = lower ? [109, 119, 133] : [222, 21, 12];
        const blade = (out: number, across: number, up: number, colour: RGB) =>
          point(
            arm(root + span * out, z + span * across * w, -level - rise * up),
            colour,
          );
        const bud = blade(0, 0, 0, leaf);
        const left = blade(0.064, 0.444, 0.5, leaf);
        const right = blade(0.511, 0.089, 0.42, leaf);
        const end = blade(0.678, 0.706, 1, tip);
        const lobe = blade(0.354, 0.611, 0.9, tip);
        indices.push(bud, left, right, left, lobe, right);
        indices.push(right, lobe, end);
      }
      // Stagger the two pentagonal rings to keep the fruit round from the side.
      for (let k = 0; k < (twig || i % 2 ? 1 : 2); k++) {
        const radius = (k ? 0.03 : 0.036) + 0.009 * random();
        const y = top - k * (0.048 + 0.002 * i);
        const t = (y - start) / (top - start);
        const u = x + (r - x) * t;
        const z = side * t + (k ? 0.017 : -0.009) * splay;
        const tilt = random() * Math.PI;
        const cap = point(arm(u, z, -y - radius), [255, 224, 201]);
        const base = point(arm(u, z, -y + radius), [55, 1, 3]);
        for (let ring = 0; ring < 10; ring++) {
          const yaw = tilt + (ring * Math.PI) / 5;
          const lower = ring % 2;
          const paint: RGB = lower
            ? [139, 2, 7]
            : ring === 4
              ? [255, 156, 135]
              : [255, 14, 9];
          const p = point(
            arm(
              u + 0.894 * radius * Math.cos(yaw),
              z + 0.894 * radius * Math.sin(yaw),
              -y + radius * (lower ? 0.447 : -0.447),
            ),
            paint,
          );
          if (lower) continue;
          const next = ring === 8 ? p - 8 : p + 2;
          indices.push(cap, next, p, base, p + 1, next + 1);
          indices.push(p, next, p + 1, p + 1, next, next + 1);
        }
      }
    }
  }
  return finish();
};

/** Several rosettes overlap at ground level. Folding each blade about
 * its midrib gives the cluster depth even with material detail disabled. */
/** Shared low, folded leaves for wild and cultivated borders. */
export const shrub = (profile: string) => {
  const random = alea(profile);
  const { point, branch, indices, finish } = plantBuilder();
  const dry = profile === "camp.bush-desert",
    frost = profile === "camp.bush-snow";
  for (let i = 0; i < 5; i++) {
    const origin = branch(i * 2.39, 0)(i === 0 ? 0 : 0.316, 0, 0);
    for (let j = 0; j < 8; j++) {
      const outward = branch((j + i * 0.21) * 2.39, 0);
      const extent = 0.439 + 0.223 * random();
      const width = (dry ? 0.038 : 0.063) + random() * 0.041;
      const rise = (0.305 + 0.145 * random()) * (i === 0 ? 1.43 : 0.99);
      const spread = extent * (1 - j * 0.064);
      const leaf: RGB = dry ? [49, 56, 22] : frost ? [12, 29, 30] : [13, 52, 16];
      const accent: RGB = dry
        ? [91, 127, 33]
        : frost
          ? j > 4
            ? [161, 192, 209]
            : [24, 56, 59]
          : [64, 112, 18];
      const vertex = (r: number, w: number, h: number, tone: RGB) => {
        const offset = outward(r, w, -h);
        return point([origin[0] + offset[0], offset[1], origin[2] + offset[2]], tone);
      };
      const a = vertex(0, 0, -0.013, leaf);
      const h = rise * (0.42 + 0.069 * j);
      const b = vertex(spread * 0.34, width, h * 0.84, leaf);
      const c = vertex(spread * 0.39, -width, h * 0.89, leaf);
      const ridge = vertex(spread * 0.45, 0, h + 0.038, accent);
      const d = vertex(spread * 0.76, width * 0.69, h * 0.97, accent);
      const e = vertex(spread * 0.78, -width * 0.79, h * 0.94, accent);
      const tip = vertex(spread, 0, h * 0.68, leaf);
      indices.push(
        a,
        b,
        ridge,
        b,
        d,
        ridge,
        d,
        tip,
        ridge,
        a,
        ridge,
        c,
        ridge,
        e,
        c,
        ridge,
        tip,
        e,
      );
    }
  }
  return finish();
};

/** A low folded rosette and five flowers, visible from both the road
 * and overhead. Each petal shares a bright centre and two outer tips. */
export const createVergeFlowers = () => {
  const { point, branch, indices, cup, finish } = floweringPatch();
  const green: RGB = [21, 52, 8],
    light: RGB = [66, 99, 13];
  for (let i = 0; i < 13; i++) {
    const arm = branch(i * 2.39, 0);
    const r = 0.23 + 0.089 * Math.sin(i * 1.7);
    const h = 0.52 - r;
    const a = point(arm(0, 0, 0.013), green);
    const b = point(arm(r * 0.6, 0.06, -h * 0.67), light);
    const c = point(arm(r * 0.43, -0.058, -h * 0.71), green);
    const tip = point(arm(r, 0, -h), light);
    indices.push(a, b, c, c, b, tip);
  }
  const palette: RGB[] = [
    [236, 166, 63],
    [252, 235, 186],
    [236, 72, 29],
    [248, 242, 219],
    [247, 115, 31],
  ];
  for (const [i, tone] of palette.entries()) {
    const arm = branch(i * 2.39, 0);
    const h = 0.68 - i * 0.073,
      r = 0.14 + i * 0.042;
    const a = point(arm(0.019, -0.017, 0.009), green);
    const b = point(arm(0.019, 0.017, 0.009), green);
    const c = point(arm(0.044, 0, 0.009), green);
    const u = point(arm(r, -0.011, -h), light);
    const v = point(arm(r, 0.011, -h), light);
    const w = point(arm(r + 0.018, 0, -h), light);
    indices.push(a, b, v, a, v, u, b, c, w, b, w, v, c, a, u, c, u, w);
    const head = point(arm(r + 0.009, 0, -h - 0.008), [233, 109, 6]);
    indices.push(u, v, head, v, w, head, w, u, head);
    const petal = (angle: number, reach: number) => {
      const x = Math.sin(angle) * reach,
        z = Math.cos(angle) * reach;
      return point(arm(r + 0.009 + x, z, -h - reach * 0.45 + x * 0.33), tone);
    };
    for (let j = 0; j < 5; j++) {
      const angle = (j * Math.PI * 2) / 5;
      const p = petal(angle, 0.112),
        q = petal(angle + 0.69, 0.109),
        s = petal(angle + 1.09, 0.042);
      indices.push(head, p, q, head, q, s);
    }
    cup(head);
  }
  return finish();
};

const paintCactus = (material: MeshStandardMaterial) => {
  const grain = bindWorldGrain(material);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, grain);
    shader.vertexShader = `varying vec3 vCactus;\n${shader.vertexShader}`.replace(
      "#include <color_vertex>",
      `#include <color_vertex>
       vCactus = vec3(uv, position.x + position.z * .67);`,
    );
    shader.fragmentShader =
      `varying vec3 vCactus;\n${worldGrainUniforms}\nuniform bool worldHigh;\n${shader.fragmentShader}`.replace(
        "#include <normal_fragment_maps>",
        `#include <normal_fragment_maps>\n${cactusSurface}`,
      );
  };
  material.customProgramCacheKey = () => "world-cactus";
};

const cactusSurface = `
  if (worldSurfaceClose && vCactus.y > 0.) {
    // The coordinates follow the bend of each arm. The fine spines fade
    // with the pixel footprint while the outer silhouette stays solid.
    vec2 rib = vec2(1.-vCactus.x, vCactus.y*15.);
    float aa = max(.01, length(fwidth(rib)));
    vec2 samplePoint = vec2(vCactus.z * 3., rib.y * .44);
    float grain = worldTerrainDetail > 0. ? texture2D(worldTerrainSurface, samplePoint).r-.43 : 0.;
    float groove = smoothstep(.73,.98,rib.x);
    float ridge = 1.-smoothstep(.014,.092,rib.x);
    vec3 skin = diffuseColor.rgb * (.95 - .48*groove + grain*.67);
    skin += vec3(.069,.051,.007) * ridge;
    float row = fract(rib.y + .5/17.) - .5;
    float across = rib.x * 2.4;
    float mark, pin;
    float visible = 1.-smoothstep(.13,.43,aa);
    if (worldHigh) {
      // Let each side of the rib catch its own light, keeping the crest
      // rounded and the finer relief filtered with the spine marks.
      vec3 plane = normalize(cross(dFdx(vViewPosition),dFdy(vViewPosition)));
      normal = normalize(mix(normal, plane, visible * (.47-.23*ridge)));
      skin *= vec3(.78,.833,1.21);
      skin += vec3(.071,.061,.005) * ridge;
      float socket = 1. - smoothstep(.16, .69, length(vec2(across, (row+.032)*6.8)));
      skin *= 1. - .76 * socket;
      float pad = (across + 5.93*abs(row - rib.x*.186)) * (1. - 1.05*grain);
      mark = 1.-smoothstep(.367-aa,.571+aa*1.16,pad);
      pin = 1.-smoothstep(.02,.425,pad);
    } else {
      float along = abs(row) * 6.8;
      float d = across + along + min(across,along) * 1.8;
      mark = 1.-smoothstep(.59-aa*2.,.95+aa*2.,d);
      pin = 1.-smoothstep(.14-aa,.61+aa,d);
    }
    vec3 thorn = mix(vec3(.47,.23,.036),vec3(.99,.74,.21),pin);
    diffuseColor.rgb = mix(diffuseColor.rgb, mix(skin, thorn, mark), visible);
  }
`;

/** Keep each cactus rooted in the same spot at every detail level. */
export const placeBarrels = (
  id: string,
  place: (x: number, z: number, scale: number) => void,
) => {
  place(0, 0, 1);
  if (id.startsWith("cactus.cluster-")) {
    place(-0.605, 0.149, 0.642);
    place(0.493, -0.272, 0.556);
  }
};

/** Ribs, spines and folded petals share a single opaque batch. */
const cactusGeometry = (id: string) => {
  const { point: vertex, indices, positions, finish } = plantBuilder();
  // A crest weight and a phase along the bent stem fit in two bytes.
  // Reserve phase zero for the separate needles, flowers and distant mesh.
  const ribs: number[] = [];
  const point = (location: Point, colour: RGB, crest = 0, phase = 0) => {
    ribs.push(crest, phase);
    return vertex(location, colour);
  };
  const red: RGB = [113, 5, 14],
    coral: RGB = [238, 29, 24],
    pollen: RGB = [255, 207, 32];
  const bloom = (centre: Point, size: number, count: number) => {
    const [x, y, z] = centre;
    const heart = point([x, y + 0.86 * size, z], pollen);
    const base = point([x, y - 0.16 * size, z], red);
    // Root each petal on the shared lip of the cup. Stagger the longer
    // outer petals and turn their edges upward around the pollen.
    const step = (2 * Math.PI) / count;
    const rim = positions.length / 3;
    for (let i = 0; i < count; i++) {
      const angle = i * step + x * 2.4 + 0.62;
      const petal = (r: number, h: number, w: number, colour: RGB) =>
        point(
          [
            x + size * 1.28 * (r * Math.cos(angle) - w * Math.sin(angle)),
            y + size * h,
            z + size * 1.28 * (r * Math.sin(angle) + w * Math.cos(angle)),
          ],
          colour,
        );
      const inner = i % 2 === 0;
      const left = petal(
        0.37 * Math.cos(step / 2),
        0.32,
        -0.37 * Math.sin(step / 2),
        red,
      );
      const right = rim + ((i + 1) % count) * 4;
      const spread = inner ? 0.575 : 0.729;
      const a = petal(spread, inner ? 0.76 : 0.47, -0.188, [255, 104, 49]),
        b = petal(spread - 0.08, inner ? 0.62 : 0.685, 0.228, coral);
      const tip = petal(
        (inner ? 0.626 : 0.986) + 0.102 * Math.sin(i),
        (inner ? 0.95 : 0.81) + 0.11 * Math.cos(i),
        0.04,
        inner ? [255, 77, 74] : [255, 40, 55],
      );
      indices.push(base, left, right, heart, right, left);
      indices.push(left, a, right, a, b, right, a, tip, b);
    }
  };
  // Each cross section follows the stem as the lateral arms curve upward.
  const stem = (
    path: [x: number, y: number, radius: number, tilt: number, row: number][],
    z: number,
    sides: number,
    cap: Point,
  ) => {
    const last = path.at(-1);
    if (!last) return;
    const top = point(cap, [72, 99, 17], 0, 17 * (last[4] + 1));
    let previous = 0;
    for (const [tier, [x, y, radius, tilt, level]] of path.entries()) {
      const t = tier / (path.length - 1);
      const needles: { location: Point; angle: number; j: number }[] = [];
      const row = positions.length / 3;
      for (let j = 0; j < sides; j++) {
        const angle = (j * 2 * Math.PI) / sides + 0.17 * t;
        const rib = j % 2 === 0;
        const wax = Math.sin(j * 2.19 + x * 4 + z * 7 + t * 3);
        const r = radius * (rib ? 1 + 0.042 * wax : 0.78 + 0.048 * wax);
        const colour: RGB = rib
          ? [10 + 56 * t * t + 8 * wax, 33 + 58 * t + 14 * wax, 9 + 4 * wax]
          : [3 + 6 * t, 11 + 21 * t + 4 * wax, 7 + 4 * t];
        const lift =
          tier > 0 && tier + 1 < path.length ? 0.028 * Math.sin(j * 1.78 + z) : 0;
        const location: Point = [
          x + r * Math.cos(angle) * Math.cos(tilt),
          y + lift - r * Math.cos(angle) * Math.sin(tilt),
          z + r * Math.sin(angle),
        ];
        // The soft caps carry petals in place of another row of spines.
        if (tier && tier + 1 < path.length && tilt === 0 && j % 4 === (tier % 2) * 2)
          needles.push({ location, angle, j });
        const a = point(location, colour, rib ? 255 : 0, 17 * level + 8);
        const b = row + ((j + 1) % sides);
        if (tier)
          indices.push(
            previous + j,
            a,
            b,
            previous + j,
            b,
            previous + ((j + 1) % sides),
          );
        if (tier + 1 === path.length) indices.push(top, b, a);
      }
      previous = row;
      for (const { location, angle, j } of needles) {
        const length =
          Math.min(0.062, radius * 0.237) *
          (0.91 + 0.22 * Math.sin(j * 1.14 + tier * 4.7));
        const spike = (r: number, h: number, w: number): Point => [
          location[0] + length * (r * Math.cos(angle) - w * Math.sin(angle)),
          location[1] + length * h,
          location[2] + length * (r * Math.sin(angle) + w * Math.cos(angle)),
        ];
        const a = point(spike(-0.12, -0.16, 0.08), [123, 65, 8]);
        const b = point(spike(0.045, 0.18, -0.34), [240, 153, 41]);
        const tip = point(spike(1, 0.47, 0.1), [255, 222, 102]);
        indices.push(a, b, tip);
      }
    }
  };
  if (id.startsWith("cactus.saguaro-")) {
    stem(
      [
        [0, -0.02, 0.169, 0, 0],
        [0.014, 0.54, 0.213, 0, 2],
        [-0.012, 1.34, 0.255, 0, 6],
        [-0.032, 2.095, 0.225, 0, 10],
        [-0.053, 2.684, 0.202, 0, 13],
        [-0.063, 2.84, 0.129, 0, 14],
      ],
      0,
      16,
      [-0.065, 2.891, 0],
    );
    for (const sign of [-1, 1]) {
      const h = sign === 1 ? 1.197 : 0.93,
        z = 0.104 * sign,
        height = sign === 1 ? 2.36 : 1.961;
      stem(
        [
          [0.082 * sign, h, 0.116, 1.57 * sign, 0],
          [0.32 * sign, h + 0.023, 0.139, 1.345 * sign, 1],
          [0.466 * sign, h + 0.12, 0.144, 0.793 * sign, 2],
          [0.556 * sign, h + 0.277, 0.148, 0.335 * sign, 3],
          [0.598 * sign, h + 0.497, 0.145, 0.102 * sign, 4],
          [0.623 * sign, height - 0.132, 0.127, 0, 6],
          [0.628 * sign, height - 0.039, 0.085, 0, 7],
        ],
        z,
        10,
        [0.629 * sign, height, z],
      );
    }
    bloom([-0.065, 2.865, 0], 0.178, 7);
    bloom([0.629, 2.338, 0.104], 0.121, 4);
  } else {
    placeBarrels(id, (x, z, s) => {
      stem(
        [
          [x, -0.018, s * 0.217, 0, 0],
          [x, 0.24 * s, s * 0.442, 0, 2],
          [x, 0.628 * s, s * 0.533, 0, 4],
          [x, 0.94 * s, s * 0.474, 0, 6],
          [x, 1.102 * s, s * 0.31, 0, 7],
          [x, 1.175 * s, s * 0.19, 0, 8],
        ],
        z,
        s === 1 ? 18 : 12,
        [x, 1.227 * s, z],
      );
      bloom([x, 1.196 * s, z], s * 0.269, s === 1 ? 9 : 7);
    });
  }
  const geometry = finish();
  geometry.setAttribute("uv", new Uint8BufferAttribute(ribs, 2, true));
  return geometry;
};
