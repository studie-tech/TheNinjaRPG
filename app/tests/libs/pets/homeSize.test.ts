import { describe, expect, it } from "bun:test";
import { getHomePetGap, getHomePetHeight } from "@/libs/pets/homeSize";

describe("pets at home", () => {
  it("orders species by size and takes unknown ones as medium", () => {
    const heights = ["Mouse", "Cat", "Fox", "Snow leopard", "Dragon"].map(
      getHomePetHeight,
    );
    expect(heights).toEqual([4.2, 5.2, 6.2, 7.4, 8.8]);
    expect(getHomePetHeight("A new species")).toBe(getHomePetHeight("Fox"));
    expect(getHomePetHeight(undefined)).toBe(getHomePetHeight("Fox"));
  });

  it("keeps more room beside a larger pet, within its owner's reach", () => {
    expect(getHomePetGap(8.8)).toBeGreaterThan(getHomePetGap(4.2));
    // A pet stops following five steps away, so it has to be able to come that close.
    expect(getHomePetGap(8.8)).toBeLessThan(5);
  });
});
