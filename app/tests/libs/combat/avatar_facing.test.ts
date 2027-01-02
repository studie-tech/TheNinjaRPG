import { describe, expect, it } from "bun:test";
import type { ReturnedUserState } from "@/libs/combat/types";
import { getFacingOpponent } from "@/libs/combat/util";

/** Minimal battle user for facing checks. */
const user = (overrides: Partial<ReturnedUserState>): ReturnedUserState =>
  ({
    userId: "u",
    direction: "left",
    longitude: 5,
    latitude: 5,
    curHealth: 100,
    fledBattle: false,
    leftBattle: false,
    ...overrides,
  }) as ReturnedUserState;

describe("getFacingOpponent", () => {
  it("targets a foe to the left", () => {
    const ai = user({ userId: "ai", direction: "right", longitude: 8 });
    const foe = user({ userId: "p1", direction: "left", longitude: 3 });
    expect(getFacingOpponent(ai, [ai, foe])).toBe(foe);
  });

  it("targets a foe to the right", () => {
    const ai = user({ userId: "ai", direction: "right", longitude: 2 });
    const foe = user({ userId: "p1", direction: "left", longitude: 7 });
    expect(getFacingOpponent(ai, [ai, foe])).toBe(foe);
  });

  it("picks the nearest opponent when several are alive", () => {
    const ai = user({ userId: "ai", direction: "right", longitude: 5 });
    const near = user({ userId: "p1", direction: "left", longitude: 7 });
    const far = user({ userId: "p2", direction: "left", longitude: 0 });
    expect(getFacingOpponent(ai, [ai, near, far])).toBe(near);
  });

  it("selects an opponent in the same column", () => {
    const ai = user({ userId: "ai", direction: "right", longitude: 5, latitude: 5 });
    const above = user({ userId: "p1", direction: "left", longitude: 5, latitude: 3 });
    expect(getFacingOpponent(ai, [ai, above])).toBe(above);
  });

  it("returns no target when only allies remain", () => {
    const ai = user({ userId: "ai", direction: "right" });
    const ally = user({ userId: "ai2", direction: "right", longitude: 1 });
    expect(getFacingOpponent(ai, [ai, ally])).toBe(undefined);
  });

  it("ignores defeated and fled opponents", () => {
    const ai = user({ userId: "ai", direction: "right", longitude: 5 });
    const dead = user({ userId: "p1", direction: "left", longitude: 7, curHealth: 0 });
    const fled = user({
      userId: "p2",
      direction: "left",
      longitude: 8,
      fledBattle: true,
    });
    const alive = user({ userId: "p3", direction: "left", longitude: 2 });
    expect(getFacingOpponent(ai, [ai, dead, fled, alive])).toBe(alive);
  });

  it("breaks distance ties on userId so the pick is stable across frames", () => {
    const ai = user({ userId: "ai", direction: "right", longitude: 5, latitude: 5 });
    const west = user({ userId: "a-west", direction: "left", longitude: 3 });
    const east = user({ userId: "b-east", direction: "left", longitude: 7 });
    expect(getFacingOpponent(ai, [ai, east, west])).toBe(west);
    expect(getFacingOpponent(ai, [ai, west, east])).toBe(west);
  });
});

it("faces a visible opponent even when a hidden opponent stands closer", () => {
  const actor = user({ userId: "actor", direction: "right" });
  const hidden = user({ userId: "hidden", hidden: true, longitude: 6 });
  const visible = user({ userId: "visible", longitude: 2 });
  expect(getFacingOpponent(actor, [actor, hidden, visible])).toBe(visible);
});
