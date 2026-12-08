import { afterEach, beforeEach, expect, it } from "bun:test";
import { eq } from "drizzle-orm";
import {
  jutsu,
  jutsuEquipLimit,
  jutsuLoadout,
  userData,
  userJutsu,
} from "@/drizzle/schema";
import { jutsuRouter } from "@/server/api/routers/jutsu";
import { DamageTag } from "@/validators/combat";
import { insertJutsus, insertUsers, jutsuRow } from "../../../../setup/factories";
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
    ).query.userJutsu.findFirst({ where: eq(userJutsu.id, "owned") })
  )?.equipped;

/** Equipping writes the jutsu row, then the active loadout; switching loadouts in between must not split them. */
describeWithDatabase("jutsu equip racing a loadout switch", () => {
  // The table is shared across suites, and a leftover cap breaks their loadouts.
  afterEach(() => resetTables(jutsuEquipLimit));
  beforeEach(async () => {
    await resetTables(jutsuLoadout, userJutsu, jutsu, userData);
    await insertUsers([
      {
        userId,
        username: "LoadoutSwitcher",
        rank: "JONIN",
        level: 50,
        status: "AWAKE",
        jutsuLoadout: "main",
      },
    ]);
    await insertJutsus([jutsuRow("strike")]);
    const db = await getTestDatabase();
    await db.insert(jutsuLoadout).values([
      { id: "main", userId, jutsuIds: [] },
      { id: "other", userId, jutsuIds: [] },
    ]);
    await db
      .insert(userJutsu)
      .values({ id: "owned", userId, jutsuId: "strike", equipped: false });
  });

  /** Equip `owned` while the user switches to `other`, holding `otherIds`, just before the loadout append. */
  const equipDuringSwitch = async (otherIds: string[]) => {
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
    return callerForDatabase(jutsuRouter, userId, raced).toggleEquip({
      userJutsuId: "owned",
    });
  };

  it("does not append to a loadout that stopped being active and rolls the equip back", async () => {
    expect(await equipDuringSwitch([])).toMatchObject({
      success: false,
      message: "Failed to update loadout — please retry",
    });
    expect(await loadoutIds("main")).toEqual([]);
    expect(await isEquipped()).toBe(false);
  });

  it("keeps the equip when the newly active loadout already lists the jutsu", async () => {
    expect((await equipDuringSwitch(["strike"])).success).toBe(true);
    expect(await loadoutIds("main")).toEqual([]);
    expect(await isEquipped()).toBe(true);
  });

  it("does not roll back an equip once the newly active loadout lists the jutsu", async () => {
    const db = await getTestDatabase();
    let switched = false;
    const switching = beforeStatements(
      db,
      jutsuLoadout,
      [
        async () => {
          switched = true;
          await db
            .update(userData)
            .set({ jutsuLoadout: "other" })
            .where(eq(userData.userId, userId));
        },
      ],
      { operations: ["update"] },
    );
    // The rollback unequip lands after another request already listed the jutsu.
    const raced = aroundStatements(
      switching,
      userJutsu,
      async (run) => {
        if (switched)
          await db
            .update(jutsuLoadout)
            .set({ jutsuIds: ["strike"] })
            .where(eq(jutsuLoadout.id, "other"));
        return run();
      },
      { when: (values) => values.equipped === false },
    );
    expect(
      (
        await callerForDatabase(jutsuRouter, userId, raced).toggleEquip({
          userJutsuId: "owned",
        })
      ).success,
    ).toBe(true);
    expect(await loadoutIds("main")).toEqual([]);
    expect(await isEquipped()).toBe(true);
  });

  it("takes the jutsu back out of the loadout when a concurrent equip keeps the capped slot", async () => {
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
    expect(
      await callerForDatabase(jutsuRouter, userId, raced).toggleEquip({
        userJutsuId: "owned",
      }),
    ).toMatchObject({
      success: false,
      message: "Could not equip jutsu — an equip limit was reached. Please retry.",
    });
    expect(await isEquipped()).toBe(false);
    expect(await loadoutIds("main")).toEqual([]);
  });
});
