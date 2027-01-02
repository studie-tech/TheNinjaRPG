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

it.each([
  { place: "backpack", isStorageView: false, main: /^Equip in Hand 1/, absent: null },
  { place: "backpack", isStorageView: true, main: /^Store at home/, absent: /^Equip/ },
  { place: "home", isStorageView: true, main: /^Take out/, absent: /^Equip/ },
])(
  "leads with the action of the open view: $place item, storage view $isStorageView",
  ({ place, isStorageView, main, absent }) => {
    const fortify = vi
      .spyOn(itemFortify, "ItemFortify")
      .mockImplementation(() => <p>Fortify</p>);
    const owned = { ...userItem(), storedAtHome: place === "home" };
    Object.assign(owned.item, FORTIFIABLE);
    renderInspector({
      userItem: owned,
      isStorageView,
      homeMove: {
        blockedReason: null,
        isMoving: false,
        onMove: vi.fn(),
        destination: { label: "Main storage", used: 25, max: 60 },
      },
    });
    const buttons = screen
      .getAllByRole("button")
      .filter((button) =>
        /^(Equip|Store at home|Take out)/.test(button.textContent ?? ""),
      );
    expect(buttons[0]?.textContent).toMatch(main);
    // Stored copies can be fortified as well as carried ones.
    expect(fortify).toHaveBeenCalled();
    if (absent) {
      expect(screen.queryByRole("button", { name: absent })).toBeNull();
      expect(screen.getByText("Main storage 25/60")).toBeDefined();
    }
  },
);

/** A weapon or potion with the given effects, worn or loose. */
const withStats = (
  fixture: Fixture & { id?: string; name?: string; slot?: string },
  effects: unknown[] = [],
) => {
  const base = userItem(fixture);
  return {
    ...base,
    id: fixture.id ?? base.id,
    item: {
      ...base.item,
      name: fixture.name ?? base.item.name,
      slot: fixture.slot ?? base.item.slot,
      effects,
    },
  } as unknown as UserItemWithRelations;
};

const effect = (type: string, power: number, extra = {}) => ({
  type,
  power,
  calculation: "percentage",
  ...extra,
});

const tableRows = () =>
  screen
    .getAllByRole("row")
    .slice(1)
    .map((row) => [...row.children].map((cell) => cell.textContent));

it("changes the comparison and the main button together with the chosen hand", () => {
  const sword = withStats({}, [
    effect("damage", 27, { calculation: "formula", elements: ["Fire"] }),
  ]);
  const carried = [
    sword,
    withStats({ id: "ui-2", name: "Titan Gauntlets", equipped: "HAND_1" }, [
      effect("elementaldamage", 25, { calculation: "formula" }),
      effect("increasepoolcost", 60, { rounds: 2 }),
    ]),
  ];
  renderInspector({ userItem: sword, allUserItems: carried });
  const hands = within(screen.getByRole("group", { name: "Compared with" }));
  expect(mainEquip()?.textContent).toContain("Replaces Titan Gauntlets");
  // Both values stand side by side, and what would be lost is listed too.
  expect(tableRows()).toEqual([
    ["Damage", "▲better: 27 Fire", "25 Elemental"],
    ["Pool cost", "None", "+60%, 2 rounds"],
  ]);
  fireEvent.click(hands.getByRole("button", { name: "Hand 2" }));
  expect(mainEquip()?.textContent).toContain("Equip in Hand 2");
  expect(tableRows()).toEqual([["Damage", "▲better: 27 Fire", "None"]]);
  fireEvent.click(mainEquip() as HTMLElement);
  expect(equip).toHaveBeenCalledWith(
    { userItemId: "ui-1", slot: "HAND_2" },
    expect.any(Function),
  );
});

it("leaves the picked slot to the page when it keeps it", () => {
  const onPickSlot = vi.fn();
  const worn = withStats({ id: "ui-2", name: "Titan Gauntlets", equipped: "HAND_1" });
  renderInspector({
    allUserItems: [worn],
    equipSlot: "HAND_2",
    onPickSlot,
    getBlockedReason: (slot) => (slot === "HAND_1" ? "Needs 500 Bukijutsu" : null),
  });
  expect(mainEquip()?.textContent).toContain("Equip in Hand 2");
  expect(
    screen.getByRole("button", { name: /^Equip in Hand 1/ }).hasAttribute("disabled"),
  ).toBe(true);
  expect(screen.getByText("Needs 500 Bukijutsu")).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Hand 1" }));
  expect(onPickSlot).toHaveBeenCalledWith("HAND_1");
});

