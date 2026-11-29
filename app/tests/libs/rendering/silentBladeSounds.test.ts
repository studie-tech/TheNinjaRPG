import { describe, expect, it } from "bun:test";
import { SB_SFX } from "@/drizzle/constants";
import { eventSound } from "@/libs/rendering/scenes/silentBlade";
import type { SbEvent } from "@/libs/silentBlade/sim";

describe("silent blade sounds", () => {
  it("sounds every blade, alarm, throw, pickup and ending", () => {
    const events: SbEvent[] = [
      { type: "strike", id: 1, x: 0, y: 0 },
      { type: "takedown", id: 1, x: 0, y: 0, target: true },
      { type: "takedown", id: 1, x: 0, y: 0, target: false },
      { type: "suspect", id: 1 },
      { type: "alert", id: 1 },
      { type: "body", id: 1 },
      { type: "noise", x: 0, y: 0, radius: 3, kind: "splash" },
      { type: "throw", id: 1, x: 0, y: 0 },
      { type: "bite", id: 1 },
      { type: "hurt", hearts: 2 },
      { type: "deflect", x: 0, y: 0 },
      { type: "smoke", x: 0, y: 0, radius: 2 },
      { type: "substitute", x: 0, y: 0 },
      { type: "pouch", x: 0, y: 0, value: 4 },
      { type: "bush" },
      { type: "over", won: true },
      { type: "over", won: false },
    ];
    for (const event of events) {
      const sound = eventSound(event);
      expect(sound).not.toBeNull();
      expect(Object.keys(SB_SFX)).toContain(sound?.[0] ?? "");
    }
  });

  it("leaves the takedown's own noise to its strike and thud", () => {
    expect(
      eventSound({ type: "noise", x: 0, y: 0, radius: 3, kind: "takedown" }),
    ).toBeNull();
  });

  it("spaces out the sounds a busy camp repeats", () => {
    for (const event of [
      { type: "suspect", id: 1 },
      { type: "throw", id: 1, x: 0, y: 0 },
      { type: "deflect", x: 0, y: 0 },
    ] satisfies SbEvent[])
      expect(eventSound(event)?.[2]).toBeGreaterThan(0);
  });
});
