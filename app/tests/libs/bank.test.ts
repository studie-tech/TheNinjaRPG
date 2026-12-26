import { describe, expect, it } from "bun:test";
import { RYO_CAP } from "@/drizzle/constants";
import { bankTransferTradeBanMessage, clampToRyoCap } from "@/libs/bank";

describe("clampToRyoCap", () => {
  it("keeps an amount that fits under the cap", () => {
    expect(clampToRyoCap(RYO_CAP - 100, 100)).toBe(100);
    expect(clampToRyoCap(RYO_CAP, 0)).toBe(0);
  });

  it("shrinks an amount to the remaining room", () => {
    expect(clampToRyoCap(RYO_CAP - 40, 100)).toBe(40);
  });

  it("reports a full balance", () => {
    expect(clampToRyoCap(RYO_CAP, 1)).toBeNull();
    expect(clampToRyoCap(RYO_CAP + 5, 1)).toBeNull();
  });
});

describe("bankTransferTradeBanMessage", () => {
  const clear = { isTradeBanned: false };
  const banned = { isTradeBanned: true };

  it("allows a transfer between players who may trade", () => {
    expect(bankTransferTradeBanMessage(clear, clear)).toBeNull();
  });

  it("blocks a trade-banned sender", () => {
    expect(bankTransferTradeBanMessage(banned, clear)).toBe(
      "You are banned from trading",
    );
    expect(bankTransferTradeBanMessage(banned, banned)).toBe(
      "You are banned from trading",
    );
  });

  it("blocks a trade-banned receiver", () => {
    expect(bankTransferTradeBanMessage(clear, banned)).toBe(
      "The receiver is banned from trading",
    );
  });
});
