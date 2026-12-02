import { PET_MAX_COLLECTION_SLOTS } from "@/drizzle/constants";

/** Largest permanent collection size that can accept this consumable grant. */
export const getPetSlotIncreaseLimit = (quantity = 1) =>
  PET_MAX_COLLECTION_SLOTS - quantity;

/** Purchases and consumable grants share permanent capacity; federal bonuses are separate. */
export const getPetSlotIncreaseError = (currentSlots: number, quantity = 1) => {
  if (
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    quantity >= PET_MAX_COLLECTION_SLOTS
  )
    return "This pet slot grant has an invalid quantity. Please contact staff.";
  if (currentSlots >= PET_MAX_COLLECTION_SLOTS)
    return `You already have the maximum of ${PET_MAX_COLLECTION_SLOTS} permanent companion collection slots. Purchases and consumable grants share this limit.`;
  if (currentSlots > getPetSlotIncreaseLimit(quantity))
    return `Adding ${quantity} pet slots would exceed the maximum of ${PET_MAX_COLLECTION_SLOTS} permanent companion collection slots. You currently have ${currentSlots}.`;
  return null;
};
