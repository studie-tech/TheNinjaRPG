import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { type ItemSlot, KESSEN_FIRST_BUNDLE_ITEM_ID } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as itemActions from "@/hooks/useItemActions";
import * as mediaQuery from "@/hooks/useMediaQuery";
import * as splitBeforeSale from "@/hooks/useSplitBeforeSale";
import * as contentImage from "@/layout/ContentImage";
import { KessenPackRules } from "@/layout/ItemWithEffects";
import * as itemFortify from "@/layout/items/ItemFortify";
import { ItemInspector as ItemInspectorPart } from "@/layout/items/ItemInspector";
import * as itemLib from "@/libs/item";
import { KESSEN_PACK_IDS } from "@/libs/kessen/packs";
import { cardTextPlain } from "@/libs/kessen/text";
import { DEFAULT_CARD_DATA } from "@/validators/itemCard";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockCosmetics } from "../../setup/cosmetics";
import { withItemSlots } from "../../setup/itemSlots";
import { stopClocks, waitOutSecondPress } from "../../setup/secondPress";

const ItemInspector = withItemSlots(
  ItemInspectorPart,
  (props) => props.allUserItems ?? [],
);

let equip: ReturnType<typeof vi.fn>;

let cosmeticState: ReturnType<typeof mockCosmetics>;

/** What the opened item can evolve into. */
let evolutions: { id: string; name: string }[];

