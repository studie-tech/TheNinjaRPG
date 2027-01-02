import { afterEach, expect, it, vi } from "bun:test";
import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";
import { BufferGeometry, Material, Skeleton } from "three";
import motionReferences from "@/drizzle/data/characterModels/animations.json";
import {
  validateCharacterModelDocument,
  validateCharacterModelResources,
} from "@/server/utils/characterModels";
import { characterModelProfileValidator } from "@/validators/characterModel";
import {
  glb,
  nativeCharacterAnimations,
  nativeCharacterEquipment,
  nativeCharacterModel,
} from "../../setup/nativeCharacterModel";

const variant = nativeCharacterModel().variants.male.main[0]!;
const document = () => ({
  asset: { version: "2.0" },
  nodes: [{ name: "Outfit", mesh: 0, skin: 0 }, { name: "root" }],
  skins: [{ joints: [1] }],
  accessors: [{ count: 3 }],
  meshes: [
    { primitives: [{ attributes: { POSITION: 0, JOINTS_0: 0, WEIGHTS_0: 0 } }] },
  ],
  buffers: [{ byteLength: 0 }],
});

/** A real skinned triangle exercises the importer and its vertex labels without remote artwork. */
const zonedModelParts = (
  zones: number[],
  jointName = "root",
  coverage = 0,
  emitters?: { origins: number[]; heights: number[] },
  skin?: {
    surface?: number;
    channelType?: "VEC3" | "SCALAR";
    channelCount?: number;
    floor?: number;
    primary?: number[];
    additional?: number[];
    primaryJoints?: Uint16Array;
    additionalJoints?: Uint16Array;
    omit?: "JOINTS_0" | "WEIGHTS_0" | "JOINTS_1" | "WEIGHTS_1";
    morph?: boolean;
    rigid?: boolean;
    hands?: boolean;
    sceneNodes?: number[];
  },
) => {
  const arrays = [
    ["POSITION", "VEC3", new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0])],
    ["COLOR_0", "VEC3", new Float32Array(9).fill(1)],
    ["JOINTS_0", "VEC4", skin?.primaryJoints ?? new Uint16Array(12)],
    [
      "WEIGHTS_0",
      "VEC4",
      new Float32Array(skin?.primary ?? [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0]),
    ],
    ...(skin?.additional
      ? ([
          ["JOINTS_1", "VEC4", skin.additionalJoints ?? new Uint16Array(12)],
          ["WEIGHTS_1", "VEC4", new Float32Array(skin.additional)],
        ] as const)
      : []),
    ["_SURFACE", "SCALAR", new Float32Array(3).fill(skin?.surface ?? 4)],
    ["_BODY_REGION", "SCALAR", new Float32Array(3).fill(coverage)],
    [
      "_DYE_CHANNEL",
      skin?.channelType ?? "SCALAR",
      new Float32Array(
        (skin?.channelCount ?? 3) * (skin?.channelType === "VEC3" ? 3 : 1),
      ).fill(1),
    ],
    ...(skin?.floor !== undefined
      ? ([["_CLOTH_FLOOR", "SCALAR", new Float32Array(3).fill(skin.floor)]] as const)
      : []),
    ["_DYE_SHADE", "SCALAR", new Float32Array(3).fill(1)],
    ["_DYE_REGION", "SCALAR", new Float32Array(zones)],
    ...(emitters
      ? ([
          ["_FLAME_ORIGIN", "VEC3", new Float32Array(emitters.origins)],
          ["_FLAME_HEIGHT", "SCALAR", new Float32Array(emitters.heights)],
        ] as const)
      : []),
  ] as const;
  const binary = new Uint8Array(arrays.reduce((sum, [, , a]) => sum + a.byteLength, 0));
  let offset = 0;
  const bufferViews = arrays.map(([, , array]) => {
    const view = { buffer: 0, byteOffset: offset, byteLength: array.byteLength };
    binary.set(new Uint8Array(array.buffer), offset);
    offset += array.byteLength;
    return view;
  });
  const attributes = Object.fromEntries(arrays.map(([name], i) => [name, i]));
  if (skin?.omit) delete attributes[skin.omit];
  const targets = skin?.morph ? [{ POSITION: 0 }] : undefined;
  const nodes: Record<string, unknown>[] = [
    { name: "Outfit", mesh: 0, ...(skin?.rigid ? {} : { skin: 0 }) },
    { name: jointName, ...(skin?.hands ? { children: [2, 3] } : {}) },
    ...(skin?.hands ? [{ name: "hand_r" }, { name: "hand_l" }] : []),
  ];
  const scenes: { nodes: number[]; extras?: Record<string, unknown> }[] = [
    { nodes: skin?.sceneNodes ?? [0, 1] },
  ];
  return {
    data: {
      ...document(),
      nodes,
      skins: skin?.rigid ? [] : [{ joints: skin?.hands ? [1, 2, 3] : [1] }],
      scene: 0,
      scenes,
      buffers: [{ byteLength: binary.byteLength }],
      bufferViews,
      accessors: arrays.map(([, type, a], i) => ({
        bufferView: i,
        componentType: a instanceof Uint16Array ? 5123 : 5126,
        type,
        count: a.length / (type === "VEC4" ? 4 : type === "VEC3" ? 3 : 1),
      })),
      meshes: [{ primitives: [{ attributes, targets }] }],
    },
    binary,
  };
};

const zonedModel = (...args: Parameters<typeof zonedModelParts>) => {
  const { data, binary } = zonedModelParts(...args);
  return glb(data, binary);
};

/** Serve fresh copies of each fixture's model and texture resources and record reads by URL. */
const modelResources = () => {
  const payloads = new Map<string, Uint8Array>();
  const media = (id: string, bytes: Uint8Array) => {
    const url = `https://uploadthing.b-cdn.net/f/${id}`;
    payloads.set(url, bytes);
    return {
      url,
      sha256: createHash("sha256").update(bytes).digest("hex"),
      bytes: bytes.length,
    };
  };
  const resource = (id: string, raw: Uint8Array) => ({
    ...media(id, gzipSync(raw)),
    decodedBytes: raw.length,
  });
  const read = vi.spyOn(globalThis, "fetch").mockImplementation(async (url) => {
    const bytes = payloads.get(String(url));
    if (!bytes) throw new Error("Unexpected model resource");
    return new Response(new Uint8Array(bytes));
  });
  return { resource, media, read };
};

/** Validate one geometry shared by both body variants. */
const validateGeometry = (id: string, raw: Uint8Array) => {
  const { resource } = modelResources(),
    model = nativeCharacterModel(),
    reference = resource(id, raw);
  for (const body of ["male", "female"] as const)
    model.variants[body].main[0]!.media = reference;
  return validateCharacterModelResources(model, null);
};

const validateZonedModel = (
  zones: number[],
  emitters?: Parameters<typeof zonedModel>[3],
) => validateGeometry("native-dye-region-test", zonedModel(zones, "root", 0, emitters));

