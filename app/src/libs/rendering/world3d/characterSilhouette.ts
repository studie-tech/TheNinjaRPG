import type {
  MeshoptSimplifier,
  Flags as SimplifyFlag,
} from "meshoptimizer/simplifier";
import {
  BufferAttribute,
  BufferGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  type InterleavedBufferAttribute,
  Mesh,
  type Object3D,
} from "three";

import {
  equalStream,
  loadCharacterSimplifier,
  prepareCharacterIndices,
  reduceCharacterIndices,
  type SilhouetteInput,
} from "@/libs/rendering/world3d/characterIndices";
import { packedFloats } from "@/libs/rendering/world3d/modelGeometry";
import type { CharacterModelDetail } from "@/validators/characterModel";

type Level = 0 | 1 | 2 | 3;
const bandMargin = 3;
const bands = [
  { height: 19, max: 164, fraction: 0.12, error: 0.11 },
  { height: 34, max: 310, fraction: 0.215, error: 0.065 },
  { height: 54, max: 620, fraction: 0.42, error: 0.04 },
  { height: 136, max: Infinity, fraction: 0.415, error: 0.0075 },
] as const;

/** Only the distant vertex layout supports the smallest bands. Keep medium
 * trim intact until a pending swap has installed that layout. */
export const fittedSilhouetteHeight = (
  detail: CharacterModelDetail,
  height: number,
) => {
  if (detail === "full") return Infinity;
  return detail === "medium" && height > 0
    ? Math.max(bands[2].height + 4, height)
    : height;
};

/** Reduce only the submitted triangles, keeping the loaded vertices and skin weights. */
export const silhouetteLevel = (
  pixels: number,
  previous?: Level,
  fitted = false,
): Level | undefined => {
  if (!Number.isFinite(pixels) || pixels <= 0) return;
  if (
    previous !== undefined &&
    (previous !== 3 || fitted) &&
    pixels <= bands[previous].height + bandMargin &&
    (!previous || pixels > (bands[previous - 1]?.height ?? 0) - bandMargin)
  )
    return previous;
  if (pixels <= bands[0].height) return 0;
  if (pixels <= bands[1].height) return 1;
  if (pixels <= bands[2].height) return 2;
  if (fitted && pixels <= bands[3].height) return 3;
  return;
};

const garmentStarts = new WeakMap<BufferGeometry, number>();

/**
 * A fitted skin comes first in its merged geometry. Raised trim, collars and straps
 * follow it and must keep their seams at intermediate distances.
 */
export const registerSilhouetteGarments = (geometry: BufferGeometry, first: number) => {
  garmentStarts.set(geometry, first);
};

const layeredPieces = new WeakSet<BufferGeometry>();
// These merged outfits lose a whole boot or a sleeve below the second
// band. Reuse its cut while the face and accessories continue to simplify.
const garmentLevel = (geometry: BufferGeometry, level: Level): Level =>
  level === 0 && layeredPieces.has(geometry) ? 1 : level;

const garmentSeams = new WeakMap<BufferGeometry, number[]>();

/**
 * Capture the fitted seam after skinning and batching. Preserve its curve where the
 * jacket covers the waistband or the cuff enters the boot.
 */
export const registerGarmentSeam = (
  root: Object3D,
  seam: { jacket: number } | "boot" | "shin",
) => {
  root.traverse((part) => {
    if (!(part instanceof Mesh)) return;
    const source: BufferGeometry = part.geometry;
    if (!source.hasAttribute("skinIndex") || source.hasAttribute("uv")) return;
    const surface = source.getAttribute("_surface");
    if (!surface) return;
    layeredPieces.add(source);
    if (seam === "shin" || (seam !== "boot" && !source.hasAttribute("_cloth_floor")))
      return;
    const position = source.getAttribute("position");
    if (!position) return;
    const pins: number[] = [];
    for (let i = 0; i < position.count; i++) {
      if (surface.getX(i) !== 4) continue;
      const y = position.getY(i);
      // The lower calf needs a ring above the boot. Otherwise a single
      // triangle can bridge the knee and flatten the tucked cuff.
      if (
        seam === "boot"
          ? y > 0.37 && y < 0.45
          : (Math.abs(y - seam.jacket) < 0.001 && Math.abs(position.getX(i)) < 0.19) ||
            // Sandals share this draw with the jacket. Keep the lower edge
            // and ankle so the foot cannot collapse to a point below the cuff.
            y < 0.045 ||
            (y > 0.09 && y < 0.125)
      )
        pins.push(i);
    }
    if (pins.length) garmentSeams.set(source, pins);
  });
};

/** A moving hem needs private positions but has the neutral outfit’s vertex order. */
export const cloneSilhouetteGarments = (
  source: BufferGeometry,
  first: number,
  cloak?: { start: number; count: number },
) => {
  const copy = source.clone();
  if (cloak)
    collectCloakPanels(copy, (i) => i >= cloak.start && i < cloak.start + cloak.count);
  registerSilhouetteGarments(copy, first);
  registerSilhouetteCopy(copy, source);
  const prepared = variants.get(source);
  if (prepared)
    for (const [level, view] of prepared) {
      const indices = colourIndices(view);
      if (indices instanceof Uint16Array || indices instanceof Uint32Array)
        storeView(copy, level, variants, indices);
    }
  return copy;
};

const permanentIndices = new WeakMap<BufferGeometry, number>();

/**
 * Only permanent faces belong in a cached silhouette. A sheath loses its mounting tabs
 * during a fall, after the simplifier has reordered triangles.
 */
export const setSilhouetteIndexCount = (
  geometry: BufferGeometry,
  count: number,
  silhouette?: readonly number[],
) => {
  permanentIndices.set(geometry, count);
  if (!silhouette) return;
  // A thin folded surface can lose its dyed face when the rim collapses.
  const cut = Uint16Array.from(silhouette);
  storeView(geometry, 0, variants, cut);
  storeView(geometry, 1, variants, cut);
};

// Full outfits keep one vertex layout. Each gear primitive can supply
// index cuts baked against its own extent and a subpixel projection error.
// The band names include the hysteresis margin, in projected actor pixels.
/** Projected body height where the full outfit can first reveal finer geometry. */
export const CLOSE_UP_PIXELS = 504;
type GearBand = 2 | 3 | 4;
const gearViews: ViewCache = new WeakMap();
const hasGearCuts = ({ userData }: BufferGeometry) =>
  userData.gear280 || userData.gear520 || userData.gear1000;
