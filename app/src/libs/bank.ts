import { RYO_CAP } from "@/drizzle/constants";
import type { UserData } from "@/drizzle/schema";

export const bankAccessBlockMessage = (
  user: Pick<UserData, "isBanned" | "status">,
): string | null => {
  if (user.isBanned) return "You are banned";
  if (user.status === "BATTLE") return "Cannot access bank while in combat";
  return null;
};

/** Message shown when a trade ban on the sender or receiver blocks a bank transfer. */
export const bankTransferTradeBanMessage = (
  sender: Pick<UserData, "isTradeBanned">,
  receiver: Pick<UserData, "isTradeBanned">,
): string | null => {
  if (sender.isTradeBanned) return "You are banned from trading";
  if (receiver.isTradeBanned) return "The receiver is banned from trading";
  return null;
};

/** The part of `amount` that fits on top of `balance` under RYO_CAP; null when none does. */
export const clampToRyoCap = (balance: number, amount: number): number | null => {
  if (balance + amount <= RYO_CAP) return amount;
  const room = RYO_CAP - balance;
  return room > 0 ? room : null;
};
