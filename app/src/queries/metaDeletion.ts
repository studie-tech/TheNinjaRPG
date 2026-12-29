import { and, asc, eq, inArray, isNull, lt, lte, sql } from "drizzle-orm";
import { emailReminder, metaDeletion, sanctionTombstone } from "@/drizzle/schema";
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

/** Expire one batch of the oldest receipts using the completedAt index prefix. */
export const pruneMetaReceipts = (db: DrizzleClient) =>
  db
    .delete(metaDeletion)
    .where(lt(metaDeletion.completedAt, secondsFromNow(-90 * 86400)))
    .orderBy(metaDeletion.completedAt)
    .limit(10_000);

/** Remove only the matching, deduplicated provider hash, preserving all other sanction evidence. */
export const removeMetaSanctionHash = (db: DrizzleClient, hash: string) => {
  const hashes = sanctionTombstone.accountHashes;
  const path = sql`JSON_SEARCH(${hashes}, 'one', ${hash})`;
  return db
    .update(sanctionTombstone)
    .set({ accountHashes: sql`JSON_REMOVE(${hashes}, JSON_UNQUOTE(${path}))` })
    .where(sql`${path} IS NOT NULL`);
};

/** Scrub only matching signup copies, retaining the reminder row, opt-out and bonus eligibility. */
export const clearMetaReminderData = (
  db: DrizzleClient,
  userId: string,
  callNames: string[],
  obsoleteEmail: string | null,
) => {
  const copiedName = inArray(sql`BINARY ${emailReminder.callName}`, callNames);
  const staleAddress = sql`BINARY LOWER(${emailReminder.email}) = ${obsoleteEmail}`;
  // MySQL evaluates assignments left to right. Drizzle orders them by schema,
  // but validated must check the old address before email is blanked.
  return db.execute(sql`
    UPDATE ${emailReminder}
    SET validated = IF(${staleAddress}, FALSE, validated),
        email = IF(${staleAddress}, '', email),
        callName = IF(${copiedName}, NULL, callName)
    WHERE userId = ${userId} AND BINARY userId = ${userId}
      AND (${copiedName} OR ${staleAddress})
  `);
};
