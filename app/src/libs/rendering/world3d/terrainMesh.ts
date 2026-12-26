import {
  Box3,
  BufferAttribute,
  BufferGeometry,
  type Camera,
  DynamicDrawUsage,
  Frustum,
  Group,
  type Intersection,
  MathUtils,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  type Object3D,
  Ray,
  type Raycaster,
  type Scene,
  Vector3,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import type { StructureSite } from "@/libs/rendering/world3d/structureLayout";
import {
  WORLD_HEX_RADIUS,
  type WorldTerrainData,
} from "@/libs/rendering/world3d/terrain";
import {
  configureWorldIceMaterial,
  configureWorldTerrainSurface,
} from "@/libs/rendering/world3d/terrainSurface";
import { configureWorldWaterMaterial } from "@/libs/rendering/world3d/water";
import { createWinterQuay } from "@/libs/rendering/world3d/winterQuay";

/** Own the solid/water GPU passes and resolve hits through their elevated triangle ownership. */
export const createWorldTerrainMesh = (
  data: WorldTerrainData,
  sites: readonly StructureSite[] = [],
  sectorOrigin?: Vector3,
  shade = createFoundationShade(sites, sectorOrigin),
) => {
  const container = new Group();
  const solid = terrainMesh(data.solid, false),
    water = terrainMesh(data.water, true);
  solid.geometry.setAttribute("bank", new BufferAttribute(data.solid.shore, 1, true));
  solid.geometry.setAttribute(
    "transition",
    new BufferAttribute(data.solid.transition, 4, true),
  );
  const solidIce = attachIce(
    solid,
    data.solid,
    data.ice.filter((tile) => !tile.water),
  );
  const frozen = attachIce(
    water,
    data.water,
    data.ice.filter((tile) => tile.water),
  );
  configureWorldTerrainSurface(solid.material, { shade, ice: solidIce });
  container.add(solid, water);
  // One normalized byte per water vertex distinguishes ice without another GPU pass.
  const live = new Uint8Array(data.water.positions.length / 3);
  for (const [triangle, owner] of data.water.tileIndices.entries())
    if (!data.tiles[owner]?.frozen) live.fill(255, triangle * 3, triangle * 3 + 3);
  const moving = live.some(Boolean);
  const releaseWater = moving ? configureWorldWaterMaterial(water, frozen) : undefined;
  if (frozen && !moving) configureWorldIceMaterial(water.material);
  if (moving) {
    water.geometry.setAttribute("waterLive", new BufferAttribute(live, 1, true));
    water.geometry.setAttribute(
      "waterShore",
      new BufferAttribute(data.water.shore, 1, true),
    );
  }
  trimTerrainDraws(solid);
  trimTerrainDraws(water);
  water.visible = data.water.positions.length > 0;
  const originals = [solid.material, water.material];
  const quay = sites.length > 1 ? createWinterQuay(data.quay, sites) : undefined;
  if (quay) {
    originals.push(quay.material);
    container.add(quay);
  }
  const releaseLighting = configureWorldCloudMaterials(container);
  let disposed = false;
  const tileAtHit = (hit: Intersection | undefined) => {
    if (hit?.object !== solid && hit?.object !== water) return null;
    if (hit.faceIndex === undefined || hit.faceIndex === null) return null;
    const owner = (hit.object === water ? data.water : data.solid).tileIndices[
      hit.faceIndex
    ];
    return owner === undefined ? null : (data.tiles[owner] ?? null);
  };
  return {
    container,
    shade,
    groundMaterial: solid.material,
    tileAtHit,
    pick: (ray: Raycaster) => {
      container.updateWorldMatrix(true, true);
      return tileAtHit(ray.intersectObjects([solid, water], false)[0]);
    },
    dispose: (releaseShade = true) => {
      if (disposed) return;
      disposed = true;
      if (releaseShade) shade?.texture.dispose();
      quay?.geometry.dispose();
      releaseWater?.();
      releaseLighting();
      for (const material of originals) material.dispose();
      container.removeFromParent();
      for (const mesh of [solid, water]) {
        iceByMesh.delete(mesh);
        mesh.geometry.dispose();
      }
    },
  };
};

const terrainMesh = (data: WorldTerrainData["solid" | "water"], water: boolean) => {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(data.positions, 3));
  geometry.setAttribute("color", new BufferAttribute(data.colours, 3));
  geometry.computeVertexNormals();
  const material = new MeshStandardMaterial({
    vertexColors: true,
    roughness: water ? 0.22 : 0.95,
    metalness: water ? 0.12 : 0,
    transparent: water,
    opacity: water ? 0.958 : 1,
    depthWrite: !water,
  });
  const mesh = new Mesh(geometry, material);
  mesh.receiveShadow = true;
  mesh.castShadow = !water;
  mesh.name = water ? "world-water" : "world-terrain";
  return mesh;
};

