import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Raycaster,
  Vector3,
} from "three";
import type { GLTF } from "three/addons/loaders/GLTFLoader.js";
import { farmPlotPosition } from "@/libs/rendering/scenes/farmLayout";
import { createFarmCrops } from "@/libs/rendering/world3d/farmCrops";
import * as media from "@/libs/rendering/world3d/modelMedia";
import type { FarmPlotState } from "@/validators/farming";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});
const reference = {
  url: "https://uploadthing.b-cdn.net/f/test-crop",
  sha256: "a".repeat(64),
  bytes: 10,
  decodedBytes: 10,
};
const plot = (slotIndex = 0, stage = 4) =>
  ({ slotIndex, seedItemId: "seed", growthStage: stage }) as FarmPlotState;
const source = (species = "apple") => {
  const scene = new Group(),
    geometry = new BoxGeometry(0.7, 0.3, 0.7),
    material = new MeshStandardMaterial();
  for (let n = 1; n <= 4; n++) {
    const stage = new Group();
    stage.name = `${species}-stage-${n}`;
    const mesh = new Mesh(geometry, material);
    mesh.position.y = 0.4;
    stage.add(mesh);
    scene.add(stage);
  }
  cleanups.push(() => {
    geometry.dispose();
    material.dispose();
  });
  return {
    scene,
    geometry,
    gltf: { scene, scenes: [scene], animations: [] } as unknown as GLTF,
  };
};
const flush = async () => {
  for (let n = 0; n < 5; n++) await Promise.resolve();
};
const fixture = () => {
  const owner = new AbortController(),
    invalidate = vi.fn(),
    onError = vi.fn(),
    crops = createFarmCrops(
      {
        seeds: { seed: "apple", other: "corn" },
        models: { apple: reference, corn: reference },
      },
      { signal: owner.signal, invalidate, onError },
    );
  cleanups.push(() => owner.abort());
  return { crops, invalidate, onError, owner };
};

describe("native farm crop lifecycle and picking", () => {
  it("invalidates once when several planted species are already cached", async () => {
    vi.spyOn(media, "acquireModelMedia")
      .mockReturnValueOnce({
        resource: Promise.resolve(source().gltf),
        release: vi.fn(),
      })
      .mockReturnValueOnce({
        resource: Promise.resolve(source("corn").gltf),
        release: vi.fn(),
      });
    const { crops, invalidate } = fixture(),
      plots = [plot(), { ...plot(1), seedItemId: "other" }];
    crops.sync(plots);
    await flush();
    expect(plots.map(crops.status)).toEqual(["ready", "ready"]);
    expect(invalidate).toHaveBeenCalledTimes(1);
  });
  it("leases one planted species, retains authored stages and picks moved beds after instance buffers grow", async () => {
    const { gltf, geometry } = source(),
      release = vi.fn(),
      dispose = vi.spyOn(geometry, "dispose"),
      load = vi
        .spyOn(media, "acquireModelMedia")
        .mockReturnValue({ resource: Promise.resolve(gltf), release });
    const { crops } = fixture();
    const plots = Array.from({ length: 10 }, (_, i) => plot(i, (i % 4) + 1));
    crops.sync(plots);
    await flush();
    crops.render(plots, 10);
    crops.container.updateMatrixWorld(true);
    expect(load).toHaveBeenCalledTimes(1);
    expect(crops.status(plot())).toBe("ready");
    const at = farmPlotPosition(0, 10),
      ray = new Raycaster(new Vector3(at.x, 5, at.y), new Vector3(0, -1, 0));
    expect(crops.hit(ray)).toBe(0);
    // Expanding the grid moves existing beds: the old ray must not keep hitting a cached instance sphere.
    crops.render([plot(0, 1)], 20);
    crops.container.updateMatrixWorld(true);
    expect(crops.hit(ray)).toBeUndefined();
    const moved = farmPlotPosition(0, 20);
    ray.set(new Vector3(moved.x, 5, moved.y), new Vector3(0, -1, 0));
    expect(crops.hit(ray)).toBe(0);
    crops.sync([]);
    expect(release).toHaveBeenCalledTimes(1);
    expect(crops.container.children).toHaveLength(0);
    expect(dispose).not.toHaveBeenCalled();
  });
  it("does not resurrect a harvested plant when its shared load completes late", async () => {
    let resolve!: (gltf: GLTF) => void;
    const release = vi.fn();
    vi.spyOn(media, "acquireModelMedia").mockReturnValue({
      resource: new Promise((done) => {
        resolve = done;
      }),
      release,
    });
    const { crops, invalidate } = fixture();
    crops.sync([plot()]);
    expect(crops.status(plot())).toBe("loading");
    crops.sync([]);
    resolve(source().gltf);
    await flush();
    expect(crops.container.children).toHaveLength(0);
    expect(invalidate).not.toHaveBeenCalled();
    expect(release).toHaveBeenCalledTimes(1);
  });
  it("keeps failed plots usable, retries after a bounded delay, and releases a cancelled pending read once", async () => {
    const now = vi.spyOn(Date, "now").mockReturnValue(100_000),
      first = vi.fn(),
      second = vi.fn(),
      load = vi
        .spyOn(media, "acquireModelMedia")
        .mockReturnValueOnce({
          resource: Promise.reject(new Error("unavailable")),
          release: first,
        })
        .mockReturnValue({ resource: new Promise(() => {}), release: second });
    const { crops, onError, owner } = fixture();
    crops.sync([plot()]);
    await flush();
    expect(crops.status(plot())).toBe("unavailable");
    expect(onError).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
    crops.sync([plot()]);
    expect(load).toHaveBeenCalledTimes(1);
    now.mockReturnValue(130_001);
    crops.sync([plot()]);
    expect(load).toHaveBeenCalledTimes(2);
    owner.abort();
    crops.dispose();
    expect(second).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith("cancelQueued");
  });
  it("reports unmapped content rather than showing the wrong species", () => {
    const load = vi.spyOn(media, "acquireModelMedia");
    const { crops } = fixture(),
      unknown = { ...plot(), seedItemId: "new-seed" };
    crops.sync([unknown]);
    expect(crops.status(unknown)).toBe("unavailable");
    expect(crops.status({ ...unknown, seedItemId: null })).toBe("empty");
    expect(load).not.toHaveBeenCalled();
  });
});
