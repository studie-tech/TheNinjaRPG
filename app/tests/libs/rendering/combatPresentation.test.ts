import { describe, expect, it } from "bun:test";
import {
  buildPlaybackFrames,
  createCombatPlaybackRecorder,
} from "@/libs/combat/playback";
import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";
import {
  combatKnockouts,
  combatStrikeAnnouncement,
} from "@/libs/rendering/combatPresentation";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";

const fighter = (overrides: Partial<ReturnedUserState> = {}) =>
  ({
    userId: "fighter",
    username: "ANBU Member",
    curHealth: 100,
    direction: "left",
    ...overrides,
  }) as ReturnedUserState;
const battle = (user = fighter(), id = "battle") =>
  ({ id, round: 4, usersState: [user] }) as ReturnedBattle;
const strike = { id: "cue", animation: "slash", longitude: 0, latitude: 0 } as const;
const frame = (
  user = fighter({ spriteAction: strike }),
  cueId: string = strike.id,
) => ({
  actorId: user.userId,
  cueId,
  windup: battle(user),
});

describe("combat presentation cues", () => {
  it("announces the public identity and animation without requiring action metadata", () => {
    expect(combatStrikeAnnouncement(frame())).toEqual({
      kind: "strike",
      name: "ANBU Member",
      detail: "Slash",
      side: "left",
      context: "Round 4",
    });
  });

  it("names a live action from its own public record, with its type, round and AP cost", () => {
    // The action ended round 3, so the frame already shows round 4.
    const action = {
      name: "Chidori",
      image: "chidori.png",
      type: "jutsu",
      apCost: 60,
    };
    expect(
      combatStrikeAnnouncement({
        ...frame(fighter({ spriteAction: { ...strike, animation: "spellcast" } })),
        action,
        round: 3,
      } as never),
    ).toEqual({
      kind: "strike",
      name: "ANBU Member",
      detail: "Chidori",
      side: "left",
      context: "Jutsu · Round 3 · 60 AP",
    });
    // A hidden actor never discloses its action, whatever the frame carries.
    expect(
      combatStrikeAnnouncement({
        ...frame(fighter({ spriteAction: strike, hidden: true })),
        action,
        round: 3,
      } as never),
    ).toBeUndefined();
  });

  it("keeps a hidden round-ending action's performed round without disclosing its details", () => {
    const before = makeCompleteBattle({
      round: 3,
      usersState: [makeBattleUser("fighter", { username: "ANBU Member" })],
    });
    const recorder = createCombatPlaybackRecorder(before);
    const after = structuredClone(before);
    after.round = 4;
    after.version += 1;
    after.usersState[0]!.spriteAction = { ...strike, animation: "spellcast" };
    // Hidden actions supply no public metadata, but their performed round is public.
    recorder.record(after, before.version, "fighter", [], undefined, before.round);
    const next = { ...after, playback: recorder.steps } as unknown as ReturnedBattle;
    const [played] = buildPlaybackFrames(before as unknown as ReturnedBattle, next);
    expect(recorder.steps[0]?.action).toBeUndefined();
    expect(played?.action).toBeUndefined();
    expect(combatStrikeAnnouncement(played!)?.context).toBe("Round 3");
    expect(combatStrikeAnnouncement(played!)?.detail).toBe("Casting");
  });

  it("uses the recorded move, round, AP and tile only for its matching public actor and cue", () => {
    const performed = {
      actorId: "fighter",
      cueId: strike.id,
      name: "Dragon King's Impact",
      round: 7,
      type: "jutsu",
      apCost: 40,
      target: "E5",
    };
    expect(combatStrikeAnnouncement(frame(), performed)).toEqual({
      kind: "strike",
      name: "ANBU Member",
      detail: "Dragon King's Impact",
      side: "left",
      context: "Jutsu · Round 7 · 40 AP · Target E5",
    });
    for (const mismatch of [{ actorId: "other" }, { cueId: "queued-cue" }]) {
      expect(
        combatStrikeAnnouncement(frame(), { ...performed, ...mismatch })?.detail,
      ).toBe("Slash");
    }
    expect(
      combatStrikeAnnouncement(
        frame(fighter({ spriteAction: strike, hidden: true })),
        performed,
      ),
    ).toBeUndefined();
    expect(
      combatStrikeAnnouncement(frame(), { ...performed, apCost: undefined })?.context,
    ).toBe("Jutsu · Round 7 · Target E5");
  });

  it("does not announce an idle or walking fighter, or a frame for another cue", () => {
    for (const animation of ["idle", "walk"] as const)
      expect(
        combatStrikeAnnouncement(
          frame(fighter({ spriteAction: { ...strike, animation } })),
        ),
      ).toBeUndefined();
    expect(combatStrikeAnnouncement(frame(undefined, "stale"))).toBeUndefined();
  });

  it("announces a knockout only when health crosses zero", () => {
    const defeated = battle(fighter({ curHealth: 0, spriteAction: strike }));
    expect(combatKnockouts(battle(), defeated)).toEqual([
      { kind: "knockout", name: "ANBU Member", detail: "K.O.", side: "left" },
    ]);
    expect(combatKnockouts(defeated, structuredClone(defeated))).toEqual([]);
  });

  it("keeps summon losses local and does not call fleeing or a boss's next form a knockout", () => {
    for (const overrides of [
      { risesAgain: true },
      { fledBattle: true },
      { isSummon: true },
    ])
      expect(
        combatKnockouts(battle(), battle(fighter({ curHealth: 0, ...overrides }))),
      ).toEqual([]);
  });

  it("does not announce hidden fighters", () => {
    expect(
      combatKnockouts(battle(), battle(fighter({ hidden: true, curHealth: 0 }))),
    ).toEqual([]);
  });

  it("does not announce existing deaths when loading another battle or a new fighter", () => {
    expect(
      combatKnockouts(battle(), battle(fighter({ curHealth: 0 }), "other")),
    ).toEqual([]);
    expect(
      combatKnockouts(battle(), battle(fighter({ userId: "new", curHealth: 0 }))),
    ).toEqual([]);
  });
});
