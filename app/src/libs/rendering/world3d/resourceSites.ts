import alea from "alea";
import { Color, DoubleSide, Group, Mesh, MeshStandardMaterial } from "three";
import type { ResourceAppearance, ResourceSite } from "@/libs/fieldResources";
import {
  type Point,
  plantBuilder,
  type RGB,
} from "@/libs/rendering/world3d/treeDetail";
import type { Footing } from "@/libs/sector-map/footing";

export const resourceOffset = { x: 0.73, z: -0.52 };

/** One local coloured mesh per pocket. Visible seams, stone and crystals share a draw. */
export function resourceGeometry(id: string, appearance: ResourceAppearance) {
  const { point, indices, finish } = plantBuilder();
  const random = alea(id);
  const pigment = (source: string): RGB => {
    const c = new Color(source);
    return [c.r * 255, c.g * 255, c.b * 255];
  };
  const tint = ([r, g, b]: RGB, k: number): RGB => [
    Math.min(255, r * k),
    Math.min(255, g * k),
    Math.min(255, b * k),
  ];
  const primary = pigment(appearance.color),
    accent = pigment(appearance.accent);
  const stone = pigment("#625d67"),
    leaf = pigment("#4f9d55"),
    stem = pigment("#254d35");
  const face = (a: Point, b: Point, c: Point, color: RGB) =>
    indices.push(point(a, color), point(b, color), point(c, color));
  const tau = Math.PI * 2;
  // Hand-cut facets keep the ores legible under low sun. Each band leans independently.
  const shard = (
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    color: RGB,
    lean: number,
    cut = false,
  ) => {
    const angle = random() * tau;
    const ring = (level: number, width: number, turn: number) =>
      Array.from({ length: 6 }, (_, i): Point => {
        const a = (i * tau) / 6 + turn + angle;
        const span = r * width * (cut ? 1 : 0.78 + random() * 0.32);
        return [
          x + Math.cos(a) * span + level * lean,
          y + level * h,
          z + Math.sin(a) * span * 0.88,
        ];
      });
    const a = ring(0, 0.84, 0),
      b = ring(cut ? 0.76 : 0.47, 1, cut ? 0 : 0.29);
    const tip: Point = [x + lean, y + h, z - r * 0.22];
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      const lo = a[i],
        hi = b[i],
        nextLo = a[j],
        nextHi = b[j];
      if (!lo || !hi || !nextLo || !nextHi) continue;
      const side = tint(color, 0.52 + 0.48 * random());
      face(lo, hi, nextLo, side);
      face(hi, nextHi, nextLo, side);
      face(hi, tip, nextHi, tint(color, 0.94 + random() * 0.48));
    }
  };
  const blade = (
    x: number,
    y: number,
    z: number,
    angle: number,
    reach: number,
    rise: number,
    width: number,
    color: RGB,
  ) => {
    const at = (d: number, lift: number, w: number): Point => [
      x + Math.cos(angle) * d - Math.sin(angle) * w,
      y + lift,
      z + Math.sin(angle) * d + Math.cos(angle) * w,
    ];
    const base = at(0, 0, 0),
      mid = at(reach * 0.56, rise * 0.68 + 0.02, 0),
      tip = at(reach, rise, 0);
    for (const sign of [-1, 1]) {
      const flank = at(reach * 0.51, rise * 0.55, width * sign);
      face(base, mid, flank, tint(color, 0.7));
      face(mid, tip, flank, color);
    }
  };
  const crystal = appearance.kind === "crystal";
  if (appearance.kind === "ore" || crystal) {
    shard(0, -0.1, 0, 0.53, 0.77, stone, 0.09);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.39;
      const r = 0.36 + random() * 0.17;
      shard(
        Math.cos(a) * r,
        -0.06,
        Math.sin(a) * r,
        0.12 + random() * 0.16,
        0.16 + random() * 0.25,
        stone,
        Math.cos(a) * 0.07,
      );
    }
    for (let i = 0; i < 14; i++) {
      const a = i * 2.39;
      const k = Math.sqrt(i / 14);
      const r = 0.5 * k;
      shard(
        Math.cos(a) * r,
        0.37 - k * k * 0.24,
        Math.sin(a) * r,
        0.12 + random() * 0.05,
        (1 - k * 0.65) * (crystal ? 1 : 0.64) + random() * 0.17,
        i % 4 === 2 ? accent : primary,
        Math.cos(a) * (0.12 + 0.2 * k),
        true,
      );
    }
  } else {
    const moss = appearance.kind === "moss";
    const grass = appearance.kind === "grass";
    for (let i = 0; i < 26; i++) {
      const a = i * 2.39;
      const r = 0.33 * Math.sqrt(i / 26);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      if (moss) shard(x, -0.08, z, 0.21, 0.23 + random() * 0.2, primary, 0);
      else
        blade(
          x,
          -0.035,
          z,
          a,
          0.18 + random() * 0.31,
          (grass ? 0.58 : 0.14) + random() * 0.4,
          grass ? 0.04 : 0.092,
          grass ? primary : tint(leaf, 0.7 + random() * 0.48),
        );
    }
    for (let i = 0; i < 7; i++) {
      const a = i * 2.39,
        r = 0.16 * Math.sqrt(i);
      const x = Math.cos(a) * r,
        z = Math.sin(a) * r;
      const height = (moss ? 0.31 : grass ? 0.89 : 0.77) - r * 0.63 + random() * 0.18;
      shard(x, -0.03, z, 0.026, height + 0.05, stem, 0, true);
      if (!moss && !grass) {
        for (let j = 0; j < 6; j++)
          blade(
            x,
            height,
            z,
            a + (j * tau) / 6,
            0.17,
            0.078 + random() * 0.09,
            0.071,
            primary,
          );
      }
      shard(
        x,
        height - 0.035,
        z,
        grass ? 0.047 : 0.074,
        grass ? 0.24 : 0.126,
        accent,
        0.019,
        true,
      );
    }
  }
  const geo = finish();
  geo.computeBoundingSphere();
  return geo;
}