/** Real embedded tracks exercise importer, source guards and tier compatibility before publication. */
const bakedClothResources = (
  options: {
    stale?: boolean;
    missingMotion?: boolean;
    tierDrift?: boolean;
    additionalBake?: boolean;
    variantSourceDrift?: boolean;
    linkedCloth?: "valid" | "missing" | "wrong-joint" | "duplicate";
  } = {},
) => {
  const model = nativeCharacterModel(),
    { resource } = modelResources();
  const make = (body: "male" | "female", reduced = false) => {
    const { data, binary: original } = zonedModelParts([1, 1, 1], "cloth_skirt");
    const arrays = [
      ["SCALAR", new Float32Array([0, 0.5, 1])],
      [
        "VEC3",
        new Float32Array([
          0,
          0,
          0,
          reduced && options.tierDrift ? 0.2 : 0.1,
          0,
          0,
          0,
          0,
          0,
        ]),
      ],
      ["VEC4", new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1])],
    ] as const;
    const binary = new Uint8Array(
      original.length + arrays.reduce((sum, [, array]) => sum + array.byteLength, 0),
    );
    binary.set(original);
    let offset = original.length;
    const accessors = arrays.map(([type, array]) => {
      binary.set(new Uint8Array(array.buffer), offset);
      const bufferView = data.bufferViews.length;
      data.bufferViews.push({
        buffer: 0,
        byteOffset: offset,
        byteLength: array.byteLength,
      });
      const accessor = data.accessors.length;
      data.accessors.push({
        bufferView,
        componentType: 5126,
        count: 3,
        type,
        ...(type === "SCALAR" ? { min: [0], max: [1] } : {}),
      });
      offset += array.byteLength;
      return accessor;
    });
    data.nodes[1]!.extras = { characterCloth: { length: 0.4, animationOnly: true } };
    data.nodes.push({ name: "root", children: [1] });
    data.scenes[0]!.nodes = [0, 2];
    data.scenes[0]!.extras = {
      characterClothMotionSources: Object.fromEntries(
        Object.entries(motionReferences[body]).map(([name, ref]) => [
          name,
          options.stale ? "f".repeat(64) : ref.sha256,
        ]),
      ),
    };
    const animations = Object.keys(motionReferences[body])
      .filter((name) => !options.missingMotion || name !== "walk")
      .map((name) => ({
        name: `cloth:${name}`,
        samplers: [
          { input: accessors[0], output: accessors[1] },
          { input: accessors[0], output: accessors[2] },
        ],
        channels: [
          { sampler: 0, target: { node: 1, path: "translation" } },
          { sampler: 1, target: { node: 1, path: "rotation" } },
        ],
      }));
    if (options.additionalBake || options.variantSourceDrift) {
      const hash = (reduced && options.variantSourceDrift ? "c" : "b").repeat(64);
      data.scenes[0]!.extras.characterClothMotionVariants = { walk: [hash] };
      animations.push({
        ...animations.find((clip) => clip.name === "cloth:walk")!,
        name: `cloth:walk:${hash}`,
      });
    }
    data.buffers[0]!.byteLength = binary.byteLength;
    return resource(
      `cloth-${body}-${reduced ? "medium" : "full"}`,
      glb({ ...data, animations }, binary),
    );
  };
  for (const body of ["male", "female"] as const) {
    const variant = model.variants[body].main[0]!;
    variant.media = make(body);
    variant.detail = { medium: make(body, true) };
    if (options.linkedCloth) {
      const piece = {
        media: resource(
          `pole-${body}`,
          zonedModel([1, 1, 1], "root", 0, undefined, { rigid: true }),
        ),
        parts: [{ node: "Outfit", skinned: false }],
        attachments: [
          {
            node: "Outfit",
            bone: options.linkedCloth === "wrong-joint" ? "hand_r" : "root",
            clothRoots: [
              options.linkedCloth === "missing" ? "cloth_absent" : "cloth_skirt",
            ],
          },
        ],
      };
      model.variants[body].main.unshift(piece);
      if (options.linkedCloth === "duplicate")
        model.variants[body].main.unshift(structuredClone(piece));
    }
  }
  return model;
};

it("publishes complete revision-matched garment motions without adding presentation payload", async () => {
  const model = await validateCharacterModelResources(bakedClothResources(), null);
  expect(Object.keys(model.presentation.surfaces.male).sort()).toEqual([
    "materials",
    "regions",
  ]);
  expect(model.presentation.surfaces.male.regions).toEqual([1]);
});

it("accepts additional equipment bakes while preserving default source guards", async () => {
  await expect(
    validateCharacterModelResources(
      bakedClothResources({ additionalBake: true }),
      null,
    ),
  ).resolves.toBeDefined();
});

it("accepts a socket linked to its own separately baked decoration roots", async () => {
  await expect(
    validateCharacterModelResources(
      bakedClothResources({ linkedCloth: "valid" }),
      null,
    ),
  ).resolves.toBeDefined();
});

it.each(["missing", "wrong-joint", "duplicate"] as const)(
  "rejects %s decoration ownership before publication",
  async (linkedCloth) => {
    await expect(
      validateCharacterModelResources(bakedClothResources({ linkedCloth }), null),
    ).rejects.toThrow("its own baked roots");
  },
);

it.each([
  [{ stale: true }, "does not match"],
  [{ missingMotion: true }, "every character motion"],
  [{ tierDrift: true }, "preserve baked garment motion"],
  [{ variantSourceDrift: true }, "preserve baked garment motion"],
] as const)(
  "rejects invalid baked garment publication %j",
  async (options, message) => {
    await expect(
      validateCharacterModelResources(bakedClothResources(options), null),
    ).rejects.toThrow(message);
  },
);

