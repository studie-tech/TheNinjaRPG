import { afterEach, describe, expect, it, vi } from "bun:test";
import { availableUserActions, insertAction } from "@/libs/combat/actions";
import { canSwapCombatants } from "@/libs/combat/footprint";
import {
  buildPlaybackFrames,
  createCombatPlaybackRecorder,
} from "@/libs/combat/playback";
import { applyEffects } from "@/libs/combat/process";
import { swap } from "@/libs/combat/tags";
import type {
  BattleUserState,
  CompleteBattle,
  GroundEffect,
  ReturnedBattle,
} from "@/libs/combat/types";
import { getBattleGrid, isValidMove } from "@/libs/combat/util";
import {
  AllTags,
  BloodlineValidator,
  CloneTag,
  DamageTag,
  ItemValidator,
  JutsuValidator,
  PuppetTag,
  SageModeValidator,
  SkillTreeValidator,
  SummonTag,
  SwapTag,
  tagTypes,
} from "@/validators/combat";
import {
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
  makeEffect,
  makeJutsu,
  makeWeapon,
} from "../../setup/combat";
import { makeSummonTemplate } from "./helpers/summon";

const WIDTH = 13;
const HEIGHT = 9;
const battleBounds = { width: WIDTH, height: HEIGHT } as ReturnedBattle;

type Tile = { col: number; row: number };

const fighter = (
  id: string,
  { col, row }: Tile,
  overrides: Partial<BattleUserState> = {},
) => makeBattleUser(id, { longitude: col, latitude: row, ...overrides });