// Adjacent triangles in a cap fan or a cliff quad share an edge.
// Reuse those two corners only when all attributes agree, including ice,
// shore and palette data. The first face in each culling block stands alone.
const sharedCorners = (geometry: BufferGeometry, stride: number) => {
  const position = geometry.getAttribute("position").array;
  const normal = geometry.getAttribute("normal").array;
  const colour = geometry.getAttribute("color").array;
  const shore = geometry.getAttribute("bank").array;
  const transition = geometry.getAttribute("transition").array;
  const ice = geometry.getAttribute("iceCell")?.array;
  const back = new Uint8Array(position.length / 3);
  const triple = (array: ArrayLike<number>, a: number, b: number) =>
    array[a] === array[b] &&
    array[a + 1] === array[b + 1] &&
    array[a + 2] === array[b + 2];
  const same = (i: number, j: number) => {
    const a = 3 * i,
      b = 3 * j;
    return (
      triple(position, a, b) &&
      triple(normal, a, b) &&
      triple(colour, a, b) &&
      shore[i] === shore[j] &&
      triple(transition, 4 * i, 4 * j) &&
      transition[4 * i + 3] === transition[4 * j + 3] &&
      (!ice || triple(ice, a, b))
    );
  };
  for (let i = 3; i < back.length; i += 3) {
    if (i % stride === 0) continue;
    if (same(i, i - 3) && same(i + 1, i - 1)) {
      back[i] = (back[i - 3] ?? 0) + 3;
      back[i + 1] = 2;
    } else if (same(i, i - 1) && same(i + 1, i - 2)) {
      back[i] = 1;
      back[i + 1] = (back[i - 2] ?? 0) + 3;
    }
  }
  return back;
};

