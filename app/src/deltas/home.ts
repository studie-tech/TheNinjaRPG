import type { HomeType } from "@/drizzle/constants";
import type { GameSetting } from "@/drizzle/schema";
import { calcActiveUserRegen } from "@/libs/profile";

/**
 * Move the player into the confirmed home: its type, the ryo it cost or gave back, and the
 * regeneration it gives a sleeper. Withhold all of it when the opening user needs a refresh.
 */
export const getHomeMoveUserUpdate = ({
  updatedUserRequiresUserRefresh,
  user,
  homeType,
  ryo,
  settings,
}: {
  updatedUserRequiresUserRefresh: boolean;
  user: Parameters<typeof calcActiveUserRegen>[0];
  homeType: HomeType;
  /** Negative for a price, positive for a refund. */
  ryo: number;
  settings: GameSetting[];
}) => {
  if (updatedUserRequiresUserRefresh)
    return { userPatch: undefined, userDelta: undefined };
  const moved = { ...user, homeType };
  return {
    userPatch: {
      homeType,
      regeneration: calcActiveUserRegen(moved, settings),
      regenerationWithoutTimedBuffs: calcActiveUserRegen(moved, settings, false),
    },
    userDelta: { money: ryo },
    // The ryo counts from the home the player left, so the page must have known that one.
    userExpected: { homeType: user.homeType },
  };
};