const garmentParts = new WeakMap<BufferGeometry, readonly BufferGeometry[]>();

/** Preserve the offsets of intact garment primitives in the shared body draw. */
export const registerGearParts = (
  body: BufferGeometry,
  parts: readonly BufferGeometry[],
) => {
  if (parts.some(hasGearCuts)) garmentParts.set(body, parts);
};

// Each packed triangle occupies six bytes, or eight unpadded base64 characters.
// Check local vertex bounds before applying offsets into a merged body.
const gearIndices = (part: BufferGeometry, key: string) => {
  const packed: unknown =
    part.userData[key] ?? (key === "gear280" ? part.userData.gear520 : undefined);
  if (
    !part.index ||
    typeof packed !== "string" ||
    !packed.length ||
    packed.length % 8 ||
    packed.length >= (part.index.count * 8) / 3
  )
    return;
  const vertices = part.getAttribute("position").count;
  try {
    const bytes = atob(packed);
    if (!bytes.length || bytes.length % 6) return;
    const cut = new Uint16Array(bytes.length / 2);
    for (let i = 0; i < cut.length; i++) {
      const index = bytes.charCodeAt(2 * i) | (bytes.charCodeAt(2 * i + 1) << 8);
      if (index >= vertices) return;
      cut[i] = index;
    }
    return cut;
  } catch {
    // Invalid optional metadata leaves the full surface intact.
    return;
  }
};

const gearView = (source: BufferGeometry, level: GearBand) => {
  const cached = gearViews.get(source)?.get(level);
  if (cached) return cached;
  const key = level === 2 ? "gear280" : level === 3 ? "gear520" : "gear1000";
  const parts = garmentParts.get(source);
  if (
    level === 4 &&
    !(parts ? parts.some((part) => part.userData.gear1000) : source.userData.gear1000)
  )
    return source;
  if (!parts)
    return storeView(
      source,
      level,
      gearViews,
      gearIndices(source, key) ?? new Uint16Array(),
    );
  if (!source.index) return source;
  const cut =
    source.index.array instanceof Uint32Array
      ? new Uint32Array(source.index.count)
      : new Uint16Array(source.index.count);
  let length = 0;
  let offset = 0;
  for (const part of parts) {
    if (!part.index) return source;
    const indices = gearIndices(part, key) ?? part.index.array;
    if (offset === 0) {
      cut.set(indices);
      length = indices.length;
    } else {
      for (const i of indices) cut[length++] = offset + i;
    }
    offset += part.getAttribute("position").count;
  }
  return storeView(source, level, gearViews, cut.subarray(0, length));
};

/** Swap only indices at projected-size crossings. No new leases, skinning or paint jobs. */
export const bindGearDetail = (meshes: readonly Mesh[]) => {
  const parts = meshes.flatMap((mesh) => {
    const source: BufferGeometry = mesh.geometry;
    return garmentParts.has(source) || hasGearCuts(source) ? [{ mesh, source }] : [];
  });
  if (!parts.length) return;
  let level: GearBand | undefined;
  return (pixels: number) => {
    const next = !(pixels > 0)
      ? undefined
      : pixels <= (level === 2 ? 280 : 264)
        ? 2
        : pixels <= (level === 2 || level === 3 ? 520 : CLOSE_UP_PIXELS)
          ? 3
          : pixels <= (level === undefined ? 960 : 1000)
            ? 4
            : undefined;
    if (next === level) return;
    level = next;
    for (const { mesh, source } of parts)
      mesh.geometry = next === undefined ? source : gearView(source, next);
  };
};

const templates = new WeakSet<Mesh>();

/**
 * Keep the template hierarchy for transforms and bounds. Only these meshes stay hidden
 * permanently, and a visible attachment can share their geometry.
 */
export const hideTemplateMesh = (mesh: Mesh) => {
  mesh.visible = false;
  templates.add(mesh);
};

const sources = new WeakMap<BufferGeometry, BufferGeometry>();

/**
 * Separate actors own their vertex streams, skeletons and GPU buffers. A repeated skin
 * can reuse the index order only if every simplifier input still matches after fitting,
 * masking and batching.
 */
export const registerSilhouetteCopy = (
  geometry: BufferGeometry,
  source: BufferGeometry,
) => {
  sources.set(geometry, source);
};

type Cut = Uint16Array | Uint32Array;
type CutInputs = {
  points: Float32Array;
  coords?: Float32Array;
  indices: ArrayLike<number>;
  levels: Map<Level, Cut>;
};
const reductions = new WeakMap<BufferGeometry, CutInputs>();
const sharedCuts = (
  geometry: BufferGeometry,
  points: Float32Array,
  coords: Float32Array | undefined,
  indices: ArrayLike<number>,
) => {
  const template = sources.get(geometry);
  if (!template) return;
  const saved = reductions.get(template);
  if (!saved) {
    const levels = new Map<Level, Cut>();
    reductions.set(template, { points, coords, indices, levels });
    return levels;
  }
  if (
    equalStream(indices, saved.indices) &&
    equalStream(points, saved.points) &&
    equalStream(coords, saved.coords)
  )
    return saved.levels;
};

