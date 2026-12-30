import { describe, expect, it } from "bun:test";
import type { Jutsu } from "@/drizzle/schema";
import { buildJutsuEquipCaps } from "@/libs/jutsu";
import {
  arrangeJutsuLoadout,
  describeJutsuLoadoutChange,
  findJutsuEquipLimitError,
  getShownJutsuOrder,
  listTouchedJutsuEquipLimits,
} from "@/libs/jutsuLoadout";
import type { UserWithRelations } from "@/routers/profile";
import { HealTag, StunTag } from "@/validators/combat";
import type { JutsuLoadoutChange } from "@/validators/jutsu";
import { makeJutsu } from "../setup/combat";

const state = (jutsuIds: string[], equippedJutsuIds: string[]) => ({
  jutsuIds,
  equippedJutsuIds,
});

describe("shown loadout order", () => {
  it("follows the stored order and leaves out stored jutsu that are not equipped", () => {
    expect(getShownJutsuOrder(state(["c", "x", "a"], ["a", "c"]))).toEqual(["c", "a"]);
  });

  it("appends equipped jutsu missing from the stored order in their given order", () => {
    expect(getShownJutsuOrder(state(["b"], ["d", "b", "a"]))).toEqual(["b", "d", "a"]);
  });

  it("shows a jutsu stored twice once", () => {
    expect(getShownJutsuOrder(state(["a", "b", "a"], ["a", "b"]))).toEqual(["a", "b"]);
  });

  it("is empty without equipped jutsu", () => {
    expect(getShownJutsuOrder(state(["a"], []))).toEqual([]);
  });
});

describe("arranging a loadout", () => {
  const place = (jutsuId: string, targetJutsuId?: string) =>
    ({ type: "place", jutsuId, targetJutsuId }) as const;

  it("exchanges the places of two equipped jutsu and keeps unequipped entries", () => {
    expect(
      arrangeJutsuLoadout(
        state(["a", "x", "b", "c"], ["a", "b", "c"]),
        place("a", "c"),
      ),
    ).toEqual({
      jutsuIds: ["c", "x", "b", "a"],
      equippedJutsuIds: ["c", "b", "a"],
    });
  });

  it("moves an equipped jutsu to the end for a free place", () => {
    expect(
      arrangeJutsuLoadout(state(["a", "b", "c"], ["a", "b", "c"]), place("a")),
    ).toEqual({ jutsuIds: ["b", "c", "a"], equippedJutsuIds: ["b", "c", "a"] });
  });

  it("puts a new jutsu in the exact place of the one it replaces", () => {
    expect(
      arrangeJutsuLoadout(state(["a", "x", "b"], ["a", "b"]), place("new", "a")),
    ).toEqual({
      jutsuIds: ["new", "x", "b"],
      equippedJutsuIds: ["new", "b"],
      equipId: "new",
      unequipId: "a",
    });
  });

  it.each([[["new", "a", "b"]], [["a", "new", "b"]], [["a", "b", "new"]]])(
    "lists a jutsu already stored in %j once after it replaces another",
    (stored) => {
      expect(arrangeJutsuLoadout(state(stored, ["a", "b"]), place("new", "b"))).toEqual(
        {
          jutsuIds: ["a", "new"],
          equippedJutsuIds: ["a", "new"],
          equipId: "new",
          unequipId: "b",
        },
      );
    },
  );

  it("equips at the end, also when the jutsu was stored earlier in the order", () => {
    expect(arrangeJutsuLoadout(state(["new", "x", "a"], ["a"]), place("new"))).toEqual({
      jutsuIds: ["x", "a", "new"],
      equippedJutsuIds: ["a", "new"],
      equipId: "new",
    });
  });

  it("adds equipped jutsu missing from the stored order before changing it", () => {
    expect(
      arrangeJutsuLoadout(state(["a", "x"], ["a", "b", "c"]), place("a", "c")),
    ).toEqual({
      jutsuIds: ["c", "x", "b", "a"],
      equippedJutsuIds: ["c", "b", "a"],
    });
  });

  it("takes a removed jutsu out of the order and the equipment", () => {
    expect(
      arrangeJutsuLoadout(state(["a", "x", "b"], ["a", "b"]), {
        type: "remove",
        jutsuId: "a",
      }),
    ).toEqual({ jutsuIds: ["x", "b"], equippedJutsuIds: ["b"], unequipId: "a" });
  });

  it.each([
    ["placing a jutsu on itself", place("a", "a")],
    ["a target that is not equipped", place("a", "x")],
    ["replacing a jutsu that is not equipped", place("new", "x")],
    ["moving the last jutsu to the end", place("b")],
    [
      "removing a jutsu that is not equipped",
      { type: "remove", jutsuId: "x" } as const,
    ],
  ])("changes nothing for %s", (_name, change) => {
    expect(
      arrangeJutsuLoadout(state(["a", "b", "x"], ["a", "b"]), change),
    ).toBeUndefined();
  });

  it("does not modify its input", () => {
    const before = state(["a", "b"], ["a", "b"]);
    arrangeJutsuLoadout(before, place("new", "a"));
    expect(before).toEqual(state(["a", "b"], ["a", "b"]));
  });
});

