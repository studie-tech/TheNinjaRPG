import {
  BufferGeometry,
  Float32BufferAttribute,
  Mesh,
  MeshStandardMaterial,
} from "three";
import {
  insideStructure,
  type StructureSite,
  structureFootprint,
} from "@/libs/rendering/world3d/structureLayout";
import type { WorldTerrainData } from "@/libs/rendering/world3d/terrain";
import {
  bindWorldGrain,
  worldGrainUniforms,
} from "@/libs/rendering/world3d/terrainSurface";

/** A shallow masonry course around settlement pads. The compact strip and its
 * snowy shoulders are purely decorative, independent of navigation and picks. */
export const createWinterQuay = (
  edges: WorldTerrainData["quay"],
  sites: readonly StructureSite[] = [],
) => {
  if (!edges.length) return;
  const positions: number[] = [],
    uv: number[] = [],
    indices: number[] = [];
  // A rotated wall can overhang the shore even when the doorstep is on land.
  // Keep the coping inside the collision margin, including its clipped corners.
  const pads = sites.flatMap(({ definition, point, yaw }) => {
    if (!definition) return [];
    const box = structureFootprint(point, definition, yaw);
    if (
      !edges.some(
        ({ a, b, y, water }) =>
          water &&
          y === point.y &&
          insideStructure(box, (a.x + b.x) / 2, (a.z + b.z) / 2, 0),
      )
    )
      return [];
    return [{ box, y: point.y }];
  });
  for (const { box, y } of pads) {
    const { x, z, dx, dz } = box;
    const w = box.halfWidth + 0.21,
      d = box.halfDepth + 0.21,
      clip = 0.32;
    const corners = [
      [-w + clip, -d],
      [-w, -d + clip],
      [-w, d - clip],
      [-w + clip, d],
      [w - clip, d],
      [w, d - clip],
      [w, -d + clip],
      [w - clip, -d],
    ] as const;
    const outline = corners.map(([u, v]) => ({
      x: x + dz * u + dx * v,
      z: z - dx * u + dz * v,
    }));
    const start = positions.length / 3;
    // Keep the cap just above the bank lip. Separate the top normals from
    // the upright stone course and run its base below the water plane.
    const top = 0.078;
    for (const p of outline) {
      positions.push(p.x, y + top, p.z);
      uv.push(p.x, top);
    }
    for (let i = 1; i < outline.length - 1; i++)
      indices.push(start, start + i, start + i + 1);
    for (const [i, a] of outline.entries()) {
      const b = outline[(i + 1) % outline.length];
      if (!b) continue;
      const first = positions.length / 3;
      const blocks = Math.max(1, Math.round(Math.hypot(a.x - b.x, a.z - b.z) / 0.56));
      for (const rise of [top, -0.26]) {
        positions.push(a.x, y + rise, a.z, b.x, y + rise, b.z);
        uv.push(0, rise, blocks, rise);
      }
      indices.push(first, first + 2, first + 1, first + 1, first + 2, first + 3);
    }
  }
  for (const { a, b, y, centre } of edges) {
    // Drop complete runs hidden below a raised landing. Keep partial ends
    // intact so crossing hexes still meet the rest of the waterline.
    if (
      pads.some(
        ({ box, y: height }) =>
          y === height &&
          insideStructure(box, a.x, a.z, -0.1) &&
          insideStructure(box, b.x, b.z, -0.1),
      )
    )
      continue;
    const base = positions.length / 3;
    // Keep a mortar joint at either end while varying the cut and colour of
    // individual courses. Their phase depends on the edge, never on draw order.
    const phase = Math.round((a.x + b.x) * 13 + (a.z + b.z) * 19);
    const blocks = 3 + Math.abs(phase % 3);
    // The face projects just over a centimetre beyond the terrain wall.
    // Coplanar masonry and cliff faces would flicker at grazing angles.
    for (const [inset, rise] of [
      [0.134, 0.014],
      [0.107, 0.064],
      [0.014, 0.064],
      [-0.007, 0.038],
      [-0.007, -0.23],
    ] as const) {
      for (const point of [a, b]) {
        positions.push(
          point.x + (centre.x - point.x) * inset,
          y + rise,
          point.z + (centre.z - point.z) * inset,
        );
        uv.push(point === a ? phase : phase + blocks, rise);
      }
    }
    for (let i = base; i < base + 8; i += 2)
      indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uv, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({ roughness: 0.91 });
  const grain = bindWorldGrain(material);
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, grain);
    shader.vertexShader = `varying vec2 vQuay;\n${shader.vertexShader}`.replace(
      "#include <begin_vertex>",
      "#include <begin_vertex>\n vQuay=uv;",
    );
    shader.fragmentShader =
      `${worldGrainUniforms}\nuniform bool worldHigh;\nvarying vec2 vQuay;\n${shader.fragmentShader}`
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
      vec3 snowSlope = vec3(0.0);
      bool closeStone = worldTerrainDetail > 0.0 && worldSurfaceClose;
      vec2 grain = vWorldCloudPosition.xz + vQuay.y * vec2(0.42, -0.78);
      float mottling = closeStone ? texture2D(worldTerrainSurface,grain/1.94).r : 0.43;
      float block = vQuay.x + 0.086 * (mottling - 0.43);
      float edge = abs(fract(block + 0.5)-0.5);
      float width = max(0.01,0.4*fwidth(vQuay.x));
      float joint = smoothstep(0.022-width,0.045+width,edge);
      float variation = fract(floor(block)*0.618034);
      vec3 rock = mix(vec3(0.14,0.14,0.16), vec3(0.32,0.29,0.26),variation);
      rock *= (0.58+0.42*joint) * (0.57+0.43*smoothstep(-0.2,0.05,vQuay.y));
      float rim = vQuay.y + (mottling-0.44)*0.14;
      vec3 cap = vec3(0.69,0.78,0.92);
      if (closeStone) {
        // Layer the overhang and its narrow blue underside on the existing
        // vertical course. Fade individual icicles before their tips alias.
        // The wind scours the joints first. Keep the exposed stone on
        // the crown continuous with the masonry below the snow line.
        float powder = texture2D(worldTerrainSurface,grain/0.57).r;
        float drift = 0.011 + 0.033 * variation;
        float crown = smoothstep(0.018,0.06,vQuay.y);
        float scour = 1.0 - smoothstep(0.0,0.19,edge + 0.16*(powder-0.44));
        rim += drift * smoothstep(0.0,0.24,edge) + (powder-0.44)*0.064;
        rim -= crown * (0.036 * scour + 0.019 * (1.0-variation));
        cap *= 0.88 + 0.25 * mottling + 0.13 * (powder-0.44);
        float crystals = vQuay.x * 6.0;
        float seed = fract(floor(crystals)*0.75488);
        float tip = abs(fract(crystals) - 0.5);
        float fine = 1.0 - smoothstep(0.12,0.45, fwidth(crystals));
        float taper = 1.0 - smoothstep(0.0,0.22,tip);
        float icicle = fine * taper * taper * smoothstep(0.45,0.94,seed);
        rim += icicle * 0.105;
        if (worldHigh) {
          // A windward coat bridges some of the masonry joints. Filter the
          // broken crust by its world-space footprint, including grazing views.
          float footprint = max(length(dFdx(vWorldCloudPosition)),length(dFdy(vWorldCloudPosition)));
          float coat = 1.0 - smoothstep(0.018,0.062,footprint);
          float detail = 1.0 - smoothstep(0.005,0.023,footprint);
          float cover = smoothstep(0.29,0.59,mottling + (powder - 0.435) * 0.38);
          float fleck = smoothstep(0.50,0.70,powder + (mottling - 0.435) * 0.42) * detail;
          float roll = 1.0 - smoothstep(0.0,0.023,abs(rim - 0.053));
          rim += coat * (0.024 * (cover - 0.21) + crown * (0.005 + 0.020 * scour));
          cap *= mix(vec3(1.0),mix(vec3(0.73,0.81,0.99),vec3(1.34,1.19,1.08),cover),coat);
          cap *= 1.0 + 0.34 * fleck + (0.17 * roll + 0.55 * icicle) * coat;
          rock *= 1.0 + coat * (0.54 * (cover - 0.5) - 0.18 * roll);
          snowSlope.xz = vec2(mottling - 0.435,powder - 0.435) * vec2(0.62,0.28) * coat * crown;
          snowSlope.y = coat * (0.25 * icicle + 0.21 * roll * cover);
        }
        rock *= (0.74 + 0.54 * mottling) * (1.0 - 0.24 * smoothstep(-0.02,0.02,rim));
        cap *= mix(vec3(0.44,0.59,0.8),vec3(1.0),smoothstep(0.002,0.056,vQuay.y));
      }
      float frost = smoothstep(0.017,0.049,rim);
      diffuseColor.rgb = mix(rock,cap,frost);`,
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
      if (worldHigh && closeStone)
        normal = normalize(normal + mat3(viewMatrix) * snowSlope * frost);`,
        );
  };
  const mesh = new Mesh(geometry, material);
  mesh.name = "winter-quay";
  mesh.receiveShadow = true;
  mesh.raycast = () => {};
  return mesh;
};
