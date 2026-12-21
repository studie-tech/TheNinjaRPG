import { describe, expect, it } from "bun:test";
import type { Item } from "@/drizzle/schema";
import { maskBattle } from "@/libs/combat/masking";
import type { BattleUserItem } from "@/libs/combat/types";
import {
  capturePreparedHealingStacks,
  getPreparedHealingStacks,
  hasVisibleHealingDefinition,
  isPreparedHealingItem,
  isPreparedHealingWin,
  previewPreparedHealing,
  selectPreparedHealingStack,
  showsPreparedHealingHint,
} from "@/libs/itemHealing";
import { getTagSchema, HealTag } from "@/validators/combat";
import {
  makeBattleUser,
  makeBattleUserItem,
  makeCompleteBattle,
} from "../../setup/combat";

const healthPotion = {
  id: "potion",
  itemType: "CONSUMABLE",
  effects: [
    HealTag.parse({
      power: 50,
      calculation: "percentage",
      poolsAffected: ["Health", "Chakra"],
    }),
  ],
} satisfies Pick<Item, "id" | "itemType" | "effects">;
const player = makeBattleUser("player", { direction: "left", isAi: false });
const opponent = makeBattleUser("opponent", { direction: "right", isAi: false });
const won = { outcome: "Won", curHealth: 50 } as const;

const injured = {
  curHealth: 80,
  maxHealth: 100,
  curChakra: 10,
  maxChakra: 70,
  curStamina: 1,
  maxStamina: 20,
};

const battleWithItems = (items: BattleUserItem[]) =>
  maskBattle(
    makeCompleteBattle({
      usersState: [{ ...player, items }, opponent],
      extraState: { items: { potion: healthPotion as Item } },
    }),
    "player",
  );

