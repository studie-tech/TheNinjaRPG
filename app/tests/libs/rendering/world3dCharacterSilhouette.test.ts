import { expect, it, vi } from "bun:test";
import { createHash } from "node:crypto";
import { MeshoptSimplifier } from "meshoptimizer/simplifier";
import {
  BufferAttribute,
  BufferGeometry,
  Group,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
} from "three";
import * as indices from "@/libs/rendering/world3d/characterIndices";
import {
  prepareCharacterIndices,
  reduceCharacterIndices,
  type SilhouetteInput,
} from "@/libs/rendering/world3d/characterIndices";
import {
  bindGearDetail,
  bindTravelShadow,
  characterContactGeometry,
  cloneSilhouetteGarments,
  createCharacterSilhouette,
  fittedSilhouetteHeight,
  prepareCreatureSilhouette,
  prepareFittedSilhouettes,
  prepareHumanoidSilhouette,
  registerDecoySilhouette,
  registerDecoySkin,
  registerGarmentSeam,
  registerGearParts,
  registerRaiderSilhouette,
  registerSilhouetteCopy,
  registerSilhouetteGarments,
  setSilhouetteIndexCount,
  silhouetteLevel,
} from "@/libs/rendering/world3d/characterSilhouette";
import { swapProperty } from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";

it("reduces distant models by projected height with hysteresis at each boundary", () => {
  for (const [level, height] of [
    [0, 19],
    [1, 34],
    [2, 54],
  ] as const) {
    expect(silhouetteLevel(height)).toBe(level);
    expect(silhouetteLevel(height + 3, silhouetteLevel(height))).toBe(level);
    expect(silhouetteLevel(height + 4, silhouetteLevel(height))).not.toBe(level);
    const above = silhouetteLevel(height + 4);
    if (above !== undefined) expect(silhouetteLevel(height - 2, above)).toBe(above);
  }
  expect(silhouetteLevel(28)).toBe(1);
  for (const h of [NaN, Infinity, 80, 0, -1])
    expect(silhouetteLevel(h)).toBeUndefined();
});

it("retains raised trim on the medium skin while a distant outfit loads", async () => {
  const source = new SphereGeometry(1, 60, 42);
  const first = 60 * 38;
  const trim = (geometry: SphereGeometry | Mesh["geometry"]) =>
    new Set(Array.from(geometry.index!.array).filter((index) => index >= first));
  registerSilhouetteGarments(source, first);
  const mesh = new Mesh(source, new MeshBasicMaterial());
  mesh.name = "Body";
  const ready = deferred<void>();
  const view = createCharacterSilhouette(ready.resolve, true);
  try {
    expect(
      silhouetteLevel(fittedSilhouetteHeight("full", 28), undefined, true),
    ).toBeUndefined();
    view.update(mesh, fittedSilhouetteHeight("medium", 110));
    await ready.promise;
    const reduced = mesh.geometry;
    expect(reduced.index!.count).toBeLessThan(source.index!.count);
    expect(trim(reduced)).toEqual(trim(source));
    view.update(mesh, fittedSilhouetteHeight("medium", 28));
    expect(mesh.geometry === reduced).toBeTrue();
    view.update(mesh, fittedSilhouetteHeight("medium", 150));
    expect(mesh.geometry === source).toBeTrue();
  } finally {
    view.restore();
    source.dispose();
    mesh.material.dispose();
  }
});

it("shares an intermediate fitted decoy cut while preserving the original rig and close silhouette", async () => {
  const source = new SphereGeometry(1, 36, 24);
  source.setAttribute("crowdPose", new BufferAttribute(new Float32Array(3), 3));
  const mesh = new InstancedMesh(source, new MeshBasicMaterial(), 6);
  mesh.name = "Body";
  registerDecoySilhouette(mesh);
  const ready = deferred<void>();
  const view = createCharacterSilhouette(ready.resolve, true);
  try {
    expect(silhouetteLevel(90)).toBeUndefined();
    view.update(mesh, 90);
    await ready.promise;
    const reduced = mesh.geometry;
    expect(reduced.index!.count).toBeLessThan(source.index!.count);
    expect(reduced.attributes === source.attributes).toBeTrue();
    expect(characterContactGeometry(reduced) === source).toBeTrue();
    view.update(mesh, 139);
    expect(mesh.geometry === reduced).toBeTrue();
    view.update(mesh, 140);
    expect(mesh.geometry === source).toBeTrue();
    view.update(mesh, 110);
    expect(mesh.geometry === reduced).toBeTrue();
  } finally {
    view.restore();
    source.dispose();
    mesh.material.dispose();
    mesh.dispose();
  }
});

it("prepares the requested humanoid cut before idle time and drops cancelled work", async () => {
  const source = new SphereGeometry(1, 36, 24);
  const material = new MeshBasicMaterial();
  const mesh = new Mesh(source, material);
  const copy = source.clone();
  const reference = new Mesh(copy, material);
  const ready = deferred<void>();
  const idle = createCharacterSilhouette(ready.resolve);
  const view = createCharacterSilhouette();
  try {
    idle.update(reference, 28);
    await ready.promise;
    const pending = new AbortController();
    const cancelled = prepareHumanoidSilhouette(mesh, 44, pending.signal);
    pending.abort();
    await cancelled;
    await prepareHumanoidSilhouette(mesh, 28, new AbortController().signal);
    expect(mesh.geometry).toBe(source);
    view.update(mesh, 28);
    expect(mesh.geometry.index!.count).toBeLessThan(source.index!.count);
    expect(mesh.geometry.index!.array).toEqual(reference.geometry.index!.array);
    expect(mesh.geometry.attributes).toBe(source.attributes);
    expect(characterContactGeometry(mesh.geometry)).toBe(source);
    view.update(mesh, 44);
    expect(mesh.geometry).toBe(source);
    view.update(mesh, 90);
    expect(mesh.geometry).toBe(source);
  } finally {
    view.restore();
    idle.restore();
    source.dispose();
    copy.dispose();
    material.dispose();
  }
});

it("reuses the intact shin rings as a moving hem recedes below 20 pixels", async () => {
  const shape = new BufferGeometry();
  const positions: number[] = [];
  const faces: number[] = [];
  const sides = 8;
  for (let row = 0; row < 32; row++) {
    const y = row < 2 ? 0.28 + row * 0.18 : 0.5 + row * 0.016;
    for (let side = 0; side < sides; side++) {
      const angle = (side * Math.PI * 2) / sides;
      const i = row * sides + side;
      const next = row * sides + ((side + 1) % sides);
      positions.push(Math.sin(angle) * 0.04, y, Math.cos(angle) * 0.04);
      if (row) faces.push(i - sides, next - sides, i, i, next - sides, next);
    }
  }
  const count = positions.length / 3;
  shape.setIndex(faces);
  shape.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  shape.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(count * 4), 4));
  shape.setAttribute(
    "_surface",
    new BufferAttribute(new Uint8Array(count).fill(4).fill(1, 0, 2 * sides), 1),
  );
  shape.setAttribute(
    "_cloth_floor",
    new BufferAttribute(new Float32Array(count).fill(0.1, 2 * sides), 1),
  );
  const mesh = new Mesh(shape, new MeshBasicMaterial());
  const view = createCharacterSilhouette();
  try {
    registerGarmentSeam(mesh, "shin");
    await prepareHumanoidSilhouette(mesh, 19, new AbortController().signal);
    view.update(mesh, 19);
    const distant = mesh.geometry;
    view.update(mesh, 28);
    expect(mesh.geometry).toBe(distant);
    const indices = mesh.geometry.index!.array;
    expect(indices.length).toBeLessThanOrEqual(3 * 66);
    const retained = new Set(indices);
    for (let i = 0; i < 2 * sides; i++) expect(retained.has(i)).toBe(true);
    expect(mesh.geometry.attributes).toBe(shape.attributes);
  } finally {
    view.restore();
    mesh.material.dispose();
    shape.dispose();
  }
});

