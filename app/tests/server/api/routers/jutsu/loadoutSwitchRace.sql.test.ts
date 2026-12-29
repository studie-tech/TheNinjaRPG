import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  jutsu,
  jutsuEquipLimit,
  jutsuLoadout,
  userData,
  userJutsu,
  userVote,
} from "@/drizzle/schema";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { DamageTag } from "@/validators/combat";
import {
  insertJutsus,
  insertUsers,
  insertUserVotes,
  jutsuRow,
} from "../../../../setup/factories";
import { aroundStatements, beforeStatements } from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "loadout-switcher";

const loadoutIds = async (id: string) =>
  (
    await (
      await getTestDatabase()
    ).query.jutsuLoadout.findFirst({ where: eq(jutsuLoadout.id, id) })
  )?.jutsuIds;
const isEquipped = async () =>
  (
    await (
      await getTestDatabase()
    ).query.userJutsu.findFirst({ where: eq(userJutsu.jutsuId, "strike") })
  )?.equipped;

/** Learning equips the jutsu row, then lists it in the active loadout, which may change in between. */
describeWithDatabase("learning a jutsu while the loadout changes", () => {
  // The table is shared across suites, and a leftover cap breaks their loadouts.
  afterEach(() => resetTables(jutsuEquipLimit));
  beforeEach(async () => {
    await resetTables(jutsuLoadout, userJutsu, jutsu, userVote, userData);
    await insertUsers([
      {
        userId,
        username: "LoadoutSwitcher",
        rank: "JONIN",
        level: 50,
        status: "AWAKE",
        money: 100_000,
        jutsuLoadout: "main",
      },
    ]);
    await insertUserVotes([{ userId }]);
    await insertJutsus([jutsuRow("strike")]);
    const db = await getTestDatabase();
    await db.insert(jutsuLoadout).values([
      { id: "main", userId, jutsuIds: [] },
      { id: "other", userId, jutsuIds: [] },
    ]);
  });

  /** Learn `strike` while the user switches to `other`, holding `otherIds`, just before the loadout append. */
  const learnDuringSwitch = async (otherIds: string[]) => {
    const db = await getTestDatabase();
    const raced = beforeStatements(
      db,
      jutsuLoadout,
      [
        async () => {
          await db
            .update(jutsuLoadout)
            .set({ jutsuIds: otherIds })
            .where(eq(jutsuLoadout.id, "other"));
          await db
            .update(userData)
            .set({ jutsuLoadout: "other" })
            .where(eq(userData.userId, userId));
        },
      ],
      { operations: ["update"] },
    );
    return callerForDatabase(jutsuRouter, userId, raced).startTraining({
      jutsuId: "strike",
    });
  };

  it("does not append to a loadout that stopped being active", async () => {
    const learned = await learnDuringSwitch([]);
    expect(learned.success, learned.message).toBe(true);
    expect(learned.equip).toEqual({ equipped: true, jutsuId: "strike" });
    expect(await loadoutIds("main")).toEqual([]);
    expect(await loadoutIds("other")).toEqual([]);
    expect(await isEquipped()).toBe(true);
  });

  it("lists the jutsu once when the newly active loadout already holds it", async () => {
    const learned = await learnDuringSwitch(["strike"]);
    expect(learned.success, learned.message).toBe(true);
    expect(learned.equip).toEqual({ equipped: true, jutsuId: "strike" });
    expect(await loadoutIds("main")).toEqual([]);
    expect(await loadoutIds("other")).toEqual(["strike"]);
    expect(await isEquipped()).toBe(true);
  });

  it("learns the jutsu unequipped and unlisted when a concurrent equip keeps the capped slot", async () => {
    const db = await getTestDatabase();
    const effects = [DamageTag.parse({})];
    await db
      .insert(jutsuEquipLimit)
      .values({ category: "damage", unrankedMaxEquipped: 1, rankedMaxEquipped: 0 });
    await db.update(jutsu).set({ effects }).where(eq(jutsu.id, "strike"));
    await insertJutsus([jutsuRow("rival", { effects })]);
    await db.insert(userJutsu).values({
      id: "rival-owned",
      userId,
      jutsuId: "rival",
      equipped: false,
      updatedAt: new Date("2020-01-01"),
    });
    // Another request equips the earlier-ranked rival just before the over-cap re-rank.
    const raced = aroundStatements(
      db,
      userJutsu,
      async (run) => {
        await db
          .update(userJutsu)
          .set({ equipped: true })
          .where(eq(userJutsu.id, "rival-owned"));
        return run();
      },
      { when: (values) => values.equipped === false },
    );
    const learned = await callerForDatabase(jutsuRouter, userId, raced).startTraining({
      jutsuId: "strike",
    });
    expect(learned.success, learned.message).toBe(true);
    expect(learned.equip).toBeUndefined();
    expect(learned.userPatch?.jutsus).toEqual([{ jutsuId: "rival" }]);
    expect(await isEquipped()).toBe(false);
    expect(await loadoutIds("main")).toEqual([]);
  });
});
