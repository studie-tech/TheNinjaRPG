import { describe, expect, it, vi } from "bun:test";
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  IncrementStencilOp,
  Matrix4,
  MeshStandardMaterial,
  ShaderLib,
  Skeleton,
  SkinnedMesh,
  Vector3,
  Vector4,
} from "three";
import { createCharacterModel } from "@/libs/rendering/world3d/characterModel";
import { createCharacterOcclusion } from "@/libs/rendering/world3d/characterOcclusion";
import {
  applyCharacterBoneTransform,
  bindFittedShadows,
  compactSkinInfluences,
  configureCharacterSkinning,
  configureFittedSkinning,
} from "@/libs/rendering/world3d/characterSkinning";
import { characterPartGeometry } from "@/libs/rendering/world3d/modelGeometry";
import {
  compactMaskedVertices,
  maskCharacterRegions,
} from "@/libs/rendering/world3d/modelRegions";

it("keeps disjoint garment runs, triangle order and material groups aligned", () => {
  const mesh = new SkinnedMesh();
  const geometry = mesh.geometry;
  const points = new Float32Array(30).map((_, i) => i);
  const colors = new Uint8Array(20).map((_, i) => i);
  geometry.setAttribute("position", new BufferAttribute(points, 3));
  geometry.setAttribute("color", new BufferAttribute(colors, 2, true));
  geometry.setAttribute(
    "_body_region",
    new BufferAttribute(new Uint8Array([0, 0, 1, 1, 0, 0, 1, 0, 1, 0]), 1),
  );
  geometry.setIndex([1, 4, 0, 2, 3, 6, 9, 7, 5]);
  geometry.addGroup(0, 6, 3);
  geometry.addGroup(6, 3, 7);
  mesh.bind(new Skeleton(), new Matrix4());

  maskCharacterRegions(geometry, { hiddenRegions: new Set([1]) });
  compactMaskedVertices(mesh);

  expect(geometry.groups).toEqual([
    { start: 0, count: 3, materialIndex: 3 },
    { start: 3, count: 3, materialIndex: 7 },
  ]);
  expect(Array.from(geometry.index!.array)).toEqual([1, 2, 0, 5, 4, 3]);
  const kept = [0, 1, 4, 5, 7, 9];
  expect(geometry.getAttribute("position").array).toEqual(
    points.filter((_, i) => kept.includes(Math.floor(i / 3))),
  );
  expect(geometry.getAttribute("color").array).toEqual(
    colors.filter((_, i) => kept.includes(Math.floor(i / 2))),
  );
  expect(geometry.getAttribute("color").normalized).toBe(true);
});

const garment = () => {
  const root = new Group();
  const bones = Array.from({ length: 8 }, (_, index) => {
    const bone = new Bone();
    bone.name = `joint-${index}`;
    root.add(bone);
    return bone;
  });
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]), 3),
  );
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint8Array([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3]), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Float32Array(12).fill(0.125), 4),
  );
  geometry.setAttribute(
    "joints_1",
    new BufferAttribute(new Uint8Array([4, 5, 6, 7, 4, 5, 6, 7, 4, 5, 6, 7]), 4),
  );
  geometry.setAttribute(
    "weights_1",
    new BufferAttribute(new Float32Array(12).fill(0.125), 4),
  );
  const material = new MeshStandardMaterial();
  const mesh = new SkinnedMesh(geometry, material);
  root.add(mesh);
  root.updateMatrixWorld(true);
  mesh.bind(new Skeleton(bones), new Matrix4());
  return { root, mesh, material, bones };
};

