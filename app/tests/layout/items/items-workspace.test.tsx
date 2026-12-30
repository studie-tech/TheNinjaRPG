import { afterEach, beforeEach, expect, it, type Mock, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as battleHotkeys from "@/hooks/useBattleHotkeys";
import * as bulkSell from "@/hooks/useBulkSellItems";
import * as favorite from "@/hooks/useFavoriteItem";
import * as homeMove from "@/hooks/useHomeStorageMove";
import * as itemActions from "@/hooks/useItemActions";
import * as splitBeforeSale from "@/hooks/useSplitBeforeSale";
import * as characterPreview from "@/layout/CharacterPreview";
import * as contentImage from "@/layout/ContentImage";
import * as hotkeyControls from "@/layout/HotkeyControls";
import * as image from "@/layout/Image";
import * as itemWithEffects from "@/layout/ItemWithEffects";
import { USER_ITEM_DRAG_TYPE } from "@/layout/items/ItemCard";
import * as inspector from "@/layout/items/ItemInspector";
import { ItemsWorkspace } from "@/layout/items/ItemsWorkspace";
import * as variantModal from "@/layout/items/ItemVariantModal";
import LoadoutSelector from "@/layout/LoadoutSelector";
import * as itemLib from "@/libs/item";
import * as mastery from "@/libs/mastery";
import * as skills from "@/libs/skillRequirements";
import * as userContext from "@/utils/UserContext";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../../setup/browserGlobals";
import { mockCosmetics } from "../../setup/cosmetics";
import { mockItemsWorkspaceExtras } from "../../setup/itemsWorkspace";

let equip: ReturnType<typeof vi.fn>;
let settle: () => void;
/** What the page hands the actions of its own, and those of the open card. */
let prepareGearChange: PrepareGearChange;
let prepareCardChange: PrepareGearChange;
let inspectorEquip: ReturnType<typeof vi.fn>;
let merge: ReturnType<typeof vi.fn>;
let sell: ReturnType<typeof vi.fn>;
type PrepareGearChange = NonNullable<
  Parameters<typeof itemActions.useItemActions>[0]["prepareGearChange"]
>;
let isEquipping = false;
let containerWidth = 1000;
let reportWidths: (() => void)[] = [];
const originalMatchMedia = Object.getOwnPropertyDescriptor(window, "matchMedia");
const { useHotkeyAssignment } = hotkeyControls;

const setFinePointer = (fine: boolean) =>
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    value: (query: string) => ({
      matches: query === "(any-pointer: fine)" && fine,
      addEventListener() {},
      removeEventListener() {},
    }),
  });

const offsetHeight = Object.getOwnPropertyDescriptor(
  HTMLElement.prototype,
  "offsetHeight",
)!;
const restoreHeights = () =>
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", offsetHeight);

let cosmeticState: ReturnType<typeof mockCosmetics>;
let setFavorite: ReturnType<typeof vi.fn>;

beforeEach(() => {
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return phoneHeightOf(this);
    },
  });
  cosmeticState = mockCosmetics();
  ({ setFavorite } = mockItemsWorkspaceExtras());
  vi.spyOn(splitBeforeSale, "useSplitBeforeSale").mockReturnValue({
    keepOnStack: vi.fn(async () => ({ success: true, message: "" })),
    isSplitting: false,
    refreshInventory: vi.fn(async () => {}),
  } as never);
  window.localStorage.clear();
  equip = vi.fn();
  inspectorEquip = vi.fn();
  merge = vi.fn();
  sell = vi.fn();
  isEquipping = false;
  settle = () => {};
  vi.spyOn(itemActions, "useItemActions").mockImplementation(((options: {
    useritem?: UserItemWithRelations;
    onDone: () => void;
    prepareGearChange: PrepareGearChange;
  }) => {
    if (options.useritem) prepareCardChange = options.prepareGearChange;
    else prepareGearChange = options.prepareGearChange;
    if (!options.useritem) settle = options.onDone;
    return {
      equip: options.useritem ? inspectorEquip : equip,
      merge,
      sell,
      isEquipping: options.useritem ? false : isEquipping,
      isPending: false,
    };
  }) as never);
  vi.spyOn(bulkSell, "useBulkSellItems").mockReturnValue({
    sellMany: vi.fn(),
    isSelling: false,
  });
  vi.spyOn(homeMove, "useHomeStorageMove").mockReturnValue({
    moveItems: vi.fn(),
    isMoving: false,
  });
  setFinePointer(true);
  containerWidth = 1000;
  reportWidths = [];
  // The workspace measures its own width to choose inline panels or a bottom sheet.
  installBrowserGlobals({
    animationFrame: true,
    resizeObserver: class {
      constructor(
        private readonly callback: (
          entries: { contentRect: { width: number } }[],
        ) => void,
      ) {}
      observe() {
        const report = () =>
          this.callback([{ contentRect: { width: containerWidth } }]);
        reportWidths.push(report);
        report();
      }
      unobserve() {}
      disconnect() {}
    },
  });
  vi.spyOn(hotkeyControls, "useHotkeyAssignment").mockReturnValue({
    hotkeys: { byAction: {}, hasItemLoadout: true },
    assign: vi.fn(),
    dialog: null,
  } as never);
  vi.spyOn(contentImage, "default").mockImplementation(({ alt }) => (
    <span>{alt} art</span>
  ));
  // biome-ignore lint/performance/noImgElement: isolated silhouette fixture
  vi.spyOn(image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
  vi.spyOn(mastery, "gearMissingMastery").mockReturnValue(null as never);
  vi.spyOn(skills, "hasRequiredSkill").mockReturnValue(true);
  vi.spyOn(inspector, "ItemInspector").mockImplementation(
    ({ userItem, onClose, onChangeItem }) => (
      <section aria-label={`Inspecting ${userItem.item.name}`}>
        <button type="button" onClick={onClose}>
          Back
        </button>
        {onChangeItem && userItem.equipped !== "NONE" && (
          <button type="button" onClick={() => onChangeItem(userItem.equipped)}>
            Change item
          </button>
        )}
      </section>
    ),
  );
});

afterEach(() => {
  cleanup();
  restoreHeights();
  document.body.innerHTML = "";
  vi.restoreAllMocks();
  window.localStorage.clear();
  if (originalMatchMedia)
    Object.defineProperty(window, "matchMedia", originalMatchMedia);
  else Reflect.deleteProperty(window, "matchMedia");
  restoreBrowserGlobals();
});

const gear = (id: string, slot: string, equipped: ItemSlot = "NONE") =>
  ({
    id,
    itemId: `item-${id}`,
    quantity: 1,
    level: 1,
    durability: 50,
    equipped,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    storedAtHome: false,
    isInAuction: false,
    craftingFinishedAt: null,
    imbuements: [],
    item: {
      id: `item-${id}`,
      name: id,
      image: null,
      rarity: "RARE",
      itemType: "WEAPON",
      slot,
      maxDurability: 50,
      hidden: false,
      effects: [],
      inShop: true,
    },
  }) as unknown as UserItemWithRelations;

const katana = gear("Shadowsteel Katana", "HAND", "HAND_1");
const tanto = gear("Raijin Tanto", "HAND");
const equipTanto = { userItemId: tanto.id, expectedEquipped: "NONE" };
const pill = gear("Chakra Pill", "ITEM");
const player = {
  userId: "user-1",
  role: "USER",
  status: "AWAKE",
  battleId: null,
  items: [],
} as never;

const renderWorkspace = (props: Partial<Parameters<typeof ItemsWorkspace>[0]> = {}) => {
  const all = props.userItems ?? [katana, tanto, pill];
  const tree = (next: Partial<Parameters<typeof ItemsWorkspace>[0]>) => (
    <ItemsWorkspace
      userData={player}
      userItems={all}
      bagItems={all.filter((ui) => ui.equipped === "NONE")}
      bag="normal"
      {...props}
      {...next}
    />
  );
  const view = render(tree({}));
  return {
    view,
    rerender: (next: Partial<Parameters<typeof ItemsWorkspace>[0]>) =>
      view.rerender(tree(next)),
  };
};

const slotOf = (slot: ItemSlot) =>
  document.querySelector<HTMLButtonElement>(`[data-slot="${slot}"]`)!;
const card = (name: string) =>
  screen.getByRole("button", { name: new RegExp(`^${name}`) });

it("shows gear on the doll and cosmetics in Look mode, on the doll and the character", async () => {
  cosmeticState.wardrobe.data.slots = [
    {
      userId: "user-1",
      slot: "HAND_1",
      itemId: "cosmetic-axe",
      variantId: null,
      item: {
        id: "cosmetic-axe",
        name: "Cosmetic Axe",
        image: "https://example.com/axe.png",
        slot: "HAND",
        itemType: "WEAPON",
        characterProfile: null,
        characterColor: null,
        characterMaterialColors: null,
      },
      variant: null,
    },
  ];
  renderWorkspace();
  const hand = slotOf("HAND_1");
  expect(within(hand).getByText("Shadowsteel Katana art")).toBeDefined();
  expect(hand.getAttribute("aria-label")).toBe("Hand 1: Shadowsteel Katana");
  expect(screen.queryByText("Cosmetic Axe art")).toBeNull();
  // Gear mode shows the character in its gear alone.
  expect(screen.getByRole("figure", { name: "Your gear" })).toBeDefined();
  const preview = characterPreview.CharacterPreview as Mock<
    typeof characterPreview.CharacterPreview
  >;
  expect(preview.mock.calls.at(-1)?.[0].user.cosmeticSlots).toEqual([]);
  // Look mode puts the cosmetic on the doll and the character.
  act(() => fireEvent.click(screen.getByRole("button", { name: "Look" })));
  expect(slotOf("HAND_1").getAttribute("aria-label")).toBe(
    "Hand 1: Cosmetic Axe, cosmetic over Shadowsteel Katana",
  );
  expect(slotOf("HEAD").getAttribute("aria-label")).toBe("Head: nothing worn");
  expect(screen.getByRole("figure", { name: "Your look" })).toBeDefined();
  expect(preview.mock.calls.at(-1)?.[0].user.cosmeticSlots).toEqual(
    cosmeticState.wardrobe.data.slots,
  );
  expect(screen.queryByRole("region", { name: "Battle pouch" })).toBeNull();
  // A slot opens its cosmetics, with the gear as the first choice.
  act(() => fireEvent.click(slotOf("HAND_1")));
  const look = within(screen.getByRole("region", { name: "Look: Hand 1" }));
  await act(async () => {
    fireEvent.click(look.getByRole("button", { name: "Show gear" }));
  });
  expect(cosmeticState.select.mutateAsync).toHaveBeenCalledWith({
    slot: "HAND_1",
    itemId: null,
  });
  // The backpack panel lists the owned cosmetics while Look is on.
  expect(screen.getByRole("region", { name: "Cosmetics" })).toBeDefined();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Gear" })));
  expect(screen.getByRole("figure", { name: "Your gear" })).toBeDefined();
  expect(screen.getByRole("region", { name: "Backpack" })).toBeDefined();
});

it.each([
  ["is loading", true],
  ["could not be loaded", false],
])("says nothing of the look while the wardrobe %s", (_state, isPending) => {
  Object.assign(cosmeticState.wardrobe, { data: undefined, isPending });
  const saved = [{ slot: "HAND_1", item: { id: "axe", slot: "HAND" }, variant: null }];
  renderWorkspace({
    userData: { ...(player as object), cosmeticSlots: saved } as never,
  });
  act(() => fireEvent.click(screen.getByRole("button", { name: "Look" })));
  expect(screen.getByRole("heading", { name: "Cosmetics" })).toBeDefined();
  expect(screen.queryByText(/ owned$/)).toBeNull();
  // The character still wears the look its profile came with.
  const preview = characterPreview.CharacterPreview as Mock<
    typeof characterPreview.CharacterPreview
  >;
  expect(preview.mock.calls.at(-1)?.[0].user.cosmeticSlots).toEqual(saved as never);
  const hand = slotOf("HAND_1");
  expect(hand.getAttribute("aria-label")).toBe("Hand 1: look not loaded");
  expect(within(hand).queryByText("Gear")).toBeNull();
  expect(slotOf("HEAD").getAttribute("aria-label")).toBe("Head: look not loaded");
});

it("keeps the page switch and the menus in every mode, without Home when there is none", () => {
  renderWorkspace({ renderMenu: (mode) => <p>Menu in {mode}</p> });
  const modes = within(screen.getByRole("group", { name: "Show" }));
  expect(modes.getAllByRole("button").map((button) => button.textContent)).toEqual([
    "Gear",
    "Look",
  ]);
  expect(modes.getByRole("button", { pressed: true }).textContent).toBe("Gear");
  expect(screen.getByText("Menu in gear")).toBeDefined();
  act(() => fireEvent.click(modes.getByRole("button", { name: "Look" })));
  expect(modes.getByRole("button", { pressed: true }).textContent).toBe("Look");
  expect(screen.getByText("Menu in look")).toBeDefined();
});

it.each([
  [1000, "panel", "row"],
  [390, "panel", "panel"],
] as const)(
  "keeps the gear actions in Gear with the character shown and hidden at width %s",
  (width, shownPlace, hiddenPlace) => {
    containerWidth = width;
    renderWorkspace({
      renderGearActions: (place, toggle) => (
        <div>
          <p>Repair all in {place}</p>
          {toggle}
        </div>
      ),
    });
    const place = () =>
      screen
        .getAllByText(/^Repair all in/)
        // The copy a phone pins waits out of sight.
        .filter((element) => !element.closest('[aria-label="Worn gear"]'))
        .map((element) => element.textContent);
    expect(place()).toEqual([`Repair all in ${shownPlace}`]);
    act(() =>
      fireEvent.click(screen.getByRole("button", { name: "Hide character panel" })),
    );
    expect(place()).toEqual([`Repair all in ${hiddenPlace}`]);
    expect(screen.queryByRole("figure")).toBeNull();
    // Every gear slot stays in reach.
    expect(slotOf("KEYSTONE")).not.toBeNull();
    act(() =>
      fireEvent.click(screen.getByRole("button", { name: "Show character panel" })),
    );
    expect(place()).toEqual([`Repair all in ${shownPlace}`]);
    expect(screen.getByRole("figure", { name: "Your gear" })).toBeDefined();
  },
);

it("lists one battle key per item, with what the keys belong to", () => {
  const twin = { ...katana, id: "second-katana", equipped: "HAND_2" as const };
  renderWorkspace({ userItems: [katana, twin, tanto] });
  const row = within(screen.getByRole("region", { name: "Battle hotkeys" }));
  expect(row.getAllByRole("listitem")).toHaveLength(1);
  expect(row.getByText(/Keys belong to the selected loadout/)).toBeDefined();
});

it("asks for a loadout before battle keys can be set", () => {
  vi.spyOn(hotkeyControls, "useHotkeyAssignment").mockReturnValue({
    hotkeys: { byAction: {}, hasItemLoadout: false },
    assign: vi.fn(),
    dialog: null,
  } as never);
  renderWorkspace();
  const row = within(screen.getByRole("region", { name: "Battle hotkeys" }));
  expect(row.getByText("Select a loadout to set its keys.")).toBeDefined();
  expect(row.queryAllByRole("listitem")).toHaveLength(0);
});

it("opens a slot's list from worn and empty slots and closes it from the same slot", () => {
  renderWorkspace();
  act(() => fireEvent.click(slotOf("HAND_1")));
  const list = within(screen.getByRole("region", { name: "Change Hand 1" }));
  expect(list.getByRole("region", { name: "Wearing now" })).toBeDefined();
  expect(slotOf("HAND_1").getAttribute("aria-current")).toBe("true");
  act(() => fireEvent.click(slotOf("HAND_2")));
  expect(screen.getByRole("region", { name: "Change Hand 2" })).toBeDefined();
  expect(slotOf("HAND_1").getAttribute("aria-current")).toBeNull();
  act(() => fireEvent.click(slotOf("HAND_2")));
  expect(screen.queryByRole("region", { name: /^Change/ })).toBeNull();
});

it("opens the slot picker for a slot and the inspector for an item", () => {
  renderWorkspace();
  openChange("HAND_1");
  // Wide, the list opens in the backpack's place instead of in a sheet.
  const picker = screen.getByRole("region", { name: "Change Hand 1" });
  expect(picker.closest("[data-items-panel]")).not.toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(slotOf("HAND_1").getAttribute("aria-current")).toBe("true");
  act(() => {
    fireEvent.click(
      screen.getByRole("button", { name: "Details of Shadowsteel Katana" }),
    );
  });
  expect(
    screen.getByRole("region", { name: "Inspecting Shadowsteel Katana" }),
  ).toBeDefined();
  act(() => {
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
  });
  act(() => {
    fireEvent.click(card("Raijin Tanto"));
  });
  expect(screen.getByRole("region", { name: "Inspecting Raijin Tanto" })).toBeDefined();
});

it.each([1000, 390])(
  "returns focus to the equipment tile after opening its list at width %s",
  async (width) => {
    useRealInspector();
    containerWidth = width;
    renderWorkspace();
    const trigger = panelSlot("HAND_1");
    act(() => trigger.focus());
    act(() => fireEvent.click(trigger));
    const itemCard = await screen.findByRole("region", { name: "Change Hand 1" });
    // A phone's bottom sheet takes focus itself, around the list.
    const holder = width < 600 ? screen.getByRole("dialog") : itemCard;
    await waitFor(() => expect(holder.contains(document.activeElement)).toBe(true));
    act(() =>
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" }),
    );
    await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  },
);

it.each(["backpack", "equipment"])(
  "returns focus to the %s trigger after inspecting through its menu",
  async (source) => {
    useRealInspector();
    renderWorkspace();
    const trigger = source === "backpack" ? card("Raijin Tanto") : slotOf("HAND_1");
    // A pointer context menu need not focus the card before focusing its menu item.
    act(() => fireEvent.contextMenu(trigger));
    const inspect = screen.getByRole("menuitem", { name: "Inspect" });
    act(() => inspect.focus());
    act(() => fireEvent.keyDown(inspect, { key: "Enter" }));
    const name = source === "backpack" ? "Raijin Tanto" : "Shadowsteel Katana";
    const itemCard = await screen.findByRole("region", { name });
    await waitFor(() => expect(itemCard.contains(document.activeElement)).toBe(true));
    expect(inspect.isConnected).toBe(false);
    act(() =>
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" }),
    );
    await waitFor(() => expect(document.activeElement === trigger).toBe(true));
  },
);

