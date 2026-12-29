import * as Sentry from "@sentry/nextjs";
import { nanoid } from "nanoid";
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
export const processMetaDeletions = async (code?: string) => {
  try {
    const now = new Date();
    const [jobs] = await Promise.all([
      listDueMetaDeletions(drizzleDB, now, code),
      code ? undefined : pruneMetaReceipts(drizzleDB),
    ]);
    // Leave room for the remaining hourly tasks. A started receipt can still
    // need five ten-second Clerk calls, so stop claiming after ten seconds.
    const claimDeadline = now.getTime() + 10_000;
    for (const job of jobs) {
      if (!code && Date.now() >= claimDeadline) break;
      const leaseId = nanoid();
      const claim = await claimMetaDeletion(drizzleDB, job.code, leaseId, now);
      if (claim.rowsAffected !== 1) continue;
      try {
        if (!job.encryptedId) throw new Error("Missing pending ID");
        const id = decryptToken(job.encryptedId, metaQueueKey(job.code));
        const outcome = await removeFacebookLogin(id, job.issuedAt);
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
          extra: { attempt: job.attempts + 1, receiptPrefix: job.code.slice(0, 12) },
        });
      }
    }
  } catch {
    Sentry.captureException(new Error("Facebook deletion queue unavailable"), {
      tags: { task: "meta-deletion" },
    });
  }
};
