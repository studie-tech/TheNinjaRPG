import { inArray } from "drizzle-orm";
import { quest } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";

/** Quest columns combat writes during a raid; revision reads take them live. */
const raidStateColumns = {
  id: true,
  raidBossCurrentHealth: true,
  raidStartedAt: true,
  raidEndsAt: true,
  raidCaptureDeadline: true,
  raidGracePeriodEnd: true,
} as const;

/**
 * The quest relation of a history read that resolves definitions by revision. `revision`
 * is the stored hash of every other column, so any write to the definition changes it,
 * whichever path makes the write (editor, migration or console).
 */
export const questRevisionRelation = {
  columns: { ...raidStateColumns, revision: true },
} as const;

/** The quest columns of a select that resolves definitions by revision. */
export const questRevisionColumns = {
  id: quest.id,
  raidBossCurrentHealth: quest.raidBossCurrentHealth,
  raidStartedAt: quest.raidStartedAt,
  raidEndsAt: quest.raidEndsAt,
  raidCaptureDeadline: quest.raidCaptureDeadline,
  raidGracePeriodEnd: quest.raidGracePeriodEnd,
  revision: quest.revision,
} satisfies Record<keyof typeof raidStateColumns | "revision", unknown>;

/** Build the `quest` selection of complete definitions and their revisions. */
export const selectQuestRevisionDefinitions = (
  client: Pick<DrizzleClient, "select">,
  questIds: string[],
) =>
  client
    .select({ definition: quest, revision: quest.revision })
    .from(quest)
    .where(inArray(quest.id, questIds));
