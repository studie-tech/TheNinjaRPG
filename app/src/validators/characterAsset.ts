import { z } from "zod";
import { characterDyeMask } from "@/libs/characterSprites/dyeMasks";
import { characterAtlasFrame } from "@/libs/characterSprites/frames";
import { isBunnyCdnUrl } from "@/utils/image";
import type { CharacterAnimationName } from "@/validators/characterSprites";
import {
  characterAnimationNames,
  characterColorValidator,
  characterMaterials,
} from "@/validators/characterSprites";

/** Shared serialized bound keeps saved designs and exported settings round-trippable. */
export const CHARACTER_CONFIG_MAX_BYTES = 2 * 1024 * 1024;

/** Visual roles determine preview composition and whether items may select a design. */
export const characterCategories = [
  "body",
  "head",
  "hair",
  "beard",
  "equipment",
  "headgear",
  "accessory",
] as const;
/** Base outfit slots an equipped design replaces; none keeps all base clothing. */
export const characterReplacementSlots = [
  "shirt",
  "legs",
  "feet",
  "bandana",
  "hair",
  "beard",
  "body",
  "head",
  "glasses",
  "piercing",
  "tattoo",
  "scar",
] as const;

/** Modular garments replace these natural mesh sections rather than covering an entire body. */
export const characterBodyParts = [
  "torso",
  "upper-arms",
  "lower-arms",
  "hands",
  "hips",
  "legs",
  "feet",
] as const;

// Every clip has rows in authored north, west, south, east order.
const directions = z
  .array(z.array(z.number().int().min(0).max(65535)).min(1).max(256))
  .length(4);

/** Immutable character density manifests are media files, served without image optimizers or redirects. */
export const characterMediaUrlValidator = z
  .url()
  .max(191)
  .refine((value) => {
    try {
      const url = new URL(value);
      return (
        isBunnyCdnUrl(value) &&
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        !url.port &&
        !url.search &&
        !url.hash &&
        /^\/f\/[A-Za-z0-9_.-]+$/.test(url.pathname)
      );
    } catch {
      return false;
    }
  }, "Choose an immutable game media URL.");

/** Linear RGB dyes use either RG16 intensity or the four-tone material's luminance ramp. */
export const characterIntensityTintValidator = z.tuple([
  z.number().min(0).max(1),
  z.number().min(0).max(1),
  z.number().min(0).max(1),
]);

