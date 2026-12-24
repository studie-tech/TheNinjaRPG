import { createHash, randomUUID } from "node:crypto";
import { gzipSync } from "node:zlib";
import type { BufferGeometry, Material, Object3D, Skeleton } from "three";
import { z } from "zod";
import motionReferences from "@/drizzle/data/characterModels/animations.json";
import type { CharacterModelDyeMask } from "@/libs/characterSprites/dyeMasks";
import { readCharacterModelDyeMask } from "@/libs/characterSprites/dyeMasks";
import { readCharacterImage } from "@/libs/characterSprites/import";
import { CHARACTER_CORE_PROFILES } from "@/libs/characterSprites/library";
import {
  readModelTexture,
  readWorldMediaResource,
} from "@/libs/rendering/world3d/mediaResource";
import { characterModelNodes } from "@/libs/rendering/world3d/modelNodes";
import { servedUfsUrl } from "@/libs/uploadthing";
import { chunkArray } from "@/utils/array";
import { canonicalJson } from "@/utils/canonicalJson";
import { groupBy } from "@/utils/grouping";
import { textureImageUrl } from "@/utils/image";
import {
  type CharacterModelProfile,
  characterClothValidator,
  characterFlameValidator,
  characterModelProfileValidator,
} from "@/validators/characterModel";
import { characterMaterials } from "@/validators/characterSprites";

type ModelBody = CharacterModelProfile["variants"]["male"];
type ModelVariant = ModelBody["main"][number];

