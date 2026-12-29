import { describe, expect, it } from "bun:test";
import {
  BLOODRIGHT_EMBLEM_SPACE,
  BLOODRIGHT_NODE_HEIGHT,
  bloodrightLayout,
  branchPath,
  branchPoints,
} from "@/libs/bloodrightLayout";

const jutsus = (...counts: number[]) =>
  counts.map((count, index) => ({
    id: `jutsu-${index}`,
    name: `Jutsu ${index}`,
    optionIds: Array.from({ length: count }, (_, option) => `${index}-${option}`),
  }));

describe("Bloodright picture layout", () => {
  it.each([[[1]], [[4, 3]], [[2, 2, 2, 2]], [[3, 1, 2]], [[2, 2, 2, 2, 2, 2, 1, 1, 1]]])(
    "gives every option of %p a box of its own, clear of the emblem",
    (counts) => {
      const layout = bloodrightLayout(jutsus(...counts));
      const total = counts.reduce((sum, count) => sum + count, 0);
      expect(layout.hubs).toHaveLength(counts.length);
      expect(new Set(layout.nodes.map(({ optionId }) => optionId)).size).toBe(total);
      expect(layout.branches).toHaveLength(total);
      for (const node of layout.nodes) {
        expect(node.y).toBeGreaterThanOrEqual(0);
        expect(node.y + BLOODRIGHT_NODE_HEIGHT).toBeLessThanOrEqual(layout.height);
        const isAbove =
          node.y + BLOODRIGHT_NODE_HEIGHT <= layout.centerY - BLOODRIGHT_EMBLEM_SPACE / 2;
        const isBelow = node.y >= layout.centerY + BLOODRIGHT_EMBLEM_SPACE / 2;
        expect(isAbove || isBelow).toBe(true);
        const overlapping = layout.nodes.filter(
          (other) => other.x === node.x && Math.abs(other.y - node.y) < BLOODRIGHT_NODE_HEIGHT,
        );
        expect(overlapping).toHaveLength(1);
      }
    },
  );
  it("runs each branch from its own box into the emblem", () => {
    const width = 340;
    const layout = bloodrightLayout(jutsus(3, 2, 2, 1, 1));
    for (const branch of layout.branches) {
      const points = branchPoints(branch, width);
      const node = layout.nodes.find(({ optionId }) => optionId === branch.optionId)!;
      const [x, y] = points[0]!;
      expect(Math.abs(y - node.y - BLOODRIGHT_NODE_HEIGHT / 2)).toBeLessThan(1);
      expect(Math.abs(x - (node.x / 100) * width)).toBeLessThan(width * 0.225 + 1);
      const [endX, endY] = points.at(-1)!;
      expect(Math.hypot(endX - width / 2, endY - layout.centerY)).toBeLessThan(20);
      // The light never jumps along the way.
      points.slice(1).forEach((point, index) => {
        expect(point.every(Number.isFinite)).toBe(true);
        expect(point).not.toEqual(points[index]!);
      });
      expect(branchPath(branch)).toMatch(/^M[\d.]+ [\d.]+(?:[LQC][\d. -]+)+$/);
    }
  });
  it("makes room for headings that wrap onto two lines", () => {
    const short = bloodrightLayout(jutsus(1));
    const long = bloodrightLayout([
      { id: "a", name: "Tranquil Guard Flowing Form", optionIds: ["1"] },
    ]);
    expect(long.hubHeight).toBeGreaterThan(short.hubHeight);
  });
  it("keeps an empty picture valid", () => {
    expect(bloodrightLayout([]).nodes).toEqual([]);
  });
});