it("closes what is open on Escape before the dialog the page stands in", () => {
  // Sector shows the page inside a dialog, which leaves for the map on Escape.
  const onLeave = vi.fn();
  const pageWith = (children: React.ReactNode) => (
    <Dialog open modal={false} onOpenChange={onLeave}>
      <DialogContent>
        <DialogTitle>Game screen</DialogTitle>
        <DialogDescription>Items</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
  const pressEscape = () =>
    act(() =>
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" }),
    );
  render(
    pageWith(
      <ItemsWorkspace
        userData={player}
        userItems={[katana, tanto]}
        bagItems={[tanto]}
        bag="normal"
      />,
    ),
  );
  act(() => fireEvent.click(card("Raijin Tanto")));
  pressEscape();
  expect(screen.queryByRole("region", { name: /^Inspecting/ })).toBeNull();
  act(() => fireEvent.click(slotOf("HAND_1")));
  pressEscape();
  expect(screen.queryByRole("region", { name: /^Change/ })).toBeNull();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  pressEscape();
  expect(screen.queryByRole("searchbox")).toBeNull();
  // Selecting ends as well, before the page is left with the ticks.
  act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
  act(() => fireEvent.click(card("Raijin Tanto")));
  expect(screen.getByText("1 selected")).toBeDefined();
  pressEscape();
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  // The page's own dialog does not keep the item keys from working either.
  act(() => card("Raijin Tanto").focus());
  act(() => fireEvent.keyDown(document.activeElement!, { key: "e" }));
  expect(equip.mock.calls.map(([input]) => input)).toEqual([equipTanto]);
  expect(onLeave).not.toHaveBeenCalled();
  pressEscape();
  expect(onLeave).toHaveBeenCalledTimes(1);
});

it("returns focus to another equipment tile when it opens a new picker", async () => {
  renderWorkspace();
  act(() => slotOf("HAND_1").focus());
  openChange("HAND_1");
  const trigger = slotOf("HEAD");
  act(() => trigger.focus());
  act(() => fireEvent.click(trigger));
  act(() =>
    fireEvent.keyDown(screen.getByRole("button", { name: "Close Change item" }), {
      key: "Escape",
    }),
  );
  await waitFor(() => expect(document.activeElement === trigger).toBe(true));
});

it("focuses the inspector when its equipment menu selects the already inspected item", async () => {
  useRealInspector();
  renderWorkspace();
  openChange("HAND_1");
  act(() =>
    fireEvent.click(
      screen.getByRole("button", { name: "Details of Shadowsteel Katana" }),
    ),
  );
  act(() => fireEvent.contextMenu(slotOf("HAND_1")));
  const inspect = screen.getByRole("menuitem", { name: "Inspect" });
  act(() => inspect.focus());
  act(() => fireEvent.keyDown(inspect, { key: "Enter" }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  const itemCard = screen.getByRole("region", { name: "Shadowsteel Katana" });
  await waitFor(() => expect(itemCard.contains(document.activeElement)).toBe(true));
});

it("equips from the slot picker into that slot", () => {
  renderWorkspace();
  act(() => {
    fireEvent.click(slotOf("HAND_2"));
  });
  fireEvent.click(screen.getByRole("button", { name: "Equip Raijin Tanto" }));
  expect(equip.mock.calls[0]?.[0]).toEqual({
    ...equipTanto,
    slot: "HAND_2",
  });
});

it("changing bag resets the right column", () => {
  const { rerender } = renderWorkspace();
  act(() => {
    fireEvent.click(card("Raijin Tanto"));
  });
  expect(screen.getByRole("region", { name: "Inspecting Raijin Tanto" })).toBeDefined();
  rerender({ bag: "event", bagItems: [] });
  expect(screen.queryByRole("region", { name: /Inspecting/ })).toBeNull();
  expect(document.querySelector("[data-items-panel]")).toBeNull();
  expect(screen.getByRole("heading", { name: "Backpack" })).toBeDefined();
});

it("returns to backpack when the inspected item is gone", () => {
  const { rerender } = renderWorkspace();
  act(() => {
    fireEvent.click(card("Chakra Pill"));
  });
  expect(screen.getByRole("region", { name: "Inspecting Chakra Pill" })).toBeDefined();
  // Sold or used up: the item leaves the inventory while its panel is open.
  rerender({ userItems: [katana, tanto], bagItems: [tanto] });
  expect(screen.queryByRole("region", { name: /Inspecting/ })).toBeNull();
  expect(document.querySelector("[data-items-panel]")).toBeNull();
});

it("stacks both panels on a phone and opens the item card in a bottom sheet", () => {
  containerWidth = 390;
  renderWorkspace();
  expect(screen.queryByRole("tab")).toBeNull();
  const equipped = screen.getByRole("region", { name: "Equipped" });
  expect(
    equipped.compareDocumentPosition(card("Raijin Tanto")) &
      Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  act(() => {
    fireEvent.click(card("Raijin Tanto"));
  });
  // A modal sheet above every layout's navigation, not a panel inside the page.
  const sheet = screen.getByRole("dialog");
  expect(
    sheet.contains(screen.getByRole("region", { name: "Inspecting Raijin Tanto" })),
  ).toBe(true);
  // One height, whatever the item has to say.
  expect(sheet.style.height).toBe("min(85dvh, 100% - 16px)");
  expect(document.querySelector("[data-items-panel]")).toBeNull();
});

it("opens the Change item window in a bottom sheet on a phone", () => {
  containerWidth = 390;
  renderWorkspace();
  act(() => fireEvent.click(slotOf("HAND_2")));
  const sheet = screen.getByRole("dialog", { name: "Change Hand 2" });
  expect(
    within(sheet).getByRole("button", { name: "Close Change item" }),
  ).toBeDefined();
});

it("names the phone inspector sheet with the active variant name", () => {
  containerWidth = 400;
  const sword = {
    ...tanto,
    activeVariantId: "blue",
    item: {
      ...tanto.item,
      variants: [{ id: "blue", image: "/blue.webp", name: "Blue Tanto" }],
    },
  } as UserItemWithRelations;
  renderWorkspace({ userItems: [sword] });
  act(() => fireEvent.click(card("Blue Tanto")));
  expect(screen.getByRole("dialog", { name: "Blue Tanto" })).toBeDefined();
});

it("drags a backpack item onto a fitting slot only", () => {
  renderWorkspace();
  act(() => {
    fireEvent.dragStart(card("Raijin Tanto"), {
      dataTransfer: { setData: vi.fn(), effectAllowed: "" },
    });
  });
  expect(slotOf("HEAD").className).toContain("opacity-40");
  expect(slotOf("HAND_2").className).not.toContain("opacity-40");
  const getData = (type: string) =>
    type === USER_ITEM_DRAG_TYPE ? "Raijin Tanto" : "";
  act(() => {
    fireEvent.drop(slotOf("HEAD"), { dataTransfer: { getData } });
  });
  expect(equip).not.toHaveBeenCalled();
  act(() => {
    fireEvent.drop(slotOf("HAND_2"), { dataTransfer: { getData } });
  });
  expect(equip.mock.calls[0]?.[0]).toEqual({
    ...equipTanto,
    slot: "HAND_2",
  });
});

const unequipDrop = () =>
  screen.queryByRole("region", { name: "Drop here to unequip" });
const dragOff = (slot: ItemSlot) =>
  act(() => {
    fireEvent.dragStart(slotOf(slot), {
      dataTransfer: { setData: vi.fn(), effectAllowed: "" },
    });
  });

it.each(["shown", "folded", "hidden"])(
  "unequips a worn item dropped on the backpack with the character %s",
  (character) => {
    renderWorkspace({ renderGearActions: (place, toggle) => repairRow(place, toggle) });
    if (character === "folded") act(() => fireEvent.click(card("Raijin Tanto")));
    if (character === "hidden")
      act(() =>
        fireEvent.click(screen.getByRole("button", { name: "Hide character panel" })),
      );
    expect(unequipDrop()).toBeNull();
    dragOff("HAND_1");
    const target = unequipDrop()!;
    expect(screen.getByRole("region", { name: "Backpack" }).contains(target)).toBe(
      true,
    );
    expect(fireEvent.dragOver(target)).toBe(false);
    act(() => {
      fireEvent.drop(target);
    });
    expect(equip.mock.calls.map(([input]) => input)).toEqual([
      { userItemId: "Shadowsteel Katana", expectedEquipped: "HAND_1", slot: "HAND_1" },
    ]);
    expect(unequipDrop()).toBeNull();
  },
);

it("marks no places for a dragged item once it is gone", () => {
  const { rerender } = renderWorkspace();
  act(() => {
    fireEvent.dragStart(card("Raijin Tanto"), {
      dataTransfer: { setData: vi.fn(), effectAllowed: "" },
    });
  });
  expect(slotOf("HEAD").className).toContain("opacity-40");
  rerender({ userItems: [katana, pill], bagItems: [pill] });
  expect(slotOf("HEAD").className).not.toContain("opacity-40");
});

it("does nothing when a worn item is let go elsewhere, and takes no bag item off", () => {
  renderWorkspace();
  dragOff("HAND_1");
  act(() => {
    fireEvent.drop(slotOf("HEAD"), { dataTransfer: { getData: () => "x" } });
    fireEvent.dragEnd(slotOf("HAND_1"));
  });
  expect(unequipDrop()).toBeNull();
  act(() => {
    fireEvent.dragStart(card("Raijin Tanto"), {
      dataTransfer: { setData: vi.fn(), effectAllowed: "" },
    });
  });
  expect(unequipDrop()).toBeNull();
  expect(equip).not.toHaveBeenCalled();
});

it("follows a dragged item with what a drop does, and lets go with the drag", () => {
  const restore = swapProperty(HTMLImageElement.prototype, "naturalWidth", 1);
  const { view } = renderWorkspace();
  const follower = () => document.querySelector('[data-item-drag="active"]');
  const drag = (source: HTMLElement, over: Element) => {
    act(() => {
      fireEvent.dragStart(source, {
        dataTransfer: { setData: vi.fn(), effectAllowed: "", setDragImage: vi.fn() },
      });
    });
    act(() => {
      fireEvent.dragOver(over);
    });
  };
  drag(card("Raijin Tanto"), slotOf("HAND_1"));
  expect(follower()?.textContent).toContain("Replaces Shadowsteel Katana");
  act(() => {
    fireEvent.dragEnd(card("Raijin Tanto"));
  });
  expect(follower()).toBeNull();
  drag(slotOf("HAND_1"), document.body);
  act(() => {
    fireEvent.dragOver(unequipDrop()!);
  });
  expect(follower()?.textContent).toContain("Unequip");
  view.unmount();
  expect(follower()).toBeNull();
  restore();
});

it("trades the hands when a worn weapon is dropped on the other hand", () => {
  // Only one copy may be worn, which a move between the hands does not change.
  const worn = { ...katana, item: { ...katana.item, maxEquips: 1 } };
  renderWorkspace({ userItems: [worn, { ...tanto, equipped: "HAND_2" }] });
  dragOff("HAND_1");
  expect(slotOf("HAND_2").className).toContain("ring-green-600");
  act(() => {
    fireEvent.drop(slotOf("HAND_2"), { dataTransfer: { getData: () => worn.id } });
  });
  // The server exchanges both hands in one write.
  expect(equip.mock.calls.map(([input]) => input)).toEqual([
    { userItemId: worn.id, expectedEquipped: "HAND_1", slot: "HAND_2" },
  ]);
});

it("drags neither way on touch-only devices, and worn gear neither on phones nor in Look", () => {
  setFinePointer(false);
  const { view } = renderWorkspace();
  const isDraggable = (tile: HTMLElement) => tile.getAttribute("draggable") === "true";
  expect(isDraggable(card("Raijin Tanto"))).toBe(false);
  expect(isDraggable(slotOf("HAND_1"))).toBe(false);
  view.unmount();
  setFinePointer(true);
  containerWidth = 390;
  const phone = renderWorkspace();
  expect(isDraggable(slotOf("HAND_1"))).toBe(false);
  phone.view.unmount();
  containerWidth = 1000;
  renderWorkspace();
  expect(isDraggable(slotOf("HAND_1"))).toBe(true);
  act(() => fireEvent.click(screen.getByRole("button", { name: "Look" })));
  expect(isDraggable(slotOf("HAND_1"))).toBe(false);
});

it("sends one equip per change until it settles", () => {
  renderWorkspace();
  act(() => {
    fireEvent.click(slotOf("HAND_2"));
  });
  const button = screen.getByRole("button", { name: "Equip Raijin Tanto" });
  fireEvent.click(button);
  fireEvent.click(button);
  expect(equip).toHaveBeenCalledTimes(1);
  // Another action settling, such as a merge, does not release the pending equip.
  act(() => settle());
  fireEvent.click(button);
  expect(equip).toHaveBeenCalledTimes(1);
  act(() => equip.mock.calls[0]?.[1]?.onSettled?.());
  fireEvent.click(button);
  expect(equip).toHaveBeenCalledTimes(2);
});

it("keeps hidden items out of the slot picker for players", () => {
  const secret = {
    ...gear("Secret Blade", "HAND"),
    item: { ...gear("Secret Blade", "HAND").item, hidden: true },
  } as UserItemWithRelations;
  renderWorkspace({ userItems: [katana, tanto, secret] });
  act(() => {
    fireEvent.click(slotOf("HAND_2"));
  });
  expect(screen.queryByRole("button", { name: "Equip Secret Blade" })).toBeNull();
  expect(screen.getByRole("button", { name: "Equip Raijin Tanto" })).toBeDefined();
  expect(screen.queryByRole("button", { name: /^Secret Blade/ })).toBeNull();
  expect(card("Raijin Tanto")).toBeDefined();
});

it("heads the backpack with its fill, bags and tools", () => {
  renderWorkspace({
    bagTabs: <p>Bag tabs</p>,
    bagUsage: { used: 2, max: 60, over: false },
    backpackNote: "2 stacks are listed at the auction",
  });
  const backpack = within(screen.getByRole("region", { name: "Backpack" }));
  expect(backpack.getByRole("heading", { name: "Backpack" })).toBeDefined();
  expect(backpack.getByText("2/60")).toBeDefined();
  expect(backpack.getByText("Bag tabs")).toBeDefined();
  for (const name of ["Search", "Filter and sort", "Select"])
    expect(backpack.getByRole("button", { name })).toBeDefined();
  // Beside the character the bag is in view, so nothing has to lead to it.
  expect(backpack.queryByRole("button", { name: "Go to the backpack" })).toBeNull();
  expect(screen.getByText("2 stacks are listed at the auction")).toBeDefined();
});

/** Heights of the parts a phone pins, and of the select panel, as the browser draws them. */
const phoneHeightOf = (element: HTMLElement) => {
  if (element.dataset.pinnedRow !== undefined) return 54;
  if (element.dataset.pinnedSlots !== undefined) return 135;
  if (element.dataset.listHead !== undefined) return 114;
  if (element.dataset.selectPanel !== undefined) return 160;
  return 0;
};

const areSlotsShown = () =>
  !!document.querySelector("[data-pinned-slots]:not(.invisible)");

/** Places the parts the pinned block reads, as a phone scrolled by `scroll` has them. */
const scrollPhone = (scroll: number, height: number) => {
  Object.defineProperty(window, "innerHeight", { configurable: true, value: height });
  // Spy on the defining prototype so restoring the spy leaves no shadow on HTMLElement.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    const box = (top: number, bottom: number) =>
      ({ top, bottom, left: 0, right: 0, width: 0, height: bottom - top }) as DOMRect;
    if (!(this instanceof HTMLElement)) return box(0, 0);
    if (this.getAttribute("aria-label") === "Equipped")
      return box(200 - scroll, 560 - scroll);
    if (this.dataset.edge === "top") return box(Math.max(0, 150 - scroll), 0);
    if (this.dataset.pageSwitch !== undefined) return box(150 - scroll, 198 - scroll);
    if (this.dataset.homeTabs !== undefined) return box(210 - scroll, 258 - scroll);
    // In the character panel: the loadout's row and the lower row of slots.
    const isInPanel = !!this.closest('[aria-label="Equipped"]');
    if (isInPanel && this.dataset.characterToggle !== undefined)
      return box(212 - scroll, 256 - scroll);
    if (
      isInPanel &&
      this.tagName === "DIV" &&
      this.querySelector('[data-slot="KEYSTONE"]')
    )
      return box(410 - scroll, 470 - scroll);
    if (this.dataset.edge === "bottom") return box(height, height);
    if (this.dataset.bagTitle !== undefined) return box(580 - scroll, 620 - scroll);
    return box(0, 0);
  });
  act(() => {
    fireEvent.scroll(document);
    fireEvent(window, new Event("resize"));
  });
};

it(
  "pins loadout, slots and the bag's own tools on a phone, and leads back up",
  () =>
    onScrolledPhone(0, async (_scrollTo, swipeTo) => {
      const scrollIntoView = vi.fn();
      const restoreScroll = swapProperty(
        HTMLElement.prototype,
        "scrollIntoView",
        scrollIntoView,
      );
      try {
        renderWorkspace({ ...strippedGear, bagTabs: <p>Bag tabs</p> });
        const search = () => screen.getByRole("button", { name: "Search" });
        const tools = search();
        const head = tools.closest<HTMLElement>("[data-list-head]")!;
        // On the way down everything leaves with the page: no block, tools not held.
        for (const place of [300, 500, 700, 1200]) {
          swipeTo(place);
          await settled();
          expect(wornStrip() === null).toBe(true);
          expect(head.dataset.pinned).toBe("false");
        }
        await bringBlock(swipeTo, 1200);
        expect(head.dataset.pinned).toBe("true");
        // The bag's own tools hold there, so what is open or typed in them stays.
        expect(search() === tools).toBe(true);
        expect(head.textContent).toContain("Bag tabs");
        // Nine slots with their names and the way back; no pouch.
        const pinned = within(wornStrip()!);
        expect(wornStrip()!.querySelectorAll("button[data-slot]")).toHaveLength(9);
        expect(pinned.getByText("Keystone")).toBeDefined();
        expect(pinned.getByText("Gear actions of the strip")).toBeDefined();
        expect(screen.getByRole("figure", { name: "Your gear" })).toBeDefined();
        act(() =>
          fireEvent.click(
            pinned.getByRole("button", { name: "Gear, back to the full view" }),
          ),
        );
        expect(scrollIntoView).toHaveBeenCalledTimes(1);
        expect(document.activeElement?.getAttribute("aria-label")).toBe(
          "Hide character panel",
        );
      } finally {
        restoreScroll();
      }
    }),
  20_000,
);

it(
  "hands over to the page's own parts, pushed out as far as they come in",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      const offset = () => wornStrip()?.style.transform;
      const head = document.querySelector<HTMLElement>("[data-list-head]")!;
      swipeTo(660);
      await settled();
      expect(offset()).toBe("");
      swipeTo(640);
      await settled();
      expect(offset()).toBe("translate3d(0px, -20px, 0px)");
      expect(head.style.top).toBe(`${189 - 20}px`);
      // Turned around, it waits there.
      swipeTo(645);
      await nextFrame();
      expect(offset()).toBe("translate3d(0px, -20px, 0px)");
      swipeTo(560);
      await settled();
      expect(offset()).toBe("translate3d(0px, -100px, 0px)");
      // The tools' own place has come below it.
      expect(head.dataset.pinned).toBe("true");
      swipeTo(500);
      await settled();
      expect(head.dataset.pinned).toBe("false");
      swipeTo(470);
      await settled();
      expect(wornStrip() === null).toBe(true);
    }),
  20_000,
);