beforeEach(() => {
  cosmeticState = mockCosmetics();
  evolutions = [];
  vi.spyOn(splitBeforeSale, "useSplitBeforeSale").mockReturnValue({
    keepOnStack: vi.fn(async () => ({ success: true, message: "" })),
    isSplitting: false,
    refreshInventory: vi.fn(async () => {}),
  } as never);
  installBrowserGlobals();
  equip = vi.fn();
  // The card face reads the reduced-motion preference once it has loaded.
  vi.spyOn(mediaQuery, "useMediaQuery").mockImplementation(() => false);
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => (
    <span>{alt} art</span>
  ));
  vi.spyOn(itemLib, "calcItemSellingPrice").mockReturnValue(120);
  vi.spyOn(itemActions, "useItemActions").mockReturnValue({
    merge: vi.fn(),
    consume: vi.fn(),
    sell: vi.fn(),
    equip,
    splitStack: vi.fn(),
    repairWithKit: vi.fn(),
    repairWithRyo: vi.fn(),
    evolve: vi.fn(),
    removeImbuement: vi.fn(),
    isPending: false,
    isMerging: false,
    isConsuming: false,
    isSelling: false,
    isEquipping: false,
    isEvolving: false,
    isSplitting: false,
    isUsingRepairItem: false,
    isRepairingWithRyo: false,
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    cosmetic: { get: { useQuery: () => cosmeticState.wardrobe } },
    item: {
      getEvolutions: { useQuery: () => ({ data: evolutions }) },
      getAllNames: {
        useQuery: () => ({
          data: [
            { id: "sunflower", name: "Sunflower" },
            { id: "sunflower-seed", name: "Sunflower Seed" },
          ],
        }),
      },
    },
    bloodline: {
      getAllNames: {
        useQuery: () => ({ data: [{ id: "lava", name: "Lava Release" }] }),
      },
    },
    skillTree: {
      getAllNames: {
        useQuery: () => ({ data: [{ id: "skill-1", name: "Green Thumb" }] }),
      },
    },
  });
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

type Fixture = {
  equipped?: ItemSlot;
  itemType?: string;
  quantity?: number;
  canStack?: boolean;
  isEventItem?: boolean;
  inShop?: boolean;
};

const userItem = ({
  equipped = "NONE",
  itemType = "WEAPON",
  quantity = 1,
  canStack = false,
  isEventItem = false,
  inShop = true,
}: Fixture = {}) =>
  ({
    id: "ui-1",
    itemId: "item-1",
    quantity,
    level: 1,
    experience: 0,
    durability: 50,
    equipped,
    imbuements: [],
    isInAuction: false,
    craftingFinishedAt: null,
    item: {
      id: "item-1",
      name: "Twin Fang Blade",
      image: null,
      rarity: "EPIC",
      itemType,
      slot: itemType === "MEAL" || itemType === "MATERIAL" ? "NONE" : "HAND",
      maxDurability: 50,
      canStack,
      isEventItem,
      inShop,
      canBeImbued: true,
      effects: [],
      mealDurationSeconds: 600,
      variants: [],
    },
  }) as unknown as UserItemWithRelations;

/** Confirm wraps its trigger in a second element with the button role; find the real one. */
const nativeButton = (name: string | RegExp) =>
  screen
    .getAllByRole("button", { name })
    .find((element) => element.tagName === "BUTTON");

const nativeButtons = (name: RegExp) =>
  screen
    .queryAllByRole("button", { name })
    .filter((element) => element.tagName === "BUTTON");

/** An item with one effect that can be fortified. */
const FORTIFIABLE = {
  canBeEnhanced: true,
  effects: [
    { type: "damage", power: 20, fortifyEnabled: true, fortifyId: "tag-1" },
  ] as never,
};

/** The equip button the comparison and the E key belong to. */
const mainEquip = () =>
  document.querySelector<HTMLElement>('[data-card-action="equip"]');

/** Shows the actions under More, if the card has that many. */
const openMore = () => {
  const more = screen.queryByRole("button", { name: "More" });
  if (more) fireEvent.click(more);
};

const player = {
  userId: "user-1",
  status: "AWAKE",
  battleId: null,
  level: 30,
  village: null,
} as never;

const renderInspector = (props: Partial<Parameters<typeof ItemInspector>[0]> = {}) => {
  const onClose = vi.fn();
  render(
    <ItemInspector
      userItem={userItem()}
      allUserItems={[]}
      userData={player}
      onClose={onClose}
      onEquip={equip}
      isEquipping={false}
      {...props}
    />,
  );
  return { onClose };
};

it.each([
  { status: "AWAKE", autoWakeUp: false, blocked: false },
  { status: "ASLEEP", autoWakeUp: true, blocked: false },
  { status: "HOSPITALIZED", autoWakeUp: false, blocked: false },
  { status: "ASLEEP", autoWakeUp: false, blocked: true },
  { status: "TRAVEL", blocked: true },
  { status: "BATTLE", blocked: true },
  { status: "QUEUED", blocked: true },
  { status: "AWAKE", battleId: "battle", blocked: true },
  { status: "AWAKE", isEquipping: true, blocked: true },
])("uses action readiness for Fortify: %j", ({ blocked, isEquipping, ...user }) => {
  const fortify = vi.spyOn(itemFortify, "ItemFortify").mockImplementation(() => null);
  const owned = userItem();
  Object.assign(owned.item, FORTIFIABLE);
  renderInspector({
    userItem: owned,
    userData: {
      userId: "user-1",
      battleId: null,
      level: 30,
      village: null,
      ...user,
    } as never,
    isEquipping,
  });
  expect(fortify.mock.lastCall?.[0].blocked).toBe(blocked);
});

it("names the inspector and its art with the active variant's displayed heading", () => {
  const base = userItem();
  const sword = {
    ...base,
    activeVariantId: "blue",
    item: {
      ...base.item,
      variants: [{ id: "blue", image: "/blue.webp", name: "Blue Blade" }],
    },
  } as UserItemWithRelations;
  renderInspector({ userItem: sword });
  expect(screen.getByRole("region", { name: "Blue Blade" })).toBeDefined();
  expect(screen.getByRole("heading", { name: "Blue Blade" })).toBeDefined();
  expect(screen.getByText("Blue Blade art")).toBeDefined();
});

it("renders rich descriptions as formatted text in the inspector", () => {
  const item = userItem();
  item.item.description = "<p>A <strong>tempered</strong> blade &amp; guard.</p>";
  renderInspector({ userItem: item });
  const emphasis = screen.getByText("tempered");
  expect(emphasis.tagName).toBe("STRONG");
  expect(emphasis.parentElement?.tagName).toBe("P");
  expect(emphasis.parentElement?.textContent).toBe("A tempered blade & guard.");
  expect(emphasis.parentElement?.parentElement?.tagName).toBe("DIV");
});

it("offers no equip for items without an equipment slot", () => {
  renderInspector({ userItem: userItem({ itemType: "MATERIAL" }) });
  expect(screen.queryByRole("button", { name: /^Equip/ })).toBeNull();
});

it("equips a hand weapon to Hand 1 with Hand 2 beside it", () => {
  renderInspector();
  expect(screen.queryByRole("button", { name: /Unequip/ })).toBeNull();
  // With both hands empty there is nothing to compare.
  expect(screen.queryByRole("group", { name: "Compared with" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 1.*Empty now/ }));
  fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 2/ }));
  expect(equip.mock.calls).toEqual([
    [{ userItemId: "ui-1", slot: "HAND_1" }, expect.any(Function)],
    [{ userItemId: "ui-1", slot: "HAND_2" }, expect.any(Function)],
  ]);
});

