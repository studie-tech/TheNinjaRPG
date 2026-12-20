import { afterEach, describe, expect, it, spyOn } from "bun:test";
import {
  MIRROR_EXCLUDED_EFFECT_TYPES,
  SAGE_MODE_ACTIVATION_JUTSU_ID,
} from "@/drizzle/constants";
import type { Item, Jutsu, SageMode } from "@/drizzle/schema";
import {
  actionPointsAfterAction,
  availableUserActions,
  getActionPointCost,
  insertAction,
  performBattleAction,
} from "@/libs/combat/actions";
import { performAIaction } from "@/libs/combat/ai_v2";
import { maskUsersState } from "@/libs/combat/masking";
import { applyEffects, checkFriendlyFire } from "@/libs/combat/process";
import {
  expireOrphanedPuppets,
  getActivePuppetEffect,
  getPuppetRemainingAp,
  isActorPuppeted,
  isPuppetImmune,
  puppetActionBlockedReason,
} from "@/libs/combat/puppet";
import {
  captureBattleReplayAction,
  createBattleReplayRecorder,
} from "@/libs/combat/replay";
import { replayActionDetails } from "@/libs/combat/replayView";
import { validateActionTarget } from "@/libs/combat/targetValidation";
import { alignBattle } from "@/libs/combat/turn";
import type { BattleUserJutsu, CombatAction } from "@/libs/combat/types";
import { getBattleGrid, getItemCombatLevel } from "@/libs/combat/util";
import { insertAiSchema } from "@/validators/aiInput";
import {
  BloodlineValidator,
  DamageTag,
  FleeTag,
  HealTag,
  IncreaseDamageGivenTag,
  isNegativeUserEffect,
  JutsuValidator,
  PuppetTag,
  RecoilTag,
  SageModeValidator,
  SkillTreeValidator,
} from "@/validators/combat";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeCompleteBattle,
  makeEffect,
  makeJutsu,
} from "../../setup/combat";

const baseJutsuPayload = {
  name: "Puppet Strings",
  image: "/puppet.png",
  description: "Control an enemy like a puppet",
  battleDescription: "%user attaches chakra strings to %target",
  extraBaseCost: 0,
  jutsuWeapon: "NONE" as const,
  jutsuType: "NORMAL" as const,
  requiredPetSpeciesId: null,
  jutsuRank: "B" as const,
  requiredRank: "CHUNIN" as const,
  requiredLevel: 10,
  method: "SINGLE" as const,
  coordinateTargeting: null,
  methodSize: null,
  target: "OPPONENT" as const,
  range: 4,
  statClassification: "Genjutsu" as const,
  elementClassification: "None" as const,
  hidden: false,
  injectableInBattle: false,
  healthCost: 0,
  chakraCost: 20,
  staminaCost: 0,
  healthCostReducePerLvl: 0,
  chakraCostReducePerLvl: 0,
  staminaCostReducePerLvl: 0,
  actionCostPerc: 40,
  cooldown: 3,
  requiredSkillId: null,
  bloodlineId: null,
  requiredBloodlineItemId: null,
  villageId: null,
  battleUsageType: "BOTH" as const,
  reskinParentJutsuId: null,
  bloodlineReskinId: null,
  parentJutsuId: null,
  effects: [PuppetTag.parse({ power: 100, apControl: 50, rounds: 1 })],
};

const makeJutsuRef = (jutsuId: string): BattleUserJutsu => ({
  id: `uj-${jutsuId}`,
  jutsuId,
  level: 10,
  experience: 0,
  equipped: true,
  lastUsedRound: -10,
  originalCooldown: 0,
});

const makeCombatJutsu = (overrides: Partial<Jutsu> = {}): Jutsu =>
  makeJutsu({
    id: "j-attack",
    name: "Fireball",
    target: "OPPONENT",
    method: "SINGLE",
    range: 4,
    actionCostPerc: 40,
    cooldown: 0,
    chakraCost: 10,
    staminaCost: 0,
    healthCost: 0,
    effects: [
      DamageTag.parse({
        power: 50,
        calculation: "static",
        rounds: 0,
        friendlyFire: "ENEMIES",
      }),
    ],
    ...overrides,
  });

const makeCombatItem = (overrides: Partial<Item> = {}): Item =>
  ({
    id: "item-kunai",
    name: "Kunai",
    image: "/kunai.png",
    description: "Throwable weapon",
    battleDescription: "%user throws a kunai at %target",
    itemType: "WEAPON",
    weaponType: "KUNAI",
    rarity: "COMMON",
    slot: "ITEM",
    target: "OPPONENT",
    method: "SINGLE",
    range: 4,
    actionCostPerc: 20,
    cooldown: 0,
    healthCost: 0,
    chakraCost: 0,
    staminaCost: 0,
    healthCostReducePerLvl: 0,
    chakraCostReducePerLvl: 0,
    staminaCostReducePerLvl: 0,
    destroyOnUse: false,
    preventBattleUsage: false,
    maxDurability: 100,
    battleUsageType: "BOTH",
    effects: [
      DamageTag.parse({
        power: 30,
        calculation: "static",
        rounds: 0,
        friendlyFire: "ENEMIES",
      }),
    ],
    ...overrides,
  }) as unknown as Item;

const makeUserEffect = ((
  type: Parameters<typeof makeEffect>[0],
  tagFields: Parameters<typeof makeEffect>[1] = {},
  runtimeFields: Parameters<typeof makeEffect>[2] = {},
) =>
  makeEffect(type, tagFields, {
    targetType: "user",
    ...runtimeFields,
  })) as typeof makeEffect;

const makeBattleFixture = (overrides: Parameters<typeof makeCompleteBattle>[0] = {}) =>
  makeCompleteBattle({
    createdAt: new Date("2020-01-01T00:00:00.000Z"),
    updatedAt: new Date("2020-01-01T00:00:00.000Z"),
    roundStartAt: new Date(),
    width: 13,
    height: 7,
    ...overrides,
  });

afterEach(() => {
  spyOn(Math, "random").mockRestore();
});