/** Small real motion buffers exercise publication validation without downloading production clips. */
const customBodyResources = (motion?: {
  name?: string;
  target?: string;
  duplicateTarget?: boolean;
  times?: readonly number[];
  values?: readonly number[];
  external?: boolean;
  path?: "rotation" | "translation" | "scale";
  quantized?: boolean;
  normalized?: boolean;
}) => {
  const model = nativeCharacterModel("custom-body"),
    { resource, read } = modelResources();
  model.metadata.category = "body";
  const media = resource("custom-body", zonedModel([0, 0, 0]));
  const motions = nativeCharacterAnimations();
  for (const name of Object.keys(motions) as (keyof typeof motions)[]) {
    const options = name === "walk" ? motion : undefined;
    const times = new Float32Array(options?.times ?? [0, 1]),
      ValueArray = options?.quantized ? Int16Array : Float32Array,
      values = new ValueArray(options?.values ?? [0, 0, 0, 0, 1, 0]),
      binary = new Uint8Array(times.byteLength + values.byteLength);
    binary.set(new Uint8Array(times.buffer));
    binary.set(new Uint8Array(values.buffer), times.byteLength);
    motions[name] = resource(
      `custom-${name}`,
      glb(
        {
          asset: { version: "2.0" },
          scene: 0,
          scenes: [{ nodes: [0] }],
          nodes: [
            { name: options?.target ?? "root" },
            ...(options?.duplicateTarget ? [{ name: "root" }] : []),
          ],
          buffers: [
            {
              byteLength: binary.byteLength,
              ...(options?.external ? { uri: "https://example.com/private.bin" } : {}),
            },
          ],
          bufferViews: [
            { buffer: 0, byteLength: times.byteLength },
            { buffer: 0, byteOffset: times.byteLength, byteLength: values.byteLength },
          ],
          accessors: [
            { bufferView: 0, count: times.length, type: "SCALAR", componentType: 5126 },
            {
              bufferView: 1,
              count: values.length / (options?.path === "rotation" ? 4 : 3),
              type: options?.path === "rotation" ? "VEC4" : "VEC3",
              componentType: options?.quantized ? 5122 : 5126,
              normalized: options?.normalized,
            },
          ],
          animations: [
            {
              name: options?.name ?? name,
              samplers: [{ input: 0, output: 1, interpolation: "LINEAR" }],
              channels: [
                {
                  sampler: 0,
                  target: { node: 0, path: options?.path ?? "translation" },
                },
              ],
            },
          ],
        },
        binary,
      ),
    );
  }
  for (const body of ["male", "female"] as const) {
    model.variants[body].main[0]!.media = media;
    model.variants[body].animations = motions;
  }
  return { model, motions, read, resource };
};

/** A distinct rigid item and skinned template exercise motion validation independently of geometry ownership. */
const equipmentResources = (motion?: Parameters<typeof customBodyResources>[0]) => {
  const f = customBodyResources(motion),
    rig = f.resource(
      "custom-equipment-rig",
      zonedModel([0, 0, 0], "root", 0, undefined, { hands: true }),
    );
  for (const body of ["male", "female"] as const)
    f.model.variants[body].main[0]!.media = rig;
  const model = nativeCharacterEquipment(f.model),
    media = f.resource(
      "custom-weapon",
      zonedModel([0, 0, 0], "root", 0, undefined, { rigid: true }),
    );
  for (const body of ["male", "female"] as const) {
    const v = model.variants[body];
    v.main[0]!.media = media;
    v.offhand![0]!.media = media;
    v.motionSets!.main.animations = f.motions;
    v.motionSets!.offhand!.animations = f.motions;
  }
  return { ...f, equipment: model };
};

/** Scene order, independent of node order, determines the template. */
const twoRigModel = (first: "Outfit" | "Other") => {
  const { data, binary } = zonedModelParts([0, 0, 0], "root", 0, undefined, {
    hands: true,
  });
  data.nodes.push({ name: "Other", mesh: 0, skin: 1 }, { name: "otherRoot" });
  data.skins.push({ joints: [5, 1] });
  data.scenes[0]!.nodes = first === "Other" ? [4, 5, 0, 1] : [0, 1, 4, 5];
  return glb(data, binary);
};

it("rejects template joints outside the scene cloned for the character", async () => {
  const f = customBodyResources();
  f.model.variants.male.main[0]!.media = f.resource(
    "detached-root",
    zonedModel([0, 0, 0], "root", 0, undefined, { sceneNodes: [0] }),
  );
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "active model scene",
  );
});

it("requires a common bind transform across weighted joints of a selected skin", async () => {
  const f = customBodyResources(),
    piece = f.model.variants.male.main[0]!,
    { data, binary } = zonedModelParts([0, 0, 0], "root", 0, undefined, {
      hands: true,
      primaryJoints: new Uint16Array([0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0]),
    });
  data.nodes[1]!.scale = [2, 2, 2];
  data.nodes[3]!.translation = [1, 0, 0];
  piece.media = f.resource("consistent-bind", glb(data, binary));
  await expect(validateCharacterModelResources(f.model, null)).resolves.toBeDefined();
  data.nodes[2]!.translation = [1, 0, 0];
  piece.media = f.resource("inconsistent-bind", glb(data, binary));
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "bind transforms are inconsistent",
  );
});

it("rejects a reflected bind transform even on a single weighted joint", async () => {
  const { data, binary } = zonedModelParts([0, 0, 0]);
  data.nodes[1]!.scale = [-1, 1, 1];
  await expect(validateGeometry("reflected-bind", glb(data, binary))).rejects.toThrow(
    "oriented bind transform",
  );
});

it("checks selected skin influences against the body template", async () => {
  const f = customBodyResources(),
    piece = f.model.variants.male.main[0]!;
  piece.media = f.resource("outfit-first", twoRigModel("Outfit"));
  piece.parts = [{ node: "Other", skinned: true }];
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "unavailable joint",
  );
});

it.each(["main", "offhand"] as const)(
  "checks held and stowed %s sockets against the standard body without fetching a rig",
  async (hand) => {
    const { equipment, read } = equipmentResources();
    for (const body of Object.values(equipment.variants)) delete body.motionSets;
    const female = equipment.variants.female;
    const worn = (bone: string) => ({
      ...female.main[0]!,
      attachments: [{ node: "Outfit", bone, dropOnDefeat: false }],
    });
    female.stowed = {
      animations: ["punch"],
      main: [worn("backAttach")],
      offhand: [worn("hipAttach_l")],
    };
    const saved = await validateCharacterModelResources(equipment, null);
    expect(
      read.mock.calls.every(([url]) => String(url).endsWith("custom-weapon")),
    ).toBe(true);
    female.stowed[hand]![0]!.attachments[0]!.bone = "backTypo";
    await expect(validateCharacterModelResources(equipment, saved)).rejects.toThrow(
      "attachment joints",
    );
    delete female.stowed;
    female[hand]![0]!.attachments[0]!.bone = "hand_typo";
    await expect(validateCharacterModelResources(equipment, saved)).rejects.toThrow(
      "attachment joints",
    );
  },
);

it("checks weighted garment joints against the standard body", async () => {
  await expect(
    validateGeometry("glove", zonedModel([1, 1, 1], "index_03_r")),
  ).resolves.toBeDefined();
  vi.restoreAllMocks();
  await expect(
    validateGeometry("bad-glove", zonedModel([1, 1, 1], "index_04_r")),
  ).rejects.toThrow("unavailable joint");
});

it("keeps the standard body compatible with published equipment", async () => {
  const { model } = customBodyResources();
  model.profile = "body";
  await expect(validateCharacterModelResources(model, null)).rejects.toThrow(
    "standard body joints",
  );
});

it("checks rigid pieces against the custom body rig", async () => {
  const f = equipmentResources();
  const socket = f.equipment.variants.male.main[0]!;
  socket.attachments[0]!.bone = "absent";
  f.model.variants.male.main.push(socket);
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "attachment joints",
  );
});

