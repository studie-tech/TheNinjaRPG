import { z } from "zod";
import {
  characterConfigValidator,
  characterIntensityTintValidator,
  characterMediaUrlValidator,
} from "@/validators/characterAsset";
import { characterCatalogIndexValidator } from "@/validators/characterManifest";
import {
  characterAnimationNames,
  characterMaterials,
} from "@/validators/characterSprites";

/** Bounded local emitter coordinates keep authored energy effects attached to rigid equipment. */
export const characterFlameValidator = z.object({
  origin: z.tuple([
    z.number().min(-32).max(32),
    z.number().min(-32).max(32),
    z.number().min(-32).max(32),
  ]),
  height: z.number().positive().max(8),
  fadeOnDefeat: z.boolean().default(false),
});

/** Local negative-Y links keep secondary cloth motion bounded and independent of the body rig. */
export const characterClothValidator = z
  .object({
    length: z.number().positive().max(2),
    stiffness: z.number().min(0).max(1).default(0.25),
    gravity: z.number().min(0).max(1).default(1),
    sway: z.number().min(0).max(0.35).default(0.06),
    radius: z.number().min(0.005).max(0.25).default(0.02),
    collideWithBody: z.boolean().default(false),
    /** Offline-solved joints use embedded motion tracks instead of client-side cloth preparation. */
    animationOnly: z.boolean().default(false),
    /** A leaf control may switch a rigid prop on or off through baked STEP scale keys. */
    visibilityOnly: z.boolean().optional(),
    /** Baked roots carrying solid components contribute to the released equipment's landing. */
    supportsEquipment: z.boolean().default(false),
    // Distance constraints preserve a panel's width and shear across its control chains.
    neighbors: z
      .array(z.string().regex(/^cloth_[a-z0-9_]{1,48}$/))
      .max(8)
      .default([]),
    support: z
      .array(
        z.tuple([
          z.number().min(-4).max(4),
          z.number().min(-4).max(4),
          z.number().min(-4).max(4),
        ]),
      )
      .min(1)
      .max(128)
      .optional(),
  })
  .refine(
    ({ supportsEquipment, animationOnly }) => !supportsEquipment || animationOnly,
    "Solid equipment support requires a baked attachment root.",
  )
  .refine(
    ({ visibilityOnly, animationOnly, collideWithBody, supportsEquipment }) =>
      !visibilityOnly || (animationOnly && !collideWithBody && !supportsEquipment),
    "Visibility controls require a baked rigid prop without physical support.",
  )
  .refine(
    ({ collideWithBody, support, length }) =>
      !collideWithBody ||
      !support ||
      (support.length === 1 &&
        support[0]?.[0] === 0 &&
        support[0]?.[2] === 0 &&
        Math.abs((support[0]?.[1] ?? Infinity) + length) < 1e-6),
    "Simulated cloth needs one negative-Y tip per joint; distance constraints connect panel tips.",
  );

const resource = z.object({
  url: characterMediaUrlValidator,
  sha256: z.string().regex(/^[a-f0-9]{64}$/),
  bytes: z
    .number()
    .int()
    .positive()
    .max(8 * 1024 * 1024),
});

const texture = resource.extend({
  width: z.number().int().min(1).max(2048),
  height: z.number().int().min(1).max(2048),
});

/** Model geometry and declared image dependencies are immutable raw media resources. */
export const characterModelMediaValidator = resource.extend({
  decodedBytes: z
    .number()
    .int()
    .min(20)
    .max(32 * 1024 * 1024),
  textures: z
    .array(texture)
    .max(16)
    .optional()
    .refine(
      (textures) =>
        !textures ||
        new Set(textures.map((entry) => entry.sha256)).size === textures.length,
      "Declare each shared model image only once.",
    ),
});

const unitRotation = z
  .tuple([z.number(), z.number(), z.number(), z.number()])
  .refine(
    (values) =>
      Math.abs(values.reduce((sum, value) => sum + value * value, 0) - 1) < 0.001,
    "Grip rotations must be normalized.",
  );

const wristRotation = unitRotation.refine(
  (rotation) => Math.abs(rotation[3]) >= Math.cos(Math.PI / 12),
  "Wrist offsets must stay within thirty degrees.",
);

/** Local wrist adjustments return to the equipment's resting grip at both clip boundaries. */
const wristOffsets = z
  .array(
    z.object({
      phase: z.number().min(0).max(1),
      rotation: wristRotation,
    }),
  )
  .min(3)
  .max(16)
  .refine(
    (frames) =>
      frames[0]?.phase === 0 &&
      frames.at(-1)?.phase === 1 &&
      frames.every((frame, i) => {
        const previous = frames[i - 1];
        return !previous || frame.phase - previous.phase >= 0.001;
      }) &&
      [frames[0], frames.at(-1)].every((frame) =>
        frame?.rotation.slice(0, 3).every((value) => Math.abs(value) < 0.000001),
      ),
    "Wrist offsets need ordered phases and identity endpoints.",
  );