const runSwap = (
  caster: BattleUserState,
  target: BattleUserState,
  options: {
    power?: number;
    powerPerLevel?: number;
    level?: number;
    createdRound?: number;
    usersEffects?: CompleteBattle["usersEffects"];
    bystanders?: BattleUserState[];
    groundEffects?: GroundEffect[];
    groundTimers?: CompleteBattle["extraState"]["groundEffectTimeTrackers"];
  } = {},
) => {
  const effect = makeEffect(
    "swap",
    {
      power: options.power ?? 100,
      powerPerLevel: options.powerPerLevel ?? 0,
    },
    {
      creatorId: caster.userId,
      targetId: target.userId,
      targetType: "user",
      level: options.level ?? 1,
      createdRound: options.createdRound ?? 2,
      isNew: true,
      castThisRound: true,
    },
  );
  const info = swap(
    battleBounds,
    effect,
    options.usersEffects ?? [],
    caster,
    target,
    [caster, target, ...(options.bystanders ?? [])],
    options.groundEffects ?? [],
    options.groundTimers,
  );
  return { effect, info };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("SwapTag schema & authoring validation", () => {
  it("registers swap in AllTags and tagTypes with expected defaults", () => {
    expect(tagTypes).toContain("swap");
    const parsed = SwapTag.parse({});
    expect(parsed).toMatchObject({
      type: "swap",
      rounds: 0,
      power: 100,
      powerPerLevel: 0,
      calculation: "percentage",
      target: "INHERIT",
    });
    expect(AllTags.parse({ type: "swap" })).toMatchObject({
      type: "swap",
      rounds: 0,
      power: 100,
    });
  });

  const baseJutsu = () => ({
    ...makeJutsu({
      name: "Body Replacement Swap",
      target: "OTHER_USER",
      method: "SINGLE",
      range: 4,
      effects: [SwapTag.parse({})],
    }),
    extraBaseCost: 0,
    jutsuWeapon: "NONE" as const,
    jutsuType: "NORMAL" as const,
    requiredPetSpeciesId: null,
    jutsuRank: "B" as const,
    requiredRank: "GENIN" as const,
    requiredLevel: 1,
    coordinateTargeting: null,
    methodSize: null,
    statClassification: "None" as const,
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
    cooldown: 2,
    requiredSkillId: null,
    bloodlineId: null,
    requiredBloodlineItemId: null,
    villageId: null,
    battleUsageType: "BOTH" as const,
    reskinParentJutsuId: null,
    bloodlineReskinId: null,
    parentJutsuId: null,
  });

  it.each(["OTHER_USER", "OPPONENT", "ALLY", "CHARACTER"] as const)(
    "accepts SINGLE jutsu with %s target",
    (target) => {
      expect(JutsuValidator.safeParse({ ...baseJutsu(), target }).success).toBe(true);
    },
  );

  it.each(["SELF", "GROUND", "EMPTY_GROUND"] as const)(
    "rejects jutsu with %s target",
    (target) => {
      expect(
        JutsuValidator.safeParse({
          ...baseJutsu(),
          target,
          range: target === "SELF" ? 0 : 4,
        }).success,
      ).toBe(false);
    },
  );

  it("rejects non-SINGLE method, expanded methodSize, and SELF/COORDINATES tag targets", () => {
    expect(
      JutsuValidator.safeParse({ ...baseJutsu(), method: "AOE_CIRCLE_SPAWN" }).success,
    ).toBe(false);
    expect(
      JutsuValidator.safeParse({ ...baseJutsu(), methodSize: { x: 1, y: 0 } }).success,
    ).toBe(false);
    expect(
      JutsuValidator.safeParse({
        ...baseJutsu(),
        effects: [SwapTag.parse({ target: "SELF" })],
      }).success,
    ).toBe(false);
    expect(
      JutsuValidator.safeParse({
        ...baseJutsu(),
        effects: [
          SwapTag.parse({
            target: "COORDINATES",
            coordinateTargeting: {
              selection: "ALL",
              randomCount: 1,
              coordinates: [{ longitude: 1, latitude: 1 }],
            },
          }),
        ],
      }).success,
    ).toBe(false);
  });

  it("reports both tag names and field paths for invalid mixed swap and puppet actions", () => {
    const result = JutsuValidator.safeParse({
      ...baseJutsu(),
      target: "GROUND",
      method: "AOE_CIRCLE_SPAWN",
      methodSize: { x: 1, y: 1 },
      effects: [SwapTag.parse({}), PuppetTag.parse({})],
    });
    expect(result.success).toBe(false);
    if (result.success) return;
    for (const name of ["Swap", "Puppet"]) {
      expect(result.error.issues).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            path: ["target"],
            message: `${name} tags must target another combatant.`,
          }),
          expect.objectContaining({
            path: ["method"],
            message: `${name} tags require the SINGLE attack method.`,
          }),
          expect.objectContaining({
            path: ["methodSize"],
            message: `${name} tags cannot use an expanded method size.`,
          }),
        ]),
      );
    }
  });

  it("accepts a combat consumable item carrying swap", () => {
    const item = {
      ...makeWeapon({
        name: "Substitution Tag",
        itemType: "CONSUMABLE",
        slot: "ITEM",
        target: "OTHER_USER",
        method: "SINGLE",
        range: 4,
        destroyOnUse: true,
        cost: 100,
        effects: [SwapTag.parse({})],
      }),
      image: "https://example.com/tag.png",
      description: "Swap places with another combatant.",
      battleDescription: "%user swaps positions with %target",
      repsCost: 0,
      seichiSilverCost: 0,
      coordinateTargeting: null,
      methodSize: null,
      weaponType: "NONE" as const,
      rarity: "COMMON" as const,
      requiredLevel: 1,
      xpToLevel: 100,
      parentItemId: null,
      expireFromStoreAt: null,
      crystalTargetTypes: null,
      requiredSkillId: null,
      bloodlineId: null,
      villageId: null,
      farmYieldItemId: null,
      farmExtractSeedItemId: null,
      maxImbueNumber: 1,
      maxDurability: 100,
      stackSize: 1,
      healthCost: 0,
      chakraCost: 0,
      staminaCost: 0,
      healthCostReducePerLvl: 0,
      chakraCostReducePerLvl: 0,
      staminaCostReducePerLvl: 0,
      actionCostPerc: 30,
      cooldown: 1,
      maxEquips: 1,
      hidden: false,
      preventBattleUsage: false,
      battleUsageType: "BOTH" as const,
    };
    expect(ItemValidator.safeParse(item).success).toBe(true);
  });
});

