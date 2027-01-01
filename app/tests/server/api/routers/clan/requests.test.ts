import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  CLAN_CREATE_RYO_COST,
  CLAN_MAX_MEMBERS,
  VILLAGE_SYNDICATE_ID,
} from "@/drizzle/constants";
import {
  clan,
  userData,
  userRequest,
  village,
  villageStructure,
  war,
} from "@/drizzle/schema";
import { Pusher } from "@/libs/pusher";
import { selectAllVillagesForUpdate } from "@/queries/worldWar";
import { clanRouter } from "@/server/api/routers/clan";
import { fetchProgressionProfileUser } from "@/server/utils/profileDefinitions";
import { insertClans, insertUsers } from "../../../../setup/factories";
import { beforeStatements, withoutTransactions } from "../../../../setup/statements";
import {
  callerFor,
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  lockWaitObserved,
  recordQueries,
  resetTables,
} from "../../../../setup/testDatabase";

describeWithDatabase("clan request visibility", () => {
  beforeEach(async () => {
    await resetTables(userRequest, clan, userData);
    await insertUsers(
      ["leader", "coleader", "member", "applicant", "outsider"].map((userId) => ({
        userId,
        username: userId,
        clanId: ["leader", "coleader", "member"].includes(userId) ? "clan" : null,
      })),
    );
    const db = await getTestDatabase();
    await insertClans([
      {
        id: "clan",
        name: "Clan",
        villageId: "v",
        leaderId: "leader",
        coLeader1: "coleader",
      },
    ]);
    await db.insert(userRequest).values([
      {
        id: "join",
        senderId: "applicant",
        receiverId: "leader",
        status: "PENDING",
        type: "CLAN",
      },
      {
        id: "private",
        senderId: "outsider",
        receiverId: "member",
        status: "PENDING",
        type: "CLAN",
      },
    ]);
  });

  it.each(["leader", "coleader"])(
    "returns requests to authorized %s without serial clan reads",
    async (userId) => {
      const caller = await callerFor(clanRouter, userId);
      const measured = await recordQueries(() =>
        caller.getRequests({ clanLeaderId: "leader" }),
      );
      expect(measured.result.map(({ id }) => id)).toEqual(["join"]);
      expect(measured.statements).toHaveLength(2);
    },
  );

  it("discards speculative requests for ordinary clan members", async () => {
    const member = await callerFor(clanRouter, "member");
    expect(await member.getRequests({ clanLeaderId: "leader" })).toEqual([]);
  });

  it("uses the caller's own requests for applicants regardless of the supplied leader", async () => {
    const applicant = await callerFor(clanRouter, "outsider");
    expect(
      (await applicant.getRequests({ clanLeaderId: "leader" })).map(({ id }) => id),
    ).toEqual(["private"]);
  });

  it("keeps unanswered requests listed past the 12-hour window of answered ones", async () => {
    const db = await getTestDatabase();
    const twoDaysAgo = new Date(Date.now() - 48 * 3600_000);
    await db.insert(userRequest).values([
      {
        id: "waiting",
        senderId: "outsider",
        receiverId: "leader",
        status: "PENDING",
        type: "CLAN",
        createdAt: twoDaysAgo,
      },
      {
        id: "answered",
        senderId: "outsider",
        receiverId: "leader",
        status: "REJECTED",
        type: "CLAN",
        createdAt: twoDaysAgo,
      },
    ]);
    const leader = await callerFor(clanRouter, "leader");
    expect(
      (await leader.getRequests({ clanLeaderId: "leader" })).map(({ id }) => id).sort(),
    ).toEqual(["join", "waiting"]);
  });

  it("counts pending join requests in the profile alerts of the clan's leadership only", async () => {
    const db = await getTestDatabase();
    const now = new Date();
    const alerts = async (userId: string) =>
      (
        await fetchProgressionProfileUser(db, userId, {
          alerts: { now, currentDayCycleStartedAt: now },
        })
      )?.alertCounts?.clanJoinRequests;
    expect(
      await Promise.all(["leader", "coleader", "member", "applicant"].map(alerts)),
    ).toEqual([1, 1, 0, 0]);
  });
});

