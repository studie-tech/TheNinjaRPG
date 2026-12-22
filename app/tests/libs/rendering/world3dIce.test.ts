import { afterEach, expect, it, vi } from "bun:test";
import {
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  ShaderLib,
  Texture,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import * as textures from "@/libs/rendering/world3d/modelTextures";
import { buildWorldTerrain, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import {
  createWorldTerrainMesh,
  visibleWorldIce,
} from "@/libs/rendering/world3d/terrainMesh";
import {
  createWorldTerrainSurface,
  type WorldIceReflection,
} from "@/libs/rendering/world3d/terrainSurface";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

const lake = (kind: "ice" | "ocean" | "snow" | "mixed", coast = false) => {
  const size = coast ? 3 : kind === "mixed" ? 2 : 1;
  const surface = kind === "mixed" ? "ocean" : kind;
  const grid = createHexGrid(40, size, size, { x: 0, y: 0 }).map((tile) => {
    const key = !coast || (tile.row === 1 && tile.col === 1) ? surface : "snow";
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(key);
    tile.level = 0.5;
    tile.terrace = key === "ocean" ? -2 : 0;
    tile.frozen = key === "ocean" && (kind !== "mixed" || tile.col === 1);
    return tile;
  });
  const data = buildWorldTerrain(grid),
    terrain = createWorldTerrainMesh(data);
  const name = surface === "ocean" ? "world-water" : "world-terrain";
  const mesh = terrain.container.getObjectByName(name);
  if (!(mesh instanceof Mesh) || !(mesh.material instanceof MeshStandardMaterial))
    throw new Error("Missing terrain material");
  cleanups.push(terrain.dispose);
  const material: MeshStandardMaterial = mesh.material;
  return { data, terrain, mesh, material };
};

it("uses three bytes per vertex to trace the six banks without introducing any ice triangles", () => {
  const frozen = lake("ocean", true),
    sheet = lake("ice", true);
  expect(frozen.data.water.tileIndices).toHaveLength(4);
  for (const f of [frozen, sheet]) {
    expect(f.data.ice).toHaveLength(1);
    expect(f.data.ice[0]?.banks).toBe(63);
    const cell = f.mesh.geometry.getAttribute("iceCell");
    expect(cell.array).toBeInstanceOf(Int8Array);
    expect(cell.array.byteLength).toBe(
      3 * f.mesh.geometry.getAttribute("position").count,
    );
    const { tile, water } = f.data.ice[0]!;
    const pass = water ? f.data.water : f.data.solid;
    for (const [i, owner] of pass.tileIndices.entries()) {
      for (let j = 3 * i; j < 3 * i + 3; j++) {
        expect(cell.getZ(j)).toBe(owner === tile ? 64 : 0);
        const x = cell.getX(j) / 126,
          z = cell.getY(j) / 126;
        expect(
          Math.max(Math.abs(z), Math.abs(x) + Math.abs(z) / 2),
        ).toBeLessThanOrEqual(1);
      }
    }
  }
  expect(lake("ocean").data.ice[0]?.banks).toBe(0);
  expect(lake("ice").data.ice[0]?.banks).toBe(0);
  expect(lake("snow").mesh.geometry.hasAttribute("iceCell")).toBe(false);
});

it("measures the thaw line on the ice without treating it as a bank on the water", () => {
  const { mesh } = lake("mixed");
  const live = mesh.geometry.getAttribute("waterLive");
  const shore = mesh.geometry.getAttribute("waterShore");
  const colour = mesh.geometry.getAttribute("color");
  let hasRim = false,
    hasInterior = false,
    hasOpenWater = false;
  for (let i = 0; i < live.count; i++) {
    // The melt band samples the same basin as its liquid neighbour.
    if (live.getX(i) || shore.getX(i) === 0) {
      expect(colour.getX(i)).toBe(colour.getX(0));
      expect(colour.getY(i)).toBe(colour.getY(0));
      expect(colour.getZ(i)).toBe(colour.getZ(0));
    }
    if (live.getX(i)) {
      hasOpenWater = true;
      expect(shore.getX(i)).toBe(1);
    } else {
      hasRim ||= shore.getX(i) === 0;
      hasInterior ||= shore.getX(i) === 1;
    }
  }
  expect(hasOpenWater && hasRim && hasInterior).toBe(true);
});

it("selects visible ice in world coordinates and ignores hidden, distant or submerged surfaces", () => {
  const f = lake("ocean"),
    scene = new Scene(),
    camera = new PerspectiveCamera(50, 1, 0.1, 50);
  const tile = f.data.tiles[0]!,
    centre = worldGroundPoint(tile, tile.width);
  scene.add(f.terrain.container);
  f.terrain.container.position.set(13, 1.5, -8);
  scene.updateMatrixWorld(true);
  camera.position.set(centre.x + 13, 5, centre.z + 1);
  camera.lookAt(centre.x + 13, 1.5, centre.z - 8);
  expect(visibleWorldIce(scene, camera)?.height).toBeCloseTo(1.5 - 0.18);
  f.terrain.container.visible = false;
  expect(visibleWorldIce(scene, camera)).toBeUndefined();
  f.terrain.container.visible = true;
  f.mesh.layers.set(1);
  expect(visibleWorldIce(scene, camera)).toBeUndefined();
  f.mesh.layers.set(0);
  camera.position.x += 120;
  expect(visibleWorldIce(scene, camera)).toBeUndefined();
  camera.position.x -= 120;
  camera.position.y = 0;
  expect(visibleWorldIce(scene, camera)).toBeUndefined();
  camera.position.y = 5;
  f.terrain.dispose();
  expect(visibleWorldIce(scene, camera)).toBeUndefined();
});

it("shares the grain and reflection inputs across solid ice, frozen seas and partial thaws", async () => {
  const scene = new Scene(),
    camera = new PerspectiveCamera(),
    owner = new AbortController();
  const mirror = new Texture(),
    matrix = new Matrix4().makeTranslation(0.5, 0.5, 0),
    source = new Texture<HTMLImageElement>();
  const load = vi
    .spyOn(textures, "acquireModelTexture")
    .mockReturnValue({ resource: Promise.resolve(source), release: vi.fn() });
  let reflection: WorldIceReflection | undefined,
    detailed = false,
    high = false;
  const surface = createWorldTerrainSurface({
    scene,
    signal: owner.signal,
    invalidate: vi.fn(),
    onError: vi.fn(),
    detailed: () => detailed,
    high: () => high,
    reflection: () => reflection,
  });
  cleanups.push(() => {
    owner.abort();
    source.dispose();
    mirror.dispose();
  });
  for (const kind of ["ice", "ocean", "mixed"] as const) {
    const f = lake(kind);
    scene.add(f.terrain.container);
    const shader = {
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
      uniforms: {} as Record<string, { value: unknown }>,
    };
    f.material.onBeforeCompile(
      shader as Parameters<typeof f.material.onBeforeCompile>[0],
      {} as never,
    );
    const draw = () =>
      f.material.onBeforeRender(
        {} as never,
        scene,
        camera,
        f.mesh.geometry,
        f.mesh,
        new Group(),
      );
    expect(shader.vertexShader).toContain("attribute vec3 iceCell");
    expect(shader.fragmentShader).toContain("iceBankDistance()");
    expect(shader.fragmentShader.match(/uniform bool worldHigh;/g)).toHaveLength(1);
    expect(shader.fragmentShader).toContain("if (worldHigh && detail > 0.0)");
    expect(shader.fragmentShader).toContain("if (worldHigh && worldSurfaceClose)");
    expect(shader.fragmentShader).toContain("worldIceMatrix * vec4(vIcePosition, 1.0)");
    expect(shader.fragmentShader).toContain("worldCloudLight()");
    // The seams reuse the same grain and bank seeds as the submerged shoreline.
    expect(shader.fragmentShader.match(/vec3 bankSeed\(/g)).toHaveLength(1);
    expect(
      shader.fragmentShader.match(/uniform sampler2D worldTerrainSurface/g),
    ).toHaveLength(1);
    expect(shader.fragmentShader.match(/texture2D\(worldIceReflection/g)).toHaveLength(
      1,
    );
    // Absorb warm light beneath the ice before mixing the linear lake
    // reflection. The open-water side keeps its own reflection response.
    const attenuation = shader.fragmentShader.indexOf("float depth = (1.0 - iceFrost)");
    const mirrorRead = shader.fragmentShader.indexOf("texture2D(worldIceReflection");
    expect(attenuation).toBeGreaterThan(0);
    expect(attenuation).toBeLessThan(mirrorRead);
    const glints = shader.fragmentShader.slice(mirrorRead);
    expect(glints).toContain("mirror.g - mirror.b");
    // A red sunset must still reflect as sky. Its alpha masks the amber
    // boost without suppressing the ordinary Fresnel reflection.
    expect(glints.indexOf("warm *= reflection.a")).toBeGreaterThan(
      glints.indexOf("mirror.g - mirror.b"),
    );
    expect(glints.indexOf("warm *= reflection.a")).toBeLessThan(
      glints.indexOf("mix(strength,0.74,warm)"),
    );
    // Both material presets share the nearby fracture pattern. Only detailed
    // ice samples the fine grain and displaces the submerged pebbles.
    expect(shader.fragmentShader).toContain("iceFissures(p, grain.xy) * seams");
    expect(shader.fragmentShader).toContain(
      "float detail = worldSurfaceClose ? seams : 0.0",
    );
    expect(
      shader.fragmentShader.match(/texture2D\(worldTerrainSurface, p \/ 0.83/g),
    ).toHaveLength(1);
    // Two scales of refracted stones reuse the grain and cell hash.
    const stones = shader.fragmentShader.slice(
      shader.fragmentShader.indexOf("vec3 iceStones("),
      shader.fragmentShader.indexOf("vec3 iceColour("),
    );
    expect(stones).toContain("bankSeed(");
    expect(stones).not.toContain("texture");
    expect(shader.fragmentShader.match(/stones = iceStones\(/g)).toHaveLength(2);
    // The shore attribute belongs to solid banks and wave motion to mixed water.
    // An entirely frozen sea has neither input.
    expect(shader.fragmentShader.includes("vBank.")).toBe(kind === "ice");
    expect(shader.fragmentShader.includes("vWaterShore")).toBe(kind === "mixed");
    // The melt band must blend the normal and reflection on the same
    // current, leaving fully frozen material programs independent of it.
    for (const expression of [
      "float sheet = 1.0 - liquid",
      "iceDistortion = mix(iceDistortion, current",
      "mix(basin, diffuseColor.rgb, sheet)",
      "vec3(-slope.x, 0.0, -slope.y) * liquid",
    ]) {
      expect(shader.fragmentShader.includes(expression)).toBe(kind === "mixed");
    }
    expect(
      shader.fragmentShader.includes(
        "bool detailedThaw = worldHigh && worldSurfaceClose",
      ),
    ).toBe(kind === "mixed");
    expect(!!shader.uniforms.worldWaterMotion).toBe(kind === "mixed");
    detailed = false;
    draw();
    await surface.ready();
    expect(shader.uniforms.worldIceReflection?.value).toBeNull();
    expect(shader.uniforms.worldSurfaceClose?.value).toBe(false);
    detailed = true;
    high = true;
    reflection = {
      opacity: 0.68,
      height: kind === "ice" ? 0 : -0.18,
      texture: mirror,
      matrix,
    };
    draw();
    expect(shader.uniforms.worldSurfaceClose?.value).toBe(true);
    expect(shader.uniforms.worldHigh?.value).toBe(true);
    expect(shader.uniforms.worldIceOpacity?.value).toBe(0.68);
    expect(shader.uniforms.worldIceReflection?.value).toBe(mirror);
    expect(shader.uniforms.worldIceMatrix?.value).toEqual(matrix);
    expect(shader.uniforms.worldIceHeight?.value).toBe(reflection.height);
    high = false;
    draw();
    expect(shader.uniforms.worldHigh?.value).toBe(false);
    expect(shader.uniforms.worldSurfaceClose?.value).toBe(true);
    detailed = false;
    draw();
    expect(shader.uniforms.worldSurfaceClose?.value).toBe(false);
    expect(shader.uniforms.worldIceReflection?.value).toBe(mirror);
    reflection = undefined;
    draw();
    expect(shader.uniforms.worldIceOpacity?.value).toBe(0);
    expect(shader.uniforms.worldIceReflection?.value).toBeNull();
  }
  expect(load).toHaveBeenCalledTimes(1);
});

it("fades grazing ice through the sky reflection and keeps the sheet bright underfoot", () => {
  const f = lake("ice");
  const scene = new Scene(),
    camera = new PerspectiveCamera(50, 16 / 9, 0.05, 250);
  const p = f.data.ice[0]!;
  scene.add(f.terrain.container);
  scene.updateMatrixWorld(true);
  const strength = (z: number, height: number) => {
    camera.position.set(p.x, p.y + height, p.z + z);
    camera.lookAt(p.x, p.y, p.z);
    return visibleWorldIce(scene, camera)?.opacity ?? 0;
  };
  expect(strength(70, 0.25)).toBe(0);
  expect(strength(10, 0.1)).toBe(0);
  expect(strength(0.2, 0.4)).toBe(1);
  expect(strength(2, 2)).toBe(1);
  let previous = 0,
    partial = 0,
    maximumStep = 0;
  for (let i = 0; i < 500; i++) {
    const current = strength(12 - i * 0.02, 2);
    maximumStep = Math.max(maximumStep, Math.abs(current - previous));
    if (current > 0 && current < 1) partial++;
    previous = current;
  }
  expect(partial).toBeGreaterThan(40);
  expect(maximumStep).toBeLessThan(0.04);
});
