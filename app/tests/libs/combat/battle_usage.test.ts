import { describe, expect, it } from "bun:test";
import {
  type BattleType,
  BattleTypes,
  type BattleUsageType,
  QuestBattleTypes,
} from "@/drizzle/constants";
import { availableUserActions } from "@/libs/combat/actions";
import { maskBattle } from "@/libs/combat/masking";
import { fitsBattleUsage } from "@/libs/combat/participants";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeInjectBattle,
  makeJutsu,
  makeTag,
  makeWeapon,
} from "../../setup/combat";

const USAGES = ["PVE", "PVP", "BOTH"] as const satisfies readonly BattleUsageType[];

const battleWithUsageContent = (
  battleType: BattleType,
  extra: { aiEncounter?: true } = {},
) => {
  const jutsus = USAGES.map((usage) =>
    makeJutsu({
      id: `jutsu-${usage}`,
      name: `Jutsu ${usage}`,
      battleUsageType: usage,
      effects: [makeTag("heal")],
    }),
  );
  const items = USAGES.map((usage) =>
    makeWeapon({
      id: `pill-${usage}`,
      name: `Pill ${usage}`,
      itemType: "CONSUMABLE",
      battleUsageType: usage,
      effects: [makeTag("heal")],
    }),
  );
  const user = makeBattleUser("caster", {
    jutsus: jutsus.map((jutsu) => ({
      id: jutsu.id,
      jutsuId: jutsu.id,
      equipped: true,
      level: 1,
      experience: 0,
      lastUsedRound: -10,
      originalCooldown: 0,
      origin: "user" as const,
    })),
    items: items.map((item, index) =>
      makeBattleUserItem({
        id: `user-${item.id}`,
        itemId: item.id,
        equipped: `ITEM_${index + 1}` as "ITEM_1",
        quantity: 1,
        lastUsedRound: -10,
      }),
    ),
  });
  return makeInjectBattle(
    user,
    {
      jutsus: Object.fromEntries(jutsus.map((jutsu) => [jutsu.id, jutsu])),
      items: Object.fromEntries(items.map((item) => [item.id, item])),
      ...extra,
    },
    { round: 2, battleType },
  );
};

const usableUsages = (
  battleType: BattleType,
  type: "jutsu" | "item",
  extra: { aiEncounter?: true } = {},
) =>
  availableUserActions(battleWithUsageContent(battleType, extra), "caster", false, true)
    .filter((action) => action.type === type)
    .map((action) => action.name.split(" ")[1])
    .sort();

describe("battle usage restrictions", () => {
  it.each(["ARENA", "TRAINING", "TERRITORY_WAR"] as const)(
    "%s battles allow PvE-only, PvP-only and shared jutsu and items",
    (battleType) => {
      expect(usableUsages(battleType, "jutsu")).toEqual(["BOTH", "PVE", "PVP"]);
      expect(usableUsages(battleType, "item")).toEqual(["BOTH", "PVE", "PVP"]);
    },
  );

  it.each(QuestBattleTypes)("%s battles exclude PvP-only content", (battleType) => {
    expect(usableUsages(battleType, "jutsu")).toEqual(["BOTH", "PVE"]);
    expect(usableUsages(battleType, "item")).toEqual(["BOTH", "PVE"]);
  });

  it("War Camp battles against the War Commander allow PvE-only content", () => {
    const warCamp = { aiEncounter: true } as const;
    expect(usableUsages("SHRINE_WAR", "jutsu", warCamp)).toEqual([
      "BOTH",
      "PVE",
      "PVP",
    ]);
    expect(usableUsages("SHRINE_WAR", "item", warCamp)).toEqual(["BOTH", "PVE", "PVP"]);
    expect(fitsBattleUsage("SHRINE_WAR", "PVE", true)).toBe(true);
  });

  it("keeps the War Camp content rule in the battle the player's client receives", () => {
    const battle = battleWithUsageContent("SHRINE_WAR", { aiEncounter: true });
    const masked = maskBattle(battle, "caster");
    expect(masked.extraState.aiEncounter).toBe(true);
    expect(
      availableUserActions(masked, "caster", false, true)
        .filter((action) => action.type === "jutsu")
        .map((action) => action.name.split(" ")[1])
        .sort(),
    ).toEqual(["BOTH", "PVE", "PVP"]);
  });

  it("omits aiEncounter from masked extraState on non-War-Camp battles", () => {
    const masked = maskBattle(battleWithUsageContent("SHRINE_WAR"), "caster");
    expect("aiEncounter" in masked.extraState).toBe(false);
  });

  it("the AI encounter flag never lets PvP-only content into quest battles", () => {
    for (const battleType of QuestBattleTypes) {
      expect(fitsBattleUsage(battleType, "PVP", true)).toBe(false);
    }
  });

  it.each([
    "COMBAT",
    "SPARRING",
    "RANKED_PVP",
    "VILLAGE_PROTECTOR",
    "SHRINE_WAR",
  ] as const)("%s battles exclude PvE-only content", (battleType) => {
    expect(usableUsages(battleType, "jutsu")).toEqual(["BOTH", "PVP"]);
    expect(usableUsages(battleType, "item")).toEqual(["BOTH", "PVP"]);
  });

  it("allows shared content in every battle type", () => {
    for (const battleType of BattleTypes) {
      expect(fitsBattleUsage(battleType, "BOTH")).toBe(true);
    }
  });
});

describe("expired action cooldowns", () => {
  it("restores the tracked cooldown on the owning jutsu and item entries", () => {
    const jutsu = makeJutsu({
      id: "jutsu",
      name: "Jutsu",
      cooldown: 2,
      effects: [makeTag("heal")],
    });
    const item = makeWeapon({
      id: "pill",
      name: "Pill",
      itemType: "CONSUMABLE",
      cooldown: 2,
      effects: [makeTag("heal")],
    });
    const user = makeBattleUser("caster", {
      jutsus: [
        {
          id: "jutsu",
          jutsuId: "jutsu",
          equipped: true,
          level: 1,
          experience: 0,
          lastUsedRound: 1,
          originalCooldown: 7,
          origin: "user" as const,
        },
      ],
      items: [
        makeBattleUserItem({
          id: "owned",
          itemId: "pill",
          equipped: "ITEM_1",
          quantity: 1,
          lastUsedRound: 1,
          originalCooldown: 9,
        }),
      ],
    });
    const battle = makeInjectBattle(
      user,
      { jutsus: { jutsu }, items: { pill: item } },
      { round: 20, battleType: "ARENA" },
    );
    availableUserActions(battle, "caster", false, true);
    expect(user.jutsus[0]).toMatchObject({ originalCooldown: 7, lastUsedRound: -7 });
    expect(user.items[0]).toMatchObject({ originalCooldown: 9, lastUsedRound: -9 });
  });
});