describeWithDatabase("clan request authorization", () => {
  beforeEach(async () => {
    await resetTables(userRequest, clan, userData, village, war);
    await insertUsers([
      { userId: "leader-a", clanId: "a", villageId: "v", rank: "JONIN" },
      { userId: "leader-b", clanId: "b", villageId: "v", rank: "JONIN" },
      { userId: "applicant", villageId: "v", rank: "GENIN" },
    ]);
    const db = await getTestDatabase();
    await insertClans(
      ["a", "b"].map((id) => ({
        id,
        villageId: "v",
        leaderId: `leader-${id}`,
        leaderOrderId: id,
      })),
    );
    await db.insert(userRequest).values({
      id: "join-b",
      senderId: "applicant",
      receiverId: "leader-b",
      status: "PENDING",
      type: "CLAN",
    });
    vi.spyOn(Pusher.prototype, "trigger").mockResolvedValue(undefined);
  });
  afterEach(() => vi.restoreAllMocks());

  const storedRequest = async () =>
    (await getTestDatabase()).query.userRequest.findFirst({
      where: eq(userRequest.id, "join-b"),
    });
  const storedApplicant = async () =>
    (await getTestDatabase()).query.userData.findFirst({
      where: eq(userData.userId, "applicant"),
    });

  const seedFaction = async (hasHideout: boolean) => {
    const db = await getTestDatabase();
    const villageId = hasHideout ? "hideout" : VILLAGE_SYNDICATE_ID;
    await db.insert(village).values({
      id: villageId,
      name: "Faction",
      sector: 1,
      kageId: "leader-b",
      type: hasHideout ? "HIDEOUT" : "OUTLAW",
    });
    await db.update(clan).set({ villageId, hasHideout }).where(eq(clan.id, "b"));
    await db
      .update(userData)
      .set({ villageId, isOutlaw: true })
      .where(eq(userData.userId, "leader-b"));
    await db
      .update(userData)
      .set({ villageId: VILLAGE_SYNDICATE_ID, isOutlaw: true })
      .where(eq(userData.userId, "applicant"));
    return db;
  };

  it("hides another clan's requests from a leader who names its leader", async () => {
    const leader = await callerFor(clanRouter, "leader-a");
    expect(await leader.getRequests({ clanLeaderId: "leader-b" })).toEqual([]);
  });

  it.each(["acceptRequest", "rejectRequest"] as const)(
    "rejects %s on a request addressed to another clan",
    async (procedure) => {
      const leader = await callerFor(clanRouter, "leader-a");
      expect(await leader[procedure]({ id: "join-b" })).toMatchObject({
        success: false,
        message: "Request is not for your clan",
      });
      expect(await storedRequest()).toMatchObject({ status: "PENDING" });
      expect(await storedApplicant()).toMatchObject({ clanId: null });
    },
  );

  it("rejects accepting a cancelled request", async () => {
    await (await getTestDatabase())
      .update(userRequest)
      .set({ status: "CANCELLED" })
      .where(eq(userRequest.id, "join-b"));
    const leader = await callerFor(clanRouter, "leader-b");
    expect(await leader.acceptRequest({ id: "join-b" })).toMatchObject({
      success: false,
    });
    expect(await storedRequest()).toMatchObject({ status: "CANCELLED" });
    expect(await storedApplicant()).toMatchObject({ clanId: null });
  });

  it("answers a request from a deleted character without throwing", async () => {
    await (await getTestDatabase())
      .delete(userData)
      .where(eq(userData.userId, "applicant"));
    const leader = await callerFor(clanRouter, "leader-b");
    expect(await leader.acceptRequest({ id: "join-b" })).toMatchObject({
      success: false,
      message: "Requester not found",
    });
    expect(await storedRequest()).toMatchObject({ status: "PENDING" });
  });

  it("accepts a pending request addressed to the caller's clan", async () => {
    const leader = await callerFor(clanRouter, "leader-b");
    expect(await leader.acceptRequest({ id: "join-b" })).toMatchObject({
      success: true,
    });
    expect(await storedRequest()).toMatchObject({ status: "ACCEPTED" });
    expect(await storedApplicant()).toMatchObject({ clanId: "b" });
  });

  it.each([false, true])(
    "accepts in two serial statement waves (Syndicate=%s)",
    async (syndicate) => {
      if (syndicate) await seedFaction(false);
      const leader = await callerFor(clanRouter, "leader-b");
      const measured = await recordQueries(() =>
        leader.acceptRequest({ id: "join-b" }),
      );
      expect(measured.result).toMatchObject({ success: true });
      expect(measured.roundTrips, measured.statements.join("\n")).toBe(2);
    },
  );

  it.each([false, true])(
    "keeps the request pending if a World War starts while accepting a faction member (hideout=%s)",
    async (hasHideout) => {
      const db = await seedFaction(hasHideout);
      const leader = callerForDatabase(clanRouter, "leader-b", withoutTransactions(db));
      const { write, waited } = await db.transaction(async (tx) => {
        await selectAllVillagesForUpdate(tx);
        const write = leader.acceptRequest({ id: "join-b" });
        const waited = await lockWaitObserved({ table: "Village" });
        await tx
          .insert(war)
          .values({ id: "world", type: "WORLD_WAR", status: "ACTIVE" });
        return { write, waited };
      });
      const result = await write;
      expect(waited).toBe(true);
      expect(result.success).toBe(false);
      expect(result.message).toContain("World War");
      expect(await storedRequest()).toMatchObject({ status: "PENDING" });
      expect(await storedApplicant()).toMatchObject({
        clanId: null,
        villageId: VILLAGE_SYNDICATE_ID,
      });
    },
  );

  it("counts a concurrent faction acceptance before filling the last slot", async () => {
    const db = await seedFaction(false);
    await insertUsers([
      ...fillers(CLAN_MAX_MEMBERS - 2, "b"),
      {
        userId: "rival",
        username: "rival",
        villageId: VILLAGE_SYNDICATE_ID,
        isOutlaw: true,
        rank: "GENIN",
      },
    ]);
    await db.insert(userRequest).values({
      id: "rival-request",
      senderId: "rival",
      receiverId: "leader-b",
      status: "PENDING",
      type: "CLAN",
    });
    const leader = callerForDatabase(clanRouter, "leader-b", withoutTransactions(db));
    const race = await db.transaction(async (tx) => {
      // Pause the first count so both preflights see one seat available.
      await tx
        .select({ id: userData.userId })
        .from(userData)
        .where(eq(userData.userId, "filler-0"))
        .for("update");
      const first = leader.acceptRequest({ id: "rival-request" });
      const counting = await lockWaitObserved({
        table: "UserData",
        requestedMode: "X",
      });
      const second = leader.acceptRequest({ id: "join-b" });
      const waiting = await lockWaitObserved({ table: "Clan", requestedMode: "X" });
      return { first, second, counting, waiting };
    });
    expect((await race.first).success).toBe(true);
    expect((await race.second).success).toBe(false);
    expect(race.counting).toBe(true);
    expect(race.waiting).toBe(true);
    expect(await storedRequest()).toMatchObject({ status: "PENDING" });
    expect(await storedApplicant()).toMatchObject({ clanId: null });
    expect(
      await db.query.userData.findMany({
        columns: { userId: true },
        where: eq(userData.clanId, "b"),
      }),
    ).toHaveLength(CLAN_MAX_MEMBERS);
  });

  it("rejects a request to a full clan", async () => {
    await insertUsers(fillers(CLAN_MAX_MEMBERS - 1, "b"));
    const leader = await callerFor(clanRouter, "leader-b");
    expect(await leader.acceptRequest({ id: "join-b" })).toEqual({
      success: false,
      message: "clan is full",
    });
    expect(await storedRequest()).toMatchObject({ status: "PENDING" });
    expect(await storedApplicant()).toMatchObject({ clanId: null });
  });

  it("keeps a clan that fills after the read within its capacity", async () => {
    await insertUsers([
      ...fillers(CLAN_MAX_MEMBERS - 2, "b"),
      { userId: "late", username: "late", villageId: "v", rank: "GENIN" },
    ]);
    const db = await getTestDatabase();
    const raced = beforeStatements(db, userRequest, [
      () => db.update(userData).set({ clanId: "b" }).where(eq(userData.userId, "late")),
    ]);
    expect(
      await callerForDatabase(clanRouter, "leader-b", raced).acceptRequest({
        id: "join-b",
      }),
    ).toEqual({
      success: false,
      message: "The request changed or the clan is full. Refresh and try again",
    });
    expect(await storedRequest()).toMatchObject({ status: "PENDING" });
    expect(await storedApplicant()).toMatchObject({ clanId: null });
  });
});