const crop = z.object({
  x: z.number().int().min(0),
  y: z.number().int().min(0),
  width: z.number().int().min(1),
  height: z.number().int().min(1),
});
/** Authored frame indices can be sparse; cell and columns locate them in the packed atlas. */
export const characterLayoutValidator = z
  .object({
    cell: z.union([
      z.literal(32),
      z.literal(64),
      z.literal(80),
      z.literal(160),
      z.literal(128),
      z.literal(192),
      z.literal(256),
      z.literal(320),
      z.literal(640),
    ]),
    columns: z.number().int().min(1).max(2048),
    /** Logical character scale is independent of an oversized weapon's cell dimensions. */
    pixelsPerUnit: z.number().positive().max(512).optional(),
    /** Authored neutral ground contact, measured inside the untrimmed logical cell. */
    ground: z.object({ x: z.number().min(0), y: z.number().min(0) }).optional(),
    clips: z.partialRecord(z.enum(characterAnimationNames), directions),
    /** Six hex facings reuse four authored camera views; left views may mirror right views. */
    facings: z
      .array(z.object({ row: z.number().int().min(0).max(3), mirror: z.boolean() }))
      .length(6)
      .optional(),
    /** Each clip retains its source timing independently of the number of sampled poses. */
    frameMs: z
      .partialRecord(z.enum(characterAnimationNames), z.number().min(10).max(2000))
      .optional(),
    /** Shared logical crop; movement atlases keep one extruded pixel outside each frame. */
    trim: z
      .object({
        x: z.number().int().min(0),
        y: z.number().int().min(0),
        width: z.number().int().min(1),
        height: z.number().int().min(1),
      })
      .optional(),
    /** Individual cropped poses avoid padding wide weapon swings into every frame. */
    cells: z
      .array(
        z.object({
          x: z.number().int().min(1).max(2047),
          y: z.number().int().min(1).max(2047),
          trim: crop,
        }),
      )
      .min(1)
      .max(1024)
      .optional(),
    /** Animation-specific crops pack standing, attacks and falling poses without large empty cells. */
    regions: z
      .partialRecord(
        z.enum(characterAnimationNames),
        z.object({
          x: z.number().int().min(0).max(2048),
          y: z.number().int().min(0).max(2048),
          columns: z.number().int().min(1).max(2048),
          trim: z.object({
            x: z.number().int().min(0),
            y: z.number().int().min(0),
            width: z.number().int().min(1),
            height: z.number().int().min(1),
          }),
        }),
      )
      .optional(),
    /** Custom weapon columns can reference a different authored body/clothing timeline. */
    bodyPoses: z
      .partialRecord(
        z.enum(characterAnimationNames),
        z.object({ animation: z.enum(characterAnimationNames), frames: directions }),
      )
      .optional(),
  })
  .superRefine((layout, ctx) => {
    const { cell, columns, trim } = layout;
    if (layout.ground && (layout.ground.x > cell || layout.ground.y > cell))
      ctx.addIssue({
        code: "custom",
        message: "Ground contact must fit within the logical cell.",
      });
    const width = trim?.width ?? cell,
      height = trim?.height ?? cell;
    const gutter = trim ? 2 : 0;
    const frames = Object.values(layout.clips).flat(2);
    if (
      !frames.length ||
      (!layout.regions && !layout.cells && columns * (width + gutter) > 2048) ||
      (layout.cells && frames.some((index) => !layout.cells?.[index])) ||
      Object.entries(layout.clips).some(([animation, rows]) =>
        rows.flat().some((index) => {
          const frame = characterAtlasFrame(
              layout,
              animation as CharacterAnimationName,
              index,
            ),
            padding = frame.trim ? 1 : 0;
          return (
            frame.x + frame.width + padding > 2048 ||
            frame.y + frame.height + padding > 2048
          );
        }),
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Frames must fit within a 2048px atlas.",
      });
    if (
      [
        ...(trim ? [trim] : []),
        ...Object.values(layout.regions ?? {}).map((region) => region.trim),
        ...(layout.cells ?? []).map((frame) => frame.trim),
      ].some((crop) => crop.x + crop.width > cell || crop.y + crop.height > cell)
    )
      ctx.addIssue({
        code: "custom",
        message: "Trim must fit within the logical cell.",
      });
    if (
      Object.keys(layout.regions ?? {}).some(
        (animation) => !layout.clips[animation as CharacterAnimationName],
      )
    )
      ctx.addIssue({
        code: "custom",
        message: "Animation regions require an authored clip.",
      });
    for (const [animation, pose] of Object.entries(layout.bodyPoses ?? {})) {
      const clip = layout.clips[animation as CharacterAnimationName];
      const limit = {
        stand: 1,
        idle: 3,
        combat: 3,
        walk: 8,
        slash: 6,
        thrust: 8,
        spellcast: 7,
        shoot: 13,
        hurt: 6,
        punch: 16,
        throw: 16,
        crossbow: 16,
        block: 16,
        die: 16,
      }[pose.animation];
      if (
        !clip ||
        pose.frames.some(
          (row, direction) =>
            row.length !== clip[direction]?.length ||
            row.some((index) => index >= limit),
        )
      )
        ctx.addIssue({
          code: "custom",
          message: `Invalid ${animation} body pose mapping.`,
        });
    }
  });

