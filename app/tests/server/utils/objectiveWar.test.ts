import { describe, expect, it, vi } from "bun:test";
import type { SQL } from "drizzle-orm";
import { MySqlDialect } from "drizzle-orm/mysql-core";
import type { War } from "@/drizzle/schema";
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

const createStubClient = () => {
  const executed: { sql: string; params: unknown[] }[] = [];
  let userFindCall = 0;
  const client = {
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
            : [{ userId: "cypher-boss", maxHealth: 25000 }];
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
  it("alternates War Camp and Cypher Hunt every 4 hours, skips hour 3, and guards cross-event overlaps", async () => {
    expect(defaultWarRules.campIntervalHours).toBe(4);
    const start = new Date("2026-11-28T00:00:00.000Z");
    const activeWar = createActiveWar(start);

    // Slot 0 (0h + 15m): opens a 1h War Camp with cross-table overlap guards.
    const slot0 = createStubClient();
    await syncWarCamps(
      slot0.client,
      [activeWar],
      new Date(start.getTime() + 15 * 60_000),
    );
    expect(slot0.executed).toHaveLength(1);
    expect(slot0.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCamp`");
    expect(slot0.executed[0]?.sql).toContain("FROM `WarCypherHunt` existingCypher");
    expect(slot0.executed[0]?.params.slice(0, 5)).toEqual([
      `war-1:${start.getTime()}`,
      expect.any(Number),
      "camp-guardian",
      start,
      new Date(start.getTime() + defaultWarRules.campDurationHours * HOUR_MS),
    ]);
    expect([211, 212]).toContain(slot0.executed[0]?.params[1] as number);

    // Hour 3 + 15m is outside the 4-hour cadence and must not open any event.
    const hourThree = createStubClient();
    await syncWarCamps(
      hourThree.client,
      [activeWar],
      new Date(start.getTime() + 3 * HOUR_MS + 15 * 60_000),
    );
    expect(hourThree.executed).toHaveLength(0);

    // Slot 1 (4h + 15m): rotates to a 1h Cypher Hunt with distinct non-village sectors and boss HP.
    const slot1 = createStubClient();
    await syncWarCamps(
      slot1.client,
      [activeWar],
      new Date(start.getTime() + 4 * HOUR_MS + 15 * 60_000),
    );
    const slot1Start = new Date(start.getTime() + 4 * HOUR_MS);
    const slot1End = new Date(
      slot1Start.getTime() + defaultWarRules.cypherHuntDurationHours * HOUR_MS,
    );
    expect(slot1.executed).toHaveLength(1);
    expect(slot1.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCypherHunt`");
    expect(slot1.executed[0]?.sql).toContain("FROM `WarCamp` existingCamp");
    const params = slot1.executed[0]?.params ?? [];
    expect(params[0]).toBe(`war-1:${slot1Start.getTime()}`);
    expect(params[1]).toEqual(slot1Start);
    expect(params[2]).toEqual(slot1End);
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

    // Slot 2 (8h + 15m): rotates back to a 1h War Camp on a non-village sector.
    const slot2 = createStubClient();
    await syncWarCamps(
      slot2.client,
      [activeWar],
      new Date(start.getTime() + 8 * HOUR_MS + 15 * 60_000),
    );
    expect(slot2.executed).toHaveLength(1);
    expect(slot2.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCamp`");
    expect([211, 212]).toContain(slot2.executed[0]?.params[1] as number);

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
    expect(campStub.executed[0]?.params[4]).toEqual(
      new Date(start.getTime() + 2 * HOUR_MS),
    );

    const cypherStub = createStubClient();
    await syncWarCamps(
      cypherStub.client,
      [customWar],
      new Date(start.getTime() + 6 * HOUR_MS + 2 * HOUR_MS),
    );
    expect(cypherStub.executed).toHaveLength(1);
    expect(cypherStub.executed[0]?.sql).toContain("INSERT IGNORE INTO `WarCypherHunt`");
    expect(cypherStub.executed[0]?.params[1]).toEqual(
      new Date(start.getTime() + 6 * HOUR_MS),
    );
    expect(cypherStub.executed[0]?.params[2]).toEqual(
      new Date(start.getTime() + 9 * HOUR_MS),
    );
  });
});
