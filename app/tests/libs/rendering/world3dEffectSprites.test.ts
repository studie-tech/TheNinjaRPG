import { afterEach, expect, it, vi } from "bun:test";
import {
  Group,
  InstancedMesh,
  type Material,
  Matrix4,
  MeshBasicMaterial,
  MeshStandardMaterial,
  OrthographicCamera,
  Ray,
  Texture,
  Vector3,
} from "three";
import { createWorldEffectSprites } from "@/libs/rendering/world3d/effectSprites";

const cleanups: (() => void)[] = [];
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();
});
const fixture = () => {
  const layer = createWorldEffectSprites(),
    camera = new OrthographicCamera(-20, 20, 20, -20, 0.1, 100),
    textures = Array.from({ length: 9 }, () => new Texture());
  cleanups.push(() => {
    layer.dispose();
    for (const texture of textures) texture.dispose();
  });
  const add = (index = 0, z = -10) => {
    const node = layer.create();
    node.sprite.image = textures[index];
    node.sprite.position.z = z;
    return node;
  };
  const meshes = () =>
    layer.container.children.filter(
      (node): node is InstancedMesh => node instanceof InstancedMesh && node.count > 0,
    );
  return { layer, camera, textures, add, meshes };
};

/** Exercise the shader hook that binds each retained draw's actual image window. */
const images = (mesh: InstancedMesh) => {
  const material = mesh.material as Material;
  const shader = {
    uniforms: {} as Record<string, { value: (Texture | null)[] }>,
    vertexShader: "#include <uv_vertex>",
    fragmentShader: "#include <map_fragment>",
  };
  material.onBeforeCompile(
    shader as Parameters<typeof material.onBeforeCompile>[0],
    {} as Parameters<typeof material.onBeforeCompile>[1],
  );
  return shader.uniforms.images!.value;
};

it("keeps independent camera-facing poses and up to eight textures in one depth-sorted draw", () => {
  const f = fixture(),
    near = f.add(0, -4),
    far = f.add(1, -8);
  near.sprite.scale.set(2, 3, 1);
  f.layer.draw(f.camera);
  expect(f.meshes()).toHaveLength(1);
  const mesh = f.meshes()[0]!,
    matrix = new Matrix4(),
    position = new Vector3();
  expect(mesh.count).toBe(2);
  mesh.getMatrixAt(0, matrix);
  position.setFromMatrixPosition(matrix);
  expect(position.z).toBeCloseTo(-8);
  expect(images(mesh).slice(0, 2)).toEqual([f.textures[1]!, f.textures[0]!]);
  expect(f.layer.hit(new Ray(new Vector3(), new Vector3(0, 0, -1)))).toBe(near.sprite);
  near.dispose();
  expect(f.layer.hit(new Ray(new Vector3(), new Vector3(0, 0, -1)))).toBe(far.sprite);
});

it("opens another texture window without reordering transparent quads or retaining retired image slots", () => {
  const f = fixture(),
    nodes = f.textures.map((_, i) => f.add(i, -i - 1));
  f.layer.draw(f.camera);
  expect(f.meshes().map((mesh) => mesh.count)).toEqual([8, 1]);
  const first = f.meshes()[0]!,
    second = f.meshes()[1]!;
  expect(images(first)[0]).toBe(f.textures[8]);
  expect(images(second)[0]).toBe(f.textures[0]);
  for (const node of nodes.slice(0, 8)) node.dispose();
  f.layer.draw(f.camera);
  expect(f.meshes()).toHaveLength(1);
  expect(f.meshes()[0]!.count).toBe(1);
  expect(images(second)).toEqual(Array(8).fill(null));
});

it("omits hidden ancestors and off-screen effects, and picks the presented plane after camera rotation", () => {
  const f = fixture(),
    node = f.add(),
    root = new Group();
  f.layer.container.add(root);
  root.add(node.sprite);
  root.visible = false;
  f.layer.draw(f.camera);
  expect(f.meshes()).toHaveLength(0);
  root.visible = true;
  node.sprite.position.x = 100;
  f.layer.draw(f.camera);
  expect(f.meshes()).toHaveLength(0);
  node.sprite.position.x = 0;
  f.camera.position.set(6, 3, 6);
  f.camera.lookAt(0, 0, -10);
  f.layer.draw(f.camera);
  const direction = new Vector3();
  f.camera.getWorldDirection(direction);
  expect(f.layer.hit(new Ray(f.camera.position.clone(), direction))).toBe(node.sprite);
});

it("keeps clipped hex corners out of ground-effect picking", () => {
  const f = fixture(),
    node = f.add();
  node.sprite.hex.set(0.05, 63);
  f.layer.draw(f.camera);
  expect(
    f.layer.hit(new Ray(new Vector3(0.49, 0.49, 0), new Vector3(0, 0, -1))),
  ).toBeUndefined();
  expect(f.layer.hit(new Ray(new Vector3(), new Vector3(0, 0, -1)))).toBe(node.sprite);
});

