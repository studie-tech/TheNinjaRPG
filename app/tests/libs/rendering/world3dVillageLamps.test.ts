import { expect, it, vi } from "bun:test";
import {
  BoxGeometry,
  type BufferGeometry,
  DataTexture,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  PointLight,
  Scene,
  Uint8BufferAttribute,
  Vector3,
} from "three";
import { createHexGrid } from "@/libs/hexgrid";
import { configureWorldCloudMaterials } from "@/libs/rendering/world3d/cloudShadows";
import { instanceWorldModel } from "@/libs/rendering/world3d/modelInstances";
import { configureStructureSurface } from "@/libs/rendering/world3d/structureSurface";
import {
  configureWindowGrid,
  windowMaterial,
} from "@/libs/rendering/world3d/structureWindows";
import { worldGroundHeight, worldGroundPoint } from "@/libs/rendering/world3d/terrain";
import {
  createVillageLamps,
  createVillagePointLights,
  setVillageLampLight,
} from "@/libs/rendering/world3d/villageLamps";
import { BUILTIN_TERRAINS_BY_KEY } from "@/libs/sector-map/terrains";
import { compile } from "../../setup/standardShader";

it("lights actual window glass at both distances and leaves decorative gold unlit", () => {
  const geometry = new BoxGeometry(),
    light = { value: 0.87 };
  const keys = new Set<string>();
  for (const name of [windowMaterial, "masonry-timber-and-roof"]) {
    const original = new MeshStandardMaterial();
    original.name = name;
    const mesh = new Mesh(geometry, original);
    const release = configureWorldCloudMaterials(mesh, (material) => {
      configureStructureSurface(material, 0, light);
      if (name === windowMaterial) configureWindowGrid(material, { value: true });
    });
    const shader = compile(mesh.material);
    keys.add(mesh.material.customProgramCacheKey());
    expect(shader.fragmentShader).toContain("worldCloudLight()");
    expect(shader.uniforms.structureLight).toBe(light);
    expect(shader.fragmentShader).toContain(
      "worldHigh && worldSurfaceClose && finish.x > 0.5",
    );
    if (name === windowMaterial) {
      expect(shader.fragmentShader).toContain("warmth * structureLight");
      expect(shader.fragmentShader).toContain("totalEmissiveRadiance *= glass");
      expect(shader.fragmentShader).toContain("flame = mix(flame");
      expect(shader.fragmentShader).not.toContain("snowCap");
    } else {
      expect(shader.fragmentShader).not.toContain("warmth * structureLight");
      const roof = shader.fragmentShader;
      const cover = roof.indexOf("detail *= 1.0 - snowCap");
      expect(roof).toContain("winterSun * eave");
      expect(roof).toContain("snowCap = snow");
      expect(cover).toBeGreaterThan(roof.indexOf("snowCap = snow"));
      expect(
        roof.indexOf(
          "roughnessFactor = mix(roughnessFactor,0.49,detail*lip*(1.0 - winterSun))",
        ),
      ).toBeGreaterThan(cover);
    }
    release();
    original.dispose();
  }
  expect(keys.size).toBe(2);
  geometry.dispose();
});

it("keeps the stone course scale on both house draws and leaves other palettes alone", () => {
  const keys = new Set<string>();
  for (const width of [32, 64]) {
    const map = new DataTexture(new Uint8Array(width * 4), width, 1);
    for (const batched of [false, true]) {
      const wall = new MeshStandardMaterial({ map });
      wall.name = "masonry-timber-and-roof";
      if (batched) wall.defines = { ...wall.defines, VILLAGE_BATCH: 1 };
      configureStructureSurface(wall, 0, { value: 0.6 });
      const { vertexShader, fragmentShader } = compile(wall);
      expect(fragmentShader.includes("#define WORLD_MASONRY")).toBe(width === 64);
      if (width === 64) {
        // Accumulation stays on the slate on both draws. Keep the timber
        // below it clear. Use the existing snow sample through the upturned lip.
        const snow = fragmentShader.slice(
          fragmentShader.indexOf("winterSun * eave"),
          fragmentShader.indexOf("snowCap = snow"),
        );
        expect(snow).toContain("tile >= 8.0 && tile <= 10.0");
        expect(snow).toContain("heightAboveBase * vCourseScale");
        expect(snow).toContain("vViewPosition.z");
        expect(snow).toContain("max(apron,ridge)");
        expect(snow).toContain("bank * nearRoof");
        expect(snow).not.toContain("texture2D");
      }
      expect(vertexShader.includes("vCourseScale")).toBe(width === 64);
      expect(vertexShader.includes("vSite=getBatchingColor")).toBe(batched);
      if (!batched) keys.add(wall.customProgramCacheKey());
      wall.dispose();
    }
    map.dispose();
  }
  expect(keys.size).toBe(2);
});

