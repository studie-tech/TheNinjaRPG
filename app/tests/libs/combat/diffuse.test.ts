import { describe, expect, it } from "bun:test";
import { DIFFUSE_MAX_PERCENTAGE } from "@/drizzle/constants";
import { consolidatePreBattleDamageModifiers } from "@/libs/combat/damagePipeline";
import { applyEffects } from "@/libs/combat/process";
import { cleanse, clear, copy, mirror } from "@/libs/combat/tags";
import { alignBattle } from "@/libs/combat/turn";
import type { BattleUserState, CompleteBattle, UserEffect } from "@/libs/combat/types";
import { DiffuseTag, getTagSchema, tagTypes } from "@/validators/combat";
import {
  makeBattleUser,
  makeCombatAction,
  makeDamageEffect,
  makeEffect,
} from "../../setup/combat";

const ROUND = 3;
const runtime = (targetId = "defender") => ({
  creatorId: targetId,
  targetId,
  targetType: "user" as const,
  createdRound: 1,
  isNew: false,
  castThisRound: false,
  level: 0,
});
const diffuse = (fields = {}) =>
  makeEffect(
    "diffuse",
    { power: 50, ...fields },
    {
      ...runtime(),
      createdRound: ROUND,
      isNew: true,
      castThisRound: true,
    },
  );
const attack = (fields = {}) =>
  makeDamageEffect({
    ...runtime(),
    creatorId: "attacker",
    id: "hit",
    power: 100,
    calculation: "static",
    powerPerLevel: 0,
    rounds: 0,
    createdRound: ROUND,
    isNew: true,
    castThisRound: true,
    ...fields,
  });
const battle = (effects: UserEffect[], hp = 1000): CompleteBattle =>
  ({
    battleType: "COMBAT",
    round: ROUND,
    groundEffects: [],
    extraState: {},
    usersEffects: effects,
    usersState: [
      makeBattleUser("attacker", {
        direction: "left",
        curHealth: 1000,
        maxHealth: 1000,
      }),
      makeBattleUser("defender", {
        direction: "right",
        curHealth: hp,
        maxHealth: 1000,
      }),
    ],
  }) as unknown as CompleteBattle;
const defender = (b: CompleteBattle) =>
  b.usersState.find((u) => u.userId === "defender")!;
const debt = (user: BattleUserState) =>
  user.diffuseDamage?.reduce((sum, d) => sum + d.remainingDamage, 0) ?? 0;
const run = (effects: UserEffect[], hp = 1000, actorId = "attacker") =>
  applyEffects(battle(effects, hp), actorId);

it("logs one repayment total while preserving each debt's damage credit", () => {
  const state = battle([]);
  const target = defender(state);
  target.diffuseDamage = ["attacker", "other-attacker"].map((attackerId) => ({
    attackerId,
    sourceUserId: attackerId,
    remainingDamage: 100,
    remainingTurns: 2,
    lastAppliedRound: ROUND - 1,
    creditDamage: true,
  }));
  state.usersState.push(makeBattleUser("other-attacker", { direction: "left" }));
  const { newBattle, actionEffects } = applyEffects(state, "defender");
  const lines = actionEffects.filter(
    (effect) => effect.txt.includes("takes") && effect.txt.includes("diffuse damage"),
  );
  expect(lines).toEqual([
    {
      txt: "defender takes 100.00 diffuse damage",
      color: "red",
      types: ["diffuse"],
      hp: { userId: "defender", amount: -100 },
    },
  ]);
  expect(defender(newBattle).curHealth).toBe(900);
  expect(
    newBattle.usersState.find((user) => user.userId === "attacker")!.damageDealt,
  ).toBe(50);
  expect(
    newBattle.usersState.find((user) => user.userId === "other-attacker")!.damageDealt,
  ).toBe(50);
  expect(
    defender(newBattle).diffuseDamage?.map((debt) => debt.remainingDamage),
  ).toEqual([50, 50]);
});

describe("Diffuse content contract", () => {
  it("is discoverable in the shared tag registry", () => {
    expect(tagTypes).toContain("diffuse");
    expect(getTagSchema("diffuse").parse({}).type).toBe("diffuse");
  });
  it.each([
    { power: 0 },
    { power: 100 },
    { power: -1 },
    { calculation: "static" },
    { delayRounds: 0 },
    { delayRounds: 1.5 },
  ])("rejects invalid settings %j", (fields) => {
    expect(DiffuseTag.safeParse(fields).success).toBe(false);
  });
});

