import { describe, expect, test } from "bun:test";
import {
  BLOODRIGHT_PICTURES,
  bloodrightFrame,
  bloodrightRing,
} from "@/libs/bloodrightLayout";

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

const { tall, wide } = BLOODRIGHT_PICTURES;

describe("Bloodright ring", () => {
  test("eight options sit at even eighths, clockwise from the top", () => {
    const { places, radius } = bloodrightRing(8, tall);
    expect(radius).toBe(16);
    expect(places[0]?.x).toBeCloseTo(tall.centerX);
    expect(places[0]?.y).toBeCloseTo(tall.centerY - 116.7);
    expect(places[2]?.x).toBeCloseTo(tall.centerX + 116.7);
    expect(places[4]?.y).toBeCloseTo(tall.centerY + 116.7);
  });

  test("any number of options fits inside the picture without touching", () => {
    for (let count = 1; count <= 30; count++) {
      const { places, radius } = bloodrightRing(count, tall);
      expect(places).toHaveLength(count);
      expect(radius).toBeGreaterThan(8);
      places.forEach((place, index) => {
        expect(place.x - radius).toBeGreaterThan(0);
        expect(place.x + radius).toBeLessThan(tall.width);
        const next = places[(index + 1) % count];
        if (next && next !== place)
          expect(distance(place, next)).toBeGreaterThanOrEqual(radius * 2 + 3.9);
      });
    }
  });

  test("up to sixteen options leave room for a 44 px touch target each", () => {
    const [first, second] = bloodrightRing(16, tall).places;
    if (!first || !second) throw new Error("Missing places");
    expect(distance(first, second)).toBeGreaterThan(44);
  });

  test("the wide picture needs one CSS pixel per unit", () => {
    expect(bloodrightFrame(360)).toBe(tall);
    expect(bloodrightFrame(539)).toBe(tall);
    expect(bloodrightFrame(540)).toBe(wide);
  });

  test("the wide picture's ring stays left of its panel", () => {
    const { places, radius } = bloodrightRing(8, wide);
    expect(Math.min(...places.map(({ x }) => x)) - radius).toBeGreaterThan(8);
    expect(Math.max(...places.map(({ x }) => x)) + radius).toBeLessThan(300);
    expect(Math.max(...places.map(({ y }) => y)) + radius).toBeLessThan(wide.height);
  });
});