it.each(["shorts", "sandals"])(
  "preserves both sides of the %s on a merged outfit at 19 pixels",
  async (garment) => {
    const shorts = garment === "shorts";
    const shape = new BufferGeometry();
    const positions: number[] = [];
    const faces: number[] = [];
    const labels: number[] = [];
    const sides = 8;
    for (const x of [-0.11, 0.11]) {
      for (let row = 0; row < 17; row++) {
        const lower = row < 2;
        const y = lower
          ? shorts
            ? 0.3 + row * 0.15
            : 0.03 + row * 0.08
          : 0.68 + row * 0.02;
        const radius = lower ? 0.035 : 0.075 + Math.cos(row * 1.6) * 0.02;
        const start = labels.length;
        for (let side = 0; side < sides; side++) {
          const angle = (side * Math.PI * 2) / sides;
          positions.push(x + Math.sin(angle) * radius, y, Math.cos(angle) * radius);
          labels.push(lower && shorts ? 1 : 4);
          const i = start + side,
            next = start + ((side + 1) % sides);
          if (row && row !== 2)
            faces.push(i - sides, next - sides, i, i, next - sides, next);
        }
      }
    }
    shape.setIndex(faces);
    shape.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
    shape.setAttribute(
      "skinIndex",
      new BufferAttribute(new Uint16Array(labels.length * 4), 4),
    );
    shape.setAttribute("_surface", new BufferAttribute(Uint8Array.from(labels), 1));
    shape.setAttribute(
      "_cloth_floor",
      new BufferAttribute(new Float32Array(labels.length), 1),
    );
    const mesh = new Mesh(shape, new MeshBasicMaterial());
    const view = createCharacterSilhouette();
    try {
      registerGarmentSeam(mesh, shorts ? "shin" : { jacket: 1 });
      await prepareHumanoidSilhouette(mesh, 19, new AbortController().signal);
      view.update(mesh, 19);
      const indices = mesh.geometry.index!.array;
      expect(indices.length).toBeLessThanOrEqual(112 * 3);
      const retained = new Set(indices);
      for (const start of [0, labels.length / 2]) {
        for (let i = 0; i < 2 * sides; i++) expect(retained.has(start + i)).toBe(true);
        if (shorts) {
          const panel = Array.from(indices).filter(
            (i) => i >= start + 2 * sides && i < start + labels.length / 2,
          );
          expect(panel.length).toBeGreaterThanOrEqual(20 * 3);
        }
      }
    } finally {
      view.restore();
      shape.dispose();
      mesh.material.dispose();
    }
  },
);

it("keeps the short hair shell on a merged outfit at 28 pixels", async () => {
  const body = new SphereGeometry(0.5, 28, 20).scale(0.55, 1.55, 0.42);
  const hair = new SphereGeometry(0.03, 6, 6).scale(1, 2.4, 1);
  const locks = 16;
  const vertices = hair.getAttribute("position");
  const source = new BufferGeometry();
  const start = body.attributes.position!.count;
  const count = start + vertices.count * locks;
  const positions = new Float32Array(count * 3);
  positions.set(body.attributes.position!.array);
  const faces = Array.from(body.index!.array);
  for (let n = 0; n < locks; n++) {
    const angle = (n * 2 * Math.PI) / locks;
    const dx = 0.082 * Math.cos(angle),
      dz = 0.082 * Math.sin(angle);
    const first = start + vertices.count * n;
    for (let i = 0; i < vertices.count; i++) {
      positions.set(
        [vertices.getX(i) + dx, vertices.getY(i) + 0.82, vertices.getZ(i) + dz],
        3 * (first + i),
      );
    }
    for (const i of hair.index!.array) faces.push(first + i);
  }
  source.setAttribute("position", new BufferAttribute(positions, 3));
  source.setAttribute(
    "_surface",
    new BufferAttribute(new Uint8Array(count).fill(1).fill(2, start), 1),
  );
  source.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(count * 4), 4));
  source.setIndex(faces);
  const mesh = new Mesh(source, new MeshBasicMaterial());
  const view = createCharacterSilhouette();
  try {
    await prepareHumanoidSilhouette(mesh, 28, new AbortController().signal);
    view.update(mesh, 28);
    const indices = Array.from(mesh.geometry.index!.array);
    const fringe = indices.filter((i) => i >= start);
    expect(fringe.length).toBeGreaterThanOrEqual(18 * 3);
    expect(indices.length).toBeLessThanOrEqual(310 * 3);
    expect(fringe.length).toBeLessThan(indices.length * 0.4);
    expect(mesh.geometry.attributes).toBe(source.attributes);
  } finally {
    view.restore();
    mesh.material.dispose();
    for (const geometry of [source, body, hair]) geometry.dispose();
  }
});

it("reuses matching local cuts only while the fitted vertex streams agree", async () => {
  await MeshoptSimplifier.ready;
  const shape = new SphereGeometry(1, 25, 16);
  const signal = new AbortController().signal;
  const piece: SilhouetteInput = {
    indices: Uint32Array.from(shape.index!.array),
    points: Float32Array.from(shape.getAttribute("position").array),
    coords: Float32Array.from(shape.getAttribute("uv").array),
    flags: ["Permissive"],
    target: 489,
    tolerance: 0.078,
    smallBody: false,
  };
  const duplicate = structuredClone(piece);
  const simplify = vi.spyOn(MeshoptSimplifier, "simplifyWithAttributes");
  try {
    const [a, b] = (await prepareCharacterIndices([piece, duplicate], signal))!;
    expect(simplify).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
    expect(a?.buffer === b?.buffer).toBeFalse();
    // Simulate independent tailoring, painting and masking at the same vertex count.
    piece.points[5] = 0.4;
    await prepareCharacterIndices([piece], signal);
    expect(simplify).toHaveBeenCalledTimes(2);
    piece.coords![0] = 0.2;
    await prepareCharacterIndices([piece], signal);
    expect(simplify).toHaveBeenCalledTimes(3);
    piece.indices.reverse();
    await prepareCharacterIndices([piece, { ...piece, smallBody: true }], signal);
    expect(simplify).toHaveBeenCalledTimes(5);
  } finally {
    simplify.mockRestore();
    shape.dispose();
  }
});

