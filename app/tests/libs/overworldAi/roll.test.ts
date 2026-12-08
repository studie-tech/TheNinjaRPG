import { describe, expect, it } from "bun:test";
import {
  emptyQuestGiverMessage,
  isPlacementShownToViewer,
  isUnpublishedQuestGiver,
  pickWeightedQuest,
} from "@/libs/overworldAi";

const pool = [
  { questId: "a", chance: 50 },
  { questId: "b", chance: 20 },
  { questId: "c", chance: 10 },
];
describe("pickWeightedQuest (absolute, sum<=100, remainder=nothing)", () => {
  it("r in first band → a", () => expect(pickWeightedQuest(pool, 0)).toBe("a"));
  it("r at band edge → next", () => expect(pickWeightedQuest(pool, 50)).toBe("b"));
  it("r in third band → c", () => expect(pickWeightedQuest(pool, 70)).toBe("c"));
  it("r past summed chance (80) → nothing", () =>
    expect(pickWeightedQuest(pool, 85)).toBeNull());
  it("empty pool → nothing", () => expect(pickWeightedQuest([], 0)).toBeNull());
});

const giver = (
  pool: ({ hidden: boolean } | null)[],
  interactionType: "FRIENDLY" | "HOSTILE" | "AMBIENT" = "FRIENDLY",
) => ({
  id: "tree",
  interactionType,
  questPool: pool.map((quest) => ({ quest })),
});
const player = {
  canPlayHiddenQuests: false,
  inQuestParty: false,
  boundPlacementIds: new Set<string>(),
};

describe("isUnpublishedQuestGiver", () => {
  it("a friendly NPC whose every pool quest is hidden is unpublished", () =>
    expect(isUnpublishedQuestGiver(giver([{ hidden: true }, { hidden: true }]))).toBe(
      true,
    ));
  it("a deleted pool quest counts as unpublished", () =>
    expect(isUnpublishedQuestGiver(giver([{ hidden: true }, null]))).toBe(true));
  it("one published quest makes the NPC live", () =>
    expect(isUnpublishedQuestGiver(giver([{ hidden: true }, { hidden: false }]))).toBe(
      false,
    ));
  it("an empty pool is not a pending quest giver (dialog/delivery NPCs)", () =>
    expect(isUnpublishedQuestGiver(giver([]))).toBe(false));
  it("hostile NPCs still fight whatever their pool holds", () =>
    expect(isUnpublishedQuestGiver(giver([{ hidden: true }], "HOSTILE"))).toBe(false));
});

describe("isPlacementShownToViewer", () => {
  const pending = giver([{ hidden: true }]);
  it("hides an unpublished quest giver from players", () =>
    expect(isPlacementShownToViewer(pending, player)).toBe(false));
  it("shows it to staff who can play hidden quests", () =>
    expect(
      isPlacementShownToViewer(pending, { ...player, canPlayHiddenQuests: true }),
    ).toBe(true));
  it("keeps it for a player whose active quest points at it", () =>
    expect(
      isPlacementShownToViewer(pending, {
        ...player,
        boundPlacementIds: new Set(["tree"]),
      }),
    ).toBe(true));
  it("keeps it for a quest-team member, whose helper attempt the sector read cannot see", () =>
    expect(isPlacementShownToViewer(pending, { ...player, inQuestParty: true })).toBe(
      true,
    ));
  it("shows a quest giver once a pool quest is published", () =>
    expect(
      isPlacementShownToViewer(giver([{ hidden: true }, { hidden: false }]), player),
    ).toBe(true));
});

describe("emptyQuestGiverMessage", () => {
  it("tells players an unpublished quest giver has nothing yet", () =>
    expect(
      emptyQuestGiverMessage({
        ...giver([{ hidden: true }]),
        npcName: "White Christmas Tree",
        canPlayHiddenQuests: false,
      }),
    ).toBe("White Christmas Tree has nothing for you yet. Check back later."));
  it("keeps the eligibility message when published quests exist", () =>
    expect(
      emptyQuestGiverMessage({
        ...giver([{ hidden: false }]),
        npcName: "White Christmas Tree",
        canPlayHiddenQuests: false,
      }),
    ).toBe("The NPC has nothing available for you right now."));
  it("keeps the eligibility message for staff, who can take hidden quests", () =>
    expect(
      emptyQuestGiverMessage({
        ...giver([{ hidden: true }]),
        npcName: "White Christmas Tree",
        canPlayHiddenQuests: true,
      }),
    ).toBe("The NPC has nothing available for you right now."));
});
