import { createHash } from "node:crypto";
import { nanoid } from "nanoid";
import {
  type AuditedContentType,
  completeContentAudit,
  insertContentAuditIntentBatch,
  insertContentAuditIntents,
} from "@/queries/contentAudit";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import {
  isStaffAuditConflict,
  requireStaffAuditWrite,
} from "@/server/utils/staffAudit";
import { getNextUserSnapshotAt } from "@/utils/time";

/** Admit bounded content revision facts and affected staff identities without publishing hidden content or editor prose. */
export const prepareContentAudit = async (
  client: Pick<DrizzleClient, "execute">,
  actorId: string,
  type: AuditedContentType,
  entry: { id: string; updatedAt: Date; hidden?: boolean; name?: string },
  next: { hidden?: boolean },
  operation: "adjust" | "remove" = "adjust",
  updatedAt = getNextUserSnapshotAt(entry.updatedAt),
) => {
  const correlationId = nanoid();
  const inserted = await insertContentAuditIntents(
    client,
    contentAuditIntent(actorId, type, entry, next, operation, updatedAt, correlationId),
  );
  return inserted.rowsAffected > 0
    ? { correlationId, previousUpdatedAt: entry.updatedAt, updatedAt }
    : null;
};

/** Admit a whole locked definition family with one receipt insert and one publication key. */
export const prepareContentAuditBatch = async (
  client: Pick<DrizzleClient, "execute">,
  actorId: string,
  type: AuditedContentType,
  entries: { original: ContentAuditEntry; updated: { hidden?: boolean } }[],
  updatedAt: Date,
) => {
  const correlationId = nanoid();
  const inserted = await insertContentAuditIntentBatch(
    client,
    entries.map(({ original, updated }) =>
      contentAuditIntent(
        actorId,
        type,
        original,
        updated,
        "adjust",
        updatedAt,
        correlationId,
      ),
    ),
  );
  return inserted.rowsAffected >= entries.length
    ? { correlationId, receiptCount: inserted.rowsAffected }
    : null;
};

const contentAuditIntent = (
  actorId: string,
  type: AuditedContentType,
  entry: ContentAuditEntry,
  next: { hidden?: boolean },
  operation: "adjust" | "remove",
  updatedAt: Date,
  correlationId: string,
) => {
  const hidden = entry.hidden || next.hidden;
  const publicId = hidden
    ? createHash("sha256").update(`${type}:${entry.id}`).digest("hex")
    : entry.id;
  return {
    correlationId,
    actorId,
    type,
    definitionId: entry.id,
    publicSourceId: hidden ? null : entry.id,
    changes: [
      {
        field: "definitionVersion",
        before: entry.updatedAt.toISOString(),
        after: operation === "remove" ? null : updatedAt.toISOString(),
      },
    ],
    assets: [
      {
        type,
        operation,
        definitionId: publicId,
        ...(hidden ? {} : { name: entry.name }),
        instanceId: null,
        quantity: 1,
      },
    ],
  } satisfies Parameters<typeof insertContentAuditIntents>[1];
};

type ContentAuditEntry = {
  id: string;
  updatedAt: Date;
  hidden?: boolean;
  name?: string;
};

/**
 * A DELETE cannot also UPDATE its receipt. Only the definition deletion and receipt
 * publication share this short transaction; retryable ancillary cleanup stays outside.
 */
export const runContentAuditDeletion = async (
  client: DrizzleClient,
  actorId: string,
  type: AuditedContentType,
  entry: { id: string; updatedAt: Date; hidden?: boolean; name?: string },
  work: (database: DrizzleClient) => Promise<{ rowsAffected: number }>,
) => {
  try {
    await retryOnDeadlock(() =>
      client.transaction(async (tx) => {
        const receipt = await prepareContentAudit(
          tx,
          actorId,
          type,
          entry,
          {},
          "remove",
        );
        if (!receipt) return requireStaffAuditWrite(0);
        requireStaffAuditWrite((await work(tx)).rowsAffected, 1);
        requireStaffAuditWrite(
          (await completeContentAudit(tx, receipt.correlationId)).rowsAffected,
        );
      }),
    );
    return true;
  } catch (error) {
    if (isStaffAuditConflict(error)) return false;
    throw error;
  }
};
