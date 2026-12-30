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

  test("touch targets stay 44 units wide through sixteen options and never overlap", () => {
    for (let count = 1; count <= 200; count++) {
      const { places, radius, hitPadding } = bloodrightRing(count, tall);
      const diameter = 2 * (radius + hitPadding);
      expect(radius).toBeGreaterThan(0);
      expect(hitPadding).toBeGreaterThanOrEqual(0);
      if (count <= 16) expect(diameter).toBe(44);
      const [first, second] = places;
      if (first && second)
        expect(diameter).toBeLessThanOrEqual(distance(first, second) + 1e-10);
    }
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