// An optional index list in the distant primitive uses the assembled
// vertex order. Matching the input streams also excludes masked outfits.
const readSmallIndices = async (geometry: BufferGeometry, template: BufferGeometry) => {
  const packed: unknown = template.userData.small28;
  if (
    !packed ||
    typeof packed !== "object" ||
    !("v" in packed) ||
    packed.v !== 1 ||
    !("i" in packed) ||
    typeof packed.i !== "string" ||
    !("h" in packed) ||
    typeof packed.h !== "string" ||
    !packed.i.length ||
    packed.i.length > 314 * 8 ||
    packed.i.length % 8 ||
    !geometry.index ||
    geometry.index.count <= 96 ||
    permanentIndices.has(geometry) ||
    geometry.hasAttribute("crowdPose") ||
    reductions.get(template)?.levels.has(1)
  )
    return;
  const position = geometry.getAttribute("position");
  const uv = geometry.getAttribute("uv");
  if (position.count > 65535) return;
  try {
    const bytes = Uint8Array.from(atob(packed.i), (c) => c.charCodeAt(0));
    if (!bytes.length || bytes.length % 6 || bytes.length >= 2 * geometry.index.count)
      return;
    const cut = new Uint16Array(bytes.buffer);
    if (cut.some((i) => i >= position.count)) return;
    const points = packedFloats(position, 3);
    const coords = uv ? packedFloats(uv, 2) : undefined;
    const indices = Uint32Array.from(geometry.index.array);
    const header = new TextEncoder().encode(
      JSON.stringify([
        "mesh-28-v1",
        points.length,
        coords?.length ?? 0,
        indices.length,
        bytes.length,
      ]),
    );
    const input = new Uint8Array(
      header.length +
        points.byteLength +
        (coords?.byteLength ?? 0) +
        indices.byteLength +
        bytes.length,
    );
    let offset = 0;
    for (const stream of [header, points, coords, indices, bytes]) {
      if (!stream) continue;
      input.set(
        new Uint8Array(stream.buffer, stream.byteOffset, stream.byteLength),
        offset,
      );
      offset += stream.byteLength;
    }
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", input));
    const digest = Array.from(hash, (b) => b.toString(16).padStart(2, "0")).join("");
    if (digest === packed.h) sharedCuts(geometry, points, coords, indices)?.set(1, cut);
  } catch {
    // Invalid metadata or unavailable Web Crypto leaves normal idle reduction intact.
  }
};

/** Make the small silhouette available before the first distant draw. */
export const prepareCreatureSilhouette = (root: Object3D) => {
  const reads: Promise<void>[] = [];
  root.traverseVisible((mesh) => {
    if (!(mesh instanceof Mesh) || templates.has(mesh)) return;
    const geometry: BufferGeometry = mesh.geometry;
    let template = sources.get(geometry);
    // Rigid sockets can acquire private dye or flame buffers. Their primitive
    // metadata survives those copies, so validate against the final geometry.
    if (!template && geometry.userData.small28 && !geometry.hasAttribute("skinIndex")) {
      template = geometry;
      registerSilhouetteCopy(geometry, template);
    }
    if (template?.userData.small28) reads.push(readSmallIndices(geometry, template));
  });
  return Promise.all(reads);
};

const originals = new WeakMap<BufferGeometry, BufferGeometry>();
type ViewCache = WeakMap<BufferGeometry, Map<Level | GearBand, BufferGeometry>>;
const variants: ViewCache = new WeakMap();
const hairVariants: ViewCache = new WeakMap();
// A combat actor can share the fitted mesh and walking clip with a traveller.
// Only the two smallest map views have their own projected body budget.
const travelBodies: ViewCache = new WeakMap();
const bodyViews = (body: BufferGeometry, level: Level, travel = false) =>
  travel &&
  level < 2 &&
  !garmentStarts.has(body) &&
  body.hasAttribute("uv") &&
  body.hasAttribute("skinIndex") &&
  !body.hasAttribute("crowdPose")
    ? travelBodies
    : variants;
const viewKey = (geometry: BufferGeometry, level: Level, cache: ViewCache) =>
  `${geometry.id}:${level}:${cache === travelBodies ? "map" : cache === hairVariants ? "hair" : "default"}`;
const decoyPreviews: ViewCache = new WeakMap();
const decoySkins = new WeakMap<BufferGeometry, BufferGeometry>();

/** Register copies only when vertex numbering and winding are unchanged. */
export const registerDecoySkin = (
  geometry: BufferGeometry,
  original: BufferGeometry,
) => {
  decoySkins.set(geometry, original);
};

/** Use all original faces for contact probes regardless of camera zoom. */
export const characterContactGeometry = (geometry: BufferGeometry) =>
  originals.get(geometry) ?? geometry;

// UV seams split vertices in colour. Opaque depth needs only the same
// position and four joint weights. Pack both spans into one GPU buffer,
// so switching passes changes only the draw range and disposal stays local.
const shadowSpans = new WeakMap<BufferGeometry, number>();

// A crowd can borrow a traveller's cut after the first shadow draw.
const colourIndices = (view?: BufferGeometry) => {
  const indices = view?.index?.array;
  if (!view || !indices) return;
  const count = shadowSpans.get(view);
  return count ? indices.subarray(0, count) : indices;
};

const packShadow = (view: BufferGeometry) => {
  const cut = view.index?.array;
  if (
    !(cut instanceof Uint16Array) ||
    view.groups.length ||
    view.drawRange.start ||
    view.drawRange.count !== Infinity ||
    view.morphAttributes.position?.length ||
    view.hasAttribute("skinWeight1")
  )
    return 0;
  const position = view.getAttribute("position"),
    joints = view.getAttribute("skinIndex"),
    weights = view.getAttribute("skinWeight");
  if (
    !(position instanceof BufferAttribute) ||
    !(joints instanceof BufferAttribute) ||
    !(weights instanceof BufferAttribute) ||
    position.itemSize !== 3 ||
    joints.itemSize !== 4 ||
    weights.itemSize !== 4
  )
    return 0;
  const packed = new Uint16Array(2 * cut.length);
  packed.set(cut);
  const seen = new Map<number, number>();
  for (let i = 0; i < cut.length; i++) {
    const v = cut[i] ?? 0;
    const x = position.getX(v),
      y = position.getY(v),
      z = position.getZ(v);
    const key = x + 17 * y + 127 * z;
    const other = seen.get(key);
    let same =
      other !== undefined &&
      x === position.getX(other) &&
      y === position.getY(other) &&
      z === position.getZ(other);
    if (other === undefined) seen.set(key, v);
    else if (other !== v)
      for (let j = 0; j < 4 && same; j++)
        same =
          weights.getComponent(v, j) === weights.getComponent(other, j) &&
          joints.getComponent(v, j) === joints.getComponent(other, j);
    packed[i + cut.length] = same && other !== undefined ? other : v;
  }
  view.setIndex(new BufferAttribute(packed, 1));
  view.setDrawRange(0, cut.length);
  return cut.length;
};

