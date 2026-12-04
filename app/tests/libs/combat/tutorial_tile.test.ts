import { describe, expect, it } from "bun:test";
import { availableUserActions } from "@/libs/combat/actions";
import { getTutorialCombatTile } from "@/libs/combat/tutorialTile";
import type { ReturnedBattle } from "@/libs/combat/types";
import { getBattleGrid } from "@/libs/combat/util";
import { oddQHexDistance } from "@/libs/hexgrid";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";

const fight = () => {
  const student = makeBattleUser("student", {
    longitude: 1,
    latitude: 2,
    direction: "left",
    actionPoints: 100,
  });
  const double = makeBattleUser("double", {
    longitude: 6,
    latitude: 2,
    direction: "right",
  });
  const battle = makeCompleteBattle({
    width: 8,
    height: 5,
    usersState: [student, double],
    createdAt: new Date(0),
    updatedAt: new Date(0),
    roundStartAt: new Date(),
    activeUserId: "student",
    round: 1,
  }) as ReturnedBattle;
  const actions = availableUserActions(battle, "student");
  const tileFor = (reason: "attack" | "move" | "end") =>
    getTutorialCombatTile({
      battle,
      userId: "student",
      reason,
      action: actions.find((action) => action.id === "move"),
      actions,
      grid: getBattleGrid(20, battle),
      timeDiff: 0,
    });
  return { tileFor };
};

describe("the tile a guided combat turn marks", () => {
  it("is the player's own tile for ending the turn and the opponent's for an attack", () => {
    const { tileFor } = fight();
    expect(tileFor("end")).toEqual({ col: 1, row: 2 });
    expect(tileFor("attack")).toEqual({ col: 6, row: 2 });
  });

  it("is a reachable tile that brings the player as close to the opponent as a move can", () => {
    const { tileFor } = fight();
    const tile = tileFor("move");
    expect(tile).not.toBeNull();
    const before = oddQHexDistance(1, 2, 6, 2);
    const after = oddQHexDistance(tile!.col, tile!.row, 6, 2);
    expect(after).toBeLessThan(before);
    expect(tile).not.toEqual({ col: 6, row: 2 });
  });
});
