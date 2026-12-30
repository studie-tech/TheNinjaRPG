import { afterEach, expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Scene,
  Texture,
  Vector3,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { getVillageRoadLayout } from "@/libs/rendering/villageLandscape";
import { configureWorldFoliage } from "@/libs/rendering/world3d/foliage";
import {
  createUndergrowth,
  createVergeShelter,
} from "@/libs/rendering/world3d/groundCover";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import * as textures from "@/libs/rendering/world3d/modelTextures";
import { acquirePlant } from "@/libs/rendering/world3d/plantGeometry";
import { sectorGroundPoint, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import { createWorldTerrainSurface } from "@/libs/rendering/world3d/terrainSurface";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { compile } from "../../setup/standardShader";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
  vi.restoreAllMocks();
});

const tree = (name: string, compact = false) => {
  const geometry = new BoxGeometry(2, 6, 2),
    material = new MeshStandardMaterial({ vertexColors: true });
  geometry.setAttribute(
    "color",
    new BufferAttribute(
      new Uint8Array(geometry.getAttribute("position").count * 3),
      3,
      true,
    ),
  );
  const source = new Group();
  source.add(new Mesh(geometry, material));
  const batch = instanceWorldModel(
    source,
    [new Matrix4(), new Matrix4().makeTranslation(48, 0, 0)],
    16,
    0.018,
    compact,
  );
  cleanups.push(() => {
    batch.dispose();
    geometry.dispose();
    material.dispose();
  });
  const meshes = batch.container.children.filter(
    (mesh): mesh is InstancedMesh => mesh.visible && mesh instanceof InstancedMesh,
  );
  const first = meshes[0];
  if (!first || !(first.material instanceof MeshStandardMaterial))
    throw new Error("Missing foliage material");
  const colour: MeshStandardMaterial = first.material;
  const key = colour.customProgramCacheKey();
  configureWorldFoliage(batch.container, name);
  return { batch, geometry, material, meshes, first, colour, key };
};

it("shares the crown treatment across cells and preserves wind, camera clearance and shadow geometry", () => {
  for (const compact of [false, true]) {
    const f = tree("tree.snow.pine-2cdc6d5dca", compact);
    expect(f.meshes).toHaveLength(2);
    expect(f.colour.stencilWrite).toBeFalse();
    for (const mesh of f.meshes) {
      expect(mesh.geometry).toBe(f.geometry);
      expect(mesh.material).toBe(f.colour);
      expect(compile(mesh.customDepthMaterial!).uniforms.worldNeedles).toBeUndefined();
      expect(
        compile(mesh.customDistanceMaterial!).uniforms.worldNeedles,
      ).toBeUndefined();
    }
    const shader = compile(f.colour);
    expect(shader.uniforms.worldNeedles?.value).toBe(true);
    expect(shader.uniforms.worldPineSnow?.value).toBe(true);
    expect(shader.uniforms.worldShrub?.value).toBe(false);
    expect(shader.uniforms.worldWindBase).toBeDefined();
    expect(shader.uniforms.worldViewTarget).toBeDefined();
    expect(shader.uniforms.worldCloudMask).toBeDefined();
    expect(shader.vertexShader).toContain("position - worldWindBase");
    expect(
      shader.fragmentShader.match(/uniform sampler2D worldTerrainSurface;/g),
    ).toHaveLength(1);
    expect(compile(f.material).uniforms.worldNeedles).toBeUndefined();
    expect(f.colour.customProgramCacheKey()).not.toBe(f.key);
  }
});

