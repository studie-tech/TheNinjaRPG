import { beforeEach, describe, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  battle as battleTable,
  notification,
  quest,
  raidParticipation,
  userData,
} from "@/drizzle/schema";
import { updateBattle, updateRaidProgress } from "@/libs/combat/database";
import { calcBattleResult } from "@/libs/combat/settlement";
import type { CompleteBattle } from "@/libs/combat/types";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";
import { insertQuests, insertUsers } from "../../setup/factories";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const USER_ID = "raid-user";
const QUEST_ID = "raid-quest-1";

const raidBattle = (
  overrides: {
    battleType?: CompleteBattle["battleType"];
    raidQuestId?: string;
    raidInitialBossHp?: number;
    raidStartBattleCount?: Record<string, number>;
    bossHealth?: number;
    damageDealt?: number;
    extraUsers?: ReturnType<typeof makeBattleUser>[];
  } = {},
): CompleteBattle => {
  const initialHp = overrides.raidInitialBossHp ?? 1000;
  const bossHealth = overrides.bossHealth ?? 0;
  return makeCompleteBattle({
    battleType: overrides.battleType ?? "RAID",
    extraState: {
      raidQuestId: overrides.raidQuestId ?? QUEST_ID,
      raidInitialBossHp: initialHp,
      raidStartBattleCount: overrides.raidStartBattleCount ?? { [USER_ID]: 0 },
    },
    usersState: [
      makeBattleUser(USER_ID, {
        isAi: false,
        isSummon: false,
        // By default the attacker dealt exactly the HP the boss lost
        damageDealt: overrides.damageDealt ?? Math.max(0, initialHp - bossHealth),
      }),
      makeBattleUser("raid-boss", {
        isAi: true,
        isSummon: false,
        curHealth: bossHealth,
      }),
      ...(overrides.extraUsers ?? []),
    ],
  });
};

type RaidProgressClientOptions = {
  insertSucceeds?: boolean;
  claimUpdateRowsAffected?: number;
  bossHpAfterDecrement: number;
};

const createRaidProgressClient = ({
  insertSucceeds = true,
  claimUpdateRowsAffected = 0,
  bossHpAfterDecrement,
}: RaidProgressClientOptions) => {
  const calls: string[] = [];
  const findMany = vi.fn(async () => {
    calls.push("fetchParticipants");
    return [{ userId: USER_ID }];
  });
  const findFirst = vi.fn(async () => {
    calls.push("fetchHp");
    return { raidBossCurrentHealth: bossHpAfterDecrement, name: "Test Raid" };
  });
  const notificationValues = vi.fn(async () => {
    calls.push("notify");
    return { rowsAffected: 1, insertId: "1" };
  });
  const participationValues = vi.fn(async () => {
    calls.push("insertClaim");
    if (!insertSucceeds) {
      throw new Error("Failed query: insert into `RaidParticipation`", {
        cause: new Error(
          "Duplicate entry 'raid-quest-1-raid-user' for key 'RaidParticipation_questId_userId'",
        ),
      });
    }
    return { rowsAffected: 1 };
  });
  const claimUpdateWhere = vi.fn(async () => {
    calls.push("updateClaim");
    return { rowsAffected: claimUpdateRowsAffected };
  });
  const questWhere = vi.fn(async () => {
    calls.push("hp");
    return { rowsAffected: 1 };
  });
  const unreadWhere = vi.fn(async () => {
    calls.push("unread");
    return { rowsAffected: 1 };
  });

  const saveBattle = vi.fn((_row: Pick<CompleteBattle, "usersState">) => ({
    where: async () => ({ rowsAffected: 1 }),
  }));
  const client = {
    insert: vi.fn((table: unknown) => {
      if (table === raidParticipation) {
        return {
          values: participationValues,
        };
      }
      if (table === notification) {
        return { values: notificationValues };
      }
      throw new Error("unexpected insert");
    }),
    update: vi.fn((table: unknown) => {
      if (table === battleTable) return { set: saveBattle };
      if (table === raidParticipation) {
        return { set: vi.fn().mockReturnValue({ where: claimUpdateWhere }) };
      }
      if (table === quest) {
        return { set: vi.fn().mockReturnValue({ where: questWhere }) };
      }
      if (table === userData) {
        return { set: vi.fn().mockReturnValue({ where: unreadWhere }) };
      }
      throw new Error("unexpected update");
    }),
    query: {
      quest: { findFirst },
      raidParticipation: { findMany },
    },
  };

  return {
    client: client as never,
    calls,
    findMany,
    findFirst,
    notificationValues,
    participationValues,
    saveBattle,
  };
};