/** Keep the traveller's colour pass and picking on their original seams. */
export const bindTravelShadow = (skin: Mesh) => {
  skin.onBeforeShadow = () => {
    if (
      Array.isArray(skin.material) ||
      skin.material.alphaTest ||
      skin.material.alphaHash ||
      ("displacementMap" in skin.material && skin.material.displacementMap)
    )
      return;
    const view = skin.geometry;
    let count = shadowSpans.get(view);
    if (count === 0) {
      count = packShadow(view);
      if (count) shadowSpans.set(view, count);
      else shadowSpans.delete(view);
    }
    if (count) view.setDrawRange(count, count);
  };
  skin.onAfterShadow = () => {
    const view = skin.geometry;
    if (shadowSpans.get(view)) view.drawRange.start = 0;
  };
};

const isBeltProjectile = (name: string) =>
  name === "Shuriken" ||
  name === "Kunai" ||
  name === "ThrownDagger" ||
  name === "ThrownDaggerStowed";

/** Coordinate detail changes and redraw the actor when a pending reduction becomes available. */
export const createCharacterSilhouette = (
  invalidate?: () => void,
  fitted = false,
  travel = false,
) => {
  let active: Object3D | undefined;
  let level: Level | undefined;
  const pending = new Set<Reduction>();
  // The crowd sets visibility from its live count every frame. Suppress the
  // camera layers instead, preserving each accessory's own visibility and pose.
  let hidden: Map<Mesh, number> | undefined;
  // A throw can begin or end without a zoom change. Restore all original
  // layers before the held item is sampled and cloned for the flight.
  const syncProjectile = ({ target }: { target: Mesh }) => {
    const mask = hidden?.get(target);
    if (mask !== undefined)
      target.layers.mask = target.parent?.name === "Hips" ? 0 : mask;
  };
  const restore = () => {
    if (hidden) {
      for (const [mesh, mask] of hidden) {
        mesh.removeEventListener("added", syncProjectile);
        mesh.layers.mask = mask;
      }
      hidden.clear();
    }
    for (const job of pending) dequeue(job);
    pending.clear();
    active?.traverse((mesh) => {
      if (mesh instanceof Mesh && !templates.has(mesh))
        mesh.geometry = characterContactGeometry(mesh.geometry);
    });
    active = undefined;
    level = undefined;
  };
  return {
    restore,
    update: (root: Object3D, height: number) => {
      const requested = silhouetteLevel(height, level, fitted);
      if (requested === level && (!active || active === root)) return;
      restore();
      if (requested === undefined) return;
      active = root;
      level = requested;
      root.traverse((mesh) => {
        if (!(mesh instanceof Mesh) || templates.has(mesh)) return;
        // At intermediate sizes the thin equipment is still distinct.
        if (requested === 3 && mesh.name !== "Body" && mesh.name !== "Hair") return;
        // Crowd poses share one height budget. Other instance batches can
        // span arbitrary sizes, independent of the character they belong to.
        if (mesh instanceof InstancedMesh && !mesh.geometry.hasAttribute("crowdPose"))
          return;
        if (
          fitted &&
          requested < 2 &&
          (mesh.name === "Glasses" ||
            mesh.name === "Piercing" ||
            crowdParts.get(mesh.geometry) === "spare")
        ) {
          hidden ??= new Map();
          hidden.set(mesh, mesh.layers.mask);
          mesh.layers.disableAll();
          return;
        }
        if (
          fitted &&
          requested < 2 &&
          !(mesh instanceof InstancedMesh) &&
          isBeltProjectile(mesh.name)
        ) {
          hidden ??= new Map();
          hidden.set(mesh, mesh.layers.mask);
          mesh.addEventListener("added", syncProjectile);
          syncProjectile({ target: mesh });
        }
        const source = mesh.geometry;
        const next = garmentLevel(source, requested);
        if (!canReduce(source)) return;
        // Shared geometry can also belong to a rigid accessory. Only hair
        // may merge disconnected strands when the head spans a few pixels.
        const cacheFor = (tier: Level) =>
          mesh.name === "Hair"
            ? hairVariants
            : mesh.name === "Body"
              ? bodyViews(source, tier, travel)
              : variants;
        const cache = cacheFor(next);
        // A later arrival can use the template's finished indices from
        // its first frame. Validate the fitted streams before taking them.
        const template = sources.get(source);
        const available = (tier: Level) => {
          const views = cacheFor(tier);
          const view = views.get(source)?.get(tier);
          if (
            view ||
            views !== variants ||
            !template ||
            !reductions.get(template)?.levels.has(tier)
          )
            return view;
          const existing = simplify(source, tier, views, true);
          return existing !== source ? existing : undefined;
        };
        const cached = available(next);
        if (cached) {
          mesh.geometry = cached;
          return;
        }
        // A crowd has its own bind space and pose rows. Borrow only prepared
        // indices while the crowd's own reduction is pending.
        const skin =
          next < 2 || (next === 2 && crowdParts.get(source) === "fighter")
            ? decoySkins.get(source)
            : undefined;
        const preview = (tier: Level) => {
          if (!skin || !source.index) return;
          // The coarsest unarmed preview can leave the dagger floating.
          if (tier === 0 && crowdParts.get(source) === "fighter") return;
          const cut = colourIndices(cache.get(skin)?.get(tier));
          if (
            (cut instanceof Uint16Array || cut instanceof Uint32Array) &&
            cut.length < source.index.count
          )
            return storeView(source, tier, decoyPreviews, cut);
        };
        // Keep the closest finer cut during idle work. Always reduce from source.
        const regular = cache === travelBodies ? variants.get(source) : undefined;
        const displayed =
          preview(next) ??
          regular?.get(next) ??
          (next === 0 ? (available(1) ?? regular?.get(1) ?? preview(1)) : undefined) ??
          (next < 2 ? available(2) : undefined) ??
          (fitted && next < 3 ? available(3) : undefined) ??
          source;
        mesh.geometry = displayed;
        const reduce = {
          key: viewKey(source, next, cache),
          cached: () => cache.get(source)?.has(next) ?? false,
          run: () => {
            pending.delete(reduce);
            if (mesh.geometry !== displayed) return;
            mesh.geometry = simplify(source, next, cache);
            invalidate?.();
          },
        };
        pending.add(reduce);
        queue(reduce);
      });
    },
  };
};

