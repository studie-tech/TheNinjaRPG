import { afterEach, describe, expect, it } from "bun:test";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import { clanRouter } from "@/server/api/routers/clan";
import { kageRouter } from "@/server/api/routers/kage";
import { villageRouter } from "@/server/api/routers/village";
import type { DrizzleClient } from "@/server/db";
import { resetServerModuleStubs, stubProfile } from "../../../setup/serverModules";
import { callerForDatabase } from "../../../setup/testDatabase";

const ACTIVE_WORLD_WAR = {
  id: "ww-active",
  status: "ACTIVE" as const,
  startedAt: new Date("2026-06-01T00:00:00Z"),
};

afterEach(() => {
  resetServerModuleStubs();
});

const makeWorldWarDb = ({
  rowsAffected = 0,
  activeWorldWar = ACTIVE_WORLD_WAR as typeof ACTIVE_WORLD_WAR | null,
  villageRow = {
    id: "v-shroud",
    name: "Shroud",
    type: "VILLAGE",
    sector: 20,
    kageId: "kage-shroud",
    joinable: true,
    structures: [{ route: "/clanhall", level: 5 }],
  },
  clanRow = {
    id: "f-clan",
    name: "Shadow Hideout",
    villageId: "f-hideout",
    leaderId: "leader-1",
    coLeader1: null,
    coLeader2: null,
    coLeader3: null,
    hasHideout: true,
    bank: 100_000_000,
    village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
    members: [],
  },
  requestRow = {
    id: "req-1",
    senderId: "applicant-1",
    receiverId: "leader-1",
    status: "PENDING",
    type: "CLAN",
    sender: {
      userId: "applicant-1",
      clanId: null,
      villageId: VILLAGE_SYNDICATE_ID,
      isOutlaw: true,
      rank: "JONIN",
    },
  },
  userRow = {
    userId: "actor-1",
    username: "Actor",
    role: "USER",
    isOutlaw: true,
    isBanned: false,
    status: "AWAKE",
    rank: "JONIN",
    villageId: "f-hideout",
    clanId: "f-clan",
    anbuId: null,
    reputationPoints: 100,
    money: 100_000_000,
    villagePrestige: 100_000,
    village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
    clan: {
      id: "f-clan",
      villageId: "f-hideout",
      hasHideout: true,
      leaderId: "leader-1",
      coLeader1: null,
      coLeader2: null,
      coLeader3: null,
      memberCount: 1,
    },
  },
}: {
  rowsAffected?: number;
  activeWorldWar?: typeof ACTIVE_WORLD_WAR | null;
  villageRow?: Record<string, unknown>;
  clanRow?: Record<string, unknown>;
  requestRow?: Record<string, unknown>;
  userRow?: Record<string, unknown>;
} = {}) => {
  let writes = 0;
  const write = async () => {
    writes++;
    return { rowsAffected };
  };
  const db = {
    query: {
      war: { findFirst: async () => activeWorldWar },
      village: {
        findFirst: async () => villageRow,
        findMany: async () => [villageRow],
      },
      villageStructure: { findMany: async () => [] },
      clan: {
        findFirst: async () => clanRow,
        findMany: async () => [clanRow],
      },
      userData: {
        findFirst: async () => userRow,
        findMany: async () => [userRow],
      },
      userRequest: { findFirst: async () => requestRow },
      gameSetting: { findMany: async () => [] },
    },
    update: () => ({ set: () => ({ where: write }) }),
    insert: () => ({ values: write }),
    delete: () => ({ where: write }),
    execute: write,
  };
  return { db: db as unknown as DrizzleClient, writes: () => writes };
};