describe("swap handler", () => {
  it("exchanges battlefield positions between caster and enemy", () => {
    const caster = fighter("hero", { col: 2, row: 4 }, { direction: "left" });
    const enemy = fighter("enemy", { col: 7, row: 3 }, { direction: "right" });
    const { info } = runSwap(caster, enemy);

    expect(caster).toMatchObject({ longitude: 7, latitude: 3 });
    expect(enemy).toMatchObject({ longitude: 2, latitude: 4 });
    expect(info?.txt).toBe("hero swaps positions with enemy");
  });

  it("exchanges battlefield positions between caster and ally", () => {
    const caster = fighter("hero", { col: 1, row: 4 }, { direction: "left" });
    const ally = fighter("healer", { col: 6, row: 2 }, { direction: "left" });
    runSwap(caster, ally);

    expect(caster).toMatchObject({ longitude: 6, latitude: 2 });
    expect(ally).toMatchObject({ longitude: 1, latitude: 4 });
  });

  it("cancels swap when caster has active moveprevent", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const caster = fighter("hero", { col: 2, row: 4 });
    const target = fighter("enemy", { col: 6, row: 4 });
    const root = makeEffect(
      "moveprevent",
      { power: 100, rounds: 2 },
      { targetId: "hero", createdRound: 1, isNew: false, castThisRound: false },
    );

    const { info, effect } = runSwap(caster, target, {
      usersEffects: [root],
      createdRound: 2,
    });

    expect(caster).toMatchObject({ longitude: 2, latitude: 4 });
    expect(target).toMatchObject({ longitude: 6, latitude: 4 });
    expect(effect.rounds).toBe(0);
    expect(info?.txt).toContain("cannot swap positions while immobilized");
  });

  it("cancels swap when target has active moveprevent", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const caster = fighter("hero", { col: 2, row: 4 });
    const target = fighter("enemy", { col: 6, row: 4 });
    const root = makeEffect(
      "moveprevent",
      { power: 100, rounds: 2 },
      { targetId: "enemy", createdRound: 1, isNew: false, castThisRound: false },
    );

    const { info, effect } = runSwap(caster, target, {
      usersEffects: [root],
      createdRound: 2,
    });

    expect(caster).toMatchObject({ longitude: 2, latitude: 4 });
    expect(target).toMatchObject({ longitude: 6, latitude: 4 });
    expect(effect.rounds).toBe(0);
    expect(info?.txt).toContain("cannot be swapped");
  });

  it("respects success chance from power and powerPerLevel", () => {
    vi.spyOn(Math, "random").mockReturnValue(0.6);
    const caster = fighter("hero", { col: 2, row: 4 });
    const target = fighter("enemy", { col: 6, row: 4 });

    const missed = runSwap(caster, target, { power: 50, powerPerLevel: 0 });
    expect(caster).toMatchObject({ longitude: 2, latitude: 4 });
    expect(target).toMatchObject({ longitude: 6, latitude: 4 });
    expect(missed.info?.txt).toContain("fails to swap positions");

    const landed = runSwap(caster, target, {
      power: 50,
      powerPerLevel: 0.5,
      level: 40,
    });
    expect(caster).toMatchObject({ longitude: 6, latitude: 4 });
    expect(target).toMatchObject({ longitude: 2, latitude: 4 });
    expect(landed.info?.txt).toBe("hero swaps positions with enemy");
  });

  it("rejects self-swaps and dead/fled combatants without moving anyone", () => {
    const caster = fighter("hero", { col: 2, row: 4 });
    const self = runSwap(caster, caster);
    expect(self.info?.txt).toContain("cannot swap positions with themselves");

    const dead = fighter("dead", { col: 5, row: 4 }, { curHealth: 0 });
    const deadSwap = runSwap(caster, dead);
    expect(deadSwap.info).toBeUndefined();
    expect(caster).toMatchObject({ longitude: 2, latitude: 4 });
  });

  it("transfers ground-effect entry timers for both combatants when dropping an enemy into a ground AoE", () => {
    const caster = fighter("hero", { col: 2, row: 4 });
    const enemy = fighter("enemy", { col: 6, row: 4 });
    const aoeAtCaster = {
      ...makeEffect("damage", { rounds: 3 }),
      longitude: 2,
      latitude: 4,
      timeTracker: { hero: 1 },
    } as GroundEffect;
    const aoeAtEnemy = {
      ...makeEffect("damage", { rounds: 3 }),
      longitude: 6,
      latitude: 4,
      timeTracker: { enemy: 1 },
    } as GroundEffect;

    runSwap(caster, enemy, {
      createdRound: 2,
      groundEffects: [aoeAtCaster, aoeAtEnemy],
    });

    expect(aoeAtCaster.timeTracker).toEqual({ enemy: 2 });
    expect(aoeAtEnemy.timeTracker).toEqual({ hero: 2 });
  });
});