it("checks skinned equipment against its physical hand's motion rig", async () => {
  const f = equipmentResources();
  const piece = f.model.variants.male.main[0]!;
  piece.media = f.resource("other-root", zonedModel([0, 0, 0], "otherRoot"));
  f.equipment.variants.male.offhand!.push(piece);
  await expect(validateCharacterModelResources(f.equipment, null)).rejects.toThrow(
    "unavailable joint",
  );
});

it("allows added cloth joints only where the detail level declares them", async () => {
  const f = customBodyResources(),
    { data, binary } = zonedModelParts([0, 0, 0], "cloth_skirt");
  data.nodes[1]!.extras = { characterCloth: { length: 0.4 } };
  data.nodes.push(
    { name: "root", children: [3] },
    { name: "cloth_waist", children: [1], extras: { characterCloth: { length: 0.1 } } },
  );
  data.skins[0]!.joints.push(3);
  data.scenes[0]!.nodes = [0, 2];
  const main = f.model.variants.male.main;
  const skirt = {
    ...main[0]!,
    media: f.resource("skirt", glb(data, binary)),
  };
  main.push(skirt);
  await expect(validateCharacterModelResources(f.model, null)).resolves.toBeDefined();
  data.nodes[2]!.name = "absent";
  skirt.detail = {
    distant: f.resource("detached-skirt", glb(data, binary)),
  };
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "unavailable joint",
  );
  data.nodes[2]!.name = "root";
  delete data.nodes[1]!.extras;
  skirt.detail = {
    distant: f.resource("unbound-skirt", glb(data, binary)),
  };
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "unavailable joint",
  );
});

it("checks body motions against the first active skin even when it is unselected", async () => {
  const f = equipmentResources({ target: "hand_l" });
  f.model.variants.male.main[0]!.media = f.resource(
    "other-first",
    twoRigModel("Other"),
  );
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "unique body joints",
  );
});

it("requires equipment sockets on the first active skin of the motion template", async () => {
  const f = equipmentResources();
  f.equipment.variants.male.motionSets!.main.rig.media = f.resource(
    "other-first",
    twoRigModel("Other"),
  );
  await expect(validateCharacterModelResources(f.equipment, null)).rejects.toThrow(
    "attachment joints",
  );
});

it("preserves the first body skin across detail levels with the same set of rigs", async () => {
  const f = customBodyResources(),
    piece = f.model.variants.male.main[0]!;
  piece.media = f.resource("outfit-first", twoRigModel("Outfit"));
  await expect(validateCharacterModelResources(f.model, null)).resolves.toBeDefined();
  piece.detail = { distant: f.resource("other-first", twoRigModel("Other")) };
  await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
    "preserve the source rig",
  );
});

it("validates equipment clips against their declared body rig and reuses unchanged validation", async () => {
  const f = equipmentResources();
  const saved = await validateCharacterModelResources(f.equipment, null);
  expect(saved.variants.female.motionSets!.offhand!.animations).toEqual(f.motions);
  expect(
    f.read.mock.calls.filter(([url]) => String(url).endsWith("custom-walk")),
  ).toHaveLength(1);
  f.read.mockClear();
  await validateCharacterModelResources(saved, saved);
  expect(f.read).not.toHaveBeenCalled();
});

it.each(["direct", "nested"])(
  "rejects a %s skinned mesh in a rigid equipment attachment",
  async (kind) => {
    const f = equipmentResources(),
      piece = f.equipment.variants.male.main[0]!,
      { data, binary } = zonedModelParts([1, 1, 1]);
    if (kind === "nested") {
      data.nodes.push({ name: "Socket", children: [0] });
      data.scenes[0]!.nodes = [2, 1];
      piece.attachments[0]!.node = "Socket";
    }
    piece.media = f.resource("skinned-weapon", glb(data, binary));
    await expect(validateCharacterModelResources(f.equipment, null)).rejects.toThrow(
      "Rigid equipment cannot contain a separate skin",
    );
  },
);

it("validates stowed geometry and retains worn sockets through definition publication", async () => {
  const f = equipmentResources(),
    media = f.resource(
      "custom-stowed",
      zonedModel([0, 0, 0], "root", 0, undefined, { rigid: true }),
    );
  for (const body of ["male", "female"] as const) {
    const variants = f.equipment.variants[body];
    const worn = {
      media,
      parts: [{ node: "Outfit", skinned: false }],
      attachments: [{ node: "Outfit", bone: "root", dropOnDefeat: false }],
    };
    variants.stowed = { animations: ["punch"], main: [worn], offhand: [worn] };
  }
  const saved = await validateCharacterModelResources(f.equipment, null);
  expect(saved.variants.female.stowed?.offhand?.[0]?.media).toEqual(media);
  expect(f.read.mock.calls.some(([url]) => String(url).endsWith("custom-stowed"))).toBe(
    true,
  );
  f.read.mockClear();
  await validateCharacterModelResources(saved, saved);
  expect(f.read).not.toHaveBeenCalled();
  const invalid = structuredClone(saved);
  invalid.variants.male.stowed!.main[0]!.parts[0]!.node = "missing-scabbard";
  await expect(validateCharacterModelResources(invalid, null)).rejects.toThrow();
  const socket = saved.variants.male.stowed!.main[0]!.attachments[0]!;
  socket.bone = "absent";
  await expect(validateCharacterModelResources(saved, null)).rejects.toThrow(
    "attachment joints",
  );
  socket.bone = "hand_r";
  expect(characterModelProfileValidator.safeParse(saved).success).toBe(false);
  socket.bone = "root";
  socket.dropOnDefeat = true;
  expect(characterModelProfileValidator.safeParse(saved).success).toBe(false);
});

it("rejects equipment motion channels outside their declared body rig", async () => {
  const f = equipmentResources({ target: "unbound" });
  await expect(validateCharacterModelResources(f.equipment, null)).rejects.toThrow(
    "unique body joints",
  );
});

it("requires stowed sockets and skin weights to bind to the body even with a motion rig", async () => {
  const f = equipmentResources(),
    male = f.equipment.variants.male,
    { data, binary } = zonedModelParts([0, 0, 0], "root", 0, undefined, {
      hands: true,
    });
  data.nodes.push({ name: "custom_socket" });
  data.scenes[0]!.nodes.push(4);
  data.skins[0]!.joints.push(4);
  male.motionSets!.main.rig.media = f.resource("extra-socket", glb(data, binary));
  const worn = (bone: string) => ({
    ...male.main[0]!,
    attachments: [{ node: "Outfit", bone, dropOnDefeat: false }],
  });
  male.stowed = { animations: ["walk"], main: [worn("root")], offhand: [worn("root")] };
  const saved = await validateCharacterModelResources(f.equipment, null);
  male.stowed.main = [worn("custom_socket")];
  await expect(validateCharacterModelResources(f.equipment, saved)).rejects.toThrow(
    "attachment joints",
  );
  delete male.stowed;
  male.main.push({
    ...f.model.variants.male.main[0]!,
    media: f.resource("extra-weight", zonedModel([0, 0, 0], "custom_socket")),
  });
  await expect(validateCharacterModelResources(f.equipment, saved)).rejects.toThrow(
    "unavailable joint",
  );
});

