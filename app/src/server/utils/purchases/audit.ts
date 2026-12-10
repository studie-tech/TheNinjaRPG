import type { DrizzleClient } from "@/server/db";
import { prepareStaffAudit } from "@/server/utils/staffAudit";
import type { StaffAuditAssets, StaffAuditChanges } from "@/validators/staffAudit";

/** Record confirmed game benefits without payment metadata; retired buyers cannot block owed delivery. */
export const preparePurchaseStaffAudit = async (
  client: Pick<DrizzleClient, "execute">,
  input: {
    actorId: string;
    targetId: string;
    kind: "PURCHASE_GIFT";
    changes: StaffAuditChanges;
    assets?: StaffAuditAssets;
  },
) =>
  (await prepareStaffAudit(client, { ...input, allowBannedActor: true })) ??
  prepareStaffAudit(client, {
    ...input,
    actorId: input.targetId,
    systemActor: true,
    allowBannedActor: true,
  });
