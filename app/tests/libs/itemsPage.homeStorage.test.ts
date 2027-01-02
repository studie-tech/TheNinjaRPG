import { describe, expect, it } from "bun:test";
import type { UserData, UserItemWithRelations } from "@/drizzle/schema";
import { getInventoryBucketCapacity } from "@/libs/item";
import {
  homeStorageBlockReason,
  homeStorageMoveBlockReason,
  homeStorageMoveMessage,
  homeStorageParts,
  planBulkHomeStorageMove,
  planHomeStorageMove,
  storageTotal,
} from "@/libs/itemsPage";

const row = (
  id: string,
  overrides: Partial<UserItemWithRelations> = {},
  item: Partial<UserItemWithRelations["item"]> = {},
) =>
  ({
    id,
    quantity: 1,
    equipped: "NONE",
    storedAtHome: false,
    isInAuction: false,
    ...overrides,
    item: { name: id, itemType: "WEAPON", isEventItem: false, ...item },
  }) as unknown as UserItemWithRelations;

const user = {
  federalStatus: "NONE",
  extraItemSlots: 0,
  anbuId: null,
} as unknown as UserData;

describe("homeStorageBlockReason", () => {
  const atHome = { sector: 7, status: "AWAKE", village: { sector: 7 } } as const;

  it("lets a player awake or asleep in their own village use home storage", () => {
    expect(homeStorageBlockReason(atHome)).toBeNull();
    expect(homeStorageBlockReason({ ...atHome, status: "ASLEEP" })).toBeNull();
  });

  it("sends a player elsewhere back to their village", () => {
    const message = "Return to your own village to use your home storage";
    expect(homeStorageBlockReason({ ...atHome, sector: 8 })).toBe(message);
    expect(homeStorageBlockReason({ ...atHome, village: null })).toBe(message);
  });

  it("refuses while travelling, fighting, queued or in hospital", () => {
    for (const status of ["TRAVEL", "BATTLE", "QUEUED", "HOSPITALIZED"] as const) {
      expect(homeStorageBlockReason({ ...atHome, status })).toBe(
        "You cannot use your home storage right now",
      );
    }
  });
});