// Multiple travellers can enter a new size band at once. Let the existing
// geometry keep drawing and spread reductions over spare frame time.
type Reduction = { key: string; cached: () => boolean; run: () => void };
// Keep wearers of the same mesh together. A different style waiting for
// idle time must not delay handing a finished cut to the other wearers.
const jobs = new Map<string, Set<Reduction>>();
const dequeue = (job: Reduction) => {
  const group = jobs.get(job.key);
  if (group?.delete(job) && !group.size) jobs.delete(job.key);
};
let scheduled = false;
let simplifier: typeof MeshoptSimplifier | undefined;
const queue = (job: Reduction) => {
  const group = jobs.get(job.key);
  if (group) group.add(job);
  else jobs.set(job.key, new Set([job]));
  if (scheduled) return;
  scheduled = true;
  if (simplifier) schedule();
  else
    void loadCharacterSimplifier()
      .then((optimizer) => {
        if (!optimizer) {
          jobs.clear();
          scheduled = false;
          return;
        }
        simplifier = optimizer;
        schedule();
      })
      .catch(() => {
        // The next queued cut retries the chunk for all waiting wearers.
        // Changes of band and disposal remove stale requests through restore().
        scheduled = false;
      });
};
const schedule = () => {
  if (typeof requestIdleCallback === "function")
    requestIdleCallback(run, { timeout: 100 });
  else setTimeout(run, 0);
};
const run = (deadline?: IdleDeadline) => {
  const started = performance.now();
  let cuts = 0,
    processed = 0;
  try {
    for (const group of jobs.values()) {
      for (const job of group) {
        if (!job.cached()) {
          // A timeout still advances one cut. Reusing the result costs no new cut.
          if (processed && (cuts >= 6 || !deadline || deadline.timeRemaining() < 1))
            return;
          cuts++;
        }
        dequeue(job);
        job.run();
        if (++processed >= 32 || performance.now() - started >= 0.75) return;
      }
    }
  } finally {
    if (jobs.size) schedule();
    else scheduled = false;
  }
};

// A rigid socket and hair can share a material or a bone count, while
// needing different budgets. The crowd owns these geometry copies.
const crowdParts = new WeakMap<
  BufferGeometry,
  "figure" | "socket" | "spare" | "fighter" | "hair" | "gear"
>();

/** Identify equipment by mesh name when assigning detail budgets to raiders. */
export const isRaiderGear = (name: string) =>
  name === "Dagger" ||
  name === "FoldedKerchief" ||
  name === "Hood" ||
  name === "HornedHelmet" ||
  name === "BearHelm" ||
  name === "RashoumonGate";

// A cloak bends at each authored row on a rig or in the pose atlas. Retain the row ends
// and seams on both sides, joining at most four neighbouring quads across it.
type CloakPanels = { rows: number[]; belongs: (i: number) => boolean };
const cloakPanels = new WeakMap<BufferGeometry, CloakPanels>();
const collectCloakPanels = (
  geometry: BufferGeometry,
  belongs: (i: number) => boolean,
) => {
  const index = geometry.index;
  if (!index) return;
  const panel: number[] = [];
  for (let i = 0; i < index.count; i += 3) {
    const a = index.getX(i),
      b = index.getX(i + 1),
      c = index.getX(i + 2);
    const cloth = belongs(a);
    if (cloth !== belongs(b) || cloth !== belongs(c)) return;
    if (cloth) panel.push(a, b, c);
  }
  if (!panel.length || panel.length % 6) return;
  const rows: number[] = [];
  let right = -1,
    bottom = -1,
    run = 0,
    forward = false;
  for (let i = 0; i < panel.length; i += 6) {
    const a = panel[i],
      b = panel[i + 1],
      c = panel[i + 2],
      d = panel[i + 3],
      e = panel[i + 4],
      f = panel[i + 5];
    if (
      a === undefined ||
      b === undefined ||
      c === undefined ||
      d === undefined ||
      e === undefined ||
      f === undefined
    )
      return;
    const front = a === d && c === e,
      back = a === e && c === f;
    if (!front && !back) return;
    const left = front ? a : c,
      lower = front ? f : d,
      next = front ? c : a;
    if (b !== left + 1 || next !== lower + 1 || lower <= b) return;
    if (forward === front && left === right && lower === bottom && run < 4) {
      const offset = rows.length - 6;
      rows[offset + 1] = b;
      rows[offset + (front ? 2 : 0)] = next;
      rows[offset + 4] = next;
      run++;
    } else {
      rows.push(a, b, c, d, e, f);
      run = 1;
    }
    forward = front;
    right = b;
    bottom = next;
  }
  if (rows.length < panel.length) cloakPanels.set(geometry, { rows, belongs });
};
const withCloakPanels = (
  geometry: BufferGeometry,
  cut: Cut,
  { rows, belongs }: CloakPanels,
): Cut => {
  const kept: number[] = [];
  for (let i = 0; i < cut.length; i += 3) {
    const a = cut[i],
      b = cut[i + 1],
      c = cut[i + 2];
    if (a === undefined || b === undefined || c === undefined) return cut;
    const cloth = belongs(a);
    if (cloth !== belongs(b) || cloth !== belongs(c)) return cut;
    if (!cloth) kept.push(a, b, c);
  }
  if (!kept.length || kept.length + rows.length >= (geometry.index?.count ?? 0))
    return cut;
  const out =
    cut instanceof Uint16Array
      ? new Uint16Array(kept.length + rows.length)
      : new Uint32Array(kept.length + rows.length);
  out.set(kept);
  out.set(rows, kept.length);
  return out;
};

/** Classify an encounter mesh for reduction using its role in the assembled actor. */
export const registerRaiderSilhouette = (mesh: Mesh) => {
  if (Array.isArray(mesh.material)) return;
  if (mesh.name === "Body") {
    crowdParts.set(mesh.geometry, "fighter");
    const drape = mesh.geometry.getAttribute("crowdDrape");
    if (drape) collectCloakPanels(mesh.geometry, (i) => drape.getX(i) > 0);
  } else if (mesh.name === "Hair") crowdParts.set(mesh.geometry, "hair");
  else if (isRaiderGear(mesh.name)) crowdParts.set(mesh.geometry, "gear");
};

