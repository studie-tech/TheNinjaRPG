"use client";

import {
  ChevronUp,
  House,
  PanelLeftClose,
  PanelLeftOpen,
  Shirt,
  ShoppingBag,
  Star,
} from "lucide-react";
import dynamic from "next/dynamic";
import type React from "react";
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { usePortalContainer } from "@/components/ui/portal-container";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ItemSlot } from "@/drizzle/constants";
import { MAX_BULK_SELL_ITEMS } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import { useBulkSellItems } from "@/hooks/useBulkSellItems";
import { useCosmetics } from "@/hooks/useCosmetics";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useFavoriteItem } from "@/hooks/useFavoriteItem";
import { holdsSticky, useGearStrip } from "@/hooks/useGearStrip";
import { useHomeStorageMove } from "@/hooks/useHomeStorageMove";
import { type PrepareGearChange, useItemActions } from "@/hooks/useItemActions";
import { ItemSlotsContext, useItemSlots } from "@/hooks/useItemSlots";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useSplitBeforeSale } from "@/hooks/useSplitBeforeSale";
import { CharacterPreview } from "@/layout/CharacterPreview";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { HotkeyChip, useHotkeyAssignment } from "@/layout/HotkeyControls";
import { BackpackList } from "@/layout/items/BackpackList";
import { PanelTitle, type SelectTool } from "@/layout/items/BagHeader";
import { BulkSellDialog } from "@/layout/items/BulkSellDialog";
import {
  COSMETIC_SLOTS,
  CosmeticCard,
  CosmeticCollection,
  CosmeticSlotPicker,
  LookActions,
  LookExtras,
  LookSlotMenu,
  useCosmeticLooks,
} from "@/layout/items/CosmeticWorkspace";
import { CHAT_ROOM, isNarrowPage, THIN_SCROLL } from "@/layout/items/controls";
import {
  EquipmentFigure,
  equipmentLayout,
  type FigureLayout,
} from "@/layout/items/EquipmentFigure";
import type { GearActionsPlace } from "@/layout/items/GearActions";
import {
  GearEffects,
  GearEffectsButton,
  GearEffectsList,
  gearEffectRows,
} from "@/layout/items/GearEffects";
import { ItemArt, ItemHoverSummary, NEW_TAG } from "@/layout/items/ItemCard";
import { type CardAction, ItemContextMenu } from "@/layout/items/ItemContextMenu";
import { ItemDragFollower } from "@/layout/items/ItemDragFollower";
import { ItemInspector } from "@/layout/items/ItemInspector";
import {
  isOverlayOpen,
  isTyping,
  useItemShortcuts,
  usePointedTile,
} from "@/layout/items/ItemShortcuts";
import { type ItemsMode, ItemsModeSwitch } from "@/layout/items/ItemsModeSwitch";
import { ItemTooltip } from "@/layout/items/ItemTooltip";
import { SelectAction, SelectPanel } from "@/layout/items/SelectPanel";
import { SlotPicker } from "@/layout/items/SlotPicker";
import { UnequipDrop } from "@/layout/items/UnequipDrop";
import { useKessenMotion } from "@/layout/kessen/useKessenMotion";
import {
  applyActiveVariant,
  calcItemSellingPrice,
  findFreeEquipSlot,
  isHandSwap,
} from "@/libs/item";
import { toggleTick } from "@/libs/itemSelection";
import {
  bulkSellBlockReason,
  bulkSellTotals,
  bulkSellVerb,
  canSetItemHotkey,
  cardTargetSlot,
  dropTargetsFor,
  equipCategoryReason,
  equipLimitReason,
  fittingSlots,
  isNewItem,
  isPouchOnly,
  itemSlotLayout,
  needsPouchPick,
  offeredSlots,
  secondAccessoryReason,
  slotName,
  sortBackpack,
} from "@/libs/itemsPage";
import {
  canMergeStacks,
  cardSale,
  cardSaleBlockReason,
  EARNED_PACK_BLOCK_REASON,
  isEarnedKessenPack,
} from "@/libs/kessen/cardSale";
import { gearMissingMastery } from "@/libs/mastery";
import { cn } from "@/libs/shadui";
import { hasRequiredSkill } from "@/libs/skillRequirements";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { getScrollBehavior } from "@/utils/dom";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import type { CardPackReveal } from "@/validators/weightedCache";

// The Kessen pack ceremony and its stylesheets load only once a card pack is opened.
const ItemPackReveal = dynamic(
  () => import("@/layout/kessen/hub/ItemPackReveal").then((mod) => mod.ItemPackReveal),
  { ssr: false },
);

/**
 * The Items page under one switch: Gear and Look show the character beside the backpack or
 * the cosmetics, Home shows its storage there. A slot opens its list in the panel beside
 * the character, over the backpack, which keeps its place underneath. An item opens its card
 * without covering the list it came from: in Gear the character folds to a small board and
 * the card opens below it; in Home it takes the other list's panel. In narrow containers the
 * panels stack, the page scrolls with the loadout, the gear's slots and the bag's tools
 * pinned to its top, and a sheet holds lists and cards: under those slots, which stay in
 * use, or over the page where they cannot pin. The pinned slots fold away for more room for
 * the bag, which is remembered per player, and the page switch is pinned in every mode. All
 * of it leaves while the player scrolls down and comes back on the way up. With a mouse or trackpad, items can be
 * dragged onto fitting slots and worn ones back onto the backpack; every item opens a
 * menu by right-click or long-press. Stacks are sold, stored or taken out one at a time
 * or in Select mode.
 */