it("equips to the slot the card was opened from", () => {
  renderInspector({ equipSlot: "HAND_2" });
  expect(mainEquip()?.textContent).toContain("Equip in Hand 2");
  fireEvent.click(mainEquip() as HTMLElement);
  expect(equip).toHaveBeenCalledWith(
    { userItemId: "ui-1", slot: "HAND_2" },
    expect.any(Function),
  );
});

it("offers a plain equip for an item with a single slot", () => {
  const helmet = userItem({ itemType: "ARMOR" });
  helmet.item.slot = "HEAD";
  renderInspector({ userItem: helmet });
  fireEvent.click(screen.getByRole("button", { name: /^Equip/ }));
  expect(equip).toHaveBeenCalledWith({ userItemId: "ui-1" }, expect.any(Function));
});

it("unequips an equipped item as its primary action", () => {
  renderInspector({ userItem: userItem({ equipped: "HAND_2" }) });
  expect(screen.getByText("Equipped in Hand 2")).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Equip/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Change item/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: /^Unequip/ }));
  expect(equip).toHaveBeenCalledWith(
    { userItemId: "ui-1", slot: "HAND_2" },
    expect.any(Function),
  );
});

it("offers to change an equipped item with unequip beside it", () => {
  const onChangeItem = vi.fn();
  renderInspector({ userItem: userItem({ equipped: "HAND_2" }), onChangeItem });
  fireEvent.click(screen.getByRole("button", { name: /^Change item/ }));
  expect(onChangeItem).toHaveBeenCalledWith("HAND_2");
  fireEvent.click(screen.getByRole("button", { name: /^Unequip/ }));
  expect(equip).toHaveBeenCalledWith(
    { userItemId: "ui-1", slot: "HAND_2" },
    expect.any(Function),
  );
});

