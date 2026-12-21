import alea from "alea";
import {
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  Euler,
  Float32BufferAttribute,
  IcosahedronGeometry,
  Int8BufferAttribute,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OctahedronGeometry,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import { FARM_SOIL_HEIGHT } from "@/libs/rendering/scenes/farmLayout";
import { farmLampShader } from "@/libs/rendering/world3d/farmBorder";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";
import type { WorldDetails } from "@/libs/visualEffects";

/** One non-pickable batch behind the first playable row. Extra decoration
 * follows the essential silhouettes in the same index buffer. */
export const createFarmOrchard = (lamp: { value: number }) => {
  const welded = (shape: BufferGeometry, flat = false) => {
    shape.deleteAttribute("uv");
    if (!flat) shape.deleteAttribute("normal");
    const result = mergeVertices(shape);
    shape.dispose();
    return result;
  };
  const random = alea("orchard"),
    cube = new BoxGeometry(),
    cylinder = welded(new CylinderGeometry(1, 1, 1, 8), true),
    fruit = welded(new OctahedronGeometry()),
    crown = welded(new IcosahedronGeometry());
  const p = new Vector3(),
    tint = new Color(),
    transform = new Matrix4(),
    angle = new Euler();
  const positions: number[] = [],
    colors: number[] = [],
    triangles: number[] = [];
  const stamp = (
    shape: BufferGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tone: number,
    turn = 0,
    tilt = 0,
    finish = 0,
  ) => {
    const start = positions.length / 3,
      source = shape.getAttribute("position");
    transform
      .makeRotationFromEuler(angle.set(0, turn, tilt, "YXZ"))
      .scale(p.set(w, h, d))
      .setPosition(x, y, z);
    tint.setHex(tone);
    for (let i = 0; i < source.count; i++) {
      p.fromBufferAttribute(source, i).applyMatrix4(transform);
      positions.push(p.x, p.y, p.z);
      const value = shape === crown ? 0.77 + 0.23 * source.getY(i) : 1;
      colors.push(
        Math.round(tint.r * value * 255),
        Math.round(tint.g * value * 255),
        Math.round(tint.b * value * 255),
        finish,
      );
    }
    if (shape.index) for (const id of shape.index.array) triangles.push(start + id);
    else for (let i = 0; i < source.count; i++) triangles.push(start + i);
  };
  const dark = 0x5c3626,
    timber = 0x935736,
    oak = 0xc58a4d,
    iron = 0x3e3a37,
    blue = 0x2d475d;
  const bush = (x: number, y: number, z: number, r: number, color: number) =>
    stamp(
      crown,
      x,
      y,
      z,
      r,
      0.79 * r,
      0.9 * r,
      color,
      random() * 6,
      0.24 * random(),
      128,
    );
  const barrel = (x: number, z: number, r: number) => {
    const h = r * 2.35;
    stamp(cylinder, x, h / 2, z, r, h, r, timber);
    for (const at of [0.16, 0.88])
      stamp(cylinder, x, h * at, z, r * 1.04, 0.057, r * 1.04, iron);
    stamp(cylinder, x, h, z, 0.91 * r, 0.026, 0.91 * r, oak);
    stamp(cylinder, x, h, z, 0.78 * r, 0.03, 0.78 * r, 0x538488);
  };
  const crate = (x: number, z: number, tone: number) => {
    stamp(cube, x, 0.141, z, 0.56, 0.282, 0.47, dark);
    for (const y of [0.08, 0.213]) stamp(cube, x, y, z, 0.58, 0.1, 0.49, oak);
    for (const sign of [-1, 1])
      stamp(cube, x + 0.25 * sign, 0.152, z + 0.241, 0.062, 0.304, 0.04, timber);
    for (let i = 0; i < 8; i++) {
      const a = x + ((i % 3) - 1) * 0.153,
        b = z + (Math.floor(i / 3) - 1) * 0.133;
      stamp(
        fruit,
        a,
        0.295 + 0.038 * random(),
        b,
        0.106,
        0.102,
        0.107,
        tone,
        random() * 3,
      );
    }
  };
  const lantern = (x: number, y: number, z: number) => {
    stamp(cylinder, x, y, z, 0.145, 0.32, 0.145, 0xffcb69, 0, 0, 255);
    for (const sign of [-1, 1])
      stamp(cylinder, x, y + sign * 0.177, z, 0.159, 0.039, 0.159, dark);
    stamp(cube, x, y - 0.26, z, 0.039, 0.13, 0.04, 0xc9472d);
  };
  // Indigo split curtains, awning lights and produce stand.
  for (let i = 0; i < 4; i++) {
    const x = -4.41 + i * 0.475;
    stamp(cube, x, 1.707, -0.828, 0.455, 0.543, 0.031, blue);
    stamp(cube, x, 1.485, -0.805, 0.453, 0.023, 0.013, oak);
    stamp(cube, x, 1.681, -0.805, 0.157, 0.157, 0.016, 0xe9bb72, 0, 0.785);
  }
  for (const x of [-4.94, -2.46]) {
    stamp(cube, x, 1.872, -0.855, 0.029, 0.3, 0.03, dark);
    lantern(x, 1.503, -0.855);
  }
  stamp(cube, -3.7, 0.319, -1.074, 1.89, 0.478, 0.229, dark);
  for (let i = 0; i < 3; i++)
    stamp(cube, -3.7, 0.177 + i * 0.147, -0.952, 1.88, 0.123, 0.052, timber);
  stamp(cube, -3.7, 0.59, -1.051, 2, 0.084, 0.36, oak);
  barrel(-1.72, -1.64, 0.35);
  crate(-1.03, -1.52, 0xc74a2e);
  for (let i = 0; i < 9; i++) {
    stamp(
      fruit,
      -4.461 + i * 0.191,
      0.713,
      -1.05,
      0.128,
      0.116,
      0.13,
      i % 3 ? 0xc33823 : 0xf8a827,
      i * 0.67,
    );
  }
  // A bamboo frame at the back supports climbing beans.
  for (let i = 0; i < 4; i++)
    stamp(cube, -1.74 + i * 0.826, 0.65, -3.29, 0.082, 1.3, 0.082, timber);
  for (const y of [0.49, 0.84, 1.21])
    stamp(cube, -0.5, y, -3.29, 2.77, 0.066, 0.073, oak);
  for (let i = 0; i < 14; i++) {
    const r = 0.205 + 0.18 * random();
    bush(
      -1.64 + i * 0.18,
      0.49 + (i % 2) * 0.35 + random() * 0.184,
      -3.22,
      r,
      i % 2 ? 0x7f9f41 : 0x538744,
    );
  }
  // A covered well and the orchard lantern.
  stamp(cylinder, 1.8, 0.26, -2.33, 0.589, 0.52, 0.589, 0x867768);
  stamp(cylinder, 1.8, 0.548, -2.33, 0.63, 0.123, 0.63, 0xb7aa8d);
  stamp(cylinder, 1.8, 0.609, -2.33, 0.459, 0.021, 0.459, 0x344557);
  for (const sign of [-1, 1]) {
    stamp(cube, 1.8 + 0.51 * sign, 1.13, -2.33, 0.084, 1.15, 0.079, dark);
    stamp(
      cube,
      1.8 + 0.355 * sign,
      1.733,
      -2.33,
      0.808,
      0.11,
      1.24,
      blue,
      0,
      -0.44 * sign,
    );
  }
  stamp(cube, 1.8, 1.91, -2.33, 0.115, 0.126, 1.28, dark);
  stamp(cube, 1.8, 1.238, -2.33, 1.29, 0.101, 0.1, timber);
  stamp(cube, 1.8, 0.984, -2.33, 0.025, 0.5, 0.025, dark);
  stamp(cylinder, 1.8, 0.779, -2.33, 0.146, 0.204, 0.146, oak);
  stamp(cube, 3.148, 0.646, -1.3, 0.085, 1.292, 0.085, dark);
  stamp(cylinder, 3.148, 0.074, -1.3, 0.197, 0.148, 0.197, 0x806848);
  stamp(cylinder, 3.148, 0.179, -1.3, 0.135, 0.071, 0.135, 0xb99867);
  stamp(cube, 3.148, 0.304, -1.3, 0.124, 0.193, 0.124, timber);
  stamp(cube, 3.148, 0.955, -1.3, 0.382, 0.047, 0.382, blue);
  lantern(3.148, 1.178, -1.3);
  stamp(cube, 3.148, 1.398, -1.3, 0.436, 0.079, 0.436, blue);
  stamp(cylinder, 3.148, 1.477, -1.3, 0.114, 0.079, 0.114, 0x916233);
  stamp(fruit, 3.148, 1.56, -1.3, 0.067, 0.095, 0.067, oak);
  // Branch forks and asymmetrical layers leave the fruit visible below the canopy.
  stamp(cylinder, 4.62, 0.76, -2.02, 0.148, 1.55, 0.148, dark, 0, 0.106);
  for (const sign of [-1, 1])
    stamp(
      cylinder,
      4.57 + sign * 0.325,
      1.265,
      -2.02,
      0.098,
      1.11,
      0.095,
      timber,
      0,
      -sign * 0.816,
    );
  for (const [x, y, z, r, color] of [
    [3.907, 1.82, -2.073, 0.82, 0x598639],
    [5.097, 1.915, -2.181, 0.836, 0x6a913c],
    [4.493, 2.34, -2.116, 0.964, 0x8cad40],
    [4.426, 1.847, -1.527, 0.61, 0x79a03e],
  ] as const) {
    bush(x, y, z, r, color);
    for (const a of [-0.97, 0.31, 1.08]) {
      stamp(
        crown,
        x + Math.sin(a) * r * 0.77,
        y - (a < 0 ? 0.153 : 0.262) * r,
        z + Math.cos(a) * r * 0.703,
        0.102,
        0.107,
        0.099,
        a < 0 ? 0xf9aa29 : 0xe75d28,
      );
    }
  }
  for (let i = 0; i < 8; i++)
    bush(
      3.724 + i * 0.245,
      0.194,
      -2.91 + random() * 0.72,
      0.284 + 0.17 * random(),
      i % 3 ? 0x638d3b : 0x97a746,
    );
  crate(4.01, -1.026, 0xf5a234);
  barrel(5.266, -1.34, 0.271);
  const sparse = triangles.length;
  // Stepping stones mark the lane outside the usable field.
  for (let i = 0; i < 15; i++) {
    const x = -4.745 + i * 0.515,
      z = -0.542 - 0.096 * Math.sin(1.937 * i);
    stamp(
      cylinder,
      x,
      0.019,
      z,
      0.223 + random() * 0.072,
      0.038,
      0.157 + random() * 0.058,
      i % 3 ? 0xb7a381 : 0xac9775,
      random() * 0.8,
    );
  }
  for (let i = 0; i < 9; i++) {
    const x = -1.52 + i * 0.25,
      y = i % 2 ? 0.83 : 1.04;
    stamp(
      cube,
      x,
      0.631,
      -3.218,
      0.035,
      1.274,
      0.035,
      0xcbb269,
      0,
      i % 2 ? 0.292 : -0.292,
    );
    stamp(fruit, x, y, -3.027, 0.058, 0.06, 0.054, 0xfadd89);
  }
  // Ribs, cap stones and hanging fruit.
  for (const sign of [-1, 1]) {
    for (let i = 0; i < 7; i++)
      stamp(
        cube,
        1.8 + 0.355 * sign,
        1.794,
        -2.906 + i * 0.189,
        0.797,
        0.038,
        0.048,
        0x55738b,
        0,
        -0.44 * sign,
      );
    stamp(cylinder, 1.8 + 0.656 * sign, 1.24, -2.33, 0.059, 0.18, 0.059, oak);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    stamp(
      cube,
      1.8 + 0.516 * Math.cos(a),
      0.606,
      -2.33 + 0.516 * Math.sin(a),
      0.194,
      0.047,
      0.375,
      0xc6b895,
      -a,
    );
  }
  for (let i = 0; i < 14; i++) {
    const a = i * 2.4,
      r = 0.4 + random() * 0.57;
    bush(
      4.511 + Math.cos(a) * r,
      2.294 + 0.32 * Math.sin(a * 4),
      -2.127 + Math.sin(a) * r,
      0.266 + 0.282 * random(),
      i % 3 ? 0x8cb843 : 0xb0c849,
    );
  }
  const normal = triangles.length;
  // Small warm and cool plantings frame the working area.
  for (const [x, z, r] of [
    [-5.511, -1.06, 0.308],
    [-2.219, -2.468, 0.26],
    [0.576, -2.743, 0.324],
    [2.67, -3.414, 0.387],
    [5.383, -0.683, 0.257],
  ] as const) {
    bush(x, r * 0.617, z, r, 0x72873c);
    for (let i = 0; i < 5; i++) {
      const a = i * 2.4,
        dx = Math.sin(a) * 0.543 * r,
        dz = Math.cos(a) * 0.543 * r;
      stamp(
        fruit,
        x + dx,
        r * 1.083,
        z + dz,
        0.052,
        0.044,
        0.061,
        i % 2 ? 0xe87143 : 0xffe399,
      );
    }
  }
  for (const source of [cylinder, cube, fruit, crown]) source.dispose();
  const geometry = new BufferGeometry();
  geometry.setIndex(triangles);
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Uint8BufferAttribute(colors, 4, true));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute("normal");
  geometry.setAttribute(
    "normal",
    new Int8BufferAttribute(
      Int8Array.from(normals.array, (n) => Math.round(n * 127)),
      3,
      true,
    ),
  );
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.913 });
  const grain = bindWorldGrain(material);
  material.customProgramCacheKey = () => "farm-orchard";
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, grain, { farmLamp: lamp });
    shader.vertexShader =
      "varying vec3 vGarden;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\nvGarden=position;",
      );
    shader.fragmentShader =
      worldGrainUniforms +
      farmLampShader +
      "\nvarying vec3 vGarden;\n" +
      shader.fragmentShader
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
      if(worldGroundContacts)diffuseColor.rgb*=.67+.33*smoothstep(.0,.122,vGarden.y);
      if(worldSurfaceClose&&worldTerrainDetail>.5){
        vec2 uv=vGarden.xz+vGarden.y*vec2(.427,.821);
        float grit=texture2D(worldTerrainSurface,uv*1.72).r-.5;
        float leaf=1.-step(.1,abs(vColor.a-.5));
        diffuseColor.rgb*=1.+grit*(.36+leaf*.8);
        diffuseColor.rgb+=leaf*vec3(.09,.08,.019)*smoothstep(.056,.24,grit);
      }`,
        )
        .replace(
          "#include <emissivemap_fragment>",
          `#include <emissivemap_fragment>
       float glow=farmLampGlow(vGarden.xz)*(1.-smoothstep(1.68,2.31,vGarden.y));
       totalEmissiveRadiance+=glow*vec3(.649,.224,.036)*diffuseColor.rgb;
       totalEmissiveRadiance+=vec3(1.,.352,.059)*step(.96,vColor.a)*farmLamp*1.96;`,
        );
  };
  const dense = triangles.length;
  positions.length = triangles.length = colors.length = 0;
  const mesh = new Mesh(geometry, material);
  mesh.name = "farm-orchard";
  mesh.raycast = () => {};
  mesh.receiveShadow = true;
  mesh.castShadow = true;
  return {
    mesh,
    arrange(half: number, scenery: WorldDetails["scenery"]) {
      mesh.position.set(0, -FARM_SOIL_HEIGHT, -half);
      geometry.setDrawRange(
        0,
        scenery === "sparse" ? sparse : scenery === "normal" ? normal : dense,
      );
    },
    dispose() {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
    },
  };
};