it("accepts a packed silhouette only on the matching assembled geometry before idle time", async () => {
  const shape = new SphereGeometry(1, 16, 8);
  const position = shape.getAttribute("position").array;
  const uv = shape.getAttribute("uv").array;
  const original = Uint32Array.from(shape.index!.array);
  const cut = Uint16Array.from(original.subarray(0, 60));
  const signature = createHash("sha256")
    .update(
      JSON.stringify([
        "mesh-28-v1",
        position.length,
        uv.length,
        original.length,
        cut.byteLength,
      ]),
    )
    .update(position)
    .update(uv)
    .update(original)
    .update(cut)
    .digest("hex");
  const encoded = Buffer.from(cut.buffer).toString("base64");
  const packed = { v: 1, h: signature, i: encoded };
  const material = new MeshBasicMaterial();
  for (const [proof, shifted, valid] of [
    [packed, false, true],
    [packed, true, false],
    [{ ...packed, v: 2 }, false, false],
    [{ ...packed, i: "!!!!!!!!" }, false, false],
    [{ ...packed, i: "////////" }, false, false],
    [{ ...packed, h: "0".repeat(64) }, false, false],
  ] as const) {
    const template = shape.clone();
    template.userData.small28 = proof;
    const source = shape.clone();
    if (shifted) source.translate(0.25, 0, 0);
    const mesh = new Mesh(source, material);
    registerSilhouetteCopy(source, template);
    await prepareCreatureSilhouette(mesh);
    const view = createCharacterSilhouette();
    // Start below the packed band, before a smaller level can be built.
    view.update(mesh, 16);
    if (valid) expect(mesh.geometry.index!.array).toEqual(cut);
    else expect(mesh.geometry).toBe(source);
    view.update(mesh, 28);
    expect(characterContactGeometry(mesh.geometry)).toBe(source);
    if (valid) expect(mesh.geometry.index!.array).toEqual(cut);
    else expect(mesh.geometry).toBe(source);
    view.update(mesh, 80);
    expect(mesh.geometry).toBe(source);
    view.restore();
    source.dispose();
    template.dispose();
  }
  shape.dispose();
  material.dispose();
});

it("reuses matching skin indices without sharing actor state or masking different outfits", async () => {
  const template = new SphereGeometry(1, 36, 24);
  const material = new MeshBasicMaterial();
  const sources = Array.from({ length: 5 }, () => template.clone());
  const meshes = sources.map((source) => {
    registerSilhouetteCopy(source, template);
    return new Mesh(source, material);
  });
  sources[2]!.translate(0.1, 0, 0);
  sources[3]!.getAttribute("uv").setX(0, 0.75);
  const changed = sources[4]!.index!;
  changed.setX(0, changed.getX(3));
  const ready = deferred<void>();
  let count = 0;
  const view = createCharacterSilhouette(() => {
    if (++count === meshes.length) ready.resolve();
  });
  try {
    view.update(new Group().add(...meshes), 28);
    await ready.promise;
    const cut = meshes[0]!.geometry;
    expect(cut.index!.count).toBeLessThan(template.index!.count);
    for (const [i, mesh] of meshes.entries()) {
      expect(characterContactGeometry(mesh.geometry)).toBe(sources[i]!);
      expect(mesh.geometry.attributes).toBe(sources[i]!.attributes);
      if (i === 0) continue;
      expect(mesh.geometry.index).not.toBe(cut.index);
      expect(mesh.geometry.index!.array === cut.index!.array).toBe(i === 1);
    }
    // A second wave arrives after the template has a 28 px cut.
    const arrival = createCharacterSilhouette();
    const clones = sources.map((source) => {
      const geometry = source.clone();
      registerSilhouetteCopy(geometry, template);
      return new Mesh(geometry, material);
    });
    const party = new Group().add(...clones);
    arrival.update(party, 28);
    for (const [i, copy] of clones.entries()) {
      expect(copy.geometry.index!.array === cut.index!.array).toBe(i < 2);
      expect(copy.geometry === characterContactGeometry(copy.geometry)).toBe(i >= 2);
    }
    arrival.restore();
    for (const copy of clones) {
      expect(copy.geometry.index!.count).toBe(template.index!.count);
      copy.geometry.dispose();
    }
    const other = vi.fn();
    meshes[1]!.geometry.addEventListener("dispose", other);
    sources[0]!.dispose();
    expect(other).not.toHaveBeenCalled();
  } finally {
    view.restore();
    for (const source of sources) source.dispose();
    template.dispose();
    material.dispose();
  }
});

it("shares only the cut for a given size and restores the original on approach", async () => {
  const mesh = new Mesh(new SphereGeometry(1, 36, 24), new MeshBasicMaterial());
  const root = new Group();
  root.add(mesh);
  const source = mesh.geometry;
  const count = source.index!.count;
  const ready = deferred<void>();
  const first = createCharacterSilhouette(ready.resolve);
  const second = createCharacterSilhouette();
  const copy = mesh.clone();
  first.update(root, 28);
  await ready.promise;
  const cut = mesh.geometry;
  expect(cut.index!.count).toBeLessThan(count / 2);
  expect(cut.getAttribute("position")).toBe(source.getAttribute("position"));
  expect(characterContactGeometry(cut)).toBe(source);
  expect(source.index!.count).toBe(count);
  const release = vi.fn();
  cut.addEventListener("dispose", release);
  second.update(copy, 28);
  expect(copy.geometry).toBe(cut);
  first.update(root, 90);
  expect(mesh.geometry).toBe(source);
  expect(copy.geometry).toBe(cut);
  second.restore();
  expect(copy.geometry).toBe(source);
  source.dispose();
  expect(release).toHaveBeenCalledTimes(1);
  mesh.material.dispose();
});

it("keeps a finer silhouette while zooming out and cancels cuts on reversal", async () => {
  const mesh = new Mesh(new SphereGeometry(1, 36, 24), new MeshBasicMaterial());
  const original = mesh.geometry;
  let ready = deferred<void>();
  const view = createCharacterSilhouette(() => ready.resolve());
  try {
    view.update(mesh, 46);
    await ready.promise;
    const fine = mesh.geometry;
    expect(fine).not.toBe(original);
    ready = deferred<void>();
    view.update(mesh, 28);
    expect(mesh.geometry === fine).toBe(true);
    view.update(mesh, 14);
    expect(mesh.geometry === fine).toBe(true);
    await ready.promise;
    const smallest = mesh.geometry;
    expect(smallest.index?.count ?? Infinity).toBeLessThan(fine.index?.count ?? 0);
    expect(characterContactGeometry(smallest)).toBe(original);
    view.update(mesh, 28);
    expect(mesh.geometry === fine).toBe(true);
    view.update(mesh, 14);
    expect(mesh.geometry === smallest).toBe(true);
    view.update(mesh, 90);
    expect(mesh.geometry === original).toBe(true);
  } finally {
    view.restore();
    original.dispose();
    mesh.material.dispose();
  }
});

it("keeps temporary fasteners out of a distant view before and after release", async () => {
  const mesh = new Mesh(new SphereGeometry(1, 36, 24), new MeshBasicMaterial());
  const source = mesh.geometry;
  const index = source.getIndex();
  if (!index) throw new Error("Missing test indices");
  const count = index.count / 2;
  const permanent = new Set(index.array.subarray(0, count));
  setSilhouetteIndexCount(source, count);
  for (const [pixels, range] of [
    [28, Infinity],
    [14, count],
  ] as const) {
    source.setDrawRange(0, range);
    const ready = deferred<void>();
    const view = createCharacterSilhouette(ready.resolve);
    view.update(mesh, pixels);
    await ready.promise;
    const reduced = mesh.geometry.getIndex();
    if (!reduced) throw new Error("Missing silhouette indices");
    expect(reduced.count).toBeLessThan(count);
    expect(reduced.array.every((i) => permanent.has(i))).toBe(true);
    view.restore();
    expect(mesh.geometry).toBe(source);
    expect(source.drawRange.count).toBe(range);
  }
  source.dispose();
  mesh.material.dispose();
});