describe("puppet tag schema and validators", () => {
  it("enforces apControl bounds [10, 100] and rounds >= 1", () => {
    expect(PuppetTag.safeParse({ power: 80, apControl: 10, rounds: 1 }).success).toBe(
      true,
    );
    expect(PuppetTag.safeParse({ power: 100, apControl: 100, rounds: 3 }).success).toBe(
      true,
    );
    expect(PuppetTag.safeParse({ power: 100, apControl: 9, rounds: 1 }).success).toBe(
      false,
    );
    expect(PuppetTag.safeParse({ power: 100, apControl: 101, rounds: 1 }).success).toBe(
      false,
    );
    expect(PuppetTag.safeParse({ power: 100, apControl: 50, rounds: 0 }).success).toBe(
      false,
    );
  });

  it("classifies puppet as a negative cleansable effect excluded from mirror", () => {
    expect(isNegativeUserEffect(PuppetTag.parse({}))).toBe(true);
    expect(MIRROR_EXCLUDED_EFFECT_TYPES.has("puppet")).toBe(true);
  });

  it("enforces SINGLE method, no expanded methodSize, and combatant target on jutsu", () => {
    expect(JutsuValidator.safeParse(baseJutsuPayload).success).toBe(true);
    expect(
      JutsuValidator.safeParse({ ...baseJutsuPayload, target: "SELF", range: 0 })
        .success,
    ).toBe(false);
    expect(
      JutsuValidator.safeParse({ ...baseJutsuPayload, target: "GROUND" }).success,
    ).toBe(false);
    expect(
      JutsuValidator.safeParse({ ...baseJutsuPayload, method: "AOE_CIRCLE_SPAWN" })
        .success,
    ).toBe(false);
    expect(
      JutsuValidator.safeParse({ ...baseJutsuPayload, methodSize: { x: 1, y: 0 } })
        .success,
    ).toBe(false);
  });

  it("rejects puppet on passive bloodlines, skills, and sage modes", () => {
    const puppetEffect = PuppetTag.parse({ power: 100, apControl: 50, rounds: 1 });
    expect(
      BloodlineValidator.safeParse({
        name: "BL",
        image: "/bl.png",
        description: "desc",
        rank: "A",
        regenIncrease: 0,
        villageId: null,
        effects: [puppetEffect],
      }).success,
    ).toBe(false);
    expect(
      SkillTreeValidator.safeParse({
        name: "Skill",
        image: "/s.png",
        description: "desc",
        tier: 1,
        requiredSkillIds: [],
        restrictedSkillIds: [],
        costSkillPoints: 1,
        effects: [puppetEffect],
      }).success,
    ).toBe(false);
    expect(
      SageModeValidator.safeParse({
        name: "Sage",
        image: "/sage.png",
        description: "desc",
        level: 1,
        requiredSageMastery: 0,
        activationRounds: 3,
        afterEffectRounds: 0,
        chakraCostPerc: 10,
        staminaCostPerc: 10,
        actionCostPerc: 20,
        villageId: null,
        effects: [puppetEffect],
        afterEffects: [],
        level2Effects: [],
      }).success,
    ).toBe(false);
  });

  it("accepts preventPuppet on AI edit schema and detects AI immunity", () => {
    const parsed = insertAiSchema.shape.preventPuppet.safeParse(true);
    expect(parsed.success).toBe(true);
    expect(isPuppetImmune({ isAi: true, preventPuppet: true })).toBe(true);
    expect(isPuppetImmune({ isAi: true, preventPuppet: false })).toBe(false);
    expect(isPuppetImmune({ isAi: false, preventPuppet: true })).toBe(false);
  });
});

