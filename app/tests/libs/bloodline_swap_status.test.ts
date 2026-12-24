import { describe, expect, it } from "bun:test";
import {
  BLOODLINE_SWAP_COOLDOWN_HOURS,
  COST_SWAP_BLOODLINE,
} from "@/drizzle/constants";
import {
  describeBloodlineSwap,
  describeBloodlineSwapCost,
  getBloodlineSwapAvailableAt,
} from "@/libs/bloodline";

const HOUR = 60 * 60 * 1000;
const now = new Date("2026-12-24T12:00:00Z");

describe("getBloodlineSwapAvailableAt", () => {
  it("is null without a previous bloodline change", () => {
    expect(getBloodlineSwapAvailableAt(undefined, now)).toBeNull();
    expect(getBloodlineSwapAvailableAt(null, now)).toBeNull();
  });

  it("opens the cooldown length after the last change", () => {
    const lastChange = new Date(now.getTime() - 4 * HOUR);
    expect(getBloodlineSwapAvailableAt(lastChange, now)?.getTime()).toBe(
      lastChange.getTime() + BLOODLINE_SWAP_COOLDOWN_HOURS * HOUR,
    );
  });

  it("is null once the cooldown has passed", () => {
    const lastChange = new Date(now.getTime() - BLOODLINE_SWAP_COOLDOWN_HOURS * HOUR);
    expect(getBloodlineSwapAvailableAt(lastChange, now)).toBeNull();
  });
});

describe("describeBloodlineSwap", () => {
  const paid = { isFree: false, isStaffFree: false, federalStatus: "NONE" as const };

  it("names the cost: staff, supporter swap or reputation", () => {
    expect(
      describeBloodlineSwapCost({ ...paid, isFree: true, isStaffFree: true }),
    ).toBe("free for staff");
    expect(
      describeBloodlineSwapCost({ ...paid, isFree: true, federalStatus: "GOLD" }),
    ).toBe("free with your Gold support");
    expect(describeBloodlineSwapCost(paid)).toBe(
      `${COST_SWAP_BLOODLINE} reputation points`,
    );
  });

  it("says when the swap opens", () => {
    const availableAt = new Date(now.getTime() + (4 * 24 + 20) * HOUR);
    expect(describeBloodlineSwap({ ...paid, availableAt }, now)).toBe(
      `in 4 days, 20 hours for ${COST_SWAP_BLOODLINE} reputation points`,
    );
    expect(describeBloodlineSwap({ ...paid, availableAt: null }, now)).toBe(
      `now for ${COST_SWAP_BLOODLINE} reputation points`,
    );
    const past = new Date(now.getTime() - HOUR);
    expect(describeBloodlineSwap({ ...paid, availableAt: past }, now)).toStartWith(
      "now ",
    );
    expect(
      describeBloodlineSwap(
        { ...paid, isFree: true, federalStatus: "GOLD", availableAt: null },
        now,
      ),
    ).toBe("now for free with your Gold support");
  });
});
