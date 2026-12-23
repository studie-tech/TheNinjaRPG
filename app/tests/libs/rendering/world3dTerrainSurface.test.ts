import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RedFormat,
  RepeatWrapping,
  Scene,
  Texture,
  Vector3,
} from "three";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { createFoundationShade } from "@/libs/rendering/world3d/foundationShade";
import * as textures from "@/libs/rendering/world3d/modelTextures";
import published from "@/libs/rendering/world3d/structures.json";
import {
  configureWorldTerrainSurface,
  createWorldTerrainSurface,
} from "@/libs/rendering/world3d/terrainSurface";
import { configureWorldWaterMaterial } from "@/libs/rendering/world3d/water";
import { deferred } from "../../setup/deferred";
import { compile } from "../../setup/standardShader";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

const fixture = (
  detailed?: () => boolean,
  contacts?: () => boolean,
  high?: () => boolean,
) => {
  const scene = new Scene(),
    owner = new AbortController(),
    source = new Texture<HTMLImageElement>(),
    release = vi.fn(),
    invalidate = vi.fn(),
    onError = vi.fn();
  const load = vi
    .spyOn(textures, "acquireModelTexture")
    .mockReturnValue({ resource: Promise.resolve(source), release });
  const surface = createWorldTerrainSurface({
    scene,
    detailed,
    high,
    contacts,
    signal: owner.signal,
    invalidate,
    onError,
  });
  cleanups.push(() => {
    owner.abort();
    source.dispose();
  });
  return { scene, owner, source, release, invalidate, onError, load, surface };
};

const receiver = (
  water = false,
  options?: Parameters<typeof configureWorldTerrainSurface>[1],
) => {
  const source = new MeshStandardMaterial(),
    geometry = new BoxGeometry(),
    root = new Group(),
    mesh = new Mesh(geometry, source);
  if (water) cleanups.push(configureWorldWaterMaterial(mesh));
  else configureWorldTerrainSurface(source, options);
  root.add(mesh);
  const release = configureWorldCloudMaterials(root);
  cleanups.push(() => {
    release();
    source.dispose();
    geometry.dispose();
  });
  const shader = compile(mesh.material);
  const render = (scene: Scene) =>
    mesh.material.onBeforeRender({} as never, scene, {} as never, geometry, mesh, root);
  return { source, mesh, shader, render };
};

