import type { StaffAuditChanges } from "@/validators/staffAudit";

/** Publish only gameplay and entitlement fields; profile reasons and private account fields never enter the feed. */
export const buildStaffProfileAuditChanges = (
  before: Record<string, unknown>,
  after: Record<string, unknown>,
): StaffAuditChanges => {
  const fields = [
    "role",
    "staffAccount",
    "rank",
    "bloodlineId",
    "bloodlineReskinId",
    "sageModeId",
    "villageId",
    "isElder",
    "rankedLp",
  ] as const;
  return fields.flatMap((field) => {
    const old = before[field] ?? null;
    const next = after[field];
    if (next === undefined || old === next) return [];
    if (!(next === null || ["number", "boolean", "string"].includes(typeof next)))
      return [];
    return [
      {
        field,
        before: old as string | number | boolean | null,
        after: next as string | number | boolean | null,
      },
    ];
  });
};