it("shares pending cuts and yields after a bounded batch, a slow cut or a spent idle window", async () => {
  const callbacks: IdleRequestCallback[] = [];
  const ready = deferred();
  const restore = swapProperty(
    globalThis,
    "requestIdleCallback",
    (callback: IdleRequestCallback) => {
      ready.resolve();
      return callbacks.push(callback);
    },
  );
  const flush = (ms: number) => {
    expect(callbacks).toHaveLength(1);
    callbacks.shift()?.({ didTimeout: !ms, timeRemaining: () => ms });
  };
  let now = 0,
    cost = 0,
    draws = 0;
  const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
  const view = createCharacterSilhouette(() => {
    now += cost;
    draws++;
  });
  const mesh = new Mesh(new SphereGeometry(1, 24, 16), new MeshBasicMaterial());
  const root = new Group();
  const shared = Array.from({ length: 8 }, () => mesh.clone());
  const others = Array.from(
    { length: 4 },
    () => new Mesh(mesh.geometry.clone(), mesh.material),
  );
  // Interleave distinct meshes as they appear on different wearers.
  root.add(...shared.slice(0, 1), ...others, ...shared.slice(1));
  try {
    view.update(root, 14);
    await ready.promise;
    flush(0);
    expect(draws).toBe(8);
    expect(shared.every((part) => part.geometry === shared[0]?.geometry)).toBe(true);
    expect(
      others.every((part) => characterContactGeometry(part.geometry) === part.geometry),
    ).toBe(true);
    flush(0);
    expect(draws).toBe(9);
    cost = 1;
    flush(5);
    expect(draws).toBe(10);
    cost = 0;
    flush(5);
    expect(draws).toBe(12);
    view.update(root, 28);
    view.restore();
    flush(5);
    expect(draws).toBe(12);
    expect(callbacks).toHaveLength(0);
    expect(shared.every((part) => part.geometry === mesh.geometry)).toBe(true);
  } finally {
    view.restore();
    while (callbacks.length) flush(5);
    clock.mockRestore();
    restore();
    for (const part of others) part.geometry.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  }
});

it("prepares the requested body and hair while paint loads without replacing the source geometry", async () => {
  const root = new Group();
  const body = new Mesh(new SphereGeometry(1, 26, 18), new MeshBasicMaterial());
  const hair = new Mesh(new SphereGeometry(1, 22, 16), body.material);
  hair.geometry.deleteAttribute("uv");
  hair.name = "Hair";
  root.add(body, hair);
  const skin = body.geometry;
  const locks = hair.geometry;
  const invalidate = vi.fn();
  const visible = createCharacterSilhouette(invalidate, true);
  expect(
    prepareFittedSilhouettes([{ height: 260, body: skin, hair: locks }]),
  ).toBeUndefined();
  const prepared = prepareFittedSilhouettes([{ height: 28, body: skin, hair: locks }]);
  if (!prepared) throw new Error("Missing geometry for the painter");
  await MeshoptSimplifier.ready;
  try {
    const cuts = structuredClone(prepared.inputs).map((part) =>
      reduceCharacterIndices(MeshoptSimplifier, part),
    );
    prepared.accept(cuts);
    expect(body.geometry).toBe(skin);
    expect(hair.geometry).toBe(locks);
    visible.update(root, 28);
    expect(body.geometry.index!.count).toBeLessThan(skin.index!.count);
    expect(hair.geometry.index!.count).toBeLessThan(locks.index!.count);
    expect(
      prepareFittedSilhouettes([{ height: 28, body: skin, hair: locks }]),
    ).toBeUndefined();
    expect(invalidate).not.toHaveBeenCalled();
    visible.update(root, 260);
    expect(body.geometry).toBe(skin);
    expect(hair.geometry).toBe(locks);
  } finally {
    visible.restore();
    body.material.dispose();
    skin.dispose();
    locks.dispose();
  }
});

it("prepares both larger distance bands for late arrivals on the shared atlas", async () => {
  const body = new SphereGeometry(1, 36, 24);
  const hair = new SphereGeometry(1, 22, 16);
  hair.deleteAttribute("uv");
  const second = body.clone();
  const material = new MeshBasicMaterial();
  const skin = new Mesh(body, material);
  const locks = new Mesh(hair, material);
  locks.name = "Hair";
  const root = new Group().add(skin, locks);
  const view = createCharacterSilhouette(undefined, true);
  try {
    const batch = prepareFittedSilhouettes([
      { height: 14, body, hair },
      { height: 28, body: second, hair },
    ]);
    if (!batch) throw new Error("Missing shared cuts");
    const inputs = structuredClone(batch.inputs);
    expect(inputs).toHaveLength(7);
    expect(inputs[4]?.points).toBe(inputs[0]?.points);
    expect(inputs[4]?.indices).toBe(inputs[0]?.indices);
    expect(inputs[4]?.coords).toBe(inputs[0]?.coords);
    expect(inputs[5]?.indices).toBe(inputs[0]?.indices);
    expect(inputs[6]?.indices).toBe(inputs[1]?.indices);
    expect(inputs[3]?.points).toBe(inputs[1]?.points);
    await MeshoptSimplifier.ready;
    batch.accept(
      inputs.map((input) => reduceCharacterIndices(MeshoptSimplifier, input)),
    );
    view.update(root, 28);
    const middle = skin.geometry;
    expect(middle).not.toBe(body);
    expect(characterContactGeometry(middle)).toBe(body);
    expect(locks.geometry).not.toBe(hair);
    expect(prepareFittedSilhouettes([{ height: 28, body, hair }])).toBeUndefined();
    view.update(root, 40);
    expect(skin.geometry.index!.count).toBeGreaterThan(middle.index!.count);
    expect(skin.geometry).not.toBe(body);
    expect(locks.geometry).not.toBe(hair);
    expect(prepareFittedSilhouettes([{ height: 40, body, hair }])).toBeUndefined();
    view.update(root, 14);
    expect(skin.geometry.index!.count).toBeLessThan(middle.index!.count);
    expect(
      prepareFittedSilhouettes([{ height: 28, body: second, hair }]),
    ).toBeUndefined();
    view.update(root, 190);
    expect(skin.geometry).toBe(body);
    expect(locks.geometry).toBe(hair);
  } finally {
    view.restore();
    for (const geometry of [body, hair, second]) geometry.dispose();
    material.dispose();
  }
});

it("bounds worker cuts for a shared atlas and leaves excess requests eligible", () => {
  const wearers = Array.from({ length: 24 }, () => ({
    body: new SphereGeometry(1, 26, 18),
    height: 28,
  }));
  try {
    const batch = prepareFittedSilhouettes(wearers);
    expect(batch?.inputs).toHaveLength(12);
    expect(prepareFittedSilhouettes(wearers.slice(12))?.inputs).toHaveLength(12);
    const crowded = prepareFittedSilhouettes(
      wearers.slice(0, 11).map(({ body }) => ({ body, height: 14 })),
    );
    expect(crowded?.inputs).toHaveLength(12);
    expect(crowded?.inputs.slice(0, 11).every((input) => !input.smallBody)).toBe(true);
    expect(crowded?.inputs[11]?.smallBody).toBe(true);
  } finally {
    for (const { body } of wearers) body.dispose();
  }
});