describe("puppet application, counterplay, and caps", () => {
  const castPuppet = (
    overrides: {
      casterOverrides?: Partial<ReturnType<typeof makeBattleUser>>;
      targetOverrides?: Partial<ReturnType<typeof makeBattleUser>>;
      extraEffects?: ReturnType<typeof makeEffect>[];
      power?: number;
      apControl?: number;
      rounds?: number;
    } = {},
  ) => {
    const caster = makeBattleUser("p1", {
      username: "Puppeteer",
      direction: "left",
      longitude: 1,
      latitude: 1,
      ...overrides.casterOverrides,
    });
    const target = makeBattleUser("p2", {
      username: "Victim",
      direction: "right",
      longitude: 2,
      latitude: 1,
      ...overrides.targetOverrides,
    });
    const puppetEffect = makeUserEffect(
      "puppet",
      {
        power: overrides.power ?? 100,
        apControl: overrides.apControl ?? 40,
        rounds: overrides.rounds ?? 2,
      },
      {
        creatorId: caster.userId,
        targetId: target.userId,
        createdRound: 2,
        isNew: true,
        castThisRound: true,
      },
    );
    const battle = makeBattleFixture({
      round: 2,
      activeUserId: caster.userId,
      usersState: [caster, target],
      usersEffects: [...(overrides.extraEffects ?? []), puppetEffect],
    });
    return applyEffects(battle, caster.userId);
  };

  it("applies on a passing power% roll and resists on a failed roll", () => {
    spyOn(Math, "random").mockReturnValue(0.2);
    const hit = castPuppet({ power: 50, apControl: 60, rounds: 2 });
    expect(hit.newBattle.usersEffects.some((e) => e.type === "puppet")).toBe(true);
    expect(hit.actionEffects.some((a) => a.txt.includes("[60 AP]"))).toBe(true);

    spyOn(Math, "random").mockReturnValue(0.9);
    const miss = castPuppet({ power: 50, apControl: 60, rounds: 2 });
    expect(miss.newBattle.usersEffects.some((e) => e.type === "puppet")).toBe(false);
    expect(miss.actionEffects.some((a) => a.txt.includes("resists"))).toBe(true);
  });

  it("is prevented by debuffprevent", () => {
    spyOn(Math, "random").mockReturnValue(0.0);
    const prevent = makeUserEffect(
      "debuffprevent",
      { power: 100, rounds: 3 },
      {
        creatorId: "p2",
        targetId: "p2",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );
    const res = castPuppet({ extraEffects: [prevent] });
    expect(res.newBattle.usersEffects.some((e) => e.type === "puppet")).toBe(false);
    expect(res.actionEffects.some((a) => a.txt.includes("cannot be debuffed"))).toBe(
      true,
    );
  });

  it("allows puppeting an ally and controlling them against enemies without self-hitting", () => {
    spyOn(Math, "random").mockReturnValue(0.0);
    const hit = castPuppet({
      targetOverrides: { direction: "left" },
      power: 100,
      apControl: 50,
      rounds: 2,
    });
    expect(hit.newBattle.usersEffects.some((e) => e.type === "puppet")).toBe(true);

    // Controlling a puppeted ally keeps enemies as OPPONENT and excludes self on OTHER_USER
    const fireball = makeCombatJutsu({ actionCostPerc: 20 });
    const puppeteer = makeBattleUser("p1", {
      username: "Puppeteer",
      direction: "left",
      longitude: 1,
      latitude: 1,
    });
    const ally = makeBattleUser("a2", {
      username: "Teammate",
      direction: "left",
      longitude: 2,
      latitude: 1,
      actionPoints: 100,
      jutsus: [makeJutsuRef(fireball.id)],
    });
    const enemy = makeBattleUser("e1", {
      username: "Enemy",
      direction: "right",
      longitude: 3,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
    });
    const battle = makeBattleFixture({
      round: 2,
      activeUserId: "a2",
      usersState: [puppeteer, ally, enemy],
      usersEffects: [
        makeUserEffect(
          "puppet",
          { power: 100, apControl: 40, rounds: 2 },
          {
            id: "ally-puppet",
            creatorId: "p1",
            targetId: "a2",
            createdRound: 1,
            isNew: false,
            castThisRound: false,
          },
        ),
      ],
      extraState: { jutsus: { [fireball.id]: fireball } },
    });
    const grid = getBattleGrid(1, battle);
    const actions = availableUserActions(battle, "a2", true, true);
    const basicAttack = actions.find((a) => a.id === "basicAttack")!;
    const allyTile = grid.getHex({ col: ally.longitude, row: ally.latitude })!;
    const enemyTile = grid.getHex({ col: enemy.longitude, row: enemy.latitude })!;

    expect(
      validateActionTarget({
        user: ally,
        battle,
        action: basicAttack,
        target: allyTile,
        grid,
        timeDiff: 0,
        precomputedUserId: "a2",
        precomputedActions: actions,
        sessionUserId: "p1",
      }).isValid,
    ).toBe(false);
    expect(
      validateActionTarget({
        user: ally,
        battle,
        action: basicAttack,
        target: enemyTile,
        grid,
        timeDiff: 0,
        precomputedUserId: "a2",
        precomputedActions: actions,
        sessionUserId: "p1",
      }).isValid,
    ).toBe(true);

    const res = performBattleAction({
      battle,
      action: basicAttack,
      grid,
      actorId: "a2",
      longitude: enemy.longitude,
      latitude: enemy.latitude,
    });
    expect(res.newBattle.usersState[2]!.curHealth).toBeLessThan(5000);
  });

  it("is blocked on AI with preventPuppet enabled", () => {
    spyOn(Math, "random").mockReturnValue(0.0);
    const res = castPuppet({
      targetOverrides: { isAi: true, preventPuppet: true },
    });
    expect(res.newBattle.usersEffects.some((e) => e.type === "puppet")).toBe(false);
    expect(
      res.actionEffects.some((a) => a.txt.includes("cannot be controlled as a puppet")),
    ).toBe(true);
  });

  it("is removed by cleanse unless blocked by cleanseprevent", () => {
    spyOn(Math, "random").mockReturnValue(0.0);
    const caster = makeBattleUser("p1", { direction: "left" });
    const target = makeBattleUser("p2", { direction: "right" });
    const activePuppet = makeUserEffect(
      "puppet",
      { power: 100, apControl: 50, rounds: 2 },
      {
        creatorId: "p1",
        targetId: "p2",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );
    const cleanseEff = makeUserEffect(
      "cleanse",
      { power: 100, rounds: 0 },
      {
        creatorId: "p2",
        targetId: "p2",
        createdRound: 2,
        isNew: true,
        castThisRound: true,
      },
    );
    const battle = makeBattleFixture({
      round: 2,
      usersState: [caster, target],
      usersEffects: [activePuppet, cleanseEff],
    });
    const res = applyEffects(battle, "p2");
    expect(res.newBattle.usersEffects.some((e) => e.type === "puppet")).toBe(false);
    expect(isActorPuppeted(res.newBattle, "p2")).toBe(false);

    // When cleanseprevent is active, cleanse is blocked and puppet remains
    const blockedBattle = makeBattleFixture({
      round: 2,
      usersState: [caster, target],
      usersEffects: [
        makeUserEffect(
          "puppet",
          { power: 100, apControl: 50, rounds: 2 },
          {
            id: "puppet-kept",
            creatorId: "p1",
            targetId: "p2",
            createdRound: 1,
            isNew: false,
            castThisRound: false,
          },
        ),
        makeUserEffect(
          "cleanseprevent",
          { power: 100, rounds: 3 },
          {
            id: "cp-1",
            creatorId: "p1",
            targetId: "p2",
            createdRound: 1,
            isNew: false,
            castThisRound: false,
          },
        ),
        makeUserEffect(
          "cleanse",
          { power: 100, rounds: 0 },
          {
            id: "cleanse-2",
            creatorId: "p2",
            targetId: "p2",
            createdRound: 2,
            isNew: true,
            castThisRound: true,
          },
        ),
      ],
    });
    const blockedRes = applyEffects(blockedBattle, "p2");
    expect(blockedRes.newBattle.usersEffects.some((e) => e.type === "puppet")).toBe(
      true,
    );
  });

  it("rejects overlapping puppet on an already-puppeted target", () => {
    spyOn(Math, "random").mockReturnValue(0.0);
    const existing = makeUserEffect(
      "puppet",
      { power: 100, apControl: 40, rounds: 2 },
      {
        id: "existing-puppet",
        creatorId: "p1",
        targetId: "p2",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );
    const res = castPuppet({ extraEffects: [existing] });
    expect(res.newBattle.usersEffects.filter((e) => e.type === "puppet")).toHaveLength(
      1,
    );
    expect(
      res.actionEffects.some((a) => a.txt.includes("already controlled as a puppet")),
    ).toBe(true);
  });

  it("enforces max 1 active puppet per puppeteer at both pre-cast and resolution", () => {
    spyOn(Math, "random").mockReturnValue(0.0);
    const p1 = makeBattleUser("p1", { direction: "left" });
    const foe1 = makeBattleUser("foe1", { direction: "right" });
    const foe2 = makeBattleUser("foe2", { direction: "right" });
    const existing = makeUserEffect(
      "puppet",
      { power: 100, apControl: 40, rounds: 2 },
      {
        id: "puppet-1",
        creatorId: "p1",
        targetId: "foe1",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );
    const battle = makeBattleFixture({
      round: 2,
      usersState: [p1, foe1, foe2],
      usersEffects: [existing],
    });
    const purePuppetAction = {
      effects: [PuppetTag.parse({ power: 100, apControl: 40, rounds: 1 })],
    } as Pick<CombatAction, "effects">;
    expect(puppetActionBlockedReason(purePuppetAction, p1, battle)).toBe(
      "You can only control one puppet at a time",
    );

    const secondCast = makeUserEffect(
      "puppet",
      { power: 100, apControl: 40, rounds: 2 },
      {
        id: "puppet-2",
        creatorId: "p1",
        targetId: "foe2",
        createdRound: 2,
        isNew: true,
        castThisRound: true,
      },
    );
    battle.usersEffects.push(secondCast);
    const res = applyEffects(battle, "p1");
    expect(res.newBattle.usersEffects.filter((e) => e.type === "puppet")).toHaveLength(
      1,
    );
    expect(
      res.actionEffects.some((a) =>
        a.txt.includes("can only control one puppet at a time"),
      ),
    ).toBe(true);
  });

  it("does not let an unresolved sibling puppet tag block a guaranteed puppet tag in the same cast", () => {
    const p1 = makeBattleUser("p1", { direction: "left" });
    const foe = makeBattleUser("foe", { direction: "right" });
    const firstTag = makeUserEffect(
      "puppet",
      { power: 100, apControl: 40, rounds: 2 },
      {
        id: "puppet-guaranteed",
        creatorId: "p1",
        targetId: "foe",
        createdRound: 2,
        isNew: true,
        castThisRound: true,
      },
    );
    const secondTag = makeUserEffect(
      "puppet",
      { power: 0, apControl: 20, rounds: 2 },
      {
        id: "puppet-zero",
        creatorId: "p1",
        targetId: "foe",
        createdRound: 2,
        isNew: true,
        castThisRound: true,
      },
    );
    const battle = makeBattleFixture({
      round: 2,
      usersState: [p1, foe],
      usersEffects: [firstTag, secondTag],
    });
    const res = applyEffects(battle, "p1");
    const activePuppets = res.newBattle.usersEffects.filter((e) => e.type === "puppet");
    expect(activePuppets).toHaveLength(1);
    expect(activePuppets[0]?.id).toBe("puppet-guaranteed");
    expect(
      res.actionEffects.some((a) => a.txt.includes("already controlled as a puppet")),
    ).toBe(true);
  });
});

describe("puppet split-turn AP, allegiance, restricted actions, and handoff", () => {
  const buildPuppetBattle = (
    apControl = 40,
    extraUsers: ReturnType<typeof makeBattleUser>[] = [],
  ) => {
    const fireball = makeCombatJutsu();
    const allyHeal = makeCombatJutsu({
      id: "j-heal",
      name: "Ally Heal",
      target: "ALLY",
      actionCostPerc: 20,
      effects: [
        HealTag.parse({
          power: 50,
          calculation: "static",
          rounds: 0,
          friendlyFire: "FRIENDLY",
        }),
      ],
    });
    const fleeJutsu = makeCombatJutsu({
      id: "j-flee",
      name: "Smoke Escape",
      target: "SELF",
      range: 0,
      actionCostPerc: 20,
      effects: [FleeTag.parse({ power: 100, rounds: 0 })],
    });
    const sageActivation = makeCombatJutsu({
      id: SAGE_MODE_ACTIVATION_JUTSU_ID,
      name: "Activate Sage Mode",
      target: "SELF",
      range: 0,
      actionCostPerc: 20,
      effects: [],
    });
    const kunai = makeCombatItem();
    const potion = makeCombatItem({
      id: "item-potion",
      name: "Ramen",
      itemType: "CONSUMABLE",
      destroyOnUse: true,
      target: "SELF",
      range: 0,
      actionCostPerc: 20,
      effects: [HealTag.parse({ power: 100, calculation: "static", rounds: 0 })],
    });

    const puppeteer = makeBattleUser("p1", {
      username: "Puppeteer",
      direction: "left",
      longitude: 1,
      latitude: 1,
      curHealth: 3000,
      maxHealth: 5000,
      actionPoints: 0,
      round: 2,
    });
    const victim = makeBattleUser("p2", {
      username: "Victim",
      direction: "right",
      longitude: 2,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
      actionPoints: 100,
      round: 1,
      sageModeId: "sage-1",
      jutsus: [
        makeJutsuRef(fireball.id),
        makeJutsuRef(allyHeal.id),
        makeJutsuRef(fleeJutsu.id),
      ],
      items: [
        makeBattleUserItem({
          id: "ui-kunai",
          itemId: kunai.id,
          durability: 100,
          quantity: 1,
        }),
        makeBattleUserItem({
          id: "ui-potion",
          itemId: potion.id,
          durability: 100,
          quantity: 2,
        }),
      ],
    });

    const puppetEffect = makeUserEffect(
      "puppet",
      { power: 100, apControl, rounds: 2 },
      {
        id: "active-puppet",
        creatorId: "p1",
        targetId: "p2",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );

    return makeBattleFixture({
      round: 2,
      battleType: "COMBAT",
      activeUserId: "p2",
      usersState: [puppeteer, victim, ...extraUsers],
      usersEffects: [puppetEffect],
      extraState: {
        jutsus: {
          [fireball.id]: fireball,
          [allyHeal.id]: allyHeal,
          [fleeJutsu.id]: fleeJutsu,
          [SAGE_MODE_ACTIVATION_JUTSU_ID]: sageActivation,
        },
        items: {
          [kunai.id]: kunai,
          [potion.id]: potion,
        },
        sageModes: {
          "sage-1": {
            id: "sage-1",
            name: "Toad",
            image: "/sage.png",
            chakraCostPerc: 0,
            staminaCostPerc: 0,
            actionCostPerc: 20,
            activationRounds: 3,
            afterEffectRounds: 0,
            effects: [],
            afterEffects: [],
            level2Effects: [],
          } as unknown as SageMode,
        },
      },
    });
  };

  it("blocks flee, basic clear/cleanse, and sage mode activation while keeping normal actions", () => {
    const battle = buildPuppetBattle(40);
    const ids = availableUserActions(battle, "p2", true, true).map((a) => a.id);
    expect(ids).not.toContain("item-potion");
    expect(ids).not.toContain("flee");
    expect(ids).not.toContain("j-flee");
    expect(ids).not.toContain("clear");
    expect(ids).not.toContain("cleanse");
    expect(ids).not.toContain(SAGE_MODE_ACTIVATION_JUTSU_ID);
    expect(ids).toEqual(
      expect.arrayContaining([
        "move",
        "basicAttack",
        "j-attack",
        "j-heal",
        "item-kunai",
        "wait",
      ]),
    );
    const waitAction = availableUserActions(battle, "p2", true, true).find(
      (a) => a.id === "wait",
    );
    expect(waitAction?.name).toBe("End Puppet Control");
  });

  it("blocks items with imbued flee while puppeted and imbued swap while immobilized", () => {
    const battle = buildPuppetBattle(40);
    const victim = battle.usersState.find((u) => u.userId === "p2")!;
    battle.extraState.items["item-potion"]!.destroyOnUse = false;
    const potionItem = victim.items.find((i) => i.id === "ui-potion")!;
    potionItem.imbuementEffects = [
      makeUserEffect("flee", { power: 100, target: "SELF" }),
    ];

    expect(
      availableUserActions(battle, "p2", true, true).map((a) => a.id),
    ).not.toContain("item-potion");

    potionItem.imbuementEffects = [makeUserEffect("swap", { power: 100 })];
    expect(availableUserActions(battle, "p2", true, true).map((a) => a.id)).toContain(
      "item-potion",
    );

    battle.usersEffects.push(
      makeUserEffect(
        "moveprevent",
        { power: 100, rounds: 2 },
        {
          id: "active-moveprevent",
          creatorId: "p1",
          targetId: "p2",
          createdRound: 1,
          isNew: false,
          castThisRound: false,
        },
      ),
    );
    expect(
      availableUserActions(battle, "p2", true, true).map((a) => a.id),
    ).not.toContain("item-potion");
  });

  it("caps puppeteer AP by apControl (and stun), allows 1v1 self-hit and healing puppeteer, then returns remaining AP to victim", () => {
    const battle = buildPuppetBattle(40);
    const grid = getBattleGrid(1, battle);
    const victim = battle.usersState[1]!;

    // Puppeteer has 40 AP budget even though victim has 100 AP
    expect(actionPointsAfterAction(victim, battle).availableActionPoints).toBe(40);

    // 1) Heal puppeteer using victim's ALLY heal (20 AP)
    const healAction = availableUserActions(battle, "p2", true, true).find(
      (a) => a.id === "j-heal",
    )!;
    const afterHeal = performBattleAction({
      battle,
      action: healAction,
      grid,
      actorId: "p2",
      longitude: 1,
      latitude: 1,
    });
    expect(afterHeal.newBattle.usersState[0]!.curHealth).toBe(3500);
    expect(afterHeal.newBattle.usersState[1]!.actionPoints).toBe(80);
    expect(getPuppetRemainingAp(afterHeal.newBattle, "p2")).toBe(20);

    // 2) Hit victim themselves in 1v1 using victim's OPPONENT weapon (20 AP) -> consumes durability normally
    const kunaiAction = availableUserActions(
      afterHeal.newBattle,
      "p2",
      true,
      true,
    ).find((a) => a.id === "item-kunai")!;
    const afterKunai = performBattleAction({
      battle: afterHeal.newBattle,
      action: kunaiAction,
      grid,
      actorId: "p2",
      longitude: 2,
      latitude: 1,
    });
    const updatedVictim = afterKunai.newBattle.usersState[1]!;
    expect(updatedVictim.curHealth).toBeLessThan(5000);
    expect(updatedVictim.items.find((i) => i.id === "ui-kunai")?.durability).toBe(97);
    expect(updatedVictim.actionPoints).toBe(60);
    // Victim's direction and controllerId never mutated
    expect(updatedVictim.direction).toBe("right");
    expect(updatedVictim.controllerId).toBe("p2");
    // Puppet phase finished -> victim retains remaining 60 AP on their turn
    expect(isActorPuppeted(afterKunai.newBattle, "p2")).toBe(false);
    const aligned = alignBattle(afterKunai.newBattle, [2], "p2");
    expect(aligned.actor.userId).toBe("p2");
    expect(
      actionPointsAfterAction(aligned.actor, afterKunai.newBattle)
        .availableActionPoints,
    ).toBe(60);
  });

  it("rejects a stale consumable action before spending pools, AP, items, or puppet control", () => {
    const battle = buildPuppetBattle(40);
    const grid = getBattleGrid(1, battle);
    const potionAction = availableUserActions(
      { ...battle, usersEffects: [] },
      "p2",
      true,
      true,
    ).find((a) => a.id === "item-potion")!;
    potionAction.chakraCost = 10;
    potionAction.staminaCost = 10;
    const victim = battle.usersState[1]!;
    const before = structuredClone(victim);
    const effectsBefore = structuredClone(battle.usersEffects);
    expect(
      insertAction({
        battle,
        action: potionAction,
        grid,
        actorId: "p2",
        longitude: 2,
        latitude: 1,
      }),
    ).toBe(false);
    expect(victim.actionPoints).toBe(before.actionPoints);
    expect(victim.curHealth).toBe(before.curHealth);
    expect(victim.curChakra).toBe(before.curChakra);
    expect(victim.curStamina).toBe(before.curStamina);
    expect(victim.items).toEqual(before.items);
    expect(victim.usedActions).toEqual(before.usedActions);
    expect(battle.usersEffects).toEqual(effectsBefore);
    expect(battle.usersState[0]!.curHealth).toBe(3000);
  });

  it("lets the victim use their consumable after puppet control ends", () => {
    const battle = buildPuppetBattle(40);
    battle.usersEffects = [];
    const potionAction = availableUserActions(battle, "p2", true, true).find(
      (a) => a.id === "item-potion",
    )!;
    const res = performBattleAction({
      battle,
      action: potionAction,
      grid: getBattleGrid(1, battle),
      actorId: "p2",
      longitude: 2,
      latitude: 1,
    });
    expect(
      res.newBattle.usersState[1]!.items.find((i) => i.id === "ui-potion")?.quantity,
    ).toBe(1);
    expect(res.newBattle.usersState[1]!.actionPoints).toBe(80);
  });

  it("redirects SELF buffs and heals to the puppeteer while keeping SELF debuffs on the puppet", () => {
    const battle = buildPuppetBattle(60);
    const grid = getBattleGrid(1, battle);
    const victim = battle.usersState[1]!;

    // Offensive Stance (SELF buff) resolves on the puppeteer
    const stance = availableUserActions(battle, "p2", true, true).find(
      (a) => a.id === "offensiveStance",
    )!;
    const afterStance = performBattleAction({
      battle,
      action: stance,
      grid,
      actorId: "p2",
      longitude: victim.longitude,
      latitude: victim.latitude,
    });
    const dmgGiven = afterStance.newBattle.usersEffects.find(
      (e) => e.type === "increasedamagegiven",
    );
    expect(dmgGiven?.targetId).toBe("p1");

    // Attack jutsu with an embedded SELF buff + SELF debuff redirects only the buff
    const hybridJutsu = makeCombatJutsu({
      id: "j-hybrid",
      name: "Hybrid Strike",
      target: "OPPONENT",
      actionCostPerc: 20,
      effects: [
        DamageTag.parse({
          power: 50,
          calculation: "static",
          rounds: 0,
          friendlyFire: "ENEMIES",
        }),
        IncreaseDamageGivenTag.parse({
          power: 25,
          rounds: 2,
          target: "SELF",
          friendlyFire: "FRIENDLY",
        }),
        RecoilTag.parse({
          power: 10,
          rounds: 2,
          target: "SELF",
        }),
      ],
    });
    afterStance.newBattle.extraState.jutsus[hybridJutsu.id] = hybridJutsu;
    afterStance.newBattle.usersState[1]!.jutsus.push(makeJutsuRef(hybridJutsu.id));
    const hybridAction = availableUserActions(
      afterStance.newBattle,
      "p2",
      true,
      true,
    ).find((a) => a.id === "j-hybrid")!;

    const afterHybrid = performBattleAction({
      battle: afterStance.newBattle,
      action: hybridAction,
      grid,
      actorId: "p2",
      longitude: victim.longitude,
      latitude: victim.latitude,
    });
    const hybridBuff = afterHybrid.newBattle.usersEffects.find(
      (e) => e.actionId === "j-hybrid" && e.type === "increasedamagegiven",
    );
    const hybridRecoil = afterHybrid.newBattle.usersEffects.find(
      (e) => e.actionId === "j-hybrid" && e.type === "recoil",
    );
    expect(hybridBuff?.targetId).toBe("p1");
    expect(hybridRecoil?.targetId).toBe("p2");
  });

  it("preserves unspent AP for the target when puppeteer clicks End Puppet Control early", () => {
    const battle = buildPuppetBattle(60);
    const grid = getBattleGrid(1, battle);
    const waitAction = availableUserActions(battle, "p2", true, true).find(
      (a) => a.id === "wait",
    )!;
    expect(
      getActionPointCost("p2", battle, { ...waitAction, actionCostPerc: 60 }),
    ).toBe(0);
    const recorder = createBattleReplayRecorder(battle);
    const replayAction = captureBattleReplayAction(
      waitAction,
      getActionPointCost("p2", battle, waitAction),
    );
    const res = performBattleAction({
      battle,
      action: waitAction,
      grid,
      actorId: "p2",
      longitude: 2,
      latitude: 1,
    });
    expect(isActorPuppeted(res.newBattle, "p2")).toBe(false);
    expect(res.newBattle.usersState[1]!.actionPoints).toBe(100);
    expect(waitAction.actionCostPerc).toBe(0);
    const replay = recorder.record(res.newBattle, 1, replayAction);
    expect(
      replayActionDetails({
        actionId: "wait",
        description: waitAction.battleDescription,
        replay,
      }),
    ).toMatchObject({ name: "End Puppet Control", apCost: 0 });
    const endTurn = availableUserActions(res.newBattle, "p2", true, true).find(
      (action) => action.id === "wait",
    )!;
    expect(endTurn.name).toBe("End Turn");
    expect(getActionPointCost("p2", res.newBattle, endTurn)).toBe(100);
  });

  it("resets roundStartAt when puppet control ends so post-action alignBattle keeps the victim's turn", () => {
    const expiredStart = new Date(Date.now() - 120_000);

    // 1. Explicit early release via End Puppet Control
    const releaseBattle = buildPuppetBattle(60);
    releaseBattle.roundStartAt = expiredStart;
    const releaseGrid = getBattleGrid(1, releaseBattle);
    const waitAction = availableUserActions(releaseBattle, "p2", true, true).find(
      (a) => a.id === "wait",
    )!;
    const afterRelease = performBattleAction({
      battle: releaseBattle,
      action: waitAction,
      grid: releaseGrid,
      actorId: "p2",
      longitude: 2,
      latitude: 1,
    });
    expect(afterRelease.newBattle.roundStartAt.getTime()).toBeGreaterThan(
      expiredStart.getTime(),
    );
    const alignedAfterRelease = alignBattle(afterRelease.newBattle, [2], "p2");
    expect(alignedAfterRelease.actor.userId).toBe("p2");
    expect(alignedAfterRelease.progressRound).toBe(false);

    // 2. Spending the last of the puppet AP budget
    const spendBattle = buildPuppetBattle(20);
    spendBattle.roundStartAt = expiredStart;
    const spendGrid = getBattleGrid(1, spendBattle);
    const kunaiAction = availableUserActions(spendBattle, "p2", true, true).find(
      (a) => a.id === "item-kunai",
    )!;
    const afterSpend = performBattleAction({
      battle: spendBattle,
      action: kunaiAction,
      grid: spendGrid,
      actorId: "p2",
      longitude: 2,
      latitude: 1,
    });
    expect(isActorPuppeted(afterSpend.newBattle, "p2")).toBe(false);
    expect(afterSpend.newBattle.roundStartAt.getTime()).toBeGreaterThan(
      expiredStart.getTime(),
    );
    const alignedAfterSpend = alignBattle(afterSpend.newBattle, [2], "p2");
    expect(alignedAfterSpend.actor.userId).toBe("p2");
    expect(alignedAfterSpend.progressRound).toBe(false);
  });

  it("caps puppet AP by stun reduction when both stun and puppet are active", () => {
    const battle = buildPuppetBattle(100);
    battle.usersEffects.push(
      makeUserEffect(
        "stun",
        { power: 100, apReduction: 30, rounds: 2 },
        {
          creatorId: "p1",
          targetId: "p2",
          createdRound: 1,
          isNew: false,
          castThisRound: false,
        },
      ),
    );
    expect(
      actionPointsAfterAction(battle.usersState[1]!, battle).availableActionPoints,
    ).toBe(70);
  });

  it("hands remaining AP back to an immobilized victim when leftover puppet AP cannot afford any action", () => {
    const battle = buildPuppetBattle(30);
    // Victim is immobilized (so 10-AP move is unavailable); cheapest remaining action costs 20 AP.
    battle.usersEffects.push(
      makeUserEffect(
        "moveprevent",
        { power: 100, rounds: 2 },
        {
          creatorId: "p1",
          targetId: "p2",
          createdRound: 1,
          isNew: false,
          castThisRound: false,
        },
      ),
    );
    // Simulate puppeteer already spent 20 AP -> 10 puppet AP left, 80 real AP left.
    battle.usersState[1]!.actionPoints = 80;
    battle.usersEffects[0]!.puppetState = {
      round: 2,
      remainingAp: 10,
      finished: false,
    };

    const aligned = alignBattle(battle, [2], "p2");
    expect(aligned.changedController).toBe(true);
    expect(aligned.actor.userId).toBe("p2");
    expect(isActorPuppeted(battle, "p2")).toBe(false);
    expect(actionPointsAfterAction(aligned.actor, battle).availableActionPoints).toBe(
      80,
    );
  });

  it("hands control back to victim on puppet timeout without advancing to next actor", () => {
    const battle = buildPuppetBattle(50);
    battle.roundStartAt = new Date(Date.now() - 120_000);
    const aligned = alignBattle(battle, [2], "p2");
    expect(aligned.changedController).toBe(true);
    expect(aligned.actor.userId).toBe("p2");
    expect(isActorPuppeted(battle, "p2")).toBe(false);
    expect(battle.usersState[1]!.actionPoints).toBe(100);
  });

  it("expires orphaned puppet effects immediately when the puppeteer dies or flees", () => {
    const battle = buildPuppetBattle(50);
    battle.usersState[0]!.curHealth = 0;
    const freed = expireOrphanedPuppets(battle);
    expect(freed).toEqual([{ targetUsername: "Victim", creatorUsername: "Puppeteer" }]);
    expect(getActivePuppetEffect(battle, "p2")).toBeNull();
  });

  it("allows targeting puppet's teammate in 2v2 with OPPONENT jutsu", () => {
    const enemyAlly = makeBattleUser("p3", {
      username: "EnemyTeammate",
      direction: "right",
      longitude: 3,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
    });
    const battle = buildPuppetBattle(40, [enemyAlly]);
    const grid = getBattleGrid(1, battle);
    const fireball = availableUserActions(battle, "p2", true, true).find(
      (a) => a.id === "j-attack",
    )!;
    const res = performBattleAction({
      battle,
      action: fireball,
      grid,
      actorId: "p2",
      longitude: 3,
      latitude: 1,
    });
    expect(res.newBattle.usersState[2]!.curHealth).toBeLessThan(5000);
  });

  it("lets OTHER_USER actions (such as Basic Attack) target the puppet itself while excluding the puppeteer", () => {
    const battle = buildPuppetBattle(40);
    const grid = getBattleGrid(1, battle);
    const puppeteer = battle.usersState[0]!;
    const victim = battle.usersState[1]!;
    const actions = availableUserActions(battle, "p2", true, true);
    const basicAttack = actions.find((a) => a.id === "basicAttack")!;
    expect(basicAttack.target).toBe("OTHER_USER");

    const victimTile = grid.getHex({ col: victim.longitude, row: victim.latitude })!;
    const puppeteerTile = grid.getHex({
      col: puppeteer.longitude,
      row: puppeteer.latitude,
    })!;

    // Highlight / click validation allows puppet self-hit and blocks hitting puppeteer
    expect(
      validateActionTarget({
        user: victim,
        battle,
        action: basicAttack,
        target: victimTile,
        grid,
        timeDiff: 0,
        precomputedUserId: "p2",
        precomputedActions: actions,
        sessionUserId: "p1",
      }).isValid,
    ).toBe(true);
    expect(
      validateActionTarget({
        user: victim,
        battle,
        action: basicAttack,
        target: puppeteerTile,
        grid,
        timeDiff: 0,
        precomputedUserId: "p2",
        precomputedActions: actions,
        sessionUserId: "p1",
      }).isValid,
    ).toBe(false);

    // Performing Basic Attack on the puppet's own tile damages the puppet
    const res = performBattleAction({
      battle,
      action: basicAttack,
      grid,
      actorId: "p2",
      longitude: victim.longitude,
      latitude: victim.latitude,
    });
    expect(res.newBattle.usersState[1]!.curHealth).toBeLessThan(5000);
    expect(res.newBattle.usersState[0]!.curHealth).toBe(3000);

    // Trying to target the puppeteer with OTHER_USER Basic Attack is rejected
    expect(() =>
      performBattleAction({
        battle: res.newBattle,
        action: basicAttack,
        grid,
        actorId: "p2",
        longitude: puppeteer.longitude,
        latitude: puppeteer.latitude,
      }),
    ).toThrow();
  });
});

describe("AI-driven puppet turns", () => {
  it("drives a human victim puppeted by an AI using inverted allegiance and never self-KOs when stuck", () => {
    const fireball = makeCombatJutsu({ actionCostPerc: 40 });
    const boss = makeBattleUser("boss", {
      username: "Boss",
      isAi: true,
      direction: "right",
      longitude: 3,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
    });
    const hero = makeBattleUser("hero", {
      username: "Hero",
      isAi: false,
      direction: "left",
      longitude: 1,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
      actionPoints: 100,
      jutsus: [makeJutsuRef(fireball.id)],
    });
    const puppetEffect = makeUserEffect(
      "puppet",
      { power: 100, apControl: 40, rounds: 2 },
      {
        creatorId: "boss",
        targetId: "hero",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );
    const battle = makeBattleFixture({
      round: 2,
      activeUserId: "hero",
      usersState: [boss, hero],
      usersEffects: [puppetEffect],
      extraState: {
        jutsus: { [fireball.id]: fireball },
        aiProfiles: {
          Default: {
            id: "Default",
            includeDefaultRules: false,
            rules: [
              {
                conditions: [],
                action: {
                  type: "use_specific_jutsu",
                  jutsuId: fireball.id,
                  target: "CLOSEST_OPPONENT",
                },
              },
            ],
          } as never,
        },
      },
    });
    const grid = getBattleGrid(1, battle);
    const aiRes = performAIaction(battle, grid, "hero");
    const updatedHero = aiRes.nextBattle.usersState.find((u) => u.userId === "hero")!;
    const updatedBoss = aiRes.nextBattle.usersState.find((u) => u.userId === "boss")!;
    // AI must execute the configured attack against puppet's inverted enemy (hero), not release or hit boss
    expect(aiRes.nextActionId).toBe(fireball.id);
    expect(aiRes.aiDescriptions.join(" ")).not.toContain("releases puppet control");
    expect(updatedBoss.curHealth).toBe(5000);
    expect(updatedHero.curHealth).toBeLessThan(5000);
    expect(updatedHero.curHealth).toBeGreaterThan(0);
    expect(updatedHero.actionPoints).toBeLessThan(100);

    // Stuck case: if hero has no affordable action (e.g. immobilized & high-cost jutsu only),
    // AI releases puppet phase cleanly without setting curHealth = 0.
    const stuckHero = makeBattleUser("hero", {
      username: "Hero",
      isAi: false,
      direction: "left",
      longitude: 1,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
      curChakra: 0,
      curStamina: 0,
      actionPoints: 100,
      jutsus: [],
    });
    const stuckBattle = makeBattleFixture({
      round: 2,
      activeUserId: "hero",
      usersState: [boss, stuckHero],
      usersEffects: [
        makeUserEffect(
          "puppet",
          { power: 100, apControl: 10, rounds: 2 },
          {
            creatorId: "boss",
            targetId: "hero",
            createdRound: 1,
            isNew: false,
            castThisRound: false,
          },
        ),
        makeUserEffect(
          "moveprevent",
          { power: 100, rounds: 2 },
          {
            creatorId: "boss",
            targetId: "hero",
            createdRound: 1,
            isNew: false,
            castThisRound: false,
          },
        ),
        makeUserEffect(
          "increasepoolcost",
          { power: 10, calculation: "static", poolsAffected: ["Chakra"], rounds: 2 },
          {
            creatorId: "boss",
            targetId: "hero",
            createdRound: 1,
            isNew: false,
            castThisRound: false,
          },
        ),
      ],
    });
    const expiredStart = new Date(Date.now() - 120_000);
    stuckBattle.roundStartAt = expiredStart;
    const stuckRes = performAIaction(stuckBattle, grid, "hero");
    const survivingHero = stuckRes.nextBattle.usersState.find(
      (u) => u.userId === "hero",
    )!;
    expect(stuckRes.nextActionId).toBeUndefined();
    expect(survivingHero.curHealth).toBe(5000);
    expect(isActorPuppeted(stuckRes.nextBattle, "hero")).toBe(false);
    expect(stuckRes.nextBattle.roundStartAt.getTime()).toBeGreaterThan(
      expiredStart.getTime(),
    );
    const aligned = alignBattle(stuckRes.nextBattle, [2], "hero");
    expect(aligned.actor.userId).toBe("hero");
    expect(aligned.progressRound).toBe(false);
  });

  it("preserves isVillageDutyCopy in puppet action masking so item costs match the server", () => {
    const dutyDefender = makeBattleUser("duty-def", {
      isAi: true,
      isVillageDutyCopy: true,
      level: 50,
    });
    const [masked] = maskUsersState([dutyDefender], "p1", new Set(["duty-def"]));
    expect(masked?.isVillageDutyCopy).toBe(true);
    expect(getItemCombatLevel({ level: 1 }, masked!)).toBe(1);
    expect(getItemCombatLevel({ level: 1 }, dutyDefender)).toBe(1);
  });

  it("preserves petId and petSpeciesId in both puppet and owned action projections", () => {
    const companion = makeBattleUser("pet-actor", {
      controllerId: "owner-1",
      isAi: true,
      petId: "pet-123",
      petSpeciesId: "species-wolf",
    });
    const [puppetMasked] = maskUsersState(
      [companion],
      "puppeteer-1",
      new Set(["pet-actor"]),
    );
    expect(puppetMasked?.petId).toBe("pet-123");
    expect(puppetMasked?.petSpeciesId).toBe("species-wolf");

    const [ownedMasked] = maskUsersState([companion], "owner-1");
    expect(ownedMasked?.petId).toBe("pet-123");
    expect(ownedMasked?.petSpeciesId).toBe("species-wolf");

    const [publicMasked] = maskUsersState([companion], "observer-1");
    expect(publicMasked?.petId).toBeUndefined();
    expect(publicMasked?.petSpeciesId).toBeUndefined();
  });

  it("keeps a puppeted ground cast's allegiance after the puppeteer despawns", () => {
    const leftOwner = makeBattleUser("left-owner", {
      username: "Owner",
      direction: "left",
      longitude: 0,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
    });
    const leftSummon = makeBattleUser("left-summon", {
      username: "Summon",
      direction: "left",
      isSummon: true,
      isPiloted: true,
      controllerId: "left-owner",
      longitude: 1,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
    });
    const groundHazard = makeCombatJutsu({
      id: "j-ground-enemies",
      name: "Enemy Hazard",
      target: "GROUND",
      method: "SINGLE",
      range: 4,
      actionCostPerc: 20,
      effects: [
        DamageTag.parse({
          power: 50,
          rounds: 3,
          calculation: "static",
          friendlyFire: "ENEMIES",
        }),
      ],
    });
    const rightPuppet = makeBattleUser("right-puppet", {
      username: "Puppet",
      direction: "right",
      longitude: 2,
      latitude: 1,
      curHealth: 5000,
      maxHealth: 5000,
      actionPoints: 100,
      jutsus: [makeJutsuRef(groundHazard.id)],
    });
    const battle = makeBattleFixture({
      round: 2,
      activeUserId: "right-puppet",
      usersState: [leftOwner, leftSummon, rightPuppet],
      usersEffects: [
        makeUserEffect(
          "puppet",
          { power: 100, apControl: 40, rounds: 2 },
          {
            creatorId: "left-summon",
            targetId: "right-puppet",
            createdRound: 1,
            isNew: false,
            castThisRound: false,
          },
        ),
      ],
      extraState: {
        jutsus: { [groundHazard.id]: groundHazard },
      },
    });
    const grid = getBattleGrid(1, battle);
    const hazardAction = availableUserActions(battle, "right-puppet", true, true).find(
      (a) => a.id === groundHazard.id,
    )!;
    const afterCast = performBattleAction({
      battle,
      action: hazardAction,
      grid,
      actorId: "right-puppet",
      longitude: 0,
      latitude: 1,
    });
    const groundEffect = afterCast.newBattle.groundEffects.find(
      (e) => e.actionId === groundHazard.id && e.type === "damage",
    )!;
    expect(groundEffect.creatorId).toBe("right-puppet");
    expect(groundEffect.puppeteerId).toBe("left-summon");
    expect(groundEffect.puppeteerDirection).toBe("left");

    // Despawn the left-side puppeteer summon from usersState.
    const remainingUsers = afterCast.newBattle.usersState.filter(
      (u) => u.userId !== "left-summon",
    );
    expect(checkFriendlyFire(groundEffect, leftOwner, remainingUsers)).toBe(false);
    expect(checkFriendlyFire(groundEffect, rightPuppet, remainingUsers)).toBe(true);
  });
});
