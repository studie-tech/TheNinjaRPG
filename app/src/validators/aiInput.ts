import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import {
  AI_BATTLE_FOOTPRINT_MAX_RADIUS,
  ElementNames,
  MAX_STORED_POOL,
} from "@/drizzle/constants";
import { userData } from "@/drizzle/schema";
import { maxPoolsMultiplier } from "@/libs/profile";
import {
  AllTags,
  rejectActivityBonuses,
  SuperRefineEffects,
  SuperRefinePassiveEffects,
} from "@/validators/combat";

export const insertAiSchema = createInsertSchema(userData)
  .omit({
    warMission: true,
    bracketImmunityPausedAt: true,
    homeFurnitureRevision: true,
    occupationSignupAt: true,
    masteryTrainingStartedAt: true,
    currentlyTrainingMastery: true,
    elementalTrainingStartedAt: true,
    currentlyTrainingElement: true,
    deletionAt: true,
    travelFinishAt: true,
    questData: true,
    occupation: true,
    stealthActivatedAt: true,
    stealthCooldownAt: true,
    lastSensoryAt: true,
    covertTrainingType: true,
    covertTrainingStartedAt: true,
    covertTrainingMinutes: true,
  })
  .extend(
    z.object({
      jutsus: z.array(z.string()).optional(),
      items: z
        .array(
          z.object({
            ids: z.array(z.string()).prefault([]),
            number: z.coerce.number(),
          }),
        )
        .optional(),
      primaryElement: z.enum([...ElementNames, ""]).nullish(),
      secondaryElement: z.enum([...ElementNames, ""]).nullish(),
      battleFootprintRadius: z.coerce
        .number()
        .int()
        .min(0)
        .max(AI_BATTLE_FOOTPRINT_MAX_RADIUS)
        .prefault(0),
      level: z.coerce.number().min(1).max(200),
      regeneration: z.coerce.number().min(1).max(100),
      offence: z.coerce.number().min(10),
      defence: z.coerce.number().min(10),
      ninjutsuMastery: z.coerce.number().min(10),
      genjutsuMastery: z.coerce.number().min(10),
      taijutsuMastery: z.coerce.number().min(10),
      bukijutsuMastery: z.coerce.number().min(10),
      bloodlineMastery: z.coerce.number().min(10),
      sageMastery: z.coerce.number().min(10),
      statsMultiplier: z.coerce.number().min(1).max(50),
      poolsMultiplier: z.coerce.number().min(1),
      strength: z.coerce.number().min(10),
      intelligence: z.coerce.number().min(10),
      willpower: z.coerce.number().min(10),
      speed: z.coerce.number().min(10),
      isSummon: z.coerce.boolean(),
      isSkillTreeImmune: z.coerce.boolean().optional(),
      preventPuppet: z.coerce.boolean().optional(),
      effects: z
        .array(AllTags)
        .superRefine(SuperRefineEffects)
        .superRefine(SuperRefinePassiveEffects)
        .superRefine(rejectActivityBonuses),
    }).shape,
  )
  .superRefine((data, ctx) => {
    if (data.basicAttackJutsuId && !data.jutsus?.includes(data.basicAttackJutsuId)) {
      ctx.addIssue({
        code: "custom",
        path: ["basicAttackJutsuId"],
        message:
          "Equip the replacement Jutsu, or clear Basic Attack Replacement before removing it.",
      });
    }
    const allowed = maxPoolsMultiplier(data.level);
    if (data.poolsMultiplier > allowed) {
      ctx.addIssue({
        code: "custom",
        path: ["poolsMultiplier"],
        message: `Pool modifier ${data.poolsMultiplier} at level ${data.level} would push HP/CP/SP above the maximum of ${MAX_STORED_POOL.toLocaleString("en-US")}. Use at most ${allowed} at this level.`,
      });
    }
  });
export type InsertAiSchema = z.infer<typeof insertAiSchema>;
export type InsertAiSchemaInput = z.input<typeof insertAiSchema>;