const pouchSlots = [
  "ITEM_1",
  "ITEM_2",
  "ITEM_3",
  "ITEM_4",
  "ITEM_5",
  "ITEM_6",
] as const;

it("uses one potion or adds it to the pouch, naming what a full pouch gives up", () => {
  const potion = withStats(
    { itemType: "CONSUMABLE", slot: "ITEM", quantity: 8, canStack: true },
    [effect("heal", 50)],
  );
  const pouch = pouchSlots.map((slot, index) =>
    withStats({
      id: `pouch-${index + 1}`,
      name: `Bomb ${index + 1}`,
      itemType: "CONSUMABLE",
      slot: "ITEM",
      equipped: slot,
    }),
  );
  const view = render(
    <ItemInspector
      userItem={potion}
      allUserItems={[potion, ...pouch.slice(0, 4)]}
      userData={player}
      onClose={vi.fn()}
      onEquip={equip}
      isEquipping={false}
    />,
  );
  expect(screen.getByText("8 in your backpack")).toBeDefined();
  expect(screen.getByRole("button", { name: /^Use one/ })).toBeDefined();
  expect(mainEquip()?.textContent).toContain("Goes in Pouch 5");
  view.unmount();

  // A taken place picked beside free ones is replaced, but the pouch is not full.
  renderInspector({
    userItem: potion,
    allUserItems: [potion, ...pouch.slice(0, 4)],
    equipSlot: "ITEM_2",
    onPickSlot: vi.fn(),
  });
  expect(mainEquip()?.textContent).toContain("Replaces Bomb 2");
  expect(screen.queryByText(/Your battle pouch is full/)).toBeNull();
  cleanup();

  renderInspector({
    userItem: potion,
    allUserItems: [potion, ...pouch],
    equipSlot: "ITEM_2",
    onPickSlot: vi.fn(),
  });
  expect(screen.getByText(/Your battle pouch is full/)).toBeDefined();
  expect(mainEquip()?.textContent).toMatch(/^Add to pouch.*Replaces Bomb 2$/);
  fireEvent.click(mainEquip() as HTMLElement);
  expect(equip).toHaveBeenCalledWith(
    { userItemId: "ui-1", slot: "ITEM_2" },
    expect.any(Function),
  );
});

const ring = withStats({
  id: "ring",
  name: "Moon Ring",
  itemType: "ACCESSORY",
  slot: "ITEM",
  canStack: false,
});
const bombs = (places: readonly ItemSlot[]) =>
  places.map((equipped, index) =>
    withStats({
      id: `bomb-${index + 1}`,
      name: `Bomb ${index + 1}`,
      itemType: "CONSUMABLE",
      slot: "ITEM",
      equipped,
    }),
  );

it("equips an accessory in the free slot shown as its place", () => {
  renderInspector({ userItem: ring, allUserItems: [ring, ...bombs(["ITEM_1"])] });
  expect(mainEquip()?.textContent).toMatch(/^Equip as accessory.*Empty now/);
  fireEvent.click(mainEquip() as HTMLElement);
  expect(equip.mock.calls[0]?.[0]).toEqual({ userItemId: "ring", slot: "ITEM_6" });
});

it("says what to take off before a second accessory, and where the worn one is", () => {
  const worn = { ...ring, id: "worn", equipped: "ITEM_4" } as UserItemWithRelations;
  const allUserItems = [ring, worn, ...bombs(["ITEM_1", "ITEM_2", "ITEM_3"])];
  const reason = "Unequip Moon Ring first";
  renderInspector({ userItem: ring, allUserItems, getBlockedReason: () => reason });
  expect(mainEquip()?.textContent).toContain("Wearing Moon Ring");
  expect(mainEquip()?.hasAttribute("disabled")).toBe(true);
  expect(screen.getByText(reason)).toBeDefined();
  expect(screen.queryByText(/battle pouch/)).toBeNull();
  cleanup();
  renderInspector({ userItem: worn, allUserItems });
  expect(screen.getByText("Equipped as accessory")).toBeDefined();
});

