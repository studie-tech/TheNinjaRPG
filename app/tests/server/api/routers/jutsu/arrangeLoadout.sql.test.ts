import { afterEach, beforeEach, expect, it } from "bun:test";
import { and, eq } from "drizzle-orm";
import {
  jutsu,
  jutsuEquipLimit,
  jutsuLoadout,
  type UserData,
  userData,
  userJutsu,
  userVote,
} from "@/drizzle/schema";
import { getJutsuCapFlags } from "@/libs/jutsu";
import { calcJutsuEquipLimit } from "@/libs/jutsuRequirements";
import { fetchJutsuEquipCaps } from "@/queries/jutsuEquipLimit";
import { jutsuRouter, rollbackEquipIfOverCap } from "@/server/api/routers/jutsu";
import type { DrizzleClient } from "@/server/db";
import { HealTag, StunTag } from "@/validators/combat";
import type { JutsuLoadoutChange } from "@/validators/jutsu";
import {
  insertJutsus,
  insertUsers,
  insertUserVotes,
  jutsuRow,
} from "../../../../setup/factories";
import {
  aroundStatements,
  beforeStatements,
  withoutTransactions,
} from "../../../../setup/statements";
import {
  callerForDatabase,
  describeWithDatabase,
  getTestDatabase,
  resetTables,
} from "../../../../setup/testDatabase";

const userId = "loadout-arranger";
const otherId = "loadout-bystander";
const player = {
  rank: "JONIN",
  staffAccount: false,
  extraJutsuSlots: 0,
  federalStatus: "NONE",
} satisfies Partial<UserData>;
const STALE = {
  success: false,
  message: "Your loadout changed. Check it and try again.",
  isLoadoutStale: true,
};

/** The player's stored orders and the equipped flags of both players' jutsu. */
const readState = async () => {
  const db = await getTestDatabase();
  const [loadouts, owned] = await Promise.all([
    db.query.jutsuLoadout.findMany(),
    db.query.userJutsu.findMany(),
  ]);
  const equippedOf = (id: string) =>
    owned
      .filter((row) => row.userId === id && row.equipped)
      .map((row) => row.jutsuId)
      .sort();
  return {
    orders: Object.fromEntries(loadouts.map((row) => [row.id, row.jutsuIds])),
    equipped: equippedOf(userId),
    othersEquipped: equippedOf(otherId),
  };
};

const own = async (jutsuId: string, equipped = false, owner = userId) => {
  const db = await getTestDatabase();
  await db
    .insert(userJutsu)
    .values({ id: `${owner}-${jutsuId}`, userId: owner, jutsuId, equipped });
};

const setEquipped = async (jutsuId: string, equipped: boolean) => {
  const db = await getTestDatabase();
  await db
    .update(userJutsu)
    .set({ equipped })
    .where(and(eq(userJutsu.userId, userId), eq(userJutsu.jutsuId, jutsuId)));
};

const place = (jutsuId: string, targetJutsuId?: string): JutsuLoadoutChange => ({
  type: "place",
  jutsuId,
  targetJutsuId,
});
const remove = (jutsuId: string): JutsuLoadoutChange => ({ type: "remove", jutsuId });

/** Send a change as a player does who sees the starting loadout. */
const arrange = async (
  change: JutsuLoadoutChange,
  seen: { loadoutId?: string; jutsuIds?: string[]; equipped?: string[] } = {},
  database?: DrizzleClient,
) =>
  callerForDatabase(
    jutsuRouter,
    userId,
    database ?? (await getTestDatabase()),
  ).arrangeLoadout({
    loadoutId: seen.loadoutId ?? "main",
    change,
    expectedJutsuIds: seen.jutsuIds ?? ["a", "stored", "b"],
    expectedEquippedIds: seen.equipped ?? ["a", "b"],
  });

