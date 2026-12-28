import { describe, expect, it } from "bun:test";
import {
  BLOODLINE_SWAP_COOLDOWN_HOURS,
  COST_SWAP_BLOODLINE,
} from "@/drizzle/constants";
import { describeBloodlineSwap, describeBloodlineSwapCost } from "@/libs/bloodline";
import { getBloodlineSwapAvailableAt, HOUR_S } from "@/utils/time";

const HOUR = HOUR_S * 1000;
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

  it("allows swaps at the deadline and blocks them one millisecond earlier", () => {
    const lastChange = new Date(now.getTime() - BLOODLINE_SWAP_COOLDOWN_HOURS * HOUR);
    const justBefore = new Date(now.getTime() - 1);
    expect(getBloodlineSwapAvailableAt(lastChange, justBefore)).toEqual(now);
    expect(getBloodlineSwapAvailableAt(lastChange, now)).toBeNull();
  });
});

describe("describeBloodlineSwap", () => {
  const paid = {
    serverTime: now,
    isFree: false,
    isStaffFree: false,
    federalStatus: "NONE" as const,
  };

  it("names the cost: staff, supporter swap or reputation", () => {
    expect(
      describeBloodlineSwapCost({ ...paid, isFree: true, isStaffFree: true }),
    ).toBe("free as staff");
    expect(
      describeBloodlineSwapCost({ ...paid, isFree: true, federalStatus: "GOLD" }),
    ).toBe("free with your Gold support");
    expect(describeBloodlineSwapCost(paid)).toBe(
      `${COST_SWAP_BLOODLINE} reputation points`,
    );
  });

  it("quotes today's price when the allowance could reset before the swap", () => {
    const availableAt = new Date(now.getTime() + (4 * 24 + 20) * HOUR);
    expect(describeBloodlineSwap({ ...paid, federalStatus: "GOLD", availableAt })).toBe(
      `Adding a bloodline to history doesn't equip it. You can swap from history in 4 days, 20 hours (currently ${COST_SWAP_BLOODLINE} reputation points).`,
    );
  });

  it("says when the swap is ready", () => {
    expect(describeBloodlineSwap({ ...paid, availableAt: null })).toContain(
      `now for ${COST_SWAP_BLOODLINE} reputation points`,
    );
    const past = new Date(now.getTime() - HOUR);
    expect(
      describeBloodlineSwap({
        ...paid,
        isFree: true,
        federalStatus: "GOLD",
        availableAt: past,
      }),
    ).toContain("now for free with your Gold support");
  });

  it("allows for an already equipped Diamond reward and free Diamond picks", () => {
    const availableAt = new Date(now.getTime() + HOUR);
    expect(
      describeBloodlineSwap({ ...paid, federalStatus: "DIAMOND", availableAt }),
    ).toBe(
      `Adding a bloodline to history doesn't equip it. You can swap from history in 1 hour, 0 mins (currently ${COST_SWAP_BLOODLINE} reputation points). Eligible Diamond swaps are free with no cooldown.`,
    );
    expect(describeBloodlineSwap(undefined)).toBe(
      "Adding a bloodline to history doesn't equip it.",
    );
  });
});