it("gives way to the items on short screens: the tools first, then the slots, last the row", async () => {
  const pinsAt = (height: number) =>
    onPhone(height, () => {
      renderWorkspace(strippedGear);
      const head = document.querySelector<HTMLElement>("[data-list-head]")!;
      const pins = [
        itemsPage().style.getPropertyValue("--items-strip"),
        areSlotsShown(),
        head.className.includes("sticky"),
      ];
      cleanup();
      expect<unknown>(pins).toEqual(expected[height]);
    });
  const expected: Record<number, unknown[]> = {
    844: ["190px", true, true],
    460: ["190px", true, false],
    340: ["55px", false, true],
    300: ["55px", false, false],
    200: ["0px", false, false],
  };
  for (const height of Object.keys(expected)) await pinsAt(Number(height));
});

it("keeps the backpack's header at the bottom edge only while it is below the fold", async () => {
  containerWidth = 390;
  const restoreCss = swapProperty(globalThis, "CSS", {
    ...globalThis.CSS,
    escape: (value: string) => value,
  });
  const innerHeight = window.innerHeight;
  const links = () => screen.getAllByRole("button", { name: "Go to the backpack" });
  try {
    scrollPhone(0, 560);
    renderWorkspace({
      lastVisit: new Date("2026-01-01T00:00:00Z"),
      userItems: [{ ...tanto, receivedAt: new Date("2026-01-02T00:00:00Z") }, pill],
    });
    await waitFor(() => expect(links()).toHaveLength(2));
    for (const link of links())
      expect(link.parentElement?.textContent).toContain("1 new");
    // One heading only: the copy at the edge is a shortcut.
    expect(screen.getAllByRole("heading", { name: "Backpack" })).toHaveLength(1);
    scrollPhone(200, 560);
    await waitFor(() => expect(links()).toHaveLength(1));
  } finally {
    restoreCss();
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: innerHeight,
    });
  }
});

it("opens the phone sheet with focus on the sheet, not its close button", () => {
  containerWidth = 390;
  renderWorkspace();
  act(() => {
    fireEvent.click(card("Raijin Tanto"));
  });
  expect(document.activeElement === screen.getByRole("dialog")).toBe(true);
});

it("puts the phone sheet's close button in the panel's own top bar", () => {
  containerWidth = 390;
  vi.spyOn(inspector, "ItemInspector").mockImplementation(({ userItem }) => (
    <section aria-label={`Inspecting ${userItem.item.name}`}>
      <button type="button">Close inspector</button>
    </section>
  ));
  renderWorkspace();
  act(() => {
    fireEvent.click(card("Raijin Tanto"));
  });
  const sheet = screen.getByRole("dialog");
  // The panel header owns the sheet's sole close control.
  expect(
    within(sheet)
      .getAllByRole("button", { name: /close/i })
      .map((b) => b.textContent),
  ).toEqual(["Close inspector"]);
});

/** Opens the list of what fits a slot. */
const openChange = (slot: ItemSlot) => act(() => fireEvent.click(slotOf(slot)));

/** The open item card, first of the panels: a slot's list may stand beside it. */
const openCard = () => itemPanel()!;

/** Keep the inspector's real action controls to exercise toggles across panel changes. */
const useRealInspector = () => {
  vi.spyOn(inspector, "ItemInspector").mockRestore();
  Object.assign(vi.spyOn(client, "api" as never), {
    cosmetic: { get: { useQuery: () => cosmeticState.wardrobe } },
    item: { getEvolutions: { useQuery: () => ({ data: [] }) } },
    bloodline: { getAllNames: { useQuery: () => ({ data: [] }) } },
    skillTree: { getAllNames: { useQuery: () => ({ data: [] }) } },
  });
  vi.spyOn(itemWithEffects, "default").mockImplementation(() => <p>Item effects</p>);
  vi.spyOn(itemLib, "calcItemSellingPrice").mockReturnValue(120);
};

it.each([1000, 390])(
  "equips an inspected slot candidate into the selected empty hand at width %s",
  (width) => {
    useRealInspector();
    containerWidth = width;
    renderWorkspace({ userItems: [tanto] });
    openChange("HAND_1");
    act(() =>
      fireEvent.click(screen.getByRole("button", { name: "Details of Raijin Tanto" })),
    );
    fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 1/ }));
    expect(equip.mock.calls[0]?.[0]).toEqual({ ...equipTanto, slot: "HAND_1" });
    expect(inspectorEquip).not.toHaveBeenCalled();
  },
);

it("offers the selected slot when inspecting an item equipped in another hand", () => {
  useRealInspector();
  const worn = { ...katana, item: { ...katana.item, maxEquips: 2 } };
  renderWorkspace({ userItems: [worn] });
  act(() => fireEvent.click(slotOf("HAND_2")));
  act(() =>
    fireEvent.click(
      screen.getByRole("button", { name: "Details of Shadowsteel Katana" }),
    ),
  );
  fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 2/ }));
  expect(equip.mock.calls[0]?.[0]).toEqual({
    userItemId: worn.id,
    expectedEquipped: "HAND_1",
    slot: "HAND_2",
  });
});

it("moves a worn weapon to the other hand from its card, as from the list, whatever it lacks", () => {
  useRealInspector();
  vi.spyOn(skills, "hasRequiredSkill").mockReturnValue(false);
  const worn = {
    ...katana,
    item: { ...katana.item, maxEquips: 1, requiredLevel: 99, bloodlineId: "lava" },
  };
  const other = { ...tanto, equipped: "HAND_2" as const };
  renderWorkspace({ userItems: [worn, other] });
  openChange("HAND_2");
  act(() =>
    fireEvent.click(
      screen.getByRole("button", { name: "Details of Shadowsteel Katana" }),
    ),
  );
  const equipButton = screen.getByRole("button", { name: /^Equip in Hand 2/ });
  expect(equipButton.textContent).toContain("Swaps with Raijin Tanto");
  expect(within(openCard()).queryByText(/first$|to equip this item/)).toBeNull();
  fireEvent.click(equipButton);
  expect(equip.mock.calls[0]?.[0]).toEqual({
    userItemId: worn.id,
    expectedEquipped: "HAND_1",
    slot: "HAND_2",
  });
});

it("checks mastery after removing the selected slot's current item in the inspector", () => {
  useRealInspector();
  vi.spyOn(mastery, "gearMissingMastery").mockImplementation((_item, wearer) =>
    wearer.items?.some((ui) => ui.id === katana.id)
      ? null
      : ({ required: 500, current: 0, label: "Bukijutsu" } as never),
  );
  renderWorkspace();
  openChange("HAND_1");
  act(() =>
    fireEvent.click(screen.getByRole("button", { name: "Details of Raijin Tanto" })),
  );
  const equipButton = screen.getByRole("button", {
    name: /^Equip in Hand 1/,
  }) as HTMLButtonElement;
  expect(equipButton.disabled).toBe(true);
  // The list beside the card gives the same reason.
  expect(within(openCard()).getByText("Needs 500 Bukijutsu")).toBeDefined();
  fireEvent.click(equipButton);
  expect(equip).not.toHaveBeenCalled();
});

it.each([
  { lacks: { bloodlineId: "lava" }, reason: "Needs a bloodline you do not have" },
  {
    lacks: { requiredSkillId: "skill-1" },
    reason: "Needs a skill you have not activated",
  },
])("lists gear the server would refuse with why: $reason", ({ lacks, reason }) => {
  const staff = gear("Elder Staff", "HAND");
  const refused = { ...staff, item: { ...staff.item, ...lacks } };
  vi.spyOn(skills, "hasRequiredSkill").mockImplementation(
    ({ requiredSkillId }) => !requiredSkillId,
  );
  renderWorkspace({ userItems: [katana, refused] });
  act(() => fireEvent.click(slotOf("HAND_2")));
  const equipButton = screen.getByRole("button", {
    name: "Equip Elder Staff",
  }) as HTMLButtonElement;
  expect(equipButton.disabled).toBe(true);
  expect(screen.getByText(reason)).toBeDefined();
});

it("lists gear above the character's level last, with the reason and no Equip", () => {
  const staff = gear("Elder Staff", "HAND");
  const tooHigh = { ...staff, item: { ...staff.item, requiredLevel: 50 } };
  const wearer = { ...(player as object), level: 30 } as never;
  renderWorkspace({ userData: wearer, userItems: [katana, tooHigh, tanto] });
  act(() => fireEvent.click(slotOf("HAND_2")));
  const equipButton = screen.getByRole("button", {
    name: "Equip Elder Staff",
  }) as HTMLButtonElement;
  expect(equipButton.disabled).toBe(true);
  expect(screen.getByText("Needs level 50")).toBeDefined();
  const names = [
    ...screen
      .getByRole("list", { name: "Items that fit" })
      .querySelectorAll<HTMLElement>("[data-item-name]"),
  ].map((row) => row.dataset.itemName);
  expect(names.at(-1)).toBe("Elder Staff");
});

it("shares an unequip guard and pending state with the inspector opened from its slot", () => {
  useRealInspector();
  const { rerender } = renderWorkspace();
  openChange("HAND_1");
  fireEvent.click(screen.getByRole("button", { name: "Unequip" }));
  act(() =>
    fireEvent.click(
      screen.getByRole("button", { name: "Details of Shadowsteel Katana" }),
    ),
  );
  // The ref also guards a second click before React renders mutation pending state.
  fireEvent.click(within(openCard()).getByRole("button", { name: /^Unequip/ }));
  expect(equip).toHaveBeenCalledTimes(1);
  expect(inspectorEquip).not.toHaveBeenCalled();
  isEquipping = true;
  rerender({});
  expect(within(openCard()).queryByRole("button", { name: /^Unequip/ })).toBeNull();
  expect(within(openCard()).getByText("Equipping")).toBeDefined();
  expect(
    (screen.getByRole("button", { name: "Unequip" }) as HTMLButtonElement).disabled,
  ).toBe(true);
});

it("keeps an inspector unequip guarded after closing it and inspecting through the equipment menu", async () => {
  useRealInspector();
  renderWorkspace();
  openChange("HAND_1");
  act(() =>
    fireEvent.click(
      screen.getByRole("button", { name: "Details of Shadowsteel Katana" }),
    ),
  );
  fireEvent.click(within(openCard()).getByRole("button", { name: /^Unequip/ }));
  // The list stays open beside the card and once that closes.
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close item card" })));
  fireEvent.click(screen.getByRole("button", { name: "Unequip" }));
  act(() => fireEvent.contextMenu(slotOf("HAND_1")));
  act(() => fireEvent.click(screen.getByRole("menuitem", { name: "Inspect" })));
  fireEvent.click(await screen.findByRole("button", { name: /^Unequip/ }));
  expect(equip).toHaveBeenCalledTimes(1);
  expect(equip.mock.calls[0]?.[0]).toEqual({
    userItemId: katana.id,
    expectedEquipped: "HAND_1",
    slot: "HAND_1",
  });
  expect(inspectorEquip).not.toHaveBeenCalled();
});

it("keeps an inspector equip guarded across backpack reopen and releases it when that equip settles", () => {
  useRealInspector();
  const { rerender } = renderWorkspace();
  act(() => fireEvent.click(card("Raijin Tanto")));
  fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 1/ }));
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close item card" })));
  act(() => fireEvent.click(card("Raijin Tanto")));
  fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 1/ }));
  expect(equip).toHaveBeenCalledTimes(1);
  expect(equip.mock.calls[0]?.[0]).toEqual({ ...equipTanto, slot: "HAND_1" });
  expect(inspectorEquip).not.toHaveBeenCalled();
  isEquipping = true;
  rerender({});
  expect(screen.queryByRole("button", { name: /^Equip in Hand 1/ })).toBeNull();
  act(() => equip.mock.calls[0]?.[1]?.onSettled?.());
  isEquipping = false;
  rerender({});
  expect(document.querySelector("[data-items-panel]")).toBeNull();
  act(() => fireEvent.click(card("Raijin Tanto")));
  fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 1/ }));
  expect(equip).toHaveBeenCalledTimes(2);
});

it("acts on the focused item with keys while a mouse is in use, not while typing", () => {
  setFinePointer(true);
  renderWorkspace();
  act(() => card("Raijin Tanto").focus());
  act(() => {
    fireEvent.keyDown(document, { key: "f" });
  });
  expect(setFavorite).toHaveBeenCalledWith("Raijin Tanto", true);
  act(() => {
    fireEvent.keyDown(document, { key: "e" });
  });
  expect(equip).toHaveBeenCalledTimes(1);
  expect(equip.mock.calls[0]?.[0]).toEqual(equipTanto);
  // "/" opens the search with the cursor in it.
  act(() => {
    fireEvent.keyDown(document, { key: "/" });
  });
  expect(document.activeElement).toBe(screen.getByRole("searchbox"));
  act(() => {
    fireEvent.keyDown(document, { key: "f" });
  });
  expect(setFavorite).toHaveBeenCalledTimes(1);
});

it("merges stacks with M and asks before selling with S", async () => {
  const stackOf = (id: string) => {
    const base = gear(id, "ITEM");
    const item = {
      ...base.item,
      canStack: true,
      stackSize: 10,
      itemType: "CONSUMABLE",
    };
    return { ...base, itemId: "pill", item: { ...item, id: "pill", cost: 1_000 } };
  };
  const stacks = [
    stackOf("Pill A"),
    stackOf("Pill B"),
  ] as unknown as UserItemWithRelations[];
  useRealInspector();
  renderWorkspace({ userItems: stacks });
  const press = (key: string) =>
    act(() => {
      fireEvent.keyDown(document, { key });
    });
  act(() => card("Pill A").focus());
  press("m");
  expect(merge.mock.calls).toEqual([[{ itemId: "pill" }]]);
  press("s");
  const sale = await screen.findByRole("dialog", { name: "Sell item?" });
  expect(within(sale).getByRole("button", { name: "Sell for 120 ryo" })).toBeDefined();
  expect(sell).not.toHaveBeenCalled();
});

const starButton = () =>
  screen.getByRole("button", { name: "Add to favorites" }) as HTMLButtonElement;

it("leaves a star alone while it is saving, however many are", () => {
  useRealInspector();
  vi.spyOn(favorite, "useFavoriteItem").mockReturnValue({
    setFavorite: setFavorite as never,
    pendingIds: [katana.id, tanto.id, pill.id],
  });
  const kunai = gear("Kunai", "HAND");
  renderWorkspace({ userItems: [katana, tanto, pill, kunai] });
  const pressF = (name: string) => {
    act(() => card(name).focus());
    act(() => {
      fireEvent.keyDown(document, { key: "f" });
    });
  };
  const tileStar = (name: string) =>
    screen.getByRole("button", { name: `Add ${name} to favorites` });
  expect(tileStar("Kunai").hasAttribute("disabled")).toBe(false);
  for (const name of ["Raijin Tanto", "Chakra Pill"]) {
    expect(tileStar(name).hasAttribute("disabled")).toBe(true);
    pressF(name);
    act(() => fireEvent.click(card(name)));
    expect(starButton().disabled).toBe(true);
    act(() => fireEvent.click(card(name)));
  }
  expect(setFavorite).not.toHaveBeenCalled();
  pressF("Kunai");
  expect(setFavorite).toHaveBeenCalledWith("Kunai", true);
});

it("ignores item keys on touch-only devices", () => {
  setFinePointer(false);
  renderWorkspace();
  act(() => card("Raijin Tanto").focus());
  act(() => {
    fireEvent.keyDown(document, { key: "f" });
  });
  expect(setFavorite).not.toHaveBeenCalled();
});

const itemPanel = () => document.querySelector<HTMLElement>("[data-items-panel]");
const repairRow = (place: string, toggle: React.ReactNode, onRepair = vi.fn()) => (
  <div>
    <button type="button" onClick={onRepair}>
      Repair all in {place}
    </button>
    {toggle}
  </div>
);

