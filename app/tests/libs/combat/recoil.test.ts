import { afterEach, describe, expect, it, vi } from "bun:test";
import { applyEffects } from "@/libs/combat/process";
import { recoil } from "@/libs/combat/tags";
import { alignBattle } from "@/libs/combat/turn";
import type { CompleteBattle, UserEffect } from "@/libs/combat/types";
import { makeBattleUser, makeCompleteBattle, makeEffect } from "../../setup/combat";

const attacker = () =>
  makeBattleUser("attacker", { curHealth: 1000, maxHealth: 1000, direction: "left" });
const defender = () =>
  makeBattleUser("defender", { curHealth: 1000, maxHealth: 1000, direction: "right" });

const makeHit = (
  id: string,
  round: number,
  damage = 100,
  generalTypes?: "Strength"[],
) =>
  makeEffect(
    "damage",
    {
      power: damage,
      calculation: "static",
      rounds: 0,
      ...(generalTypes ? { generalTypes } : {}),
    },
    {
      id,
      creatorId: "attacker",
      targetId: "defender",
      targetType: "user",
      isNew: true,
      createdRound: round,
      fromType: "jutsu",
    },
  );

const makeRecoil = (
  id: string,
  power: number,
  rounds: number,
  overrides: Partial<UserEffect> & {
    generalTypes?: ("Strength" | "Intelligence")[];
    instant?: boolean;
  } = {},
) => {
  const { generalTypes, instant, ...runtime } = overrides;
  return makeEffect(
    "recoil",
    {
      power,
      calculation: "percentage",
      rounds,
      ...(generalTypes ? { generalTypes } : {}),
      ...(instant !== undefined ? { instant } : {}),
    },
    {
      id,
      creatorId: "attacker",
      targetId: "attacker",
      targetType: "user",
      createdRound: 1,
      isNew: false,
      castThisRound: false,
      fromType: "jutsu",
      ...runtime,
    },
  );
};

const healthOf = (battle: CompleteBattle, userId: string) =>
  battle.usersState.find((u) => u.userId === userId)?.curHealth ?? 0;

