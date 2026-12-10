import type { UserData } from "@/drizzle/schema";
import type { StaffAuditChanges } from "@/validators/staffAudit";

type RewardAuditState = Pick<
  UserData,
  | "money"
  | "seichiSilver"
  | "earnedExperience"
  | "petExperience"
  | "reputationPoints"
  | "villagePrestige"
  | "skillPoints"
  | "medicalExperience"
  | "huntingExperience"
  | "craftingExperience"
  | "gatheringExperience"
  | "sageMasteryExperience"
  | "ninjutsuMastery"
  | "genjutsuMastery"
  | "taijutsuMastery"
  | "bukijutsuMastery"
  | "bloodlineMastery"
  | "sageMastery"
  | "rank"
  | "villageId"
  | "masteryRanks"
>;

/** Publish actual reward deltas, including capped gains and caller overrides, without exposing account balances. */
export const buildStaffRewardAuditChanges = (
  before: RewardAuditState,
  after: RewardAuditState,
): StaffAuditChanges => {
  const fields = [
    "money",
    "seichiSilver",
    "earnedExperience",
    "petExperience",
    "reputationPoints",
    "villagePrestige",
    "skillPoints",
    "medicalExperience",
    "huntingExperience",
    "craftingExperience",
    "gatheringExperience",
    "sageMasteryExperience",
    "ninjutsuMastery",
    "genjutsuMastery",
    "taijutsuMastery",
    "bukijutsuMastery",
    "bloodlineMastery",
    "sageMastery",
  ] as const;
  const changes: StaffAuditChanges = fields.flatMap((field) => {
    const delta = after[field] - before[field];
    return delta
      ? [
          {
            field: field === "earnedExperience" ? "experience" : field,
            effect: "delta",
            before: null,
            after: delta,
          },
        ]
      : [];
  });
  for (const field of ["rank", "villageId"] as const) {
    if (before[field] !== after[field])
      changes.push({ field, before: before[field], after: after[field] });
  }
  if (JSON.stringify(before.masteryRanks) !== JSON.stringify(after.masteryRanks)) {
    changes.push({
      field: "masteryRanks",
      before: JSON.stringify(before.masteryRanks),
      after: JSON.stringify(after.masteryRanks),
    });
  }
  return changes;
};
