import type { Flags, MeshoptSimplifier } from "meshoptimizer/simplifier";

export type SilhouetteInput = {
  indices: Uint32Array;
  points: Float32Array;
  coords?: Float32Array;
  flags: Flags[];
  first?: number;
  shortHair?: [number, number];
  seamPins?: number[];
  target: number;
  tolerance: number;
  smallBody: boolean;
  strandError?: number;
  cluster?: { target: number; error: number };
};

/** Keep UV seams on painted bodies and lock raised trim at medium distance.
 * Rigid painted shells and disconnected hair can cluster across split seams. */
export const reduceCharacterIndices = (
  optimizer: typeof MeshoptSimplifier,
  {
    indices,
    points,
    coords,
    flags,
    first,
    target,
    tolerance,
    shortHair,
    seamPins,
    smallBody,
    strandError,
    cluster,
  }: SilhouetteInput,
) => {
  if (shortHair) {
    const cut = simplifyWithHair(
      optimizer,
      indices,
      points,
      shortHair,
      target,
      tolerance,
      flags,
      seamPins,
    );
    if (cut) return cut;
  }
  if (seamPins) {
    const cut = pinnedCut(
      optimizer,
      indices,
      points,
      seamPins,
      target,
      tolerance,
      flags,
    );
    if (cut) return cut;
  }
  if (cluster && indices.length > cluster.target) {
    const [outline] = optimizer.simplifySloppy(
      indices,
      points,
      3,
      null,
      cluster.target,
      cluster.error,
    );
    if (outline.length) return outline;
  }
  const locked =
    first !== undefined ? new Uint8Array(points.length / 3).fill(1, first) : null;
  const [cut] = coords
    ? optimizer.simplifyWithAttributes(
        indices,
        points,
        3,
        coords,
        2,
        smallBody ? [0.48, 0.48] : [0.58, 0.58],
        locked,
        target,
        locked ? 0.0038 : tolerance,
        flags,
      )
    : optimizer.simplify(indices, points, 3, target, tolerance, flags);
  if (strandError && cut.length) {
    const [clustered] = optimizer.simplifySloppy(cut, points, 3, null, 0, strandError);
    if (clustered.length) return clustered;
  }
  return cut;
};

// Keep garment anchors only when the rest of the silhouette can still
// meet its budget. The lock mask is independent of texture coordinates.
const pinnedCut = (
  optimizer: typeof MeshoptSimplifier,
  indices: Uint32Array,
  points: Float32Array,
  seamPins: number[],
  target: number,
  tolerance: number,
  flags: Flags[],
) => {
  const pins = new Uint8Array(points.length / 3);
  for (const index of seamPins) pins[index] = 1;
  const [cut] = optimizer.simplifyWithAttributes(
    indices,
    points,
    3,
    points,
    3,
    [0, 0, 0],
    pins,
    target,
    tolerance,
    flags,
  );
  return cut.length && cut.length <= target ? cut : undefined;
};

// Separate strands have much higher error than the scalp underneath them.
// Cluster in hair space so the body height cannot erase the fringe. Keep
// outward faces and return the remaining triangle budget to the moving body.
const simplifyWithHair = (
  optimizer: typeof MeshoptSimplifier,
  indices: Uint32Array,
  points: Float32Array,
  [start, end]: [number, number],
  target: number,
  tolerance: number,
  flags: Flags[],
  seamPins?: number[],
) => {
  const hair: number[] = [];
  const body: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] ?? 0,
      b = indices[i + 1] ?? 0,
      c = indices[i + 2] ?? 0;
    if (a >= start && a < end) {
      if (b < start || b >= end || c < start || c >= end) return;
      hair.push(a - start, b - start, c - start);
    } else {
      if ((b >= start && b < end) || (c >= start && c < end)) return;
      body.push(a, b, c);
    }
  }
  if (!body.length || hair.length < 180 * 3) return;
  const local = points.subarray(3 * start, 3 * end);
  const [cap] = optimizer.simplifySloppy(
    Uint32Array.from(hair),
    local,
    3,
    null,
    180 * 3,
    0.31,
  );
  const midpoint = (axis: number) => {
    let min = Infinity,
      max = -Infinity;
    for (let i = axis; i < local.length; i += 3) {
      const value = local[i] ?? 0;
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    return (min + max) / 2;
  };
  const x = midpoint(0),
    y = midpoint(1),
    z = midpoint(2);
  const shell: number[] = [];
  for (let i = 0; i < cap.length; i += 3) {
    const a = cap[i] ?? 0,
      b = cap[i + 1] ?? 0,
      c = cap[i + 2] ?? 0;
    // Signed volume about the centre rejects inward and collapsed faces.
    const ax = (local[3 * a] ?? 0) - x,
      ay = (local[3 * a + 1] ?? 0) - y,
      az = (local[3 * a + 2] ?? 0) - z;
    const bx = (local[3 * b] ?? 0) - x,
      by = (local[3 * b + 1] ?? 0) - y,
      bz = (local[3 * b + 2] ?? 0) - z;
    const cx = (local[3 * c] ?? 0) - x,
      cy = (local[3 * c + 1] ?? 0) - y,
      cz = (local[3 * c + 2] ?? 0) - z;
    if (
      ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx) >
      0
    )
      shell.push(start + a, start + b, start + c);
  }
  if (shell.length < 18 * 3 || shell.length > target * 0.4) return;
  const visible = Uint32Array.from(body);
  const remaining = target - shell.length;
  const pinned =
    seamPins &&
    pinnedCut(optimizer, visible, points, seamPins, remaining, tolerance, flags);
  const rest =
    pinned ?? optimizer.simplify(visible, points, 3, remaining, tolerance, flags)[0];
  if (!rest.length) return;
  const cut = new Uint32Array(rest.length + shell.length);
  cut.set(rest);
  cut.set(shell, rest.length);
  return cut;
};

