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

export const kessenGauntletOpponentSchema = z.object({
  aiId: z.string().min(1).max(55),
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

export const kessenGauntletConfigurationSchema = z
  .object({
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
export type KessenGauntletConfiguration = z.infer<
  typeof kessenGauntletConfigurationSchema
>;
export type KessenGauntletOpponent = z.infer<typeof kessenGauntletOpponentSchema>;