it("lets an accessory replace one of six other items, as none is free", () => {
  renderInspector({
    userItem: ring,
    allUserItems: [ring, ...bombs(pouchSlots)],
    equipSlot: "ITEM_2",
    onPickSlot: vi.fn(),
  });
  expect(screen.getByText(/no free slot for an accessory/).textContent).toContain(
    "Pick the slot this should replace.",
  );
  expect(mainEquip()?.textContent).toMatch(/^Equip as accessory.*Replaces Bomb 2/);
  fireEvent.click(mainEquip() as HTMLElement);
  expect(equip.mock.calls[0]?.[0]).toEqual({ userItemId: "ring", slot: "ITEM_2" });
});

it("says when a sixth pouch item takes the empty accessory slot", () => {
  const [potion, ...worn] = bombs([
    "NONE",
    "ITEM_1",
    "ITEM_2",
    "ITEM_4",
    "ITEM_5",
    "ITEM_6",
  ]);
  renderInspector({ userItem: potion, allUserItems: [potion!, ...worn] });
  expect(mainEquip()?.textContent).toMatch(/^Add to pouch.*empty accessory slot/);
  fireEvent.click(mainEquip() as HTMLElement);
  expect(equip.mock.calls[0]?.[0]).toEqual({ userItemId: "bomb-1", slot: "ITEM_3" });
});

const cardAction = (name: string) =>
  document.querySelector<HTMLElement>(`[data-card-action="${name}"]`);

it("shows up to four actions side by side without More", () => {
  renderInspector({
    userItem: { ...userItem(), durability: 20 } as never,
    homeMove: { blockedReason: null, isMoving: false, onMove: vi.fn() },
  });
  for (const name of [/^Repair/, /^Store/, /^Sell/, /^Make Cosmetic/]) {
    expect(nativeButton(name)).toBeDefined();
  }
  expect(screen.queryByRole("button", { name: "More" })).toBeNull();
});

it("keeps every action of a rich item mounted while More is closed", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    cosmetic: { get: { useQuery: () => cosmeticState.wardrobe } },
    item: {
      getEvolutions: {
        useQuery: () => ({
          data: [{ id: "evo-1", name: "Trident", requiredLevel: 1 }],
        }),
      },
    },
  });
  vi.spyOn(itemFortify, "ItemFortify").mockImplementation(() => (
    <button type="button">Fortify</button>
  ));
  const base = userItem({ canStack: true, quantity: 4 });
  const rich = {
    ...base,
    durability: 20,
    item: {
      ...base.item,
      ...FORTIFIABLE,
      variants: [{ id: "blue", image: "/blue.webp", name: "Blue Blade" }],
    },
  } as unknown as UserItemWithRelations;
  renderInspector({
    userItem: rich,
    homeMove: { blockedReason: null, isMoving: false, onMove: vi.fn() },
  });
  const shown = () => ({
    tiles: [/^Repair/, /^Store/, /^Sell/].map((name) => !!nativeAction(name)),
    more: [
      /^Split/,
      /^Merge/,
      /^Fortify/,
      /^Make Cosmetic/,
      /^Evolve/,
      /^Variants/,
    ].map((name) => !!nativeAction(name)),
  });
  expect(shown()).toEqual({ tiles: Array(3).fill(true), more: Array(6).fill(false) });
  // Menus and keys reach an action there; it opens its dialog and unfolds More.
  act(() => cardAction("split")?.click());
  expect(
    within(screen.getByRole("dialog")).getByText("Split stack", { selector: "h2" }),
  ).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(shown()).toEqual({ tiles: Array(3).fill(true), more: Array(6).fill(true) });
  expect(
    screen.getByRole("button", { name: "More" }).getAttribute("aria-expanded"),
  ).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "More" }));
  expect(shown().more).toEqual(Array(6).fill(false));
  expect(cardAction("variants")).not.toBeNull();
});

const nativeAction = (name: RegExp) =>
  screen.queryAllByRole("button", { name }).find((el) => el.tagName === "BUTTON");

