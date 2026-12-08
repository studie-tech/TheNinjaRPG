import { REGEN_SECONDS } from "@/drizzle/constants";
import { titleCombatTag } from "@/libs/titles";
import type { UserWithRelations } from "@/server/api/routers/profile";

export const trainingRegenAt = new Date("2026-01-01T00:00:00Z");
export const trainingTimeDiff = 45_000;
export const trainingNow = trainingRegenAt.getTime() + 3.25 * REGEN_SECONDS * 1000;

/** Partially recovered pools with one expired meal bonus and a permanent title bonus. */
export const statTrainingUser = () =>
  ({
    userId: "trainee",
    updatedAt: trainingRegenAt,
    status: "AWAKE",
    curHealth: 20,
    maxHealth: 100,
    curChakra: 80,
    maxChakra: 100,
    curStamina: 5,
    maxStamina: 100,
    curEnergy: 40,
    maxEnergy: 100,
    regeneration: 12,
    regenerationWithoutTimedBuffs: 10,
    regenAt: trainingRegenAt,
    raidBuffs: [
      {
        createdAt: new Date(trainingRegenAt.getTime() + 30_000),
        expiresAt: new Date(trainingRegenAt.getTime() + 2 * REGEN_SECONDS * 1000),
        effects: [titleCombatTag({ type: "increaseregeneration", power: 5 })],
      },
    ],
    titles: [
      {
        createdAt: new Date(trainingRegenAt.getTime() + 45_000),
        effects: [{ type: "increaseregeneration", power: 2 }],
      },
    ],
  }) as NonNullable<UserWithRelations> & { regenAt: Date };