/** Classify instanced decoy parts without changing their shared materials. */
export const registerDecoySilhouette = (mesh: Mesh) => {
  if (!(mesh instanceof InstancedMesh) || Array.isArray(mesh.material)) return;
  const name = mesh.material.name;
  if (
    mesh.name === "Body" ||
    mesh.name === "Hair" ||
    name === "face" ||
    ((name === "cloth" || name === "sandals") &&
      mesh.geometry.getAttribute("skinIndex")?.itemSize > 1)
  )
    crowdParts.set(mesh.geometry, "figure");
  // A double carries only the spare on its belt. The released projectile
  // has its own mesh and stays visible throughout the flight.
  else if (isBeltProjectile(mesh.name)) crowdParts.set(mesh.geometry, "spare");
  else crowdParts.set(mesh.geometry, "socket");
};

// Strands in a merged mesh can consume the whole error budget before the
// wrists or hands have a triangle left. Give the surfaces independent cuts.
const simplifyDecoy = (
  optimizer: typeof MeshoptSimplifier,
  indices: Uint32Array,
  points: Float32Array,
  surface: BufferAttribute | InterleavedBufferAttribute,
  target: number,
) => {
  const hair: number[] = [],
    skin: number[] = [],
    outfit: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    const region = surface.getX(a);
    const group = region === 1 ? skin : region === 2 ? hair : outfit;
    group.push(a, indices[i + 1] ?? a, indices[i + 2] ?? a);
  }
  const compact = (part: number[], budget: number) => {
    if (part.length <= budget) return part;
    const [cut] = optimizer.simplify(Uint32Array.from(part), points, 3, budget, 0.065, [
      "Permissive",
      "Regularize",
    ]);
    return cut.length ? cut : part;
  };
  const exposed = compact(skin, 42 * 3);
  const [cap] =
    hair.length > 45 * 3
      ? optimizer.simplifySloppy(Uint32Array.from(hair), points, 3, null, 45 * 3, 0.07)
      : ([hair] as const);
  const fringe = compact(cap.length ? Array.from(cap) : hair, 45 * 3);
  const strands = fringe.every((i) => surface.getX(i) === 2)
    ? fringe
    : compact(hair, 45 * 3);
  const clothes = compact(
    outfit,
    Math.max(120 * 3, target - exposed.length - strands.length),
  );
  return Uint32Array.from([...clothes, ...exposed, ...strands]);
};

const canReduce = (source: BufferGeometry) => {
  const { index, groups, drawRange } = source;
  if (!index || index.count <= 96 || groups.length > 1 || drawRange.start) return false;
  // A single sampled pose cannot represent a changing, flexible surface.
  const position = source.getAttribute("position");
  if (position instanceof BufferAttribute && position.usage === DynamicDrawUsage)
    return false;
  const group = groups[0];
  if (group && (group.start !== 0 || group.count !== index.count)) return false;
  return drawRange.count >= (permanentIndices.get(source) ?? index.count);
};

// A merged hairstyle is a contiguous range in the skinned outfit. Long
// tails need the original strand topology as they swing below the head.
const shortHairSpan = (
  source: BufferGeometry,
  points: Float32Array,
): [number, number] | undefined => {
  const labels = source.getAttribute("_surface");
  if (!(labels instanceof BufferAttribute) || labels.itemSize !== 1) return;
  const start = labels.array.indexOf(2);
  if (start < 0) return;
  const end = labels.array.lastIndexOf(2) + 1;
  let min = Infinity,
    max = -Infinity;
  for (let i = start; i < end; i++) {
    if (labels.array[i] !== 2) return;
    const y = points[i * 3 + 1] ?? 0;
    min = Math.min(min, y);
    max = Math.max(max, y);
  }
  if (max - min <= 0.28) return [start, end];
};

// A short cloth panel can share a draw with the exposed shins. Keep the
// skin between boot and knee so a long edge cannot stretch from hip to boot.
const exposedCalves = (
  source: BufferGeometry,
  points: Float32Array,
  target: number,
) => {
  if (!source.hasAttribute("_cloth_floor")) return;
  const labels = source.getAttribute("_surface");
  if (!labels) return;
  const pins: number[] = [];
  for (let i = 0; i < labels.count; i++) {
    if (labels.getX(i) !== 1) continue;
    const height = points[i * 3 + 1] ?? 0;
    if (height < 0.2) return;
    if (height < 0.5) pins.push(i);
    if (pins.length * 6 > target) return;
  }
  return pins.length ? pins : undefined;
};