it("rejects equipment attachment bones absent from its declared motion rig", async () => {
  const f = equipmentResources();
  f.equipment.variants.male.motionSets!.main.rig.media = f.resource(
    "custom-rig-without-hands",
    zonedModel([0, 0, 0]),
  );
  await expect(validateCharacterModelResources(f.equipment, null)).rejects.toThrow(
    "attachment joints",
  );
});

it("accepts one physical hand with an explicitly absent offhand motion set", async () => {
  const f = equipmentResources();
  for (const body of ["male", "female"] as const) {
    delete f.equipment.variants[body].offhand;
    f.equipment.variants[body].motionSets!.offhand = undefined;
  }
  await expect(
    validateCharacterModelResources(f.equipment, null),
  ).resolves.toBeDefined();
});

it("requires matched hand variants and complete texture-free equipment motion sets", () => {
  const model = nativeCharacterEquipment(nativeCharacterModel("body"));
  expect(characterModelProfileValidator.safeParse(model).success).toBe(true);
  delete model.variants.male.motionSets!.offhand;
  expect(characterModelProfileValidator.safeParse(model).success).toBe(false);
  delete model.variants.male.offhand;
  model.variants.male.motionSets!.offhand = undefined;
  expect(characterModelProfileValidator.safeParse(model).success).toBe(true);
  Reflect.deleteProperty(model.variants.female.motionSets!.main.animations, "walk");
  expect(characterModelProfileValidator.safeParse(model).success).toBe(false);
});

it("validates each custom body clip once across shared body variants and reuses unchanged validation", async () => {
  const f = customBodyResources();
  const saved = await validateCharacterModelResources(f.model, null);
  expect(saved.variants.female.animations).toEqual(f.motions);
  expect(f.read).toHaveBeenCalledTimes(14);
  f.read.mockClear();
  await validateCharacterModelResources(saved, saved);
  expect(f.read).not.toHaveBeenCalled();
});

it("imports normalized 16-bit rotations while validating shared custom body motions once", async () => {
  const f = customBodyResources({
    path: "rotation",
    quantized: true,
    normalized: true,
    values: [0, 0, 0, 32767, 0, 23170, 0, 23170],
  });
  const saved = await validateCharacterModelResources(f.model, null);
  expect(saved.variants.male.animations).toEqual(f.motions);
  expect(f.read).toHaveBeenCalledTimes(14);
});

it("rejects an external buffer URI in a custom body motion before publication", async () => {
  const { model } = customBodyResources({ external: true });
  await expect(validateCharacterModelResources(model, null)).rejects.toMatchObject({
    issues: [{ path: ["buffers", 0, "uri"] }],
  });
});

it.each([
  [{ name: "idle" }, "incorrect name"],
  [{ target: "another-body-joint" }, "unique body joints"],
  [{ duplicateTarget: true }, "unique body joints"],
  [{ times: [0, 0] }, "finite ordered keyframes"],
  [{ times: [0, 31] }, "finite ordered keyframes"],
  [{ values: [0, 0, 0, Number.NaN, 1, 0] }, "finite ordered keyframes"],
  [
    { path: "rotation", quantized: true, values: [0, 0, 0, 1, 0, 1, 0, 1] },
    "unique body joints",
  ],
  [{ quantized: true, normalized: true }, "unique body joints"],
  [{ path: "scale", quantized: true, normalized: true }, "unique body joints"],
] as const)(
  "rejects invalid custom body motion %j before publication",
  async (motion, message) => {
    const f = customBodyResources(motion);
    await expect(validateCharacterModelResources(f.model, null)).rejects.toThrow(
      message,
    );
  },
);

it("bounds melee distances and reserves them for rigs with custom animations", () => {
  const { model } = customBodyResources();
  const body = model.variants.male;
  body.meleeReach = "stationary";
  expect(characterModelProfileValidator.safeParse(model).success).toBe(true);
  body.meleeReach = { slash: 1.25, thrust: 1.6, punch: 1.35 };
  expect(characterModelProfileValidator.safeParse(model).success).toBe(true);
  for (const distance of [0, -1, 9, Infinity]) {
    body.meleeReach.punch = distance;
    expect(characterModelProfileValidator.safeParse(model).success).toBe(false);
  }
  body.meleeReach = "stationary";
  delete body.animations;
  expect(characterModelProfileValidator.safeParse(model).success).toBe(false);
});

it("requires a complete texture-free custom motion set on a skinned body", () => {
  const f = customBodyResources();
  expect(characterModelProfileValidator.safeParse(f.model).success).toBe(true);
  const incomplete = structuredClone(f.model);
  Reflect.deleteProperty(incomplete.variants.male.animations!, "walk");
  expect(characterModelProfileValidator.safeParse(incomplete).success).toBe(false);
  f.model.metadata.category = "equipment";
  expect(characterModelProfileValidator.safeParse(f.model).success).toBe(false);
  f.model.metadata.category = "body";
  f.model.variants.male.main[0]!.parts[0]!.skinned = false;
  expect(characterModelProfileValidator.safeParse(f.model).success).toBe(false);
  f.model.variants.male.main[0]!.parts[0]!.skinned = true;
  f.motions.walk.decodedBytes = 2 * 1024 * 1024 + 1;
  expect(characterModelProfileValidator.safeParse(f.model).success).toBe(false);
  f.motions.walk.decodedBytes = 200;
  f.motions.walk.textures = [
    {
      url: "https://uploadthing.b-cdn.net/f/custom-motion-image",
      sha256: "b".repeat(64),
      bytes: 100,
      width: 1,
      height: 1,
    },
  ];
  expect(characterModelProfileValidator.safeParse(f.model).success).toBe(false);
});

it("checks shared WebP textures once per declaration and requires static extended headers", async () => {
  const { default: sharp } = await import("sharp");
  const source = sharp({
    create: { width: 16, height: 16, channels: 3, background: "red" },
  });
  const { resource, media, read } = modelResources(),
    model = nativeCharacterModel(),
    raw = zonedModel([1, 1, 1]),
    geometry = resource("textured-outfit", raw),
    lower = resource("textured-outfit-distant", raw);
  const validate = (bytes: Buffer, width = 16) => {
    const texture = { ...media("outfit-image", bytes), width: 16, height: 16 };
    for (const body of Object.values(model.variants)) {
      body.main[0]!.media = { ...geometry, textures: [{ ...texture, width }] };
      body.main[0]!.detail = { distant: { ...lower, textures: [texture] } };
    }
    return validateCharacterModelResources(model, null);
  };
  const valid = await source.clone().withMetadata().webp().toBuffer();
  await expect(validate(valid)).resolves.toBeDefined();
  expect(
    read.mock.calls.filter(([url]) => String(url).endsWith("outfit-image")),
  ).toHaveLength(1);
  await expect(validate(valid, 15)).rejects.toThrow("dimensions");
  for (const lossless of [true, false]) {
    const bytes = await source.clone().webp({ lossless }).toBuffer();
    expect(bytes.toString("ascii", 12, 16)).toBe(lossless ? "VP8L" : "VP8 ");
    await expect(validate(bytes)).rejects.toThrow("VP8X");
  }
});