it("folds the character while a card is open and brings it back, leaving the backpack be", () => {
  renderWorkspace({ renderGearActions: (place, toggle) => repairRow(place, toggle) });
  const preview = characterPreview.CharacterPreview as Mock<
    typeof characterPreview.CharacterPreview
  >;
  const size = () => preview.mock.calls.at(-1)?.[0].bare;
  const backpack = screen.getByRole("region", { name: "Backpack" });
  const equipped = screen.getByRole("region", { name: "Equipped" });
  const figure = screen.getByRole("figure", { name: "Your gear" });
  expect(size()).toBe("large");
  act(() => fireEvent.click(card("Raijin Tanto")));
  // The same live character, small, over the card; the gear's actions stay above both.
  expect(size()).toBe("small");
  expect(screen.getByRole("figure", { name: "Your gear" }) === figure).toBe(true);
  expect(screen.getByText("Repair all in panel")).toBeDefined();
  expect(slotOf("HAND_2").className).toContain("ring-green-600");
  expect(slotOf("HEAD").className).not.toContain("ring-green-600");
  expect(
    equipped.compareDocumentPosition(itemPanel()!) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
  expect(backpack.contains(itemPanel())).toBe(false);
  // Gear leaves the card the pouch's room; an item for the pouch shows it.
  expect(screen.queryByRole("region", { name: "Battle pouch" })).toBeNull();
  act(() => fireEvent.click(card("Chakra Pill")));
  expect(screen.getByRole("region", { name: "Battle pouch" })).toBeDefined();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Back" })));
  expect(itemPanel()).toBeNull();
  expect(size()).toBe("large");
  expect(screen.getByRole("region", { name: "Battle pouch" })).toBeDefined();
});

it("unfolds the slot rail for an opened item and returns to it", () => {
  renderWorkspace({ renderGearActions: (place, toggle) => repairRow(place, toggle) });
  const press = (name: string) =>
    act(() => fireEvent.click(screen.getByRole("button", { name })));
  press("Hide character panel");
  expect(screen.getByText("Repair all in row")).toBeDefined();
  act(() => fireEvent.click(card("Raijin Tanto")));
  expect(screen.getByRole("figure", { name: "Your gear" })).toBeDefined();
  expect(screen.getByText("Repair all in panel")).toBeDefined();
  expect(itemPanel()).not.toBeNull();
  press("Back");
  expect(screen.queryByRole("figure")).toBeNull();
  expect(screen.getByText("Repair all in row")).toBeDefined();
  // Hiding the folded character closes its card too.
  press("Show character panel");
  act(() => fireEvent.click(card("Raijin Tanto")));
  press("Hide character panel");
  expect(itemPanel()).toBeNull();
  expect(screen.queryByRole("figure")).toBeNull();
});

const slotList = (name: string) =>
  screen.queryByRole("region", { name: `Change ${name}` });

it("lists a slot in the backpack's place beside the whole character", () => {
  renderWorkspace();
  const backpack = screen.getByRole("region", { name: "Backpack" });
  const grid = screen.getByRole("list", { name: "Backpack items" });
  act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
  act(() => {
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "tanto" } });
  });
  // Worn, empty and pouch slots alike; another slot takes the list over.
  for (const [slot, name] of [
    ["HAND_1", "Hand 1"],
    ["HEAD", "Head"],
    ["ITEM_2", "Pouch 2"],
  ] as const) {
    openChange(slot);
    expect(backpack.contains(slotList(name))).toBe(true);
    expect(slotOf(slot).getAttribute("aria-current")).toBe("true");
    expect(screen.getByRole("region", { name: "Battle pouch" })).toBeDefined();
  }
  expect(backpack.className).toContain("invisible");
  // The same slot brings back the very same list, still searched.
  openChange("ITEM_2");
  expect(itemPanel()).toBeNull();
  expect(backpack.className).not.toContain("invisible");
  expect(screen.getByRole("list", { name: "Backpack items" }) === grid).toBe(true);
  expect((screen.getByRole("searchbox") as HTMLInputElement).value).toBe("tanto");
});

it("opens a listed item's card on the left and keeps the list, back and forth", async () => {
  renderWorkspace();
  const equipped = screen.getByRole("region", { name: "Equipped" });
  const row = () => screen.getByRole("button", { name: "Details of Raijin Tanto" });
  const inspecting = () =>
    screen.queryByRole("region", { name: "Inspecting Raijin Tanto" });
  act(() => slotOf("HAND_1").focus());
  openChange("HAND_1");
  act(() => fireEvent.click(row()));
  expect(slotList("Hand 1")).not.toBeNull();
  expect(slotList("Hand 1")?.contains(inspecting())).toBe(false);
  expect(equipped.parentElement?.contains(inspecting())).toBe(true);
  expect(row().getAttribute("aria-current")).toBe("true");
  // Its other hand moves card and list together.
  act(() => fireEvent.click(slotOf("HAND_2")));
  expect(slotList("Hand 2")).not.toBeNull();
  expect(inspecting()).not.toBeNull();
  // Closing the card leaves the list, with the focus on the row it came from.
  act(() => fireEvent.click(screen.getByRole("button", { name: "Back" })));
  expect(inspecting()).toBeNull();
  expect(slotList("Hand 2")).not.toBeNull();
  expect(row().getAttribute("aria-current")).toBeNull();
  expect(document.activeElement === row()).toBe(true);
  // Closing the list takes the card along and returns to the slot.
  act(() => fireEvent.click(row()));
  act(() => fireEvent.keyDown(row(), { key: "Escape" }));
  expect(itemPanel()).toBeNull();
  await waitFor(() =>
    expect(document.activeElement?.getAttribute("data-slot")).toBe("HAND_1"),
  );
});

it("returns to the list when a listed item leaves, and to the backpack once it is worn", () => {
  useRealInspector();
  const { rerender } = renderWorkspace();
  openChange("HAND_1");
  act(() =>
    fireEvent.click(screen.getByRole("button", { name: "Details of Raijin Tanto" })),
  );
  fireEvent.click(screen.getByRole("button", { name: /^Equip in Hand 1/ }));
  act(() => equip.mock.calls[0]?.[1]?.onSettled?.());
  expect(itemPanel()).toBeNull();
  openChange("HAND_1");
  act(() =>
    fireEvent.click(screen.getByRole("button", { name: "Details of Raijin Tanto" })),
  );
  rerender({ userItems: [katana], bagItems: [] });
  expect(slotList("Hand 1")).not.toBeNull();
  expect(screen.queryByRole("region", { name: "Raijin Tanto" })).toBeNull();
});

it("keeps the slot rail while a slot is listed", () => {
  renderWorkspace({ renderGearActions: (place, toggle) => repairRow(place, toggle) });
  act(() =>
    fireEvent.click(screen.getByRole("button", { name: "Hide character panel" })),
  );
  openChange("ITEM_1");
  expect(slotList("Pouch 1")).not.toBeNull();
  expect(screen.queryByRole("figure")).toBeNull();
  expect(screen.getByText("Repair all in row")).toBeDefined();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close Change item" })));
  expect(slotList("Pouch 1")).toBeNull();
  expect(screen.queryByRole("figure")).toBeNull();
});

it("keeps the opened tile pressed and closes its card from the same tile", async () => {
  renderWorkspace();
  const tile = card("Raijin Tanto");
  const pressed = () => tile.getAttribute("aria-pressed");
  expect(pressed()).toBe("false");
  act(() => tile.focus());
  act(() => fireEvent.click(tile));
  expect(pressed()).toBe("true");
  expect(tile.textContent).not.toContain("Open");
  // The others step back.
  expect(card("Chakra Pill").closest("li")?.className).toContain("opacity-70");
  expect(tile.closest("li")?.className).not.toContain("opacity-70");
  act(() => fireEvent.click(tile));
  expect(pressed()).toBe("false");
  expect(itemPanel()).toBeNull();
  expect(card("Chakra Pill").closest("li")?.className).not.toContain("opacity-70");
  await waitFor(() => expect(document.activeElement === tile).toBe(true));
});

it("picks the card's slot on the figure, and E fills the slot its button names", () => {
  useRealInspector();
  renderWorkspace();
  act(() => fireEvent.click(card("Raijin Tanto")));
  const main = () => document.querySelector('[data-card-action="equip"]');
  expect(main()?.textContent).toContain("Equip in Hand 1");
  expect(slotOf("HAND_1").getAttribute("aria-current")).toBe("true");
  act(() => slotOf("HAND_2").focus());
  act(() => fireEvent.click(slotOf("HAND_2")));
  expect(main()?.textContent).toContain("Equip in Hand 2");
  expect(slotOf("HAND_2").getAttribute("aria-current")).toBe("true");
  // Only the slot changed, so focus stays where the player is.
  expect(document.activeElement === slotOf("HAND_2")).toBe(true);
  act(() => {
    fireEvent.keyDown(document, { key: "e" });
  });
  expect(equip.mock.calls[0]?.[0]).toEqual({ ...equipTanto, slot: "HAND_2" });
});

it.each<[string, UserItemWithRelations[], object]>([
  ["a full pair of hands", [katana, gear("Axe", "HAND", "HAND_2")], { slot: "HAND_1" }],
  ["a free hand", [katana], {}],
  ["a taken single slot", [gear("Hood", "HEAD", "HEAD")], { slot: "HEAD" }],
])("fills with E on a tile the slot its card would, given %s", (_, worn, slot) => {
  const item = worn[0]?.item.slot === "HEAD" ? gear("Mask", "HEAD") : tanto;
  renderWorkspace({ userItems: [...worn, item] });
  act(() => card(item.item.name).focus());
  act(() => void fireEvent.keyDown(document, { key: "e" }));
  expect(equip.mock.calls.map(([input]) => input)).toEqual([
    { userItemId: item.id, expectedEquipped: "NONE", ...slot },
  ]);
});

it("takes only the star's key and the search on tiles while selecting", () => {
  renderWorkspace({ home: homeOf() });
  act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
  const press = (key: string) => act(() => void fireEvent.keyDown(document, { key }));
  act(() => card("Raijin Tanto").focus());
  for (const key of ["e", "s", "t", "m"]) press(key);
  act(() => slotOf("HAND_1").focus());
  for (const key of ["u", "c", "h"]) press(key);
  expect(equip).not.toHaveBeenCalled();
  expect(homeMove.useHomeStorageMove({}).moveItems).not.toHaveBeenCalled();
  expect(itemPanel()).toBeNull();
  act(() => card("Raijin Tanto").focus());
  press("f");
  expect(setFavorite.mock.calls).toEqual([["Raijin Tanto", true]]);
  press("/");
  expect(document.activeElement === screen.getByRole("searchbox")).toBe(true);
});

/** Home storage in reach, with nothing in it. */
const homeOf = (): NonNullable<Parameters<typeof ItemsWorkspace>[0]["home"]> => ({
  place: "backpack",
  onPlaceChange: () => {},
  bucket: "all",
  items: [],
  count: 0,
  capacity: 15,
  bagTabs: null,
  blockReason: () => null,
  planMove: (userItemIds) => ({ userItemIds }),
});

const typed = (ui: UserItemWithRelations, fields: object) => ({
  ...ui,
  item: { ...ui.item, maxEquips: 2, ...fields },
});

it.each([
  [
    "a second accessory",
    typed(gear("Old Ring", "HAND", "HAND_2"), { itemType: "ACCESSORY" }),
    typed(gear("New Ring", "HAND"), { itemType: "ACCESSORY" }),
    "Unequip Old Ring first",
  ],
  [
    "a second bloodline item",
    typed(gear("Old Eye", "HEAD", "HEAD"), { bloodlineId: "lava" }),
    typed(gear("New Eye", "HAND"), { bloodlineId: "lava" }),
    "You can only equip one item with a bloodline requirement",
  ],
  [
    "a second armor in the hands",
    typed(gear("Old Shield", "HAND", "HAND_2"), { itemType: "ARMOR" }),
    typed(gear("New Shield", "HAND"), { itemType: "ARMOR" }),
    "You can only equip one armor item in your hand slots",
  ],
])("offers %s nowhere and says why", (_, worn, item, reason) => {
  useRealInspector();
  renderWorkspace({
    userItems: [worn, item],
    userData: { ...(player as object), bloodlineId: "lava" } as never,
  });
  const { name } = item.item;
  // Its card, with no green slot beside it.
  act(() => fireEvent.click(card(name)));
  const main = document.querySelector<HTMLButtonElement>('[data-card-action="equip"]');
  expect(main?.disabled).toBe(true);
  expect(screen.getByRole("region", { name }).textContent).toContain(reason);
  // A slot that cannot take the item opens its own list instead.
  act(() => fireEvent.click(slotOf("HAND_1")));
  const row = screen.getByRole("button", { name: `Equip ${name}` });
  expect((row as HTMLButtonElement).disabled).toBe(true);
  expect(row.closest("li")?.textContent).toContain(reason);
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close Change item" })));
  act(() => void fireEvent.contextMenu(card(name)));
  const entry = screen.getByRole("menuitem", { name: /^Hand 1/ });
  expect(entry.getAttribute("title")).toBe(reason);
  expect(entry.getAttribute("aria-disabled")).toBe("true");
  act(() => void fireEvent.keyDown(entry, { key: "Escape" }));
  act(() => {
    fireEvent.dragStart(card(name), {
      dataTransfer: { setData: vi.fn(), effectAllowed: "" },
    });
  });
  expect(slotOf("HAND_1").className).toContain("opacity-40");
});

const never = (ui: UserItemWithRelations, fields: object = {}) =>
  typed(ui, { maxEquips: 0, ...fields });

it("offers an item that is never equipped for no place, yet to use", () => {
  useRealInspector();
  const scroll = never(gear("Old Scroll", "ITEM"), {
    itemType: "CONSUMABLE",
    effects: [{ type: "noncombatconsumereward" }],
  });
  const full = [1, 2, 3, 4, 5, 6].map((place) =>
    gear(`Pill ${place}`, "ITEM", `ITEM_${place}` as ItemSlot),
  );
  renderWorkspace({ userItems: [scroll, ...full] });
  act(() => card("Old Scroll").focus());
  pressKey("e");
  expect(equip).not.toHaveBeenCalled();
  act(() => fireEvent.click(card("Old Scroll")));
  const action = (name: string) =>
    document.querySelector<HTMLButtonElement>(`[data-card-action="${name}"]`);
  expect(action("equip")).toBeNull();
  expect(action("consume")?.disabled).toBe(false);
  expect(screen.getByRole("region", { name: "Old Scroll" }).textContent).not.toMatch(
    /pouch/i,
  );
  // The small board beside the card shows the pouch only for what goes in it.
  expect(slotOf("ITEM_1")).toBeNull();
  act(() => fireEvent.click(card("Old Scroll")));
  act(() => fireEvent.click(slotOf("ITEM_1")));
  expect(screen.getByRole("region", { name: "Change Pouch 1" })).toBeDefined();
  expect(screen.queryByRole("button", { name: "Equip Old Scroll" })).toBeNull();
});

it("takes off or changes hands with a worn weapon that is never equipped anew", () => {
  useRealInspector();
  const relic = never(gear("Relic", "HAND", "HAND_1"));
  renderWorkspace({ userItems: [relic, tanto] });
  act(() => fireEvent.click(slotOf("HAND_2")));
  act(() => fireEvent.click(screen.getByRole("button", { name: "Equip Relic" })));
  act(() => fireEvent.click(screen.getByRole("button", { name: "Details of Relic" })));
  const main = document.querySelector<HTMLButtonElement>('[data-card-action="equip"]');
  expect(main?.textContent).toContain("Equip in Hand 2");
  expect(main?.disabled).toBe(false);
  const off = document.querySelector<HTMLButtonElement>('[data-card-action="unequip"]');
  act(() => off?.click());
  expect(equipped()[0]).toEqual({
    userItemId: "Relic",
    expectedEquipped: "HAND_1",
    slot: "HAND_2",
  });
  expect(off?.disabled).toBe(false);
});

it("counts neither the moved item nor a change of hands as a second one", () => {
  useRealInspector();
  const bomb = typed(gear("Bomb", "ITEM", "ITEM_1"), { itemType: "CONSUMABLE" });
  const shield = typed(gear("Shield", "HAND", "HAND_1"), { itemType: "ARMOR" });
  renderWorkspace({ userItems: [bomb, shield] });
  const canMove = (slot: ItemSlot, name: string) => {
    act(() => fireEvent.click(slotOf(slot)));
    const button = screen.getByRole("button", { name: `Equip ${name}` });
    return !(button as HTMLButtonElement).disabled;
  };
  expect(canMove("ITEM_3", "Bomb")).toBe(true);
  expect(canMove("HAND_2", "Shield")).toBe(true);
});

const accessory = (id: string, equipped: ItemSlot = "NONE") =>
  typed(gear(id, "ITEM", equipped), { itemType: "ACCESSORY" });
const pouchItem = (place: number) =>
  typed(gear(`Pill ${place}`, "ITEM", `ITEM_${place}` as ItemSlot), {
    itemType: "CONSUMABLE",
  });
const nameOf = (slot: ItemSlot) => slotOf(slot).getAttribute("aria-label");

it("keeps the accessory's place and the pouch in order when the accessory comes off", () => {
  const worn = [1, 3, 5].map(pouchItem);
  const { rerender } = renderWorkspace({
    userItems: [...worn, accessory("Moon Ring", "ITEM_4")],
  });
  openChange("ITEM_4");
  expect(slotList("Accessory")).not.toBeNull();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Unequip" })));
  expect(equipped()).toEqual([
    { userItemId: "Moon Ring", expectedEquipped: "ITEM_4", slot: "ITEM_4" },
  ]);
  answerEquip();
  rerender({ userItems: [...worn, accessory("Moon Ring")] });
  // Another ITEM slot is free too, yet the list and every tile stay what they were.
  expect(slotList("Accessory")).not.toBeNull();
  expect(nameOf("ITEM_4")).toBe("Accessory slot, empty");
  expect(nameOf("ITEM_5")).toBe("Pouch 4: Pill 5");
  // A pouch place that empties does not become the accessory's either.
  rerender({ userItems: [pouchItem(3), pouchItem(5), accessory("Moon Ring")] });
  expect(nameOf("ITEM_1")).toBe("Pouch 1 slot, empty");
});

it("equips into a saved accessory look's free slot when reopening Items", () => {
  const ring = accessory("Moon Ring");
  const look = accessory("Sun Ring");
  cosmeticState.wardrobe.data.slots = [
    {
      userId: "user-1",
      slot: "ITEM_4",
      itemId: look.itemId,
      variantId: null,
      item: look.item,
      variant: null,
    },
  ];
  renderWorkspace({ userItems: [...[1, 3, 5].map(pouchItem), ring] });
  expect(nameOf("ITEM_4")).toBe("Accessory slot, empty");
  openChange("ITEM_4");
  act(() => fireEvent.click(screen.getByRole("button", { name: "Equip Moon Ring" })));
  expect(equipped()[0]).toMatchObject({ userItemId: "Moon Ring", slot: "ITEM_4" });
});

it("equips from the accessory's list and with E into the slot shown for it", () => {
  const ring = accessory("Moon Ring");
  renderWorkspace({ userItems: [pouchItem(1), ring, pill] });
  openChange("ITEM_6");
  const list = within(slotList("Accessory")!);
  expect(list.queryByRole("button", { name: "Equip Chakra Pill" })).toBeNull();
  act(() => fireEvent.click(list.getByRole("button", { name: "Equip Moon Ring" })));
  const equipRing = {
    userItemId: "Moon Ring",
    expectedEquipped: "NONE",
    slot: "ITEM_6",
    expectsEmptySlot: true,
  };
  expect(equipped()).toEqual([equipRing]);
  act(() => equip.mock.calls[0]?.[1]?.onSettled?.());
  openChange("ITEM_3");
  const pouch = within(slotList("Pouch 3")!);
  expect(pouch.queryByRole("button", { name: "Equip Moon Ring" })).toBeNull();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close Change item" })));
  act(() => card("Moon Ring").focus());
  pressKey("e");
  expect(equipped()[1]).toEqual(equipRing);
  act(() => equip.mock.calls[1]?.[1]?.onSettled?.());
  act(() => card("Chakra Pill").focus());
  pressKey("e");
  expect(equipped()[2]).toMatchObject({
    userItemId: "Chakra Pill",
    slot: "ITEM_5",
    expectsEmptySlot: true,
  });
});