describe("World War village and faction membership lock", () => {
  it("blocks village.leaveVillage and village.joinVillage during an active World War", async () => {
    const member = {
      userId: "member-1",
      username: "Member",
      role: "USER",
      isOutlaw: false,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      villageId: "v-konoki",
      anbuId: null,
      clanId: null,
      village: { id: "v-konoki", type: "VILLAGE", kageId: "kage-1" },
    };
    stubProfile("fetchUpdatedUser", async () => ({ user: member, settings: [] }));
    const leaveMock = makeWorldWarDb();
    const leaveRes = await callerForDatabase(
      villageRouter,
      "member-1",
      leaveMock.db,
    ).leaveVillage();
    expect(leaveRes).toEqual({
      success: false,
      message: "You cannot leave your village during a World War",
    });
    expect(leaveMock.writes()).toBe(0);

    const outlaw = {
      ...member,
      isOutlaw: true,
      villageId: VILLAGE_SYNDICATE_ID,
      village: { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW", kageId: "syn-leader" },
    };
    stubProfile("fetchUpdatedUser", async () => ({ user: outlaw, settings: [] }));
    const joinMock = makeWorldWarDb();
    const joinRes = await callerForDatabase(
      villageRouter,
      "member-1",
      joinMock.db,
    ).joinVillage({ villageId: "v-shroud" });
    expect(joinRes).toEqual({
      success: false,
      message: "You cannot join a village during a World War",
    });
    expect(joinMock.writes()).toBe(0);
  });

  it("still permits staff village.swapVillage during an active World War", async () => {
    const staff = {
      userId: "staff-1",
      username: "Staff",
      role: "OWNER",
      isOutlaw: false,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      reputationPoints: 100,
      villageId: "v-konoki",
      anbuId: null,
      clanId: null,
      village: { id: "v-konoki", type: "VILLAGE", kageId: "kage-1" },
    };
    stubProfile("fetchUpdatedUser", async () => ({ user: staff, settings: [] }));
    const swapMock = makeWorldWarDb();
    const swapRes = await callerForDatabase(
      villageRouter,
      "staff-1",
      swapMock.db,
    ).swapVillage({ villageId: "v-shroud" });
    // Passes all guards including during an active World War and reaches the DB update
    expect(swapRes.message).not.toContain("World War");
    expect(swapMock.writes()).toBe(1);
  });

  it("blocks kage.resignKage during an active World War", async () => {
    const kageActor = {
      userId: "kage-shroud",
      username: "Kage",
      role: "USER",
      isOutlaw: false,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      villageId: "v-shroud",
    };
    stubProfile("fetchUser", async () => kageActor);
    const mock = makeWorldWarDb({
      userRow: { ...kageActor, userId: "elder-1", isElder: true },
    });
    const res = await callerForDatabase(kageRouter, "kage-shroud", mock.db).resignKage({
      villageId: "v-shroud",
    });
    expect(res).toEqual({
      success: false,
      message: "You cannot resign as kage during a World War",
    });
    expect(mock.writes()).toBe(0);
  });

  it("blocks leaving, requesting, accepting, kicking, promoting, demoting, clearing leadership, challenging leadership, creating, and purchasing a hideout for outlaw and Syndicate factions during a World War", async () => {
    const outlawActor = {
      userId: "leader-1",
      username: "Leader",
      role: "USER",
      isOutlaw: true,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      villageId: "f-hideout",
      clanId: "f-clan",
      money: 100_000_000,
      villagePrestige: 100_000,
      village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
    };
    stubProfile("fetchUser", async () => outlawActor);
    stubProfile("findUserById", async () => ({
      ...outlawActor,
      userId: "member-2",
    }));
    stubProfile("fetchAllGameSettings", async () => []);

    const mock = makeWorldWarDb({
      userRow: { ...outlawActor, clan: makeWorldWarDb().db },
    });
    const caller = callerForDatabase(clanRouter, "leader-1", mock.db);

    const leaveRes = await caller.leaveClan({ clanId: "f-clan" });
    expect(leaveRes).toEqual({
      success: false,
      message: "You cannot leave your faction during a World War",
    });

    const requestRes = await caller.createRequest({ clanId: "f-clan" });
    expect(requestRes).toEqual({
      success: false,
      message: "You cannot join a faction during a World War",
    });

    // Syndicate user (even targeting a Syndicate faction without a hideout) cannot join a faction
    const syndicateUser = {
      ...outlawActor,
      userId: "syn-user",
      villageId: VILLAGE_SYNDICATE_ID,
      clanId: null,
      village: { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW", kageId: "syn-leader" },
    };
    stubProfile("fetchUser", async () => syndicateUser);
    const synFactionMock = makeWorldWarDb({
      clanRow: {
        id: "syn-faction",
        name: "Syndicate Faction",
        villageId: VILLAGE_SYNDICATE_ID,
        leaderId: "leader-1",
        coLeader1: null,
        coLeader2: null,
        coLeader3: null,
        hasHideout: false,
        village: { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW", kageId: "syn-leader" },
        members: [],
      },
    });
    const synJoinRes = await callerForDatabase(
      clanRouter,
      "syn-user",
      synFactionMock.db,
    ).createRequest({ clanId: "syn-faction" });
    expect(synJoinRes).toEqual({
      success: false,
      message: "You cannot join a faction during a World War",
    });
    expect(synFactionMock.writes()).toBe(0);

    stubProfile("fetchUser", async () => outlawActor);

    // Assassin -> co-leader and co-leader -> leader promotions remain blocked during World War
    const assassinAndColeaderMock = makeWorldWarDb({
      clanRow: {
        id: "f-clan",
        name: "Shadow Hideout",
        villageId: "f-hideout",
        leaderId: "leader-1",
        coLeader1: "coleader-1",
        coLeader2: null,
        coLeader3: null,
        assassin1: "assassin-1",
        hasHideout: true,
        bank: 100_000_000,
        village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
        members: [],
      },
      userRow: { ...outlawActor, clan: makeWorldWarDb().db },
    });
    const leadershipCaller = callerForDatabase(
      clanRouter,
      "leader-1",
      assassinAndColeaderMock.db,
    );

    stubProfile("findUserById", async () => ({
      ...outlawActor,
      userId: "assassin-1",
    }));
    const promoteAssassinRes = await leadershipCaller.promoteMember({
      clanId: "f-clan",
      memberId: "assassin-1",
    });
    expect(promoteAssassinRes).toEqual({
      success: false,
      message: "You cannot change faction leaders or co-leaders during a World War",
    });

    stubProfile("findUserById", async () => ({
      ...outlawActor,
      userId: "coleader-1",
    }));
    const promoteColeaderRes = await leadershipCaller.promoteMember({
      clanId: "f-clan",
      memberId: "coleader-1",
    });
    expect(promoteColeaderRes).toEqual({
      success: false,
      message: "You cannot change faction leaders or co-leaders during a World War",
    });

    const demoteColeaderRes = await leadershipCaller.demoteMember({
      clanId: "f-clan",
      memberId: "coleader-1",
    });
    expect(demoteColeaderRes).toEqual({
      success: false,
      message: "You cannot change faction leaders or co-leaders during a World War",
    });
    expect(assassinAndColeaderMock.writes()).toBe(0);

    stubProfile("findUserById", async () => ({
      ...outlawActor,
      userId: "member-2",
    }));

    const clearRes = await caller.clearLeadership({ clanId: "f-clan" });
    expect(clearRes).toEqual({
      success: false,
      message: "You cannot change faction leaders or co-leaders during a World War",
    });

    const fightRes = await caller.fightLeader({
      clanId: "f-clan",
      villageId: "f-hideout",
    });
    expect(fightRes).toEqual({
      success: false,
      message: "You cannot challenge faction leadership during a World War",
    });

    const kickRes = await caller.kickMember({ clanId: "f-clan", memberId: "member-2" });
    expect(kickRes).toEqual({
      success: false,
      message: "You cannot kick members from your faction during a World War",
    });

    const createRes = await caller.createClan({
      villageId: VILLAGE_SYNDICATE_ID,
      name: "NewFaction",
    });
    expect(createRes).toEqual({
      success: false,
      message: "You cannot create a faction during a World War",
    });

    const hideoutRes = await caller.purchaseHideout({ clanId: "f-clan", sector: 123 });
    expect(hideoutRes).toEqual({
      success: false,
      message: "You cannot purchase a hideout during a World War",
    });

    const acceptMock = makeWorldWarDb();
    const acceptRes = await callerForDatabase(
      clanRouter,
      "leader-1",
      acceptMock.db,
    ).acceptRequest({ id: "req-1" });
    expect(acceptRes).toEqual({
      success: false,
      message: "Players cannot join a faction during a World War",
    });
    expect(mock.writes()).toBe(0);
    expect(acceptMock.writes()).toBe(0);
  });

  it("allows promoting a faction member to assassin and demoting an assassin to member during a World War", async () => {
    const leaderActor = {
      userId: "leader-1",
      username: "Leader",
      role: "USER",
      isOutlaw: true,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      villageId: "f-hideout",
      clanId: "f-clan",
      village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
    };
    stubProfile("fetchUser", async () => leaderActor);

    // Promote regular member -> assassin
    stubProfile("findUserById", async () => ({
      ...leaderActor,
      userId: "member-2",
    }));
    const promoteMock = makeWorldWarDb({
      rowsAffected: 1,
      clanRow: {
        id: "f-clan",
        name: "Shadow Hideout",
        villageId: "f-hideout",
        leaderId: "leader-1",
        coLeader1: null,
        coLeader2: null,
        coLeader3: null,
        assassin1: null,
        hasHideout: true,
        village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
        members: [],
      },
    });
    const promoteRes = await callerForDatabase(
      clanRouter,
      "leader-1",
      promoteMock.db,
    ).promoteMember({ clanId: "f-clan", memberId: "member-2" });
    expect(promoteRes.success).toBe(true);
    expect(promoteMock.writes()).toBe(1);

    // Demote assassin -> regular member
    stubProfile("findUserById", async () => ({
      ...leaderActor,
      userId: "assassin-1",
    }));
    const demoteMock = makeWorldWarDb({
      rowsAffected: 1,
      clanRow: {
        id: "f-clan",
        name: "Shadow Hideout",
        villageId: "f-hideout",
        leaderId: "leader-1",
        coLeader1: null,
        coLeader2: null,
        coLeader3: null,
        assassin1: "assassin-1",
        hasHideout: true,
        village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
        members: [],
      },
    });
    const demoteRes = await callerForDatabase(
      clanRouter,
      "leader-1",
      demoteMock.db,
    ).demoteMember({ clanId: "f-clan", memberId: "assassin-1" });
    expect(demoteRes.success).toBe(true);
    expect(demoteMock.writes()).toBe(1);
  });

  it("still permits staff clan.instantJoinAndLead during an active World War", async () => {
    const staffActor = {
      userId: "staff-1",
      username: "Staff",
      role: "OWNER",
      isOutlaw: true,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      villageId: VILLAGE_SYNDICATE_ID,
      clanId: null,
      village: { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW", kageId: "syn-leader" },
    };
    stubProfile("fetchAllGameSettings", async () => []);
    const mock = makeWorldWarDb({ userRow: staffActor });
    const res = await callerForDatabase(
      clanRouter,
      "staff-1",
      mock.db,
    ).instantJoinAndLead({ clanId: "f-clan" });
    expect(res.success).toBe(true);
    expect(res.message).toContain("instantly joined and taken leadership");
    expect(mock.writes()).toBeGreaterThan(0);
  });

  it("allows an outlaw owner to manage regular village clan leadership during a World War", async () => {
    const owner = {
      userId: "staff",
      role: "OWNER",
      isOutlaw: true,
      villageId: VILLAGE_SYNDICATE_ID,
    };
    const member = {
      userId: "member",
      clanId: "regular",
      villageId: "home",
      isOutlaw: false,
      rank: "JONIN",
    };
    stubProfile("fetchUser", async () => owner);
    stubProfile("findUserById", async () => member);
    const mock = makeWorldWarDb({
      rowsAffected: 1,
      clanRow: {
        id: "regular",
        villageId: "home",
        village: { type: "VILLAGE" },
        leaderId: "leader",
        hasHideout: false,
        coLeader1: "member",
        coLeader2: null,
        coLeader3: null,
        members: [member],
      },
    });
    const caller = callerForDatabase(clanRouter, "staff", mock.db);
    const input = { clanId: "regular", memberId: "member" };
    expect((await caller.promoteMember(input)).success).toBe(true);
    expect((await caller.demoteMember(input)).success).toBe(true);
    expect((await caller.clearLeadership({ clanId: "regular" })).success).toBe(true);
    expect(mock.writes()).toBe(3);
  });

  it("does not block leaving a regular village clan during an active World War", async () => {
    const villageClan = {
      id: "v-clan",
      name: "Leaf Clan",
      villageId: "v-konoki",
      leaderId: "leader-1",
      coLeader1: null,
      coLeader2: null,
      coLeader3: null,
      hasHideout: false,
      village: { id: "v-konoki", type: "VILLAGE", kageId: "kage-1" },
      members: [],
    };
    const villageMember = {
      userId: "member-1",
      username: "Member",
      role: "USER",
      isOutlaw: false,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      villageId: "v-konoki",
      clanId: "v-clan",
      village: { id: "v-konoki", type: "VILLAGE", kageId: "kage-1" },
    };
    stubProfile("fetchAllGameSettings", async () => []);
    const mock = makeWorldWarDb({ clanRow: villageClan, userRow: villageMember });
    const leaveRes = await callerForDatabase(clanRouter, "member-1", mock.db).leaveClan(
      { clanId: "v-clan" },
    );
    expect(leaveRes.message).not.toContain("World War");
    expect(mock.writes()).toBeGreaterThan(0);
  });

  it("awaits clan freeze transaction statements sequentially without overlap", async () => {
    const makeSequentialFreezeDb = ({
      clanRow,
      userRow,
      villages = [],
    }: {
      clanRow: Record<string, unknown>;
      userRow: Record<string, unknown>;
      villages?: Record<string, unknown>[];
    }) => {
      let inFlight = 0;
      let txWrites = 0;
      const runTxStep = async <T>(result: T): Promise<T> => {
        if (inFlight > 0) throw new Error("transaction in use");
        inFlight++;
        try {
          await Promise.resolve();
          return result;
        } finally {
          inFlight--;
        }
      };
      const txWrite = () =>
        runTxStep({ rowsAffected: 1 }).then((res) => {
          txWrites++;
          return res;
        });
      const tx = {
        select: () => ({
          from: () => ({
            where: () => ({
              for: () => runTxStep([{ id: clanRow.villageId }]),
            }),
          }),
        }),
        query: {
          war: { findFirst: () => runTxStep(null) },
        },
        update: () => ({ set: () => ({ where: txWrite }) }),
        insert: () => ({ values: txWrite }),
        delete: () => ({ where: txWrite }),
        execute: txWrite,
      };
      const db = {
        query: {
          war: { findFirst: async () => null },
          village: {
            findFirst: async () => clanRow.village,
            findMany: async () => villages,
          },
          villageStructure: { findMany: async () => [] },
          clan: {
            findFirst: async () => clanRow,
            findMany: async () => [clanRow],
          },
          userData: {
            findFirst: async () => userRow,
            findMany: async () => [userRow],
          },
          gameSetting: { findMany: async () => [] },
        },
        transaction: async <T>(cb: (client: unknown) => Promise<T>) => cb(tx),
      };
      return { db: db as unknown as DrizzleClient, txWrites: () => txWrites };
    };

    const leader = {
      userId: "leader-1",
      username: "Leader",
      role: "USER",
      isOutlaw: true,
      isBanned: false,
      status: "AWAKE",
      rank: "JONIN",
      villageId: VILLAGE_SYNDICATE_ID,
      clanId: "f-clan",
      village: { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW", kageId: "syn-leader" },
    };
    const syndicateClan = {
      id: "f-clan",
      name: "Shadow Faction",
      villageId: VILLAGE_SYNDICATE_ID,
      leaderId: "leader-1",
      coLeader1: "co-1",
      coLeader2: null,
      coLeader3: null,
      hasHideout: false,
      bank: 100_000_000,
      village: { id: VILLAGE_SYNDICATE_ID, type: "OUTLAW", kageId: "syn-leader" },
      members: [leader],
    };
    stubProfile("fetchUser", async () => leader);
    const hideoutMock = makeSequentialFreezeDb({
      clanRow: syndicateClan,
      userRow: leader,
    });
    expect(
      (
        await callerForDatabase(clanRouter, "leader-1", hideoutMock.db).purchaseHideout(
          { clanId: "f-clan", sector: 123 },
        )
      ).success,
    ).toBe(true);
    expect(hideoutMock.txWrites()).toBe(6);

    const coLeader = {
      ...leader,
      userId: "co-1",
      username: "CoLeader",
      villageId: "f-hideout",
      village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
    };
    const hideoutLeader = {
      ...leader,
      villageId: "f-hideout",
      village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
    };
    const hideoutClan = {
      ...syndicateClan,
      villageId: "f-hideout",
      hasHideout: true,
      village: { id: "f-hideout", type: "HIDEOUT", kageId: "leader-1" },
      members: [hideoutLeader, coLeader],
    };
    stubProfile("fetchUser", async () => hideoutLeader);
    stubProfile("findUserById", async () => coLeader);
    const promoteMock = makeWorldWarDb({
      activeWorldWar: null,
      rowsAffected: 1,
      clanRow: hideoutClan,
      userRow: hideoutLeader,
    });
    expect(
      (
        await callerForDatabase(clanRouter, "leader-1", promoteMock.db).promoteMember({
          clanId: "f-clan",
          memberId: "co-1",
        })
      ).success,
    ).toBe(true);
    expect(promoteMock.writes()).toBe(1);

    const kickMock = makeSequentialFreezeDb({
      clanRow: hideoutClan,
      userRow: hideoutLeader,
    });
    expect(
      (
        await callerForDatabase(clanRouter, "leader-1", kickMock.db).kickMember({
          clanId: "f-clan",
          memberId: "co-1",
        })
      ).success,
    ).toBe(true);
    expect(kickMock.txWrites()).toBeGreaterThan(2);

    stubProfile("fetchAllGameSettings", async () => []);
    const leaveMock = makeSequentialFreezeDb({
      clanRow: hideoutClan,
      userRow: coLeader,
    });
    expect(
      (
        await callerForDatabase(clanRouter, "co-1", leaveMock.db).leaveClan({
          clanId: "f-clan",
        })
      ).success,
    ).toBe(true);
    expect(leaveMock.txWrites()).toBeGreaterThan(2);
  });
});
