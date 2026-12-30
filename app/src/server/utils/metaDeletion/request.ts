import { createHmac } from "node:crypto";
import { constantTimeEquals } from "@/server/utils/constantTime";
import { getIpHashSecret } from "@/server/utils/ipHash";
import { decryptToken, encryptToken } from "@/server/utils/tokenEncryption";
import { MINUTE_S, WEEK_S } from "@/utils/time";
import {
  type MetaDeletionPayload,
  metaDeletionPayloadSchema,
} from "@/validators/metaDeletion";

/** Meta signs the encoded payload, including any fields this app does not consume. */
export const verifyMetaDeletion = (signed: string, secret: string) => {
  const [signature, body, ...extra] = signed.split(".");
  if (!secret || !signature || !body || extra.length || !/^[\w-]+$/.test(body))
    return null;
  const expected = createHmac("sha256", secret).update(body).digest("base64url");
  if (!constantTimeEquals(signature, expected)) return null;

  try {
    const data = metaDeletionPayloadSchema.parse(
      JSON.parse(Buffer.from(body, "base64url").toString("utf8")),
    );
    // Bound replays even after receipt expiry. Allow delayed delivery and modest clock skew.
    const age = Date.now() / 1000 - data.issued_at;
    if (age < -5 * MINUTE_S || age > WEEK_S) return null;
    return data;
  } catch {
    return null;
  }
};

/** Bind each encrypted ID to its receipt independently of Facebook app secret rotation. */
const metaQueueKey = (code: string) =>
  createHmac("sha256", getIpHashSecret())
    .update(`meta-deletion:queue:${code}`)
    .digest();

/** Derive a stable receipt for duplicate deliveries and encrypt the pending provider ID. */
export const prepareMetaDeletion = (data: MetaDeletionPayload) => {
  const code = createHmac("sha256", getIpHashSecret())
    .update(`meta-deletion:receipt:${data.issued_at}:${data.user_id}`)
    .digest("hex");
  return {
    code,
    encryptedId: encryptToken(data.user_id, metaQueueKey(code)),
    issuedAt: new Date(data.issued_at * 1000),
  };
};

/** Recover the pending Facebook ID. An unreadable job must stay eligible for retry. */
export const decryptMetaIdentifier = (job: {
  code: string;
  encryptedId: string | null;
}) => {
  if (!job.encryptedId) throw new Error("Missing pending ID");
  return decryptToken(job.encryptedId, metaQueueKey(job.code));
};