describe("updateRaidProgress", () => {
  it("does not write when the battle is not a raid", async () => {
    const { client, calls } = createRaidProgressClient({
      bossHpAfterDecrement: 0,
    });

    await updateRaidProgress(client, raidBattle({ battleType: "COMBAT" }), USER_ID);

    expect(calls).toEqual([]);
  });

  it("does not write when the boss took no damage", async () => {
    const { client, calls } = createRaidProgressClient({
      bossHpAfterDecrement: 0,
    });

    await updateRaidProgress(
      client,
      raidBattle({ raidInitialBossHp: 1000, bossHealth: 1000 }),
      USER_ID,
    );

    expect(calls).toEqual([]);
  });

  it("stops after a lost battleCount claim and does not decrement HP or notify", async () => {
    const { client, calls, findMany } = createRaidProgressClient({
      insertSucceeds: false,
      bossHpAfterDecrement: 0,
    });

    await updateRaidProgress(client, raidBattle(), USER_ID);

    expect(calls).toEqual(["insertClaim"]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("does not decrement HP when a later battle's battleCount guard misses", async () => {
    const { client, calls, findMany } = createRaidProgressClient({
      claimUpdateRowsAffected: 0,
      bossHpAfterDecrement: 0,
    });

    await updateRaidProgress(
      client,
      raidBattle({ raidStartBattleCount: { [USER_ID]: 2 } }),
      USER_ID,
    );

    expect(calls).toEqual(["updateClaim"]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("decrements HP after a successful claim and skips notify while the boss lives", async () => {
    const { client, calls, findMany } = createRaidProgressClient({
      bossHpAfterDecrement: 400,
    });

    await updateRaidProgress(client, raidBattle({ bossHealth: 400 }), USER_ID);

    expect(calls).toEqual(["insertClaim", "hp", "fetchHp"]);
    expect(findMany).not.toHaveBeenCalled();
  });

  it("notifies only after the post-decrement HP read, without scanning participants", async () => {
    const { client, calls, findMany, notificationValues } = createRaidProgressClient({
      bossHpAfterDecrement: 0,
    });

    await updateRaidProgress(client, raidBattle(), USER_ID);

    expect(calls.slice(0, 3)).toEqual(["insertClaim", "hp", "fetchHp"]);
    expect([...calls.slice(3)].sort()).toEqual(["notify", "unread"]);
    expect(findMany).not.toHaveBeenCalled();
    expect(notificationValues).toHaveBeenCalledWith([
      {
        userId: USER_ID,
        content:
          "The boss in Test Raid has been defeated! Check if you've earned any rewards.",
      },
    ]);
  });

  it("caps credited damage at what the attackers actually dealt", async () => {
    const { client, participationValues } = createRaidProgressClient({
      bossHpAfterDecrement: 880,
    });

    // Boss HP dropped to 0 without the attacker dealing it (e.g. an AI give-up)
    await updateRaidProgress(
      client,
      raidBattle({ raidInitialBossHp: 1000, bossHealth: 0, damageDealt: 120 }),
      USER_ID,
    );

    expect(participationValues).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID, damageDealt: 120 }),
    );
  });

  it("does not write when the boss lost HP but the attackers dealt no damage", async () => {
    const { client, calls } = createRaidProgressClient({
      bossHpAfterDecrement: 0,
    });

    await updateRaidProgress(
      client,
      raidBattle({ raidInitialBossHp: 1000, bossHealth: 0, damageDealt: 0 }),
      USER_ID,
    );

    expect(calls).toEqual([]);
  });

  it.each([101, 1])(
    "settles all %i points of lethal damage even when the team cannot split them evenly",
    async (hp) => {
      const { client, participationValues, calls } = createRaidProgressClient({
        bossHpAfterDecrement: 0,
      });
      const battle = raidBattle({
        raidInitialBossHp: hp,
        extraUsers: [makeBattleUser("teammate", { isAi: false, isSummon: false })],
      });
      await updateRaidProgress(client, battle, "teammate");
      await updateRaidProgress(client, battle, USER_ID);
      expect(participationValues).toHaveBeenCalledWith(
        expect.objectContaining({ userId: USER_ID, damageDealt: Math.ceil(hp / 2) }),
      );
      if (hp > 1)
        expect(participationValues).toHaveBeenCalledWith(
          expect.objectContaining({
            userId: "teammate",
            damageDealt: Math.floor(hp / 2),
          }),
        );
      expect(calls.filter((call) => call === "hp")).toHaveLength(hp > 1 ? 2 : 1);
    },
  );

  it.each([
    { hp: 100, openingDamage: 20, earlyShare: 10 },
    { hp: 1, openingDamage: 0, earlyShare: 0 },
  ])(
    "accounts for all $hp HP after an early knockout",
    async ({ hp, openingDamage, earlyShare }) => {
      const { client, participationValues, saveBattle } = createRaidProgressClient({
        bossHpAfterDecrement: hp - earlyShare,
      });
      const battle = raidBattle({
        raidInitialBossHp: hp,
        bossHealth: hp - openingDamage,
        extraUsers: [makeBattleUser("teammate", { isAi: false, isSummon: false })],
      });
      battle.version = 1;
      battle.usersState[0]!.curHealth = 0;
      battle.usersState[1]!.direction = "left";
      const result = calcBattleResult(battle, USER_ID, []);
      expect(result).not.toBeNull();
      const claim = await updateBattle(client, result, USER_ID, battle, battle.version);
      expect(claim?.battleOver).toBe(false);
      const saved = structuredClone(saveBattle.mock.calls[0]![0].usersState);
      await updateRaidProgress(client, battle, USER_ID);
      if (earlyShare)
        expect(participationValues).toHaveBeenCalledWith(
          expect.objectContaining({ userId: USER_ID, damageDealt: earlyShare }),
        );
      else expect(participationValues).not.toHaveBeenCalled();

      saved[1]!.curHealth = 0;
      saved[2]!.damageDealt = hp - openingDamage;
      await updateRaidProgress(client, { ...battle, usersState: saved }, "teammate");
      expect(participationValues).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "teammate", damageDealt: hp - earlyShare }),
      );
    },
  );

  it("splits battle damage evenly across human attackers and ignores summons", async () => {
    const { client, participationValues } = createRaidProgressClient({
      bossHpAfterDecrement: 500,
    });

    await updateRaidProgress(
      client,
      raidBattle({
        extraUsers: [
          makeBattleUser("teammate", { isAi: false, isSummon: false }),
          makeBattleUser("pet", { isAi: true, isSummon: true }),
        ],
      }),
      USER_ID,
    );

    expect(participationValues).toHaveBeenCalledWith(
      expect.objectContaining({
        questId: QUEST_ID,
        userId: USER_ID,
        damageDealt: 500,
        battleCount: 1,
      }),
    );
  });
});

