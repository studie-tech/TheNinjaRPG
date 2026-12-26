import type { CompleteBattle } from "@/libs/combat/types";
import { makeBattleUser, makeCompleteBattle } from "./combat";

/** Terminal raid snapshot shared by battle claim and Cypher Hunt payout tests. */
export const cypherRaid = (
  id: string,
  userId: string,
  cypherBoss: NonNullable<CompleteBattle["extraState"]["cypherBoss"]>,
  damageDealt: number,
) => {
  const remaining = Math.max(0, cypherBoss.initialBossHp - damageDealt);
  return makeCompleteBattle({
    id,
    version: 0,
    background: "default",
    battleType: "RAID",
    usersState: [
      makeBattleUser(userId, {
        direction: "left",
        isAi: false,
        damageDealt,
        curHealth: remaining ? 0 : 100,
      }),
      makeBattleUser("cypher-boss", {
        direction: "right",
        isAi: true,
        curHealth: remaining,
        maxHealth: cypherBoss.initialBossHp,
      }),
    ],
    extraState: { cypherBoss },
  });
};