describe("Diffuse damage resolution", () => {
  it("splits static damage on the same turn it is cast", () => {
    const { newBattle, actionEffects } = run([attack(), diffuse()]);
    expect(defender(newBattle).curHealth).toBeCloseTo(960);
    expect(debt(defender(newBattle))).toBeCloseTo(40);
    expect(actionEffects.some((e) => e.txt.includes("diffuses 40.00"))).toBe(true);
  });
  it.each([80, 79])("does not defer a lethal hit at %i HP", (hp) => {
    const { newBattle } = run([attack(), diffuse()], hp);
    expect(defender(newBattle).curHealth).toBe(0);
    expect(debt(defender(newBattle))).toBe(0);
  });
  it("logs why an active Diffuse does not defer a hit", () => {
    const { actionEffects } = run([attack(), diffuse()], 80);
    const lethal = actionEffects.filter((e) => e.txt.includes("can't defer this hit"));
    expect(lethal).toEqual([
      {
        txt: "defender's diffuse can't defer this hit (lethal after damage reduction, before shields)",
        color: "blue",
        types: ["diffuse"],
      },
    ]);
    expect(actionEffects.some((e) => e.txt.includes("diffuses"))).toBe(false);
  });
  it("logs nothing about Diffuse for a lethal hit without an active Diffuse", () => {
    const expired = diffuse();
    expired.rounds = 0;
    const { actionEffects } = run([attack(), expired], 80);
    expect(actionEffects.some((e) => e.txt.includes("diffuse"))).toBe(false);
  });
  it("allows a hit strictly below current HP", () => {
    const { newBattle, actionEffects } = run([attack(), diffuse()], 81);
    expect(actionEffects.some((e) => e.txt.includes("can't defer this hit"))).toBe(
      false,
    );
    expect(defender(newBattle).curHealth).toBeCloseTo(41);
    expect(debt(defender(newBattle))).toBeCloseTo(40);
  });
  it("checks all packets of a hit together before allowing deferral", () => {
    const { newBattle } = run([attack(), attack({ id: "second-hit" }), diffuse()], 150);
    expect(debt(defender(newBattle))).toBe(0);
    expect(defender(newBattle).curHealth).toBe(0);
  });
  it("checks lethality after damage reduction and before shields", () => {
    const shield = makeEffect("shield", { power: 100, health: 100 }, runtime());
    const dr = makeEffect(
      "decreasedamagetaken",
      { power: 50, calculation: "percentage", rounds: 3 },
      runtime(),
    );
    const { newBattle, actionEffects } = run([attack(), diffuse(), dr, shield], 80);
    expect(debt(defender(newBattle))).toBeCloseTo(20);
    expect(defender(newBattle).curHealth).toBe(80);
    expect(actionEffects.some((e) => e.txt.includes("can't defer this hit"))).toBe(
      false,
    );
  });
  it.each([39, 40, 41, 79])(
    "checks the post-reduction lethal boundary at %i HP",
    (hp) => {
      const dr = makeEffect(
        "decreasedamagetaken",
        { power: 50, calculation: "percentage", rounds: 3 },
        runtime(),
      );
      const result = run([attack(), diffuse(), dr], hp);
      expect(debt(defender(result.newBattle))).toBe(hp > 40 ? 20 : 0);
      expect(defender(result.newBattle).curHealth).toBe(hp > 40 ? hp - 20 : 0);
      expect(result.actionEffects.some((e) => e.txt.includes("can't defer"))).toBe(
        hp <= 40,
      );
    },
  );
  it("does not use a shield to make a post-reduction lethal hit eligible", () => {
    const dr = makeEffect(
      "decreasedamagetaken",
      { power: 50, calculation: "percentage", rounds: 3 },
      runtime(),
    );
    const shield = makeEffect("shield", { power: 100, health: 100 }, runtime());
    const result = run([attack(), diffuse(), dr, shield], 40);
    expect(debt(defender(result.newBattle))).toBe(0);
    expect(defender(result.newBattle).curHealth).toBe(40);
    expect(result.actionEffects.some((e) => e.txt.includes("can't defer"))).toBe(true);
  });
  it("defers already reduced damage, then consumes shields", () => {
    const dr = makeEffect(
      "decreasedamagetaken",
      {
        power: 20,
        calculation: "static",
        rounds: 3,
      },
      runtime(),
    );
    const shield = makeEffect("shield", { power: 10, health: 10 }, runtime());
    const { newBattle } = run([attack(), diffuse(), dr, shield]);
    expect(debt(defender(newBattle))).toBeCloseTo(30);
    expect(defender(newBattle).curHealth).toBeCloseTo(980);
  });
  it.each(["percentage", "static"] as const)(
    "preserves total damage under persistent %s DR, including residual hits",
    (calculation) => {
      for (const isResidual of [false, true]) {
        const hit = () =>
          attack(isResidual ? { isNew: false, createdRound: 1, rounds: 3 } : {});
        const reduction = () =>
          makeEffect(
            "decreasedamagetaken",
            { power: 50, calculation, rounds: 10 },
            runtime(),
          );
        const actorId = isResidual ? "defender" : "attacker";
        const baseline = run([hit(), reduction()], 1000, actorId).newBattle;
        let current = run(
          [hit(), reduction(), diffuse({ power: 25, delayRounds: 2 })],
          1000,
          actorId,
        ).newBattle;
        const totalDamage = 1000 - defender(baseline).curHealth;
        expect(debt(defender(current))).toBeCloseTo(totalDamage * 0.25);
        expect(defender(current).curHealth).toBeCloseTo(1000 - totalDamage * 0.75);
        current.usersEffects = current.usersEffects.filter(
          (effect) => effect.type === "decreasedamagetaken",
        );
        for (let tick = 0; tick < 2; tick += 1) {
          current.round += 1;
          current = applyEffects(current, "defender").newBattle;
        }
        expect(defender(current).curHealth).toBeCloseTo(defender(baseline).curHealth);
      }
    },
  );
  it.each(["wound", "drain", "afterburn", "poison"] as const)(
    "keeps %s damage unchanged by DR on a one-percent Diffuse remainder",
    (type) => {
      const secondary = () => {
        const effect = makeEffect(
          type,
          {
            power: 100,
            rounds: 3,
            calculation:
              type === "wound" || type === "poison" ? "percentage" : "static",
          },
          {
            ...runtime(),
            creatorId: "attacker",
          },
        );

        if (effect.type === "drain") effect.poolsAffected = ["Health"];
        if (effect.type === "wound") effect.timeTracker = { originalDamage: 100 };
        return effect;
      };
      const dr = () =>
        makeEffect(
          "decreasedamagetaken",
          { power: 50, calculation: "percentage", rounds: 3 },
          runtime(),
        );
      const effects = () => [
        ...(type === "afterburn" ? [attack()] : []),
        secondary(),
        dr(),
      ];
      const action = makeCombatAction({ chakraCost: 100, staminaCost: 100 });
      const actorId = "defender";
      const baseline = applyEffects(battle(effects()), actorId, action).newBattle;
      const current = applyEffects(
        battle([...effects(), diffuse({ power: 1 })]),
        actorId,
        action,
      ).newBattle;
      const totalDamage = 1000 - defender(baseline).curHealth;
      expect(totalDamage).toBeGreaterThan(0);
      expect(defender(current).curHealth).toBeCloseTo(1000 - totalDamage * 0.99);
      expect(debt(defender(current))).toBeCloseTo(totalDamage * 0.01);
    },
  );
  it("calculates absorb from the immediate portion", () => {
    const absorb = makeEffect(
      "absorb",
      {
        power: 80,
        calculation: "percentage",
        rounds: 3,
      },
      runtime(),
    );
    const { newBattle } = run([attack(), diffuse(), absorb]);
    expect(debt(defender(newBattle))).toBeCloseTo(40);
    // 40 immediate damage, then the existing 60% absorb cap returns 24 HP.
    expect(defender(newBattle).curHealth).toBeCloseTo(984);
  });
  it("diffuses residual damage", () => {
    const { newBattle } = run(
      [attack({ isNew: false, createdRound: 1, rounds: 3 }), diffuse()],
      1000,
      "defender",
    );
    expect(defender(newBattle).curHealth).toBeCloseTo(960);
    expect(debt(defender(newBattle))).toBeCloseTo(40);
  });
  it("includes afterburn in the hit and lets a shield absorb its immediate portion", () => {
    const afterburn = makeEffect(
      "afterburn",
      {
        power: 30,
        calculation: "percentage",
        rounds: 3,
      },
      runtime(),
    );
    const shield = makeEffect("shield", { power: 100, health: 100 }, runtime());
    const { newBattle } = run([attack(), afterburn, diffuse(), shield]);
    expect(debt(defender(newBattle))).toBeCloseTo(52);
    expect(defender(newBattle).curHealth).toBe(1000);
    expect(newBattle.usersEffects.find((e) => e.type === "shield")?.power).toBeCloseTo(
      48,
    );
  });
  it("counts afterburn when checking whether a hit is lethal", () => {
    const afterburn = makeEffect(
      "afterburn",
      {
        power: 30,
        calculation: "percentage",
        rounds: 3,
      },
      runtime(),
    );
    expect(debt(defender(run([attack(), afterburn, diffuse()], 100).newBattle))).toBe(
      0,
    );
  });
  it("defers direct damage, afterburn and wound together while active", () => {
    const activeDiffuse = diffuse();
    activeDiffuse.isNew = false;
    activeDiffuse.castThisRound = false;
    activeDiffuse.createdRound = 1;
    const afterburn = makeEffect(
      "afterburn",
      { power: 30, calculation: "percentage", rounds: 3 },
      runtime(),
    );
    const wound = makeEffect(
      "wound",
      { power: 20, rounds: 3, timeTracker: { originalDamage: 100 } },
      { ...runtime(), creatorId: "attacker" },
    );
    const result = run(
      [attack(), activeDiffuse, afterburn, wound],
      200,
      "defender",
    ).newBattle;
    expect(debt(defender(result))).toBeCloseTo(62);
    expect(defender(result).curHealth).toBeCloseTo(138);
  });
  it("keeps Diffuse active for later attacks after deferring a wound", () => {
    const wound = makeEffect(
      "wound",
      { power: 20, rounds: 3, timeTracker: { originalDamage: 100 } },
      { ...runtime(), creatorId: "attacker" },
    );
    const afterburn = makeEffect(
      "afterburn",
      { power: 30, calculation: "percentage", rounds: 3 },
      runtime(),
    );
    const first = run([diffuse(), wound, afterburn], 1000, "defender").newBattle;
    expect(debt(defender(first))).toBeCloseTo(10);
    first.usersEffects.push(attack());
    const second = applyEffects(first, "attacker").newBattle;
    expect(debt(defender(second))).toBeCloseTo(62);
    expect(defender(second).curHealth).toBeCloseTo(938);
  });
  it("preserves wound damage reduction bypass when diffusing", () => {
    const wound = makeEffect(
      "wound",
      {
        power: 20,
        rounds: 3,
        timeTracker: { originalDamage: 100 },
      },
      { ...runtime(), creatorId: "attacker" },
    );
    const dr = makeEffect(
      "decreasedamagetaken",
      {
        power: 50,
        rounds: 3,
        calculation: "percentage",
      },
      runtime(),
    );
    const { newBattle } = run([wound, diffuse(), dr], 1000, "defender");
    expect(debt(defender(newBattle))).toBeCloseTo(10);
    expect(defender(newBattle).curHealth).toBeCloseTo(990);
  });
  it("diffuses HP drain but does not defer chakra or stamina drain", () => {
    const drain = makeEffect(
      "drain",
      {
        power: 100,
        calculation: "static",
        rounds: 3,
        poolsAffected: ["Health", "Chakra", "Stamina"],
      },
      { ...runtime(), creatorId: "attacker" },
    );
    const { newBattle } = run([drain, diffuse()], 1000, "defender");
    expect(debt(defender(newBattle))).toBeCloseTo(50);
    expect(defender(newBattle).curHealth).toBeCloseTo(950);
    expect(defender(newBattle).curChakra).toBe(4900);
    expect(defender(newBattle).curStamina).toBe(4900);
  });
  it("does not stack into full deferral, including level scaling", () => {
    const first = diffuse({ power: 90, powerPerLevel: 1 });
    first.level = 100;
    const second = diffuse({ power: 80 });
    second.id = "diffuse-2";
    const { newBattle } = run([attack(), first, second]);
    expect(debt(defender(newBattle))).toBeCloseTo((80 * DIFFUSE_MAX_PERCENTAGE) / 100);
    expect(defender(newBattle).curHealth).toBeLessThan(1000);
  });
  it("preserves immediate afterburn across multiple damage packets", () => {
    const afterburn = makeEffect(
      "afterburn",
      {
        power: 30,
        calculation: "percentage",
        rounds: 3,
      },
      runtime(),
    );
    const { newBattle } = run([
      attack(),
      attack({ id: "second-hit" }),
      afterburn,
      diffuse(),
    ]);
    expect(debt(defender(newBattle))).toBeCloseTo(104);
    expect(defender(newBattle).curHealth).toBeCloseTo(896);
  });
  it("diffuses static damage increases with the hit", () => {
    const boost = makeEffect(
      "increasedamagegiven",
      {
        power: 20,
        calculation: "static",
        rounds: 3,
      },
      runtime("attacker"),
    );
    const { newBattle } = run([attack(), diffuse(), boost]);
    expect(debt(defender(newBattle))).toBeCloseTo(50);
    expect(defender(newBattle).curHealth).toBeCloseTo(950);
  });
  it("diffuses formula damage", () => {
    const damage = () => attack({ calculation: "formula", power: 1 });
    const baseline = run([damage()]).newBattle;
    const { newBattle } = run([damage(), diffuse()]);
    const incoming = 1000 - defender(baseline).curHealth;
    expect(incoming).toBeGreaterThan(0);
    expect(debt(defender(newBattle))).toBeCloseTo(incoming / 2);
    expect(defender(newBattle).curHealth).toBeCloseTo(1000 - incoming / 2);
  });
  it("diffuses poison caused by spending chakra and stamina", () => {
    const poison = makeEffect(
      "poison",
      { power: 50, rounds: 3 },
      {
        ...runtime(),
        creatorId: "attacker",
      },
    );
    const { newBattle } = applyEffects(
      battle([poison, diffuse()]),
      "defender",
      makeCombatAction({ chakraCost: 100, staminaCost: 100 }),
    );
    expect(debt(defender(newBattle))).toBeCloseTo(50);
    expect(defender(newBattle).curHealth).toBeCloseTo(950);
  });
  it.each(["reflect", "recoil"] as const)(
    "diffuses %s on the actual recipient",
    (type) => {
      const returned = makeEffect(
        type,
        {
          power: 50,
          calculation: "percentage",
          rounds: 3,
        },
        runtime(type === "reflect" ? "defender" : "attacker"),
      );
      const d = diffuse();
      d.creatorId = "attacker";
      d.targetId = "attacker";
      const { newBattle } = run([attack(), d, returned]);
      const attacker = newBattle.usersState.find((u) => u.userId === "attacker")!;
      expect(debt(attacker)).toBeCloseTo(20);
      expect(attacker.curHealth).toBeCloseTo(980);
      expect(debt(defender(newBattle))).toBe(0);
    },
  );
  it.each([25, 50, 100])(
    "preserves Reflect power %i and its cap when either or both combatants diffuse",
    (power) => {
      for (const targetIds of [
        [],
        ["defender"],
        ["attacker"],
        ["attacker", "defender"],
      ]) {
        for (const hitCount of [1, 2]) {
          const effects = [
            ...Array.from({ length: hitCount }, (_, i) => attack({ id: `hit-${i}` })),
            makeEffect(
              "reflect",
              { power, calculation: "percentage", rounds: 3 },
              runtime(),
            ),
            ...targetIds.map((targetId) => ({
              ...diffuse({ delayRounds: 1 }),
              ...runtime(targetId),
              id: `diffuse-${targetId}`,
            })),
          ];
          let current = run(effects).newBattle;
          const attacker = current.usersState.find((u) => u.userId === "attacker")!;
          const reflected = 80 * hitCount * Math.min(power / 100, 0.6);
          const deferred = targetIds.includes("attacker") ? reflected / 2 : 0;
          expect(1000 - attacker.curHealth).toBeCloseTo(reflected - deferred);
          expect(debt(attacker)).toBeCloseTo(deferred);
          current.usersEffects = [];
          current.round += 1;
          current = applyEffects(current, "attacker").newBattle;
          current = applyEffects(current, "defender").newBattle;
          expect(
            1000 - current.usersState.find((u) => u.userId === "attacker")!.curHealth,
          ).toBeCloseTo(reflected);
          expect(debt(current.usersState.find((u) => u.userId === "attacker")!)).toBe(
            0,
          );
          expect(defender(current).curHealth).toBeCloseTo(1000 - 80 * hitCount);
        }
      }
    },
  );
  it("caps returned damage before both Diffuse splits and applies recipient defenses once", () => {
    const effects = [
      attack(),
      diffuse({ delayRounds: 1 }),
      {
        ...diffuse({ delayRounds: 1 }),
        ...runtime("attacker"),
        id: "diffuse-attacker",
      },
      makeEffect(
        "reflect",
        { power: 100, calculation: "percentage", rounds: 3 },
        runtime(),
      ),
      makeEffect(
        "decreasedamagetaken",
        { power: 50, calculation: "percentage", rounds: 3 },
        runtime(),
      ),
      ...["attacker", "defender"].flatMap((targetId) => [
        makeEffect(
          "shield",
          { power: 5, health: 5 },
          { ...runtime(targetId), id: `shield-${targetId}` },
        ),
        makeEffect(
          "absorb",
          { power: 50, calculation: "percentage", rounds: 3 },
          { ...runtime(targetId), id: `absorb-${targetId}` },
        ),
      ]),
    ];
    let current = run(effects).newBattle;
    const attacker = current.usersState.find((u) => u.userId === "attacker")!;
    // DR leaves a 40 HP source hit; Reflect caps at 24, with 12 deferred and 12 immediate.
    expect(attacker.curHealth).toBeCloseTo(999);
    expect(debt(attacker)).toBeCloseTo(12);
    expect(defender(current).curHealth).toBeCloseTo(995);
    expect(debt(defender(current))).toBeCloseTo(20);
    expect(defender(current).damageDealt).toBe(0);
    current.usersEffects = [];
    current.round += 1;
    current = applyEffects(current, "attacker").newBattle;
    current = applyEffects(current, "defender").newBattle;
    expect(
      current.usersState.find((u) => u.userId === "attacker")!.curHealth,
    ).toBeCloseTo(987);
    expect(defender(current).curHealth).toBeCloseTo(975);
    expect(defender(current).damageDealt).toBe(0);
  });
  it("keeps Reflect's source cap while leech uses the immediate hit before shields", () => {
    const initial = battle([
      attack(),
      diffuse(),
      makeEffect(
        "reflect",
        { power: 100, calculation: "percentage", rounds: 3 },
        runtime(),
      ),
      makeEffect(
        "lifesteal",
        { power: 100, calculation: "percentage", rounds: 3 },
        runtime("attacker"),
      ),
      makeEffect(
        "vamp",
        { power: 100, calculation: "percentage" },
        {
          ...runtime("attacker"),
          isNew: true,
          castThisRound: true,
          createdRound: ROUND,
        },
      ),
      makeEffect("shield", { power: 40, health: 40 }, runtime()),
    ]);
    initial.usersState.find((u) => u.userId === "attacker")!.curHealth = 500;
    const { newBattle } = applyEffects(initial, "attacker");
    // The shield stops the 40 HP remainder; leech heals 24 HP, and Reflect returns 48 HP.
    expect(
      newBattle.usersState.find((u) => u.userId === "attacker")!.curHealth,
    ).toBeCloseTo(476);
    expect(defender(newBattle).curHealth).toBe(1000);
    expect(debt(defender(newBattle))).toBeCloseTo(40);
  });
  it("does not defer hits once Diffuse expires", () => {
    const d = diffuse();
    d.rounds = 0;
    const { newBattle } = run([attack(), d]);
    expect(debt(defender(newBattle))).toBe(0);
    expect(defender(newBattle).curHealth).toBeCloseTo(920);
  });
  it("allows a shield to absorb the immediate wound remainder", () => {
    const wound = makeEffect(
      "wound",
      {
        power: 20,
        rounds: 3,
        timeTracker: { originalDamage: 100 },
      },
      { ...runtime(), creatorId: "attacker" },
    );
    const shield = makeEffect("shield", { power: 100, health: 100 }, runtime());
    const { newBattle } = run([wound, diffuse(), shield], 1000, "defender");
    expect(debt(defender(newBattle))).toBeCloseTo(10);
    expect(defender(newBattle).curHealth).toBe(1000);
    expect(newBattle.usersEffects.find((e) => e.type === "shield")?.power).toBeCloseTo(
      90,
    );
  });
  // The ordinary hit deals 80 after mitigation, and Pierce deals 100 immediately.
  it.each([180, 181])("counts Pierce toward mixed-hit lethality at %i HP", (hp) => {
    const pierce = makeEffect(
      "pierce",
      { power: 100, rounds: 0, calculation: "static" },
      {
        ...runtime(),
        id: "pierce",
        creatorId: "attacker",
        createdRound: ROUND,
        isNew: true,
      },
    );
    const target = defender(run([attack(), pierce, diffuse()], hp).newBattle);
    expect(debt(target)).toBe(hp === 180 ? 0 : 40);
    expect(target.curHealth).toBe(hp === 180 ? 0 : 41);
  });

  it.each(["instant", "residual"] as const)(
    "defers Wound alongside %s Pierce unless the combined damage is lethal",
    (timing) => {
      for (const hp of [1000, 200]) {
        const source = { ...runtime(), creatorId: "attacker" };
        const pierce = makeEffect(
          "pierce",
          { power: 100, rounds: timing === "instant" ? 0 : 3, calculation: "static" },
          timing === "instant"
            ? { ...source, createdRound: ROUND, isNew: true }
            : source,
        );
        const wound = makeEffect(
          "wound",
          { power: 100, rounds: 3, timeTracker: { originalDamage: 100 } },
          source,
        );
        const shield = makeEffect("shield", { power: 200, health: 200 }, runtime());
        const { newBattle, actionEffects } = run(
          [pierce, wound, diffuse(), shield],
          hp,
          "defender",
        );
        expect(defender(newBattle).curHealth).toBe(hp === 200 ? 0 : 850);
        expect(debt(defender(newBattle))).toBe(hp === 200 ? 0 : 50);
        expect(actionEffects.some((e) => e.txt.includes("pierced and destroyed"))).toBe(
          true,
        );
      }
    },
  );
  it("lets Pierce bypass Diffuse and damage reduction and destroy a larger shield", () => {
    const pierce = makeEffect(
      "pierce",
      {
        power: 100,
        rounds: 0,
        calculation: "static",
      },
      { ...runtime(), creatorId: "attacker", createdRound: ROUND, isNew: true },
    );
    const dr = makeEffect(
      "decreasedamagetaken",
      {
        power: 50,
        rounds: 3,
        calculation: "percentage",
      },
      runtime(),
    );
    const shield = makeEffect("shield", { power: 200, health: 200 }, runtime());
    const { newBattle } = run([pierce, diffuse(), dr, shield]);
    expect(debt(defender(newBattle))).toBe(0);
    expect(defender(newBattle).curHealth).toBeCloseTo(900);
    expect(newBattle.usersEffects.some((e) => e.type === "shield" && e.power > 0)).toBe(
      false,
    );
  });
  it.each(["reflect", "recoil"] as const)(
    "uses the %s recipient's absorb and shield",
    (type) => {
      const returned = makeEffect(
        type,
        {
          power: 50,
          calculation: "percentage",
          rounds: 3,
        },
        runtime(type === "reflect" ? "defender" : "attacker"),
      );
      const d = diffuse();
      d.creatorId = "attacker";
      d.targetId = "attacker";
      const absorb = makeEffect(
        "absorb",
        {
          power: 50,
          calculation: "percentage",
          rounds: 3,
        },
        runtime("attacker"),
      );
      const shield = makeEffect("shield", { power: 5, health: 5 }, runtime("attacker"));
      const { newBattle } = run([attack(), d, returned, absorb, shield]);
      const attacker = newBattle.usersState.find((u) => u.userId === "attacker")!;
      expect(debt(attacker)).toBeCloseTo(20);
      expect(attacker.curHealth).toBeCloseTo(995);
      expect(defender(newBattle).damageDealt ?? 0).toBe(0);
    },
  );
});

