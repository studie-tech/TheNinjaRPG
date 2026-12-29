import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { eq } from "drizzle-orm";
import { jutsu, jutsuEquipLimit, userData, userJutsu } from "@/drizzle/schema";
import { getJutsuCapFlags, type JutsuEquipCap } from "@/libs/jutsu";
import { insertUserJutsuForStartTraining } from "@/queries/jutsu";
import { fetchJutsuEquipCaps } from "@/queries/jutsuEquipLimit";
import { rollbackEquipIfOverCap } from "@/server/api/routers/jutsu";
import { miscRouter } from "@/server/api/routers/misc";
import { DamageTag } from "@/validators/combat";
import { insertJutsus, insertUsers } from "../../../../setup/factories";
import { stubRateLimitTransport } from "../../../../setup/rateLimit";
import {
  callerFor,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

/** Learn a jutsu already equipped, as training does when the limits it read leave room. */
const learnEquipped = async (jutsuId: string) =>
  insertUserJutsuForStartTraining(
    await getTestDatabase(),
    jutsuId,
    { userId: "player" },
    { jutsuId },
    new Date(),
    new Date(),
    true,
  );

/** Whether a learned jutsu keeps its slot under the configured limits. */
const keepsSlot = async (jutsuId: string, caps?: JutsuEquipCap[]) => {
  const db = await getTestDatabase();
  const learned = await db.query.jutsu.findFirst({ where: eq(jutsu.id, jutsuId) });
  if (!learned) throw new Error(`Missing jutsu ${jutsuId}`);
  return rollbackEquipIfOverCap({
    client: db,
    userId: "player",
    userJutsuId: jutsuId,
    maxEquip: 15,
    flags: getJutsuCapFlags(learned),
    caps: caps ?? (await fetchJutsuEquipCaps(db)),
  });
};

const equippedIds = async () =>
  (await (await getTestDatabase()).query.userJutsu.findMany())
    .filter((entry) => entry.equipped)
    .map((entry) => entry.id)
    .sort();

describeWithDatabase("configured equipment limits", () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    // The table is shared across suites, and a leftover cap breaks their loadouts.
    await resetTables(jutsuEquipLimit);
  });
  beforeEach(async () => {
    stubRateLimitTransport({ unexpectedRequestMessage: "Unexpected HTTP request" });
    await resetTables(jutsuEquipLimit, userJutsu, jutsu, userData);
    await insertUsers([
      { userId: "staff", role: "CONTENT" },
      { userId: "player", role: "USER" },
    ]);
  });
  it("requires staff permission and saves both mode values together", async () => {
    const staff = await callerFor(miscRouter, "staff");
    const player = await callerFor(miscRouter, "player");
    const input = {
      category: "summon",
      unrankedMaxEquipped: null,
      rankedMaxEquipped: 0,
    };
    expect(await player.setJutsuEquipLimit(input)).toMatchObject({ success: false });
    expect(await staff.setJutsuEquipLimit(input)).toMatchObject({ success: true });
    expect(await staff.getJutsuEquipLimits()).toEqual([input]);
    expect(await player.removeJutsuEquipLimit({ category: "summon" })).toMatchObject({
      success: false,
    });
    expect(await staff.removeJutsuEquipLimit({ category: "summon" })).toMatchObject({
      success: true,
    });
    expect(await staff.getJutsuEquipLimits()).toEqual([]);
  });
  it("keeps concurrent equips within an arbitrary tag cap and handles unlimited rules", async () => {
    const db = await getTestDatabase();
    await db
      .insert(jutsuEquipLimit)
      .values({ category: "damage", unrankedMaxEquipped: 1, rankedMaxEquipped: 0 });
    await insertJutsus(
      ["a", "b"].map((id) => ({ id, effects: [DamageTag.parse({})] })),
    );
    // Both were learned before either checks its place.
    await Promise.all(["a", "b"].map(learnEquipped));
    const kept = await Promise.all(["a", "b"].map((id) => keepsSlot(id)));
    expect(kept.filter(Boolean)).toHaveLength(1);
    expect(await equippedIds()).toHaveLength(1);
    await db.update(userJutsu).set({ equipped: true });
    expect(await keepsSlot("a", [])).toBe(true);
    expect(await keepsSlot("b", [])).toBe(true);
    expect(await equippedIds()).toEqual(["a", "b"]);
  });

  it("limits concurrent 40 AP equips without blocking other costs", async () => {
    const db = await getTestDatabase();
    await db
      .insert(jutsuEquipLimit)
      .values({ category: "40 AP", unrankedMaxEquipped: 8, rankedMaxEquipped: 8 });
    const ids = Array.from({ length: 10 }, (_, index) => `ap-${index}`);
    await insertJutsus(
      ids.map((id, index) => ({ id, actionCostPerc: index === 9 ? 60 : 40 })),
    );
    await db.insert(userJutsu).values(
      ids.slice(0, 7).map((id) => ({
        id,
        userId: "player",
        jutsuId: id,
        equipped: true,
        updatedAt: new Date("2020-01-01"),
      })),
    );
    // Compete for the last 40 AP slot, then equip another cost while the cap is full.
    const rivals = ids.slice(7, 9);
    await Promise.all(rivals.map(learnEquipped));
    const kept = await Promise.all(rivals.map((id) => keepsSlot(id)));
    expect(kept.filter(Boolean)).toHaveLength(1);
    await learnEquipped("ap-9");
    expect(await keepsSlot("ap-9")).toBe(true);
    const equipped = await equippedIds();
    expect(equipped).toHaveLength(9);
    expect(equipped).toContain("ap-9");
  });

  it("keeps equips within a jutsu-type cap and ignores other jutsu types", async () => {
    const db = await getTestDatabase();
    await db
      .insert(jutsuEquipLimit)
      .values({ category: "event", unrankedMaxEquipped: 1, rankedMaxEquipped: 0 });
    await insertJutsus([
      { id: "festival", jutsuType: "EVENT" },
      { id: "parade", jutsuType: "EVENT" },
      { id: "ordinary", jutsuType: "NORMAL" },
    ]);
    const kept: boolean[] = [];
    for (const id of ["festival", "parade", "ordinary"]) {
      await learnEquipped(id);
      kept.push(await keepsSlot(id));
    }
    expect(kept).toEqual([true, false, true]);
    expect(await equippedIds()).toEqual(["festival", "ordinary"]);
  });

  it("counts only nonzero modifiers toward the residual cap", async () => {
    const db = await getTestDatabase();
    await db
      .insert(jutsuEquipLimit)
      .values({ category: "residual", unrankedMaxEquipped: 1, rankedMaxEquipped: 0 });
    const withResidual = (id: string, residualModifier: number) => ({
      id,
      effects: [DamageTag.parse({ residualModifier })],
    });
    await insertJutsus([
      withResidual("none", 0),
      withResidual("burn", 0.5),
      withResidual("scorch", 0.5),
    ]);
    const kept: boolean[] = [];
    for (const id of ["none", "burn", "scorch"]) {
      await learnEquipped(id);
      kept.push(await keepsSlot(id));
    }
    expect(kept).toEqual([true, true, false]);
  });
});
