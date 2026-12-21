import type { Flags, MeshoptSimplifier } from "meshoptimizer/simplifier";

export type SilhouetteInput = {
  indices: Uint32Array;
  points: Float32Array;
  coords?: Float32Array;
  flags: Flags[];
  first?: number;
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
    smallBody,
    strandError,
    cluster,
  }: SilhouetteInput,
) => {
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

// Worker jobs run straight through. Local painting can finish several outfits
// together, so all local cuts share one time slice between browser tasks.
let sliceStarted = 0;
export const prepareCharacterIndices = async (
  inputs: SilhouetteInput[],
  local?: AbortSignal,
) => {
  try {
    const { MeshoptSimplifier } = await import("meshoptimizer/simplifier");
    if (!MeshoptSimplifier.supported) return;
    await MeshoptSimplifier.ready;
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
        local
          ? localCut(MeshoptSimplifier, input)
          : reduceCharacterIndices(MeshoptSimplifier, input),
      );
    }
    return cuts;
  } catch {
    // The full distant mesh remains valid when optional reductions fail.
    return;
  }
};