describe("Diffuse repayment and restrictions", () => {
  it("preserves summon damage attribution after the summon disappears", () => {
    const initial = battle([
      attack({ creatorId: "summon" }),
      diffuse({ delayRounds: 1 }),
    ]);
    initial.usersState.push(
      makeBattleUser("summon", {
        isSummon: true,
        controllerId: "attacker",
        direction: "left",
      }),
    );
    const hit = applyEffects(initial, "summon").newBattle;
    hit.usersState = hit.usersState.filter((u) => u.userId !== "summon");
    hit.usersEffects = [];
    hit.round += 1;
    const paid = applyEffects(hit, "defender").newBattle;
    expect(
      paid.usersState.find((u) => u.userId === "attacker")?.damageDealt,
    ).toBeCloseTo(80);
    expect(defender(paid).curHealth).toBeCloseTo(920);
  });
  it("repays exactly once per target round after serialization and tag expiry", () => {
    let current = run([attack(), diffuse()]).newBattle;
    current = JSON.parse(JSON.stringify(current)) as CompleteBattle;
    current.usersEffects = [];
    current.round += 1;
    const untouched = applyEffects(current, "attacker").newBattle;
    expect(debt(defender(untouched))).toBeCloseTo(40);
    for (let tick = 0; tick < 3; tick += 1) {
      current = applyEffects(current, "defender").newBattle;
      const repeated = applyEffects(current, "defender").newBattle;
      expect(defender(repeated).curHealth).toBe(defender(current).curHealth);
      current.round += 1;
    }
    expect(debt(defender(current))).toBe(0);
    expect(defender(current).curHealth).toBeCloseTo(920);
    expect(
      current.usersState.find((u) => u.userId === "attacker")?.damageDealt,
    ).toBeCloseTo(80);
  });
  it("does not mitigate, re-diffuse, or forgive a lethal repayment", () => {
    const current = run([attack(), diffuse({ delayRounds: 1 })]).newBattle;
    current.round += 1;
    defender(current).curHealth = 20;
    current.usersEffects = [
      diffuse(),
      makeEffect("shield", { power: 100, health: 100 }, runtime()),
    ];
    const result = applyEffects(current, "defender").newBattle;
    expect(defender(result).curHealth).toBe(0);
    expect(debt(defender(result))).toBe(0);
  });
  it.each([
    ["percentage", 50, 20],
    ["static", 10, 35],
  ] as const)(
    "reduces the repayment when %s DR becomes active",
    (calculation, power, damage) => {
      const current = run([attack(), diffuse({ delayRounds: 1 })]).newBattle;
      current.round += 1;
      current.usersEffects = [
        makeEffect("decreasedamagetaken", { power, calculation, rounds: 3 }, runtime()),
      ];
      const result = applyEffects(current, "defender").newBattle;
      expect(defender(result).curHealth).toBeCloseTo(960 - damage);
      expect(debt(defender(result))).toBe(0);
    },
  );
  it.each(["percentage", "static"] as const)(
    "prorates new %s DR over multiple ticks",
    (calculation) => {
      let current = run([attack(), diffuse({ delayRounds: 2 })]).newBattle;
      current = JSON.parse(JSON.stringify(current)) as CompleteBattle;
      current.usersEffects = [
        makeEffect(
          "decreasedamagetaken",
          { power: calculation === "static" ? 20 : 50, calculation, rounds: 10 },
          runtime(),
        ),
      ];
      const expectedTick = calculation === "static" ? 15 : 10;
      for (let tick = 0; tick < 2; tick += 1) {
        current.round += 1;
        const result = applyEffects(current, "defender");
        current = result.newBattle;
        expect(defender(current).curHealth).toBeCloseTo(
          960 - (tick + 1) * expectedTick,
        );
        expect(
          result.actionEffects.find((e) => e.txt.includes("diffuse damage"))?.hp
            ?.amount,
        ).toBeCloseTo(-expectedTick);
      }
      expect(debt(defender(current))).toBe(0);
      expect(current.usersState[0]?.damageDealt).toBeCloseTo(40 + 2 * expectedTick);
    },
  );
  it.each([false, true])(
    "uses defensive Jutsu activation timing during repayment (instant=%s)",
    (instant) => {
      const current = run([attack(), diffuse({ delayRounds: 2 })]).newBattle;
      current.round += 1;
      current.usersEffects = [
        makeEffect(
          "decreasedamagetaken",
          { power: 50, calculation: "percentage", rounds: 3, instant },
          {
            ...runtime(),
            fromType: "jutsu",
            createdRound: current.round,
            isNew: true,
            castThisRound: true,
          },
        ),
      ];
      const first = applyEffects(current, "defender").newBattle;
      expect(defender(first).curHealth).toBe(instant ? 950 : 940);
      first.round += 1;
      const second = applyEffects(first, "defender").newBattle;
      expect(defender(second).curHealth).toBe(instant ? 940 : 930);
    },
  );
  it.each(["active", "sealed", "opted out"] as const)(
    "respects %s bloodline reduction during repayment",
    (mode) => {
      const current = run([
        attack({ allowBloodlineDamageDecrease: mode !== "opted out" }),
        diffuse({ delayRounds: 1 }),
      ]).newBattle;
      current.round += 1;
      current.usersEffects = [
        makeEffect(
          "decreasedamagetaken",
          { power: 50, calculation: "percentage", rounds: 10 },
          { ...runtime(), fromType: "bloodline", id: "bloodline-reduction" },
        ),
      ];
      if (mode === "sealed")
        current.usersEffects.push(
          makeEffect(
            "seal",
            { power: 100, calculation: "static", rounds: 10 },
            { ...runtime(), creatorId: "attacker" },
          ),
        );
      const paid = applyEffects(current, "defender").newBattle;
      expect(defender(paid).curHealth).toBe(mode === "active" ? 940 : 920);
    },
  );
  it("preserves the full-source reduction cap for new flat defenses", () => {
    const current = run([attack(), diffuse({ delayRounds: 1 })]).newBattle;
    current.usersEffects = [
      makeEffect(
        "decreasedamagetaken",
        { power: 1000, calculation: "static", rounds: 10 },
        runtime(),
      ),
    ];
    current.round += 1;
    const paid = applyEffects(current, "defender").newBattle;
    expect(defender(paid).curHealth).toBeCloseTo(956);
  });
  it("does not increase debt when incoming reduction expires", () => {
    const dr = makeEffect(
      "decreasedamagetaken",
      { power: 50, calculation: "percentage", rounds: 10 },
      runtime(),
    );
    const current = run([attack(), diffuse({ delayRounds: 1 }), dr]).newBattle;
    expect(debt(defender(current))).toBe(20);
    current.usersEffects = [];
    current.round += 1;
    const paid = applyEffects(current, "defender").newBattle;
    expect(defender(paid).curHealth).toBe(960);
  });
  it("freezes offensive boosts and outgoing reductions while accepting new incoming defenses", () => {
    const boost = makeEffect(
      "increasedamagegiven",
      { power: 100, calculation: "percentage", rounds: 10 },
      runtime("attacker"),
    );
    const outgoing = makeEffect(
      "decreasedamagegiven",
      { power: 20, calculation: "percentage", rounds: 10 },
      runtime("attacker"),
    );
    const current = run([
      attack(),
      diffuse({ delayRounds: 1 }),
      boost,
      outgoing,
    ]).newBattle;
    expect(debt(defender(current))).toBeCloseTo(64);
    current.usersEffects = [
      makeEffect(
        "decreasedamagetaken",
        { power: 50, calculation: "percentage", rounds: 10 },
        runtime(),
      ),
      makeEffect(
        "increasedamagegiven",
        { power: 500, calculation: "percentage", rounds: 10 },
        runtime("attacker"),
      ),
      makeEffect(
        "decreasedamagegiven",
        { power: 90, calculation: "percentage", rounds: 10 },
        runtime("attacker"),
      ),
    ];
    current.round += 1;
    const paid = applyEffects(current, "defender").newBattle;
    expect(defender(paid).curHealth).toBeCloseTo(904);
  });
  it.each(["Fire", "None"] as const)(
    "retains separate source recipes for matching %s reductions",
    (element) => {
      const current = run([
        attack({ id: "first", elements: element === "None" ? [] : [element] }),
        attack({ id: "second", elements: ["Water"] }),
        diffuse({ delayRounds: 1 }),
      ]).newBattle;
      expect(defender(current).diffuseDamage).toHaveLength(2);
      current.usersEffects = [
        makeEffect(
          "decreasedamagetaken",
          { power: 50, calculation: "percentage", rounds: 10, elements: [element] },
          runtime(),
        ),
      ];
      current.round += 1;
      const paid = applyEffects(current, "defender").newBattle;
      expect(defender(paid).curHealth).toBeCloseTo(860);
    },
  );
  it("matches untyped incoming damage to None-scoped reduction before deferral", () => {
    const dr = makeEffect(
      "decreasedamagetaken",
      { power: 50, calculation: "percentage", rounds: 10, elements: ["None"] },
      runtime(),
    );
    const current = run([attack({ elements: [] }), diffuse(), dr], 50).newBattle;
    expect(defender(current).curHealth).toBe(30);
    expect(debt(defender(current))).toBe(20);
  });
  it.each(["gear", "bloodline and static", "cap"] as const)(
    "preserves the source pipeline's %s reduction across repayment",
    (source) => {
      const reductions =
        source === "gear"
          ? (["armor", "accessory", "keystone"] as const).map((fromType) =>
              makeEffect(
                "decreasedamagetaken",
                { power: 10, calculation: "percentage", rounds: 10 },
                { ...runtime(), fromType, id: fromType },
              ),
            )
          : [
              makeEffect(
                "decreasedamagetaken",
                { power: 50, calculation: "percentage", rounds: 10 },
                { ...runtime(), fromType: "bloodline", id: "bloodline" },
              ),
              makeEffect(
                "decreasedamagetaken",
                {
                  power: source === "cap" ? 1000 : 10,
                  calculation: "static",
                  rounds: 10,
                },
                { ...runtime(), id: "static" },
              ),
            ];
      const { filteredEffects, preBattleGearModifiers } =
        consolidatePreBattleDamageModifiers(reductions, ["attacker", "defender"]);
      const initial = battle([attack(), ...filteredEffects]);
      initial.extraState.preBattleGearModifiers = preBattleGearModifiers;
      const baseline = applyEffects(structuredClone(initial), "attacker").newBattle;
      initial.usersEffects.push(diffuse({ delayRounds: 1 }));
      const deferred = applyEffects(initial, "attacker").newBattle;
      deferred.usersEffects = deferred.usersEffects.filter(
        (effect) => effect.type === "decreasedamagetaken",
      );
      deferred.round += 1;
      const paid = applyEffects(deferred, "defender").newBattle;
      expect(debt(defender(paid))).toBe(0);
      expect(defender(paid).curHealth).toBeCloseTo(defender(baseline).curHealth);
      expect(
        paid.usersState.find((user) => user.userId === "attacker")?.damageDealt,
      ).toBeCloseTo(1000 - defender(baseline).curHealth);
    },
  );
  it.each(["pierce", "wound"] as const)(
    "preserves %s damage reduction bypass through repayment",
    (type) => {
      const source = makeEffect(
        type,
        {
          power: type === "wound" ? 20 : 100,
          calculation: type === "wound" ? "percentage" : "static",
          rounds: type === "wound" ? 3 : 0,
          ...(type === "wound" ? { timeTracker: { originalDamage: 100 } } : {}),
        },
        {
          ...runtime(),
          creatorId: "attacker",
          ...(type === "pierce" ? { createdRound: ROUND, isNew: true } : {}),
        },
      );
      const reduction = makeEffect(
        "decreasedamagetaken",
        { power: 50, calculation: "percentage", rounds: 10 },
        runtime(),
      );
      const actorId = type === "wound" ? "defender" : "attacker";
      const baseline = run(
        [structuredClone(source), structuredClone(reduction)],
        1000,
        actorId,
      ).newBattle;
      const current = run(
        [source, reduction, diffuse({ delayRounds: 1 })],
        1000,
        actorId,
      ).newBattle;
      current.usersEffects = current.usersEffects.filter(
        (effect) => effect.type === "decreasedamagetaken",
      );
      current.round += 1;
      const paid = applyEffects(current, "defender").newBattle;
      expect(debt(defender(paid))).toBe(0);
      expect(defender(paid).curHealth).toBeCloseTo(defender(baseline).curHealth);
    },
  );
  it.each([
    {
      name: "active",
      rounds: 2,
      targetId: "defender",
      fromType: "jutsu",
      hp: 20,
      expectedHp: 1,
    },
    {
      name: "already at 1 HP",
      rounds: 2,
      targetId: "defender",
      fromType: "jutsu",
      hp: 1,
      expectedHp: 1,
    },
    {
      name: "expired",
      rounds: 0,
      targetId: "defender",
      fromType: "jutsu",
      hp: 20,
      expectedHp: 0,
    },
    {
      name: "on another user",
      rounds: 2,
      targetId: "attacker",
      fromType: "jutsu",
      hp: 20,
      expectedHp: 0,
    },
    {
      name: "failed bloodline",
      rounds: 0,
      targetId: "defender",
      fromType: "bloodline",
      hp: 20,
      expectedHp: 0,
    },
    {
      name: "untriggered bloodline",
      rounds: undefined,
      targetId: "defender",
      fromType: "bloodline",
      hp: 20,
      expectedHp: 1,
    },
    {
      name: "active bloodline",
      rounds: 2,
      targetId: "defender",
      fromType: "bloodline",
      hp: 20,
      expectedHp: 1,
    },
  ] as const)(
    "respects Final Stand when $name during repayment",
    ({ rounds, targetId, fromType, hp, expectedHp }) => {
      const current = run([attack(), diffuse({ delayRounds: 1 })]).newBattle;
      current.round += 1;
      defender(current).curHealth = hp;
      current.usersEffects = [
        makeEffect("finalstand", { rounds }, { ...runtime(targetId), fromType }),
      ];
      const { newBattle, actionEffects } = applyEffects(current, "defender");
      expect(defender(newBattle).curHealth).toBe(expectedHp);
      expect(debt(defender(newBattle))).toBe(0);
      const isProtected = expectedHp === 1;
      expect(
        newBattle.usersState.find((u) => u.userId === "attacker")?.damageDealt,
      ).toBeCloseTo(40 + (isProtected ? hp - 1 : 40));
      expect(actionEffects.some((e) => e.txt.includes("final stand prevents"))).toBe(
        isProtected,
      );
    },
  );
  it("consumes protected repayments and allows remaining debt to kill after Final Stand expires", () => {
    const current = run([attack(), diffuse({ delayRounds: 2 })]).newBattle;
    current.round += 1;
    defender(current).curHealth = 10;
    current.usersEffects = [makeEffect("finalstand", { rounds: 1 }, runtime())];
    const protectedBattle = applyEffects(current, "defender").newBattle;
    expect(defender(protectedBattle).curHealth).toBe(1);
    expect(debt(defender(protectedBattle))).toBeCloseTo(20);
    const repeated = applyEffects(protectedBattle, "defender").newBattle;
    expect(defender(repeated).curHealth).toBe(1);
    expect(debt(defender(repeated))).toBeCloseTo(20);
    repeated.usersEffects = [];
    repeated.round += 1;
    const expiredBattle = applyEffects(repeated, "defender").newBattle;
    expect(defender(expiredBattle).curHealth).toBe(0);
    expect(debt(defender(expiredBattle))).toBe(0);
  });
  it.each([0, 100])(
    "respects a %i percent ground Final Stand activation during repayment",
    (power) => {
      const current = run([attack(), diffuse({ delayRounds: 1 })]).newBattle;
      current.round += 1;
      defender(current).curHealth = 20;
      current.usersEffects = [];
      current.groundEffects = [
        makeEffect(
          "finalstand",
          { power, rounds: 3 },
          {
            ...runtime(),
            longitude: 1,
            latitude: 0,
          },
        ),
      ];
      const { newBattle, actionEffects } = applyEffects(current, "defender");
      expect(defender(newBattle).curHealth).toBe(power === 100 ? 1 : 0);
      expect(debt(defender(newBattle))).toBe(0);
      expect(newBattle.usersEffects.some((e) => e.type === "finalstand")).toBe(false);
      expect(newBattle.groundEffects.find((e) => e.type === "finalstand")?.rounds).toBe(
        3,
      );
      expect(actionEffects.some((e) => e.txt.includes("final stand prevents"))).toBe(
        power === 100,
      );
      expect(
        actionEffects.some((e) => e.txt.includes("final stand failed to activate")),
      ).toBe(power === 0);
    },
  );
  it.each(["jutsu", "bloodline"] as const)(
    "does not protect a repayment when %s Final Stand fails its activation on that turn",
    (fromType) => {
      const current = run([attack(), diffuse({ delayRounds: 1 })]).newBattle;
      current.round += 1;
      defender(current).curHealth = 20;
      current.usersEffects = [
        makeEffect(
          "finalstand",
          {
            power: 0,
            rounds: fromType === "bloodline" ? undefined : 3,
          },
          {
            ...runtime(),
            fromType,
            createdRound: current.round,
            isNew: true,
            castThisRound: true,
          },
        ),
      ];
      const { newBattle, actionEffects } = applyEffects(current, "defender");
      expect(defender(newBattle).curHealth).toBe(0);
      expect(debt(defender(newBattle))).toBe(0);
      expect(
        actionEffects.some((e) => e.txt.includes("final stand failed to activate")),
      ).toBe(true);
      expect(actionEffects.some((e) => e.txt.includes("final stand prevents"))).toBe(
        false,
      );
    },
  );
  it("ignores buff and debuff prevention", () => {
    const prevents = (["buffprevent", "debuffprevent"] as const).map((type) =>
      makeEffect(type, { power: 100, rounds: 3 }, runtime()),
    );
    expect(
      debt(defender(run([attack(), diffuse(), ...prevents]).newBattle)),
    ).toBeCloseTo(40);
  });
  it("cannot be cleansed, cleared, copied, or mirrored", () => {
    const d = diffuse();
    const users = battle([]).usersState;
    const target = users[1]!;
    const caster = users[0]!;
    const effects = [d];
    cleanse(makeEffect("cleanse", { power: 100 }, runtime()), effects, target);
    clear(makeEffect("clear", { power: 100 }, runtime()), effects, target);
    copy(
      makeEffect(
        "copy",
        { power: 100 },
        { ...runtime(), creatorId: "attacker", isNew: true },
      ),
      effects,
      caster,
      target,
    );
    mirror(
      makeEffect(
        "mirror",
        { power: 100 },
        { ...runtime(), creatorId: "defender", targetId: "attacker", isNew: true },
      ),
      effects,
      target,
      caster,
    );
    expect(d.rounds).toBe(3);
    expect(effects).toHaveLength(1);
  });
});

