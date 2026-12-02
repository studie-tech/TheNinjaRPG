import { expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/mysql-proxy";
import type { BattleAction } from "@/drizzle/schema";
import {
  insertBattleActionForCreateAction,
  selectMpvpBattleQueueForCreateAction,
} from "@/queries/combat";
import type { DrizzleClient } from "@/server/db";

it("serializes guarded clan action recordings in BattleAction column order", () => {
  const client = drizzle(async () => ({ rows: [] })) as unknown as DrizzleClient;
  const entry: BattleAction = {
    id: "action",
    battleId: "clan-fight",
    battleVersion: 1,
    battleRound: 1,
    actionId: "wait",
    userId: "hero",
    createdAt: new Date(),
    updatedAt: new Date(),
    description: "Wait",
    appliedEffects: [],
    replay: {
      format: 2,
      kind: "step",
      previousVersion: -1,
      fields: { activeUserId: "foe" },
      users: { hero: { set: { curHealth: 12 } } },
    },
  };
  const selection = selectMpvpBattleQueueForCreateAction(client, entry, {
    id: entry.battleId,
  });
  const query = insertBattleActionForCreateAction(client, [selection]).toSQL();
  expect(query.sql).toContain("`description`, `appliedEffects`, `replay`) select");
  expect(query.params).toContain(JSON.stringify(entry.replay));
});
