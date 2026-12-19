import { createHash, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { BufferGeometry, Material, Skeleton } from "three";
import { z } from "zod";
import motionReferences from "@/drizzle/data/characterModels/animations.json";
import type { CharacterModelDyeMask } from "@/libs/characterSprites/dyeMasks";
import { readCharacterModelDyeMask } from "@/libs/characterSprites/dyeMasks";
import { readCharacterImage } from "@/libs/characterSprites/import";
import { CHARACTER_CORE_PROFILES } from "@/libs/characterSprites/library";
import { readWorldMediaResource } from "@/libs/rendering/world3d/mediaResource";
import { servedUfsUrl } from "@/libs/uploadthing";
import { chunkArray } from "@/utils/array";
import { canonicalJson } from "@/utils/canonicalJson";
import { textureImageUrl } from "@/utils/image";
import {
  type CharacterModelProfile,
  characterClothValidator,
  characterFlameValidator,
  characterModelProfileValidator,
} from "@/validators/characterModel";
import { characterMaterials } from "@/validators/characterSprites";

/** Validate changed geometry and derive actual surface controls before a definition can be published or saved. */
export const validateCharacterModelResources = async (
  input: CharacterModelProfile,
  previous: CharacterModelProfile | null,
) => {
  const model = characterModelProfileValidator.parse(input);
  if (!model.presentation)
    throw new Error("Provide native thumbnails and surface metadata.");
  if (
    previous &&
    CHARACTER_CORE_PROFILES.some((id) => id === model.profile) &&
    model.metadata.category !== previous.metadata.category
  )
    throw new Error("Core character designs must keep their role.");
  const levels = (
    variant: CharacterModelProfile["variants"]["male"]["main"][number],
  ) => [
    variant,
    ...Object.values(variant.detail ?? {}).flatMap((media) =>
      media ? [{ ...variant, media }] : [],
    ),
  ];
  const equipmentMotions = (body: CharacterModelProfile["variants"]["male"]) =>
    [body.motionSets?.main, body.motionSets?.offhand].filter(
      (set) => set !== undefined,
    );
  const appearances = (body: CharacterModelProfile["variants"]["male"]) => [
    body.main,
    body.offhand ?? [],
    body.stowed?.main ?? [],
    body.stowed?.offhand ?? [],
  ];
  const pieces = (body: CharacterModelProfile["variants"]["male"]) => [
    ...appearances(body).flat(),
    ...equipmentMotions(body).map(({ rig }) => ({
      ...rig,
      attachments: [],
    })),
  ];
  const variants = Object.values(model.variants).flatMap((body) =>
    pieces(body).flatMap(levels),
  );
  const unchanged = new Set(
    (["male", "female"] as const).filter(
      (body) =>
        previous?.presentation &&
        canonicalJson(previous.variants[body]) === canonicalJson(model.variants[body]),
    ),
  );
  const changed = new Map(
    (["male", "female"] as const)
      .filter((body) => !unchanged.has(body))
      .flatMap((body) =>
        pieces(model.variants[body])
          .flatMap(levels)
          .map((variant) => [canonicalJson(variant), variant] as const),
      ),
  );
  const resources = new Map(
    [
      ...variants.flatMap((variant) => [
        variant.media,
        ...(variant.media.textures ?? []),
      ]),
      ...Object.values(model.variants).flatMap((body) => [
        ...Object.values(body.animations ?? {}),
        ...equipmentMotions(body).flatMap(({ animations }) =>
          Object.values(animations),
        ),
      ]),
    ].map((entry) => [entry.sha256, entry]),
  );
  if (
    [...resources.values()].reduce((sum, entry) => sum + entry.bytes, 0) >
    32 * 1024 * 1024
  )
    throw new Error(
      "A character design must use at most 32 MB of compressed model and texture data.",
    );
  const surfaces = new Map<
    string,
    Awaited<ReturnType<typeof inspectCharacterModelSurfaces>>
  >();
  const joints = new Map<string, Set<string>>();
  for (const batch of chunkArray([...changed.values()], 4)) {
    await Promise.all(
      batch.map(async (variant) => {
        const { readModelMedia } = await import("@/libs/rendering/world3d/modelMedia");
        const bytes = await readModelMedia(variant.media, AbortSignal.timeout(30_000));
        joints.set(
          canonicalJson(variant),
          validateCharacterModelDocument(bytes, variant),
        );
        surfaces.set(
          canonicalJson(variant),
          await inspectCharacterModelSurfaces(bytes),
        );
        const { default: sharp } = await import("sharp");
        await Promise.all(
          (variant.media.textures ?? []).map(async (texture) => {
            const bytes = await readWorldMediaResource(
              texture,
              AbortSignal.timeout(30_000),
            );
            const info = await sharp(bytes, {
              limitInputPixels: 2048 * 2048,
            }).metadata();
            if (
              info.width !== texture.width ||
              info.height !== texture.height ||
              !["webp", "png"].includes(info.format ?? "") ||
              (info.pages ?? 1) !== 1
            )
              throw new Error(
                "A model image does not match its declared dimensions or format.",
              );
          }),
        );
      }),
    );
  }
  // Shared body and equipment sets validate each immutable clip once against every consuming rig.
  const motions = new Map<
    string,
    {
      name: string;
      media: CharacterModelProfile["variants"]["male"]["main"][number]["media"];
      joints: Set<string>;
    }
  >();
  for (const body of ["male", "female"] as const) {
    if (unchanged.has(body)) continue;
    const source = model.variants[body];
    const sets = [
      { animations: source.animations, rig: source.main[0], attachments: [] },
      ...equipmentMotions(source).map((set) => ({
        animations: set.animations,
        rig: { ...set.rig, attachments: [] },
        attachments: (set === source.motionSets?.main
          ? source.main
          : (source.offhand ?? [])
        ).flatMap((piece) => piece.attachments),
      })),
    ];
    for (const set of sets) {
      if (!set.animations) continue;
      const rig = joints.get(canonicalJson(set.rig));
      if (!rig?.size || set.attachments.some(({ bone }) => !rig.has(bone)))
        throw new Error(
          "Custom motions require a bound body rig with their attachment joints.",
        );
      for (const [name, media] of Object.entries(set.animations)) {
        const key = canonicalJson([name, media]),
          held = motions.get(key);
        motions.set(key, {
          name,
          media,
          joints: held
            ? new Set([...held.joints].filter((joint) => rig.has(joint)))
            : rig,
        });
      }
    }
  }
  for (const batch of chunkArray([...motions.values()], 4)) {
    await Promise.all(
      batch.map(async ({ name, media, joints }) => {
        const { readModelMedia } = await import("@/libs/rendering/world3d/modelMedia");
        const bytes = await readModelMedia(media, AbortSignal.timeout(30_000));
        validateCharacterModelDocument(
          bytes,
          { media, parts: [], attachments: [] },
          { name, joints },
        );
        await inspectCharacterModelSurfaces(bytes, name);
      }),
    );
  }
  for (const body of ["male", "female"] as const) {
    if (unchanged.has(body)) {
      model.presentation.surfaces[body] = previous!.presentation!.surfaces[body];
      continue;
    }
    for (const pieces of appearances(model.variants[body])) {
      const parents = Object.assign(
        {},
        ...pieces.map((piece) => surfaces.get(canonicalJson(piece))?.cloth?.parents),
      ) as Record<string, string>;
      const followed = new Set<string>();
      for (const { bone, clothRoots } of pieces.flatMap((piece) => piece.attachments))
        for (const name of clothRoots ?? []) {
          if (parents[name] !== bone || followed.has(name))
            throw new Error(
              "Equipment cloth needs its own baked roots on the attachment joint.",
            );
          followed.add(name);
        }
    }
    const rows = appearances(model.variants[body]).flat();
    for (const row of rows) {
      const expected = surfaces.get(canonicalJson(row));
      for (const variant of levels(row)) {
        const cloth = surfaces.get(canonicalJson(variant))?.cloth;
        const contact = surfaces.get(canonicalJson(variant))?.contact;
        if (
          contact &&
          variant.attachments.some(({ dropOnDefeat }) => dropOnDefeat !== false)
        )
          throw new Error("Released equipment cannot ground the character.");
        if (
          contact &&
          Object.entries(contact.motions).some(
            ([name, curves]) =>
              !curves.some(
                (curve) =>
                  curve.source ===
                  (model.variants[body].animations ?? motionReferences[body])[
                    name as keyof typeof motionReferences.male
                  ].sha256,
              ),
          )
        )
          throw new Error(
            "Ground contact does not match the character's body motions.",
          );
        if (cloth && variant.attachments.length)
          throw new Error("Baked garments cannot use rigid hand attachments.");
        if (
          cloth &&
          Object.entries(cloth.sources).some(
            ([name, digest]) =>
              digest !==
              (model.variants[body].animations ?? motionReferences[body])[
                name as keyof typeof cloth.sources
              ].sha256,
          )
        )
          throw new Error("Baked cloth does not match the character's body motions.");
      }
      for (const reduced of levels(row).slice(1)) {
        const actual = surfaces.get(canonicalJson(reduced));
        if (actual?.cloth?.signature !== expected?.cloth?.signature)
          throw new Error(
            "Character detail levels must preserve baked garment motion.",
          );
        if (
          canonicalJson(actual?.cloth?.parents) !==
          canonicalJson(expected?.cloth?.parents)
        )
          throw new Error(
            "Character detail levels must preserve cloth attachment parents.",
          );
        if (canonicalJson(actual?.rigs) !== canonicalJson(expected?.rigs))
          throw new Error("Character detail levels must preserve the source rig.");
        if (canonicalJson(actual?.coverage) !== canonicalJson(expected?.coverage))
          throw new Error(
            "Character detail levels must preserve body coverage labels.",
          );
        if (
          canonicalJson([actual?.materials, actual?.regions]) !==
          canonicalJson([expected?.materials, expected?.regions])
        )
          throw new Error(
            "Character detail levels must preserve every dye surface and region.",
          );
      }
    }
    const actual = rows.map((row) => surfaces.get(canonicalJson(row)));
    if (actual.some((row) => !row))
      throw new Error("Could not inspect every model surface.");
    model.presentation.surfaces[body] = {
      materials: [...new Set(actual.flatMap((row) => row!.materials))].sort(),
      regions: [...new Set(actual.flatMap((row) => row!.regions))].sort(),
    };
  }
  return { ...model, presentation: model.presentation };
};

/** Publish immutable presentation and definition files after source validation succeeds. */
export const publishCharacterModel = async (
  input: CharacterModelProfile,
  previous: CharacterModelProfile | null,
) => {
  const model = await validateCharacterModelResources(input, previous);
  if (
    previous?.presentation?.poster &&
    canonicalJson(previous.presentation.thumbnails) ===
      canonicalJson(model.presentation.thumbnails)
  ) {
    model.presentation.poster = previous.presentation.poster;
  } else {
    const { default: sharp } = await import("sharp");
    const images = new Map<string, Buffer>();
    await Promise.all(
      [
        ...new Set(
          Object.values(model.presentation.thumbnails).map((cell) => cell.image),
        ),
      ].map(async (url) => {
        const bytes = await readCharacterImage(url),
          info = await sharp(bytes, { limitInputPixels: 1024 * 1024 }).metadata();
        if (info.width !== 1024 || info.height !== 1024 || (info.pages ?? 1) !== 1)
          throw new Error("Native thumbnail pages must be single-frame 1024px images.");
        images.set(url, bytes);
      }),
    );
    const cell = model.presentation.thumbnails.male;
    const poster = await sharp(images.get(cell.image)!)
      .extract({ left: cell.x, top: cell.y, width: 128, height: 128 })
      .webp({ lossless: true })
      .toBuffer();
    model.presentation.poster = (
      await publishModelResource(poster, "webp", "image/webp")
    ).url;
  }
  const packed = gzipSync(JSON.stringify(model));
  const reference = await publishModelResource(
    packed,
    "json.gz",
    "application/octet-stream",
  );
  return {
    model,
    manifest: {
      ...reference,
      category: model.metadata.category,
      format: "model" as const,
    },
  };
};

/** Require bounded glTF geometry or texture-free motions targeting the selected body's joints before publication. */
export const validateCharacterModelDocument = (
  bytes: Uint8Array,
  variant: CharacterModelProfile["variants"]["male"]["main"][number],
  animation?: { name: string; joints: ReadonlySet<string> },
) => {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (
    bytes.length < 20 ||
    view.getUint32(0, true) !== 0x46546c67 ||
    view.getUint32(4, true) !== 2 ||
    view.getUint32(8, true) !== bytes.length ||
    view.getUint32(16, true) !== 0x4e4f534a
  )
    throw new Error("Character models must be glTF 2 binary files.");
  const length = view.getUint32(12, true);
  if (length > 2 * 1024 * 1024 || 20 + length > bytes.length)
    throw new Error("The model document exceeds its size limit.");
  const raw = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(20, 20 + length)),
  );
  const document = modelDocumentValidator.parse(raw);
  const { nodes, accessors, meshes, buffers, bufferViews, skins } = document;
  if (
    buffers.reduce((sum, buffer) => sum + buffer.byteLength, 0) > 32 * 1024 * 1024 ||
    bufferViews.reduce((sum, row) => {
      const meshopt = row.extensions?.EXT_meshopt_compression;
      return sum + (meshopt ? meshopt.count * meshopt.byteStride : row.byteLength);
    }, 0) >
      32 * 1024 * 1024
  )
    throw new Error("Decoded model buffers exceed the size limit.");
  // Validate every node, including hidden/unselected branches, before GLTFLoader traverses it.
  const parents = new Set<number>(),
    active = new Set<number>(),
    checked = new Set<number>();
  const checkHierarchy = (index: number, depth: number) => {
    const node = nodes[index];
    if (!node || active.has(index) || depth > 128)
      throw new Error("The model hierarchy is invalid.");
    if (checked.has(index)) return;
    active.add(index);
    if (
      (node.mesh !== undefined && !meshes[node.mesh]) ||
      (node.skin !== undefined && !skins[node.skin])
    )
      throw new Error("The model references missing geometry or a missing rig.");
    for (const child of node.children ?? []) {
      if (parents.has(child))
        throw new Error("The model hierarchy has repeated children.");
      parents.add(child);
      checkHierarchy(child, depth + 1);
    }
    active.delete(index);
    checked.add(index);
  };
  for (let index = 0; index < nodes.length; index++) checkHierarchy(index, 0);
  const clothNodes = nodes.flatMap((node, index) =>
    node.extras?.characterCloth ? [{ node, index }] : [],
  );
  // A five-column cape needs 25 controls; assembled skins retain at most 128 GPU joints.
  if (clothNodes.length > 32)
    throw new Error("A character design must use at most 32 secondary cloth joints");
  const jointNodes = new Set(skins.flatMap((skin) => skin.joints));
  const clothNames = new Set(clothNodes.map(({ node }) => node.name));
  for (const { node } of clothNodes)
    for (const name of node.extras?.characterCloth?.neighbors ?? [])
      if (name === node.name || !clothNames.has(name))
        throw new Error("Cloth constraints need another declared garment joint");
  for (const { node, index } of clothNodes)
    if (
      !/^cloth_[a-z0-9_]{1,48}$/.test(node.name ?? "") ||
      !jointNodes.has(index) ||
      !nodes.some((parent) => parent.name && parent.children?.includes(index))
    )
      throw new Error("Cloth controls need reserved joint names and a named parent");
  for (const node of nodes) {
    if (node.mesh === undefined) continue;
    for (const primitive of meshes[node.mesh]?.primitives ?? []) {
      const material = document.materials[primitive.material ?? -1];
      if (!material?.extras?.characterFlame) continue;
      if (node.skin !== undefined || !material.extensions?.KHR_materials_unlit)
        throw new Error("Character flames require rigid unlit geometry.");
    }
  }
  const textures = new Set(
    variant.media.textures?.map((texture) => `model-texture:${texture.sha256}`),
  );
  if (
    (document.images?.length ?? 0) > 16 ||
    document.images?.some((image) => !image.uri || !textures.has(image.uri))
  )
    throw new Error("Character models may use only their declared image dependencies.");
  if (animation) {
    if (
      meshes.length ||
      skins.length ||
      document.images.length ||
      document.materials.length
    )
      throw new Error("Character motions must contain only animation data.");
    const clip = motionDocumentValidator.parse(raw).animations[0]!;
    if (clip.name !== animation.name || !clip.channels.length)
      throw new Error("The character motion has a missing or incorrect name.");
    const targets = new Set<string>();
    for (const channel of clip.channels) {
      const sampler = clip.samplers[channel.sampler],
        node = nodes[channel.target.node],
        input = sampler && accessors[sampler.input],
        output = sampler && accessors[sampler.output],
        target = `${channel.target.node}:${channel.target.path}`,
        rotation = channel.target.path === "rotation";
      if (
        !node?.name ||
        !animation.joints.has(node.name) ||
        nodes.filter((other) => other.name === node.name).length !== 1 ||
        targets.has(target) ||
        !input ||
        !output ||
        input.count !== output.count ||
        input.count > 30 * 240 + 1 ||
        input.type !== "SCALAR" ||
        input.componentType !== 5126 ||
        // Shared clips quantize quaternions; time, translation and scale retain floats.
        (output.componentType !== 5126 &&
          !(rotation && output.componentType === 5122 && output.normalized)) ||
        output.type !== (rotation ? "VEC4" : "VEC3")
      )
        throw new Error(
          "The character motion must target unique body joints with bounded keyframes.",
        );
      targets.add(target);
    }
    return new Set<string>();
  }
  const required = [
    ...variant.parts.map((part) => part.node),
    ...variant.attachments.map((entry) => entry.node),
  ];
  for (const name of required)
    if (nodes.filter((node) => node.name === name).length !== 1)
      throw new Error(`The model needs one uniquely named ${name} node.`);
  let triangles = 0;
  for (const mesh of meshes)
    for (const primitive of mesh.primitives) {
      const count = accessors[primitive.attributes.POSITION ?? -1]?.count;
      if (
        !count ||
        count > 100_000 ||
        !Number.isSafeInteger(count) ||
        (primitive.mode !== undefined && primitive.mode !== 4)
      )
        throw new Error("Character meshes must use bounded triangle geometry.");
      const indices =
        primitive.indices === undefined ? undefined : accessors[primitive.indices];
      if (primitive.indices !== undefined && !indices)
        throw new Error("The model references missing triangle indices.");
      if (Object.values(primitive.attributes).some((index) => !accessors[index]))
        throw new Error("The model references missing vertex attributes.");
      const corners = indices?.count ?? count;
      if (corners % 3 !== 0)
        throw new Error("Character meshes must contain complete triangles.");
      triangles += corners / 3;
      if (
        primitive.attributes.COLOR_0 !== undefined &&
        ["_SURFACE", "_BODY_REGION", "_DYE_CHANNEL", "_DYE_SHADE"].some(
          (attribute) => primitive.attributes[attribute] === undefined,
        )
      )
        throw new Error(
          "Coloured character geometry needs identity, region and dye labels.",
        );
    }
  if (!triangles || triangles > 100_000)
    throw new Error("A character model must contain at most 100,000 triangles.");
  const selectedJoints = new Set<string>();
  for (const part of variant.parts.filter((part) => part.skinned)) {
    const index = nodes.findIndex((node) => node.name === part.node),
      visited = new Set<number>();
    const inspect = (index: number): boolean => {
      if (visited.has(index) || !nodes[index])
        throw new Error("The model hierarchy is invalid.");
      visited.add(index);
      const node = nodes[index]!;
      if (node.mesh !== undefined && node.skin !== undefined) {
        const skin = skins[node.skin];
        if (
          !skin?.joints.length ||
          skin.joints.length > 128 ||
          skin.joints.some((joint) => !nodes[joint]?.name) ||
          new Set(skin.joints.map((joint) => nodes[joint]?.name)).size !==
            skin.joints.length
        )
          throw new Error("The character rig has missing or duplicate joints.");
        for (const joint of skin.joints) selectedJoints.add(nodes[joint]!.name!);
        return true;
      }
      return (node.children ?? []).some(inspect);
    };
    if (!inspect(index))
      throw new Error("A skinned part must contain a mesh bound to the character rig.");
  }
  return selectedJoints;
};