it("marks a battle pouch item and a new one", () => {
  const view = render(
    <ItemInspector
      userItem={userItem({ itemType: "CONSUMABLE", equipped: "ITEM_3" })}
      allUserItems={[]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
      isNew
    />,
  );
  expect(screen.getByText("In battle pouch")).toBeDefined();
  // An equipped item is no longer news.
  expect(screen.queryByText("New")).toBeNull();
  view.unmount();
  renderInspector({ isNew: true });
  expect(screen.getByText("New")).toBeDefined();
});

it("shows eat meal only for meals", () => {
  const view = render(
    <ItemInspector
      userItem={userItem()}
      allUserItems={[]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  expect(screen.queryByRole("button", { name: /Eat meal/ })).toBeNull();
  view.unmount();
  renderInspector({ userItem: userItem({ itemType: "MEAL", canStack: true }) });
  expect(nativeButton(/Eat meal/)).toBeDefined();
});

it("shows split only for stacks of 2+", () => {
  const view = render(
    <ItemInspector
      userItem={userItem({ canStack: true, quantity: 1 })}
      allUserItems={[]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  openMore();
  expect(screen.getByRole("button", { name: /^Merge/ })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Split/ })).toBeNull();
  view.unmount();
  renderInspector({ userItem: userItem({ canStack: true, quantity: 4 }) });
  openMore();
  expect(screen.getByRole("button", { name: /^Split/ })).toBeDefined();
});

it("hides split for equipped stacks while preserving merge", () => {
  renderInspector({
    userItem: userItem({ canStack: true, quantity: 4, equipped: "HAND_1" }),
  });
  openMore();
  expect(screen.queryByRole("button", { name: /^Split/ })).toBeNull();
  expect(screen.getByRole("button", { name: /^Merge/ })).toBeDefined();
});

it("sells what has a price, in the shop or not, and drops the rest", () => {
  const view = render(
    <ItemInspector
      userItem={userItem()}
      allUserItems={[]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  expect(nativeButton(/^Sell/)?.id).toBe("sell");
  expect(screen.queryByRole("button", { name: /^Drop/ })).toBeNull();
  expect(nativeButton(/^Sell/)?.textContent).toContain("Sell for 120");
  view.unmount();
  renderInspector({ userItem: userItem({ inShop: false }) });
  expect(nativeButton(/^Sell/)?.textContent).toContain("Sell for 120");
  cleanup();
  vi.spyOn(itemLib, "calcItemSellingPrice").mockReturnValue(0);
  renderInspector({ userItem: userItem({ isEventItem: true }) });
  expect(nativeButton(/^Drop/)?.id).toBe("sell");
  expect(screen.queryByRole("button", { name: /^Sell/ })).toBeNull();
  expect(screen.queryByText("Sells for", { exact: false })).toBeNull();
});

it("names the price in the sale confirmation", () => {
  renderInspector();
  act(() => {
    fireEvent.click(nativeButton(/^Sell/)!);
  });
  const confirm = within(screen.getByRole("dialog"));
  expect(
    confirm.getByText("Sell Twin Fang Blade for 120 ryo? This cannot be undone."),
  ).toBeDefined();
  expect(confirm.getByRole("button", { name: "Sell for 120 ryo" })).toBeDefined();
});

it("takes the second half of a double tap for no answer to its confirmations", () => {
  stopClocks();
  const sell = vi.fn();
  const consume = vi.fn();
  const actions = itemActions.useItemActions({} as never);
  vi.spyOn(itemActions, "useItemActions").mockReturnValue({
    ...actions,
    sell,
    consume,
  } as never);
  const { onClose } = renderInspector({
    userItem: withItem({
      itemType: "CONSUMABLE",
      slot: "ITEM",
      effects: [{ type: "heal", power: 10 }],
    }),
  });
  // The card opens under a tapped tile, and using the item asks nothing first.
  const use = () => nativeButton(/^Use one/)!;
  fireEvent.click(use());
  expect(consume).not.toHaveBeenCalled();
  waitOutSecondPress();
  expect(fireEvent.keyDown(use(), { key: "Enter", repeat: true })).toBe(false);
  fireEvent.click(use());
  expect(consume).toHaveBeenCalledTimes(1);

  act(() => void fireEvent.click(cardAction("sell")!));
  const proceed = () =>
    within(screen.getByRole("dialog")).getByRole("button", {
      name: "Sell for 120 ryo",
    });
  fireEvent.click(proceed());
  expect(sell).not.toHaveBeenCalled();
  waitOutSecondPress();
  expect(fireEvent.keyDown(proceed(), { key: "Enter", repeat: true })).toBe(false);
  act(() => void fireEvent.click(proceed()));
  expect(sell).toHaveBeenCalledTimes(1);
  expect(onClose).not.toHaveBeenCalled();
});

it("offers set hotkey for equipped items only, and hides it on touch-only devices", () => {
  const view = render(
    <ItemInspector
      userItem={userItem()}
      allUserItems={[]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  expect(screen.queryByRole("button", { name: /^Set hotkey/ })).toBeNull();
  view.unmount();
  const onSetHotkey = vi.fn();
  // Battle keys fire only for equipped items.
  renderInspector({ onSetHotkey });
  expect(screen.queryByRole("button", { name: /^Set hotkey/ })).toBeNull();
  cleanup();
  renderInspector({ onSetHotkey, userItem: userItem({ equipped: "HAND_1" }) });
  // A touch-only device has no keys to set.
  expect(screen.queryByRole("button", { name: /^Set hotkey/ })).toBeNull();
  cleanup();
  vi.spyOn(mediaQuery, "useMediaQuery").mockImplementation(() => true);
  renderInspector({ onSetHotkey, userItem: userItem({ equipped: "HAND_1" }) });
  fireEvent.click(screen.getByRole("button", { name: /^Set hotkey/ }));
  expect(onSetHotkey).toHaveBeenCalledTimes(1);
});

it("shows the mastery warning of an equipped item", () => {
  renderInspector({
    userItem: userItem({ equipped: "HAND_1" }),
    masteryWarning: "Unusable in battle: requires 500 Bukijutsu (you have 10)",
  });
  expect(
    screen.getByText("Unusable in battle: requires 500 Bukijutsu (you have 10)"),
  ).toBeDefined();
});

it("closes the inspector from its close button", () => {
  const { onClose } = renderInspector();
  fireEvent.click(screen.getByRole("button", { name: "Close item card" }));
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("keeps the inspector open when Escape cancels one of its confirmations", () => {
  const { onClose } = renderInspector();
  act(() => {
    fireEvent.click(nativeButton(/^Sell/)!);
  });
  const confirm = screen.getByRole("dialog");
  act(() => {
    fireEvent.keyDown(confirm, { key: "Escape" });
  });
  expect(onClose).not.toHaveBeenCalled();
});

it("puts the actions before the details", () => {
  renderInspector();
  const equipButton = screen.getByRole("button", { name: /^Equip in Hand 1/ });
  const details = screen.getByRole("region", { name: "Details" });
  // Keep the available actions ahead of the detailed stats.
  expect(
    equipButton.compareDocumentPosition(details) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  // The header art sits in a positioned box so it cannot cover the controls above it.
  expect(
    screen.getByText("Twin Fang Blade art").closest(".relative")?.className,
  ).toContain("h-[84px]");
});

it("says what each of a battle item's effects does", () => {
  const sword = userItem();
  sword.item.effects = [
    { type: "damage", power: 20, powerPerLevel: 0, calculation: "formula" },
  ] as never;
  renderInspector({ userItem: sword });
  const effects = within(screen.getByRole("list", { name: "Effects" }));
  expect(effects.getByText("Damage 20")).toBeDefined();
  expect(effects.getByRole("listitem").textContent).toContain("Deals damage to target");
});

/** A good as stored, with the battle columns every item row carries. */
const good = (itemType: string, fields: Record<string, unknown> = {}) => {
  const base = userItem({ itemType });
  return {
    ...base,
    item: {
      ...base.item,
      name: "The good",
      description: "",
      slot: "NONE",
      target: "CHARACTER",
      method: "SINGLE",
      battleUsageType: "BOTH",
      weaponType: "NONE",
      actionCostPerc: 60,
      xpToLevel: 1000,
      requiredLevel: 70,
      destroyOnUse: false,
      canBeTraded: true,
      canStack: true,
      stackSize: 9999,
      inShop: false,
      cost: 1,
      repsCost: 0,
      seichiSilverCost: 0,
      purchaseLimit: null,
      purchaseLimitPeriod: "NONE",
      farmSellValue: 0,
      farmExtractSeedCount: 0,
      farmMinLevel: 1,
      ...fields,
    },
  } as unknown as UserItemWithRelations;
};

/** The labels and values in the card's Details. */
const detailRows = () =>
  [...screen.getByRole("region", { name: "Details" }).querySelectorAll("dl > div")].map(
    (row) => [...row.children].map((cell) => cell.textContent).join(": "),
  );

it.each([
  {
    kind: "material",
    userItem: good("MATERIAL", { canBeGathered: true, canBeHunted: true }),
    use: "A material for crafting.",
    rows: ["Comes from: Gathering and hunting", "Stack size: 9,999", "Tradeable: Yes"],
  },
  {
    kind: "cooking ingredient",
    userItem: good("COOKING", { inShop: true, cost: 1000, isEventItem: true }),
    use: "An ingredient for cooking.",
    rows: [
      "Stack size: 9,999",
      "Tradeable: Yes",
      "Event item: Yes",
      "Shop price: 1,000 ryo",
    ],
  },
  {
    kind: "crop",
    userItem: good("COOKING", {
      farmSellValue: 12,
      farmHarvestExperience: 95,
      farmExtractSeedItemId: "sunflower-seed",
      farmExtractSeedCount: 2,
    }),
    use: "A crop to cook with or sell for farm coins.",
    rows: [
      "Farm price: 12 coins",
      "Harvesting: 95 XP",
      "Extracts to: 2 Sunflower Seed",
      "Stack size: 9,999",
      "Tradeable: Yes",
    ],
  },
  {
    kind: "seed",
    userItem: good("COOKING", {
      isFarmSeed: true,
      farmGrowTimeSeconds: 9000,
      farmMinLevel: 3,
      farmPlantExperience: 45,
      farmHarvestExperience: 30,
      farmSellValue: 17,
      farmYieldItemId: "sunflower",
      requiredSkillId: "skill-1",
    }),
    use: "Plant it on your farm to grow Sunflower.",
    rows: [
      "Grows in: 2h 30m",
      "Farming level: 3",
      "Planting: 45 XP",
      "Farm shop: 17 coins",
      "Req. skill: Green Thumb",
      "Stack size: 9,999",
      "Tradeable: Yes",
    ],
  },
  {
    kind: "fertilizer",
    userItem: good("OTHER", {
      isFarmFertilizer: true,
      farmTimeReductionSeconds: 1800,
      farmFertilizerExperience: 5,
    }),
    use: "Speeds up a crop growing on your farm.",
    rows: [
      "Grow time: \u221230m",
      "Applying: 5 XP",
      "Stack size: 9,999",
      "Tradeable: Yes",
    ],
  },
  {
    kind: "piece of furniture",
    userItem: good("FURNITURE", {
      furnitureData: { action: "sleep", isFloor: false },
      canStack: false,
      inShop: true,
      cost: 40000,
      seichiSilverCost: 5,
      purchaseLimit: 1,
      purchaseLimitPeriod: "WEEKLY",
    }),
    use: "Furniture to use in your home.",
    rows: [
      "Home action: Sleep",
      "Tradeable: Yes",
      "Shop price: 40,000 ryo",
      "Shop price: 5 seichi silver",
      "Purchase limit: 1 weekly",
    ],
  },
  {
    kind: "floor decoration",
    userItem: good("FURNITURE", {
      furnitureData: { action: null, isFloor: true },
      canStack: false,
    }),
    use: "A floor decoration for your home.",
    rows: ["Tradeable: Yes"],
  },
  {
    kind: "crystal",
    userItem: good("CRYSTAL", {
      crystalTargetTypes: "WEAPON",
      canBeCrafted: true,
      canStack: false,
    }),
    use: "Imbue a piece of gear with it to add its effects.",
    rows: ["Can imbue: Weapon", "Comes from: Crafting", "Tradeable: Yes"],
  },
])("shows what matters for a $kind and no battle stats", ({ userItem, use, rows }) => {
  renderInspector({ userItem });
  const details = within(screen.getByRole("region", { name: "Details" }));
  expect(details.getByText(use)).toBeDefined();
  // Every row is listed, so target, method, action cost, level and XP cannot slip in.
  expect(detailRows()).toEqual([...rows]);
  expect(details.queryByText("Durability")).toBeNull();
});

it("asks for a level only where the good can be equipped", () => {
  renderInspector({ userItem: good("MATERIAL", { slot: "ITEM" }) });
  expect(detailRows()).toContain("Level to equip: 70");
});

it("shows a good's durability once some of it is gone", () => {
  renderInspector({ userItem: { ...good("MATERIAL"), durability: 20 } });
  expect(screen.getByText("20 / 50")).toBeDefined();
});

it("keeps the evolutions of a material, without battle statistics", () => {
  evolutions = [{ id: "evo", name: "Storm Heart" }];
  renderInspector({ userItem: good("MATERIAL") });
  expect(detailRows()).toContain("Evolves into: Storm Heart");
  expect(screen.queryByRole("link", { name: "Battle statistics" })).toBeNull();
});

it("leads from equipment to its battle statistics", () => {
  renderInspector({ userItem: withStats({}, []) });
  expect(
    screen.getByRole("link", { name: "Battle statistics" }).getAttribute("href"),
  ).toStartWith("/manual/item/statistics/");
});

it("says what eating a meal does and for how long, without battle rounds", () => {
  renderInspector({
    userItem: good("MEAL", {
      slot: "ITEM",
      mealDurationSeconds: 5600,
      canBeCrafted: true,
      stackSize: 100,
      effects: [
        {
          type: "increasepotency",
          power: 3,
          rounds: 10,
          target: "SELF",
          calculation: "static",
          affectedTag: ["damage", "afterburn"],
          affectedElements: [],
        },
      ],
    }),
  });
  expect(screen.getByRole("list", { name: "Effects" }).textContent).toBe(
    "Potency +3: For afterburn and damage effects of your jutsu",
  );
  expect(detailRows()).toEqual([
    "Lasts: 1h 33m 20s",
    "Comes from: Cooking",
    "Stack size: 100",
    "Tradeable: Yes",
  ]);
  expect(screen.queryByText(/rounds/)).toBeNull();
});

it("keeps a card pack's guarantees word for word", () => {
  const pack = good("CONSUMABLE", { id: KESSEN_PACK_IDS.paper, canBeTraded: false });
  renderInspector({ userItem: { ...pack, itemId: KESSEN_PACK_IDS.paper } });
  const { container } = render(
    <KessenPackRules packItemId={KESSEN_PACK_IDS.paper} effects={[]} />,
  );
  const details = screen.getByRole("region", { name: "Details" });
  expect(details.textContent).toBe(container.textContent);
  expect(within(details).getByRole("link", { name: /Odds and pity/ })).toBeDefined();
  expect(screen.queryByRole("link", { name: "Battle statistics" })).toBeNull();
});

it("lists a card's stats and rules under its face", () => {
  const cardData = {
    ...DEFAULT_CARD_DATA,
    abilities: [{ k: "strike", x: 2, mode: "single" }],
    flavor: "Never seen twice.",
  } as typeof DEFAULT_CARD_DATA;
  const card = cardStack("card", 1, cardData);
  card.item.canBeTraded = true;
  renderInspector({ userItem: card });
  expect(detailRows()).toEqual([
    "Faction: Neutral",
    "Row: Taijutsu",
    "Power: 1",
    "Provision: 4",
    "Tradeable: Yes",
  ]);
  const details = within(screen.getByRole("region", { name: "Details" }));
  expect(details.getByText(cardTextPlain(cardData))).toBeDefined();
  expect(details.getByText("Never seen twice.")).toBeDefined();
});

it("shows durability with its repair actions only when the item wears", () => {
  const view = render(
    <ItemInspector
      userItem={{ ...userItem(), durability: 20 } as never}
      allUserItems={[]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  const details = within(screen.getByRole("region", { name: "Details" }));
  expect(details.getByText("20 / 50")).toBeDefined();
  expect(screen.getByRole("button", { name: "Repair" }).hasAttribute("disabled")).toBe(
    true,
  );
  expect(screen.getByText("You have no repair kit.")).toBeDefined();
  view.unmount();
  renderInspector();
  const full = within(screen.getByRole("region", { name: "Details" }));
  expect(full.getByText("50 / 50")).toBeDefined();
  expect(screen.queryByRole("button", { name: "Repair" })).toBeNull();
});

it("offers to store a carried item at home and explains when it does not fit", () => {
  const onMove = vi.fn();
  const view = render(
    <ItemInspector
      userItem={userItem()}
      allUserItems={[]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
      homeMove={{ blockedReason: null, isMoving: false, onMove }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: /^Store/ }));
  expect(onMove).toHaveBeenCalledTimes(1);
  view.unmount();
  renderInspector({
    homeMove: {
      blockedReason: "Does not fit: Your home storage is full",
      isMoving: false,
      onMove,
    },
  });
  expect(screen.getByRole("button", { name: /^Store/ }).hasAttribute("disabled")).toBe(
    true,
  );
  expect(screen.getByText("Does not fit: Your home storage is full")).toBeDefined();
});

it("shows a stored item's details with taking it out as the only action", () => {
  const onMove = vi.fn();
  const stored = { ...userItem(), storedAtHome: true } as UserItemWithRelations;
  renderInspector({
    userItem: stored,
    homeMove: { blockedReason: null, isMoving: false, onMove },
  });
  expect(screen.getByText("In home storage")).toBeDefined();
  expect(screen.getByRole("region", { name: "Details" })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Equip/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^(Sell|Drop)/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /^Store/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Take out" }));
  expect(onMove).toHaveBeenCalledTimes(1);
});

it("offers dedicated cosmetics for appearance unlocking without a normal equip action", () => {
  renderInspector({ userItem: userItem({ itemType: "COSMETIC" }) });
  expect(screen.getByRole("button", { name: "Make Cosmetic" })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Equip/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Set hotkey/ })).toBeNull();
});

const cardStack = (id: string, quantity: number, cardData = DEFAULT_CARD_DATA) =>
  ({
    ...userItem({ itemType: "CARD", quantity, canStack: true }),
    id,
    itemId: "kessen-moonprowler",
    item: {
      ...userItem().item,
      id: "kessen-moonprowler",
      name: "Moonprowler",
      itemType: "CARD",
      slot: "NONE",
      rarity: "COMMON",
      maxDurability: 0,
      canStack: true,
      description: "",
      cardData,
    },
  }) as unknown as UserItemWithRelations;

it("offers only a card's surplus copies for sale, never its deck copies", () => {
  const splitStack = vi.fn();
  vi.spyOn(itemActions, "useItemActions").mockReturnValue({
    ...itemActions.useItemActions({ useritem: undefined, onDone: () => {} }),
    splitStack,
  } as never);
  const single = cardStack("only", 2);
  const view = render(
    <ItemInspector
      userItem={single}
      allUserItems={[single]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  expect(screen.queryByRole("button", { name: /Sell/ })).toBeNull();
  expect(screen.queryByRole("button", { name: /Merge Stacks|Split Stack/ })).toBeNull();
  expect(screen.getByText(/No surplus copy to sell/)).toBeDefined();
  view.unmount();

  const mixed = cardStack("mixed", 5);
  const second = render(
    <ItemInspector
      userItem={mixed}
      allUserItems={[mixed]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  // Only the surplus is offered: selling it splits the deck copies off first.
  expect(nativeButton(/^Sell 2 surplus copies/)).toBeDefined();
  expect(
    screen.getByText("Sells for", { exact: false }).parentElement?.textContent,
  ).toBe("両Sells for 120 ryo");
  fireEvent.click(screen.getByRole("button", { name: "Separate surplus" }));
  expect(splitStack).toHaveBeenCalledWith({ userItemId: "mixed", quantityToKeep: 3 });
  second.unmount();

  const kept = cardStack("kept", 3);
  const surplus = cardStack("surplus", 2);
  renderInspector({ userItem: surplus, allUserItems: [kept, surplus] });
  expect(nativeButton(/^Sell 2 surplus copies/)).toBeDefined();
  // Separated surplus stays apart from the deck copies.
  expect(screen.queryByRole("button", { name: "Merge Stacks" })).toBeNull();
  cleanup();

  // The deck-copy stack offers no sale and points at its surplus instead.
  const onInspectStack = vi.fn();
  renderInspector({ userItem: kept, allUserItems: [kept, surplus], onInspectStack });
  expect(screen.queryByRole("button", { name: /^Sell/ })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Open surplus stack" }));
  expect(onInspectStack).toHaveBeenCalledWith("surplus");
});

it("explains why leaders cannot be sold", () => {
  const leader = cardStack("leader", 1, {
    ...DEFAULT_CARD_DATA,
    kind: "LEADER",
    row: null,
  });
  renderInspector({ userItem: leader, allUserItems: [leader] });
  expect(screen.queryByRole("button", { name: /Sell/ })).toBeNull();
  expect(
    screen.getByText(
      "Moonprowler is a leader. Leaders are never sold and stay in your collection.",
    ),
  ).toBeDefined();
});

it("explains once that an earned pack is only opened", () => {
  const base = userItem({ itemType: "CONSUMABLE", inShop: false });
  const firstBundle = {
    ...base,
    itemId: KESSEN_FIRST_BUNDLE_ITEM_ID,
    item: {
      ...base.item,
      id: KESSEN_FIRST_BUNDLE_ITEM_ID,
      name: "First Bundle",
      canBeTraded: false,
    },
  } as UserItemWithRelations;
  renderInspector({ userItem: firstBundle, allUserItems: [firstBundle] });
  expect(screen.queryByRole("button", { name: /Sell|Drop/ })).toBeNull();
  expect(
    screen.getByText(
      "First Bundle cannot be sold, traded or dropped; open it for its cards.",
    ),
  ).toBeDefined();
  expect(screen.queryByText(/cannot be sold or traded/)).toBeNull();
});

it("quotes a gathered stack with a positive resale value even outside the shop", () => {
  const ui = userItem({ itemType: "MATERIAL", quantity: 20, inShop: false });
  ui.item.canBeGathered = true;
  renderInspector({ userItem: ui });
  expect(nativeButton("Sell Item [120 ryo]")).toBeDefined();
});