describeWithDatabase("updateRaidProgress against MySQL", () => {
  beforeEach(async () => {
    await resetTables(notification, raidParticipation, quest, userData);
  });

  const seedRaid = async (bossHp: number) => {
    await insertUsers([
      { userId: USER_ID, username: "RaidUser", unreadNotifications: 0 },
    ]);
    await insertQuests([
      {
        id: QUEST_ID,
        name: "Test Raid",
        questType: "raid",
        raidBossMaxHealth: 1000,
        raidBossCurrentHealth: bossHp,
      },
    ]);
    return getTestDatabase();
  };

  const readRaid = async () => {
    const database = await getTestDatabase();
    const [raid] = await database
      .select({
        raidBossCurrentHealth: quest.raidBossCurrentHealth,
      })
      .from(quest)
      .where(eq(quest.id, QUEST_ID));
    const participants = await database
      .select()
      .from(raidParticipation)
      .where(eq(raidParticipation.questId, QUEST_ID));
    const notices = await database
      .select()
      .from(notification)
      .where(eq(notification.userId, USER_ID));
    const [user] = await database
      .select({ unreadNotifications: userData.unreadNotifications })
      .from(userData)
      .where(eq(userData.userId, USER_ID));
    return { raid, participants, notices, user };
  };

  it("applies damage once and notifies once when a retry reuses the same battleCount", async () => {
    const database = await seedRaid(1000);
    const battle = raidBattle({ bossHealth: 0 });

    await updateRaidProgress(database, battle, USER_ID);
    await updateRaidProgress(database, battle, USER_ID);

    const { raid, participants, notices, user } = await readRaid();
    expect(raid?.raidBossCurrentHealth).toBe(0);
    expect(participants).toHaveLength(1);
    expect(participants[0]?.damageDealt).toBe(1000);
    expect(participants[0]?.battleCount).toBe(1);
    expect(notices).toHaveLength(1);
    expect(notices[0]?.content).toMatch(/Test Raid/);
    expect(user?.unreadNotifications).toBe(1);
  });

  it("does not notify when the shared boss HP is still above zero", async () => {
    const database = await seedRaid(1000);
    await updateRaidProgress(
      database,
      raidBattle({ raidInitialBossHp: 1000, bossHealth: 600 }),
      USER_ID,
    );

    const { raid, participants, notices, user } = await readRaid();
    expect(raid?.raidBossCurrentHealth).toBe(600);
    expect(participants[0]?.damageDealt).toBe(400);
    expect(notices).toHaveLength(0);
    expect(user?.unreadNotifications).toBe(0);
  });

  it("does not decrement shared HP again when the same battleCount is retried", async () => {
    const database = await seedRaid(1000);
    const battle = raidBattle({ raidInitialBossHp: 1000, bossHealth: 600 });

    await updateRaidProgress(database, battle, USER_ID);
    await updateRaidProgress(database, battle, USER_ID);

    const { raid, participants, notices } = await readRaid();
    expect(raid?.raidBossCurrentHealth).toBe(600);
    expect(participants[0]?.damageDealt).toBe(400);
    expect(participants[0]?.battleCount).toBe(1);
    expect(notices).toHaveLength(0);
  });

  it("claims a later battle with an UPDATE guard and ignores a stale retry", async () => {
    const database = await seedRaid(800);
    await database.insert(raidParticipation).values({
      id: "existing-participation",
      questId: QUEST_ID,
      userId: USER_ID,
      damageDealt: 200,
      battleCount: 1,
      rewardsClaimed: [],
    });

    const laterBattle = raidBattle({
      raidInitialBossHp: 800,
      bossHealth: 300,
      raidStartBattleCount: { [USER_ID]: 1 },
    });

    await updateRaidProgress(database, laterBattle, USER_ID);
    await updateRaidProgress(database, laterBattle, USER_ID);

    const { raid, participants, notices } = await readRaid();
    expect(raid?.raidBossCurrentHealth).toBe(300);
    expect(participants).toHaveLength(1);
    expect(participants[0]?.damageDealt).toBe(700);
    expect(participants[0]?.battleCount).toBe(2);
    expect(notices).toHaveLength(0);
  });
});