it("imports garment dye regions without treating their fabric as natural body coverage", async () => {
  const result = await validateZonedModel([2, 2, 2]);
  expect(result.presentation.surfaces).toEqual({
    male: { materials: ["cloth"], regions: [2] },
    female: { materials: ["cloth"], regions: [2] },
  });
});

it("rejects invalid surface, dye channel and floor attributes before publication", async () => {
  const validate = (attributes: Parameters<typeof zonedModel>[4]) =>
    validateGeometry(
      "native-labels",
      zonedModel([1, 1, 1], "root", 0, undefined, attributes),
    );
  await expect(validate({ surface: 9 })).rejects.toThrow("bounded integer codes");
  await expect(validate({ channelType: "VEC3" })).rejects.toThrow(
    "label each model vertex",
  );
  await expect(validate({ channelCount: 4 })).rejects.toThrow(
    "label each model vertex",
  );
  await expect(validate({ floor: 0.1 })).rejects.toThrow("bounded local clearances");
});

it("rejects incomplete or invalid garment dye labels before publication", async () => {
  await expect(validateZonedModel([2, 2])).rejects.toThrow("label each model vertex");
  await expect(validateZonedModel([2, 8, 2])).rejects.toThrow("invalid cloth region");
});

it.each([
  { width: 2, channels: ["18"], regions: [1, 7] },
  { width: 2, channels: ["08"], regions: [1] },
  { width: 2, channels: ["11"], region: 8, regions: null },
  { width: 514, channels: Array(257).fill("11"), regions: null },
  { width: 2, channels: ["1"], regions: null },
  { width: 2, channels: ["19"], regions: null },
  { width: 8192, channels: ["11"], regions: null },
])("validates painted masks with the renderer's decoder: %j", async (mask) => {
  const { regions, ...dyes } = mask;
  const { data, binary } = zonedModelParts([1, 1, 1]);
  const materials = [
    {
      extras: {
        characterDyes: {
          version: 1,
          surface: 4,
          region: 7,
          height: 1,
          reference: 0.25,
          ...dyes,
        },
      },
    },
  ];
  const pending = validateGeometry(
    "native-painted-mask-test",
    glb({ ...data, materials }, binary),
  );
  if (regions) {
    expect((await pending).presentation.surfaces.male).toEqual({
      materials: ["cloth", "fur"],
      regions: [...regions],
    });
  } else await expect(pending).rejects.toThrow();
});

