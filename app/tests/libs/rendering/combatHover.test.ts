import { describe, expect, it } from "bun:test";

import { nextCombatHoverCursor } from "@/libs/rendering/combatHover";

describe("nextCombatHoverCursor", () => {
  it("restores pointer after a mutation settles back to default", () => {
    expect(nextCombatHoverCursor("pointer", "default")).toBe("pointer");
    expect(nextCombatHoverCursor("pointer", "")).toBe("pointer");
  });

  it("does not override an in-flight wait cursor", () => {
    expect(nextCombatHoverCursor("pointer", "wait")).toBe("wait");
    expect(nextCombatHoverCursor("default", "wait")).toBe("wait");
  });

  it("clears pointer when the hover is no longer a valid target", () => {
    expect(nextCombatHoverCursor("default", "pointer")).toBe("default");
  });
});
