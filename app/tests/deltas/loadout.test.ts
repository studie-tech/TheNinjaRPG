import { describe, expect, it } from "bun:test";
import {
  getArrangedJutsus,
  getArrangedLoadoutUserUpdate,
  getEquippedJutsuProfilePatch,
  getJutsusWithEquipped,
} from "@/deltas/jutsu";
import {
  getClearedItemLoadouts,
  getEquippedJutsuLoadouts,
  getLoadoutsWithHotkeys,
  getOrderedJutsuLoadouts,
} from "@/deltas/loadout";

describe("cleared item loadouts", () => {
  const rows = [
    { id: "main", itemData: [{ userItemId: "a" }] },
    { id: "spare", itemData: [{ userItemId: "b" }] },
  ];
  it("empties only the loadout an unequip-all cleared", () => {
    expect(getClearedItemLoadouts(rows, "main")).toEqual([
      { id: "main", itemData: [] },
      rows[1]!,
    ]);
  });

  it("keeps the loaded list when no loadout changed and reads a missing one again", () => {
    expect(getClearedItemLoadouts(rows, null)).toBe(rows);
    expect(getClearedItemLoadouts(rows, "missing")).toBeUndefined();
  });
});

it("applies confirmed equip membership against its server baseline without replacing other loadouts", () => {
  const rows = [
    { id: "one", name: "Main", jutsuIds: ["a"] },
    { id: "two", name: "Spare", jutsuIds: ["c"] },
  ];
  const change = {
    equipped: true,
    jutsuId: "b",
    loadout: { id: "one", jutsuIds: ["a"] },
  };
  expect(getEquippedJutsuLoadouts(rows, change)).toEqual([
    { ...rows[0]!, jutsuIds: ["a", "b"] },
    rows[1]!,
  ]);
  expect(
    getEquippedJutsuLoadouts(rows, { ...change, equipped: false, jutsuId: "a" })?.[0]
      ?.jutsuIds,
  ).toEqual([]);
  expect(
    getEquippedJutsuLoadouts(rows, {
      ...change,
      loadout: { id: "one", jutsuIds: ["newer"] },
    }),
  ).toBeUndefined();
  expect(
    getEquippedJutsuLoadouts(rows, { ...change, loadout: undefined }),
  ).toBeUndefined();
  expect(getEquippedJutsuLoadouts(rows, undefined)).toBeUndefined();
  expect(rows[0]?.jutsuIds).toEqual(["a"]);
});

it("reconciles profile equipment only for the confirmed active loadout and membership baseline", () => {
  const user = {
    jutsuLoadout: "one",
    loadout: { jutsuIds: ["a"] },
    jutsus: [{ jutsuId: "a" }],
  } as Parameters<typeof getEquippedJutsuProfilePatch>[0];
  const change = {
    equipped: true,
    jutsuId: "b",
    loadout: { id: "one", jutsuIds: ["a"] },
  };
  expect(getEquippedJutsuProfilePatch(user, change)).toEqual({
    loadout: { jutsuIds: ["a", "b"] },
    jutsus: [{ jutsuId: "a" }, { jutsuId: "b" }],
  });
  expect(
    getEquippedJutsuProfilePatch({ ...user, jutsuLoadout: "other" }, change),
  ).toBeUndefined();
  expect(
    getEquippedJutsuProfilePatch(user, {
      ...change,
      loadout: { id: "one", jutsuIds: [] },
    }),
  ).toBeUndefined();
  expect(
    getEquippedJutsuProfilePatch(user, { ...change, loadout: undefined }),
  ).toBeUndefined();
});

it("keeps the saved order bound to its requested loadout and recovers missing destinations", () => {
  const rows = [{ id: "one", name: "Main", jutsuIds: ["a", "b"] }];
  expect(getOrderedJutsuLoadouts(rows, "one", ["b", "a"])).toEqual([
    { ...rows[0]!, jutsuIds: ["b", "a"] },
  ]);
  expect(getOrderedJutsuLoadouts(rows, "missing", [])).toBeUndefined();
  expect(getOrderedJutsuLoadouts(rows, "one", undefined)).toBeUndefined();
});

type Loadout = { id: string; name: string; hotkeys: Record<string, string> };

const rows: Loadout[] = [
  { id: "one", name: "One", hotkeys: { q: "jutsu-a" } },
  { id: "two", name: "Two", hotkeys: {} },
];

describe("loadout hotkeys", () => {
  it("replaces only the saved loadout's keys and keeps other rows", () => {
    const updated = getLoadoutsWithHotkeys(rows, "two", { e: "item-b" });
    expect(updated?.map((row) => row.hotkeys)).toEqual([
      { q: "jutsu-a" },
      { e: "item-b" },
    ]);
    expect(updated?.[0]).toBe(rows[0]!);
    expect(rows[1]?.hotkeys).toEqual({});
  });

  it("patches nothing when the loadout is not loaded", () => {
    expect(getLoadoutsWithHotkeys(rows, "missing", { e: "item-b" })).toBeUndefined();
  });
});

it("shows a changed loadout's order and equipment on the profile", () => {
  expect(
    getArrangedLoadoutUserUpdate({
      jutsuIds: ["b", "stored", "a"],
      equippedJutsuIds: ["b", "a"],
    }),
  ).toEqual({
    userPatch: {
      loadout: { jutsuIds: ["b", "stored", "a"] },
      jutsus: [{ jutsuId: "b" }, { jutsuId: "a" }],
    },
  });
});

const owned = [
  { jutsuId: "a", equipped: true },
  { jutsuId: "b", equipped: false },
];

it("marks exactly the equipped jutsu and keeps unchanged rows", () => {
  const rows = getJutsusWithEquipped(owned, ["a", "b", "not-loaded"]);
  expect(rows).toEqual([
    { jutsuId: "a", equipped: true },
    { jutsuId: "b", equipped: true },
  ]);
  expect(rows[0]).toBe(owned[0]!);
});

it("reads a filtered list again only when its rows may change", () => {
  const filter = { includeEquipped: true, name: "search" };
  const swapped = { equippedJutsuIds: ["b"], unequipId: "a" };
  const added = { equippedJutsuIds: ["a", "b"] };
  const unloaded = { equippedJutsuIds: ["a", "not-loaded"] };
  expect(getArrangedJutsus(owned, swapped, {})?.map((row) => row.equipped)).toEqual([
    false,
    true,
  ]);
  expect(getArrangedJutsus(owned, swapped, { name: "search" })).toBeDefined();
  expect(getArrangedJutsus(owned, swapped, filter)).toBeUndefined();
  expect(getArrangedJutsus(owned, added, filter)).toBeDefined();
  expect(getArrangedJutsus(owned, unloaded, filter)).toBeUndefined();
  expect(getArrangedJutsus(owned, unloaded, {})).toBeUndefined();
  expect(getArrangedJutsus(owned, unloaded, { name: "search" })).toBeDefined();
});