it.each(["valid", "stale", "invalid", "released"] as const)(
  "validates %s ground-contact metadata before saving geometry",
  async (kind) => {
    const model = nativeCharacterModel(),
      { resource } = modelResources();
    for (const body of ["male", "female"] as const) {
      const { data, binary } = zonedModelParts([1, 1, 1], "root", 0, undefined, {
        rigid: kind === "released",
      });
      data.scenes[0]!.extras = {
        characterGroundContact: {
          version: 1,
          motions: {
            die: [
              {
                source:
                  kind === "stale" ? "f".repeat(64) : motionReferences[body].die.sha256,
                times: [0, 0.5, 1],
                heights: [0, kind === "invalid" ? -0.02 : 0.02, 0.01],
              },
            ],
          },
        },
      };
      const variant = model.variants[body].main[0]!;
      variant.media = resource(`contact-${body}`, glb(data, binary));
      if (kind === "released") {
        variant.parts[0]!.skinned = false;
        variant.attachments = [{ node: "Outfit", bone: "root" }];
      }
    }
    const pending = validateCharacterModelResources(model, null);
    if (kind === "valid") await expect(pending).resolves.toBeDefined();
    else
      await expect(pending).rejects.toThrow(
        kind === "stale"
          ? "body motions"
          : kind === "released"
            ? "Released equipment"
            : undefined,
      );
  },
);
it("validates every authored emitter before publishing a model", async () => {
  const emitters = {
    origins: [0, 0, 0, 0, 0.2, 0, 0, 0.4, 0],
    heights: [0.2, 0.3, 0.4],
  };
  await expect(validateZonedModel([2, 2, 2], emitters)).resolves.toBeDefined();
  await expect(
    validateZonedModel([2, 2, 2], { ...emitters, origins: [0, 0, 0] }),
  ).rejects.toThrow("label each model vertex");
  await expect(
    validateZonedModel([2, 2, 2], { ...emitters, heights: [0.2, 0, 0.4] }),
  ).rejects.toThrow();
  await expect(
    validateZonedModel([2, 2, 2], {
      ...emitters,
      origins: [0, 0, 0, 0, Number.NaN, 0, 0, 0, 0],
    }),
  ).rejects.toThrow();
});
it.each(["active", "inactive"] as const)(
  "disposes the %s outfit and its shared material once after validation",
  async (scene) => {
    const { data, binary } = zonedModelParts([1, 1, 1]);
    // Supplying normals and tangents without vertex colors keeps the loader's original material.
    const primitive = data.meshes[0]!.primitives[0]!;
    const attributes = primitive.attributes;
    attributes.NORMAL = attributes.COLOR_0!;
    attributes.TANGENT = attributes.WEIGHTS_0!;
    delete attributes.COLOR_0;
    Object.assign(primitive, { material: 0 });
    if (scene === "inactive") data.scenes.unshift({ nodes: [] });
    const geometry = vi.spyOn(BufferGeometry.prototype, "dispose");
    const material = vi.spyOn(Material.prototype, "dispose");
    const skeleton = vi.spyOn(Skeleton.prototype, "dispose");
    const pending = validateGeometry(
      "shared-material",
      glb({ ...data, materials: [{}] }, binary),
    );
    if (scene === "active") await expect(pending).resolves.toBeDefined();
    else await expect(pending).rejects.toThrow("Outfit");
    expect(geometry).toHaveBeenCalledTimes(1);
    expect(material).toHaveBeenCalledTimes(1);
    expect(skeleton).toHaveBeenCalledTimes(1);
  },
);
it("rejects a selected part outside the active model scene", async () => {
  const raw = zonedModel([1, 1, 1], "root", 0, undefined, { sceneNodes: [1] });
  await expect(validateGeometry("detached-outfit", raw)).rejects.toThrow("Outfit");
});
it("allows a detached node only while it is unused by the design", async () => {
  const { resource } = modelResources(),
    model = nativeCharacterModel(),
    raw = zonedModel([1, 1, 1], "Belt", 0, undefined, { rigid: true, sceneNodes: [0] }),
    media = resource("detached-belt", raw);
  for (const body of Object.values(model.variants)) {
    const piece = body.main[0]!;
    piece.parts[0]!.skinned = false;
    piece.media = media;
  }
  await expect(validateCharacterModelResources(model, null)).resolves.toBeDefined();
  model.variants.male.main[0]!.attachments = [{ node: "Belt", bone: "root" }];
  await expect(validateCharacterModelResources(model, null)).rejects.toThrow("Belt");
});
it("accepts bounded native geometry and the selected named skinned part", () => {
  expect(() => validateCharacterModelDocument(glb(document()), variant)).not.toThrow();
  const missing = document();
  missing.nodes[0]!.name = "Another part";
  expect(() => validateCharacterModelDocument(glb(missing), variant)).toThrow(
    "uniquely named",
  );
  const duplicate = document();
  duplicate.nodes.push({ name: "Outfit" });
  expect(() => validateCharacterModelDocument(glb(duplicate), variant)).toThrow(
    "uniquely named",
  );
  const rig = document();
  rig.skins[0]!.joints = [99];
  expect(() => validateCharacterModelDocument(glb(rig), variant)).toThrow("rig");
});
it.each(["first", "last"] as const)(
  "rejects an unnamed joint when the invalid mesh is the %s child of a skinned part",
  async (order) => {
    const { data, binary } = zonedModelParts([1, 1, 1]);
    data.nodes[0] = { name: "Outfit", children: order === "first" ? [3, 2] : [2, 3] };
    data.nodes.push({ mesh: 0, skin: 0 }, { mesh: 0, skin: 1 }, {});
    data.skins.push({ joints: [4] });
    data.scenes[0]!.nodes.push(4);
    await expect(validateGeometry("grouped-outfit", glb(data, binary))).rejects.toThrow(
      "missing or duplicate joints",
    );
  },
);
it("checks joint names on nested skins below a selected part", () => {
  const data = {
    ...document(),
    nodes: [
      { mesh: 0, skin: 0, children: [2] },
      { name: "root" },
      { mesh: 0, skin: 1 },
      { name: "extra" },
      { name: "Outfit", children: [0] },
    ],
    skins: [{ joints: [1] }, { joints: [1, 3] }],
  };
  expect(() => validateCharacterModelDocument(glb(data), variant)).not.toThrow();
  data.nodes[3]!.name = "root";
  expect(() => validateCharacterModelDocument(glb(data), variant)).toThrow(
    "missing or duplicate joints",
  );
});
it("accepts declared cloth links and rejects controls outside the skin or their reserved namespace", () => {
  const data = {
    ...document(),
    nodes: [
      { name: "Outfit", mesh: 0, skin: 0, children: [1] },
      { name: "cloth_cape_tail", extras: { characterCloth: { length: 0.4 } } },
    ],
  };
  expect(() => validateCharacterModelDocument(glb(data), variant)).not.toThrow();
  const invalid = structuredClone(data);
  invalid.nodes[1]!.extras!.characterCloth.length = -1;
  expect(() => validateCharacterModelDocument(glb(invalid), variant)).toThrow();
  invalid.nodes[1]!.extras!.characterCloth.length = 0.4;
  invalid.nodes[1]!.name = "spine_03";
  expect(() => validateCharacterModelDocument(glb(invalid), variant)).toThrow(
    "reserved joint names",
  );
  data.skins[0]!.joints = [0];
  expect(() => validateCharacterModelDocument(glb(data), variant)).toThrow(
    "reserved joint names",
  );
});
it("accepts bounded rigid unlit flames and rejects skin-bound or lit emitters", () => {
  const data = {
    ...document(),
    materials: [
      {
        extensions: { KHR_materials_unlit: {} },
        extras: { characterFlame: { origin: [0, 1, 0], height: 0.6 } },
      },
    ],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, material: 0 }] }],
  };
  expect(() => validateCharacterModelDocument(glb(data), variant)).toThrow(
    "rigid unlit",
  );
  const rigid = { ...data, nodes: [{ name: "Outfit", mesh: 0 }] },
    selection = {
      ...variant,
      parts: [{ node: "Outfit", skinned: false }],
      attachments: [],
    };
  expect(() => validateCharacterModelDocument(glb(rigid), selection)).not.toThrow();
  const lit = structuredClone(rigid);
  lit.materials[0]!.extensions = {} as never;
  expect(() => validateCharacterModelDocument(glb(lit), selection)).toThrow(
    "rigid unlit",
  );
  rigid.materials[0]!.extras.characterFlame.height = -1;
  expect(() => validateCharacterModelDocument(glb(rigid), selection)).toThrow();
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
it.each(["parent-first", "child-first"])(
  "limits model hierarchies to 128 edges with %s node order",
  (order) => {
    const validate = (depth: number) => {
      const base = document();
      const chain = Array.from({ length: depth + 1 }, (_, index) => {
        const child = order === "parent-first" ? index + 1 : index - 1;
        return child < 0 || child > depth
          ? {}
          : { children: [base.nodes.length + child] };
      });
      return validateCharacterModelDocument(
        glb({ ...base, nodes: [...base.nodes, ...chain] }),
        variant,
      );
    };
    expect(() => validate(128)).not.toThrow();
    expect(() => validate(129)).toThrow("hierarchy");
  },
);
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
it("checks decoded triangle indices against vertex counts at every detail level", async () => {
  const { resource } = modelResources(),
    model = nativeCharacterModel();
  const indexed = (last: number) => {
    const { data, binary } = zonedModelParts([1, 1, 1]);
    const indices = new Uint16Array([0, 1, last]);
    const bytes = new Uint8Array(binary.length + indices.byteLength);
    bytes.set(binary);
    bytes.set(new Uint8Array(indices.buffer), binary.length);
    data.buffers[0]!.byteLength = bytes.length;
    Object.assign(data.meshes[0]!.primitives[0]!, { indices: data.accessors.length });
    data.accessors.push({
      bufferView: data.bufferViews.length,
      count: 3,
      componentType: 5123,
      type: "SCALAR",
    });
    data.bufferViews.push({
      buffer: 0,
      byteOffset: binary.length,
      byteLength: indices.byteLength,
    });
    return resource(`triangle-${last}`, glb(data, bytes));
  };
  const full = indexed(2);
  for (const body of Object.values(model.variants)) body.main[0]!.media = full;
  const saved = await validateCharacterModelResources(model, null);
  const piece = model.variants.male.main[0]!;
  piece.detail = { distant: indexed(3) };
  await expect(validateCharacterModelResources(model, saved)).rejects.toThrow(
    "missing vertex",
  );
  delete piece.detail;
  piece.media = indexed(42);
  await expect(validateCharacterModelResources(model, saved)).rejects.toThrow(
    "missing vertex",
  );
});