describeWithDatabase("arranging the active jutsu loadout", () => {
  // The table is shared across suites, and a leftover cap breaks their loadouts.
  afterEach(() => resetTables(jutsuEquipLimit));
  beforeEach(async () => {
    await resetTables(jutsuEquipLimit, jutsuLoadout, userJutsu, jutsu, userData);
    await insertUsers([
      { userId, username: "Arranger", level: 50, jutsuLoadout: "main", ...player },
      { userId: otherId, username: "Bystander", jutsuLoadout: "foreign" },
    ]);
    await insertJutsus(["a", "b", "stored", "new"].map((id) => jutsuRow(id)));
    const db = await getTestDatabase();
    await db.insert(jutsuLoadout).values([
      { id: "main", userId, jutsuIds: ["a", "stored", "b"] },
      { id: "spare", userId, jutsuIds: ["b", "a"] },
      { id: "foreign", userId: otherId, jutsuIds: ["a", "b"] },
    ]);
    await own("a", true);
    await own("b", true);
    await own("stored");
    await own("new");
    await own("a", true, otherId);
    await own("new", false, otherId);
  });

  /** Nothing but the active loadout and its owner's flags may ever change. */
  const expectState = async (order: string[], equipped: string[]) =>
    expect(await readState()).toEqual({
      orders: { main: order, spare: ["b", "a"], foreign: ["a", "b"] },
      equipped,
      othersEquipped: ["a"],
    });
  const expectUntouched = () => expectState(["a", "stored", "b"], ["a", "b"]);

  it.each<[string, JutsuLoadoutChange, string[], string[]]>([
    ["exchanges two equipped jutsu", place("a", "b"), ["b", "stored", "a"], ["b", "a"]],
    ["moves a jutsu to the end", place("a"), ["stored", "b", "a"], ["b", "a"]],
    [
      "replaces a jutsu in its exact place",
      place("new", "a"),
      ["new", "stored", "b"],
      ["new", "b"],
    ],
    [
      "replaces with a jutsu already stored in the order",
      place("stored", "a"),
      ["stored", "b"],
      ["stored", "b"],
    ],
    [
      "equips in a free place",
      place("new"),
      ["a", "stored", "b", "new"],
      ["a", "b", "new"],
    ],
    ["unequips", remove("a"), ["stored", "b"], ["b"]],
  ])(
    "%s with one statement and no transaction",
    async (_name, change, order, shown) => {
      const db = await getTestDatabase();
      let writes = 0;
      const counted = aroundStatements(withoutTransactions(db), jutsuLoadout, (run) => {
        writes += 1;
        return run();
      });
      expect(await arrange(change, {}, counted)).toEqual({
        success: true,
        message: "Loadout updated",
        data: { loadoutId: "main", jutsuIds: order, equippedJutsuIds: shown },
        userPatch: {
          loadout: { jutsuIds: order },
          jutsus: shown.map((jutsuId) => ({ jutsuId })),
        },
      });
      expect(writes).toBe(1);
      await expectState(order, [...shown].sort());
    },
  );

  it("adds equipped jutsu missing from the stored order and ignores equipped AI jutsu", async () => {
    await insertJutsus([jutsuRow("ai", { jutsuType: "AI" })]);
    await own("ai", true);
    await setEquipped("new", true);
    const result = await arrange(place("new", "a"), { equipped: ["b", "new", "a"] });
    expect(result.data?.jutsuIds).toEqual(["new", "stored", "b", "a"]);
    await expectState(["new", "stored", "b", "a"], ["a", "ai", "b", "new"]);
  });

  it("removes the last equipped jutsu and equips the first one", async () => {
    const db = await getTestDatabase();
    await setEquipped("b", false);
    await db
      .update(jutsuLoadout)
      .set({ jutsuIds: ["a"] })
      .where(eq(jutsuLoadout.id, "main"));
    expect(
      (await arrange(remove("a"), { jutsuIds: ["a"], equipped: ["a"] })).success,
    ).toBe(true);
    await expectState([], []);
    expect((await arrange(place("new"), { jutsuIds: [], equipped: [] })).success).toBe(
      true,
    );
    await expectState(["new"], ["new"]);
  });

  it.each<[string, Parameters<typeof arrange>[1]]>([
    ["another order", { jutsuIds: ["b", "stored", "a"] }],
    ["fewer equipped jutsu", { equipped: ["a"] }],
    ["more equipped jutsu", { equipped: ["a", "b", "new"] }],
    ["other equipped jutsu", { equipped: ["a", "new"] }],
    ["a loadout that is not active", { loadoutId: "spare", jutsuIds: ["b", "a"] }],
  ])("refuses a change made while seeing %s", async (_name, seen) => {
    expect(await arrange(place("a", "b"), seen)).toEqual(STALE);
    await expectUntouched();
  });

  it("refuses another player's loadout, unknown jutsu and changes without effect", async () => {
    expect(
      await arrange(place("a", "b"), { loadoutId: "foreign", jutsuIds: ["a", "b"] }),
    ).toEqual({ success: false, message: "Loadout not found" });
    expect(await arrange(place("unknown"))).toMatchObject({
      success: false,
      message: "Jutsu not found",
    });
    for (const change of [place("a", "a"), place("new", "stored"), remove("new")]) {
      expect(await arrange(change)).toEqual({
        success: false,
        message: "This does not change your loadout",
      });
    }
    await expectUntouched();
  });

  it.each([
    ["Jutsu is hidden, cannot be equipped", { hidden: true }],
    ["You cannot equip this jutsu due to missing requirements", { requiredLevel: 90 }],
    [
      "You don't have the required bloodline item equipped for this jutsu",
      { requiredBloodlineItemId: "relic" },
    ],
  ])("refuses to equip with: %s", async (message, definition) => {
    const db = await getTestDatabase();
    await insertJutsus([jutsuRow("gated", definition)]);
    await own("gated");
    for (const change of [place("gated"), place("gated", "a")])
      expect(await arrange(change)).toEqual({ success: false, message });
    // The same jutsu already equipped may still be sorted and taken out.
    await setEquipped("gated", true);
    await db
      .update(jutsuLoadout)
      .set({ jutsuIds: ["gated", "a", "b"] })
      .where(eq(jutsuLoadout.id, "main"));
    const seen = { jutsuIds: ["gated", "a", "b"], equipped: ["gated", "a", "b"] };
    expect((await arrange(place("gated", "b"), seen)).success).toBe(true);
    expect(
      (await arrange(remove("gated"), { ...seen, jutsuIds: ["b", "a", "gated"] }))
        .success,
    ).toBe(true);
  });

  /** Equip fillers until `free` places are left; returns what the player then sees. */
  const fillPlaces = async (free: number) => {
    const db = await getTestDatabase();
    const count = calcJutsuEquipLimit(player) - 2 - free;
    const fillers = Array.from({ length: count }, (_, index) => `fill-${index}`);
    await insertJutsus(fillers.map((id) => jutsuRow(id)));
    for (const id of fillers) await own(id, true);
    const jutsuIds = ["a", "b", ...fillers];
    await db.update(jutsuLoadout).set({ jutsuIds }).where(eq(jutsuLoadout.id, "main"));
    return { jutsuIds, equipped: jutsuIds };
  };

  it("fills the last place but goes no further, while replacing still works", async () => {
    const seen = await fillPlaces(1);
    expect((await arrange(place("new"), seen)).success).toBe(true);
    const full = [...seen.jutsuIds, "new"];
    expect(await arrange(place("stored"), { jutsuIds: full, equipped: full })).toEqual({
      success: false,
      message: "You cannot equip more jutsu",
    });
    expect(
      (await arrange(place("stored", "a"), { jutsuIds: full, equipped: full })).success,
    ).toBe(true);
    expect((await readState()).equipped).toHaveLength(calcJutsuEquipLimit(player));
  });

  /** One stun and two heals may be equipped; the player has one of each. */
  const capCategories = async () => {
    const db = await getTestDatabase();
    await db.insert(jutsuEquipLimit).values([
      { category: "stun", unrankedMaxEquipped: 1, rankedMaxEquipped: 0 },
      { category: "heal", unrankedMaxEquipped: 2, rankedMaxEquipped: 0 },
    ]);
    const stun = { effects: [StunTag.parse({})] };
    const heal = { effects: [HealTag.parse({})] };
    await insertJutsus([
      jutsuRow("stun-1", stun),
      jutsuRow("stun-2", stun),
      jutsuRow("heal-1", heal),
      jutsuRow("heal-2", heal),
      jutsuRow("heal-3", heal),
    ]);
    for (const id of ["stun-1", "heal-1"]) await own(id, true);
    for (const id of ["stun-2", "heal-2", "heal-3"]) await own(id);
    const jutsuIds = ["stun-1", "heal-1", "a", "b"];
    await db.update(jutsuLoadout).set({ jutsuIds }).where(eq(jutsuLoadout.id, "main"));
    return { jutsuIds, equipped: jutsuIds };
  };

  it("enforces a category limit unless the outgoing jutsu frees its place", async () => {
    const seen = await capCategories();
    const refused = {
      success: false,
      message: "You cannot equip more than 1 stun jutsu",
    };
    expect(await arrange(place("stun-2"), seen)).toEqual(refused);
    expect(await arrange(place("stun-2", "heal-1"), seen)).toEqual(refused);
    expect((await arrange(place("stun-2", "stun-1"), seen)).success).toBe(true);
    const swapped = ["stun-2", "heal-1", "a", "b"];
    expect(
      (await arrange(place("heal-2"), { jutsuIds: swapped, equipped: swapped }))
        .success,
    ).toBe(true);
    const healed = [...swapped, "heal-2"];
    expect(
      await arrange(place("heal-3"), { jutsuIds: healed, equipped: healed }),
    ).toEqual({ success: false, message: "You cannot equip more than 2 heal jutsu" });
    await expectState(healed, ["a", "b", "heal-1", "heal-2", "stun-2"]);
  });

  /** Run `action` after every check passed, just before the write. */
  const raceBeforeWrite = async (
    change: JutsuLoadoutChange,
    action: (db: DrizzleClient) => PromiseLike<unknown>,
    seen?: Parameters<typeof arrange>[1],
  ) => {
    const db = await getTestDatabase();
    let ran = false;
    const raced = beforeStatements(db, jutsuLoadout, [
      async () => {
        ran = true;
        await action(db);
      },
    ]);
    const result = await arrange(change, seen, raced);
    expect(ran).toBe(true);
    return result;
  };
  const everyChange = [place("a", "b"), place("new", "a"), place("new"), remove("a")];

  it("writes nothing once another loadout is active", async () => {
    for (const change of everyChange) {
      expect(
        await raceBeforeWrite(change, (db) =>
          db
            .update(userData)
            .set({ jutsuLoadout: "spare" })
            .where(eq(userData.userId, userId)),
        ),
      ).toEqual(STALE);
      await expectUntouched();
      const db = await getTestDatabase();
      await db
        .update(userData)
        .set({ jutsuLoadout: "main" })
        .where(eq(userData.userId, userId));
    }
  });

  it("keeps an order saved just before the write", async () => {
    const saved = ["b", "stored", "a"];
    for (const change of everyChange) {
      await (await getTestDatabase())
        .update(jutsuLoadout)
        .set({ jutsuIds: ["a", "stored", "b"] })
        .where(eq(jutsuLoadout.id, "main"));
      expect(
        await raceBeforeWrite(change, (db) =>
          db
            .update(jutsuLoadout)
            .set({ jutsuIds: saved })
            .where(eq(jutsuLoadout.id, "main")),
        ),
      ).toEqual(STALE);
      await expectState(saved, ["a", "b"]);
    }
  });

  it("writes nothing when another jutsu was equipped or unequipped", async () => {
    for (const change of everyChange) {
      expect(await raceBeforeWrite(change, () => setEquipped("stored", true))).toEqual(
        STALE,
      );
      await expectState(["a", "stored", "b"], ["a", "b", "stored"]);
      await setEquipped("stored", false);
      expect(await raceBeforeWrite(change, () => setEquipped("b", false))).toEqual(
        STALE,
      );
      await expectState(["a", "stored", "b"], ["a"]);
      await setEquipped("b", true);
    }
  });

  it("writes nothing when equipment changed but its size did not", async () => {
    expect(
      await raceBeforeWrite(place("a", "b"), async () => {
        await setEquipped("b", false);
        await setEquipped("stored", true);
      }),
    ).toEqual(STALE);
    await expectState(["a", "stored", "b"], ["a", "stored"]);
  });

  it("leaves the replaced jutsu equipped when the new one was forgotten", async () => {
    for (const change of [place("new", "a"), place("new")]) {
      expect(
        await raceBeforeWrite(change, (db) =>
          db.delete(userJutsu).where(eq(userJutsu.id, `${userId}-new`)),
        ),
      ).toEqual(STALE);
      await expectUntouched();
      await own("new");
    }
  });

  it("checks the slot allowance of an equip at the write, but not of a reorder", async () => {
    const changed: Partial<UserData>[] = [
      { rank: "GENIN" },
      { federalStatus: "GOLD" },
      { staffAccount: true },
      { extraJutsuSlots: 1 },
    ];
    for (const values of changed) {
      expect(
        await raceBeforeWrite(place("new"), (db) =>
          db.update(userData).set(values).where(eq(userData.userId, userId)),
        ),
      ).toEqual(STALE);
      await expectUntouched();
      await (await getTestDatabase())
        .update(userData)
        .set(player)
        .where(eq(userData.userId, userId));
    }
    expect(
      (
        await raceBeforeWrite(place("a", "b"), (db) =>
          db.update(userData).set({ rank: "GENIN" }).where(eq(userData.userId, userId)),
        )
      ).success,
    ).toBe(true);
  });

  it("confirms a committed change whose answer was lost", async () => {
    const db = await getTestDatabase();
    for (const [change, order, equipped] of [
      [place("new", "a"), ["new", "stored", "b"], ["b", "new"]],
      [remove("b"), ["new", "stored"], ["new"]],
    ] as const) {
      const before = await readState();
      const lost = aroundStatements(db, jutsuLoadout, async (run) => {
        await run();
        throw new Error("Connection lost");
      });
      const result = await arrange(
        change,
        { jutsuIds: before.orders.main, equipped: before.equipped },
        lost,
      );
      expect(result).toMatchObject({ success: true, data: { jutsuIds: order } });
      await expectState([...order], [...equipped]);
    }
  });

  it("reports an unknown outcome as a failed request, never as a refusal", async () => {
    const db = await getTestDatabase();
    const failing = aroundStatements(db, jutsuLoadout, async () => {
      throw new Error("Connection lost");
    });
    await expect(arrange(place("new", "a"), {}, failing)).rejects.toThrow();
    await expectUntouched();
  });

  it("starts over after a deadlock", async () => {
    const db = await getTestDatabase();
    let attempts = 0;
    const deadlocked = aroundStatements(db, jutsuLoadout, async (run) => {
      attempts += 1;
      if (attempts === 1) throw new Error("Deadlock found when trying to get lock");
      return run();
    });
    expect((await arrange(place("new", "a"), {}, deadlocked)).success).toBe(true);
    expect(attempts).toBe(2);
    await expectState(["new", "stored", "b"], ["b", "new"]);
  });

  it("never exceeds a category limit against a jutsu learned at the same time", async () => {
    const db = await getTestDatabase();
    const seen = await capCategories();
    const fund = { status: "AWAKE", money: 1_000_000 } as const;
    await db.update(userData).set(fund).where(eq(userData.userId, userId));
    await resetTables(userVote);
    await insertUserVotes([{ userId }]);
    const learnedRow = eq(userJutsu.jutsuId, "heal-3");
    await db.delete(userJutsu).where(learnedRow);
    const caller = callerForDatabase(jutsuRouter, userId, db);
    for (let round = 0; round < 25; round++) {
      const [arranged, learned] = await Promise.all([
        arrange(place("heal-2"), seen),
        caller.startTraining({ jutsuId: "heal-3" }),
      ]);
      expect(learned.success, learned.message).toBe(true);
      const { orders, equipped } = await readState();
      expect(equipped.filter((id) => id.startsWith("heal"))).toHaveLength(2);
      expect([arranged.success, !!learned.equip].filter(Boolean)).toHaveLength(1);
      expect([...(orders.main ?? [])].sort()).toEqual(equipped);
      await setEquipped("heal-2", false);
      await db.delete(userJutsu).where(learnedRow);
      await db
        .update(jutsuLoadout)
        .set({ jutsuIds: seen.jutsuIds })
        .where(eq(jutsuLoadout.id, "main"));
    }
  }, 60_000);

  it("keeps the last capped place from an equip that waited for the write", async () => {
    const db = await getTestDatabase();
    const seen = await capCategories();
    // The competing request timed its equip before this change but commits after it.
    const competingAt = new Date("2021-01-01");
    await db.update(userJutsu).set({ updatedAt: new Date("2020-01-01") });
    expect((await arrange(place("heal-2"), seen)).success).toBe(true);
    await db
      .update(userJutsu)
      .set({ equipped: true, updatedAt: competingAt })
      .where(eq(userJutsu.id, `${userId}-heal-3`));
    const heal = await db.query.jutsu.findFirst({ where: eq(jutsu.id, "heal-3") });
    if (!heal) throw new Error("Missing jutsu");
    expect(
      await rollbackEquipIfOverCap({
        client: db,
        userId,
        userJutsuId: `${userId}-heal-3`,
        maxEquip: calcJutsuEquipLimit(player),
        flags: getJutsuCapFlags(heal),
        caps: await fetchJutsuEquipCaps(db),
      }),
    ).toBe(false);
    expect((await readState()).equipped).toEqual([
      "a",
      "b",
      "heal-1",
      "heal-2",
      "stun-1",
    ]);
  });

  it("applies one of several simultaneous changes made from the same view", async () => {
    const results = await Promise.all([
      arrange(place("new", "a")),
      arrange(place("stored", "b")),
      arrange(place("a", "b")),
    ]);
    expect(results.filter((result) => result.success)).toHaveLength(1);
    expect(results.filter((result) => "isLoadoutStale" in result)).toHaveLength(2);
    const winner = results.find((result) => result.success)?.data;
    const { orders, equipped } = await readState();
    expect(orders.main).toEqual(winner?.jutsuIds);
    expect(equipped).toEqual([...(winner?.equippedJutsuIds ?? [])].sort());
  });
});
