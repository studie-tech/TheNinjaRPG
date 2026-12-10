import {
  MODERATION_BATTLE_ACTION_LIMIT,
  MODERATION_CONTEXT_TEXT_LIMIT,
  MODERATION_TEXT_LIMIT,
} from "@/drizzle/constants";
import type { BattleEvidence } from "@/libs/moderation/evidence";
import {
  listBattleActionsForModeration,
  listBattleHistoryForModeration,
} from "@/queries/moderator";
import type { DrizzleClient } from "@/server/db";
import { htmlToModerationText } from "@/utils/sanitize";

/** Snapshot retained battle narration and outcomes before asynchronous model work begins. */
export const loadBattleModerationEvidence = async (
  client: DrizzleClient,
  battleId: string,
): Promise<BattleEvidence> => {
  const [rows, history] = await Promise.all([
    listBattleActionsForModeration(client, battleId),
    listBattleHistoryForModeration(client, battleId),
  ]);
  let budget = MODERATION_CONTEXT_TEXT_LIMIT;
  let truncated =
    rows.length > MODERATION_BATTLE_ACTION_LIMIT ||
    history.length > MODERATION_BATTLE_ACTION_LIMIT;
  const actions = rows
    .slice(0, MODERATION_BATTLE_ACTION_LIMIT)
    .map((row) => {
      const text = htmlToModerationText(row.description);
      const description = text.slice(
        0,
        Math.max(0, Math.min(budget, MODERATION_TEXT_LIMIT)),
      );
      budget -= description.length;
      truncated ||= description.length < text.length;
      return {
        id: row.id,
        actorId: row.userId,
        at: row.createdAt.toISOString(),
        round: row.round,
        version: row.version,
        actionId: row.actionId,
        description,
      };
    })
    .reverse();
  return {
    battleId,
    actions,
    truncated,
    history: history.slice(0, MODERATION_BATTLE_ACTION_LIMIT).map((entry) => ({
      attackerId: entry.attackedId,
      defenderId: entry.defenderId,
      type: entry.battleType,
      attackerOutcome: entry.attackerOutcome,
      defenderOutcome: entry.defenderOutcome,
    })),
  };
};
