import { beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import { jutsu, jutsuLoadout, userData, userJutsu } from "@/drizzle/schema";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { DamageTag } from "@/validators/combat";
import type { JutsuFilteringSchema } from "@/validators/jutsu";
import { insertJutsus, insertUsers } from "../../../../setup/factories";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const USER = "filtered-loadout-player";
const pve = ["pve-nin", "pve-tai"];
const pvp = ["pvp-nin", "pvp-tai"];

describeWithDatabase("owned jutsu filters and equipped loadouts", () => {
  beforeEach(async () => {
    await resetTables(jutsuLoadout, userJutsu, jutsu, userData);
    await insertUsers([
      { userId: USER, username: USER, rank: "JONIN", level: 100, isOutlaw: true },
      { userId: "other-player", username: "other-player" },
    ]);
    const db = await getTestDatabase();
    await insertJutsus(
      [...pve, ...pvp, "ai-only"].map((id) => ({
        id,
        requiredRank: "GENIN" as const,
        statClassification: id.endsWith("nin")
          ? ("Ninjutsu" as const)
          : ("Taijutsu" as const),
        jutsuType: id === "ai-only" ? ("AI" as const) : ("NORMAL" as const),
        effects: [DamageTag.parse({})],
      })),
    );
    await db.insert(userJutsu).values([
      ...[...pve, ...pvp, "ai-only"].map((jutsuId) => ({
        id: `owned-${jutsuId}`,
        userId: USER,
        jutsuId,
        level: 10,
        equipped: pve.includes(jutsuId) || jutsuId === "ai-only",
      })),
      {
        id: "foreign-jutsu",
        userId: "other-player",
        jutsuId: "pvp-tai",
        equipped: true,
      },
    ]);
    await db.insert(jutsuLoadout).values([
      { id: "pve", userId: USER, name: "PvE", jutsuIds: pve, createdAt: new Date(0) },
      { id: "pvp", userId: USER, name: "PvP", jutsuIds: pvp, createdAt: new Date(1) },
    ]);
    await db
      .update(userData)
      .set({ jutsuLoadout: "pve" })
      .where(eq(userData.userId, USER));
  });

  it("filters every owned jutsu alike and marks the selected loadout as equipped", async () => {
    const caller = await callerFor(jutsuRouter, USER);
    for (const [id, equipped] of [
      ["pvp", "pvp-nin"],
      ["pve", "pve-nin"],
    ] as const) {
      expect((await caller.selectJutsuLoadout({ id })).success).toBe(true);
      const visible = await caller.getUserJutsus({ stat: ["Ninjutsu"] });
      expect(visible.map((row) => row.jutsuId).sort()).toEqual(["pve-nin", "pvp-nin"]);
      expect(visible.filter((row) => row.equipped).map((row) => row.jutsuId)).toEqual([
        equipped,
      ]);
    }
  });

  it("returns the whole inventory of the player when no filters are active", async () => {
    const rows = await (await callerFor(jutsuRouter, USER)).getUserJutsus({});
    expect(rows.map((row) => row.jutsuId).sort()).toEqual([...pve, ...pvp].sort());
    expect(rows.every((row) => row.userId === USER)).toBe(true);
    // All of one level, so their own ids decide, and no read turns them around.
    const ids = rows.map((row) => row.id);
    expect(ids).toEqual([...ids].sort());
    expect(
      rows
        .filter((row) => row.equipped)
        .map((row) => row.jutsuId)
        .sort(),
    ).toEqual(pve);
  });

  it.each([
    { name: "does-not-match" },
    { excludedStats: ["Ninjutsu", "Taijutsu"] },
    { effect: ["heal"] },
  ] as JutsuFilteringSchema[])(
    "leaves out equipped jutsu that do not match: %j",
    async (filter) => {
      expect(await (await callerFor(jutsuRouter, USER)).getUserJutsus(filter)).toEqual(
        [],
      );
    },
  );
});