it("lets a crafter repair for ryo after naming the cost", () => {
  renderInspector({
    userItem: { ...userItem(), durability: 20 } as never,
    userData: { ...(player as object), occupation: "CRAFTING", money: 1e9 } as never,
  });
  act(() => {
    fireEvent.click(cardAction("repair") as HTMLElement);
  });
  expect(
    within(screen.getByRole("dialog")).getByRole("button", { name: /^Repair for/ }),
  ).toBeDefined();
});

it("names the finished imbuements of a copy and what they do", () => {
  const base = userItem();
  const crystal = (name: string, power: number) => ({
    name,
    effects: [{ type: "damage", power, powerPerLevel: 0, calculation: "formula" }],
  });
  renderInspector({
    userItem: {
      ...base,
      imbuements: [
        { id: "imb-1", craftingFinishedAt: new Date(0), item: crystal("Ruby", 7) },
        {
          id: "imb-2",
          craftingFinishedAt: new Date(Date.now() + 60_000),
          item: crystal("Opal", 9),
        },
      ],
    } as never,
  });
  expect(screen.getByRole("heading", { name: "Imbued with Ruby" })).toBeDefined();
  expect(
    within(screen.getByRole("list", { name: "Effects of Ruby" })).getByText("Damage 7"),
  ).toBeDefined();
  expect(screen.queryByText(/Opal/)).toBeNull();
});

it("offers to take the crystals back when imbuing is disabled", () => {
  const base = userItem();
  renderInspector({
    userItem: {
      ...base,
      item: { ...base.item, canBeImbued: false },
      imbuements: [
        { id: "imb-1", craftingFinishedAt: new Date(0), item: { name: "Ruby" } },
      ],
    } as never,
  });
  openMore();
  expect(nativeButton(/^Remove Ruby/)).toBeDefined();
  expect(screen.getByText(/Imbuing is disabled on this item/)).toBeDefined();
  expect(
    screen.getByRole("heading", { name: "Imbued with Ruby, not in use" }),
  ).toBeDefined();
});

it("blocks equipping below the item's level and says so", () => {
  const base = userItem();
  renderInspector({
    userItem: { ...base, item: { ...base.item, requiredLevel: 50 } } as never,
  });
  expect(mainEquip()?.hasAttribute("disabled")).toBe(true);
  expect(screen.getByText("You need to be level 50 to equip this item")).toBeDefined();
});

const withItem = (item: object, extra: object = {}) => {
  const base = userItem();
  return {
    ...base,
    ...extra,
    item: { ...base.item, ...item },
  } as UserItemWithRelations;
};

it("blocks equipping without the item's bloodline or skill and names it", () => {
  const { rerender } = render(<div />);
  const show = (item: object, userData: object) =>
    rerender(
      <ItemInspector
        userItem={withItem(item)}
        allUserItems={[]}
        userData={{ ...(player as object), ...userData } as never}
        onClose={vi.fn()}
        onEquip={equip}
        // The page's own reason is the shorter one of the slot list.
        getBlockedReason={() => "Needs a bloodline you do not have"}
        isEquipping={false}
      />,
    );
  show({ bloodlineId: "lava" }, { bloodlineId: null });
  expect(mainEquip()?.hasAttribute("disabled")).toBe(true);
  expect(
    screen.getAllByText("You need the Lava Release bloodline to equip this item"),
  ).toHaveLength(1);
  expect(detailRows()).toContain("Req. bloodline: Lava Release");
  show({ requiredSkillId: "skill-1" }, {});
  expect(mainEquip()?.hasAttribute("disabled")).toBe(true);
  expect(
    screen.getByText("Activate the Green Thumb skill to equip this item"),
  ).toBeDefined();
  expect(detailRows()).toContain("Req. skill: Green Thumb");
});

it("keeps a consumable whose skill is not active from being used", () => {
  renderInspector({
    userItem: withItem({
      itemType: "CONSUMABLE",
      slot: "ITEM",
      requiredSkillId: "skill-1",
      effects: [{ type: "heal", power: 10 }],
    }),
  });
  expect(nativeButton(/^Use one/)?.hasAttribute("disabled")).toBe(true);
  expect(
    screen.getByText("Activate the Green Thumb skill to use this item"),
  ).toBeDefined();
});