const modelIndex = z.number().int().nonnegative();
const modelDocumentValidator = z.object({
  asset: z.object({ version: z.literal("2.0") }),
  materials: z
    .array(
      z.object({
        extras: z
          .object({ characterFlame: characterFlameValidator.optional() })
          .optional(),
        extensions: z
          .object({ KHR_materials_unlit: z.object({}).optional() })
          .optional(),
      }),
    )
    .max(512)
    .default([]),
  nodes: z
    .array(
      z.object({
        name: z.string().max(128).optional(),
        mesh: modelIndex.optional(),
        skin: modelIndex.optional(),
        children: z.array(modelIndex).max(2048).optional(),
        extras: z
          .object({ characterCloth: characterClothValidator.optional() })
          .optional(),
      }),
    )
    .max(2048)
    .default([]),
  skins: z
    .array(z.object({ joints: z.array(modelIndex).min(1).max(128) }))
    .max(128)
    .default([]),
  buffers: z
    .array(
      z.object({
        uri: z.never().optional(),
        byteLength: z
          .number()
          .int()
          .nonnegative()
          .max(32 * 1024 * 1024),
      }),
    )
    .max(2)
    .default([]),
  bufferViews: z
    .array(
      z.object({
        byteLength: z
          .number()
          .int()
          .nonnegative()
          .max(32 * 1024 * 1024),
        extensions: z
          .object({
            EXT_meshopt_compression: z
              .object({
                count: z
                  .number()
                  .int()
                  .nonnegative()
                  .max(32 * 1024 * 1024),
                byteStride: z.number().int().min(1).max(256),
              })
              .optional(),
          })
          .optional(),
      }),
    )
    .max(8192)
    .default([]),
  images: z
    .array(
      z.object({
        uri: z.string().max(256),
        mimeType: z.enum(["image/png", "image/webp"]),
      }),
    )
    .max(16)
    .default([]),
  accessors: z
    .array(
      z.object({
        count: z.number().int().positive().max(300_000),
        type: z.string().optional(),
        componentType: modelIndex.optional(),
        normalized: z.boolean().optional(),
      }),
    )
    .max(4096)
    .default([]),
  meshes: z
    .array(
      z.object({
        primitives: z
          .array(
            z.object({
              attributes: z.record(z.string().max(64), modelIndex),
              indices: modelIndex.optional(),
              material: modelIndex.optional(),
              mode: z.literal(4).optional(),
            }),
          )
          .min(1)
          .max(128),
      }),
    )
    .max(512)
    .default([]),
});