// Ordered blocks share a single draw. Keep the compact index exclusive
// to the solid colour pass so picks retain the full terrain's face IDs.
const trimTerrainDraws = (mesh: Mesh) => {
  const { geometry } = mesh;
  const vertices = geometry.getAttribute("position");
  if (vertices.count <= 128 * 3) return;
  const compact =
    mesh.castShadow && vertices.count < 65535
      ? new BufferAttribute(new Uint16Array(vertices.count), 1).setUsage(
          DynamicDrawUsage,
        )
      : null;
  const stride = (compact ? 16 : 128) * 3;
  const back = compact ? sharedCorners(geometry, stride) : undefined;
  // A close camera sees only a slice of a sector. Reject runs of adjacent
  // blocks with one conservative test, retaining the exact per-block cuts.
  const blocks: Box3[] = [],
    runs: Box3[] = [];
  const run = 16;
  let bounds = new Box3();
  const point = new Vector3();
  for (let first = 0; first < vertices.count; first += stride) {
    const box = new Box3();
    const end = Math.min(first + stride, vertices.count);
    for (let i = first; i < end; i++)
      box.expandByPoint(point.fromBufferAttribute(vertices, i));
    if (blocks.length % run === 0) {
      bounds = new Box3();
      runs.push(bounds);
    }
    blocks.push(box.expandByScalar(0.0001));
    bounds.union(box);
  }
  const view = new Frustum(),
    matrix = new Matrix4();
  // The same local blocks bound both picking and the chase camera's shoulder probes.
  // Keep the original vertex offsets so each hit still points at its tile and face.
  const local = new Ray(),
    raycast = mesh.raycast;
  mesh.raycast = (caster, hits) => {
    local.copy(caster.ray).applyMatrix4(matrix.copy(mesh.matrixWorld).invert());
    if (geometry.boundingBox && !local.intersectsBox(geometry.boundingBox)) return;
    const { start, count } = geometry.drawRange;
    const indexBuffer = geometry.index;
    geometry.setIndex(null);
    try {
      for (let index = 0; index < blocks.length; index++) {
        const group = index % run === 0 && runs[index / run];
        if (group && !local.intersectsBox(group)) {
          index += run - 1;
          continue;
        }
        const box = blocks[index];
        if (!box || !local.intersectsBox(box)) continue;
        if (indexBuffer && Number.isFinite(count) && !view.intersectsBox(box)) continue;
        const first = Math.max(indexBuffer ? 0 : start, index * stride);
        const end = Math.min(
          indexBuffer ? Infinity : start + count,
          (index + 1) * stride,
          vertices.count,
        );
        if (first >= end) continue;
        geometry.setDrawRange(first, end - first);
        raycast.call(mesh, caster, hits);
      }
    } finally {
      geometry.setDrawRange(start, count);
      geometry.setIndex(indexBuffer);
    }
  };
  const visible = (box?: Box3) => box && view.intersectsBox(box);
  const trim = (camera: Camera, target = geometry, offsets?: number[]) => {
    matrix
      .multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
      .multiply(mesh.matrixWorld);
    view.setFromProjectionMatrix(matrix, camera.coordinateSystem, camera.reversedDepth);
    if (target === geometry && compact && back) {
      // The mirror alternates with the main camera every frame. Keep its
      // contiguous span independent of the persistent main index buffer.
      if (camera.userData.worldReflection) geometry.setIndex(null);
      else {
        geometry.setIndex(compact);
        let count = 0,
          changed = vertices.count;
        for (let i = 0; i < blocks.length; i++) {
          if (i % run === 0 && !visible(runs[i / run])) {
            i += run - 1;
            continue;
          }
          if (!visible(blocks[i])) continue;
          const source = i * stride;
          const length = Math.min(stride, vertices.count - source);
          // Each block starts with an unshared face, so one index identifies the block.
          if (compact.array[count + 1] !== source + 1) {
            changed = Math.min(changed, count);
            for (let j = 0; j < length; j++)
              compact.array[count + j] = source + j - (back[source + j] ?? 0);
          }
          count += length;
        }
        if (changed < count) {
          compact.clearUpdateRanges();
          compact.addUpdateRange(changed, count - changed);
          compact.needsUpdate = true;
        }
        return target.setDrawRange(0, count);
      }
    }
    let first = 0,
      end = blocks.length;
    while (first < end && !visible(blocks[first])) first++;
    if (first === end) return target.setDrawRange(0, 0);
    while (end > first + 1 && !visible(blocks[end - 1])) end--;
    const start = offsets?.[first] ?? first * stride;
    const stop = offsets?.[end] ?? Math.min(end * stride, vertices.count);
    target.setDrawRange(start, stop - start);
  };
  // Each camera has its own projection. Restore the whole buffer between
  // passes for picking, including terrain outside the main camera.
  mesh.onBeforeRender = (_renderer, _scene, camera) => trim(camera);
  mesh.onAfterRender = () => {
    geometry.setIndex(compact);
    geometry.setDrawRange(0, Infinity);
  };
  if (!mesh.castShadow) return;

  // The sun and moon stay above the ground. PCF renders back faces, so
  // horizontal upward caps never write depth. Keep every bank and cliff
  // in source order and map the same visible blocks to their depth spans.
  const normals = geometry.getAttribute("normal");
  const indices: number[] = [],
    offsets: number[] = [];
  for (let i = 0; i < vertices.count; i += 3) {
    if (i % stride === 0) offsets.push(indices.length);
    if (normals.getX(i) || normals.getZ(i) || normals.getY(i) <= 0)
      indices.push(i, i + 1, i + 2);
  }
  offsets.push(indices.length);
  mesh.castShadow = false;
  if (!indices.length) return;
  const depth = new BufferGeometry();
  depth.setAttribute("position", vertices);
  depth.setIndex(indices);
  const caster = new Mesh(depth, mesh.material);
  caster.name = "world-terrain-shadow";
  caster.layers.set(WORLD_MODEL_SHADOW_LAYER);
  caster.castShadow = true;
  caster.raycast = () => {};
  caster.onBeforeShadow = (_renderer, _scene, _camera, light) =>
    trim(light, depth, offsets);
  caster.onAfterShadow = () => depth.setDrawRange(0, Infinity);
  mesh.add(caster);
  geometry.addEventListener("dispose", () => depth.dispose());
};

