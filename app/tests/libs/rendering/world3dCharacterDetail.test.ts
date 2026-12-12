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
