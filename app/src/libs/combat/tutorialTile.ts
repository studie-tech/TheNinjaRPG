import type { Grid } from "honeycomb-grid";
import { combatFootprintRadius, combatFootprintTiles } from "@/libs/combat/footprint";
import { stillInBattle } from "@/libs/combat/inBattle";
import { lessonJumpDistance } from "@/libs/combat/lessonActions";
import { areBattleAllies } from "@/libs/combat/participants";
import { validateActionTarget } from "@/libs/combat/targetValidation";
import type { CombatAction, ReturnedBattle } from "@/libs/combat/types";
import {
  getPossibleActionTiles,
  oddQHexDistance,
  type TerrainHex,
} from "@/libs/hexgrid";

/**
 * The tile a combat lesson asks the player to tap: their own for ending the turn, the
 * nearest opponent's for an attack, and for a move the reachable tile closest to that
 * opponent, nearest the player where several are as close. Null when there is none.
 */
export const getTutorialCombatTile = (info: {
  battle: ReturnedBattle;
  userId: string;
  reason: "attack" | "move" | "end" | "retreat";
  action: CombatAction | undefined;
  actions: CombatAction[];
  grid: Grid<TerrainHex>;
  timeDiff: number;
}): { col: number; row: number } | null => {
  const { battle, userId, reason, action, grid } = info;
  const user = battle.usersState.find((entry) => entry.userId === userId);
  if (!user) return null;
  const self = { col: user.longitude, row: user.latitude };
  if (reason === "end") return self;
  const distance = (a: { col: number; row: number }, b: { col: number; row: number }) =>
    oddQHexDistance(a.col, a.row, b.col, b.row);
  const enemy = battle.usersState
    .filter((entry) => !areBattleAllies(entry, user) && stillInBattle(entry))
    .flatMap(combatFootprintTiles)
    .sort((a, b) => distance(self, a) - distance(self, b))[0];
  if (!enemy) return null;
  if (reason === "attack") return enemy;
  const origin = grid.getHex(self);
  const lesson = battle.extraState.combatLesson;
  const jumpDistance =
    lesson && action?.id === "replacementTechnique"
      ? lessonJumpDistance(lesson)
      : undefined;
  const reachable = [
    ...(getPossibleActionTiles(action, origin, grid, combatFootprintRadius(user)) ??
      []),
  ].filter(
    (tile) =>
      (jumpDistance === undefined || distance(tile, enemy) === jumpDistance) &&
      validateActionTarget({
        user,
        battle,
        action,
        target: tile,
        grid,
        timeDiff: info.timeDiff,
        precomputedUserId: user.userId,
        precomputedActions: info.actions,
      }).isValid,
  );
  const [best] = reachable.sort(
    (a, b) =>
      (reason === "retreat" ? -1 : 1) * (distance(a, enemy) - distance(b, enemy)) ||
      // Prefer a retreat in the same column so the target stays clear of the field edge.
      (reason === "retreat"
        ? Math.abs(a.col - self.col) - Math.abs(b.col - self.col)
        : 0) ||
      distance(a, self) - distance(b, self),
  );
  return best ? { col: best.col, row: best.row } : null;
};
