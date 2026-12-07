/** Pin the stored quest revision to every column revision reads do not take live. */
import { describe, expect, it } from "bun:test";
import { getTableColumns, type SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { quest } from "@/drizzle/schema";
import { revisionKeys } from "@/queries/definitionRevisions";
import { questRevisionRelation } from "@/queries/questRevisions";

describe("Quest.revision", () => {
  it("hashes every column but the ones revision reads take live, in table order", () => {
    const expression = new MySqlDialect().sqlToQuery(
      quest.revision.generated?.as as SQL,
    ).sql;
    const hashed = [...expression.matchAll(/`(\w+)`/g)].map((match) => match[1]);
    const columns = getTableColumns(quest);
    const expected = revisionKeys(quest, questRevisionRelation.columns).map(
      (key) => columns[key as keyof typeof columns].name,
    );
    expect(expression).toStartWith("SHA2(JSON_ARRAY(");
    expect(expected).not.toContain("revision");
    expect(hashed).toEqual(expected);
  });
});