describe("planHomeStorageMove", () => {
  it("names the backpack slots held by listings when a withdrawal does not fit", () => {
    const capacity = getInventoryBucketCapacity("normal", user);
    const rows = [
      ...Array.from({ length: capacity }, (_, index) =>
        row(`carried-${index}`, { isInAuction: index < 2 }),
      ),
      row("stored", { storedAtHome: true }),
    ];
    const plan = planHomeStorageMove({
      rows,
      userItemIds: ["stored"],
      toHome: false,
      user,
      homeStorage: 12,
    });
    expect(plan.refused).toEqual([
      {
        userItemId: "stored",
        name: "stored",
        reason:
          "does not fit: Inventory is full (2 slots are held by auction listings or trade offers)",
      },
    ]);
  });

  it("names the backpack slots held by unfinished crafts when a withdrawal does not fit", () => {
    const capacity = getInventoryBucketCapacity("normal", user);
    const rows = [
      ...Array.from({ length: capacity }, (_, index) =>
        row(`carried-${index}`, {
          craftingFinishedAt: index < 1 ? new Date(Date.now() + 3_600_000) : null,
        }),
      ),
      row("stored", { storedAtHome: true }),
    ];
    const plan = planHomeStorageMove({
      rows,
      userItemIds: ["stored"],
      toHome: false,
      user,
      homeStorage: 12,
    });
    expect(plan.refused[0]?.reason).toBe(
      "does not fit: Inventory is full (1 slot is held by an unfinished craft)",
    );
  });

  it("stores carried stacks until their home bucket is full, in request order", () => {
    // A 12-slot home holds 12 items and 2 materials.
    const rows = [
      row("ore-stored", { storedAtHome: true }, { itemType: "MATERIAL" }),
      row("ore-a", {}, { itemType: "MATERIAL" }),
      row("ore-b", {}, { itemType: "MATERIAL" }),
      row("sword"),
    ];
    const plan = planHomeStorageMove({
      rows,
      userItemIds: ["ore-a", "ore-b", "sword"],
      toHome: true,
      user,
      homeStorage: 12,
    });
    expect(plan.moving.map((ui) => ui.id)).toEqual(["ore-a", "sword"]);
    expect(plan.refused).toEqual([
      {
        userItemId: "ore-b",
        name: "ore-b",
        reason: "does not fit: Your home materials storage is full",
      },
    ]);
  });

  it("takes stored stacks out until their backpack bucket is full", () => {
    const max = getInventoryBucketCapacity("normal", user);
    const carried = Array.from({ length: max - 1 }, (_, index) =>
      row(`carried-${index}`),
    );
    const rows = [
      ...carried,
      row("a", { storedAtHome: true }),
      row("b", { storedAtHome: true }),
    ];
    const plan = planHomeStorageMove({
      rows,
      userItemIds: ["a", "b"],
      toHome: false,
      user,
      homeStorage: 12,
    });
    expect(plan.moving.map((ui) => ui.id)).toEqual(["a"]);
    expect(plan.refused).toEqual([
      { userItemId: "b", name: "b", reason: "does not fit: Inventory is full" },
    ]);
  });

  it.each([
    [{ isInAuction: true }, "an auction listing or trade offer"],
    [{ craftingFinishedAt: new Date(Date.now() + 3_600_000) }, "an unfinished craft"],
  ] as const)("counts a held stack withdrawn earlier in the batch (%j)", (held, by) => {
    const capacity = getInventoryBucketCapacity("normal", user);
    const rows = [
      ...Array.from({ length: capacity - 1 }, (_, index) => row(`carried-${index}`)),
      row("held", { storedAtHome: true, ...held }),
      row("stored", { storedAtHome: true }),
    ];
    const plan = planHomeStorageMove({
      rows,
      userItemIds: ["held", "stored"],
      toHome: false,
      user,
      homeStorage: 12,
    });
    expect(plan.moving.map((ui) => ui.id)).toEqual(["held"]);
    expect(plan.refused[0]?.reason).toBe(
      `does not fit: Inventory is full (1 slot is held by ${by})`,
    );
    expect(rows.find((ui) => ui.id === "held")?.storedAtHome).toBe(true);
  });

  it("takes stored stacks out into the slot listings of one item share", () => {
    const capacity = getInventoryBucketCapacity("normal", user);
    const stackable = {
      itemType: "CONSUMABLE",
      canStack: true,
      stackSize: 10,
    } as const;
    const lot = (id: string) =>
      row(
        id,
        { itemId: "pill", quantity: 2, isInAuction: true, imbuements: [], level: 1 },
        stackable,
      );
    const rows = [
      ...Array.from({ length: capacity - 2 }, (_, index) => row(`carried-${index}`)),
      lot("lot-a"),
      lot("lot-b"),
      row("a", { storedAtHome: true }),
      row("b", { storedAtHome: true }),
    ];
    const plan = planHomeStorageMove({
      rows,
      userItemIds: ["a", "b"],
      toHome: false,
      user,
      homeStorage: 12,
    });
    expect(plan.moving.map((ui) => ui.id)).toEqual(["a"]);
    expect(plan.refused[0]?.reason).toBe(
      "does not fit: Inventory is full (1 slot is held by an auction listing or trade offer)",
    );
  });

  it("refuses stacks that cannot move and names why", () => {
    const rows = [
      row("worn", { equipped: "HAND_1" }),
      row("listed", { isInAuction: true }),
      row("chair", {}, { itemType: "FURNITURE" }),
      row("kept", { storedAtHome: true }),
    ];
    const plan = planHomeStorageMove({
      rows,
      userItemIds: ["worn", "listed", "chair", "kept", "gone"],
      toHome: true,
      user,
      homeStorage: 12,
    });
    expect(plan.moving).toEqual([]);
    expect(plan.refused.map(({ userItemId, reason }) => [userItemId, reason])).toEqual([
      ["worn", "is equipped"],
      ["listed", "is reserved in an auction or trade offer"],
      ["chair", "is furniture; manage it from your home"],
      ["kept", "is already in your home storage"],
      ["gone", "is not in your inventory"],
    ]);
  });

  it("lets a reserved stack be taken out", () => {
    const plan = planHomeStorageMove({
      rows: [row("listed", { isInAuction: true, storedAtHome: true })],
      userItemIds: ["listed"],
      toHome: false,
      user,
      homeStorage: 12,
    });
    expect(plan.moving.map((ui) => ui.id)).toEqual(["listed"]);
  });

  it.each([0, 1])(
    "recovers stored listings without spending the %s free backpack slots",
    (freeSlots) => {
      const capacity = getInventoryBucketCapacity("normal", user);
      const lot = (id: string, storedAtHome = false) =>
        row(
          id,
          {
            itemId: "pill",
            isInAuction: true,
            storedAtHome,
            imbuements: [],
            level: 1,
          },
          { itemType: "CONSUMABLE", canStack: true, stackSize: 10 },
        );
      const rows = [
        ...Array.from({ length: capacity - freeSlots - 1 }, (_, index) =>
          row(`carried-${index}`),
        ),
        lot("carried-listing"),
        lot("stored-listing-a", true),
        lot("stored-listing-b", true),
        row("stored-a", { storedAtHome: true }),
        row("stored-b", { storedAtHome: true }),
      ];
      const plan = planHomeStorageMove({
        rows,
        userItemIds: ["stored-listing-a", "stored-listing-b", "stored-a", "stored-b"],
        toHome: false,
        user,
        homeStorage: 12,
      });
      expect(plan.moving.map((ui) => ui.id)).toEqual([
        "stored-listing-a",
        "stored-listing-b",
        ...(freeSlots ? ["stored-a"] : []),
      ]);
      expect(plan.refused.map((ui) => ui.userItemId)).toEqual(
        freeSlots ? ["stored-b"] : ["stored-a", "stored-b"],
      );
      expect(rows.find((ui) => ui.id === "stored-listing-a")?.storedAtHome).toBe(true);
    },
  );
});