it("offers eating a carried meal, never a stored one", () => {
  const meal = { itemType: "MEAL", slot: "NONE" };
  renderInspector({ userItem: withItem(meal) });
  expect(nativeButton(/^Eat meal/)).toBeDefined();
  cleanup();
  for (const isStorageView of [true, false]) {
    renderInspector({
      userItem: withItem(meal, { storedAtHome: true }),
      isStorageView,
    });
    expect(nativeButtons(/^Eat meal/)).toHaveLength(0);
    cleanup();
  }
});

it("uses nothing out of home storage, and sells nothing from it while away", () => {
  const heal = {
    itemType: "CONSUMABLE",
    slot: "ITEM",
    effects: [{ type: "heal", power: 10, calculation: "static" }],
  };
  const homeMove = { blockedReason: null, isMoving: false, onMove: vi.fn() };
  renderInspector({ userItem: withItem(heal) });
  expect(nativeButton(/^Use one/)).toBeDefined();
  cleanup();
  const stored = withItem(heal, { storedAtHome: true });
  renderInspector({ userItem: stored, isStorageView: true, homeMove });
  expect(nativeButtons(/^Use one/)).toHaveLength(0);
  expect(nativeButtons(/^Sell/)).toHaveLength(1);
  cleanup();
  renderInspector({
    userItem: stored,
    isStorageView: true,
    homeMove: { ...homeMove, blockedReason: "Go home", isUnreachable: true },
  });
  expect(nativeButtons(/^(Use one|Sell|Fortify)/)).toHaveLength(0);
  expect(screen.getByText("Go home")).toBeDefined();
});

it.each([
  [false, "equip"],
  [true, "consume"],
])(
  "leads with the use of a heal barred from battle: %s",
  (preventBattleUsage, main) => {
    renderInspector({
      userItem: withItem({
        itemType: "CONSUMABLE",
        slot: "ITEM",
        preventBattleUsage,
        effects: [{ type: "heal", power: 10, calculation: "static" }],
      }),
    });
    const filled = [...document.querySelectorAll("[data-card-action]")].filter(
      (button) => button.className.includes("bg-primary"),
    );
    expect(filled.map((button) => button.getAttribute("data-card-action"))).toEqual([
      main,
    ]);
  },
);

it("leads with Change item on a worn consumable, not with its use", () => {
  const potion = withItem({
    itemType: "CONSUMABLE",
    slot: "ITEM",
    preventBattleUsage: true,
    effects: [{ type: "heal", power: 10, calculation: "static" }],
  });
  renderInspector({
    userItem: { ...potion, equipped: "ITEM_1" },
    onChangeItem: vi.fn(),
  });
  expect(nativeButton(/^Use one/)).toBeDefined();
  const filled = [...document.querySelectorAll("[data-card-action]")].filter((button) =>
    button.className.includes("bg-primary"),
  );
  expect(filled.map((button) => button.getAttribute("data-card-action"))).toEqual([
    "change",
  ]);
});

it("names a cosmetic's slot, without battle statistics", () => {
  renderInspector({ userItem: withItem({ itemType: "COSMETIC", slot: "HEAD" }) });
  expect(screen.getByText("Fits Head")).toBeDefined();
  expect(screen.queryByText("Battle statistics")).toBeNull();
});

it("asks for a pouch slot only for an item that can go there", () => {
  const pill = withItem({ itemType: "CONSUMABLE", slot: "ITEM" });
  const pouch = [1, 2, 3, 4, 5, 6].map((place) => ({
    ...pill,
    id: `worn-${place}`,
    equipped: `ITEM_${place}` as ItemSlot,
  }));
  const props = { userItem: pill, allUserItems: [pill, ...pouch], onPickSlot: vi.fn() };
  renderInspector(props);
  expect(screen.getByText(/Pick the slot this should replace/)).toBeDefined();
  cleanup();
  renderInspector({ ...props, getBlockedReason: () => "Needs level 70" });
  expect(screen.getByText(/Your battle pouch is full/)).toBeDefined();
  expect(screen.queryByText(/Pick the slot this should replace/)).toBeNull();
});

it("names the slot also when only one fits", () => {
  renderInspector({ userItem: withItem({ itemType: "ARMOR", slot: "HEAD" }) });
  expect(mainEquip()?.textContent).toStartWith("Equip in Head");
  fireEvent.click(mainEquip() as HTMLElement);
  expect(equip.mock.calls[0]?.[0]).toEqual({ userItemId: "ui-1" });
});

