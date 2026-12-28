import { describe, expect, it } from "bun:test";
import {
  FRIENDLY_PRESTIGE_COST,
  MAP_RESERVED_SECTORS,
  OBJECTIVE_WAR_DEFAULTS,
  PVP_KILL_PRESTIGE_REWARD,
  PVP_KILL_TOKEN_REWARD,
  VILLAGE_SYNDICATE_ID,
  WAR_ESPIONAGE_TARGET,
  WORLD_WAR_DEFAULTS,
  WORLD_WAR_SHRINES_PER_SIDE,
} from "@/drizzle/constants";
import type { Village, VillageAlliance, War } from "@/drizzle/schema";
import { calcBattleResult } from "@/libs/combat/settlement";
import {
  areWarObjectivesRevealed,
  getLivingWorldWarParticipants,
  getWarEspionage,
  getWarObjectives,
  getWarRelationship,
  getWarSide,
  isObjectiveWarActive,
  isObjectiveWarOpen,
  isWarObjectiveLeader,
  isWorldWarEligibleVillage,
  maskWarObjectives,
  maskWorldWarCypherHuntForViewer,
  selectWorldWarObjectives,
} from "@/libs/objectiveWar";
import { canJoinWar, isVillageInvolvedInAnyWar } from "@/libs/war";
import { isAutoAttackTarget } from "@/utils/alliance";
import { canTriggerWorldWar } from "@/utils/permissions";
import { canAccessStructure, getEffectiveStructureLevel } from "@/utils/village";
import {
  defaultWarRules,
  defaultWorldWarRules,
  resolveWorldWarRules,
} from "@/validators/war";
import { makeBattleUser, makeCompleteBattle } from "../setup/combat";
import { makeCombatQueryUser, preloadBattle } from "./combat/helpers/preload";

const makeVillage = (overrides: Partial<Village> = {}): Village =>
  ({
    id: "v-1",
    name: "Konoki",
    type: "VILLAGE",
    sector: 100,
    kageId: "kage-1",
    allianceSystem: true,
    pvpDisabled: false,
    tokens: 500_000,
    ...overrides,
  }) as Village;

const makeWorldWar = (overrides: Partial<War> = {}) => ({
  id: "ww-1",
  type: "WORLD_WAR" as const,
  status: "ACTIVE" as const,
  attackerVillageId: "",
  defenderVillageId: "",
  winnerVillageId: null,
  sector: 0,
  targetStructureRoute: "/townhall",
  startedAt: new Date(Date.now() - 60_000),
  combatStartedAt: new Date(Date.now() - 60_000),
  endedAt: null,
  lastTokenReductionAt: new Date(),
  attackerWarHealth: 0,
  attackerWarHealthMax: 0,
  defenderWarHealth: 0,
  defenderWarHealthMax: 0,
  attackerShrineHp: 0,
  attackerShrineMaxHp: 0,
  attackerShrineStatus: "ACTIVE" as const,
  defenderShrineHp: 0,
  defenderShrineMaxHp: 0,
  defenderShrineStatus: "ACTIVE" as const,
  rules: { ...defaultWarRules, ...defaultWorldWarRules },
  objectiveState: null,
  settlement: null,
  settlementPending: false,
  warAllies: [],
  warMercenaries: [],
  participants: [
    {
      id: "wp-1",
      warId: "ww-1",
      villageId: "v-1",
      warHealth: 20_000,
      warHealthMax: 20_000,
      espionage: WAR_ESPIONAGE_TARGET,
      eliminatedAt: null,
    },
    {
      id: "wp-2",
      warId: "ww-1",
      villageId: "v-2",
      warHealth: 20_000,
      warHealthMax: 20_000,
      espionage: 0,
      eliminatedAt: null,
    },
    {
      id: "wp-3",
      warId: "ww-1",
      villageId: VILLAGE_SYNDICATE_ID,
      warHealth: 0,
      warHealthMax: 20_000,
      espionage: 0,
      eliminatedAt: new Date(),
    },
  ],
  warObjectives: [
    {
      id: "wo-1",
      warId: "ww-1",
      villageId: "v-1",
      sector: 150,
      hp: 5000,
      maxHp: 5000,
      isReserve: false,
      isTemporary: true,
      destroyed: false,
    },
    {
      id: "wo-2",
      warId: "ww-1",
      villageId: "v-2",
      sector: 250,
      hp: 5000,
      maxHp: 5000,
      isReserve: false,
      isTemporary: true,
      destroyed: false,
    },
  ],
  ...overrides,
});

