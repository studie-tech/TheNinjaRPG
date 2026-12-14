import { z } from "zod";
import { KESSEN_CIRCUIT_PIN_BOUNDS, KessenTiers } from "@/drizzle/constants";

/** Staff artwork must use the game's media storage, which Image serves through Bunny. */
export const kessenGauntletImageSchema = z
  .string()
  .max(2048)
  .refine((value) => {
    if (!value) return true;
    try {
      const url = new URL(value);
      return (
        url.protocol === "https:" &&
        !url.search &&
        !url.hash &&
        (url.hostname === "uploadthing.b-cdn.net" ||
          url.hostname === "utfs.io" ||
          url.hostname === "ui0arpl8sm.ufs.sh") &&
        /^\/f\/[^/]+$/.test(url.pathname)
      );
    } catch {
      return false;
    }
  }, "Use an uploaded game media URL without resize parameters.");

const identity = z.string().regex(/^[\w-]{1,24}$/);
const rewards = z
  .array(
    z.object({ itemId: z.string().min(1).max(191), quantity: z.int().min(1).max(99) }),
  )
  .max(10)
  .refine(
    (items) => new Set(items.map((item) => item.itemId)).size === items.length,
    "Combine copies of the same reward.",
  );
export type GauntletRewards = z.infer<typeof rewards>;
export const kessenGauntletOpponentSchema = z.object({
  id: identity.optional(),
  legacyId: z
    .string()
    .regex(/^[\w-]{1,55}$/)
    .optional(),
  firstWin: rewards.optional(),
  repeat: rewards.optional(),
  dropTable: z.enum(["NOVICE", "ADEPT", "MASTER", "KAGE", "NONE"]).optional(),
  dropCardIds: z.array(z.string().min(1).max(191)).max(60).optional(),
  aiId: z.string().regex(/^[\w-]{1,55}$/),
  location: z.string().trim().min(1).max(191),
  tier: z.enum(KessenTiers),
  x: z
    .number()
    .min(KESSEN_CIRCUIT_PIN_BOUNDS.x.min)
    .max(KESSEN_CIRCUIT_PIN_BOUNDS.x.max),
  y: z
    .number()
    .min(KESSEN_CIRCUIT_PIN_BOUNDS.y.min)
    .max(KESSEN_CIRCUIT_PIN_BOUNDS.y.max),
  leaderId: z.string().min(1).max(191),
  cards: z
    .array(
      z.object({ itemId: z.string().min(1).max(191), count: z.int().min(1).max(30) }),
    )
    .min(1)
    .max(60),
});

const chapterSchema = z
  .object({
    id: identity.optional(),
    name: z.string().trim().min(1).max(80).optional(),
    description: z.string().trim().max(500).optional(),
    published: z.boolean().optional(),
    completion: rewards.optional(),
    mapImage: kessenGauntletImageSchema,
    boardImage: kessenGauntletImageSchema,
    opponents: z.array(kessenGauntletOpponentSchema).max(30),
  })
  .superRefine((value, ctx) => {
    if (
      new Set(value.opponents.map((opponent) => opponent.aiId)).size !==
      value.opponents.length
    )
      ctx.addIssue({
        code: "custom",
        path: ["opponents"],
        message: "Each AI can appear only once.",
      });
  });
export type GauntletChapter = z.infer<typeof chapterSchema>;
/** The root holds the first map. One revision protects ordering and publication together. */
export const kessenGauntletConfigurationSchema = chapterSchema
  .safeExtend({
    chapters: z.array(chapterSchema).max(49).optional(),
  })
  .superRefine((value, ctx) => {
    const ids = new Set<string>();
    for (const [index, c] of [value, ...(value.chapters ?? [])].entries()) {
      const id = c.id ?? "circuit";
      const path = index ? ["chapters", index - 1] : [];
      if (ids.has(id.toLowerCase()))
        ctx.addIssue({
          code: "custom",
          path: [...path, "id"],
          message: "Each chapter needs a unique identity.",
        });
      ids.add(id.toLowerCase());
      if (c.published && !c.opponents.length)
        ctx.addIssue({
          code: "custom",
          path: [...path, "opponents"],
          message: "Add an opponent before publishing.",
        });
      const seats = new Set<string>();
      for (const [seat, o] of c.opponents.entries()) {
        const key = o.id ? `slot:${o.id}` : `legacy:${o.legacyId ?? o.aiId}`;
        if ((id !== "circuit" && !o.id) || seats.has(key.toLowerCase()))
          ctx.addIssue({
            code: "custom",
            path: [...path, "opponents", seat, "id"],
            message: "Each opponent needs a unique identity.",
          });
        seats.add(key.toLowerCase());
      }
    }
  });
export type KessenGauntletConfiguration = z.infer<
  typeof kessenGauntletConfigurationSchema
>;
export type KessenGauntletOpponent = z.infer<typeof kessenGauntletOpponentSchema>;
