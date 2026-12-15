import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { nanoid } from "nanoid";
import {
  actionLog,
  item,
  kessenGauntlet,
  kessenNpcProgress,
  userData,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import type { KessenFaction } from "@/validators/itemCard";
import type { KessenGauntletConfiguration } from "@/validators/kessenGauntlet";

/** Record a chapter once, including players who finished the roster before a staff edit. */
export const recordChapterWins = (
  client: DrizzleClient,
  id: string,
  keys: string[],
  at: Date,
  userId?: string,
) => {
  const p = kessenNpcProgress;
  return client
    .insert(p)
    .ignore()
    .select(
      client
        .select({
          userId: p.userId,
          npcKey: sql<string>`${"chapter:" + id}`.as("chapterKey"),
          wins: sql<number>`1`.as("chapterWins"),
          firstWinAt: sql<Date>`${sql.param(at, p.firstWinAt)}`.as("completedAt"),
          ascendedFirstWinAt: sql<Date | null>`NULL`.as("ascended"),
          updatedAt: sql<Date>`${sql.param(at, p.updatedAt)}`.as("recordedAt"),
        })
        .from(p)
        .where(
          and(
            userId ? eq(p.userId, userId) : undefined,
            inArray(p.npcKey, keys),
            isNotNull(p.firstWinAt),
          ),
        )
        .groupBy(p.userId)
        .having(sql`count(*) = ${keys.length}`),
    );
};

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
