import { describe, expect, it } from "bun:test";
import {
  QUEST_DUEL_DEFAULTS,
  questDuelCompletes,
  questDuelMercy,
  questDuelSettings,
} from "@/libs/kessen/questDuel";
import { WinKessenChallenge } from "@/validators/objectives";

describe("questDuelMercy", () => {
  it("starts once the day's losses reach the objective's count", () => {
    expect(questDuelMercy(2, 3)).toBe(false);
    expect(questDuelMercy(3, 3)).toBe(true);
    expect(questDuelMercy(7, 3)).toBe(true);
  });

  it("never starts for an objective without the rule", () => {
    expect(questDuelMercy(50, 0)).toBe(false);
  });
});

describe("questDuelCompletes", () => {
  const rounds = (...winners: (number | null)[]) =>
    winners.map((winner) => ({ winner }));

  it("completes on a win, with or without the mercy rule", () => {
    expect(questDuelCompletes({ winner: 0, rounds: rounds(0, 0), mercy: false })).toBe(
      true,
    );
    expect(
      questDuelCompletes({ winner: 0, rounds: rounds(1, 0, 0), mercy: true }),
    ).toBe(true);
  });

  it("completes a loss that took a round only under the mercy rule", () => {
    const lost = rounds(0, 1, 1);
    expect(questDuelCompletes({ winner: 1, rounds: lost, mercy: false })).toBe(false);
    expect(questDuelCompletes({ winner: 1, rounds: lost, mercy: true })).toBe(true);
  });

  it("leaves a loss or draw without a round taken open", () => {
    expect(questDuelCompletes({ winner: 1, rounds: rounds(1, 1), mercy: true })).toBe(
      false,
    );
    expect(
      questDuelCompletes({ winner: null, rounds: rounds(null, null), mercy: true }),
    ).toBe(false);
  });
});

describe("questDuelSettings", () => {
  it("gives objectives stored without the settings the schema's defaults", () => {
    const parsed = WinKessenChallenge.parse({ id: "o", task: "win_kessen_challenge" });
    expect(questDuelSettings({})).toEqual(QUEST_DUEL_DEFAULTS);
    expect(questDuelSettings({})).toEqual({
      deckShare: parsed.deckShare,
      mercyLosses: parsed.mercyLosses,
    });
  });

  it("keeps settings an objective stores, including 0", () => {
    expect(questDuelSettings({ deckShare: 0, mercyLosses: 0 })).toEqual({
      deckShare: 0,
      mercyLosses: 0,
    });
  });
});