it("drags an accessory only to its place and a pouch item only to the pouch", () => {
  renderWorkspace({ userItems: [pouchItem(1), accessory("Moon Ring"), pill] });
  const isLit = (slot: ItemSlot) => slotOf(slot).className.includes("ring-green-600");
  const drag = (name: string) =>
    act(() => {
      fireEvent.dragStart(card(name), {
        dataTransfer: { setData: vi.fn(), effectAllowed: "" },
      });
    });
  drag("Moon Ring");
  expect([isLit("ITEM_1"), isLit("ITEM_6"), isLit("ITEM_3")]).toEqual([
    false,
    true,
    false,
  ]);
  act(() => void fireEvent.dragEnd(card("Moon Ring")));
  drag("Chakra Pill");
  expect([isLit("ITEM_1"), isLit("ITEM_6"), isLit("ITEM_3")]).toEqual([
    true,
    false,
    true,
  ]);
});

const sixPills = [1, 2, 3, 4, 5, 6].map(pouchItem);
/** Everything the six wear but the third, whose potion is back in the bag. */
const withoutThird = sixPills.map((ui) =>
  ui.id === "Pill 3" ? { ...ui, equipped: "NONE" as const } : ui,
);
const inThird = (id: string) => (ui: UserItemWithRelations) =>
  ui.id === id ? { ...ui, equipped: "ITEM_3" as const } : ui;

it("keeps six pouch places and the open list when one of six other items comes off", () => {
  const ring = accessory("Moon Ring");
  const { rerender } = renderWorkspace({ userItems: [...sixPills, ring] });
  openChange("ITEM_3");
  unequipListed();
  const free = [...withoutThird, ring];
  rerender({ userItems: free });
  const list = () => within(slotList("Pouch 3")!);
  expect(nameOf("ITEM_3")).toBe("Pouch 3 slot, empty");
  expect(nameOf("ITEM_6")).toBe("Pouch 6: Pill 6");
  // Both kinds go in the free place, each with the shown slot.
  for (const name of ["Pill 3", "Moon Ring"]) {
    act(() => fireEvent.click(list().getByRole("button", { name: `Equip ${name}` })));
    expect(equipped().at(-1)).toMatchObject({ userItemId: name, slot: "ITEM_3" });
    answerEquip(false);
  }
  rerender({ userItems: free.map(inThird("Pill 3")) });
  expect(nameOf("ITEM_3")).toBe("Pouch 3: Pill 3");
  rerender({ userItems: free });
  // The accessory makes the place its own and shows first.
  rerender({ userItems: free.map(inThird("Moon Ring")) });
  expect(nameOf("ITEM_3")).toBe("Accessory: Moon Ring");
  expect(nameOf("ITEM_6")).toBe("Pouch 5: Pill 6");
});

/** The server's answer to the last equip: it goes on, or it refuses. */
const answerEquip = (isAccepted = true) => {
  const [input, options] = equip.mock.calls.at(-1)!;
  act(() => {
    if (isAccepted) prepareGearChange(input)();
    options?.onSettled?.();
  });
};
const onLoadout = (itemLoadout: string) =>
  ({ ...(player as object), itemLoadout }) as never;
/** Presses Unequip in the open list and lets the server answer. */
const unequipListed = (isAccepted = true) => {
  act(() => fireEvent.click(screen.getByRole("button", { name: "Unequip" })));
  answerEquip(isAccepted);
};
/** The first potions of the six still worn, the others in the bag. */
const firstPills = (count: number) =>
  sixPills.map((ui, index) =>
    index < count ? ui : { ...ui, equipped: "NONE" as const },
  );

it("follows fresh gear after opening on cached gear", () => {
  const { rerender } = renderWorkspace({ userItems: sixPills });
  rerender({ userItems: withoutThird });
  expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
  rerender({ userItems: [accessory("Moon Ring", "ITEM_2")] });
  expect(nameOf("ITEM_2")).toBe("Accessory: Moon Ring");
});

it.each(["the plain list", "a list beside a card"])(
  "closes %s of a pouch place with a loadout switch, whose gear comes later",
  (kind) => {
    const { rerender } = renderWorkspace({
      userItems: [...sixPills, pill],
      userData: onLoadout("one"),
    });
    openChange("ITEM_3");
    const hasCard = kind !== "the plain list";
    if (hasCard)
      act(() =>
        fireEvent.click(screen.getByRole("button", { name: "Details of Chakra Pill" })),
      );
    rerender({ userItems: [...sixPills, pill], userData: onLoadout("two") });
    rerender({ userItems: [...withoutThird, pill], userData: onLoadout("two") });
    expect(slotList("Pouch 3")).toBeNull();
    expect(slotList("Accessory")).toBeNull();
    expect(!!itemPanel()).toBe(hasCard);
    expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
    // Going back does not bring the list back.
    rerender({ userItems: [...sixPills, pill], userData: onLoadout("one") });
    expect(slotList("Pouch 3")).toBeNull();
  },
);

it("keeps six pouch places when a potion leaves by its card, for this loadout alone", () => {
  useRealInspector();
  const { rerender } = renderWorkspace({
    userItems: sixPills,
    userData: onLoadout("one"),
  });
  rerender({ userData: onLoadout("two") });
  openChange("ITEM_3");
  act(() => fireEvent.click(screen.getByRole("button", { name: "Details of Pill 3" })));
  act(() => prepareCardChange({ userItemId: "Pill 3" })());
  const left = sixPills.filter((ui) => ui.id !== "Pill 3");
  rerender({ userItems: left, userData: onLoadout("two") });
  expect(slotList("Pouch 3")).not.toBeNull();
  expect(nameOf("ITEM_3")).toBe("Pouch 3 slot, empty");
  expect(nameOf("ITEM_6")).toBe("Pouch 6: Pill 6");
  // Another loadout with the same gear, and this one again.
  for (const loadout of ["one", "two"]) {
    rerender({ userItems: left, userData: onLoadout(loadout) });
    expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
  }
});

it("closes a pouch list when Auto equip puts an accessory in its slot", () => {
  const ring = accessory("Moon Ring");
  const free = [...withoutThird, ring];
  const { rerender } = renderWorkspace({ userItems: [...sixPills, ring] });
  openChange("ITEM_3");
  unequipListed();
  rerender({ userItems: free });
  expect(slotList("Pouch 3")).not.toBeNull();
  rerender({ userItems: free.map(inThird("Moon Ring")) });
  expect(nameOf("ITEM_3")).toBe("Accessory: Moon Ring");
  expect(itemPanel()).toBeNull();
});

it("closes the list of an accessory equipped from it once its slot is pouch again", () => {
  const ring = accessory("Moon Ring");
  const { rerender } = renderWorkspace({ userItems: [...sixPills, ring] });
  openChange("ITEM_3");
  act(() => fireEvent.click(screen.getByRole("button", { name: "Equip Moon Ring" })));
  answerEquip();
  rerender({ userItems: [...withoutThird, ring].map(inThird("Moon Ring")) });
  expect(slotList("Accessory")).not.toBeNull();
  // Everything unequipped puts the accessory place elsewhere.
  rerender({ userItems: [...firstPills(0), ring] });
  expect(nameOf("ITEM_3")).toBe("Pouch 3 slot, empty");
  expect(itemPanel()).toBeNull();
});

it("remembers an unequip only for the loadout it was sent in", () => {
  const { rerender } = renderWorkspace({
    userItems: sixPills,
    userData: onLoadout("one"),
  });
  openChange("ITEM_3");
  act(() => fireEvent.click(screen.getByRole("button", { name: "Unequip" })));
  const accept = prepareGearChange(equip.mock.calls.at(-1)![0]);
  rerender({ userData: onLoadout("two") });
  act(() => accept());
  rerender({ userItems: withoutThird, userData: onLoadout("two") });
  expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
});

it("remembers nothing when a loose item is sold beside six worn ones", () => {
  useRealInspector();
  const { rerender } = renderWorkspace({ userItems: [...sixPills, pill] });
  act(() => fireEvent.click(card("Chakra Pill")));
  act(() => prepareCardChange({ userItemId: "Chakra Pill" })());
  rerender({ userItems: withoutThird });
  expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
});

it.each(["shown", "hidden"])(
  "leaves focus and scroll alone when a loadout switch closes the list beside a card, character %s",
  (character) => {
    const scrollIntoView = vi.fn();
    const restoreScroll = swapProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      scrollIntoView,
    );
    try {
      const { rerender } = renderWorkspace({
        userItems: [...sixPills, pill],
        userData: onLoadout("one"),
        renderGearActions: (_place, toggle) => (
          <>
            <button type="button">Loadout</button>
            {toggle}
          </>
        ),
      });
      if (character === "hidden")
        act(() =>
          fireEvent.click(screen.getByRole("button", { name: "Hide character panel" })),
        );
      openChange("ITEM_3");
      act(() =>
        fireEvent.click(screen.getByRole("button", { name: "Details of Chakra Pill" })),
      );
      const loadout = screen.getByRole("button", { name: "Loadout" });
      act(() => loadout.focus());
      scrollIntoView.mockClear();
      rerender({ userData: onLoadout("two") });
      expect(slotList("Pouch 3")).toBeNull();
      expect(
        screen.getByRole("region", { name: "Inspecting Chakra Pill" }),
      ).toBeDefined();
      expect(document.activeElement === loadout).toBe(true);
      expect(scrollIntoView).not.toHaveBeenCalled();
    } finally {
      restoreScroll();
    }
  },
);

it("has an accessory place again once everything is unequipped, down from any number", () => {
  const { rerender } = renderWorkspace({ userItems: sixPills });
  for (const left of [5, 4, 3, 2, 1]) {
    openChange(`ITEM_${left + 1}` as ItemSlot);
    unequipListed();
    rerender({ userItems: firstPills(left) });
    act(() =>
      fireEvent.click(screen.getByRole("button", { name: "Close Change item" })),
    );
  }
  expect(nameOf("ITEM_6")).toBe("Pouch 6 slot, empty");
  rerender({ userItems: firstPills(0) });
  expect(nameOf("ITEM_6")).toBe("Accessory slot, empty");
  // And keeps it with the next potion.
  rerender({ userItems: firstPills(1) });
  expect(nameOf("ITEM_6")).toBe("Accessory slot, empty");
});

it("forgets an unequip the server refused", () => {
  const { rerender } = renderWorkspace({ userItems: sixPills });
  openChange("ITEM_3");
  unequipListed(false);
  expect(slotList("Pouch 3")).not.toBeNull();
  expect(nameOf("ITEM_3")).toBe("Pouch 3: Pill 3");
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close Change item" })));
  // Gear changed elsewhere is laid out as on opening the page.
  rerender({ userItems: withoutThird });
  expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
});

it("closes a pouch list rather than turning it into the accessory's", () => {
  const { rerender } = renderWorkspace({ userItems: sixPills });
  openChange("ITEM_3");
  rerender({ userItems: withoutThird });
  expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
  expect(itemPanel()).toBeNull();
});

it("keeps the list of a slot an accessory was put in when that comes off again", () => {
  const ring = accessory("Moon Ring");
  const free = [...withoutThird, ring];
  const { rerender } = renderWorkspace({ userItems: [...sixPills, ring] });
  openChange("ITEM_3");
  unequipListed();
  rerender({ userItems: free });
  act(() => fireEvent.click(screen.getByRole("button", { name: "Equip Moon Ring" })));
  answerEquip();
  rerender({ userItems: free.map(inThird("Moon Ring")) });
  expect(slotList("Accessory")).not.toBeNull();
  unequipListed();
  rerender({ userItems: free });
  expect(slotList("Accessory")).not.toBeNull();
  expect(nameOf("ITEM_3")).toBe("Accessory slot, empty");
});

it("keeps a pouch list when its potion is sent to the empty accessory place", () => {
  const five = sixPills.filter((ui) => ui.id !== "Pill 3");
  renderWorkspace({ userItems: [...five, pill, accessory("Moon Ring")] });
  openChange("ITEM_2");
  act(() =>
    fireEvent.click(screen.getByRole("button", { name: "Details of Chakra Pill" })),
  );
  act(() => fireEvent.click(slotOf("ITEM_3")));
  expect(slotList("Pouch 2")).not.toBeNull();
  expect(slotOf("ITEM_3").getAttribute("aria-current")).toBe("true");
  // The listed slot is also a target while the card points elsewhere.
  act(() => fireEvent.click(slotOf("ITEM_2")));
  expect(slotList("Pouch 2")).not.toBeNull();
  expect(slotOf("ITEM_2").getAttribute("aria-current")).toBe("true");
  // Another pouch place still takes the list along.
  act(() => fireEvent.click(slotOf("ITEM_4")));
  expect(slotList("Pouch 3")).not.toBeNull();
});

it("lets the player pick what an accessory replaces among six other items", () => {
  useRealInspector();
  const full = [1, 2, 3, 4, 5, 6].map(pouchItem);
  renderWorkspace({ userItems: [...full, accessory("Moon Ring")] });
  expect(document.querySelector("[aria-label^=Accessory]")).toBeNull();
  expect(nameOf("ITEM_6")).toBe("Pouch 6: Pill 6");
  act(() => fireEvent.click(card("Moon Ring")));
  expect(screen.getByText(/Pick the slot this should replace/)).toBeDefined();
  act(() => fireEvent.click(slotOf("ITEM_3")));
  act(() => document.querySelector<HTMLElement>('[data-card-action="equip"]')?.click());
  expect(equipped()).toEqual([
    { userItemId: "Moon Ring", expectedEquipped: "NONE", slot: "ITEM_3" },
  ]);
});

it("returns the focus to a cosmetic's tile after inspecting it from its menu", async () => {
  cosmeticState.wardrobe.data.owned = [
    { item: { ...gear("Fox Ears", "HEAD").item, variants: [] } },
  ] as never;
  renderWorkspace();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Look" })));
  act(() => void fireEvent.contextMenu(card("Fox Ears")));
  const inspect = screen.getByRole("menuitem", { name: "Inspect" });
  act(() => inspect.focus());
  act(() => void fireEvent.keyDown(inspect, { key: "Enter" }));
  const close = await screen.findByRole("button", { name: "Close cosmetic" });
  act(() => close.focus());
  act(() => fireEvent.click(close));
  await waitFor(() => expect(document.activeElement === card("Fox Ears")).toBe(true));
});

it("sends E to the open card while focus rests on the worn slot picked for it", () => {
  useRealInspector();
  renderWorkspace();
  act(() => fireEvent.click(card("Raijin Tanto")));
  act(() => slotOf("HAND_1").focus());
  act(() => fireEvent.click(slotOf("HAND_1")));
  act(() => {
    fireEvent.keyDown(document, { key: "e" });
  });
  expect(equip.mock.calls[0]?.[0]).toEqual({ ...equipTanto, slot: "HAND_1" });
});

/** A mouse whose tile under it changes by moving it, or by the page moving below it. */
const mouse = () => {
  let under: Element = document.body;
  let screenX = 0;
  const query = document.querySelectorAll.bind(document);
  const hovered = () => {
    const path: Element[] = [];
    for (let at: Element | null = under; at; at = at.parentElement) path.unshift(at);
    return path;
  };
  vi.spyOn(Document.prototype, "querySelectorAll").mockImplementation(((
    selector: string,
  ) => (selector === ":hover" ? hovered() : query(selector))) as never);
  // Browsers report the pointer again whenever the page moved below it.
  const report = () => fireEvent.pointerMove(under, { screenX, screenY: 10 });
  const moveTo = (element: Element) => {
    under = element;
    screenX += 5;
    report();
  };
  moveTo(document.body);
  return {
    moveTo,
    pageSlides: (element: Element) => {
      under = element;
      report();
    },
    wheelTo: (element: Element) => {
      fireEvent.wheel(under);
      under = element;
      report();
    },
  };
};
const pressKey = (key: string) => act(() => void fireEvent.keyDown(document, { key }));
/** The Tab key, which browsers answer by moving the focus. */
const tabTo = (element: HTMLElement) => {
  pressKey("Tab");
  act(() => element.focus());
};

const favorited = () => setFavorite.mock.calls.map(([id]) => id);
const equipped = () => equip.mock.calls.map(([input]) => input);
const closeCard = async (name: string) => {
  act(() => fireEvent.click(screen.getByRole("button", { name: "Back" })));
  // The card's tile has the focus again once the card is closed.
  await waitFor(() => expect(document.activeElement === card(name)).toBe(true));
};

it.each<[string, (pointer: ReturnType<typeof mouse>) => void]>([
  ["the page slides", (pointer) => pointer.pageSlides(card("Chakra Pill"))],
  [
    "the page slides and the mouse moves a little",
    (pointer) => {
      pointer.pageSlides(card("Chakra Pill"));
      pointer.moveTo(card("Chakra Pill"));
    },
  ],
  ["the wheel turns", (pointer) => pointer.wheelTo(card("Chakra Pill"))],
  ["Tab reaches another tile", () => tabTo(card("Chakra Pill"))],
  [
    "the mouse is on the worn slot picked for it",
    (pointer) => {
      pointer.moveTo(slotOf("HAND_2"));
      act(() => fireEvent.click(slotOf("HAND_2")));
      pointer.moveTo(slotOf("HAND_1"));
      act(() => fireEvent.click(slotOf("HAND_1")));
    },
  ],
])("keeps every key on the opened card when %s", (_, happen) => {
  useRealInspector();
  renderWorkspace();
  const pointer = mouse();
  pointer.moveTo(card("Raijin Tanto"));
  act(() => fireEvent.click(card("Raijin Tanto")));
  happen(pointer);
  // Only worn gear comes off, and the card's item is not worn.
  pressKey("u");
  pressKey("f");
  pressKey("e");
  expect(favorited()).toEqual([tanto.id]);
  expect(equipped()).toEqual([{ ...equipTanto, slot: "HAND_1" }]);
});

it("keeps the keys on a card opened by keyboard over a tile the mouse rests on", () => {
  renderWorkspace();
  const pointer = mouse();
  pointer.moveTo(card("Chakra Pill"));
  act(() => card("Raijin Tanto").focus());
  act(() => fireEvent.click(card("Raijin Tanto")));
  pressKey("f");
  expect(favorited()).toEqual([tanto.id]);
});

