import type { Grid } from "honeycomb-grid";
import { combatFootprintRadius, combatFootprintTiles } from "@/libs/combat/footprint";
import { validateActionTarget } from "@/libs/combat/targetValidation";
import type {
  CombatAction,
  ReturnedBattle,
  ReturnedUserState,
} from "@/libs/combat/types";
import { getPossibleActionTiles, type TerrainHex } from "@/libs/hexgrid";
import { hoveredCombatant } from "@/libs/rendering/combatHover";
import type { TerrainTint } from "@/libs/rendering/primitives/terrain";

/** One snapshot produces complete targeting colors, including restored and newly added tiles. */
export const combatHighlightPlan = (info: {
  grid: Grid<TerrainHex>;
  battle: ReturnedBattle;
  user?: ReturnedUserState;
  action?: CombatAction;
  actions: CombatAction[];
  hovered: TerrainHex | null;
  canUse: boolean;
  timeDiff: number;
  targetTiles?: TerrainHex[];
  sessionUserId?: string;
}) => {
  const tints = new Map<string, TerrainTint>(),
    edges: { tile: TerrainHex; color: number }[] = [];
  const { user, grid, battle, action, hovered, canUse } = info;
  if (info.targetTiles) {
    for (const tile of info.targetTiles)
      tints.set(`${tile.col},${tile.row}`, { color: "#ff3232", strength: 0.8 });
    return { tints, edges, valid: false };
  }
  const hoveredUser =
    hovered && hoveredCombatant(battle.usersState, hovered.col, hovered.row);
  if (hoveredUser && combatFootprintRadius(hoveredUser) > 0)
    for (const coordinate of combatFootprintTiles(hoveredUser)) {
      const tile = grid.getHex(coordinate);
      if (tile) {
        tints.set(`${tile.col},${tile.row}`, { color: "#fbbf24", strength: 0.4 });
        edges.push({ tile, color: 0xfbbf24 });
      }
    }
  const origin = user && grid.getHex({ col: user.longitude, row: user.latitude });
  if (canUse && origin)
    for (const tile of getPossibleActionTiles(
      action,
      origin,
      grid,
      combatFootprintRadius(user),
    ) ?? []) {
      tints.set(`${tile.col},${tile.row}`, { color: "#505050", strength: 0.7 });
      edges.push({ tile, color: 0x64b4ff });
    }
  let valid = false;
  if (canUse && user && hovered && action) {
    const result = validateActionTarget({
      user,
      battle,
      action,
      target: hovered,
      grid,
      timeDiff: info.timeDiff,
      precomputedUserId: user.userId,
      precomputedActions: info.actions,
      sessionUserId: info.sessionUserId,
    });
    valid = result.isValid;
    for (const tile of result.greenTiles ?? []) {
      const move =
        action.effects.some((effect) => effect.type === "move") && tile === hovered;
      tints.set(`${tile.col},${tile.row}`, {
        color: move ? "#0096ff" : "#00ff64",
        strength: 0.8,
      });
      edges.push({ tile, color: move ? 0x0096ff : 0x00ff64 });
    }
    for (const tile of result.redTiles ?? []) {
      tints.set(`${tile.col},${tile.row}`, { color: "#ff3232", strength: 0.2 });
      edges.push({ tile, color: 0xff5050 });
    }
  }
  return { tints, edges, valid };
};
