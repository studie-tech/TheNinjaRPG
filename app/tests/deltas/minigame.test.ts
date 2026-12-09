import { describe, expect, it } from "bun:test";
import { getMinigameStatusUpdate, withMinigameRestorePatch } from "@/deltas/minigame";
import type { UserCachePatch } from "@/validators/userCache";

describe("minigame profile patches", () => {
  it("patches the status only when it is known", () => {
    expect(getMinigameStatusUpdate("MINIGAME")).toEqual({
      userPatch: { status: "MINIGAME" },
    });
    expect(getMinigameStatusUpdate(undefined)).toEqual({});
  });

  it("adds AWAKE for a restore, with a quest challenge battle taking precedence", () => {
    // A response type whose `userPatch` is optional, as a router's responses are.
    const claimed: { success: boolean; userPatch?: UserCachePatch } = { success: true };
    expect(withMinigameRestorePatch(claimed, true)).toEqual({
      success: true,
      userPatch: { status: "AWAKE" },
    });
    expect(
      withMinigameRestorePatch(
        { success: true, userPatch: { status: "BATTLE" as const, battleId: "b" } },
        true,
      ),
    ).toEqual({ success: true, userPatch: { status: "BATTLE", battleId: "b" } });
    expect(withMinigameRestorePatch({ success: false }, false)).toEqual({
      success: false,
    });
  });
});
