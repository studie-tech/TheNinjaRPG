import { expect, it } from "bun:test";
import { combatDuration, combatPoseTime } from "@/libs/rendering/world3d/combatTempo";

it.each([
  "punch",
  "slash",
  "thrust",
  "throw",
  "shoot",
  "crossbow",
  "spellcast",
] as const)(
  "keeps the authored %s contact and full recovery on a compressed clock",
  (action) => {
    const melee = action === "punch" || action === "slash" || action === "thrust";
    const clipMs = 2200;
    const durationMs = combatDuration(action, clipMs);
    const impact = 0.4;
    const pose = (ms: number) =>
      combatPoseTime({ clipMs, durationMs, impact }, ms, melee);
    const contact = durationMs * impact;
    const strike = clipMs * impact;
    expect(durationMs).toBeLessThan(clipMs);
    expect(pose(0)).toBe(0);
    expect(pose(contact / 2)).toBeLessThan(strike / 2);
    expect(pose(contact)).toBeCloseTo(strike);
    if (melee) expect(pose(contact + 30)).toBeCloseTo(strike);
    else expect(pose(contact + 30)).toBeGreaterThan(strike);
    expect(pose(durationMs)).toBeCloseTo(clipMs);
  },
);

it("preserves short actions, missing clips and continuous guard loops", () => {
  expect(combatDuration("punch", 250)).toBe(250);
  expect(combatDuration("combat", 3200)).toBe(3200);
  expect(combatPoseTime({ clipMs: 0, durationMs: 0 }, 0, true)).toBe(0);
});