const advanceRound = (battle: CompleteBattle) => {
  battle.usersState.forEach((u) => {
    u.round = battle.round;
    u.actionPoints = 0;
  });
  battle.roundStartAt = new Date(Date.now() - 600_000);
  return alignBattle(battle, [], "attacker");
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("recoil", () => {
  it("applies the highest active recoil regardless of order without stacking", () => {
    for (const effects of [
      [makeRecoil("strong", 40, 2), makeRecoil("weak", 20, 3)],
      [makeRecoil("weak", 20, 3), makeRecoil("strong", 40, 2)],
    ]) {
      const battle = makeCompleteBattle({
        round: 2,
        usersState: [attacker(), defender()],
        usersEffects: [makeHit("hit", 2, 100), ...effects],
      });
      const { newBattle, actionEffects } = applyEffects(battle, "attacker");
      const damageDealt = 1000 - healthOf(newBattle, "defender");
      expect(damageDealt).toBeGreaterThan(0);
      const expectedRecoil = Math.floor(damageDealt * 0.4);
      expect(1000 - healthOf(newBattle, "attacker")).toBe(expectedRecoil);
      expect(
        actionEffects.filter((e) => e.txt.includes("recoil damage")).map((e) => e.txt),
      ).toEqual([`attacker takes ${expectedRecoil.toFixed(2)} recoil damage`]);
      expect(
        newBattle.usersEffects.filter((e) => e.type === "recoil").map((e) => e.id),
      ).toHaveLength(2);
    }
  });

  it("retains weaker recoil and falls back to it once the stronger recoil expires", () => {
    const initial = makeCompleteBattle({
      round: 2,
      usersState: [attacker(), defender()],
      usersEffects: [
        makeHit("hit-r2", 2, 100),
        makeRecoil("strong", 40, 1),
        makeRecoil("weak", 20, 3),
      ],
    });

    const round2 = applyEffects(initial, "attacker");
    const r2Damage = 1000 - healthOf(round2.newBattle, "defender");
    const r2ExpectedRecoil = Math.floor(r2Damage * 0.4);
    expect(1000 - healthOf(round2.newBattle, "attacker")).toBe(r2ExpectedRecoil);

    const transition = advanceRound(round2.newBattle);
    expect(transition.progressRound).toBe(true);
    expect(round2.newBattle.round).toBe(3);

    const strongAfterTick = round2.newBattle.usersEffects.find(
      (e) => e.id === "strong",
    );
    const weakAfterTick = round2.newBattle.usersEffects.find((e) => e.id === "weak");
    expect(strongAfterTick?.rounds).toBe(0);
    expect(weakAfterTick?.rounds).toBe(2);

    const attackerHpBeforeR3 = healthOf(round2.newBattle, "attacker");
    const defenderHpBeforeR3 = healthOf(round2.newBattle, "defender");
    round2.newBattle.usersEffects.push(makeHit("hit-r3", 3, 100));
    const round3 = applyEffects(round2.newBattle, "attacker");
    const r3Damage = defenderHpBeforeR3 - healthOf(round3.newBattle, "defender");
    const r3ExpectedRecoil = Math.floor(r3Damage * 0.2);
    expect(attackerHpBeforeR3 - healthOf(round3.newBattle, "attacker")).toBe(
      r3ExpectedRecoil,
    );
    expect(
      round3.actionEffects
        .filter((e) => e.txt.includes("recoil damage"))
        .map((e) => e.txt),
    ).toEqual([`attacker takes ${r3ExpectedRecoil.toFixed(2)} recoil damage`]);
    expect(
      round3.newBattle.usersEffects.filter((e) => e.type === "recoil").map((e) => e.id),
    ).toEqual(["weak"]);
  });

  it("ignores non-matching general-filtered recoil without overwriting or logging 0 damage", () => {
    const battleWithFallback = makeCompleteBattle({
      round: 2,
      usersState: [attacker(), defender()],
      usersEffects: [
        makeHit("hit", 2, 100, ["Strength"]),
        makeRecoil("universal", 40, 2),
        makeRecoil("intel-only", 60, 2, { generalTypes: ["Intelligence"] }),
      ],
    });
    const res1 = applyEffects(battleWithFallback, "attacker");
    const damageDealt = 1000 - healthOf(res1.newBattle, "defender");
    expect(1000 - healthOf(res1.newBattle, "attacker")).toBe(
      Math.floor(damageDealt * 0.4),
    );

    const battleOnlyNonMatching = makeCompleteBattle({
      round: 2,
      usersState: [attacker(), defender()],
      usersEffects: [
        makeHit("hit", 2, 100, ["Strength"]),
        makeRecoil("intel-only", 60, 2, { generalTypes: ["Intelligence"] }),
      ],
    });
    const res2 = applyEffects(battleOnlyNonMatching, "attacker");
    expect(healthOf(res2.newBattle, "attacker")).toBe(1000);
    expect(res2.actionEffects.some((e) => e.txt.includes("recoil damage"))).toBe(false);
  });

  it("does not let an instant weaker recoil overwrite an active stronger recoil", () => {
    const battle = makeCompleteBattle({
      round: 2,
      usersState: [attacker(), defender()],
      usersEffects: [
        makeHit("hit", 2, 100),
        makeRecoil("strong", 40, 2),
        makeRecoil("instant-weak", 20, 3, {
          instant: true,
          isNew: true,
          createdRound: 2,
          castThisRound: true,
        }),
      ],
    });
    const { newBattle } = applyEffects(battle, "attacker");
    const damageDealt = 1000 - healthOf(newBattle, "defender");
    expect(1000 - healthOf(newBattle, "attacker")).toBe(Math.floor(damageDealt * 0.4));
    expect(
      newBattle.usersEffects.filter((e) => e.type === "recoil").map((e) => e.id),
    ).toEqual(["strong", "instant-weak"]);
  });

  it("falls back to an unsealed weaker recoil when a stronger bloodline recoil is sealed", () => {
    const seal = makeEffect(
      "seal",
      { rounds: 2 },
      {
        id: "seal-1",
        creatorId: "defender",
        targetId: "attacker",
        targetType: "user",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );
    const battle = makeCompleteBattle({
      round: 2,
      usersState: [attacker(), defender()],
      usersEffects: [
        makeHit("hit", 2, 100),
        seal,
        makeRecoil("bloodline-strong", 40, 2, { fromType: "bloodline" }),
        makeRecoil("jutsu-weak", 20, 2, { fromType: "jutsu" }),
      ],
    });
    const { newBattle } = applyEffects(battle, "attacker");
    const damageDealt = 1000 - healthOf(newBattle, "defender");
    expect(1000 - healthOf(newBattle, "attacker")).toBe(Math.floor(damageDealt * 0.2));
  });

  it.each(["debuffprevent", "buffprevent"] as const)(
    "is not prevented by %s for either new or active recoil",
    (preventType) => {
      vi.spyOn(Math, "random").mockReturnValue(0);
      const prevent = makeEffect(
        preventType,
        { power: 100, rounds: 3 },
        {
          id: preventType,
          creatorId: "attacker",
          targetId: "attacker",
          targetType: "user",
          createdRound: 1,
          isNew: false,
          castThisRound: false,
        },
      );
      const freshRecoil = makeRecoil("new-recoil", 40, 2, {
        createdRound: 2,
        isNew: true,
        castThisRound: true,
      });
      const info = recoil(freshRecoil, [prevent, freshRecoil], new Map(), attacker());
      expect(info?.txt).toContain("will recoil");
      expect(freshRecoil.rounds).toBe(2);

      const battle = makeCompleteBattle({
        round: 2,
        usersState: [attacker(), defender()],
        usersEffects: [
          makeHit("hit", 2, 100),
          prevent,
          makeRecoil("active-recoil", 40, 2),
        ],
      });
      const { newBattle } = applyEffects(battle, "attacker");
      const damageDealt = 1000 - healthOf(newBattle, "defender");
      expect(1000 - healthOf(newBattle, "attacker")).toBe(
        Math.floor(damageDealt * 0.4),
      );
    },
  );
});
