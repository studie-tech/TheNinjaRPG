import alea from "alea";
import {
  type Box3,
  BoxGeometry,
  BufferGeometry,
  Color,
  CylinderGeometry,
  DataTexture,
  Float32BufferAttribute,
  IcosahedronGeometry,
  LinearFilter,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import { mergeVertices } from "three/addons/utils/BufferGeometryUtils.js";
import type { HomeType } from "@/drizzle/constants";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { homeWorldPoint } from "@/libs/rendering/world3d/homeLayout";
import { createVergeFlowers, shrub } from "@/libs/rendering/world3d/plantGeometry";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";
import type { WorldDetails } from "@/libs/visualEffects";

// Lighting is stored in property coordinates. Red is soft contact, green
// lantern spill, blue the planted border, alpha furniture contact indoors.
const homeMapSize = 256;
/** Build the property's surrounding vegetation for the local terrain and home type. */
export const createHomeGarden = (type: HomeType, terrain: string) => {
  const snow = terrain === "snow",
    sand = terrain === "dessert",
    camp = type === "NONE";
  const area = HOME_ART_PLANS[type],
    scale = area.size / 100;
  const corners = ([x, z]: readonly number[]) =>
    homeWorldPoint(type, (x ?? 0) * scale, (z ?? 0) * scale);
  const front = homeWorldPoint(type, 0, 90 * scale).z,
    back = -front;
  const pixels = new Uint8Array(homeMapSize * homeMapSize * 4);
  const stamp = (
    channel: number,
    x: number,
    z: number,
    rx: number,
    rz: number,
    power: number,
  ) => {
    const texels = homeMapSize / 20;
    const i0 = Math.max(0, Math.floor((x - rx + 10) * texels)),
      i1 = Math.min(homeMapSize, (x + rx + 10) * texels);
    const j0 = Math.max(0, Math.floor((z - rz + 10) * texels)),
      j1 = Math.min(homeMapSize, (z + rz + 10) * texels);
    for (let j = j0; j < j1; j++)
      for (let i = i0; i < i1; i++) {
        const dx = ((i + 0.5) / texels - 10 - x) / rx,
          dz = ((j + 0.5) / texels - 10 - z) / rz;
        const fall = Math.max(0, 1 - dx * dx - dz * dz);
        const k = (j * homeMapSize + i) * 4 + channel;
        pixels[k] = Math.max(pixels[k] ?? 0, Math.round(power * fall * fall));
      }
  };
  const positions: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  // Only the timber has sharp edges. Weld the foliage before stamping it.
  const sourceRock = new IcosahedronGeometry();
  sourceRock.deleteAttribute("uv");
  sourceRock.deleteAttribute("normal");
  const cube = new BoxGeometry(),
    rock = mergeVertices(sourceRock),
    post = new CylinderGeometry(0.72, 1, 1, 7);
  sourceRock.dispose();
  const matrix = new Matrix4(),
    point = new Vector3(),
    color = new Color();
  const add = (
    shape: BufferGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tint: number,
    turn = 0,
    heat = 0,
  ) => {
    const source = shape.getAttribute("position"),
      pigment = shape.getAttribute("color"),
      base = positions.length / 3;
    matrix
      .makeRotationY(turn)
      .scale(point.set(w, h, d))
      .setPosition(x, y, z);
    color.setHex(tint);
    for (let i = 0; i < source.count; i++) {
      point.fromBufferAttribute(source, i).applyMatrix4(matrix);
      positions.push(point.x, point.y, point.z);

      if (pigment) color.fromBufferAttribute(pigment, i);
      const variation = shape === rock ? 0.82 + 0.21 * source.getY(i) : 1;
      colors.push(
        Math.round(color.r * variation * 255),
        Math.round(color.g * variation * 255),
        Math.round(color.b * variation * 255),
        heat,
      );
    }
    if (shape.index) for (const id of shape.index.array) indices.push(base + id);
    else for (let i = 0; i < source.count; i++) indices.push(base + i);
  };
  const wood = 0x613a28,
    blue = 0x2a3d57,
    bronze = 0xbd803f;
  const box = (
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tint: number,
    heat = 0,
  ) => add(cube, x, y, z, w, h, d, tint, 0, heat);
  const lanterns: Vector3[] = [];
  const trunks: Vector3[] = [];
  const lantern = (x: number, z: number) => {
    lanterns.push(new Vector3(x, 0.67, z));
    box(x, 0.08, z, 0.51, 0.19, 0.51, 0x645d54);
    box(x, 0.27, z, 0.27, 0.25, 0.27, wood);
    box(x, 0.43, z, 0.47, 0.09, 0.47, blue);
    box(x, 0.67, z, 0.34, 0.43, 0.34, 0xffd18c, 255);
    for (const a of [-1, 1])
      for (const b of [-1, 1])
        box(x + 0.18 * a, 0.67, z + 0.18 * b, 0.045, 0.45, 0.045, wood);
    for (const y of [0.54, 0.79]) box(x, y, z, 0.358, 0.022, 0.358, wood);
    box(x, 0.92, z, 0.59, 0.09, 0.59, blue);
    box(x, 1, z, 0.41, 0.09, 0.41, snow ? 0xe0edfa : 0x455975);
    add(post, x, 1.08, z, 0.102, 0.14, 0.102, bronze);
    stamp(0, x, z, 0.81, 0.81, 202);
    stamp(1, x, z, 2.1, 2.1, 255);
  };
  const stones = [0x747673, 0x656361, 0x8b8578];
  const random = alea(`garden-${type}`);
  const scatter = (x: number, z: number, r: number) => {
    add(
      rock,
      x,
      0.17 * r,
      z,
      0.61 * r,
      0.46 * r,
      0.54 * r,
      stones[Math.floor(random() * 3)] ?? 0x747673,
      random() * 6,
    );
    if (snow)
      add(rock, x, 0.39 * r, z, 0.52 * r, 0.29 * r, 0.46 * r, 0xd7e6fb, random() * 6);
    stamp(0, x, z, r, r, 191);
  };
  const flowers: { x: number; z: number; r: number }[] = [];
  const hedge = (x: number, z: number, r: number, tone: number) => {
    flowers.push({ x, z, r });
    add(rock, x, 0.2 * r, z, r * 0.8, 0.39 * r, 0.69 * r, tone, random() * 6);
    if (snow)
      add(rock, x, 0.49 * r, z, 0.78 * r, 0.26 * r, 0.63 * r, 0xdfeaff, random() * 6);
    stamp(0, x, z, 1.45 * r, 1.32 * r, 145);
    stamp(2, x, z, 2.64 * r, 2.58 * r, 255);
  };
  const pine = (x: number, z: number, s: number, red: boolean) => {
    trunks.push(new Vector3(x, 0, z));
    const bark = 0x533627;
    add(post, x, 0.79 * s, z, 0.16 * s, 1.65 * s, 0.16 * s, bark);
    for (let j = 0; j < 9; j++) {
      const a = 2.4 * j,
        w = (0.87 - 0.035 * j) * s;
      const dx = Math.cos(a) * w * 0.85,
        dz = Math.sin(a) * w * 0.85;
      const tint = red
        ? [0x912934, 0xb9382d, 0xc54933, 0xea6434]
        : [0x1d4741, 0x245841, 0x397051, 0x56834c];
      const y = (1.03 + 0.132 * j) * s;
      add(
        rock,
        x + dx,
        y,
        z + dz,
        w,
        0.54 * w,
        0.89 * w,
        tint[Math.floor(j * 0.42)] ?? 0x245841,
        a,
      );
      if (snow)
        add(
          rock,
          x + dx,
          y + 0.26 * w,
          z + dz,
          w * 0.9,
          w * 0.36,
          w * 0.8,
          0xdae9ff,
          a,
        );
    }
    stamp(0, x, z, 1.47 * s, 1.47 * s, 206);
    stamp(2, x, z, 2.5 * s, 2.5 * s, 255);
  };
  // Keep the decorative trees behind or outside the fences. Their crowns
  // are outside the saved lawn and cultivation polygons even at full size.
  for (const side of [-1, 1]) {
    pine(side * 8.57, back + 0.8, 1.28, side === -1 && !snow);
    pine(side * 9.13, -2.62, 1.03, side === 1 && !snow);
    pine(side * 9.32, 2.2, 0.96, false);
    for (let i = 0; i < 11; i++) {
      const x = side * (8.81 + random() * 0.81),
        z = back + 0.08 + i * (front - back) * 0.097;
      hedge(
        x,
        z,
        0.56 + random() * 0.46,
        i % 3 === 0 ? 0x9d3636 : sand ? 0x718147 : 0x44633b,
      );
      if (i % 2 === 0) scatter(x - 0.38 * side, z + 0.4, 0.68 + random() * 0.55);
    }
    for (let i = 0; i < 6; i++)
      hedge(
        side * (2.45 + i * 1.14),
        front + 0.89,
        0.54 + (i % 3) * 0.13,
        i === 2 ? 0xa63727 : 0x3c6743,
      );
    lantern(side * 1.43, front);
    lantern(side * 1.18, front * 0.51);
    for (let i = 0; i < 5; i++) {
      const x = side * (0.95 + random() * 0.43),
        z = front * (0.32 + 0.128 * i);
      scatter(x, z, 0.37 + random() * 0.37);
      hedge(
        x + side * 0.36,
        z + 0.23,
        0.32 + random() * 0.25,
        i % 3 ? 0x4d713d : 0x9a4036,
      );
    }
  }
  for (const floor of area.floors) {
    const lo = corners(floor),
      hi = corners(floor.slice(2));
    for (const z of [lo.z, hi.z])
      for (let x = lo.x; x < hi.x + 0.35; x += 0.5) stamp(0, x, z, 0.98, 0.98, 195);
    for (const x of [lo.x, hi.x])
      for (let z = lo.z; z < hi.z + 0.35; z += 0.5) stamp(0, x, z, 0.98, 0.98, 195);
  }
  for (let i = 0; i < 7; i++)
    stamp(0, 0, (0.08 + i * 0.1) * front * 1.25, 1.12, 0.86, 155);
  if (camp) {
    // A narrow cutaway awning at the ridge keeps both shoji and the
    // player's bed visible. The posts and window grids belong to the tent.
    box(-0.1, 1, -5.95, 7.15, 1.82, 0.095, 0xcfac79, 128);
    for (const side of [-1, 1]) {
      box(-0.1 + side * 3.65, 0.96, -3.66, 0.08, 1.74, 4.52, 0xc2a06f, 128);
      box(-0.1 + side * 3.66, 0.29, -3.66, 0.11, 0.26, 4.52, 0x324760);
      lantern(4.09 * side, -0.43);
      for (let i = 0; i < 5; i++)
        hedge(
          side * (4.35 + random() * 0.36),
          -5.8 + i * 1.05,
          0.51 + random() * 0.21,
          i === 2 ? 0x9d3731 : 0x3d6443,
        );
    }
    box(-0.1, 2.08, -6.11, 7.84, 0.12, 0.76, blue);
    box(-0.1, 2.18, -6.39, 7.97, 0.14, 0.12, 0x152436);
    box(-0.1, 2.04, -5.73, 7.81, 0.08, 0.08, bronze);
    box(-0.1, 0.19, -5.86, 7.27, 0.23, 0.09, wood);
    for (const x of [-3.35, -0.1, 3.15]) {
      box(x, 0.98, -5.86, 0.11, 1.71, 0.11, wood);
      box(x, 1.52, -5.72, 0.26, 0.41, 0.23, 0xffc270, 255);
      for (const dy of [-1, 1])
        box(x, 1.52 + 0.22 * dy, -5.72, 0.32, 0.058, 0.29, blue);
    }
    box(-0.09, 0.025, -0.44, 2.29, 0.087, 1.71, wood);
    for (let i = 0; i < 7; i++)
      box(
        -0.09,
        0.089,
        -1.17 + i * 0.244,
        2.22,
        0.044,
        0.229,
        i % 2 ? 0xa5774d : 0x916945,
      );
    for (const side of [-1, 1]) {
      box(-0.09 + side * 1.14, 0.083, -0.44, 0.063, 0.056, 1.71, wood);
      box(-0.09 + side * 1.14, 0.16, 0.35, 0.105, 0.32, 0.11, wood);
      box(-0.09 + side * 1.14, 0.33, 0.35, 0.117, 0.05, 0.12, bronze);
    }
    stamp(0, -0.09, 0.09, 2.07, 1.36, 193);
    for (const side of [-1, 1]) {
      pine(side * 6.25, -5.34, 1.34, side === 1 && !snow);
      for (let i = 0; i < 6; i++)
        scatter(
          side * (5.2 + random() * 2),
          -0.53 + random() * 1.28,
          random() * 0.74 + 0.66,
        );
    }
    // A covered stone well sits in the eastern court outside both plots.
    const wellX = 6.47,
      wellZ = -2.41;
    add(post, wellX, 0.18, wellZ, 0.86, 0.37, 0.86, 0x89796a);
    add(post, wellX, 0.49, wellZ, 0.78, 0.28, 0.78, 0x524942);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      add(
        cube,
        wellX + 0.63 * Math.cos(a),
        0.52,
        wellZ + 0.63 * Math.sin(a),
        0.25,
        0.36,
        0.31,
        i % 2 ? 0x918479 : 0xa59c88,
        -a,
      );
    }
    add(rock, wellX, 0.63, wellZ, 0.62, 0.045, 0.62, 0x285868, 0.34);
    for (const d of [-1, 1]) {
      box(wellX + 0.91 * d, 0.84, wellZ, 0.125, 1.71, 0.15, wood);
      box(wellX, 1.69, wellZ + d * 0.29, 2.18, 0.108, 0.62, blue);
      box(wellX, 1.65, wellZ + d * 0.59, 2.23, 0.073, 0.065, bronze);
    }
    box(wellX, 1.82, wellZ, 2.31, 0.17, 0.19, 0x14283d);
    box(wellX, 1.15, wellZ, 0.041, 0.88, 0.04, 0xc1aa73);
    stamp(0, wellX, wellZ, 1.53, 1.61, 215);
    for (let i = 0; i < 4; i++)
      hedge(
        6.54 + Math.sin(i * 2.39) * 0.84,
        -1.44 + i * 0.35,
        0.46 + random() * 0.23,
        i % 2 ? 0x467043 : 0x788e44,
      );
    add(rock, -6.25, -0.015, -2.08, 1.83, 0.07, 2.13, snow ? 0x7fbbd3 : 0x2f9191, 0.23);
    for (let i = 0; i < 17; i++) {
      const a = (i * 2 * Math.PI) / 17;
      scatter(
        -6.25 + 1.55 * Math.cos(a),
        -2.08 + 1.66 * Math.sin(a),
        0.62 + random() * 0.46,
      );
    }
  }
  // The footprint recedes as rooms are added. Plant only the open strip
  // behind the last occupied veranda, leaving the cutaway facades clear.
  const gap = Math.min(...area.floors.map((f) => corners(f).z)) - back;
  if (gap > 1.3) {
    for (let i = 0; i < 14; i++) {
      const x = -7.28 + i * 1.12;
      hedge(
        x,
        back - 0.08 + random() * 0.23,
        0.51 + random() * 0.29,
        i % 5 === 1 ? 0x993431 : 0x355738,
      );
    }
    if (gap > 2.37)
      for (const side of [-1, 1]) {
        const z = back + gap * 0.36;
        pine(side * 5.77, z, 0.99, side > 0 && !snow);
        pine(side * 3.86, z - 0.24, 0.76, side < 0 && !snow);
        lantern(side * 2.08, z);
        for (let j = 0; j < 5; j++)
          scatter(
            side * (0.25 + j * 0.79),
            z + random() * 0.39,
            0.51 + random() * 0.43,
          );
      }
  }
  const simple = indices.length;
  // Additional facets and small blossom clusters occupy a suffix of the
  // same index buffer. Low-end settings submit the silhouette alone.
  if (camp) {
    for (let i = 0; i < 10; i++)
      box(5.52 + i * 0.21, 1.762, -2.41, 0.039, 0.043, 1.11, 0x42546a);
    for (let i = 0; i < 28; i++)
      box(-3.87 + i * 0.279, 2.158, -6.11, 0.048, 0.045, 0.75, 0x435973);
    for (let i = 0; i < 6; i++) {
      const x = -6.22 + 0.78 * Math.sin(1.34 * i),
        z = -1.87 + 0.82 * Math.cos(i * 0.91);
      add(
        rock,
        x,
        0.063,
        z,
        0.15,
        0.016,
        0.14,
        snow ? 0xcaddef : 0x839d3d,
        random() * 6,
      );
    }
  }
  for (let i = 0; i < 23; i++) {
    const side = i % 2 ? 1 : -1,
      z = front * (0.25 + 0.68 * random());
    scatter(side * (0.72 + random() * 0.28), z, 0.12 + 0.17 * random());
  }
  const leaves = shrub(
    snow ? "camp.bush-snow" : sand ? "camp.bush-desert" : "camp.bush-ground",
  );
  const blooms = createVergeFlowers();
  for (const { x, z, r } of flowers) {
    add(leaves, x, 0.015, z, r * 1.17, r * 1.55, r * 1.17, 0xffffff, x);
  }
  leaves.dispose();
  const regular = indices.length;
  for (const { x, z, r } of flowers) {
    // Stagger the flower heads along the outer leaves, above the snow cap.
    const size = r * (1.17 + 0.28 * Math.sin(z * 3));
    add(blooms, x, r * (snow ? 0.48 : 0.35), z, size, size, size, 0xffffff, z);
  }
  blooms.dispose();
  cube.dispose();
  rock.dispose();
  post.dispose();
  const dense = indices.length;
  const geometry = new BufferGeometry();
  geometry.setIndex(indices);
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Uint8BufferAttribute(colors, 4, true));
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.89,
  });
  // Alpha tags the paper lanterns and dyeable canvas in this opaque batch.
  const light = { value: 0 },
    canvas = { value: new Color() };
  const grain = bindWorldGrain(material);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, grain);
    shader.vertexShader =
      "varying vec3 yardPoint;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        "#include <begin_vertex>\n yardPoint=position;",
      );
    shader.uniforms.homeLamp = light;
    shader.uniforms.homeCanvas = canvas;
    shader.fragmentShader =
      worldGrainUniforms +
      "varying vec3 yardPoint; uniform float homeLamp; uniform vec3 homeCanvas;\n" +
      shader.fragmentShader.replace(
        "#include <color_fragment>",
        `#include <color_fragment>
    if(diffuseColor.a>.75){
      float glow=1.-smoothstep(.0,.225,abs(yardPoint.y-.67));
      totalEmissiveRadiance+=vec3(2.8,.99,0.18)*homeLamp*(.47+.85*glow);
    }
    else if(diffuseColor.a>.25)diffuseColor.rgb=homeCanvas;
    if(worldSurfaceClose&&worldTerrainDetail>.5){
      vec2 uv=yardPoint.xz+yardPoint.y*vec2(.6,1.);
      float fibre=texture2D(worldTerrainSurface,uv*1.31).r-.43;
      diffuseColor.rgb*=1.+1.06*fibre;
      if(diffuseColor.a<.2)diffuseColor.rgb*=.53+.47*smoothstep(-.04,.61,yardPoint.y);
    }
    diffuseColor.a=1.0;`,
      );
  };
  const mesh = new Mesh(geometry, material);
  mesh.name = "courtyard";
  mesh.castShadow = mesh.receiveShadow = true;
  const map = new DataTexture(pixels, homeMapSize, homeMapSize);
  map.magFilter = map.minFilter = LinearFilter;
  map.needsUpdate = true;
  const base = pixels.slice();
  return {
    mesh,
    map,
    front,
    lanterns,
    trunks,
    contacts: (supports: readonly { bounds: Box3; outdoor: boolean }[]) => {
      pixels.set(base);
      for (const { bounds, outdoor } of supports) {
        const { min, max } = bounds;
        stamp(
          outdoor ? 0 : 3,
          (min.x + max.x) * 0.5,
          (min.z + max.z) * 0.5,
          (max.x - min.x) * 0.86 + 0.12,
          (max.z - min.z) * 0.86 + 0.12,
          198,
        );
      }
      map.needsUpdate = true;
    },
    update: (warmth: number, detail: Pick<WorldDetails, "scenery">, paint: string) => {
      canvas.value.set(paint);
      light.value = warmth;
      geometry.setDrawRange(
        0,
        detail.scenery === "sparse"
          ? simple
          : detail.scenery === "normal"
            ? regular
            : dense,
      );
    },
    dispose: () => {
      mesh.removeFromParent();
      geometry.dispose();
      material.dispose();
      map.dispose();
    },
  };
};