it("shares sparse shadow shaders and uses the same weighted joints for the player mask", () => {
  const a = garment(),
    b = garment();
  const first = bindFittedShadows([a.mesh]);
  const last = bindFittedShadows([b.mesh]);
  configureFittedSkinning(a.material);
  const mask = createCharacterOcclusion(a.root);
  mask.render();
  expect(a.material.stencilZFail).toBe(IncrementStencilOp);
  const depth = a.mesh.customDepthMaterial,
    distance = a.mesh.customDistanceMaterial;
  if (!depth || !distance) throw new Error("Missing fitted shadow passes");
  expect(b.mesh.customDepthMaterial).toBe(depth);
  expect(b.mesh.customDistanceMaterial).toBe(distance);
  const disposed = vi.fn();
  depth.addEventListener("dispose", disposed);
  distance.addEventListener("dispose", disposed);
  for (const [material, source] of [
    [depth, ShaderLib.depth],
    [distance, ShaderLib.distance],
    [a.material, ShaderLib.standard],
  ] as const) {
    const shader = { ...source };
    material.onBeforeCompile(
      shader as Parameters<typeof material.onBeforeCompile>[0],
      {} as never,
    );
    expect(shader.vertexShader).not.toContain("#include <skinbase_vertex>");
    for (const lane of "xyzw")
      expect(shader.vertexShader).toContain(
        `skinWeight.${lane} > 0.0 ? getBoneMatrix(skinIndex.${lane})`,
      );
    expect(shader.vertexShader).toContain("#include <skinning_vertex>");
    expect(shader.fragmentShader).toBe(source.fragmentShader);
  }
  first();
  first();
  expect(disposed).not.toHaveBeenCalled();
  last();
  expect(disposed).toHaveBeenCalledTimes(2);
  mask.dispose();
  for (const actor of [a, b]) {
    actor.mesh.skeleton.dispose();
    actor.mesh.geometry.dispose();
    actor.material.dispose();
  }
});

it("packs the final cloth joint across a gap without changing normalized values", () => {
  const geometry = new BufferGeometry();
  geometry.setAttribute(
    "skinIndex",
    new BufferAttribute(new Uint16Array([5, 6, 0, 7, 8, 0, 0, 9]), 4),
  );
  geometry.setAttribute(
    "skinWeight",
    new BufferAttribute(new Uint8Array([128, 77, 0, 50, 165, 0, 0, 90]), 4, true),
  );
  expect(compactSkinInfluences(geometry)).toBe(true);
  const weights = geometry.getAttribute("skinWeight");
  expect(weights.normalized).toBe(true);
  expect(weights.itemSize).toBe(3);
  expect([...weights.array]).toEqual([128, 77, 50, 165, 0, 90]);
  expect([...geometry.getAttribute("skinIndex").array]).toEqual([5, 6, 7, 8, 0, 9]);
  expect(compactSkinInfluences(geometry)).toBe(true);
  expect(geometry.getAttribute("skinWeight")).toBe(weights);
  geometry.dispose();
});

it.each([1, 2, 3])(
  "retains %i active influences across fitted actor, shadow and occlusion passes",
  (lanes) => {
    const { mesh, root, bones } = garment();
    const geometry = mesh.geometry;
    geometry.deleteAttribute("joints_1");
    geometry.deleteAttribute("weights_1");
    geometry.setAttribute("_surface", new BufferAttribute(new Uint8Array(3), 1));
    const weights = geometry.getAttribute("skinWeight");
    const values =
      lanes === 1
        ? [1, 0, 0, 0]
        : lanes === 2
          ? [0.75, 0.25, 0, 0]
          : [0.5, 0.25, 0.25, 0];
    for (let i = 0; i < weights.count; i++) weights.array.set(values, i * 4);
    for (const [i, bone] of bones.entries()) bone.position.y = i + 1;
    root.updateMatrixWorld(true);
    const expected = [0, 1, 2].map((i) => mesh.getVertexPosition(i, new Vector3()));
    const release = configureCharacterSkinning(root, true);
    const highlight = createCharacterOcclusion(root);
    highlight.render();
    expect(mesh.material.stencilZFail).toBe(IncrementStencilOp);
    expect(highlight.container.children[0]).not.toBeInstanceOf(SkinnedMesh);
    for (const name of ["skinIndex", "skinWeight"]) {
      const attr = geometry.getAttribute(name);
      expect(attr.itemSize).toBe(lanes);
      expect(attr.count).toBe(3);
    }
    for (const [i, position] of expected.entries()) {
      expect(mesh.getVertexPosition(i, new Vector3())).toEqual(position);
    }
    for (const material of [
      mesh.material,
      mesh.customDepthMaterial,
      mesh.customDistanceMaterial,
    ]) {
      if (!material || Array.isArray(material)) throw new Error("Missing fitted pass");
      const shader = {
        uniforms: {},
        fragmentShader: "#include <lights_fragment_end>",
        vertexShader: "#include <skinbase_vertex>",
      };
      material.onBeforeCompile(
        shader as Parameters<typeof material.onBeforeCompile>[0],
        {} as Parameters<typeof material.onBeforeCompile>[1],
      );
      expect(shader.vertexShader).toContain("mat4 boneMatW = mat4(0.0)");
      expect(shader.vertexShader).toContain("getBoneMatrix(skinIndex.z)");
    }
    highlight.dispose();
    release();
    geometry.dispose();
    mesh.skeleton.dispose();
  },
);

