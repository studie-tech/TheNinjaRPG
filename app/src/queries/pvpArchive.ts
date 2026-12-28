import {
  and,
  asc,
  eq,
  gt,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from "drizzle-orm";
import {
  battle,
  battleAction,
  battleHistory,
  pvpArchive as files,
  pvpArchiveOpening as openings,
} from "@/drizzle/schema";
import type { DrizzleClient } from "@/server/db";
import { DAY_S, HOUR_S, secondsFromDate } from "@/utils/time";

type Opening = typeof openings.$inferSelect;
type FileRow = typeof files.$inferSelect;

export const saveArchiveOpening = (db: DrizzleClient, row: Opening) =>
  db
    .insert(openings)
    .values(row)
    .onDuplicateKeyUpdate({
      set: {
        snapshot: sql`IF(${openings.version} < ${row.version}, VALUES(snapshot), ${openings.snapshot})`,
        version: sql`GREATEST(${openings.version}, ${row.version})`,
      },
    });

export const dueOpenings = (db: DrizzleClient, now: Date) =>
  db
    .select()
    .from(openings)
    .where(lte(openings.dueAt, now))
    .orderBy(asc(openings.dueAt), asc(openings.battleId))
    .limit(12);
export const retryOpenings = (db: DrizzleClient, ids: string[], now: Date) =>
  db
    .update(openings)
    .set({ dueAt: secondsFromDate(HOUR_S, now) })
    .where(inArray(openings.battleId, ids));
export const expireOpenings = (db: DrizzleClient, now: Date) =>
  db
    .delete(openings)
    .where(lt(openings.createdAt, secondsFromDate(-3 * DAY_S, now)))
    .orderBy(openings.createdAt)
    .limit(500);

export const archiveHistory = (db: DrizzleClient, ids: string[]) =>
  db
    .select({
      battleId: battleHistory.battleId,
      attacker: battleHistory.attackedId,
      defender: battleHistory.defenderId,
      a: battleHistory.attackerOutcome,
      d: battleHistory.defenderOutcome,
    })
    .from(battleHistory)
    .where(inArray(battleHistory.battleId, ids));

/** Battles still in play. Abandoned fights are only removed by the daily cleanup. */
export const liveBattleIds = (db: DrizzleClient, ids: string[]) =>
  db.select({ id: battle.id }).from(battle).where(inArray(battle.id, ids));

/**
 * Keep the large opening replay out of the result. Limit reads even for unusually long matches.
 * Read in unique-key order so large replays are never filesorted (MySQL "Out of sort memory").
 */
export const archiveSteps = (db: DrizzleClient, id: string, after: number) =>
  db
    .select({
      version: battleAction.battleVersion,
      round: battleAction.battleRound,
      actor: battleAction.userId,
      action: battleAction.actionId,
      at: battleAction.createdAt,
      replay: battleAction.replay,
    })
    .from(battleAction, { forceIndex: "BattleAction_round_key" })
    .where(
      and(eq(battleAction.battleId, id), sql`${battleAction.battleVersion} > ${after}`),
    )
    .orderBy(asc(battleAction.battleVersion), asc(battleAction.battleRound))
    .limit(50);

export const consumeOpenings = (db: Pick<DrizzleClient, "delete">, rows: Opening[]) =>
  db
    .delete(openings)
    .where(
      or(
        ...rows.map((r) =>
          and(eq(openings.battleId, r.battleId), eq(openings.version, r.version)),
        ),
      ),
    );
export const stageFile = (db: Pick<DrizzleClient, "insert">, row: FileRow) =>
  db.insert(files).values(row);

export const pendingFiles = (db: DrizzleClient, after?: FileRow) =>
  db
    .select()
    .from(files)
    .where(
      and(
        isNull(files.verifiedAt),
        isNotNull(files.payload),
        after
          ? or(
              gt(files.createdAt, after.createdAt),
              and(eq(files.createdAt, after.createdAt), gt(files.digest, after.digest)),
            )
          : undefined,
      ),
    )
    .orderBy(asc(files.createdAt), asc(files.digest))
    .limit(4);

export const linkFile = (db: DrizzleClient, digest: string, key: string) =>
  db
    .update(files)
    .set({ fileKey: key })
    .where(
      and(eq(files.digest, digest), isNull(files.fileKey), isNotNull(files.payload)),
    );
export const verifyFile = (db: DrizzleClient, digest: string, key: string, now: Date) =>
  db
    .update(files)
    .set({ verifiedAt: now, payload: null })
    .where(
      and(
        eq(files.digest, digest),
        eq(files.fileKey, key),
        isNull(files.verifiedAt),
        isNotNull(files.payload),
      ),
    );
export const unlinkFile = (db: DrizzleClient, digest: string, key: string) =>
  db
    .update(files)
    .set({ fileKey: null })
    .where(
      and(eq(files.digest, digest), eq(files.fileKey, key), isNull(files.verifiedAt)),
    );

export const expireFiles = (db: DrizzleClient, now: Date) =>
  db
    .update(files)
    .set({ payload: null })
    .where(
      and(
        isNull(files.verifiedAt),
        isNotNull(files.payload),
        lt(files.createdAt, secondsFromDate(-3 * DAY_S, now)),
      ),
    )
    .limit(100);

export const archiveManifest = (db: DrizzleClient, from: Date, to: Date) =>
  db
    .select({
      digest: files.digest,
      bytes: files.bytes,
      battles: files.battles,
      fileKey: files.fileKey,
      verifiedAt: files.verifiedAt,
      firstAt: files.firstAt,
      lastAt: files.lastAt,
    })
    .from(files)
    .where(and(lt(files.firstAt, to), gte(files.lastAt, from)))
    .orderBy(asc(files.firstAt), asc(files.digest));
