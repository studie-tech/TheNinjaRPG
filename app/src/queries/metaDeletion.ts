import { and, asc, eq, isNull, lt, lte, sql } from "drizzle-orm";
import { metaDeletion, sanctionTombstone } from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { secondsFromNow } from "@/utils/time";

/** Retries must never put an identifier back into a completed receipt. */
export const enqueueMetaDeletion = (
  db: DrizzleClient,
  request: { code: string; encryptedId: string; issuedAt: Date },
) =>
  db
    .insert(metaDeletion)
    .values(request)
    .onDuplicateKeyUpdate({
      set: { code: request.code },
    });

/** Expose only progress information to the public receipt handler. */
export const lookupMetaReceipt = (db: DrizzleClient, code: string) =>
  db.query.metaDeletion.findFirst({
    columns: { completedAt: true, attempts: true },
    where: eq(metaDeletion.code, code),
  });

const due = (now: Date, code?: string) =>
  and(
    code ? eq(metaDeletion.code, code) : undefined,
    isNull(metaDeletion.completedAt),
    lte(metaDeletion.nextAttemptAt, now),
  );

/** Fetch one requested receipt or the oldest due batch for the hourly cleaner. */
export const listDueMetaDeletions = (db: DrizzleClient, now: Date, code?: string) =>
  db.query.metaDeletion.findMany({
    where: due(now, code),
    orderBy: asc(metaDeletion.nextAttemptAt),
    limit: 5,
  });

/** The next retry also bounds a lease if a worker terminates mid-request. */
export const claimMetaDeletion = (
  db: DrizzleClient,
  code: string,
  leaseId: string,
  now: Date,
) =>
  db
    .update(metaDeletion)
    .set({
      leaseId,
      attempts: sql`${metaDeletion.attempts} + 1`,
      nextAttemptAt: secondsFromNow(10 * 60),
    })
    .where(due(now, code));

/** Release the owned lease, retaining the encrypted ID only for a daily review retry. */
export const finishMetaDeletionAttempt = (
  db: DrizzleClient,
  code: string,
  leaseId: string,
  outcome: "review" | "complete",
) =>
  db
    .update(metaDeletion)
    .set(
      outcome === "review"
        ? { leaseId: null, nextAttemptAt: secondsFromNow(86400) }
        : { encryptedId: null, leaseId: null, completedAt: new Date() },
    )
    .where(and(eq(metaDeletion.code, code), eq(metaDeletion.leaseId, leaseId)));

/** Expire only completed receipts after the status retention period. */
export const pruneMetaReceipts = (db: DrizzleClient) =>
  db
    .delete(metaDeletion)
    .where(lt(metaDeletion.completedAt, secondsFromNow(-90 * 86400)));

/** Remove only the matching, deduplicated provider hash, preserving all other sanction evidence. */
export const removeMetaSanctionHash = (db: DrizzleClient, hash: string) => {
  const hashes = sanctionTombstone.accountHashes;
  const path = sql`JSON_SEARCH(${hashes}, 'one', ${hash})`;
  return db
    .update(sanctionTombstone)
    .set({ accountHashes: sql`JSON_REMOVE(${hashes}, JSON_UNQUOTE(${path}))` })
    .where(sql`${path} IS NOT NULL`);
};