it("limits the material to woody models and keeps non-woody decoration unchanged", () => {
  const cedar = compile(tree("woodland.cedar-test").colour);
  expect(cedar.uniforms.worldNeedles?.value).toBeTrue();
  expect(cedar.uniforms.worldPineSnow?.value).toBeFalse();
  const shader = cedar.fragmentShader;
  expect(shader).toContain("bool cedar = worldNeedles && !worldPineSnow");
  expect(shader).toContain("bool cedarSpray = cedar && vSpray.y > 0.");
  // The opaque program can shade the packed buds without sampling a mask.
  expect(shader).not.toContain("#define WORLD_LEAF_EDGES");
  const tint = shader.slice(
    shader.indexOf("if (cedarSpray)"),
    shader.indexOf("float cover = white"),
  );
  expect(tint).toContain("needleTip");
  expect(tint).not.toMatch(/discard|texture2D/);
  const grain = shader.slice(
    shader.indexOf("vec2 patchUv"),
    shader.indexOf("if (!cedar)"),
  );
  expect(grain.match(/texture2D\(/g)).toHaveLength(1);
  expect(
    compile(tree("tree.desert.palm.leaning-test").colour).uniforms.worldPalm?.value,
  ).toBeTrue();
  expect(compile(tree("woodland.oak-test").colour).uniforms.worldNeedles?.value).toBe(
    false,
  );
  expect(compile(tree("camp.bush-snow").colour).uniforms.worldShrub?.value).toBe(true);
  for (const name of [
    "ground-detail.grass-test",
    "ground-detail.desert-sprig-test",
    "woodland.fence-test",
    "camp.lantern-post",
  ]) {
    const f = tree(name);
    expect(f.colour.customProgramCacheKey()).toBe(f.key);
    expect(compile(f.colour).uniforms.worldShrub).toBeUndefined();
  }
});

it("uses the scene's single grain sampler and live material settings across multiple trees", async () => {
  const scene = new Scene(),
    owner = new AbortController(),
    source = new Texture<HTMLImageElement>(),
    camera = new PerspectiveCamera();
  const load = vi
    .spyOn(textures, "acquireModelTexture")
    .mockReturnValue({ resource: Promise.resolve(source), release: vi.fn() });
  let detailed = false;
  let high = false;
  const surface = createWorldTerrainSurface({
    scene,
    signal: owner.signal,
    detailed: () => detailed,
    high: () => high,
    invalidate: vi.fn(),
    onError: vi.fn(),
  });
  cleanups.push(() => {
    owner.abort();
    source.dispose();
  });
  for (const [profile, cutout] of [
    ["tree.snow.pine", true],
    ["woodland.cedar-cool", true],
    ["camp.bush-snow", false],
    ["tree.desert.palm-dry", true],
    ["woodland.oak-green", true],
    ["woodland.golden-tree-warm", true],
  ] as const) {
    const f = tree(profile);
    const plain = f.colour.customProgramCacheKey();
    const depth = f.first.customDepthMaterial!;
    const opaque = depth.customProgramCacheKey();
    scene.add(f.batch.container);
    const shader = compile(f.colour);
    const render = () =>
      f.colour.onBeforeRender(
        {} as never,
        scene,
        camera,
        f.geometry,
        f.first,
        new Group(),
      );
    detailed = false;
    render();
    expect(shader.uniforms.worldSurfaceClose?.value).toBe(false);
    expect(shader.uniforms.worldSpeakerDepth?.value).toBe(0);
    camera.userData.speakerDepth = 2.04;
    render();
    const closeup = compile(f.colour);
    expect(closeup.fragmentShader.includes("#define WORLD_SPEAKER_FADE")).toBe(cutout);
    expect(closeup.fragmentShader).not.toContain("#define WORLD_LEAF_EDGES");
    expect(closeup.uniforms.worldSpeakerDepth?.value).toBe(cutout ? 2.04 : 0);
    const barkClip =
      "bark && worldSpeakerDepth > 0. && vViewPosition.z < worldSpeakerDepth";
    if (cutout) expect(closeup.fragmentShader).toContain(barkClip);
    expect(depth.customProgramCacheKey()).toBe(opaque);
    expect(compile(depth).fragmentShader).not.toContain("worldSpeakerDepth");
    const closeupVersion = f.colour.version;
    camera.userData.worldReflection = true;
    render();
    expect(closeup.uniforms.worldSpeakerDepth?.value).toBe(0);
    expect(f.colour.version).toBe(closeupVersion);
    camera.userData.worldReflection = false;
    camera.userData.speakerDepth = 2.08;
    render();
    expect(f.colour.version).toBe(closeupVersion);
    camera.userData.speakerDepth = 0;
    render();
    expect(f.colour.customProgramCacheKey()).toBe(plain);
    expect(compile(f.colour).fragmentShader).not.toContain(
      "#define WORLD_SPEAKER_FADE",
    );
    await surface.ready();
    detailed = true;
    render();
    expect(shader.uniforms.worldSurfaceClose?.value).toBe(true);
    expect(shader.uniforms.worldTerrainDetail?.value).toBe(1);
    const leaves = compile(f.colour).fragmentShader;
    expect(leaves.includes("#define WORLD_LEAF_EDGES")).toBe(cutout);
    if (cutout) {
      expect(leaves).toContain("!bark && worldViewTarget.w > 0.");
      expect(leaves).toContain("max(.75, worldSpeakerDepth)");
      expect(leaves).toContain(barkClip);
      const version = f.colour.version;
      camera.userData.speakerDepth = 2.04;
      render();
      expect(shader.uniforms.worldSpeakerDepth?.value).toBe(2.04);
      expect(f.colour.version).toBe(version);
      camera.userData.speakerDepth = 0;
      render();
      expect(shader.uniforms.worldSpeakerDepth?.value).toBe(0);
      expect(compile(depth).fragmentShader).not.toContain("worldViewTarget");
    }
    // Transmitted sunlight shares the shadowed direct sample. It must still
    // pass through the cloud mask and never reach opaque or depth programs.
    const transmission = leaves.indexOf("directDiffuse += directLight.color");
    expect(transmission >= 0).toBe(cutout);
    const canopyLight = leaves.indexOf("reflectedLight.directDiffuse *=");
    expect(leaves.includes("!isOrthographic && day > 0.")).toBe(cutout);
    if (cutout) {
      expect(transmission).toBeGreaterThan(
        leaves.indexOf("#include <lights_fragment_begin>"),
      );
      expect(transmission).toBeLessThan(leaves.indexOf("directDiffuse *= cloudLight"));
      expect(leaves).toContain("worldHigh && !bark && !worldPineSnow");
      if (profile === "woodland.cedar-cool") {
        expect(leaves).toContain("float tip = cedarSpray ?");
        // Transmitted light on the thin upper branches must be occluded by
        // other trees and clouds at the same time as the branch itself.
        const sunlight = leaves.indexOf(
          "directDiffuse += directLight.color * rimLight",
        );
        expect(sunlight).toBeGreaterThan(canopyLight);
        expect(sunlight).toBeLessThan(leaves.indexOf("directDiffuse *= cloudLight"));
        const crest = leaves.slice(leaves.indexOf("float crest ="), canopyLight);
        expect(crest).toContain("upper *");
        expect(crest).toContain("fleck");
        expect(crest).not.toMatch(/texture|vViewPosition|viewMatrix/);
        // Only the distance from the outline can cut the spray. The folds
        // inside the bough share its opaque surface.
        const rim = leaves.slice(
          leaves.indexOf("float span = rim - needleTip"),
          leaves.indexOf("normal = normalize(normal + plantUp * (leaf"),
        );
        expect(rim).toContain("needleTip / max(");
        expect(rim).toContain("fwidth(edge)");
        expect(rim).toContain("fwidth(needleTip) + fwidth(span)");
        expect(rim).not.toMatch(/texture|vViewPosition|viewMatrix/);
        expect(rim.match(/discard/g)).toHaveLength(1);
        expect(rim).toContain("if (edge < gap*cut*fringe) discard;");
        expect(rim).toContain("if (worldHigh && !worldPineSnow)");
      }
      if (profile === "woodland.oak-green") {
        // Overlapping leaves share the light already shadowed by the sun.
        // Keep their exposure anchored to the branch through wind and zoom.
        const crown = leaves.slice(
          leaves.indexOf("float crownLight"),
          leaves.indexOf("else if (worldPalm && !bark"),
        );
        expect(crown).toContain("crownLight = smoothstep");
        expect(crown).toContain("vSpray");
        expect(crown).not.toMatch(/texture|vViewPosition|viewMatrix/);
        const light = leaves.slice(
          leaves.indexOf("#include <lights_fragment_begin>"),
          canopyLight,
        );
        expect(light).toContain("float rim = crownLight");
        expect(light).toContain("crest*sunward");
        expect(light).not.toContain("texture");
      }
      if (profile === "tree.desert.palm-dry") {
        // Slots in the fronds narrow towards the tip and fade with distance.
        // Scars use the grain already read for bark and stay in trunk space.
        const frond = leaves.slice(
          leaves.indexOf("else if (worldPalm && !bark && vSpray.y"),
          leaves.indexOf("else if (worldPalm && !bark)"),
        );
        expect(frond).toContain("float gap = worldHigh ?");
        expect(frond).toContain("fwidth(row)");
        expect(frond.match(/discard/g)).toHaveLength(1);
        expect(frond).not.toContain("texture");
        const bark = leaves.slice(
          leaves.indexOf("if (worldPalm && vSpray.x"),
          leaves.indexOf("vec2 patchUv"),
        );
        expect(bark).toContain("fwidth(axis)");
        expect(bark).toContain("float bevel");
        expect(bark).not.toMatch(/texture|discard|vViewPosition/);
      }
      // Keep sunlit leaf tips on the same shadow sample. The cutout follows
      // the twig without fetching a texture or rotating with the camera.
      const tips = leaves.lastIndexOf("if (sprayLeaf)", transmission);
      expect(tips).toBeGreaterThan(leaves.indexOf("#include <lights_fragment_begin>"));
      const shape = leaves.slice(
        leaves.indexOf("if (sprayLeaf)"),
        leaves.indexOf("else if (worldPalm && !bark"),
      );
      expect(shape).toContain("vSpray");
      expect(shape).toContain("discard");
      expect(shape).not.toMatch(/texture|viewMatrix|vViewPosition/);
      // Canopy light includes the transmitted sun and respects cloud shadows.
      expect(canopyLight).toBeGreaterThan(transmission);
      expect(canopyLight).toBeLessThan(leaves.indexOf("directDiffuse *= cloudLight"));
    }
    expect(shader.fragmentShader).not.toContain("directDiffuse += directLight.color");
    expect(f.colour.customProgramCacheKey() !== plain).toBe(cutout);
    const canopy =
      profile === "woodland.oak-green" || profile === "woodland.golden-tree-warm";
    expect(depth.customProgramCacheKey() !== opaque).toBe(canopy);
    const caster = compile(depth);
    expect(caster.fragmentShader.includes("vCrownLight")).toBe(canopy);
    expect(caster.fragmentShader).not.toContain("directDiffuse += directLight.color");
    expect(caster.vertexShader.includes("color.r > color.g * 1.35")).toBe(canopy);
    const version = f.colour.version;
    const depthVersion = depth.version;
    const detailProgram = f.colour.customProgramCacheKey();
    expect(shader.uniforms.worldHigh?.value).toBeFalse();
    high = true;
    render();
    expect(shader.uniforms.worldHigh?.value).toBeTrue();
    expect(f.colour.customProgramCacheKey()).toBe(detailProgram);
    expect(caster.uniforms.worldHigh).toBeUndefined();
    high = false;
    expect(f.colour.version).toBe(version);
    expect(depth.version).toBe(depthVersion);
    detailed = false;
    render();
    expect(f.colour.customProgramCacheKey()).toBe(plain);
    expect(depth.customProgramCacheKey()).toBe(opaque);
    expect(compile(depth).vertexShader).not.toContain("vCrownLight");
    expect(compile(f.colour).fragmentShader).not.toContain("#define WORLD_LEAF_EDGES");
  }
  expect(load).toHaveBeenCalledTimes(1);
});

it("keeps grass folds in the detailed colour pass and preserves the wind and shadow programs", async () => {
  const scene = new Scene(),
    owner = new AbortController(),
    texture = new Texture<HTMLImageElement>();
  vi.spyOn(textures, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(texture),
    release: vi.fn(),
  });
  let detailed = false;
  createWorldTerrainSurface({
    scene,
    signal: owner.signal,
    detailed: () => detailed,
    high: () => detailed,
    contacts: () => detailed,
    invalidate: vi.fn(),
    onError: vi.fn(),
  });
  cleanups.push(() => {
    owner.abort();
    texture.dispose();
  });
  for (const name of ["grass", "dry-grass"]) {
    const profile = `ground-detail.${name}-fixture`;
    const plant = acquirePlant(profile, 0.97, false);
    if (!plant) throw new Error("Missing grass");
    cleanups.push(plant.release);
    const source = (await plant.resource).scene;
    const batch = instanceWorldModel(source, [new Matrix4()], 16, 0.11, true, true);
    cleanups.push(batch.dispose);
    configureWorldFoliage(batch.container, profile);
    const mesh = batch.container.children.find(
      (part) => part.visible && part instanceof InstancedMesh,
    );
    if (
      !(mesh instanceof InstancedMesh) ||
      !(mesh.material instanceof MeshStandardMaterial)
    )
      throw new Error("Missing grass material");
    const blade = source.geometry.getAttribute("grassBlade");
    expect(blade.normalized).toBeTrue();
    expect(blade.array.byteLength).toBe(
      2 * source.geometry.getAttribute("position").count,
    );
    const material = mesh.material;
    const draw = () =>
      material.onBeforeRender(
        {} as never,
        scene,
        new PerspectiveCamera(),
        source.geometry,
        mesh,
        new Group(),
      );
    draw();
    const plain = compile(material),
      key = material.customProgramCacheKey();
    expect(plain.vertexShader).not.toContain("grassBlade");
    detailed = true;
    draw();
    const rich = compile(material);
    expect(material.customProgramCacheKey()).not.toBe(key);
    expect(rich.vertexShader).toContain("grassBlade");
    expect(rich.vertexShader).toContain("worldHigh ? closePlant");
    expect(rich.vertexShader.includes("vec3 straw")).toBe(name === "dry-grass");
    expect(rich.fragmentShader).toContain("fwidth");
    expect(rich.uniforms.worldGroundContacts?.value).toBeTrue();
    expect(rich.uniforms.worldHigh?.value).toBeTrue();
    expect(plain.uniforms.worldGroundContacts).toBeUndefined();
    expect(rich.fragmentShader.match(/discard/g)).toEqual(
      plain.fragmentShader.match(/discard/g),
    );
    expect(rich.uniforms.worldWindBase).toBeDefined();
    expect(compile(mesh.customDepthMaterial!).vertexShader).not.toContain("grassBlade");
    detailed = false;
    draw();
    expect(material.customProgramCacheKey()).toBe(key);
    expect(compile(material).vertexShader).toBe(plain.vertexShader);
    expect(compile(material).fragmentShader).toBe(plain.fragmentShader);
  }
});

