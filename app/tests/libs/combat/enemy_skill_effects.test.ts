import { describe, expect, it } from "bun:test";
import { insertAction } from "@/libs/combat/actions";
import { advanceEncounterWave } from "@/libs/combat/encounters";
import { applyEffects } from "@/libs/combat/process";
import { applyEnemySkillEffectsToTargets } from "@/libs/combat/skillEffects";
import { alignBattle } from "@/libs/combat/turn";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import {
  BarrierTag,
  CloneTag,
  DecreaseDamageGivenTag,
  DecreaseMaxPoolsTag,
  MoveTag,
  PoisonTag,
  SummonTag,
  VisualTag,
} from "@/validators/combat";
import {
  makeBasicAttack,
  makeBattleUser,
  makeCombatAction,
  makeCompleteBattle,
} from "../../setup/combat";
import { makeSummonTemplate } from "./helpers/summon";

const setup = () => {
  const stats = { curHealth: 1000, maxHealth: 1000, offence: 100, defence: 100 };
  const actor = makeBattleUser("actor", {
    ...stats,
    level: 80,
    direction: "left",
    longitude: 0,
    latitude: 0,
  });
  const enemy = makeBattleUser("enemy", {
    ...stats,
    direction: "right",
    longitude: 1,
    latitude: 0,
  });
  const ally = makeBattleUser("ally", {
    ...stats,
    level: 60,
    direction: "left",
    longitude: 0,
    latitude: 1,
  });
  const battle = makeCompleteBattle({
    width: 5,
    height: 5,
    createdAt: new Date("2020-01-01T00:00:00Z"),
    updatedAt: new Date("2020-01-01T00:00:00Z"),
    roundStartAt: new Date("2020-01-01T00:00:00Z"),
    usersState: [actor, enemy, ally],
  });
  battle.usersState[0]!.enemySkillIds = ["skill-a", "skill-b"];
  battle.extraState.enemySkills = {
    "skill-a": [PoisonTag.parse({ power: 20, powerPerLevel: 0, rounds: 3 })],
    "skill-b": [DecreaseDamageGivenTag.parse({ power: 10, powerPerLevel: 0 })],
  };
  const applyAtStart = () =>
    applyEnemySkillEffectsToTargets({
      creators: battle.usersState,
      targets: battle.usersState,
      enemySkills: battle.extraState.enemySkills,
      usersState: battle.usersState,
      usersEffects: battle.usersEffects,
      groundEffects: battle.groundEffects,
    });
  const action = makeBasicAttack({ range: 3 });
  const cast = (longitude = 1, latitude = 0) =>
    insertAction({
      battle,
      grid: getBattleGrid(20, battle as unknown as ReturnedBattle),
      action,
      actorId: "actor",
      longitude,
      latitude,
    });
  const procs = () => battle.usersEffects.filter((e) => e.fromType === "skill");
  return { actor, ally, battle, action, enemy, applyAtStart, cast, procs };
};