/** Equipment constrains its fingers and may blend a small relative rotation within its own wrist. */
const grip = z
  .array(
    z.union([
      z.object({
        bone: z.string().regex(/^(thumb|index|middle|ring|pinky)_0[1-3]_[rl]$/),
        rotation: unitRotation,
      }),
      z
        .object({
          bone: z.enum(["hand_r", "hand_l"]),
          restRotation: wristRotation.optional(),
          offsets: z.partialRecord(
            z.enum(
              characterAnimationNames.filter(
                (name) => name !== "die" && name !== "stand",
              ),
            ),
            wristOffsets,
          ),
        })
        .refine(
          (grip) => !!grip.restRotation || Object.keys(grip.offsets).length > 0,
          "Provide a resting wrist pose or an animation adjustment.",
        )
        .refine((grip) => {
          const rest = grip.restRotation;
          if (!rest) return true;
          // The scalar component of the product bounds the complete wrist turn,
          // including a resting pose combined with an action-specific adjustment.
          return Object.values(grip.offsets).every(
            (frames) =>
              !frames ||
              frames.every(
                ({ rotation }) =>
                  Math.abs(
                    rest[3] * rotation[3] -
                      rest[0] * rotation[0] -
                      rest[1] * rotation[1] -
                      rest[2] * rotation[2],
                  ) >=
                  Math.cos(Math.PI / 12) - 0.000001,
              ),
          );
        }, "The resting pose and wrist adjustment must stay within thirty degrees."),
    ]),
  )
  .min(1)
  .max(16)
  .refine(
    (joints) => new Set(joints.map((joint) => joint.bone)).size === joints.length,
    "A grip may pose each hand joint only once.",
  );

/** Fitted fingers and optional wrist motion keep the hand and its unchanged weapon socket together. */
export type CharacterModelGrip = z.infer<typeof grip>;

/** Detail resources use identical nodes, skin bindings and dye semantics at a reduced triangle count. */
const variant = z.object({
  media: characterModelMediaValidator,
  detail: z
    .object({
      medium: characterModelMediaValidator.optional(),
      distant: characterModelMediaValidator.optional(),
    })
    .optional(),
  parts: z
    .array(
      z.object({
        node: z.string().min(1).max(128),
        part: z.string().min(1).max(64).optional(),
        skinned: z.boolean(),
      }),
    )
    .min(1)
    .max(64),
  attachments: z
    .array(
      z
        .object({
          node: z.string().min(1).max(128),
          bone: z.string().min(1).max(64),
          /** Hands release by default; false retains worn pieces, true releases other accessories too. */
          dropOnDefeat: z.boolean().optional(),
          /** Baked decoration roots share this socket's release frame. */
          clothRoots: z
            .array(z.string().regex(/^cloth_[a-z0-9_]{1,48}$/))
            .min(1)
            .max(8)
            .refine((roots) => new Set(roots).size === roots.length)
            .optional(),
          grip: grip.optional(),
        })
        .refine(
          ({ bone, grip }) =>
            !grip ||
            ((bone === "hand_r" || bone === "hand_l") &&
              grip.every((joint) => joint.bone.endsWith(bone.slice(-2)))),
          "A grip must target joints belonging to its attachment hand.",
        ),
    )
    .max(32),
});

/** Custom body motions target the rig in its first main piece, including reduced detail resources. */
const animations = z.record(
  z.enum(characterAnimationNames.filter((name) => name !== "stand")),
  characterModelMediaValidator.refine(
    (media) => !media.textures?.length && media.decodedBytes <= 2 * 1024 * 1024,
    "A motion must contain no textures and use at most 2 MB of decoded data.",
  ),
);
export type CharacterModelAnimations = z.infer<typeof animations>;

/** Equipment clips bind to an immutable body template without taking ownership of its geometry. */
const equipmentMotion = z.object({
  rig: variant
    .pick({ media: true, parts: true })
    .refine(
      (rig) => rig.parts.some((part) => part.skinned),
      "Equipment motions require a skinned body template.",
    ),
  animations,
});

const reach = z.number().positive().max(8);
const body = z.object({
  main: z.array(variant).min(1).max(4),
  offhand: z.array(variant).min(1).max(4).optional(),
  /** Authored worn sockets free the hands for gestures without changing the fitted held pose. */
  stowed: z
    .object({
      animations: z
        .array(z.enum(characterAnimationNames))
        .min(1)
        .max(characterAnimationNames.length)
        .refine((names) => new Set(names).size === names.length),
      main: z.array(variant).min(1).max(4),
      offhand: z.array(variant).min(1).max(4).optional(),
    })
    .refine(
      (stowed) =>
        [...stowed.main, ...(stowed.offhand ?? [])].every(
          (piece) =>
            piece.attachments.length > 0 &&
            piece.attachments.every(
              ({ bone, grip, dropOnDefeat }) =>
                bone !== "hand_r" &&
                bone !== "hand_l" &&
                !grip &&
                dropOnDefeat === false,
            ),
        ),
      "Stowed equipment must stay on worn sockets without posing the fingers.",
    )
    .optional(),
  animations: animations.optional(),
  /** Desired separation from the target centre at impact, in unscaled model metres. */
  meleeReach: z
    .union([
      z.literal("stationary"),
      z.object({ slash: reach, thrust: reach, punch: reach }),
    ])
    .optional(),
  motionSets: z
    .object({ main: equipmentMotion, offhand: equipmentMotion.optional() })
    .optional(),
});

