import { afterEach, beforeEach, expect, it, spyOn } from "bun:test";
import { WAR_ESPIONAGE_TARGET, WAR_PVP_ESPIONAGE_POINTS } from "@/drizzle/constants";
import {
  getObjectiveWarRole,
  settleObjectiveWarCombat,
} from "@/libs/combat/objectiveWar";
import type {
  BattleUserState,
  CombatResult,
  CompleteBattle,
} from "@/libs/combat/types";
import type { DrizzleClient } from "@/server/db";
import * as objectiveWar from "@/server/utils/objectiveWar";
import { defaultWarRules } from "@/validators/war";

let settlement: ReturnType<
  typeof spyOn<typeof objectiveWar, "applyObjectiveWarAction">
>;
beforeEach(() => {
  settlement = spyOn(objectiveWar, "applyObjectiveWarAction").mockResolvedValue(true);
});
afterEach(() => settlement.mockRestore());

const fixture = () => {
  const hero = {
    userId: "hero",
    villageId: "a",
    direction: "left",
    sector: 100,
    curHealth: 100,
  } as BattleUserState;
  const foe = {
    userId: "foe",
    villageId: "b",
    direction: "right",
    curHealth: 0,
  } as BattleUserState;
  const battle = {
    id: "battle",
    battleType: "COMBAT",
    usersState: [hero, foe],
    extraState: {
      villages: {},
      clans: {},
      wars: {
        w: {
          id: "w",
          attackerVillageId: "a",
          defenderVillageId: "b",
          warAllies: [],
          rules: defaultWarRules,
          status: "ACTIVE",
          endedAt: null,
          combatStartedAt: new Date(Date.now() - 1000),
          attackerWarHealth: 10000,
          defenderWarHealth: 10000,
          objectiveState: { objectives: [] },
        },
      },
    },
  } as unknown as CompleteBattle;
  const client = {} as DrizzleClient;
  return { hero, foe, battle, client };
};

it("records a kill and victim loss with the objective war PvP settlement", async () => {
  const { hero, foe, battle, client } = fixture();
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement).toHaveBeenCalledTimes(1);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    id: "battle:hero:w",
    userId: "hero",
    kills: [
      {
        warId: "w",
        killerId: "hero",
        victimId: "foe",
        killerVillageId: "a",
        victimVillageId: "b",
        sector: 100,
      },
    ],
  });
  settlement.mockClear();
  foe.curHealth = 100;
  foe.fledBattle = true;
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement).toHaveBeenCalledTimes(1);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    id: "battle:hero:w",
    userId: "hero",
    damage: defaultWarRules.regularDamage,
    recovery: defaultWarRules.regularRecovery,
    kills: [
      {
        warId: "w",
        killerId: "hero",
        victimId: "foe",
        killerVillageId: "a",
        victimVillageId: "b",
        sector: 100,
      },
    ],
  });
});

it.each(["ARENA", "QUEST", "OVERWORLD", "SPARRING", "SHRINE_WAR"] as const)(
  "excludes %s battles from kill and death counters",
  async (battleType) => {
    const { hero, battle, client } = fixture();
    battle.battleType = battleType;
    await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
    expect(settlement.mock.calls.flatMap((call) => call[2].kills ?? [])).toEqual([]);
  },
);

it.each(["isAi", "isSummon"] as const)(
  "excludes PvP opponents marked %s",
  async (flag) => {
    const { hero, foe, battle, client } = fixture();
    foe[flag] = true;
    await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
    expect(settlement).not.toHaveBeenCalled();
  },
);

it("does not record an extra death when the losing or fleeing player settles", async () => {
  const { foe, battle, client } = fixture();
  await settleObjectiveWarCombat(client, battle, { didWin: 0 } as CombatResult, foe);
  foe.curHealth = 100;
  foe.fledBattle = true;
  await settleObjectiveWarCombat(client, battle, { didWin: 0 } as CombatResult, foe);
  expect(settlement).not.toHaveBeenCalled();
});

it("credits a mercenary to the hiring side with ANBU weighting from the battle snapshot", async () => {
  const { hero, battle, client } = fixture();
  hero.villageId = "neutral";
  hero.isElder = true;
  battle.extraState.wars.w!.warMercenaries = [
    { userId: hero.userId, sideVillageId: "a" },
  ];
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    sideVillageId: "a",
    damage: defaultWarRules.anbuDamage,
    recovery: defaultWarRules.anbuRecovery,
  });
});

it("does not give strategic credit to a mercenary's home village", async () => {
  const { hero, battle, client } = fixture();
  hero.villageId = null;
  battle.extraState.wars.w!.warMercenaries = [
    { userId: hero.userId, sideVillageId: "a" },
  ];
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    sideVillageId: "a",
    damage: defaultWarRules.anbuDamage,
  });
});

it("ignores an expired mercenary role while settling a different home war", async () => {
  const { hero, battle, client } = fixture();
  const w = battle.extraState.wars.w!;
  battle.extraState.wars.expired = {
    ...w,
    id: "expired",
    attackerVillageId: "other",
    combatStartedAt: new Date(
      Date.now() - (defaultWarRules.durationDays + 1) * 86400000,
    ),
    warMercenaries: [{ userId: hero.userId, sideVillageId: "other" }],
  };
  expect(getObjectiveWarRole(battle, hero)).toBe("regular");
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    sideVillageId: "a",
    damage: defaultWarRules.regularDamage,
  });
});