describe("3D eight-influence garments", () => {
  it.each([false, true])(
    "rests opted-in fabric on local ground without lifting other vertices, with extra weights %s",
    (extra) => {
      const c = garment();
      c.mesh.geometry.setAttribute(
        "_cloth_floor",
        new BufferAttribute(new Float32Array([0.006, 0, 0.006]), 1),
      );
      if (!extra) {
        c.mesh.geometry.deleteAttribute("joints_1");
        c.mesh.geometry.deleteAttribute("weights_1");
        c.mesh.geometry.getAttribute("skinWeight").array.fill(0.25);
      }
      const actor = createCharacterModel(c.root, [
        { root: c.root, meshes: [c.mesh], attachments: [] },
      ]);
      actor.root.position.set(13, 4, -7);
      for (const bone of actor.skeleton.bones) bone.position.y = -2;
      actor.root.updateMatrixWorld(true);
      let mesh: SkinnedMesh | undefined;
      actor.root.traverseVisible((part) => {
        if (part instanceof SkinnedMesh) mesh = part;
      });
      if (!mesh || Array.isArray(mesh.material)) throw new Error("Missing garment");
      expect(mesh.getVertexPosition(0, new Vector3()).y).toBeCloseTo(0.006, 6);
      expect(
        applyCharacterBoneTransform.call(mesh, 0, new Vector3(), false).y,
      ).toBeCloseTo(-2, 6);
      expect(mesh.getVertexPosition(1, new Vector3()).y).toBeCloseTo(-2, 6);
      expect(mesh.applyBoneTransform(0, new Vector4(0, 1, 0, 0)).y).toBe(1);
      mesh.computeBoundingBox();
      expect(mesh.boundingBox?.max.y).toBeCloseTo(0.006, 6);
      for (const material of [
        mesh.material,
        mesh.customDepthMaterial,
        mesh.customDistanceMaterial,
      ]) {
        if (!material) throw new Error("Missing cloth contact pass");
        const shader = {
          uniforms: {},
          fragmentShader: "#include <lights_fragment_end>",
          vertexShader:
            "#include <skinning_pars_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <skinning_vertex>\n#include <project_vertex>",
        };
        material.onBeforeCompile(
          shader as Parameters<typeof material.onBeforeCompile>[0],
          {} as Parameters<typeof material.onBeforeCompile>[1],
        );
        expect(shader.vertexShader).toContain(
          "transformed.y = max(transformed.y, _cloth_floor)",
        );
        expect(shader.vertexShader.includes("attribute vec4 skinIndex1")).toBe(extra);
      }
      expect(c.mesh.geometry.getAttribute("position").getY(0)).toBe(0);
      actor.dispose();
    },
  );

  it.each([-0.01, 0.051, NaN, Infinity])(
    "rejects an invalid cloth ground clearance %s before assembly",
    (clearance) => {
      const c = garment();
      c.mesh.geometry.setAttribute(
        "_cloth_floor",
        new BufferAttribute(new Float32Array([clearance, 0, 0]), 1),
      );
      expect(() =>
        createCharacterModel(c.root, [
          { root: c.root, meshes: [c.mesh], attachments: [] },
        ]),
      ).toThrow("bounded local clearances");
    },
  );

  it.each([256, 257])("retains exact joint indices on a %i-bone rig", (count) => {
    const c = garment();
    const padding = Array.from({ length: count - c.bones.length }, () => new Bone());
    const canonical = new Skeleton([...padding, ...[...c.bones].reverse()]);
    const geometry = characterPartGeometry(c.mesh, c.root, canonical);
    for (const name of ["skinIndex", "skinIndex1"]) {
      const joints = geometry.getAttribute(name);
      expect(joints.array).toBeInstanceOf(count === 256 ? Uint8Array : Uint16Array);
      expect(joints.normalized).toBe(false);
    }
    expect(geometry.getAttribute("skinIndex").getX(0)).toBe(count - 1);
    expect(geometry.getAttribute("skinIndex1").getW(0)).toBe(count - c.bones.length);
    geometry.dispose();
    canonical.dispose();
  });

  it("remaps additional joints and validates their rest pose without modifying the source", () => {
    const c = garment();
    const canonical = new Skeleton([...c.bones].reverse());
    const geometry = characterPartGeometry(c.mesh, c.root, canonical);
    expect(geometry.getAttribute("skinIndex").getX(0)).toBe(7);
    expect(geometry.getAttribute("skinIndex1").getW(0)).toBe(0);
    expect(geometry.getAttribute("skinWeight1").getW(0)).toBe(0.125);
    expect(c.mesh.geometry.hasAttribute("skinIndex1")).toBe(false);
    canonical.boneInverses[7]?.makeTranslation(1, 0, 0);
    expect(() => characterPartGeometry(c.mesh, c.root, canonical)).toThrow(
      "canonical rest pose",
    );
    geometry.dispose();
  });

  it("uses every influence for batched posed vertices, bounds, normals and shadow passes", () => {
    const c = garment();
    const piece = { root: c.root, meshes: [c.mesh, c.mesh], attachments: [] };
    const actor = createCharacterModel(c.root, [piece]);
    actor.root.position.set(13, 2, -7);
    for (const [index, bone] of actor.skeleton.bones.entries()) bone.position.x = index;
    actor.root.updateMatrixWorld(true);
    const meshes: SkinnedMesh[] = [];
    actor.root.traverseVisible((object) => {
      if (object instanceof SkinnedMesh) meshes.push(object);
    });
    expect(meshes).toHaveLength(1);
    const mesh = meshes[0];
    if (!mesh || Array.isArray(mesh.material)) throw new Error("Missing garment");
    // The mean of all eight translated joints is 3.5; the primary set alone gives 0.75.
    const vertex = mesh.applyBoneTransform(0, new Vector3());
    expect(vertex.x).toBeCloseTo(3.5, 6);
    expect(mesh.localToWorld(vertex).distanceTo(new Vector3(16.5, 2, -7))).toBeLessThan(
      1e-6,
    );
    const direction = mesh.applyBoneTransform(0, new Vector4(0, 1, 0, 0));
    expect(direction.toArray()).toEqual([0, 1, 0, 0]);
    mesh.computeBoundingBox();
    expect(mesh.boundingBox?.max.x).toBeCloseTo(4.5, 6);
    const shader = {
      uniforms: {},
      fragmentShader: "#include <lights_fragment_end>",
      vertexShader:
        "#include <skinning_pars_vertex>\n#include <skinbase_vertex>\n#include <skinnormal_vertex>\n#include <skinning_vertex>",
    };
    for (const material of [
      mesh.material,
      mesh.customDepthMaterial,
      mesh.customDistanceMaterial,
    ]) {
      if (!material) throw new Error("Missing deformation pass");
      const program = { ...shader };
      // Include the colour contract for composed lighting hooks; compilation is covered by browser renders.
      material.onBeforeCompile(
        program as Parameters<typeof material.onBeforeCompile>[0],
        {} as Parameters<typeof material.onBeforeCompile>[1],
      );
      expect(program.vertexShader).toContain("skinMatrix += characterExtraSkin");
      expect(program.vertexShader).toContain(
        "skinned += characterExtraSkin * skinVertex",
      );
    }
    let derivedDisposals = 0,
      sourceDisposals = 0;
    mesh.material.addEventListener("dispose", () => derivedDisposals++);
    c.material.addEventListener("dispose", () => sourceDisposals++);
    actor.dispose();
    actor.dispose();
    expect(derivedDisposals).toBe(1);
    expect(sourceDisposals).toBe(0);
  });

  it("rejects incomplete or unavailable extra influences before assembly", () => {
    const c = garment();
    c.mesh.geometry.getAttribute("joints_1").setW(0, 99);
    expect(() =>
      createCharacterModel(c.root, [
        { root: c.root, meshes: [c.mesh], attachments: [] },
      ]),
    ).toThrow("unavailable joint");
    c.mesh.geometry.deleteAttribute("weights_1");
    expect(() =>
      createCharacterModel(c.root, [
        { root: c.root, meshes: [c.mesh], attachments: [] },
      ]),
    ).toThrow("incomplete");
  });
});

