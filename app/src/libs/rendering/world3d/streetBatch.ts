import {
  BufferAttribute,
  BufferGeometry,
  DoubleSide,
  DynamicDrawUsage,
  Float32BufferAttribute,
  type Group,
  Int8BufferAttribute,
  type Matrix4,
  Mesh,
  MeshStandardMaterial,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";

/** A single material and visibility index per district. Keep vertices
 * shared inside quads, with hard edges and a compact face normal. */
export const createStreetBatch = (
  container: Group,
  name: string,
  light: { value: number } = { value: 0 },
) => {
  const positions: number[] = [],
    colours: number[] = [],
    ink: number[] = [],
    triangles: number[] = [];
  const ranges: {
    start: number;
    end: number;
    show: (visible: boolean) => boolean;
    visible: boolean;
  }[] = [];
  let batch: Mesh<BufferGeometry, MeshStandardMaterial> | undefined;
  let release: (() => void) | undefined;
  let material: MeshStandardMaterial | undefined;
  let source: Uint16Array | Uint32Array | undefined;
  const point = new Vector3();
  return {
    add: (
      transform: Matrix4,
      show: (visible: boolean) => boolean,
      build: (wall: Wall) => void,
    ) => {
      const start = triangles.length;
      const wall: Wall = (dx, dz, plane, dye) => (colour, a, b, c, d, wrap) => {
        const cloth = colour === dye && !!d;
        const vertex = ([x, y, z]: Point, u: number, v: number) => {
          point
            .set(dz * x + dx * (plane + z), y, -dx * x + dz * (plane + z))
            .applyMatrix4(transform);
          positions.push(point.x, point.y, point.z);
          colours.push(...colour);
          // Disjoint vertical UV bands share a draw across lanterns, crates and fabric.
          if (wrap === "crate") ink.push(u * 255, 65 + v * 62);
          else if (wrap === "hem") ink.push(u * 255, 1 + v * 30);
          else if (wrap !== undefined)
            ink.push(Math.round((255 * (wrap + u)) / 6), 129 + v * 126);
          else if (cloth) ink.push(u * 255, 33 + v * 30);
          else ink.push(0, 0);
        };
        const i = positions.length / 3;
        vertex(a, 0, 0);
        vertex(b, 1, 0);
        vertex(c, 1, 1);
        triangles.push(i, i + 1, i + 2);
        if (d) {
          vertex(d, 0, 1);
          triangles.push(i + 2, i + 3, i);
        }
      };
      build(wall);
      const end = triangles.length;
      if (end > start) ranges.push({ start, end, show, visible: true });
    },
    prepare: () => {
      if (!positions.length) return;
      const geometry = new BufferGeometry();
      geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
      geometry.setAttribute("color", new Uint8BufferAttribute(colours, 3, true));
      geometry.setAttribute("uv", new Uint8BufferAttribute(ink, 2, true));
      source =
        positions.length / 3 > 65535
          ? new Uint32Array(triangles)
          : new Uint16Array(triangles);
      geometry.setIndex(
        new BufferAttribute(source.slice(), 1).setUsage(DynamicDrawUsage),
      );
      geometry.computeVertexNormals();
      const normal = geometry.getAttribute("normal");
      geometry.setAttribute(
        "normal",
        new Int8BufferAttribute(
          Int8Array.from(normal.array, (n) => Math.round(n * 127)),
          3,
          true,
        ),
      );
      positions.length = colours.length = ink.length = triangles.length = 0;
      material = new MeshStandardMaterial({
        vertexColors: true,
        side: DoubleSide,
        roughness: 0.87,
      });
      batch = new Mesh(geometry, material);
      batch.name = name;
      batch.raycast = () => {};
      batch.receiveShadow = true;
      material.onBeforeCompile = (shader) => {
        shader.uniforms.streetLight = light;
        shader.vertexShader =
          `varying vec2 vStreetFabric;\n${shader.vertexShader}`.replace(
            "#include <begin_vertex>",
            "#include <begin_vertex>\nvStreetFabric=uv;",
          );
        shader.fragmentShader =
          `varying vec2 vStreetFabric; uniform float streetLight;\n${shader.fragmentShader}`.replace(
            "#include <emissivemap_fragment>",
            `#include <emissivemap_fragment>
        if (vStreetFabric.y>0.5){
          float paperY = (vStreetFabric.y * 255.0 - 129.0) / 126.0;
          float width = max(0.004,fwidth(paperY));
          float edge = min(paperY,1.0-paperY);
          float seam = abs(fract(7.0*paperY+0.5)-0.5);
          float rib = smoothstep(0.014-width*2.0,0.065+width*2.0,seam);
          float badge = abs(fract(vStreetFabric.x*2.0)-0.5)*0.82 + abs(paperY-0.5);
          float ring = 1.0-smoothstep(0.013,0.026+width,abs(badge-0.15));
          float seal = 1.0-smoothstep(0.04,0.06+width,badge);
          float shine = (0.36+0.64*rib)*(0.48+0.52*smoothstep(0.01,0.18,edge));
          shine *= 1.0-0.88*max(ring,seal);
          diffuseColor.rgb *= mix(vec3(0.43,0.09,0.07),vec3(1.0),shine);
          totalEmissiveRadiance += mix(vec3(0.17,0.015,0.01),vec3(1.85,0.68,0.13),shine)*streetLight;
        }else if(vStreetFabric.y>0.25){
          vec2 uv = vec2(vStreetFabric.x,(vStreetFabric.y*255.0-65.0)/62.0);
          vec2 sides = abs(uv-0.5);
          float width = clamp(max(fwidth(uv.x),fwidth(uv.y))*0.5,0.008,0.08);
          float split = abs(fract(uv.y*4.0+0.5)-0.5)*0.25;
          float plank = mix(0.35,1.0,smoothstep(0.0,0.015+width,split));
          float trim = min(0.5-max(sides.x,sides.y),abs(sides.x-sides.y)+0.05);
          float brace = 1.0-smoothstep(0.10-width,0.10+width,trim);
          vec2 nail = sides-0.44;
          float stud = 1.0-smoothstep(0.016,0.024+width,length(nail));
          diffuseColor.rgb *= mix(plank,1.85,brace)*(1.0-0.94*stud)*(0.55+0.45*uv.y);
        }else if(vStreetFabric.y>0.0){
          float pleat = sin(vStreetFabric.x*17.0+vStreetFabric.y*6.8);
          float hem = 1.0-smoothstep(0.004,0.016,abs(min(vStreetFabric.x,1.0-vStreetFabric.x)-0.051));
          if (vStreetFabric.y<0.125) hem=max(hem,smoothstep(0.093,0.107,vStreetFabric.y));
          diffuseColor.rgb=mix(diffuseColor.rgb,vec3(0.75,0.43,0.16),hem*0.84)*(1.02+0.185*pleat);
        }`,
          );
      };
      release = configureWorldCloudMaterials(batch);
      container.add(batch);
    },
    update: () => {
      if (!batch?.geometry.index || !source) return;
      let changed = false;
      for (const part of ranges) {
        const visible = part.show(part.visible);
        if (visible !== part.visible) {
          part.visible = visible;
          changed = true;
        }
      }
      if (!changed) return;
      const index = batch.geometry.index;
      let n = 0;
      for (const part of ranges)
        if (part.visible) {
          index.array.set(source.subarray(part.start, part.end), n);
          n += part.end - part.start;
        }
      batch.geometry.setDrawRange(0, n);
      batch.visible = n > 0;
      if (n) index.needsUpdate = true;
    },
    dispose: () => {
      release?.();
      batch?.removeFromParent();
      batch?.geometry.dispose();
      material?.dispose();
    },
  };
};

export type Point = [number, number, number];
export type RGB = [number, number, number];
export type Face = (
  colour: RGB,
  a: Point,
  b: Point,
  c: Point,
  d?: Point,
  wrap?: number | "crate" | "hem",
) => void;
type Wall = (dx: number, dz: number, plane: number, dye?: RGB) => Face;
