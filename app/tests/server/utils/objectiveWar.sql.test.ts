import { beforeEach, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { RAID_CLAIMING_TIMEOUT_MS } from "@/drizzle/constants";
import {
  battle,
  mpvpBattleQueue,
  mpvpBattleUser,
  questHistory,
  sector,
  userData,
  village,
  war,
  warActionReceipt,
  warAlly,
  warCamp,
  warContribution,
  warCypherHunt,
  warCypherHuntParticipant,
  warKill,
  warMercenary,
  warParticipant,
} from "@/drizzle/schema";
import { updateBattle } from "@/libs/combat/database";
import type { CombatResult } from "@/libs/combat/types";
import { createBattleClaimId } from "@/libs/raids";
import { selectWarCypherHuntForInitiateBattle } from "@/queries/combat";
import { insertMpvpBattleUserForJoinRaidQueue } from "@/queries/raids";
import {
  executeCreateCypherQueue,
  expireWarPoints,
  selectWarCombatContributions,
} from "@/queries/war";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import { warRouter } from "@/server/api/routers/war";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import {
  applyObjectiveWarAction,
  applyObjectiveWarDecay,
  cleanupCypherHuntQueues,
  resumeBracketImmunitySql,
  syncWarCamps,
} from "@/server/utils/objectiveWar";
import { canEnterWarCampSector } from "@/server/utils/warMercenary";
import { defaultWarRules } from "@/validators/war";
import { makeBattleUser } from "../../setup/combat";
import { cypherRaid } from "../../setup/cypherBoss";
import { insertUsers } from "../../setup/factories";
import {
  beforeStatements,
  failStatements,
  inTransactions,
  interceptExecute,
  sqlText,
} from "../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
  runRawSql,
} from "../../setup/testDatabase";

const campGuardian = {
  userId: "camp-ai",
  username: "camp-guardian",
  isAi: true,
  isWarCamp: true,
};
const cypherBoss = {
  userId: "cypher-ai",
  username: "cypher-boss",
  isAi: true,
  isCypherBoss: true,
  maxHealth: 1000,
};

const seed = async () => {
  const db = await getTestDatabase();
  await db.insert(village).values([
    { id: "a", name: "a", sector: 100, kageId: "ka" },
    { id: "b", name: "b", sector: 200, kageId: "kb" },
  ]);
  await insertUsers([
    { userId: "hero", villageId: "a" },
    { userId: "hero2", villageId: "a" },
    { userId: "foe", villageId: "b" },
  ]);
  await db.insert(sector).values([
    { sector: 201, villageId: "b" },
    { sector: 202, villageId: "b" },
  ]);
  await db.insert(war).values({
    id: "w",
    type: "VILLAGE_WAR",
    status: "ACTIVE",
    attackerVillageId: "a",
    defenderVillageId: "b",
    rules: { ...defaultWarRules, enabled: true },
    combatStartedAt: new Date(Date.now() - 3600000),
    objectiveState: {
      attackerEspionage: 100,
      defenderEspionage: 0,
      objectives: [
        {
          sector: 201,
          villageId: "b",
          hp: 350,
          maxHp: 5000,
          isReserve: false,
          destroyed: false,
        },
        {
          sector: 202,
          villageId: "b",
          hp: 350,
          maxHp: 5000,
          isReserve: true,
          destroyed: false,
        },
      ],
    },
  });
  return db;
};
const readWar = async () =>
  (await (await getTestDatabase()).query.war.findFirst({ where: eq(war.id, "w") }))!;

const seedUnrelatedWar = async () => {
  const db = await getTestDatabase();
  const first = await readWar();
  const other = {
    ...first,
    id: "other",
    attackerVillageId: "c",
    defenderVillageId: "d",
  };
  await db.insert(war).values(other);
  return [first, other];
};