describe("enemy-targeted skill tree passives", () => {
  it("applies once passively at battle start without re-triggering on hits", () => {
    const { battle, applyAtStart, cast, procs } = setup();
    const templates = structuredClone(battle.extraState.enemySkills);

    applyAtStart();
    expect(procs()).toHaveLength(2);
    for (const effect of procs()) {
      expect(effect).toMatchObject({
        creatorId: "actor",
        targetId: "enemy",
        fromType: "skill",
        level: 80,
        isNew: false,
        castThisRound: false,
      });
    }
    expect(procs().map((e) => e.actionId)).toEqual(["skill-a", "skill-b"]);
    expect(battle.extraState.enemySkills).toEqual(templates);
    expect(procs()[0]!.id).not.toBe(procs()[1]!.id);

    // Attacking the enemy must not re-apply enemy skill effects.
    expect(cast()).toBe(true);
    expect(procs()).toHaveLength(2);
  });

  it("does not apply to allies or teammate summons", () => {
    const { battle, applyAtStart, procs } = setup();
    const enemy = battle.usersState.find((u) => u.userId === "enemy")!;
    enemy.direction = "left";
    enemy.isSummon = true;
    enemy.controllerId = "ally";

    applyAtStart();
    expect(procs()).toHaveLength(0);
  });

  it("skips enemy AIs flagged immune while applying to non-immune enemies", () => {
    const { battle, applyAtStart, procs } = setup();
    const immuneAi = makeBattleUser("immune-boss", {
      isAi: true,
      isSkillTreeImmune: true,
      direction: "right",
      longitude: 2,
      latitude: 0,
    });
    battle.usersState.push(immuneAi);

    applyAtStart();
    expect(procs().every((e) => e.targetId === "enemy")).toBe(true);
    expect(procs().some((e) => e.targetId === "immune-boss")).toBe(false);
  });

  it("deduplicates the same enemy skill per target in multi-combat across players", () => {
    const { ally, applyAtStart, procs } = setup();
    ally.level = 120;
    ally.enemySkillIds = ["skill-a"];

    applyAtStart();
    const skillA = procs().filter((e) => e.actionId === "skill-a");
    expect(skillA).toHaveLength(1);
    expect(skillA[0]).toMatchObject({
      creatorId: "ally",
      targetId: "enemy",
      level: 120,
    });
    const skillB = procs().filter((e) => e.actionId === "skill-b");
    expect(skillB).toHaveLength(1);
    expect(skillB[0]!.creatorId).toBe("actor");
  });

  it.each([
    SummonTag.parse({ aiId: "summoned-ai" }),
    CloneTag.parse({}),
    BarrierTag.parse({ staticAssetPath: "barrier" }),
    VisualTag.parse({}),
  ])(
    "routes enemy $type tags to battlefield ground effects while preserving user passives",
    (tag) => {
      const { battle, applyAtStart, procs } = setup();
      battle.extraState.enemySkills!["skill-a"] = [tag];

      applyAtStart();
      expect(battle.groundEffects).toMatchObject([
        {
          type: tag.type,
          creatorId: "actor",
          longitude: 1,
          latitude: 0,
          fromType: "skill",
          createdRound: 1,
          isNew: true,
        },
      ]);
      expect(procs().map((effect) => effect.type)).toEqual(["decreasedamagegiven"]);
      expect(battle.extraState.enemySkills!["skill-a"]).toEqual([tag]);
    },
  );

  it("ignores enemy movement passives without suppressing other sources", () => {
    const { battle, applyAtStart, procs } = setup();
    battle.extraState.enemySkills!["skill-a"] = [MoveTag.parse({})];

    applyAtStart();
    expect(battle.groundEffects).toEqual([]);
    expect(procs().map((effect) => effect.type)).toEqual(["decreasedamagegiven"]);
    expect(applyEffects(battle, "actor").newBattle.usersState[0]).toMatchObject({
      longitude: 0,
      latitude: 0,
    });
  });

  it("respects tag friendly-fire restrictions", () => {
    const { battle, applyAtStart, procs } = setup();
    battle.extraState.enemySkills!["skill-b"]![0]!.friendlyFire = "FRIENDLY";

    applyAtStart();
    expect(procs()).toHaveLength(1);
    expect(procs()[0]).toMatchObject({ targetId: "enemy", actionId: "skill-a" });
  });

  it.each(["clone", "summon"] as const)(
    "applies opposing passives once to a new %s and adjusts its pools",
    (type) => {
      const { actor, ally, enemy, battle, applyAtStart } = setup();
      actor.enemySkillIds = ["skill-a"];
      ally.enemySkillIds = ["skill-a"];
      ally.level = 120;
      enemy.enemySkillIds = ["skill-b"];
      battle.extraState.enemySkills!["skill-a"] = [
        DecreaseMaxPoolsTag.parse({ power: 10, calculation: "percentage" }),
      ];
      battle.usersState.push({
        ...makeSummonTemplate("summoned-ai", "Summon"),
        effects: [],
        enemySkillIds: ["skill-b"],
      });
      applyAtStart();
      const action = makeCombatAction({
        target: "EMPTY_GROUND",
        range: 3,
        effects: [
          type === "clone"
            ? CloneTag.parse({ power: 100 })
            : SummonTag.parse({ aiId: "summoned-ai", aiHp: 500, power: 100 }),
        ],
      });
      expect(
        insertAction({
          battle,
          grid: getBattleGrid(20, battle),
          action,
          actorId: enemy.userId,
          longitude: 2,
          latitude: 0,
        }),
      ).toBe(true);
      const { newBattle } = applyEffects(battle, enemy.userId, action);
      const spawned = newBattle.usersState.find(
        (user) => user.isSummon && !user.isSummonTemplate,
      )!;
      expect(spawned).toBeDefined();
      const passives = newBattle.usersEffects.filter(
        (effect) => effect.fromType === "skill",
      );
      expect(
        passives.filter((effect) => effect.targetId === spawned.userId),
      ).toMatchObject([{ actionId: "skill-a", creatorId: ally.userId, isNew: false }]);
      expect(spawned.curHealth).toBe(spawned.maxHealth * 0.9);
      expect(
        passives.filter((effect) => effect.targetId === actor.userId),
      ).toHaveLength(1);
      const next = applyEffects(newBattle, enemy.userId).newBattle;
      expect(
        next.usersEffects.filter((effect) => effect.fromType === "skill"),
      ).toHaveLength(passives.length);
      expect(
        next.usersState.find((user) => user.userId === spawned.userId)?.curHealth,
      ).toBe(spawned.curHealth);
    },
  );

  it("does not refresh expired enemy passives when their owner casts a clone", () => {
    const { battle, actor, enemy, applyAtStart } = setup();
    actor.enemySkillIds = ["skill-a"];
    battle.extraState.enemySkills!["skill-a"] = [
      PoisonTag.parse({ power: 20, powerPerLevel: 0, rounds: 1 }),
    ];
    applyAtStart();
    expect(battle.usersEffects).toMatchObject([
      { type: "poison", targetId: enemy.userId, rounds: 1 },
    ]);

    battle.round = 2;
    battle.usersState.forEach((user) => {
      user.round = 2;
      user.actionPoints = 0;
    });
    expect(alignBattle(battle, [], actor.userId).progressRound).toBe(true);
    expect(battle.round).toBe(3);
    expect(battle.usersEffects[0]!.rounds).toBe(0);
    const expiredBattle = applyEffects(battle, actor.userId).newBattle;
    expect(expiredBattle.usersEffects).toHaveLength(0);
    const health = expiredBattle.usersState.find(
      (user) => user.userId === enemy.userId,
    )!.curHealth;

    const action = makeCombatAction({
      target: "EMPTY_GROUND",
      range: 3,
      effects: [CloneTag.parse({ power: 100 })],
    });
    expect(
      insertAction({
        battle: expiredBattle,
        grid: getBattleGrid(20, expiredBattle),
        action,
        actorId: actor.userId,
        longitude: 2,
        latitude: 0,
      }),
    ).toBe(true);
    const { newBattle } = applyEffects(expiredBattle, actor.userId, action);
    expect(newBattle.usersState.some((user) => user.isSummon)).toBe(true);
    expect(
      newBattle.usersEffects.filter((effect) => effect.fromType === "skill"),
    ).toHaveLength(0);
    expect(
      newBattle.usersState.find((user) => user.userId === enemy.userId)!.curHealth,
    ).toBe(health);
  });

  it("applies enemy skills once to non-immune arriving wave enemies and skips immune boss forms", () => {
    const { battle, ally, enemy } = setup();
    ally.enemySkillIds = ["skill-a"];
    enemy.curHealth = 0;

    const waveVulnerable = makeBattleUser("wave-add", {
      isAi: true,
      isSkillTreeImmune: false,
      direction: "right",
      enemySkillIds: ["wave-debuff"],
    });
    const waveImmuneBoss = makeBattleUser("wave-boss", {
      isAi: true,
      isSkillTreeImmune: true,
      direction: "right",
      level: 150,
      enemySkillIds: ["wave-debuff"],
    });
    battle.extraState.enemySkills!["wave-debuff"] = [
      DecreaseMaxPoolsTag.parse({
        power: 15,
        powerPerLevel: 0,
        calculation: "percentage",
      }),
    ];
    battle.extraState.encounter = {
      wave: 1,
      waveStartedRound: 0,
      pendingWaves: [
        {
          users: [waveVulnerable, waveImmuneBoss],
          effects: [],
          delayRounds: 0,
        },
      ],
    };

    expect(advanceEncounterWave(battle)).toBe(true);
    const waveEffects = battle.usersEffects.filter((e) => e.fromType === "skill");
    expect(waveEffects.filter((e) => e.targetId === "wave-boss")).toHaveLength(0);
    expect(waveEffects.filter((e) => e.targetId === "wave-add")).toHaveLength(2);
    expect(
      waveEffects.filter((e) => e.targetId === "wave-add" && e.actionId === "skill-a"),
    ).toHaveLength(1);

    // Arriving wave enemies also apply their enemy skills to opposing players, deduplicated per player.
    const actorWaveDebuffs = waveEffects.filter(
      (e) => e.targetId === "actor" && e.actionId === "wave-debuff",
    );
    expect(actorWaveDebuffs).toHaveLength(1);
    expect(actorWaveDebuffs[0]).toMatchObject({
      creatorId: "wave-boss",
      level: 150,
    });
    const allyWaveDebuffs = waveEffects.filter(
      (e) => e.targetId === "ally" && e.actionId === "wave-debuff",
    );
    expect(allyWaveDebuffs).toHaveLength(1);
    expect(allyWaveDebuffs[0]!.creatorId).toBe("wave-boss");
    expect(battle.usersState.find((user) => user.userId === "actor")?.curHealth).toBe(
      850,
    );
    expect(battle.usersState.find((user) => user.userId === "ally")?.curHealth).toBe(
      850,
    );
  });

  it("accepts battle snapshots without preloaded enemy skills", () => {
    const { battle, applyAtStart, cast, procs } = setup();
    delete battle.extraState.enemySkills;
    delete battle.usersState[0]!.enemySkillIds;

    applyAtStart();
    expect(cast()).toBe(true);
    expect(procs()).toHaveLength(0);
  });
});
