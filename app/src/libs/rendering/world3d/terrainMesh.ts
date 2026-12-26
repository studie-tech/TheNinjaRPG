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
  Sphere,
  Vector3,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import { affineBounds } from "@/libs/rendering/world3d/shadowBounds";
import type { StructureSite } from "@/libs/rendering/world3d/structureLayout";
import {
  WORLD_HEX_RADIUS,
  type WorldTerrainData,
} from "@/libs/rendering/world3d/terrain";
import { terrainBlockSize } from "@/libs/rendering/world3d/terrainBuffers";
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
  const { live } = data.water;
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
  trimTerrainDraws(solid, data.solid);
  trimTerrainDraws(water, data.water);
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
  geometry.setAttribute("normal", new BufferAttribute(data.normals, 3));
  geometry.boundingSphere = new Sphere(
    new Vector3().fromArray(data.sphere),
    data.sphere[3],
  );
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

// Ordered blocks share a single draw. Keep the compact index exclusive
// to the solid colour pass so picks retain the full terrain's face IDs.
const trimTerrainDraws = (mesh: Mesh, data: WorldTerrainData["solid" | "water"]) => {
  const { geometry } = mesh;
  const vertices = geometry.getAttribute("position");
  if (!data.blocks.length) return;
  const back = "back" in data ? data.back : undefined;
  const compact = back?.length
    ? new BufferAttribute(new Uint16Array(vertices.count), 1).setUsage(DynamicDrawUsage)
    : null;
  const stride = terrainBlockSize(vertices.count, mesh.castShadow);
  // A close camera sees only a slice of a sector. Reject runs of adjacent
  // blocks with one conservative test, retaining the exact per-block cuts.
  const blocks: Box3[] = [],
    runs: Box3[] = [];
  const run = 16;
  const surface = new Box3(),
    world = new Box3();
  let bounds = new Box3();
  for (let i = 0; i < data.blocks.length; i += 6) {
    const box = new Box3();
    box.min.fromArray(data.blocks, i);
    box.max.fromArray(data.blocks, i + 3);
    if (blocks.length % run === 0) {
      bounds = new Box3();
      runs.push(bounds);
    }
    surface.union(box);
    blocks.push(box.expandByScalar(0.0001));
    bounds.union(box);
  }
  // A sector-wide sphere straddles the mirror clip plane even for a flat
  // sheet entirely below it. Reject that sheet before material submission.
  geometry.boundingBox = surface;
  const padded = surface.clone().expandByScalar(0.0001);
  mesh.intersectsFrustum = (frustum) =>
    frustum.intersectsBox(affineBounds(padded, mesh.matrixWorld, world));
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
  const trim = (camera: Camera, target = geometry, offsets?: Uint32Array) => {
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
    while (first < end && !visible(runs[first / run])) first += run;
    while (first < end && !visible(blocks[first])) first++;
    if (first >= end) return target.setDrawRange(0, 0);
    while (end > first + 1 && !visible(runs[Math.floor((end - 1) / run)]))
      end = Math.floor((end - 1) / run) * run;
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
  if (!("depth" in data)) return;
  mesh.castShadow = false;
  if (!data.depth.length) return;
  const depth = new BufferGeometry();
  depth.setAttribute("position", vertices);
  depth.boundingBox = surface;
  depth.boundingSphere = geometry.boundingSphere;
  depth.setIndex(new BufferAttribute(data.depth, 1));
  const caster = new Mesh(depth, mesh.material);
  caster.intersectsFrustum = mesh.intersectsFrustum;
  caster.name = "world-terrain-shadow";
  caster.layers.set(WORLD_MODEL_SHADOW_LAYER);
  caster.castShadow = true;
  caster.raycast = () => {};
  caster.onBeforeShadow = (_renderer, _scene, _camera, light) =>
    trim(light, depth, data.offsets);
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

const iceByMesh = new WeakMap<
  Object3D,
  { bounds: Box3; cells: WorldTerrainData["ice"] }[]
>();

// A tile-local XZ pair plus a shore bit mask keeps the centre of even a
// single, completely enclosed frozen hex clear without subdividing it.
const attachIce = (
  mesh: Mesh,
  data: WorldTerrainData["water" | "solid"],
  cells: WorldTerrainData["ice"],
) => {
  if (!cells.length) return false;
  // Keep the original accumulation order. Adjacent runs let a low chase
  // camera reject entire strips of a frozen sector with one plane test.
  const strips = [];
  for (let i = 0; i < cells.length; i += 32) {
    const strip = cells.slice(i, i + 32);
    const bounds = new Box3();
    for (const cell of strip) bounds.expandByPoint(centre.set(cell.x, cell.y, cell.z));
    strips.push({ bounds, cells: strip });
  }
  iceByMesh.set(mesh, strips);
  mesh.geometry.setAttribute("iceCell", new BufferAttribute(data.coordinates, 3));
  return true;
};

const frustum = new Frustum(),
  projection = new Matrix4(),
  stripBounds = new Box3(),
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
    const strips = iceByMesh.get(object);
    if (!strips || !camera.layers.test(object.layers)) return;
    const radius = WORLD_HEX_RADIUS * object.matrixWorld.getMaxScaleOnAxis();
    if (radius <= 0) return;
    const area = scale * radius * radius;
    for (const strip of strips) {
      // Expand after transforming so nonuniformly scaled hexes retain the same radius.
      affineBounds(strip.bounds, object.matrixWorld, stripBounds).expandByScalar(
        radius,
      );
      if (!frustum.intersectsBox(stripBounds)) continue;
      for (const cell of strip.cells) {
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