describeWithDatabase("objective war atomic strategic actions", () => {
  beforeEach(async () => {
    await resetTables(
      battle,
      mpvpBattleUser,
      mpvpBattleQueue,
      warKill,
      questHistory,
      warActionReceipt,
      warCypherHunt,
      warCypherHuntParticipant,
      warCamp,
      warContribution,
      warAlly,
      warMercenary,
      warParticipant,
      war,
      sector,
      userData,
      village,
    );
    await seed();
  });
  it("records PvP outcomes once with strategic credit and exposes both contribution counters", async () => {
    const db = await getTestDatabase();
    const w = await readWar();
    const action = {
      id: "battle:hero:w",
      userId: "hero",
      sideVillageId: "a",
      damage: 10,
      kills: [
        {
          id: "kill",
          warId: "w",
          killerId: "hero",
          victimId: "foe",
          killerVillageId: "a",
          victimVillageId: "b",
          sector: 100,
          shrineHpChange: 0,
          townhallHpChange: 0,
        },
      ],
    };
    await Promise.all(
      Array.from({ length: 3 }, () => applyObjectiveWarAction(db, w, action)),
    );
    expect(await db.query.warKill.findMany()).toHaveLength(1);
    const wars = callerForDatabase(warRouter, "hero", db);
    const field = await recordQueries(() =>
      wars.getObjectiveWarInfo({ warId: "w", isFieldView: true }),
    );
    expect(field.result?.contributions).toEqual([]);
    expect(field.result?.combatContributions).toEqual([]);
    expect(field.result?.dailyKills).toEqual({});
    expect(field.statements.join("\n")).not.toContain("`WarContribution`");
    expect(field.statements.join("\n")).not.toContain("`WarKill`");
    const info = await wars.getObjectiveWarInfo({ warId: "w" });
    expect(info?.contributions).toContainEqual(
      expect.objectContaining({ userId: "hero", damage: 10 }),
    );
    expect(info?.combatContributions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ userId: "hero", kills: 1, losses: 0 }),
        expect.objectContaining({ userId: "foe", kills: 0, losses: 1 }),
      ]),
    );
    await db
      .update(war)
      .set({ endedAt: new Date(), status: "DRAW" })
      .where(eq(war.id, "w"));
    expect(
      await applyObjectiveWarAction(db, w, {
        ...action,
        id: "late",
        kills: [{ ...action.kills[0]!, id: "late-kill" }],
      }),
    ).toBe(false);
    expect(await db.query.warKill.findMany()).toHaveLength(1);
  });
  it("returns one combat record per player across both roles, including missing accounts", async () => {
    const db = await getTestDatabase();
    const kill = {
      warId: "w",
      killerId: "hero",
      victimId: "foe",
      killerVillageId: "a",
      victimVillageId: "b",
    };
    await db.insert(warKill).values([
      { ...kill, id: "first" },
      { ...kill, id: "second" },
      { ...kill, id: "third", victimId: "removed" },
      {
        ...kill,
        id: "counter",
        killerId: "foe",
        victimId: "hero",
        killerVillageId: "b",
        victimVillageId: "a",
      },
      { ...kill, id: "elsewhere", warId: "other" },
    ]);
    expect(await selectWarCombatContributions(db, { warId: "w" })).toHaveLength(3);
    const info = await callerForDatabase(warRouter, "hero", db).getObjectiveWarInfo({
      warId: "w",
    });
    expect(info?.combatContributions).toMatchObject([
      { userId: "hero", kills: 3, losses: 1 },
      { userId: "foe", kills: 1, losses: 2 },
      { userId: "removed", username: "Unknown ninja", kills: 0, losses: 1 },
    ]);
  });
  it("deduplicates replay and credits enemy damage separately from actual recovery", async () => {
    const db = await getTestDatabase();
    await db
      .update(war)
      .set({ attackerWarHealth: 9998, defenderWarHealth: 8 })
      .where(eq(war.id, "w"));
    const w = await readWar();
    await Promise.all(
      Array.from({ length: 5 }, () =>
        applyObjectiveWarAction(db, w, {
          id: "same",
          userId: "hero",
          sideVillageId: "a",
          damage: 10,
          recovery: 7,
          espionage: 3,
        }),
      ),
    );
    const after = await readWar();
    expect(after.defenderWarHealth).toBe(0);
    expect(after.attackerWarHealth).toBe(10000);
    const row = (await db.query.warContribution.findFirst())!;
    expect(row.damage).toBe(8);
    expect(row.recovery).toBe(2);
  });
  it("destroys a shrine once across simultaneous eligible winners", async () => {
    const db = await getTestDatabase();
    const w = await readWar();
    await Promise.all(
      ["hero", "hero2"].map((userId) =>
        applyObjectiveWarAction(db, w, {
          id: userId,
          userId,
          sideVillageId: "a",
          objectiveIndex: 0,
          shrineDamage: 350,
        }),
      ),
    );
    const after = await readWar();
    expect(after.defenderWarHealth).toBe(8500);
    expect(after.objectiveState?.objectives[0]?.destroyed).toBe(true);
    // Destroyed ordinary objectives are removed for both sides, not handed to the captor.
    expect(
      await db.query.sector.findFirst({ where: eq(sector.sector, 201) }),
    ).toBeUndefined();
    const rows = await db.query.warContribution.findMany();
    expect(rows.reduce((n, r) => n + r.damage, 0)).toBe(1500);
  });
  it("keeps ownership and maintenance intact until the shrine is destroyed", async () => {
    const db = await getTestDatabase();
    const dueDate = new Date("2030-01-01T00:00:00.000Z");
    await db
      .update(sector)
      .set({ shrineLevel: 3, nextMaintainanceDueDate: dueDate })
      .where(eq(sector.sector, 201));
    const w = await readWar();
    await applyObjectiveWarAction(db, w, {
      id: "partial",
      userId: "hero",
      sideVillageId: "a",
      objectiveIndex: 0,
      shrineDamage: 100,
    });
    expect(await db.query.sector.findFirst({ where: eq(sector.sector, 201) })).toEqual(
      expect.objectContaining({
        villageId: "b",
        shrineLevel: 3,
        nextMaintainanceDueDate: dueDate,
      }),
    );
    expect((await readWar()).objectiveState?.objectives[0]).toMatchObject({
      hp: 250,
      destroyed: false,
    });
    await applyObjectiveWarAction(db, w, {
      id: "finish",
      userId: "hero",
      sideVillageId: "a",
      objectiveIndex: 0,
      shrineDamage: 350,
    });
    expect(
      await db.query.sector.findFirst({ where: eq(sector.sector, 201) }),
    ).toBeUndefined();
  });
  it("does not remove a rebuilt shrine when an old destruction is replayed", async () => {
    const db = await getTestDatabase();
    const w = await readWar();
    const action = {
      id: "destroy",
      userId: "hero",
      sideVillageId: "a",
      objectiveIndex: 0,
      shrineDamage: 350,
    };
    expect(await applyObjectiveWarAction(db, w, action)).toBe(true);
    await db.insert(sector).values({ sector: 201, villageId: "b", shrineLevel: 2 });
    expect(await applyObjectiveWarAction(db, w, action)).toBe(false);
    expect(await applyObjectiveWarAction(db, w, { ...action, id: "stale" })).toBe(
      false,
    );
    expect(
      await db.query.sector.findFirst({ where: eq(sector.sector, 201) }),
    ).toMatchObject({ villageId: "b", shrineLevel: 2 });
    expect((await readWar()).defenderWarHealth).toBe(8500);
  });
  it("cleans up old destroyed ownership while retaining standing and reserve shrines", async () => {
    const db = await getTestDatabase();
    await db.insert(sector).values([
      { sector: 501, villageId: "a", shrineLevel: 0 },
      { sector: 502, villageId: "b", shrineLevel: 3 },
      { sector: 100, villageId: "a", shrineLevel: 0 },
      { sector: 227, villageId: "b", shrineLevel: 0 },
    ]);
    const migration = readFileSync(
      new URL(
        "../../../drizzle/migrations/0104_remove_destroyed_war_shrines.sql",
        import.meta.url,
      ),
      "utf8",
    );
    await runRawSql(migration);
    await runRawSql(migration);
    const remaining = await db.query.sector.findMany();
    expect(remaining.map((s) => s.sector).sort((a, b) => a - b)).toEqual([
      100, 201, 202, 227, 502,
    ]);
    expect(remaining.find((s) => s.sector === 502)?.shrineLevel).toBe(3);
  });
  it("locks a reserve shrine's boosts for seven days without transferring it", async () => {
    const db = await getTestDatabase();
    await applyObjectiveWarAction(db, await readWar(), {
      id: "reserve",
      userId: "hero",
      sideVillageId: "a",
      objectiveIndex: 1,
      shrineDamage: 350,
    });
    const row = (await db.query.sector.findFirst({ where: eq(sector.sector, 202) }))!;
    expect(row.villageId).toBe("b");
    expect(row.shrineLevel).toBe(1);
    expect(row.boostLockedUntil!.getTime() - Date.now()).toBeGreaterThan(
      6.9 * 86400000,
    );
  });
  it("guards hidden objectives and the combat notice boundary", async () => {
    const db = await getTestDatabase();
    await db
      .update(war)
      .set({ combatStartedAt: new Date(Date.now() + 100000) })
      .where(eq(war.id, "w"));
    expect(
      await applyObjectiveWarAction(db, await readWar(), {
        id: "notice",
        userId: "hero",
        sideVillageId: "a",
        damage: 10,
      }),
    ).toBe(false);
    expect(
      await applyObjectiveWarAction(db, await readWar(), {
        id: "spy",
        userId: "foe",
        sideVillageId: "b",
        espionage: 3,
      }),
    ).toBe(false);
    expect(
      await applyObjectiveWarAction(db, await readWar(), {
        id: "sabotage",
        userId: "hero",
        sideVillageId: "a",
        objectiveIndex: 0,
        shrineDamage: 350,
      }),
    ).toBe(false);
    expect((await readWar()).objectiveState?.defenderEspionage).toBe(0);
  });
  it("caps espionage while concurrent missions complete", async () => {
    const db = await getTestDatabase();
    const w = await readWar();
    await Promise.all(
      ["one", "two", "three"].map((id) =>
        applyObjectiveWarAction(db, w, {
          id,
          userId: "foe",
          sideVillageId: "b",
          espionage: 60,
        }),
      ),
    );
    expect((await readWar()).objectiveState?.defenderEspionage).toBe(100);
  });
  it("does not credit ended wars", async () => {
    const db = await getTestDatabase();
    const w = await readWar();
    await db
      .update(war)
      .set({ endedAt: new Date(), status: "DRAW" })
      .where(eq(war.id, "w"));
    expect(
      await applyObjectiveWarAction(db, w, {
        id: "late",
        userId: "hero",
        sideVillageId: "a",
        damage: 10,
      }),
    ).toBe(false);
    expect((await readWar()).defenderWarHealth).toBe(10000);
  });
  it("applies daily decay once with a timestamp CAS and does not drain treasury", async () => {
    const db = await getTestDatabase();
    await db
      .update(war)
      .set({
        combatStartedAt: new Date(Date.now() - 3 * 86400000),
        lastTokenReductionAt: new Date(Date.now() - 2.1 * 86400000),
      })
      .where(eq(war.id, "w"));
    const w = await readWar();
    await Promise.all([applyObjectiveWarDecay(db, w), applyObjectiveWarDecay(db, w)]);
    expect((await readWar()).attackerWarHealth).toBe(9400);
  });
  it("resumes the remaining immunity exposure after a long battle", async () => {
    const db = await getTestDatabase();
    const now = Date.now();
    await db
      .update(userData)
      .set({
        bracketImmunityPausedAt: new Date(now - 3600000),
        bracketImmunityLiftedUntil: new Date(now - 1800000),
      })
      .where(eq(userData.userId, "hero"));
    await db
      .update(userData)
      .set({
        bracketImmunityLiftedUntil: resumeBracketImmunitySql(),
        bracketImmunityPausedAt: null,
      })
      .where(eq(userData.userId, "hero"));
    const u = (await db.query.userData.findFirst({
      where: eq(userData.userId, "hero"),
    }))!;
    expect(u.bracketImmunityLiftedUntil.getTime() - Date.now()).toBeGreaterThan(
      1790000,
    );
    expect(u.bracketImmunityPausedAt).toBeNull();
  });
  it("returns restored immunity when recovering an orphaned battle", async () => {
    const db = await getTestDatabase();
    const now = Date.now();
    await db
      .update(userData)
      .set({
        status: "BATTLE",
        battleId: null,
        bracketImmunityPausedAt: new Date(now - 3600000),
        bracketImmunityLiftedUntil: new Date(now - 1800000),
      })
      .where(eq(userData.userId, "hero"));
    const { user } = await fetchUpdatedUser({ client: db, userId: "hero" });
    if (!user) throw new Error("Missing recovered user");
    expect(user.status).toBe("AWAKE");
    expect(user.bracketImmunityPausedAt).toBeNull();
    expect(user.bracketImmunityLiftedUntil.getTime() - Date.now()).toBeGreaterThan(
      1790000,
    );
  });

  it("converts all points exactly once under simultaneous claims", async () => {
    const db = await getTestDatabase();
    await db
      .update(war)
      .set({ endedAt: new Date(), status: "DRAW" })
      .where(eq(war.id, "w"));
    await db
      .insert(warContribution)
      .values({ warId: "w", userId: "hero", damage: 150 });
    const before = (await db.query.userData.findFirst({
      where: eq(userData.userId, "hero"),
    }))!;
    const caller = callerForDatabase(warRouter, "hero", db);
    const results = await Promise.all([
      caller.convertWarPoints({ warId: "w" }),
      caller.convertWarPoints({ warId: "w" }),
    ]);
    expect(results.filter((r) => r.success)).toHaveLength(1);
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "hero") }))!
        .villagePrestige,
    ).toBe(before.villagePrestige + 1500);
  });
  it("expires claims while retaining historical damage", async () => {
    const db = await getTestDatabase();
    await db
      .update(war)
      .set({ endedAt: new Date(Date.now() - 4 * 86400000), status: "DRAW" })
      .where(eq(war.id, "w"));
    await db.insert(warContribution).values({ warId: "w", userId: "hero", damage: 20 });
    await expireWarPoints(db);
    const row = (await db.query.warContribution.findFirst())!;
    expect(row.damage).toBe(20);
    expect(row.expiredAt).not.toBeNull();
    expect(
      (await callerForDatabase(warRouter, "hero", db).convertWarPoints({ warId: "w" }))
        .success,
    ).toBe(false);
  });
  it("resolves camps once and gives no damage to tied camps", async () => {
    const db = await getTestDatabase();
    const w = { ...(await readWar()), warAllies: [] };
    await db.insert(warCamp).values({
      id: "camp",
      warId: "w",
      sector: 201,
      guardianId: "ai",
      startsAt: new Date(Date.now() - 3600000),
      endsAt: new Date(Date.now() - 1000),
      attackerScore: 20,
      defenderScore: 10,
    });
    await Promise.all([syncWarCamps(db, [w]), syncWarCamps(db, [w])]);
    expect((await readWar()).defenderWarHealth).toBe(9700);
    await db.insert(warCamp).values({
      id: "tie",
      warId: "w",
      sector: 201,
      guardianId: "ai",
      startsAt: new Date(Date.now() - 3600000),
      endsAt: new Date(Date.now() - 1000),
      attackerScore: 20,
      defenderScore: 20,
    });
    await syncWarCamps(db, [w]);
    expect((await readWar()).defenderWarHealth).toBe(9700);
  });
  it("credits ordinary PvP at a hidden objective without damaging its shrine", async () => {
    const db = await getTestDatabase();
    await db
      .update(war)
      .set({
        objectiveState: { ...(await readWar()).objectiveState!, attackerEspionage: 0 },
      })
      .where(eq(war.id, "w"));
    await applyObjectiveWarAction(db, await readWar(), {
      id: "hidden-kill",
      userId: "hero",
      sideVillageId: "a",
      damage: 10,
      recovery: 7,
      espionage: 3,
      objectiveIndex: 0,
      shrineDamage: 350,
    });
    const after = await readWar();
    expect(after.defenderWarHealth).toBe(9990);
    expect(after.objectiveState!.attackerEspionage).toBe(3);
    expect(after.objectiveState!.objectives[0]!.hp).toBe(350);
  });
  it("keeps ordinary PvP credit after the preloaded objective was destroyed", async () => {
    const db = await getTestDatabase();
    const w = await readWar();
    await applyObjectiveWarAction(db, w, {
      id: "capture",
      userId: "hero",
      sideVillageId: "a",
      objectiveIndex: 0,
      shrineDamage: 350,
    });
    await applyObjectiveWarAction(db, w, {
      id: "later-kill",
      userId: "hero2",
      sideVillageId: "a",
      damage: 10,
      objectiveIndex: 0,
      shrineDamage: 350,
    });
    expect((await readWar()).defenderWarHealth).toBe(8490);
  });
  it("does not accept a stale ally roster after withdrawal", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ villageId: "ally" })
      .where(eq(userData.userId, "hero"));
    expect(
      await applyObjectiveWarAction(db, await readWar(), {
        id: "withdrawn",
        userId: "hero",
        sideVillageId: "a",
        damage: 40,
      }),
    ).toBe(false);
    expect((await readWar()).defenderWarHealth).toBe(10000);
  });
  it("scores camp victories without creating synthetic personal points", async () => {
    const db = await getTestDatabase();
    await db.insert(warCamp).values({
      id: "open",
      warId: "w",
      sector: 201,
      guardianId: "ai",
      startsAt: new Date(Date.now() - 10000),
      endsAt: new Date(Date.now() + 10000),
    });
    const camp = (await db.query.warCamp.findFirst({ where: eq(warCamp.id, "open") }))!;
    await applyObjectiveWarAction(db, await readWar(), {
      id: "camp-win",
      userId: "hero",
      sideVillageId: "a",
      camp,
    });
    expect(
      (await db.query.warCamp.findFirst({ where: eq(warCamp.id, "open") }))!
        .attackerScore,
    ).toBe(10);
    expect((await db.query.warContribution.findFirst())!.damage).toBe(0);
  });
  it("applies overdue decay through the seventh day", async () => {
    const db = await getTestDatabase();
    const start = new Date(Date.now() - 8 * 86400000);
    await db
      .update(war)
      .set({ combatStartedAt: start, lastTokenReductionAt: start })
      .where(eq(war.id, "w"));
    await applyObjectiveWarDecay(db, await readWar());
    expect((await readWar()).attackerWarHealth).toBe(7900);
  });
  it("settles a camp that closed before the war deadline even when the scheduler is late", async () => {
    const db = await getTestDatabase();
    await db
      .update(war)
      .set({ combatStartedAt: new Date(Date.now() - 8 * 86400000) })
      .where(eq(war.id, "w"));
    await db.insert(warCamp).values({
      id: "late",
      warId: "w",
      sector: 201,
      guardianId: "ai",
      startsAt: new Date(Date.now() - 2 * 86400000),
      endsAt: new Date(Date.now() - 1.5 * 86400000),
      attackerScore: 10,
    });
    await syncWarCamps(db, [await readWar()]);
    expect((await readWar()).defenderWarHealth).toBe(9700);
  });

  it("clamps overshooting shrine damage rather than underflowing JSON health", async () => {
    const db = await getTestDatabase();
    expect(
      await applyObjectiveWarAction(db, await readWar(), {
        id: "overshoot",
        userId: "hero",
        sideVillageId: "a",
        objectiveIndex: 0,
        shrineDamage: 1000,
      }),
    ).toBe(true);
    expect((await readWar()).objectiveState!.objectives[0]!.hp).toBe(0);
    expect((await readWar()).defenderWarHealth).toBe(8500);
  });

  it("rejects shrine credit after sector ownership changes while preserving PvP credit", async () => {
    const db = await getTestDatabase();
    const w = await readWar();
    await db.update(sector).set({ villageId: "third" }).where(eq(sector.sector, 201));
    expect(
      await applyObjectiveWarAction(db, w, {
        id: "lost-shrine",
        userId: "hero",
        sideVillageId: "a",
        objectiveIndex: 0,
        shrineDamage: 350,
      }),
    ).toBe(false);
    expect(
      await applyObjectiveWarAction(db, w, {
        id: "ordinary-kill",
        userId: "hero",
        sideVillageId: "a",
        damage: 10,
        objectiveIndex: 0,
        shrineDamage: 350,
      }),
    ).toBe(true);
    const after = await readWar();
    expect(after.defenderWarHealth).toBe(9990);
    expect(after.objectiveState!.objectives[0]!.hp).toBe(350);
  });

  it.each([22, 24])("settles the hour %i camp before daily decay", async (hour) => {
    const db = await getTestDatabase();
    const start = new Date(Date.now() - 24.5 * 3600000);
    await db
      .update(war)
      .set({
        combatStartedAt: start,
        lastTokenReductionAt: start,
        attackerWarHealth: 200,
        defenderWarHealth: 250,
      })
      .where(eq(war.id, "w"));
    await db.insert(warCamp).values({
      id: "first-victory",
      warId: "w",
      sector: 201,
      guardianId: "ai",
      startsAt: new Date(start.getTime() + 21 * 3600000),
      endsAt: new Date(start.getTime() + hour * 3600000),
      attackerScore: 10,
    });
    await insertUsers([campGuardian]);
    await syncWarCamps(db, [await readWar()]);
    expect(await db.query.warCamp.findMany()).toHaveLength(1);
    const after = await readWar();
    expect(after.attackerWarHealth).toBe(200);
    expect(after.defenderWarHealth).toBe(0);
  });
  it("stops overdue decay at the first terminal day", async () => {
    const db = await getTestDatabase();
    const start = new Date(Date.now() - 6 * 86400000);
    await db
      .update(war)
      .set({
        combatStartedAt: start,
        lastTokenReductionAt: start,
        attackerWarHealth: 1000,
        defenderWarHealth: 1300,
      })
      .where(eq(war.id, "w"));
    await applyObjectiveWarDecay(db, await readWar());
    const after = await readWar();
    expect(after.attackerWarHealth).toBe(0);
    expect(after.defenderWarHealth).toBe(100);
  });
  it("keeps both events out of village home sectors", async () => {
    const db = await getTestDatabase();
    await db.delete(sector);
    await db.insert(sector).values([
      { sector: 100, villageId: "a" },
      { sector: 200, villageId: "b" },
    ]);
    await insertUsers([campGuardian, cypherBoss]);
    const w = await readWar();
    await syncWarCamps(db, [w], w.combatStartedAt!);
    expect(await db.query.warCamp.findMany()).toHaveLength(0);
    expect(await db.query.warCypherHunt.findMany()).toHaveLength(0);
  });
  it("opens another camp when the next hunt has no eligible boss", async () => {
    const db = await getTestDatabase();
    await db.insert(sector).values({ sector: 203, villageId: "b" });
    await insertUsers([campGuardian]);
    const w = await readWar();
    const start = w.combatStartedAt!;
    await syncWarCamps(db, [w], start);
    const dueAt = new Date(start.getTime() + 5 * 3600000);
    await syncWarCamps(db, [w], dueAt);
    expect(await db.query.warCamp.findMany()).toHaveLength(2);
    expect(
      await db.query.warCamp.findFirst({ where: eq(warCamp.startsAt, dueAt) }),
    ).toMatchObject({
      guardianId: campGuardian.userId,
      endsAt: new Date(start.getTime() + 6 * 3600000),
    });
    expect(await db.query.warCypherHunt.findMany()).toHaveLength(0);
  });
  it("uses the frozen camp interval and event durations even when ticks arrive late", async () => {
    const db = await getTestDatabase();
    await db.insert(sector).values({ sector: 203, villageId: "b" });
    await insertUsers([campGuardian, cypherBoss]);
    await db
      .update(war)
      .set({
        rules: {
          ...defaultWarRules,
          enabled: true,
          campIntervalHours: 6,
          campDurationHours: 2,
          cypherHuntDurationHours: 3,
        },
      })
      .where(eq(war.id, "w"));
    const w = await readWar();
    const atHour = (hours: number) =>
      new Date(w.combatStartedAt!.getTime() + hours * 3600000);
    await syncWarCamps(db, [w], atHour(1.5));
    expect(await db.query.warCamp.findMany()).toMatchObject([
      { startsAt: atHour(0), endsAt: atHour(2), guardianId: campGuardian.userId },
    ]);
    await syncWarCamps(db, [w], atHour(7.5));
    expect(await db.query.warCypherHunt.findMany()).toHaveLength(0);
    await syncWarCamps(db, [w], atHour(8.5));
    expect(await db.query.warCypherHunt.findMany()).toMatchObject([
      {
        startsAt: atHour(8),
        endsAt: atHour(11),
        attackerBossId: cypherBoss.userId,
        defenderBossId: cypherBoss.userId,
        attackerBossMaxHealth: cypherBoss.maxHealth,
        defenderBossMaxHealth: cypherBoss.maxHealth,
        attackerBossCurrentHealth: cypherBoss.maxHealth,
        defenderBossCurrentHealth: cypherBoss.maxHealth,
      },
    ]);
  });
  it.each(["camp", "hunt"])(
    "skips a %s if another war claims its sector with the opposite event during scheduling",
    async (event) => {
      const db = await getTestDatabase();
      const wars = await seedUnrelatedWar();
      const startsAt = wars[0]!.combatStartedAt!;
      const window = {
        id: "race",
        warId: "other",
        startsAt,
        endsAt: new Date(startsAt.getTime() + 3600000),
      };
      // Only sectors 202 and 203 are eligible, so a hunt always overlaps the camp.
      await db.insert(sector).values({ sector: 203, villageId: "b" });
      const isCamp = event === "camp";
      await insertUsers([isCamp ? campGuardian : cypherBoss]);
      const racing = beforeStatements(db, isCamp ? warCamp : warCypherHunt, [
        () =>
          isCamp
            ? db
                .insert(warCypherHunt)
                .values({ ...window, attackerSector: 202, defenderSector: 203 })
            : db.insert(warCamp).values({ ...window, sector: 202, guardianId: "ai" }),
      ]);
      await syncWarCamps(racing, [wars[0]!], startsAt);
      expect(await db.query.warCamp.findMany()).toHaveLength(isCamp ? 0 : 1);
      expect(await db.query.warCypherHunt.findMany()).toHaveLength(isCamp ? 1 : 0);
    },
  );
  it("keeps a fallback camp out of another war's sector across scheduler ticks", async () => {
    const db = await getTestDatabase();
    // Keep both camps open when admission checks MySQL's clock.
    const halfCampMs = (defaultWarRules.campDurationHours * 3600000) / 2;
    await db
      .update(war)
      .set({ combatStartedAt: new Date(Date.now() - halfCampMs) })
      .where(eq(war.id, "w"));
    const wars = await seedUnrelatedWar();
    await insertUsers([campGuardian]);

    // Only 202 is eligible. A second camp here would deny entry to both wars.
    await syncWarCamps(db, wars);
    await syncWarCamps(db, wars);
    const hero = { userId: "hero", villageId: "a", sector: 100 };
    expect(await canEnterWarCampSector(db, hero, 202)).toBe(true);
    expect(await db.query.warCamp.findMany()).toHaveLength(1);

    await db.insert(sector).values({ sector: 203, villageId: "b" });
    await syncWarCamps(db, wars);
    expect((await db.query.warCamp.findMany()).map((c) => c.sector).sort()).toEqual([
      202, 203,
    ]);
    expect(await canEnterWarCampSector(db, hero, 203)).toBe(false);
  });
  it("reserves both hidden Cypher sectors until the hunt closes", async () => {
    const db = await getTestDatabase();
    const wars = await seedUnrelatedWar();
    await db.insert(sector).values({ sector: 203, villageId: "b" });
    await insertUsers([cypherBoss]);

    // A concurrent scheduler assigns these same two sectors to the other war first.
    const racing = beforeStatements(db, warCypherHunt, [
      () => syncWarCamps(db, [...wars].reverse()),
    ]);
    await syncWarCamps(racing, wars);
    expect((await db.query.warCypherHunt.findMany()).map((hunt) => hunt.warId)).toEqual(
      ["other"],
    );
    await insertUsers([campGuardian]);
    await syncWarCamps(db, wars);
    expect(await db.query.warCamp.findMany()).toHaveLength(0);

    await db.update(warCypherHunt).set({ resolvedAt: new Date() });
    await syncWarCamps(db, wars);
    expect(await db.query.warCamp.findMany()).toHaveLength(1);
  });
  it("alternates War Camp and Cypher Hunt 4 hours after close, applies PvP progress/enemy boss healing, and resolves first-to-claim boss kills", async () => {
    const db = await getTestDatabase();
    const start = new Date(Date.now() - 20 * 3600000);
    await db
      .update(war)
      .set({ combatStartedAt: start, lastTokenReductionAt: start })
      .where(eq(war.id, "w"));
    await db.insert(sector).values([
      { sector: 211, villageId: "a" },
      { sector: 212, villageId: "b" },
    ]);
    await insertUsers([campGuardian, cypherBoss]);
    await db.insert(warCamp).values([
      {
        id: "w:0",
        warId: "w",
        sector: 201,
        guardianId: "camp-ai",
        startsAt: start,
        endsAt: new Date(start.getTime() + 3600000),
      },
      {
        id: "w:2",
        warId: "w",
        sector: 201,
        guardianId: "camp-ai",
        startsAt: new Date(start.getTime() + 6 * 3600000),
        endsAt: new Date(start.getTime() + 7 * 3600000),
        resolvedAt: new Date(start.getTime() + 7 * 3600000),
      },
    ]);

    const activeWar = await readWar();
    // Before 4 hours after the latest camp closed (7h + 4h = 11h), no new event opens.
    const idle = await recordQueries(() =>
      syncWarCamps(
        db,
        [activeWar],
        new Date(start.getTime() + 10 * 3600000 + 30 * 60000),
      ),
    );
    expect(idle.statements.join("\n")).not.toMatch(/from `(Sector|Village|UserData)`/i);
    expect(await db.query.warCamp.findMany()).toHaveLength(2);
    expect(await db.query.warCypherHunt.findMany()).toHaveLength(0);

    // 4 hours after the latest camp closed (11h), rotates to a Cypher Hunt with distinct non-village sectors.
    await syncWarCamps(
      db,
      [activeWar],
      new Date(start.getTime() + 11 * 3600000 + 15 * 60000),
    );
    const hunts = await db.query.warCypherHunt.findMany();
    expect(hunts).toHaveLength(1);
    const hunt = hunts[0]!;
    expect(hunt.id).toBe(`w:${start.getTime() + 11 * 3600000}`);
    expect(hunt.startsAt.getTime()).toBe(start.getTime() + 11 * 3600000);
    expect(hunt.endsAt.getTime()).toBe(start.getTime() + 12 * 3600000);
    expect(hunt.attackerSector).not.toBe(hunt.defenderSector);
    expect([100, 200]).not.toContain(hunt.attackerSector);
    expect([100, 200]).not.toContain(hunt.defenderSector);

    // 4 hours after the Cypher Hunt closed (12h + 4h = 16h), rotates back to a War Camp without colliding with prior "w:2".
    await syncWarCamps(
      db,
      [activeWar],
      new Date(start.getTime() + 16 * 3600000 + 15 * 60000),
    );
    const camps = await db.query.warCamp.findMany();
    expect(camps).toHaveLength(3);
    const nextCamp = camps.find((c) => c.id === `w:${start.getTime() + 16 * 3600000}`);
    expect(nextCamp).toBeDefined();
    expect([100, 200]).not.toContain(nextCamp!.sector);

    // A long hunt can be won with more than a full rotation interval remaining.
    const liveStart = new Date(Date.now() - 60_000);
    const liveEnd = new Date(liveStart.getTime() + 6 * 3600000);
    await db.insert(warCypherHunt).values({
      id: "live-hunt",
      warId: "w",
      startsAt: liveStart,
      endsAt: liveEnd,
      attackerSector: 201,
      defenderSector: 202,
      attackerBossId: "cypher-ai",
      defenderBossId: "cypher-ai",
      attackerBossMaxHealth: 1000,
      attackerBossCurrentHealth: 1000,
      defenderBossMaxHealth: 1000,
      defenderBossCurrentHealth: 500,
      attackerProgress: 28,
      defenderProgress: 30,
      attackerDecryptedAt: null,
      defenderDecryptedAt: liveStart,
    });

    // Attacker PvP kill advances attacker encryption (28 -> 30) and heals defender's unveiled boss (+2% = +20 HP).
    await applyObjectiveWarAction(db, await readWar(), {
      id: "cypher-pvp-1",
      userId: "hero",
      sideVillageId: "a",
      damage: 10,
      cypherHuntId: "live-hunt",
      cypherProgress: 3,
      cypherEnemyBossHealPercent: 2,
    });
    const afterPvp = (await db.query.warCypherHunt.findFirst({
      where: eq(warCypherHunt.id, "live-hunt"),
    }))!;
    expect(afterPvp.attackerProgress).toBe(30);
    expect(afterPvp.defenderBossCurrentHealth).toBe(520);
    await insertUsers([{ userId: "ka", username: "kage", villageId: "a" }]);
    const kage = callerForDatabase(warRouter, "ka", db);
    expect(await kage.decryptCypherHunt({ huntId: "live-hunt" })).toMatchObject({
      success: true,
      sector: 201,
    });

    // Partial boss battle damage persists to defenderBossCurrentHealth without closing the hunt.
    const makeBossBattle = (id: string, initialBossHp: number, dealt: number) =>
      cypherRaid(
        id,
        "foe",
        {
          huntId: "live-hunt",
          warId: "w",
          sideVillageId: "b",
          isAttacker: false,
          initialBossHp,
        },
        dealt,
      );
    const partial = makeBossBattle("raid-1", 520, 200);
    await db.insert(battle).values(partial);
    const loss = { didWin: 0, friendsLeft: 0, targetsLeft: 1 } as CombatResult;
    expect((await updateBattle(db, loss, "foe", partial, 0))?.battleOver).toBe(true);
    const [afterPartial] = await selectWarCypherHuntForInitiateBattle(
      db,
      partial.extraState.cypherBoss!,
    );
    expect(afterPartial).toEqual({
      bossCurrentHealth: 320,
      bossMaxHealth: 1000,
      decryptedAt: liveStart,
      endsAt: liveEnd,
      resolvedAt: null,
    });

    // Finishing blow drops boss to 0 HP, claims 300 damage + 150 healing, and closes the hunt.
    await db
      .update(war)
      .set({ attackerWarHealth: 9000, defenderWarHealth: 9000 })
      .where(eq(war.id, "w"));
    const kill = makeBossBattle("raid-2", 320, 320);
    // Seven attackers leave remainders for both damage and healing.
    const allies = Array.from({ length: 6 }, (_, index) => `ally-${index}`);
    kill.usersState.push(...allies.map((id) => makeBattleUser(id, { isAi: false })));
    await db
      .insert(warContribution)
      .values({ warId: "w", userId: "foe", damage: 5, recovery: 8 });
    await db.insert(battle).values(kill);
    const win = { didWin: 1, friendsLeft: 0, targetsLeft: 0 } as CombatResult;
    const failing = inTransactions(db, (tx) => failStatements(tx, warContribution));
    await expect(updateBattle(failing, win, "foe", kill, 0)).rejects.toThrow(
      "Statement failed on purpose",
    );
    expect(
      await db.query.battle.findFirst({ where: eq(battle.id, kill.id) }),
    ).toBeDefined();
    expect(
      await db.query.warActionReceipt.findFirst({
        where: eq(warActionReceipt.id, `cypher-boss:${kill.id}`),
      }),
    ).toBeUndefined();
    expect(
      await db.query.warCypherHunt.findFirst({
        where: eq(warCypherHunt.id, "live-hunt"),
      }),
    ).toMatchObject({ defenderBossCurrentHealth: 320, resolvedAt: null });
    const payout = await recordQueries(() => updateBattle(db, win, "foe", kill, 0));
    expect(payout.result?.battleOver).toBe(true);
    expect(
      payout.statements.filter((query) => /insert into .WarContribution./i.test(query)),
    ).toHaveLength(1);
    expect(await updateBattle(db, win, "foe", kill, 0)).toBeNull();
    const shares = await db.query.warContribution.findMany();
    expect(shares.find((share) => share.userId === "foe")).toMatchObject({
      damage: 53,
      recovery: 32,
    });
    for (const id of allies)
      expect(shares.find((share) => share.userId === id)).toMatchObject({
        damage: 42,
        recovery: 21,
      });
    const afterKill = (await db.query.warCypherHunt.findFirst({
      where: eq(warCypherHunt.id, "live-hunt"),
    }))!;
    expect(afterKill.defenderBossCurrentHealth).toBe(0);
    expect(afterKill.winnerVillageId).toBe("b");
    expect(afterKill.resolvedAt).not.toBeNull();
    const late = makeBossBattle("late", 320, 320);
    await db.insert(battle).values(late);
    expect((await updateBattle(db, win, "foe", late, 0))?.battleOver).toBe(true);
    expect(
      await db.query.warActionReceipt.findFirst({
        where: eq(warActionReceipt.id, `cypher-boss:${late.id}`),
      }),
    ).toBeUndefined();
    const afterWar = await readWar();
    expect(afterWar.attackerWarHealth).toBe(8700);
    expect(afterWar.defenderWarHealth).toBe(9150);

    const dueAt =
      afterKill.resolvedAt!.getTime() + defaultWarRules.campIntervalHours * 3600000;
    await syncWarCamps(db, [afterWar], new Date(dueAt - 1));
    expect(await db.query.warCamp.findMany()).toHaveLength(3);
    await syncWarCamps(db, [afterWar], new Date(dueAt));
    expect(
      await db.query.warCamp.findFirst({ where: eq(warCamp.id, `w:${dueAt}`) }),
    ).toMatchObject({ startsAt: new Date(dueAt) });
  });

  it("preloads only the selected World War village's boss and rejects a missing side", async () => {
    const db = await getTestDatabase();
    const huntId = "hunt-1";
    const startsAt = new Date();
    const endsAt = new Date(Date.now() + 60000);
    await db.insert(warCypherHunt).values({ id: huntId, warId: "w", startsAt, endsAt });
    const boss = { huntId, sector: 201, bossId: "boss", bossMaxHealth: 900 };
    await db.insert(warCypherHuntParticipant).values([
      { ...boss, villageId: "a", bossCurrentHealth: 500 },
      { ...boss, villageId: "b", bossCurrentHealth: 200, decryptedAt: startsAt },
    ]);
    const load = (sideVillageId: string) =>
      selectWarCypherHuntForInitiateBattle(db, {
        huntId,
        warId: "w",
        sideVillageId,
        isAttacker: false,
        isWorldWar: true,
      });
    expect(await load("b")).toEqual([
      {
        bossCurrentHealth: 200,
        bossMaxHealth: 900,
        decryptedAt: startsAt,
        endsAt,
        resolvedAt: null,
      },
    ]);
    expect(await load("c")).toEqual([]);
  });

  it("admits only one simultaneous lobby at the per-side limit", async () => {
    const db = await getTestDatabase();
    await db.insert(warCypherHunt).values({
      id: "hunt-1",
      warId: "w",
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 60000),
    });
    const attempts = await Promise.all(
      ["first", "second"].map((id) =>
        retryOnDeadlock(() =>
          executeCreateCypherQueue(db, id, "hunt-1", "a", 201, 3, 1),
        ),
      ),
    );
    expect(attempts.map((result) => result.rowsAffected).sort()).toEqual([0, 1]);
    expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(1);
  });

  it("admits Cypher seats and lobbies only for a living side with a surviving rival", async () => {
    const db = await getTestDatabase();
    await db.update(war).set({ type: "WORLD_WAR" });
    await db.insert(village).values({ id: "c", name: "c", sector: 300, kageId: "kc" });
    await db.insert(warParticipant).values(
      ["a", "b", "c"].map((villageId) => ({
        id: villageId,
        warId: "w",
        villageId,
        warHealth: 100,
        warHealthMax: 100,
      })),
    );
    await db.insert(warCypherHunt).values({
      id: "hunt-1",
      warId: "w",
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 60000),
    });
    const create = (id: string, side: string) =>
      executeCreateCypherQueue(db, id, "hunt-1", side, 201, 3, 2);
    const join = (id: string, sideVillageId: string, userId: string) => {
      const cypher = { huntId: "hunt-1", sideVillageId, maxPlayers: 3 };
      return insertMpvpBattleUserForJoinRaidQueue(db, id, { userId }, cypher);
    };

    expect((await create("waiting", "a")).rowsAffected).toBe(1);
    await db
      .update(warParticipant)
      .set({ warHealth: 0, eliminatedAt: new Date() })
      .where(eq(warParticipant.villageId, "a"));
    expect((await join("waiting", "a", "hero")).rowsAffected).toBe(0);
    expect((await create("late", "a")).rowsAffected).toBe(0);
    expect((await create("rival", "b")).rowsAffected).toBe(1);
    expect((await join("rival", "b", "foe")).rowsAffected).toBe(1);
    await db.delete(village).where(eq(village.id, "c"));
    expect((await create("last", "b")).rowsAffected).toBe(0);
  });

  it("counts fighting teams and rejects late lobby and seat writes for closed hunts", async () => {
    const db = await getTestDatabase();
    await db.insert(warCypherHunt).values({
      id: "hunt-1",
      warId: "w",
      startsAt: new Date(Date.now() - 60000),
      endsAt: new Date(Date.now() + 60000),
    });
    const create = (id: string) =>
      executeCreateCypherQueue(db, id, "hunt-1", "a", 201, 3, 2);
    const cypher = { huntId: "hunt-1", sideVillageId: "a", maxPlayers: 3 };
    const join = (userId: string) =>
      insertMpvpBattleUserForJoinRaidQueue(db, "waiting", { userId }, cypher);
    expect((await create("playing")).rowsAffected).toBe(1);
    await db
      .update(mpvpBattleQueue)
      .set({ battleId: "battle" })
      .where(eq(mpvpBattleQueue.id, "playing"));
    expect((await create("waiting")).rowsAffected).toBe(1);
    expect((await create("overflow")).rowsAffected).toBe(0);
    expect((await join("hero")).rowsAffected).toBe(1);
    await db.delete(mpvpBattleQueue).where(eq(mpvpBattleQueue.id, "playing"));
    await db.update(warCypherHunt).set({ resolvedAt: new Date() });
    expect((await create("late")).rowsAffected).toBe(0);
    expect((await join("hero2")).rowsAffected).toBe(0);
    await db
      .update(userData)
      .set({ status: "QUEUED" })
      .where(eq(userData.userId, "hero"));
    await syncWarCamps(db, []);
    expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(0);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "hero") }),
    ).toMatchObject({ status: "AWAKE" });
    await db
      .update(warCypherHunt)
      .set({ resolvedAt: null, endsAt: new Date(Date.now() - 1000) });
    expect((await create("expired")).rowsAffected).toBe(0);
  });

  it("expires hunts together and clears stranded lobbies without closing live hunts", async () => {
    const db = await getTestDatabase();
    const startsAt = new Date(Date.now() - 120_000);
    const endsAt = new Date(Date.now() - 60_000);
    const hunts = [
      { id: "first", warId: "w", startsAt, endsAt },
      { id: "second", warId: "other", startsAt, endsAt },
      { id: "closed", warId: "ended", startsAt, endsAt, resolvedAt: endsAt },
      { id: "live", warId: "active", startsAt, endsAt: new Date(Date.now() + 60_000) },
    ];
    await db.insert(warCypherHunt).values(hunts);
    await db.insert(mpvpBattleQueue).values(
      hunts.map(({ id }) => ({
        id,
        battleType: "CYPHER_HUNT" as const,
        attackerEntityId: id,
        defenderEntityId: "a",
      })),
    );

    const { statements } = await recordQueries(() => syncWarCamps(db, []));
    expect(
      statements.filter((s) => /^\s*UPDATE `WarCypherHunt`/i.test(s)),
    ).toHaveLength(1);
    expect(
      statements.filter((s) => /^\s*DELETE `MpvpBattleQueue`/i.test(s)),
    ).toHaveLength(1);
    const saved = await db.query.warCypherHunt.findMany();
    const resolution = (id: string) => saved.find((hunt) => hunt.id === id)?.resolvedAt;
    expect(resolution("first")).toBeInstanceOf(Date);
    expect(resolution("second")).toBeInstanceOf(Date);
    expect(resolution("closed")).toEqual(endsAt);
    expect(resolution("live")).toBeNull();
    expect((await db.query.mpvpBattleQueue.findMany()).map((q) => q.id)).toEqual([
      "live",
    ]);
  });

  it("revisits expired hunts when a launch stalls and preserves admitted players", async () => {
    const db = await getTestDatabase();
    const past = new Date(Date.now() - RAID_CLAIMING_TIMEOUT_MS - 1000);
    await db.insert(warCypherHunt).values({
      id: "hunt",
      warId: "w",
      startsAt: past,
      endsAt: new Date(Date.now() - 1000),
    });
    const players = ["hero", "hero2"];
    await db
      .update(userData)
      .set({ status: "QUEUED" })
      .where(eq(userData.userId, "hero"));
    await db
      .update(userData)
      .set({ status: "BATTLE", battleId: "admitted" })
      .where(eq(userData.userId, "hero2"));
    await db.insert(mpvpBattleQueue).values(
      players.map((id) => ({
        id,
        battleType: "CYPHER_HUNT" as const,
        attackerEntityId: "hunt",
        defenderEntityId: "a",
        battleId: createBattleClaimId(id),
        createdAt: past,
        raidClaimedAt: new Date(),
      })),
    );
    await db.insert(mpvpBattleUser).values(
      players.map((id) => ({
        id,
        clanBattleId: id,
        userId: id,
        side: "ATTACKER" as const,
        slot: 0,
      })),
    );

    await syncWarCamps(db, []);
    expect((await db.query.warCypherHunt.findFirst())?.resolvedAt).toBeInstanceOf(Date);
    expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(2);
    await db.update(mpvpBattleQueue).set({ raidClaimedAt: past });
    await syncWarCamps(db, []);
    expect((await db.query.mpvpBattleQueue.findMany()).map((q) => q.id)).toEqual([
      "hero2",
    ]);
    expect((await db.query.mpvpBattleUser.findMany()).map((m) => m.userId)).toEqual([
      "hero2",
    ]);
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "hero") }),
    ).toMatchObject({ status: "AWAKE", battleId: null });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "hero2") }),
    ).toMatchObject({ status: "BATTLE", battleId: "admitted" });
  });

  it("commits Cypher queue wake and deletions together while preserving claimed battles", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ status: "QUEUED", battleId: null })
      .where(eq(userData.userId, "hero"));
    await db
      .update(userData)
      .set({ status: "BATTLE", battleId: "claimed-battle" })
      .where(eq(userData.userId, "hero2"));
    await db.insert(mpvpBattleQueue).values([
      {
        id: "unclaimed-q",
        battleType: "CYPHER_HUNT",
        attackerEntityId: "hunt-1",
        defenderEntityId: "a",
        sector: 201,
        battleId: null,
      },
      {
        id: "claimed-q",
        battleType: "CYPHER_HUNT",
        attackerEntityId: "hunt-1",
        defenderEntityId: "a",
        sector: 201,
        battleId: "claimed-battle",
      },
    ]);
    await db.insert(mpvpBattleUser).values([
      {
        id: "seat-1",
        clanBattleId: "unclaimed-q",
        userId: "hero",
        side: "ATTACKER",
        slot: 0,
      },
      {
        id: "seat-2",
        clanBattleId: "claimed-q",
        userId: "hero2",
        side: "ATTACKER",
        slot: 0,
      },
    ]);

    const failing = inTransactions(db, (tx) =>
      interceptExecute(tx, async (query, run) => {
        if (!/^\s*DELETE\b/i.test(sqlText(query))) return run();
        expect(
          await tx.query.userData.findFirst({ where: eq(userData.userId, "hero") }),
        ).toMatchObject({ status: "AWAKE" });
        throw new Error("Queue deletion failed");
      }),
    );
    await expect(cleanupCypherHuntQueues(failing, "hunt-1")).rejects.toThrow(
      "Queue deletion failed",
    );
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "hero") }),
    ).toMatchObject({ status: "QUEUED" });
    expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(2);
    expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(2);

    await cleanupCypherHuntQueues(db, "hunt-1");
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "hero") }),
    ).toMatchObject({ status: "AWAKE" });
    expect(
      await db.query.userData.findFirst({ where: eq(userData.userId, "hero2") }),
    ).toMatchObject({ status: "BATTLE", battleId: "claimed-battle" });
    expect((await db.query.mpvpBattleQueue.findMany()).map((q) => q.id)).toEqual([
      "claimed-q",
    ]);
    expect((await db.query.mpvpBattleUser.findMany()).map((m) => m.id)).toEqual([
      "seat-2",
    ]);
  });
});
