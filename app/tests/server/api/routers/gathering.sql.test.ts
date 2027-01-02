import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import { asc, eq } from "drizzle-orm";
import { GATHERING_REQUIRED_EXP, IMG_AVATAR_DEFAULT } from "@/drizzle/constants";
import {
  badge,
  item,
  itemHistory,
  quest,
  questHistory,
  sectorMap,
  trainingLog,
  userBadge,
  userData,
  userItem,
  userQueue,
  userRaidBuff,
  warCamp,
} from "@/drizzle/schema";
import { AUTO_CHECKOUT_MESSAGE, AUTO_WAKE_MESSAGE } from "@/libs/actionReadiness";
import {
  fieldObjective,
  resourcePockets,
  resourceProfile,
} from "@/libs/fieldResources";
import { Pusher } from "@/libs/pusher";
import * as resources from "@/libs/sector-map/resources";
import { appRouter } from "@/server/api/root";
import { fetchUpdatedUser } from "@/server/api/routers/profile";
import {
  findManualResourceSources,
  resourceSectors,
} from "@/server/utils/fieldResources";
import { upsertQuestEntry } from "@/server/utils/questAssignment";
import {
  getSectorNeighborIds,
  getSectorTileType,
  invalidatePublishedMapCache,
} from "@/server/utils/sectorMap";
import { prepareUserUpdate, updateUserCache } from "@/utils/userCache";
import { DecreaseGatheringTime } from "@/validators/combat";
import { CollectItem, QuestTracker, SimpleObjective } from "@/validators/objectives";
import { QuestReward } from "@/validators/rewardPackages";
import {
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../../setup/factories";
import { queueEnergy } from "../../../setup/queues";
import { sectorMap as makeMap } from "../../../setup/sectorMap";
import { beforeStatements, inTransactions } from "../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../setup/testDatabase";

const userId = "field-collector",
  questId = "etRS8lEAPgfAf7wl8iyl_",
  itemId = "copper";
const sector = 724;
const map = makeMap(12, 12, undefined, {
  sector,
  anchors: [
    { key: "spawn.default", x: 0, y: 0 },
    { key: `resource.${questId}.0`, x: 4, y: 3 },
    { key: `resource.${questId}.1`, x: 8, y: 6 },
  ],
});

describeWithDatabase("personal gathering", () => {
  beforeEach(async () => {
    await resetTables(
      trainingLog,
      itemHistory,
      userItem,
      userQueue,
      userRaidBuff,
      item,
      questHistory,
      quest,
      userData,
      sectorMap,
      userBadge,
      badge,
      warCamp,
    );
    invalidatePublishedMapCache();
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
    const db = await getTestDatabase();
    await db.insert(sectorMap).values({
      id: "map-a",
      name: "Mine",
      sector,
      width: map.width,
      height: map.height,
      normalizedJson: map,
      status: "PUBLISHED",
    });
    await insertUsers([
      {
        userId,
        username: "Collector",
        rank: "CHUNIN",
        level: 35,
        status: "AWAKE",
        occupation: "GATHERING",
        money: 0,
        regeneration: 0,
        isOutlaw: true,
        primaryElement: "Fire",
        secondaryElement: "Water",
        sector,
        longitude: 4,
        latitude: 3,
      },
    ]);
    await insertItems([
      {
        id: itemId,
        name: "Native copper",
        canStack: true,
        stackSize: 3,
        canBeGathered: true,
      },
    ]);
    await insertQuests([
      {
        id: questId,
        name: "Copper",
        questType: "gathering",
        hidden: false,
        questRank: "D",
        retryDelay: "none",
        content: {
          objectives: [
            CollectItem.parse({
              id: "ore",
              task: "collect_item",
              item_name: "Native copper",
              sectorType: "user_village",
              locationType: "random",
              collect_time_minutes: 0.2,
              collectItemIds: [itemId],
              reward_items: [{ ids: [itemId], number: 100, quantity: 3 }],
              reward_gathering_experience: 75,
              reward_prestige: 50,
              reward_packages: [
                {
                  id: "ore-pack",
                  name: "Extra gathering XP",
                  rewards: { reward_gathering_experience: 25 },
                },
              ],
            }),
          ],
          reward: QuestReward.parse({
            reward_money: 1000,
            reward_gathering_experience: 400,
            reward_prestige: 150,
          }),
        },
      },
    ]);
  });
  afterEach(() => {
    vi.restoreAllMocks();
    setSystemTime();
    invalidatePublishedMapCache();
  });
  const setup = async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(appRouter, userId, db);
    const [site] = await caller.gathering.sources({ sector });
    if (!site) throw new Error("Missing gathering site");
    expect([site.x, site.y]).toEqual([4, 3]);
    const start = await caller.gathering.work({ ...site, action: "start" });
    if (!start.success || !start.timer) throw new Error(start.message);
    const finish = { ...site, action: "finish" as const, timerId: start.timer.id };
    const walk = async (x: number, y: number) => {
      const user = await db.query.userData.findFirst();
      if (!user) throw new Error("Missing collector");
      const move = await caller.travel.moveInSector({
        sector,
        curLongitude: user.longitude,
        curLatitude: user.latitude,
        longitude: x,
        latitude: y,
        villageId: user.villageId,
        level: user.level,
        avatar: IMG_AVATAR_DEFAULT,
        avatarLight: IMG_AVATAR_DEFAULT,
        username: user.username,
      });
      expect(move.success, move.message).toBe(true);
      return move;
    };
    return { db, caller, site, timer: start.timer, finish, start, walk };
  };
  it("skips terrain scans for empty catalogs, locked sources and stale work", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(appRouter, userId, db);
    const scan = vi.spyOn(resources, "resourceGround");
    expect(resourcePockets(map, []).size).toBe(0);
    expect(scan).not.toHaveBeenCalled();
    const definition = await db.query.quest.findFirst();
    if (!definition) throw new Error("Missing collection");
    await insertQuests([{ ...definition, id: "HPUZcNvaep3HcymPIFbOC", name: "Iron" }]);
    const sites = await caller.gathering.sources({ sector });
    expect(sites).toHaveLength(2);
    expect(scan).toHaveBeenCalledTimes(1);
    const site = sites[0]!;
    const stale = await caller.gathering.work({
      ...site,
      action: "start",
      generation: site.generation + 1,
    });
    expect(stale.success).toBe(false);
    await db.update(quest).set({ requiredLevel: 90 });
    expect(await caller.gathering.sources({ sector })).toEqual([]);
    expect(scan).toHaveBeenCalledTimes(1);
  });
  it("publishes only current field sources and uses final rewards for companion hints", async () => {
    const db = await getTestDatabase();
    const ore = {
      id: itemId,
      rarity: "EPIC" as const,
      hidden: false,
      canBeGathered: true,
    };
    const lookup = () => findManualResourceSources(db, ore);
    expect(await findManualResourceSources(db, { ...ore, hidden: true })).toEqual([]);
    expect(
      await findManualResourceSources(db, { ...ore, canBeGathered: false }),
    ).toEqual([]);
    expect(await findManualResourceSources(db, { ...ore, id: "c_pper" })).toEqual([]);
    const patch = (change: Partial<typeof quest.$inferInsert>) =>
      db.update(quest).set(change).where(eq(quest.id, questId));
    await patch({ petTaskMinutes: 1 });
    expect(await lookup()).toMatchObject([{ rank: "D RANK", dispatchRank: undefined }]);
    const original = await db.query.quest.findFirst({ where: eq(quest.id, questId) });
    if (!original) throw new Error("Missing quest");
    const content = original.content;
    await patch({
      content: {
        ...content,
        reward: QuestReward.parse({
          reward_gathering_items: true,
          reward_gathering_items_ids: ["other"],
        }),
      },
    });
    expect((await lookup())[0]?.dispatchRank).toBeUndefined();
    await patch({
      content: {
        ...content,
        reward: QuestReward.parse({
          reward_gathering_items: true,
          reward_gathering_items_ids: [itemId],
        }),
      },
    });
    expect((await lookup())[0]?.dispatchRank).toBe("C RANK");
    await patch({ gatheringRank: "A RANK", petTaskMinutes: null });
    expect(await lookup()).toMatchObject([{ rank: "A RANK", dispatchRank: undefined }]);
    await patch({ petTaskMinutes: 2, hidden: true });
    expect(await lookup()).toEqual([]);
    await patch({ hidden: false, teamEnabled: true });
    expect(await lookup()).toEqual([]);
    await patch({ teamEnabled: false, startsAt: "2099-01-01" });
    expect(await lookup()).toEqual([]);
    await patch({ startsAt: null, endsAt: "2000-01-01" });
    expect(await lookup()).toEqual([]);
  });
  it("keeps local work and routes around an open camp until it closes", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(appRouter, userId, db);
    const jobs = async () =>
      (await caller.quests.specificQuests({ questType: "gathering", level: 35 })).find(
        (q) => q.id === questId,
      );
    const choose = (sector: number) =>
      db
        .update(userData)
        .set({ tutorialOn: false, sector })
        .where(eq(userData.userId, userId));
    const definition = await db.query.quest.findFirst();
    if (!definition) throw new Error("Missing collection");
    const objective = fieldObjective(definition);
    if (!objective) throw new Error("Missing ore");
    objective.sectorType = "specific";
    objective.sector = sector;
    await db
      .update(quest)
      .set({ content: definition.content })
      .where(eq(quest.id, questId));
    await choose(177);
    expect(await jobs()).toMatchObject({
      fieldResource: "Copper vein",
      fieldDestination: sector,
    });
    const now = Date.now();
    await db.insert(warCamp).values({
      id: "temporary",
      warId: "war",
      guardianId: "guard",
      sector,
      startsAt: new Date(now - 1000),
      endsAt: new Date(now + 60000),
    });
    expect((await jobs())?.fieldDestination).toBeUndefined();
    await choose(sector);
    expect((await jobs())?.fieldDestination).toBe(sector);
    await choose(177);
    await db
      .update(warCamp)
      .set({ resolvedAt: new Date() })
      .where(eq(warCamp.id, "temporary"));
    expect((await jobs())?.fieldDestination).toBe(sector);
  });

  it("gives eligible collectors published directions and keeps hidden pin options with staff", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(appRouter, userId, db);
    const jobs = () =>
      caller.quests.specificQuests({ questType: "gathering", level: 35 });
    await db
      .update(userData)
      .set({ tutorialOn: false })
      .where(eq(userData.userId, userId));
    const listed = (await jobs()).find((q) => q.id === questId);
    expect(listed).toMatchObject({
      fieldDestination: sector,
      fieldGatheringExperience: 100,
      content: { reward: { reward_gathering_experience: 400 } },
    });
    expect(listed?.content).not.toHaveProperty("objectives");
    // There is no home village on this fixture, so the legacy contract remains available.
    expect(listed?.fieldResource).toBeUndefined();
    await db
      .update(sectorMap)
      .set({ status: "DRAFT" })
      .where(eq(sectorMap.id, "map-a"));
    const unpublished = (await jobs()).find((q) => q.id === questId);
    expect(unpublished?.fieldDestination).toBeUndefined();
    expect(unpublished?.fieldGatheringExperience).toBeUndefined();
    await db.update(quest).set({ hidden: true }).where(eq(quest.id, questId));
    await expect(caller.gathering.pinOptions({ sector })).rejects.toThrow(
      "Not allowed",
    );
    await insertUsers([{ userId: "editor", role: "CONTENT" }]);
    const editor = callerForDatabase(appRouter, "editor", db);
    expect(await editor.gathering.pinOptions({ sector })).toEqual([
      { id: questId, name: "Copper" },
    ]);
    await db
      .update(quest)
      .set({ requiredVillage: "another-village" })
      .where(eq(quest.id, questId));
    expect(await editor.gathering.pinOptions({ sector })).toEqual([]);
  });
  it("hides a local deposit while its Jobs contract is active", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(appRouter, userId, db);
    await db
      .update(userData)
      .set({ tutorialOn: false })
      .where(eq(userData.userId, userId));
    const [site] = await caller.gathering.sources({ sector });
    if (!site) throw new Error("Missing deposit");
    const jobs = await caller.quests.specificQuests({
      questType: "gathering",
      level: 35,
    });
    expect(jobs.find((q) => q.id === questId)).toMatchObject({
      fieldDestination: sector,
      fieldResource: undefined,
    });
    const result = await caller.quests.startQuest({ questId, userSector: sector });
    expect(result).toMatchObject({ success: true });
    expect(await caller.gathering.sources({ sector })).toEqual([]);
    expect(await caller.gathering.work({ ...site, action: "start" })).toMatchObject({
      success: false,
      message: expect.stringContaining("Logbook"),
    });
    expect((await caller.quests.abandon({ id: questId })).success).toBe(true);
    expect(await caller.gathering.sources({ sector })).toEqual([site]);
  });
  it("holds the meal deadline until work stops and recalculates on restart", async () => {
    const db = await getTestDatabase();
    const now = new Date();
    setSystemTime(now);
    await db.insert(userRaidBuff).values({
      id: `meal-${userId}`,
      userId,
      itemId: "pie",
      createdAt: now,
      expiresAt: new Date(now.getTime() + 5000),
      effects: [DecreaseGatheringTime.parse({ power: 30 })],
    });
    const { caller, timer, site, finish } = await setup();
    expect(site.seconds).toBe(12);
    expect(timer.deadline - timer.start).toBe(9000);
    setSystemTime(new Date(timer.deadline - 1));
    expect((await caller.gathering.work(finish)).success).toBe(false);
    const [active] = await caller.gathering.sources({ sector });
    expect(active?.timer?.deadline).toBe(timer.deadline);
    const stop = await caller.gathering.work({
      ...site,
      action: "cancel",
      timerId: timer.id,
    });
    expect(stop.success).toBe(true);
    expect((await caller.gathering.work(finish)).success).toBe(false);
    expect(await db.query.userItem.findMany()).toEqual([]);
    const again = await caller.gathering.work({ ...site, action: "start" });
    if (!again.success || !again.timer) throw Error(again.message);
    expect(again.resumedTimerOnly).toBe(true);
    expect(again.timer.deadline - again.timer.start).toBe(12000);
  });
  it.each(["ASLEEP", "HOSPITALIZED"] as const)(
    "recovers a player from %s with the first timer and projects both to the same cache revision",
    async (status) => {
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({
          status,
          autoWakeUp: true,
          curHealth: 1000,
          maxHealth: 1000,
          regenAt: new Date(),
        })
        .where(eq(userData.userId, userId));
      const caller = callerForDatabase(appRouter, userId, db);
      const initial = await caller.profile.getUser();
      expect(initial.userData?.status).toBe(status);
      const client = new QueryClient();
      const key = ["field-profile"];
      client.setQueryData(key, initial);
      try {
        const revision = prepareUserUpdate(client, key);
        const [site] = await caller.gathering.sources({ sector });
        if (!site) throw Error("Missing site");
        const { result, statements } = await recordQueries(() =>
          caller.gathering.work({ ...site, action: "start" }),
        );
        if (!result.success || !result.timer) throw Error(result.message);
        expect(result.actionNotice).toBe(
          status === "ASLEEP" ? AUTO_WAKE_MESSAGE : AUTO_CHECKOUT_MESSAGE,
        );
        expect(
          statements.filter((s) => /^update .?UserData.? set/i.test(s)),
        ).toHaveLength(1);
        const saved = await db.query.userData.findFirst();
        expect(saved).toMatchObject({ status: "AWAKE", money: 0 });
        const timer = saved?.questData?.find((t) => t.id === questId)?.fieldWork?.timer;
        expect(timer).toEqual(result.timer);
        expect(await updateUserCache(client, key, result, { revision })).toBe(true);
        const cached = client.getQueryData<typeof initial>(key)?.userData;
        expect(cached).toMatchObject({ status: "AWAKE", updatedAt: saved?.updatedAt });
        expect(
          cached?.questData?.find((t) => t.id === questId)?.fieldWork?.timer,
        ).toEqual(timer);
      } finally {
        client.clear();
      }
    },
  );

  it("leaves a sleeping collector and timer alone if the wake preference changes at Stop", async () => {
    const { db, caller, timer, finish } = await setup();
    const update = (autoWakeUp: boolean) =>
      db
        .update(userData)
        .set({
          status: "ASLEEP",
          autoWakeUp,
          regenAt: new Date(),
        })
        .where(eq(userData.userId, userId));
    await update(true);
    // Change only the preference, without touching either timestamp in the recovery guard.
    const interleaved = beforeStatements(
      db,
      userData,
      [
        () =>
          db
            .update(userData)
            .set({ autoWakeUp: false })
            .where(eq(userData.userId, userId)),
      ],
      { when: (set) => set.status === "AWAKE" },
    );
    const guarded = callerForDatabase(appRouter, userId, interleaved);
    const stop = { ...finish, action: "cancel" as const };
    const denied = await guarded.gathering.work(stop);
    expect(denied.success).toBe(false);
    expect(denied).not.toHaveProperty("actionNotice");
    expect(await db.query.userData.findFirst()).toMatchObject({
      status: "ASLEEP",
      autoWakeUp: false,
    });
    expect((await caller.gathering.work(stop)).success).toBe(false);
    expect((await caller.gathering.sources({ sector }))[0]?.timer).toEqual(timer);
    await update(true);
    expect(await caller.gathering.work(stop)).toMatchObject({
      success: true,
      actionNotice: AUTO_WAKE_MESSAGE,
      userPatch: { status: "AWAKE" },
    });
    expect((await db.query.userData.findFirst())?.status).toBe("AWAKE");
    expect((await caller.gathering.sources({ sector }))[0]?.timer).toBeUndefined();
    await update(true);
    expect(await caller.gathering.work({ ...finish, action: "start" })).toMatchObject({
      success: true,
      actionNotice: AUTO_WAKE_MESSAGE,
      resumedTimerOnly: false,
    });
  });

  it("wakes once on a contested collection and once on the next generation of that receipt", async () => {
    const { db, caller, timer, finish } = await setup();
    const sleep = (x: number, y: number) =>
      db
        .update(userData)
        .set({
          status: "ASLEEP",
          autoWakeUp: true,
          longitude: x,
          latitude: y,
          regenAt: new Date(),
        })
        .where(eq(userData.userId, userId));
    await sleep(finish.x, finish.y);
    setSystemTime(new Date(timer.deadline - 1));
    expect((await caller.gathering.work(finish)).success).toBe(false);
    expect((await db.query.userData.findFirst())?.status).toBe("ASLEEP");
    setSystemTime(new Date(timer.deadline));
    const claims = await Promise.all([
      caller.gathering.work(finish),
      caller.gathering.work(finish),
    ]);
    expect(claims.filter((c) => c.success)).toHaveLength(1);
    expect(claims.find((c) => c.success)).toMatchObject({
      message: "4 × Native copper",
      actionNotice: AUTO_WAKE_MESSAGE,
      userRecovery: { activity: { status: "AWAKE" } },
    });
    expect(claims.find((c) => !c.success)).not.toHaveProperty("actionNotice");
    expect(await db.query.userData.findFirst()).toMatchObject({
      status: "AWAKE",
      money: 1000,
      gatheringExperience: 500,
    });
    const [site] = await caller.gathering.sources({ sector });
    if (!site) throw Error("Missing next site");
    await sleep(site.x, site.y);
    expect(await caller.gathering.work({ ...site, action: "start" })).toMatchObject({
      success: true,
      actionNotice: AUTO_WAKE_MESSAGE,
      userPatch: { status: "AWAKE" },
    });
    expect(await db.query.userData.findFirst()).toMatchObject({
      status: "AWAKE",
      money: 1000,
    });
    expect(await db.query.questHistory.findMany()).toMatchObject([
      { previousAttempts: 2, previousCompletes: 1 },
    ]);
  });

  it("retains queued training progress when a sleeping collector closes a receipt", async () => {
    const { db, caller, timer, finish } = await setup();
    setSystemTime(new Date(timer.deadline));
    await insertQuests([
      {
        id: "training",
        questType: "event",
        content: {
          objectives: [
            SimpleObjective.parse({
              id: "train",
              task: "stats_trained",
              value: 100000,
            }),
          ],
        },
      },
    ]);
    await insertQuestHistory([{ userId, questId: "training", questType: "event" }]);
    await db
      .update(userData)
      .set({
        status: "ASLEEP",
        autoWakeUp: true,
        curEnergy: 100,
        regenAt: new Date(),
      })
      .where(eq(userData.userId, userId));
    await queueEnergy(userId, [{ stat: "offence", energy: 40 }]);
    const result = await caller.gathering.work(finish);
    expect(result).toMatchObject({ success: true, actionNotice: AUTO_WAKE_MESSAGE });
    const saved = await db.query.userData.findFirst();
    expect(saved).toMatchObject({
      status: "AWAKE",
      energyQueueHead: 1,
      curEnergy: 60,
      gatheringExperience: 500,
    });
    expect(saved?.questData?.find((t) => t.id === questId)).toBeUndefined();
    expect(
      saved?.questData?.find((t) => t.id === "training")?.goals[0]?.value,
    ).toBeGreaterThan(0);
  });

  it("projects confirmed work and cancellations with the same receipt and prior job count", async () => {
    const { db, caller, start, timer, finish } = await setup();
    expect(start.resumedTimerOnly).toBe(false);
    const [active] = await db.query.questHistory.findMany();
    if (!active) throw new Error("Missing receipt");
    expect(
      start.userPatch?.userQuests?.find((row) => row.id === active.id)?.startedAt,
    ).toEqual(active.startedAt);
    expect(
      start.userPatch?.questData?.find((row) => row.id === questId)?.fieldWork?.timer,
    ).toEqual(timer);
    setSystemTime(new Date(timer.deadline));
    expect((await caller.gathering.work(finish)).success).toBe(true);
    const [site] = await caller.gathering.sources({ sector });
    if (!site) throw new Error("Missing next pocket");
    await db
      .update(userData)
      .set({ longitude: site.x, latitude: site.y })
      .where(eq(userData.userId, userId));
    const retry = await caller.gathering.work({ ...site, action: "start" });
    if (!retry.success || !retry.timer) throw new Error(retry.message);
    expect(retry.resumedTimerOnly).toBe(false);
    expect(retry.reopenedPrerequisite).toBe(false);
    const stopped = await caller.gathering.work({
      ...site,
      action: "cancel",
      timerId: retry.timer.id,
    });
    if (!stopped.success) throw new Error(stopped.message);
    const character = await db.query.userData.findFirst();
    expect(stopped.userPatch?.updatedAt).toEqual(character?.updatedAt);
    expect(
      stopped.userPatch?.completedQuests?.find((row) => row.id === active.id),
    ).toMatchObject({ previousCompletes: 1, completed: 0 });
    expect(
      stopped.userPatch?.userQuests?.find((row) => row.id === active.id),
    ).toMatchObject({ previousAttempts: 2, previousCompletes: 1, completed: 0 });
    expect(
      stopped.userPatch?.questData?.find((row) => row.id === questId)?.fieldWork?.timer,
    ).toBeUndefined();
  });
  it("suspends a dependent field attempt until its reopened prerequisite is finished", async () => {
    const { db, caller, timer, finish, walk } = await setup();
    const definition = await db.query.quest.findFirst();
    if (!definition) throw new Error("Missing definition");
    const iron = "HPUZcNvaep3HcymPIFbOC";
    await insertQuests([
      { ...definition, id: iron, name: "Iron", prerequisiteQuestId: questId },
    ]);
    setSystemTime(new Date(timer.deadline));
    expect((await caller.gathering.work(finish)).success).toBe(true);
    const sites = await caller.gathering.sources({ sector });
    const copper = sites.find((site) => site.questId === questId);
    const dependent = sites.find((site) => site.questId === iron);
    if (!copper || !dependent) throw new Error("Missing unlocked deposits");
    await walk(dependent.x, dependent.y);
    const started = await caller.gathering.work({ ...dependent, action: "start" });
    if (!started.success || !started.timer) throw new Error(started.message);
    expect((await walk(copper.x, copper.y)).interruptedFieldTimerId).toBe(
      started.timer.id,
    );
    const retry = await caller.gathering.work({ ...copper, action: "start" });
    if (!retry.success || !retry.timer) throw new Error(retry.message);
    const stopped = await caller.gathering.work({
      ...copper,
      action: "cancel",
      timerId: retry.timer.id,
    });
    expect(stopped.success).toBe(true);
    expect(await caller.gathering.sources({ sector })).toEqual([copper]);
    await walk(dependent.x, dependent.y);
    expect(
      await caller.gathering.work({ ...dependent, action: "start" }),
    ).toMatchObject({
      success: false,
      message: expect.stringContaining("prerequisite"),
    });
    expect(retry.reopenedPrerequisite).toBe(true);
    await walk(copper.x, copper.y);
    const resumed = await caller.gathering.work({ ...copper, action: "start" });
    if (!resumed.success || !resumed.timer) throw new Error(resumed.message);
    setSystemTime(new Date(resumed.timer.deadline));
    expect(
      await caller.gathering.work({
        ...copper,
        action: "finish",
        timerId: resumed.timer.id,
      }),
    ).toMatchObject({ success: true });
    expect(await caller.gathering.sources({ sector })).toContainEqual(dependent);
    await walk(dependent.x, dependent.y);
    expect(
      await caller.gathering.work({ ...dependent, action: "start" }),
    ).toMatchObject({ success: true, resumedTimerOnly: true });
  });
  it("keeps interrupted work private while its deposit is hidden and resumes it on publication", async () => {
    const { db, caller, timer, site, walk } = await setup();
    const definition = await db.query.quest.findFirst();
    if (!definition) throw new Error("Missing definition");
    const iron = "HPUZcNvaep3HcymPIFbOC";
    await insertQuests([{ ...definition, id: iron, name: "Iron" }]);
    await walk(5, 3);
    const paused = (await db.query.userData.findFirst())?.questData?.[0];
    if (!paused?.fieldWork) throw new Error("Missing paused receipt");
    const publish = (hidden: boolean, revision: number) =>
      db
        .update(quest)
        .set({ hidden, updatedAt: new Date(revision) })
        .where(eq(quest.id, questId));
    await publish(true, timer.deadline);
    const sources = await caller.gathering.sources({ sector });
    expect(sources.map((source) => source.questId)).toEqual([iron]);
    const [other] = sources;
    if (!other) throw new Error("Missing iron");
    await walk(other.x, other.y);
    const started = await caller.gathering.work({ ...other, action: "start" });
    if (!started.success || !started.userPatch) throw new Error(started.message);
    const { userData: profile } = await caller.profile.getUser();
    for (const response of [started.userPatch, profile]) {
      expect(response?.userQuests?.map((q) => q.questId)).toEqual([iron]);
      expect(response?.questData?.map((t) => t.id)).toEqual([iron]);
    }
    await walk(site.x, site.y);
    expect(
      (
        await caller.gathering.work({
          ...site,
          revision: timer.deadline,
          action: "start",
        })
      ).success,
    ).toBe(false);
    await publish(false, timer.deadline + 1000);
    const { user } = await fetchUpdatedUser({ client: db, userId });
    expect(user?.questData?.find((t) => t.id === questId)).toEqual(paused);
    const copper = (await caller.gathering.sources({ sector })).find(
      (source) => source.questId === questId,
    );
    if (!copper) throw new Error("Missing republished copper");
    expect(copper.timer).toBeUndefined();
    expect(await caller.gathering.work({ ...copper, action: "start" })).toMatchObject({
      success: true,
      resumedTimerOnly: true,
    });
  });
  it.each(["closed", "restarted", "replaced"])(
    "drops hidden field work when its history was %s",
    async (change) => {
      const { db, timer } = await setup();
      await db.update(quest).set({ hidden: true, updatedAt: new Date(timer.deadline) });
      await db
        .update(questHistory)
        .set(
          change === "closed"
            ? { endAt: new Date(timer.deadline) }
            : change === "restarted"
              ? { startedAt: new Date(timer.deadline) }
              : { id: "another-attempt" },
        );
      const { user } = await fetchUpdatedUser({ client: db, userId });
      expect(user?.questData).toEqual([]);
    },
  );
  it("keeps unreleased deposits out of both ordinary and staff play-as-player rotations", async () => {
    const db = await getTestDatabase();
    const caller = callerForDatabase(appRouter, userId, db);
    const definition = await db.query.quest.findFirst();
    if (!definition) throw new Error("Missing definition");
    await db
      .update(sectorMap)
      .set({
        normalizedJson: {
          ...map,
          anchors: map.anchors.filter((a) => a.key === "spawn.default"),
        },
      })
      .where(eq(sectorMap.id, "map-a"));
    const visible = await caller.gathering.sources({ sector });
    const hiddenId = "6ZJXM2gA85XXlLc5jwjPQ";
    await insertQuests([
      { ...definition, id: hiddenId, hidden: true, name: "Fractured Ore" },
    ]);
    expect(await caller.gathering.sources({ sector })).toEqual(visible);
    await db
      .update(userData)
      .set({ role: "CONTENT" })
      .where(eq(userData.userId, userId));
    const site = (await caller.gathering.sources({ sector })).find(
      (q) => q.questId === hiddenId,
    );
    if (!site) throw new Error("Missing editor preview");
    expect(site.appearance.name).toBe("Fractured Ore");
    await db
      .update(userData)
      .set({ playsAsPlayer: true, longitude: site.x, latitude: site.y })
      .where(eq(userData.userId, userId));
    expect(await caller.gathering.sources({ sector })).toEqual(visible);
    expect((await caller.gathering.work({ ...site, action: "start" })).success).toBe(
      false,
    );
    expect(await db.query.questHistory.findMany()).toHaveLength(0);
  });
  it.each([false, true])(
    "keeps only successful bonus units in passive gathering milestones across reloads (hit: %s)",
    async (hit) => {
      const db = await getTestDatabase();
      await db.update(item).set({ trackHistory: true }).where(eq(item.id, itemId));
      const achievement = "gather-bonuses";
      const levelAward = "reached-level";
      const source = await db.query.quest.findFirst({ where: eq(quest.id, questId) });
      if (!source) throw new Error("Missing contract");
      await db
        .update(quest)
        .set({
          content: {
            ...source.content,
            reward: {
              ...source.content.reward,
              reward_gathering_items: true,
              reward_gathering_items_ids: [itemId],
            },
          },
        })
        .where(eq(quest.id, questId));
      await db
        .update(userData)
        .set({
          gatheringExperience: GATHERING_REQUIRED_EXP["D RANK"],
          tutorialOn: false,
        })
        .where(eq(userData.userId, userId));
      await insertQuests([
        {
          id: achievement,
          questType: "achievement",
          hidden: false,
          consecutiveObjectives: false,
          content: {
            objectives: [2, 3, 4].map((value) =>
              SimpleObjective.parse({
                id: `count-${value}`,
                task: "herbs_gathered",
                value,
              }),
            ),
            reward: QuestReward.parse({ reward_money: 200 }),
          },
        },
        {
          id: levelAward,
          questType: "achievement",
          hidden: false,
          content: {
            objectives: [
              SimpleObjective.parse({ id: "level", task: "user_level", value: 30 }),
            ],
            reward: QuestReward.parse({ reward_money: 100 }),
          },
        },
      ]);
      const { caller, timer, finish } = await setup();
      setSystemTime(timer.deadline);
      vi.spyOn(Math, "random").mockReturnValue(hit ? 0.1 : 0.9);
      const paid = await caller.gathering.work(finish);
      expect(paid).toMatchObject({ success: true, bonusUnits: hit ? 1 : 0 });
      expect(paid.message).toBe(`${hit ? 5 : 4} × Native copper`);
      expect((await caller.gathering.work(finish)).success).toBe(false);
      // A retry must not duplicate the pickup, the rank roll or the authored reward.
      const history = await db
        .select()
        .from(itemHistory)
        .orderBy(asc(itemHistory.chance));
      const sourceItem = { questId, itemId, userId };
      expect(history).toMatchObject([
        { ...sourceItem, kind: "REWARD", quantity: 1, chance: null, roll: null },
        {
          ...sourceItem,
          kind: hit ? "REWARD" : "ROLL_MISS",
          quantity: 1,
          chance: 15,
          roll: hit ? 10 : 90,
        },
        {
          ...sourceItem,
          kind: "REWARD",
          quantity: 3,
          chance: 100,
          roll: hit ? 10 : 90,
        },
      ]);
      const saved = async () =>
        (await db.query.userData.findFirst())?.questData
          ?.find((t) => t.id === achievement)
          ?.goals.map((goal) => goal.value);
      expect(await saved()).toEqual(hit ? [1, 1, 1] : undefined);
      await caller.quests.checkRewards({ questId: levelAward });
      expect(
        await db.query.questHistory.findFirst({
          where: eq(questHistory.questId, levelAward),
        }),
      ).toMatchObject({ completed: 1 });
      await fetchUpdatedUser({ client: db, userId });
      expect(await saved()).toEqual(hit ? [1, 1, 1] : undefined);
    },
  );

  it("crosses the gathering threshold once and keeps the badge on its own achievement claim", async () => {
    const db = await getTestDatabase();
    const threshold = GATHERING_REQUIRED_EXP["C RANK"];
    const achievement = "gatherer";
    await db
      .update(userData)
      .set({ gatheringExperience: threshold - 500, tutorialOn: false })
      .where(eq(userData.userId, userId));
    await db.insert(badge).values({
      id: achievement,
      name: "Gatherer",
      description: "C rank",
      image: "https://example.com/gatherer.webp",
    });
    await insertQuests([
      {
        id: achievement,
        name: "C Rank Gatherer",
        questType: "achievement",
        hidden: false,
        content: {
          objectives: [
            SimpleObjective.parse({
              id: "rank",
              task: "gathering_experience",
              value: threshold,
            }),
          ],
          reward: QuestReward.parse({
            reward_badges: [achievement],
            reward_prestige: 30000,
          }),
        },
      },
    ]);
    const { caller, timer, finish } = await setup();
    const claim = () => caller.quests.checkRewards({ questId: achievement });
    await claim();
    expect(await db.query.userBadge.findMany()).toHaveLength(0);
    setSystemTime(new Date(timer.deadline));
    const paid = await caller.gathering.work(finish);
    expect(paid).toMatchObject({
      success: true,
      promotedTo: "C RANK",
      experience: 500,
    });
    expect(await db.query.userBadge.findMany()).toHaveLength(0);
    expect(await db.query.userData.findFirst()).toMatchObject({
      gatheringExperience: threshold,
      villagePrestige: 200,
    });
    await Promise.all([claim(), claim()]);
    await claim();
    expect(await db.query.userBadge.findMany()).toMatchObject([
      { userId, badgeId: achievement },
    ]);
    expect(await db.query.userData.findFirst()).toMatchObject({
      gatheringExperience: threshold,
      villagePrestige: 30200,
    });
    expect(
      await db.query.questHistory.findMany({
        where: eq(questHistory.questId, achievement),
      }),
    ).toMatchObject([{ completed: 1, previousCompletes: 1 }]);
  });
  it("holds work across refreshes and pays both parts of the collection once across tabs", async () => {
    const { db, caller, site, timer, finish } = await setup();
    expect(timer.deadline - timer.start).toBe(12000);
    expect((await caller.gathering.work({ ...site, action: "start" })).success).toBe(
      false,
    );
    setSystemTime(new Date(timer.deadline - 1));
    expect((await caller.gathering.work(finish)).success).toBe(false);
    setSystemTime(new Date(timer.deadline));
    expect((await caller.quests.checkRewards({ questId })).success).toBe(false);
    expect(await db.query.userItem.findMany()).toHaveLength(0);
    const claims = await Promise.all([
      caller.gathering.work(finish),
      caller.gathering.work(finish),
    ]);
    expect(claims.filter((c) => c.success)).toHaveLength(1);
    expect(claims.find((claim) => claim.success)).toMatchObject({
      experience: 500,
      money: 1000,
      prestige: 200,
    });
    expect(claims.find((claim) => !claim.success)).not.toHaveProperty("prestige");
    // A delayed abandonment after pickup must not describe a paid run as abandoned.
    expect(await caller.quests.abandon({ id: questId })).toMatchObject({
      success: true,
      message: "This quest is no longer active.",
    });
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      completed: 1,
      previousCompletes: 1,
      previousAttempts: 1,
    });
    expect(await db.query.userData.findFirst()).toMatchObject({
      gatheringExperience: 500,
      money: 1000,
      villagePrestige: 200,
    });
    expect((await db.query.userItem.findMany()).map((i) => i.quantity).sort()).toEqual([
      1, 3,
    ]);
    expect((await caller.gathering.work(finish)).success).toBe(false);
    const [next] = await caller.gathering.sources({ sector });
    expect(next).toMatchObject({ x: 8, y: 6, generation: 1 });
    if (!next) throw new Error("Missing replenished site");
    expect((await caller.gathering.work({ ...next, action: "start" })).success).toBe(
      false,
    );
  });
  it("interrupts the stored timer when Energy settlement projects achievements last", async () => {
    const db = await getTestDatabase();
    const target = getSectorNeighborIds(sector).east;
    await db.insert(sectorMap).values({
      id: "map-b",
      name: "Forest",
      sector: target,
      width: map.width,
      height: map.height,
      normalizedJson: makeMap(map.width, map.height, undefined, { sector: target }),
      status: "PUBLISHED",
    });
    const herbs = QuestTracker.parse({
      id: "herbalist",
      goals: [{ id: "herbs", value: 1 }],
    });
    await insertQuests([
      {
        id: herbs.id,
        questType: "achievement",
        hidden: false,
        content: {
          objectives: [
            SimpleObjective.parse({ id: "herbs", task: "herbs_gathered", value: 100 }),
          ],
          reward: QuestReward.parse({}),
        },
      },
    ]);
    await db
      .update(userData)
      .set({ curEnergy: 0, questData: [herbs], tutorialOn: false });
    await queueEnergy(userId, [{ stat: "offence", energy: 40 }]);
    const { caller, timer } = await setup();
    const before = (await db.query.userData.findFirst())?.questData;
    expect(before?.map((t) => t.id)).toEqual([herbs.id, questId]);
    const field = before?.[1]?.fieldWork;
    if (!field) throw new Error("Missing field receipt");
    expect(field.timer).toEqual(timer);
    const move = await caller.travel.startGlobalMove({ sector: target });
    expect(move.success, move.message).toBe(true);
    const saved = await db.query.userData.findFirst();
    expect(saved).toMatchObject({ sector: target, energyQueueHead: 0 });
    expect(saved?.questData?.[0]).toEqual(before?.[0]);
    expect(saved?.questData?.[1]?.fieldWork).toEqual({ ...field, timer: undefined });
  });
  it("cancels work on a silent round trip, including stale finish and cancel actions", async () => {
    const { db, caller, site, timer, finish, walk } = await setup();
    for (const x of [5, 4]) {
      const move = await walk(x, 3);
      expect(move.interruptedFieldTimerId).toBe(x === 5 ? timer.id : undefined);
    }
    setSystemTime(new Date(timer.deadline));
    expect((await caller.gathering.work(finish)).success).toBe(false);
    const retry = await caller.gathering.work({ ...site, action: "start" });
    if (!retry.success || !retry.timer) throw new Error(retry.message);
    expect(retry.resumedTimerOnly).toBe(true);
    expect(retry.timer.id).not.toBe(timer.id);
    expect((await caller.gathering.work({ ...finish, action: "cancel" })).success).toBe(
      false,
    );
    expect(
      (
        await caller.gathering.work({
          ...finish,
          action: "cancel",
          timerId: retry.timer.id,
        })
      ).success,
    ).toBe(true);
    expect(await db.query.userItem.findMany()).toHaveLength(0);
  });
  it("preserves the live field attempt when a stale companion assignment collides at insert", async () => {
    const database = await getTestDatabase();
    const [snapshot, definition] = await Promise.all([
      fetchUpdatedUser({ client: database, userId }),
      database.query.quest.findFirst(),
    ]);
    if (!snapshot.user || !definition) throw new Error("Missing collector");
    const { db, caller, timer, finish } = await setup();
    await upsertQuestEntry(db, snapshot.user, definition, "pet_task", null);
    expect(
      (await db.query.userData.findFirst())?.questData?.[0]?.fieldWork?.timer,
    ).toEqual(timer);
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      previousAttempts: 1,
      startedAt: new Date(timer.start),
    });
    setSystemTime(new Date(timer.deadline));
    expect((await caller.gathering.work(finish)).success).toBe(true);
  });
  it("keeps a field timer started during an unrelated quest abandonment", async () => {
    const db = await getTestDatabase();
    const id = "story";
    await insertQuests([{ id, questType: "story", hidden: false }]);
    await insertQuestHistory([{ userId, questId: id, questType: "story" }]);
    const raced = beforeStatements(db, questHistory, [setup]);
    const stale = callerForDatabase(appRouter, userId, raced);
    expect((await stale.quests.abandon({ id })).success).toBe(false);
    const story = () =>
      db.query.questHistory.findFirst({ where: eq(questHistory.questId, id) });
    expect((await story())?.endAt).toBeNull();

    const caller = callerForDatabase(appRouter, userId, db);
    const before = await db.query.userData.findFirst();
    const retry = await caller.quests.abandon({ id });
    expect(retry.success).toBe(true);
    expect((await story())?.endAt).toBeInstanceOf(Date);
    const after = await db.query.userData.findFirst();
    expect(after!.updatedAt.getTime()).toBeGreaterThan(before!.updatedAt.getTime());
    expect(retry.userPatch?.updatedAt).toEqual(after!.updatedAt);
    const [site] = await caller.gathering.sources({ sector });
    expect(site?.timer).toBeDefined();
  });
  it("abandons a field receipt without a payout and never accepts its stale timer again", async () => {
    const { db, caller, site, timer, finish } = await setup();
    expect((await caller.quests.abandon({ id: questId })).success).toBe(true);
    setSystemTime(new Date(timer.deadline));
    const retry = await caller.gathering.work({ ...site, action: "start" });
    if (!retry.success || !retry.timer) throw new Error(retry.message);
    expect((await caller.gathering.work(finish)).success).toBe(false);
    expect(await db.query.userItem.findMany()).toHaveLength(0);
    setSystemTime(new Date(retry.timer.deadline));
    expect(
      (await caller.gathering.work({ ...finish, timerId: retry.timer.id })).success,
    ).toBe(true);
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      previousAttempts: 2,
      previousCompletes: 1,
    });
  });
  it("lets a designer place a paired collection and keeps the pickup separate from contract quantities", async () => {
    const db = await getTestDatabase();
    const definition = await db.query.quest.findFirst();
    if (!definition) throw new Error("Missing definition");
    const objective = fieldObjective(definition);
    if (!objective) throw new Error("Missing collection");
    const authored = {
      ...definition,
      id: "custom-source",
      content: { ...definition.content, objectives: [objective] },
    };
    expect(fieldObjective(authored)).toBeUndefined();
    objective.resourceKind = "crystal";
    objective.resourceHabitat = "shore";
    objective.sectorType = "random";
    objective.resourceBiome = "snow";
    expect(resourceProfile(authored)).toMatchObject({
      kind: "crystal",
      habitat: "shore",
      biome: "snow",
    });
    const user = { sector, userId };
    const seam = resourceSectors(authored, user, 0);
    expect(seam.length).toBeGreaterThan(0);
    expect(
      seam.every((s) => getSectorTileType(s) === 3 && s !== 335 && s !== 222),
    ).toBe(true);
    expect(resourceSectors(authored, { ...user, sector: 177 }, 0)).toEqual(seam);
    expect(resourceSectors(authored, user, 1).some((s) => seam.includes(s))).toBe(
      false,
    );
    objective.sectorType = "specific";
    objective.sector = sector;
    objective.collectItemIds.push("silver");
    objective.reward_items.push({ ids: ["silver"], number: 100, quantity: 1 });
    await insertItems([{ id: "silver", name: "Silver" }]);
    await db
      .update(quest)
      .set({ content: authored.content })
      .where(eq(quest.id, questId));
    const { caller, timer, finish } = await setup();
    setSystemTime(new Date(timer.deadline));
    expect((await caller.gathering.work(finish)).success).toBe(true);
    const items = await db.query.userItem.findMany();
    expect(
      items.filter((i) => i.itemId === "silver").reduce((n, i) => n + i.quantity, 0),
    ).toBe(2);
    expect(
      items.filter((i) => i.itemId === itemId).reduce((n, i) => n + i.quantity, 0),
    ).toBe(4);
  });
  it("does not grant a changed contract or credit an old revision", async () => {
    const { db, caller, timer, finish } = await setup();
    await db
      .update(quest)
      .set({ updatedAt: new Date(timer.deadline) })
      .where(eq(quest.id, questId));
    setSystemTime(new Date(timer.deadline));
    expect((await caller.gathering.work(finish)).success).toBe(false);
    expect(await db.query.userItem.findMany()).toHaveLength(0);
    const [site] = await caller.gathering.sources({ sector });
    expect(site?.timer).toBeUndefined();
    if (!site) throw new Error("Missing revised source");
    expect((await caller.gathering.work({ ...site, action: "start" })).success).toBe(
      true,
    );
  });
  it("never moves a running timer when repopulating a site on unchanged terrain", async () => {
    const { db, caller, timer, finish } = await setup();
    const saved = await db.query.userData.findFirst();
    const trackers = saved?.questData;
    const goal = trackers?.[0]?.goals[0];
    if (!trackers || !goal) throw new Error("Missing field receipt");
    // Its last accepted position belongs to a different placement of this species.
    goal.longitude = 9;
    await db
      .update(userData)
      .set({ questData: trackers })
      .where(eq(userData.userId, userId));
    setSystemTime(new Date(timer.deadline));
    const [site] = await caller.gathering.sources({ sector });
    if (!site) throw new Error("Missing redistributed source");
    expect(site.timer).toBeUndefined();
    expect((await caller.gathering.work(finish)).success).toBe(false);
    const started = await caller.gathering.work({ ...site, action: "start" });
    if (!started.success || !started.timer) throw new Error(started.message);
    expect(started.timer.id).not.toBe(timer.id);
    expect(started.timer.deadline).toBeGreaterThan(timer.deadline);
    expect(await db.query.userItem.findMany()).toHaveLength(0);
  });
  it("keeps rank grants and non-gathering drop tables off physical sources", async () => {
    const db = await getTestDatabase();
    const definition = await db.query.quest.findFirst();
    if (!definition) throw new Error("Missing collection");
    definition.content.reward.reward_rank = "JONIN";
    expect(fieldObjective(definition)).toBeUndefined();
    definition.content.reward.reward_rank = "NONE";
    const objective = fieldObjective(definition);
    if (!objective) throw new Error("Missing collection");
    objective.reward_hunter_items = true;
    expect(fieldObjective(definition)).toBeUndefined();
  });
  it("withholds the harvest when a newer map goes live before the receipt closes", async () => {
    const { db, timer, finish } = await setup();
    setSystemTime(new Date(timer.deadline));
    const publish = () =>
      db.insert(sectorMap).values({
        id: "map-b",
        version: 2,
        name: "Mine",
        sector,
        width: map.width,
        height: map.height,
        normalizedJson: {
          ...map,
          anchors: map.anchors.map((a) => (a.x === finish.x ? { ...a, x: 5 } : a)),
        },
        status: "PUBLISHED",
      });
    const raced = inTransactions(db, (tx) =>
      beforeStatements(tx, questHistory, [publish]),
    );
    const caller = callerForDatabase(appRouter, userId, raced);
    expect((await caller.gathering.work(finish)).success).toBe(false);
    expect(await db.query.sectorMap.findMany()).toHaveLength(2);
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      completed: 0,
      previousCompletes: 0,
      endAt: null,
    });
    expect(await db.query.userData.findFirst()).toMatchObject({
      money: 0,
      gatheringExperience: 0,
    });
    expect(await db.query.userItem.findMany()).toHaveLength(0);
  });
  it("fails closed after a map publication or an inventory failure", async () => {
    const { db, caller, timer, finish } = await setup();
    setSystemTime(new Date(timer.deadline));
    await db
      .update(userData)
      .set({ status: "ASLEEP", autoWakeUp: true })
      .where(eq(userData.userId, userId));
    await db.delete(item).where(eq(item.id, itemId));
    await expect(caller.gathering.work(finish)).rejects.toThrow(
      "Missing gathering material",
    );
    expect(await db.query.questHistory.findFirst()).toMatchObject({
      completed: 0,
      previousCompletes: 0,
    });
    expect(await db.query.userData.findFirst()).toMatchObject({
      status: "ASLEEP",
      money: 0,
      gatheringExperience: 0,
    });
    await db
      .update(sectorMap)
      .set({ status: "ARCHIVED" })
      .where(eq(sectorMap.id, "map-a"));
    expect((await caller.gathering.work(finish)).success).toBe(false);
  });
});
