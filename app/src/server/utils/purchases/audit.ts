import type { DrizzleClient } from "@/server/db";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import type { StaffAuditAssets, StaffAuditChanges } from "@/validators/staffAudit";

/** Record confirmed game benefits without payment metadata; retired buyers cannot block owed delivery. */
export const preparePurchaseStaffAudit = async (
  client: Pick<DrizzleClient, "execute">,
  input: {
    actorId: string;
    targetId: string;
    kind: "PURCHASE_GIFT" | "PURCHASE_BENEFIT";
    systemActor?: boolean;
    correlationId?: string;
    /** System fulfillment can describe the received value without attributing a retired actor’s loss. */
    fallbackChanges?: StaffAuditChanges;
    changes: StaffAuditChanges;
    assets?: StaffAuditAssets;
  },
) => {
  const { fallbackChanges, ...audit } = input;
  return (
    (await prepareStaffAudit(client, { ...audit, allowBannedActor: true })) ??
    prepareStaffAudit(client, {
      ...audit,
      changes: fallbackChanges ?? audit.changes,
      actorId: input.targetId,
      systemActor: true,
      allowBannedActor: true,
    })
  );
};