export function ItemsWorkspace({
  userData,
  userItems,
  bagItems,
  bag: backpackBag,
  bagTabs,
  bagUsage,
  backpackNote,
  home,
  renderGearActions,
  renderMenu,
  lastVisit = null,
  initialMode = "gear",
}: ItemsWorkspaceProps) {
  const isHome = home?.place === "home";
  const bag = isHome ? `home:${home.bucket}` : backpackBag;
  const [opened, setOpened] = useState<{
    bag: string;
    view: ItemsView;
    storedAtHome?: boolean;
    /** Phones: opened without the pinned block, whose room it takes. */
    isWhole?: boolean;
  }>({
    bag,
    view: { kind: "backpack" },
  });
  // The accessory place shown when the player last emptied a slot here, null for none, so
  // that what else is worn keeps its place. It holds for one loadout, and "none" only while
  // one of the six slots is still worn.
  const [keptPlace, setKeptPlace] = useState<{
    slot: ItemSlot | null;
    loadoutId: string | null;
  } | null>(null);
  const loadoutId = userData.itemLoadout;
  const isPlaceOver =
    !!keptPlace &&
    (keptPlace.loadoutId !== loadoutId ||
      (keptPlace.slot === null && !userItems.some(isWornInItemSlot)));
  if (isPlaceOver) setKeptPlace(null);
  const { wardrobe } = useCosmetics();
  const cosmeticSlots = wardrobe.data?.slots ?? userData.cosmeticSlots;
  const keptSlot = isPlaceOver ? undefined : keptPlace?.slot;
  // Keep the slot context stable while the player hovers or drags items.
  const itemSlots = useMemo(
    () =>
      itemSlotLayout(
        userItems,
        keptSlot,
        cosmeticSlots
          ?.filter(({ item }) => item?.itemType === "ACCESSORY")
          .map(({ slot }) => slot),
      ),
    [userItems, keptSlot, cosmeticSlots],
  );
  // What the list of an ITEM slot was opened as; null closes it, leaving a card beside it
  // and the focus alone. It closes with a loadout switch and before it would turn into the
  // other kind of list, unless by an accessory equipped from it.
  const [listedAs, setListedAs] = useState<{
    isAccessory: boolean;
    loadoutId: string | null;
    /** The item last changed on this page: an accessory now in the slot came from here. */
    changedId?: string;
  } | null>(null);
  const itemList = itemSlotListed(opened.view);
  if (itemList && listedAs) {
    const wornId = userItems.find((ui) => ui.equipped === itemList)?.id;
    const isAccessoryNow = itemList === itemSlots.accessorySlot;
    const isOwnAccessory = !!wornId && wornId === listedAs.changedId;
    if (listedAs.loadoutId !== loadoutId) setListedAs(null);
    else if (isAccessoryNow !== listedAs.isAccessory)
      setListedAs(
        isAccessoryNow && isOwnAccessory ? { isAccessory: true, loadoutId } : null,
      );
  }
  /**
   * Notes the places shown as a change of worn gear is sent. What it returns runs once the
   * server has accepted, ahead of the new gear, whose first render then has both.
   */
  const prepareGearChange = ({ userItemId }: { userItemId: string }) => {
    const item = userItems.find((ui) => ui.id === userItemId);
    const place = { slot: itemSlots.accessorySlot ?? null, loadoutId };
    return () => {
      if (item && isWornInItemSlot(item)) setKeptPlace(place);
      setListedAs((old) => old && { ...old, changedId: userItemId });
    };
  };
  // Hiding the character panel leaves a rail of its slots and widens the backpack.
  const [isCollapsed, setIsCollapsed] = useState(false);
  // Phones: the pinned gear without its slots.
  const [keepsGearFolded, setKeepsGearFolded] = useLocalStorage(
    `items:gear-folded:${userData.userId}`,
    false,
  );
  // Gear and Look show the character on the left; Home swaps in home storage. The backpack
  // stays on the right in every mode.
  const [mode, setMode] = useState<ItemsMode>(initialMode);
  // Phones show one side of Home at a time.
  const [homeSide, setHomeSide] = useState<ItemsPlace>("home");
  // Beside a small character the effects stay behind their count.
  const [isEffectsOpen, setIsEffectsOpen] = useState(false);
  const effectsId = useId();
  const cosmeticFor = useCosmeticLooks();
  // Items are kept by id and read from the inventory, so none is shown as it once was.
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragging = userItems.find((ui) => ui.id === draggingId) ?? null;
  const setDragging = (ui: UserItemWithRelations | null) =>
    setDraggingId(ui?.id ?? null);
  // The backpack item whose hover summary is open lights up its slots, like an opened one.
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const hovered = userItems.find((ui) => ui.id === hoveredId) ?? null;
  // A tile that leaves the bag under the pointer cannot say that the pointer left it.
  if (hoveredId && !bagItems.some((ui) => ui.id === hoveredId)) setHoveredId(null);
  const evolutionFeedback = useMutationFeedback();
  const [isNarrow, setIsNarrow] = useState(false);
  // The pinned gear and the select panel both follow this one answer.
  const [canStick, setCanStick] = useState(false);
  const [packReveal, setPackReveal] = useState<CardPackReveal | null>(null);
  // Read here, where it has settled long before a pack opens.
  const packMotion = useKessenMotion();
  const rootRef = useRef<HTMLDivElement>(null);
  // Hover summaries stay inside the Items box, flipping or shifting at its edges.
  const [tooltipBoundary, setTooltipBoundary] = useState<HTMLDivElement | null>(null);
  const attachRoot = useCallback((element: HTMLDivElement | null) => {
    rootRef.current = element;
    setTooltipBoundary(element);
  }, []);
  const panelRef = useRef<HTMLDivElement>(null);
  // A slot's list in the backpack's place, which can stay open beside a card.
  const slotListRef = useRef<HTMLDivElement>(null);
  const equippedRef = useRef<HTMLElement>(null);
  const backpackRef = useRef<HTMLElement>(null);
  const storageRef = useRef<HTMLElement>(null);
  const bagTitleRef = useRef<HTMLDivElement>(null);
  const bagToolsRef = useRef<HTMLDivElement>(null);
  const pinnedRef = useRef<HTMLElement>(null);
  const pinnedRowRef = useRef<HTMLDivElement>(null);
  const pinnedSlotsRef = useRef<HTMLDivElement>(null);
  const pageSwitchRef = useRef<HTMLDivElement>(null);
  const topEdgeRef = useRef<HTMLDivElement>(null);
  const bottomEdgeRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const keepsFocus = useRef(false);
  const sellTriggerRef = useRef<HTMLButtonElement>(null);
  // Toggling an equip twice reverses it on the server, so one change is sent at a time.
  const equipInFlight = useRef(false);
  const hasFinePointer = useMediaQuery("(any-pointer: fine)");
  const { setFavorite, pendingIds: favoritePendingIds } = useFavoriteItem();

  const { equip, merge, isEquipping } = useItemActions({
    useritem: undefined,
    onDone: () => {},
    prepareGearChange,
  });
  const equipOnce = (
    input: { userItemId: string; slot?: ItemSlot },
    onSettled?: () => void,
  ) => {
    if (equipInFlight.current) return;
    const item = userItems.find((ui) => ui.id === input.userItemId);
    if (!item) return;
    // A free pouch or accessory place may have been filled in another tab.
    const expectsEmptySlot = input.slot && itemSlots.freeSlots.includes(input.slot);
    equipInFlight.current = true;
    // Released by this equip alone; other actions settling must not open the guard.
    equip(
      {
        ...input,
        expectedEquipped: item.equipped,
        ...(expectsEmptySlot && { expectsEmptySlot }),
      },
      {
        onSettled: () => {
          equipInFlight.current = false;
          onSettled?.();
        },
      },
    );
  };
  const {
    hotkeys,
    assign: assignHotkey,
    dialog: hotkeyDialog,
  } = useHotkeyAssignment(
    Object.fromEntries(userItems.map((ui) => [ui.itemId, ui.item.name])),
  );
  // Select mode ticks stacks for a bulk sale or storage move instead of opening them.
  const [isSelecting, setIsSelecting] = useState(false);
  const [tickedIds, setTickedIds] = useState<string[]>([]);
  // The stacks the picking panel shows with its filters and search, for ticks by rarity.
  const [shownInPicking, setShownInPicking] = useState<string[]>([]);
  const [reviewIds, setReviewIds] = useState<string[] | null>(null);
  // Separating surplus before a bulk sale creates stacks the sold-stack patch cannot know.
  const splitBeforeSale = useRef(false);
  const {
    keepOnStack,
    isSplitting: isSplittingSurplus,
    refreshInventory,
  } = useSplitBeforeSale();
  const { sellMany, isSelling: isSellingMany } = useBulkSellItems({
    onSold: (result) => {
      // Stacks that stayed remain selected so the player can see why and retry.
      const stayed = result.refused.map((entry) => entry.userItemId);
      setTickedIds((ids) => ids.filter((id) => stayed.includes(id)));
      if (stayed.length === 0) setIsSelecting(false);
    },
    onSettled: () => {
      setReviewIds(null);
      if (splitBeforeSale.current) {
        splitBeforeSale.current = false;
        void refreshInventory();
      }
    },
  });
  const isSelling = isSellingMany || isSplittingSurplus;
  // On screen, the home's list itself shows what a move did.
  const isStorageShown =
    mode === "home" && !!home && (!isNarrow || homeSide === "home");
  // The last move sent: its stacks, whether they were the ticked ones, and which ticked
  // stacks it left behind and why, for the result message.
  const lastMove = useRef<{
    userItemIds: string[];
    toHome: boolean;
    isSelection: boolean;
    staying: { userItemId: string; reason: string }[];
  }>({
    userItemIds: [],
    toHome: false,
    isSelection: false,
    staying: [],
  });
  // Stacks that just arrived, marked for a moment where they landed.
  const [arrivedIds, setArrivedIds] = useState<string[]>([]);
  useEffect(() => {
    if (arrivedIds.length === 0) return;
    const timer = setTimeout(() => setArrivedIds([]), 2500);
    return () => clearTimeout(timer);
  }, [arrivedIds]);
  const { moveItems, isMoving } = useHomeStorageMove({
    onMoved: (result) => {
      // A refused request moved nothing; stacks that stayed remain selected for a retry.
      if (!result.success) return;
      const moved = result.movedUserItemIds ?? [];
      const sent = lastMove.current;
      setArrivedIds(moved);
      if (
        moved.length > 1 ||
        sent.staying.length > 0 ||
        (moved.length === 1 && result.refused.length === 0 && !isStorageShown)
      ) {
        showMutationToast({
          success: true,
          message: moveResultMessage(
            moved.map((id) => nameOf(id)),
            sent.staying.map((entry) => ({
              name: nameOf(entry.userItemId),
              reason: entry.reason,
            })),
            sent.toHome,
          ),
        });
      }
      const stayed = result.refused.map((entry) => entry.userItemId);
      if (!sent.isSelection) {
        // One stack moved from its card, menu or key takes only its own tick along.
        const left = sent.userItemIds.filter((id) => !stayed.includes(id));
        setTickedIds((ids) => ids.filter((id) => !left.includes(id)));
        return;
      }
      const left = [...stayed, ...sent.staying.map((entry) => entry.userItemId)];
      setTickedIds((ids) => ids.filter((id) => left.includes(id)));
      if (left.length === 0) setIsSelecting(false);
    },
  });
  /** Every move goes through here, so its message is about this move and no other. */
  const move = (
    userItemIds: string[],
    toHome: boolean,
    /** For the ticked stacks: those among them that stay. */
    staying?: { userItemId: string; reason: string }[],
  ) => {
    if (!moveItems(userItemIds, toHome)) return;
    lastMove.current = {
      userItemIds,
      toHome,
      isSelection: !!staying,
      staying: staying ?? [],
    };
  };
  const nameOf = (userItemId: string) => {
    const ui = [...userItems, ...(home?.items ?? [])].find(
      (row) => row.id === userItemId,
    );
    return ui ? applyActiveVariant(ui).name : "a stack";
  };
  // Selection applies to the active inventory only.
  const listItems = isHome ? home.items : bagItems;
  // Cards sell only their surplus copies, judged across all stacks of the card. A stack
  // that also holds deck copies sells only its surplus, which is split off first.
  const kessenSale = (ui: UserItemWithRelations) => {
    const sale = cardSale(ui, userItems);
    return {
      reason: isEarnedKessenPack(ui.item)
        ? EARNED_PACK_BLOCK_REASON
        : cardSaleBlockReason(sale),
      stack: sale?.kind === "mixed" ? { ...ui, quantity: sale.surplus } : ui,
    };
  };
  const sellBlock = (ui: UserItemWithRelations, sale = kessenSale(ui)) =>
    sale.reason ?? bulkSellBlockReason(ui, userData.farmCurrency);
  const forSale = (ui: UserItemWithRelations) => kessenSale(ui).stack;
  const sellPriceOf = (stack: UserItemWithRelations) =>
    calcItemSellingPrice(userData, stack, userData.village?.structures);
  const sellSelection = async (userItemIds: string[]) => {
    // Splitting keeps the surplus on the selected stack, so the sale keeps its ids; the
    // deck copies move to the new stack.
    for (const userItemId of userItemIds) {
      const ui = userItems.find((row) => row.id === userItemId);
      const sale = ui ? cardSale(ui, userItems) : null;
      if (sale?.kind !== "mixed") continue;
      splitBeforeSale.current = true;
      const result = await keepOnStack(userItemId, sale.surplus);
      if (!result.success) {
        showMutationToast({ ...result, variant: "destructive" });
        splitBeforeSale.current = false;
        setReviewIds(null);
        void refreshInventory();
        return;
      }
    }
    sellMany(userItemIds);
  };
  /** A short note on card tiles: the surplus a stack holds. */
  const cardTag = (ui: UserItemWithRelations) => {
    const sale = cardSale(ui, userItems);
    if (sale?.kind === "surplus") return "Surplus";
    if (sale?.kind === "mixed") return `${sale.surplus} surplus`;
    return undefined;
  };
  // A card's surplus is the more useful note, so it takes the tag's place.
  const backpackTag = (ui: UserItemWithRelations) =>
    cardTag(ui) ?? (isNewItem(ui.receivedAt, lastVisit) ? NEW_TAG : undefined);
  // Selection permits either action; storing a farm seed does not require buying it back.
  // Cards stay in the card collection, so only their sale can be selected.
  // Why a stack on one side cannot be ticked: stored stacks are taken out, carried ones
  // sold or stored.
  const selectBlockReasonIn = (place: ItemsPlace) => (ui: UserItemWithRelations) => {
    // Favorites can be ticked by hand; ticking by rarity leaves them out.
    if (place === "home") return null;
    const reason = sellBlock(ui);
    return reason &&
      ui.item.itemType !== "CARD" &&
      home &&
      !home.blockReason(ui.id, true)
      ? null
      : reason;
  };
  // Stacks sold elsewhere or in another bag leave the selection.
  const selectedItems = listItems.filter((ui) => tickedIds.includes(ui.id));
  const selectedIds = selectedItems.map((ui) => ui.id);
  // One selection serves both actions, so each takes the stacks it can and leaves the rest.
  const sellableItems = selectedItems.filter((ui) => !sellBlock(ui));
  const saleTotals = bulkSellTotals(
    sellableItems.map(forSale),
    userData,
    userData.village?.structures,
  );
  // One request takes a limited number of stacks, and so does a selection. Each toggle
  // builds on the one before: a card's stacks in the sale's review toggle in one go.
  const toggleTicked = (userItemId: string) =>
    setTickedIds((ids) =>
      toggleTick(
        ids.filter((id) => listItems.some((ui) => ui.id === id)),
        userItemId,
        MAX_BULK_SELL_ITEMS,
      ),
    );
  const stopSelecting = () => {
    setIsSelecting(false);
    setTickedIds([]);
  };
  const switchPlace = (place: ItemsPlace) => {
    stopSelecting();
    home?.onPlaceChange(place);
  };
  const plannedMove =
    home && isSelecting && !home.unreachableReason
      ? home.planMove(selectedIds, !isHome, MAX_BULK_SELL_ITEMS)
      : null;
  const staying = (plannedMove?.staying ?? []).filter((entry) =>
    selectedIds.includes(entry.userItemId),
  );
  const stayingIds = new Set(staying.map((entry) => entry.userItemId));
  const selectionFor = (place: ItemsPlace) =>
    isSelecting && (home?.place ?? "backpack") === place
      ? {
          ids: selectedIds,
          onToggle: toggleTicked,
          blockReason: selectBlockReasonIn(place),
          onShown: setShownInPicking,
          // A carried stack without room at home can still be sold, so only stacks being
          // taken out are marked.
          noticeFor: (ui: UserItemWithRelations) =>
            place === "home" && stayingIds.has(ui.id) ? "No room" : undefined,
        }
      : undefined;

  // Equipment can be inspected from either list. Keep the opened storage side so a moved
  // stack closes its panel even when it appears in the other inventory immediately.
  const inspectable = [...userItems, ...(home?.items ?? [])];
  const openedView = itemList && !listedAs ? withoutList(opened.view) : opened.view;
  const inspected =
    opened.bag === bag && openedView.kind === "item"
      ? inspectable.find(
          (ui) =>
            ui.id === openedView.userItemId && ui.storedAtHome === opened.storedAtHome,
        )
      : undefined;
  const view: ItemsView =
    opened.bag !== bag
      ? { kind: "backpack" }
      : openedView.kind === "item" && !inspected
        ? cardClosed(openedView)
        : openedView;
  const hasPanel = view.kind !== "backpack";
  // The slot whose list is open, alone or beside the card of one of its items.
  const listedSlot =
    view.kind === "slot"
      ? view.slot
      : view.kind === "item" && !isNarrow
        ? view.list
        : undefined;
  // Look mode puts cosmetics on the figure and the cosmetic collection beside it.
  const isLook = mode === "look";
  const isHomeOpen = mode === "home" && !!home;
  const shownMode: ItemsMode = mode === "home" && !home ? "gear" : mode;
  // The character panel folds in Gear mode; Look mode keeps the doll in view.
  // Beside the backpack it folds to a small board while a card is open below it.
  const isFolded = view.kind === "item" && !isNarrow && shownMode === "gear";
  const isRail = isCollapsed && shownMode === "gear" && !isFolded;
  const figureLayout: FigureLayout = isNarrow
    ? isRail
      ? "strip"
      : "board"
    : isRail
      ? "rail"
      : isFolded
        ? "board"
        : "doll";
  // What is open is about these slots: the one listed or worn in, else where the item fits.
  const openedSlots: ItemSlot[] =
    view.kind === "slot"
      ? [view.slot]
      : !inspected
        ? []
        : inspected.equipped === "NONE"
          ? offeredSlots(inspected.item, itemSlots)
          : [inspected.equipped];
  const isPouchOpen = isPouchOnly(openedSlots);
  // A slot's list is about the slots, and with the pouch full the card's item replaces one
  // of its places, which is picked there.
  const isUsingSlots =
    view.kind === "slot" ||
    (inspected?.equipped === "NONE" && needsPouchPick(openedSlots, itemSlots));
  const isGearFolded = keepsGearFolded && !isUsingSlots;
  const sheetFrame = usePortalContainer();
  // A sheet opened without the block takes its room, unless it needs the slots.
  const coversBlock = hasPanel && !!opened.isWhole && !isUsingSlots;
  const { isBlockIn, dock, undock, keepPlace, refold, restartList, ...strip } =
    useGearStrip({
      isEnabled: isNarrow && canStick,
      isGear: shownMode === "gear",
      isSelecting,
      isFolded: isGearFolded,
      staysFolded: keepsGearFolded,
      isNeeded: shownMode === "gear" && hasPanel && !coversBlock,
      isFrozen: hasPanel,
      repeated: (withSlots) => {
        const panel = equippedRef.current;
        if (shownMode === "gear")
          return withSlots
            ? panel?.querySelector('[data-slot="KEYSTONE"]')?.closest("div")
            : (characterToggleIn(panel) ?? pageSwitchRef.current);
        return (
          rootRef.current?.querySelector("[data-home-tabs]") ?? pageSwitchRef.current
        );
      },
      block: pinnedRef,
      character: equippedRef,
      row: pinnedRowRef,
      slots: pinnedSlotsRef,
      bag: backpackRef,
      bagTitle: bagTitleRef,
      tools: bagToolsRef,
      topEdge: topEdgeRef,
      bottomEdge: bottomEdgeRef,
      sheetFrame,
    });
  // Where the gear can pin, the sheet opens under it and leaves it in use.
  const canDock = isNarrow && shownMode === "gear" && strip.pinsRow;
  const isDocked = canDock && hasPanel && !coversBlock;
  // A slot's list can open from the page's top, where the block has no place yet. The page
  // then stays at the slots until the sheet closes, also for a card opened from the list.
  const [isAtSlots, setIsAtSlots] = useState(false);
  const staysAtSlots = isDocked && (isUsingSlots || isAtSlots);
  if (isAtSlots !== staysAtSlots) setIsAtSlots(staysAtSlots);
  useLayoutEffect(() => {
    if (!isAtSlots) return;
    dock();
    return undock;
  }, [isAtSlots, dock, undock]);
  // One height for every card and list: what is free below the gear, or all of it.
  const sheetTop = strip.top + (coversBlock ? 0 : strip.height) + SHEET_GAP;
  // Cards stay in the card collection, so a list of cards has nothing to store.
  // Away from home only the Home mode, which says why, offers a move.
  const canStoreHere =
    isHome ||
    ((isHomeOpen || !home?.unreachableReason) &&
      bag !== "cards" &&
      !listItems.every((ui) => ui.item.itemType === "CARD"));
  // Battles unequip worn gear and hide weapons whose mastery gate is unmet; activated
  // skills count toward masteries as they do there.
  const wearer = { ...userData, items: userItems };
  const effectRows = gearEffectRows(userItems, wearer, itemSlots);
  // The character as the sprite renderer sees it, wearing the current inventory.
  const wearerLook = {
    ...userData,
    cosmeticSlots,
    items: userItems,
  };
  // Hidden items show only to content staff, as everywhere else items are listed.
  const choosable = canChangeContent(getContentRole(userData))
    ? userItems
    : userItems.filter((ui) => !ui.item.hidden);

  // Panels sit beside the figure when there is room, else in a bottom sheet above the
  // layout's own navigation.
  useLayoutEffect(() => {
    const root = rootRef.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    // Measured before the first paint, so a phone never flashes the wide layout.
    if (root.clientWidth > 0) setIsNarrow(isNarrowPage(root.clientWidth));
    setCanStick(holdsSticky(root));
    const observer = new ResizeObserver(([entry]) => {
      if (entry) setIsNarrow(isNarrowPage(entry.contentRect.width));
    });
    observer.observe(root);
    return () => observer.disconnect();
  }, []);

  /**
   * Opens a panel and remembers the tile or slot it was opened from; where clicks do not
   * focus that is the page body, which gives none. Null, for what the open panel itself
   * leads to, keeps that panel's opener.
   */
  const openView = (
    next: ItemsView,
    opener: Element | null = document.activeElement,
  ) => {
    if (opener instanceof HTMLElement) returnFocusRef.current = opener;
    const list = itemSlotListed(next);
    setListedAs(
      list ? { isAccessory: list === itemSlots.accessorySlot, loadoutId } : null,
    );
    setOpened({
      bag,
      view: next,
      isWhole: !isBlockIn(),
      storedAtHome:
        next.kind === "item"
          ? inspectable.find((ui) => ui.id === next.userItemId)?.storedAtHome
          : undefined,
    });
  };
  /**
   * Opens a stack's card and then one of its actions: a confirmation or dialog opens
   * (sale, drop, meal, split, variants), the rest get focus. Waits for the card to mount.
   */
  const openCardAction = (
    userItemId: string,
    action: CardAction,
    opener?: Element | null,
  ) => {
    openView(
      // A card that is already open keeps its slot and the list beside it.
      view.kind === "item" && view.userItemId === userItemId
        ? view
        : { kind: "item", userItemId },
      opener ?? null,
    );
    const run = (framesLeft: number) => {
      const target = panelRef.current?.querySelector<HTMLElement>(
        `[data-card-item="${userItemId}"] [data-card-action="${action}"]`,
      );
      if (!target) {
        if (framesLeft > 0) requestAnimationFrame(() => run(framesLeft - 1));
        return;
      }
      if (FOCUSED_ACTIONS.includes(action)) {
        target.scrollIntoView({ block: "nearest" });
        (target.matches("button") ? target : target.querySelector("button"))?.focus();
      } else {
        target.click();
      }
    };
    requestAnimationFrame(() => run(30));
  };
  const closeView = () => setOpened({ bag, view: { kind: "backpack" } });
  /** Closes a card: back to the slot's list it was opened from, if that is still there. */
  const closeCard = () => {
    if (view.kind !== "item" || !listedSlot) return closeView();
    // An action may finish after the player has moved on, so only an open card closes.
    setOpened((old) =>
      old.view.kind === "item" ? { bag: old.bag, view: cardClosed(old.view) } : old,
    );
  };
  /**
   * Once a panel has closed and left with its focus: back to the tile or slot that opened
   * it, or that slot where it stands now, which is the page's own once the pinned block has
   * left. Focus the player has put elsewhere stays there.
   */
  const returnFocus = () => {
    const opener = returnFocusRef.current;
    returnFocusRef.current = null;
    if (document.activeElement !== document.body) return;
    const isGone = !isBlockIn() && pinnedRef.current?.contains(opener);
    const target =
      opener?.isConnected && !isGone
        ? opener
        : opener?.dataset.slot &&
          equippedRef.current?.querySelector<HTMLElement>(
            `[data-slot="${opener.dataset.slot}"]`,
          );
    // On phones the page returns to its own place, so focus does not move it.
    if (target) target.focus({ preventScroll: isNarrow });
  };
  /** A tile opens its item's card and, while that is open, closes it again. */
  const toggleItem = (userItemId: string) =>
    inspected?.id === userItemId ? closeView() : openView({ kind: "item", userItemId });
  /** Retarget the open card and its slot list while keeping focus on the same item. */
  const pickSlot = (slot: ItemSlot) => {
    if (!inspected) return;
    keepsFocus.current = true;
    // A full pouch's item can take the empty accessory place, whose list is not about it.
    const isOtherList =
      slot === itemSlots.accessorySlot && inspected.item.itemType !== "ACCESSORY";
    const list = listedSlot && (isOtherList ? listedSlot : slot);
    openView({ kind: "item", userItemId: inspected.id, slot, list }, null);
  };

  // However a panel closed; a sheet keeps the focus until it has slid away.
  useEffect(() => {
    if (!hasPanel && !isNarrow) returnFocus();
  }, [hasPanel]);

  // Opening or reselecting a panel moves focus there so Escape and Tab work there; picking
  // another slot for the same card leaves it on the slot or button that did.
  useEffect(() => {
    const { view: next } = opened;
    const list = next.kind === "slot" ? slotListRef.current : null;
    const shown = list ?? panelRef.current;
    const isSlotPick = keepsFocus.current;
    keepsFocus.current = false;
    if (next.kind === "backpack" || !shown || isSlotPick) return;
    // Back from a card, the list stands as it was, with the focus on that card's row.
    const row =
      next.kind === "slot" && next.from
        ? list?.querySelector<HTMLElement>(`[data-picker-item="${next.from}"]`)
        : null;
    if (row) return row.focus({ preventScroll: true });
    shown.scrollTop = 0;
    // A sheet takes focus itself, so its close button does not open with a focus ring.
    const target = isNarrow ? shown : shown.querySelector<HTMLElement>("button");
    target?.focus({ preventScroll: true });
    if (!isNarrow) shown.scrollIntoView?.({ block: "nearest" });
  }, [opened]);

  // Another slot's list starts at its top, or at the item whose card stays open.
  useEffect(() => {
    const list = slotListRef.current;
    if (!listedSlot || !list) return;
    list.scrollTop = 0;
    list
      .querySelector<HTMLElement>('[data-picker-item][aria-current="true"]')
      ?.scrollIntoView?.({ block: "nearest" });
  }, [listedSlot]);

  // Unfolding the rail narrows the list beside it, so what was opened there is brought back
  // into view. The backpack under a slot's list stays where it was, also once that list
  // closes by itself.
  const isListOpen = !!listedSlot;
  useEffect(() => {
    if (!isFolded || !isCollapsed) return;
    const opener = isListOpen
      ? slotListRef.current?.querySelector('[data-picker-item][aria-current="true"]')
      : backpackRef.current?.querySelector('[data-user-item-id][aria-pressed="true"]');
    opener?.scrollIntoView?.({ block: "nearest" });
  }, [isFolded, isCollapsed]);

  // Beside the lists; a sheet closes itself. With nothing open, an open search closes first
  // and then selecting ends.
  useEscapeKey(
    ({ target }) => {
      if (isTyping() || isOverlayOpen()) return false;
      if (!hasPanel) {
        if (rootRef.current?.querySelector('input[type="search"]')) return false;
        // The select panel leaves and its list's tiles are built anew; focus in them goes to
        // that list's Select button.
        const list =
          rootRef.current?.querySelector("[data-select-panel]")?.parentElement;
        const focused = document.activeElement?.closest(
          "[data-select-panel], [data-user-item-id]",
        );
        if (focused && list?.contains(focused))
          list.querySelector<HTMLElement>("[data-select-tool]")?.focus();
        stopSelecting();
      }
      // From a slot's list the card opened out of it closes along.
      else if (slotListRef.current?.contains(target as Node)) closeView();
      else closeCard();
      return true;
    },
    (hasPanel && !isNarrow) || isSelecting,
  );

  const pointedTile = usePointedTile({
    carried: userItems,
    stored: home?.items,
    isCardOpen: !!inspected,
    isListOpen,
  });
  // An open card takes every item key. Without one they act on the tile pointed at, which
  // gets the focus back once what a key opened closes.
  useItemShortcuts({
    isEnabled: hasFinePointer && mode !== "look",
    target: () => (inspected ? undefined : pointedTile()),
    onKey: (key, tile) => {
      // The page locks while it reloads equipment; keys wait for fresh rows like clicks do.
      if (rootRef.current?.closest("[inert]")) return false;
      if (key === "search") {
        // Under a slot's list or a sheet the backpack's search is out of sight.
        if (listedSlot || (hasPanel && isNarrow)) return false;
        // A Home card covers the other list, which can still have an open field.
        const root =
          isHomeOpen && inspected
            ? inspected.storedAtHome
              ? storageRef.current
              : backpackRef.current
            : rootRef.current;
        const field = root?.querySelector<HTMLInputElement>('input[type="search"]');
        // Opening the field puts the cursor in it.
        if (field) field.focus();
        else root?.querySelector<HTMLElement>("[data-search-tool]")?.click();
        return true;
      }
      const ui =
        inspected ?? inspectable.find((row) => row.id === tile?.dataset.userItemId);
      if (!ui) return false;
      // While selecting, a click ticks a tile, so of its keys only the star's acts.
      if (isSelecting && !inspected && key !== "favorite") return false;
      const equippedIn = ui.equipped === "NONE" ? undefined : ui.equipped;
      switch (key) {
        case "equip":
          // The open card's own button, so key and button always fill the same slot.
          if (inspected) {
            const button = panelRef.current?.querySelector<HTMLButtonElement>(
              '[data-card-action="equip"]:enabled',
            );
            button?.click();
            return !!button;
          }
          // In Home the cards are about storing, with the gear out of view.
          if (
            isHomeOpen ||
            equippedIn ||
            ui.storedAtHome ||
            fittingSlots(ui.item).length === 0
          ) {
            return false;
          }
          // Pouch and accessory go where they are shown to, and without a free place the
          // key replaces what the card's button would.
          equipOnce({
            userItemId: ui.id,
            ...((ui.item.slot === "ITEM" ||
              !findFreeEquipSlot(ui.item.slot, userItems)) && {
              slot: cardTargetSlot(ui.item, itemSlots),
            }),
          });
          return true;
        case "unequip":
          if (!equippedIn) return false;
          equipOnce({ userItemId: ui.id, slot: equippedIn });
          return true;
        case "change":
          if (!equippedIn) return false;
          openView({ kind: "slot", slot: equippedIn }, tile ?? null);
          return true;
        case "favorite":
          if (!favoritePendingIds.includes(ui.id)) setFavorite(ui.id, !ui.isFavorite);
          return true;
        case "sell": {
          // Selling always confirms: open the card and its sale dialog. Drops have no key.
          const sale = kessenSale(ui);
          if (sale.reason || sellPriceOf(sale.stack) <= 0) return false;
          if (ui.storedAtHome && home?.unreachableReason) return false;
          openCardAction(ui.id, "sell", tile);
          return true;
        }
        case "store":
          if (!home || equippedIn || home.blockReason(ui.id, !ui.storedAtHome)) {
            return false;
          }
          move([ui.id], !ui.storedAtHome);
          return true;
        case "merge":
          if (!canMergeStacks(ui, userItems)) return false;
          merge({ itemId: ui.itemId });
          return true;
        case "hotkey":
          if (!canSetItemHotkey(ui)) return false;
          setHotkey(ui);
          return true;
        default:
          return false;
      }
    },
  });

  const masteryWarning = (userItem: UserItemWithRelations) => {
    if (userItem.equipped === "NONE") return undefined;
    if (!hasRequiredSkill(userItem.item, wearer)) {
      return "Unusable in battle: activate the required skill";
    }
    const missing = gearMissingMastery(userItem, wearer);
    if (!missing) return undefined;
    const current = Math.floor(missing.current).toLocaleString();
    return `Unusable in battle: requires ${missing.required.toLocaleString()} ${missing.label} (you have ${current})`;
  };
  // The server refuses gear at its equip limit, gear whose skill, level or bloodline the
  // character lacks, a second item of a kind worn only once, and gear whose mastery is unmet
  // once the slot's current item is removed.
  const getBlockedReason = (userItem: UserItemWithRelations, slot: ItemSlot) => {
    const limit = equipLimitReason(userItem, userItems, itemSlots);
    if (limit) return limit;
    if (!hasRequiredSkill(userItem.item, wearer))
      return "Needs a skill you have not activated";
    if (userItem.item.requiredLevel > userData.level)
      return `Needs level ${userItem.item.requiredLevel}`;
    if (userItem.item.bloodlineId && userItem.item.bloodlineId !== userData.bloodlineId)
      return "Needs a bloodline you do not have";
    const category =
      secondAccessoryReason(userItem, userItems) ??
      equipCategoryReason(userItem, userItems);
    if (category) return category;
    const missing = gearMissingMastery(userItem, {
      ...wearer,
      items: userItems.filter((ui) => ui.equipped !== slot),
    });
    return missing
      ? `Needs ${missing.required.toLocaleString()} ${missing.label}`
      : null;
  };

  /** Why an item cannot go into a slot; between the hands two weapons trade places. */
  const slotBlockedReason = (userItem: UserItemWithRelations, slot: ItemSlot) =>
    isHandSwap(userItem.equipped, slot) ? null : getBlockedReason(userItem, slot);
  const equipInto = (userItemId: string, slot: ItemSlot) =>
    equipOnce({ userItemId, slot });

  const setHotkey = (userItem: UserItemWithRelations) =>
    assignHotkey({ id: userItem.itemId, name: userItem.item.name, kind: "item" });
  const withMenu = (userItem: UserItemWithRelations, trigger: React.ReactNode) => (
    <ItemContextMenu
      userItem={userItem}
      allUserItems={userItems}
      userData={userData}
      getBlockedReason={slotBlockedReason}
      onInspect={(userItemId, trigger, action) =>
        action
          ? openCardAction(userItemId, action, trigger)
          : openView({ kind: "item", userItemId }, trigger)
      }
      storage={
        isHomeOpen && home && userItem.equipped === "NONE"
          ? {
              blockReason: () => home.blockReason(userItem.id, !userItem.storedAtHome),
              isUnreachable: !!home.unreachableReason,
              destination: (() => {
                const to = home.destinationOf?.(userItem, !userItem.storedAtHome);
                return to ? `${to.label} ${to.used}/${to.max}` : undefined;
              })(),
              onMove: () => {
                move([userItem.id], !userItem.storedAtHome);
              },
            }
          : undefined
      }
      onFavorite={(target) => setFavorite(target.id, !target.isFavorite)}
      onEquip={equipInto}
      onUnequip={equipInto}
      onMerge={(target) => merge({ itemId: target.itemId })}
      onSetHotkey={setHotkey}
    >
      {trigger}
    </ItemContextMenu>
  );

  const panelTitle =
    view.kind === "slot"
      ? `Change ${slotName(view.slot, itemSlots)}`
      : view.kind === "look"
        ? `Look: ${slotName(view.slot, itemSlots)}`
        : view.kind === "cosmetic"
          ? "Cosmetic"
          : inspected
            ? applyActiveVariant(inspected).name
            : "Item";
  const slotPicker = listedSlot && (
    <SlotPicker
      slot={listedSlot}
      userItems={choosable}
      getBlockedReason={slotBlockedReason}
      onEquip={equipInto}
      isNew={(ui) => isNewItem(ui.receivedAt, lastVisit)}
      onUnequip={equipInto}
      openedId={inspected?.id}
      // Like a tile, the opened item's row closes its card again.
      onInspect={(userItemId) =>
        inspected?.id === userItemId
          ? closeCard()
          : openView(
              {
                kind: "item",
                userItemId,
                slot: listedSlot,
                list: isNarrow ? undefined : listedSlot,
              },
              null,
            )
      }
      onClose={closeView}
      isPending={isEquipping}
    />
  );
  const panel = (
    <>
      {view.kind === "cosmetic" && (
        <CosmeticCard
          itemId={view.itemId}
          variantId={view.variantId}
          user={wearerLook}
          onClose={closeView}
        />
      )}
      {view.kind === "look" && (
        <CosmeticSlotPicker slot={view.slot} user={wearerLook} onClose={closeView} />
      )}
      {view.kind === "slot" && slotPicker}
      {inspected && (
        <ItemInspector
          onEvolutionResult={evolutionFeedback.report}
          key={inspected.id}
          userItem={inspected}
          allUserItems={userItems}
          userData={userData}
          onClose={closeCard}
          // A finished equip leads back to the backpack, also from a slot's list.
          onEquip={(input) => equipOnce(input, closeView)}
          equipSlot={view.kind === "item" ? view.slot : undefined}
          getBlockedReason={(slot) => slotBlockedReason(inspected, slot)}
          onPickSlot={pickSlot}
          prepareGearChange={prepareGearChange}
          isEquipping={isEquipping}
          onSetHotkey={setHotkey}
          masteryWarning={masteryWarning(inspected)}
          homeMove={
            home &&
            // Away from home only the Home mode, which says why, offers a move.
            (isHomeOpen || !home.unreachableReason) &&
            inspected.equipped === "NONE" &&
            inspected.item.itemType !== "FURNITURE" &&
            (inspected.item.itemType !== "CARD" || inspected.storedAtHome)
              ? {
                  blockedReason: home.blockReason(
                    inspected.id,
                    !inspected.storedAtHome,
                  ),
                  isUnreachable: !!home.unreachableReason,
                  isMoving,
                  onMove: () => {
                    move([inspected.id], !inspected.storedAtHome);
                  },
                  destination: home.destinationOf?.(inspected, !inspected.storedAtHome),
                }
              : undefined
          }
          isStorageView={isHomeOpen}
          onPackReveal={setPackReveal}
          onInspectStack={(userItemId) => openView({ kind: "item", userItemId }, null)}
          isNew={isNewItem(inspected.receivedAt, lastVisit)}
          favorite={
            <Button
              variant="ghost"
              size="icon"
              className="h-[32px] w-[32px]"
              aria-label={
                inspected.isFavorite ? "Remove from favorites" : "Add to favorites"
              }
              aria-pressed={!!inspected.isFavorite}
              disabled={favoritePendingIds.includes(inspected.id)}
              onClick={() => setFavorite(inspected.id, !inspected.isFavorite)}
            >
              <Star
                className={cn(
                  "h-[20px] w-[20px]",
                  inspected.isFavorite
                    ? "fill-amber-400 text-amber-600"
                    : "text-muted-foreground",
                )}
                aria-hidden
              />
            </Button>
          }
          onChangeItem={(slot) => openView({ kind: "slot", slot }, null)}
        />
      )}
    </>
  );

  // Hover summaries show only while nothing else holds the player's attention; the slots
  // follow the opened item, else the one under the pointer, until a drag has its own.
  const showsTooltips = hasFinePointer && !hasPanel && !dragging && !isSelecting;
  const fitItem = dragging ? null : (inspected ?? (showsTooltips ? hovered : null));
  const summaryOf = (ui: UserItemWithRelations) => {
    const sale = kessenSale(ui);
    const price = sellBlock(ui, sale) ? 0 : sellPriceOf(sale.stack);
    return (
      <ItemTooltip
        userItem={ui}
        carried={userItems}
        sellPrice={price > 0 ? price : undefined}
      />
    );
  };
  const selectPanel = isSelecting ? (
    <SelectPanel
      shown={shownInPicking.flatMap((id) => listItems.find((ui) => ui.id === id) ?? [])}
      selectedIds={selectedIds}
      blockReason={selectBlockReasonIn(home?.place ?? "backpack")}
      onSelect={setTickedIds}
      notes={
        isHome
          ? [stayingNote(staying, "at home")]
          : [
              canStoreHere && home?.unreachableReason
                ? `Store: ${home.unreachableReason}`
                : null,
              stayingNote(staying, "in your bag"),
              unsellableNote(
                selectedItems
                  .filter((ui) => sellBlock(ui))
                  .map((ui) => `${applyActiveVariant(ui).name} ${sellBlock(ui)}`),
              ),
            ]
      }
      className={cn(PANEL_FOOT, canStick ? "sticky" : PANEL_FOOT_UNSTUCK)}
    >
      {home && canStoreHere && (
        <SelectAction
          variant={isHome ? "default" : "outline"}
          label={withCount(
            isHome ? "Take out" : "Store",
            plannedMove?.userItemIds.length ?? 0,
          )}
          disabled={!plannedMove?.userItemIds.length || isMoving}
          aria-busy={isMoving}
          onClick={() => {
            if (!plannedMove) return;
            move(plannedMove.userItemIds, !isHome, staying);
          }}
        />
      )}
      {!isHome && (
        <SelectAction
          ref={sellTriggerRef}
          label={
            sellableItems.length > 0
              ? withCount(bulkSellVerb(saleTotals), sellableItems.length)
              : "Sell or drop"
          }
          ryo={saleTotals.ryo}
          disabled={sellableItems.length === 0}
          onClick={() => setReviewIds(sellableItems.map((ui) => ui.id))}
        />
      )}
    </SelectPanel>
  ) : null;

  // Under the folded gear, as high as the character leaves it, and scrolling inside.
  const foldedPanel = isFolded && (
    <div className={cn(PANEL, "min-h-0 flex-1 overflow-hidden")}>
      <div
        ref={panelRef}
        data-items-panel
        className={cn(
          // The foot fades while more follows; its padding keeps the last line clear.
          "min-h-0 flex-1 overflow-y-auto [mask-image:linear-gradient(black_calc(100%-24px),transparent)] p-[12px] pb-[24px]",
          THIN_SCROLL,
        )}
      >
        {panel}
      </div>
    </div>
  );
  // Without a folding character a card or list takes a whole panel. In Home that is the
  // other list's, so the one the item came from stays in use; in Look it is the cosmetics',
  // beside the character trying them on. What it covers keeps its place underneath.
  const coveringPanel = hasPanel && !isNarrow && !isFolded && !listedSlot && (
    <div ref={panelRef} data-items-panel className={COVER}>
      {panel}
    </div>
  );
  // A slot's list covers the backpack, beside the character or a card opened from it.
  const slotListPanel = !isNarrow && slotPicker && (
    <div ref={slotListRef} data-items-panel className={COVER}>
      {slotPicker}
    </div>
  );
  // A worn item in the player's hand: the backpack takes it off.
  const wornDrag = dragging && dragging.equipped !== "NONE" ? dragging : null;
  const dropTargets = dragging
    ? dropTargetsFor(dragging, slotBlockedReason, itemSlots)
    : undefined;
  const startPicking = (place: ItemsPlace) => {
    closeView();
    switchPlace(place);
    setIsSelecting(true);
  };
  const changeMode = (next: ItemsMode) => {
    closeView();
    switchPlace("backpack");
    setHomeSide("home");
    setMode(next);
  };
  const changeHomeSide = (side: ItemsPlace) => {
    closeView();
    switchPlace(side);
    setHomeSide(side);
  };
  /** The Select tool of one list; selecting in one ends it in the other. */
  const selectToolFor = (place: ItemsPlace): SelectTool => {
    const isActive = isSelecting && (home?.place ?? "backpack") === place;
    return {
      isSelecting: isActive,
      onToggle: () => (isActive ? stopSelecting() : startPicking(place)),
    };
  };
  const goTo = (target: Element | null | undefined) =>
    target?.scrollIntoView({
      block: "start",
      behavior: getScrollBehavior(),
    });
  const goToBag = () => goTo(bagToolsRef.current);
  const focusCharacterToggle = () =>
    characterToggleIn(equippedRef.current)?.focus({ preventScroll: true });
  const characterToggle = (
    <CharacterToggle
      isHidden={isRail}
      layout={isFolded ? "doll" : figureLayout}
      onToggle={() => {
        setIsCollapsed(!isRail);
        // Hiding the folded character also closes the card under it.
        if (isFolded) {
          returnFocusRef.current = null;
          closeView();
        }
        // Each layout has a button of its own, so focus follows to the new one.
        requestAnimationFrame(focusCharacterToggle);
      }}
    />
  );
  /** From the pinned row: the whole character again, at the top of the page. */
  const showCharacter = () => {
    setIsCollapsed(false);
    keepPlace();
    // The strip leaves with its button, so focus moves to the character's own.
    if (hasPanel) closeView();
    goTo(rootRef.current);
    focusCharacterToggle();
  };
  /** Folds the pinned slots away or brings them back; without room there, the whole gear. */
  const foldGear = () => {
    const isFolding = strip.pinsSlots;
    const showsSlots = refold(() => setKeepsGearFolded(isFolding));
    if (!isFolding && !showsSlots) showCharacter();
  };
  /** From the pinned row: another mode, or another side of Home, from its top. */
  const startAtTop = (change: () => void, group = "[data-page-switch]") => {
    keepPlace();
    flushSync(change);
    rootRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
    // The pinned row leaves with its button, so focus moves to the one it stands in for.
    rootRef.current
      ?.querySelector<HTMLElement>(`${group} [aria-pressed="true"]`)
      ?.focus({ preventScroll: true });
  };
  // Look has no pouch and effects to fill the gear's height. Its character panel grows with
  // large text, and the cosmetics beside it take that height and scroll inside.
  const frameHeight = isLook ? "@min-[600px]:min-h-[510px]" : FRAME_HEIGHT;
  // Beside its slots the live character is small.
  const isSmallCharacter = figureLayout === "board" && !isLook;
  const figure = (layout: FigureLayout) => (
    <EquipmentFigure
      layout={layout}
      // The folded board leaves its card the room, unless that or the item being dragged is
      // for the pouch.
      hasPouch={
        !isFolded ||
        isPouchOpen ||
        (!!dragging && isPouchOnly(fittingSlots(dragging.item)))
      }
      character={
        <>
          <CharacterPreview
            bare={isSmallCharacter ? "small" : "large"}
            className={
              isSmallCharacter ? "h-[112px] w-[56px]" : "h-[200px] w-[112px] max-w-full"
            }
            label={isLook ? "Your look" : "Your gear"}
            user={isLook ? wearerLook : { ...wearerLook, cosmeticSlots: [] }}
          />
          {isSmallCharacter && (
            <span className="mt-auto pt-[6px]">
              <GearEffectsButton
                count={effectRows.length}
                isOpen={isEffectsOpen}
                controls={effectsId}
                onToggle={() => setIsEffectsOpen((open) => !open)}
              />
            </span>
          )}
        </>
      }
      look={
        isLook
          ? {
              slots: COSMETIC_SLOTS.map((entry) => entry.slot),
              cosmeticFor,
              isLoaded: !!wardrobe.data,
              below: <LookExtras />,
              wrap: (slot, tile) => (
                <LookSlotMenu
                  slot={slot}
                  onChoose={(target, trigger) =>
                    openView({ kind: "look", slot: target }, trigger)
                  }
                >
                  {tile}
                </LookSlotMenu>
              ),
            }
          : undefined
      }
      userItems={userItems}
      activeSlot={
        view.kind === "slot" || view.kind === "look"
          ? view.slot
          : inspected && inspected.equipped !== "NONE"
            ? inspected.equipped
            : undefined
      }
      dropTargets={dropTargets}
      fitSlots={
        fitItem && fitItem.equipped === "NONE" && !fitItem.storedAtHome
          ? dropTargetsFor(fitItem, slotBlockedReason, itemSlots)
          : undefined
      }
      targetSlot={
        !dragging && view.kind === "item" && inspected?.equipped === "NONE"
          ? cardTargetSlot(inspected.item, itemSlots, view.slot)
          : undefined
      }
      masteryWarning={masteryWarning}
      hotkeys={hotkeys.byAction}
      onSlotClick={(slot) => {
        if (isLook) return openView({ kind: "look", slot });
        // A pouch list can stay open while its card targets the empty accessory place.
        if (slot === listedSlot && (view.kind !== "item" || view.slot === slot))
          return closeView();
        // While a card is open its fitting slots choose where it goes.
        if (
          inspected?.equipped === "NONE" &&
          !inspected.storedAtHome &&
          dropTargetsFor(inspected, slotBlockedReason, itemSlots).includes(slot)
        )
          return pickSlot(slot);
        openView({ kind: "slot", slot });
      }}
      onDropItem={(userItemId, slot) => {
        setDragging(null);
        equipInto(userItemId, slot);
      }}
      onDragItem={
        hasFinePointer && !isNarrow && shownMode === "gear" ? setDragging : undefined
      }
      wrapTile={(_slot, userItem, tile) =>
        userItem
          ? withMenu(
              userItem,
              <ItemHoverSummary
                summary={showsTooltips ? () => summaryOf(userItem) : undefined}
                boundary={tooltipBoundary}
                side="right"
              >
                {tile}
              </ItemHoverSummary>,
            )
          : tile
      }
    />
  );
  const equippedPanel = (
    <section
      ref={equippedRef}
      aria-label="Equipped"
      className={cn(
        PANEL,
        // Slot badges stack inside the panel, never over the page's fixed navigation.
        "isolate",
        figureLayout === "rail"
          ? "min-h-[680px] items-center p-[6px]"
          : cn(
              isFolded ? "shrink-0" : frameHeight,
              "px-[10px] py-[12px] @min-[600px]:px-[12px]",
            ),
      )}
    >
      <h2 className="sr-only">Equipped</h2>
      {isLook ? (
        <LookActions user={wearerLook} />
      ) : figureLayout === "rail" ? (
        characterToggle
      ) : (
        // On phones they stay when the character is hidden by hand, so repairing stays in
        // reach.
        renderGearActions?.("panel", characterToggle, prepareGearChange)
      )}
      <TooltipProvider disableHoverableContent>{figure(figureLayout)}</TooltipProvider>
      {figureLayout === "doll" && !isLook && (
        <div className={cn("mt-auto min-h-0 overflow-y-auto", THIN_SCROLL)}>
          <GearEffects rows={effectRows} />
        </div>
      )}
      {isSmallCharacter && isEffectsOpen && (
        <div className={cn(isFolded && "max-h-[84px] overflow-y-auto", THIN_SCROLL)}>
          <GearEffectsList id={effectsId} rows={effectRows} />
        </div>
      )}
    </section>
  );

  const bagTitle = {
    icon: ShoppingBag,
    title: "Backpack",
    fill: bagUsage && `${bagUsage.used}/${bagUsage.max}`,
    isOver: bagUsage?.over,
    // Cards have a bag of their own, which the way to the backpack does not open.
    newCount: isNarrow
      ? choosable.filter(
          (ui) =>
            ui.equipped === "NONE" &&
            ui.item.itemType !== "CARD" &&
            isNewItem(ui.receivedAt, lastVisit),
        ).length
      : 0,
  };
  const homeTabs = isNarrow && home && (
    <HomeTabs
      side={homeSide}
      onChange={changeHomeSide}
      storage={{ fill: `${home.count}/${home.capacity}`, isOver: home.isOver }}
      backpack={{ fill: bagTitle.fill, isOver: bagTitle.isOver }}
    />
  );
  const isStorageCovered = !!coveringPanel && isHomeOpen && !inspected?.storedAtHome;
  const isBackpackCovered = !!slotListPanel || (!!coveringPanel && !isStorageCovered);
  const homePanel = home && (
    <section
      ref={storageRef}
      aria-label="Storage"
      className={cn(
        PANEL,
        FRAME_HEIGHT,
        "relative p-[12px]",
        isStorageCovered && UNDER_CARD,
      )}
    >
      {homeTabs}
      {home.unreachableReason && (
        <p className="bg-muted text-muted-foreground text-scaled-12 rounded-[10px] px-[10px] py-[8px]">
          View only: {home.unreachableReason}.
        </p>
      )}
      <BackpackList
        title={
          !homeTabs && (
            <PanelTitle
              icon={House}
              title="Storage"
              fill={`${home.count}/${home.capacity}`}
              isOver={home.isOver}
            />
          )
        }
        scope="home"
        label="Stored items"
        isStacked={isNarrow}
        searchLabel="Search storage"
        items={home.items}
        bag={home.bucket}
        bagNav={home.bagTabs}
        note={home.note}
        userData={userData}
        selectedId={inspected?.id}
        onSelect={toggleItem}
        wrapCard={withMenu}
        tooltipBoundary={tooltipBoundary}
        tooltipFor={showsTooltips ? summaryOf : undefined}
        favoritePendingIds={favoritePendingIds}
        selectTool={home.unreachableReason ? undefined : selectToolFor("home")}
        selection={selectionFor("home")}
        highlightIds={arrivedIds}
      />
      {isHome && selectPanel}
      {isStorageCovered && coveringPanel}
    </section>
  );

  const backpackPanel = (
    <section
      ref={backpackRef}
      aria-label={isLook ? "Cosmetics" : "Backpack"}
      className={cn(
        PANEL,
        isLook ? "@min-[600px]:h-0 @min-[600px]:min-h-full" : FRAME_HEIGHT,
        "relative p-[12px]",
        isBackpackCovered && UNDER_CARD,
      )}
      style={{ minHeight: strip.minBagHeight }}
    >
      {isHomeOpen && homeTabs}
      {isLook ? (
        <CosmeticCollection
          user={wearerLook}
          title={
            <PanelTitle
              icon={Shirt}
              title="Cosmetics"
              fill={wardrobe.data && `${wardrobe.data.owned.length} owned`}
            />
          }
          onOpen={(itemId, variantId, trigger) =>
            openView({ kind: "cosmetic", itemId, variantId }, trigger)
          }
        />
      ) : (
        <BackpackList
          items={bagItems}
          bag={backpackBag}
          bagNav={bagTabs}
          isStacked={isNarrow}
          pin={
            isNarrow && shownMode === "gear"
              ? {
                  ref: bagToolsRef,
                  isSticky: strip.pinsTools,
                  onNewList: restartList,
                  onSearchEnd: () => restartList(true),
                  onSearch: strip.raiseList,
                }
              : undefined
          }
          note={backpackNote}
          title={
            !(isHomeOpen && homeTabs) && (
              <div ref={bagTitleRef} data-bag-title>
                <PanelTitle {...bagTitle} onGoTo={isNarrow ? goToBag : undefined} />
              </div>
            )
          }
          selectTool={selectToolFor("backpack")}
          userData={userData}
          selectedId={inspected?.id}
          onSelect={toggleItem}
          onDragItem={hasFinePointer && !isHomeOpen ? setDragging : undefined}
          wrapCard={withMenu}
          tagFor={backpackTag}
          isNewItem={(ui) => isNewItem(ui.receivedAt, lastVisit)}
          onFavorite={(ui) => setFavorite(ui.id, !ui.isFavorite)}
          favoritePendingIds={favoritePendingIds}
          tooltipBoundary={tooltipBoundary}
          onHoverItem={(ui) => setHoveredId(ui?.id ?? null)}
          tooltipFor={showsTooltips ? summaryOf : undefined}
          selection={selectionFor("backpack")}
          highlightIds={arrivedIds}
        />
      )}
      {!isLook && !isHome && selectPanel}
      {isBackpackCovered && coveringPanel}
      {slotListPanel}
      {wornDrag && (
        <UnequipDrop
          onDrop={() => {
            setDragging(null);
            equipOnce({ userItemId: wornDrag.id, slot: wornDrag.equipped });
          }}
        />
      )}
    </section>
  );

  const page = (
    <div
      ref={attachRoot}
      data-items-page
      className={cn(
        "@container/page relative isolate flex flex-col gap-[12px]",
        PAGE_EDGES,
        !isNarrow && PAGE_END,
      )}
      style={
        {
          "--items-strip": `${strip.height}px`,
        } as React.CSSProperties
      }
    >
      {isNarrow && (
        <div
          ref={topEdgeRef}
          data-edge="top"
          className="sticky top-[var(--items-top)] z-20 -mb-[12px] h-0"
        >
          {/* The heights of the window with the browser's bars shown and slid away. */}
          <div aria-hidden className="h-0 overflow-hidden">
            <div data-view="small" className="h-svh" />
            <div data-view="large" className="h-lvh" />
          </div>
          <section
            ref={pinnedRef}
            aria-label={shownMode === "gear" ? "Worn gear" : "Page switch"}
            // As wide as the page's frame, over the page, and closed behind Pixel's
            // translucent header.
            className={cn(
              "bg-card before:bg-card border-input absolute -inset-x-[9px] top-0 border-b before:absolute before:inset-x-0 before:bottom-full before:h-[max(0px,var(--items-top))]",
              // One surface with the bag's tools under it; a sheet instead starts a little
              // below the line.
              !isDocked && "data-[joined=true]:border-transparent",
              isDocked &&
                "after:bg-card after:absolute after:inset-x-0 after:top-[calc(100%+1px)] after:h-[8px]",
            )}
            // Out of sight it is still measured; `usePinnedBlock` brings it in.
            style={OUT_OF_SIGHT}
          >
            <div
              ref={pinnedRowRef}
              data-pinned-row
              className={cn(
                "flex items-center gap-[8px] px-[21px] pt-[6px] @max-[20.5rem]:flex-wrap @max-[19.5rem]:gap-[4px]",
                shownMode !== "gear" && "pb-[6px]",
              )}
            >
              <ItemsModeSwitch
                mode={shownMode}
                hasHome={!!home}
                onChange={(next) => startAtTop(() => changeMode(next))}
                onBack={
                  shownMode === "gear" ? showCharacter : () => startAtTop(closeView)
                }
              />
              {shownMode === "gear" && (
                // The loadout's name gets what room there is on the narrowest phones; with
                // large text its arrow makes way as well. Without room for it beside the page
                // switch, it has a line of its own.
                <div className="min-w-0 flex-1 @max-[250px]:basis-full @max-[345px]:[&_[role=combobox]]:px-[8px] @max-[19.5rem]:[&_[role=combobox]]:px-[4px]! @max-[19.5rem]:[&_[role=combobox]>svg]:hidden @max-[19.5rem]:[&>div]:gap-[4px]">
                  {renderGearActions?.(
                    "strip",
                    <FoldGear
                      isShown={strip.pinsSlots}
                      isDisabled={isUsingSlots}
                      onToggle={foldGear}
                    />,
                    prepareGearChange,
                  )}
                </div>
              )}
              {isHomeOpen && home && (
                <HomeTabs
                  isPinned
                  side={homeSide}
                  onChange={(side) =>
                    startAtTop(() => changeHomeSide(side), "[data-home-tabs]")
                  }
                  storage={{}}
                  backpack={{}}
                />
              )}
            </div>
            {shownMode === "gear" && !isGearFolded && (
              <div
                ref={pinnedSlotsRef}
                data-pinned-slots
                className={cn(
                  // As high with the pouch as with the slots, so a card below stays one
                  // height whatever it is for.
                  "flex min-h-[138px] flex-col justify-center px-[21px] pt-[8px] pb-[4px]",
                  // Without room for them they are only measured.
                  !strip.pinsSlots && "invisible absolute inset-x-0",
                )}
              >
                <TooltipProvider disableHoverableContent>
                  {figure(isDocked && isPouchOpen ? "pouch" : "strip")}
                </TooltipProvider>
              </div>
            )}
          </section>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-[8px]">
        <div ref={pageSwitchRef} data-page-switch>
          <ItemsModeSwitch mode={shownMode} hasHome={!!home} onChange={changeMode} />
        </div>
        {/* Beside the rail the gear's controls stand here, so repairing stays in reach. */}
        {figureLayout === "rail" &&
          renderGearActions?.("row", undefined, prepareGearChange)}
        <div className="ml-auto flex shrink-0 items-center gap-[8px]">
          {renderMenu?.(shownMode)}
        </div>
      </div>
      {evolutionFeedback.feedback && (
        <FeedbackAlert feedback={evolutionFeedback.feedback} />
      )}
      {hotkeyDialog}
      <ItemDragFollower
        dragged={dragging}
        userItems={userItems}
        dropTargets={dropTargets}
        onLost={() => setDragging(null)}
      />
      {packReveal ? (
        <ItemPackReveal
          reveal={packReveal}
          onClose={() => setPackReveal(null)}
          returnFocusTo={() => packFocusTarget(rootRef.current, packReveal.packItemId)}
          motion={packMotion}
        />
      ) : null}
      {/* Two equal panels side by side when wide; on phones the left one sits above. */}
      <div
        className={cn(
          "grid items-start gap-[12px]",
          isRail
            ? "@min-[600px]:grid-cols-[60px_minmax(0,1fr)]"
            : "@min-[600px]:grid-cols-2",
        )}
      >
        {isHomeOpen && homeTabs ? (
          <div className="min-w-0">
            {homeSide === "home" ? homePanel : backpackPanel}
          </div>
        ) : (
          <>
            <div
              className={cn(
                "min-w-0",
                isFolded && cn("flex flex-col gap-[12px]", FRAME_HEIGHT),
              )}
            >
              {isHomeOpen ? homePanel : equippedPanel}
              {foldedPanel}
            </div>
            <div className={cn("min-w-0", isLook && "self-stretch")}>
              {backpackPanel}
            </div>
          </>
        )}
      </div>
      {isNarrow && (
        <div
          ref={bottomEdgeRef}
          data-edge="bottom"
          className="pointer-events-none sticky bottom-[var(--items-bottom)] -mt-[12px] h-0"
        >
          {strip.isBagBelow && (
            // The backpack's header waits at the bottom edge until its own place scrolls in,
            // beside Sector's chat button.
            <div className="border-input bg-card pointer-events-auto absolute inset-x-0 bottom-0 rounded-t-[16px] border border-b-0 px-[12px] py-[12px] shadow-[0_-8px_22px_rgb(0_0_0/0.18)] max-md:in-data-[game-layout=sector]:pr-[42px]">
              <PanelTitle {...bagTitle} isHeading={false} onGoTo={goToBag} />
            </div>
          )}
        </div>
      )}
      {/* Battle keys of the worn gear, under both panels; only with a keyboard. */}
      {shownMode === "gear" && hasFinePointer && (
        <ItemHotkeysRow
          userItems={userItems}
          byAction={hotkeys.byAction}
          hasLoadout={hotkeys.hasItemLoadout}
          onAssign={setHotkey}
        />
      )}
      {reviewIds && (
        <BulkSellDialog
          items={sortBackpack(
            bagItems.filter((ui) => reviewIds.includes(ui.id)).map(forSale),
            "rarity",
          )}
          selectedIds={selectedIds}
          userData={userData}
          isSelling={isSelling}
          onToggle={toggleTicked}
          onConfirm={(userItemIds) => void sellSelection(userItemIds)}
          onClose={() => setReviewIds(null)}
          onCloseAutoFocus={(event) => {
            // A completed sale ends selecting with its opener; Select remains available.
            const opener = sellTriggerRef.current;
            const target =
              opener && !opener.disabled
                ? opener
                : backpackRef.current?.querySelector<HTMLElement>("[data-select-tool]");
            if (target?.isConnected) {
              event.preventDefault();
              target.focus();
            }
          }}
        />
      )}
      {isNarrow && (
        <Sheet
          open={hasPanel}
          modal={!canDock}
          onOpenChange={(open) => !open && closeView()}
        >
          <SheetContent
            ref={panelRef}
            side="bottom"
            // The panels draw their own close button in their header.
            showCloseButton={false}
            className={cn(
              "border-input bg-card text-card-foreground rounded-t-[16px] p-[16px] pb-[max(var(--chat-room),calc(1rem+env(safe-area-inset-bottom)))] outline-none",
              CHAT_ROOM,
              // Right below the pinned gear it casts no shadow.
              canDock && "shadow-none",
              THIN_SCROLL,
            )}
            // Focus the sheet itself so the close button does not open with a focus ring.
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              // Another mode mounts it once more while it closes.
              if (!hasPanel) return;
              (event.currentTarget as HTMLElement | null)?.focus({
                preventScroll: true,
              });
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              // It also leaves with its card still open, for the wide layout or when the
              // gear above it comes or goes.
              if (!hasPanel) returnFocus();
            }}
            // Under the strip the page stays in use: only a tap on the backpack outside its
            // tiles closes the sheet, and that tap keeps the focus.
            onInteractOutside={(event) => {
              if (!canDock) return;
              const { target } = event;
              const isBagTap =
                event.type === "dismissableLayer.pointerDownOutside" &&
                target instanceof Element &&
                backpackRef.current?.contains(target) &&
                !target.closest("[data-user-item-id]");
              if (!isBagTap) return event.preventDefault();
              returnFocusRef.current = null;
              // One of the bag's tools acts on the list as it stands there.
              if (target.closest("button, input")) keepPlace();
            }}
            data-item-sheet
            // The same height for every item, however much there is to say about it: between
            // two edges, which follow the browser's bar without a jump.
            style={canDock ? { top: sheetTop } : { height: "min(85dvh, 100% - 16px)" }}
          >
            <SheetTitle className="sr-only">{panelTitle}</SheetTitle>
            {panel}
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
  return (
    <ItemSlotsContext.Provider value={itemSlots}>{page}</ItemSlotsContext.Provider>
  );
}

/**
 * Where focus lands after a pack opened from the inspector, whose Open pack button has left
 * the page: the stack's tile while packs of that kind remain, else the first backpack tile.
 */
const packFocusTarget = (root: HTMLElement | null, packItemId: string) =>
  root?.querySelector<HTMLElement>(
    `[data-item-id="${CSS.escape(packItemId)}"]:not([disabled])`,
  ) ??
  root?.querySelector<HTMLElement>(
    '[aria-label="Backpack items"] button:not([disabled])',
  );

/** The ITEM slot a view lists, alone or beside a card. */
const itemSlotListed = (view: ItemsView) => {
  const slot =
    view.kind === "slot" ? view.slot : view.kind === "item" ? view.list : undefined;
  return slot && isPouchOnly([slot]) ? slot : undefined;
};

/** Dismiss the slot list while keeping any open item card. */
const withoutList = (view: ItemsView): ItemsView =>
  view.kind === "item" ? { ...view, list: undefined } : { kind: "backpack" };

/** Whether this stack occupies a pouch slot or the accessory place. */
const isWornInItemSlot = ({ equipped }: UserItemWithRelations) =>
  isPouchOnly([equipped]);

/** What closing an item's card leaves open: the slot's list it came from, if any. */
const cardClosed = (card: Extract<ItemsView, { kind: "item" }>): ItemsView =>
  card.list
    ? { kind: "slot", slot: card.list, from: card.userItemId }
    : { kind: "backpack" };

const characterToggleIn = (panel: HTMLElement | null) =>
  panel?.querySelector<HTMLElement>("[data-character-toggle]") ?? null;

/** "Store 3", or the bare word while nothing would move. */
const withCount = (label: string, count: number) =>
  count > 0 ? `${label} ${count}` : label;

/** Why ticked stacks stay, by the most common reason: "Gear bag is full: 3 stay at home". */
const stayingNote = (staying: { reason: string }[], where: string) => {
  const counts = new Map<string, number>();
  for (const { reason } of staying) counts.set(reason, (counts.get(reason) ?? 0) + 1);
  const [reason] = [...counts].sort((a, b) => b[1] - a[1])[0] ?? [];
  if (!reason) return null;
  return `${reason}: ${staying.length} ${staying.length === 1 ? "stays" : "stay"} ${where}`;
};

/** How many ticked stacks a sale leaves out, with the first and its reason. */
const unsellableNote = (reasons: string[]) => {
  const [first] = reasons;
  if (!first) return null;
  return `${reasons.length} can't be sold: ${first}`;
};

/**
 * The battle keys of the worn items that act in battle, in slot order: each key opens the
 * capture dialog, as on an equipped tile's menu. Keys are saved with the item loadout and
 * belong to the item, so one worn twice has one row.
 */
function ItemHotkeysRow({
  userItems,
  byAction,
  hasLoadout,
  onAssign,
}: {
  userItems: UserItemWithRelations[];
  byAction: Record<string, string>;
  /** Whether an item loadout is selected, which the keys are saved with. */
  hasLoadout: boolean;
  onAssign: (userItem: UserItemWithRelations) => void;
}) {
  const itemSlots = useItemSlots();
  const worn = equipmentLayout(itemSlots)
    .flatMap(({ slot }) =>
      userItems.filter((ui) => ui.equipped === slot && canSetItemHotkey(ui)),
    )
    .filter(
      (ui, index, all) =>
        all.findIndex((other) => other.itemId === ui.itemId) === index,
    );
  return (
    <section
      aria-label="Battle hotkeys"
      className={cn(PANEL, "gap-[8px] px-[12px] pt-[10px] pb-[12px]")}
    >
      <div className="flex flex-wrap items-baseline gap-x-[8px] gap-y-[2px]">
        <h2 className="text-foreground text-scaled-13/16 font-bold">Battle hotkeys</h2>
        <p className="text-muted-foreground text-scaled-12">
          {!hasLoadout
            ? "Select a loadout to set its keys."
            : worn.length === 0
              ? "Equip items to give them battle keys."
              : "Click a key to change it. Keys belong to the selected loadout, and jutsu loadouts can't use the same ones."}
        </p>
      </div>
      {hasLoadout && worn.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-x-[10px] gap-y-[8px]">
          {worn.map((ui) => {
            const look = applyActiveVariant(ui);
            return (
              <li key={ui.id} className="flex min-w-0 items-center gap-[7px]">
                <HotkeyChip
                  label={look.name}
                  hotkey={byAction[ui.itemId]}
                  onClick={() => onAssign(ui)}
                />
                <ItemArt
                  image={look.image}
                  alt=""
                  rarity={ui.item.rarity}
                  isShaded={false}
                  className="h-[30px] w-[30px] rounded-[8px]"
                />
                <span
                  title={look.name}
                  className="text-scaled-12/14 line-clamp-2 min-w-0 flex-1 font-semibold tracking-[-0.2px]"
                >
                  {look.name}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * The two sides of Home on phones, as tabs across the panel's top or, as words alone, in
 * the rest of the pinned row.
 */
function HomeTabs({
  isPinned = false,
  side,
  onChange,
  storage,
  backpack,
}: {
  isPinned?: boolean;
  side: ItemsPlace;
  onChange: (side: ItemsPlace) => void;
  storage: { fill?: string; isOver?: boolean };
  backpack: { fill?: string; isOver?: boolean };
}) {
  const tabs = [
    { value: "home", label: "Storage", icon: House, ...storage },
    { value: "backpack", label: "Backpack", icon: ShoppingBag, ...backpack },
  ] as const;
  return (
    <fieldset
      aria-label="Storage or backpack"
      data-home-tabs={!isPinned || undefined}
      className={cn(
        "flex",
        isPinned
          ? // Large text on a narrow phone: a line of their own under the page switch.
            "min-w-0 flex-1 @max-[20.5rem]:basis-full"
          : "border-input -mx-[12px] -mt-[12px] border-b",
      )}
    >
      {tabs.map(({ value, label, icon: Icon, fill, isOver }) => {
        const isActive = value === side;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={isActive}
            onClick={() => {
              if (!isActive) onChange(value);
            }}
            className={cn(
              "focus-visible:ring-ring flex flex-auto cursor-pointer items-center justify-center gap-[7px] border-b-[3px] whitespace-nowrap outline-none focus-visible:ring-2 focus-visible:ring-inset",
              // Large text on a narrow phone: the fill under the name.
              "@max-[21.5rem]:flex-col @max-[21.5rem]:gap-0 @max-[21.5rem]:leading-tight",
              isPinned
                ? "h-[44px] focus-visible:rounded-[10px]"
                : "-mb-px h-[48px] focus-visible:rounded-t-[16px]",
              isActive
                ? "border-foreground text-foreground"
                : "text-muted-foreground hover:text-foreground border-transparent",
            )}
          >
            {!isPinned && (
              <Icon className="h-[17px] w-[17px] @max-[24rem]:hidden" aria-hidden />
            )}
            <span
              className={cn(
                isPinned ? "text-scaled-13" : "text-scaled-15",
                isActive ? "font-bold" : "font-semibold",
              )}
            >
              {label}
            </span>
            {fill && (
              <span
                className={cn(
                  "text-muted-foreground text-scaled-12 tabular-nums",
                  isOver && "text-destructive font-bold dark:text-red-400",
                )}
              >
                {fill}
              </span>
            )}
          </button>
        );
      })}
    </fieldset>
  );
}

/** Hides the character, or brings it back: an icon button, on phones with its word. */
function CharacterToggle({
  isHidden,
  layout,
  onToggle,
}: {
  isHidden: boolean;
  layout: FigureLayout;
  onToggle: () => void;
}) {
  const Icon = isHidden ? PanelLeftOpen : PanelLeftClose;
  const isWide = layout === "doll" || layout === "rail";
  return (
    <Button
      variant="outline"
      size="icon"
      className={cn(
        "bg-card h-[36px] w-[36px] shrink-0 rounded-[10px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]",
        !isWide && "text-scaled-11/11 flex-col gap-[3px] font-bold",
      )}
      data-character-toggle
      aria-label={isHidden ? "Show character panel" : "Hide character panel"}
      hoverText={
        isWide
          ? isHidden
            ? "Show character"
            : "Hide character for a wider backpack"
          : undefined
      }
      aria-expanded={!isHidden}
      onClick={onToggle}
    >
      <Icon className="h-[16px] w-[16px]" aria-hidden />
      {!isWide && <span aria-hidden>{isHidden ? "Show" : "Hide"}</span>}
    </Button>
  );
}

/** At the end of the pinned row: folds the slots below it away and brings them back. */
function FoldGear({
  isShown,
  isDisabled,
  onToggle,
}: {
  isShown: boolean;
  /** The open card needs the slots. */
  isDisabled: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      variant="outline"
      size="icon"
      className="bg-card ml-auto h-[44px] w-[44px] shrink-0 rounded-[10px]"
      aria-label={isShown ? "Hide gear" : "Show gear"}
      aria-expanded={isShown}
      disabled={isDisabled}
      onClick={onToggle}
    >
      <ChevronUp
        className={cn(
          "h-[20px] w-[20px] transition-transform motion-reduce:transition-none",
          !isShown && "rotate-180",
        )}
        aria-hidden
      />
    </Button>
  );
}

/** Card actions that only get focus from a menu: they act without a confirmation. */
const FOCUSED_ACTIONS: CardAction[] = ["consume", "repair"];

/** A card or list over a whole panel, scrolling inside it. */
const COVER = cn(
  "bg-card absolute inset-0 z-30 overflow-y-auto rounded-[15px] p-[16px]",
  THIN_SCROLL,
);

/** A panel whose own list waits, out of sight and reach, under a card or a slot's list. */
const UNDER_CARD = "[&>:not([data-items-panel]):not([data-unequip-drop])]:invisible";

const PANEL = "flex flex-col gap-[10px] rounded-[16px] border border-input bg-card";

/**
 * The select panel at the foot of its list. In narrow containers it holds to the bottom
 * edge while the page scrolls, as wide as the page's frame; where the page cannot hold a
 * sticky element see `PANEL_FOOT_UNSTUCK`. Sector's chat button stands over that corner, so
 * the actions stay above it; beside a second panel see `PAGE_END`.
 */
const PANEL_FOOT =
  "z-10 max-md:in-data-[game-layout=sector]:pb-[60px] -mx-[22px] -mb-[12px] mt-auto rounded-t-[16px] border-x bottom-[var(--items-bottom)] @min-[600px]:static! @min-[600px]:-mx-[12px] @min-[600px]:mt-0 @min-[600px]:rounded-t-none @min-[600px]:rounded-b-[15px] @min-[600px]:border-x-0";

/**
 * Without sticky the select panel stands in the flow, below its list: the page is a query
 * container, which can hold a fixed element to itself instead of the screen, over the last
 * tiles. Browsers without container queries have no such container, so there it floats.
 */
const PANEL_FOOT_UNSTUCK =
  "not-supports-[container-type:inline-size]:fixed not-supports-[container-type:inline-size]:inset-x-[22px]";

/**
 * Where a sticky element stops: under Pixel's fixed header and above the phone navigation,
 * whose raised middle button may overlap it. Sector scrolls inside a padded dialog, whose
 * padding sticky offsets count from.
 */
const PAGE_EDGES =
  "[--items-top:0px] max-md:in-data-[game-layout=pixel]:[--items-top:73px] in-data-[game-layout=sector]:[--items-top:-2.5rem] [--items-bottom:min(var(--game-bottom-nav-h,0px),calc(4.75rem+env(safe-area-inset-bottom)))] in-data-[game-layout=sector]:[--items-bottom:-1rem] scroll-mt-[calc(max(0px,var(--items-top))+8px)] [&_[data-list-head]]:scroll-mt-[calc(max(0px,var(--items-top))+var(--items-strip)-1px)]";

/**
 * Where two panels stand beside each other in Sector, the chat button, on either side, is
 * drawn over the page's lower corner unless the screen leaves the page enough margin. The
 * page then ends that much later, so the foot of both panels scrolls clear of the button.
 * The container here is Sector's screen, 100% the page's width. The button's reach has to be
 * a variable: with plain lengths the CSS compiler crashes on this sum of mixed units.
 */
const PAGE_END =
  "[--chat-reach:calc(1.25rem+44px)] in-data-[game-layout=sector]:pb-[clamp(0px,calc((2*var(--chat-reach)-(100cqw-100%))*99),36px)]";

const OUT_OF_SIGHT: React.CSSProperties = { visibility: "hidden" };

/** What a sheet leaves free between the pinned gear's lower line and itself. */
const SHEET_GAP = 8;

/** The two panels of a mode have one height beside each other and scroll inside it. */
const FRAME_HEIGHT = "@min-[600px]:h-[680px]";

/** What the side panel shows: the backpack, one slot's picker, or one item. */
export type ItemsView =
  | { kind: "backpack" }
  /** `from`: the item whose card just closed back to this list, which takes the focus. */
  | { kind: "slot"; slot: ItemSlot; from?: string }
  /** A slot's cosmetics, in Look mode. */
  | { kind: "look"; slot: ItemSlot }
  /** One owned cosmetic's card, in Look mode. */
  | { kind: "cosmetic"; itemId: string; variantId: string | null }
  /** `list`: the slot whose list it was opened from, which stays open beside the card. */
  | { kind: "item"; userItemId: string; slot?: ItemSlot; list?: ItemSlot };

interface ItemsWorkspaceProps {
  userData: NonNullable<UserWithRelations>;
  /** Every carried, usable item across bags. */
  userItems: UserItemWithRelations[];
  /** Unequipped items of the selected bag. */
  bagItems: UserItemWithRelations[];
  /** The selected bag; panels opened in another bag close on a switch. */
  bag: string;
  /** The backpack's bag switcher, under its title. */
  bagTabs?: React.ReactNode;
  /** Used and total slots of the carried bags, shown beside the Backpack's title. */
  bagUsage?: { used: number; max: number; over: boolean };
  /** Shown above the backpack grid, such as stacks the bag counts but does not list. */
  backpackNote?: React.ReactNode;
  /**
   * The loadout, Repair all and Auto equip, wherever the gear's layout has them: heading
   * the character panel with `toggle`, the loadout and `toggle` alone in the phone's pinned
   * row, or in the top row.
   */
  renderGearActions?: (
    place: GearActionsPlace,
    toggle: React.ReactNode,
    prepareGearChange: PrepareGearChange,
  ) => React.ReactNode;
  /** The page's menus at the right of the top row, in every mode. */
  renderMenu?: (mode: ItemsMode) => React.ReactNode;
  /** Home storage; away from home it can only be looked at, see `unreachableReason`. */
  home?: {
    /** Which inventory is active for selection. */
    place: ItemsPlace;
    onPlaceChange: (place: ItemsPlace) => void;
    /** The selected storage bucket. */
    bucket: string;
    /** Stored stacks of the open storage bucket. */
    items: UserItemWithRelations[];
    /** Every stored stack shown on the Items page. */
    count: number;
    /** How many stacks the home holds in all, across its buckets. */
    capacity: number;
    /** Whether a bucket holds more than its limit. */
    isOver?: boolean;
    /** Why home storage can only be looked at now, away from home. */
    unreachableReason?: string | null;
    /** The storage bucket switcher, under its title. */
    bagTabs: React.ReactNode;
    /** Shown above the stored items, such as storage over its limit or where furniture is. */
    note?: React.ReactNode;
    /** Why a stack cannot be stored (`toHome`) or taken out now, if it cannot. */
    blockReason: (userItemId: string, toHome: boolean) => string | null;
    /** The stacks of a bulk move that have room now, at most `limit`, in request order. */
    planMove: (
      userItemIds: string[],
      toHome: boolean,
      limit: number,
    ) => {
      userItemIds: string[];
      /** Stacks that stay where they are, each with why. */
      staying?: { userItemId: string; reason: string }[];
    };
    /** The bucket or bag a stack would move into, with how full it is. */
    destinationOf?: (
      userItem: UserItemWithRelations,
      toHome: boolean,
    ) => { label: string; used: number; max: number } | undefined;
  };
  /**
   * Server time of the last inventory read stored before this visit; carried stacks received
   * since show New.
   */
  lastVisit?: Date | null;
  /** What the page shows when it opens; the player switches from there. */
  initialMode?: ItemsMode;
}

/** Where the backpack column looks: the carried bags or home storage. */
export type ItemsPlace = "backpack" | "home";

/**
 * What a move did, as one message: the stacks that moved, then those that stayed with
 * why, grouped by reason.
 */
const moveResultMessage = (
  moved: string[],
  staying: { name: string; reason: string }[],
  toHome: boolean,
) => {
  const list = (names: string[]) =>
    names.length > 4
      ? `${names.slice(0, 4).join(", ")} and ${names.length - 4} more`
      : names.join(", ");
  const parts = [
    moved.length > 0
      ? `${toHome ? "Stored" : "Took out"} ${moved.length}: ${list(moved)}.`
      : `Nothing ${toHome ? "was stored" : "was taken out"}.`,
  ];
  const reasons = new Map<string, string[]>();
  for (const entry of staying)
    reasons.set(entry.reason, [...(reasons.get(entry.reason) ?? []), entry.name]);
  for (const [reason, names] of reasons)
    parts.push(
      `${names.length} stayed ${toHome ? "in your bag" : "at home"} (${reason}): ${list(names)}.`,
    );
  return parts.join(" ");
};