describe("Final Stand bloodline activation", () => {
  it("keeps bloodline Final Stand available after nonlethal damage and repayment", () => {
    const effect = makeEffect(
      "finalstand",
      { power: 100 },
      {
        ...runtime(),
        fromType: "bloodline",
        isNew: true,
        createdRound: ROUND,
      },
    );
    const current = run([attack(), diffuse(), effect]).newBattle;
    expect(
      current.usersEffects.find((e) => e.type === "finalstand")?.rounds,
    ).toBeUndefined();
    current.round += 1;
    const repaid = applyEffects(current, "defender").newBattle;
    expect(
      repaid.usersEffects.find((e) => e.type === "finalstand")?.rounds,
    ).toBeUndefined();
    defender(repaid).curHealth = 20;
    repaid.usersEffects.push(attack({ createdRound: repaid.round }));
    const lethal = applyEffects(repaid, "attacker").newBattle;
    expect(defender(lethal).curHealth).toBe(1);
    expect(lethal.usersEffects.find((e) => e.type === "finalstand")?.rounds).toBe(1);
  });

  it("expires a triggered bloodline Final Stand at the next round transition", () => {
    const effect = makeEffect(
      "finalstand",
      { power: 100 },
      {
        ...runtime(),
        fromType: "bloodline",
        isNew: true,
        createdRound: ROUND,
      },
    );
    const current = run([attack(), effect], 20).newBattle;
    expect(defender(current).curHealth).toBe(1);
    current.usersState.forEach((user) => {
      user.actionPoints = 0;
      user.round = ROUND;
    });
    const transition = alignBattle(current, [], "defender");
    expect(transition.progressRound).toBe(true);
    expect(current.usersEffects.find((e) => e.type === "finalstand")?.rounds).toBe(0);
    current.usersEffects.push(attack({ createdRound: current.round }));
    expect(defender(applyEffects(current, "attacker").newBattle).curHealth).toBe(0);
  });

  it.each([0, 100])(
    "respects a %i percent activation chance before lethal damage",
    (power) => {
      const effect = makeEffect(
        "finalstand",
        { power },
        { ...runtime(), fromType: "bloodline", isNew: true, createdRound: ROUND },
      );
      const { newBattle, actionEffects } = run([attack(), effect], 20);
      expect(defender(newBattle).curHealth).toBe(power === 0 ? 0 : 1);
      expect(effect.rounds).toBe(power === 0 ? 0 : 1);
      expect(
        actionEffects.some((e) => e.txt.includes("final stand failed to activate")),
      ).toBe(power === 0);
      expect(actionEffects.some((e) => e.txt.includes("final stand prevents"))).toBe(
        power === 100,
      );
    },
  );
});