describe("equip limits of a change", () => {
  const stun = StunTag.parse({});
  const heal = HealTag.parse({});
  const owned = (id: string, effects: Jutsu["effects"] = [], actionCostPerc = 60) => ({
    jutsuId: id,
    jutsu: makeJutsu({ id, effects, actionCostPerc }),
  });
  const caps = buildJutsuEquipCaps(
    [
      { category: "stun", unrankedMaxEquipped: 1, rankedMaxEquipped: 0 },
      { category: "heal", unrankedMaxEquipped: 2, rankedMaxEquipped: 0 },
      { category: "40 AP", unrankedMaxEquipped: 3, rankedMaxEquipped: 0 },
      { category: "summon", unrankedMaxEquipped: null, rankedMaxEquipped: 0 },
    ],
    "unranked",
  );
  const equipped = [owned("s1", [stun]), owned("h1", [heal]), owned("plain")];

  it("accepts a jutsu while places are free and refuses it once all are taken", () => {
    const incoming = owned("new");
    expect(
      findJutsuEquipLimitError({ equipped, incoming, maxEquip: 4, caps }),
    ).toBeUndefined();
    expect(findJutsuEquipLimitError({ equipped, incoming, maxEquip: 3, caps })).toBe(
      "You cannot equip more jutsu",
    );
  });

  it("does not count the jutsu being replaced toward the places", () => {
    expect(
      findJutsuEquipLimitError({
        equipped,
        incoming: owned("new"),
        outgoingId: "plain",
        maxEquip: 3,
        caps,
      }),
    ).toBeUndefined();
  });

  it("names the category limit a jutsu breaks", () => {
    const incoming = owned("s2", [stun]);
    const message = "You cannot equip more than 1 stun jutsu";
    expect(findJutsuEquipLimitError({ equipped, incoming, maxEquip: 9, caps })).toBe(
      message,
    );
    expect(
      findJutsuEquipLimitError({
        equipped,
        incoming,
        outgoingId: "h1",
        maxEquip: 9,
        caps,
      }),
    ).toBe(message);
  });

  it("allows one capped jutsu to replace another of the same category", () => {
    expect(
      findJutsuEquipLimitError({
        equipped,
        incoming: owned("s2", [stun]),
        outgoingId: "s1",
        maxEquip: 3,
        caps,
      }),
    ).toBeUndefined();
  });

  it("lists the filled and touched limits as they stand after the change", () => {
    expect(listTouchedJutsuEquipLimits({ equipped, caps })).toEqual([
      {
        key: "stun",
        label: "stun",
        count: 1,
        max: 1,
        isTouched: false,
        isExceeded: false,
      },
      {
        key: "heal",
        label: "heal",
        count: 1,
        max: 2,
        isTouched: false,
        isExceeded: false,
      },
    ]);
    expect(
      listTouchedJutsuEquipLimits({
        equipped,
        incoming: owned("s2", [stun], 40),
        outgoingId: "h1",
        caps,
      }),
    ).toEqual([
      {
        key: "stun",
        label: "stun",
        count: 2,
        max: 1,
        isTouched: true,
        isExceeded: true,
      },
      {
        key: "heal",
        label: "heal",
        count: 0,
        max: 2,
        isTouched: true,
        isExceeded: false,
      },
      {
        key: "40 AP",
        label: "40 AP",
        count: 1,
        max: 3,
        isTouched: true,
        isExceeded: false,
      },
    ]);
  });
});