const worldWarFixture = () => {
  const { hero, foe, battle, client } = fixture();
  hero.villageId = "c";
  battle.extraState.wars.w = {
    ...battle.extraState.wars.w!,
    type: "WORLD_WAR",
    objectiveState: null,
    participants: ["a", "b", "c"].map((villageId) => ({
      villageId,
      warHealth: 1,
      warHealthMax: 100,
      espionage: WAR_ESPIONAGE_TARGET,
      eliminatedAt: null,
    })),
    warObjectives: [
      {
        villageId: "b",
        sector: hero.sector,
        hp: 5,
        maxHp: 100,
        isReserve: false,
        isTemporary: true,
        destroyed: false,
      },
    ],
  };
  return { hero, foe, battle, client };
};

it("credits a World War shrine win by sector for a third settlement", async () => {
  const { hero, battle, client } = worldWarFixture();
  battle.battleType = "SHRINE_WAR";
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement).toHaveBeenCalledTimes(1);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    sideVillageId: "c",
    objectiveSector: hero.sector,
    shrineDamage: defaultWarRules.guardianDamage,
  });
});

it("settles World War PvP per rival and hits the sector shrine only once", async () => {
  const { hero, foe, battle, client } = worldWarFixture();
  battle.usersState.push(
    { ...foe, userId: "rival", villageId: "a" },
    { ...foe, userId: "foe2" },
  );
  battle.extraState.cypherHunts = {
    w: {
      id: "hunt",
      warId: "w",
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 60_000),
    },
  };
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement).toHaveBeenCalledTimes(2);
  const [first, second] = settlement.mock.calls.map((call) => call[2]);
  expect(first).toMatchObject({
    id: "battle:hero:w:b",
    targetVillageId: "b",
    damage: defaultWarRules.regularDamage * 2,
    recovery: defaultWarRules.regularRecovery * 2,
    espionage: WAR_PVP_ESPIONAGE_POINTS * 2,
    cypherHuntId: "hunt",
    cypherProgress: defaultWarRules.cypherHuntPointsRegular * 2,
    cypherEnemyBossHealPercent: defaultWarRules.cypherHuntHealPercRegular * 2,
    objectiveSector: hero.sector,
    shrineDamage: defaultWarRules.guardianDamage,
    kills: [
      { victimId: "foe", victimVillageId: "b" },
      { victimId: "foe2", victimVillageId: "b" },
    ],
  });
  expect(second).toMatchObject({
    id: "battle:hero:w:a",
    targetVillageId: "a",
    damage: defaultWarRules.regularDamage,
    cypherProgress: defaultWarRules.cypherHuntPointsRegular,
    cypherEnemyBossHealPercent: defaultWarRules.cypherHuntHealPercRegular,
    kills: [{ victimId: "rival", victimVillageId: "a" }],
  });
  expect(second).not.toHaveProperty("shrineDamage");
  expect(second).not.toHaveProperty("objectiveSector");
});

it("skips wars without objective rules or before combat opens", async () => {
  const { hero, battle, client } = fixture();
  const war = battle.extraState.wars.w as unknown as Record<string, unknown>;
  war.rules = null;
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  war.rules = defaultWarRules;
  war.combatStartedAt = new Date(Date.now() + 60_000);
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement).not.toHaveBeenCalled();
});

it.each([true, false])(
  "claims camp and shrine actions with one receipt (mercenary %s)",
  async (hired) => {
    const { hero, battle, client } = fixture();
    const war = battle.extraState.wars.w as unknown as Record<string, unknown>;
    if (hired) war.warMercenaries = [{ userId: "hero", sideVillageId: "a" }];
    const claim = {
      id: "battle:hero:w",
      userId: "hero",
      sideVillageId: "a",
      hasMercenarySnapshot: hired,
    };

    const camp = { warId: "w", guardianId: "foe" };
    battle.extraState.warCamp =
      camp as unknown as CompleteBattle["extraState"]["warCamp"];
    await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
    expect(settlement.mock.calls[0]?.[2]).toEqual({ ...claim, camp } as never);

    delete battle.extraState.warCamp;
    battle.battleType = "SHRINE_WAR";
    war.objectiveState = {
      objectives: [{ sector: 100, villageId: "b", destroyed: false }],
    };
    await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
    expect(settlement.mock.calls[1]?.[2]).toEqual({
      ...claim,
      objectiveIndex: 0,
      shrineDamage: defaultWarRules.guardianDamage,
    });
  },
);

it("awards Cypher Hunt encryption points and enemy boss healing by killer role on PvP wins and flees", async () => {
  const { hero, foe, battle, client } = fixture();
  const hunt = {
    id: "w:1000",
    warId: "w",
    startsAt: new Date(Date.now() - 10_000),
    endsAt: new Date(Date.now() + 3_590_000),
  };
  battle.extraState.cypherHunts = { w: hunt };

  // Regular killer (1 pt / 1% heal)
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    cypherHuntId: "w:1000",
    cypherProgress: 1,
    cypherEnemyBossHealPercent: 1,
  });

  // ANBU killer against fleeing enemy participant (2 pts / 2% heal)
  settlement.mockClear();
  hero.anbuId = "anbu-1";
  foe.curHealth = 100;
  foe.fledBattle = true;
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    cypherHuntId: "w:1000",
    cypherProgress: 2,
    cypherEnemyBossHealPercent: 2,
  });

  // Elder killer (3 pts / 3% heal)
  settlement.mockClear();
  hero.anbuId = null;
  hero.isElder = true;
  await settleObjectiveWarCombat(client, battle, { didWin: 1 } as CombatResult, hero);
  expect(settlement.mock.calls[0]?.[2]).toMatchObject({
    cypherHuntId: "w:1000",
    cypherProgress: 3,
    cypherEnemyBossHealPercent: 3,
  });
});
