import {
  DURABILITY_MAX_DEFAULT,
  SUPPLY_REQUEST_BUNDLE_SIZE,
  SUPPLY_REQUEST_DAILY_LIMIT,
  SUPPLY_REQUEST_EXPERIENCE,
  SUPPLY_REQUEST_PAYOUT_PERCENT,
} from "@/drizzle/constants";
import type { Item, UserData, UserItem } from "@/drizzle/schema";
import { periodStart } from "@/utils/time";

/** Select the profession XP field used to credit a supply submission. */
export const supplyExperienceField = (
  occupation: NonNullable<UserData["occupation"]>,
) =>
  ({
    CRAFTING: "craftingExperience",
    GATHERING: "gatheringExperience",
    HUNTER: "huntingExperience",
  })[occupation] as "craftingExperience" | "gatheringExperience" | "huntingExperience";

/** Check the active profession's authored item toggle for supply eligibility. */
export const matchesSupplyProfession = (
  item: Pick<Item, "canBeCrafted" | "canBeGathered" | "canBeHunted">,
  occupation: UserData["occupation"],
) =>
  occupation === "CRAFTING"
    ? item.canBeCrafted
    : occupation === "GATHERING"
      ? item.canBeGathered
      : occupation === "HUNTER"
        ? item.canBeHunted
        : false;

/** Identify carried, finished, unmodified stacks meeting the requested minimum. */
export const isSupplyStackAvailable = (
  stack: Pick<
    UserItem,
    | "quantity"
    | "equipped"
    | "storedAtHome"
    | "isInAuction"
    | "craftingFinishedAt"
    | "activeVariantId"
    | "level"
    | "experience"
    | "durability"
  > & { imbuements: unknown[] },
  now = new Date(),
  minimum = SUPPLY_REQUEST_BUNDLE_SIZE,
) =>
  stack.quantity >= minimum &&
  stack.equipped === "NONE" &&
  !stack.storedAtHome &&
  !stack.isInAuction &&
  (!stack.craftingFinishedAt || stack.craftingFinishedAt <= now) &&
  !stack.activeVariantId &&
  stack.imbuements.length === 0 &&
  stack.level === 1 &&
  stack.experience === 0 &&
  stack.durability === DURABILITY_MAX_DEFAULT;

/** Only submissions since the UTC reset consume the shared allowance. */
export const supplyRequestsUsed = (
  user: Pick<UserData, "supplyRequestAt" | "supplyRequestCount">,
  now: Date,
) =>
  user.supplyRequestAt && user.supplyRequestAt >= periodStart("daily", now)
    ? user.supplyRequestCount
    : 0;

/** Validate character state and the independent task or supply allowance. */
export const supplyRequestBlockMessage = (
  user: Pick<
    UserData,
    | "occupation"
    | "status"
    | "isBanned"
    | "supplyRequestAt"
    | "supplyRequestCount"
    | "professionTaskAt"
  >,
  now = new Date(),
  isTask = false,
) => {
  if (user.isBanned) return "Banned characters cannot turn in items.";
  if (user.status !== "AWAKE") return "You must be awake to turn in items.";
  if (!user.occupation) return "Choose an occupation before turning in items.";
  if (isTask)
    return user.professionTaskAt && user.professionTaskAt >= periodStart("daily", now)
      ? "You completed today's profession task."
      : null;
  if (supplyRequestsUsed(user, now) >= SUPPLY_REQUEST_DAILY_LIMIT)
    return "You have already used all supply requests for today.";
  return null;
};

/** For a validated whole-bundle quantity, round total Ryo and award flat XP per bundle. */
export const getSupplyRequestReward = (auctionMaxPrice: number, quantity: number) => ({
  ryo: Math.round((auctionMaxPrice * quantity * SUPPLY_REQUEST_PAYOUT_PERCENT) / 100),
  experience: (quantity / SUPPLY_REQUEST_BUNDLE_SIZE) * SUPPLY_REQUEST_EXPERIENCE,
});
