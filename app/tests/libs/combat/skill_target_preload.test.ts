import { describe, expect, it } from "bun:test";
import type { SkillTree } from "@/drizzle/schema";
import { maskBattle } from "@/libs/combat/masking";
import type { CombatQueryUser } from "@/libs/combat/types";
import {
  DecreaseDamageGivenTag,
  IncreaseDamageGivenTag,
  PoisonTag,
} from "@/validators/combat";
import { flatCombatStats, makeCompleteBattle, makeJutsu } from "../../setup/combat";
import { makeCombatQueryUser, preloadBattle } from "./helpers/preload";

const skill = (id: string, target: SkillTree["target"]) =>
  ({
    id,
    target,
    effects: [
      target === "ENEMIES" ? PoisonTag.parse({}) : IncreaseDamageGivenTag.parse({}),
    ],
  }) as SkillTree;

const user = (id: string): CombatQueryUser =>
  makeCombatQueryUser(id, {
    ...flatCombatStats(100),
    villageId: "village",
    level: 50,
    longitude: 0,
    latitude: 0,
    curHealth: 1000,
    maxHealth: 1000,
    curChakra: 1000,
    maxChakra: 1000,
    curStamina: 1000,
    maxStamina: 1000,
  });

const preload = (
  users: CombatQueryUser[],
  battleType: "COMBAT" | "RANKED_PVP" = "COMBAT",
) => preloadBattle(users, { battleType, leftSideUserIds: ["caster", "ally"] });

describe("skill targeting at battle initiation", () => {
  it("applies enemy skills passively at battle start and retains templates for later waves", async () => {
    const caster = user("caster");
    const enemySkill = skill("enemy-skill", "ENEMIES");
    caster.userSkills = [
      {
        id: "owned",
        userId: caster.userId,
        skillId: enemySkill.id,
        activated: true,
        purchasedAt: new Date(),
        skill: enemySkill,
      },
    ];
    const result = await preload([caster, user("ally"), user("enemy")]);
    expect(result.usersState[0]!.enemySkillIds).toEqual([enemySkill.id]);
    expect(result.extraState.enemySkills).toEqual({
      [enemySkill.id]: enemySkill.effects,
    });
    const enemyEffects = result.userEffects.filter((e) => e.fromType === "skill");
    expect(enemyEffects).toHaveLength(1);
    expect(enemyEffects[0]).toMatchObject({
      actionId: enemySkill.id,
      creatorId: "caster",
      targetId: "enemy",
      fromType: "skill",
      isNew: false,
      castThisRound: false,
    });
  });

  it("skips enemy AIs marked immune to skill tree effects while still affecting non-immune enemies", async () => {
    const caster = user("caster");
    const enemySkill = skill("enemy-skill", "ENEMIES");
    caster.userSkills = [
      {
        id: "owned",
        userId: caster.userId,
        skillId: enemySkill.id,
        activated: true,
        purchasedAt: new Date(),
        skill: enemySkill,
      },
    ];
    const immuneAi = {
      ...user("immune-boss"),
      isAi: true,
      isSkillTreeImmune: true,
    };
    const vulnerableAi = {
      ...user("vulnerable-add"),
      isAi: true,
      isSkillTreeImmune: false,
    };
    const humanWithFlag = {
      ...user("human-enemy"),
      isAi: false,
      isSkillTreeImmune: true,
    };

    const result = await preload([caster, immuneAi, vulnerableAi, humanWithFlag]);
    const immuneState = result.usersState.find(
      (u) => u.controllerId === "immune-boss",
    )!;
    const vulnerableState = result.usersState.find(
      (u) => u.controllerId === "vulnerable-add",
    )!;
    const humanState = result.usersState.find((u) => u.controllerId === "human-enemy")!;

    const appliedTargets = result.userEffects
      .filter((e) => e.actionId === enemySkill.id)
      .map((e) => e.targetId);
    expect(appliedTargets).not.toContain(immuneState.userId);
    expect(appliedTargets).toContain(vulnerableState.userId);
    expect(appliedTargets).toContain(humanState.userId);

    const masked = maskBattle(
      makeCompleteBattle({
        usersState: result.usersState,
        usersEffects: result.userEffects,
        extraState: result.extraState,
      }),
      "caster",
    );
    expect(
      masked.usersState.find((u) => u.userId === immuneState.userId)?.isSkillTreeImmune,
    ).toBe(true);
  });

  it("deduplicates identical enemy skills per target across multiple players, keeping the highest-level caster and distinct skills", async () => {
    const sharedSkill = {
      id: "shared-debuff",
      target: "ENEMIES",
      effects: [
        PoisonTag.parse({ power: 15, powerPerLevel: 0, rounds: 3 }),
        DecreaseDamageGivenTag.parse({ power: 10, powerPerLevel: 0 }),
      ],
    } as SkillTree;
    const uniqueSkill = skill("unique-debuff", "ENEMIES");

    const lowCaster = { ...user("caster"), level: 40, experience: 1_000 };
    lowCaster.userSkills = [
      {
        id: "low-shared",
        userId: lowCaster.userId,
        skillId: sharedSkill.id,
        activated: true,
        purchasedAt: new Date(),
        skill: sharedSkill,
      },
      {
        id: "low-unique",
        userId: lowCaster.userId,
        skillId: uniqueSkill.id,
        activated: true,
        purchasedAt: new Date(),
        skill: uniqueSkill,
      },
    ];

    const highAlly = { ...user("ally"), level: 90, experience: 10_000_000 };
    highAlly.userSkills = [
      {
        id: "high-shared",
        userId: highAlly.userId,
        skillId: sharedSkill.id,
        activated: true,
        purchasedAt: new Date(),
        skill: sharedSkill,
      },
    ];

    const result = await preload([lowCaster, highAlly, user("enemy")]);
    const allyState = result.usersState.find((u) => u.userId === "ally")!;
    const casterState = result.usersState.find((u) => u.userId === "caster")!;
    expect(allyState.level).toBeGreaterThan(casterState.level);

    const sharedApplied = result.userEffects.filter(
      (e) => e.actionId === sharedSkill.id && e.targetId === "enemy",
    );
    expect(sharedApplied).toHaveLength(2);
    expect(sharedApplied.map((e) => e.type).sort()).toEqual([
      "decreasedamagegiven",
      "poison",
    ]);
    expect(
      sharedApplied.every((e) => e.creatorId === "ally" && e.level === allyState.level),
    ).toBe(true);

    const uniqueApplied = result.userEffects.filter(
      (e) => e.actionId === uniqueSkill.id && e.targetId === "enemy",
    );
    expect(uniqueApplied).toHaveLength(1);
    expect(uniqueApplied[0]!.creatorId).toBe("caster");
  });

  it("keeps self passives on their owner and ally passives on the owner's team", async () => {
    const caster = user("caster");
    caster.userSkills = [skill("self", "SELF"), skill("allies", "ALLIES")].map(
      (entry) => ({
        id: entry.id,
        userId: caster.userId,
        skillId: entry.id,
        activated: true,
        purchasedAt: new Date(),
        skill: entry,
      }),
    );
    const result = await preload([caster, user("ally"), user("enemy")]);
    expect(
      result.userEffects.filter((e) => e.actionId === "self").map((e) => e.targetId),
    ).toEqual(["caster"]);
    expect(
      result.userEffects.filter((e) => e.actionId === "allies").map((e) => e.targetId),
    ).toEqual(["caster", "ally"]);
  });

  it("does not preload enemy skills in ranked battles or retain stale source IDs", async () => {
    const caster = user("caster");
    caster.userSkills = [
      {
        id: "owned",
        userId: caster.userId,
        skillId: "enemy-skill",
        activated: true,
        purchasedAt: new Date(),
        skill: skill("enemy-skill", "ENEMIES"),
      },
    ];
    Object.assign(caster, { enemySkillIds: ["stale"] });
    const result = await preload([caster, user("enemy")], "RANKED_PVP");
    expect(result.usersState[0]!.enemySkillIds).toEqual([]);
    expect(result.extraState.enemySkills).toEqual({});
    expect(result.userEffects.filter((e) => e.fromType === "skill")).toHaveLength(0);
  });
});

