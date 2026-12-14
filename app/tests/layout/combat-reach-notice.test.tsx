import { describe, expect, it } from "bun:test";
import { describeReachMiss } from "@/layout/CombatReachNotice";

describe("describeReachMiss", () => {
  const miss = {
    actionName: "Basic Attack",
    range: 1,
    distance: 2,
    isMove: false,
  };

  it("names the reach and how far the tapped fighter stands", () => {
    expect(describeReachMiss({ ...miss, fighterName: "Smoke Double" })).toBe(
      "Basic Attack reaches 1 tile; Smoke Double is 2 tiles away.",
    );
  });

  it("names how far an empty tile lies", () => {
    expect(describeReachMiss({ ...miss, range: 3, distance: 5 })).toBe(
      "Basic Attack reaches 3 tiles; that tile is 5 tiles away.",
    );
  });

  it("points a step beyond reach back to the highlighted tiles", () => {
    expect(describeReachMiss({ ...miss, actionName: "Move", isMove: true })).toBe(
      "Move reaches 1 tile at a time: tap a highlighted tile.",
    );
  });

  it("names an action that reaches only the actor's own tile", () => {
    expect(describeReachMiss({ ...miss, actionName: "Meditate", range: 0 })).toBe(
      "Meditate only reaches your own tile.",
    );
  });
});