const inputFor = (
  source: BufferGeometry,
  level: Level,
  cache: ViewCache,
  streams?: SilhouetteInput,
): SilhouetteInput | undefined => {
  const index = source.index;
  if (!index) return;
  const position = source.getAttribute("position");
  const uv = source.getAttribute("uv");
  const points = streams?.points ?? packedFloats(position, 3);
  const coords = streams?.coords ?? (uv ? packedFloats(uv, 2) : undefined);
  const { max, fraction, error } = bands[level];
  // Crowd gear can be a single thin socket piece. Keep the bowstring,
  // grip and blade connected even when the entire actor is a few pixels.
  const crowd = source.hasAttribute("crowdPose");
  const rigid = crowd && source.getAttribute("skinIndex")?.itemSize === 1;
  const kind = crowdParts.get(source);
  const smallCrowd = crowd && level < 2;
  const hair = smallCrowd && kind === "hair";
  const decoy = smallCrowd && (kind === "figure" || hair);
  const grip = smallCrowd && kind === "fighter" && level === 0 && !!coords;
  const first = level === 3 ? garmentStarts.get(source) : undefined;
  const rigidError = coords && !kind && level < 2 ? 0.022 : 0.009;
  const relativeError =
    level === 3 || !crowd ? error : decoy ? 0.08 : rigid ? rigidError : error * 0.34;
  let tolerance = coords || level === 3 ? relativeError : relativeError * 1.8;
  // Hair is authored in body heights, but the simplifier measures relative
  // error against the hair alone. Dense strands can spend a third of a pixel
  // at the upper end of this band. Keep the sparse distant cuts intact.
  if (
    level === 3 &&
    !crowd &&
    !uv &&
    cache === hairVariants &&
    index.count >= 3 * 1024 &&
    source.boundingBox
  ) {
    const { min, max } = source.boundingBox;
    const span = Math.max(max.x - min.x, max.y - min.y, max.z - min.z);
    if (span > 0)
      tolerance = Math.max(
        tolerance,
        Math.min(0.022, 0.36 / ((bands[level].height + bandMargin) * span)),
      );
  }
  // Budget dense decoy gear in projected pixels at the largest height
  // retained by this band. Long grips and sparse frames need tighter cuts.
  if (kind === "socket" && rigid && level < 2 && index.count >= 64 * 3 && simplifier) {
    const span = simplifier.getScale(points, 3);
    if (span > 0 && span <= 0.18)
      tolerance = Math.min(0.07, 0.2 / ((bands[level].height + bandMargin) * span));
  }
  if (kind === "gear" && rigid && level < 2 && simplifier) {
    // Bind coordinates are in body heights. Use the largest retained size
    // of the band so that a short wrap can simplify further than a blade.
    const span = simplifier.getScale(points, 3);
    if (span > 0)
      tolerance = Math.min(0.07, 0.3 / ((bands[level].height + bandMargin) * span));
  }
  const flags: SimplifyFlag[] =
    first !== undefined ? [] : crowd ? ["Permissive"] : ["Permissive", "Prune"];
  // Long thin triangles open gaps at the grip and across a flexing hem.
  const flexible =
    !crowd &&
    first === undefined &&
    !!coords &&
    source.morphAttributes.position?.[0]?.name === "Stride";
  if (grip || flexible) flags.push("Regularize");
  const count = permanentIndices.get(source) ?? index.count;
  const visible = index.array.subarray(0, count);
  const indices =
    streams?.indices ??
    (visible instanceof Uint32Array ? visible : Uint32Array.from(visible));
  const smallBody = !crowd && !!uv && level === 1;
  const weight = decoy ? (uv ? 0.73 : 1) : uv ? 1 : crowd ? 0.78 : 0.62;
  let limit = decoy ? Math.min(236, max) : smallBody ? 314 : max;
  if (cache === travelBodies) {
    // Budget relative error against the largest retained body height.
    limit = level === 0 ? 144 : 256;
    tolerance = 0.75 / (bands[level].height + bandMargin);
  }
  if (grip) limit = 180;
  if (flexible && level === 3) {
    limit = 980;
    tolerance = 0.016;
  }
  if (hair) limit = level === 0 ? 56 : 112;
  const target =
    3 * Math.min(limit, Math.max(14, Math.round((count / 3) * fraction * weight)));
  const fitted =
    !coords &&
    !crowd &&
    (level === 1 || level === 2) &&
    source.hasAttribute("skinIndex");
  const seam = fitted ? garmentSeams.get(source) : undefined;
  const calves = fitted && !seam ? exposedCalves(source, points, target) : undefined;
  // A pair of pinned shin rings consumes about 1.5 triangles per vertex.
  // Reserve two more per pin for the short panels over the moving thighs.
  const legBudget = calves ? Math.ceil(calves.length * 3.5) : 0;
  return {
    indices,
    points,
    coords,
    target: Math.max(target, 3 * Math.min(limit, legBudget)),
    flags,
    first,
    tolerance,
    shortHair: fitted && level === 1 ? shortHairSpan(source, points) : undefined,
    seamPins: seam ?? calves,
    smallBody: smallBody || grip,
    strandError:
      cache === hairVariants && (!crowd || decoy) && !uv && level < 2
        ? level === 0
          ? 0.08
          : 0.12
        : undefined,
  };
};

const compactCut = (input: SilhouetteInput, cut: Cut) =>
  input.points.length <= 65535 * 3 && cut instanceof Uint32Array
    ? new Uint16Array(cut)
    : cut;

const storeView = (
  source: BufferGeometry,
  level: Level | GearBand,
  cache: ViewCache,
  cut: Cut,
) => {
  let views = cache.get(source);
  if (!views) {
    const owned = new Map<Level | GearBand, BufferGeometry>();
    cache.set(source, owned);
    views = owned;
    const dispose = () => {
      source.removeEventListener("dispose", dispose);
      cache.delete(source);
      for (const view of owned.values()) if (view !== source) view.dispose();
    };
    source.addEventListener("dispose", dispose);
  }
  const current = views.get(level);
  if (current) return current;
  if (!cut.length || !source.index || cut.length >= source.index.count) {
    views.set(level, source);
    return source;
  }
  // Alternate index buffers preserve the original vertex numbers for skinning,
  // foot samples, cloth, hair, UVs and attachments, with no duplicate vertex streams.
  const view = new BufferGeometry();
  view.attributes = source.attributes;
  view.morphAttributes = source.morphAttributes;
  view.morphTargetsRelative = source.morphTargetsRelative;
  view.userData = source.userData;
  view.boundingBox = source.boundingBox;
  view.boundingSphere = source.boundingSphere;
  const panels = level < 3 ? cloakPanels.get(source) : undefined;
  const indices = panels ? withCloakPanels(source, cut, panels) : cut;
  view.setIndex(new BufferAttribute(indices, 1));
  const group = source.groups[0];
  if (group) view.addGroup(0, indices.length, group.materialIndex);
  // Moving hems own private positions and must retain their independent seams.
  if (level < 2 && !garmentStarts.has(source) && view.hasAttribute("skinIndex"))
    shadowSpans.set(view, 0);
  originals.set(view, source);
  views.set(level, view);
  return view;
};

/** A native enemy can arrive with no spawn preview. Prepare the small
 * bands on the resident batch once, outside the render loop. */
