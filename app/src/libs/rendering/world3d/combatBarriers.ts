import {
  BoxGeometry,
  BufferGeometry,
  Color,
  ConeGeometry,
  Float32BufferAttribute,
  Group,
  IcosahedronGeometry,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  type Ray,
  Raycaster,
  Vector3,
} from "three";
import type { CombatGroundTile } from "./combatGround";
import { worldGroundHeight, worldGroundPoint } from "./terrain";

const kinds = ["rock", "wood", "thorn"] as const;
type Kind = (typeof kinds)[number];

/** One lit instance batch per physical barrier type. Picking uses the same individual faces. */
export function createCombatBarriers() {
  const container = new Group(),
    material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.88 });
  const batches = new Map<Kind, { mesh: InstancedMesh; tiles: CombatGroundTile[] }>();
  const matrix = new Matrix4(),
    raycaster = new Raycaster();
  const sync = (tiles: CombatGroundTile[]) => {
    for (const kind of kinds) {
      const active = tiles.filter((t) => t.style === kind);
      let batch = batches.get(kind);
      if (!active.length) {
        if (batch) batch.mesh.visible = false;
        continue;
      }
      if (!batch || batch.mesh.instanceMatrix.count < active.length) {
        const geometry = batch?.mesh.geometry ?? barrierGeometry(kind);
        batch?.mesh.removeFromParent();
        batch?.mesh.dispose();
        const mesh = new InstancedMesh(
          geometry,
          material,
          2 ** Math.ceil(Math.log2(active.length)),
        );
        mesh.name = `combat-${kind}`;
        mesh.castShadow = mesh.receiveShadow = true;
        container.add(mesh);
        batch = { mesh, tiles: active };
        batches.set(kind, batch);
      }
      batch.tiles = active;
      const { mesh } = batch;
      mesh.visible = true;
      mesh.count = active.length;
      active.forEach(({ tile }, i) => {
        const at = worldGroundPoint(tile, tile.width);
        const turn = Math.sin(tile.col * 173 + tile.row * 47);
        matrix.makeRotationY(turn * (kind === "wood" ? 0.36 : 2.7));
        matrix.setPosition(at.x, worldGroundHeight(tile), at.z);
        mesh.setMatrixAt(i, matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  };
  return {
    container,
    sync,
    hit: (ray: Ray) => {
      raycaster.ray.copy(ray);
      let closest:
        | (Pick<CombatGroundTile, "id" | "tile"> & { distance: number })
        | undefined;
      for (const { mesh, tiles } of batches.values()) {
        if (!mesh.visible) continue;
        const hit = raycaster.intersectObject(mesh, false)[0];
        if (
          hit?.instanceId === undefined ||
          (closest && closest.distance <= hit.distance)
        )
          continue;
        const cell = tiles[hit.instanceId];
        if (cell) closest = { id: cell.id, tile: cell.tile, distance: hit.distance };
      }
      return closest;
    },
    dispose: () => {
      for (const { mesh } of batches.values()) {
        mesh.geometry.dispose();
        mesh.dispose();
      }
      batches.clear();
      material.dispose();
      container.removeFromParent();
    },
  };
}

// Bake colour, detail and contact shading into a single mesh per silhouette.
function barrierGeometry(kind: Kind) {
  const positions: number[] = [],
    colors: number[] = [];
  const tip = new Color(0xff7897),
    color = new Color(),
    point = new Vector3(),
    matrix = new Matrix4();
  const box = new BoxGeometry(),
    stone = new IcosahedronGeometry(1, 0),
    spike = new ConeGeometry(1, 1, 6, 1, true);
  function part(
    shape: BufferGeometry,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    tilt: number,
    tint: number,
  ) {
    const vertices = shape.getAttribute("position");
    matrix
      .makeRotationZ(tilt)
      .scale(point.set(w, h, d))
      .setPosition(x, y, z);
    for (let i = 0; i < (shape.index?.count ?? vertices.count); i++) {
      point
        .fromBufferAttribute(vertices, shape.index?.getX(i) ?? i)
        .applyMatrix4(matrix);
      positions.push(point.x, point.y, point.z);
      color
        .setHex(tint)
        .multiplyScalar(0.48 + 0.48 * Math.min(1, Math.max(0, point.y)));
      // Pick out the thorn tips in moonlight without a second emissive pass.
      if (shape === spike && vertices.getY(shape.index?.getX(i) ?? i) > 0)
        color.lerp(tip, 0.65);
      colors.push(color.r, color.g, color.b);
    }
  }
  if (kind === "rock") {
    part(stone, -0.31, 0.69, 0, 0.91, 1.34, 0.9, 0.22, 0x899190);
    part(stone, 0.55, 0.44, 0.12, 0.87, 0.97, 0.77, -0.32, 0x69757a);
    part(stone, -0.83, 0.23, 0.55, 0.58, 0.64, 0.48, -0.4, 0x818486);
    part(stone, 0.05, 0.22, 0.85, 0.58, 0.48, 0.46, 0.17, 0x9a958d);
    part(stone, 0.97, 0.12, -0.57, 0.34, 0.43, 0.48, 0.3, 0x797470);
  } else if (kind === "wood") {
    for (const side of [-1, 1]) {
      const x = side * 0.82;
      part(box, x, 0.91, 0, 0.31, 1.9, 0.38, 0, 0x61362a);
      for (const y of [0.23, 1.69]) part(box, x, y, 0, 0.35, 0.15, 0.43, 0, 0x424450);
      part(box, x, 1.9, 0, 0.27, 0.11, 0.34, 0, 0xefaf50);
    }
    for (let i = 0; i < 5; i++) {
      const y = 0.32 + i * 0.29;
      part(
        box,
        0,
        y,
        0,
        2.4,
        0.267,
        0.25,
        0.018 * Math.sin(i * 12),
        i % 2 ? 0xa35b35 : 0xc8814a,
      );
    }
    for (const side of [-1, 1]) {
      part(box, 0, 0.9, 0.255 * side, 2.38, 0.19, 0.085, side * 0.54, 0x713623);
      for (const end of [-1, 1])
        part(
          box,
          0.89 * end,
          0.9 + 0.535 * end * side,
          0.31 * side,
          0.115,
          0.115,
          0.046,
          0.54,
          0xe4b35e,
        );
    }
  } else {
    for (let i = -2; i <= 2; i++) {
      const h = 2.14 - 0.37 * Math.abs(i);
      const x = i * 0.41,
        z = 0.24 * Math.cos(i * 4);
      part(spike, x, h * 0.45, z, 0.34, h, 0.36, i * -0.18, 0x49244c);
      part(spike, x + 0.18, h * 0.5, z + 0.13, 0.19, h * 0.53, 0.18, -0.72, 0x9c325e);
      part(spike, x - 0.12, h * 0.31, z - 0.05, 0.16, h * 0.42, 0.23, 0.9, 0x784579);
      part(stone, x, 0.12, z + 0.31, 0.43, 0.42, 0.53, 0, 0x402b3c);
    }
  }
  box.dispose();
  stone.dispose();
  spike.dispose();
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  return geometry;
}
