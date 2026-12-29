import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { actionLog, userData } from "@/drizzle/schema";
import { logsRouter } from "@/routers/logs";
import { insertUsers } from "../../../setup/factories";
import { overrideQuery } from "../../../setup/statements";
import {
  describeWithDatabase,
  getTestDatabase,
  resetTables,
  resolverOf,
} from "../../../setup/testDatabase";
import { countUserReads } from "../../../setup/userReads";

/** Read actor privacy independently of the gameplay definitions' release-visibility guard. */
const query = async (
  input: {
    logtype?: "clan";
    search?: string;
    username?: string;
    limit?: number;
    cursor?: number;
    relatedId?: string;
  } = {},
  userId: string | null = null,
) =>
  resolverOf(logsRouter.getContentChanges)({
    ctx: { drizzle: await getTestDatabase(), userId },
    input: { logtype: "badge", limit: 1, ...input },
  });

/** Store one controlled content edit, keeping its public metadata independent of its author. */
const insertLog = async (
  changes: string[],
  values: Partial<typeof actionLog.$inferInsert> = {},
) =>
  (await getTestDatabase()).insert(actionLog).values({
    id: "log",
    userId: "staff-id",
    tableName: "badge",
    changes,
    relatedId: "content",
    relatedMsg: "Entry",
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...values,
  });