const atlas = z.object({
  image: z.url().max(191),
  intensityTint: characterIntensityTintValidator.optional(),
  /** Dye luminance is normalized while intrinsic colour tables stay inside the immutable artwork. */
  fourTone: z
    .object({
      reference: z.number().finite().min(0).max(1),
      /** Painted sprite imports retain their exact baked RGB and use layer order instead of mesh depth. */
      original: z.literal(true).optional(),
      /** Painted imports normalize each surface independently of its baked base colour. */
      references: z
        .partialRecord(z.enum(characterMaterials), z.number().finite().min(0).max(1))
        .optional(),
      /** One stable material index plus one per intrinsic colour; zero retains its natural palette. */
      channels: z
        .string()
        .min(1)
        .max(65535)
        .refine((value) => {
          try {
            characterDyeMask(value);
            return true;
          } catch {
            return false;
          }
        }, "Provide a bounded character dye mask.")
        .optional(),
      /** Resolved colour ramps share the immutable shade IDs and camera depth. */
      tints: z
        .partialRecord(z.enum(characterMaterials), characterIntensityTintValidator)
        .optional(),
    })
    .optional(),
  /** Exact camera depth comes from an opaque RGB image or the shared four-tone container. */
  depth: z.url().max(191).optional(),
  /** The low four depth bits identify a natural mesh section; zero denotes an accessory. */
  bodyRegions: z.boolean().optional(),
  /** Exposed skin and embedded hair retain the character's palette when equipment changes. */
  palette: z
    .object({
      channel: z.enum(["skin", "hair", "eyes"]),
      images: z
        .record(
          z
            .string()
            .min(1)
            .max(32)
            .regex(/^[a-z0-9_-]+$/),
          z.url().max(191),
        )
        .refine(
          (images) =>
            Object.keys(images).length > 0 && Object.keys(images).length <= 32,
          "Provide between one and 32 character palettes.",
        ),
      intensityTints: z.record(z.string(), characterIntensityTintValidator).optional(),
    })
    .optional(),
  z: z.number().int().min(-1000).max(1000),
  layout: characterLayoutValidator,
});
/** A held object may be rendered at the other hand's socket instead of reflecting its right-hand pose. */
const handedAtlas = atlas.extend({ offhand: atlas.optional() });
/** A full-pose layer may carry a separate movement atlas with its own crop and frame indices. */
export const characterSheetValidator = handedAtlas.extend({
  travel: handedAtlas.optional(),
  /** Stable part identifiers pair the same material across palette variants. */
  part: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z0-9_-]+$/)
    .optional(),
  material: z.enum(characterMaterials).optional(),
  /** Combined outfits retain each source design's pose compatibility group. */
  component: z.string().min(1).max(64).optional(),
});
/** Complete design contract shared by persistence, rendering, imports and staff forms. */
export const characterConfigValidator = z
  .object({
    version: z.literal(2),
    category: z.enum(characterCategories),
    replacementSlots: z
      .array(z.enum(characterReplacementSlots))
      .max(characterReplacementSlots.length),
    replacesBodyParts: z
      .array(z.enum(characterBodyParts))
      .max(characterBodyParts.length)
      .optional(),
    defaultColor: z
      .string()
      .min(1)
      .max(32)
      .regex(/^[a-z0-9_-]+$/),
    defaultEyes: z
      .string()
      .min(1)
      .max(32)
      .regex(/^[a-z0-9_-]+$/),
    /** Staff-facing physical surface names, such as blade, grip and inner panel. */
    materialLabels: z
      .partialRecord(z.enum(characterMaterials), z.string().trim().min(1).max(48))
      .optional(),
    /** Shared linear RGB ramps for authored surfaces, independent of natural skin/hair colours. */
    materialPalette: z
      .record(characterColorValidator, characterIntensityTintValidator)
      .refine(
        (palette) =>
          Object.keys(palette).length > 0 && Object.keys(palette).length <= 32,
      )
      .optional(),
    variants: z.record(
      z.string().regex(/^(male|female)\/[a-z0-9_-]+\/[a-z0-9_-]+$/),
      z.array(characterSheetValidator).min(1).max(16),
    ),
    /** These poses use the authored primary grip and temporarily free the other hand. */
    twoHandedAnimations: z
      .array(z.enum(characterAnimationNames))
      .max(characterAnimationNames.length)
      .optional(),
    sourceRevision: z.string().max(191).optional(),
    /** The fingerprint binds preview clips to the gameplay geometry, palettes and masks. */
    preview: z
      .object({
        source: z.string().regex(/^[a-f0-9]{64}$/),
        index: characterMediaUrlValidator,
      })
      .optional(),
    /** Immutable lower-density movement catalogs are loaded by visible map footprint. */
    map: z
      .object({
        source: z.string().regex(/^[a-f0-9]{64}$/),
        tiers: z.object({
          "32": characterMediaUrlValidator,
          "64": characterMediaUrlValidator,
        }),
      })
      .optional(),
  })
  .superRefine((config, ctx) => {
    if (
      new TextEncoder().encode(JSON.stringify(config)).byteLength >
      CHARACTER_CONFIG_MAX_BYTES
    )
      ctx.addIssue({
        code: "custom",
        message: "Character design settings must be at most 2 MB.",
      });
    const twoHanded = config.twoHandedAnimations ?? [];
    if (
      twoHanded.length &&
      (config.category !== "equipment" || new Set(twoHanded).size !== twoHanded.length)
    )
      ctx.addIssue({
        code: "custom",
        path: ["twoHandedAnimations"],
        message: "Choose each two-handed equipment animation once.",
      });
    const variants = Object.entries(config.variants);
    if (new Set(config.replacementSlots).size !== config.replacementSlots.length)
      ctx.addIssue({
        code: "custom",
        path: ["replacementSlots"],
        message: "Choose each base layer once.",
      });
    if (
      new Set(config.replacesBodyParts).size !== (config.replacesBodyParts?.length ?? 0)
    )
      ctx.addIssue({
        code: "custom",
        path: ["replacesBodyParts"],
        message: "Choose each body section once.",
      });
    if (variants.length > 256)
      ctx.addIssue({
        code: "custom",
        message: "A design supports at most 256 variants.",
      });
    for (const body of ["male", "female"]) {
      if (!config.variants[`${body}/${config.defaultColor}/${config.defaultEyes}`])
        ctx.addIssue({
          code: "custom",
          path: ["variants"],
          message: `Provide the default colour and eyes for the ${body === "male" ? "broad" : "slender"} body style.`,
        });
    }
    for (const [key, sheets] of variants) {
      const parts = sheets.flatMap((sheet) => (sheet.part ? [sheet.part] : []));
      if (
        new Set(parts).size !== parts.length ||
        sheets.some((sheet) => sheet.material && !sheet.part)
      )
        ctx.addIssue({
          code: "custom",
          path: ["variants", key],
          message: "Material layers need unique layer names within each variant.",
        });
      if (
        !["stand", "walk"].every((animation) =>
          sheets.some(
            (sheet) => sheet.layout.clips[animation as CharacterAnimationName],
          ),
        )
      )
        ctx.addIssue({
          code: "custom",
          path: ["variants", key],
          message: "Each variant needs standing and walking poses.",
        });
      if (!sheets.some((sheet) => sheet.travel))
        ctx.addIssue({
          code: "custom",
          path: ["variants", key],
          message: "Each variant needs a travel atlas.",
        });
      if (
        sheets.some((sheet) => sheet.offhand) &&
        !sheets.every((sheet) => sheet.offhand)
      )
        ctx.addIssue({
          code: "custom",
          path: ["variants", key],
          message: "Provide left-hand artwork for every sheet in the variant.",
        });
      for (const sheet of sheets) {
        if (sheet.offhand && sheet.travel && !sheet.travel.offhand)
          ctx.addIssue({
            code: "custom",
            path: ["variants", key],
            message:
              "Provide left-hand movement artwork for a design with left-hand combat artwork.",
          });
        for (const atlas of [sheet, ...(sheet.travel ? [sheet.travel] : [])]) {
          for (const entry of [atlas, ...(atlas.offhand ? [atlas.offhand] : [])])
            if (entry.fourTone?.channels && !config.materialPalette)
              ctx.addIssue({
                code: "custom",
                path: ["variants", key],
                message: "Authored colour channels require a material palette.",
              });
            else if (
              entry.fourTone &&
              ((!entry.fourTone.original && entry.depth !== entry.image) ||
                (entry.fourTone.original && entry.depth !== undefined) ||
                Object.values(entry.palette?.images ?? {}).some(
                  (image) => image !== entry.image,
                ))
            )
              ctx.addIssue({
                code: "custom",
                path: ["variants", key],
                message:
                  "Four-tone colour, depth and dye palettes must share one artwork container.",
              });
          if (
            [atlas, ...(atlas.offhand ? [atlas.offhand] : [])].some(
              (entry) => entry.bodyRegions && !entry.depth,
            )
          )
            ctx.addIssue({
              code: "custom",
              path: ["variants", key],
              message: "Body sections require a camera-depth atlas.",
            });
          const offhand = atlas.offhand;
          if (!offhand) continue;
          if (
            Object.entries(atlas.layout.clips).some(([name, rows]) => {
              const animation = name as CharacterAnimationName;
              const other = offhand.layout.clips[animation];
              return (
                !other ||
                rows.some(
                  (row, direction) => row.length !== other[direction]?.length,
                ) ||
                atlas.layout.frameMs?.[animation] !==
                  offhand.layout.frameMs?.[animation]
              );
            })
          )
            ctx.addIssue({
              code: "custom",
              path: ["variants", key],
              message:
                "Left-hand artwork must match the clips and timing of the right hand.",
            });
        }
        if (sheet.travel) {
          for (const atlas of [
            sheet.travel,
            ...(sheet.travel.offhand ? [sheet.travel.offhand] : []),
          ])
            if (
              !atlas.layout.clips.stand ||
              !atlas.layout.clips.walk ||
              Object.keys(atlas.layout.clips).some(
                (animation) => !["stand", "idle", "walk"].includes(animation),
              )
            )
              ctx.addIssue({
                code: "custom",
                path: ["variants", key],
                message:
                  "Travel atlases must contain standing/walking poses and only movement animations.",
              });
        }
      }
    }
  });

export type CharacterLayout = z.infer<typeof characterLayoutValidator>;
export type CharacterAssetSheet = z.infer<typeof characterSheetValidator>;
export type CharacterConfig = z.infer<typeof characterConfigValidator>;
