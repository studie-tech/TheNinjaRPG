import { and, eq, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import { actionLog, item, kessenGauntlet, userData } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import type { KessenFaction } from "@/validators/itemCard";
import type { KessenGauntletConfiguration } from "@/validators/kessenGauntlet";

/** One small configuration row, read directly so staff saves are immediately visible. */
export const findKessenGauntlet = (client: DrizzleClient) =>
  client.select().from(kessenGauntlet).where(eq(kessenGauntlet.id, "circuit"));

/** Selectable Gauntlet AI identities, excluding ordinary characters. */
export const listKessenGauntletAi = (client: DrizzleClient) =>
  client
    .select({
      userId: userData.userId,
      username: userData.username,
      avatar: userData.avatar,
      npcTitle: userData.npcTitle,
    })
    .from(userData)
    .where(and(eq(userData.isAi, true), eq(userData.isGauntlet, true)));

/** Create the singleton without replacing a concurrent editor's first save. */
export const insertKessenGauntlet = (
  client: DrizzleClient,
  configuration: KessenGauntletConfiguration,
) => client.insert(kessenGauntlet).ignore().values({ id: "circuit", configuration });

/** Save only the revision the editor loaded. */
export const updateKessenGauntlet = (
  client: DrizzleClient,
  revision: number,
  configuration: KessenGauntletConfiguration,
) =>
  client
    .update(kessenGauntlet)
    .set({ configuration, revision: sql`${kessenGauntlet.revision} + 1` })
    .where(
      and(eq(kessenGauntlet.id, "circuit"), eq(kessenGauntlet.revision, revision)),
    );

/** Record the saved Circuit configuration in the staff content log. */
export const insertKessenGauntletLog = (
  client: DrizzleClient,
  userId: string,
  changes: string[],
) =>
  client.insert(actionLog).values({
    id: nanoid(),
    userId,
    tableName: "kessenGauntlet",
    relatedId: "circuit",
    relatedMsg: "Kessen Gauntlet",
    changes,
  });

/** Only leader identities and factions are needed to place staff opponents in the hub. */
export const listKessenGauntletLeaders = (client: DrizzleClient) =>
  client
    .select({
      id: item.id,
      kind: sql<"LEADER">`'LEADER'`,
      faction: sql<KessenFaction>`JSON_UNQUOTE(JSON_EXTRACT(${item.cardData}, '$.faction'))`,
    })
    .from(item)
    .where(
      and(
        eq(item.itemType, "CARD"),
        sql`JSON_UNQUOTE(JSON_EXTRACT(${item.cardData}, '$.kind')) = 'LEADER'`,
      ),
    );