describe("World War permissions and rule defaults", () => {
  it("grants trigger permission exclusively to admins and the owner", () => {
    for (const role of [
      "OWNER",
      "CODING-ADMIN",
      "CONTENT-ADMIN",
      "EVENT-ADMIN",
      "MODERATOR-ADMIN",
    ] as const) {
      expect(canTriggerWorldWar(role)).toBe(true);
    }
    expect(canTriggerWorldWar("USER")).toBe(false);
    expect(canTriggerWorldWar("MODERATOR")).toBe(false);
    expect(canTriggerWorldWar("CONTENT")).toBe(false);
    expect(canTriggerWorldWar("EVENT")).toBe(false);
    expect(canTriggerWorldWar("CODER")).toBe(false);
  });

  it("exposes expected World War rule defaults", () => {
    const resolved = resolveWorldWarRules(undefined);
    expect(resolved.townhallHp).toBe(WORLD_WAR_DEFAULTS.townhallHp);
    expect(resolved.townhallHp).toBe(20_000);
    expect(resolved.objectiveDamage).toBe(
      Math.floor(OBJECTIVE_WAR_DEFAULTS.objectiveDamage / 2),
    );
    expect(resolved.objectiveDamage).toBe(750);
    expect(resolved.dailyDecay).toBe(400);
    expect(resolved.dailyKillQuota).toBe(10);
    expect(resolved.dailyInactivityDecay).toBe(3_000);
    expect(resolved.rewardMultiplier).toBe(2);
    expect(resolved.defeatPenaltyLevelCap).toBe(1);
    expect(resolved.defeatPenaltyDays).toBe(3);
    expect(resolved.defeatCooldownDays).toBe(4);
    expect(resolved.winnerCooldownDays).toBe(3);
  });
});

describe("World War participant eligibility", () => {
  it("includes warring villages, hideouts, strongholds, and Syndicate while excluding Horizon, Freedom State, and Wake Island", () => {
    expect(
      isWorldWarEligibleVillage(
        makeVillage({ type: "VILLAGE", allianceSystem: true, pvpDisabled: false }),
      ),
    ).toBe(true);
    expect(
      isWorldWarEligibleVillage(
        makeVillage({ type: "HIDEOUT", allianceSystem: false, pvpDisabled: false }),
      ),
    ).toBe(true);
    expect(
      isWorldWarEligibleVillage(
        makeVillage({ type: "STRONGHOLD", allianceSystem: false, pvpDisabled: false }),
      ),
    ).toBe(true);
    expect(
      isWorldWarEligibleVillage(
        makeVillage({
          id: VILLAGE_SYNDICATE_ID,
          name: "Syndicate",
          type: "OUTLAW",
          allianceSystem: false,
          pvpDisabled: false,
        }),
      ),
    ).toBe(true);

    // Horizon (VILLAGE with allianceSystem = false)
    expect(
      isWorldWarEligibleVillage(
        makeVillage({
          name: "Horizon",
          type: "VILLAGE",
          allianceSystem: false,
          pvpDisabled: false,
        }),
      ),
    ).toBe(false);
    // Freedom State (SAFEZONE)
    expect(
      isWorldWarEligibleVillage(
        makeVillage({
          name: "Freedom State",
          type: "SAFEZONE",
          allianceSystem: false,
          pvpDisabled: false,
        }),
      ),
    ).toBe(false);
    // Wake Island (pvpDisabled = true)
    expect(
      isWorldWarEligibleVillage(
        makeVillage({
          name: "Wake Island",
          type: "VILLAGE",
          allianceSystem: true,
          pvpDisabled: true,
        }),
      ),
    ).toBe(false);
  });
});