it("cups only the flower rims on High, including clumps sharing the stone pass", async () => {
  const scene = new Scene(),
    owner = new AbortController(),
    texture = new Texture<HTMLImageElement>();
  vi.spyOn(textures, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(texture),
    release: vi.fn(),
  });
  let high = false;
  const surface = createWorldTerrainSurface({
    scene,
    signal: owner.signal,
    detailed: () => true,
    high: () => high,
    invalidate: vi.fn(),
    onError: vi.fn(),
  });
  cleanups.push(() => {
    owner.abort();
    texture.dispose();
  });
  for (const [name, petals] of [
    ["pebbles", 36],
    ["flowers", 75],
    ["desert-sprig", 16],
    ["dry-twigs", 30],
  ] as const) {
    const profile = `ground-detail.${name}-fixture`;
    const plant = acquirePlant(profile, 0.63, false);
    if (!plant) throw new Error("Missing flower patch");
    cleanups.push(plant.release);
    const source = (await plant.resource).scene;
    const offsets = source.geometry.getAttribute("petalOffset");
    const positions = source.geometry.getAttribute("position");
    expect(offsets.array.byteLength).toBe(positions.count * 2);
    let rims = 0;
    for (let i = 0; i < positions.count; i++) {
      const r = Math.hypot(offsets.getX(i), offsets.getY(i)) / 800;
      if (!r) continue;
      expect(positions.getY(i)).toBeGreaterThan(0);
      expect(r).toBeLessThan(0.16);
      rims++;
    }
    expect(rims).toBe(petals);
    const batch = instanceWorldModel(
      source,
      [new Matrix4()],
      16,
      name === "pebbles" ? 0 : 0.11,
      true,
      true,
    );
    cleanups.push(batch.dispose);
    configureWorldFoliage(batch.container, profile);
    const mesh = batch.container.children.find(
      (part) => part.visible && part instanceof InstancedMesh,
    );
    if (
      !(mesh instanceof InstancedMesh) ||
      !(mesh.material instanceof MeshStandardMaterial)
    )
      throw new Error("Missing flower material");
    const material = mesh.material;
    const draw = () =>
      material.onBeforeRender(
        {} as never,
        scene,
        new PerspectiveCamera(),
        source.geometry,
        mesh,
        new Group(),
      );
    draw();
    expect(compile(material).vertexShader).not.toContain("petalOffset");
    high = true;
    draw();
    const key = material.customProgramCacheKey();
    expect(compile(material).vertexShader).toContain("petalOffset");
    if (name === "pebbles") {
      await surface.ready();
      draw();
      expect(material.customProgramCacheKey()).not.toBe(key);
      expect(compile(material).vertexShader).toContain("stoneLayer");
    } else {
      expect(compile(mesh.customDepthMaterial!).vertexShader).not.toContain(
        "petalOffset",
      );
    }
    high = false;
    draw();
    expect(compile(material).vertexShader).not.toContain("petalOffset");
  }
});

