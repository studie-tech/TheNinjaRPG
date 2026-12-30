"use client";

import {
  ArrowDownToLine,
  ChartColumnBig,
  CircleFadingArrowUp,
  Coins,
  Ellipsis,
  Gavel,
  Gem,
  House,
  Keyboard,
  Layers,
  Lock,
  Merge,
  Shirt,
  Split,
  Wrench,
  X,
} from "lucide-react";
import dynamic from "next/dynamic";
import { type CSSProperties, type ReactNode, useRef, useState } from "react";
import { api, type RouterOutputs } from "@/app/_trpc/client";
import { Button, type ButtonProps } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import type { ItemSlot } from "@/drizzle/constants";
import { ITEM_LEVEL_CAP } from "@/drizzle/constants";
import type { UserItemWithRelations, UserItemWithVariants } from "@/drizzle/schema";
import { useItemActions } from "@/hooks/useItemActions";
import { useItemSlots } from "@/hooks/useItemSlots";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import { useSplitBeforeSale } from "@/hooks/useSplitBeforeSale";
import Confirm from "@/layout/Confirm";
import type { MutationFeedback } from "@/layout/FeedbackAlert";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { ConsumeItemButton } from "@/layout/items/ConsumeItemButton";
import { itemCardDisplay } from "@/layout/items/cardDisplay";
import { SHEET_HEAD } from "@/layout/items/controls";
import {
  CardDetails,
  DetailRows,
  GoodDetails,
  PackDetails,
} from "@/layout/items/GoodDetails";
import {
  ItemArt,
  kindLabel,
  rarityLabel,
  rarityTextClass,
} from "@/layout/items/ItemCard";
import { ItemFortify } from "@/layout/items/ItemFortify";
import {
  isRepairable,
  RepairItemSelectionModal,
  RyoRepair,
} from "@/layout/items/ItemRepair";
import { KeyHint } from "@/layout/items/ItemShortcuts";
import { ItemVariantModal } from "@/layout/items/ItemVariantModal";
import {
  COSMETIC_BLOCKED_HINT,
  isCosmeticBlocked,
  MakeCosmetic,
} from "@/layout/items/MakeCosmetic";
import { RyoAmount } from "@/layout/items/RyoAmount";
import { StatTone } from "@/layout/items/StatTone";
import Loader from "@/layout/Loader";
import { canAttemptAwakeAction } from "@/libs/actionReadiness";
import { getPreferredDamageElement } from "@/libs/combat/elementalDamage";
import {
  EVOLUTION_STAT_FIELDS,
  meetsEvolutionStatRequirements,
} from "@/libs/evolution";
import { fortifyTags } from "@/libs/fortify";
import {
  applyActiveVariant,
  calcItemSellingPrice,
  cosmeticSlotsForItem,
  finishedImbuementItems,
  isHandSwap,
  isUnsellableCard,
  nonCombatConsume,
  partitionImbuementsForItemTransfer,
  showsItemLevelBadge,
} from "@/libs/item";
import { getItemConsumeInput } from "@/libs/itemConsumption";
import type { ComparedStat, EffectRow } from "@/libs/itemStats";
import {
  effectRows,
  effectText,
  fortificationRows,
  isGoodsItem,
  isNonCombatItem,
  itemDetailRows,
  shownEffectRows,
  showsDurability,
  wornComparisons,
} from "@/libs/itemStats";
import {
  canSetItemHotkey,
  cardTargetSlot,
  characterSlotName,
  fittingSlots,
  inSlot,
  isPouchOnly,
  itemPlaceName,
  itemSlotsName,
  needsPouchPick,
  offeredSlots,
  slotName,
} from "@/libs/itemsPage";
import {
  auctionListingHref,
  canListAtAuction,
  canMergeStacks,
  cardSale,
  isEarnedKessenPack,
  surplusCopiesLabel,
  surplusStackOf,
} from "@/libs/kessen/cardSale";
import { isKessenPackId } from "@/libs/kessen/packs";
import { hasRequiredLevel } from "@/libs/rank";
import { getRepairKits } from "@/libs/repair";
import { cn } from "@/libs/shadui";
import { hasRequiredSkill } from "@/libs/skillRequirements";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { parseHtml } from "@/utils/parse";
import { formatExactLength } from "@/utils/time";
import type { CardPackReveal } from "@/validators/weightedCache";

// The Kessen card face and its stylesheet load only when a card is inspected.
const CardFace = dynamic(
  () => import("@/layout/kessen/CardFace").then((mod) => mod.CardFace),
  { ssr: false },
);

/**
 * Everything about one carried item and every action on it. The main actions come first:
 * equipping, naming what it replaces, using or eating it, or moving it to or from home.
 * Then the comparison with the worn item, up to four common actions with the rest under
 * More, what each effect does, the details and the description. Each action keeps its
 * confirmation; a finished action closes the inspector. A stack in home storage shows its
 * details and can only be taken out or, with home storage open, sold; away from home it can
 * only be looked at.
 */