describe("swap footprint & placement validation", () => {
  it("allows swapping with a large boss when the boss fits at the caster tile", () => {
    const caster = fighter("hero", { col: 3, row: 4 });
    const boss = fighter(
      "boss",
      { col: 8, row: 4 },
      {
        isAi: true,
        battleFootprintRadius: 1,
      },
    );

    expect(canSwapCombatants(caster, boss, [caster, boss], [], battleBounds)).toBe(
      true,
    );
    runSwap(caster, boss);
    expect(caster).toMatchObject({ longitude: 8, latitude: 4 });
    expect(boss).toMatchObject({ longitude: 3, latitude: 4 });
  });

  it("rejects swapping with a large boss when the caster stands at the arena edge", () => {
    const caster = fighter("hero", { col: 0, row: 4 });
    const boss = fighter(
      "boss",
      { col: 6, row: 4 },
      {
        isAi: true,
        battleFootprintRadius: 1,
      },
    );

    expect(canSwapCombatants(caster, boss, [caster, boss], [], battleBounds)).toBe(
      false,
    );
    const { info } = runSwap(caster, boss);
    expect(caster).toMatchObject({ longitude: 0, latitude: 4 });
    expect(boss).toMatchObject({ longitude: 6, latitude: 4 });
    expect(info?.txt).toContain("cannot swap positions");
  });

  it("rejects swapping with a large boss when a bystander or barrier blocks the swapped footprint", () => {
    const caster = fighter("hero", { col: 3, row: 4 });
    const boss = fighter(
      "boss",
      { col: 8, row: 4 },
      {
        isAi: true,
        battleFootprintRadius: 1,
      },
    );
    const bystander = fighter("ally", { col: 4, row: 4 });
    expect(
      canSwapCombatants(caster, boss, [caster, boss, bystander], [], battleBounds),
    ).toBe(false);

    const barrier = {
      type: "barrier",
      longitude: 4,
      latitude: 4,
    } as GroundEffect;
    expect(
      canSwapCombatants(caster, boss, [caster, boss], [barrier], battleBounds),
    ).toBe(false);
  });

  it("filters pure-swap invalid targets in isValidMove while keeping combo attacks targetable", () => {
    const caster = fighter("hero", { col: 0, row: 4 }, { direction: "left" });
    const boss = fighter(
      "boss",
      { col: 5, row: 4 },
      {
        direction: "right",
        isAi: true,
        battleFootprintRadius: 1,
      },
    );
    const battle = makeCompleteBattle({
      width: WIDTH,
      height: HEIGHT,
      usersState: [caster, boss],
    });
    const grid = getBattleGrid(1, battle);
    const casterHex = grid.getHex({ col: 0, row: 4 })!;
    const bossHex = grid.getHex({ col: 5, row: 4 })!;

    const pureSwap = makeCombatAction({
      target: "CHARACTER",
      method: "SINGLE",
      range: 6,
      effects: [SwapTag.parse({})],
    });
    // Self-target rejected
    expect(
      isValidMove({
        action: pureSwap,
        target: casterHex,
        clicked: casterHex,
        user: caster,
        users: [caster, boss],
        barriers: [],
        grid,
      }),
    ).toBe(false);
    // Boss cannot fit on edge tile (0, 4)
    expect(
      isValidMove({
        action: pureSwap,
        target: bossHex,
        clicked: bossHex,
        user: caster,
        users: [caster, boss],
        barriers: [],
        grid,
      }),
    ).toBe(false);

    // Damage + swap combo remains targetable so damage still lands
    const damageSwap = makeCombatAction({
      target: "OPPONENT",
      method: "SINGLE",
      range: 6,
      effects: [DamageTag.parse({ power: 20, rounds: 0 }), SwapTag.parse({})],
    });
    expect(
      isValidMove({
        action: damageSwap,
        target: bossHex,
        clicked: bossHex,
        user: caster,
        users: [caster, boss],
        barriers: [],
        grid,
      }),
    ).toBe(true);
  });
});