describeWithDatabase("content-log search privacy", () => {
  beforeEach(async () => {
    await resetTables(actionLog, userData);
    await insertUsers([
      { userId: "staff-id", username: "Kakashi", role: "CONTENT" },
      { userId: "player-author", username: "PlayerAuthor", role: "USER" },
      { userId: "moderator", username: "ViewerModerator", role: "MODERATOR" },
    ]);
  });

  it("returns the same data and cursor for hidden-only and absent identities", async () => {
    await insertLog(["Reset by Kakashi (staff-id)"]);
    expect(await query({ search: "Kakashi" })).toEqual({ data: [], nextCursor: null });
    expect(await query({ search: "staff-id" })).toEqual(
      await query({ search: "Absent" }),
    );
  });

  it("fills the page from later public matches after removing private matches", async () => {
    await insertLog(["Reset by Kakashi"], {
      createdAt: new Date("2026-01-02T00:00:00Z"),
    });
    await insertLog(["A public mention of Kakashi"], {
      id: "later",
      userId: "player-author",
      relatedMsg: "Later public entry",
    });
    const result = await query({ search: "Kakashi" });
    expect(result.data.map((row) => row.relatedMsg)).toEqual(["Later public entry"]);
    expect(result.nextCursor).toBe(1);
    expect(await query({ search: "Kakashi", cursor: 1 })).toEqual({
      data: [],
      nextCursor: null,
    });
  });

  it("searches the public replacement without requiring a raw-text match", async () => {
    await insertLog(["Reset by Kakashi"]);
    const result = await query({ search: "staff" });
    expect(result.data[0]?.changes).toEqual(["Reset by staff"]);
    expect(result.nextCursor).toBe(1);
  });

  it("keeps browsing and searched reads in one log statement without extra profile reads", async () => {
    await insertLog(["Reset by Kakashi"]);
    const profiles = countUserReads(await getTestDatabase());
    let logReads = 0;
    const client = overrideQuery(profiles.client, "actionLog", {
      findMany: (read, ...args) => {
        logReads += 1;
        return read(...args);
      },
    });
    for (const [userId, search] of [
      [null, undefined],
      [null, "staff"],
      ["moderator", "Kakashi"],
    ] as const) {
      await resolverOf(logsRouter.getContentChanges)({
        ctx: { drizzle: client, userId },
        input: { logtype: "badge", limit: 1, search },
      });
    }
    expect(logReads).toBe(3);
    expect(profiles.getReads()).toBe(1);
  });

  it.each([
    ["player-author", "content", null],
    ["staff-id", "staff-id", null],
    ["removed-author", "content", null],
    ["staff-id", "content", "moderator"],
  ] as const)(
    "keeps public or privileged identities for %s/%s/%s",
    async (authorId, relatedId, viewerId) => {
      await insertLog(["Kakashi"], { userId: authorId, relatedId });
      const result = await query({ search: "Kakashi" }, viewerId);
      expect(result.data[0]?.changes).toEqual(["Kakashi"]);
      expect(result.nextCursor).toBe(1);
    },
  );

  it.each([null, "STAFF-ID"])(
    "keeps self-entry comparisons strict for relatedId %p",
    async (relatedId) => {
      await insertLog(["Kakashi"], { relatedId });
      expect(await query({ search: "Kakashi" })).toEqual({
        data: [],
        nextCursor: null,
      });
    },
  );

  it("redacts the log's stored user ID rather than its case-insensitively joined key", async () => {
    await insertLog(["STAFF-ID", "staff-id"], { userId: "STAFF-ID" });
    const result = await query({ search: "staff" });
    expect(result.data[0]?.changes).toEqual(["staff", "staff-id"]);
    expect((await query({ search: "STAFF-ID" })).data).toEqual([]);
    expect((await query({ search: "staff-id" })).data).toHaveLength(1);
  });

  it("redacts consecutive identities after every JSON-escaped control", async () => {
    await insertLog(
      Array.from(
        { length: 32 },
        (_, code) =>
          `Kakashi${String.fromCodePoint(code)}Kakashi${String.fromCodePoint(code)}staff-id`,
      ),
    );
    expect(await query({ search: "Kakashi" })).toEqual({ data: [], nextCursor: null });
    expect(await query({ search: "staff-id" })).toEqual({ data: [], nextCursor: null });
  });

  it("distinguishes escaped controls from literal odd/even backslash runs", async () => {
    await insertLog(["Kakashi\nKakashi", "staff-id\nKakashi", "\\\nKakashi"]);
    expect(await query({ search: "Kakashi" })).toEqual({ data: [], nextCursor: null });
    await insertLog([String.raw`\nKakashi`, String.raw`\\nKakashi`], { id: "literal" });
    expect((await query({ search: "Kakashi" })).data[0]?.changes).toEqual([
      String.raw`\nKakashi`,
      String.raw`\\nKakashi`,
    ]);
  });

  it.each([
    ["nKakashi", "\nKakashi"],
    ["u000bKakashi", "\vKakashi"],
    ["root", "\root"],
  ])("does not match %s inside a JSON control escape", async (username, text) => {
    const db = await getTestDatabase();
    await db.update(userData).set({ username }).where(eq(userData.userId, "staff-id"));
    await insertLog([text, `${username}\n${username}`]);
    expect((await query({ search: "%" })).data[0]?.changes).toEqual([
      text,
      "staff\nstaff",
    ]);
  });

  it("keeps consecutive literal identities ending in encoded characters independently matchable", async () => {
    await insertUsers([
      { userId: "edge\\", username: "Admin", role: "CONTENT" },
      { userId: "\\", username: "LiteralSlash", role: "CONTENT" },
    ]);
    await insertLog(["edge\\\nedge\\\nAdmin"], { userId: "edge\\" });
    expect((await query({ search: "staff" })).data[0]?.changes).toEqual([
      "staff\nstaff\nstaff",
    ]);
    await insertLog(["x\\\\\\"], { id: "slashes", userId: "\\", relatedId: "slashes" });
    expect((await query({ search: "x" })).data[0]?.changes).toEqual(["x\\staffstaff"]);
  });

  it("keeps literal identities, case and ASCII token boundaries aligned with response masking", async () => {
    const db = await getTestDatabase();
    await insertUsers([
      { userId: String.raw`id\E.X`, username: "Mr.X", role: "CONTENT" },
    ]);
    await insertLog([String.raw`id\E.X Mr.X`, "MrXX Mr.X2 Mr.X-ray", "ΣMr.Xé"], {
      userId: String.raw`id\E.X`,
    });
    const result = await query({ search: "staff" });
    expect(result.data[0]?.changes).toEqual([
      "staff staff",
      "MrXX Mr.X2 Mr.X-ray",
      "Σstaffé",
    ]);
    expect((await query({ search: "Mr.X2" })).data).toHaveLength(1);
    await db.delete(actionLog);
    await insertLog(["kakashi", "Kakashi"]);
    expect((await query({ search: "kakashi" })).data[0]?.changes).toEqual([
      "kakashi",
      "staff",
    ]);
  });

  it("preserves SQL wildcard, escape and Unicode search semantics", async () => {
    await insertLog(["Fire_Ball 100% Σ🍥"]);
    for (const search of [
      "Fire_Bal_",
      String.raw`Fire\_Ball`,
      String.raw`100\%`,
      "Σ_",
      "%Ball%Σ",
    ]) {
      expect((await query({ search })).data).toHaveLength(1);
    }
    expect(await query({ search: String.raw`FireX\_Ball` })).toEqual({
      data: [],
      nextCursor: null,
    });
  });

  it("rejects adversarial wildcard searches without a JavaScript matcher", async () => {
    await insertLog([`Reset ${"a".repeat(80)} Kakashi`]);
    for (const search of [`${"%".repeat(10000)}Kakashi`, `${"%a".repeat(6)}Kakashi`]) {
      expect(await query({ search })).toEqual({ data: [], nextCursor: null });
    }
  });

  it("handles empty changes and arrays longer than recursive SQL defaults", async () => {
    await insertLog([]);
    expect((await query({ search: "%" })).data[0]?.changes).toEqual([]);
    await insertLog(
      Array.from({ length: 1005 }, () => "Reset by Kakashi"),
      { id: "long" },
    );
    expect(await query({ search: "Kakashi" })).toEqual({ data: [], nextCursor: null });
  });

  it("filters clan logs by author only for staff who also see the author", async () => {
    await insertUsers([
      {
        userId: "as-player",
        username: "StaffAsPlayer",
        role: "MODERATOR",
        playsAsPlayer: true,
      },
    ]);
    await insertLog(["Changed the fund"], {
      id: "one",
      tableName: "clan",
      relatedId: "clan-id",
    });
    await insertLog(["Changed the image"], {
      id: "two",
      tableName: "clan",
      relatedId: "clan-id",
      userId: "player-author",
    });
    const clanLogs = { logtype: "clan", username: "Kakashi", limit: 10 } as const;
    const authored = async (userId: string) =>
      (await query({ ...clanLogs, relatedId: "clan-id" }, userId)).data.length;
    expect(await authored("moderator")).toBe(1);
    // The filter is ignored, as it is for a player, so it cannot reveal who wrote what.
    expect(await authored("as-player")).toBe(2);
    expect(await authored("player-author")).toBe(2);
    // The manual lists every clan's logs and keeps the staff member's real permissions.
    const manual = await query(clanLogs, "as-player");
    expect(manual.data.map((entry) => entry.changes)).toEqual([["Changed the fund"]]);
  });
});
