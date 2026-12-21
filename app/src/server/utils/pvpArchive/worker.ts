import { gzipSync } from "node:zlib";
import * as Sentry from "@sentry/nextjs";
import type { pvpArchive, pvpArchiveOpening } from "@/drizzle/schema";
import {
  archiveHistory,
  consumeOpenings,
  dueOpenings,
  expireFiles,
  expireOpenings,
  linkFile,
  liveBattleIds,
  pendingFiles,
  retryOpenings,
  stageFile,
  unlinkFile,
  verifyFile,
} from "@/queries/pvpArchive";
import type { DrizzleClient } from "@/server/db";
import { retryOnDeadlock } from "@/server/utils/mysqlErrors";
import { DAY_S, secondsFromDate } from "@/utils/time";
import { type ArchiveStorage, checksum, decodeFile } from "./storage";
import { type ArchivedBattle, summarize } from "./summarize";

type FileRow = typeof pvpArchive.$inferSelect;
type Entry = { row: typeof pvpArchiveOpening.$inferSelect; battle: ArchivedBattle };

const stage = async (db: DrizzleClient, entries: Entry[], now: Date): Promise<void> => {
  const payload = gzipSync(
    `${entries.map((e) => JSON.stringify(e.battle)).join("\n")}\n`,
  );
  if (payload.length > 512 * 1024) {
    if (entries.length === 1 && entries[0]) {
      await retryOpenings(db, [entries[0].row.battleId], now);
      Sentry.captureMessage("Oversized PvP archive record", "error");
      return;
    }
    const middle = Math.floor(entries.length / 2);
    await stage(db, entries.slice(0, middle), now);
    await stage(db, entries.slice(middle), now);
    return;
  }
  const dates = entries.map((e) => e.row.createdAt.getTime());
  const file = {
    digest: checksum(payload),
    firstAt: new Date(Math.min(...dates)),
    lastAt: new Date(Math.max(...dates)),
    createdAt: now,
    verifiedAt: null,
    battles: entries.length,
    bytes: payload.length,
    payload,
    fileKey: null,
  };
  // MySQL cannot both consume version-guarded openings and insert their retry payload
  // in one statement. A concurrent lobby update must roll back the entire handoff.
  await retryOnDeadlock(() =>
    db.transaction(async (tx) => {
      const result = await consumeOpenings(
        tx,
        entries.map((e) => e.row),
      );
      if (result.rowsAffected !== entries.length)
        throw new Error("Archive openings changed");
      await stageFile(tx, file);
    }),
  );
};

const publish = async (
  db: DrizzleClient,
  storage: ArchiveStorage,
  file: FileRow,
  now: Date,
) => {
  if (!file.payload) return 0;
  let key = file.fileKey;
  if (!key) {
    key = await storage.upload(file.payload, file.digest);
    if (!(await linkFile(db, file.digest, key)).rowsAffected) {
      await storage.remove(key);
      return 0;
    }
  }
  const downloaded = await storage.read(key);
  try {
    decodeFile(downloaded, file);
  } catch {
    if ((await unlinkFile(db, file.digest, key)).rowsAffected)
      await storage.remove(key);
    throw new Error("Unverified PvP archive");
  }
  return (await verifyFile(db, file.digest, key, now)).rowsAffected ? file.battles : 0;
};

/** Stage independently of object storage. Leave headroom for the final signed read. */
export const archivePvp = async (
  db: DrizzleClient,
  storage: ArchiveStorage,
  now = new Date(),
) => {
  const deadline = Date.now() + 210000;
  const [stale, expired] = await Promise.all([
    expireOpenings(db, now),
    expireFiles(db, now),
  ]);
  if (stale.rowsAffected || expired.rowsAffected)
    Sentry.captureMessage("PvP archive data expired before verification", "error");
  let deferred = 0;
  let verified = 0;
  let failures = 0;
  for (let batch = 0; batch < 8 && Date.now() < deadline; batch++) {
    const rows = await dueOpenings(db, now);
    if (!rows.length) break;
    const ids = rows.map((r) => r.battleId);
    const [history, live] = await Promise.all([
      archiveHistory(db, ids),
      liveBattleIds(db, ids),
    ]);
    const liveIds = new Set(live.map((b) => b.id));
    const ready: Entry[] = [];
    const retry: string[] = [];
    const results = await Promise.allSettled(
      rows.map((row) => summarize(db, row, history, liveIds, now)),
    );
    for (const [i, result] of results.entries()) {
      const row = rows[i];
      if (!row) continue;
      if (result.status === "fulfilled" && result.value)
        ready.push({ row, battle: result.value });
      else {
        retry.push(row.battleId);
        if (
          result.status === "rejected" ||
          row.createdAt < secondsFromDate(-2 * DAY_S, now)
        )
          failures++;
      }
    }
    deferred += retry.length;
    if (retry.length) await retryOpenings(db, retry, now);
    if (ready.length) await stage(db, ready, now);
  }
  let cursor: FileRow | undefined;
  for (let page = 0; page < 6 && Date.now() < deadline; page++) {
    const files: FileRow[] = await pendingFiles(db, cursor);
    if (!files.length) break;
    const results = await Promise.allSettled(
      files.map((file) => publish(db, storage, file, now)),
    );
    for (const result of results) {
      if (result.status === "fulfilled") verified += result.value;
      else failures++;
    }
    cursor = files.at(-1);
  }
  if (failures) Sentry.captureMessage("PvP archive needs attention", "error");
  return {
    verified,
    deferred,
    failures,
    stale: stale.rowsAffected,
    expired: expired.rowsAffected,
  };
};