describe("World War temporary shrine generation", () => {
  it("assigns 10 temporary shrines per participant on distinct unclaimed sectors without touching normal shrines", () => {
    const participants = [
      { id: "v-1", sector: 10 },
      { id: "v-2", sector: 20 },
      { id: "f-1", sector: 30 },
      { id: VILLAGE_SYNDICATE_ID, sector: 484 },
    ];
    const allSectors = [
      // Normal owned shrines and home sectors that must never be used in World War
      { sector: 10, villageId: "v-1", shrineLevel: 3 },
      { sector: 11, villageId: "v-1", shrineLevel: 2 },
      { sector: 12, villageId: "v-1", shrineLevel: 1 },
      { sector: 13, villageId: "v-1", shrineLevel: 3 },
      { sector: 21, villageId: "v-2", shrineLevel: 1 },
      { sector: 485, villageId: VILLAGE_SYNDICATE_ID, shrineLevel: 1 },
    ];
    const villageSectors = [10, 20, 30, 484];
    const objectives = selectWorldWarObjectives(
      allSectors,
      participants,
      villageSectors,
      { shrineHp: 5000 },
      () => 0.1,
    );

    // Every participant receives WORLD_WAR_SHRINES_PER_SIDE (10) temporary shrines
    expect(WORLD_WAR_SHRINES_PER_SIDE).toBe(10);
    expect(objectives).toHaveLength(participants.length * WORLD_WAR_SHRINES_PER_SIDE);
    for (const p of participants) {
      const mine = objectives.filter((o) => o.villageId === p.id);
      expect(mine).toHaveLength(WORLD_WAR_SHRINES_PER_SIDE);
      expect(mine.every((o) => o.isTemporary && !o.isReserve && !o.destroyed)).toBe(
        true,
      );
    }

    // Every objective sector is unique and avoids home, reserved, and already-claimed sectors
    const allObjSectors = objectives.map((o) => o.sector);
    expect(new Set(allObjSectors).size).toBe(allObjSectors.length);
    const forbidden = new Set([
      ...MAP_RESERVED_SECTORS,
      ...villageSectors,
      ...allSectors.map((s) => s.sector),
    ]);
    for (const obj of objectives) {
      expect(forbidden.has(obj.sector)).toBe(false);
    }
  });
});

