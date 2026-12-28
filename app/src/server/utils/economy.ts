import { after } from "next/server";
import { mergeFlows } from "@/queries/economy";
import type { DrizzleClient } from "@/server/db";
import { isTransactionClient } from "@/server/utils/battleAdmission";
import { getUtcDayKey } from "@/utils/time";

/** The guarded payment or claim owns deduplication. Never retry a counter independently. */
export const recordFlow = async (
  db: DrizzleClient,
  recipients: string | string[],
  source:
    | "Votes"
    | "Streaks"
    | "Quests"
    | "Other rewards"
    | "Market transfer"
    | "Swaps"
    | "Removals"
    | "Skill resets"
    | "Bloodline purchases"
    | "Bloodright purchases"
    | "Bloodright refunds"
    | "Sandbox"
    | "PayPal"
    | "Web store"
    | "Staff grants"
    | "Combat"
    | "PvP",
  reps = 0,
  silver = 0,
) => {
  const userIds = Array.isArray(recipients) ? recipients : [recipients];
  if (!userIds.length || (!reps && !silver)) return;
  // Group rewards by each currency's direction so deductions cannot offset gains
  // before reconciliation sums gross movement. A mixed reward remains one event.
  let counter: string = source;
  if (source === "Quests" || source === "Streaks" || source === "Other rewards") {
    if (reps < 0) counter += " (−reps)";
    if (silver < 0) counter += " (−silver)";
  }
  const day = getUtcDayKey();
  const write = async () => {
    await mergeFlows(
      db,
      userIds.map((userId) => ({
        day,
        userId,
        source: counter,
        reps,
        silver,
        events: 1,
      })),
    );
  };
  // A failed transactional statement may already have rolled back the guarded credit.
  if (isTransactionClient(db)) return write();

  const work = write().catch((error: unknown) => {
    console.error("Economy counter unavailable", source, error);
  });
  try {
    after(work);
  } catch {
    // Scripts without a request scope must finish the same write before returning.
    await work;
  }
};