it("keeps ground passes below targeting while sharing coplanar overlay priorities in one draw", () => {
  const f = fixture(),
    ground = f.add(),
    higher = f.add(),
    lower = f.add();
  ground.sprite.renderOrder = 5;
  higher.sprite.priority = 2;
  lower.sprite.priority = 1;
  lower.sprite.uv.x = 0.1;
  higher.sprite.uv.x = 0.2;
  f.layer.draw(f.camera);
  const [base, overlay] = f.meshes();
  expect(f.meshes()).toHaveLength(2);
  expect(base!.renderOrder).toBeLessThan(9);
  expect(overlay!.renderOrder).toBeGreaterThan(11);
  expect(overlay!.count).toBe(2);
  expect(overlay!.geometry.getAttribute("effectRect").getX(0)).toBeCloseTo(0.1);
  expect(overlay!.geometry.getAttribute("effectRect").getX(1)).toBeCloseTo(0.2);
  expect(f.layer.hit(new Ray(new Vector3(), new Vector3(0, 0, -1)))).toBe(
    higher.sprite,
  );
  // Physical depth outranks a coplanar phase preference between different fighters.
  lower.sprite.position.z = -4;
  f.layer.draw(f.camera);
  expect(overlay!.geometry.getAttribute("effectRect").getX(0)).toBeCloseTo(0.2);
  expect(f.layer.hit(new Ray(new Vector3(), new Vector3(0, 0, -1)))).toBe(lower.sprite);
});

it("grows retained instance buffers and frees only owned geometry and materials", () => {
  const f = fixture(),
    node = f.add();
  f.layer.draw(f.camera);
  const original = f.meshes()[0]!,
    geometry = vi.fn(),
    material = vi.fn(),
    source = vi.fn();
  original.geometry.addEventListener("dispose", geometry);
  (original.material as Material).addEventListener("dispose", material);
  f.textures[0]!.addEventListener("dispose", source);
  for (let i = 0; i < 80; i++) f.add();
  f.layer.draw(f.camera);
  expect(f.meshes()).toHaveLength(1);
  expect(f.meshes()[0]!.count).toBe(81);
  expect(geometry).toHaveBeenCalledTimes(1);
  expect(material).not.toHaveBeenCalled();
  f.layer.dispose();
  f.layer.dispose();
  expect(material).toHaveBeenCalledTimes(1);
  expect(source).not.toHaveBeenCalled();
  expect(f.layer.container.children).toHaveLength(0);
  expect(node.sprite.image).toBeUndefined();
});

it("preserves world poses and picking inside a transformed effect layer", () => {
  const f = fixture(),
    node = f.add(0, -5);
  f.layer.container.position.set(3, -2, 0);
  f.layer.container.scale.set(2, 2, 2);
  node.sprite.position.x = 1;
  f.layer.draw(f.camera);
  const mesh = f.meshes()[0]!,
    local = new Matrix4(),
    actual = new Vector3();
  mesh.getMatrixAt(0, local);
  actual.setFromMatrixPosition(
    new Matrix4().multiplyMatrices(f.layer.container.matrixWorld, local),
  );
  expect(actual.toArray()).toEqual([5, -2, -10]);
  expect(f.layer.hit(new Ray(new Vector3(5, -2, 0), new Vector3(0, 0, -1)))).toBe(
    node.sprite,
  );
});

it("draws lit ground before emissive effects and retains both material variants across phase changes", () => {
  const f = fixture(),
    magic = f.add(0, -10),
    ground = f.add(1, -3);
  ground.sprite.lit = true;
  f.layer.draw(f.camera);
  const [base, overlay] = f.meshes();
  expect(base!.material).toBeInstanceOf(MeshStandardMaterial);
  expect(base!.receiveShadow).toBe(true);
  expect(overlay!.material).toBeInstanceOf(MeshBasicMaterial);
  expect(overlay!.receiveShadow).toBe(false);
  expect(images(base!)[0]).toBe(f.textures[1]);
  expect(images(overlay!)[0]).toBe(f.textures[0]);
  const lit = base!.material;
  ground.sprite.visible = false;
  f.layer.draw(f.camera);
  const unlit = f.meshes()[0]!.material;
  expect(unlit).toBeInstanceOf(MeshBasicMaterial);
  expect(f.meshes()[0]!.receiveShadow).toBe(false);
  ground.sprite.visible = true;
  magic.sprite.visible = false;
  f.layer.draw(f.camera);
  expect(f.meshes()[0]!.material).toBe(lit);
  ground.sprite.visible = false;
  magic.sprite.visible = true;
  f.layer.draw(f.camera);
  expect(f.meshes()[0]!.material).toBe(unlit);
});