it("lists a stored copy's upgrades, limits and evolutions, and nothing said twice", () => {
  evolutions = [{ id: "evo", name: "Storm Heart" }];
  renderInspector({
    isStorageView: true,
    userItem: withItem(
      {
        target: "OPPONENT",
        method: "SINGLE",
        battleUsageType: "BOTH",
        canBeImbued: false,
        maxImbueNumber: 2,
        canBeTraded: false,
        canBeCrafted: true,
        destroyOnUse: false,
        isEventItem: true,
        xpToLevel: 100,
        inShop: true,
        cost: 1500,
        purchaseLimitPeriod: "NONE",
        effects: [{ type: "damage", power: 20, fortifyId: "edge" }],
      },
      {
        storedAtHome: true,
        fortification: {
          edge: { type: "damage", level: 2, failures: 1 },
          gone: { type: "heal", level: 1, failures: 0 },
        },
      },
    ),
  });
  const rows = detailRows();
  for (const row of [
    "Evolves into: Storm Heart",
    "Comes from: Crafting",
    "Event item: Yes",
    "Shop price: 1,500 ryo",
    "Fortified damage: +2, 1 failed try",
    "Fortified heal: +1, not in use",
  ])
    expect(rows).toContain(row);
  // The chips and the lock below already say these.
  expect(rows.join("\n")).not.toMatch(
    /Max imbues|Used up|Tradeable|Slot|XP per level|undefined/,
  );
});

it("names the player's element and whom an effect touches", () => {
  renderInspector({
    userData: { ...(player as object), preferredDamageElement: "Wind" } as never,
    userItem: withItem({
      target: "OPPONENT",
      effects: [
        { type: "elementaldamage", power: 25, calculation: "formula" },
        { type: "increasedamagetaken", power: 10, rounds: 2 },
      ],
    }),
  });
  const text = screen.getByRole("list", { name: "Effects" }).textContent;
  expect(text).toContain("Yours is Wind");
  expect(text).toContain(
    "Opponent's damage taken +10%, 2 rounds: The opponent takes more damage",
  );
});

it("hides its actions behind one message while an action is saved", () => {
  renderInspector({ isEquipping: true });
  expect(screen.getByText("Equipping")).toBeDefined();
  expect(screen.queryByRole("button", { name: /^(Equip|Sell)/ })).toBeNull();
});

it("quotes a gathered stack with a positive resale value even outside the shop", () => {
  const ui = userItem({ itemType: "MATERIAL", quantity: 20, inShop: false });
  ui.item.canBeGathered = true;
  renderInspector({ userItem: ui });
  expect(nativeButton(/^Sell/)?.textContent).toContain("Sell for 120");
});

it("checks the entry cost before spending the stack and submits the quoted revision", () => {
  stopClocks();
  const revision = "c".repeat(64);
  const refetch = vi.fn();
  const { consume } = itemActions.useItemActions({} as never);
  Object.assign(client.api, {
    quests: {
      specialEntry: {
        useQuery: () => ({
          data: { name: "Ridge", revision, extra: [{ name: "Pass", quantity: 2 }] },
          refetch,
        }),
      },
    },
  });
  renderInspector({
    userItem: withItem({
      itemType: "CONSUMABLE",
      slot: "ITEM",
      effects: [{ type: "noncombatquest", questId: "ridge" }],
    }),
  });
  const button = nativeButton("Check entry cost")!;
  expect(button).toBe(cardAction("consume")!);
  fireEvent.click(button);
  expect(refetch).not.toHaveBeenCalled();
  waitOutSecondPress();
  fireEvent.click(button);
  expect(refetch).toHaveBeenCalledTimes(1);
  expect(screen.getByText("2× Pass")).toBeDefined();
  const start = nativeButton("Spend and start")!;
  fireEvent.click(start);
  expect(consume).not.toHaveBeenCalled();
  waitOutSecondPress();
  fireEvent.click(start);
  expect(consume).toHaveBeenCalledWith(
    expect.objectContaining({ userItemId: "ui-1", expectedQuestRevision: revision }),
  );
});