/** The page with the real loadout dropdown, its closed trigger focused. */
const renderWithLoadouts = () => {
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(((
    select: (user: { itemLoadout: string }) => unknown,
  ) => ({ data: select({ itemLoadout: "l1" }) })) as never);
  const switchLoadout = vi.fn();
  const names = ["PvP", "Farming", "Elite", "Tank", "/ Spare"];
  const loadouts = names.map((name, index) => ({ id: `l${index + 1}`, name }));
  renderWorkspace({
    renderGearActions: () => (
      <LoadoutSelector
        variant="dropdown"
        config={{
          query: { data: loadouts, isFetching: false },
          selectMutation: { mutate: switchLoadout, isPending: false },
          maxLoadoutsFn: () => loadouts.length,
          getSelectedId: (user) => user.itemLoadout,
        }}
      />
    ),
  });
  const trigger = screen.getByRole("combobox", { name: "Loadout" });
  act(() => trigger.focus());
  const press = (key: string, init: object = {}) =>
    act(() => void fireEvent.keyDown(trigger, { key, ...init }));
  return { switchLoadout, trigger, press };
};

it("acts on the pointed item alone while the closed loadout dropdown has the focus", () => {
  const { switchLoadout, press } = renderWithLoadouts();
  mouse().moveTo(card("Raijin Tanto"));
  press("f");
  expect(favorited()).toEqual([tanto.id]);
  // Keys that do nothing here, and held ones, switch no loadout either.
  press("t");
  press("f", { repeat: true });
  expect(favorited()).toEqual([tanto.id]);
  expect(switchLoadout).not.toHaveBeenCalled();
});

it("switches no loadout with an item key that points at nothing", () => {
  const { switchLoadout, press } = renderWithLoadouts();
  for (const key of ["f", "F", "e", "t", "/"]) press(key);
  expect(favorited()).toEqual([]);
  expect(switchLoadout).not.toHaveBeenCalled();
});

it("leaves the loadout dropdown its other letters and the keys that open it", () => {
  const { switchLoadout, trigger, press } = renderWithLoadouts();
  press("p");
  expect(switchLoadout).not.toHaveBeenCalled();
  for (const key of ["Enter", " ", "ArrowDown"]) {
    press(key);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    const list = screen.getByRole("listbox");
    act(() => void fireEvent.keyDown(list, { key: "Escape" }));
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    act(() => trigger.focus());
  }
});

it("leaves keys with Ctrl, Alt or Cmd to the browser", () => {
  renderWorkspace();
  act(() => card("Raijin Tanto").focus());
  for (const modifier of ["ctrlKey", "altKey", "metaKey"]) {
    act(() => void fireEvent.keyDown(document, { key: "f", [modifier]: true }));
  }
  expect(favorited()).toEqual([]);
});

it("rests the item keys while the page is locked for a reload", () => {
  renderWorkspace();
  act(() => card("Raijin Tanto").focus());
  document.body.setAttribute("inert", "");
  pressKey("f");
  expect(favorited()).toEqual([]);
  document.body.removeAttribute("inert");
  pressKey("f");
  expect(favorited()).toEqual([tanto.id]);
});

it("goes on from the closed card's tile until the mouse moves or the wheel turns", async () => {
  renderWorkspace();
  const pointer = mouse();
  // The wheel turned before the card opened and while it was open; neither counts after it.
  pointer.moveTo(card("Raijin Tanto"));
  pointer.wheelTo(card("Raijin Tanto"));
  act(() => card("Raijin Tanto").focus());
  act(() => fireEvent.click(card("Raijin Tanto")));
  pointer.wheelTo(document.body);
  await closeCard("Raijin Tanto");
  pointer.pageSlides(card("Chakra Pill"));
  pressKey("f");
  // Each closing starts afresh, whatever the wheel did while the card was open.
  expect(favorited()).toEqual([tanto.id]);
  // The mouse has not moved since the card was opened.
  pointer.wheelTo(card("Chakra Pill"));
  pressKey("f");
  expect(favorited()).toEqual([tanto.id, pill.id]);
  act(() => fireEvent.click(card("Raijin Tanto")));
  await closeCard("Raijin Tanto");
  pointer.moveTo(card("Chakra Pill"));
  pressKey("f");
  expect(favorited()).toEqual([tanto.id, pill.id, pill.id]);
});

it("starts afresh when a slot's list closes, too", async () => {
  renderWorkspace();
  const pointer = mouse();
  pointer.moveTo(slotOf("HAND_1"));
  act(() => slotOf("HAND_1").focus());
  act(() => fireEvent.click(slotOf("HAND_1")));
  // The slot stays in use beside its list.
  pressKey("u");
  expect(equipped()).toEqual([
    { userItemId: katana.id, expectedEquipped: "HAND_1", slot: "HAND_1" },
  ]);
  pointer.wheelTo(document.body);
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close Change item" })));
  await waitFor(() => expect(document.activeElement === slotOf("HAND_1")).toBe(true));
  pointer.pageSlides(card("Chakra Pill"));
  pressKey("f");
  expect(favorited()).toEqual([katana.id]);
});

it("returns from a sale opened by key to the tile the mouse pointed at", async () => {
  renderWorkspace();
  const pointer = mouse();
  act(() => card("Chakra Pill").focus());
  pointer.moveTo(card("Raijin Tanto"));
  vi.spyOn(itemLib, "calcItemSellingPrice").mockReturnValue(120);
  pressKey("s");
  expect(screen.getByRole("region", { name: "Inspecting Raijin Tanto" })).toBeDefined();
  await closeCard("Raijin Tanto");
  pressKey("f");
  expect(favorited()).toEqual([tanto.id]);
});

it("lets the newest of mouse, wheel and the player's own Tab name the item", () => {
  renderWorkspace();
  const pointer = mouse();
  pointer.moveTo(card("Raijin Tanto"));
  tabTo(card("Chakra Pill"));
  pressKey("f");
  expect(favorited()).toEqual([pill.id]);
  pointer.moveTo(card("Raijin Tanto"));
  pressKey("f");
  expect(favorited()).toEqual([pill.id, tanto.id]);
  // An empty slot has no item, and the mouse still rests on another one's tile.
  tabTo(slotOf("HEAD"));
  pressKey("f");
  expect(favorited()).toEqual([pill.id, tanto.id]);
  // A click focuses its tile; the wheel then goes on from there.
  pointer.moveTo(card("Raijin Tanto"));
  act(() => card("Raijin Tanto").focus());
  pointer.wheelTo(card("Chakra Pill"));
  pressKey("f");
  expect(favorited()).toEqual([pill.id, tanto.id, pill.id]);
  // Pointing at no item leaves the focused one alone.
  pointer.moveTo(document.body);
  pressKey("f");
  expect(setFavorite).toHaveBeenCalledTimes(3);
});

it.each(["moveTo", "wheelTo"] as const)(
  "leaves the item alone that slides under a still mouse when a tile leaves after %s",
  (pointAt) => {
    const { rerender } = renderWorkspace();
    const pointer = mouse();
    pointer.moveTo(card("Raijin Tanto"));
    pointer[pointAt](card("Chakra Pill"));
    const scroll = gear("Smoke Scroll", "ITEM");
    rerender({ userItems: [katana, tanto, scroll], bagItems: [tanto, scroll] });
    pointer.pageSlides(card("Smoke Scroll"));
    pressKey("f");
    expect(setFavorite).not.toHaveBeenCalled();
  },
);

it("leaves the item alone that slides under a still mouse when Escape ends selecting", () => {
  renderWorkspace();
  const pointer = mouse();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
  pointer.moveTo(card("Raijin Tanto"));
  pointer.wheelTo(card("Raijin Tanto"));
  pressKey("Escape");
  expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  pointer.pageSlides(card("Chakra Pill"));
  pressKey("f");
  expect(setFavorite).not.toHaveBeenCalled();
});

/** Leaves the focus on a tile, as a click that opened its card and closed it again does. */
const leaveFocusOn = async (name: string, pointer: ReturnType<typeof mouse>) => {
  pointer.moveTo(card(name));
  act(() => card(name).focus());
  act(() => fireEvent.click(card(name)));
  await closeCard(name);
};

it("leaves the focused item alone when a new favorite sorts the tiles again", async () => {
  const blades = ["Aaa Blade", "Mmm Blade", "Zzz Blade"].map((id) => gear(id, "HAND"));
  const { rerender } = renderWorkspace({ userItems: blades });
  const pointer = mouse();
  await leaveFocusOn("Aaa Blade", pointer);
  pointer.moveTo(card("Zzz Blade"));
  pressKey("f");
  const sorted = blades.map((ui) => ({ ...ui, isFavorite: ui.id === "Zzz Blade" }));
  const refocused = vi.fn();
  document.addEventListener("focusin", refocused);
  rerender({ userItems: sorted, bagItems: sorted });
  document.removeEventListener("focusin", refocused);
  // Moving the focused tile, React gives it the focus again.
  expect(refocused).toHaveBeenCalled();
  expect(document.activeElement === card("Aaa Blade")).toBe(true);
  pointer.pageSlides(card("Mmm Blade"));
  pressKey("e");
  pressKey("f");
  expect(equipped()).toEqual([]);
  expect(favorited()).toEqual(["Zzz Blade"]);
});

it("stays with the item pointed at once its hotkey dialog closes, whatever happened in it", async () => {
  vi.spyOn(battleHotkeys, "useBattleHotkeys").mockReturnValue({
    byAction: {},
    hasItemLoadout: true,
    setHotkey: () => true,
    clearAssignmentError() {},
  } as never);
  vi.spyOn(hotkeyControls, "useHotkeyAssignment").mockImplementation(
    useHotkeyAssignment,
  );
  renderWorkspace();
  const pointer = mouse();
  await leaveFocusOn("Raijin Tanto", pointer);
  pointer.moveTo(slotOf("HAND_1"));
  const setKey = async (inDialog: (dialog: HTMLElement) => void) => {
    pressKey("h");
    const dialog = await screen.findByRole("dialog", { name: /Hotkey for/ });
    inDialog(dialog);
    act(() => void fireEvent.keyDown(dialog, { key: "1" }));
    await waitFor(() =>
      expect(document.activeElement === card("Raijin Tanto")).toBe(true),
    );
  };
  await setKey(() => pressKey("Tab"));
  pressKey("f");
  pressKey("e");
  expect(favorited()).toEqual([katana.id]);
  expect(equipped()).toEqual([]);
  // The wheel over the dialog does not point at the tile behind it either.
  await setKey((dialog) => {
    pointer.moveTo(dialog);
    pointer.wheelTo(dialog);
  });
  pointer.pageSlides(card("Chakra Pill"));
  pressKey("f");
  expect(favorited()).toEqual([katana.id]);
});

it("keeps to the mouse when the window comes back with its old focus", async () => {
  renderWorkspace();
  const pointer = mouse();
  await leaveFocusOn("Raijin Tanto", pointer);
  pointer.moveTo(card("Chakra Pill"));
  for (const chord of [{ altKey: true }, { ctrlKey: true }, { metaKey: true }])
    act(() => void fireEvent.keyDown(document, { key: "Tab", ...chord }));
  act(() => void fireEvent.focusIn(card("Raijin Tanto")));
  pressKey("f");
  expect(favorited()).toEqual([pill.id]);
});

it("gives the focus back only for what it closed, not when selecting starts later", async () => {
  renderWorkspace();
  tabTo(slotOf("HAND_1"));
  act(() => fireEvent.click(slotOf("HAND_1")));
  act(() => fireEvent.click(slotOf("HAND_1")));
  await waitFor(() => expect(document.activeElement === slotOf("HAND_1")).toBe(true));
  const select = screen.getByRole("button", { name: "Select" });
  tabTo(select);
  act(() => fireEvent.click(select));
  await nextFrame();
  expect(document.activeElement === slotOf("HAND_1")).toBe(false);
  pressKey("u");
  expect(equipped()).toEqual([]);
});

it.each([
  ["Home", () => card("Raijin Tanto")],
  ["Look", () => slotOf("HAND_1")],
  ["Select", () => slotOf("HAND_1")],
])("leaves the focus on %s, which closes what is open", async (name, opener) => {
  renderWorkspace({ home: homeWith([]) });
  tabTo(opener());
  act(() => fireEvent.click(opener()));
  const button = screen.getByRole("button", { name });
  tabTo(button);
  act(() => fireEvent.click(button));
  expect(itemPanel()).toBeNull();
  await nextFrame();
  expect(document.activeElement === button).toBe(true);
  pressKey("f");
  pressKey("u");
  expect(favorited()).toEqual([]);
  expect(equipped()).toEqual([]);
});

it("forgets the slot of a list that another bag closed", async () => {
  const { rerender } = renderWorkspace();
  tabTo(slotOf("HAND_1"));
  act(() => fireEvent.click(slotOf("HAND_1")));
  const select = screen.getByRole("button", { name: "Select" });
  act(() => select.focus());
  rerender({ bag: "event" });
  expect(slotList("Hand 1")).toBeNull();
  tabTo(select);
  act(() => fireEvent.click(select));
  await nextFrame();
  expect(document.activeElement === select).toBe(true);
  pressKey("u");
  expect(equipped()).toEqual([]);
});

const loseFocus = () => act(() => (document.activeElement as HTMLElement).blur());

it("keeps an open card's opener when a key goes on from it with the focus nowhere", async () => {
  vi.spyOn(itemLib, "calcItemSellingPrice").mockReturnValue(120);
  renderWorkspace();
  tabTo(card("Raijin Tanto"));
  act(() => fireEvent.click(card("Raijin Tanto")));
  loseFocus();
  pressKey("s");
  await closeCard("Raijin Tanto");
  const click = (name: string) =>
    act(() => fireEvent.click(screen.getByRole("button", { name })));
  for (const change of [() => pressKey("c"), () => click("Change item")]) {
    tabTo(slotOf("HAND_1"));
    act(() => fireEvent.click(slotOf("HAND_1")));
    click("Details of Shadowsteel Katana");
    loseFocus();
    change();
    loseFocus();
    pressKey("Escape");
    await waitFor(() => expect(document.activeElement === slotOf("HAND_1")).toBe(true));
  }
}, 20_000);

it("gives no focus to an item opened earlier when clicks do not focus", async () => {
  renderWorkspace();
  tabTo(card("Raijin Tanto"));
  act(() => fireEvent.click(card("Raijin Tanto")));
  loseFocus();
  act(() => fireEvent.click(card("Chakra Pill")));
  loseFocus();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Back" })));
  await nextFrame();
  expect(document.activeElement === document.body).toBe(true);
});

it("returns to the tile of a card that left its sheet for the wide layout", async () => {
  containerWidth = 390;
  renderWorkspace();
  act(() => card("Raijin Tanto").focus());
  act(() => fireEvent.click(card("Raijin Tanto")));
  containerWidth = 1000;
  act(() => {
    for (const report of reportWidths) report();
  });
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await nextFrame();
  tabTo(screen.getByRole("button", { name: "Back" }));
  await closeCard("Raijin Tanto");
});

it("takes the first report of the mouse for no movement", () => {
  renderWorkspace();
  tabTo(card("Raijin Tanto"));
  fireEvent.pointerMove(card("Chakra Pill"), { screenX: 5, screenY: 10 });
  pressKey("f");
  expect(favorited()).toEqual([tanto.id]);
});

it("counts a tile's star as the tile", () => {
  renderWorkspace();
  mouse().moveTo(screen.getByRole("button", { name: /^Add Raijin Tanto to/ }));
  pressKey("f");
  pressKey("e");
  expect(favorited()).toEqual([tanto.id]);
  expect(equipped()).toEqual([equipTanto]);
});

it("lets a card in a sheet take the item keys, and a dialog over it block them", async () => {
  useRealInspector();
  containerWidth = 390;
  renderWorkspace();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
  act(() => fireEvent.click(screen.getByRole("button", { name: "Close search" })));
  act(() => fireEvent.click(card("Raijin Tanto")));
  const sheet = screen.getByRole("dialog", { name: "Raijin Tanto" });
  expect(within(sheet).getByRole("button", { name: /^Equip in Hand 1/ })).toBeDefined();
  pressKey("f");
  pressKey("e");
  expect(favorited()).toEqual([tanto.id]);
  expect(equipped()).toEqual([{ ...equipTanto, slot: "HAND_1" }]);
  // The search is behind the sheet.
  pressKey("/");
  expect(document.querySelector('input[type="search"]')).toBeNull();
  pressKey("s");
  await screen.findByRole("dialog", { name: "Sell item?" });
  pressKey("f");
  expect(favorited()).toEqual([tanto.id]);
});

