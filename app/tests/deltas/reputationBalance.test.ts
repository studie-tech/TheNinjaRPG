import { describe, expect, it } from "bun:test";
import { getChangedGenderUserPatch } from "@/deltas/blackmarket";
import {
  getUpdateUsernameUserUpdate,
  subtractReputationPoints,
} from "@/deltas/profile";
import { COST_CHANGE_GENDER, COST_CHANGE_USERNAME } from "@/drizzle/constants";

describe("reputation balance delta patches", () => {
  it.each([
    [10.7, 5, 5.7],
    [5.1, 5, 0.1],
    [5.2, 5, 0.2],
    [5.3, 5, 0.3],
    [100.3, 5, 95.3],
    [5.00001, 5, 0.00001],
    [1234567, 5, 1234562],
    [5, 5, 0],
  ] as const)(
    "subtracts %p - %p cleanly as %p without floating-point noise",
    (balance, cost, expected) => {
      const result = subtractReputationPoints(balance, cost);
      expect(Object.is(result, expected)).toBe(true);
    },
  );

  it("projects an exact post-debit balance for fractional username changes", () => {
    expect(
      getUpdateUsernameUserUpdate({
        inputUsername: "Renamed",
        userReputationPoints: COST_CHANGE_USERNAME + 5.7,
      }),
    ).toEqual({
      userPatch: {
        username: "Renamed",
        reputationPoints: 5.7,
      },
    });
    expect(
      getUpdateUsernameUserUpdate({
        inputUsername: "Renamed",
        userReputationPoints: COST_CHANGE_USERNAME + 0.1,
      }).userPatch.reputationPoints,
    ).toBe(0.1);
  });

  it("projects an exact post-debit balance for fractional gender changes", () => {
    expect(getChangedGenderUserPatch("Female", COST_CHANGE_GENDER + 5.7)).toEqual({
      gender: "Female",
      reputationPoints: 5.7,
    });
    expect(
      getChangedGenderUserPatch("Female", COST_CHANGE_GENDER + 0.1).reputationPoints,
    ).toBe(0.1);
  });
});
