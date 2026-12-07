/** Pin the profile read's notification waves and the farm counts it reports. */
import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  dungeonMember,
  dungeonRun,
  farmPlot,
  jutsu,
  jutsuLoadout,
  notification,
  staffApplication,
  staffApplicationApproval,
  survey,
  surveyResponse,
  userData,
  userJutsu,
  userVote,
  village,
} from "@/drizzle/schema";
import { getWorldCyclePosition } from "@/libs/dayNight";
import { NO_JUTSU_EQUIPPED_NOTIFICATION } from "@/libs/userNotifications";
import { profileRouter } from "@/server/api/routers/profile";
import { invalidateOpenSurveys } from "@/server/utils/caches/openSurveys";
import { dungeonBattleState, dungeonContent } from "../../../../setup/dungeon";
import { insertJutsus, insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  recordQueries,
  resetTables,
} from "../../../../setup/testDatabase";
import { readUser } from "../../../../setup/userReads";

const STAFF_ID = "profile-tail-staff";
const PLAYER_ID = "profile-tail-player";
const HOUR_MS = 3600000;

describeWithDatabase("profile read notification waves", () => {
  let announcementIds: number[];
  beforeEach(async () => {
    await resetTables(
      userData,
      userVote,
      village,
      dungeonRun,
      dungeonMember,
      notification,
      survey,
      surveyResponse,
      farmPlot,
      jutsu,
      jutsuLoadout,
      userJutsu,
      staffApplication,
      staffApplicationApproval,
    );
    await insertUsers(
      [STAFF_ID, PLAYER_ID].map((userId) => ({
        userId,
        username: userId,
        role: userId === STAFF_ID ? ("CODING-ADMIN" as const) : ("USER" as const),
        status: "AWAKE" as const,
        level: 50,
        rank: "JONIN" as const,
        villageId: "home",
        sector: 1,
        regenAt: new Date(),
        updatedAt: new Date(),
      })),
    );
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "home", name: "Home", kageId: "other", sector: 1 });
    const announcements = await db
      .insert(notification)
      .values(
        ["Older news", "Latest news"].map((content, index) => ({
          userId: STAFF_ID,
          content,
          createdAt: new Date(Date.now() - (2 - index) * HOUR_MS),
        })),
      )
      .$returningId();
    announcementIds = announcements.map((entry) => entry.id);
    // Settle first-read bookkeeping (vote rows) so later reads measure the steady state.
    await Promise.all(
      [STAFF_ID, PLAYER_ID].map(async (id) =>
        (await callerFor(profileRouter, id)).getUser(),
      ),
    );
  });

  it("notifies players of unanswered surveys and clears answered or closed surveys", async () => {
    const db = await getTestDatabase();
    const caller = await callerFor(profileRouter, PLAYER_ID);
    await db.insert(survey).values({
      id: "profile-survey",
      title: "Game feedback",
      description: "Your thoughts",
    });
    await invalidateOpenSurveys();
    const opened = await caller.getUser();
    expect(opened.notifications).toContainEqual({
      href: "/manual/opinions#surveys",
      name: "Unanswered Surveys",
      color: "blue",
    });
    await db.insert(surveyResponse).values({
      id: "profile-response",
      userId: PLAYER_ID,
      surveyId: "profile-survey",
      score: 3,
      description: "Feedback",
    });
    expect(
      (await caller.getUser()).notifications.some(
        (notice) => notice.href === "/manual/opinions#surveys",
      ),
    ).toBe(false);
    await db.delete(surveyResponse);
    await db.update(survey).set({ isActive: false });
    await invalidateOpenSurveys();
    expect(
      (await caller.getUser()).notifications.some(
        (notice) => notice.href === "/manual/opinions#surveys",
      ),
    ).toBe(false);
  });

  it.each([false, true])(
    "uses actual equipment when saved loadout membership disagrees (equipped=%s)",
    async (equipped) => {
      const db = await getTestDatabase();
      await insertJutsus([{ id: "sonic-slash", name: "Sonic Slash" }]);
      await db.insert(jutsuLoadout).values({
        id: "notification-loadout",
        userId: PLAYER_ID,
        jutsuIds: equipped ? [] : ["sonic-slash"],
      });
      await db
        .update(userData)
        .set({
          jutsuLoadout: "notification-loadout",
          tutorialOn: false,
        })
        .where(eq(userData.userId, PLAYER_ID));
      await db.insert(userJutsu).values([
        { id: "player-jutsu", userId: PLAYER_ID, jutsuId: "sonic-slash", equipped },
        { id: "staff-jutsu", userId: STAFF_ID, jutsuId: "sonic-slash", equipped: true },
      ]);
      const { result } = await readProfile(PLAYER_ID);
      expect(result.userData?.jutsus).toEqual(
        equipped ? [{ jutsuId: "sonic-slash" }] : [],
      );
      expect(result.notifications.includes(NO_JUTSU_EQUIPPED_NOTIFICATION)).toBe(
        !equipped,
      );
      // The equipment check also works before a default loadout has been selected.
      await db
        .update(userData)
        .set({ jutsuLoadout: null })
        .where(eq(userData.userId, PLAYER_ID));
      expect(
        (await readProfile(PLAYER_ID)).result.notifications.includes(
          NO_JUTSU_EQUIPPED_NOTIFICATION,
        ),
      ).toBe(!equipped);
    },
  );

  it("claims a dungeon queue and reads announcements in one wave after the profile read", async () => {
    const quiet = await readProfile(STAFF_ID);
    await seedLobby(STAFF_ID);
    await setUnread(STAFF_ID, announcementIds);
    const busy = await readProfile(STAFF_ID);

    // The queue claim and the feed share one wave; the guarded announcement claim follows it.
    expect(busy.roundTrips - quiet.roundTrips).toBe(2);
    expect(busy.result.userData?.status).toBe("QUEUED");
    const names = busy.result.notifications.map((link) => link.name);
    expect(names[0]).toBe("Active Dungeon Squad");
    expect(busy.result.notifications.filter((link) => link.color === "toast")).toEqual([
      expect.objectContaining({
        name: '<div class="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-3 gap-y-2"> <strong>2 new announcements</strong> <a href="/event" class="link-inline whitespace-nowrap">View history</a> </div>',
        href: "/event",
      }),
    ]);
    expect(await readUser(STAFF_ID)).toMatchObject({
      status: "QUEUED",
      unreadNotifications: 0,
      unreadNotificationIds: [],
    });
  });

  it("delivers announcements once, after the feed is read", async () => {
    const quiet = await readProfile(PLAYER_ID);
    await setUnread(PLAYER_ID, announcementIds.slice(-1));
    const first = await readProfile(PLAYER_ID);
    const second = await readProfile(PLAYER_ID);

    expect(first.roundTrips - quiet.roundTrips).toBe(2);
    expect(first.result.notifications).toContainEqual(
      expect.objectContaining({ name: "Latest news", href: "/event", color: "toast" }),
    );
    expect(await readUser(PLAYER_ID)).toMatchObject({
      unreadNotifications: 0,
      unreadNotificationIds: [],
    });
    expect(second.roundTrips).toBe(quiet.roundTrips);
    expect(second.result.notifications.map((link) => link.name)).not.toContain(
      "Latest news",
    );
  });

  it("counts ready and unwatered plots in the profile read", async () => {
    const db = await getTestDatabase();
    const now = Date.now();
    const cycleStart = getWorldCyclePosition(new Date(now)).cycleStart;
    const plot = (
      slotIndex: number,
      values: Partial<typeof farmPlot.$inferInsert>,
      userId = PLAYER_ID,
    ) => ({ id: `plot-${userId}-${slotIndex}`, userId, slotIndex, ...values });
    await db.insert(farmPlot).values([
      // Ready to harvest, watered or not.
      plot(0, { seedItemId: "seed", finishAt: new Date(now - HOUR_MS) }),
      plot(1, {
        seedItemId: "seed",
        finishAt: new Date(now - 1000),
        lastWateredAt: new Date(now),
      }),
      // Growing and never watered, or last watered before the current cycle.
      plot(2, { seedItemId: "seed", finishAt: new Date(now + HOUR_MS) }),
      plot(3, {
        seedItemId: "seed",
        finishAt: new Date(now + HOUR_MS),
        lastWateredAt: new Date(cycleStart - 60000),
      }),
      plot(4, {
        seedItemId: "seed",
        finishAt: new Date(now + HOUR_MS),
        lastWateredAt: new Date(cycleStart - 60000),
      }),
      // Growing and watered this cycle, empty, or someone else's.
      plot(5, {
        seedItemId: "seed",
        finishAt: new Date(now + HOUR_MS),
        lastWateredAt: new Date(Math.max(cycleStart, now - 1000)),
      }),
      plot(6, { finishAt: new Date(now - HOUR_MS) }),
      plot(0, { seedItemId: "seed", finishAt: new Date(now - HOUR_MS) }, STAFF_ID),
    ]);

    const { result, statements } = await readProfile(PLAYER_ID);

    expect(result.notifications).toContainEqual(
      expect.objectContaining({ name: "2 farm crops are ready to harvest" }),
    );
    expect(result.notifications).toContainEqual(
      expect.objectContaining({ name: "3 farm plants are ready to water" }),
    );
    expect(
      statements.filter((statement) => /from `?FarmPlot`?/i.test(statement)),
    ).toEqual([expect.stringMatching(/^select `userId`/)]);
  });

  it("counts the staff queues a role shows in the profile read", async () => {
    const db = await getTestDatabase();
    await db.insert(staffApplication).values(
      ["reviewed", "waiting", "decided"].map((id) => ({
        id,
        applicantUserId: PLAYER_ID,
        targetRole: "MODERATOR" as const,
        conversationId: id,
        state: id === "decided" ? ("APPROVED" as const) : ("PENDING" as const),
      })),
    );
    await db.insert(staffApplicationApproval).values([
      // This approver's own vote, and another approver's vote, which still leaves it waiting.
      {
        id: "own",
        applicationId: "reviewed",
        approverUserId: STAFF_ID,
        group: "CODING-ADMIN",
      },
      {
        id: "other",
        applicationId: "waiting",
        approverUserId: PLAYER_ID,
        group: "CODING-ADMIN",
      },
    ]);

    const staff = await readProfile(STAFF_ID);
    const player = await readProfile(PLAYER_ID);

    expect(staff.result.notifications).toContainEqual(
      expect.objectContaining({ name: "Applications (1)", notificationCount: 1 }),
    );
    expect(
      player.result.notifications.some((link) => link.name.startsWith("Applications")),
    ).toBe(false);
    for (const { statements } of [staff, player]) {
      expect(
        statements.filter((statement) =>
          /StaffApplication|ContentProposal/.test(statement),
        ),
      ).toEqual([expect.stringMatching(/^select `userId`/)]);
    }
  });
});

/** Read the profile through the router, recording its statements and sequential waves. */
const readProfile = async (userId: string) => {
  const caller = await callerFor(profileRouter, userId);
  return recordQueries(() => caller.getUser());
};

/** Reserve an open lobby slot for `userId`. */
const seedLobby = async (userId: string) => {
  const db = await getTestDatabase();
  await db.insert(dungeonRun).values({
    id: "lobby",
    dungeonId: "definition",
    leaderId: userId,
    content: dungeonContent(),
    state: { ...dungeonBattleState().runState, memberIds: [userId] },
    status: "LOBBY",
    version: 0,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + HOUR_MS),
  });
  await db
    .insert(dungeonMember)
    .values({ runId: "lobby", userId, activeUserId: userId });
};

/** Queue the addressed global announcements for `userId`. */
const setUnread = async (userId: string, announcementIds: number[]) =>
  (await getTestDatabase())
    .update(userData)
    .set({
      unreadNotifications: announcementIds.length,
      unreadNotificationIds: announcementIds,
    })
    .where(eq(userData.userId, userId));
