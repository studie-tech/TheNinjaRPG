import { open, unlink } from "node:fs/promises";
import { archiveManifest } from "@/queries/pvpArchive";
import { drizzleDB, type DrizzleClient } from "@/server/db";
import {
  type ArchiveStorage,
  decodeFile,
  privateStorage,
} from "@/server/utils/pvpArchive/storage";

/** UTC half-open interval by battle start, with one JSON line per unique battle. */
export const exportPvp = async (
  db: DrizzleClient,
  storage: ArchiveStorage,
  from: Date,
  to: Date,
  output: string,
) => {
  if (!(from < to) || !output)
    throw new Error("Usage: bun scripts/export-pvp.ts FROM TO OUTPUT.jsonl");
  const manifest = await archiveManifest(db, from, to);
  const file = await open(output, "wx", 0o600);
  const seen = new Set<string>();
  let unverified = 0;
  try {
    for (const receipt of manifest) {
      if (!receipt.verifiedAt || !receipt.fileKey) {
        unverified += receipt.battles;
        continue;
      }
      const battles = decodeFile(await storage.read(receipt.fileKey), receipt);
      for (const battle of battles) {
        const at = new Date(battle.startedAt);
        if (at < from || at >= to || seen.has(battle.battle)) continue;
        seen.add(battle.battle);
        await file.writeFile(JSON.stringify(battle) + "\n");
      }
    }
  } catch {
    await unlink(output);
    throw new Error("Archive export failed. Check file access and integrity.");
  } finally {
    await file.close();
  }
  return { exported: seen.size, unverifiedInOverlappingBatches: unverified };
};

if (import.meta.main) {
  const [from, to, output] = process.argv.slice(2);
  console.log(
    await exportPvp(
      drizzleDB,
      privateStorage(),
      new Date(from ?? ""),
      new Date(to ?? ""),
      output ?? "",
    ),
  );
}