describe("skill-gated content at battle initiation", () => {
  it.each(["COMBAT", "RANKED_PVP"] as const)(
    "filters stale equipped content in %s and restores it after activation",
    async (battleType) => {
      const caster = user("caster");
      Object.assign(caster, { rank: "JONIN", bloodlineId: null, isAi: false });
      caster.userSkills = [
        {
          id: "owned",
          userId: caster.userId,
          skillId: "required",
          activated: true,
          purchasedAt: new Date(),
          skill: { ...skill("required", "SELF"), effects: [] },
        },
      ];
      caster.jutsus = [
        {
          id: "owned-jutsu",
          jutsuId: "gated",
          equipped: true,
          level: 1,
          experience: 0,
          jutsu: makeJutsu({ id: "gated", requiredSkillId: "required" }),
        },
      ] as unknown as CombatQueryUser["jutsus"];
      caster.items = [
        {
          id: "owned-item",
          itemId: "gear",
          equipped: "HAND_1",
          level: 1,
          quantity: 1,
          durability: 100,
          imbuements: [],
          item: {
            id: "gear",
            itemType: "WEAPON",
            effects: [],
            battleUsageType: "BOTH",
            cooldown: 0,
            requiredSkillId: "required",
          },
        },
      ] as unknown as CombatQueryUser["items"];
      const active = await preload([caster], battleType);
      expect(active.usersState[0]!.activeSkillIds).toEqual(["required"]);
      expect(active.usersState[0]!.jutsus.map((j) => j.jutsuId)).toContain("gated");
      expect(active.usersState[0]!.items.map((i) => i.itemId)).toContain("gear");
      caster.userSkills[0]!.activated = false;
      const inactive = await preload([caster], battleType);
      expect(inactive.usersState[0]!.jutsus).toEqual([]);
      expect(inactive.usersState[0]!.items).toEqual([]);
    },
  );
});