/** Resources live beside the streamed terrain. Moving a personal site never rebuilds the sector. */
export const createResourceSites = (
  point: (sector: number, x: number, y: number) => (Footing & { y: number }) | null,
) => {
  const group = new Group();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    side: DoubleSide,
    roughness: 0.74,
    flatShading: true,
  });
  const meshes = new Map<string, Mesh>();
  let lastSites: readonly ResourceSite[] | undefined;
  let lastGround: unknown;
  return {
    group,
    sync: (sites: readonly ResourceSite[] | undefined, ground: unknown) => {
      if (sites === lastSites && ground === lastGround) return;
      lastSites = sites;
      lastGround = ground;
      for (const [id, mesh] of meshes) {
        if (ground && sites?.some((site) => site.questId === id)) continue;
        mesh.geometry.dispose();
        mesh.removeFromParent();
        meshes.delete(id);
      }
      if (!ground || !sites) return;
      for (const site of sites) {
        const foot = point(site.sector, site.x, site.y);
        if (!foot) continue;
        let mesh = meshes.get(site.questId);
        if (!mesh) {
          mesh = new Mesh(resourceGeometry(site.questId, site.appearance), material);
          mesh.receiveShadow = true;
          mesh.castShadow = true;
          group.add(mesh);
          meshes.set(site.questId, mesh);
        }
        mesh.userData.resource = site;
        mesh.position.set(foot.x + resourceOffset.x, foot.y, foot.z + resourceOffset.z);
        mesh.updateMatrixWorld();
      }
    },
    dispose: () => {
      group.removeFromParent();
      for (const mesh of meshes.values()) mesh.geometry.dispose();
      meshes.clear();
      material.dispose();
    },
  };
};
