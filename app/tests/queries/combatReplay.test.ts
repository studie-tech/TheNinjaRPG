import { expect, it } from "bun:test";
import { drizzle } from "drizzle-orm/mysql-proxy";
import { type BattleAction, battleAction } from "@/drizzle/schema";
import {
  insertBattleActionForCreateAction,
  listBattleReplay,
  selectMpvpBattleQueueForCreateAction,
  updateBattleForUpdateBattleState,
} from "@/queries/combat";
import type { DrizzleClient } from "@/server/db";
import { makeCompleteBattle } from "../setup/combat";

it("bounds replay tail reads by battle and exclusive version in chronological index order", () => {
  const client = drizzle(async () => ({ rows: [] }), {
    schema: { battleAction },
  }) as unknown as DrizzleClient;
  const query = listBattleReplay(client, "recording", 203).toSQL();
  expect(query.sql).toContain("`BattleAction`.`battleId` = ?");
  expect(query.sql).toContain("`BattleAction`.`battleVersion` > ?");
  expect(query.sql).toContain(
    "order by `BattleAction`.`battleVersion` asc, `BattleAction`.`battleRound` asc limit ?",
  );
  expect(query.params).toEqual([false, false, "recording", 203, 101]);
  expect(query.sql).toContain("left join `Jutsu`");
  expect(query.sql).toContain("left join `Item`");
  expect(query.sql).toContain("`Jutsu`.`hidden` = ?");
  expect(query.sql).toContain("`Item`.`hidden` = ?");
});

it("persists the replay capture clock with the version-guarded turn update", () => {
  const client = drizzle(async () => ({ rows: [] })) as unknown as DrizzleClient;
  const capturedAt = Date.now();
  const battle = makeCompleteBattle({
    version: 3,
    createdAt: new Date(),
    updatedAt: new Date(),
    roundStartAt: new Date(),
    activeUserId: "hero",
    extraState: { replayVersion: 2, replayCapturedAt: capturedAt },
  });
  const query = updateBattleForUpdateBattleState(client, battle, 2).toSQL();
  expect(query.sql).toContain("JSON_SET(`Battle`.`extraState`");
  expect(query.sql).toContain("`Battle`.`version` = ?");
  expect(query.params).toContain("$.replayVersion");
  expect(query.params).toContain("$.replayCapturedAt");
  expect(query.params).toContain(JSON.stringify(capturedAt));
});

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
