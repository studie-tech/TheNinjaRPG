import { describe, expect, it } from "bun:test";
import { getChangedGenderUserPatch } from "@/deltas/blackmarket";
import { getUpdateUsernameUserUpdate } from "@/deltas/profile";
import { COST_CHANGE_GENDER, COST_CHANGE_USERNAME } from "@/drizzle/constants";

describe("reputation balance delta patches", () => {
  const remainders = [5.7, 0.1, 0.00001, 0] as const;

  it.each(remainders)(
    "projects an exact post-debit balance of %p for username changes",
    (expected) => {
      const update = getUpdateUsernameUserUpdate({
        inputUsername: "Renamed",
        userReputationPoints: COST_CHANGE_USERNAME + expected,
      });
      expect(update).toEqual({
        userPatch: {
          username: "Renamed",
          reputationPoints: expected,
        },
      });
      expect(Object.is(update.userPatch.reputationPoints, expected)).toBe(true);
    },
  );

  it.each(remainders)(
    "projects an exact post-debit balance of %p for gender changes",
    (expected) => {
      const patch = getChangedGenderUserPatch("Female", COST_CHANGE_GENDER + expected);
      expect(patch).toEqual({
        gender: "Female",
        reputationPoints: expected,
      });
      expect(Object.is(patch.reputationPoints, expected)).toBe(true);
    },
  );
});
