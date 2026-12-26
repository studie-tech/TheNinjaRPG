import { expect, it } from "bun:test";
import { Box3, Vector3 } from "three";
import type { HomeType } from "@/drizzle/constants";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { createHomeGarden } from "@/libs/rendering/world3d/homeGarden";
import { HOME_WORLD_PITCH, homeWorldPoint } from "@/libs/rendering/world3d/homeLayout";

it("keeps the garden and its projected foliage clear of every lawn and cultivation plot", () => {
  for (const type of Object.keys(HOME_ART_PLANS) as HomeType[]) {
    const plan = HOME_ART_PLANS[type],
      scale = plan.size / 100;
    const plots = [plan.lawn, plan.garden].map(([l, t, r, b]) => ({
      lo: homeWorldPoint(type, l * scale, t * scale),
      hi: homeWorldPoint(type, r * scale, b * scale),
    }));
    for (const terrain of ["dessert", "ground", "snow"]) {
      const garden = createHomeGarden(type, terrain);
      try {
        const g = garden.mesh.geometry,
          p = g.getAttribute("position");
        const trace = Array.from({ length: p.count }, (_, i) => i).find((i) => {
          const x = p.getX(i),
            z = p.getZ(i),
            projected = z - p.getY(i) / Math.tan(HOME_WORLD_PITCH);
          return plots.some(
            ({ lo, hi }) =>
              x > lo.x &&
              x < hi.x &&
              ((z > lo.z && z < hi.z) || (projected > lo.z && projected < hi.z)),
          );
        });
        expect(trace).toBeUndefined();
        garden.update(0, { scenery: "sparse" }, "#ddd0ac");
        const low = g.drawRange.count;
        garden.update(1, { scenery: "normal" }, "#ddd0ac");
        const regular = g.drawRange.count;
        garden.update(1, { scenery: "dense" }, "#ddd0ac");
        expect(low).toBeLessThan(regular);
        expect(regular).toBeLessThan(g.drawRange.count);
        expect(g.index?.count).toBe(g.drawRange.count);
        expect(p.count).toBeLessThan(65536);
      } finally {
        garden.dispose();
      }
    }
  }
});

it("clears moved furniture contacts without losing the planted border or lantern glow", () => {
  const garden = createHomeGarden("NONE", "dessert");
  try {
    const source = garden.map.image.data as Uint8Array;
    const strongest = (channel: number) => {
      let best = 0;
      for (let i = channel; i < source.length; i += 4)
        best = Math.max(best, source[i] ?? 0);
      return best;
    };
    const before = source.slice();
    expect(strongest(3)).toBe(0);
    expect(strongest(1)).toBeGreaterThan(0);
    expect(strongest(2)).toBeGreaterThan(0);
    const bounds = new Box3(new Vector3(-2, 0, -4), new Vector3(0, 0, -3));
    garden.contacts([{ bounds, outdoor: false }]);
    expect(strongest(3)).toBeGreaterThan(0);
    garden.contacts([
      { bounds: bounds.translate(new Vector3(6, 0, 9)), outdoor: true },
    ]);
    expect(strongest(3)).toBe(0);
    expect(source).not.toEqual(before);
    garden.contacts([]);
    expect(source).toEqual(before);
  } finally {
    garden.dispose();
  }
});
