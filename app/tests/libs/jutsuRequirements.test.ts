import { describe, expect, it } from "bun:test";
import { VILLAGE_SYNDICATE_ID } from "@/drizzle/constants";
import type { Jutsu, UserItemWithItem } from "@/drizzle/schema";
import {
  findJutsuRequirementFailure,
  getJutsuLocks,
  jutsuRequirementWarning,
} from "@/libs/jutsuRequirements";
import type { UserWithRelations } from "@/routers/profile";
import { makeJutsu, makeTag } from "../setup/combat";

const user = {
  userId: "reader",
  rank: "GENIN",
  level: 20,
  villageId: "leaf",
  bloodlineId: null,
  bloodline: null,
  items: [],
  ninjutsuMastery: 400,
  genjutsuMastery: 10,
  taijutsuMastery: 10,
  bukijutsuMastery: 10,
  bloodlineMastery: 10,
  sageMastery: 10,
} as unknown as NonNullable<UserWithRelations>;

const failure = (overrides: Partial<Jutsu>, userItems?: UserItemWithItem[]) =>
  findJutsuRequirementFailure(makeJutsu(overrides), user, { userItems });

describe("the short reason beside a requirement warning", () => {
  it.each<[string, Partial<Jutsu>, string, string]>([
    [
      "pets",
      { jutsuType: "PETS" },
      "For companions",
      "Only companions can use this jutsu.",
    ],
    [
      "skill",
      { requiredSkillId: "skill" },
      "Needs a skill",
      "Activate the required skill to use this jutsu.",
    ],
    [
      "rank",
      { requiredRank: "ELITE JONIN" },
      "Needs Elite Jonin",
      "You do not have the required rank to use this jutsu.",
    ],
    [
      "level",
      { requiredLevel: 90 },
      "Needs level 90",
      "You do not have the required level to use this jutsu.",
    ],
    [
      "letter rank",
      { jutsuRank: "A" },
      "Needs Chunin",
      "You do not have the required rank to use this jutsu.",
    ],
    [
      "village",
      { villageId: "sand" },
      "Other village",
      "You do not have the required village to use this jutsu.",
    ],
    [
      "syndicate",
      { villageId: VILLAGE_SYNDICATE_ID },
      "Outlaws only",
      "You do not have the required village to use this jutsu.",
    ],
    [
      "bloodline",
      { bloodlineId: "blood" },
      "Other bloodline",
      "You do not have the required bloodline to use this jutsu.",
    ],
    [
      "bloodline reskin",
      { bloodlineReskinId: "scarlet" },
      "Needs a reskin",
      "Select the required bloodline reskin to use this jutsu.",
    ],
    [
      "mastery",
      { requiredNinjutsuMastery: 500 },
      "Needs 500 Ninjutsu",
      "You do not have the required mastery to use this jutsu.",
    ],
    [
      "element",
      { elementClassification: "Fire" },
      "Needs Fire",
      "You do not have the required elements to use this jutsu.",
    ],
    [
      "bloodline item",
      { requiredBloodlineItemId: "relic" },
      "Needs an item",
      "You do not have the required bloodline item equipped.",
    ],
  ])("names %s", (_name, overrides, short, warning) => {
    expect(failure(overrides)).toEqual({ short, warning });
    expect(jutsuRequirementWarning(makeJutsu(overrides), user)).toBe(warning);
  });

  it("names the weapon only when the player's items are known", () => {
    expect(failure({ jutsuWeapon: "SWORD" })).toBeUndefined();
    expect(failure({ jutsuWeapon: "SWORD" }, [])).toEqual({
      short: "Needs a sword",
      warning: "No sword weapon equipped.",
    });
    expect(failure({ jutsuWeapon: "AXE" }, [])?.short).toBe("Needs an axe");
    expect(failure({ jutsuWeapon: "FIST_WEAPON" }, [])).toEqual({
      short: "Needs a fist weapon",
      warning: "No fist_weapon weapon equipped.",
    });
  });

  it("names the elements of the effects when the jutsu has no classification", () => {
    const damage = (elements: ("Fire" | "Wind" | "Water")[]) =>
      failure({
        effects: [makeTag("damage", { elements }), makeTag("pierce", { elements })],
      })?.short;
    expect(damage(["Fire"])).toBe("Needs Fire");
    expect(damage(["Fire", "Wind"])).toBe("Needs Fire or Wind");
    expect(damage(["Fire", "Wind", "Water"])).toBe("Other element");
  });

  it("names ranks as the player's side does", () => {
    const outlaw = { ...user, isOutlaw: true } as typeof user;
    const short = (requiredRank: Jutsu["requiredRank"]) =>
      findJutsuRequirementFailure(makeJutsu({ requiredRank }), outlaw)?.short;
    expect(short("JONIN")).toBe("Needs Higher Outlaw");
    expect(short("NONE")).toBe("Not available");
  });

  it("finds nothing for a jutsu the player can use", () => {
    expect(failure({})).toBeUndefined();
    expect(jutsuRequirementWarning(makeJutsu(), user)).toBe("");
  });
});

describe("getJutsuLocks", () => {
  it("maps only the jutsu that cannot be used now, by jutsu id", () => {
    const locks = getJutsuLocks(
      [makeJutsu({ id: "open" }), makeJutsu({ id: "high", requiredLevel: 90 })],
      user,
      [],
      undefined,
    );
    expect([...locks]).toEqual([
      [
        "high",
        {
          short: "Needs level 90",
          warning: "You do not have the required level to use this jutsu.",
        },
      ],
    ]);
  });
});