describe("prepared PvP healing", () => {
  it("only follows a surviving human win in ordinary open-world combat", () => {
    const usersState = [player, opponent];
    expect(
      isPreparedHealingWin(makeCompleteBattle({ usersState }), won, "player"),
    ).toBe(true);
    for (const battleType of [
      "ARENA",
      "SPARRING",
      "QUICK_PVP",
      "RANKED_PVP",
      "SHRINE_WAR",
      "TERRITORY_WAR",
      "QUEST",
    ] as const) {
      expect(
        isPreparedHealingWin(
          makeCompleteBattle({ battleType, usersState }),
          won,
          "player",
        ),
      ).toBe(false);
    }
    const pve = makeCompleteBattle({
      usersState: [player, { ...opponent, isAi: true }],
    });
    expect(isPreparedHealingWin(pve, won, "player")).toBe(false);
    expect(
      isPreparedHealingWin(
        makeCompleteBattle({ usersState }),
        { ...won, outcome: "Fled" },
        "player",
      ),
    ).toBe(false);
    expect(
      isPreparedHealingWin(
        makeCompleteBattle({ usersState }),
        { ...won, curHealth: 0 },
        "player",
      ),
    ).toBe(false);
  });

  it("retains the player's exact surviving fight rows in slot order", () => {
    const make = (id: string, equipped: BattleUserItem["equipped"], quantity = 1) =>
      makeBattleUserItem({ id, itemId: healthPotion.id, equipped, quantity });
    const first = make("first", "ITEM_2");
    const second = make("second", "ITEM_5");
    const spent = make("spent", "ITEM_1", 0);
    const unequipped = make("unequipped", "NONE");
    const battle = battleWithItems([second, unequipped, spent, first]);
    expect(getPreparedHealingStacks(battle, "player")).toEqual([
      { id: first.id, itemId: first.itemId, equipped: first.equipped },
      { id: second.id, itemId: second.itemId, equipped: second.equipped },
    ]);
    expect(getPreparedHealingStacks(battleWithItems([spent]), "player")).toEqual([]);
  });

  it("hints at preparing a heal only after a settled healing win with no prepared stack", () => {
    const settled = { preparedHealingSettlement: new Date() };
    const stack = makeBattleUserItem({
      id: "stack",
      itemId: healthPotion.id,
      equipped: "ITEM_1",
    });
    const prepared = getPreparedHealingStacks(battleWithItems([stack]), "player");
    expect(prepared).toHaveLength(1);
    expect(showsPreparedHealingHint(settled, prepared)).toBe(false);
    expect(showsPreparedHealingHint(settled, [])).toBe(true);
    // A stack used up during the fight no longer prepares a heal.
    const spent = getPreparedHealingStacks(
      battleWithItems([{ ...stack, quantity: 0 }]),
      "player",
    );
    expect(showsPreparedHealingHint(settled, spent)).toBe(true);
    // Losses, spars, arena and PvE fights never settle a prepared heal.
    expect(showsPreparedHealingHint({}, [])).toBe(false);
  });

  it("recognises a Full Potion that heals every pool and not an Energy Potion", () => {
    const potion = (poolsAffected: ("Health" | "Chakra" | "Stamina")[]) => ({
      itemType: "CONSUMABLE" as const,
      effects: [HealTag.parse({ power: 25, calculation: "percentage", poolsAffected })],
    });
    expect(isPreparedHealingItem(potion(["Health", "Chakra", "Stamina"]))).toBe(true);
    expect(isPreparedHealingItem(potion(["Chakra", "Stamina"]))).toBe(false);
  });

  it("keeps a PvE-only prepared item visible to its owner without making it a combat action", () => {
    const pveStack = {
      id: "pve-stack",
      itemId: "pve-potion",
      equipped: "ITEM_1" as const,
    };
    const spent = makeBattleUserItem({
      id: "spent",
      itemId: "potion",
      equipped: "ITEM_2",
      quantity: 0,
    });
    const preparedHealingStacks = capturePreparedHealingStacks([
      {
        ...pveStack,
        quantity: 1,
        item: { ...healthPotion, id: pveStack.itemId } as Item,
      },
      { ...spent, quantity: 1, item: healthPotion },
    ]);
    const battle = makeCompleteBattle({
      usersState: [{ ...player, items: [spent], preparedHealingStacks }, opponent],
      extraState: { items: { potion: healthPotion as Item } },
    });
    const ownerView = maskBattle(battle, "player");
    expect(ownerView.usersState[0]?.items?.map((row) => row.id)).toEqual([spent.id]);
    expect(ownerView.extraState.items[pveStack.itemId]).toBeUndefined();
    expect(getPreparedHealingStacks(ownerView, "player")).toEqual([pveStack]);
    expect(
      maskBattle(battle, "opponent").usersState[0]?.preparedHealingStacks,
    ).toBeUndefined();
  });

  it("skips hidden and incomplete item definitions in the equipped profile", () => {
    const item = {
      ...healthPotion,
      name: "Potion",
      hidden: false,
      requiredSkillId: null,
      updatedAt: new Date(),
    };
    expect(hasVisibleHealingDefinition({ item })).toBe(true);
    for (const change of [
      { hidden: true },
      { requiredSkillId: undefined },
      { effects: undefined },
      { name: undefined },
      { updatedAt: undefined },
    ]) {
      expect(hasVisibleHealingDefinition({ item: { ...item, ...change } })).toBe(false);
    }
  });

  it("uses the live quantity and never substitutes after a stack is shown", () => {
    const a = makeBattleUserItem({
      id: "first",
      itemId: "potion",
      equipped: "ITEM_1",
      quantity: 3,
    });
    const b = makeBattleUserItem({
      id: "second",
      itemId: "potion",
      equipped: "ITEM_2",
    });
    const carried = {
      item: healthPotion,
      storedAtHome: false,
      isInAuction: false,
      craftingFinishedAt: null,
    };
    expect(
      selectPreparedHealingStack(
        [a, b],
        [
          { ...a, ...carried, quantity: 2 },
          { ...b, ...carried },
        ],
        injured,
      ),
    ).toMatchObject({ row: { id: a.id, quantity: 2 } });
    expect(
      selectPreparedHealingStack(
        [a, b],
        [
          { ...a, ...carried, storedAtHome: true },
          { ...b, ...carried },
        ],
        injured,
      ),
    ).toMatchObject({ row: { id: b.id } });
    expect(
      selectPreparedHealingStack(
        [a, b],
        [
          { ...b, ...carried },
          { ...a, ...carried, id: "replacement" },
        ],
        injured,
        a.id,
      ),
    ).toBeUndefined();
  });

  it("skips a prepared heal too small to restore a whole HP", () => {
    const tiny = { id: "tiny", itemId: "tiny", equipped: "ITEM_1" as const };
    const normal = { id: "normal", itemId: "potion", equipped: "ITEM_2" as const };
    const carried = {
      quantity: 1,
      storedAtHome: false,
      isInAuction: false,
      craftingFinishedAt: null,
    };
    expect(
      selectPreparedHealingStack(
        [tiny, normal],
        [
          {
            ...tiny,
            ...carried,
            item: {
              ...healthPotion,
              effects: [HealTag.parse({ power: 0.1, calculation: "static" })],
            },
          },
          { ...normal, ...carried, item: healthPotion },
        ],
        injured,
      ),
    ).toMatchObject({ row: normal });
  });

  it("previews capped actual pool gains and rejects non-healing or mixed consumables", () => {
    const user = injured;
    expect(previewPreparedHealing(healthPotion, user)).toEqual({
      HP: 20,
      CP: 35,
      SP: 0,
    });
    expect(previewPreparedHealing(healthPotion, { ...user, curHealth: 100 }).HP).toBe(
      0,
    );
    const mixed = {
      ...healthPotion,
      effects: [...healthPotion.effects, getTagSchema("healprevent").parse({})],
    };
    expect(isPreparedHealingItem(mixed)).toBe(false);
    expect(
      isPreparedHealingItem({
        ...healthPotion,
        effects: [HealTag.parse({ power: 50, poolsAffected: ["Stamina"] })],
      }),
    ).toBe(false);
  });
});