/** Check whether the main model mounts any equipment on either hand. */
export const hasCharacterHandAttachment = ({ main }: z.infer<typeof body>) =>
  main.some((piece) =>
    piece.attachments.some(({ bone }) => bone === "hand_r" || bone === "hand_l"),
  );

const {
  category,
  replacementSlots,
  replacesBodyParts,
  defaultColor,
  defaultEyes,
  materialLabels,
  materialPalette,
  twoHandedAnimations,
} = characterConfigValidator.shape;

const surfaces = z.object({
  materials: z.array(z.enum(characterMaterials)).max(characterMaterials.length),
  regions: z.array(z.number().int().min(1).max(7)).max(7),
});
const thumbnail = z.object({
  image: characterMediaUrlValidator,
  x: z.number().int().min(0).max(896).multipleOf(128),
  y: z.number().int().min(0).max(896).multipleOf(128),
});

/** Small profile definitions preserve appearance semantics without downloading sprite pose tables. */
export const characterModelProfileValidator = z
  .object({
    version: z.literal(1),
    format: z.literal("model"),
    profile: z.string().min(1).max(32),
    presentation: z
      .object({
        surfaces: z.object({ male: surfaces, female: surfaces }),
        thumbnails: z.object({ male: thumbnail, female: thumbnail }),
        poster: characterMediaUrlValidator.optional(),
      })
      .optional(),
    metadata: z
      .object({
        category,
        replacementSlots,
        replacesBodyParts,
        defaultColor,
        defaultEyes,
        materialLabels,
        materialPalette,
        twoHandedAnimations,
      })
      .refine(
        (metadata) =>
          !metadata.twoHandedAnimations?.length ||
          (metadata.category === "equipment" &&
            new Set(metadata.twoHandedAnimations).size ===
              metadata.twoHandedAnimations.length),
        "Two-handed poses belong to equipment and must be unique.",
      ),
    identity: z.partialRecord(
      z.enum(["skin", "hair", "eyes"]),
      z
        .record(z.string().min(1).max(32), characterIntensityTintValidator)
        .refine(
          (colors) => Object.keys(colors).length <= 32,
          "Provide at most 32 identity colours.",
        ),
    ),
    variants: z.object({ male: body, female: body }),
  })
  .refine(
    (model) =>
      Object.values(model.variants).every((body) =>
        body.animations === undefined
          ? body.meleeReach === undefined
          : model.metadata.category === "body" &&
            body.main[0]?.parts.some((part) => part.skinned),
      ),
    "Custom motions require a body with a skinned first main piece.",
  )
  .refine(
    (model) =>
      Object.values(model.variants).every(
        (body) =>
          !body.stowed ||
          (model.metadata.category === "equipment" &&
            !!body.stowed.offhand === !!body.offhand?.length &&
            hasCharacterHandAttachment(body)),
      ),
    "Stowed poses require equipment with matching physical hand variants.",
  )
  .refine(
    (model) =>
      Object.values(model.variants).every(
        (body) =>
          !body.motionSets ||
          (model.metadata.category === "equipment" &&
            !!body.motionSets.offhand === !!body.offhand?.length &&
            hasCharacterHandAttachment(body)),
      ),
    "Equipment motion sets must match the design's physical hand variants.",
  );

export type CharacterModelProfile = z.infer<typeof characterModelProfileValidator>;
export type CharacterModelDetail = "full" | "medium" | "distant";

/** The baseline catalog carries display identities and compressed profile references only. */
export const characterModelIndexValidator = characterCatalogIndexValidator.extend({
  format: z.literal("model"),
});
export type CharacterModelIndex = z.infer<typeof characterModelIndexValidator>;

/** Staff discovery carries actual model surfaces and baked thumbnail cells, without geometry or pose tables. */
export const characterModelDesignValidator =
  characterModelProfileValidator.shape.metadata.safeExtend({
    format: z.literal("model"),
    identity: z.partialRecord(
      z.enum(["skin", "hair", "eyes"]),
      z.array(z.string().min(1).max(32)).max(32),
    ),
    surfaces: z.object({ male: surfaces, female: surfaces }),
    held: z.boolean(),
    thumbnails: z.object({ male: thumbnail, female: thumbnail }),
  });
export type CharacterModelDesign = z.infer<typeof characterModelDesignValidator>;

/** Bind browsing metadata to the same immutable model publication used by scenes. */
export const characterModelLibraryValidator = z.object({
  version: z.literal(1),
  modelRevision: z.string().regex(/^[a-f0-9]{64}$/),
  designs: z.record(z.string().min(1).max(32), characterModelDesignValidator),
});
export type CharacterModelLibrary = z.infer<typeof characterModelLibraryValidator>;