// Only the ground of a travel sector can contain reflective hexes. Other scenes
// may nest their terrain anywhere and use the ordinary visible traversal.
const sectorSurfaces = new WeakMap<Object3D, Group>();
export const attachSectorSurface = (sector: Group, surface: Group) => {
  sectorSurfaces.set(sector, surface);
  sector.add(surface);
};

const iceByMesh = new WeakMap<Object3D, WorldTerrainData["ice"]>();

// A tile-local XZ pair plus a shore bit mask keeps the centre of even a
// single, completely enclosed frozen hex clear without subdividing it.
const attachIce = (
  mesh: Mesh,
  data: WorldTerrainData["water" | "solid"],
  cells: WorldTerrainData["ice"],
) => {
  if (!cells.length) return false;
  iceByMesh.set(mesh, cells);
  const cellByTile = new Map(cells.map((cell) => [cell.tile, cell]));
  const coordinates = new Int8Array(data.positions.length);
  const halfHeight = (WORLD_HEX_RADIUS * Math.sqrt(3)) / 2;
  for (const [triangle, owner] of data.tileIndices.entries()) {
    const cell = cellByTile.get(owner);
    if (!cell) continue;
    for (let i = triangle * 9; i < triangle * 9 + 9; i += 3) {
      const x = data.positions[i],
        z = data.positions[i + 2];
      if (x === undefined || z === undefined) continue;
      coordinates[i] = Math.round(((x - cell.x) * 126) / WORLD_HEX_RADIUS);
      coordinates[i + 1] = Math.round(((z - cell.z) * 126) / halfHeight);
      coordinates[i + 2] = 1 + cell.banks;
    }
  }
  mesh.geometry.setAttribute("iceCell", new BufferAttribute(coordinates, 3));
  return true;
};

const frustum = new Frustum(),
  projection = new Matrix4(),
  centre = new Vector3(),
  eye = new Vector3();
const coverage = new Map<number, number>();

/** Estimate each ice sheet's screen coverage from hex area, viewing angle
 * and distance. Blend through the viewport boundary so that a grazing
 * sheet can never switch the whole mirror pass on at full intensity. */
export const visibleWorldIce = (scene: Scene, camera: Camera) => {
  camera.updateWorldMatrix(true, false);
  frustum.setFromProjectionMatrix(
    projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
  );
  eye.setFromMatrixPosition(camera.matrixWorld);
  const lens = camera.projectionMatrix.elements;
  const perspective = lens[15] === 0;
  // Convert projected area to a fraction of the NDC square. Radial distance
  // conservatively downweights the edges of a perspective view.
  const scale = (1.5 * Math.sqrt(3) * Math.abs(lens[0] * lens[5])) / 4;
  coverage.clear();
  const visit = (object: Object3D) => {
    const cells = iceByMesh.get(object);
    if (!cells || !camera.layers.test(object.layers)) return;
    const radius = WORLD_HEX_RADIUS * object.matrixWorld.getMaxScaleOnAxis();
    if (radius <= 0) return;
    const area = scale * radius * radius;
    for (const cell of cells) {
      centre.set(cell.x, cell.y, cell.z).applyMatrix4(object.matrixWorld);
      const elevation = eye.y - centre.y;
      if (elevation <= 0) continue;
      let edge = radius;
      for (const plane of frustum.planes) {
        edge = Math.min(edge, plane.distanceToPoint(centre));
        if (edge <= -radius) break;
      }
      if (edge <= -radius) continue;
      const fraction = 0.5 + (0.5 * edge) / radius;
      const projection = perspective
        ? elevation / Math.max(radius, eye.distanceTo(centre)) ** 3
        : Math.abs(camera.matrixWorld.elements[9]);
      coverage.set(
        centre.y,
        (coverage.get(centre.y) ?? 0) + area * fraction * projection,
      );
    }
  };
  if (scene.visible)
    for (const root of scene.children) {
      if (root.visible) (sectorSurfaces.get(root) ?? root).traverseVisible(visit);
    }
  let height = 0,
    best = 0;
  for (const [y, weight] of coverage)
    if (weight > best) {
      height = y;
      best = weight;
    }
  // Tiny slivers retain the sky reflection without drawing the district twice.
  const opacity = MathUtils.smoothstep(best, 0.025, 0.07);
  return opacity > 0 ? { height, opacity } : undefined;
};