it("places the hanging flame under its rotated arm, clips light to dry terraces and releases neighbouring sectors separately", () => {
  const grid = createHexGrid(40, 2, 1, { x: 0, y: 0 }).map((tile) => {
    tile.spec = BUILTIN_TERRAINS_BY_KEY.get(tile.col ? "ocean" : "snow");
    tile.terrace = tile.col ? -2 : 1;
    return tile;
  });
  const tile = grid.toArray()[0]!,
    centre = worldGroundPoint(tile, tile.width),
    y = worldGroundHeight(tile);
  const pose = new Matrix4()
    .makeRotationY(Math.PI / 2)
    .setPosition(centre.x, y, centre.z);
  const geometry = new BoxGeometry(),
    material = new MeshStandardMaterial(),
    template = new Group();
  template.add(new Mesh(geometry, material));
  const fixture = () => {
    const container = new Group(),
      batch = instanceWorldModel(template, [pose]);
    const lamps = createVillageLamps(container);
    lamps.add("camp.lantern-post", batch.container, [pose]);
    lamps.prepare(grid);
    const pool = container.getObjectByName("village-lamp-pools");
    const lamp = batch.container.children[0];
    if (!(pool instanceof Mesh) || !(lamp instanceof Mesh))
      throw new Error("Missing lamp");
    const shader = compile(lamp.material);
    return { container, batch, lamps, pool, shader };
  };
  const a = fixture(),
    b = fixture();
  expect(
    a.lamps.lamps[0]?.distanceTo(new Vector3(centre.x, y + 1.56, centre.z + 0.71)),
  ).toBeLessThan(0.0001);
  expect(a.pool.visible).toBe(false);
  expect(a.pool.geometry.index.count).toBe(12);
  expect(a.pool.geometry.getAttribute("position").getY(0)).toBeCloseTo(y + 0.009);
  expect(a.pool.material.depthWrite).toBe(false);
  setVillageLampLight(a.container, 1);
  expect(a.pool.visible).toBe(true);
  expect(a.shader.uniforms.villageLamplight?.value).toBe(1);
  expect(b.shader.uniforms.villageLamplight?.value).toBe(0);
  expect(b.pool.visible).toBe(false);
  setVillageLampLight(a.container, 0);
  expect(a.pool.visible).toBe(false);
  const release = vi.fn();
  a.pool.geometry.addEventListener("dispose", release);
  a.lamps.dispose();
  a.lamps.dispose();
  expect(release).toHaveBeenCalledTimes(1);
  setVillageLampLight(a.container, 1);
  expect(a.shader.uniforms.villageLamplight?.value).toBe(0);
  setVillageLampLight(b.container, 0.5);
  expect(b.shader.uniforms.villageLamplight?.value).toBe(0.5);
  b.lamps.dispose();
  a.batch.dispose();
  b.batch.dispose();
  geometry.dispose();
  material.dispose();
});

