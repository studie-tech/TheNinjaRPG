import { describe, expect, it } from "bun:test";
import { SkinnedMesh } from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { preserveModelSkinWeights } from "@/libs/rendering/world3d/modelSkinWeights";

const model = (extraSet = 1) => {
  const arrays = [
    new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0]),
    new Uint16Array([0, 1, 2, 3, 0, 1, 2, 3, 0, 1, 2, 3]),
    new Float32Array(12).fill(0.125),
    new Uint16Array([4, 5, 6, 7, 4, 5, 6, 7, 4, 5, 6, 7]),
    new Float32Array(12).fill(0.125),
  ];
  const buffers: Uint8Array[] = [];
  const bufferViews = arrays.map((array) => {
    const byteOffset = buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0);
    buffers.push(new Uint8Array(array.buffer));
    return { buffer: 0, byteOffset, byteLength: array.byteLength };
  });
  const binary = Buffer.concat(buffers);
  return JSON.stringify({
    asset: { version: "2.0" },
    buffers: [
      {
        uri: `data:application/octet-stream;base64,${binary.toString("base64")}`,
        byteLength: binary.byteLength,
      },
    ],
    bufferViews,
    accessors: arrays.map((array, index) => ({
      bufferView: index,
      componentType: array instanceof Float32Array ? 5126 : 5123,
      count: 3,
      type: index === 0 ? "VEC3" : "VEC4",
      ...(index === 0 ? { min: [0, 0, 0], max: [1, 1, 0] } : {}),
    })),
    meshes: [
      {
        primitives: [
          {
            attributes: {
              POSITION: 0,
              JOINTS_0: 1,
              WEIGHTS_0: 2,
              [`JOINTS_${extraSet}`]: 3,
              [`WEIGHTS_${extraSet}`]: 4,
            },
          },
        ],
      },
    ],
    skins: [{ joints: [1, 2, 3, 4, 5, 6, 7, 8] }],
    nodes: [
      { mesh: 0, skin: 0 },
      ...Array.from({ length: 8 }, (_, index) => ({ name: `joint-${index}` })),
    ],
    scenes: [{ nodes: [0, 1, 2, 3, 4, 5, 6, 7, 8] }],
    scene: 0,
  });
};

describe("3D model influence loading", () => {
  it("retains the combined eight-weight sum through decoding", async () => {
    const result = await new GLTFLoader()
      .register(preserveModelSkinWeights)
      .parseAsync(model(), "");
    const mesh = result.scene.children.find((object) => object instanceof SkinnedMesh);
    if (!(mesh instanceof SkinnedMesh)) throw new Error("Missing fixture garment");
    const primary = mesh.geometry.getAttribute("skinWeight");
    const extra = mesh.geometry.getAttribute("weights_1");
    for (let vertex = 0; vertex < primary.count; vertex++) {
      let total = 0;
      for (let component = 0; component < 4; component++) {
        expect(primary.getComponent(vertex, component)).toBe(0.125);
        total +=
          primary.getComponent(vertex, component) +
          extra.getComponent(vertex, component);
      }
      expect(total).toBe(1);
    }
    mesh.geometry.dispose();
    mesh.skeleton.dispose();
  });

  it("rejects unsupported additional sets instead of silently deforming with fewer weights", async () => {
    await expect(
      new GLTFLoader().register(preserveModelSkinWeights).parseAsync(model(2), ""),
    ).rejects.toThrow("at most eight");
  });
});
