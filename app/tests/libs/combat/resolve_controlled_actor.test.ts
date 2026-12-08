import { describe, expect, it } from "bun:test";
import { resolveControlledActorId } from "@/libs/combat/turn";
import type { BattleUserState, ReturnedBattle } from "@/libs/combat/types";
import { makeBattleUser, makeEffect } from "../../setup/combat";

// isAi matters here: resolveControlledActorId projects getTurnControl, and a
// summon is isAi=true, so it only reaches the human action set when isPiloted
// is also true. That is the whole point of routing through one predicate.
const mk = (
  userId: string,
  controllerId: string,
  over: Partial<BattleUserState> = {},
) => makeBattleUser(userId, { controllerId, ...over });

const battle = (activeUserId: string | null, usersState: BattleUserState[]) =>
  ({ activeUserId, usersState }) as unknown as Pick<
    ReturnedBattle,
    "activeUserId" | "usersState"
  >;

describe("resolveControlledActorId", () => {
  const me = "p1";
  const self = mk("p1", "p1");
  const mySummon = mk("s1", "p1", { isAi: true, isSummon: true, isPiloted: true });
  const myAiSummon = mk("s2", "p1", { isAi: true, isSummon: true, isPiloted: false });
  const otherSummon = mk("s3", "p2", { isAi: true, isSummon: true, isPiloted: true });

  it("returns my id on my own turn", () => {
    expect(resolveControlledActorId(battle("p1", [self, mySummon]), me)).toBe("p1");
  });

  it("returns my piloted summon's id on its turn", () => {
    expect(resolveControlledActorId(battle("s1", [self, mySummon]), me)).toBe("s1");
  });

  it("returns my id when my non-piloted summon is the active actor", () => {
    expect(resolveControlledActorId(battle("s2", [self, myAiSummon]), me)).toBe("p1");
  });

  it("returns my id when another player's piloted summon is active", () => {
    expect(resolveControlledActorId(battle("s3", [self, otherSummon]), me)).toBe("p1");
  });

  it("returns my id when the active actor is not in usersState", () => {
    expect(resolveControlledActorId(battle("ghost", [self]), me)).toBe("p1");
  });

  it("returns my id when the battle is missing", () => {
    expect(resolveControlledActorId(undefined, me)).toBe("p1");
    expect(resolveControlledActorId(null, me)).toBe("p1");
  });

  it("returns undefined when there is no session user", () => {
    expect(resolveControlledActorId(battle("s1", [self, mySummon]), undefined)).toBe(
      undefined,
    );
  });

  it("returns the puppeted opponent's id on their puppet phase and reverts once finished", () => {
    const foe = mk("foe1", "foe1", { direction: "right" });
    const activePuppet = makeEffect(
      "puppet",
      { power: 100, apControl: 50, rounds: 2 },
      {
        creatorId: "p1",
        targetId: "foe1",
        createdRound: 1,
        isNew: false,
        castThisRound: false,
      },
    );
    const activeBattle = {
      activeUserId: "foe1",
      usersState: [self, foe],
      usersEffects: [activePuppet],
      round: 2,
    } as unknown as ReturnedBattle;
    expect(resolveControlledActorId(activeBattle, me)).toBe("foe1");
    expect(resolveControlledActorId(activeBattle, "foe1")).toBe("foe1");

    const finishedPuppet = {
      ...activePuppet,
      puppetState: { round: 2, remainingAp: 0, finished: true },
    };
    const afterPuppet = {
      ...activeBattle,
      usersEffects: [finishedPuppet],
    } as unknown as ReturnedBattle;
    expect(resolveControlledActorId(afterPuppet, me)).toBe("p1");
  });
});