it("paints hanging shade ribs on the visible lamp, reuses the fitted shadow and leaves pick geometry intact", () => {
  const support = new BoxGeometry(),
    shade = new BoxGeometry();
  const colours = new Uint8Array(support.getAttribute("position").count * 3);
  for (let i = 0; i < 4; i++) colours.set([119, 53, 8], i * 3);
  for (let i = 4; i < 8; i++) colours.set([139, 95, 37], i * 3);
  support.setAttribute("color", new Uint8BufferAttribute(colours, 3, true));
  const frame = new MeshStandardMaterial({ vertexColors: true }),
    paper = new MeshStandardMaterial();
  frame.name = "masonry-timber-and-roof";
  paper.name = windowMaterial;
  const root = new Group();
  root.add(new Mesh(support, frame), new Mesh(shade, paper));
  const poses = [new Matrix4()];
  const batch = instanceWorldModel(root, poses, 16, undefined, true);
  const lights = createVillageLamps(new Group());
  try {
    lights.add("camp.lantern-post", batch.container, poses);
    const parts = batch.container.children.filter(
      (node): node is InstancedMesh<BufferGeometry, MeshStandardMaterial> =>
        node instanceof InstancedMesh && node.material instanceof MeshStandardMaterial,
    );
    const frames = parts.filter((part) => part.material.name === frame.name);
    const pick = frames.find((part) => !part.visible);
    const colour = frames.find((part) => part.visible && !part.castShadow);
    const shadow = frames.find((part) => part.visible && part.castShadow);
    const glass = parts.find(
      (part) => part.visible && part.material.name === windowMaterial,
    );
    if (!colour || !glass) throw new Error("Missing lamp parts");
    expect(pick?.geometry).toBe(support);
    expect(support.index?.count).toBe(36);
    expect(colour.geometry.getAttribute("position").count).toBe(30);
    expect(shadow?.geometry).toBe(colour.geometry);
    const camera = new OrthographicCamera(-2, 2, 2, -2);
    const mirror = new PerspectiveCamera(60, 1, 0.1, 100);
    mirror.position.z = 20;
    mirror.updateMatrixWorld(true);
    const count = (height: number) => {
      lights.update(camera, height);
      return colour.geometry.drawRange.count;
    };
    expect(count(360)).toBe(30);
    expect(count(100)).toBe(24);
    expect(count(120)).toBe(24);
    lights.update(mirror, 960);
    expect(colour.geometry.drawRange.count).toBe(30);
    expect(count(120)).toBe(24);
    expect(count(144)).toBe(30);
    lights.update(mirror, 280);
    expect(colour.geometry.drawRange.count).toBe(24);
    expect(count(120)).toBe(30);
    expect(pick?.geometry.drawRange.count).toBe(Infinity);
    const shader = compile(glass.material);
    expect(shader.vertexShader).toContain("lampShadeSpan");
    expect(shader.fragmentShader).toContain("fwidth(lampShadeY)");
    const dispose = vi.spyOn(colour.geometry, "dispose");
    lights.dispose();
    expect(dispose).toHaveBeenCalledTimes(1);
  } finally {
    lights.dispose();
    batch.dispose();
    support.dispose();
    shade.dispose();
    frame.dispose();
    paper.dispose();
  }
});

it("hands off the second local light at zero intensity across a sector seam", () => {
  const scene = new Scene(),
    owner = new AbortController();
  const update = createVillagePointLights(scene, owner.signal);
  const local = new Group(),
    adjacent = new Group();
  adjacent.position.x = 8;
  const districts = [
    {
      model: {
        container: local,
        scenery: { lanterns: [new Vector3(0, 1, 1), new Vector3(-3, 1, 0)] },
      },
    },
    { model: { container: adjacent, scenery: { lanterns: [new Vector3(-5, 1, 0)] } } },
  ];
  const lamps = scene.children.filter((n) => n instanceof PointLight);
  expect(lamps).toHaveLength(2);
  const move = (x: number, night = 1) => update(districts, new Vector3(x, 1, 0), night);
  move(-1);
  const full = lamps[0]!.intensity;
  expect(full).toBeGreaterThan(0);
  expect(lamps[1]!.position.x).toBe(-3);
  move(-0.2);
  const partial = lamps[1]!.intensity;
  expect(partial).toBeGreaterThan(0);
  expect(partial).toBeLessThan(full);
  move(0);
  expect(lamps[1]!.intensity).toBe(0);
  expect(lamps[0]!.intensity).toBe(full);
  move(0.2);
  expect(lamps[1]!.position.x).toBe(3);
  expect(lamps[1]!.intensity).toBeCloseTo(partial);
  move(0.2, 0.5);
  expect(lamps[1]!.intensity).toBeCloseTo(partial * 0.5);
  move(20);
  expect(lamps.every((lamp) => lamp.intensity === 0)).toBe(true);
  move(0, 0);
  expect(lamps.every((lamp) => !lamp.visible)).toBe(true);
  owner.abort();
  expect(scene.children).toHaveLength(0);
});

it("shares the street lights with nearby windows and restores lamp range outside the doorway", () => {
  const scene = new Scene();
  const update = createVillagePointLights(scene, new AbortController().signal);
  const container = new Group();
  container.position.x = 10;
  const model = {
    container,
    scenery: { lanterns: [new Vector3(4, 1, 0)] },
    structures: { litWindows: [new Vector3(0, 1, 0)] },
  };
  const door = new Vector3(10, 1, 1);
  update([{ model }], door, 1, true);
  const lights = scene.children.filter((node) => node instanceof PointLight);
  expect(lights).toHaveLength(2);
  const window = lights[0]!,
    lamp = lights[1]!;
  expect(window.position.x).toBe(10);
  expect(window.intensity).toBeGreaterThan(0);
  expect(window.distance).toBeLessThan(lamp.distance);
  const reach = lamp.distance;
  update([{ model }], door, 1, false);
  expect(window.position.x).toBe(14);
  expect(window.distance).toBe(reach);
  expect(lamp.intensity).toBe(0);
});
