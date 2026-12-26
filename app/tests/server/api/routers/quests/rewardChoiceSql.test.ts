import { beforeEach, describe, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import {
  badge,
  item,
  itemHistory,
  quest,
  questHistory,
  sageModeRolls,
  userBadge,
  userData,
  userItem,
  userQueue,
} from "@/drizzle/schema";
import { requiredRewardPicks } from "@/libs/rewardChoice";
import { questsRouter } from "@/server/api/routers/quests";
import type { PendingRewardChoice } from "@/validators/rewards";
import { ObjectiveReward } from "@/validators/rewards";
import {
  insertItems,
  insertQuestHistory,
  insertQuests,
  insertUsers,
} from "../../../../setup/factories";
import { queueEnergy } from "../../../../setup/queues";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/**
 * The claim consumes the stored offer with a JSON_EXTRACT compare-and-swap. A mocked client would
 * only show that the predicate was written; these run it on MySQL to prove the engine grants once.
 */
const PLAYER = "choice-player";
const QUEST = "choice-quest";

const offer: PendingRewardChoice = {
  id: "offer-1",
  pickCount: 2,
  cards: [
    { id: "reward_money", field: "reward_money", amount: 500 },
    { id: "reward_exp", field: "reward_exp", amount: 1000 },
    {
      id: "reward_items:0:tanto",
      field: "reward_items",
      amount: 2,
      contentId: "tanto",
    },
  ],
};

const caller = () => callerFor(questsRouter, PLAYER);

const playerState = async () => {
  const database = await getTestDatabase();
  const [user, history, items] = await Promise.all([
    database.query.userData.findFirst({ where: eq(userData.userId, PLAYER) }),
    database.query.questHistory.findFirst({ where: eq(questHistory.userId, PLAYER) }),
    database.query.userItem.findMany({ where: eq(userItem.userId, PLAYER) }),
  ]);
  return {
    money: user?.money,
    exp: user?.earnedExperience,
    pending: history?.pendingRewardChoice ?? null,
    itemQuantity: items.reduce((sum, row) => sum + row.quantity, 0),
  };
};

describeWithDatabase("quest reward choice against a real MySQL", () => {
  beforeEach(async () => {
    await resetTables(
      userQueue,
      userData,
      quest,
      questHistory,
      item,
      itemHistory,
      userItem,
      badge,
      userBadge,
      sageModeRolls,
    );
    await insertUsers([
      { userId: PLAYER, username: "choiceplayer", money: 0, earnedExperience: 0 },
    ]);
    await insertQuests([{ id: QUEST, name: "Choice quest", questType: "mission" }]);
    await insertItems([
      {
        id: "tanto",
        name: "Shadow Tanto",
        trackHistory: true,
        rarity: "RARE",
        canStack: true,
        stackSize: 10,
      },
    ]);
    await insertQuestHistory([
      {
        userId: PLAYER,
        questId: QUEST,
        questType: "mission",
        completed: 1,
        pendingRewardChoice: offer,
      },
    ]);
  });

  it("lists the waiting offer with its content resolved for display", async () => {
    const choices = await (await caller()).getPendingRewardChoices();
    expect(choices).toHaveLength(1);
    expect(choices[0]).toMatchObject({
      questId: QUEST,
      questName: "Choice quest",
      choiceId: "offer-1",
      pickCount: 2,
    });
    expect(choices[0]?.cards.map((card) => card.name)).toEqual([
      "Ryo",
      "Experience",
      "Shadow Tanto",
    ]);
    expect(choices[0]?.cards[2]).toMatchObject({ rarity: "RARE", amount: 2 });
  });

  it("grants only the picked rewards and consumes the offer", async () => {
    const result = await (await caller()).claimRewardChoice({
      questId: QUEST,
      choiceId: "offer-1",
      cardIds: ["reward_money", "reward_items:0:tanto"],
    });
    expect(result.success).toBe(true);
    expect(result.userDelta).toBeUndefined();
    expect(await playerState()).toEqual({
      money: 500,
      exp: 0,
      pending: null,
      itemQuantity: 2,
    });
    expect(await (await caller()).getPendingRewardChoices()).toEqual([]);
    const database = await getTestDatabase();
    expect(await database.select().from(itemHistory)).toMatchObject([
      {
        itemId: "tanto",
        userId: PLAYER,
        questId: QUEST,
        referenceId: offer.id,
        kind: "GRANT",
        quantity: 2,
        chance: null,
        roll: null,
      },
    ]);
  });

  it("records every package roll and skips the direct pick's offer roll on claim", async () => {
    const database = await getTestDatabase();
    const choice: PendingRewardChoice = {
      ...offer,
      cards: [
        ...offer.cards,
        {
          id: "bundle",
          field: "reward_package",
          amount: 1,
          rewards: ObjectiveReward.parse({
            reward_items: [
              { ids: ["tanto"], number: 100 },
              { ids: ["tanto"], number: 50 },
            ],
          }),
        },
      ],
    };
    await database
      .update(questHistory)
      .set({ pendingRewardChoice: choice })
      .where(eq(questHistory.userId, PLAYER));

    const random = vi.spyOn(Math, "random").mockReturnValue(0.75);
    try {
      const result = await (await caller()).claimRewardChoice({
        questId: QUEST,
        choiceId: choice.id,
        cardIds: ["reward_items:0:tanto", "bundle"],
      });
      expect(result.success).toBe(true);
    } finally {
      random.mockRestore();
    }
    expect((await playerState()).itemQuantity).toBe(3);
    const rows = await database.select().from(itemHistory);
    expect(rows).toHaveLength(3);
    expect(rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: "GRANT",
          quantity: 2,
          chance: null,
          roll: null,
        }),
        expect.objectContaining({ kind: "GRANT", quantity: 1, chance: 100, roll: 75 }),
        expect.objectContaining({ kind: "ROLL_MISS", chance: 50, roll: 75 }),
      ]),
    );
  });

  it.each([
    { occupation: "HUNTER", roll: 0.1, kind: "GRANT" },
    { occupation: "GATHERING", roll: 0.1, kind: "GRANT" },
    { occupation: "GATHERING", roll: 0.2, kind: "ROLL_MISS" },
  ] as const)(
    "records $kind for $occupation materials in a picked package",
    async ({ occupation, roll, kind }) => {
      const database = await getTestDatabase();
      await insertItems([
        {
          id: "material",
          rarity: "COMMON",
          canBeHunted: true,
          canBeGathered: true,
          trackHistory: true,
        },
      ]);
      const choice: PendingRewardChoice = {
        ...offer,
        pickCount: 1,
        cards: [
          ...offer.cards,
          {
            id: "materials",
            field: "reward_package",
            amount: 1,
            rewards: ObjectiveReward.parse({
              reward_hunter_items: true,
              reward_gathering_items: true,
            }),
          },
        ],
      };
      await database
        .update(userData)
        .set({ occupation })
        .where(eq(userData.userId, PLAYER));
      await database
        .update(questHistory)
        .set({ pendingRewardChoice: choice })
        .where(eq(questHistory.userId, PLAYER));
      const random = vi.spyOn(Math, "random").mockReturnValue(roll);
      try {
        const result = await (await caller()).claimRewardChoice({
          questId: QUEST,
          choiceId: choice.id,
          cardIds: ["materials"],
        });
        expect(result.success).toBe(true);
      } finally {
        random.mockRestore();
      }
      expect((await playerState()).itemQuantity).toBe(kind === "GRANT" ? 1 : 0);
      expect(await database.select().from(itemHistory)).toMatchObject([
        {
          itemId: "material",
          questId: QUEST,
          referenceId: choice.id,
          kind,
          chance: 15,
          roll: roll * 100,
        },
      ]);
    },
  );

  it("returns the numeric rewards actually granted as composable deltas", async () => {
    const database = await getTestDatabase();
    const result = await (await caller()).claimRewardChoice({
      questId: QUEST,
      choiceId: "offer-1",
      cardIds: ["reward_money", "reward_exp"],
    });
    expect(result.success).toBe(true);
    expect(result.userDelta).toMatchObject({ money: 500, earnedExperience: 1000 });
    expect(await playerState()).toMatchObject({ money: 500, exp: 1000, pending: null });
    const saved = await database.query.userData.findFirst({
      where: eq(userData.userId, PLAYER),
    });
    expect(saved?.earnedExperience).toBe(result.userDelta?.earnedExperience);
  });

  it("reconciles queued training when claiming a numeric reward choice", async () => {
    await queueEnergy(PLAYER, [{ stat: "offence", energy: 10 }]);
    const result = await (await caller()).claimRewardChoice({
      questId: QUEST,
      choiceId: "offer-1",
      cardIds: ["reward_money", "reward_exp"],
    });
    expect(result.success).toBe(true);
    expect(result.userDelta).toBeUndefined();
  });

  it("rejects a pick of the wrong size without touching the offer", async () => {
    const result = await (await caller()).claimRewardChoice({
      questId: QUEST,
      choiceId: "offer-1",
      cardIds: ["reward_money"],
    });
    expect(result.success).toBe(false);
    expect(await playerState()).toMatchObject({ money: 0, pending: offer });
  });

  it("rejects a pick against an offer that has since been replaced", async () => {
    const result = await (await caller()).claimRewardChoice({
      questId: QUEST,
      choiceId: "stale-offer",
      cardIds: ["reward_money", "reward_exp"],
    });
    expect(result.success).toBe(false);
    expect(await playerState()).toMatchObject({ money: 0, pending: offer });
  });

  it("pays a repeated claim only once", async () => {
    const pick = {
      questId: QUEST,
      choiceId: "offer-1",
      cardIds: ["reward_money", "reward_exp"],
    };
    const first = await (await caller()).claimRewardChoice(pick);
    const second = await (await caller()).claimRewardChoice(pick);
    expect(first.success).toBe(true);
    expect(second.success).toBe(false);
    expect(await playerState()).toMatchObject({ money: 500, exp: 1000, pending: null });
  });

  it("pays parallel claims only once", async () => {
    const pick = {
      questId: QUEST,
      choiceId: "offer-1",
      cardIds: ["reward_money", "reward_exp"],
    };
    const results = await Promise.all(
      Array.from({ length: 5 }, async () => (await caller()).claimRewardChoice(pick)),
    );
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(await playerState()).toMatchObject({ money: 500, exp: 1000, pending: null });
  });

  it("retains an ineligible promotion offer and grants an eligible bundle exactly once", async () => {
    const database = await getTestDatabase();
    const choice: PendingRewardChoice = {
      id: "mastery-offer",
      pickCount: 1,
      cards: [
        {
          id: "ninjutsu",
          field: "reward_package",
          amount: 1,
          packageName: "Ninjutsu Adept",
          rewards: ObjectiveReward.parse({
            reward_mastery_stat: "ninjutsuMastery",
            reward_mastery_rank: "ADEPT",
            reward_money: 100,
          }),
        },
        {
          id: "genjutsu",
          field: "reward_package",
          amount: 1,
          packageName: "Genjutsu Adept",
          rewards: ObjectiveReward.parse({
            reward_mastery_stat: "genjutsuMastery",
            reward_mastery_rank: "ADEPT",
            reward_money: 200,
          }),
        },
      ],
    };
    await database
      .update(userData)
      .set({ masteryRanks: { genjutsuMastery: "NOVICE" } })
      .where(eq(userData.userId, PLAYER));
    await database
      .update(questHistory)
      .set({ pendingRewardChoice: choice })
      .where(eq(questHistory.userId, PLAYER));
    const offers = await (await caller()).getPendingRewardChoices();
    expect(offers[0]?.cards[0]?.unavailableReason).toContain("previous mastery rank");
    expect(offers[0]?.cards[1]?.unavailableReason).toBeNull();
    const rejected = await (await caller()).claimRewardChoice({
      questId: QUEST,
      choiceId: choice.id,
      cardIds: ["ninjutsu"],
    });
    expect(rejected.success).toBe(false);
    expect(rejected.message).toContain("previous mastery rank");
    expect(await playerState()).toMatchObject({ money: 0, pending: choice });
    const pick = { questId: QUEST, choiceId: choice.id, cardIds: ["genjutsu"] };
    const accepted = await (await caller()).claimRewardChoice(pick);
    expect(accepted.success).toBe(true);
    expect(await playerState()).toMatchObject({ money: 200, pending: null });
    const player = await database.query.userData.findFirst({
      where: eq(userData.userId, PLAYER),
    });
    expect(player?.masteryRanks).toEqual({ genjutsuMastery: "ADEPT" });
    expect((await (await caller()).claimRewardChoice(pick)).success).toBe(false);
    expect(await playerState()).toMatchObject({ money: 200, pending: null });
  });

  for (const reversed of [false, true]) {
    it(`retains incompatible promotion picks and grants a compatible pair (${reversed ? "reversed" : "original"} order)`, async () => {
      const database = await getTestDatabase();
      const promotions: PendingRewardChoice["cards"] = [
        {
          id: "ninjutsu",
          field: "reward_package",
          amount: 1,
          rewards: ObjectiveReward.parse({
            reward_mastery_stat: "ninjutsuMastery",
            reward_mastery_rank: "ADEPT",
            reward_money: 100,
          }),
        },
        {
          id: "genjutsu",
          field: "reward_package",
          amount: 1,
          rewards: ObjectiveReward.parse({
            reward_mastery_stat: "genjutsuMastery",
            reward_mastery_rank: "ADEPT",
            reward_money: 200,
          }),
        },
      ];
      if (reversed) promotions.reverse();
      const ranks = {
        ninjutsuMastery: "NOVICE" as const,
        genjutsuMastery: "NOVICE" as const,
      };
      const choice: PendingRewardChoice = {
        id: "two-promotion-offer",
        pickCount: 2,
        cards: [
          ...promotions,
          { id: "reward_money", field: "reward_money", amount: 10 },
          { id: "reward_exp", field: "reward_exp", amount: 20 },
        ],
      };
      await database
        .update(userData)
        .set({ masteryRanks: ranks })
        .where(eq(userData.userId, PLAYER));
      await database
        .update(questHistory)
        .set({ pendingRewardChoice: choice })
        .where(eq(questHistory.userId, PLAYER));
      const offers = await (await caller()).getPendingRewardChoices();
      expect(offers[0]?.pickCount).toBe(2);
      expect(offers[0]?.cards.every((card) => card.unavailableReason === null)).toBe(
        true,
      );
      const rejected = await (await caller()).claimRewardChoice({
        questId: QUEST,
        choiceId: choice.id,
        cardIds: promotions.map((card) => card.id),
      });
      expect(rejected).toEqual({
        success: false,
        message: "Only one mastery promotion can be picked",
      });
      expect(await playerState()).toMatchObject({ money: 0, exp: 0, pending: choice });
      expect(
        (
          await database.query.userData.findFirst({
            where: eq(userData.userId, PLAYER),
          })
        )?.masteryRanks,
      ).toEqual(ranks);
      const selected = promotions[0]!;
      const pick = {
        questId: QUEST,
        choiceId: choice.id,
        cardIds: [selected.id, "reward_money"],
      };
      expect((await (await caller()).claimRewardChoice(pick)).success).toBe(true);
      const saved = await database.query.userData.findFirst({
        where: eq(userData.userId, PLAYER),
      });
      expect(saved?.masteryRanks).toEqual({
        ...ranks,
        [selected.rewards!.reward_mastery_stat!]: "ADEPT",
      });
      const money = selected.rewards!.reward_money + 10;
      expect(await playerState()).toMatchObject({ money, exp: 0, pending: null });
      expect((await (await caller()).claimRewardChoice(pick)).success).toBe(false);
      expect(await playerState()).toMatchObject({ money, exp: 0, pending: null });
    });
  }

  it("caps an already-pending two-promotion offer to one compatible pick", async () => {
    const database = await getTestDatabase();
    const choice: PendingRewardChoice = {
      id: "legacy-two-promotions",
      pickCount: 2,
      cards: [
        {
          id: "ninjutsu",
          field: "reward_package",
          amount: 1,
          rewards: ObjectiveReward.parse({
            reward_mastery_stat: "ninjutsuMastery",
            reward_mastery_rank: "ADEPT",
            reward_money: 100,
          }),
        },
        {
          id: "genjutsu",
          field: "reward_package",
          amount: 1,
          rewards: ObjectiveReward.parse({
            reward_mastery_stat: "genjutsuMastery",
            reward_mastery_rank: "ADEPT",
            reward_money: 200,
          }),
        },
      ],
    };
    await database
      .update(userData)
      .set({ masteryRanks: { ninjutsuMastery: "NOVICE", genjutsuMastery: "NOVICE" } })
      .where(eq(userData.userId, PLAYER));
    await database
      .update(questHistory)
      .set({ pendingRewardChoice: choice })
      .where(eq(questHistory.userId, PLAYER));
    const display = (await (await caller()).getPendingRewardChoices())[0]!;
    expect(display.pickCount).toBe(2);
    expect(requiredRewardPicks(display)).toBe(1);
    expect(
      (
        await (
          await caller()
        ).claimRewardChoice({
          questId: QUEST,
          choiceId: choice.id,
          cardIds: ["genjutsu"],
        })
      ).success,
    ).toBe(true);
    expect(await playerState()).toMatchObject({ money: 200, pending: null });
    expect(
      (await database.query.userData.findFirst({ where: eq(userData.userId, PLAYER) }))
        ?.masteryRanks,
    ).toEqual({ ninjutsuMastery: "NOVICE", genjutsuMastery: "ADEPT" });
  });

  describe("rewards the player already holds", () => {
    const BADGE = "choice-badge";
    const ownedOffer = (cards: PendingRewardChoice["cards"]): PendingRewardChoice => ({
      id: "offer-owned",
      pickCount: 1,
      cards,
    });
    const badgeCard = {
      id: `reward_badges:${BADGE}`,
      field: "reward_badges" as const,
      amount: 1,
      contentId: BADGE,
    };
    const storeOffer = async (choice: PendingRewardChoice) => {
      const database = await getTestDatabase();
      await database
        .update(questHistory)
        .set({ pendingRewardChoice: choice })
        .where(eq(questHistory.userId, PLAYER));
    };

    beforeEach(async () => {
      const database = await getTestDatabase();
      await database
        .insert(badge)
        .values({ id: BADGE, name: "Owned Badge", image: "", description: "" });
      await database.insert(userBadge).values({ userId: PLAYER, badgeId: BADGE });
    });

    it("shows an owned card as unavailable and refuses it without consuming the offer", async () => {
      const choice = ownedOffer([
        { id: "reward_money", field: "reward_money", amount: 500 },
        badgeCard,
      ]);
      await storeOffer(choice);

      const [listed] = await (await caller()).getPendingRewardChoices();
      expect(listed?.cards.map((card) => card.unavailableReason)).toEqual([
        null,
        "Already owned",
      ]);

      const refused = await (await caller()).claimRewardChoice({
        questId: QUEST,
        choiceId: choice.id,
        cardIds: [badgeCard.id],
      });
      expect(refused.success).toBe(false);
      expect(await playerState()).toMatchObject({ money: 0, pending: choice });

      const claimed = await (await caller()).claimRewardChoice({
        questId: QUEST,
        choiceId: choice.id,
        cardIds: ["reward_money"],
      });
      expect(claimed.success).toBe(true);
      expect(await playerState()).toMatchObject({ money: 500, pending: null });
    });

    it("clears an offer on which nothing can be granted any more", async () => {
      await storeOffer(ownedOffer([badgeCard]));

      const result = await (await caller()).claimRewardChoice({
        questId: QUEST,
        choiceId: "offer-owned",
        cardIds: [],
      });
      expect(result.success).toBe(true);
      expect(await playerState()).toMatchObject({ money: 0, pending: null });
    });

    it("refuses a second sage mode and keeps the offer", async () => {
      const sageCard = (id: string) => ({
        id: `reward_sage_modes:${id}`,
        field: "reward_sage_modes" as const,
        amount: 1,
        contentId: id,
      });
      const choice: PendingRewardChoice = {
        id: "offer-sage",
        pickCount: 2,
        cards: [
          { id: "reward_money", field: "reward_money", amount: 500 },
          sageCard("toad"),
          sageCard("snake"),
        ],
      };
      await storeOffer(choice);

      const result = await (await caller()).claimRewardChoice({
        questId: QUEST,
        choiceId: choice.id,
        cardIds: ["reward_sage_modes:toad", "reward_sage_modes:snake"],
      });
      expect(result).toEqual({
        success: false,
        message: "Only one sage mode can be picked",
      });
      expect(await playerState()).toMatchObject({ pending: choice });
    });
  });
});
