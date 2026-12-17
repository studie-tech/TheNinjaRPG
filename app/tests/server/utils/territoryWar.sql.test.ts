import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as Sentry from "@sentry/nextjs";
import { eq } from "drizzle-orm";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import {
  battle,
  clan,
  mpvpBattleQueue,
  mpvpBattleUser,
  notification,
  sector,
  territoryWar,
  territoryWarReceipt,
  territoryWarScore,
  userData,
  village,
} from "@/drizzle/schema";
import { updateBattle } from "@/libs/combat/database";
import { calcBattleResult } from "@/libs/combat/settlement";
import type { CombatResult } from "@/libs/combat/types";
import type { DrizzleClient } from "@/server/db";
import * as announcementBroadcast from "@/server/utils/announcementBroadcast";
import {
  cleanupTerritoryWarTeams,
  resolveTerritoryWar,
  settleTerritoryWarCombat,
  syncTerritoryWars,
  territoryWarBoostWindowsSql,
} from "@/server/utils/territoryWar";
import { afterTasks } from "../../setup/after";
import { insertClans, insertUsers } from "../../setup/factories";
import {
  failStatements,
  inTransactions,
  withoutTransactions,
} from "../../setup/statements";
import { guardianVictory } from "../../setup/territoryWar";
import {
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../setup/testDatabase";

const now = () => new Date();
const eventRow = () => ({
  id: "event",
  predecessorId: "initial",
  sector: 100,
  guardianId: "guardian",
  startsAt: new Date(Date.now() - 10000),
  endsAt: new Date(Date.now() + 1800000),
});
const apply = async (fight: ReturnType<typeof guardianVictory>) => {
  const db = await getTestDatabase();
  return db.transaction((tx) =>
    settleTerritoryWarCombat(tx as unknown as DrizzleClient, fight),
  );
};
const pvpVictory = () => {
  const fight = guardianVictory();
  fight.battleType = "COMBAT";
  const victim = fight.usersState[1]!;
  victim.isAi = false;
  victim.villageId = "enemy";
  fight.extraState.territoryWar!.competitors[victim.userId] = {
    id: "village:enemy",
    name: "Enemy",
    villageId: "enemy",
    clanId: null,
  };
  return fight;
};

describeWithDatabase("Territory War atomic scoring and lifecycle", () => {
  beforeEach(async () => {
    await resetTables(
      battle,
      territoryWarReceipt,
      territoryWarScore,
      territoryWar,
      mpvpBattleUser,
      mpvpBattleQueue,
      notification,
      sector,
      clan,
      userData,
      village,
    );
    const db = await getTestDatabase();
    await db.insert(village).values([
      { id: "home", name: "Home", kageId: "chief", sector: 1, tokens: 10 },
      { id: "enemy", name: "Enemy", kageId: "chief-2", sector: 2, tokens: 20 },
      {
        id: VILLAGE_SYNDICATE_ID,
        name: "Syndicate",
        kageId: "outlaw-chief",
        sector: 3,
      },
      {
        id: "hideout",
        name: "Hideout",
        kageId: "faction-chief",
        sector: 4,
        type: "HIDEOUT",
      },
    ]);
    await insertUsers([
      { userId: "guardian", isAi: true, isWarCamp: true },
      ...[0, 1, 2].map((i) => ({
        userId: `player-${i}`,
        villageId: "home",
        status: "AWAKE" as const,
      })),
    ]);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("delivers team points once using only writes in combat settlement", async () => {
    const db = await getTestDatabase();
    await db.insert(territoryWar).values(eventRow());
    const result = await recordQueries(() => apply(guardianVictory(3)));
    expect(result.statements.some((statement) => /^select\b/i.test(statement))).toBe(
      false,
    );
    await apply(guardianVictory(3));
    expect((await db.query.territoryWarScore.findFirst())?.points).toBe(15);
    expect(await db.query.territoryWarReceipt.findMany()).toHaveLength(1);
  });

  it("serializes simultaneous finishers and grants the treasury and boost exactly once", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ unreadNotifications: 7 });
    await db.insert(territoryWar).values(eventRow());
    await db.insert(territoryWarScore).values(
      ["home", "enemy"].map((id) => ({
        warId: "event",
        competitorId: `village:${id}`,
        name: id,
        villageId: id,
        points: 395,
      })),
    );
    const enemy = guardianVictory(1, "enemy-battle");
    enemy.extraState.territoryWar!.competitors["player-0"] = {
      id: "village:enemy",
      name: "Enemy",
      villageId: "enemy",
      clanId: null,
    };
    const resolved = await Promise.all([apply(guardianVictory()), apply(enemy)]);
    // Only the winning claim returns the announcement; counters go out after its commit.
    const announcementIds = resolved.filter((id) => id !== undefined);
    expect(announcementIds).toHaveLength(1);
    expect(
      (await db.query.userData.findMany()).flatMap((row) => row.unreadNotificationIds),
    ).toEqual([]);
    await announcementBroadcast.broadcastAnnouncement(db, announcementIds[0]!);
    const scores = await db.query.territoryWarScore.findMany();
    expect(scores.filter((score) => score.rewarded)).toHaveLength(1);
    expect(scores.map((score) => score.points).sort()).toEqual([395, 400]);
    const balances = await db.query.village.findMany();
    expect(balances.reduce((total, row) => total + row.tokens, 0)).toBe(300030);
    expect(balances.filter((row) => row.territoryWarBoostUntil)).toHaveLength(1);
    expect(
      await db.transaction((tx) =>
        resolveTerritoryWar(tx as unknown as DrizzleClient, "event"),
      ),
    ).toEqual({ rowsAffected: 0, announcementId: undefined });
    expect(
      (await db.query.village.findMany()).reduce((total, row) => total + row.tokens, 0),
    ).toBe(300030);
    const announcements = await db.query.notification.findMany();
    expect(announcements).toHaveLength(1);
    const recipients = await db.query.userData.findMany();
    for (const recipient of recipients) {
      expect(recipient.unreadNotificationIds).toEqual(
        recipient.isAi ? [] : announcements.map((entry) => entry.id),
      );
    }
    expect(
      (
        await db
          .select({ unread: userData.unreadNotifications })
          .from(userData)
          .orderBy(userData.userId)
      ).map((user) => user.unread),
    ).toEqual([7, 8, 8, 8]);
  });

  it.each([
    { hasHideout: false, timeout: false },
    { hasHideout: true, timeout: false },
    { hasHideout: false, timeout: true },
    { hasHideout: true, timeout: true },
  ])(
    "pays an outlaw clan with hasHideout=$hasHideout at timeout=$timeout to the proper destination",
    async ({ hasHideout, timeout }) => {
      const db = await getTestDatabase();
      await insertClans([
        {
          id: "faction",
          name: "Faction",
          villageId: hasHideout ? "hideout" : VILLAGE_SYNDICATE_ID,
          leaderId: "founder",
          hasHideout,
          points: 17,
        },
      ]);
      await db.insert(territoryWar).values({
        ...eventRow(),
        ...(timeout ? { endsAt: new Date(Date.now() - 1) } : {}),
      });
      await db.insert(territoryWarScore).values({
        warId: "event",
        competitorId: "clan:faction",
        name: "Faction",
        clanId: "faction",
        points: timeout ? 25 : 395,
      });
      const fight = guardianVictory();
      fight.extraState.territoryWar!.competitors["player-0"] = {
        id: "clan:faction",
        name: "Faction",
        clanId: "faction",
        villageId: null,
      };
      if (timeout) await syncTerritoryWars(db);
      else await apply(fight);
      const faction = (await db.query.clan.findFirst())!;
      expect(faction.points).toBe(hasHideout ? 17 : 300017);
      expect(faction.territoryWarBoostUntil).not.toBeNull();
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "hideout") }))
          ?.tokens,
      ).toBe(hasHideout ? 300000 : 0);
    },
  );

  it("grants both tied target competitors in the atomic resolver", async () => {
    const db = await getTestDatabase();
    await db.insert(territoryWar).values(eventRow());
    await db.insert(territoryWarScore).values(
      ["home", "enemy"].map((id) => ({
        warId: "event",
        competitorId: `village:${id}`,
        name: id,
        villageId: id,
        points: 400,
      })),
    );
    await db.transaction((tx) =>
      resolveTerritoryWar(tx as unknown as DrizzleClient, "event"),
    );
    expect(
      (await db.query.territoryWarScore.findMany()).every((row) => row.rewarded),
    ).toBe(true);
  });

  it.each(["active", "expired"] as const)(
    "keeps active or unscored %s scheduler work outside a transaction",
    async (state) => {
      const db = await getTestDatabase();
      const event = {
        ...eventRow(),
        endsAt: new Date(Date.now() + (state === "active" ? 60000 : -1000)),
      };
      await db.insert(territoryWar).values(event);
      if (state === "active")
        await db.insert(territoryWarScore).values({
          warId: event.id,
          competitorId: "village:home",
          name: "Home",
          villageId: "home",
          points: 399,
        });
      await syncTerritoryWars(
        withoutTransactions(db, "Expiry needs only its guarded UPDATE"),
      );
      expect((await db.query.territoryWar.findFirst())?.resolvedAt).toEqual(
        state === "expired" ? event.endsAt : null,
      );
      expect((await db.query.territoryWarScore.findFirst())?.rewarded ?? false).toBe(
        false,
      );
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "home") }))?.tokens,
      ).toBe(10);
      expect(await db.query.notification.findMany()).toHaveLength(0);
    },
  );

  it.each([false, true])(
    "rewards only the positive timeout leaders, including tied=%s",
    async (tied) => {
      const db = await getTestDatabase();
      const event = { ...eventRow(), endsAt: new Date(Date.now() - 1000) };
      await db.insert(territoryWar).values(event);
      await db.insert(territoryWarScore).values([
        {
          warId: event.id,
          competitorId: "village:home",
          name: "Home",
          villageId: "home",
          points: 12,
        },
        {
          warId: event.id,
          competitorId: "village:enemy",
          name: "Enemy",
          villageId: "enemy",
          points: tied ? 12 : 7,
        },
      ]);
      await Promise.all([syncTerritoryWars(db), syncTerritoryWars(db)]);
      await syncTerritoryWars(db);
      expect((await db.query.territoryWar.findFirst())?.resolvedAt).toEqual(
        event.endsAt,
      );
      const scores = await db.query.territoryWarScore.findMany();
      expect(scores.filter((row) => row.rewarded)).toHaveLength(tied ? 2 : 1);
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "home") }))?.tokens,
      ).toBe(300010);
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "enemy") }))?.tokens,
      ).toBe(tied ? 300020 : 20);
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "home") }))
          ?.territoryWarBoostUntil,
      ).toEqual(new Date(event.endsAt.getTime() + 3600000));
      expect(await db.query.notification.findMany()).toHaveLength(1);
    },
  );

  it.each([{ label: "announcement", table: notification }])(
    "rolls timeout rewards back when $label fails and allows retry",
    async ({ table }) => {
      const db = await getTestDatabase();
      const event = { ...eventRow(), endsAt: new Date(Date.now() - 1000) };
      await db.insert(territoryWar).values(event);
      await db.insert(territoryWarScore).values({
        warId: event.id,
        competitorId: "village:home",
        name: "Home",
        villageId: "home",
        points: 12,
      });
      const failing = inTransactions(db, (tx) => failStatements(tx, table));
      await expect(syncTerritoryWars(failing)).rejects.toThrow(
        "Statement failed on purpose",
      );
      expect((await db.query.territoryWar.findFirst())?.resolvedAt).toBeNull();
      expect((await db.query.territoryWarScore.findFirst())?.rewarded).toBe(false);
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "home") }))?.tokens,
      ).toBe(10);
      expect(await db.query.notification.findMany()).toHaveLength(0);
      await syncTerritoryWars(db);
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "home") }))?.tokens,
      ).toBe(300010);
      expect(await db.query.notification.findMany()).toHaveLength(1);
    },
  );

  it.each([
    { initial: 0, order: "score-first" },
    { initial: 0, order: "expiry-first" },
    { initial: 0, order: "concurrent" },
    { initial: 395, order: "score-first" },
    { initial: 395, order: "expiry-first" },
    { initial: 395, order: "concurrent" },
  ])(
    "preserves the event claim when scoring races expiry: $order from $initial points",
    async ({ initial, order }) => {
      const db = await getTestDatabase();
      const event = eventRow();
      await db.insert(territoryWar).values(event);
      if (initial)
        await db.insert(territoryWarScore).values({
          warId: event.id,
          competitorId: "village:home",
          name: "Home",
          villageId: "home",
          points: initial,
        });
      const scoreAt = new Date(event.endsAt.getTime() - 1);
      const score = () =>
        db.transaction((tx) =>
          settleTerritoryWarCombat(
            tx as unknown as DrizzleClient,
            guardianVictory(),
            scoreAt,
          ),
        );
      const expire = () => syncTerritoryWars(db, event.endsAt);
      if (order === "score-first") {
        await score();
        await expire();
      } else if (order === "expiry-first") {
        await expire();
        await score();
      } else await Promise.all([score(), expire()]);
      const saved = (await db.query.territoryWar.findFirst())!;
      const points = (await db.query.territoryWarScore.findFirst())?.points ?? 0;
      const scored = points === initial + 5;
      const finishedEarly = scored && initial > 0;
      if (order !== "concurrent") expect(scored).toBe(order === "score-first");
      expect(saved.resolvedAt).toEqual(finishedEarly ? scoreAt : event.endsAt);
      expect(points).toBe(scored ? initial + 5 : initial);
      expect((await db.query.territoryWarScore.findFirst())?.rewarded ?? false).toBe(
        points > 0,
      );
      expect(await db.query.territoryWarReceipt.findMany()).toHaveLength(
        scored ? 1 : 0,
      );
      expect(
        (await db.query.village.findFirst({ where: eq(village.id, "home") }))?.tokens,
      ).toBe(points > 0 ? 300010 : 10);
      expect(await db.query.notification.findMany()).toHaveLength(points > 0 ? 1 : 0);
    },
  );

  it.each(["wipe", "flee", "mutual knockout"] as const)(
    "claims scoreless guardian %s with one DELETE and no transaction",
    async (outcome) => {
      const db = await getTestDatabase();
      await db.insert(territoryWar).values(eventRow());
      const fight = guardianVictory();
      fight.usersState[0]!.curHealth = outcome === "flee" ? 100 : 0;
      fight.usersState[0]!.fledBattle = outcome === "flee";
      fight.usersState[1]!.curHealth = outcome === "mutual knockout" ? 0 : 100;
      await db.insert(battle).values(fight);
      const noTransaction = withoutTransactions(
        db,
        "Scoreless claim needs only its guarded DELETE",
      );
      const result = calcBattleResult(fight, "player-0", []);
      expect(result).not.toBeNull();
      const claimed = await recordQueries(() =>
        updateBattle(noTransaction, result, "player-0", fight, fight.version),
      );
      expect(claimed.result?.battleOver).toBe(true);
      expect(claimed.statements).toHaveLength(1);
      expect(claimed.statements[0]).toMatch(/^delete\b/i);
      expect(await db.query.battle.findFirst()).toBeUndefined();
      expect(await db.query.territoryWarReceipt.findMany()).toHaveLength(0);
      expect(await db.query.territoryWarScore.findMany()).toHaveLength(0);
    },
  );

  it("commits the terminal battle claim and team scoring together and releases unattended teammates", async () => {
    const db = await getTestDatabase();
    await db.insert(territoryWar).values(eventRow());
    const fight = guardianVictory(3);
    await db.insert(battle).values(fight);
    await db
      .update(userData)
      .set({ battleId: fight.id, status: "BATTLE" })
      .where(eq(userData.isAi, false));
    const result = { didWin: 1, friendsLeft: 2, targetsLeft: 0 } as CombatResult;
    const claimed = await updateBattle(db, result, "player-0", fight, fight.version);
    expect(claimed?.battleOver).toBe(true);
    await claimed?.finishBattle();
    expect(await db.query.battle.findFirst()).toBeUndefined();
    expect((await db.query.territoryWarScore.findFirst())?.points).toBe(15);
    expect(
      (await db.query.userData.findMany())
        .filter((user) => user.userId !== "guardian" && user.userId !== "player-0")
        .every((user) => user.status === "AWAKE" && user.battleId === null),
    ).toBe(true);
    expect(await updateBattle(db, result, "player-0", fight, fight.version)).toBeNull();
  });

  it.each([false, true])(
    "credits a PvP win before the opponent collects, including late collection=%s",
    async (late) => {
      const db = await getTestDatabase();
      await db.insert(territoryWar).values(eventRow());
      const fight = pvpVictory();
      await db.insert(battle).values(fight);
      const win = calcBattleResult(fight, "player-0", []);
      expect(win?.outcome).toBe("Won");
      expect(win?.targetsLeft).toBe(1);
      const claimed = await recordQueries(() =>
        updateBattle(db, win, "player-0", fight, 0),
      );
      expect(claimed.result?.battleOver).toBe(false);
      expect(claimed.statements.some((statement) => /^select\b/i.test(statement))).toBe(
        false,
      );
      const saved = (await db.query.battle.findFirst())!;
      expect(saved.usersState.map((user) => user.leftBattle)).toEqual([true, false]);
      expect((await db.query.territoryWarScore.findFirst())?.points).toBe(3);
      expect(await db.query.territoryWarReceipt.findMany()).toHaveLength(1);
      expect(await updateBattle(db, win, "player-0", fight, 0)).toBeNull();
      if (late)
        await db
          .update(territoryWar)
          .set({ endsAt: new Date(Date.now() - 1) })
          .where(eq(territoryWar.id, "event"));
      const loss = calcBattleResult(saved, "guardian", []);
      expect(loss?.outcome).toBe("Lost");
      const collected = await updateBattle(db, loss, "guardian", saved, saved.version);
      expect(collected?.battleOver).toBe(true);
      expect(await db.query.battle.findFirst()).toBeUndefined();
      expect((await db.query.territoryWarScore.findFirst())?.points).toBe(3);
      expect(await db.query.territoryWarReceipt.findMany()).toHaveLength(1);
    },
  );

  it("rejects a stale PvP claim and resolves first-to-target on the successful winner claim", async () => {
    const db = await getTestDatabase();
    await db.insert(territoryWar).values(eventRow());
    await db.insert(territoryWarScore).values({
      warId: "event",
      competitorId: "village:home",
      name: "Home",
      villageId: "home",
      points: 397,
    });
    const fight = pvpVictory();
    await db.insert(battle).values(fight);
    const win = calcBattleResult(fight, "player-0", []);
    expect(await updateBattle(db, win, "player-0", fight, -1)).toBeNull();
    expect((await db.query.territoryWarScore.findFirst())?.points).toBe(397);
    expect(await db.query.territoryWarReceipt.findMany()).toHaveLength(0);
    const claimed = await updateBattle(db, win, "player-0", fight, 0);
    expect(claimed?.battleOver).toBe(false);
    expect((await db.query.territoryWarScore.findFirst())?.points).toBe(400);
    expect((await db.query.territoryWarScore.findFirst())?.rewarded).toBe(true);
    expect((await db.query.territoryWar.findFirst())?.resolvedAt).not.toBeNull();
    expect(
      (await db.query.village.findFirst({ where: eq(village.id, "home") }))?.tokens,
    ).toBe(300010);
    const announcement = await db.query.notification.findFirst();
    expect(announcement).toBeDefined();
    // Outside a request scope, the fallback awaits broadcast delivery before returning.
    expect(
      (
        await db.query.userData.findMany({ orderBy: (row, { asc }) => asc(row.userId) })
      ).map((row) => row.unreadNotificationIds),
    ).toEqual([[], [announcement!.id], [announcement!.id], [announcement!.id]]);
  });

  it("defers the early-victory announcement broadcast past battle settlement in a request scope", async () => {
    const db = await getTestDatabase();
    await db.insert(territoryWar).values(eventRow());
    await db.insert(territoryWarScore).values({
      warId: "event",
      competitorId: "village:home",
      name: "Home",
      villageId: "home",
      points: 385,
    });
    const fight = guardianVictory(3);
    await db.insert(battle).values(fight);
    await db
      .update(userData)
      .set({ battleId: fight.id, status: "BATTLE" })
      .where(eq(userData.isAi, false));
    const result = { didWin: 1, friendsLeft: 2, targetsLeft: 0 } as CombatResult;
    const tasks: Array<() => unknown> = [];
    const claimed = await afterTasks.run(tasks, () =>
      updateBattle(db, result, "player-0", fight, fight.version),
    );
    expect(claimed?.battleOver).toBe(true);
    expect(tasks).toHaveLength(1);
    // Battle is deleted and victory committed, while the broadcast has not run yet.
    expect(await db.query.battle.findFirst()).toBeUndefined();
    expect((await db.query.territoryWar.findFirst())?.resolvedAt).not.toBeNull();
    expect(
      (await db.query.userData.findMany()).flatMap((row) => row.unreadNotificationIds),
    ).toEqual([]);
    // Teammate release runs without waiting on the all-player broadcast.
    await claimed?.finishBattle();
    expect(
      (await db.query.userData.findMany())
        .filter((user) => user.userId !== "guardian" && user.userId !== "player-0")
        .every((user) => user.status === "AWAKE" && user.battleId === null),
    ).toBe(true);
    for (const task of tasks) await task();
    const announcement = await db.query.notification.findFirst();
    expect(announcement).toBeDefined();
    expect(
      (
        await db.query.userData.findMany({ orderBy: (row, { asc }) => asc(row.userId) })
      ).map((row) => row.unreadNotificationIds),
    ).toEqual([[], [announcement!.id], [announcement!.id], [announcement!.id]]);
  });

  it("reports and flushes a failed deferred early-victory broadcast without rejecting", async () => {
    const db = await getTestDatabase();
    await db.insert(territoryWar).values(eventRow());
    await db.insert(territoryWarScore).values({
      warId: "event",
      competitorId: "village:home",
      name: "Home",
      villageId: "home",
      points: 397,
    });
    const fight = pvpVictory();
    await db.insert(battle).values(fight);
    const win = calcBattleResult(fight, "player-0", []);
    const failure = new Error("broadcast failed");
    vi.spyOn(announcementBroadcast, "broadcastAnnouncement").mockRejectedValue(failure);
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const capture = vi.spyOn(Sentry, "captureException").mockReturnValue("event-id");
    const flush = vi.spyOn(Sentry, "flush").mockResolvedValue(true);
    const tasks: Array<() => unknown> = [];
    const claimed = await afterTasks.run(tasks, () =>
      updateBattle(db, win, "player-0", fight, 0),
    );
    expect(claimed?.battleOver).toBe(false);
    expect(tasks).toHaveLength(1);
    await expect(Promise.resolve(tasks[0]!())).resolves.toBeUndefined();
    const announcement = await db.query.notification.findFirst();
    expect(consoleError).toHaveBeenCalledWith(failure);
    expect(capture).toHaveBeenCalledWith(failure, {
      extra: {
        message: "Territory War announcement not delivered",
        notificationId: announcement!.id,
      },
    });
    expect(flush).toHaveBeenCalledTimes(1);
  });

  it("opens and resolves without writing UserData inside a transaction, then broadcasts to players in batches", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ unreadNotifications: 7 });
    // Any UserData statement inside a transaction would hold its row locks until commit.
    const guarded = inTransactions(db, (tx) => failStatements(tx, userData));
    const startsAt = now();
    const opening = await recordQueries(() => syncTerritoryWars(guarded, startsAt));
    const event = await db.query.territoryWar.findFirst();
    expect(event).toBeDefined();
    await db.insert(territoryWarScore).values({
      warId: event!.id,
      competitorId: "village:home",
      name: "Home",
      villageId: "home",
      points: 12,
    });
    await syncTerritoryWars(guarded, new Date(event!.endsAt.getTime() + 1));
    expect((await db.query.territoryWar.findFirst())?.resolvedAt).toEqual(
      event!.endsAt,
    );
    const announcements = await db.query.notification.findMany({
      orderBy: (row, { asc }) => asc(row.id),
    });
    expect(announcements).toHaveLength(2);
    const recipients = await db.query.userData.findMany({
      orderBy: (row, { asc }) => asc(row.userId),
    });
    expect(
      recipients.map((row) => [row.unreadNotifications, row.unreadNotificationIds]),
    ).toEqual([
      [7, []],
      ...[0, 1, 2].map(() => [9, announcements.map((row) => row.id)]),
    ]);
    // The broadcast UPDATE names its recipients instead of scanning every player.
    const broadcasts = opening.statements.filter((statement) =>
      /^update `UserData` set `unreadNotifications`/i.test(statement),
    );
    expect(broadcasts).toHaveLength(1);
    expect(broadcasts[0]).toMatch(/`UserData`.`userId` in \(/i);
  });

  it("rolls score, receipts and rewards back together after a failed write", async () => {
    const db = await getTestDatabase();
    await db.insert(territoryWar).values(eventRow());
    await expect(
      db.transaction(async (tx) => {
        await settleTerritoryWarCombat(
          tx as unknown as DrizzleClient,
          guardianVictory(),
        );
        throw new Error("failed final write");
      }),
    ).rejects.toThrow("failed final write");
    expect(await db.query.territoryWarReceipt.findMany()).toHaveLength(0);
    expect(await db.query.territoryWarScore.findMany()).toHaveLength(0);
    await apply(guardianVictory());
    expect((await db.query.territoryWarScore.findFirst())?.points).toBe(5);
  });

  it("schedules one event on a neutral sector, expires it without rewards, and waits five hours after its end", async () => {
    const db = await getTestDatabase();
    await db.update(userData).set({ unreadNotifications: 7 });
    await db.insert(sector).values({ sector: 10, villageId: "home" });
    const startsAt = now();
    await Promise.all([
      syncTerritoryWars(db, startsAt),
      syncTerritoryWars(db, startsAt),
    ]);
    const events = await db.query.territoryWar.findMany();
    expect(events).toHaveLength(1);
    expect([1, 2, 3, 4, 10]).not.toContain(events[0]!.sector);
    expect(events[0]!.guardianId).toBe("guardian");
    expect(await db.query.notification.findMany()).toHaveLength(1);
    expect(
      (
        await db
          .select({ unread: userData.unreadNotifications })
          .from(userData)
          .orderBy(userData.userId)
      ).map((user) => user.unread),
    ).toEqual([7, 8, 8, 8]);
    const endsAt = events[0]!.endsAt;
    expect(endsAt.getTime() - startsAt.getTime()).toBe(3600000);
    await syncTerritoryWars(db, new Date(endsAt.getTime() + 1));
    expect((await db.query.territoryWar.findFirst())?.resolvedAt).toEqual(endsAt);
    await syncTerritoryWars(db, new Date(endsAt.getTime() + 5 * 3600000 - 1));
    expect(await db.query.territoryWar.findMany()).toHaveLength(1);
    await syncTerritoryWars(db, new Date(endsAt.getTime() + 5 * 3600000));
    expect(await db.query.territoryWar.findMany()).toHaveLength(2);
    expect(
      (
        await db
          .select({ unread: userData.unreadNotifications })
          .from(userData)
          .orderBy(userData.userId)
      ).map((user) => user.unread),
    ).toEqual([7, 9, 9, 9]);
  });

  it("preloads both historical victory windows in the existing activity query", async () => {
    const db = await getTestDatabase();
    const recent = new Date(Date.now() - 30 * 60000);
    const earlier = new Date(recent.getTime() - 6 * 3600000);
    await db.insert(territoryWar).values([
      { ...eventRow(), resolvedAt: earlier },
      {
        ...eventRow(),
        id: "second",
        predecessorId: "event",
        startsAt: new Date(earlier.getTime() + 5 * 3600000),
        resolvedAt: recent,
      },
    ]);
    await db.insert(territoryWarScore).values(
      ["event", "second"].map((warId) => ({
        warId,
        competitorId: "village:home",
        villageId: "home",
        name: "Home",
        points: 400,
        rewarded: true,
      })),
    );
    await db
      .update(userData)
      .set({
        masteryTrainingStartedAt: new Date(earlier.getTime() - 60000),
        regenAt: new Date(),
      })
      .where(eq(userData.userId, "player-0"));
    const user = await db.query.userData.findFirst({
      where: eq(userData.userId, "player-0"),
      extras: (table) => ({
        windows: territoryWarBoostWindowsSql(table).as("windows"),
      }),
    });
    expect(user?.windows).toHaveLength(2);
    expect(
      user?.windows.map((window) => new Date(window.startsAt).getTime()).sort(),
    ).toEqual([earlier.getTime(), recent.getTime()]);
  });

  it.each([
    "resolved",
    "expired",
    "empty",
    "reserved",
    "active",
    "battle",
    "other",
    "missing",
  ])("releases only expired waiting lobbies: %s", async (state) => {
    const db = await getTestDatabase();
    const removesLobby = ["resolved", "expired", "empty", "reserved"].includes(state);
    const realBattle = state === "battle" ? guardianVictory() : null;
    if (state !== "missing")
      await db.insert(territoryWar).values({
        ...eventRow(),
        endsAt: new Date(Date.now() + (state === "expired" ? -1000 : 1800000)),
        resolvedAt: ["active", "expired"].includes(state) ? null : now(),
      });
    if (realBattle) await db.insert(battle).values(realBattle);
    await db.insert(mpvpBattleQueue).values({
      id: "lobby",
      territoryWarId: "event",
      battleType: state === "other" ? "CLAN_BATTLE" : "TERRITORY_WAR",
      battleId: state === "reserved" ? "reservation" : realBattle?.id,
      attackerEntityId: "village:home",
      defenderEntityId: "guardian",
      sector: 100,
    });
    if (state !== "empty")
      await db.insert(mpvpBattleUser).values({
        id: "member",
        clanBattleId: "lobby",
        userId: "player-0",
        side: "ATTACKER",
        slot: 0,
      });
    await db
      .update(userData)
      .set({
        status: realBattle ? "BATTLE" : "QUEUED",
        battleId: realBattle?.id ?? null,
      })
      .where(eq(userData.userId, "player-0"));
    await cleanupTerritoryWarTeams(db);
    expect(await db.query.mpvpBattleUser.findMany()).toHaveLength(removesLobby ? 0 : 1);
    expect(await db.query.mpvpBattleQueue.findMany()).toHaveLength(
      removesLobby ? 0 : 1,
    );
    expect(
      (await db.query.userData.findFirst({ where: eq(userData.userId, "player-0") }))
        ?.status,
    ).toBe(
      realBattle ? "BATTLE" : removesLobby && state !== "empty" ? "AWAKE" : "QUEUED",
    );
  });
});