// Both standard bodies expose these joints at every detail level. Keeping the contract
// on the publisher lets equipment bind without fetching the body for every edit.
const standardBodyJoints = new Set([
  "root",
  "ik_foot_root",
  "ik_hand_root",
  "ik_hand_gun",
  "pelvis",
  "hipAttachBack",
  "hipAttachFront",
  "spine_01",
  "spine_02",
  "spine_03",
  "backAttach",
  "neck_01",
  "head",
  "faceAttach",
  "headAttach",
  "jaw",
  "fox_tail_root",
  "fox_tail_mid",
  "fox_tail_tip",
  ...[
    "ik_foot",
    "ik_hand",
    "hipAttach",
    "clavicle",
    "shoulderAttach",
    "upperarm",
    "lowerarm",
    "elbowAttach",
    "hand",
    "prop",
    "lowerarm_twist_01",
    "upperarm_twist_01",
    "eye",
    "eyeLight",
    "thigh",
    "calf",
    "calf_twist_01",
    "foot",
    "ball",
    "kneeAttach",
    "thigh_twist_01",
    "armor_shoulder",
    ...["index", "middle", "pinky", "ring", "thumb"].flatMap((finger) =>
      [1, 2, 3].map((segment) => `${finger}_0${segment}`),
    ),
  ].flatMap((name) => [`${name}_l`, `${name}_r`]),
]);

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
  const levels = (variant: ModelVariant) => [
    variant,
    ...Object.values(variant.detail ?? {}).flatMap((media) =>
      media ? [{ ...variant, media }] : [],
    ),
  ];
  const hands = (body: ModelBody) =>
    (["main", "offhand"] as const).map((hand) => {
      const set = body.motionSets?.[hand];
      return {
        poses: [body[hand] ?? [], body.stowed?.[hand] ?? []],
        rig: set && { ...set.rig, attachments: [] },
        animations: set?.animations,
      };
    });
  const pieces = (body: ModelBody) =>
    hands(body).flatMap(({ poses, rig }) => [...poses.flat(), ...(rig ? [rig] : [])]);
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
        ...hands(body).flatMap(({ animations }) => Object.values(animations ?? {})),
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
  for (const batch of chunkArray([...changed], 4)) {
    await Promise.all(
      batch.map(async ([key, variant]) => {
        const { readModelMedia } = await import("@/libs/rendering/world3d/modelMedia");
        const bytes = await readModelMedia(variant.media, AbortSignal.timeout(30_000));
        validateCharacterModelDocument(bytes, variant);
        surfaces.set(key, await inspectCharacterModelSurfaces(bytes, variant));
      }),
    );
  }
  const textures = new Map(
    [...changed.values()]
      .flatMap(({ media }) => media.textures ?? [])
      .map((texture) => [canonicalJson(texture), texture]),
  );
  for (const batch of chunkArray([...textures.values()], 4)) {
    const { default: sharp } = await import("sharp");
    await Promise.all(
      batch.map(async (texture) => {
        const { bytes, type } = await readModelTexture(
          texture,
          AbortSignal.timeout(30_000),
        );
        const info = await sharp(bytes, {
          limitInputPixels: 2048 * 2048,
        }).metadata();
        if (
          info.width !== texture.width ||
          info.height !== texture.height ||
          type !== `image/${info.format}` ||
          (info.pages ?? 1) !== 1
        )
          throw new Error(
            "A model image does not match its declared dimensions or format.",
          );
      }),
    );
  }
  // Shared body and equipment sets validate each immutable clip once against every consuming rig.
  const motions = new Map<
    string,
    {
      name: string;
      media: ModelVariant["media"];
      joints: Set<string>;
    }
  >();
  const sharedJoints = (a: Set<string>, b: Set<string>) =>
    new Set([...a].filter((joint) => b.has(joint)));
  const registerRig = (template: ModelVariant, animations: ModelBody["animations"]) => {
    const rig = new Set(surfaces.get(canonicalJson(template))?.templateJoints);
    if (!rig.size) throw new Error("A character body needs a bound skeleton.");
    for (const [name, media] of Object.entries(animations ?? {})) {
      const key = canonicalJson([name, media]),
        held = motions.get(key);
      motions.set(key, {
        name,
        media,
        joints: held ? sharedJoints(held.joints, rig) : rig,
      });
    }
    return rig;
  };
  for (const body of ["male", "female"] as const) {
    if (unchanged.has(body)) {
      model.presentation.surfaces[body] = previous!.presentation!.surfaces[body];
      continue;
    }
    const source = model.variants[body];
    const handVariants = hands(source);
    for (const pieces of handVariants.flatMap(({ poses }) => poses)) {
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
    const template =
      source.animations || model.profile === "body" ? source.main[0] : undefined;
    const bodyJoints = template
      ? registerRig(template, source.animations)
      : standardBodyJoints;
    if (
      model.profile === "body" &&
      [...standardBodyJoints].some((name) => !bodyJoints.has(name))
    )
      throw new Error("The character rig must preserve all standard body joints.");
    const rows = handVariants.flatMap(({ poses, rig, animations }) => {
      // A hand's motion set can supply clips, but the actor's body still owns the skeleton.
      const joints = rig
        ? sharedJoints(bodyJoints, registerRig(rig, animations))
        : bodyJoints;
      return poses.flat().map((row) => ({ row, joints }));
    });
    for (const { row, joints } of rows) {
      if (row.attachments.some(({ bone }) => !joints.has(bone)))
        throw new Error("The character rig is missing required attachment joints.");
      const expected = surfaces.get(canonicalJson(row));
      for (const variant of levels(row)) {
        const { cloth, contact, requiredJoints } =
          surfaces.get(canonicalJson(variant)) ?? {};
        if (requiredJoints?.some((name) => !joints.has(name)))
          throw new Error("Character part uses an unavailable joint on the body rig.");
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
                  (source.animations ?? motionReferences[body])[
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
              (source.animations ?? motionReferences[body])[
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
        if (
          canonicalJson(actual?.rigs) !== canonicalJson(expected?.rigs) ||
          (row === template &&
            canonicalJson(actual?.templateJoints) !==
              canonicalJson(expected?.templateJoints))
        )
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
    const actual = rows.map(({ row }) => surfaces.get(canonicalJson(row)));
    if (actual.some((row) => !row))
      throw new Error("Could not inspect every model surface.");
    model.presentation.surfaces[body] = {
      materials: [...new Set(actual.flatMap((row) => row!.materials))].sort(),
      regions: [...new Set(actual.flatMap((row) => row!.regions))].sort(),
    };
  }
  for (const batch of chunkArray([...motions.values()], 4)) {
    await Promise.all(
      batch.map(async ({ name, media, joints }) => {
        const { readModelMedia } = await import("@/libs/rendering/world3d/modelMedia");
        const bytes = await readModelMedia(media, AbortSignal.timeout(30_000));
        validateCharacterModelDocument(
          bytes,
          { media, parts: [], attachments: [] },
          name,
        );
        await inspectCharacterModelSurfaces(bytes, { animation: name, joints });
      }),
    );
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

const selectedNodeNames = (variant: ModelVariant) =>
  [...variant.parts, ...variant.attachments].map(({ node }) => node);

/** Require bounded glTF geometry or texture-free motion channels before decoding. */
export const validateCharacterModelDocument = (
  bytes: Uint8Array,
  variant: ModelVariant,
  animation?: string,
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
  const parentByChild = new Map<number, number>();
  const skinnedMeshes = new Set<number>();
  const checkedSkins = new Set<number>();
  for (const [index, node] of nodes.entries()) {
    if (
      (node.mesh !== undefined && !meshes[node.mesh]) ||
      (node.skin !== undefined && !skins[node.skin])
    )
      throw new Error("The model references missing geometry or a missing rig.");
    if (node.mesh !== undefined && node.skin !== undefined) {
      skinnedMeshes.add(node.mesh);
      if (!checkedSkins.has(node.skin)) {
        const names = new Set<string>();
        for (const joint of skins[node.skin]!.joints) {
          const name = nodes[joint]?.name;
          if (!name || names.has(name))
            throw new Error("The character rig has missing or duplicate joints.");
          names.add(name);
        }
        checkedSkins.add(node.skin);
      }
    }
    for (const child of node.children ?? []) {
      if (!nodes[child]) throw new Error("The model hierarchy is invalid.");
      if (parentByChild.has(child))
        throw new Error("The model hierarchy has repeated children.");
      parentByChild.set(child, index);
    }
  }
  let visited = 0;
  const checkHierarchy = (index: number, depth: number) => {
    if (depth > 128) throw new Error("The model hierarchy is invalid.");
    visited++;
    for (const child of nodes[index]?.children ?? []) checkHierarchy(child, depth + 1);
  };
  for (const index of nodes.keys())
    if (!parentByChild.has(index)) checkHierarchy(index, 0);
  // With at most one parent per node, a component without a root contains a cycle.
  if (visited !== nodes.length) throw new Error("The model hierarchy is invalid.");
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
      !nodes[parentByChild.get(index) ?? -1]?.name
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
  if (document.images.some((image) => !textures.has(image.uri)))
    throw new Error("Character models may use only their declared image dependencies.");
  const nodesByName = groupBy(nodes, "name");
  if (animation !== undefined) {
    if (
      meshes.length ||
      skins.length ||
      document.images.length ||
      document.materials.length
    )
      throw new Error("Character motions must contain only animation data.");
    const clip = motionDocumentValidator.parse(raw).animations[0]!;
    if (clip.name !== animation || !clip.channels.length)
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
        nodesByName.get(node.name)?.length !== 1 ||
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
    return;
  }
  for (const name of selectedNodeNames(variant))
    if (nodesByName.get(name)?.length !== 1)
      throw new Error(`The model needs one uniquely named ${name} node.`);
  let triangles = 0;
  for (const [index, mesh] of meshes.entries())
    for (const primitive of mesh.primitives) {
      const count = accessors[primitive.attributes.POSITION ?? -1]?.count;
      if (!count || count > 100_000)
        throw new Error("Character meshes must use bounded triangle geometry.");
      const indices =
        primitive.indices === undefined ? undefined : accessors[primitive.indices];
      if (primitive.indices !== undefined && !indices)
        throw new Error("The model references missing triangle indices.");
      if (
        indices &&
        (indices.type !== "SCALAR" ||
          indices.normalized ||
          ![5121, 5123, 5125].includes(indices.componentType ?? -1))
      )
        throw new Error("Triangle indices must be unsigned scalar integers.");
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
      // GLTFLoader silently converts a primitive missing either primary stream to a rigid mesh.
      if (
        skinnedMeshes.has(index) &&
        (primitive.attributes.JOINTS_0 === undefined ||
          primitive.attributes.WEIGHTS_0 === undefined)
      )
        throw new Error("Character part skin data is missing.");
    }
  if (!triangles || triangles > 100_000)
    throw new Error("A character model must contain at most 100,000 triangles.");
  const hasSkin = (node?: (typeof nodes)[number]): boolean =>
    (node?.mesh !== undefined && node.skin !== undefined) ||
    !!node?.children?.some((child) => hasSkin(nodes[child]));
  for (const part of variant.parts)
    if (part.skinned && !hasSkin(nodesByName.get(part.node)?.[0]))
      throw new Error("A skinned part must contain a mesh bound to the character rig.");
  for (const { node } of variant.attachments)
    if (hasSkin(nodesByName.get(node)?.[0]))
      throw new Error("Rigid equipment cannot contain a separate skin.");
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
const inspectCharacterModelSurfaces = async (
  bytes: Uint8Array,
  target: ModelVariant | { animation: string; joints: ReadonlySet<string> },
) => {
  const [
    { createModelLoader },
    { characterPartBindTransform, characterPartSkin, packCharacterPartLabels },
    { Mesh, SkinnedMesh, MeshStandardMaterial },
    { readCharacterClothSettings },
    { readCharacterClothMotions },
    { readCharacterGroundContact },
  ] = await Promise.all([
    import("@/libs/rendering/world3d/modelMedia"),
    import("@/libs/rendering/world3d/modelGeometry"),
    import("three"),
    import("@/libs/rendering/world3d/characterCloth"),
    import("@/libs/rendering/world3d/characterClothMotions"),
    import("@/libs/rendering/world3d/characterGroundContact"),
  ]);
  const material = new MeshStandardMaterial();
  const loaded = await createModelLoader()
    .register(() => ({
      name: "character-validation-material",
      loadMaterial: async () => material,
    }))
    .parseAsync(bytes.slice().buffer, "");
  const materials = new Set<number>(),
    regions = new Set<number>(),
    rigs = new Set<string>(),
    coverage = new Set<number>(),
    selected = new Set<Object3D>(),
    requiredJoints = new Set<string>(),
    active = new Set<Object3D>();
  let template: { bones: Skeleton["bones"]; names: string[] } | undefined;
  try {
    const cloth = readCharacterClothMotions(loaded);
    const contact = readCharacterGroundContact(loaded);
    if ("animation" in target) {
      const clip = loaded.animations[0];
      if (
        loaded.animations.length !== 1 ||
        clip?.name !== target.animation ||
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
      // GLTFLoader normalizes both bone and track names before binding.
      for (const track of clip.tracks)
        if (!target.joints.has(track.name.slice(0, track.name.lastIndexOf("."))))
          throw new Error("Character motions must target unique body joints.");
    } else {
      const nodes = characterModelNodes(loaded);
      for (const name of selectedNodeNames(target))
        if (!nodes.has(name))
          throw new Error(`The active model scene is missing the ${name} node.`);
      for (const part of target.parts)
        if (part.skinned) nodes.get(part.node)?.traverse((node) => selected.add(node));
    }
    loaded.scene.updateMatrixWorld(true);
    const inverse = loaded.scene.matrixWorld.clone().invert();
    loaded.scene.traverse((node) => {
      active.add(node);
      if (node.userData.characterCloth) readCharacterClothSettings(node);
      if (!(node instanceof Mesh)) return;
      const bones = node instanceof SkinnedMesh ? node.skeleton.bones : undefined;
      if (bones) {
        const names = bones.map((bone) => bone.name).sort();
        // createCharacterModel binds to the first skin in the whole active scene.
        template ??= { bones, names };
        rigs.add(canonicalJson(names));
      }
      packCharacterPartLabels(node.geometry);
      const position = node.geometry.getAttribute("position"),
        channel = node.geometry.getAttribute("_dye_channel"),
        region = node.geometry.getAttribute("_dye_region"),
        natural = node.geometry.getAttribute("_body_region");
      const indices = node.geometry.index;
      if (indices)
        for (let i = 0; i < indices.count; i++)
          if (indices.getX(i) >= position.count)
            throw new Error("A character triangle references a missing vertex.");
      const skin = bones ? characterPartSkin(node.geometry) : [];
      const isSelected = selected.has(node);
      // The runtime grafts every cloth chain in a selected skin, including unweighted controls.
      if (isSelected && bones)
        for (const bone of bones) {
          if (!bone.userData.characterCloth) continue;
          let parent = bone.parent;
          while (parent?.userData.characterCloth) parent = parent.parent;
          if (!parent) throw new Error("Cloth needs a parent on the character rig.");
          requiredJoints.add(parent.name);
        }
      const weighted = new Set<number>();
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
      for (let i = 0; i < position.count; i++) {
        // Invalid influences can pass glTF decoding but fail when fitted shadow bounds are built.
        for (const { joints, weights } of skin)
          for (let component = 0; component < weights.itemSize; component++) {
            const weight = weights.getComponent(i, component);
            if (!Number.isFinite(weight) || weight < 0)
              throw new Error("Model skin weights must be finite and nonnegative.");
            if (!weight) continue;
            const joint = joints.getComponent(i, component);
            const bone = bones?.[joint];
            if (!bone) throw new Error("Character part uses an unavailable joint.");
            if (isSelected && !bone.userData.characterCloth)
              requiredJoints.add(bone.name);
            weighted.add(joint);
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
        coverage.add(natural?.getX(i) ?? 0);
        const code = channel?.getX(i) ?? 0;
        if (code) materials.add(code);
        const zone = region?.getX(i) ?? 0;
        if (code === 1 && zone) regions.add(zone);
      }
      if (bones && !weighted.size)
        throw new Error(
          "Character parts need a weighted joint for the bind transform.",
        );
      if (isSelected && node instanceof SkinnedMesh)
        characterPartBindTransform(node.skeleton, inverse, weighted);
    });
    // SkeletonUtils.clone can only remap bones descended from the cloned scene.
    if (template?.bones.some((bone) => !active.has(bone)))
      throw new Error("The active model scene is missing a bound template joint.");
    const document = loaded.parser.json as {
      materials?: {
        extras?: { characterDyes?: CharacterModelDyeMask };
      }[];
    };
    for (const row of document.materials ?? []) {
      const mask = row.extras?.characterDyes;
      if (!mask) continue;
      const channels = readCharacterModelDyeMask(mask);
      if (mask.identityChannels) continue;
      for (let code = 1; code <= characterMaterials.length; code++)
        if (channels.includes(String(code))) materials.add(code);
      if (mask.region && channels.includes("1")) regions.add(mask.region);
    }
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
      templateJoints: template?.names,
      requiredJoints: [...requiredJoints],
      rigs: [...rigs].sort(),
      coverage: [...coverage].sort(),
    };
  } finally {
    // Validation can fail before visiting a mesh, and the loader may reuse or clone the stand-in.
    const geometries = new Set<BufferGeometry>(),
      shaded = new Set<Material>([material]),
      skeletons = new Set<Skeleton>();
    for (const scene of loaded.scenes)
      scene.traverse((node) => {
        if (!(node instanceof Mesh)) return;
        geometries.add(node.geometry);
        if (node instanceof SkinnedMesh && node.skeleton) skeletons.add(node.skeleton);
        for (const source of Array.isArray(node.material)
          ? node.material
          : [node.material])
          shaded.add(source);
      });
    for (const geometry of geometries) geometry.dispose();
    for (const source of shaded) source.dispose();
    for (const skeleton of skeletons) skeleton.dispose();
  }
};
