import { beforeEach, expect, it } from "bun:test";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { GET } from "@/app/api/pvp-archive/route";
import {
  battleAction,
  battleHistory,
  battle as battleTable,
  pvpArchive,
  pvpArchiveOpening,
} from "@/drizzle/schema";
import { createEmptyExtraState } from "@/libs/combat/util";
import {
  captureOpening,
  isPvpArchiveEnabled,
  recordOpening,
} from "@/server/utils/pvpArchive/snapshot";
import { type ArchiveStorage, decodeFile } from "@/server/utils/pvpArchive/storage";
import { archivePvp } from "@/server/utils/pvpArchive/worker";
import { DAY_S, HOUR_S, secondsFromDate } from "@/utils/time";
import { exportPvp } from "../../../scripts/export-pvp";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeCompleteBattle,
} from "../../setup/combat";
import { restoreEnvAfterEach } from "../../setup/env";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../setup/testDatabase";

const now = new Date("2026-04-04T12:00:00Z");
const fixture = () =>
  makeCompleteBattle({
    createdAt: secondsFromDate(-2 * HOUR_S, now),
    extraState: createEmptyExtraState(),
    activeUserId: "raw-player",
    usersState: [
      makeBattleUser("raw-player", { level: 37, items: [makeBattleUserItem()] }),
      makeBattleUser("raw-enemy", { curHealth: 100, maxHealth: 100 }),
    ],
  });
const memory = () => {
  const files = new Map<string, Uint8Array>();
  const storage: ArchiveStorage = {
    async upload(bytes, key) {
      files.set(key, bytes);
      return key;
    },
    async read(key) {
      return files.get(key) ?? null;
    },
    async remove(key) {
      files.delete(key);
    },
  };
  return storage;
};
restoreEnvAfterEach("CRON_SECRET", "PVP_ARCHIVE_ENABLED", "UPLOADTHING_TOKEN");
it("requires explicit opt-in and the standard UploadThing token", () => {
  process.env.UPLOADTHING_TOKEN = "test";
  delete process.env.PVP_ARCHIVE_ENABLED;
  expect(isPvpArchiveEnabled()).toBe(false);
  process.env.PVP_ARCHIVE_ENABLED = "false";
  expect(isPvpArchiveEnabled()).toBe(false);
  process.env.PVP_ARCHIVE_ENABLED = "true";
  expect(isPvpArchiveEnabled()).toBe(true);
  delete process.env.UPLOADTHING_TOKEN;
  expect(isPvpArchiveEnabled()).toBe(false);
});
it("requires cron authentication even while disabled", async () => {
  process.env.CRON_SECRET = "test";
  delete process.env.PVP_ARCHIVE_ENABLED;
  expect((await GET(new Request("http://localhost"))).status).toBe(401);
  expect(
    await (
      await GET(
        new Request("http://localhost", { headers: { authorization: "Bearer test" } }),
      )
    ).json(),
  ).toEqual({ skipped: true });
});
it("excludes PvE and preserves player IDs", () => {
  const battle = fixture();
  const a = captureOpening(battle);
  expect(a?.players[0]?.id).toBe("raw-player");
  expect(a?.players[0]?.items[0]?.id).toBe("weapon-1");
  battle.usersState[1]!.isAi = true;
  expect(captureOpening(battle)).toBeNull();
});