it("tints dry grass but preserves the sprig petals in the wind pass", () => {
  const grass = compile(tree("ground-detail.dry-grass-test", true).colour);
  const sprig = compile(tree("ground-detail.desert-sprig-test", true).colour);
  expect(grass.vertexShader).toContain("vec3 straw");
  expect(sprig.vertexShader).not.toContain("vec3 straw");
  for (const shader of [grass, sprig]) {
    expect(shader.uniforms.worldWindBase).toBeDefined();
    expect(shader.uniforms.worldNeedles).toBeUndefined();
  }
});

it.each([
  "tree.desert.palm-dry",
  "tree.desert.palm.young-dry",
  "tree.desert.palm.leaning-dry",
  "woodland.cedar-cool",
  "tree.snow.pine-cool",
  "woodland.oak-green",
  "woodland.golden-tree-warm",
])(
  "partitions %s by distance and preserves wind, shadow and picking geometry",
  (profile) => {
    const geometry = new BoxGeometry(3, 6, 3).translate(0, 3, 0);
    geometry.setAttribute(
      "color",
      new BufferAttribute(
        new Uint8Array(geometry.getAttribute("position").count * 3),
        3,
        true,
      ),
    );
    const material = new MeshStandardMaterial({ vertexColors: true });
    const template = new Group();
    template.add(new Mesh(geometry, material));
    const plant = acquirePlant(profile, 6.42, true);
    if (plant) cleanups.push(plant.release);
    const distant = plant?.distant?.();
    if (!distant) throw new Error("Missing distant tree");
    const release = vi.spyOn(distant, "dispose");
    const batch = instanceWorldModel(
      template,
      [new Matrix4(), new Matrix4().makeTranslation(0, 0, -40)],
      16,
      0.018,
      true,
      false,
      distant,
    );
    cleanups.push(() => {
      batch.dispose();
      geometry.dispose();
      material.dispose();
    });
    batch.container.position.x = 30;
    batch.container.updateMatrixWorld(true);
    configureWorldFoliage(batch.container, profile);
    const meshes = batch.container.children.filter(
      (m): m is InstancedMesh => m instanceof InstancedMesh,
    );
    const far = meshes.find((m) => m.geometry === distant),
      near = meshes.find((m) => m.geometry === geometry && m.visible && !m.castShadow),
      shadow = meshes.find((m) => m.castShadow && m.visible);
    if (!far || !near || !shadow || !(far.material instanceof MeshStandardMaterial))
      throw new Error("Missing tree batch");
    expect(distant.getAttribute("position").count / 3).toBeLessThan(260);
    expect(compile(far.material).uniforms.worldWindBase).toBeDefined();
    const camera = new PerspectiveCamera(49, 1, 0.1, 180);
    camera.position.set(30, 3, 5);
    camera.updateMatrixWorld(true);
    batch.updateCulling(camera, camera, 20);
    expect(near.count).toBe(1);
    expect(far.count).toBe(1);
    expect(far.instanceMatrix.array[14]).toBe(-40);
    expect(shadow.count).toBe(2);
    expect(shadow.geometry).toBe(geometry);
    for (const mesh of meshes.filter((m) => !m.visible))
      expect(mesh.geometry).toBe(geometry);
    // The full canopy returns only after moving back through the band.
    const move = (z: number) => {
      camera.position.z = z;
      camera.updateMatrixWorld(true);
      batch.updateCulling(camera, camera, 44);
      expect(near.count + far.count).toBe(2);
      expect(shadow.count).toBe(2);
      return far.count;
    };
    expect(move(6)).toBe(1);
    expect(move(5)).toBe(1);
    // A second pass starts at the same projection with its own distance history.
    batch.updateCulling(camera.clone(), camera, 44);
    expect(far.count).toBe(0);
    expect(move(5)).toBe(1);
    expect(move(3.4)).toBe(0);
    expect(move(5)).toBe(0);
    batch.updateCulling(camera, camera, 58);
    expect(near.count).toBe(2);
    expect(far.count).toBe(0);
    batch.updateCulling(camera, camera, 20);
    expect(near.count + far.count).toBe(2);
    // The sun still sees both stems when the viewer steps back. A mirror
    // must not replace the primary camera's shadow selection.
    const sun = camera.clone();
    camera.position.z = 50;
    camera.updateMatrixWorld(true);
    batch.updateCulling(camera, sun, 58);
    expect(shadow.count).toBe(2);
    expect(shadow.geometry).toBe(distant);
    const mirror = sun.clone();
    mirror.userData.worldReflection = true;
    batch.updateCulling(mirror, sun, 58);
    expect(shadow.geometry).toBe(distant);
    expect(near.count).toBe(1);
    expect(far.count).toBe(1);
    batch.updateCulling(sun, sun, 58);
    expect(shadow.geometry).toBe(geometry);
    expect(near.count).toBe(2);
    const map = new OrthographicCamera(-12, 12, 12, -12, 0.1, 180);
    map.position.set(30, 3, 5);
    map.updateMatrixWorld(true);
    // 20 px/m lies between the sparse and dense scenery thresholds.
    batch.updateCulling(map, sun, 20, 480);
    expect(far.count).toBe(2);
    expect(near.count).toBe(0);
    expect(shadow.geometry).toBe(distant);
    batch.updateCulling(map, sun, 58, 480);
    expect(near.count).toBe(2);
    expect(shadow.geometry).toBe(geometry);
    batch.updateCulling(map, sun, 20, 480);
    map.zoom = 1.4;
    map.updateProjectionMatrix();
    batch.updateCulling(map, sun, 20, 480);
    expect(far.count).toBe(2);
    map.zoom = 1.6;
    map.updateProjectionMatrix();
    batch.updateCulling(map, sun, 20, 480);
    expect(near.count).toBe(2);
    batch.dispose();
    expect(release).toHaveBeenCalledTimes(1);
  },
);