describe("what a change would do", () => {
  const heal = HealTag.parse({});
  const owned = (id: string, fields: Partial<Jutsu> = {}) => ({
    jutsuId: id,
    jutsu: makeJutsu({
      id,
      name: id.charAt(0).toUpperCase() + id.slice(1),
      requiredRank: "STUDENT",
      jutsuRank: "D",
      effects: [],
      actionCostPerc: 60,
      ...fields,
    }),
  });
  const caps = buildJutsuEquipCaps(
    [
      { category: "heal", unrankedMaxEquipped: 1, rankedMaxEquipped: 0 },
      { category: "40 AP", unrankedMaxEquipped: 2, rankedMaxEquipped: 0 },
    ],
    "unranked",
  );
  const rows = [
    owned("mend", { effects: [heal] }),
    owned("gale"),
    owned("cure", { effects: [heal] }),
    owned("titan", { requiredLevel: 90 }),
  ];
  const player = {
    rank: "GENIN",
    level: 20,
    role: "USER",
    items: [],
    userSkills: [],
    effectiveMasteries: {},
  } as unknown as NonNullable<UserWithRelations>;
  const describeChange = (
    change: JutsuLoadoutChange,
    options: Partial<Parameters<typeof describeJutsuLoadoutChange>[0]> = {},
  ) =>
    describeJutsuLoadoutChange({
      change,
      state: state(["mend", "stored", "gale"], ["gale", "mend"]),
      owned: rows,
      maxEquip: 8,
      caps,
      ...options,
    });
  const place = (jutsuId: string, targetJutsuId?: string) =>
    ({ type: "place", jutsuId, targetJutsuId }) as const;

  it.each([
    [place("cure", "mend"), "Replaces Mend", "Cure replaces Mend"],
    [
      place("mend", "gale"),
      "Changes places with Gale",
      "Mend changes places with Gale",
    ],
    [place("titan"), "Equip", "Titan is equipped"],
    [place("mend"), "Moves to the end", "Mend moves to the end"],
    [{ type: "remove", jutsuId: "mend" } as const, "Unequip", "Mend is unequipped"],
  ])("names %j", (change, label, done) => {
    expect(describeChange(change)).toMatchObject({ label, done });
    expect(describeChange(change)?.refusal).toBeUndefined();
  });

  it.each([
    ["itself", place("mend", "mend")],
    ["its own place at the end", place("gale")],
    ["a target that is gone", place("cure", "stored")],
    ["a jutsu that is gone", place("lost")],
  ])("says nothing over %s", (_name, change) => {
    expect(describeChange(change)).toBeUndefined();
  });

  it("names a broken limit with its numbers and counts it as it would stand", () => {
    const preview = describeChange(place("cure", "gale"));
    expect(preview?.refusal).toEqual({
      message: "You cannot equip more than 1 heal jutsu",
      reason: "Heal: 1 of 1",
      isLimit: true,
    });
    expect(preview?.limits).toMatchObject([{ key: "heal", count: 2, max: 1 }]);
    expect(describeChange(place("cure"))?.refusal?.reason).toBe("Heal: 1 of 1");
  });

  it("asks to unequip first with more equipped than places, but still moves", () => {
    expect(
      describeChange(place("titan", "gale"), { maxEquip: 1 })?.refusal?.reason,
    ).toBe("Unequip other first");
    expect(
      describeChange(place("mend", "gale"), { maxEquip: 1 })?.refusal,
    ).toBeUndefined();
  });

  it("names an unmet requirement of the player, also for the bloodline item", () => {
    expect(describeChange(place("titan", "gale"), { user: player })?.refusal).toEqual({
      message: "You cannot equip this jutsu due to missing requirements",
      reason: "Needs level 90",
    });
    expect(
      describeChange(place("bound"), {
        user: player,
        owned: [...rows, owned("bound", { requiredBloodlineItemId: "relic" })],
      })?.refusal?.reason,
    ).toBe("Needs an item");
    // An equipped jutsu that is locked by now can still be moved.
    expect(
      describeChange(place("titan", "gale"), {
        user: player,
        state: state(["titan", "gale"], ["titan", "gale"]),
      })?.refusal,
    ).toBeUndefined();
  });

  it("refuses nothing and shows no limits until the limits are read", () => {
    expect(
      describeChange(place("cure", "gale"), { user: player, caps: undefined }),
    ).toEqual({ label: "Replaces Gale", done: "Cure replaces Gale", limits: [] });
  });
});