const motionDocumentValidator = z.object({
  animations: z
    .array(
      z.object({
        name: z.string(),
        samplers: z
          .array(
            z.object({
              input: modelIndex,
              output: modelIndex,
              interpolation: z.enum(["LINEAR", "STEP"]).optional(),
            }),
          )
          .min(1)
          .max(512),
        channels: z
          .array(
            z.object({
              sampler: modelIndex,
              target: z.object({
                node: modelIndex,
                path: z.enum(["translation", "rotation", "scale"]),
              }),
            }),
          )
          .min(1)
          .max(512),
      }),
    )
    .length(1),
});

const publishModelResource = async (bytes: Buffer, extension: string, type: string) => {
  const { UTApi, UTFile } = await import("uploadthing/server");
  const { data } = await new UTApi().uploadFiles(
    new UTFile(
      [new Uint8Array(bytes)],
      `character-model-${randomUUID()}.${extension}`,
      { type },
    ),
    { signal: AbortSignal.timeout(30_000) },
  );
  if (!data) throw new Error("Could not publish the model. Try again.");
  const reference = {
    url: textureImageUrl(servedUfsUrl(data), 0),
    sha256: createHash("sha256").update(bytes).digest("hex"),
    bytes: bytes.length,
  };
  await readWorldMediaResource(reference, AbortSignal.timeout(30_000));
  return reference;
};