it.each([
  "tree.desert.palm-dry",
  "tree.desert.palm.young-dry",
  "tree.desert.palm.leaning-dry",
  "woodland.oak-green",
  "woodland.golden-tree-warm",
])(
  "keeps %s grounded at both distances within a single tree batch",
  async (profile) => {
    const tree = acquirePlant(profile, 6, false);
    if (!tree?.distant) throw new Error("Missing tree level");
    const palm = profile.startsWith("tree.desert.palm");
    const near = (await tree.resource).scene;
    const far = tree.distant();
    cleanups.push(() => {
      tree.release();
      far.dispose();
    });
    expect(near.children).toHaveLength(0);
    expect(near.material.vertexColors).toBeTrue();
    for (const [part, limit, vertices] of [
      [near.geometry, palm ? 580 : 1280, palm ? 475 : 1580],
      [far, palm ? 60 : 190, palm ? 72 : 134],
    ] as const) {
      const position = part.getAttribute("position");
      expect(position.count).toBeLessThanOrEqual(vertices);
      expect(part.getAttribute("color").count).toBe(position.count);
      expect(part.getAttribute("normal").array.every(Number.isFinite)).toBeTrue();
      if (!part.index) throw new Error("Missing tree indices");
      expect(part.index.count / 3).toBeLessThanOrEqual(limit);
      expect(Math.max(...part.index.array)).toBeLessThan(position.count);
      part.computeBoundingBox();
      expect(part.boundingBox?.min.y).toBeLessThanOrEqual(0);
    }
    // A triangle belongs wholly to the painted detail or to the solid mesh.
    const uv = near.geometry.getAttribute("uv");
    expect(uv.count).toBe(near.geometry.getAttribute("position").count);
    expect(uv.array.byteLength).toBe(uv.count * 2);
    expect(uv.normalized).toBeTrue();
    expect(far.hasAttribute("uv")).toBeFalse();
    const triangles = near.geometry.index?.array;
    if (!triangles) throw new Error("Missing tree indices");
    const colour = near.geometry.getAttribute("color");
    const painted = (index: number) =>
      uv.getY(index) === 0
        ? "core"
        : palm && colour.getX(index) > 1.35 * colour.getY(index)
          ? "trunk"
          : "leaf";
    let detail = 0,
      trunk = 0,
      split = 0;
    for (let i = 0; i < triangles.length; i += 3) {
      const a = painted(triangles[i]!);
      const b = painted(triangles[i + 1]!);
      const c = painted(triangles[i + 2]!);
      if (a !== b || b !== c) split++;
      if (a === "leaf") detail++;
      if (a === "trunk") trunk++;
    }
    expect(detail).toBeGreaterThan(0);
    expect(detail).toBeLessThanOrEqual(palm ? 424 : 828);
    if (palm) {
      expect(trunk).toBeGreaterThan(0);
      expect(trunk).toBeLessThanOrEqual(140);
      // The end of every midrib stays on the silhouette during a level change.
      const close = near.geometry.getAttribute("position");
      const distant = far.getAttribute("position");
      const outline = Array.from({ length: distant.count }, (_, i) =>
        new Vector3().fromBufferAttribute(distant, i),
      );
      let tips = 0,
        lowestTip = Infinity,
        lowestLeaf = Infinity;
      for (let i = 0; i < uv.count; i++) {
        if (painted(i) !== "leaf") continue;
        lowestLeaf = Math.min(lowestLeaf, close.getY(i));
        if (uv.getX(i) === 1 && uv.getY(i) === 1) {
          expect(outline).toContainEqual(new Vector3().fromBufferAttribute(close, i));
          lowestTip = Math.min(lowestTip, close.getY(i));
          tips++;
        }
      }
      expect(tips).toBeGreaterThan(0);
      // The broad sides of a frond stay above its shared clearance envelope.
      expect(lowestLeaf).toBe(lowestTip);
    }
    expect(split).toBe(0);
    const front = near.geometry.boundingBox,
      back = far.boundingBox;
    if (!front || !back) throw new Error("Missing tree bounds");
    expect(front.max.y).toBeGreaterThan(profile.includes(".young-") ? 3 : 5);
    expect(Math.abs(front.max.y - back.max.y)).toBeLessThan(0.1);
    // A leaning palm must keep its offset crown at the distance transition.
    for (const key of ["x", "z"] as const) {
      expect(Math.abs(front.min[key] - back.min[key])).toBeLessThan(0.25);
      expect(Math.abs(front.max[key] - back.max[key])).toBeLessThan(0.25);
    }
  },
);

it("keeps cactus paint on the batched colour pass and follows the live surface setting", async () => {
  const plant = acquirePlant("cactus.saguaro-dry", 2.4, false);
  if (!plant) throw new Error("Missing cactus");
  cleanups.push(plant.release);
  const source = (await plant.resource).scene;
  const batch = instanceWorldModel(source, [new Matrix4()], 16, undefined, true);
  const scene = new Scene(),
    owner = new AbortController();
  const texture = new Texture<HTMLImageElement>();
  vi.spyOn(textures, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(texture),
    release: vi.fn(),
  });
  let detailed = false,
    high = false;
  const surface = createWorldTerrainSurface({
    scene,
    signal: owner.signal,
    detailed: () => detailed,
    high: () => high,
    invalidate: vi.fn(),
    onError: vi.fn(),
  });
  cleanups.push(() => {
    owner.abort();
    batch.dispose();
    texture.dispose();
  });
  scene.add(batch.container);
  const first = batch.container.children.find(
    (part) => part.visible && part instanceof InstancedMesh,
  );
  if (
    !(first instanceof InstancedMesh) ||
    !(first.material instanceof MeshStandardMaterial)
  )
    throw new Error("Missing cactus material");
  const material = first.material;
  const shader = compile(material);
  expect(shader.uniforms.worldCloudMask).toBeDefined();
  expect(shader.uniforms.worldWindBase).toBeUndefined();
  const relief = shader.fragmentShader.indexOf("worldSurfaceClose && vCactus.y");
  expect(relief).toBeGreaterThan(
    shader.fragmentShader.indexOf("#include <normal_fragment_maps>"),
  );
  expect(relief).toBeLessThan(
    shader.fragmentShader.indexOf("#include <lights_fragment_begin>"),
  );
  expect(shader.fragmentShader.match(/texture2D\(worldTerrainSurface,/g)).toHaveLength(
    1,
  );
  const render = () =>
    material.onBeforeRender(
      {} as never,
      scene,
      new PerspectiveCamera(),
      first.geometry,
      first,
      new Group(),
    );
  render();
  expect(shader.uniforms.worldSurfaceClose?.value).toBeFalse();
  await surface.ready();
  detailed = true;
  render();
  expect(shader.uniforms.worldSurfaceClose?.value).toBeTrue();
  expect(shader.uniforms.worldTerrainDetail?.value).toBe(1);
  expect(shader.uniforms.worldHigh?.value).toBeFalse();
  high = true;
  render();
  expect(shader.uniforms.worldHigh?.value).toBeTrue();
});