/** Clan members that fill all but the given number of seats, the leader included. */
const fillers = (count: number, clanId: string) =>
  Array.from({ length: count }, (_, index) => ({
    userId: `filler-${index}`,
    username: `filler-${index}`,
    clanId,
    villageId: "v",
    rank: "GENIN" as const,
  }));

describeWithDatabase("clan creation and leadership", () => {
  beforeEach(async () => {
    await resetTables(villageStructure, village, clan, userData);
    const db = await getTestDatabase();
    await db
      .insert(village)
      .values({ id: "v", name: "Village", sector: 1, kageId: "leader" });
    await db.insert(villageStructure).values({
      id: "hall",
      name: "Clan Hall",
      image: "",
      villageId: "v",
      route: "/clanhall",
      level: 5,
    } as never);
    await insertUsers([
      { userId: "leader", clanId: "a", villageId: "v", rank: "JONIN" },
      { userId: "co1", clanId: "a", villageId: "v", rank: "JONIN" },
      { userId: "co2", clanId: "a", villageId: "v", rank: "JONIN" },
      {
        userId: "member",
        clanId: "a",
        villageId: "v",
        rank: "JONIN",
        money: CLAN_CREATE_RYO_COST,
        villagePrestige: 1000,
      },
    ]);
    await insertClans([
      {
        id: "a",
        name: "Alpha",
        villageId: "v",
        leaderId: "leader",
        coLeader1: "co1",
        coLeader2: "co2",
      },
    ]);
  });

  it("keeps existing members from founding another clan or paying for one", async () => {
    const member = await callerFor(clanRouter, "member");
    expect(await member.createClan({ villageId: "v", name: "Beta" })).toMatchObject({
      success: false,
      message: "Already in a clan",
    });
    expect(
      await (await getTestDatabase()).query.userData.findFirst({
        where: eq(userData.userId, "member"),
      }),
    ).toMatchObject({ clanId: "a", money: CLAN_CREATE_RYO_COST });
    expect(await (await getTestDatabase()).query.clan.findMany()).toHaveLength(1);
  });

  it("moves the old leader into the promoted co-leader's slot", async () => {
    const leader = await callerFor(clanRouter, "leader");
    expect(await leader.promoteMember({ clanId: "a", memberId: "co2" })).toMatchObject({
      success: true,
    });
    expect(
      await (await getTestDatabase()).query.clan.findFirst({ where: eq(clan.id, "a") }),
    ).toMatchObject({
      leaderId: "co2",
      coLeader1: "co1",
      coLeader2: "leader",
      coLeader3: null,
    });
  });
});
