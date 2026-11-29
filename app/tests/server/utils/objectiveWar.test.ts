import { describe, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import { type War, warCamp, warCypherHunt } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { syncWarCamps } from "@/server/utils/objectiveWar";
import { defaultWarRules, type WarRules } from "@/validators/war";

const dialect = new MySqlDialect();
const HOUR_MS = 3_600_000;

const createActiveWar = (
  combatStartedAt: Date,
  rulesOverrides: Partial<WarRules> = {},
) =>
  ({
    id: "war-1",
    type: "VILLAGE_WAR",
    status: "ACTIVE",
    attackerVillageId: "attacker",
    defenderVillageId: "defender",
    attackerWarHealth: defaultWarRules.townhallHp,
    defenderWarHealth: defaultWarRules.townhallHp,
    rules: { ...defaultWarRules, enabled: true, ...rulesOverrides },
    combatStartedAt,
    lastTokenReductionAt: combatStartedAt,
    endedAt: null,
  }) as unknown as War;

const createStubClient = (options?: {
  latestCampEnds?: { warId: string; endsAt: Date }[];
  latestCypherEnds?: { warId: string; endsAt: Date }[];
  cypherBosses?: { userId: string; maxHealth: number }[];
}) => {
  const executed: { sql: string; params: unknown[] }[] = [];
  let userFindCall = 0;
  const client = {
    select: vi.fn(() => ({
      from: (table: unknown) => ({
        where: () => ({
          groupBy: async () =>
            table === warCamp
              ? (options?.latestCampEnds ?? [])
              : table === warCypherHunt
                ? (options?.latestCypherEnds ?? [])
                : [],
        }),
      }),
    })),
    query: {
      warCamp: { findMany: vi.fn(async () => []) },
      warCypherHunt: { findMany: vi.fn(async () => []) },
      sector: {
        findMany: vi.fn(async () => [
          { sector: 100, villageId: "attacker" },
          { sector: 200, villageId: "defender" },
          { sector: 211, villageId: "defender" },
          { sector: 212, villageId: "attacker" },
        ]),
      },
      village: {
        findMany: vi.fn(async () => [{ sector: 100 }, { sector: 200 }]),
      },
      userData: {
        findMany: vi.fn(async () => {
          userFindCall += 1;
          return userFindCall === 1
            ? [{ userId: "camp-guardian" }]
            : (options?.cypherBosses ?? [{ userId: "cypher-boss", maxHealth: 25000 }]);
        }),
      },
    },
    execute: vi.fn(async (statement: SQL) => {
      executed.push(dialect.sqlToQuery(statement));
      return { rowsAffected: 1 };
    }),
  } as unknown as DrizzleClient;
  return { client, executed };
};

describe("war event scheduling and rotation", () => {
  it("alternates War Camp and Cypher Hunt 4 hours after the previous event closes and guards cross-event overlaps", async () => {
    expect(defaultWarRules.campIntervalHours).toBe(4);
    const start = new Date("2026-11-28T00:00:00.000Z");
    const activeWar = createActiveWar(start);

    // Event 0 (0h + 15m): opens a 1h War Camp [0h, 1h) with cross-table overlap guards.
    const firstCamp = createStubClient();
    await syncWarCamps(
      firstCamp.client,
      [activeWar],
      new Date(start.getTime() + 15 * 60_000),
    );
    expect(firstCamp.executed).toHaveLength(1);
    expect(firstCamp.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCamp`");
    expect(firstCamp.executed[0]?.sql).toContain("FROM `WarCypherHunt` existingCypher");
    expect(firstCamp.executed[0]?.params.slice(0, 5)).toEqual([
      `war-1:${start.getTime()}`,
      expect.any(Number),
      "camp-guardian",
      start,
      new Date(start.getTime() + defaultWarRules.campDurationHours * HOUR_MS),
    ]);
    expect([211, 212]).toContain(firstCamp.executed[0]?.params[1] as number);

    // 3h15m after the first camp closed (4h + 15m) is before the 4h post-close cadence.
    const camp1End = new Date(start.getTime() + HOUR_MS);
    const tooEarly = createStubClient({
      latestCampEnds: [{ warId: "war-1", endsAt: camp1End }],
    });
    await syncWarCamps(
      tooEarly.client,
      [activeWar],
      new Date(start.getTime() + 4 * HOUR_MS + 15 * 60_000),
    );
    expect(tooEarly.executed).toHaveLength(0);

    // 4h after the first camp closed (5h + 15m): rotates to a 1h Cypher Hunt [5h, 6h).
    const cypherDue = new Date(camp1End.getTime() + 4 * HOUR_MS);
    const cypherEnd = new Date(
      cypherDue.getTime() + defaultWarRules.cypherHuntDurationHours * HOUR_MS,
    );
    const firstCypher = createStubClient({
      latestCampEnds: [{ warId: "war-1", endsAt: camp1End }],
    });
    await syncWarCamps(
      firstCypher.client,
      [activeWar],
      new Date(cypherDue.getTime() + 15 * 60_000),
    );
    expect(firstCypher.executed).toHaveLength(1);
    expect(firstCypher.executed[0]?.sql).toContain(
      "INSERT IGNORE INTO `WarCypherHunt`",
    );
    expect(firstCypher.executed[0]?.sql).toContain("FROM `WarCamp` existingCamp");
    const params = firstCypher.executed[0]?.params ?? [];
    expect(params[0]).toBe(`war-1:${cypherDue.getTime()}`);
    expect(params[1]).toEqual(cypherDue);
    expect(params[2]).toEqual(cypherEnd);
    const attackerSector = params[3] as number;
    const defenderSector = params[4] as number;
    expect(attackerSector).not.toBe(defenderSector);
    expect([211, 212]).toContain(attackerSector);
    expect([211, 212]).toContain(defenderSector);
    expect(params.slice(5, 11)).toEqual([
      "cypher-boss",
      "cypher-boss",
      25000,
      25000,
      25000,
      25000,
    ]);

    // 4h after the Cypher Hunt closed (10h + 15m): rotates back to a 1h War Camp [10h, 11h).
    const nextCampDue = new Date(cypherEnd.getTime() + 4 * HOUR_MS);
    const secondCamp = createStubClient({
      latestCampEnds: [{ warId: "war-1", endsAt: camp1End }],
      latestCypherEnds: [{ warId: "war-1", endsAt: cypherEnd }],
    });
    await syncWarCamps(
      secondCamp.client,
      [activeWar],
      new Date(nextCampDue.getTime() + 15 * 60_000),
    );
    expect(secondCamp.executed).toHaveLength(1);
    expect(secondCamp.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCamp`");
    expect(secondCamp.executed[0]?.params[0]).toBe(`war-1:${nextCampDue.getTime()}`);
    expect([211, 212]).toContain(secondCamp.executed[0]?.params[1] as number);

    // Falls back to War Camp if Cypher Hunt has no eligible boss AI, preventing schedule stalls.
    const fallbackCamp = createStubClient({
      latestCampEnds: [{ warId: "war-1", endsAt: camp1End }],
      cypherBosses: [],
    });
    await syncWarCamps(
      fallbackCamp.client,
      [activeWar],
      new Date(cypherDue.getTime() + 15 * 60_000),
    );
    expect(fallbackCamp.executed).toHaveLength(1);
    expect(fallbackCamp.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCamp`");
    expect(fallbackCamp.executed[0]?.params[0]).toBe(`war-1:${cypherDue.getTime()}`);

    // War Camps must not spawn if only village home sectors exist.
    const villageOnly = createStubClient();
    (
      villageOnly.client.query.sector.findMany as ReturnType<typeof vi.fn>
    ).mockResolvedValueOnce([
      { sector: 100, villageId: "attacker" },
      { sector: 200, villageId: "defender" },
    ]);
    await syncWarCamps(
      villageOnly.client,
      [activeWar],
      new Date(start.getTime() + 15 * 60_000),
    );
    expect(villageOnly.executed).toHaveLength(0);
  });

  it("respects custom War Camp interval/duration and Cypher Hunt duration from war rules", async () => {
    const start = new Date("2026-11-28T00:00:00.000Z");
    const customWar = createActiveWar(start, {
      campIntervalHours: 6,
      campDurationHours: 2,
      cypherHuntDurationHours: 3,
    });

    const campStub = createStubClient();
    await syncWarCamps(
      campStub.client,
      [customWar],
      new Date(start.getTime() + 90 * 60_000),
    );
    expect(campStub.executed).toHaveLength(1);
    expect(campStub.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCamp`");
    const campEnd = new Date(start.getTime() + 2 * HOUR_MS);
    expect(campStub.executed[0]?.params[4]).toEqual(campEnd);

    // Next Cypher Hunt opens 6h after the 2h camp closes -> [8h, 11h).
    const cypherDue = new Date(campEnd.getTime() + 6 * HOUR_MS);
    const cypherStub = createStubClient({
      latestCampEnds: [{ warId: "war-1", endsAt: campEnd }],
    });
    await syncWarCamps(
      cypherStub.client,
      [customWar],
      new Date(cypherDue.getTime() + 30 * 60_000),
    );
    expect(cypherStub.executed).toHaveLength(1);
    expect(cypherStub.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCypherHunt`");
    expect(cypherStub.executed[0]?.params[0]).toBe(`war-1:${cypherDue.getTime()}`);
    expect(cypherStub.executed[0]?.params[1]).toEqual(cypherDue);
    expect(cypherStub.executed[0]?.params[2]).toEqual(
      new Date(cypherDue.getTime() + 3 * HOUR_MS),
    );
  });
});