it.each([
  ["cactus.saguaro-dry", 511, 2.85],
  ["cactus.barrel-dry", 261, 1.3],
  ["cactus.cluster-dry", 619, 1.3],
] as const)(
  "keeps %s in one grounded, indexed batch",
  async (profile, budget, minHeight) => {
    const plant = acquirePlant(profile, minHeight, false);
    if (!plant) throw new Error("Missing cactus");
    cleanups.push(plant.release);
    const mesh = (await plant.resource).scene;
    expect(mesh.children).toHaveLength(0);
    expect(mesh.material.vertexColors).toBeTrue();
    const geometry = mesh.geometry;
    if (!geometry.index) throw new Error("Missing cactus indices");
    expect(geometry.index.count / 3).toBeLessThanOrEqual(budget);
    expect(Math.max(...geometry.index.array)).toBeLessThan(
      geometry.getAttribute("position").count,
    );
    const uv = geometry.getAttribute("uv");
    expect(uv.count).toBe(geometry.getAttribute("position").count);
    expect(uv.array.byteLength).toBe(uv.count * 2);
    expect(uv.normalized).toBeTrue();
    // A needle or petal cannot interpolate through the painted rib rows.
    const ids = geometry.index.array;
    let painted = 0,
      split = 0;
    for (let i = 0; i < ids.length; i += 3) {
      const a = uv.getY(ids[i]!) > 0;
      const b = uv.getY(ids[i + 1]!) > 0;
      const c = uv.getY(ids[i + 2]!) > 0;
      if (a !== b || b !== c) split++;
      if (a) painted++;
    }
    expect(split).toBe(0);
    expect(painted).toBeGreaterThan(0);
    expect(painted).toBeLessThan(ids.length / 3);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.y).toBeLessThanOrEqual(0);
    expect(geometry.boundingBox?.max.y).toBeGreaterThan(minHeight);
    expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBeTrue();
  },
);

it("roots the saguaro's two blooms in the main crown and the taller arm", async () => {
  const plant = acquirePlant("cactus.saguaro-dry", 2.4, false);
  if (!plant) throw new Error("Missing cactus");
  cleanups.push(plant.release);
  const { geometry } = (await plant.resource).scene;
  const position = geometry.getAttribute("position");
  const colour = geometry.getAttribute("color");
  expect(position.count).toBeLessThanOrEqual(350);
  for (const [x, y, z] of [
    [-0.065, 2.891, 0],
    [0.629, 2.36, 0.104],
  ] as const) {
    // At least one petal vertex enters the cap. The tips clear the cap
    // and spread far enough to stay visible in profile.
    let attached = false,
      tip = false;
    for (let i = 0; i < position.count; i++) {
      if (colour.getX(i) < 0.4 || colour.getY(i) > 0.2) continue;
      const r = Math.hypot(position.getX(i) - x, position.getZ(i) - z);
      const h = position.getY(i) - y;
      if (r < 0.06 && h < 0 && h > -0.08) attached = true;
      if (r > 0.08 && r < 0.3 && h > 0.052 && h < 0.25) tip = true;
    }
    expect(attached && tip).toBeTrue();
  }
});

it.each(["tree.snow.pine-test", "woodland.cedar-test"])(
  "keeps %s sprays closed under back-face culling and aligned across levels",
  async (id) => {
    const tree = acquirePlant(id, 6.42, true);
    if (!tree?.distant) throw new Error("Missing conifer levels");
    const near = (await tree.resource).scene.geometry,
      far = tree.distant();
    cleanups.push(() => {
      tree.release();
      far.dispose();
    });
    if (!near.index || !far.index) throw new Error("Missing tree indices");
    expect(near.index.count / 3).toBeLessThanOrEqual(1224);
    expect(near.getAttribute("position").count).toBeLessThanOrEqual(774);
    expect(far.index.count / 3).toBeLessThanOrEqual(192);
    expect(far.getAttribute("position").count).toBeLessThanOrEqual(132);
    near.computeBoundingBox();
    far.computeBoundingBox();
    const a = near.boundingBox,
      b = far.boundingBox;
    if (!a || !b) throw new Error("Missing tree bounds");
    for (const axis of ["x", "z"] as const) {
      expect(Math.abs(a.min[axis] - b.min[axis])).toBeLessThan(0.25);
      expect(Math.abs(a.max[axis] - b.max[axis])).toBeLessThan(0.25);
    }

    // Only the branches have spray UVs. Opposite faces must wind around
    // the same rim in opposite directions, even in the notches at the tips.
    const positions = near.getAttribute("position"),
      uv = near.getAttribute("uv");
    const ids = near.index.array;
    const colour = near.getAttribute("color");
    let folded = 0,
      tips = 0,
      broken = 0,
      pairs = 0;
    for (let i = 0; i < ids.length; i += 6) {
      if (!uv.getX(ids[i]!)) continue;
      pairs++;
      // The centre-to-tip and centre-to-rim weights must agree on both
      // sides of each shared edge to keep the solid spine intact.
      const tip = ids[i + 1]!;
      if (colour.getX(tip) > 0) tips++;
      if (
        colour.getX(tip) > colour.getY(tip) ||
        tip !== ids[i + 5] ||
        ids[i + 2] !== ids[i + 4]
      )
        broken++;
      for (const offset of [0, 3]) {
        const hub = ids[i + offset]!,
          p = ids[i + offset + 1]!,
          q = ids[i + offset + 2]!;
        const normalY =
          (positions.getZ(p) - positions.getZ(hub)) *
            (positions.getX(q) - positions.getX(hub)) -
          (positions.getX(p) - positions.getX(hub)) *
            (positions.getZ(q) - positions.getZ(hub));
        if (offset === 0 ? normalY <= 0 : normalY >= 0) folded++;
      }
    }
    expect(tips).toBeGreaterThan(0);
    expect(tips).toBeLessThan(pairs);
    expect(broken).toBe(0);
    expect(folded).toBe(0);
  },
);

it("grounds both pine detail levels at the same height and keeps winter foliage within the tree budget", async () => {
  const tree = acquirePlant("tree.snow.pine-test", 6.42, true);
  const shrub = acquirePlant("woodland.flower-bush-test", 1.95, true);
  if (!tree?.distant || !shrub) throw new Error("Missing winter foliage");
  const near = (await tree.resource).scene,
    berries = (await shrub.resource).scene;
  const far = tree.distant();
  cleanups.push(() => {
    tree.release();
    shrub.release();
    far.dispose();
  });
  for (const [part, limit] of [
    [near.geometry, 1250],
    [far, 192],
    [berries.geometry, 475],
  ] as const) {
    const count = part.index?.count ?? 0;
    expect(count).toBeGreaterThan(0);
    expect(count / 3).toBeLessThanOrEqual(limit);
    expect(part.getAttribute("normal").array.every(Number.isFinite)).toBeTrue();
    expect(part.getAttribute("position").array.every(Number.isFinite)).toBeTrue();
    expect(Math.max(...(part.index?.array ?? []))).toBeLessThan(
      part.getAttribute("position").count,
    );
    part.computeBoundingBox();
    expect(part.boundingBox?.min.y).toBeLessThanOrEqual(0);
  }
  const spray = near.geometry.getAttribute("uv");
  expect(spray.count).toBe(near.geometry.getAttribute("position").count);
  expect(spray.array.byteLength).toBe(spray.count * 2);
  expect(spray.normalized).toBeTrue();
  expect(Math.max(...spray.array)).toBeGreaterThan(240);
  expect(far.hasAttribute("uv")).toBeFalse();
  expect(near.geometry.boundingBox?.max.y).toBeCloseTo(6.42);
  expect(far.boundingBox?.max.y).toBeCloseTo(6.42);
  expect(near.geometry.getAttribute("position").count).toBeLessThan(800);
  expect(berries.geometry.boundingBox?.max.y).toBeLessThan(1.22);
  expect(berries.geometry.boundingBox?.max.y).toBeGreaterThan(0.9);
  expect(berries.geometry.getAttribute("position").count).toBeLessThanOrEqual(420);
});