describe("Fitted character lighting", () => {
  it("keeps tattoo and outline declarations distinct in an exposed arm shader", () => {
    const { root, mesh } = garment();
    mesh.geometry.getAttribute("position").setXYZ(0, -0.22, 1.15, 0);
    mesh.geometry.setAttribute(
      "_surface",
      new BufferAttribute(new Uint8Array([1, 1, 1]), 1),
    );
    const dispose = configureCharacterSkinning(root, true, root, true);
    try {
      const shader = {
        uniforms: {},
        vertexShader: "#include <skinnormal_vertex>\n#include <begin_vertex>",
        fragmentShader:
          "#include <shadowmap_pars_fragment>\n#include <opaque_fragment>",
      };
      mesh.material.onBeforeCompile(
        shader as Parameters<typeof mesh.material.onBeforeCompile>[0],
        {} as Parameters<typeof mesh.material.onBeforeCompile>[1],
      );
      expect(shader.fragmentShader).toContain("inkDistance");
      // Both effects inject locals into the same GLSL main function.
      const names = Array.from(
        shader.fragmentShader.matchAll(/\bfloat\s+(\w+)\s*=/g),
        (match) => match[1],
      );
      expect(new Set(names).size).toBe(names.length);
    } finally {
      dispose();
    }
  });

  it.each([false, true])(
    "isolates illustrated colour passes on fitted rigs (%s)",
    (fitted) => {
      const c = garment();
      c.material.name = "face";
      c.mesh.geometry.setAttribute(
        "_surface",
        new BufferAttribute(new Uint8Array([1, 1, 1]), 1),
      );
      const actor = createCharacterModel(
        c.root,
        [{ root: c.root, meshes: [c.mesh], attachments: [] }],
        undefined,
        fitted,
      );
      try {
        let count = 0;
        actor.root.traverseVisible((mesh) => {
          if (!(mesh instanceof SkinnedMesh) || Array.isArray(mesh.material)) return;
          count++;
          const material = mesh.material;
          const shader = {
            uniforms: {},
            vertexShader: "#include <skinnormal_vertex>\n#include <begin_vertex>",
            fragmentShader:
              "#include <shadowmap_pars_fragment>\n#include <lights_fragment_end>\n#include <opaque_fragment>",
          };
          material.onBeforeCompile(
            shader as Parameters<typeof material.onBeforeCompile>[0],
            {} as Parameters<typeof material.onBeforeCompile>[1],
          );
          expect(material.toneMapped).toBe(!fitted);
          expect(shader.vertexShader.includes("portraitLightDirection")).toBe(fitted);
          expect(shader.fragmentShader.includes("cheekLine")).toBe(fitted);
          // Both rigs respond to a close camera. Only illustrated faces replace the scene exposure.
          expect(shader.uniforms).toHaveProperty("portraitFocus");
          expect(
            shader.fragmentShader.includes(
              "float sunlight = directionalLights[0].color.r",
            ),
          ).toBe(fitted);
          expect(shader.fragmentShader.includes("hemisphereLights[0].skyColor.b")).toBe(
            fitted,
          );
          expect(shader.fragmentShader).toContain("worldCloudLight()");
          expect(shader.vertexShader).toContain("characterExtraSkin");
          expect(c.material.toneMapped).toBe(true);
        });
        expect(count).toBe(1);
      } finally {
        actor.dispose();
      }
    },
  );
});