describe("homeStorageMoveMessage", () => {
  it("summarizes repeated capacity refusals once while keeping other reasons", () => {
    const reason =
      "does not fit: Inventory is full (3 slots are held: 2 by auction listings or trade offers, 1 by an unfinished craft)";
    const refused = [
      ...Array.from({ length: 10 }, () => ({ name: "Minor Repair Kit", reason })),
      { name: "Ore", reason: "is equipped" },
    ];
    expect(homeStorageMoveMessage(0, false, refused)).toBe(
      `Nothing was moved. 11 stayed: 10 items (${reason}); Ore is equipped.`,
    );
    expect(refused).toHaveLength(11);
    expect(refused[0]).toEqual({ name: "Minor Repair Kit", reason });
  });

  it("counts what moved and names what stayed", () => {
    expect(homeStorageMoveMessage(3, true, [])).toBe("Stored 3 items in your home.");
    expect(homeStorageMoveMessage(1, false, [])).toBe("Took 1 item out of your home.");
    expect(
      homeStorageMoveMessage(0, true, [{ name: "Ore", reason: "is equipped" }]),
    ).toBe("Nothing was moved. 1 stayed: Ore is equipped.");
  });
});

describe("homeStorageMoveBlockReason", () => {
  it("names why one stack cannot move as a sentence, keeping the message's casing", () => {
    const rows = Array.from({ length: 12 }, (_, index) =>
      row(`kept-${index}`, { storedAtHome: true }),
    );
    const input = { rows: [...rows, row("sword")], user, homeStorage: 12 };
    expect(
      homeStorageMoveBlockReason({ ...input, userItemId: "sword", toHome: true }),
    ).toBe("Does not fit: Your home storage is full");
    expect(
      homeStorageMoveBlockReason({ ...input, userItemId: "kept-0", toHome: false }),
    ).toBeNull();
  });
});

