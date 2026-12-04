import { describe, expect, it } from "bun:test";
import { FARM_MAX_PLOTS } from "@/drizzle/constants";
import {
  FARM_PLOT_SIZE,
  farmPlotAt,
  farmPlotPosition,
} from "@/libs/rendering/scenes/farmLayout";

describe("farm physical plot layout", () => {
  it.each([5, 12, FARM_MAX_PLOTS])(
    "maps every bed and its corners to its own slot with %i plots",
    (total) => {
      for (let slot = 0; slot < total; slot++) {
        const at = farmPlotPosition(slot, total);
        for (const dx of [-0.49, 0, 0.49])
          for (const dy of [-0.49, 0, 0.49])
            expect(
              farmPlotAt(at.x + FARM_PLOT_SIZE * dx, at.y + FARM_PLOT_SIZE * dy, total),
            ).toBe(slot);
        expect(farmPlotAt(at.x + FARM_PLOT_SIZE * 0.55, at.y, total)).toBeNull();
      }
    },
  );
  it("keeps unused slots and the field outside the beds unselectable", () => {
    const at = farmPlotPosition(12, 12);
    expect(farmPlotAt(at.x, at.y, 12)).toBeNull();
    expect(farmPlotAt(20, 20, 20)).toBeNull();
  });
});
