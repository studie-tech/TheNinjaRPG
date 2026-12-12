import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { DOMAdapter, Text } from "pixi.js";
import {
  buildPlaybackFrames,
  createCombatPlaybackRecorder,
} from "@/libs/combat/playback";
import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";
import {
  combatKnockouts,
  combatStrikeAnnouncement,
  STRIKE_ANNOUNCEMENT_LEAD_MS,
} from "@/libs/rendering/combatPresentation";
import { createCombatPresentation } from "@/libs/rendering/scenes/combatPresentation";
import { makeBattleUser, makeCompleteBattle } from "../../setup/combat";

beforeEach(() => {
  vi.spyOn(DOMAdapter.get(), "getCanvasRenderingContext2D").mockReturnValue(
    function canvasContext() {} as never,
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    () =>
      ({
        measureText: (text: string) => ({
          width: text.length * 8,
          actualBoundingBoxAscent: 16,
          actualBoundingBoxDescent: 4,
          fontBoundingBoxAscent: 16,
          fontBoundingBoxDescent: 4,
        }),
      }) as never,
  );
});
afterEach(() => vi.restoreAllMocks());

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

  it("fits long move names to two readable lines on phone fields and retains the cue long enough to read", () => {
    const presentation = createCombatPresentation();
    presentation.show(
      [
        {
          kind: "strike",
          name: "A fighter with a very long public name",
          detail:
            "A recorded technique with a very long name that needs more than two lines to display",
          context: "Jutsu · Round 4 · 40 AP · Target E5",
          side: "left",
        },
      ],
      0,
    );
    presentation.animate(500, false, 280, 190, 42);
    const labels = presentation.container.children.filter(
      (child): child is Text => child instanceof Text,
    );
    const [actor, action, , context] = labels;
    expect(action?.text.endsWith("…")).toBe(true);
    expect(action!.height).toBeLessThanOrEqual(46 * 0.85);
    expect(actor!.width + actor!.x).toBeLessThan(280);
    expect(actor!.y).toBeGreaterThanOrEqual(42);
    expect(context!.width + context!.x).toBeLessThan(280);
    expect(context!.scale.x).toBeGreaterThanOrEqual(1);
    expect(presentation.container.eventMode).toBe("none");
    // The ribbon outlasts its lead only by its fade, so the animation plays unobstructed.
    presentation.animate(STRIKE_ANNOUNCEMENT_LEAD_MS, false, 280, 190);
    expect(presentation.isPlaying()).toBe(true);
    expect(presentation.container.alpha).toBeGreaterThan(0.5);
    presentation.animate(STRIKE_ANNOUNCEMENT_LEAD_MS + 150, false, 280, 190);
    expect(presentation.isPlaying()).toBe(false);
    presentation.dispose();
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

  it("keeps a knockout through subsequent strikes, then releases the result hold", () => {
    const presentation = createCombatPresentation();
    presentation.show(
      combatKnockouts(battle(), battle(fighter({ curHealth: 0 }))),
      100,
    );
    presentation.show([combatStrikeAnnouncement(frame())!], 200);
    expect(presentation.isFinishing()).toBe(true);
    // Expiration does not require the text or its textures to have rendered.
    presentation.animate(1500, false, 650, 400);
    expect(presentation.isFinishing()).toBe(false);
    expect(presentation.container.visible).toBe(false);
    presentation.dispose();
    presentation.dispose();
  });

  it("releases a knockout when the scene catches up offscreen", () => {
    const presentation = createCombatPresentation();
    presentation.show(combatKnockouts(battle(), battle(fighter({ curHealth: 0 }))), 0);
    presentation.clear();
    expect(presentation.isFinishing()).toBe(false);
    expect(presentation.isPlaying()).toBe(false);
    presentation.dispose();
  });

  it("replaces a knockout with a later defeat and gives it its full lifetime", () => {
    const presentation = createCombatPresentation();
    presentation.show(
      [{ kind: "knockout", name: "First", detail: "K.O.", side: "left" }],
      100,
    );
    presentation.show(
      [{ kind: "knockout", name: "Second", detail: "K.O.", side: "right" }],
      600,
    );
    const title = presentation.container.children[1] as { text?: string };
    expect(title.text).toBe("Second");
    presentation.show(
      [{ kind: "strike", name: "Blocked", detail: "Strike", side: "left" }],
      1500,
    );
    expect(title.text).toBe("Second");
    expect(presentation.isFinishing()).toBe(true);
    presentation.animate(2000, false, 650, 400);
    expect(presentation.isFinishing()).toBe(false);
    presentation.dispose();
  });
});

it("aggregates every simultaneous knockout and keeps the normal replacement lifetime", () => {
  const presentation = createCombatPresentation();
  presentation.show(
    [
      { kind: "strike", name: "Caster", detail: "Strike", side: "left" },
      { kind: "knockout", name: "First", detail: "K.O.", side: "left" },
      { kind: "knockout", name: "Second", detail: "K.O.", side: "right" },
    ],
    0,
  );
  const title = presentation.container.children[1] as Text;
  const detail = presentation.container.children[2] as Text;
  expect(title.text).toBe("First & Second");
  expect(detail.text).toBe("2 fighters defeated");
  presentation.animate(500, false, 650, 400);
  expect(title.text).toBe("First & Second");
  expect(presentation.isFinishing()).toBe(true);
  presentation.show(
    [{ kind: "knockout", name: "Third", detail: "K.O.", side: "right" }],
    1000,
  );
  expect(title.text).toBe("Third");
  presentation.animate(2399, false, 650, 400);
  expect(presentation.isFinishing()).toBe(true);
  presentation.animate(2400, false, 650, 400);
  expect(presentation.isFinishing()).toBe(false);
  presentation.dispose();
});
