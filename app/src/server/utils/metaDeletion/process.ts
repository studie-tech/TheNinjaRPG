import * as Sentry from "@sentry/nextjs";
import { nanoid } from "nanoid";
import type { MetaDeletionJob } from "@/queries/metaDeletion";
import {
  claimMetaDeletion,
  finishMetaDeletionAttempt,
  listDueMetaDeletions,
  pruneMetaReceipts,
  removeMetaSanctionHash,
} from "@/queries/metaDeletion";
import { drizzleDB } from "@/server/db";
import { removeFacebookLogin } from "@/server/utils/metaDeletion/clerk";
import { metaQueueKey } from "@/server/utils/metaDeletion/request";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { hashSanctionIdentifier } from "@/server/utils/sanctionTombstone";
import { decryptToken } from "@/server/utils/tokenEncryption";

/** Run after acceptance and from the cleaner. Never send provider IDs, Clerk responses,
 * raw exceptions or database parameters to error reporting.
 */
export const processMetaDeletions = async (accepted?: MetaDeletionJob) => {
  if (accepted) return processDueDeletions(accepted);
  // A backlog of expired receipts must not consume the queue's claim window.
  await Promise.all([
    processDueDeletions(),
    retryOnDeadlock(() => pruneMetaReceipts(drizzleDB)).catch(() => {
      Sentry.captureException(new Error("Facebook receipt cleanup failed"), {
        tags: { task: "meta-deletion" },
      });
    }),
  ]);
};

const processDueDeletions = async (accepted?: MetaDeletionJob) => {
  try {
    const now = new Date();
    // Duplicate callbacks share the same signed ID and issue time for this code.
    const jobs = accepted ? [accepted] : await listDueMetaDeletions(drizzleDB, now);
    // Leave room for the remaining hourly tasks. A started receipt can still
    // need five ten-second Clerk calls, so stop claiming after ten seconds.
    const claimDeadline = now.getTime() + 10_000;
    for (const job of jobs) {
      if (!accepted && Date.now() >= claimDeadline) break;
      const leaseId = nanoid();
      const claim = await claimMetaDeletion(drizzleDB, job.code, leaseId, now);
      if (claim.rowsAffected !== 1) continue;
      try {
        if (!job.encryptedId) throw new Error("Missing pending ID");
        const id = decryptToken(job.encryptedId, metaQueueKey(job.code));
        const outcome = await removeFacebookLogin(id, job.issuedAt);
        // The claim already schedules a retry after the daily email sync window.
        if (outcome === "retry") continue;
        const hash = hashSanctionIdentifier("oauth", `facebook:${id}`);
        await retryOnDeadlock(() => removeMetaSanctionHash(drizzleDB, hash));
        const result = await finishMetaDeletionAttempt(
          drizzleDB,
          job.code,
          leaseId,
          outcome ?? "complete",
        );
        if (result.rowsAffected !== 1) throw new Error("Lost lease");
        if (outcome === "review") {
          // A receipt prefix lets staff locate the job without disclosing the status URL.
          Sentry.captureException(new Error("Facebook-linked email needs review"), {
            tags: { task: "meta-deletion" },
            extra: { receiptPrefix: job.code.slice(0, 12) },
          });
        }
      } catch {
        Sentry.captureException(new Error("Facebook data deletion needs a retry"), {
          tags: { task: "meta-deletion" },
          extra: {
            receiptPrefix: job.code.slice(0, 12),
            ...("attempts" in job ? { attempt: job.attempts + 1 } : {}),
          },
        });
      }
    }
  } catch {
    Sentry.captureException(new Error("Facebook deletion queue unavailable"), {
      tags: { task: "meta-deletion" },
    });
  }
};