it("prepares repeated rigid gear once and leaves release ranges and fine detail alone", async () => {
  const body = new SphereGeometry(1, 6, 3);
  const piece = new SphereGeometry(1, 24, 16);
  const sheath = piece.clone();
  const grouped = piece.clone();
  const partial = piece.clone();
  const count = piece.index!.count;
  setSilhouetteIndexCount(sheath, count / 2);
  grouped.addGroup(0, count / 2, 0);
  grouped.addGroup(count / 2, count / 2, 1);
  partial.setDrawRange(3, count - 3);
  const gear = [piece, sheath, grouped, partial, piece];
  const material = new MeshBasicMaterial();
  const left = new Mesh(piece, material);
  const right = left.clone();
  const root = new Group();
  root.add(left, right);
  const view = createCharacterSilhouette(undefined, true);
  try {
    expect(
      prepareFittedSilhouettes([{ height: 110, body, equipment: gear }]),
    ).toBeUndefined();
    await MeshoptSimplifier.ready;
    for (const height of [14, 28, 48]) {
      const prepared = prepareFittedSilhouettes([{ height, body, equipment: gear }]);
      if (!prepared) throw new Error("Missing equipment");
      expect(prepared.inputs).toHaveLength(1);
      const cuts = structuredClone(prepared.inputs).map((part) =>
        reduceCharacterIndices(MeshoptSimplifier, part),
      );
      prepared.accept(cuts);
      view.update(root, height);
      expect(left.geometry).toBe(right.geometry);
      expect(left.geometry.index!.count).toBeLessThan(count);
      expect(characterContactGeometry(left.geometry)).toBe(piece);
      expect(
        prepareFittedSilhouettes([{ height, body, equipment: gear }]),
      ).toBeUndefined();
      view.restore();
      expect(left.geometry).toBe(piece);
    }
  } finally {
    view.restore();
    for (const geometry of new Set([body, ...gear])) geometry.dispose();
    material.dispose();
  }
});

it("resumes active wearers when a later request loads the missing simplifier chunk", async () => {
  const source = new SphereGeometry(1, 36, 24);
  // Start with a cold loader even on repeated runs in the same process.
  const path = `../../../src/libs/rendering/world3d/characterSilhouette.ts?retry=${source.uuid}`;
  const { createCharacterSilhouette: create } = (await import(path)) as {
    createCharacterSilhouette: typeof createCharacterSilhouette;
  };
  const load = vi
    .spyOn(indices, "loadCharacterSimplifier")
    .mockRejectedValueOnce(new Error("offline"));
  const mesh = new Mesh(source, new MeshBasicMaterial());
  const copy = mesh.clone();
  const departed = mesh.clone();
  const invalidate = vi.fn();
  const ready = deferred();
  const first = create(invalidate);
  const second = create(ready.resolve);
  const leaving = create();
  try {
    first.update(mesh, 28);
    leaving.update(departed, 28);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    leaving.restore();
    first.update(mesh, 28);
    expect(load).toHaveBeenCalledTimes(1);
    expect(mesh.geometry).toBe(source);
    second.update(copy, 28);
    await ready.promise;
    expect(load).toHaveBeenCalledTimes(2);
    expect(copy.geometry.index!.count).toBeLessThan(source.index!.count);
    expect(mesh.geometry).toBe(copy.geometry);
    expect(invalidate).toHaveBeenCalledTimes(1);
    expect(departed.geometry).toBe(source);
  } finally {
    load.mockRestore();
    first.restore();
    second.restore();
    leaving.restore();
    source.dispose();
    mesh.material.dispose();
  }
});

it("cancels only the departing wearer of a queued shared mesh", async () => {
  const mesh = new Mesh(new SphereGeometry(1, 24, 16), new MeshBasicMaterial());
  const copy = mesh.clone();
  const original = mesh.geometry;
  const invalidate = vi.fn();
  const ready = deferred<void>();
  const first = createCharacterSilhouette(invalidate);
  const second = createCharacterSilhouette(ready.resolve);
  first.update(mesh, 28);
  second.update(copy, 28);
  first.restore();
  await ready.promise;
  expect(mesh.geometry).toBe(original);
  expect(copy.geometry).not.toBe(original);
  expect(invalidate).not.toHaveBeenCalled();
  second.restore();
  original.dispose();
  mesh.material.dispose();
});

it("drops a queued cut when a new outfit replaces the geometry", async () => {
  const stale = new Mesh(new SphereGeometry(1, 30, 20), new MeshBasicMaterial());
  const invalidate = vi.fn();
  const view = createCharacterSilhouette(invalidate);
  view.update(stale, 14);
  const old = stale.geometry;
  const replacement = new SphereGeometry(1, 22, 18);
  stale.geometry = replacement;
  const ready = deferred<void>();
  const next = new Mesh(new SphereGeometry(1, 28, 20), new MeshBasicMaterial());
  const current = createCharacterSilhouette(ready.resolve);
  current.update(next, 28);
  await ready.promise;
  expect(stale.geometry).toBe(replacement);
  expect(invalidate).not.toHaveBeenCalled();
  current.restore();
  view.restore();
  old.dispose();
  replacement.dispose();
  next.geometry.dispose();
  next.material.dispose();
  stale.material.dispose();
});

it("isolates hair clustering from rigid meshes sharing a vertex buffer", async () => {
  const source = new SphereGeometry(1, 36, 24);
  source.deleteAttribute("uv");
  const mesh = new Mesh(source, new MeshBasicMaterial());
  const hair = mesh.clone();
  hair.name = "Hair";
  const family = new Group();
  family.add(mesh, hair);
  const ready = deferred<void>();
  let draws = 0;
  const view = createCharacterSilhouette(() => {
    if (++draws === 2) ready.resolve();
  });
  const vertices = source.getAttribute("position");
  const positions = vertices.array.slice();
  view.update(family, 28);
  await ready.promise;
  expect(hair.geometry).not.toBe(mesh.geometry);
  expect(hair.geometry.index!.count).toBeGreaterThan(0);
  expect(hair.geometry.index!.count).toBeLessThan(source.index!.count);
  expect(characterContactGeometry(hair.geometry)).toBe(source);
  expect(characterContactGeometry(mesh.geometry)).toBe(source);
  expect(hair.geometry.getAttribute("position")).toBe(vertices);
  expect(vertices.array).toEqual(positions);
  view.restore();
  expect(hair.geometry).toBe(source);
  expect(mesh.geometry).toBe(source);
  source.dispose();
  mesh.material.dispose();
});

it("keeps bend rows and both painted sides of individual and crowd cloaks", () => {
  const source = new SphereGeometry(1, 16, 8);
  const body = Array.from(source.index!.array.slice(0, 240));
  const panel: number[] = [];
  for (const start of [100, 115]) {
    for (let i = start; i < start + 4; i++) {
      if (start === 100) panel.push(i, i + 1, i + 6, i, i + 6, i + 5);
      else panel.push(i + 6, i + 1, i, i + 5, i + 6, i);
    }
  }
  source.setIndex([...body, ...panel]);
  const pending = prepareFittedSilhouettes([{ body: source, height: 28 }])!;
  pending.accept(
    pending.inputs.map(() =>
      Uint32Array.from([...body.slice(0, 30), ...panel.slice(0, 3)]),
    ),
  );
  const clone = source.clone();
  const moving = cloneSilhouetteGarments(source, 100, { start: 100, count: 30 });
  const wearer = new Mesh(moving, new MeshBasicMaterial());
  const single = createCharacterSilhouette(undefined, true);
  const drape = new Uint16Array(clone.getAttribute("position").count);
  drape.fill(1, 100);
  clone.setAttribute("crowdDrape", new BufferAttribute(drape, 1));
  clone.setAttribute("crowdPose", new BufferAttribute(new Float32Array(3), 3));
  const mesh = new InstancedMesh(clone, new MeshBasicMaterial(), 2);
  mesh.name = "Body";
  registerDecoySkin(clone, source);
  registerRaiderSilhouette(mesh);
  const view = createCharacterSilhouette(undefined, true);
  try {
    view.update(mesh, 28);
    expect(Array.from(mesh.geometry.index!.array)).toEqual([
      ...body.slice(0, 30),
      100,
      104,
      109,
      100,
      109,
      105,
      124,
      119,
      115,
      120,
      124,
      115,
    ]);
    expect(mesh.geometry.getAttribute("crowdDrape").array).toBe(drape);
    expect(characterContactGeometry(mesh.geometry)).toBe(clone);
    single.update(wearer, 28);
    expect(Array.from(wearer.geometry.index!.array)).toEqual(
      Array.from(mesh.geometry.index!.array),
    );
    expect(characterContactGeometry(wearer.geometry)).toBe(moving);
    single.restore();
    expect(wearer.geometry).toBe(moving);
    view.update(mesh, 210);
    expect(mesh.geometry).toBe(clone);
  } finally {
    single.restore();
    moving.dispose();
    wearer.material.dispose();
    view.restore();
    mesh.dispose();
    mesh.material.dispose();
    clone.dispose();
    source.dispose();
  }
});

