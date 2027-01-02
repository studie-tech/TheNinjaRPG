import { expect, it } from "bun:test";
import { characterModelDetail } from "@/libs/rendering/world3d/characterDetail";

it("keeps close silhouettes detailed and resists zoom jitter at each boundary", () => {
  expect(characterModelDetail(60)).toBe("distant");
  expect(characterModelDetail(128)).toBe("medium");
  expect(characterModelDetail(256)).toBe("full");
  expect(characterModelDetail(84, "distant")).toBe("distant");
  expect(characterModelDetail(77, "medium")).toBe("medium");
  expect(characterModelDetail(170, "medium")).toBe("medium");
  expect(characterModelDetail(150, "full")).toBe("full");
  expect(characterModelDetail(40, "full")).toBe("distant");
  expect(characterModelDetail(256, "distant")).toBe("full");
  expect(characterModelDetail(NaN)).toBe("full");
});

it("applies the user ceiling on initial loads, zooms and preset changes", () => {
  for (const previous of [undefined, "full", "medium", "distant"] as const) {
    for (const h of [NaN, Infinity, 480, 180, 144, 90]) {
      expect(characterModelDetail(h, previous, "medium")).toBe("medium");
      expect(characterModelDetail(h, previous, "distant")).toBe("distant");
    }
  }
  expect(characterModelDetail(84, "distant", "medium")).toBe("distant");
  expect(characterModelDetail(75, "medium", "medium")).toBe("medium");
  expect(characterModelDetail(69, "medium", "medium")).toBe("distant");
});