it("keeps the flower and shrub profiles grounded, indexed and owned by the sector", async () => {
  for (const [id, max] of [
    ["camp.bush-desert", 240],
    ["camp.bush-snow", 240],
    ["camp.bush-ground", 240],
    ["ground-detail.flowers-fixture", 125],
  ] as const) {
    const plant = acquirePlant(id, 1, false);
    if (!plant) throw new Error("Missing verge profile");
    const { scene } = await plant.resource;
    const { geometry, material } = scene;
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.y).toBeLessThanOrEqual(0);
    expect(geometry.boundingBox?.max.y).toBeLessThan(0.86);
    expect((geometry.index?.count ?? Infinity) / 3).toBeLessThanOrEqual(max);
    expect(geometry.getAttribute("position").count).toBeLessThan(290);
    expect(plant.distant).toBeUndefined();
    const clean = vi.spyOn(geometry, "dispose"),
      release = vi.spyOn(material, "dispose");
    plant.release();
    expect(clean).toHaveBeenCalledTimes(1);
    expect(release).toHaveBeenCalledTimes(1);
  }
  expect(acquirePlant("woodland.flower-bush-test", 1, false)).toBeUndefined();
  expect(acquirePlant("camp.lantern-post", 1, true)).toBeUndefined();
});

it("shares the ground grain across regional stones and leaves the basic program intact", async () => {
  const scene = new Scene(),
    owner = new AbortController();
  const texture = new Texture<HTMLImageElement>();
  const load = vi.spyOn(textures, "acquireModelTexture").mockReturnValue({
    resource: Promise.resolve(texture),
    release: vi.fn(),
  });
  let detailed = false;
  const surface = createWorldTerrainSurface({
    scene,
    signal: owner.signal,
    detailed: () => detailed,
    invalidate: vi.fn(),
    onError: vi.fn(),
  });
  cleanups.push(() => {
    owner.abort();
    texture.dispose();
  });
  for (const prefix of ["", "sand-", "snow-"]) {
    const profile = `ground-detail.${prefix}pebbles-fixture`;
    const plant = acquirePlant(profile, 0.457, false);
    if (!plant) throw new Error("Missing verge stones");
    cleanups.push(plant.release);
    const source = (await plant.resource).scene;
    const batch = instanceWorldModel(
      source,
      [new Matrix4()],
      16,
      undefined,
      true,
      true,
    );
    cleanups.push(batch.dispose);
    const first = batch.container.children.find(
      (part) => part.visible && part instanceof InstancedMesh,
    );
    if (
      !(first instanceof InstancedMesh) ||
      !(first.material instanceof MeshStandardMaterial)
    )
      throw new Error("Missing stone material");
    const material = first.material;
    const basic = compile(material),
      key = material.customProgramCacheKey();
    configureWorldFoliage(batch.container, profile);
    const render = () =>
      material.onBeforeRender(
        {} as never,
        scene,
        new PerspectiveCamera(),
        first.geometry,
        first,
        new Group(),
      );
    render();
    expect(compile(material).fragmentShader).toBe(basic.fragmentShader);
    await surface.ready();
    detailed = true;
    render();
    const painted = compile(material);
    expect(material.customProgramCacheKey()).not.toBe(key);
    expect(painted.vertexShader).toContain("stoneLayer");
    expect(painted.uniforms.stoneSnow?.value).toBe(prefix === "snow-");
    expect(painted.uniforms.stoneSand?.value).toBe(prefix === "sand-");
    expect(painted.uniforms.worldCloudMask).toBeDefined();
    expect(painted.uniforms.worldTerrainSurface?.value).toBeInstanceOf(Texture);
    expect(material.stencilWrite).toBeTrue();
    detailed = false;
    render();
    expect(material.customProgramCacheKey()).toBe(key);
    expect(compile(material).vertexShader).toBe(basic.vertexShader);
    expect(compile(material).fragmentShader).toBe(basic.fragmentShader);
  }
  // Rigid rocks carry painted vertex colours in both meshes. They keep
  // their ordinary depth ordering and need no additional vertex attribute.
  const rock = tree("rock.grey-test", true);
  const render = () =>
    rock.colour.onBeforeRender(
      {} as never,
      scene,
      new PerspectiveCamera(),
      rock.geometry,
      rock.first,
      new Group(),
    );
  render();
  expect(rock.colour.customProgramCacheKey()).toBe(rock.key);
  detailed = true;
  render();
  const shader = compile(rock.colour);
  expect(shader.vertexShader).not.toContain("stoneLayer");
  expect(shader.vertexShader).toContain("vStone = vec4(position *");
  expect(shader.fragmentShader).toContain("#define WORLD_BOULDER");
  expect(shader.uniforms.worldTerrainSurface?.value).toBeInstanceOf(Texture);
  expect(rock.colour.stencilWrite).toBeFalse();
  expect(rock.material.onBeforeCompile).not.toBe(rock.colour.onBeforeCompile);
  detailed = false;
  render();
  expect(rock.colour.customProgramCacheKey()).toBe(rock.key);
  expect(load).toHaveBeenCalledTimes(1);
});

