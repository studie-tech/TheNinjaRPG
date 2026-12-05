import { describe, expect, it } from "bun:test";
import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";
import {
  combatPresentationEvents,
  createCombatPresentation,
} from "@/libs/rendering/scenes/combatPresentation";

const fighter = (overrides: Partial<ReturnedUserState> = {}) =>
  ({
    userId: "fighter",
    username: "ANBU Member",
    curHealth: 100,
    direction: "left",
    ...overrides,
  }) as ReturnedUserState;
const battle = (user = fighter(), id = "battle") =>
  ({ id, usersState: [user] }) as ReturnedBattle;
const strike = { id: "cue", animation: "slash", longitude: 0, latitude: 0 } as const;

describe("combat presentation cues", () => {
  it("announces the public identity and animation without requiring action metadata", () => {
    expect(
      combatPresentationEvents(battle(), battle(fighter({ spriteAction: strike }))),
    ).toEqual([{ kind: "strike", name: "ANBU Member", detail: "Slash", side: "left" }]);
  });

  it("does not repeat a delivered cue on refresh or announce an idle or walking fighter", () => {
    const shown = battle(fighter({ spriteAction: strike }));
    expect(combatPresentationEvents(shown, structuredClone(shown))).toEqual([]);
    for (const animation of ["idle", "walk"] as const)
      expect(
        combatPresentationEvents(
          battle(),
          battle(fighter({ spriteAction: { ...strike, animation } })),
        ),
      ).toEqual([]);
  });

  it("announces repeated attacks when each has a new cue", () => {
    expect(
      combatPresentationEvents(
        battle(fighter({ spriteAction: strike })),
        battle(fighter({ spriteAction: { ...strike, id: "next" } })),
      ),
    ).toHaveLength(1);
  });

  it("announces a knockout only when health crosses zero", () => {
    const defeated = battle(fighter({ curHealth: 0, spriteAction: strike }));
    expect(combatPresentationEvents(battle(), defeated)).toEqual([
      { kind: "knockout", name: "ANBU Member", detail: "K.O.", side: "left" },
    ]);
    expect(combatPresentationEvents(defeated, structuredClone(defeated))).toEqual([]);
  });

  it("keeps summon losses local and does not call fleeing or a boss's next form a knockout", () => {
    for (const overrides of [
      { risesAgain: true },
      { fledBattle: true },
      { isSummon: true },
    ])
      expect(
        combatPresentationEvents(
          battle(),
          battle(fighter({ curHealth: 0, ...overrides })),
        ),
      ).toEqual([]);
  });

  it("does not announce hidden fighters", () => {
    expect(
      combatPresentationEvents(
        battle(),
        battle(fighter({ hidden: true, spriteAction: strike })),
      ),
    ).toEqual([]);
  });

  it("does not announce existing deaths when loading another battle or a new fighter", () => {
    expect(
      combatPresentationEvents(battle(), battle(fighter({ curHealth: 0 }), "other")),
    ).toEqual([]);
    expect(
      combatPresentationEvents(
        battle(),
        battle(fighter({ userId: "new", curHealth: 0 })),
      ),
    ).toEqual([]);
  });

  it("keeps a knockout through subsequent strikes, then releases the result hold", () => {
    const presentation = createCombatPresentation();
    presentation.show(
      combatPresentationEvents(battle(), battle(fighter({ curHealth: 0 }))),
      100,
    );
    presentation.show(
      combatPresentationEvents(battle(), battle(fighter({ spriteAction: strike }))),
      200,
    );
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
    presentation.show(
      combatPresentationEvents(battle(), battle(fighter({ curHealth: 0 }))),
      0,
    );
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
