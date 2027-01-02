import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homeFurnitureSizeFactor } from "@/libs/homeFurnitureSize";

describe("homeFurnitureSizeFactor", () => {
  const corrections = [
    ["home-garden", 13.2, 2.8],
    ["home-screen", 24, 1.3],
    ["home-rug", 25, 1.15],
    ["home-lantern", 13, 0.75],
    ["home-bonsai", 16, 0.7],
    ["home-kitchen-utensils", 16, 0.7],
  ] as const;

  it.each(corrections)("corrects %s published at width %d", (itemId, width, factor) => {
    expect(homeFurnitureSizeFactor(itemId, width)).toBe(factor);
  });

  it.each(corrections)(
    "ends the correction of %s once another width than %d is published",
    (itemId, width, factor) => {
      expect(homeFurnitureSizeFactor(itemId, width * factor)).toBe(1);
      expect(homeFurnitureSizeFactor(itemId, width + 0.1)).toBe(1);
      expect(homeFurnitureSizeFactor(itemId, undefined)).toBe(1);
    },
  );

  it("names the widths the content has", () => {
    const content = readFileSync(
      join(import.meta.dirname, "../../data/item.sql"),
      "utf8",
    );
    for (const [itemId, width] of corrections) {
      const row = content.split("\n").find((line) => line.includes(`('${itemId}',`));
      expect(Number(row?.match(/"width":([\d.]+)/)?.[1])).toBe(width);
    }
  });

  it("leaves other furniture alone, even at a corrected piece's width", () => {
    expect(homeFurnitureSizeFactor("home-bed", 13.2)).toBe(1);
    expect(homeFurnitureSizeFactor("unknown-item", 24)).toBe(1);
  });
});