it("loads on demand and shares one numerical sampler across a scene's sectors", async () => {
  const f = fixture(),
    first = receiver(),
    second = receiver();
  expect(f.load).not.toHaveBeenCalled();
  first.render(f.scene);
  second.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(first.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  await f.surface.ready();
  first.render(f.scene);
  second.render(f.scene);
  const sampler = first.shader.uniforms.worldTerrainSurface!.value as Texture;
  expect(sampler).not.toBe(f.source);
  expect(sampler.source).toBe(f.source.source);
  expect(sampler).toBe(second.shader.uniforms.worldTerrainSurface!.value);
  expect(sampler.colorSpace).toBe(NoColorSpace);
  expect(sampler.flipY).toBe(false);
  expect(sampler.wrapS).toBe(RepeatWrapping);
  expect(sampler.wrapT).toBe(RepeatWrapping);
  expect(first.shader.uniforms.worldTerrainDetail!.value).toBe(1);
  expect(f.invalidate).toHaveBeenCalledTimes(1);
  first.render(new Scene());
  expect(first.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  expect(first.shader.uniforms.worldTerrainSurface!.value).toBeNull();
  const dispose = vi.spyOn(sampler, "dispose"),
    sourceDispose = vi.spyOn(f.source, "dispose");
  f.owner.abort();
  f.surface.dispose();
  second.render(f.scene);
  expect(second.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  expect(dispose).toHaveBeenCalledTimes(1);
  expect(sourceDispose).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("shares the ground grain with the waterline and unbinds it on disposal", async () => {
  const f = fixture(),
    land = receiver(),
    water = receiver(true);
  land.render(f.scene);
  await f.surface.ready();
  land.render(f.scene);
  water.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(water.shader.uniforms.worldTerrainDetail!.value).toBe(1);
  expect(water.shader.uniforms.worldTerrainSurface!.value).toBe(
    land.shader.uniforms.worldTerrainSurface!.value,
  );
  f.owner.abort();
  water.render(f.scene);
  expect(water.shader.uniforms.worldTerrainSurface!.value).toBeNull();
});

it("keeps plain terrain available after failure and retries the immutable source on a later draw", async () => {
  vi.spyOn(performance, "now").mockReturnValue(1000);
  const f = fixture(),
    r = receiver();
  f.load.mockReturnValueOnce({
    resource: Promise.reject(new Error("Offline")),
    release: f.release,
  });
  r.render(f.scene);
  await f.surface.ready();
  for (let i = 0; i < 30; i++) r.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(1);
  expect(f.onError).toHaveBeenCalledTimes(1);
  expect(r.shader.uniforms.worldTerrainDetail!.value).toBe(0);
  expect(f.release).toHaveBeenCalledTimes(1);
  vi.spyOn(performance, "now").mockReturnValue(31001);
  r.render(f.scene);
  await f.surface.ready();
  r.render(f.scene);
  expect(f.load).toHaveBeenCalledTimes(2);
  expect(f.load.mock.calls[0]).toEqual(f.load.mock.calls[1]);
  expect(r.shader.uniforms.worldTerrainDetail!.value).toBe(1);
});

it("releases a pending surface without cloning or invalidating after cancellation", async () => {
  const f = fixture(),
    r = receiver(),
    pending = deferred<Texture<HTMLImageElement>>();
  f.load.mockReturnValueOnce({ resource: pending.promise, release: f.release });
  const clone = vi.spyOn(f.source, "clone");
  r.render(f.scene);
  f.owner.abort();
  pending.resolve(f.source);
  await f.surface.ready();
  expect(clone).not.toHaveBeenCalled();
  expect(f.invalidate).not.toHaveBeenCalled();
  expect(f.release).toHaveBeenCalledTimes(1);
});

it("composes surface and cloud shaders on the same terrain material", () => {
  const r = receiver();
  expect(r.mesh.material).not.toBe(r.source);
  expect(r.shader.vertexShader).toContain("vTerrainSurface");
  expect(r.shader.vertexShader).toContain("vWorldCloudPosition");
  expect(r.shader.fragmentShader).toContain("vTerrainSurface.z > 0.8");
  expect(r.shader.fragmentShader).toContain("texture2D(worldTerrainSurface");
  expect(r.shader.uniforms.worldCloudMask).toBeDefined();
  expect(r.shader.uniforms.worldTerrainSurface!.value).toBeNull();
  expect(r.mesh.material.customProgramCacheKey()).toContain("world-terrain-surface-v6");
});

it("keeps daylight tints on detailed grass and sand and preserves the cloud mask", () => {
  const land = receiver().shader.fragmentShader;
  const start = land.indexOf("if (worldSurfaceClose) {");
  const detail = land.slice(start, land.indexOf("if (vTransition.a", start));
  expect(detail).toContain("groundResponse.x =");
  expect(detail).toContain("groundResponse.y =");
  expect(land).toContain("groundResponse *= 1.0 - t");
  expect(land).toContain("reflectedLight.directDiffuse *= cloudLight");
  expect(land).toContain("worldSurfaceClose && groundResponse");
  expect(receiver(false, { roads: true }).shader.fragmentShader).not.toContain(
    "groundResponse",
  );
});

it("filters nearby ground and paving together and retains the distant High shadow footprint", () => {
  for (const roads of [false, true, "winter"] as const) {
    const { fragmentShader } = receiver(false, { roads }).shader;
    expect(fragmentShader).toContain("if (worldHigh && !isOrthographic)");
    const footprint = fragmentShader.indexOf("fwidth(vDirectionalShadowCoord[0].xy)");
    expect(footprint).toBeGreaterThan(0);
    expect(footprint).toBeLessThan(
      fragmentShader.indexOf("#include <clipping_planes_fragment>"),
    );
    if (roads === true)
      expect(footprint).toBeLessThan(fragmentShader.indexOf("discard;"));
    expect(fragmentShader).toContain(
      "max(directionalLightShadow.shadowRadius, terrainShadowRadius)",
    );
    expect(fragmentShader).toContain("!isOrthographic && vTerrainSurface.z > 0.99");
    expect(fragmentShader).toContain("return getShadow(depthMap,");
    const fastPath = fragmentShader.indexOf(
      "if (!worldSurfaceClose || lit == 0.0 || lit == 5.0)",
    );
    expect(fastPath).toBeGreaterThan(0);
    expect(fastPath).toBeLessThan(
      fragmentShader.indexOf("groundCross(depthMap, probe"),
    );
    expect(fragmentShader.match(/groundShadow\( directionalShadowMap/g)).toHaveLength(
      1,
    );
  }
});

it("casts short High contact shadows from the shared field into sunlight alone", () => {
  const shade = createFoundationShade([], new Vector3());
  if (!shade) throw new Error("Missing contact shade");
  cleanups.push(() => shade.texture.dispose());
  for (const roads of [false, "winter"] as const) {
    const { fragmentShader: fragment } = receiver(false, {
      roads,
      shade,
      ice: !roads,
    }).shader;
    const field = fragment.indexOf("texture2D(foundationShade");
    const lookup = fragment.indexOf("textureLod(foundationShade");
    const suns = fragment.indexOf("directionalLightShadow = directionalLightShadows");
    const dim = fragment.indexOf("directLight.color *= 1.0 - rootShadow");
    expect(field).toBeGreaterThan(0);
    expect(lookup).toBeGreaterThan(field);
    const gate = fragment.slice(field, lookup);
    expect(gate).toContain("worldGroundContacts");
    expect(gate).toContain(roads ? "vPaving > 1.0" : "vIceCell.z < 0.5");
    expect(gate).toContain("defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0");
    expect(gate).toContain(
      "worldHigh && worldSurfaceClose && receiveShadow && !isOrthographic",
    );
    expect(gate).toContain("vViewPosition.z");
    expect(gate).toContain("foundationBounds.zw");
    expect(fragment.match(/textureLod\(foundationShade/g)).toHaveLength(1);
    expect(suns).toBeGreaterThan(lookup);
    expect(dim).toBeGreaterThan(suns);
    expect(dim).toBeLessThan(fragment.indexOf("groundShadow( directionalShadowMap"));
  }
  for (const mesh of [receiver(), receiver(false, { roads: true, shade })]) {
    expect(mesh.shader.fragmentShader).not.toContain("rootShadow");
    expect(mesh.shader.fragmentShader).not.toContain("textureLod(foundationShade");
  }
});

it("switches the sunlit tips and sand ridges with High on a shared terrain material", async () => {
  let high = true;
  const f = fixture(
    () => true,
    undefined,
    () => high,
  );
  const land = receiver();
  land.render(f.scene);
  await f.surface.ready();
  const { fragmentShader, uniforms } = land.shader;
  const extra = fragmentShader.slice(
    fragmentShader.indexOf("float day = smoothstep(1.1,4.0,"),
  );
  expect(extra).toContain("vec2 cover = groundResponse * day");
  expect(extra).toContain("if (worldHigh)");
  expect(extra).not.toContain("texture2D(");
  expect(extra).toContain("reflectedLight.directDiffuse *= 1.0 + groundAccent");
  const accents = fragmentShader.match(/groundAccent = .*closeGround;/g);
  expect(accents).toHaveLength(2);
  expect(accents?.[0]).toMatch(/ridge .*strength \* crest/);
  expect(accents?.[1]).toMatch(/tips .*glade/);
  for (high of [true, false, true]) {
    land.render(f.scene);
    expect(uniforms.worldHigh?.value).toBe(high);
    expect(uniforms.worldSurfaceClose?.value).toBe(true);
  }
  expect(f.load).toHaveBeenCalledTimes(1);
});

it("keeps ground flecks inside the detailed pass and shares its three grain samples", () => {
  const land = receiver().shader.fragmentShader;
  const start = land.indexOf("if (worldSurfaceClose) {");
  const end = land.indexOf("if (vTransition.a", start);
  expect(start).toBeGreaterThan(0);
  expect(end).toBeGreaterThan(start);
  const detail = land.slice(start, end);
  expect(detail.match(/texture2D\(worldTerrainSurface/g)).toHaveLength(3);
  expect(detail.match(/if \(fineGround > 0.0\)/g)).toHaveLength(2);
  expect(detail).toContain("vec2 spacing = worldHigh ?");
  expect(detail).toContain("vec2 wind = worldHigh ?");
  expect(detail).toContain("groundAccent += rim * lip");
  const bank = detail.slice(detail.indexOf("float rubble = 0.0;"));
  expect(bank).toContain("groundPebbles(diffuseColor.rgb");
  expect(bank).not.toContain("fwidth(");
  expect(bank).not.toContain("texture2D(");
  expect(detail.match(/sin\(phase\)/g)).toHaveLength(1);
  const overhang = land.slice(
    land.indexOf("bool exposed = worldSurfaceClose"),
    land.indexOf("stoneFace = mix(stoneFace"),
  );
  expect(overhang).toContain("vTransition.b > 0.99 && vTransition.a < 0.01");
  expect(overhang).toContain("worldHigh && exposed && worldTerrainDetail > 0.0");
  expect(overhang).toContain("bool meadow = detailedLedge");
  expect(overhang).toContain("bool sandstone = detailedLedge");
  expect(overhang).toContain("bool ledgeRock = meadow || sandstone");
  expect(overhang.match(/bankSeed\(floor\(seam\)\)/g)).toHaveLength(1);
  expect(overhang).toContain("if (sandstone && detail > 0.0)");
  expect(overhang).toContain("if (meadow && detail > 0.0)");
  expect(overhang).not.toContain("texture2D");
  expect(receiver(false, { roads: true }).shader.fragmentShader).not.toContain(
    "fineGround",
  );
});

it("paints scenery contacts once at sector scale on the first enabled ground draw", () => {
  let enabled = false;
  const f = fixture(undefined, () => enabled);
  const shade = createFoundationShade([], new Vector3(117, 0, -49));
  if (!shade) throw new Error("Missing sector shade");
  cleanups.push(() => shade.texture.dispose());
  const land = receiver(false, { shade });
  const u = land.shader.uniforms;
  shade.addContact(-43, -30, 0, 1.4, 1.4, 3.8);
  shade.addContact(51, 42, 0, 0.6, 0.6);
  land.render(f.scene);
  expect(shade.texture.image.data).toBeNull();
  expect(u.foundationShade?.value).toBeNull();
  expect(u.worldGroundContacts?.value).toBe(false);

  enabled = true;
  land.render(f.scene);
  expect(u.foundationShade?.value).toBe(shade.texture);
  expect(u.foundationBounds?.value).toBe(shade.bounds);
  expect(shade.texture.format).toBe(RedFormat);
  const { data, width, height } = shade.texture.image;
  if (!data) throw new Error("Missing contact shade pixels");
  expect(data.byteLength).toBe(width * height);
  expect(data.byteLength).toBeLessThanOrEqual(320 * 320);
  const at = (x: number, z: number) => {
    const i = Math.floor((x - shade.bounds.x) * shade.bounds.z * width);
    const j = Math.floor((z - shade.bounds.y) * shade.bounds.w * height);
    return data[j * width + i];
  };
  expect(at(-43, -30)).toBeGreaterThan(140);
  // Beyond the trunk, both boughs and gaps should survive the sector cap.
  const crown = Array.from({ length: 24 }, (_, i) => {
    const angle = (i * Math.PI) / 12;
    return at(-43 + 2.75 * Math.cos(angle), -30 + 2.75 * Math.sin(angle)) ?? 0;
  });
  expect(Math.min(...crown)).toBeLessThan(12);
  expect(Math.max(...crown)).toBeGreaterThan(48);
  expect(at(51, 42)).toBeGreaterThan(100);
  expect(at(1, 0)).toBe(0);
  expect(data[0]).toBe(0);
  expect(data[data.length - 1]).toBe(0);

  const version = shade.texture.version;
  enabled = false;
  land.render(f.scene);
  expect(u.foundationShade?.value).toBeNull();
  enabled = true;
  land.render(f.scene);
  expect(shade.texture.image.data).toBe(data);
  expect(shade.texture.version).toBe(version);
});

it("leaves a bare sector free of contact textures", () => {
  const f = fixture();
  const shade = createFoundationShade([], new Vector3());
  if (!shade) throw new Error("Missing sector shade");
  cleanups.push(() => shade.texture.dispose());
  const land = receiver(false, { shade });
  land.render(f.scene);
  expect(land.shader.uniforms.worldGroundContacts?.value).toBe(false);
  expect(land.shader.uniforms.foundationShade?.value).toBeNull();
  expect(shade.texture.image.data).toBeNull();
});

it("shares the night control and packed light with paths, gates spill by material detail and excludes ice", () => {
  let detailed = true;
  const f = fixture(() => detailed);
  const shade = createFoundationShade([
    {
      definition: published.structures["akikaze/academy"],
      point: { x: 5, y: 0, z: -2 },
      yaw: 0,
      structureIds: ["academy"],
    },
  ]);
  if (!shade) throw new Error("Missing foundation pixels");
  cleanups.push(() => shade.texture.dispose());
  const paths = receiver(false, { roads: true, shade });
  const snow = receiver(false, { roads: "winter", shade });
  const land = receiver(false, { ice: true, shade });
  for (const item of [land, paths, snow]) {
    item.render(f.scene);
    const u = item.shader.uniforms;
    expect(u.foundationShade?.value).toBe(shade.texture);
    expect(u.foundationLight).toBe(shade.light);
    expect(u.foundationWinter).toBe(shade.winterLight);
    expect(u.worldSurfaceClose?.value).toBe(true);
  }
  expect(land.shader.fragmentShader).not.toContain("pavingSlope");
  expect(paths.shader.fragmentShader).not.toContain("terrainSlope");
  expect(snow.shader.fragmentShader).toContain("worldGroundContacts && vPaving > 1.0");
  expect(land.shader.fragmentShader).toContain("mat3(viewMatrix) * terrainSlope");
  expect(paths.shader.fragmentShader).toContain(
    "worldTerrainDetail > 0.0 && vPaving > 0.5",
  );
  expect(paths.shader.fragmentShader).toContain(
    "vec3(pavingSlope.x, 0.0, pavingSlope.y)",
  );
  expect(land.shader.fragmentShader).toContain("worldSurfaceClose && vIceCell.z < 0.5");
  expect(paths.shader.fragmentShader).toContain(
    "worldSurfaceClose && foundationLight > 0.0 && vPaving > 0.5",
  );
  detailed = false;
  shade.light.value = 0.82;
  for (const item of [land, paths, snow]) {
    item.render(f.scene);
    expect(item.shader.uniforms.worldSurfaceClose?.value).toBe(false);
    expect(item.shader.uniforms.foundationLight?.value).toBe(0.82);
  }
});

it("keeps snowy paving opaque and reuses the ground grain for the snow", () => {
  const dry = receiver(false, { roads: true });
  const snow = receiver(false, { roads: "winter" });
  expect(snow.source.customProgramCacheKey()).not.toBe(
    dry.source.customProgramCacheKey(),
  );
  const fragment = snow.shader.fragmentShader;
  expect(fragment).not.toContain("discard;");
  expect(fragment).toContain("pavingSlope *= 1.0 - powder");
  const land = receiver().shader.fragmentShader;
  for (const sample of [
    "vTerrainSurface.xy / 8.0",
    "ground / 26.0",
    "ground / 1.65",
    "vec3 snowTone = mix(",
  ]) {
    expect(fragment).toContain(sample);
    expect(land).toContain(sample);
  }
  expect(fragment.match(/texture2D\(worldTerrainSurface,/g)).toHaveLength(3);
  expect(
    dry.shader.fragmentShader.match(/texture2D\(worldTerrainSurface,/g),
  ).toHaveLength(2);
  expect(dry.shader.fragmentShader).toContain("discard;");
});
