import { afterEach, expect, it, vi } from "bun:test";
import {
  validateCharacterModelDocument,
  validateCharacterModelResources,
} from "@/server/utils/characterModels";
import { nativeCharacterModel } from "../../setup/nativeCharacterModel";

const variant = nativeCharacterModel().variants.male.main[0]!;
const document = () => ({
  asset: { version: "2.0" },
  nodes: [{ name: "Outfit", mesh: 0, skin: 0 }, { name: "root" }],
  skins: [{ joints: [1] }],
  accessors: [{ count: 3 }],
  meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
  buffers: [{ byteLength: 0 }],
});
const glb = (data: unknown) => {
  const json = new TextEncoder().encode(JSON.stringify(data));
  const size = Math.ceil(json.length / 4) * 4;
  const bytes = new Uint8Array(20 + size);
  bytes.fill(32, 20);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, 0x46546c67, true);
  view.setUint32(4, 2, true);
  view.setUint32(8, bytes.length, true);
  view.setUint32(12, size, true);
  view.setUint32(16, 0x4e4f534a, true);
  bytes.set(json, 20);
  return bytes;
};
it("accepts bounded native geometry and the selected named skinned part", () => {
  expect(() => validateCharacterModelDocument(glb(document()), variant)).not.toThrow();
  const missing = document();
  missing.nodes[0]!.name = "Another part";
  expect(() => validateCharacterModelDocument(glb(missing), variant)).toThrow(
    "uniquely named",
  );
  const rig = document();
  rig.skins[0]!.joints = [99];
  expect(() => validateCharacterModelDocument(glb(rig), variant)).toThrow("rig");
});
it("rejects unsafe dependencies and decompression allocations before parsing geometry", () => {
  expect(() =>
    validateCharacterModelDocument(
      glb({
        ...document(),
        buffers: [{ byteLength: 3, uri: "https://example.com/data" }],
      }),
      variant,
    ),
  ).toThrow();
  expect(() =>
    validateCharacterModelDocument(
      glb({
        ...document(),
        images: [{ uri: "model-texture:" + "b".repeat(64), mimeType: "image/png" }],
      }),
      variant,
    ),
  ).toThrow("declared image");
  expect(() =>
    validateCharacterModelDocument(
      glb({ ...document(), buffers: [{ byteLength: -1 }] }),
      variant,
    ),
  ).toThrow();
  const view = {
    byteLength: 1,
    extensions: { EXT_meshopt_compression: { count: 100000, byteStride: 256 } },
  };
  expect(() =>
    validateCharacterModelDocument(
      glb({ ...document(), bufferViews: [view, view] }),
      variant,
    ),
  ).toThrow("size limit");
});
it("rejects cycles and repeated children even outside the selected mesh", () => {
  const cyclic = {
    ...document(),
    nodes: [...document().nodes, { name: "Hidden", children: [2] }],
  };
  expect(() => validateCharacterModelDocument(glb(cyclic), variant)).toThrow(
    "hierarchy",
  );
  const repeated = {
    ...document(),
    nodes: [...document().nodes, { children: [1, 1] }],
  };
  expect(() => validateCharacterModelDocument(glb(repeated), variant)).toThrow(
    "repeated children",
  );
});
it("bounds triangle counts, validates attributes and requires dye labels on coloured meshes", () => {
  const base = document();
  base.accessors[0]!.count = 300001;
  expect(() => validateCharacterModelDocument(glb(base), variant)).toThrow();
  expect(() =>
    validateCharacterModelDocument(
      glb({
        ...document(),
        meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 99 }] }],
      }),
      variant,
    ),
  ).toThrow("indices");
  expect(() =>
    validateCharacterModelDocument(
      glb({
        ...document(),
        meshes: [{ primitives: [{ attributes: { POSITION: 0, COLOR_0: 0 } }] }],
      }),
      variant,
    ),
  ).toThrow("dye labels");
  expect(() =>
    validateCharacterModelDocument(
      glb({ ...document(), accessors: [{ count: 4 }] }),
      variant,
    ),
  ).toThrow("complete triangles");
  const invalid = glb(document());
  new DataView(invalid.buffer).setUint32(8, 1, true);
  expect(() => validateCharacterModelDocument(invalid, variant)).toThrow("binary");
});

afterEach(() => vi.restoreAllMocks());
it("derives unchanged surfaces from the saved model without downloading geometry again", async () => {
  const previous = nativeCharacterModel(),
    draft = structuredClone(previous);
  draft.presentation!.surfaces.male = { materials: ["gem"], regions: [7] };
  draft.metadata.defaultColor = "blue";
  const result = await validateCharacterModelResources(draft, previous);
  expect(result.presentation.surfaces).toEqual(previous.presentation!.surfaces);
  expect(result.metadata.defaultColor).toBe("blue");
});

it("preserves the role of core designs used by player appearance recipes", async () => {
  const previous = nativeCharacterModel("body");
  previous.metadata.category = "body";
  const input = structuredClone(previous);
  input.metadata.category = "equipment";
  await expect(validateCharacterModelResources(input, previous)).rejects.toThrow(
    "keep their role",
  );
});