describe("World War participation, diplomacy overrides, and structure level caps", () => {
  it("resolves living sides, excludes eliminated sides, and overrides permanent ALLY to ENEMY", () => {
    const ww = makeWorldWar();
    expect(getLivingWorldWarParticipants(ww).map((p) => p.villageId)).toEqual([
      "v-1",
      "v-2",
    ]);
    expect(getWarSide(ww, "v-1", "u-1")).toBe("v-1");
    expect(getWarSide(ww, "v-2", "u-2")).toBe("v-2");
    // Eliminated participant returns null
    expect(getWarSide(ww, VILLAGE_SYNDICATE_ID, "u-syn")).toBeNull();
    expect(isObjectiveWarOpen(ww)).toBe(true);
    expect(isObjectiveWarActive(ww)).toBe(true);
    expect(isVillageInvolvedInAnyWar([ww], "v-1")).toBe(true);
    expect(isVillageInvolvedInAnyWar([ww], VILLAGE_SYNDICATE_ID)).toBe(false);

    // Diplomatic ALLY between v-1 and v-2 is overridden to ENEMY by World War
    const rel = getWarRelationship(
      [ww],
      { userId: "u-1", villageId: "v-1" },
      { userId: "u-2", villageId: "v-2" },
    );
    expect(rel).toBe("ENEMY");

    const permanentAllies: VillageAlliance[] = [
      {
        id: "al-1",
        villageIdA: "v-1",
        villageIdB: "v-2",
        status: "ALLY",
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ];
    // Auto-attack treats permanent allies as enemies during World War, but protects them without it
    const viewer = {
      userId: "u-1",
      villageId: "v-1",
      village: { id: "v-1", relationshipA: permanentAllies, relationshipB: [] },
    };
    const alliedTarget = {
      userId: "u-2",
      villageId: "v-2",
      rank: "JONIN" as const,
      status: "AWAKE" as const,
      level: 50,
      allianceStatus: "ALLY" as const,
    };
    expect(isAutoAttackTarget(viewer, alliedTarget, [], 1)).toBe(false);
    expect(isAutoAttackTarget(viewer, alliedTarget, [ww], 1)).toBe(true);

    // Building allyAccess is granted without World War, and denied when World War forces ENEMY
    const alliedSectorVillage = {
      id: "v-2",
      sector: 200,
      type: "VILLAGE" as const,
      structures: [{ route: "/ramenshop", allyAccess: 1 }],
      relationshipA: permanentAllies,
      relationshipB: [],
    } as never;
    const baseUser = {
      userId: "u-1",
      villageId: "v-1",
      village: { sector: 100 },
      activeWars: [] as unknown[],
    };
    expect(
      canAccessStructure(baseUser as never, "/ramenshop", alliedSectorVillage),
    ).toBe(true);
    expect(
      canAccessStructure(
        { ...baseUser, activeWars: [ww] } as never,
        "/ramenshop",
        alliedSectorVillage,
      ),
    ).toBe(false);

    // War allies cannot join a World War
    const joinCheck = canJoinWar(
      ww,
      permanentAllies,
      makeVillage({ id: "v-3" }),
      makeVillage({ id: "v-1" }),
    );
    expect(joinCheck.check).toBe(false);
  });

  it.each(["active", "notice", "eliminated"])(
    "allows an allied hospital only outside World War hostilities (%s)",
    async (phase) => {
      const war = makeWorldWar();
      if (phase === "notice") war.combatStartedAt = new Date(Date.now() + 60_000);
      if (phase === "eliminated") {
        war.participants[1]!.eliminatedAt = new Date();
        war.participants[1]!.warHealth = 0;
        // The war continues between the other two sides.
        war.participants[2]!.eliminatedAt = null;
        war.participants[2]!.warHealth = 1;
      }
      const host = makeVillage({ id: "v-2", sector: 200 });
      const visitor = makeCombatQueryUser("visitor", {
        villageId: "v-1",
        village: makeVillage(),
        sector: host.sector,
      });
      const { usersState } = await preloadBattle([visitor], {
        villages: [host],
        wars: [{ ...war, attackerVillage: null, defenderVillage: null }],
        relations: [
          {
            id: "ally",
            villageIdA: "v-1",
            villageIdB: host.id,
            status: "ALLY",
            createdAt: null,
            updatedAt: null,
          },
        ],
      });
      expect(usersState[0]?.allyVillage).toBe(phase !== "active");
    },
  );

  it.each(["active", "notice", "eliminated"])(
    "settles kills of permanent allies according to World War participation (%s)",
    (phase) => {
      const war = makeWorldWar();
      if (phase === "notice") war.combatStartedAt = new Date(Date.now() + 60_000);
      const villageId = phase === "eliminated" ? VILLAGE_SYNDICATE_ID : "v-2";
      const battle = makeCompleteBattle({
        rewardScaling: 1,
        usersState: [
          makeBattleUser("attacker", { villageId: "v-1", pvpStreak: 0 }),
          makeBattleUser("target", { villageId, curHealth: 0, relationIds: ["ally"] }),
        ],
        extraState: {
          wars: { [war.id]: { ...war, attackerVillage: null, defenderVillage: null } },
          relations: {
            ally: {
              id: "ally",
              villageIdA: "v-1",
              villageIdB: villageId,
              status: "ALLY",
              createdAt: null,
              updatedAt: null,
            },
          },
        },
      });
      expect(calcBattleResult(battle, "attacker")).toMatchObject({
        villagePrestige:
          phase === "active" ? PVP_KILL_PRESTIGE_REWARD : -FRIENDLY_PRESTIGE_COST,
        villageTokens: phase === "active" ? PVP_KILL_TOKEN_REWARD + 5 : 0,
      });
    },
  );

  it("hides shrines at zero health and after elimination from leaders and revealed views", () => {
    const ww = makeWorldWar();
    ww.warObjectives.push({
      ...ww.warObjectives[0]!,
      villageId: VILLAGE_SYNDICATE_ID,
      sector: 350,
    });
    ww.participants[1]!.warHealth = 0;
    ww.participants[2]!.warHealth = 1;
    const visible = [ww.warObjectives[0]!];
    expect(getWarObjectives(ww)).toEqual(visible);
    expect(maskWarObjectives(ww, "v-1", false).warObjectives).toEqual(visible);
    expect(maskWarObjectives(ww, "v-1", true).warObjectives).toEqual(visible);
    expect(ww.warObjectives).toHaveLength(3);
  });

  it("handles espionage visibility, leader decryption roles, and Cypher Hunt masking", () => {
    const ww = makeWorldWar();
    expect(getWarEspionage(ww, "v-1")).toBe(WAR_ESPIONAGE_TARGET);
    expect(areWarObjectivesRevealed(ww, "v-1")).toBe(true);
    expect(areWarObjectivesRevealed(ww, "v-2")).toBe(false);

    // Non-leader in v-2 without espionage sees masked (empty) warObjectives
    const maskedV2 = maskWarObjectives(ww, "v-2", false, "u-2");
    expect(maskedV2.warObjectives).toHaveLength(0);
    // Leader in v-2 sees objectives
    const leaderV2 = maskWarObjectives(ww, "v-2", true, "kage-2");
    expect(leaderV2.warObjectives).toHaveLength(2);

    // Leader checks: Village Kage/Elder, Faction Leader/Co-Leader, Syndicate always false
    expect(
      isWarObjectiveLeader(
        { userId: "kage-1", isElder: false },
        { id: "v-1", kageId: "kage-1", type: "VILLAGE" },
      ),
    ).toBe(true);
    expect(
      isWarObjectiveLeader(
        { userId: "co-1", isElder: false },
        { id: "f-1", kageId: "leader-1", type: "HIDEOUT" },
        { coLeader1: "co-1", coLeader2: null, coLeader3: null },
      ),
    ).toBe(true);
    expect(
      isWarObjectiveLeader(
        { userId: "kage-syn", isElder: true },
        { id: VILLAGE_SYNDICATE_ID, kageId: "kage-syn", type: "OUTLAW" },
      ),
    ).toBe(false);

    // Cypher Hunt masking never exposes rival sectors
    const maskedHunt = maskWorldWarCypherHuntForViewer(
      {
        id: "hunt-1",
        warId: "ww-1",
        startsAt: new Date(),
        endsAt: new Date(Date.now() + 3600_000),
        attackerSector: 0,
        defenderSector: 0,
        attackerBossId: "",
        defenderBossId: "",
        attackerBossMaxHealth: 1,
        attackerBossCurrentHealth: 1,
        defenderBossMaxHealth: 1,
        defenderBossCurrentHealth: 1,
        attackerProgress: 0,
        defenderProgress: 0,
        attackerDecryptedAt: null,
        defenderDecryptedAt: null,
        winnerVillageId: null,
        resolvedAt: null,
        participants: [
          {
            huntId: "hunt-1",
            villageId: "v-1",
            sector: 301,
            bossId: "boss-1",
            bossMaxHealth: 1000,
            bossCurrentHealth: 1000,
            progress: 50,
            decryptedAt: null,
          },
          {
            huntId: "hunt-1",
            villageId: "v-2",
            sector: 302,
            bossId: "boss-1",
            bossMaxHealth: 1000,
            bossCurrentHealth: 500,
            progress: 100,
            decryptedAt: new Date(),
          },
        ],
      },
      "v-1",
      ww.rules,
      new Map([
        ["v-1", "Konoki"],
        ["v-2", "Shroud"],
      ]),
    );
    expect(maskedHunt.sector).toBeNull();
    expect(maskedHunt.rivals).toHaveLength(1);
    expect(maskedHunt.rivals?.[0]).toEqual({
      villageId: "v-2",
      villageName: "Shroud",
      progress: 100,
      decrypted: true,
      bossHpPercent: 50,
    });
    expect("sector" in (maskedHunt.rivals?.[0] ?? {})).toBe(false);
  });

  it("caps built structures at temporaryLevelCap while leaving unbuilt buildings at 0 and remaining upgrade-proof", () => {
    const future = new Date(Date.now() + 86_400_000);
    const past = new Date(Date.now() - 86_400_000);
    const structure = (s: {
      level: number;
      temporaryLevelBonus: number;
      temporaryLevelCap: number | null;
      temporaryLevelBonusExpiresAt: Date | null;
    }) => s as Parameters<typeof getEffectiveStructureLevel>[0];

    // Built structure level 7 with temporaryLevelCap = 1 -> effective level 1
    expect(
      getEffectiveStructureLevel(
        structure({
          level: 7,
          temporaryLevelBonus: 0,
          temporaryLevelCap: 1,
          temporaryLevelBonusExpiresAt: future,
        }),
      ),
    ).toBe(1);

    // Even if upgraded to level 10 during penalty window, cap still enforces level 1
    expect(
      getEffectiveStructureLevel(
        structure({
          level: 10,
          temporaryLevelBonus: 0,
          temporaryLevelCap: 1,
          temporaryLevelBonusExpiresAt: future,
        }),
      ),
    ).toBe(1);

    // Unbuilt structure (level 0) stays 0
    expect(
      getEffectiveStructureLevel(
        structure({
          level: 0,
          temporaryLevelBonus: 0,
          temporaryLevelCap: 1,
          temporaryLevelBonusExpiresAt: future,
        }),
      ),
    ).toBe(0);

    // Expired cap restores full level
    expect(
      getEffectiveStructureLevel(
        structure({
          level: 7,
          temporaryLevelBonus: 0,
          temporaryLevelCap: 1,
          temporaryLevelBonusExpiresAt: past,
        }),
      ),
    ).toBe(7);

    // Positive 2x World War victory bonus (+6 levels) applies normally when cap is null
    expect(
      getEffectiveStructureLevel(
        structure({
          level: 5,
          temporaryLevelBonus: 6,
          temporaryLevelCap: null,
          temporaryLevelBonusExpiresAt: future,
        }),
      ),
    ).toBe(11);
  });
});