export function ItemInspector({
  userItem: useritem,
  allUserItems,
  userData,
  onClose,
  onEquip,
  equipSlot,
  getBlockedReason,
  onPickSlot,
  prepareGearChange,
  isEquipping,
  onSetHotkey,
  masteryWarning,
  homeMove,
  isStorageView = false,
  onPackReveal,
  onInspectStack,
  onEvolutionResult,
  isNew = false,
  onChangeItem,
  favorite,
}: ItemInspectorProps) {
  const [isSplitDialogOpen, setIsSplitDialogOpen] = useState<boolean>(false);
  const [quantityToKeep, setQuantityToKeep] = useState<number>(Number.NaN);
  const [isRepairModalOpen, setIsRepairModalOpen] = useState<boolean>(false);
  const [isVariantsOpen, setIsVariantsOpen] = useState<boolean>(false);
  const [isMoreOpen, setIsMoreOpen] = useState<boolean>(false);
  // Using an item asks nothing first, and the card can open under a double-tapped tile.
  const secondPressGuard = useSecondPressGuard();
  // The hand chosen in the card, while the page does not keep the slot itself.
  const [pickedHand, setPickedHand] = useState<ItemSlot | undefined>(undefined);
  const hasFinePointer = useMediaQuery("(any-pointer: fine)");

  // Separating card surplus keeps the inspector on the stack of deck copies.
  const keepOpenAfterSplit = useRef(false);
  const {
    merge,
    consume,
    sell,
    splitStack,
    repairWithKit: mutateRepairItem,
    repairWithRyo: mutateRepairWithRyo,
    evolve: evolveItem,
    removeImbuement,
    isPending,
    isMerging,
    isConsuming,
    isSelling,
    isEvolving,
    isSplitting,
    isUsingRepairItem,
    isRepairingWithRyo,
  } = useItemActions({
    onEvolutionResult,
    useritem,
    prepareGearChange,
    onPackReveal,
    onDone: () => {
      setIsSplitDialogOpen(false);
      setQuantityToKeep(Number.NaN);
      setIsRepairModalOpen(false);
      if (keepOpenAfterSplit.current) {
        keepOpenAfterSplit.current = false;
        return;
      }
      onClose();
    },
  });
  // Selling part of a stack splits the rest off first, so the sale keeps this stack's id.
  const {
    keepOnStack,
    isSplitting: isSplittingOff,
    refreshInventory,
  } = useSplitBeforeSale();
  const sellCopies = async (quantity: number) => {
    if (quantity < useritem.quantity) {
      const result = await keepOnStack(useritem.id, quantity);
      if (!result.success) {
        showMutationToast({ ...result, variant: "destructive" });
        return;
      }
    }
    sell(
      { userItemId: useritem.id },
      // The split-off stack is not in the cached inventory yet.
      quantity < useritem.quantity
        ? { onSettled: () => void refreshInventory() }
        : undefined,
    );
  };

  const { data: wardrobe } = api.cosmetic.get.useQuery();
  const selectedCosmetic = wardrobe?.slots.find(
    (entry) => entry.slot === useritem.equipped,
  );
  const { data: availableEvolutions } = api.item.getEvolutions.useQuery(
    { itemId: useritem.itemId },
    { staleTime: 5 * 60 * 1000 },
  );
  const { data: bloodlines } = api.bloodline.getAllNames.useQuery(undefined, {
    enabled: !!useritem.item.bloodlineId,
  });
  const { data: skills } = api.skillTree.getAllNames.useQuery(undefined, {
    enabled: !!useritem.item.requiredSkillId,
  });
  const requiredNames = {
    bloodline: bloodlines?.find(({ id }) => id === useritem.item.bloodlineId)?.name,
    skill: skills?.find(({ id }) => id === useritem.item.requiredSkillId)?.name,
  };

  const isLoading = isPending || isEquipping || isSplittingOff;
  const isStored = useritem.storedAtHome;

  // Derived
  const structures = userData?.village?.structures;
  // Cards and card packs skip equipment controls; cards sell only their surplus copies.
  const isCard = useritem.item.itemType === "CARD";
  const isPack = isKessenPackId(useritem.itemId);
  const isEarnedPack = isEarnedKessenPack(useritem.item);
  const sale = cardSale(useritem, allUserItems ?? []);
  const unsellableReason = isUnsellableCard(useritem.item)
    ? sale?.kind === "unsellable"
      ? sale.detail
      : "cannot be sold or traded"
    : null;
  const canSell =
    !unsellableReason && (!sale || sale.kind === "surplus" || sale.kind === "mixed");
  // How many copies a sale removes: a card stack's surplus, else the whole stack.
  const sellQuantity = sale?.kind === "mixed" ? sale.surplus : useritem.quantity;
  const surplusStack =
    sale?.kind === "kept" && sale.surplusElsewhere
      ? surplusStackOf(useritem, allUserItems ?? [])
      : undefined;
  const cardFace = isCard ? itemCardDisplay(useritem.item) : null;
  const stackLabel =
    sale?.kind === "surplus" || sale?.kind === "mixed"
      ? `${surplusCopiesLabel(sellQuantity)} of ${useritem.item.name}`
      : useritem.quantity > 1
        ? `${useritem.quantity}x ${useritem.item.name}`
        : useritem.item.name;
  const isMeal = useritem.item.itemType === "MEAL";
  const canEatMeal =
    !isLoading && canAttemptAwakeAction(userData) && !userData.battleId;
  const sellPrice = calcItemSellingPrice(
    userData,
    { ...useritem, quantity: sellQuantity },
    structures,
  );
  // What sells for nothing is dropped, as the server does.
  const isDropOnly = sellPrice <= 0;
  const packPrice = calcItemSellingPrice(
    userData,
    { ...useritem, quantity: 1 },
    structures,
  );
  const repairKits = getRepairKits(allUserItems, userData);
  const equippedIn = useritem.equipped === "NONE" ? null : useritem.equipped;

  // Split stack handler
  const handleSplitStack = () => {
    const quantity = quantityToKeep;
    if (
      !Number.isInteger(quantity) ||
      quantity < 1 ||
      quantity >= useritem.quantity ||
      !useritem.item.canStack
    ) {
      return;
    }
    splitStack({ userItemId: useritem.id, quantityToKeep: quantity });
  };
  const look = applyActiveVariant(useritem as UserItemWithVariants);
  // With home storage open the card is about storing: the character is out of view, so
  // equipping, comparisons and changes to the gear other than fortifying wait for Gear mode.
  const isGearView = !isStorageView;
  const itemSlots = useItemSlots();
  const fits = isGearView
    ? offeredSlots(useritem.item, itemSlots, useritem.equipped)
    : [];
  const hands = fits.filter((slot) => slot === "HAND_1" || slot === "HAND_2");
  const isPouchItem = isPouchOnly(fits);
  // The server sees all ITEM slots even when the card offers only the accessory place.
  const needsSlot = isPouchItem || fits.length > 1;
  const isAccessory = isPouchItem && useritem.item.itemType === "ACCESSORY";
  // The slot the main button fills.
  const pickedSlot = onPickSlot ? equipSlot : (pickedHand ?? equipSlot);
  const targetSlot = isGearView
    ? cardTargetSlot(useritem.item, itemSlots, pickedSlot)
    : undefined;
  const equipSlots =
    // A worn item moves only to the slot its card was opened from.
    (
      equippedIn
        ? equipSlot && fits.includes(equipSlot)
          ? [equipSlot]
          : []
        : hands.length > 0
          ? hands
          : targetSlot
            ? [targetSlot]
            : []
    ).filter((slot) => slot !== equippedIn);
  const wornIn = (slot: ItemSlot) => allUserItems?.find((ui) => ui.equipped === slot);
  // Named here, as a slot's own reason only knows that the bloodline or skill is missing.
  const bloodlineReason =
    useritem.item.bloodlineId && useritem.item.bloodlineId !== userData.bloodlineId
      ? `You need the ${requiredNames.bloodline ?? "right"} bloodline to equip this item`
      : null;
  const hasSkill = hasRequiredSkill(useritem.item, userData);
  const skillName = requiredNames.skill ?? "required";
  const skillReason = hasSkill
    ? null
    : `Activate the ${skillName} skill to equip this item`;
  const levelReason =
    useritem.item.requiredLevel > userData.level
      ? `You need to be level ${useritem.item.requiredLevel} to equip this item`
      : null;
  // Between the hands two weapons trade places, which asks for nothing.
  const blockedIn = (slot: ItemSlot) =>
    isHandSwap(useritem.equipped, slot)
      ? null
      : (skillReason ?? bloodlineReason ?? getBlockedReason?.(slot) ?? levelReason);
  const equipReasons = [
    ...new Set(equipSlots.map(blockedIn).filter((reason) => !!reason)),
  ];
  const replacing = (slot: ItemSlot) =>
    isHandSwap(useritem.equipped, slot)
      ? "Swaps with"
      : // The server takes no accessory in trade for another.
        slot === itemSlots.accessorySlot
        ? "Wearing"
        : "Replaces";
  // Like a meal, a stored item is taken out before it is used.
  const canConsume = !isStored && !isMeal && nonCombatConsume(useritem.item, userData);
  const hasVariants =
    ((useritem as UserItemWithVariants).item.variants?.length ?? 0) > 0;
  const durabilityPercent = showsDurability(useritem)
    ? Math.round((useritem.durability / useritem.item.maxDurability) * 100)
    : null;
  const canMerge = canMergeStacks(useritem, allUserItems ?? []);
  // Card stacks split only to separate their surplus, offered with the sale below.
  const canSplit =
    !isStored &&
    useritem.item.canStack &&
    useritem.quantity > 1 &&
    useritem.equipped === "NONE" &&
    !isCard;
  // The card face already carries the flavor line the description repeats.
  const flavor = cardFace?.flavor?.trim();
  const showDescription =
    !!look.description && !(flavor && look.description.includes(flavor));

  const rarity = useritem.item.rarity;
  const hasLevel = showsItemLevelBadge(useritem.item);
  const xpToLevel = useritem.item.xpToLevel;
  const isNonCombat = isNonCombatItem(useritem.item);
  const hasGoodDetails = !isCard && !isPack && isGoodsItem(useritem.item);
  const shownEffects = shownEffectRows(useritem);
  // Named one by one, so two copies of an item can be told apart by them.
  const imbuements = isNonCombat ? [] : finishedImbuementItems(useritem);
  // Loose gear compares with what it would replace; a hand item with the hand its main
  // button fills, so the two always speak of the same slot.
  const comparisons =
    !isStored && !isNonCombat && isGearView
      ? wornComparisons(useritem, allUserItems ?? [])
      : [];
  const comparison = comparisons.find(({ slot }) => slot === targetSlot);
  const hasOwnDetails = isNonCombat || hasGoodDetails;
  const details = hasOwnDetails
    ? []
    : [
        ...itemDetailRows(
          useritem.item,
          {
            ...requiredNames,
            evolutions: availableEvolutions?.map(({ name }) => name),
          },
          useritem.level,
        ).filter(
          ({ label, value }) =>
            !SHOWN_ELSEWHERE.includes(label) &&
            !(label === "Tradeable" && value === "No"),
        ),
        ...fortificationRows(useritem),
      ];
  const element = getPreferredDamageElement(userData);
  // A heal is as useful in battle; anything else used outside of it is mainly for that.
  // Worn, an item is there for its slot, and changing it comes first.
  const isUseMain =
    canConsume &&
    !equippedIn &&
    !(
      equipSlots.length > 0 &&
      hasHealEffect(useritem.item.effects) &&
      !useritem.item.preventBattleUsage
    );
  const isPouchFull = !equippedIn && needsPouchPick(fits, itemSlots);
  // The equip buttons name the slots; without them a chip does.
  const isEquipShown = !isStored && equipSlots.length > 0;
  const place = isStored
    ? "home storage"
    : equippedIn && itemSlots.pouchSlots.includes(equippedIn)
      ? "battle pouch"
      : equippedIn
        ? undefined
        : "your backpack";
  const placeText = place
    ? useritem.quantity > 1
      ? `${useritem.quantity} in ${place}`
      : place === "your backpack"
        ? undefined
        : `In ${place}`
    : `${useritem.quantity > 1 ? `${useritem.quantity} equipped` : "Equipped"} ${inSlot(useritem.equipped, itemSlots)}`;
  const busyText = isMerging
    ? "Merging"
    : isConsuming
      ? "Using"
      : isSelling || isSplittingOff
        ? "Selling"
        : isSplitting
          ? "Separating"
          : isEquipping
            ? "Equipping"
            : isEvolving
              ? "Evolving"
              : isRepairingWithRyo || isUsingRepairItem
                ? "Repairing"
                : "Saving";

  // Everything but the main buttons, with what decides where each stands: common actions
  // first, then the rest in this order. Four fit in a row; with more, three stay and the
  // others move under More, mounted all the while so menus and keys reach them there.
  // Away from home, what is stored there can only be looked at.
  const canAct = !isStored || (isStorageView && !homeMove?.isUnreachable);
  const isDamaged = !isStored && isRepairable(useritem);
  const isCrafter = userData.occupation === "CRAFTING";
  const canListCard =
    !isStored &&
    canListAtAuction(useritem) &&
    (unsellableReason
      ? useritem.item.cardData?.kind !== "LEADER"
      : !!sale && sale.kind !== "unsellable");
  const canRemoveImbuements =
    !isStored &&
    !useritem.item.canBeImbued &&
    useritem.equipped === "NONE" &&
    useritem.imbuements.length > 0;
  const common: CardActionEntry[] = [];
  const rest: CardActionEntry[] = [];
  const repairWithKitAction: CardActionEntry = {
    key: "repair-kit",
    render: (isRow) => (
      <CardActionButton
        icon={Wrench}
        label={isCrafter ? "Use repair kit" : "Repair"}
        hint={repairKits.length > 0 ? "Uses up a kit" : NO_KIT_NOTE}
        isRow={isRow}
        disabled={isLoading || repairKits.length === 0}
        data-card-action={isCrafter ? undefined : "repair"}
        onClick={() => setIsRepairModalOpen(true)}
      />
    ),
  };
  if (isDamaged && isCrafter) {
    common.push({
      key: "repair",
      render: (isRow) => (
        <RyoRepair
          useritem={useritem}
          money={userData.money}
          disabled={isLoading}
          isRow={isRow}
          onRepair={(userItemId) => mutateRepairWithRyo({ userItemId })}
        />
      ),
    });
    if (repairKits.length > 0) rest.push(repairWithKitAction);
  } else if (isDamaged) {
    common.push(repairWithKitAction);
  }
  if (homeMove && isGearView && !isStored) {
    common.push({
      key: "store",
      render: (isRow) => (
        <CardActionButton
          icon={House}
          label={homeMove.isMoving ? "Storing" : "Store"}
          hint="Puts it in home storage"
          keyHint="T"
          isRow={isRow}
          data-card-action="store"
          disabled={isLoading || !!homeMove.blockedReason || homeMove.isMoving}
          aria-busy={homeMove.isMoving}
          onClick={homeMove.onMove}
        />
      ),
    });
  }
  if (canAct && canSell && !isEarnedPack) {
    common.push({
      key: "sell",
      render: (isRow) =>
        isDropOnly ? (
          <SellConfirm
            isMain
            isDrop
            title="Drop item?"
            label="Drop"
            hint="Removes it for good"
            proceedLabel="Drop item"
            isRow={isRow}
            isSelling={isSelling}
            onAccept={() => sell({ userItemId: useritem.id })}
          >
            Drop {stackLabel}? It is removed from your inventory and cannot be
            recovered.
          </SellConfirm>
        ) : (
          <SellConfirm
            isMain
            title={sale ? "Sell surplus?" : isPack ? "Sell packs?" : "Sell item?"}
            label={
              sale
                ? `Sell ${surplusCopiesLabel(sellQuantity)}`
                : isPack && useritem.quantity > 1
                  ? `Sell all ${useritem.quantity} packs`
                  : `Sell for ${Math.floor(sellPrice).toLocaleString()}`
            }
            hint={`For ${Math.floor(sellPrice).toLocaleString()} ryo`}
            proceedLabel={`Sell for ${Math.floor(sellPrice).toLocaleString()} ryo`}
            keyHint="S"
            isRow={isRow}
            isSelling={isSelling}
            onAccept={() => void sellCopies(sellQuantity)}
          >
            {sale
              ? `Sell ${stackLabel} for ${Math.floor(sellPrice).toLocaleString()} ryo? The copies your decks can use stay in your collection. This cannot be undone.`
              : `Sell ${stackLabel} for ${Math.floor(sellPrice).toLocaleString()} ryo? This cannot be undone.`}
          </SellConfirm>
        ),
    });
    if (isPack && useritem.quantity > 1) {
      rest.push({
        key: "sell-one",
        render: (isRow) => (
          <SellConfirm
            title="Sell a pack?"
            label="Sell 1 pack"
            hint={`For ${Math.floor(packPrice).toLocaleString()} ryo`}
            proceedLabel={`Sell for ${Math.floor(packPrice).toLocaleString()} ryo`}
            isRow={isRow}
            isSelling={isSelling}
            onAccept={() => void sellCopies(1)}
          >
            Sell 1 {useritem.item.name} for {Math.floor(packPrice).toLocaleString()}{" "}
            ryo? This cannot be undone.
          </SellConfirm>
        ),
      });
    }
    if (sale?.kind === "mixed") {
      rest.push({
        key: "separate",
        render: (isRow) => (
          <CardActionButton
            icon={Split}
            label={isSplitting ? "Separating" : "Separate surplus"}
            hint="Into a stack of its own"
            isRow={isRow}
            disabled={isLoading}
            aria-busy={isSplitting}
            onClick={() => {
              keepOpenAfterSplit.current = true;
              splitStack({ userItemId: useritem.id, quantityToKeep: sale.keep });
            }}
          />
        ),
      });
    }
  }
  if (surplusStack && !isStored && !canSell && onInspectStack) {
    rest.push({
      key: "surplus",
      render: (isRow) => (
        <CardActionButton
          icon={Layers}
          label="Open surplus stack"
          hint="The copies you can sell"
          isRow={isRow}
          disabled={isLoading}
          onClick={() => onInspectStack(surplusStack.id)}
        />
      ),
    });
  }
  if (
    canAct &&
    isGearView &&
    onSetHotkey &&
    hasFinePointer &&
    canSetItemHotkey(useritem)
  ) {
    rest.push({
      key: "hotkey",
      render: (isRow) => (
        <CardActionButton
          icon={Keyboard}
          label="Set hotkey"
          hint="Its key in battle"
          keyHint="H"
          isRow={isRow}
          disabled={isLoading}
          onClick={() => onSetHotkey(useritem)}
        />
      ),
    });
  }
  if (canAct && canSplit) {
    rest.push({
      key: "split",
      render: (isRow) => (
        <CardActionButton
          icon={Split}
          label="Split"
          hint="Makes two stacks"
          isRow={isRow}
          data-card-action="split"
          disabled={isLoading}
          onClick={() => {
            setIsSplitDialogOpen(true);
            setQuantityToKeep(Number.NaN);
          }}
        />
      ),
    });
  }
  if (canAct && canMerge) {
    rest.push({
      key: "merge",
      render: (isRow) => (
        <CardActionButton
          icon={Merge}
          label="Merge"
          hint="Joins your stacks of it"
          keyHint="M"
          isRow={isRow}
          disabled={isLoading}
          onClick={() => merge({ itemId: useritem.itemId })}
        />
      ),
    });
  }
  // Stored copies can be fortified too, unless home is out of reach.
  if (!(isStored && homeMove?.isUnreachable) && fortifyTags(useritem.item).length > 0) {
    rest.push({
      key: "fortify",
      render: (isRow) => (
        <ItemFortify
          owned={useritem}
          crafter={isCrafter}
          money={userData.money}
          blocked={isLoading || !canAttemptAwakeAction(userData) || !!userData.battleId}
          isRow={isRow}
        />
      ),
    });
  }
  if (canAct && isGearView && cosmeticSlotsForItem(useritem.item).length > 0) {
    rest.push({
      key: "cosmetic",
      note: isCosmeticBlocked(useritem)
        ? `Make Cosmetic: ${COSMETIC_BLOCKED_HINT.toLowerCase()}.`
        : undefined,
      render: (isRow) => <MakeCosmetic userItem={useritem} isRow={isRow} />,
    });
  }
  if (canAct && isGearView) {
    for (const evo of availableEvolutions ?? []) {
      rest.push({
        key: `evolve-${evo.id}`,
        render: (isRow) => (
          <EvolveAction
            useritem={useritem}
            userData={userData}
            evolution={evo}
            label={
              (availableEvolutions?.length ?? 0) > 1
                ? `Evolve to ${evo.name}`
                : "Evolve"
            }
            isRow={isRow}
            disabled={isLoading}
            onEvolve={() =>
              evolveItem({ userItemId: useritem.id, evolutionItemId: evo.id })
            }
          />
        ),
      });
    }
  }
  if (canAct && isGearView && hasVariants) {
    rest.push({
      key: "variants",
      render: (isRow) => (
        <CardActionButton
          icon={Palette}
          label="Variants"
          hint="Change how it looks"
          isRow={isRow}
          data-card-action="variants"
          disabled={isLoading}
          onClick={() => setIsVariantsOpen(true)}
        />
      ),
    });
  }
  if (canRemoveImbuements) {
    for (const imbuement of useritem.imbuements) {
      rest.push({
        key: `imbuement-${imbuement.id}`,
        render: (isRow) => (
          <Confirm
            title="Remove Imbuement"
            guardsSecondPress
            proceed_label="Remove & Return Crystal"
            disabled={isLoading}
            triggerAsChild
            button={
              <CardActionButton
                icon={Gem}
                label={`Remove ${imbuement.item.name}`}
                hint="Returns the crystal"
                isRow={isRow}
              />
            }
            onAccept={(e) => {
              e.preventDefault();
              removeImbuement({ userItemImbuementId: imbuement.id });
            }}
          >
            <p>
              Remove <b>{imbuement.item.name}</b> from <b>{useritem.item.name}</b>? The
              crystal will be returned to your inventory.
            </p>
          </Confirm>
        ),
      });
    }
  }
  if (canListCard) {
    // Tradeable cards also go to the auction house, deck copies included.
    rest.push({
      key: "auction",
      render: (isRow) => (
        <CardActionButton
          icon={Gavel}
          label="List at auction…"
          hint="Opens the auction house"
          isRow={isRow}
          href={auctionListingHref(useritem.id)}
        />
      ),
    });
  }
  const actions = [...common, ...rest];
  const hasMore = actions.length > MAX_TILES;
  const tiles = hasMore ? actions.slice(0, MAX_TILES - 1) : actions;
  const actionRows = hasMore ? actions.slice(MAX_TILES - 1) : [];
  // Selling and dropping close the row, away from the gentler actions.
  const orderedTiles = [
    ...tiles.filter(({ key }) => key !== "sell"),
    ...tiles.filter(({ key }) => key === "sell"),
  ];
  const tileCount = orderedTiles.length + (hasMore ? 1 : 0);
  // What the short words of the row cannot say: why an action is blocked, and card rules.
  const notes = [
    homeMove?.blockedReason && isGearView ? homeMove.blockedReason : undefined,
    isDamaged && !isCrafter && repairKits.length === 0 ? `${NO_KIT_NOTE}.` : undefined,
    ...tiles.map(({ note }) => note),
    selectedCosmetic
      ? `Shown as ${selectedCosmetic.variant?.name ?? selectedCosmetic.item?.name}`
      : undefined,
    ...(isStored
      ? []
      : [
          canSell && !isEarnedPack && sale?.kind === "mixed"
            ? `${surplusCopiesLabel(sale.surplus)} of this stack ${sale.surplus === 1 ? "is" : "are"} beyond the copy limit; the ${sale.keep} deck ${sale.keep === 1 ? "copy stays" : "copies stay"} in your collection.`
            : undefined,
          isEarnedPack
            ? `${useritem.item.name} cannot be ${useritem.item.canBeTraded ? "sold or dropped" : "sold, traded or dropped"}; open it for its cards.`
            : unsellableReason
              ? `${useritem.item.name} ${unsellableReason}.`
              : sale?.kind === "listed"
                ? "This stack is listed in the auction house."
                : sale?.kind === "kept"
                  ? sale.surplusElsewhere
                    ? `These are your deck copies: a deck holds up to ${sale.limit}. Your other ${surplusCopiesLabel(sale.owned - sale.limit)} are in their own stack.`
                    : `No surplus copy to sell: you own ${sale.owned}, and a deck can hold up to ${sale.limit}. Copies beyond ${sale.limit} can be sold.`
                  : undefined,
        ]),
  ].filter((note) => !!note);
  const explanations = shownEffects.length > 0 && (
    <EffectExplanations rows={shownEffects} hasValues={!comparison} element={element} />
  );
  // Only the plain sale button carries its price; the price then needs no other place.
  const isPriceShown = canSell && !isDropOnly && !isEarnedPack && (!!sale || isPack);

  return (
    <section
      aria-label={look.name}
      // Menus open a card action by this id and the action's `data-card-action`.
      data-card-item={useritem.id}
      // Touch screens get finger-sized buttons.
      className="flex flex-col gap-[12px] pointer-coarse:[&_:is(button,a)]:min-h-[44px]"
    >
      <header className={cn("flex items-start gap-[12px]", SHEET_HEAD)}>
        {cardFace ? (
          // Short landscape screens take a smaller face so the actions show on open.
          <span className={cn("aspect-[5/7] w-[136px] shrink-0", SHORT_SCREEN_FACE)}>
            <CardFace card={cardFace} renderSize={136} priority className="w-full" />
          </span>
        ) : (
          <ItemArt
            image={look.image}
            alt={look.name}
            rarity={rarity}
            isShaded={false}
            className="h-[84px] w-[84px] rounded-[12px]"
          />
        )}
        <div className="flex min-w-0 flex-1 flex-col gap-[2px]">
          <h2 className="text-scaled-17/21 font-bold wrap-break-word">{look.name}</h2>
          <p className={cn("text-scaled-13/17 font-bold", rarityTextClass[rarity])}>
            {rarityLabel[rarity]} {kindLabel(useritem).toLowerCase()}
          </p>
          <div className="text-muted-foreground text-scaled-12/16 mt-[5px] flex flex-wrap items-center gap-[6px]">
            {hasLevel && (
              <>
                <span className={CHIP}>Lv {useritem.level}</span>
                <span className="tabular-nums">
                  {useritem.level < ITEM_LEVEL_CAP && xpToLevel > 0
                    ? `${Math.floor(useritem.experience).toLocaleString()} / ${xpToLevel.toLocaleString()} xp`
                    : "Highest level"}
                </span>
              </>
            )}
            {isNew && !equippedIn && !isStored && (
              <span className={cn(CHIP, "bg-orange-600 text-white")}>New</span>
            )}
            {placeText && <span className={CHIP}>{placeText}</span>}
            {!equippedIn && !isEquipShown && fitsText(useritem.item) && (
              <span className={CHIP}>Fits {fitsText(useritem.item)}</span>
            )}
            {useritem.item.cardData?.variant === "FORBIDDEN" && (
              <span
                className={cn(CHIP, "bg-red-950 text-red-50 uppercase dark:bg-red-900")}
              >
                Forbidden
              </span>
            )}
          </div>
          {masteryWarning && (
            <p className="text-destructive text-scaled-13/18 dark:text-red-400">
              {masteryWarning}
            </p>
          )}
        </div>
        {/* Close comes first so it takes focus when the card opens; the star shows left of it. */}
        <div className="-mt-[6px] -mr-[8px] flex shrink-0 flex-row-reverse pointer-coarse:-mt-[8px] pointer-coarse:-mr-[12px] pointer-coarse:[&_button]:h-[44px] pointer-coarse:[&_button]:w-[44px]">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Close item card"
            className="h-[32px] w-[32px]"
            onClick={onClose}
          >
            <X className="h-[18px] w-[18px]" aria-hidden />
          </Button>
          {favorite}
        </div>
      </header>
      {isLoading && <Loader explanation={busyText} />}
      {/* While an action is saved its controls stay mounted, out of sight. */}
      <div className="flex flex-wrap gap-[8px] empty:hidden" hidden={isLoading}>
        {homeMove && (isStorageView || isStored) && (
          <MainButton
            label={
              isStored
                ? homeMove.isMoving
                  ? "Taking out"
                  : "Take out"
                : homeMove.isMoving
                  ? "Storing"
                  : "Store at home"
            }
            note={
              isStorageView && homeMove.destination
                ? `${homeMove.destination.label} ${homeMove.destination.used}/${homeMove.destination.max}`
                : undefined
            }
            keyHint={isStorageView ? "T" : undefined}
            isFilled
            data-card-action="store"
            disabled={isLoading || !!homeMove.blockedReason || homeMove.isMoving}
            aria-busy={homeMove.isMoving}
            onClick={homeMove.onMove}
          />
        )}
        {canConsume && (
          <MainButton
            label={isPack ? "Open pack" : "Use one"}
            note={
              isPack
                ? undefined
                : hasHealEffect(useritem.item.effects)
                  ? "Heals you now"
                  : "Uses it up"
            }
            isFilled={isUseMain && isGearView}
            data-card-action="consume"
            disabled={isLoading || !hasSkill}
            {...secondPressGuard}
            onClick={() => consume(getItemConsumeInput(userData.userId, useritem))}
          />
        )}
        {/* Only a carried meal can be eaten. */}
        {!isStored && isMeal && (
          <Confirm
            title={`Eat ${useritem.item.name}?`}
            guardsSecondPress
            proceed_label="Eat meal"
            proceed_loading_label="Eating…"
            disabled={isLoading}
            confirmDisabled={!canEatMeal}
            isLoading={isConsuming}
            keepOpenOnAccept
            triggerAsChild
            button={
              <MainButton
                label="Eat meal"
                note={`Lasts ${formatExactLength(useritem.item.mealDurationSeconds)}`}
                isFilled={isGearView}
                data-card-action="meal"
              />
            }
            onAccept={() => consume(getItemConsumeInput(userData.userId, useritem))}
          >
            <p>
              Eat one <b>{useritem.item.name}</b>? Its effect lasts{" "}
              {formatExactLength(useritem.item.mealDurationSeconds)}.
            </p>
            <p className="text-muted-foreground text-scaled-13/18">
              Eating the same meal extends its duration; another meal replaces it. You
              must be awake and out of combat.
            </p>
          </Confirm>
        )}
        {isEquipShown &&
          equipSlots.map((slot) => {
            const isTarget = slot === targetSlot || equipSlots.length === 1;
            const replaced = wornIn(slot);
            return (
              <MainButton
                key={slot}
                label={
                  isAccessory
                    ? "Equip as accessory"
                    : isPouchItem
                      ? "Add to pouch"
                      : `Equip ${inSlot(slot, itemSlots)}`
                }
                note={
                  replaced
                    ? `${replacing(slot)} ${applyActiveVariant(replaced).name}`
                    : !isPouchItem || isAccessory
                      ? "Empty now"
                      : slot === itemSlots.accessorySlot
                        ? "Uses the empty accessory slot"
                        : `Goes in ${slotName(slot, itemSlots)}`
                }
                keyHint={isTarget ? "E" : undefined}
                isFilled={isTarget && !isUseMain}
                data-card-action={isTarget ? "equip" : undefined}
                disabled={isLoading || !!blockedIn(slot)}
                onClick={() =>
                  onEquip(
                    { userItemId: useritem.id, ...(needsSlot && { slot }) },
                    onClose,
                  )
                }
              >
                <Shirt className="mr-2 h-5 w-5" />
                {equipSlot ? `Equip in ${slotName(equipSlot)}` : "Equip"}
              </Button>
            )}
            {equippedIn && (
              <Button
                onClick={() =>
                  onEquip({ userItemId: useritem.id, slot: equippedIn }, onClose)
                }
              >
                <Shirt className="mr-2 h-5 w-5" />
                Unequip
              </Button>
            )}
            {isMeal && (
              <Confirm
                title={`Eat ${useritem.item.name}?`}
                proceed_label="Eat meal"
                proceed_loading_label="Eating…"
                disabled={isLoading}
                confirmDisabled={!canEatMeal}
                isLoading={isConsuming}
                keepOpenOnAccept
                button={
                  <Button disabled={isLoading}>
                    <Cookie className="mr-2 h-5 w-5" />
                    Eat meal
                  </Button>
                }
                onAccept={() => consume(getItemConsumeInput(userData.userId, useritem))}
              >
                <p>
                  Eat one <b>{useritem.item.name}</b>? Its effect lasts{" "}
                  {useritem.item.mealDurationSeconds} seconds.
                </p>
                <p className="text-muted-foreground text-sm">
                  Eating the same meal extends its duration; another meal replaces it.
                  You must be awake and out of combat.
                </p>
              </Confirm>
            )}
            {canConsume && (
              <ConsumeItemButton
                item={useritem.item}
                disabled={isConsuming}
                isPack={isPack}
                onConsume={(revision) =>
                  consume(getItemConsumeInput(userData.userId, useritem, revision))
                }
              />
            )}
            {canSetHotkey && (
              <Button
                variant="outline"
                className="not-any-pointer-fine:hidden"
                onClick={() => onSetHotkey?.(useritem)}
              >
                Set hotkey
              </Button>
            )}
          </div>
          {canEquip && equipBlockedReason && (
            <p className="text-destructive text-sm">{equipBlockedReason}</p>
          )}
          {canConsume && !hasSkill && (
            <p className="text-destructive text-scaled-13/18 dark:text-red-400">
              Activate the {skillName} skill to use this item
            </p>
          )}
          {equipReasons.map((reason) => (
            <p
              key={reason}
              className="text-destructive text-scaled-13/18 dark:text-red-400"
            >
              {reason}
            </p>
          ))}
          {isPouchFull && (
            <p className="text-muted-foreground text-scaled-13/18">
              {isAccessory
                ? "Your battle pouch is full, so there is no free slot for an accessory."
                : "Your battle pouch is full."}
              {onPickSlot &&
                equipReasons.length === 0 &&
                " Pick the slot this should replace."}
            </p>
          )}
        </>
      )}
      {comparison && (
        <Comparison
          wornName={comparison.worn && applyActiveVariant(comparison.worn).name}
          slot={comparison.slot}
          stats={comparison.stats}
          slots={comparisons.map(({ slot }) => slot)}
          onPick={onPickSlot ?? setPickedHand}
        />
      )}
      {!comparison && explanations}
      {actions.length > 0 && (
        // Tiles and the rows under More share one grid, so an action keeps its state when
        // a late answer moves it from one place to the other.
        <div className="@container" hidden={isLoading}>
          <div
            className={cn(
              "grid grid-cols-[repeat(var(--tiles),minmax(0,1fr))] gap-x-[8px]",
              // Four tiles take two rows where large text would break their words.
              tileCount > 3 && "@max-[21.5rem]:grid-cols-2 @max-[21.5rem]:gap-y-[8px]",
            )}
            style={{ "--tiles": tileCount } as CSSProperties}
          >
            {orderedTiles.map(({ key, render }) => (
              <div key={key} className="min-w-0">
                {render(false)}
              </div>
            ))}
            {hasMore && (
              <div key="more" className="min-w-0">
                <CardActionButton
                  icon={Ellipsis}
                  label="More"
                  aria-expanded={isMoreOpen}
                  className={cn(isMoreOpen && "bg-muted ring-ring ring-2 ring-inset")}
                  onClick={() => setIsMoreOpen((open) => !open)}
                />
              </div>
            )}
            {actionRows.map(({ key, render }, index) => (
              // An action started from a menu opens More, so focus can return to it.
              <div
                key={key}
                className={cn("col-span-2 min-w-0", index < 2 && "mt-[6px]")}
                hidden={!isMoreOpen}
                onClickCapture={() => setIsMoreOpen(true)}
              >
                {render(true)}
              </div>
            ))}
          </div>
        </div>
      )}
      {!isLoading && notes.length > 0 && (
        <div className="text-muted-foreground text-scaled-12.5/17 flex flex-col gap-[4px]">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      )}
      {canRemoveImbuements && (
        <p className="text-destructive text-scaled-12.5/17 dark:text-red-400">
          Imbuing is disabled on this item. Remove its imbuements to get the crystals
          back.
        </p>
      )}
      {comparison && explanations}
      {imbuements.map((imbuement, index) => (
        // Two crystals of one kind can sit in the same item.
        <section key={`${imbuement.name}-${index}`} className="flex flex-col gap-[4px]">
          <h3 className="text-scaled-13/18 font-bold">
            Imbued with {imbuement.name}
            {!useritem.item.canBeImbued && ", not in use"}
          </h3>
          {/* Battles skip the imbuements of an item that no longer allows them. */}
          {useritem.item.canBeImbued && (
            <EffectExplanations
              label={`Effects of ${imbuement.name}`}
              rows={effectRows(imbuement.effects, useritem.level, useritem.item)}
              hasValues
              element={element}
            />
          )}
        </section>
      ))}
      {(details.length > 0 || hasOwnDetails || durabilityPercent !== null) && (
        <section aria-label="Details" className="flex flex-col gap-[6px] empty:hidden">
          <DetailRows rows={details} />
          {isCard && <CardDetails item={useritem.item} />}
          {isPack && <PackDetails item={useritem.item} />}
          {hasGoodDetails && (
            <GoodDetails
              item={useritem.item}
              evolutions={availableEvolutions?.map(({ name }) => name) ?? []}
            />
          )}
          {durabilityPercent !== null && (
            <div className="text-muted-foreground text-scaled-12.5/17 flex items-center gap-[12px]">
              <span>Durability</span>
              <span className="bg-muted h-[6px] flex-1 overflow-hidden rounded-full">
                <span
                  className={cn(
                    "block h-full rounded-full",
                    durabilityPercent < 25
                      ? "bg-red-600"
                      : durabilityPercent < 50
                        ? "bg-orange-500"
                        : "bg-green-600",
                  )}
                  style={{ width: `${durabilityPercent}%` }}
                />
              </span>
              <span className="text-foreground font-bold tabular-nums">
                {useritem.durability} / {useritem.item.maxDurability}
              </span>
            </div>
          )}
        </section>
      )}
      {(showDescription || !useritem.item.canBeTraded || isPriceShown) && (
        <footer className="border-input flex flex-col gap-[8px] border-t pt-[10px]">
          {showDescription && (
            <div
              data-reading-text
              className="text-muted-foreground text-scaled-13 leading-snug"
            >
              {parseHtml(look.description)}
            </div>
          )}
          {(!useritem.item.canBeTraded || isPriceShown) && (
            <div className="flex items-center justify-between gap-[8px]">
              {!useritem.item.canBeTraded && (
                <span className="bg-muted text-muted-foreground text-scaled-11.5 leading-scaled-18 inline-flex items-center gap-[4px] rounded-[6px] px-[6px]">
                  <Lock className="h-[11px] w-[11px]" aria-hidden />
                  Untradeable
                </span>
              )}
              {isPriceShown && (
                <RyoAmount
                  amount={sellPrice}
                  label="Sells for"
                  className="text-scaled-13/18 ml-auto text-amber-800 dark:text-amber-300"
                />
              )}
            </div>
          )}
        </footer>
      )}
      {!hasOwnDetails && (
        <CardActionButton
          icon={ChartColumnBig}
          label="Battle statistics"
          isRow
          className="border-t border-b-0"
          href={`/manual/item/statistics/${useritem.itemId}`}
        />
      )}
      {isSplitDialogOpen && useritem && (
        <Dialog open={isSplitDialogOpen} onOpenChange={setIsSplitDialogOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Split stack</DialogTitle>
              <DialogDescription>
                How many items do you want to keep in this stack? The rest will be moved
                to a new stack.
              </DialogDescription>
            </DialogHeader>
            <div className="py-[16px]">
              <Label htmlFor="quantity">Quantity to Keep</Label>
              <NumberInput
                id="quantity"
                min="1"
                max={useritem.quantity - 1}
                value={quantityToKeep}
                onValueChange={setQuantityToKeep}
                placeholder={`1-${useritem.quantity - 1}`}
                className="mt-[8px]"
              />
              <p className="text-muted-foreground text-scaled-13/18 mt-[8px]">
                Current stack: {useritem.quantity} items
              </p>
              {Number.isInteger(quantityToKeep) && quantityToKeep > 0 && (
                <p className="text-muted-foreground text-scaled-13/18 mt-[4px]">
                  New stack will have: {useritem.quantity - quantityToKeep} items
                </p>
              )}
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                onClick={() => {
                  setIsSplitDialogOpen(false);
                  setQuantityToKeep(Number.NaN);
                }}
                disabled={isSplitting}
              >
                Cancel
              </Button>
              <Button
                onClick={handleSplitStack}
                disabled={
                  isSplitting ||
                  !quantityToKeep ||
                  !Number.isInteger(quantityToKeep) ||
                  quantityToKeep < 1 ||
                  quantityToKeep >= useritem.quantity
                }
              >
                {isSplitting ? "Splitting" : "Split stack"}
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
      )}
      {/* Repair Item Selection Modal */}
      <RepairItemSelectionModal
        targetItem={useritem}
        repairKits={repairKits}
        isOpen={isRepairModalOpen}
        setIsOpen={setIsRepairModalOpen}
        onSelectRepairItem={(repairItemId, targetItemId) => {
          mutateRepairItem({ repairItemId, targetItemId });
        }}
        isPending={isUsingRepairItem}
      />
      {/* Variant Modal */}
      {isVariantsOpen && (
        <ItemVariantModal
          userItem={useritem as UserItemWithVariants}
          allUserItems={allUserItems}
          onClose={() => setIsVariantsOpen(false)}
        />
      )}
    </section>
  );
}

/** A main action: what it does and, below, what that replaces or needs. */
function MainButton({
  label,
  note,
  keyHint,
  isFilled = false,
  className,
  ...props
}: MainButtonProps) {
  return (
    <Button
      variant={isFilled ? "default" : "outline"}
      className={cn(
        "h-auto min-h-[44px] min-w-[calc(50%-4px)] flex-1 basis-0 flex-col gap-[1px] rounded-[12px] px-[5px] py-[6px] whitespace-normal",
        !isFilled && "border-input bg-card",
        className,
      )}
      {...props}
    >
      <span className="text-scaled-13/17 flex items-center gap-[6px] font-bold">
        {label}
        {keyHint && <KeyHint isOnDark={isFilled}>{keyHint}</KeyHint>}
      </span>
      {note && (
        <>
          {" "}
          <span className="text-scaled-12/15 line-clamp-2 font-normal tracking-[-0.2px] opacity-90">
            {note}
          </span>
        </>
      )}
    </Button>
  );
}

/**
 * This item's stats beside the worn one's, coloured where they help or harm. An item for the
 * hands compares with one hand at a time, chosen above the table.
 */
function Comparison({
  wornName,
  slot,
  stats,
  slots,
  onPick,
}: {
  /** The worn item, unless the hand is empty. */
  wornName: string | undefined;
  slot: ItemSlot;
  stats: ComparedStat[];
  slots: ItemSlot[];
  onPick: (slot: ItemSlot) => void;
}) {
  return (
    <section
      aria-label={`Compared with ${wornName ?? `an empty ${characterSlotName(slot)}`}`}
      className="flex flex-col gap-[8px]"
    >
      {slots.length > 1 && (
        <fieldset
          aria-label="Compared with"
          className="flex items-center justify-between gap-[8px]"
        >
          <span className="text-muted-foreground text-scaled-13" aria-hidden>
            Compared with
          </span>
          <span className="bg-muted flex h-[36px] rounded-[12px] p-[2px] pointer-coarse:h-[48px]">
            {slots.map((entry) => (
              <button
                key={entry}
                type="button"
                aria-pressed={entry === slot}
                onClick={() => onPick(entry)}
                className={cn(
                  "focus-visible:ring-ring text-scaled-13 cursor-pointer rounded-[10px] px-[14px] whitespace-nowrap outline-none focus-visible:ring-2",
                  entry === slot
                    ? "bg-card text-foreground font-bold shadow-sm"
                    : "text-muted-foreground hover:text-foreground font-medium",
                )}
              >
                {characterSlotName(entry)}
              </button>
            ))}
          </span>
        </fieldset>
      )}
      {stats.length > 0 ? (
        <table className="text-scaled-13/17 w-full border-collapse">
          <thead>
            <tr className="text-scaled-12/15 [&>*]:pb-[6px] [&>*]:align-bottom">
              <td />
              <th scope="col" className="pl-[8px] text-right font-bold">
                This item
              </th>
              <th scope="col" className="pl-[12px] text-right font-bold">
                {wornName ?? "Empty"}
              </th>
            </tr>
          </thead>
          <tbody>
            {stats.map((stat) => (
              <tr
                key={stat.key}
                className="border-input border-t [&>*]:py-[7px] [&>*]:align-top"
              >
                <th scope="row" className="text-muted-foreground text-left font-normal">
                  {stat.label}
                </th>
                <td className="pl-[8px] text-right font-bold tabular-nums">
                  <StatTone tone={stat.tone}>{stat.value ?? "None"}</StatTone>
                </td>
                <td className="text-muted-foreground pl-[12px] text-right tabular-nums">
                  {stat.worn ?? "None"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="text-muted-foreground text-scaled-13/18">The same stats</p>
      )}
    </section>
  );
}

/** What each effect does, in a sentence; with its amount where no comparison shows it. */
function EffectExplanations({
  label = "Effects",
  rows,
  hasValues,
  element,
}: {
  label?: string;
  rows: EffectRow[];
  hasValues: boolean;
  /** The player's own, which elemental damage takes. */
  element: string;
}) {
  return (
    <ul
      aria-label={label}
      className="text-muted-foreground text-scaled-12.5/17 flex flex-col gap-[4px]"
    >
      {rows.map((row) => {
        const { title, text } = effectText(row, element);
        return (
          <li key={row.key}>
            <b className="text-foreground">{hasValues ? title : row.stat}</b>
            {text && `: ${text}`}
          </li>
        );
      })}
    </ul>
  );
}

/** Evolves the item after naming what that costs and what still stands in its way. */
function EvolveAction({
  useritem,
  userData,
  evolution: evo,
  label,
  isRow,
  disabled,
  onEvolve,
}: {
  useritem: UserItemWithRelations;
  userData: NonNullable<UserWithRelations>;
  evolution: RouterOutputs["item"]["getEvolutions"][number];
  label: string;
  isRow: boolean;
  disabled: boolean;
  onEvolve: () => void;
}) {
  const isStillCrafting =
    !!useritem.craftingFinishedAt && useritem.craftingFinishedAt > new Date();
  const { remove: imbuementsLost } = partitionImbuementsForItemTransfer(
    useritem.imbuements,
    evo,
  );
  const canEvolve =
    canAttemptAwakeAction(userData) &&
    useritem.level >= ITEM_LEVEL_CAP &&
    useritem.quantity === 1 &&
    !useritem.isInAuction &&
    !isStillCrafting &&
    meetsEvolutionStatRequirements(evo, userData) &&
    hasRequiredLevel(userData.level, evo.requiredLevel) &&
    (!evo.bloodlineId || evo.bloodlineId === userData.bloodlineId);
  return (
    <Confirm
      title={`Evolve to ${evo.name}`}
      guardsSecondPress
      confirmDisabled={!canEvolve}
      disabled={disabled}
      triggerAsChild
      button={
        <CardActionButton
          id={`evolve-${evo.id}`}
          icon={CircleFadingArrowUp}
          label={label}
          hint={
            useritem.level < ITEM_LEVEL_CAP
              ? `Needs level ${ITEM_LEVEL_CAP}`
              : `Into ${evo.name}`
          }
          isRow={isRow}
        />
      }
      onAccept={(e) => {
        e.preventDefault();
        if (canEvolve) onEvolve();
      }}
    >
      <p>
        Evolve <b>{useritem.item.name}</b> into <b>{evo.name}</b>?
      </p>
      <p className="text-muted-foreground text-scaled-13/18 mt-[8px]">
        This replaces your current item. The evolved item starts at level 1 and can be
        leveled to {ITEM_LEVEL_CAP} through PvP. Durability is capped to the new
        item&apos;s max.
      </p>
      {imbuementsLost.length > 0 && (
        <p className="text-destructive text-scaled-13/18 dark:text-red-400">
          Warning: the following imbuement
          {imbuementsLost.length === 1 ? "" : "s"} cannot transfer to this evolution and
          will be removed:{" "}
          <b>
            {imbuementsLost
              .map((imb) => imb.item?.name ?? "Unknown crystal")
              .join(", ")}
          </b>
        </p>
      )}
      {!canAttemptAwakeAction(userData) && (
        <p className="text-destructive text-scaled-13/18 dark:text-red-400">
          Must be awake to evolve an item (current: {userData.status.toLowerCase()}).
        </p>
      )}
      {useritem.level < ITEM_LEVEL_CAP && (
        <p className="text-destructive text-scaled-13/18 dark:text-red-400">
          Required Item Level: <b>{ITEM_LEVEL_CAP}</b> (current: {useritem.level})
        </p>
      )}
      {useritem.quantity !== 1 && (
        <p className="text-destructive text-scaled-13/18 dark:text-red-400">
          Split the stack to a single item before evolving.
        </p>
      )}
      {isStillCrafting && (
        <p className="text-destructive text-scaled-13/18 dark:text-red-400">
          Cannot evolve an item that is still crafting.
        </p>
      )}
      {evo.requiredLevel > 1 && (
        <p className="text-scaled-13/18">
          Required Character Level: <b>{evo.requiredLevel}</b>
        </p>
      )}
      {EVOLUTION_STAT_FIELDS.map(({ id, label }) =>
        evo[id] ? (
          <p key={id} className="text-scaled-13/18">
            Required {label}: <b>{evo[id].toLocaleString()}</b>
          </p>
        ) : null,
      )}
      {evo.bloodlineId && evo.bloodlineId !== userData.bloodlineId && (
        <p className="text-destructive text-scaled-13/18 dark:text-red-400">
          You do not have the bloodline this evolution requires.
        </p>
      )}
    </Confirm>
  );
}

/** A sell or drop action with its confirmation. */
function SellConfirm({
  title,
  label,
  hint,
  proceedLabel,
  isDrop = false,
  isMain = false,
  keyHint,
  isRow,
  isSelling,
  onAccept,
  children,
}: {
  title: string;
  label: string;
  hint: string;
  proceedLabel: string;
  isDrop?: boolean;
  /** The main sale or drop: item menus open it, and it keeps the `sell` id. */
  isMain?: boolean;
  /** The key that opens this confirmation, shown on devices with a keyboard. */
  keyHint?: string;
  isRow: boolean;
  isSelling: boolean;
  onAccept: () => void;
  children: ReactNode;
}) {
  return (
    <Confirm
      title={title}
      tone="destructive"
      guardsSecondPress
      proceed_label={proceedLabel}
      proceed_loading_label={isDrop ? "Dropping" : "Selling"}
      isLoading={isSelling}
      triggerAsChild
      button={
        <CardActionButton
          id={isMain ? "sell" : undefined}
          data-card-action={isMain ? "sell" : undefined}
          icon={isDrop ? ArrowDownToLine : Coins}
          label={label}
          hint={hint}
          keyHint={keyHint}
          isRow={isRow}
        />
      }
      onAccept={onAccept}
    >
      {children}
    </Confirm>
  );
}

/** Actions that fit in one row of icons over words; the last place turns into More. */
const MAX_TILES = 4;

/** Details the card already gives: its place, its experience beside the level. */
const SHOWN_ELSEWHERE = ["Slot", "XP per level"];

const NO_KIT_NOTE = "You have no repair kit";

const CHIP =
  "inline-flex items-center rounded-[6px] bg-muted px-[7px] font-bold text-scaled-12/21 text-foreground whitespace-nowrap";

/**
 * Short landscape screens (a phone on its side) open the inspector in a low sheet: a
 * smaller card face keeps the actions in view on open.
 */
const SHORT_SCREEN_FACE =
  "[@media(max-height:500px)_and_(orientation:landscape)]:w-[88px]";

const hasHealEffect = (effects: { type: string }[]) =>
  effects.some(({ type }) => type === "heal");

/** "Hand 1 or 2", "Accessory", "Battle pouch", "Head": where an item can go. */
const fitsText = (item: UserItemWithRelations["item"]) => {
  const slots =
    item.itemType === "COSMETIC" ? cosmeticSlotsForItem(item) : fittingSlots(item);
  if (isPouchOnly(slots)) return itemSlotsName(item);
  if (slots.length === 2 && slots.every((slot) => slot.startsWith("HAND_")))
    return "Hand 1 or 2";
  return slots.length > 0 ? itemPlaceName(item) : "";
};

/** One of the card's further actions, drawn as a tile or as a row under More. */
type CardActionEntry = {
  key: string;
  /** Said below the row while the action stands there without its hint. */
  note?: string;
  render: (isRow: boolean) => ReactNode;
};

interface MainButtonProps
  extends Omit<ButtonProps, "children" | "variant" | "size" | "asChild"> {
  label: string;
  /** What it replaces, where it goes or what it needs. */
  note?: string;
  keyHint?: string;
  /** The card's leading action. */
  isFilled?: boolean;
}

interface ItemInspectorProps {
  onEvolutionResult?: (
    result: MutationFeedback & { actionNotice?: string; announcements?: string[] },
  ) => void;
  userItem: UserItemWithRelations;
  /** Every carried item, for repair kits and variant tokens held elsewhere. */
  allUserItems: UserItemWithRelations[] | undefined;
  userData: NonNullable<UserWithRelations>;
  onClose: () => void;
  /** Uses the workspace guard so panel changes cannot repeat an in-flight toggle. */
  onEquip: (
    input: { userItemId: string; slot?: ItemSlot },
    onSettled: () => void,
  ) => void;
  /** The slot this item was inspected from or the player picked: what the card equips to. */
  equipSlot?: ItemSlot;
  /** The restriction on a slot, so a refused one is disabled with its reason. */
  getBlockedReason?: (slot: ItemSlot) => string | null;
  /**
   * The page keeps the picked slot in `equipSlot`, so slots beside the card can be tapped
   * too; without it the card remembers the chosen hand itself.
   */
  onPickSlot?: (slot: ItemSlot) => void;
  /** See `useItemActions`. */
  prepareGearChange?: Parameters<typeof useItemActions>[0]["prepareGearChange"];
  isEquipping: boolean;
  /** Opens battle-key assignment; offered on devices with a keyboard. */
  onSetHotkey?: (userItem: UserItemWithRelations) => void;
  /** Why the item does not work in battle while equipped, if it does not. */
  masteryWarning?: string;
  /** Storing in or taking out of home storage; away from home only Home shows it, blocked. */
  homeMove?: {
    /** Why the stack cannot move now, such as a full bucket. */
    blockedReason: string | null;
    /** Away from home: storage can only be looked at. */
    isUnreachable?: boolean;
    isMoving: boolean;
    onMove: () => void;
    /** Where the stack would go and how full that is, such as Main storage 25/60. */
    destination?: { label: string; used: number; max: number };
  };
  /**
   * With home storage open: the card is about storing or taking out, with no equipping,
   * comparisons or changes to the gear other than fortifying.
   */
  isStorageView?: boolean;
  /** Shows the ceremony of an opened Kessen card pack, which outlives the inspector. */
  onPackReveal?: (reveal: CardPackReveal) => void;
  /** Opens another stack, such as the separated surplus of a card. */
  onInspectStack?: (userItemId: string) => void;
  /** Received since the last visit to the Items page. */
  isNew?: boolean;
  /** Opens the slot's Change item window for an equipped item. */
  onChangeItem?: (slot: ItemSlot) => void;
  /** The favorite star, beside the close button. */
  favorite?: ReactNode;
}
