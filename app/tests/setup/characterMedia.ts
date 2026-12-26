import { createHash } from "node:crypto";
import { gzipSync } from "node:zlib";

/** Pack a character definition with the revision of the bytes delivered by the CDN. */
export const packCharacterMedia = (url: string, value: unknown) => {
  const packed = gzipSync(JSON.stringify(value));
  return {
    packed,
    reference: {
      url,
      sha256: createHash("sha256").update(packed).digest("hex"),
      bytes: packed.length,
    },
  };
};