it("borrows prepared body cuts for distant fighters and keeps the grip at the smallest size", async () => {
  await MeshoptSimplifier.ready;
  const source = new SphereGeometry(1, 36, 24);
  const values = source.getAttribute("position").count * 4;
  source.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(values), 4));
  source.setAttribute("skinWeight", new BufferAttribute(new Float32Array(values), 4));
  const batch = prepareFittedSilhouettes([{ body: source, height: 14 }])!;
  const cuts = batch.inputs.map((input) =>
    reduceCharacterIndices(MeshoptSimplifier, input),
  );
  batch.accept(cuts);
  const skin = new Mesh(source, new MeshBasicMaterial());
  bindTravelShadow(skin);
  const player = createCharacterSilhouette();
  player.update(skin, 28);
  Reflect.apply(skin.onBeforeShadow, skin, []);
  expect(skin.geometry.drawRange.start).toBe(cuts[1]!.length);
  Reflect.apply(skin.onAfterShadow, skin, []);
  player.restore();
  skin.material.dispose();
  const clone = source.clone();
  clone.setAttribute("crowdPose", new BufferAttribute(new Float32Array(3), 3));
  const mesh = new InstancedMesh(clone, new MeshBasicMaterial(), 6);
  mesh.name = "Body";
  registerDecoySkin(clone, source);
  registerRaiderSilhouette(mesh);
  const ready = deferred<void>();
  const view = createCharacterSilhouette(ready.resolve, true);
  try {
    view.update(mesh, 46);
    expect(mesh.geometry.index!.array).toEqual(new Uint16Array(cuts[2]!));
    expect(characterContactGeometry(mesh.geometry)).toBe(clone);
    expect(mesh.geometry.attributes === clone.attributes).toBe(true);
    view.update(mesh, 210);
    expect(mesh.geometry).toBe(clone);
    view.update(mesh, 14);
    expect(mesh.geometry.index!.count).toBe(cuts[1]!.length);
    expect(mesh.geometry.index!.count).toBeGreaterThan(cuts[0]!.length);
    await ready.promise;
    expect(mesh.geometry.index!.count).toBeLessThan(cuts[1]!.length);
    expect(characterContactGeometry(mesh.geometry)).toBe(clone);
    view.update(mesh, 210);
    expect(mesh.geometry).toBe(clone);
  } finally {
    view.restore();
    mesh.dispose();
    mesh.material.dispose();
    source.dispose();
    clone.dispose();
  }
});

it("reduces compact decoy accessories while preserving long grips and other crowds", async () => {
  const cut = async (
    lanes: number,
    decoy: boolean,
    textured = false,
    height = 28,
    radius?: number,
    raider?: string,
  ) => {
    const source = radius
      ? new SphereGeometry(radius, 12, 8)
      : new SphereGeometry(1, 36, 24);
    if (!textured) source.deleteAttribute("uv");
    const count = source.getAttribute("position").count;
    source.setAttribute("crowdPose", new BufferAttribute(new Float32Array(3), 3));
    source.setAttribute(
      "skinIndex",
      new BufferAttribute(new Uint16Array(count * lanes), lanes),
    );
    const surface = Uint8Array.from({ length: count }, (_, i) =>
      i < 80 ? 1 : i < 520 ? 2 : 4,
    );
    source.setAttribute("_surface", new BufferAttribute(surface, 1));
    const material = new MeshBasicMaterial({ name: "cloth" });
    const mesh = new InstancedMesh(source, material, 1);
    const ready = deferred<void>();
    const view = createCharacterSilhouette(ready.resolve);
    try {
      if (decoy) registerDecoySilhouette(mesh);
      if (raider) {
        mesh.name = raider;
        registerRaiderSilhouette(mesh);
      }
      view.update(mesh, height);
      await ready.promise;
      const indices = Array.from(mesh.geometry.index!.array);
      expect(characterContactGeometry(mesh.geometry)).toBe(source);
      if (decoy && lanes > 1)
        expect(new Set(indices.map((i) => surface[i]))).toEqual(new Set([1, 2, 4]));
      return indices;
    } finally {
      view.restore();
      source.dispose();
      material.dispose();
      mesh.dispose();
    }
  };
  expect(await cut(1, true)).toEqual(await cut(1, false));
  const wrap = (height: number, name?: string) =>
    cut(1, false, false, height, 0.1, name);
  expect((await wrap(14, "FoldedKerchief")).length).toBeLessThan(
    (await wrap(28, "FoldedKerchief")).length,
  );
  expect((await wrap(28, "Dagger")).length).toBeLessThan((await wrap(28)).length);
  expect(await wrap(28, "Longbow")).toEqual(await wrap(28));
  expect(await wrap(46, "Dagger")).toEqual(await wrap(46));
  const compact = (decoy: boolean, height: number) =>
    cut(1, decoy, false, height, 0.05);
  expect((await compact(true, 28)).length).toBeLessThan(
    (await compact(false, 28)).length,
  );
  const helmet = (decoy: boolean, height: number) =>
    cut(1, decoy, false, height, 0.082);
  expect((await helmet(true, 28)).length).toBeLessThan(
    (await helmet(false, 28)).length,
  );
  expect((await helmet(true, 16)).length).toBeLessThan((await helmet(true, 28)).length);
  expect(await helmet(true, 40)).toEqual(await helmet(false, 40));
  expect(await cut(1, true, false, 28, 0.1)).toEqual(
    await cut(1, false, false, 28, 0.1),
  );
  expect(await compact(true, 40)).toEqual(await compact(false, 40));
  expect((await cut(1, false, true)).length).toBeLessThan(
    (await cut(1, true, true)).length,
  );
  expect((await cut(1, false, true, 40)).length).toBe(
    (await cut(1, true, true, 40)).length,
  );
  expect((await cut(2, true)).length).toBeLessThan((await cut(2, false)).length);
});

it("hides stowed projectiles at distance while preserving the drawn grip and flight", () => {
  for (const name of ["Shuriken", "Kunai", "ThrownDagger", "ThrownDaggerStowed"]) {
    const view = createCharacterSilhouette(undefined, true);
    const root = new Group();
    const hips = new Group();
    const hand = new Group();
    hips.name = "Hips";
    hand.name = "RightHand";
    root.add(hips, hand);
    const item = new Mesh(undefined, new MeshBasicMaterial());
    item.name = name;
    item.layers.enable(2);
    hips.add(item);
    view.update(root, 28);
    expect(item.layers.mask).toBe(0);
    expect(item.visible).toBe(true);
    hand.add(item);
    expect(item.layers.mask).toBe(5);
    item.visible = false;
    const flight = item.clone(false);
    hips.add(item);
    expect(flight.layers.mask).toBe(5);
    expect(item.layers.mask).toBe(0);
    view.update(root, 38);
    expect(item.layers.mask).toBe(5);
    expect(item.visible).toBe(false);
    hand.add(item);
    view.update(root, 14);
    expect(item.layers.mask).toBe(5);
    hips.add(item);
    expect(item.layers.mask).toBe(0);
    view.restore();
    hand.add(item);
    hips.add(item);
    expect(item.layers.mask).toBe(5);
    item.material.dispose();
    item.geometry.dispose();
  }
});

