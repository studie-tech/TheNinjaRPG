import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { actionLog, bloodline, item, jutsu, userData } from "@/drizzle/schema";
import { fetchItemWithCraftingRequirements } from "@/queries/item";
import { bloodlineRouter } from "@/server/api/routers/bloodline";
import { itemRouter } from "@/server/api/routers/item";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { logsRouter } from "@/server/api/routers/logs";
import { BloodlineValidator, ItemValidator, JutsuValidator } from "@/validators/combat";
import { insertItems, insertJutsus, insertUsers } from "../../../setup/factories";
import { stubRateLimitTransport } from "../../../setup/rateLimit";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../setup/testDatabase";

const reason = "Reduce the cooldown so support builds have a usable defensive option.";

describeWithDatabase("public content change reasons and visibility", () => {
  beforeEach(async () => {
    stubRateLimitTransport();
    await resetTables(actionLog, bloodline, item, jutsu, userData);
    await insertUsers([
      { userId: "editor", username: "Editor", role: "CONTENT" },
      { userId: "player", username: "Player", role: "USER" },
    ]);
    await insertItems([
      { id: "visible", hidden: false },
      { id: "hidden", hidden: true },
    ]);
    await insertJutsus([
      { id: "visible", hidden: false },
      { id: "hidden", hidden: true },
    ]);
    const db = await getTestDatabase();
    await db.insert(bloodline).values([
      {
        id: "visible",
        name: "Visible",
        description: "A visible bloodline",
        image: "blood.webp",
        rank: "C",
        effects: [],
        hidden: false,
      },
      {
        id: "hidden",
        name: "Hidden",
        description: "An unreleased bloodline",
        image: "blood.webp",
        rank: "C",
        effects: [],
        hidden: true,
      },
    ]);
  });

  afterEach(() => vi.restoreAllMocks());

  it("rejects missing and empty notes before any definition or log write", async () => {
    const db = await getTestDatabase();
    const jutsuData = JutsuValidator.parse(
      await db.query.jutsu.findFirst({ where: eq(jutsu.id, "hidden") }),
    );
    const itemData = ItemValidator.parse(
      await fetchItemWithCraftingRequirements(db, "hidden"),
    );
    const bloodlineData = BloodlineValidator.parse(
      await db.query.bloodline.findFirst({ where: eq(bloodline.id, "hidden") }),
    );
    const save = [
      (note: string | undefined) =>
        callerForDatabase(jutsuRouter, "editor", db).update({
          id: "hidden",
          data: { ...jutsuData, cooldown: 12 },
          changeNote: note!,
        }),
      (note: string | undefined) =>
        callerForDatabase(itemRouter, "editor", db).update({
          id: "hidden",
          data: { ...itemData, cost: 12 },
          changeNote: note!,
        }),
      (note: string | undefined) =>
        callerForDatabase(bloodlineRouter, "editor", db).update({
          id: "hidden",
          data: { ...bloodlineData, regenIncrease: 12 },
          changeNote: note!,
        }),
    ];
    for (const update of save)
      for (const note of [undefined, "  ", "too short"]) {
        await expect(update(note)).rejects.toMatchObject({ code: "BAD_REQUEST" });
      }
    expect(await db.query.actionLog.findMany()).toHaveLength(0);
    expect(
      (await db.query.jutsu.findFirst({ where: eq(jutsu.id, "hidden") }))?.cooldown,
    ).toBe(jutsuData.cooldown);
    expect(
      (await db.query.item.findFirst({ where: eq(item.id, "hidden") }))?.cost,
    ).toBe(itemData.cost);
    expect(
      (await db.query.bloodline.findFirst({ where: eq(bloodline.id, "hidden") }))
        ?.regenIncrease,
    ).toBe(bloodlineData.regenIncrease);
  });

  it("stores trimmed reasons beside the actual field diffs for all three editors", async () => {
    const db = await getTestDatabase();
    const jutsuData = JutsuValidator.parse(
      await db.query.jutsu.findFirst({ where: eq(jutsu.id, "hidden") }),
    );
    const itemData = ItemValidator.parse(
      await fetchItemWithCraftingRequirements(db, "hidden"),
    );
    const bloodlineData = BloodlineValidator.parse(
      await db.query.bloodline.findFirst({ where: eq(bloodline.id, "hidden") }),
    );
    const note = `  ${reason}  `;
    expect(
      (
        await callerForDatabase(jutsuRouter, "editor", db).update({
          id: "hidden",
          data: { ...jutsuData, cooldown: 12 },
          changeNote: note,
        })
      ).success,
    ).toBe(true);
    expect(
      (
        await callerForDatabase(itemRouter, "editor", db).update({
          id: "hidden",
          data: { ...itemData, cost: 12 },
          changeNote: note,
        })
      ).success,
    ).toBe(true);
    expect(
      (
        await callerForDatabase(bloodlineRouter, "editor", db).update({
          id: "hidden",
          data: { ...bloodlineData, regenIncrease: 12 },
          changeNote: note,
        })
      ).success,
    ).toBe(true);
    const logs = await db.query.actionLog.findMany();
    expect(logs).toHaveLength(3);
    for (const log of logs) {
      expect(log.changes).toContain(`Change note: ${reason}`);
      expect(
        (log.changes as string[]).some((change) => change.startsWith("Updated:")),
      ).toBe(true);
    }
    // The metadata never enters the gameplay definition.
    expect(
      await db.query.jutsu.findFirst({ where: eq(jutsu.id, "hidden") }),
    ).not.toHaveProperty("changeNote");
    expect(
      (
        await callerForDatabase(itemRouter, "player", db).update({
          id: "hidden",
          data: { ...itemData, cost: 15 },
          changeNote: reason,
        })
      ).success,
    ).toBe(false);
    expect(await db.query.actionLog.findMany()).toHaveLength(3);
  });

  for (const logtype of ["jutsu", "item", "bloodline"] as const) {
    it(`keeps hidden and deleted ${logtype} history private, while preserving legacy entries and exact content identity`, async () => {
      const db = await getTestDatabase();
      await db.insert(actionLog).values(
        ["visible", "hidden", "deleted"].map((relatedId, index) => ({
          id: `log-${index}`,
          userId: "editor",
          tableName: logtype,
          relatedId,
          relatedMsg: relatedId,
          changes:
            relatedId === "visible"
              ? ["Updated: legacy entry"]
              : [`Change note: ${reason}`],
        })),
      );
      const publicCaller = logsRouter.createCaller({
        drizzle: db,
        userId: null,
        userIp: "127.0.0.1",
      } as never);
      const playerCaller = callerForDatabase(logsRouter, "player", db);
      const staffCaller = callerForDatabase(logsRouter, "editor", db);
      for (const reader of [publicCaller, playerCaller]) {
        expect(
          (await reader.getContentChanges({ logtype, limit: 50 })).data.map(
            (row) => row.relatedId,
          ),
        ).toEqual(["visible"]);
        for (const relatedId of ["hidden", "deleted", "wrong-id"])
          expect(
            (await reader.getContentChanges({ logtype, relatedId, limit: 50 })).data,
          ).toEqual([]);
        const visible = (
          await reader.getContentChanges({ logtype, relatedId: "visible", limit: 50 })
        ).data;
        expect(visible[0]?.changes).toEqual(["Updated: legacy entry"]);
        expect(visible[0]?.user?.username).toBe("staff");
      }
      expect(
        (
          await staffCaller.getContentChanges({
            logtype,
            relatedId: "hidden",
            limit: 50,
          })
        ).data[0]?.changes,
      ).toContain(`Change note: ${reason}`);
      expect(
        (await staffCaller.getContentChanges({ logtype, limit: 50 })).data,
      ).toHaveLength(3);
    });
  }
});
