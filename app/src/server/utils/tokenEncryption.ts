import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * Stored tokens are encrypted with AES-256-GCM. The format is
 * `v1.<iv>.<auth tag>.<ciphertext>` in base64url, so a key rotation can add a version.
 */
export const encryptToken = (plain: string, key: Buffer) => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [
    "v1",
    iv.toString("base64url"),
    cipher.getAuthTag().toString("base64url"),
    ciphertext.toString("base64url"),
  ].join(".");
};

/** Decrypt a stored token; throws when the key is wrong or the value was tampered with. */
export const decryptToken = (stored: string, key: Buffer) => {
  const [version, iv, tag, ciphertext] = stored.split(".");
  if (version !== "v1" || !iv || !tag || ciphertext === undefined)
    throw new Error("Unsupported token format");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertext, "base64url")),
    decipher.final(),
  ]).toString("utf8");
};