describe("bag names", () => {
  it("calls a full bag what the page calls it, held slots included", () => {
    const capacity = getInventoryBucketCapacity("normal", user);
    const rows = [
      ...Array.from({ length: capacity }, (_, index) =>
        row(`carried-${index}`, { isInAuction: index < 2 }),
      ),
      row("stored", { storedAtHome: true }),
    ];
    const bagLabels = {
      normal: "Gear bag",
      event: "Event bag",
      materials: "Materials bag",
      cooking: "Cooking bag",
      cards: "Card collection",
    };
    const plan = { rows, toHome: false, user, homeStorage: 12, bagLabels };
    const full =
      "Gear bag is full (2 slots are held by auction listings or trade offers)";
    expect(homeStorageMoveBlockReason({ ...plan, userItemId: "stored" })).toBe(
      `Does not fit: ${full}`,
    );
    expect(
      planBulkHomeStorageMove({ ...plan, userItemIds: ["stored"], limit: 10 }).staying,
    ).toEqual([{ userItemId: "stored", reason: full }]);
  });
});

describe("planBulkHomeStorageMove", () => {
  it("keeps the stacks that fit together, up to the limit", () => {
    // A 12-slot home holds 2 materials; one is stored already.
    const rows = [
      row("ore-stored", { storedAtHome: true }, { itemType: "MATERIAL" }),
      row("ore-a", {}, { itemType: "MATERIAL" }),
      row("ore-b", {}, { itemType: "MATERIAL" }),
    ];
    const plan = { rows, toHome: true, user, homeStorage: 12 };
    expect(
      planBulkHomeStorageMove({ ...plan, userItemIds: ["ore-a", "ore-b"], limit: 10 }),
    ).toEqual({
      userItemIds: ["ore-a"],
      // What stays says why in plain words, for the picking bar and the tiles.
      staying: [{ userItemId: "ore-b", reason: "Your home materials storage is full" }],
    });
    const carried = [row("a"), row("b"), row("c")];
    expect(
      planBulkHomeStorageMove({
        ...plan,
        rows: carried,
        userItemIds: ["a", "b", "c"],
        limit: 2,
      }).userItemIds,
    ).toEqual(["a", "b"]);
  });

  it("names why nothing moves when no stack fits", () => {
    const rows = [
      row("ore-stored", { storedAtHome: true }, { itemType: "MATERIAL" }),
      row("ore-stored-2", { storedAtHome: true }, { itemType: "MATERIAL" }),
      row("ore-a", {}, { itemType: "MATERIAL" }),
    ];
    expect(
      planBulkHomeStorageMove({
        rows,
        userItemIds: ["ore-a"],
        toHome: true,
        user,
        homeStorage: 12,
        limit: 10,
      }),
    ).toEqual({
      userItemIds: [],
      staying: [{ userItemId: "ore-a", reason: "Your home materials storage is full" }],
    });
  });
});

describe("homeStorageParts", () => {
  it("counts what is stored in its own part and leaves furniture out", () => {
    const stored = { storedAtHome: true };
    const parts = homeStorageParts(
      [
        row("sword", stored),
        row("shield", stored),
        row("carried"),
        row("ore", stored, { itemType: "MATERIAL" }),
        row("rice", stored, { itemType: "COOKING" }),
        row("stew", stored, { itemType: "MEAL" }),
        row("cake", stored, { itemType: "MEAL" }),
        row("bed", stored, { itemType: "FURNITURE" }),
      ],
      12,
    );
    expect(parts).toEqual([
      { value: "normal", count: 2, max: 12, over: false },
      { value: "materials", count: 1, max: 2, over: false },
      { value: "cooking", count: 3, max: 2, over: true },
    ]);
  });
});

describe("storageTotal", () => {
  it("counts every bucket against the sum of their limits", () => {
    expect(
      storageTotal([
        { count: 49, max: 60 },
        { count: 20, max: 50 },
        { count: 8, max: 50 },
      ]),
    ).toEqual({ used: 77, max: 160, over: false });
  });

  it("is over only while one bucket is over its own limit", () => {
    expect(
      storageTotal([
        { count: 61, max: 60 },
        { count: 0, max: 50 },
      ]).over,
    ).toBe(true);
  });
});
