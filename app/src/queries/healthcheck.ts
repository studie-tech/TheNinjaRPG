import { sql } from "drizzle-orm";
import type { DrizzleClient } from "@/server/db";

/** Group by table to keep the schema within the HTTP driver’s 1,000-row limit. */
export const listDatabaseColumns = (client: Pick<DrizzleClient, "select">) =>
  client
    .select({
      tableName: sql<string>`TABLE_NAME`,
      columnNames: sql<string[]>`JSON_ARRAYAGG(COLUMN_NAME)`.mapWith(
        (value: string | string[]) =>
          typeof value === "string" ? (JSON.parse(value) as string[]) : value,
      ),
    })
    .from(sql`information_schema.COLUMNS`)
    .where(sql`TABLE_SCHEMA = DATABASE()`)
    .groupBy(sql`TABLE_NAME`);