it("anchors small verge stones to a trunk or an exposed step without filling the path", () => {
  const grid = createHexGrid(40, 6, 6, { x: 0, y: 0 }).map((tile) => {
    tile.zone = "wilderness";
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("ground");
    tile.terrace = 0;
    return tile;
  });
  const tile = grid.getHex({ col: 2, row: 2 })!;
  const centre = worldGroundPoint(tile, tile.width);
  const plan = {
    sector: 226,
    sites: [],
    walls: new Set<string>(),
    anchors: [],
    roads: getVillageRoadLayout(grid, new Set()),
  };
  const id = "ground-detail.pebbles-test";
  const root = new Matrix4().makeTranslation(centre.x, 0, centre.z + 1.12);
  const plain = createUndergrowth(id, grid, plan, 58)!;
  expect(plain.shoots(root)).toEqual([]);
  const trunk = new Matrix4().makeTranslation(centre.x, 0, centre.z + 0.18);
  const lookup = createVergeShelter(
    grid,
    new Map([["woodland.cedar-test", { matrices: [trunk] }]]),
  );
  const woodland = createUndergrowth(id, grid, plan, 58, lookup)!;
  const shots = woodland.shoots(root);
  expect(shots).toHaveLength(1);
  expect(woodland.shoots(root)).toEqual(shots);
  tile.terrace = 1;
  const ledge = plain.shoots(root);
  expect(ledge).toHaveLength(1);
  expect(ledge[0]?.elements[13]).toBeGreaterThan(0);
  for (const stone of [...shots, ...ledge]) {
    const m = stone.elements;
    const reach = stone.getMaxScaleOnAxis() * 0.72;
    expect(Math.hypot(m[12] - centre.x, m[14] - centre.z) - reach).toBeGreaterThan(
      0.74,
    );
    expect(grid.pointToHex(sectorGroundPoint({ x: m[12], z: m[14] }, tile.width))).toBe(
      tile,
    );
  }
  const grass = createUndergrowth("ground-detail.grass-wild", grid, plan, 58)!;
  const fringe = grass.shoots(root);
  tile.terrace = 0;
  const field = grass.shoots(root);
  expect(fringe.length).toBeGreaterThan(field.length);
  expect(fringe.length).toBeLessThanOrEqual(grass.capacity);
  expect(grass.shoots(root)).toEqual(field);
  tile.terrace = 1;
  tile.blocked = true;
  expect(woodland.shoots(root)).toEqual([]);
});

it("keeps verge satellites clear of every cactus without moving other shoots", () => {
  const grid = createHexGrid(40, 6, 6, { x: 0, y: 0 }).map((tile) => {
    tile.zone = "wilderness";
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get("dessert");
    tile.terrace = 0;
    return tile;
  });
  const tile = grid.getHex({ col: 2, row: 2 })!;
  const centre = worldGroundPoint(tile, tile.width);
  const at = (x: number, z: number) =>
    new Matrix4().makeTranslation(centre.x + x, 0, centre.z + z);
  const plan = {
    sector: 90,
    sites: [],
    walls: new Set<string>(),
    anchors: [],
    roads: getVillageRoadLayout(grid, new Set()),
  };
  const saguaro = at(1, 0);
  const cluster = at(1, -0.75);
  const undergrowth = (profile: string, other?: Matrix4) => {
    const groups = new Map([
      ["cactus.saguaro", { matrices: other ? [other] : [] }],
      ["cactus.cluster", { matrices: [cluster] }],
    ]);
    const shelter = createVergeShelter(grid, groups);
    return createUndergrowth(`ground-detail.${profile}-test`, grid, plan, 58, shelter)!;
  };
  const cover = undergrowth("sand-pebbles", saguaro);
  const clear = cover.shoots(at(-1, 0));
  expect(clear).toHaveLength(1);
  for (const stone of [...clear, ...cover.shoots(at(-1, 1))]) {
    const position = new Vector3().setFromMatrixPosition(stone);
    for (const cactus of [saguaro, cluster]) {
      const root = new Vector3().setFromMatrixPosition(cactus);
      expect(position.distanceTo(root)).toBeGreaterThanOrEqual(
        0.29 + 0.72 * stone.getMaxScaleOnAxis(),
      );
    }
  }
  const patch = at(-1, 0);
  const twigs = undergrowth("dry-twigs").shoots(patch);
  expect(twigs).toHaveLength(2);
  expect(undergrowth("dry-twigs", at(0.5, -0.5)).shoots(patch)).toEqual(twigs.slice(1));
});

it("keeps the regional verge stones inside a single grounded cover batch", async () => {
  for (const prefix of ["", "sand-", "snow-"]) {
    const patch = acquirePlant(`ground-detail.${prefix}pebbles-fixture`, 0.457, false);
    if (!patch) throw new Error("Missing verge stones");
    cleanups.push(patch.release);
    const { geometry } = (await patch.resource).scene;
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    if (!box) throw new Error("Missing stone bounds");
    expect(box.min.y).toBeLessThan(0);
    expect(box.max.y).toBeLessThanOrEqual(0.457);
    expect(Math.max(-box.min.x, box.max.x)).toBeLessThan(0.75);
    expect(Math.max(-box.min.z, box.max.z)).toBeLessThan(0.5);
    const layers = geometry.getAttribute("stoneLayer");
    expect(layers.count).toBe(geometry.getAttribute("position").count);
    expect(layers.normalized).toBeTrue();
    expect(layers.count).toBeLessThanOrEqual(prefix === "snow-" ? 103 : 147);
    const index = geometry.index;
    if (!index) throw Error("Missing stone indices");
    expect(index.count / 3).toBeLessThanOrEqual(prefix === "snow-" ? 98 : 115);
    // A triangle belongs entirely to stone or to the adjoining vegetation.
    const painted = new Set<number>();
    for (let i = 0; i < index.count; i += 3) {
      let count = 0;
      for (let j = 0; j < 3; j++) if (layers.getX(index.getX(i + j)) > 0) count++;
      painted.add(count);
    }
    expect(painted).toEqual(new Set([0, 3]));
    // Foliage roots need exposed ground around both shoulders and the scree.
    const roots = new Set<string>();
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      if (layers.getX(i) || position.getY(i) > 0) continue;
      const x = position.getX(i),
        z = position.getZ(i);
      if (x < -0.32 && z < -0.12) roots.add("left");
      if (x > 0.2 && z > 0.19) roots.add("right");
      if (x > 0.25 && z < 0) roots.add("scree");
    }
    expect(roots.size).toBe(3);
    expect(patch.distant).toBeUndefined();
  }
});

it.each([
  ["grass", 0.97, 20, 40],
  ["dry-grass", 0.97, 20, 40],
  ["desert-sprig", 0.97, 19, 38],
  ["fern", 1.38, 100, 130],
  ["leaves", 0.37, 36, 72],
  ["moss", 0.37, 60, 120],
  ["dry-twigs", 0.31, 60, 120],
] as const)(
  "keeps %s in one grounded, indexed ground-cover batch",
  async (name, height, triangles, vertices) => {
    const patch = acquirePlant(`ground-detail.${name}-fixture`, height, false);
    if (!patch) throw Error("Missing ground cover");
    cleanups.push(patch.release);
    const { scene } = await patch.resource;
    const { geometry, material } = scene;
    expect(patch.distant).toBeUndefined();
    expect(material.transparent).toBeFalse();
    expect(geometry.groups).toHaveLength(0);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox?.min.y).toBeLessThan(0);
    expect(geometry.boundingBox?.max.y).toBeGreaterThan(0.1);
    if (!geometry.index) throw Error("Missing cover indices");
    const count = geometry.getAttribute("position").count;
    expect(geometry.index.count / 3).toBeLessThanOrEqual(triangles);
    expect(count).toBeLessThanOrEqual(vertices);
    expect(Math.max(...geometry.index.array)).toBeLessThan(count);
    expect(geometry.getAttribute("color").count).toBe(count);
    expect(geometry.getAttribute("normal").array.every(Number.isFinite)).toBeTrue();
  },
);