describe("swap full combat integration (clone, summon, ground AoE, immobilization, playback)", () => {
  it("pairs cleanly with clone: spawns a clone, swaps places with it, and expires cleanly at its new tile", () => {
    const caster = fighter("hero", { col: 2, row: 4 }, { direction: "left" });
    const enemy = fighter("enemy", { col: 10, row: 4 }, { direction: "right" });
    let battle = makeCompleteBattle({
      width: WIDTH,
      height: HEIGHT,
      round: 1,
      createdAt: new Date(Date.now() - 10_000),
      usersState: [caster, enemy],
      usersEffects: [],
      groundEffects: [],
    });
    const grid = getBattleGrid(1, battle);

    // Spawn clone at (5, 4)
    const cloneAction = makeCombatAction({
      id: "clone-jutsu",
      target: "EMPTY_GROUND",
      method: "SINGLE",
      range: 5,
      effects: [CloneTag.parse({ power: 50, rounds: 2 })],
    });
    expect(
      insertAction({
        battle,
        grid,
        action: cloneAction,
        actorId: "hero",
        longitude: 5,
        latitude: 4,
      }),
    ).toBe(true);
    battle = applyEffects(battle, "hero", cloneAction).newBattle;

    const spawnedClone = battle.usersState.find((u) => u.isSummon && !u.isOriginal)!;
    expect(spawnedClone).toMatchObject({ longitude: 5, latitude: 4 });

    // Swap caster (2, 4) with clone (5, 4)
    const swapAction = makeCombatAction({
      id: "swap-jutsu",
      target: "OTHER_USER",
      method: "SINGLE",
      range: 5,
      effects: [SwapTag.parse({})],
    });
    battle.round = 2;
    expect(
      insertAction({
        battle,
        grid,
        action: swapAction,
        actorId: "hero",
        longitude: 5,
        latitude: 4,
      }),
    ).toBe(true);
    battle = applyEffects(battle, "hero", swapAction).newBattle;

    const heroAfter = battle.usersState.find((u) => u.userId === "hero")!;
    const cloneAfter = battle.usersState.find((u) => u.userId === spawnedClone.userId)!;
    expect(heroAfter).toMatchObject({ longitude: 5, latitude: 4 });
    expect(cloneAfter).toMatchObject({ longitude: 2, latitude: 4 });
    expect(heroAfter.usedTagTypes).toContain("swap");

    // Expire clone ground effect and ensure the clone disappears cleanly from its swapped tile
    const cloneGround = battle.groundEffects.find((g) => g.type === "clone")!;
    cloneGround.rounds = 0;
    battle.round = 3;
    battle = applyEffects(battle, "hero").newBattle;
    expect(
      battle.usersState.find((u) => u.userId === spawnedClone.userId),
    ).toBeUndefined();
  });

  it("pairs cleanly with summon: spawns a summon and swaps places with it", () => {
    const caster = fighter("hero", { col: 2, row: 4 }, { direction: "left" });
    const enemy = fighter("enemy", { col: 10, row: 4 }, { direction: "right" });
    const template = {
      ...makeSummonTemplate("toad", "Gamabunta"),
      effects: [],
    };
    let battle = makeCompleteBattle({
      width: WIDTH,
      height: HEIGHT,
      round: 1,
      createdAt: new Date(Date.now() - 10_000),
      usersState: [caster, enemy, template],
      usersEffects: [],
      groundEffects: [],
    });
    const grid = getBattleGrid(1, battle);

    const summonAction = makeCombatAction({
      id: "summon-jutsu",
      target: "EMPTY_GROUND",
      method: "SINGLE",
      range: 5,
      effects: [SummonTag.parse({ aiId: "toad", aiHp: 500, rounds: 3, power: 100 })],
    });
    expect(
      insertAction({
        battle,
        grid,
        action: summonAction,
        actorId: "hero",
        longitude: 6,
        latitude: 4,
      }),
    ).toBe(true);
    battle = applyEffects(battle, "hero", summonAction).newBattle;

    const summoned = battle.usersState.find((u) => u.summonSourceId === "toad")!;
    expect(summoned).toMatchObject({ longitude: 6, latitude: 4 });

    const swapAction = makeCombatAction({
      id: "swap-jutsu",
      target: "ALLY",
      method: "SINGLE",
      range: 6,
      effects: [SwapTag.parse({})],
    });
    battle.round = 2;
    expect(
      insertAction({
        battle,
        grid,
        action: swapAction,
        actorId: "hero",
        longitude: 6,
        latitude: 4,
      }),
    ).toBe(true);
    battle = applyEffects(battle, "hero", swapAction).newBattle;

    expect(battle.usersState.find((u) => u.userId === "hero")).toMatchObject({
      longitude: 6,
      latitude: 4,
    });
    expect(battle.usersState.find((u) => u.userId === summoned.userId)).toMatchObject({
      longitude: 2,
      latitude: 4,
    });
  });

  it("drops an enemy into a ground AoE so the AoE damages them on the next round", () => {
    const caster = fighter("hero", { col: 3, row: 4 }, { direction: "left" });
    const enemy = fighter(
      "enemy",
      { col: 7, row: 4 },
      { direction: "right", curHealth: 5000, maxHealth: 5000 },
    );

    let battle = makeCompleteBattle({
      width: WIDTH,
      height: HEIGHT,
      round: 1,
      createdAt: new Date(Date.now() - 10_000),
      usersState: [caster, enemy],
      usersEffects: [],
      groundEffects: [],
    });
    const grid = getBattleGrid(1, battle);

    // Place a friendly-safe fire trap on the caster's tile
    const trapAction = makeCombatAction({
      id: "fire-trap",
      target: "GROUND",
      method: "SINGLE",
      range: 1,
      effects: [
        DamageTag.parse({
          power: 40,
          rounds: 3,
          friendlyFire: "ENEMIES",
          calculation: "static",
        }),
      ],
    });
    expect(
      insertAction({
        battle,
        grid,
        action: trapAction,
        actorId: "hero",
        longitude: 3,
        latitude: 4,
      }),
    ).toBe(true);
    battle = applyEffects(battle, "hero", trapAction).newBattle;

    // Next round: swap the enemy onto the trapped tile
    battle.round = 2;
    const swapAction = makeCombatAction({
      id: "swap-jutsu",
      target: "OPPONENT",
      method: "SINGLE",
      range: 6,
      effects: [SwapTag.parse({})],
    });

    expect(
      insertAction({
        battle,
        grid,
        action: swapAction,
        actorId: "hero",
        longitude: 7,
        latitude: 4,
      }),
    ).toBe(true);
    battle = applyEffects(battle, "hero", swapAction).newBattle;

    expect(battle.usersState.find((u) => u.userId === "enemy")).toMatchObject({
      longitude: 3,
      latitude: 4,
    });
    expect(battle.usersState.find((u) => u.userId === "hero")).toMatchObject({
      longitude: 7,
      latitude: 4,
    });

    // On the next round, enemy standing on (3, 4) takes the ground fire damage
    battle.round = 3;
    battle = applyEffects(battle, "enemy").newBattle;
    expect(battle.usersState.find((u) => u.userId === "enemy")!.curHealth).toBeLessThan(
      5000,
    );
  });

  it("hides swap jutsu and swap items from availableUserActions while immobilized", () => {
    const swapJutsu = makeJutsu({
      id: "swap-j",
      name: "Swap Jutsu",
      target: "OTHER_USER",
      method: "SINGLE",
      range: 5,
      effects: [SwapTag.parse({})],
    });
    const swapItem = makeWeapon({
      id: "swap-i",
      name: "Swap Scroll",
      itemType: "CONSUMABLE",
      target: "OTHER_USER",
      method: "SINGLE",
      range: 5,
      effects: [SwapTag.parse({})],
    });
    const hero = fighter(
      "hero",
      { col: 2, row: 4 },
      {
        jutsus: [{ id: "uj-1", jutsuId: "swap-j", level: 1, equipped: true } as never],
        items: [
          {
            id: "ui-1",
            itemId: "swap-i",
            quantity: 1,
            equipped: "ITEM",
            level: 1,
          } as never,
        ],
      },
    );
    const root = makeEffect(
      "moveprevent",
      { power: 100, rounds: 2 },
      { targetId: "hero", createdRound: 1, isNew: false, castThisRound: false },
    );
    const battle = makeCompleteBattle({
      round: 2,
      usersState: [hero],
      usersEffects: [root],
      extraState: {
        jutsus: { "swap-j": swapJutsu },
        items: { "swap-i": swapItem },
      },
    });

    const immobilizedIds = availableUserActions(battle, "hero").map((a) => a.id);
    expect(immobilizedIds).not.toContain("swap-j");
    expect(immobilizedIds).not.toContain("swap-i");

    battle.usersEffects = [];
    const freeIds = availableUserActions(battle, "hero").map((a) => a.id);
    expect(freeIds).toContain("swap-j");
    expect(freeIds).toContain("swap-i");
  });

  it("keeps actor at starting tile during windup and swaps both fighters on impact in playback", () => {
    const hero = fighter("hero", { col: 1, row: 4 });
    const foe = fighter("foe", { col: 5, row: 4 });
    const previous = makeCompleteBattle({
      version: 1,
      usersState: [hero, foe],
      usersEffects: [],
      groundEffects: [],
    });
    const before = structuredClone(previous);
    const recorder = createCombatPlaybackRecorder(previous);

    previous.usersState[0]!.longitude = 5;
    previous.usersState[0]!.latitude = 4;
    previous.usersState[0]!.spriteAction = {
      id: "swap-cue",
      animation: "spellcast",
      longitude: 5,
      latitude: 4,
    };
    previous.usersState[1]!.longitude = 1;
    previous.usersState[1]!.latitude = 4;
    recorder.record(previous, 2, "hero");

    const next = {
      ...previous,
      version: 2,
      playback: recorder.steps,
    } as unknown as ReturnedBattle;
    const [frame] = buildPlaybackFrames(before as unknown as ReturnedBattle, next);

    expect(frame?.windup?.usersState.find((u) => u.userId === "hero")).toMatchObject({
      longitude: 1,
      latitude: 4,
    });
    expect(frame?.windup?.usersState.find((u) => u.userId === "foe")).toMatchObject({
      longitude: 5,
      latitude: 4,
    });
    expect(frame?.battle.usersState.find((u) => u.userId === "hero")).toMatchObject({
      longitude: 5,
      latitude: 4,
    });
    expect(frame?.battle.usersState.find((u) => u.userId === "foe")).toMatchObject({
      longitude: 1,
      latitude: 4,
    });
  });

  it("rejects swap on passive bloodlines, skills, and sage modes", () => {
    const swapEffect = SwapTag.parse({ power: 100 });
    expect(
      BloodlineValidator.safeParse({
        name: "Swap Bloodline",
        image: "/bl.png",
        description: "desc",
        rank: "A",
        regenIncrease: 0,
        villageId: null,
        effects: [swapEffect],
      }).success,
    ).toBe(false);
    expect(
      SkillTreeValidator.safeParse({
        name: "Swap Skill",
        image: "/sk.png",
        description: "desc",
        effects: [swapEffect],
        target: "SELF",
        tier: 1,
        requiredSkillIds: [],
        restrictedSkillIds: [],
        costSkillPoints: 1,
        hidden: false,
        skillType: "DEFAULT",
      }).success,
    ).toBe(false);
    expect(
      SageModeValidator.safeParse({
        name: "Swap Sage",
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
        effects: [swapEffect],
        afterEffects: [],
        level2Effects: [],
      }).success,
    ).toBe(false);
  });
});