export const prepareNativeCrowdSilhouettes = async (
  root: Object3D,
  signal: AbortSignal,
  archer: boolean,
) => {
  if (signal.aborted) return;
  const inputs: SilhouetteInput[] = [],
    apply: ((cut: Cut) => void)[] = [];
  const levels = [0, 1, 2] as const;
  const bowTarget = 72 * 3;
  for (const mesh of root.children) {
    if (!(mesh instanceof InstancedMesh) || Array.isArray(mesh.material)) continue;
    const geometry: BufferGeometry = mesh.geometry;
    if (!canReduce(geometry)) continue;
    // The string is a separate socket. The two rigid limb surfaces
    // have split paint seams but share a continuous arc at this scale.
    const bow =
      archer &&
      (geometry.index?.count ?? 0) > bowTarget &&
      geometry.getAttribute("skinIndex")?.itemSize === 1 &&
      (mesh.material.name === "character-surface" ||
        mesh.material.name === "textured-character-surface");
    let streams: SilhouetteInput | undefined;
    for (const level of levels) {
      const input = inputFor(geometry, level, variants, streams);
      if (!input) break;
      streams = input;
      // The native face occupies a small fraction of a projected figure.
      if (mesh.material.name === "face") input.tolerance = 0.03;
      if (bow) input.cluster = { target: bowTarget, error: 0.05 };
      inputs.push(input);
      apply.push((cut) => {
        const indices = compactCut(input, cut);
        if (bow)
          for (const band of levels) storeView(geometry, band, variants, indices);
        else storeView(geometry, level, variants, indices);
      });
      if (bow) break;
    }
  }
  if (!inputs.length) return;
  const cuts = await prepareCharacterIndices(inputs, signal);
  if (cuts && !signal.aborted) for (const [i, cut] of cuts.entries()) apply[i]?.(cut);
};

export type FittedProjection = {
  height: number;
  travelSilhouette?: boolean;
  body: BufferGeometry;
  hair?: BufferGeometry;
  equipment?: readonly BufferGeometry[];
};

// Bound work before the first draw. Extra cuts use the idle queue.
const maxPreparedCuts = 12;

const createSilhouetteBatch = () => {
  const inputs: SilhouetteInput[] = [];
  const apply: ((cut: Cut) => void)[] = [];
  const queued = new Set<string>();
  // Structured cloning can share the decoded vertex and index arrays between cuts.
  const streams = new Map<BufferGeometry, SilhouetteInput>();
  const add = (geometry: BufferGeometry, level: Level, cache: ViewCache) => {
    if (
      inputs.length >= maxPreparedCuts ||
      cache.get(geometry)?.has(level) ||
      !canReduce(geometry)
    )
      return;
    const key = viewKey(geometry, level, cache);
    if (queued.has(key)) return;
    const input = inputFor(geometry, level, cache, streams.get(geometry));
    if (!input) return;
    queued.add(key);
    streams.set(geometry, input);
    inputs.push(input);
    apply.push((cut) => storeView(geometry, level, cache, compactCut(input, cut)));
  };
  return {
    add,
    streams,
    inputs,
    accept: (cuts: Cut[]) => {
      for (const [i, cut] of cuts.entries()) apply[i]?.(cut);
    },
  };
};

/** A humanoid using separate outfit pieces has no atlas job to prepare its
 * first draw. Reduce only the requested band alongside cloth preparation. */
export const prepareHumanoidSilhouette = async (
  root: Object3D,
  height: number,
  signal: AbortSignal,
) => {
  const level = silhouetteLevel(height);
  if (level === undefined || signal.aborted) return;
  const { add, inputs, accept } = createSilhouetteBatch();
  root.traverse((mesh) => {
    if (
      !(mesh instanceof Mesh) ||
      mesh instanceof InstancedMesh ||
      templates.has(mesh) ||
      permanentIndices.has(mesh.geometry)
    )
      return;
    add(
      mesh.geometry,
      garmentLevel(mesh.geometry, level),
      mesh.name === "Hair" ? hairVariants : variants,
    );
  });
  if (!inputs.length) return;
  const cuts = await prepareCharacterIndices(inputs, signal);
  if (cuts && !signal.aborted) accept(cuts);
};

/** Share each distinct geometry, reduction band and hair treatment within a paint job. */
export const prepareFittedSilhouettes = (wearers: Iterable<FittedProjection>) => {
  const { add, inputs, streams, accept } = createSilhouetteBatch();
  let reserve: FittedProjection | undefined;
  for (const wearer of wearers) {
    const { height, body, hair, equipment } = wearer;
    if (inputs.length >= maxPreparedCuts) break;
    const level = silhouetteLevel(height, undefined, true);
    if (level === undefined) continue;
    add(body, level, bodyViews(body, level, wearer.travelSilhouette));
    if (hair) add(hair, level, hairVariants);
    if (!reserve && level < 2 && streams.has(body)) reserve = wearer;
    if (level < 3 && equipment) {
      for (const piece of equipment) {
        if (!permanentIndices.has(piece)) add(piece, level, variants);
      }
    }
  }
  if (!inputs.length) return;
  // A late arrival or a zoom towards the crowd can use the next bands
  // immediately. Prioritize visible cuts and warm only the first body
  // and its hair, using streams already going to the worker.
  if (reserve) {
    for (const level of [1, 2] as const) {
      add(
        reserve.body,
        level,
        bodyViews(reserve.body, level, reserve.travelSilhouette),
      );
      if (reserve.hair && streams.has(reserve.hair))
        add(reserve.hair, level, hairVariants);
    }
  }
  return { inputs, accept };
};

const simplify = (
  source: BufferGeometry,
  level: Level,
  cache: ViewCache,
  reuseOnly = false,
) => {
  const cached = cache.get(source)?.get(level);
  if (cached) return cached;
  const input = inputFor(source, level, cache);
  if (!input) return source;
  const { indices, points, coords, target } = input;
  const crowd = source.hasAttribute("crowdPose");
  const shared =
    !crowd && cache === variants && !input.seamPins
      ? sharedCuts(source, points, coords, indices)
      : undefined;
  let cut = shared?.get(level);
  if (!cut) {
    if (reuseOnly || !simplifier) return source;
    const surface =
      crowd &&
      level < 2 &&
      crowdParts.get(source) === "figure" &&
      !coords &&
      source.getAttribute("_surface");
    cut =
      surface && surface.count * 3 === points.length && target >= 120 * 3
        ? simplifyDecoy(simplifier, indices, points, surface, target)
        : reduceCharacterIndices(simplifier, input);
    if (!cut.length && source.index && indices.length < source.index.count)
      cut = indices;
    if (cut.length && source.index && cut.length < source.index.count) {
      cut = compactCut(input, cut);
      shared?.set(level, cut);
    }
  }
  return storeView(source, level, cache, cut);
};
