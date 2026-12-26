import {
  BatchedMesh,
  BufferAttribute,
  BufferGeometry,
  type Group,
  InterleavedBufferAttribute,
  Mesh,
  MeshStandardMaterial,
  type TypedArrayConstructor,
  Vector4,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import type { FoundationShade } from "@/libs/rendering/world3d/foundationShade";
import { WORLD_MODEL_SHADOW_LAYER } from "@/libs/rendering/world3d/modelInstances";
import {
  configureStructureSurface,
  type StructurePigments,
} from "@/libs/rendering/world3d/structureSurface";
import {
  configureWindowGrid,
  windowMaterial,
} from "@/libs/rendering/world3d/structureWindows";

export const snowMaterial = "settled-snow";

type Surface = {
  shell?: BufferGeometry;
  height: number;
  mesh: Mesh;
  site: {
    view: {
      offscreen: boolean;
      pixels: number;
      batchedPanes: boolean;
    };
  };
  paint: number;
  ground: number;
};

/** Draw distant surfaces together by palette. Site meshes still handle
 * picking and close views. */
export const createStructureBatches = (
  container: Group,
  light: { value: number },
  district: { winter: boolean; pigments?: StructurePigments; shade?: FoundationShade },
) => {
  const groups = new Map<
    string,
    { material: MeshStandardMaterial; sites: Surface[] }
  >();
  const casters: { surface: Mesh; caster: Mesh }[] = [];
  const draws: {
    mesh: BatchedMesh;
    sites: Surface[];
    snow: boolean;
    release: () => void;
  }[] = [];
  return {
    add: (surface: Surface) => {
      const { mesh, shell } = surface;
      const m = mesh.material;
      if (
        !(m instanceof MeshStandardMaterial) ||
        (!shell &&
          m.name !== snowMaterial &&
          (m.name !== windowMaterial || !mesh.geometry.hasAttribute("windowGrid"))) ||
        m.transparent ||
        !mesh.geometry.index ||
        !mesh.geometry.hasAttribute("normal")
      )
        return;
      const key = [
        m.name,
        m.map?.source.uuid,
        m.vertexColors,
        m.color.getHex(),
        m.emissive.getHex(),
        m.emissiveIntensity,
        m.side,
        m.metalness,
        m.roughness,
      ].join("/");
      const group = groups.get(key);
      if (group) group.sites.push(surface);
      else groups.set(key, { material: m, sites: [surface] });
    },
    prepare: async (signal: AbortSignal, yieldToFrame?: () => Promise<void>) => {
      for (const { material, sites } of groups.values()) {
        // The shell retains exposed eaves and walls. A shadow map cannot
        // resolve the interior tile seams or the paint on the near model.
        for (const { mesh, shell } of sites) {
          if (!shell || !mesh.castShadow) continue;
          const caster = new Mesh(shell, mesh.material);
          caster.name = "building-shadow";
          caster.castShadow = true;
          caster.layers.set(WORLD_MODEL_SHADOW_LAYER);
          caster.matrixAutoUpdate = false;
          caster.matrix.copy(mesh.matrixWorld);
          caster.raycast = () => {};
          mesh.castShadow = false;
          container.add(caster);
          casters.push({ surface: mesh, caster });
        }
        if (sites.length < 2) continue;
        const glass = material.name === windowMaterial,
          snow = material.name === snowMaterial;
        const geometries = new Map<BufferGeometry, BufferGeometry>();
        let vertices = 0,
          indices = 0;
        for (const { mesh, shell } of sites) {
          const source = shell ?? mesh.geometry;
          if (geometries.has(source)) continue;
          // A dense village can finish all its model leases together. Split
          // packing at geometry boundaries, before allocating the GPU batch.
          if (yieldToFrame) {
            await yieldToFrame();
            signal.throwIfAborted();
          }
          const compact = snow ? source : packSurface(source, glass);
          vertices += compact.getAttribute("position").count;
          indices += compact.index?.count ?? 0;
          geometries.set(source, compact);
        }
        if (yieldToFrame) {
          await yieldToFrame();
          signal.throwIfAborted();
        }
        const mesh = new BatchedMesh(sites.length, vertices, indices, material);
        mesh.name = snow ? "roof-snow" : glass ? "distant-panes" : "distant-buildings";
        mesh.sortObjects = false;
        mesh.raycast = () => {};
        mesh.castShadow = mesh.receiveShadow = true;
        // The shadow pass needs every distant caster. Narrow the colour
        // list only after shadows, preserving the shared geometry and indices.
        const render = mesh.onBeforeRender;
        mesh.onBeforeRender = function (...args) {
          for (const [i, surface] of sites.entries())
            if (surface.site.view.offscreen) mesh.setVisibleAt(i, false);
          render.call(this, ...args);
        };
        const parts = new Map<BufferGeometry, number>();
        for (const [source, geometry] of geometries)
          parts.set(source, mesh.addGeometry(geometry));
        const values = new Vector4();
        for (const site of sites) {
          const part = parts.get(site.shell ?? site.mesh.geometry);
          if (part === undefined) throw new Error("Missing batched structure geometry");
          const id = mesh.addInstance(part);
          mesh.setMatrixAt(id, site.mesh.matrixWorld);
          // The per-instance colour texture carries site values without
          // duplicating them at every vertex of a roof.
          mesh.setColorAt(
            id,
            values.set(site.ground, district.winter ? 1 : 0, site.height, site.paint),
          );
        }
        mesh.computeBoundingBox();
        mesh.computeBoundingSphere();
        // Shadow fitting also reads the batch in district coordinates.
        mesh.geometry.boundingBox = mesh.boundingBox;
        mesh.geometry.boundingSphere = mesh.boundingSphere;
        const release = configureWorldCloudMaterials(mesh, (material) => {
          material.defines = { ...material.defines, VILLAGE_BATCH: 1 };
          configureStructureSurface(material, 0, light, {
            ...district,
            pigments: snow ? undefined : district.pigments,
            height: 1,
            paint: 0.5,
          });
          if (glass)
            configureWindowGrid(material, { value: true }, district.pigments?.lattice);
        });
        mesh.visible = false;
        draws.push({ mesh, sites, snow, release });
        container.add(mesh);
      }
      groups.clear();
    },
    update: () => {
      for (const { mesh, sites, snow } of draws) {
        let visible = false,
          inView = false;
        for (const [i, surface] of sites.entries()) {
          const { view } = surface.site;
          const batched =
            snow ||
            (surface.shell
              ? surface.mesh.geometry === surface.shell
              : view.pixels < (view.batchedPanes ? 180 : 154));
          if (!snow && !surface.shell) view.batchedPanes = batched;
          surface.mesh.visible = !batched;
          // Restore all casters before the next view's shadow pass.
          mesh.setVisibleAt(i, batched);
          visible ||= batched;
          inView ||= batched && !view.offscreen;
        }
        mesh.visible = visible;
        // A whole district can be offscreen but still cast into the street.
        // Keep its depth draw without submitting an empty colour batch.
        mesh.layers.set(inView ? 0 : WORLD_MODEL_SHADOW_LAYER);
      }
      // Distant sites already cast from the packed batch.
      for (const { surface, caster } of casters) caster.visible = surface.visible;
    },
    dispose: () => {
      for (const { surface, caster } of casters) {
        caster.removeFromParent();
        surface.castShadow = true;
      }
      casters.length = 0;
      for (const { mesh, release } of draws) {
        mesh.removeFromParent();
        mesh.dispose();
        release();
      }
      draws.length = 0;
      groups.clear();
    },
  };
};

// The source kit shares its full vertex buffer between all index levels.
// Copy only the referenced vertices, retaining quantised values exactly.
const packSurface = (source: BufferGeometry, glass: boolean) => {
  const index = source.index;
  if (!index) return source;
  const ids = glass ? paneFaces(source) : index.array;
  const count = source.getAttribute("position").count;
  const lookup = new Uint32Array(count);
  const vertices = new Uint32Array(count);
  const indices = new Uint32Array(ids.length);
  let size = 0;
  for (let i = 0; i < ids.length; i++) {
    const k = ids[i] ?? 0;
    let id = lookup[k];
    if (!id) {
      vertices[size] = k;
      id = ++size;
      lookup[k] = id;
    }
    indices[i] = id - 1;
  }
  const result = new BufferGeometry();
  result.setIndex(new BufferAttribute(indices, 1));
  for (const [name, attribute] of Object.entries(source.attributes)) {
    const { itemSize, array, normalized } = attribute;
    const stride =
      attribute instanceof InterleavedBufferAttribute
        ? attribute.data.stride
        : itemSize;
    const offset =
      attribute instanceof InterleavedBufferAttribute ? attribute.offset : 0;
    const packed = new (array.constructor as TypedArrayConstructor)(size * itemSize);
    for (let i = 0; i < size; i++) {
      const from = (vertices[i] ?? 0) * stride + offset;
      for (let k = 0; k < itemSize; k++)
        packed[i * itemSize + k] = array[from + k] ?? 0;
    }
    result.setAttribute(name, new BufferAttribute(packed, itemSize, normalized));
  }
  // Every packed vertex is referenced. Bound those vertices directly so
  // BatchedMesh need not scan both index streams to recover the same bounds.
  result.computeBoundingBox();
  result.computeBoundingSphere();
  return result;
};

// A pane's narrow returns are below a pixel by the time its timber grid
// is shaded on the glass. Keep both broad faces and all independent lanterns.
const paneFaces = (geometry: BufferGeometry) => {
  const index = geometry.index;
  const pos = geometry.getAttribute("position");
  if (!index) return [];
  if (!pos.normalized || !(pos.array instanceof Int16Array) || pos.itemSize !== 3)
    return index.array;
  const grid = geometry.getAttribute("windowGrid");
  const key = (i: number) =>
    (Math.round(pos.getX(i) * 32767) * 65536 + Math.round(pos.getY(i) * 32767)) *
      65536 +
    Math.round(pos.getZ(i) * 32767);
  const glass = new Set<number>();
  for (let i = 0; i < pos.count; i++) if (grid.getZ(i) > 0) glass.add(key(i));
  const faces: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    if (
      grid.getZ(a) > 0 ||
      !glass.has(key(a)) ||
      !glass.has(key(b)) ||
      !glass.has(key(c))
    )
      faces.push(a, b, c);
  }
  return faces;
};
