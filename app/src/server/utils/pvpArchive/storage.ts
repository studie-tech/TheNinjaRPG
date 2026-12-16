import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { UTApi, UTFile } from "uploadthing/server";
import type { ArchivedBattle } from "./summarize";

export type ArchiveStorage = {
  upload: (bytes: Uint8Array, digest: string) => Promise<string>;
  read: (key: string) => Promise<Uint8Array | null>;
  remove: (key: string) => Promise<void>;
};

export const privateStorage = (): ArchiveStorage => {
  const token = process.env.PVP_ARCHIVE_TOKEN;
  if (!token) throw new Error("Missing private archive token");
  const api = new UTApi({ token });
  return {
    async upload(bytes, digest) {
      const file = new UTFile([new Uint8Array(bytes)], `pvp-${digest}.jsonl.gz`, {
        type: "application/gzip",
      });
      const result = await api.uploadFiles(file, {
        acl: "private",
        signal: AbortSignal.timeout(30000),
      });
      if (!result.data) throw new Error("Archive upload failed");
      return result.data.key;
    },
    async read(key) {
      const { ufsUrl } = await api.generateSignedURL(key, { expiresIn: 60 });
      const response = await fetch(ufsUrl, {
        cache: "no-store",
        signal: AbortSignal.timeout(15000),
      });
      if (response.status === 404) return null;
      if (!response.ok) throw new Error("Archive download failed");
      return new Uint8Array(await response.arrayBuffer());
    },
    async remove(key) {
      await api.deleteFiles(key);
    },
  };
};

export const checksum = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

export const decodeFile = (
  bytes: Uint8Array | null,
  receipt: { digest: string; bytes: number; battles: number },
) => {
  if (!bytes || bytes.length !== receipt.bytes || checksum(bytes) !== receipt.digest)
    throw new Error("Archive checksum mismatch");
  const rows = gunzipSync(bytes)
    .toString()
    .trimEnd()
    .split("\n")
    .map((line) => JSON.parse(line) as ArchivedBattle);
  if (
    rows.length !== receipt.battles ||
    new Set(rows.map((r) => r.battle)).size !== rows.length ||
    rows.some(
      (r) => r.schema !== 1 || !r.battle || !r.events.length || r.players.length < 2,
    )
  )
    throw new Error("Invalid archive batch");
  return rows;
};