it("closes a sheet with Escape before the search behind it", async () => {
  containerWidth = 390;
  renderWorkspace();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
  act(() => fireEvent.click(card("Raijin Tanto")));
  const sheet = screen.getByRole("dialog", { name: "Raijin Tanto" });
  act(() => void fireEvent.keyDown(sheet, { key: "Escape" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(screen.getByRole("searchbox")).toBeDefined();
});

const homeWith = (items: UserItemWithRelations[]) =>
  ({
    place: "backpack",
    onPlaceChange() {},
    items,
    count: items.length,
    capacity: 15,
    blockReason: () => null,
    planMove: () => ({ userItemIds: [] }),
  }) as never;

it("ends the wheel's pointing with a press and with a change of the stored items", () => {
  const { rerender } = renderWorkspace({ home: homeWith([]) });
  const pointer = mouse();
  for (const settle of [
    () => fireEvent.pointerDown(document.body),
    () => rerender({ home: homeWith([]) }),
  ]) {
    pointer.wheelTo(card("Raijin Tanto"));
    act(() => void settle());
    pointer.pageSlides(card("Chakra Pill"));
    pressKey("f");
  }
  expect(setFavorite).not.toHaveBeenCalled();
});

it("points at the tile the player brings under the mouse with the wheel", () => {
  renderWorkspace();
  const pointer = mouse();
  pointer.moveTo(card("Raijin Tanto"));
  pointer.wheelTo(card("Raijin Tanto"));
  // Holding Shift for the summaries does not end the scrolling.
  pressKey("Shift");
  pointer.pageSlides(card("Chakra Pill"));
  pressKey("f");
  expect(favorited()).toEqual([pill.id]);
});

it("equips no tile by key while Home is open, whose cards offer no equipping", () => {
  renderWorkspace({ home: homeWith([]) });
  const pointer = mouse();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Home" })));
  pointer.moveTo(card("Raijin Tanto"));
  pressKey("e");
  expect(equip).not.toHaveBeenCalled();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Gear" })));
  pointer.moveTo(card("Raijin Tanto"));
  pressKey("e");
  expect(equipped()).toEqual([equipTanto]);
});

it("opens nothing for the sale of a card stack decks need", () => {
  const leaf = typed(gear("Leaf Scout", "NONE"), { itemType: "CARD" });
  renderWorkspace({ userItems: [leaf, tanto] });
  vi.spyOn(itemLib, "calcItemSellingPrice").mockReturnValue(120);
  const pointer = mouse();
  pointer.moveTo(card("Leaf Scout"));
  pressKey("s");
  expect(itemPanel()).toBeNull();
  pointer.moveTo(card("Raijin Tanto"));
  pressKey("s");
  expect(itemPanel()).not.toBeNull();
});

it("closes an open search before selecting ends, whichever came first", () => {
  renderWorkspace();
  const press = (name: string) =>
    act(() => fireEvent.click(screen.getByRole("button", { name })));
  const pressEscape = () => pressKey("Escape");
  for (const order of [
    ["Search", "Select"],
    ["Select", "Search"],
  ]) {
    for (const name of order) press(name);
    act(() => screen.getByRole("searchbox").blur());
    act(() => fireEvent.click(card("Raijin Tanto")));
    pressEscape();
    expect(screen.queryAllByRole("searchbox")).toHaveLength(0);
    expect(screen.getByText("1 selected")).toBeDefined();
    pressEscape();
    expect(screen.queryByRole("region", { name: "Selected items" })).toBeNull();
  }
});

it.each([
  ["the select panel", () => screen.getByRole("checkbox", { name: /^All/ })],
  ["a tile", () => card("Raijin Tanto")],
])("moves focus from %s to the Select button when Escape ends selecting", (_, from) => {
  renderWorkspace();
  act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
  act(() => from().focus());
  pressKey("Escape");
  expect(
    document.activeElement === screen.getByRole("button", { name: "Select" }),
  ).toBe(true);
});

/** Runs a check on a phone whose layout can hold the pinned strip. */
const onPhone = async (height: number, check: () => void | Promise<void>) => {
  containerWidth = 390;
  const innerHeight = window.innerHeight;
  const restoreCss = swapProperty(globalThis, "CSS", {
    ...globalThis.CSS,
    escape: (value: string) => value,
  });
  try {
    scrollPhone(0, height);
    await check();
  } finally {
    restoreCss();
    Object.defineProperty(window, "innerHeight", {
      configurable: true,
      value: innerHeight,
    });
  }
};
const wornStrip = () => screen.queryByRole("region", { name: "Worn gear" });
const panelSlot = (slot: ItemSlot) =>
  document.querySelector<HTMLButtonElement>(
    `[aria-label="Equipped"] [data-slot="${slot}"]`,
  )!;
const stripSlot = (slot: ItemSlot) =>
  wornStrip()!.querySelector<HTMLButtonElement>(`[data-slot="${slot}"]`)!;

it("opens a slot's list under the worn slots, which stay in use", () =>
  onScrolledPhone(0, async (scrollTo) => {
    useRealInspector();
    const onStrip = vi.fn();
    renderWorkspace({
      renderGearActions: (place, toggle) => repairRow(place, toggle, onStrip),
    });
    expect(wornStrip() === null).toBe(true);
    // However few items there are, the page is long enough to scroll to the list's start.
    expect(backpack().style.minHeight).toBe(`${620 + 844 - 190}px`);
    act(() => fireEvent.click(panelSlot("HEAD")));
    const sheet = screen.getByRole("dialog", { name: "Change Head" });
    // The page goes up just as far as the block needs to pin, and nothing is locked.
    expect(scrollTo.mock.calls).toEqual([[{ top: 150, behavior: "instant" }]]);
    await settled();
    expect(sheet.style.top).toBe(`${190 + 8}px`);
    expect(wornStrip()!.closest("[aria-hidden]")).toBeNull();
    expect(document.body.style.pointerEvents).toBe("");
    fireEvent.click(within(wornStrip()!).getByText("Repair all in strip"));
    expect(onStrip).toHaveBeenCalledTimes(1);
    act(() => fireEvent.click(stripSlot("CHEST")));
    expect(screen.getByRole("dialog", { name: "Change Chest" })).toBeDefined();
    act(() =>
      fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" }),
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // The page goes back to where it was once the block has gone.
    await waitFor(() => expect(scrollTo.mock.calls.at(-1)?.[0].top).toBe(0));
    await waitFor(() => expect(wornStrip() === null).toBe(true));
  }));

it("stays at the slots while a card opened from their list is open", () =>
  onScrolledPhone(60, async (scrollTo) => {
    useRealInspector();
    renderWorkspace(strippedGear);
    act(() => fireEvent.click(panelSlot("HAND_1")));
    await settled();
    act(() =>
      fireEvent.click(screen.getByRole("button", { name: "Details of Raijin Tanto" })),
    );
    await settled();
    const sheet = screen.getByRole("dialog", { name: "Raijin Tanto" });
    expect(sheet.style.top).toBe(`${190 + 8}px`);
    // Folding the slots gives the card their room without moving the page.
    toggleGear("Hide gear");
    expect(sheet.style.top).toBe(`${55 + 8}px`);
    expect(scrollTo.mock.calls).toEqual([[{ top: 150, behavior: "instant" }]]);
    act(() => void fireEvent.keyDown(sheet, { key: "Escape" }));
    await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(2));
    expect(scrollTo.mock.calls[1]?.[0].top).toBe(60);
  }));

it(
  "changes the card's slot from the pinned slots",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      useRealInspector();
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      act(() => fireEvent.click(card("Raijin Tanto")));
      act(() => fireEvent.click(stripSlot("HAND_2")));
      expect(
        screen
          .getByRole("dialog")
          .querySelector('[data-card-action="equip"]')
          ?.textContent?.trim(),
      ).toContain("Equip in Hand 2");
    }),
  20_000,
);

it(
  "shows the pouch in the strip while a pouch item is open",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      act(() => fireEvent.click(card("Chakra Pill")));
      const slots = [...wornStrip()!.querySelectorAll<HTMLElement>("[data-slot]")];
      expect(slots.map((slot) => slot.dataset.slot)).toEqual([
        "ITEM_6",
        "ITEM_1",
        "ITEM_2",
        "ITEM_3",
        "ITEM_4",
        "ITEM_5",
      ]);
      // The first place is the accessory's; the pill goes in the pouch beside it.
      for (const [index, slot] of slots.entries())
        expect(slot.className.includes("ring-green-600")).toBe(index > 0);
      // The last free pouch place, which the card fills.
      expect(stripSlot("ITEM_5").getAttribute("aria-current")).toBe("true");
    }),
  20_000,
);

it("shows the same block in the place of a character hidden by hand", () =>
  onPhone(844, () => {
    renderWorkspace({ renderGearActions: (place, toggle) => repairRow(place, toggle) });
    act(() =>
      fireEvent.click(screen.getByRole("button", { name: "Hide character panel" })),
    );
    const equipped = screen.getByRole("region", { name: "Equipped" });
    expect(within(equipped).getByText("Repair all in panel")).toBeDefined();
    expect(equipped.querySelectorAll("button[data-slot]")).toHaveLength(9);
  }));

it("lets the slots give way to the tools while stacks are selected on a short phone", () =>
  onPhone(700, async () => {
    renderWorkspace();
    expect(areSlotsShown()).toBe(true);
    act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
    await waitFor(() => expect(areSlotsShown()).toBe(false));
    act(() => fireEvent.click(screen.getByRole("button", { name: "Done" })));
    await waitFor(() => expect(areSlotsShown()).toBe(true));
  }));

it("brings the list up when selecting starts, so the select panel leaves room for it", () =>
  onScrolledPhone(0, async (scrollTo) => {
    renderWorkspace();
    act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
    // Its tools end up at the top edge, still in their own place.
    await waitFor(() =>
      expect(scrollTo.mock.calls).toEqual([[{ top: 620, behavior: "smooth" }]]),
    );
  }));

it.each([
  // Below the block's place, where the bag's least height always lets the page stay.
  [844, 190],
  // The search takes the slots' room here, so less is left above the list.
  [500, 55],
])(
  "brings the list up when the search opens above it on a screen %ipx high",
  (height, block) =>
    onScrolledPhone(
      0,
      async (scrollTo) => {
        renderWorkspace();
        // Nothing is left to measure but what the search changes.
        await nextFrame();
        act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
        await waitFor(() =>
          expect(scrollTo.mock.calls).toEqual([
            [{ top: 620 - block, behavior: "smooth" }],
          ]),
        );
      },
      height,
    ),
);

/** Runs a check in a layout's content column with this sideways overflow. */
const inColumn = async (overflowX: string, check: () => Promise<void>) => {
  document.body.dataset.readingSurface = "";
  document.body.style.overflowX = overflowX;
  // Knowing one part of the rule that clips the column does not mean it took effect.
  const restoreCss = swapProperty(globalThis, "CSS", {
    ...globalThis.CSS,
    escape: (value: string) => value,
    supports: (...query: string[]) => !query.join(" ").includes(":has"),
  });
  try {
    await check();
  } finally {
    restoreCss();
    delete document.body.dataset.readingSurface;
    document.body.style.overflowX = "";
  }
};
const selectPanel = () =>
  document.querySelector<HTMLElement>("[data-select-panel]")!.className.split(" ");

it.each(["scrolling", "Search", "Select"])(
  "pins nothing after %s where the layout's column is a scroller of its own",
  (action) =>
    onScrolledPhone(action === "scrolling" ? 1240 : 0, (scrollTo, swipeTo) =>
      inColumn("auto", async () => {
        renderWorkspace();
        if (action === "scrolling") swipeTo(1200);
        else act(() => fireEvent.click(screen.getByRole("button", { name: action })));
        await settled();
        expect(wornStrip() === null).toBe(true);
        expect(scrollTo).not.toHaveBeenCalled();
        expect(backpack().style.minHeight).toBe("");
        expect(itemsPage().style.getPropertyValue("--items-strip")).toBe("0px");
        // The select panel cannot stick there either: it stands below the list, and floats
        // only in browsers without container queries.
        if (action === "Select") {
          expect(selectPanel()).not.toContain("sticky");
          expect(selectPanel()).not.toContain("fixed");
          expect(selectPanel()).toContain(
            "not-supports-[container-type:inline-size]:fixed",
          );
        }
      }),
    ),
);

it(
  "pins, and the select panel sticks, where the layout's column is clipped",
  () =>
    onScrolledPhone(0, (scrollTo) =>
      inColumn("clip", async () => {
        renderWorkspace();
        expect(itemsPage().style.getPropertyValue("--items-strip")).toBe("190px");
        act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
        await waitFor(() => expect(scrollTo).toHaveBeenCalledTimes(1), PATIENT);
        expect(selectPanel()).toContain("sticky");
        expect(selectPanel()).not.toContain("fixed");
      }),
    ),
  20_000,
);

it("keeps the phone layout at any width in browsers without container queries", () => {
  const restoreCss = swapProperty(globalThis, "CSS", {
    ...globalThis.CSS,
    escape: (value: string) => value,
    supports: (...query: string[]) => !query.join(" ").includes("container"),
  });
  try {
    renderWorkspace();
    act(() => fireEvent.click(card("Raijin Tanto")));
    expect(screen.getByRole("dialog", { name: "Raijin Tanto" })).toBeDefined();
  } finally {
    restoreCss();
  }
});

it(
  "scrolls to the list without a glide where the player asks for reduced motion",
  () =>
    onScrolledPhone(0, async (scrollTo) => {
      const { matchMedia } = window;
      const restoreMedia = swapProperty(window, "matchMedia", (query: string) => ({
        ...matchMedia(query),
        matches: query === "(prefers-reduced-motion: reduce)",
      }));
      const scrollIntoView = vi.fn();
      const restoreScroll = swapProperty(
        HTMLElement.prototype,
        "scrollIntoView",
        scrollIntoView,
      );
      try {
        renderWorkspace();
        act(() =>
          fireEvent.click(
            screen.getAllByRole("button", { name: "Go to the backpack" })[0]!,
          ),
        );
        expect(scrollIntoView.mock.calls).toEqual([
          [{ block: "start", behavior: "auto" }],
        ]);
        act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
        await waitFor(
          () => expect(scrollTo.mock.calls).toEqual([[{ top: 620, behavior: "auto" }]]),
          PATIENT,
        );
      } finally {
        restoreScroll();
        restoreMedia();
      }
    }),
  20_000,
);

it("measures again once the dialog around the page has zoomed in", () =>
  onScrolledPhone(0, async () => {
    const boxes = vi.spyOn(Element.prototype, "getBoundingClientRect");
    const still = boxes.getMockImplementation()!;
    boxes.mockImplementation(function (this: HTMLElement) {
      const { top, bottom, height } = still.call(this);
      return { top: top / 2, bottom: bottom / 2, height: height / 2 } as DOMRect;
    });
    renderWorkspace();
    await nextFrame();
    const zoomed = `${310 + 844 - 190}px`;
    expect(backpack().style.minHeight).toBe(zoomed);
    boxes.mockImplementation(still);
    // An animation inside the page scales none of what is measured.
    fireEvent.animationEnd(card("Raijin Tanto"));
    await nextFrame();
    expect(backpack().style.minHeight).toBe(zoomed);
    fireEvent.animationEnd(itemsPage().parentElement!);
    await nextFrame();
    expect(backpack().style.minHeight).toBe(`${620 + 844 - 190}px`);
  }));

it("returns to the page's own slot when the pinned one has left with its block", () =>
  onScrolledPhone(0, async () => {
    renderWorkspace(strippedGear);
    act(() => fireEvent.click(panelSlot("HEAD")));
    await settled();
    act(() => stripSlot("CHEST").focus());
    act(() => fireEvent.click(stripSlot("CHEST")));
    const focus = vi.spyOn(panelSlot("CHEST"), "focus");
    act(() => void fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    await settled();
    expect(document.activeElement === panelSlot("CHEST")).toBe(true);
    expect(focus.mock.calls).toEqual([[{ preventScroll: true }]]);
  }));

it(
  "returns to the pinned slot while its block stays",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      act(() => stripSlot("CHEST").focus());
      act(() => fireEvent.click(stripSlot("CHEST")));
      act(() => void fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
      await settled();
      expect(document.activeElement === stripSlot("CHEST")).toBe(true);
    }),
  20_000,
);

it(
  "starts a newly filtered list from its top under the pinned block",
  () =>
    onScrolledPhone(1200, async (scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
      // Its start is above already, so the search brings nothing up.
      await settled();
      expect(scrollTo).not.toHaveBeenCalled();
      act(() =>
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "pill" } }),
      );
      expect(scrollTo.mock.calls).toEqual([[{ top: 430, behavior: "instant" }]]);
      // The block stays over the page's own slots until the player scrolls.
      await settled();
      expect(wornStrip()!.style.transform).toBe("");
    }),
  20_000,
);

it.each([
  ["its cross", () => fireEvent.click(closeSearch())],
  ["Escape", () => fireEvent.keyDown(screen.getByRole("searchbox"), { key: "Escape" })],
  ["its tool", () => fireEvent.click(screen.getByRole("button", { name: "Search" }))],
])(
  "keeps the first items right below the block that grows as %s closes the search",
  (_, close) =>
    onScrolledPhone(
      1200,
      async (scrollTo, swipeTo) => {
        renderWorkspace(strippedGear);
        await bringBlock(swipeTo, 1200);
        for (const word of ["pill", ""]) {
          act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
          // The search takes the slots' room on this screen.
          await waitFor(() => expect(areSlotsShown()).toBe(false), PATIENT);
          const field = screen.getByRole("searchbox");
          act(() => void fireEvent.change(field, { target: { value: "pill" } }));
          act(() => void fireEvent.change(field, { target: { value: word } }));
          expect(scrollTo.mock.lastCall?.[0].top).toBe(620 - 55);
          act(() => void close());
          expect(areSlotsShown()).toBe(true);
          expect(scrollTo.mock.lastCall).toEqual([
            { top: 620 - 190, behavior: "instant" },
          ]);
          await settled();
          expect(wornStrip()!.style.transform).toBe("");
          await bringBlock(swipeTo, 1200);
        }
      },
      500,
    ),
  20_000,
);

it(
  "leaves the page where it is when a search without a word closes",
  () =>
    onScrolledPhone(
      1200,
      async (scrollTo, swipeTo) => {
        renderWorkspace(strippedGear);
        const searchAndClose = async () => {
          act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
          await settled();
          scrollTo.mockClear();
          act(() => fireEvent.click(closeSearch()));
          await settled();
          expect(scrollTo).not.toHaveBeenCalled();
        };
        // Deep in the list, and above it.
        await bringBlock(swipeTo, 1200);
        await searchAndClose();
        swipeTo(0);
        await settled();
        await searchAndClose();
      },
      500,
    ),
  20_000,
);

it(
  "takes the block away on a screen that gets too short for it, and lets it come back",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      expect(listHead().dataset.pinned).toBe("true");
      scrollPhone(1200, 200);
      await waitFor(() => expect(wornStrip() === null).toBe(true));
      expect(listHead().dataset.pinned).toBe("false");
      expect(listHead().style.top).toBe("");
      // A card opened now is a whole one, also once there is room again.
      act(() => fireEvent.click(card("Raijin Tanto")));
      scrollPhone(1200, 844);
      await settled();
      expect(screen.getByRole("dialog").style.top).toBe("8px");
      act(() => void fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
      await settled();
      expect(wornStrip() === null).toBe(true);
      await bringBlock(swipeTo, 1200);
      expect(listHead().dataset.pinned).toBe("true");
    }),
  20_000,
);

it(
  "keeps the block while the page is not laid out for a moment",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      const boxes = vi.spyOn(Element.prototype, "getBoundingClientRect");
      const laidOut = boxes.getMockImplementation()!;
      boxes.mockImplementation(() => ({ top: 0, bottom: 0, height: 0 }) as DOMRect);
      act(() => void fireEvent(window, new Event("resize")));
      await settled();
      expect(wornStrip()!.style.transform).toBe("");
      boxes.mockImplementation(laidOut);
      act(() => void fireEvent(window, new Event("resize")));
      await settled();
      expect(wornStrip()!.style.transform).toBe("");
    }),
  20_000,
);

it("opens a normal sheet on screens too short for the pinned row", () =>
  onPhone(200, () => {
    renderWorkspace();
    act(() => fireEvent.click(card("Raijin Tanto")));
    expect(screen.getByRole("dialog", { name: "Raijin Tanto" })).toBeDefined();
    expect(wornStrip() === null).toBe(true);
    expect(document.body.style.pointerEvents).toBe("none");
  }));

