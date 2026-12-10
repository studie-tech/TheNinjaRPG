import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import type { UserRole } from "@/drizzle/constants";
import { completeStaffAudit, insertStaffAuditIntent } from "@/queries/staffAudit";
import type { DrizzleClient, DrizzleTransaction } from "@/server/db";
import { isMysqlDuplicateKeyError, retryOnDeadlock } from "@/server/utils/mysqlErrors";
import {
  type STAFF_AUDIT_KINDS,
  type StaffAuditAssets,
  type StaffAuditChanges,
  staffAuditAssetsSchema,
  staffAuditChangesSchema,
} from "@/validators/staffAudit";

/** Keep hidden definitions linkable across public receipts without exposing catalog IDs or names. */
export const publicStaffAuditDefinition = (
  type: string,
  entry: { id: string; name?: string; hidden?: boolean },
) =>
  entry.hidden
    ? { definitionId: createHash("sha256").update(`${type}:${entry.id}`).digest("hex") }
    : { definitionId: entry.id, ...(entry.name ? { name: entry.name } : {}) };

/** A pending row never asserts that value moved; a supplied ID lets independent pending records be prepared together. */
export const prepareStaffAudit = async (
  client: Pick<DrizzleClient, "execute">,
  input: StaffAuditInput,
  id = nanoid(),
) => {
  staffAuditChangesSchema.parse(input.changes);
  staffAuditAssetsSchema.parse(input.assets ?? []);
  const inserted = await insertStaffAuditIntent(client, id, input);
  return inserted.rowsAffected === 1 ? id : null;
};

const conflict = new Error("Audited mutation changed concurrently");
/** Recognize a lost grant guard without hiding unexpected database failures. */
export const isStaffAuditConflict = (error: unknown) => error === conflict;
/** Abort the entire operation when an expected account, balance or owned copy did not match. */
export const requireStaffAuditWrite = (rowsAffected: number, expected?: number) => {
  if (expected === undefined ? rowsAffected === 0 : rowsAffected !== expected)
    throw conflict;
};

/** For variable INSERT/DELETE sets, one joined UPDATE cannot both deliver every row and insert the audit receipt. */
export const runStaffAuditTransaction = async <T>(
  client: DrizzleClient,
  input: StaffAuditInput,
  work: (tx: DrizzleTransaction, id: string) => Promise<T>,
) => {
  try {
    const value = await retryOnDeadlock(() =>
      client.transaction(async (tx) => {
        const id = await prepareStaffAudit(tx, input);
        if (!id) throw conflict;
        const result = await work(tx, id);
        requireStaffAuditWrite(
          (
            await completeStaffAudit(
              tx,
              id,
              input.kind === "DEBUG_COPY" ? input.sourceId : undefined,
            )
          ).rowsAffected,
          1,
        );
        return result;
      }),
    );
    return { committed: true as const, value };
  } catch (error) {
    if (error === conflict || isMysqlDuplicateKeyError(error))
      return { committed: false as const };
    throw error;
  }
};

export type StaffAuditInput = {
  actorId: string;
  /** Confirmed external fulfillment can outlive its buyer; do not retain deleted identity. */
  systemActor?: boolean;
  actorRole?: UserRole;
  allowBannedActor?: boolean;
  targetId?: string | null;
  kind: (typeof STAFF_AUDIT_KINDS)[number];
  sourceId?: string | null;
  correlationId?: string;
  changes: StaffAuditChanges;
  assets?: StaffAuditAssets;
  reason?: string;
};