/** Compare index inputs by value so identical streams can reuse a reduction. */
export const equalStream = (a?: ArrayLike<number>, b?: ArrayLike<number>) => {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

// A wave of opponents can wear the same pieces on independent skeletons.
// Keep a small window of local cuts. Only identical simplifier inputs share
// indices, and snapshots stay independent of subsequent cloth deformation.
const recent = new Map<
  string,
  {
    points: Float32Array;
    coords?: Float32Array;
    indices: Uint32Array;
    cut: Uint32Array;
    bytes: number;
  }
>();
let retainedBytes = 0;
const budget = 1024 * 1024;
const localCut = (optimizer: typeof MeshoptSimplifier, input: SilhouetteInput) => {
  const { indices, points, coords, ...options } = input;
  const key = JSON.stringify([indices.length, points.length, options]);
  const last = recent.get(key);
  if (last) {
    recent.delete(key);
    if (
      equalStream(indices, last.indices) &&
      equalStream(points, last.points) &&
      equalStream(coords, last.coords)
    ) {
      recent.set(key, last);
      return last.cut.slice();
    }
    retainedBytes -= last.bytes;
  }
  const cut = reduceCharacterIndices(optimizer, input);
  const size =
    indices.byteLength + points.byteLength + (coords?.byteLength ?? 0) + cut.byteLength;
  if (size <= budget) {
    for (const [k, item] of recent) {
      if (retainedBytes + size <= budget) break;
      recent.delete(k);
      retainedBytes -= item.bytes;
    }
    recent.set(key, {
      indices: indices.slice(),
      points: points.slice(),
      coords: coords?.slice(),
      cut: cut.slice(),
      bytes: size,
    });
    retainedBytes += size;
  }
  return cut;
};

/** A missing chunk can be requested again. An unsupported runtime or a
 * rejected WebAssembly instance leaves this module permanently unavailable. */
export const loadCharacterSimplifier = async () => {
  const { MeshoptSimplifier } = await import("meshoptimizer/simplifier");
  if (!MeshoptSimplifier.supported) return;
  try {
    await MeshoptSimplifier.ready;
    return MeshoptSimplifier;
  } catch {
    return;
  }
};

// Worker jobs run straight through. Local painting can finish several outfits
// together, so all local cuts share one time slice between browser tasks.
let sliceStarted = 0;
/** Prepare reduced index buffers off the drawing path when mesh simplification is available. */
export const prepareCharacterIndices = async (
  inputs: SilhouetteInput[],
  local?: AbortSignal,
) => {
  try {
    const optimizer = await loadCharacterSimplifier();
    if (!optimizer) return;
    const cuts: Uint32Array[] = [];
    for (const input of inputs) {
      if (local) {
        if (local.aborted) return;
        if (performance.now() - sliceStarted >= 1) {
          await new Promise<void>((resume) => setTimeout(resume, 0));
          if (local.aborted) return;
          sliceStarted = performance.now();
        }
      }
      cuts.push(
        local ? localCut(optimizer, input) : reduceCharacterIndices(optimizer, input),
      );
    }
    return cuts;
  } catch {
    // The full distant mesh remains valid when optional reductions fail.
    return;
  }
};