describeWithDatabase("PvP archive handoff", () => {
  beforeEach(async () => {
    process.env.PVP_ARCHIVE_ENABLED = "true";
    process.env.UPLOADTHING_TOKEN = "test";
    const db = await getTestDatabase();
    await resetTables(
      pvpArchive,
      pvpArchiveOpening,
      battleTable,
      battleAction,
      battleHistory,
    );
    const battle = fixture();
    await recordOpening(db, battle, -1);
    await db.insert(battleHistory).values({
      battleId: battle.id,
      attackedId: "raw-player",
      defenderId: "raw-enemy",
      attackerOutcome: "Won",
      defenderOutcome: "Lost",
    });
    await db.insert(battleAction).values({
      id: "hit",
      battleId: battle.id,
      battleVersion: 3,
      battleRound: 2,
      userId: "raw-player",
      actionId: "attack",
      description: "raw-name",
      appliedEffects: [],
      replay: {
        format: 2,
        kind: "step",
        previousVersion: -1,
        complete: true,
        users: { "raw-enemy": { set: { curHealth: 0 } } },
      },
    });
  });
  it("retries after source cleanup and clears bytes only after a verified read", async () => {
    const db = await getTestDatabase();
    const storage = memory();
    const failed = await archivePvp(
      db,
      {
        ...storage,
        async upload() {
          throw new Error("offline");
        },
      },
      now,
    );
    expect(failed.failures).toBe(1);
    expect(await db.select().from(pvpArchiveOpening)).toHaveLength(0);
    await resetTables(battleAction, battleHistory);
    expect(
      (
        await archivePvp(
          db,
          {
            ...storage,
            async read() {
              return new Uint8Array([0]);
            },
          },
          now,
        )
      ).failures,
    ).toBe(1);
    const [pending] = await db.select().from(pvpArchive);
    expect(pending?.payload).toBeTruthy();
    expect(pending?.fileKey).toBeNull();
    expect((await archivePvp(db, storage, now)).verified).toBe(1);
    expect((await archivePvp(db, storage, now)).verified).toBe(0);
    const [receipt] = await db.select().from(pvpArchive);
    expect(receipt?.payload).toBeNull();
    const [record] = decodeFile(await storage.read(receipt!.fileKey!), receipt!);
    expect(JSON.stringify(record)).not.toContain("raw-name");
    expect(record?.players[0]).toMatchObject({ level: 37, outcome: "Won" });
    expect(record?.events[0]).toMatchObject({
      actor: 0,
      round: 2,
      affected: [1],
      changes: [{ player: 1, hpDelta: -100 }],
    });
  });
  it("exports the requested UTC window and removes corrupt partial downloads", async () => {
    const db = await getTestDatabase();
    const storage = memory();
    await archivePvp(db, storage, now);
    process.env.PVP_ARCHIVE_ENABLED = "false";
    const dir = await mkdtemp(join(tmpdir(), "pvp-archive-"));
    const output = join(dir, "export.jsonl");
    try {
      const start = fixture().createdAt;
      await expect(
        exportPvp(
          db,
          {
            ...storage,
            async read() {
              return null;
            },
          },
          start,
          now,
          output,
        ),
      ).rejects.toThrow("export failed");
      expect((await exportPvp(db, storage, start, now, output)).exported).toBe(1);
      expect(JSON.parse(await readFile(output, "utf8"))).toMatchObject({
        schema: 1,
        players: [
          { id: "raw-player", outcome: "Won" },
          { id: "raw-enemy", outcome: "Lost" },
        ],
      });
      await expect(exportPvp(db, storage, start, now, output)).rejects.toThrow();
      expect(
        (
          await exportPvp(
            db,
            storage,
            secondsFromDate(-1, start),
            start,
            join(dir, "empty"),
          )
        ).exported,
      ).toBe(0);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
  it("rejects incomplete or disconnected replays", async () => {
    const db = await getTestDatabase();
    await db
      .update(battleAction)
      .set({ replay: { format: 2, kind: "step", previousVersion: 1, complete: true } });
    expect((await archivePvp(db, memory(), now)).deferred).toBe(1);
    // An unsettled final step may still be followed by settlement within the hour.
    await db.update(battleAction).set({
      replay: { format: 2, kind: "step", previousVersion: -1 },
      createdAt: secondsFromDate(90 * 60, now),
    });
    expect(
      (await archivePvp(db, memory(), secondsFromDate(2 * HOUR_S, now))).deferred,
    ).toBe(1);
    expect(await db.select().from(pvpArchive)).toHaveLength(0);
  });
  it("archives a fight abandoned by the loser once cleanup removed the battle", async () => {
    const db = await getTestDatabase();
    await db.update(battleAction).set({
      replay: {
        format: 2,
        kind: "step",
        previousVersion: -1,
        users: { "raw-enemy": { set: { curHealth: 0 } } },
      },
      createdAt: secondsFromDate(-HOUR_S, now),
    });
    await db.update(battleHistory).set({ defenderOutcome: null });
    const storage = memory();
    await db.insert(battleTable).values(fixture());
    expect(await archivePvp(db, storage, secondsFromDate(DAY_S, now))).toMatchObject({
      verified: 0,
      deferred: 1,
    });
    await resetTables(battleTable);
    const result = await archivePvp(db, storage, secondsFromDate(2 * DAY_S, now));
    expect(result).toMatchObject({ verified: 1, deferred: 0, failures: 0 });
    const [receipt] = await db.select().from(pvpArchive);
    const [record] = decodeFile(await storage.read(receipt!.fileKey!), receipt!);
    expect(record).toMatchObject({
      abandoned: true,
      players: [{ outcome: "Won" }, { outcome: null }],
    });
  });
  it("defers inconsistent lobby versions and preserves the newest snapshot", async () => {
    const db = await getTestDatabase();
    await recordOpening(db, fixture(), 2);
    await recordOpening(db, fixture(), 1);
    expect((await archivePvp(db, memory(), now)).deferred).toBe(1);
    expect((await db.select().from(pvpArchiveOpening))[0]?.version).toBe(2);
    expect(
      (await archivePvp(db, memory(), secondsFromDate(73 * HOUR_S, now))).stale,
    ).toBe(1);
  });
  it("retains a visible receipt on prolonged outage", async () => {
    const db = await getTestDatabase();
    const storage = memory();
    await archivePvp(
      db,
      {
        ...storage,
        async read() {
          throw new Error("offline");
        },
      },
      now,
    );
    expect((await db.select().from(pvpArchive))[0]?.fileKey).toBeTruthy();
    expect(
      (await archivePvp(db, storage, secondsFromDate(73 * HOUR_S, now))).expired,
    ).toBe(1);
    expect((await db.select().from(pvpArchive))[0]).toMatchObject({
      verifiedAt: null,
      payload: null,
    });
  });
});