it(
  "closes the docked sheet from the bag around the tiles, not from the page's other parts",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      act(() => fireEvent.click(card("Raijin Tanto")));
      // The sheet listens for outside presses from the next task on.
      await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
      const tap = (target: Element) =>
        act(() => {
          fireEvent.pointerDown(target, { button: 0 });
          fireEvent.click(target);
        });
      tap(wornStrip()!);
      expect(screen.queryByRole("dialog")).not.toBeNull();
      // Another tile changes what the sheet shows instead of closing it.
      tap(card("Chakra Pill"));
      expect(screen.getByRole("dialog", { name: "Chakra Pill" })).toBeDefined();
      tap(screen.getByRole("list", { name: "Backpack items" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    }),
  20_000,
);

it("returns to the tile of a card whose sheet the height took from the pinned gear", () =>
  onPhone(844, async () => {
    renderWorkspace(strippedGear);
    act(() => card("Raijin Tanto").focus());
    act(() => fireEvent.click(card("Raijin Tanto")));
    expect(document.body.style.pointerEvents).toBe("");
    scrollPhone(0, 200);
    await waitFor(() => expect(document.body.style.pointerEvents).toBe("none"));
    await nextFrame();
    act(() => void fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
    await waitFor(() =>
      expect(document.activeElement === card("Raijin Tanto")).toBe(true),
    );
  }));

it("leaves the focus on Look while the sheet it closes slides away", () =>
  onPhone(844, async () => {
    // Radix keeps a closing sheet for as long as its style names an animation.
    const styleOf = globalThis.getComputedStyle;
    vi.spyOn(globalThis, "getComputedStyle").mockImplementation((element) =>
      Object.defineProperty(styleOf(element), "animationName", {
        configurable: true,
        get: () => (element as HTMLElement).dataset.state,
      }),
    );
    renderWorkspace(strippedGear);
    act(() => panelSlot("HAND_1").focus());
    act(() => fireEvent.click(panelSlot("HAND_1")));
    const look = document.querySelector<HTMLElement>(
      '[data-page-switch] [aria-pressed="false"]',
    )!;
    act(() => look.focus());
    act(() => fireEvent.click(look));
    await nextFrame();
    expect(document.querySelector("[data-item-sheet]")).not.toBeNull();
    expect(document.activeElement === look).toBe(true);
  }));

it.each([
  ["Gear, back to the full view", '[aria-label="Equipped"] [data-character-toggle]'],
  ["Look", '[data-page-switch] [aria-pressed="true"]'],
])(
  "keeps the focus where %s in the pinned row puts it, closing a card",
  (name, place) =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      const restoreScroll = swapProperty(
        HTMLElement.prototype,
        "scrollIntoView",
        vi.fn(),
      );
      try {
        renderWorkspace(strippedGear);
        await bringBlock(swipeTo, 1200);
        act(() => card("Raijin Tanto").focus());
        act(() => fireEvent.click(card("Raijin Tanto")));
        const button = within(wornStrip()!).getByRole("button", { name });
        act(() => button.focus());
        act(() => fireEvent.click(button));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await settled();
        expect(document.activeElement?.matches(place)).toBe(true);
      } finally {
        restoreScroll();
      }
    }),
  20_000,
);

/** Runs a check on a phone whose page scrolls, scrolled by `scroll`. */
const onScrolledPhone = (
  scroll: number,
  check: (
    scrollTo: ReturnType<typeof vi.fn>,
    /** Moves the page by a finger. */
    swipeTo: (top: number) => void,
  ) => void | Promise<void>,
  height = 844,
) =>
  onPhone(height, async () => {
    const page = {
      scrollTop: scroll,
      scrollHeight: 6000,
      clientHeight: height,
      scrollTo: vi.fn(({ top }: { top: number }) => {
        page.scrollTop = top;
        scrollPhone(top, height);
      }),
    };
    const restoreScroller = swapProperty(document, "scrollingElement", page);
    try {
      scrollPhone(scroll, height);
      await check(page.scrollTo, (top) => {
        page.scrollTop = top;
        act(() => fireEvent.touchMove(document.body));
        scrollPhone(top, height);
      });
    } finally {
      restoreScroller();
    }
  });
const nextFrame = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));
/** Waits until a slide, and the pause that settles the block, are over. */
const settled = () => act(() => new Promise((resolve) => setTimeout(resolve, 400)));
/** For what a busy machine can take more than the usual second to show. */
const PATIENT = { timeout: 4000 };
/** Scrolls up a little to `place`, which brings the pinned block in. */
const bringBlock = async (swipeTo: (top: number) => void, place: number) => {
  swipeTo(place + 40);
  await nextFrame();
  swipeTo(place);
  await waitFor(() => expect(wornStrip()?.style.transform).toBe(""), PATIENT);
};
/** Scrolls down a little, which sends it away. */
const sendBlock = async (swipeTo: (top: number) => void, place: number) => {
  swipeTo(place);
  await waitFor(() => expect(wornStrip() === null).toBe(true));
};
const gearToggle = (name: "Hide gear" | "Show gear") =>
  within(wornStrip()!).getByRole("button", { name });
const toggleGear = (name: "Hide gear" | "Show gear") =>
  act(() => {
    gearToggle(name).focus();
    fireEvent.click(gearToggle(name));
  });
const closeSearch = () => screen.getByRole("button", { name: "Close search" });
const itemsPage = () => document.querySelector<HTMLElement>("[data-items-page]")!;
const backpack = () => screen.getByRole("region", { name: "Backpack" });
const listHead = () => document.querySelector<HTMLElement>("[data-list-head]")!;
const strippedGear = {
  renderGearActions: (place: string, toggle?: React.ReactNode) => (
    <div>
      <p>Gear actions of the {place}</p>
      {toggle}
    </div>
  ),
};

it(
  "folds the pinned slots away and opens them again, with the items standing still",
  () =>
    onScrolledPhone(1200, async (scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      expect(gearToggle("Hide gear").getAttribute("aria-expanded")).toBe("true");
      expect(listHead().style.top).toBe("189px");
      toggleGear("Hide gear");
      // Only the slots go, so no slot list opens from here; the row and the tools stay.
      expect(wornStrip()!.querySelector("button[data-slot]")).toBeNull();
      expect(within(wornStrip()!).getByText("Gear actions of the strip")).toBeDefined();
      expect(gearToggle("Show gear").getAttribute("aria-expanded")).toBe("false");
      expect(document.activeElement === gearToggle("Show gear")).toBe(true);
      // The tools and the shortest page follow the row's height.
      expect(listHead().style.top).toBe("54px");
      expect(listHead().dataset.pinned).toBe("true");
      expect(backpack().style.minHeight).toBe(`${620 - 1200 + 844 - 55}px`);
      toggleGear("Show gear");
      expect(wornStrip()!.querySelectorAll("button[data-slot]")).toHaveLength(9);
      expect(document.activeElement === gearToggle("Hide gear")).toBe(true);
      expect(listHead().style.top).toBe("189px");
      expect(scrollTo).not.toHaveBeenCalled();
    }),
  20_000,
);

it(
  "keeps the first items right below the block when it folds where the list starts",
  () =>
    onScrolledPhone(1200, async (scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      // A new list starts right below the block.
      act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
      act(() =>
        fireEvent.change(screen.getByRole("searchbox"), { target: { value: "pill" } }),
      );
      scrollTo.mockClear();
      toggleGear("Hide gear");
      expect(scrollTo.mock.calls).toEqual([[{ top: 620 - 55, behavior: "instant" }]]);
      toggleGear("Show gear");
      expect(scrollTo.mock.calls.at(-1)).toEqual([
        { top: 620 - 190, behavior: "instant" },
      ]);
      await settled();
      expect(wornStrip()!.style.transform).toBe("");
      // Once the page goes on to its top, the block leaves it to the whole gear.
      scrollTo({ top: 0 });
      await settled();
      expect(wornStrip() === null).toBe(true);
    }),
  20_000,
);

it(
  "remembers the folded gear per player and leaves the full view as it is",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      toggleGear("Hide gear");
      cleanup();
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      expect(gearToggle("Show gear")).toBeDefined();
      const equipped = screen.getByRole("region", { name: "Equipped" });
      expect(equipped.querySelectorAll("button[data-slot]")).toHaveLength(15);
      cleanup();
      renderWorkspace({
        ...strippedGear,
        userData: { ...(player as object), userId: "user-2" } as never,
      });
      await bringBlock(swipeTo, 1200);
      expect(gearToggle("Hide gear")).toBeDefined();
    }),
  20_000,
);

it(
  "unfolds the pouch only for the card of an item whose pouch is full",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      window.localStorage.setItem("items:gear-folded:user-1", "true");
      const { rerender } = renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      act(() => fireEvent.click(card("Chakra Pill")));
      // With a free place the card fills that one.
      expect(gearToggle("Show gear")).toBeDefined();
      const worn = [1, 2, 3, 4, 5, 6].map((place) =>
        gear(`Pill ${place}`, "ITEM", `ITEM_${place}` as ItemSlot),
      );
      rerender({ userItems: [...worn, pill] });
      const places = [
        ...wornStrip()!.querySelectorAll<HTMLElement>("button[data-slot]"),
      ];
      expect(places.map((slot) => slot.dataset.slot)).toEqual(
        worn.map((ui) => ui.equipped),
      );
      expect(gearToggle("Hide gear").hasAttribute("disabled")).toBe(true);
      act(() => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(gearToggle("Show gear")).toBeDefined();
      expect(window.localStorage.getItem("items:gear-folded:user-1")).toBe("true");
    }),
  20_000,
);

it("pins the page switch in Look, and starts another mode at the page's top", () =>
  onScrolledPhone(0, async (_scrollTo, swipeTo) => {
    const scrollIntoView = vi.fn();
    const restoreScroll = swapProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      scrollIntoView,
    );
    try {
      renderWorkspace(strippedGear);
      act(() => fireEvent.click(screen.getByRole("button", { name: "Look" })));
      const pinned = () => screen.queryByRole("region", { name: "Page switch" });
      swipeTo(600);
      await settled();
      expect(pinned()).toBeNull();
      swipeTo(580);
      await settled();
      // No loadout and no arrow, which are the gear's.
      expect(
        within(pinned()!)
          .getAllByRole("button")
          .map((button) => button.textContent),
      ).toEqual(["Gear", "Look"]);
      expect(
        within(pinned()!).getByRole("button", { pressed: true, name: /^Look, back/ }),
      ).toBeDefined();
      scrollIntoView.mockClear();
      act(() =>
        fireEvent.click(within(pinned()!).getByRole("button", { name: "Gear" })),
      );
      expect(scrollIntoView).toHaveBeenCalledWith({
        block: "start",
        behavior: "instant",
      });
      expect(backpack()).toBeDefined();
      // The focus moves to the switch at the page's top.
      expect(document.activeElement?.closest("[data-page-switch]")).not.toBeNull();
      expect(document.activeElement?.textContent).toBe("Gear");
    } finally {
      restoreScroll();
    }
  }));

it("pins the two sides of Home beside the page switch", () =>
  onScrolledPhone(0, async (_scrollTo, swipeTo) => {
    const onPlaceChange = vi.fn();
    const restoreScroll = swapProperty(
      HTMLElement.prototype,
      "scrollIntoView",
      vi.fn(),
    );
    renderWorkspace({
      ...strippedGear,
      home: {
        place: "home",
        bucket: "all",
        onPlaceChange,
        items: [],
        count: 0,
        capacity: 15,
        bagTabs: null,
        blockReason: () => null,
        planMove: () => ({ userItemIds: [] }),
      },
    });
    act(() => fireEvent.click(screen.getByRole("button", { name: "Home" })));
    swipeTo(800);
    await nextFrame();
    swipeTo(780);
    const row = within(await screen.findByRole("region", { name: "Page switch" }));
    const sides = within(row.getByRole("group", { name: "Storage or backpack" }));
    expect(sides.getByRole("button", { pressed: true }).textContent).toBe("Storage");
    act(() => fireEvent.click(sides.getByRole("button", { name: "Backpack" })));
    expect(onPlaceChange).toHaveBeenLastCalledWith("backpack");
    expect(backpack()).toBeDefined();
    // The focus moves to the tab in the list's own head.
    expect(document.activeElement?.closest("[data-home-tabs]")).not.toBeNull();
    expect(document.activeElement?.textContent).toContain("Backpack");
    restoreScroll();
  }));

it(
  "sends the block away on the way down, unless its search field is in use",
  () =>
    onScrolledPhone(1200, async (scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      await bringBlock(swipeTo, 1200);
      swipeTo(1220);
      await settled();
      expect(wornStrip()).not.toBeNull();
      await sendBlock(swipeTo, 1230);
      // The page's own jumps after a tap bring nothing.
      fireEvent.touchStart(document.body);
      scrollTo({ top: 1100 });
      await settled();
      expect(wornStrip() === null).toBe(true);
      // Reached by keyboard it comes back.
      act(() => screen.getByRole("button", { name: "Search" }).focus());
      await settled();
      expect(wornStrip()).not.toBeNull();
      act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
      act(() => screen.getByRole("searchbox").focus());
      swipeTo(1600);
      await settled();
      expect(wornStrip()).not.toBeNull();
      act(() => screen.getByRole("searchbox").blur());
      await sendBlock(swipeTo, 1700);
    }),
  20_000,
);

it(
  "gives every item's card the same height: below the block, or all of it without",
  () =>
    onScrolledPhone(1200, async (_scrollTo, swipeTo) => {
      renderWorkspace(strippedGear);
      const heightOf = async (name: string) => {
        act(() => {
          card(name).focus();
          fireEvent.click(card(name));
        });
        const { style, className } = screen.getByRole("dialog");
        expect(className).toContain("bottom-0");
        const box = [style.top, style.height, style.minHeight, style.maxHeight];
        act(() => fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        return box;
      };
      const names = ["Raijin Tanto", "Chakra Pill"];
      for (const name of names)
        expect(await heightOf(name)).toEqual(["8px", "", "", ""]);
      // Opening and closing leaves the block away, where the player had it.
      expect(wornStrip() === null).toBe(true);
      await bringBlock(swipeTo, 1200);
      for (const name of names)
        expect(await heightOf(name)).toEqual([`${190 + 8}px`, "", "", ""]);
      toggleGear("Hide gear");
      for (const name of names)
        expect(await heightOf(name)).toEqual([`${55 + 8}px`, "", "", ""]);
    }),
  20_000,
);

it("brings the pouch in for a card whose pouch is full while the block is away", () =>
  onScrolledPhone(1200, async () => {
    const worn = [1, 2, 3, 4, 5, 6].map((place) =>
      gear(`Pill ${place}`, "ITEM", `ITEM_${place}` as ItemSlot),
    );
    renderWorkspace({ ...strippedGear, userItems: [...worn, pill] });
    expect(wornStrip() === null).toBe(true);
    act(() => fireEvent.click(card("Chakra Pill")));
    await settled();
    expect(wornStrip()!.querySelectorAll("button[data-slot]")).toHaveLength(6);
    expect(screen.getByRole("dialog").style.top).toBe(`${190 + 8}px`);
  }));

it.each([
  ["starred", true, "false"],
  ["unstarred", false, "true"],
] as const)(
  "goes by the star a stack has now when All follows it being %s",
  (_, isFavorite, ticked) => {
    const stacks = ["Axe", "Bow", "Claw"].map((name) => gear(name, "HAND"));
    const withStar = (star: boolean) =>
      stacks.map((ui, index) => ({ ...ui, isFavorite: index === 0 && star }));
    // First by name and by star, so its tile keeps its place.
    const { rerender } = renderWorkspace({ userItems: withStar(!isFavorite) });
    act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
    act(() => card("Axe").focus());
    act(() => void fireEvent.keyDown(document, { key: "f" }));
    expect(setFavorite.mock.calls).toEqual([["Axe", isFavorite]]);
    const next = withStar(isFavorite);
    rerender({ userItems: next, bagItems: next });
    const isTicked = (name: string) => card(name).getAttribute("aria-pressed");
    act(() => fireEvent.click(screen.getByRole("checkbox", { name: /^All/ })));
    expect(["Axe", "Bow", "Claw"].map(isTicked)).toEqual([ticked, "true", "true"]);
  },
);

it("keeps a ticked stack ticked when it is starred, and ticks only what is shown", () => {
  const stacks = ["Axe", "Bow", "Claw"].map((name) => gear(name, "HAND"));
  const { rerender } = renderWorkspace({ userItems: stacks });
  act(() => fireEvent.click(screen.getByRole("button", { name: "Select" })));
  act(() => fireEvent.click(card("Axe")));
  const next = stacks.map((ui, index) => ({ ...ui, isFavorite: index === 0 }));
  rerender({ userItems: next, bagItems: next });
  expect(card("Axe").getAttribute("aria-pressed")).toBe("true");
  act(() => fireEvent.click(screen.getByRole("button", { name: "Search" })));
  const field = screen.getByRole("searchbox");
  act(() => void fireEvent.change(field, { target: { value: "Bow" } }));
  act(() => fireEvent.click(screen.getByRole("checkbox", { name: /^All/ })));
  act(() => void fireEvent.change(field, { target: { value: "" } }));
  expect(
    ["Axe", "Bow", "Claw"].map((name) => card(name).getAttribute("aria-pressed")),
  ).toEqual(["true", "true", "false"]);
});

const isLit = (slot: ItemSlot) => slotOf(slot).className.includes("ring-green-600");

it("lights the slots of the item under the pointer, until it leaves the bag", () => {
  const { rerender } = renderWorkspace({ userItems: [tanto, pill] });
  act(() => void fireEvent.pointerEnter(card("Raijin Tanto")));
  expect([isLit("HAND_1"), isLit("HEAD")]).toEqual([true, false]);
  act(() => void fireEvent.pointerLeave(card("Raijin Tanto")));
  expect(isLit("HAND_1")).toBe(false);
  act(() => void fireEvent.pointerEnter(card("Raijin Tanto")));
  // Sold, stored or worn, its tile goes without the pointer leaving it.
  rerender({ userItems: [pill], bagItems: [pill] });
  rerender({ userItems: [tanto, pill], bagItems: [tanto, pill] });
  expect(card("Raijin Tanto")).toBeDefined();
  expect(isLit("HAND_1")).toBe(false);
});

it("opens an item's variants from its card", () => {
  useRealInspector();
  vi.spyOn(variantModal, "ItemVariantModal").mockImplementation(({ userItem }) => (
    <div role="dialog">Variants of {userItem.item.name}</div>
  ));
  const blade = typed(gear("Fox Blade", "HAND"), {
    variants: [{ id: "blue", name: "Blue Fox Blade", image: null, unlocks: [] }],
  });
  renderWorkspace({ userItems: [blade] });
  act(() => fireEvent.click(card("Fox Blade")));
  expect(screen.queryByRole("dialog")).toBeNull();
  act(() =>
    document.querySelector<HTMLButtonElement>('[data-card-action="variants"]')?.click(),
  );
  expect(screen.getByRole("dialog").textContent).toBe("Variants of Fox Blade");
});
