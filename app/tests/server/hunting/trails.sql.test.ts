import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { setTimeout as delay } from "node:timers/promises";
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
import { findManualHuntingSources } from "@/server/utils/fieldResources";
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
  const range = {
    sector,
    name: map.name,
    width: map.width,
    height: map.height,
    status: "PUBLISHED" as const,
    normalizedJson: map,
  };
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
    await db.insert(sectorMap).values({ ...range, id: "range" });
  });
  afterEach(() => {
    invalidatePublishedMapCache(sector);
    vi.restoreAllMocks();
  });

  it("shows current field terms for a public huntable material, independent of stored sessions", async () => {
    const db = await getTestDatabase();
    const tusk = { id: "tusk", hidden: false, canBeHunted: true };
    const find = () => findManualHuntingSources(db, tusk);
    expect(await find()).toEqual([
      {
        id: contract.id,
        name: contract.name,
        habitat: terms.name,
        rank: contract.rank,
        sectors: [sector],
        hunts: 3,
        cooldownSeconds: 60,
        sign: "Rust-red fur caught in bent grass",
        rewards: [{ itemId: "tusk", quantity: 1, chance: 50 }],
      },
    ]);
    for (const patch of [{ hidden: true }, { canBeHunted: false }, { id: "tus" }])
      expect(await findManualHuntingSources(db, { ...tusk, ...patch })).toEqual([]);
    await db.update(huntingHabitat).set({ content: { ...terms, enabled: false } });
    expect(await find()).toEqual([]);
    const custom = {
      ...contract,
      id: "pinned",
      tracking: { sign: "Fur by the firs", behavior: "guard" as const },
    };
    await db.update(huntingHabitat).set({
      content: {
        ...terms,
        contracts: [
          { ...contract, enabled: false },
          {
            ...contract,
            id: "another",
            rewards: [{ itemId: "hide", quantity: 1, chance: 100 }],
          },
          { ...contract, id: "no-trail" },
          custom,
        ],
      },
    });
    expect(await find()).toMatchObject([{ id: custom.id, sign: custom.tracking.sign }]);
    expect(await find()).toHaveLength(1);
  });

  it("opens on the tracks, follows the accepted AI through a habitat closure, and admits combat only at the approach", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    const [site] = (await hunter.getTrails({ sector })).trails;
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
    expect(session.startedAt.getTime()).toBeGreaterThanOrEqual(started);
    expect(session.readyAt!.getTime()).toBe(
      session.startedAt.getTime() + contract.preparationSeconds * 1000,
    );
    await db
      .update(huntingHabitat)
      .set({ content: { ...terms, enabled: false, contracts: [] } });
    const [hunt] = (await hunter.getTrails({ sector })).trails;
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
    const setBanned = (isBanned: boolean) =>
      db.update(userData).set({ isBanned }).where(eq(userData.userId, "hunter"));
    const banned = inTransactions(db, (tx) =>
      beforeStatements(tx, userData, [() => setBanned(true)], {
        when: (values) => "battleId" in values,
      }),
    );
    expect(
      (await callerForDatabase(huntingRouter, "hunter", banned).start(fight)).success,
    ).toBe(false);
    expect(await db.query.battle.findMany()).toHaveLength(0);
    expect(await db.query.huntingSession.findFirst()).toMatchObject({ battleId: null });
    await setBanned(false);
    expect(await hunter.start(fight)).toMatchObject({ success: true });
    expect(await db.query.battle.findFirst()).toMatchObject({
      extraState: { hunting: { mapId: "range", contract, used: 0 } },
    });
    expect((await hunter.start(fight)).success).toBe(false);
    expect(await db.query.battle.findMany()).toHaveLength(1);
  });

  it("rejects superseded tracks and approaches while older maps are still published", async () => {
    const db = await getTestDatabase();
    const publish = (version: number) =>
      db.insert(sectorMap).values({ ...range, id: `range-${version}`, version });
    const hunter = await callerFor(huntingRouter, "hunter");
    const [site] = (await hunter.getTrails({ sector })).trails;
    await walk(site!.track);
    const stale = beforeStatements(db, huntingSession, [() => publish(2)]);
    const raced = callerForDatabase(huntingRouter, "hunter", stale);
    expect((await raced.accept({ ...accept, trail: site!.claim })).success).toBe(false);
    expect(await hunter.getSession()).toBeNull();

    const [latest] = (await hunter.getTrails({ sector })).trails;
    expect(latest!.claim.mapId).toBe("range-2");
    expect((await hunter.accept({ ...accept, trail: latest!.claim })).success).toBe(
      true,
    );
    const { id, version } = (await hunter.getSession())!.session;
    await db.update(huntingSession).set({ readyAt: new Date(0) });
    await walk(latest!.approach);
    const changed = inTransactions(db, (tx) =>
      beforeStatements(tx, userData, [() => publish(3)], {
        when: (values) => "battleId" in values,
      }),
    );
    const fighter = callerForDatabase(huntingRouter, "hunter", changed);
    expect(
      (await fighter.start({ id, trail: { ...latest!.claim, version } })).success,
    ).toBe(false);
    expect(await db.query.battle.findMany()).toHaveLength(0);
    expect(await db.query.huntingSession.findFirst()).toMatchObject({
      version,
      battleId: null,
    });
    expect(await db.query.sectorMap.findMany()).toHaveLength(3);
  });

  it("directs a hunter outside the habitat to the assigned sector", async () => {
    const db = await getTestDatabase();
    await db
      .update(userData)
      .set({ sector: sector + 1 })
      .where(eq(userData.userId, "hunter"));
    const hunter = await callerFor(huntingRouter, "hunter");
    expect(await hunter.accept(accept)).toMatchObject({
      success: true,
      message: `Contract accepted. Travel to sector ${sector}.`,
    });
  });

  it("keeps a board selection on the same trail and binds preparation to the sign at commit", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    expect(await hunter.accept(accept)).toMatchObject({
      success: true,
      message: `Contract accepted. Find the tracks in sector ${sector}.`,
    });
    const [site] = (await hunter.getTrails({ sector })).trails;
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
    const [site] = (await hunter.getTrails({ sector })).trails;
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
    expect((await hunter.getTrails({ sector })).trails).toEqual([]);
    expect(
      (await hunter.accept({ ...accept, version: 0, trail: site!.claim })).success,
    ).toBe(false);
    expect(
      (await hunter.sessionAction({ id: "old", version: 0, action: "prepare" }))
        .success,
    ).toBe(true);
  });

  it("waits for wake-up before reserving a sign and rejects an old claim after release", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    const [site] = (await hunter.getTrails({ sector })).trails;
    const packet = { ...accept, trail: site!.claim };
    await walk(site!.track);
    await db
      .update(userData)
      .set({ status: "ASLEEP", autoWakeUp: true })
      .where(eq(userData.userId, "hunter"));
    const delayed = beforeStatements(db, userData, [() => delay(100)]);
    expect(
      (await callerForDatabase(huntingRouter, "hunter", delayed).accept(packet))
        .success,
    ).toBe(true);
    const { id, version } = (await hunter.getSession())!.session;
    expect(
      (await hunter.sessionAction({ id, version, action: "finish" })).success,
    ).toBe(true);
    expect((await hunter.accept(packet)).success).toBe(false);
    expect(await hunter.getSession()).toBeNull();
    const [fresh] = (await hunter.getTrails({ sector })).trails;
    expect(fresh!.claim.used).toBe(packet.trail.used);
    expect(fresh!.claim.progressVersion).toBeGreaterThan(packet.trail.progressVersion);
    expect((await hunter.accept({ ...accept, trail: fresh!.claim })).success).toBe(
      true,
    );
  });

  it("ties a board switch to the exact session, even when a fresh session has the same version", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    const other = { ...contract, id: "another" };
    await db
      .update(huntingHabitat)
      .set({ content: { ...terms, contracts: [contract, other] } });
    expect((await hunter.accept(accept)).success).toBe(true);
    const { id, version } = (await hunter.getSession())!.session;
    const change = { ...accept, contractId: other.id, version, sessionId: id };
    expect(
      (await hunter.sessionAction({ id, version, action: "finish" })).success,
    ).toBe(true);
    expect((await hunter.accept(accept)).success).toBe(true);
    const fresh = (await hunter.getSession())!.session;
    expect(fresh.version).toBe(version);
    expect((await hunter.accept(change)).success).toBe(false);
    expect((await hunter.getSession())!.session.id).toBe(fresh.id);
    expect((await hunter.accept({ ...change, sessionId: fresh.id })).success).toBe(
      true,
    );
  });

  it("ignores cooldowns for another sector in the same habitat", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    const remote = {
      ...contract,
      id: "remote",
      sectors: [sector + 1],
      tracking: { sign: "Torn bark", behavior: "guard" as const },
    };
    await db.update(huntingHabitat).set({
      content: {
        ...terms,
        sectors: [sector, sector + 1],
        contracts: [contract, remote],
      },
    });
    await db.insert(huntingProgress).values({
      userId: "hunter",
      contractId: remote.id,
      used: remote.hunts,
      cooldownUntil: new Date(Date.now() + 60000),
    });
    expect(await hunter.getTrails({ sector })).toMatchObject({
      trails: [{ contractId: contract.id }],
      cooldowns: [],
    });
  });

  it("reports the next personal return time and reopens the sign with a new allowance", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    const cooldownUntil = new Date(Date.now() + 60000);
    await db.insert(huntingProgress).values({
      userId: "hunter",
      contractId: contract.id,
      used: contract.hunts,
      cooldownUntil,
    });
    expect(await hunter.getTrails({ sector })).toMatchObject({
      trails: [],
      cooldowns: [cooldownUntil],
    });
    await db.update(huntingProgress).set({ cooldownUntil: new Date(0) });
    expect(await hunter.getTrails({ sector })).toMatchObject({
      trails: [{ remaining: contract.hunts, claim: { used: 0 } }],
      cooldowns: [],
    });
  });

  it("requires a playable native range before turning a habitat back on", async () => {
    const db = await getTestDatabase();
    await insertUsers([
      { userId: "staff", username: "FieldEditor", role: "CONTENT-ADMIN" },
    ]);
    const staff = await callerFor(huntingRouter, "staff");
    await db.update(huntingHabitat).set({ content: { ...terms, enabled: false } });
    const closed = {
      ...map,
      tiles: map.tiles.map((tile) => ({ ...tile, battleBiome: "ocean" as const })),
    };
    await db.update(sectorMap).set({ normalizedJson: closed });
    invalidatePublishedMapCache(sector);
    expect(await staff.save({ id: "forest", content: terms })).toMatchObject({
      success: false,
      message: expect.stringContaining("reachable hunting sign"),
    });
  });

  it("only opens a staff-authored trail on a published sign with a clear approach", async () => {
    const db = await getTestDatabase();
    const hunter = await callerFor(huntingRouter, "hunter");
    await insertUsers([
      { userId: "staff", username: "FieldEditor", role: "CONTENT-ADMIN" },
    ]);
    const staff = await callerFor(huntingRouter, "staff");
    const custom = { ...contract, id: "boar" };
    const tracking = { sign: "A torn root", behavior: "ambush" as const };
    const request = {
      id: "forest",
      content: { ...terms, contracts: [{ ...custom, tracking }] },
    };
    await db.update(huntingHabitat).set({ content: { ...terms, contracts: [custom] } });
    expect(await staff.save(request)).toMatchObject({
      success: false,
      message: expect.stringContaining("reachable hunting sign"),
    });
    const track = { x: 7, y: 8 };
    await db.update(sectorMap).set({
      id: "range-2",
      version: 2,
      normalizedJson: {
        ...map,
        anchors: [...map.anchors, { key: "hunt.boar.0", ...track }],
      },
    });
    invalidatePublishedMapCache(sector);
    expect(await staff.save(request)).toMatchObject({ success: true });
    expect((await hunter.getTrails({ sector })).trails).toMatchObject([
      { ...tracking, track, contractId: custom.id },
    ]);
  });
});