/** Decode changed geometry with the runtime's parser; textures are checked separately without a DOM or GPU. */
const inspectCharacterModelSurfaces = async (bytes: Uint8Array, animation?: string) => {
  const [
    { GLTFLoader },
    { MeshoptDecoder },
    { Mesh, SkinnedMesh, MeshStandardMaterial, LoadingManager },
    { readCharacterClothSettings },
    { readCharacterClothMotions },
    { readCharacterGroundContact },
  ] = await Promise.all([
    import("three/addons/loaders/GLTFLoader.js"),
    import("three/addons/libs/meshopt_decoder.module.js"),
    import("three"),
    import("@/libs/rendering/world3d/characterCloth"),
    import("@/libs/rendering/world3d/characterClothMotions"),
    import("@/libs/rendering/world3d/characterGroundContact"),
  ]);
  const material = new MeshStandardMaterial(),
    manager = new LoadingManager();
  manager.setURLModifier((url) => {
    if (!url.startsWith("data:") && !url.startsWith("blob:"))
      throw new Error("External model buffers are not supported.");
    return url;
  });
  const loaded = await new GLTFLoader(manager)
    .setMeshoptDecoder(MeshoptDecoder)
    .register(() => ({
      name: "character-validation-material",
      loadMaterial: async () => material,
    }))
    .parseAsync(bytes.slice().buffer, "");
  const materials = new Set<number>(),
    regions = new Set<number>(),
    rigs = new Set<string>(),
    coverage = new Set<number>(),
    geometries = new Set<BufferGeometry>(),
    shaded = new Set<Material>();
  try {
    const cloth = readCharacterClothMotions(loaded);
    const contact = readCharacterGroundContact(loaded);
    if (animation) {
      const clip = loaded.animations[0];
      if (
        loaded.animations.length !== 1 ||
        clip?.name !== animation ||
        !Number.isFinite(clip.duration) ||
        clip.duration <= 0 ||
        clip.duration > 30 ||
        !clip.tracks.length ||
        clip.tracks.some(
          (track) =>
            track.values.some((value) => !Number.isFinite(value)) ||
            track.times.some(
              (time, index) =>
                !Number.isFinite(time) ||
                time < 0 ||
                time > 30 ||
                (index > 0 && time <= track.times[index - 1]!),
            ),
        )
      )
        throw new Error(
          "Character motions must contain finite ordered keyframes lasting at most 30 seconds.",
        );
    }
    loaded.scene.traverse((node) => {
      if (node.userData.characterCloth) readCharacterClothSettings(node);
      if (!(node instanceof Mesh)) return;
      geometries.add(node.geometry);
      if (node instanceof SkinnedMesh)
        rigs.add(canonicalJson(node.skeleton.bones.map((bone) => bone.name).sort()));
      for (const source of Array.isArray(node.material)
        ? node.material
        : [node.material])
        shaded.add(source);
      const position = node.geometry.getAttribute("position"),
        channel = node.geometry.getAttribute("_dye_channel"),
        region =
          node.geometry.getAttribute("_dye_region") ??
          node.geometry.getAttribute("_body_region");
      const natural = node.geometry.getAttribute("_body_region");
      const weights = ["skinWeight", "weights_1"].flatMap((name) => {
        const attribute = node.geometry.getAttribute(name);
        return attribute ? [attribute] : [];
      });
      const flameOrigins = node.geometry.getAttribute("_flame_origin"),
        flameHeights = node.geometry.getAttribute("_flame_height");
      if (
        !!flameOrigins !== !!flameHeights ||
        (flameOrigins &&
          (flameOrigins.itemSize !== 3 || flameOrigins.count !== position.count)) ||
        (flameHeights &&
          (flameHeights.itemSize !== 1 || flameHeights.count !== position.count))
      )
        throw new Error("Flame emitters must label each model vertex.");
      if (natural && (natural.itemSize !== 1 || natural.count !== position.count))
        throw new Error("Body coverage must label each model vertex.");
      if (region && (region.itemSize !== 1 || region.count !== position.count))
        throw new Error("Cloth regions must label each model vertex.");
      for (let i = 0; i < position.count; i++) {
        // Invalid influences can pass glTF decoding but fail when fitted shadow bounds are built.
        for (const attribute of weights)
          for (let component = 0; component < attribute.itemSize; component++) {
            const weight = attribute.getComponent(i, component);
            if (!Number.isFinite(weight) || weight < 0)
              throw new Error("Model skin weights must be finite and nonnegative.");
          }
        if (flameOrigins && flameHeights)
          characterFlameValidator.parse({
            origin: [flameOrigins.getX(i), flameOrigins.getY(i), flameOrigins.getZ(i)],
            height: flameHeights.getX(i),
          });
        if (
          ![position.getX(i), position.getY(i), position.getZ(i)].every(Number.isFinite)
        )
          throw new Error("Model positions must be finite.");
        const covered = natural?.getX(i) ?? 0;
        if (!Number.isInteger(covered) || covered < 0 || covered > 7)
          throw new Error("The model has an invalid body coverage label.");
        coverage.add(covered);
        const code = channel?.getX(i) ?? 0;
        if (!Number.isInteger(code) || code < 0 || code > characterMaterials.length)
          throw new Error("The model has an invalid dye channel.");
        if (code) materials.add(code);
        const zone = region?.getX(i) ?? 0;
        if (!Number.isInteger(zone) || zone < 0 || zone > 7)
          throw new Error("The model has an invalid cloth region.");
        if (code === 1 && zone) regions.add(zone);
      }
    });
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength),
      length = view.getUint32(12, true);
    const document = JSON.parse(
      new TextDecoder().decode(bytes.subarray(20, 20 + length)),
    ) as {
      materials?: {
        extras?: { characterDyes?: CharacterModelDyeMask };
      }[];
    };
    for (const row of document.materials ?? []) {
      const mask = row.extras?.characterDyes;
      if (!mask) continue;
      let cloth = false;
      const channels = readCharacterModelDyeMask(mask);
      if (mask.identityChannels) continue;
      for (const value of channels) {
        const code = Number(value);
        if (code) materials.add(code);
        if (code === 1) cloth = true;
      }
      if (cloth && mask.region) regions.add(mask.region);
    }
    if (
      [...regions].some(
        (region) => !Number.isInteger(region) || region < 1 || region > 7,
      )
    )
      throw new Error("The model has an invalid cloth region.");
    return {
      contact,
      cloth: cloth
        ? {
            sources: cloth.sources,
            parents: Object.fromEntries(
              (cloth.clips[0]?.tracks ?? [])
                .filter((track) => track.name.endsWith(".position"))
                .flatMap((track) => {
                  const name = track.name.slice(0, -".position".length),
                    node = loaded.scene.getObjectByName(name);
                  return node?.userData.characterCloth?.animationOnly && node.parent
                    ? [[name, node.parent.name]]
                    : [];
                }),
            ),
            signature: createHash("sha256")
              .update(
                canonicalJson(
                  [
                    ...cloth.clips.map((clip) => [clip.name, clip] as const),
                    ...cloth.variants,
                  ]
                    .sort(([a], [b]) => a.localeCompare(b))
                    .map(([key, clip]) => ({
                      name: key,
                      duration: clip.duration,
                      tracks: clip.tracks.map((track) => ({
                        name: track.name,
                        times: [...track.times],
                        values: [...track.values],
                      })),
                    })),
                ),
              )
              .digest("hex"),
          }
        : undefined,
      materials: [...materials].map((id) => characterMaterials[id - 1]!).sort(),
      regions: [...regions].sort(),
      rigs: [...rigs].sort(),
      coverage: [...coverage].sort(),
    };
  } finally {
    for (const geometry of geometries) geometry.dispose();
    for (const source of shaded) source.dispose();
    material.dispose();
    loaded.scene.traverse((node) => {
      if ("skeleton" in node) (node.skeleton as Skeleton).dispose();
    });
  }
};
