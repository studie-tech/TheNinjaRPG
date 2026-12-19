import { and, eq, sql } from "drizzle-orm";
import { bloodline, item, quest, bloodlineRolls as rolls } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
/** Successful records retain a grant category but no quest id. Count characters once per category. */
export const grantCounts = (db: DrizzleClient) =>
  db
    .select({
      rank: bloodline.rank,
      type: rolls.type,
      users: sql<number>`count(distinct ${rolls.userId})`.mapWith(Number),
    })
    .from(rolls)
    .innerJoin(bloodline, eq(bloodline.id, rolls.bloodlineId))
    .where(eq(bloodline.hidden, false))
    .groupBy(bloodline.rank, rolls.type);
/** Keep catalogue artwork out of the roll queries used when consuming an item. */
export const routeBloodlines = (db: DrizzleClient) =>
  db.query.bloodline.findMany({
    columns: { id: true, name: true, rank: true, villageId: true, image: true },
    where: eq(bloodline.hidden, false),
    orderBy: (b, { asc }) => asc(b.name),
  });

export const routeItems = (db: DrizzleClient) =>
  db.query.item.findMany({
    columns: {
      id: true,
      name: true,
      image: true,
      requiredLevel: true,
      inShop: true,
      expireFromStoreAt: true,
      effects: true,
      repsCost: true,
      seichiSilverCost: true,
      cost: true,
    },
    where: and(
      eq(item.hidden, false),
      eq(item.itemType, "CONSUMABLE"),
      sql`JSON_SEARCH(${item.effects},'one','rollbloodline') is not null`,
    ),
  });
/** Only return candidate definitions to the server. Reward references are verified structurally. */
export const routeQuests = (db: DrizzleClient) =>
  db.query.quest.findMany({
    columns: {
      id: true,
      name: true,
      content: true,
      startsAt: true,
      endsAt: true,
      requiredLevel: true,
      maxLevel: true,
      prerequisiteQuestId: true,
      requiredVillage: true,
      questType: true,
    },
    where: and(
      eq(quest.hidden, false),
      sql`cast(${quest.content} as char) regexp '"reward_(bloodlines|items)"[[:space:]]*:[[:space:]]*\\\\[[[:space:]]*["{]'`,
    ),
  });
