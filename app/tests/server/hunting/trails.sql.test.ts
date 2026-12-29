import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  aiProfile,
  battle,
  battleAction,
  battleHistory,
  huntingHabitat,
  huntingProgress,
  huntingSession,
  item,
  sectorMap,
  userData,
  userItem,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { huntingRouter } from "@/routers/hunting";
import { invalidatePublishedMapCache } from "@/server/utils/sectorMap";
import {
  insertDefaultAiProfile,
  insertItems,
  insertUsers,
} from "../../setup/factories";
import { huntingHabitatContent, huntingRange } from "../../setup/hunting";
import { stubRateLimitTransport } from "../../setup/rateLimit";
import { beforeStatements, inTransactions } from "../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

describeWithDatabase("Personal hunting trails", () => {
  const { map, contract } = huntingRange();
  const sector = map.sector;
  const terms = {
    ...huntingHabitatContent(),
    sectors: [sector],
    contracts: [contract],
  };
  const accept = { habitatId: "forest", contractId: contract.id, version: null };
  const walk = async ({ x, y }: { x: number; y: number }) =>
    (await getTestDatabase())
      .update(userData)
      .set({ longitude: x, latitude: y })
      .where(eq(userData.userId, "hunter"));
  beforeEach(async () => {
    stubRateLimitTransport({ answerOtherRequests: true });
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    await resetTables(
      aiProfile,
      battle,
      battleAction,
      battleHistory,
      huntingHabitat,
      huntingProgress,
      huntingSession,
      item,
      sectorMap,
      userData,
      userItem,
    );
    invalidatePublishedMapCache(sector);
    const db = await getTestDatabase();
    await insertUsers([
      {
        userId: "hunter",
        status: "AWAKE",
        occupation: "HUNTER",
        sector,
        longitude: 0,
        latitude: 0,
        rank: "JONIN",
        level: 50,
        isOutlaw: true,
        regeneration: 0,
        huntingExperience: 123,
      },
      { userId: contract.aiId, isAi: true },
    ]);
    await insertDefaultAiProfile();
    await insertItems([
      { id: "hide", canBeHunted: true },
      { id: "tusk", canBeHunted: true },
    ]);
    await db
      .insert(huntingHabitat)
      .values({ id: "forest", content: terms, updatedAt: new Date() });
    await db.insert(sectorMap).values({
      id: "range",
      sector,
      name: map.name,
      width: map.width,
      height: map.height,
      status: "PUBLISHED",
      normalizedJson: map,
    });
  });
  afterEach(() => {
    invalidatePublishedMapCache(sector);
    vi.restoreAllMocks();
  });

  it("opens on the tracks, follows the accepted AI through a habitat closure, and admits combat only at the approach", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    const [site] = await hunter.getTrails({ sector });
    expect(site).toMatchObject({
      name: contract.name,
      session: null,
      remaining: contract.hunts,
    });
    const request = { ...accept, trail: site!.claim };
    expect((await hunter.accept(request)).success).toBe(false);
    await walk(site!.track);
    expect(
      (await hunter.accept({ ...request, trail: { ...site!.claim, used: 1 } })).success,
    ).toBe(false);
    const started = Date.now();
    const results = await Promise.all([hunter.accept(request), hunter.accept(request)]);
    expect(results.filter((x) => x.success)).toHaveLength(1);
    const session = (await hunter.getSession())!.session;
    expect(session.content?.fieldHunt).toBe(true);
    expect(session.readyAt!.getTime()).toBeGreaterThanOrEqual(
      started + contract.preparationSeconds * 1000,
    );
    await db
      .update(huntingHabitat)
      .set({ content: { ...terms, enabled: false, contracts: [] } });
    const [hunt] = await hunter.getTrails({ sector });
    expect(hunt?.target).toEqual(site!.target);
    expect(hunt?.art).toBeDefined();
    const fight = {
      id: session.id,
      trail: { ...hunt!.claim, version: session.version },
    };
    expect((await hunter.start(fight)).success).toBe(false);
    await db.update(huntingSession).set({ readyAt: new Date(0) });
    expect((await hunter.start(fight)).success).toBe(false);
    await walk(hunt!.approach);
    expect((await hunter.start({ id: session.id })).success).toBe(false);
    expect(
      (await hunter.start({ ...fight, trail: { ...fight.trail, version: 1 } })).success,
    ).toBe(false);
    expect(
      (await hunter.start({ ...fight, trail: { ...fight.trail, mapId: "retired" } }))
        .success,
    ).toBe(false);
    const interleaved = inTransactions(db, (tx) =>
      beforeStatements(tx, userData, [() => walk(site!.track)], {
        when: (values) => "battleId" in values,
      }),
    );
    expect(
      (await callerForDatabase(huntingRouter, "hunter", interleaved).start(fight))
        .success,
    ).toBe(false);
    expect(await db.query.battle.findMany()).toHaveLength(0);
    expect(await db.query.battleHistory.findMany()).toHaveLength(0);
    expect(await db.query.huntingSession.findFirst()).toMatchObject({
      version: session.version,
      battleId: null,
    });
    await walk(hunt!.approach);
    expect(await hunter.start(fight)).toMatchObject({ success: true });
    expect(await db.query.battle.findFirst()).toMatchObject({
      extraState: { hunting: { mapId: "range", contract, used: 0 } },
    });
    expect((await hunter.start(fight)).success).toBe(false);
    expect(await db.query.battle.findMany()).toHaveLength(1);
  });

  it("keeps a board selection on the same trail and binds preparation to the sign at commit", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    expect((await hunter.accept(accept)).success).toBe(true);
    const [site] = await hunter.getTrails({ sector });
    const session = site!.session!;
    const input = {
      id: session.id,
      version: session.version,
      action: "prepare" as const,
    };
    const prepare = { ...input, trail: site!.claim };
    expect((await hunter.sessionAction(prepare)).success).toBe(false);
    await walk(site!.track);
    expect((await hunter.sessionAction(input)).success).toBe(false);
    const stale = beforeStatements(db, huntingSession, [() => walk(site!.approach)]);
    expect(
      (await callerForDatabase(huntingRouter, "hunter", stale).sessionAction(prepare))
        .success,
    ).toBe(false);
    expect((await hunter.getSession())?.session.readyAt).toBeNull();
    await walk(site!.track);
    expect((await hunter.sessionAction(prepare)).success).toBe(true);
    expect((await hunter.sessionAction(prepare)).success).toBe(false);
    expect((await hunter.getSession())?.session.readyAt).not.toBeNull();
  });

  it("reserves neither a moved sign nor an unrelated session, and keeps closed saved hunts on their own controls", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    const [site] = await hunter.getTrails({ sector });
    await walk(site!.track);
    const stale = beforeStatements(db, huntingSession, [() => walk(site!.approach)]);
    expect(
      (
        await callerForDatabase(huntingRouter, "hunter", stale).accept({
          ...accept,
          trail: site!.claim,
        })
      ).success,
    ).toBe(false);
    expect(await hunter.getSession()).toBeNull();
    await walk(site!.track);
    await db.insert(huntingSession).values({
      id: "old",
      userId: "hunter",
      sector,
      habitatId: "closed",
      contractId: contract.id,
      content: { contracts: [contract] },
      startedAt: new Date(),
    });
    expect(await hunter.getTrails({ sector })).toEqual([]);
    expect(
      (await hunter.accept({ ...accept, version: 0, trail: site!.claim })).success,
    ).toBe(false);
    expect(
      (await hunter.sessionAction({ id: "old", version: 0, action: "prepare" }))
        .success,
    ).toBe(true);
  });
});
