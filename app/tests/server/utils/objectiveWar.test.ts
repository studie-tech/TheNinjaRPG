import { describe, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { WAR_CAMP_DURATION_HOURS, WAR_CAMP_INTERVAL_HOURS } from "@/drizzle/constants";
import type { War } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { syncWarCamps } from "@/server/utils/objectiveWar";
import { defaultWarRules } from "@/validators/war";

const dialect = new MySqlDialect();
const HOUR_MS = 3_600_000;

const createActiveWar = (combatStartedAt: Date) =>
  ({
    id: "war-1",
    type: "VILLAGE_WAR",
    status: "ACTIVE",
    attackerVillageId: "attacker",
    defenderVillageId: "defender",
    attackerWarHealth: defaultWarRules.townhallHp,
    defenderWarHealth: defaultWarRules.townhallHp,
    rules: { ...defaultWarRules, enabled: true },
    combatStartedAt,
    lastTokenReductionAt: combatStartedAt,
    endedAt: null,
  }) as unknown as War;

const createStubClient = () => {
  const executed: { sql: string; params: unknown[] }[] = [];
  const client = {
    query: {
      warCamp: { findMany: vi.fn(async () => []) },
      sector: {
        findMany: vi.fn(async () => [{ sector: 201, villageId: "defender" }]),
      },
      userData: {
        findMany: vi.fn(async () => [{ userId: "camp-guardian" }]),
      },
    },
    execute: vi.fn(async (statement: SQL) => {
      executed.push(dialect.sqlToQuery(statement));
      return { rowsAffected: 1 };
    }),
  } as unknown as DrizzleClient;
  return { client, executed };
};

describe("war camp scheduling", () => {
  it("opens camps every 4 hours, skips hour 3, and keys each camp by window start with an overlap guard", async () => {
    expect(WAR_CAMP_INTERVAL_HOURS).toBe(4);
    const start = new Date("2026-11-28T00:00:00.000Z");
    const activeWar = createActiveWar(start);

    // Hour 0 + 15m opens the first camp window [0h, 1h).
    const first = createStubClient();
    await syncWarCamps(
      first.client,
      [activeWar],
      new Date(start.getTime() + 15 * 60_000),
    );
    expect(first.executed).toHaveLength(1);
    expect(first.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCamp`");
    expect(first.executed[0]?.sql).toContain(
      "NOT EXISTS (\n              SELECT 1 FROM `WarCamp` existingCamp\n              WHERE `existingCamp`.`warId` = `War`.`id`\n                AND `existingCamp`.`startsAt` < ?\n                AND `existingCamp`.`endsAt` > ?\n            )",
    );
    expect(first.executed[0]?.params.slice(0, 5)).toEqual([
      `war-1:${start.getTime()}`,
      201,
      "camp-guardian",
      start,
      new Date(start.getTime() + WAR_CAMP_DURATION_HOURS * HOUR_MS),
    ]);

    // Hour 3 + 15m is outside the 4-hour cadence and must not open a camp.
    const hourThree = createStubClient();
    await syncWarCamps(
      hourThree.client,
      [activeWar],
      new Date(start.getTime() + 3 * HOUR_MS + 15 * 60_000),
    );
    expect(hourThree.executed).toHaveLength(0);

    // Hour 4 + 15m opens the second camp window [4h, 5h).
    const hourFour = createStubClient();
    await syncWarCamps(
      hourFour.client,
      [activeWar],
      new Date(start.getTime() + 4 * HOUR_MS + 15 * 60_000),
    );
    const secondStart = new Date(start.getTime() + 4 * HOUR_MS);
    const secondEnd = new Date(
      secondStart.getTime() + WAR_CAMP_DURATION_HOURS * HOUR_MS,
    );
    expect(hourFour.executed).toHaveLength(1);
    expect(hourFour.executed[0]?.params.slice(0, 5)).toEqual([
      `war-1:${secondStart.getTime()}`,
      201,
      "camp-guardian",
      secondStart,
      secondEnd,
    ]);
  });
});