it.each([
  { type: "VEC3", componentType: 5123 },
  { type: "SCALAR", componentType: 5122 },
  { type: "SCALAR", componentType: 5126 },
  { type: "SCALAR", componentType: 5123, normalized: true },
])("rejects invalid triangle index layout %j", (layout) => {
  const data = document();
  Object.assign(data.meshes[0]!.primitives[0]!, { indices: 1 });
  data.accessors.push({ count: 3, ...layout });
  expect(() => validateCharacterModelDocument(glb(data), variant)).toThrow(
    "unsigned scalar",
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

it.each(["JOINTS_0", "WEIGHTS_0", "JOINTS_1", "WEIGHTS_1"] as const)(
  "rejects a skinned model missing %s before publication",
  async (omit) => {
    await expect(
      validateGeometry(
        "missing-influences",
        zonedModel([0, 0, 0], "root", 0, undefined, {
          additional: Array(12).fill(0),
          omit,
        }),
      ),
    ).rejects.toThrow(
      omit.endsWith("0")
        ? "skin data is missing"
        : "additional skin weights are incomplete",
    );
  },
);

it.each(["JOINTS_0", "JOINTS_1"] as const)(
  "checks weighted %s indices against the source skin and ignores padding",
  async (set) => {
    const indices = new Uint16Array(12).fill(5);
    indices[0] = 0;
    indices[4] = 0;
    indices[11] = 0;
    const validate = () =>
      validateGeometry(
        "skin-joints",
        zonedModel([0, 0, 0], "root", 0, undefined, {
          primary: [1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, set === "JOINTS_0" ? 1 : 0],
          ...(set === "JOINTS_0"
            ? { primaryJoints: indices }
            : {
                additional: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1],
                additionalJoints: indices,
              }),
        }),
      );
    await expect(validate()).resolves.toBeDefined();
    vi.restoreAllMocks();
    indices[11] = 5;
    await expect(validate()).rejects.toThrow("unavailable joint");
  },
);

it.each(["primaryJoints", "additionalJoints", "primary", "additional"] as const)(
  "rejects a short skin attribute (%s)",
  async (set) => {
    await expect(
      validateGeometry(
        "short-joints",
        zonedModel([0, 0, 0], "root", 0, undefined, {
          additional: Array(12).fill(0),
          [set]: set.endsWith("Joints") ? new Uint16Array(8) : Array(8).fill(0),
        }),
      ),
    ).rejects.toThrow("skin attributes do not match");
  },
);

it("rejects unresolved morph targets on skinned parts before publication", async () => {
  const raw = zonedModel([1, 1, 1], "root", 0, undefined, { morph: true });
  await expect(validateGeometry("morph-target", raw)).rejects.toThrow(
    "morphs must be resolved",
  );
});

it("rejects a skin with no weighted joint to establish its bind transform", async () => {
  await expect(
    validateGeometry(
      "empty-skin",
      zonedModel([0, 0, 0], "root", 0, undefined, {
        primary: Array(12).fill(0),
        additional: Array(12).fill(0),
      }),
    ),
  ).rejects.toThrow("weighted joint");
});

it.each(["primary", "additional"] as const)(
  "rejects negative and nonfinite %s skin influences before publishing geometry",
  async (set) => {
    for (const value of [-0.00001, Number.NaN, Number.POSITIVE_INFINITY]) {
      const weights = [1, value, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
      await expect(
        validateGeometry(
          "invalid-influences",
          zonedModel([0, 0, 0], "root", 0, undefined, { [set]: weights }),
        ),
      ).rejects.toThrow("skin weights must be finite and nonnegative");
      vi.restoreAllMocks();
    }
  },
);

it("inspects every detail resource and rejects lost dyes, rigs or body coverage", async () => {
  const model = nativeCharacterModel(),
    { resource, read } = modelResources();
  const reference = (name: string, zones: number[], jointName = "root", coverage = 2) =>
    resource(`detail-${name}`, zonedModel(zones, jointName, coverage));
  const full = reference("full", [2, 2, 2]),
    lower = reference("lower", [2, 2, 2]),
    invalid = reference("invalid", [1, 1, 1]);
  for (const body of ["male", "female"] as const) {
    const row = model.variants[body].main[0]!;
    row.media = full;
    row.detail = { distant: lower };
  }
  const checked = await validateCharacterModelResources(model, null);
  expect(checked.presentation.surfaces.male.regions).toEqual([2]);
  expect(read.mock.calls.some(([url]) => url === lower.url)).toBe(true);
  model.variants.female.main[0]!.detail!.distant = invalid;
  await expect(validateCharacterModelResources(model, null)).rejects.toThrow(
    "preserve every dye surface",
  );
  model.variants.female.main[0]!.detail!.distant = reference(
    "wrong-rig",
    [2, 2, 2],
    "pelvis",
  );
  await expect(validateCharacterModelResources(model, null)).rejects.toThrow(
    "preserve the source rig",
  );
  model.variants.female.main[0]!.detail!.distant = reference(
    "wrong-coverage",
    [2, 2, 2],
    "root",
    0,
  );
  await expect(validateCharacterModelResources(model, null)).rejects.toThrow(
    "preserve body coverage",
  );
});

it("keeps cloth distance constraints within the garment's declared joints", () => {
  const data = {
    ...document(),
    nodes: [
      { name: "Outfit", mesh: 0, skin: 0, children: [1] },
      {
        name: "cloth_cape_root",
        children: [2],
        extras: { characterCloth: { length: 0.2, neighbors: ["cloth_cape_tip"] } },
      },
      {
        name: "cloth_cape_tip",
        extras: { characterCloth: { length: 0.2, neighbors: [] as string[] } },
      },
    ],
    skins: [{ joints: [1, 2] }],
  };
  expect(() => validateCharacterModelDocument(glb(data), variant)).not.toThrow();
  data.nodes[1]!.extras!.characterCloth.neighbors = ["cloth_missing"];
  expect(() => validateCharacterModelDocument(glb(data), variant)).toThrow(
    "another declared garment joint",
  );
  data.nodes[1]!.extras!.characterCloth.neighbors = ["cloth_cape_root"];
  expect(() => validateCharacterModelDocument(glb(data), variant)).toThrow(
    "another declared garment joint",
  );
});

it("bounds dense cloth panels while accepting a full vertex-control grid", () => {
  const panel = (count: number) => ({
    ...document(),
    nodes: [
      {
        name: "Outfit",
        mesh: 0,
        skin: 0,
        children: Array.from({ length: count }, (_, i) => i + 1),
      },
      ...Array.from({ length: count }, (_, i) => ({
        name: `cloth_panel_${i}`,
        extras: { characterCloth: { length: 0.1 } },
      })),
    ],
    skins: [{ joints: Array.from({ length: count }, (_, i) => i + 1) }],
  });
  expect(() => validateCharacterModelDocument(glb(panel(25)), variant)).not.toThrow();
  expect(() => validateCharacterModelDocument(glb(panel(32)), variant)).not.toThrow();
  expect(() => validateCharacterModelDocument(glb(panel(33)), variant)).toThrow(
    "at most 32 secondary cloth joints",
  );
});