it("skips only the distant doubles' belt spares and restores them on approach", () => {
  for (const name of ["Shuriken", "Kunai", "ThrownDagger", "ThrownDaggerStowed"]) {
    const view = createCharacterSilhouette(undefined, true);
    const root = new Group();
    const held = new Mesh(undefined, new MeshBasicMaterial());
    const spare = new InstancedMesh(held.geometry.clone(), held.material, 6);
    const other = new InstancedMesh(held.geometry.clone(), held.material, 6);
    held.name = name;
    for (const mesh of [spare, other]) {
      mesh.name = name;
      mesh.geometry.setAttribute(
        "crowdPose",
        new BufferAttribute(new Float32Array(18), 3),
      );
    }
    spare.layers.enable(2);
    registerDecoySilhouette(spare);
    root.add(held, spare, other);
    for (const pixels of [16, 28, 37]) {
      view.update(root, pixels);
      expect(spare.layers.mask).toBe(0);
      expect(held.layers.mask).toBe(1);
      expect(other.layers.mask).toBe(1);
    }
    view.update(root, 38);
    expect(spare.layers.mask).toBe(5);
    view.update(root, 28);
    view.restore();
    expect(spare.layers.mask).toBe(5);
    for (const mesh of [spare, other]) {
      mesh.dispose();
      mesh.geometry.dispose();
    }
    held.material.dispose();
    held.geometry.dispose();
  }
});

it("drops fine face details per wearer without changing crowd visibility or camera layers on restore", () => {
  const view = createCharacterSilhouette(undefined, true);
  const root = new Group();
  const glasses = new Mesh(undefined, new MeshBasicMaterial());
  glasses.name = "Glasses";
  glasses.layers.enable(2);
  const mask = new Mesh(glasses.geometry, glasses.material);
  mask.name = "Mask";
  const stud = new InstancedMesh(glasses.geometry.clone(), glasses.material, 2);
  stud.name = "Piercing";
  stud.geometry.setAttribute("crowdPose", new BufferAttribute(new Float32Array(2), 1));
  stud.visible = false;
  root.add(glasses, mask, stud);
  view.update(root, 28);
  expect(glasses.layers.mask).toBe(0);
  expect(mask.layers.mask).toBe(1);
  expect(stud.layers.mask).toBe(0);
  expect(stud.visible).toBe(false);
  stud.visible = true;
  view.update(root, 37);
  expect(stud.layers.mask).toBe(0);
  view.update(root, 38);
  expect(glasses.layers.mask).toBe(5);
  expect(stud.layers.mask).toBe(1);
  view.update(root, 16);
  view.update(new Group(), 16);
  expect(glasses.layers.mask).toBe(5);
  expect(stud.layers.mask).toBe(1);
  expect(stud.visible).toBe(true);
  view.update(root, 28);
  view.restore();
  expect(glasses.layers.mask).toBe(5);
  stud.dispose();
  glasses.material.dispose();
  glasses.geometry.dispose();
  stud.geometry.dispose();
});

it("keeps an authored gear outline during release and restores all faces up close", () => {
  const mesh = new Mesh(new SphereGeometry(1, 16, 10), new MeshBasicMaterial());
  const source = mesh.geometry;
  const outline = [0, 1, 2, 1, 3, 2];
  setSilhouetteIndexCount(source, 300, outline);
  const view = createCharacterSilhouette(undefined, true);
  for (const height of [14, 28, 37]) {
    if (height === 28) source.setDrawRange(0, 300);
    view.update(mesh, height);
    expect(Array.from(mesh.geometry.index?.array ?? [])).toEqual(outline);
    expect(characterContactGeometry(mesh.geometry)).toBe(source);
  }
  view.update(mesh, 90);
  expect(mesh.geometry).toBe(source);
  expect(mesh.geometry.drawRange.count).toBe(300);
  view.restore();
  source.dispose();
  mesh.material.dispose();
});

it("budgets dense fitted hair by visible extent while preserving sparse strands", () => {
  const body = new SphereGeometry(0.5, 36, 24);
  const locks = new SphereGeometry(0.08, 36, 24);
  const braid = new SphereGeometry(0.2, 36, 24);
  const distant = new SphereGeometry(0.08, 16, 16);
  try {
    for (const hair of [locks, braid, distant]) {
      hair.deleteAttribute("uv");
      hair.computeBoundingBox();
    }
    const job = prepareFittedSilhouettes(
      [locks, braid, distant].map((hair) => ({ height: 93, body, hair })),
    );
    expect(job?.inputs).toHaveLength(4);
    const [skin, short, long, sparse] = job!.inputs;
    expect(short!.tolerance * 139 * 0.16).toBeCloseTo(0.36, 5);
    expect(long!.tolerance).toBeLessThan(short!.tolerance);
    expect(sparse!.tolerance).toBe(skin!.tolerance);
    expect(long!.tolerance).toBe(skin!.tolerance);
  } finally {
    for (const geometry of [body, locks, braid, distant]) geometry.dispose();
  }
});

it("uses prepared outfit indices on the first frame of a moving hem", async () => {
  await MeshoptSimplifier.ready;
  const source = new SphereGeometry(1, 36, 24);
  const first = source.attributes.position!.count - 37;
  registerSilhouetteGarments(source, first);
  const prepared = prepareFittedSilhouettes([{ body: source, height: 28 }])!;
  const cuts = prepared.inputs.map((input) =>
    reduceCharacterIndices(MeshoptSimplifier, input),
  );
  prepared.accept(cuts);
  const copy = cloneSilhouetteGarments(source, first);
  const mesh = new Mesh(copy, new MeshBasicMaterial());
  const view = createCharacterSilhouette(() => {}, true);
  const rest = source.getAttribute("position").getY(first);
  copy.getAttribute("position").setY(first, rest + 0.2);
  try {
    view.update(mesh, 28);
    expect(mesh.geometry.index!.count).toBeLessThan(source.index!.count);
    expect(mesh.geometry.index!.array).toEqual(new Uint16Array(cuts[0]!));
    expect(mesh.geometry.getAttribute("position").getY(first)).toBeCloseTo(rest + 0.2);
    expect(source.getAttribute("position").getY(first)).toBe(rest);
    expect(characterContactGeometry(mesh.geometry)).toBe(copy);
  } finally {
    view.restore();
    copy.dispose();
    mesh.material.dispose();
    source.dispose();
  }
});

it("shares fitted vertices while keeping tiny travel cuts independent of combat", async () => {
  const shape = new SphereGeometry(0.5, 40, 30);
  const count = shape.getAttribute("position").count;
  shape.setAttribute("skinIndex", new BufferAttribute(new Uint8Array(count * 4), 4));
  shape.setAttribute("skinWeight", new BufferAttribute(new Float32Array(count * 4), 4));
  const map = new Mesh<BufferGeometry, MeshBasicMaterial>(
      shape,
      new MeshBasicMaterial(),
    ),
    battle = map.clone();
  map.name = battle.name = "Body";
  const traveller = createCharacterSilhouette(undefined, true, true);
  const fighter = createCharacterSilhouette(undefined, true);
  const release = vi.fn();
  const prepare = async (height: number) => {
    const job = prepareFittedSilhouettes([
      { height, body: shape, travelSilhouette: true },
      { height, body: shape },
    ]);
    if (!job) throw new Error("Missing fitted silhouette job");
    const cuts = await prepareCharacterIndices(job.inputs);
    if (!cuts) throw new Error("Missing fitted silhouettes");
    job.accept(cuts);
  };
  try {
    await prepare(28);
    await prepare(14);
    for (const [height, limit] of [
      [28, 256],
      [14, 144],
    ] as const) {
      traveller.update(map, height);
      fighter.update(battle, height);
      const small = map.geometry,
        regular = battle.geometry;
      expect(small.index!.count).toBeLessThanOrEqual(3 * limit);
      expect(regular.index!.count).toBeGreaterThan(small.index!.count);
      expect(characterContactGeometry(small)).toBe(shape);
      expect(small.attributes).toBe(regular.attributes);
      small.addEventListener("dispose", release);
      traveller.update(map, 46);
      fighter.update(battle, 46);
      expect(map.geometry).toBe(battle.geometry);
      expect(map.geometry).not.toBe(shape);
      traveller.update(map, height);
      fighter.update(battle, height);
      expect(map.geometry).toBe(small);
      expect(battle.geometry).toBe(regular);
    }
  } finally {
    traveller.restore();
    fighter.restore();
    shape.dispose();
    map.material.dispose();
  }
  expect(release).toHaveBeenCalledTimes(2);
});

it("shares only identical posed corners in tiny traveller shadows", () => {
  const shape = new BufferGeometry();
  shape.setAttribute(
    "position",
    new BufferAttribute(
      new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0]),
      3,
    ),
  );
  shape.setAttribute("skinIndex", new BufferAttribute(new Uint16Array(24), 4));
  shape.setAttribute("skinWeight", new BufferAttribute(new Float32Array(24), 4));
  shape.getAttribute("skinIndex").setX(4, 1);
  shape.getAttribute("skinWeight").setX(5, 1);
  shape.setIndex(Array.from({ length: 120 }, (_, i) => i % 6));
  const indices = [0, 1, 2, 3, 4, 5];
  setSilhouetteIndexCount(shape, 120, indices);
  const root = new Group();
  const mesh = new Mesh(shape, new MeshBasicMaterial());
  root.add(mesh);
  const player = createCharacterSilhouette();
  bindTravelShadow(mesh);
  player.update(root, 28);
  const view = mesh.geometry;
  const shadow = () => Reflect.apply(mesh.onBeforeShadow, mesh, []);
  const done = () => Reflect.apply(mesh.onAfterShadow, mesh, []);
  expect(view).not.toBe(shape);
  shadow();
  const buffer = view.index!;
  expect(view.drawRange).toEqual({ start: 6, count: 6 });
  expect(Array.from(buffer.array.slice(6))).toEqual([0, 1, 2, 0, 4, 5]);
  done();
  expect(view.drawRange).toEqual({ start: 0, count: 6 });
  expect(Array.from(buffer.array.slice(0, 6))).toEqual(indices);
  mesh.material.alphaTest = 0.5;
  shadow();
  expect(view.drawRange.start).toBe(0);
  done();
  mesh.material.alphaTest = 0;
  shadow();
  expect(view.index).toBe(buffer);
  done();
  player.restore();
  shadow();
  expect(mesh.geometry).toBe(shape);
  expect(shape.drawRange.count).toBe(Infinity);
  done();
  const dispose = vi.fn();
  view.addEventListener("dispose", dispose);
  shape.dispose();
  expect(dispose).toHaveBeenCalledTimes(1);
  mesh.material.dispose();
});

const gearPanel = () => {
  const part = new BufferGeometry();
  part.setAttribute("position", new BufferAttribute(new Float32Array(15), 3));
  part.setIndex([0, 1, 2, 2, 3, 4, 0, 2, 4]);
  return part;
};

it("keeps the intermediate close-up cut stable while zooming near a dialogue boundary", () => {
  const source = gearPanel();
  source.userData.gear520 = "AAABAAIA";
  source.userData.gear1000 = "AAABAAIAAgADAAQA";
  const mesh = new Mesh(source);
  const zoom = bindGearDetail([mesh]);
  zoom?.(220);
  expect(mesh.geometry.index?.count).toBe(3);
  zoom?.(750);
  const close = mesh.geometry;
  expect(close.index?.count).toBe(6);
  zoom?.(1000);
  expect(mesh.geometry).toBe(close);
  zoom?.(1001);
  expect(mesh.geometry).toBe(source);
  zoom?.(970);
  expect(mesh.geometry).toBe(source);
  zoom?.(950);
  expect(mesh.geometry).toBe(close);
  zoom?.(501);
  expect(mesh.geometry.index?.count).toBe(3);
  source.dispose();
});

it("shares gear cuts without switching other actors or their contact surface", () => {
  const source = gearPanel();
  source.userData.gear280 = "AAABAAIA";
  source.userData.gear520 = "AAABAAIAAgADAAQA";
  const a = new Mesh(source);
  const b = new Mesh(source);
  const zoom = bindGearDetail([a]);
  const other = bindGearDetail([b]);
  zoom?.(505);
  expect(a.geometry).toBe(source);
  zoom?.(504);
  const middle = a.geometry;
  expect(middle.index?.count).toBe(6);
  zoom?.(520);
  expect(a.geometry).toBe(middle);
  zoom?.(264);
  const small = a.geometry;
  expect(small.index?.count).toBe(3);
  expect(small.attributes).toBe(source.attributes);
  expect(characterContactGeometry(small)).toBe(source);
  expect(b.geometry).toBe(source);
  other?.(200);
  expect(b.geometry).toBe(small);
  zoom?.(280);
  expect(a.geometry).toBe(small);
  zoom?.(281);
  expect(a.geometry).toBe(middle);
  zoom?.(521);
  expect(a.geometry).toBe(source);
  other?.(Infinity);
  expect(b.geometry).toBe(source);
  const disposed = vi.fn();
  small.addEventListener("dispose", disposed);
  middle.addEventListener("dispose", disposed);
  source.dispose();
  expect(disposed).toHaveBeenCalledTimes(2);
});

it("rebases fitted trim indices while leaving the body and uncut layers intact", () => {
  const skin = gearPanel();
  const trim = gearPanel();
  trim.userData.gear280 = "AAABAAIA";
  const body = new BufferGeometry();
  body.setIndex([
    0, 1, 2, 2, 3, 4, 0, 2, 4, 5, 6, 7, 7, 8, 9, 5, 7, 9, 10, 11, 12, 12, 13, 14, 10,
    12, 14,
  ]);
  registerGearParts(body, [skin, trim, skin]);
  const actor = new Mesh(body);
  const zoom = bindGearDetail([actor]);
  zoom?.(210);
  expect(Array.from(actor.geometry.index?.array ?? [])).toEqual([
    0, 1, 2, 2, 3, 4, 0, 2, 4, 5, 6, 7, 10, 11, 12, 12, 13, 14, 10, 12, 14,
  ]);
  zoom?.(420);
  expect(actor.geometry).toBe(body);
});

it("keeps the original gear when the optional cut is malformed or escapes its part", () => {
  expect(bindGearDetail([new Mesh(gearPanel())])).toBeUndefined();
  for (const packed of ["!!!!!!!!", "AAABAAUA", "AAAAAA==", "bad"]) {
    const source = gearPanel();
    source.userData.gear280 = packed;
    const mesh = new Mesh(source);
    bindGearDetail([mesh])?.(230);
    expect(mesh.geometry).toBe(source);
  }
});
