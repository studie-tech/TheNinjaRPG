"use client";

import type { LucideIcon } from "lucide-react";
import {
  Crosshair,
  Footprints,
  Hand,
  HardHat,
  KeyRound,
  LayoutGrid,
  PersonStanding,
  Ribbon,
  Shirt,
  Sparkles,
  WandSparkles,
  X,
} from "lucide-react";
import type React from "react";
import { useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ContextMenuItem, ContextMenuLabel } from "@/components/ui/context-menu";
import { Switch } from "@/components/ui/switch";
import {
  ItemRarities,
  type ItemRarity,
  type ItemSlot,
  type ItemType,
} from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useCosmetics } from "@/hooks/useCosmetics";
import { useItemSlots } from "@/hooks/useItemSlots";
import { useSpriteWardrobe } from "@/hooks/useSpriteWardrobe";
import ContentImage from "@/layout/ContentImage";
import {
  activeFilters,
  focusFilterTool,
  returnToTool,
  useListScroll,
} from "@/layout/items/BackpackList";
import { BagHeader, FilterChips } from "@/layout/items/BagHeader";
import { MAIN_ACTION, SHEET_HEAD, THIN_SCROLL } from "@/layout/items/controls";
import { CHARACTER_SLOTS, equipmentLayout } from "@/layout/items/EquipmentFigure";
import { FilterWindow } from "@/layout/items/FilterWindow";
import {
  ItemArt,
  rarityFrameClass,
  TILE_ART,
  TILE_NOTE,
  tileClass,
  tileNameClass,
} from "@/layout/items/ItemCard";
import { TileMenu } from "@/layout/items/ItemContextMenu";
import {
  type LookSelection,
  LookUndo,
  useClearLookUndo,
  useOfferLookUndo,
} from "@/layout/items/LookUndo";
import { ScrollStrip } from "@/layout/items/ScrollStrip";
import { SidebarButton } from "@/layout/items/SidebarButton";
import Loader from "@/layout/Loader";
import { applyActiveVariant, cosmeticSlotsForItem } from "@/libs/item";
import {
  hasRarity,
  type ItemSlotLayout,
  isPouchOnly,
  itemSlotsName,
  rarityCounts,
  slotName,
} from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";

/**
 * What the paper doll shows in a slot in Look mode: the cosmetic shown there, or nothing
 * when the slot shows its gear.
 */
export const useCosmeticLooks = () => {
  const { wardrobe } = useCosmetics();
  const slots = wardrobe.data?.slots ?? [];
  const owned = wardrobe.data?.owned ?? [];
  return (slot: ItemSlot) => {
    const shown = slots.find((entry) => entry.slot === slot);
    if (!shown?.item) return undefined;
    return {
      name: shown.variant?.name ?? shown.item.name,
      image: shown.variant?.image ?? shown.item.image ?? null,
      rarity:
        owned.find((entry) => entry.item.id === shown.itemId)?.item.rarity ?? "COMMON",
    };
  };
};

/**
 * One slot's cosmetics in the Change window style: showing the gear, then every owned
 * cosmetic and unlocked variant that fits, the shown one marked.
 */
export function CosmeticSlotPicker({
  slot,
  user,
  onClose,
}: {
  slot: ItemSlot;
  user: Wearer;
  onClose: () => void;
}) {
  const { wardrobe, select, error } = useCosmetics();
  const itemSlots = useItemSlots();
  const title = `Look: ${slotName(slot, itemSlots)}`;
  const worn = wornIn(user, slot);
  const shown = wardrobe.data?.slots.find((entry) => entry.slot === slot);
  const choices = wardrobe.data ? cosmeticChoices(wardrobe.data, slot) : [];
  const { offer, isBusy, save } = useOfferLookUndo();
  const isSaving = select.isPending || isBusy;
  const show = (name: string, itemId: string | null, variantId: string | null = null) =>
    save(async () => {
      const next = { slot: slot as LookSelection["slot"], itemId, variantId };
      offer(
        changeMessage(name, next, !!worn, itemSlots),
        [next],
        wardrobe.data?.slots ?? [],
      );
      await select
        .mutateAsync({ slot: next.slot, itemId, ...(itemId ? { variantId } : {}) })
        .catch(() => undefined);
    });
  return (
    <section
      aria-label={title}
      aria-busy={select.isPending}
      className="flex flex-col gap-[10px]"
    >
      <div className={cn("flex items-center justify-between gap-[8px]", SHEET_HEAD)}>
        <h2 className="text-primary dark:text-primary-foreground text-scaled-16 font-bold">
          {title}
        </h2>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close look"
          onClick={onClose}
          className="text-muted-foreground h-[32px] w-[32px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
        >
          <X className="h-[16px] w-[16px]" aria-hidden />
        </Button>
      </div>
      {wardrobe.isPending ? (
        <Loader explanation="Loading cosmetics" />
      ) : !wardrobe.data ? (
        <WardrobeFailure onRetry={() => void wardrobe.refetch()} />
      ) : (
        <ul className="flex flex-col gap-[6px]">
          <CosmeticRow
            art={worn ? applyActiveVariant(worn).image : undefined}
            rarity={worn?.item.rarity}
            name={worn ? applyActiveVariant(worn).name : "Nothing worn"}
            note={shown ? "Shows the gear you wear" : "Shown now"}
            action={
              <Button
                variant="outline"
                className={LOOK_BUTTON}
                disabled={!shown || isSaving}
                onClick={() => show(shownName(shown), null)}
              >
                Show gear
              </Button>
            }
          />
          {choices.map(({ item, variant }) => {
            const isShown =
              shown?.itemId === item.id && shown.variantId === (variant?.id ?? null);
            return (
              <CosmeticRow
                key={`${item.id}-${variant?.id ?? "base"}`}
                art={variant?.image ?? item.image}
                rarity={item.rarity}
                name={variant?.name ?? item.name}
                note={
                  !isShown
                    ? "Cosmetic"
                    : worn
                      ? "Shown now"
                      : "Shows once you equip gear here"
                }
                isShown={isShown}
                action={
                  <Button
                    className={LOOK_BUTTON}
                    disabled={isShown || isSaving}
                    onClick={() =>
                      show(variant?.name ?? item.name, item.id, variant?.id ?? null)
                    }
                  >
                    {!isShown ? "Show" : worn ? "Shown" : "Saved"}
                  </Button>
                }
              />
            );
          })}
        </ul>
      )}
      {wardrobe.data && choices.length === 0 && (
        <p className="text-muted-foreground text-scaled-12">
          No cosmetics for this slot yet. Make one from an item's card in your backpack.
        </p>
      )}
      {error && (
        <p role="alert" className="text-destructive text-scaled-13 dark:text-red-400">
          {error}
        </p>
      )}
      <LookUndo isInPicker />
    </section>
  );
}

/**
 * Every owned cosmetic as tiles beside the doll in Look mode, with the backpack's search
 * and filters; slots without a cosmetic stay out of the strip, and the keystone and pouch,
 * which the doll leaves out, share one group. A tile shows its cosmetic or takes it off
 * again. In a slot without worn gear it is only saved until some is equipped.
 */
export function CosmeticCollection({
  user,
  title,
  onOpen,
}: {
  user: Wearer;
  /** The panel's title, beside the tools. */
  title?: React.ReactNode;
  /** Inspect: the cosmetic's card, read-only; its tile takes the focus back afterwards. */
  onOpen: (
    itemId: string,
    variantId: string | null,
    trigger: HTMLButtonElement | null,
  ) => void;
}) {
  const { wardrobe, select, error } = useCosmetics();
  const itemSlots = useItemSlots();
  const { offer, isBusy, save } = useOfferLookUndo();
  useClearLookUndo();
  const [filter, setFilter] = useState<CosmeticKind>("ALL");
  const [sort, setSort] = useState<CosmeticSort>("rarity");
  const [rarities, setRarities] = useState<ItemRarity[]>([]);
  const [query, setQuery] = useState("");
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const scrollerRef = useListScroll([filter, query, sort, ...rarities].join());
  // The tile being changed shows its new state until the server answers.
  const [pending, setPending] = useState<{
    key: string;
    slot: ItemSlot;
    isShown: boolean;
  } | null>(null);
  /**
   * Shows a cosmetic on a slot, or stops showing it. The undo bar says what changed; only a
   * failure gets a toast.
   */
  const toggle = async (
    key: string,
    name: string,
    slot: ItemSlot,
    itemId: string | null,
    variantId: string | null,
  ) => {
    setPending({ key, slot, isShown: !!itemId });
    const next = { slot: slot as LookSelection["slot"], itemId, variantId };
    offer(
      changeMessage(name, next, !!wornIn(user, slot), itemSlots),
      [next],
      wardrobe.data?.slots ?? [],
    );
    const result = await select
      .mutateAsync({
        slot: next.slot,
        itemId,
        ...(itemId ? { variantId } : {}),
      })
      .catch((failure: unknown) => ({
        success: false,
        message:
          failure instanceof Error ? failure.message : "Could not change your look",
      }));
    if (!result.success) showMutationToast({ ...result, variant: "destructive" });
    setPending(null);
  };
  if (wardrobe.isPending)
    return (
      <>
        {title}
        <Loader explanation="Loading cosmetics" />
      </>
    );
  if (!wardrobe.data)
    return (
      <>
        {title}
        <WardrobeFailure onRetry={() => void wardrobe.refetch()} />
      </>
    );
  const data = wardrobe.data;
  const row = equipmentLayout(itemSlots).map((entry) => entry.slot);
  const tiles = cosmeticChoices(data).map((tile) => {
    // In the order of the figure, the accessory place before the pouch.
    const slots = row.filter((entry) => tile.slots.includes(entry));
    const defaults = defaultSlots(slots, tile.item.itemType, itemSlots);
    // A specific slot filter targets that slot even when the same look is on another.
    const target =
      filter !== "ALL" && filter !== "OFF_DOLL" && slots.includes(filter)
        ? filter
        : undefined;
    const shownOn = data.slots.find(
      (entry) =>
        (!target || entry.slot === target) &&
        entry.itemId === tile.item.id &&
        entry.variantId === (tile.variant?.id ?? null),
    )?.slot;
    // For a group, prefer where it shows, then the first fitting slot with gear.
    const slot =
      target ??
      shownOn ??
      defaults.find((entry) => wornIn(user, entry)) ??
      defaults[0] ??
      "NONE";
    return { ...tile, slots, shownOn, slot };
  });
  const slotKinds: {
    value: CosmeticKind;
    label: string;
    icon: LucideIcon;
    count: number;
  }[] = [
    {
      value: "ALL" as const,
      label: "All slots",
      icon: LayoutGrid,
      count: tiles.length,
    },
    ...COSMETIC_SLOTS.map(({ slot, label }) => ({
      value: slot,
      label,
      icon: SLOT_ICONS[slot] ?? Sparkles,
      count: tiles.filter((tile) => fits(tile.slots, slot)).length,
    })),
    {
      value: "OFF_DOLL" as const,
      label: "Keystone and pouch",
      icon: KeyRound,
      count: tiles.filter((tile) => fits(tile.slots, "OFF_DOLL")).length,
    },
  ].filter((entry) => entry.value === "ALL" || entry.count > 0);
  const kind = slotKinds.find((entry) => entry.value === filter) ?? slotKinds[0];
  const search = query.trim().toLowerCase();
  const matching = tiles.filter(
    (tile) =>
      (!kind || kind.value === "ALL" || fits(tile.slots, kind.value)) &&
      (tile.variant?.name ?? tile.item.name).toLowerCase().includes(search),
  );
  const counts = rarityCounts(matching);
  const shown = sortCosmetics(matching.filter(hasRarity(rarities)), sort, itemSlots);
  const { chips, clearFilters, onRarity } = activeFilters(
    kind,
    counts,
    rarities,
    setFilter,
    setRarities,
  );
  return (
    <div
      ref={rootRef}
      className="flex min-h-0 min-w-0 flex-1 flex-col gap-[8px] @min-[600px]:gap-[10px]"
    >
      {tiles.length === 0 ? (
        title
      ) : (
        <BagHeader
          title={title}
          query={query}
          onQueryChange={setQuery}
          searchLabel="Search cosmetics"
          filterCount={chips.length}
          onFilter={() => setIsFilterOpen(true)}
        />
      )}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-[8px] @min-[600px]:flex-row">
        {slotKinds.length > 2 && (
          <nav aria-label="Cosmetic slots" className="flex min-w-0 shrink-0">
            <ScrollStrip
              active={kind?.value ?? "ALL"}
              isUpright
              noun="cosmetic slots"
              className="flex-1"
            >
              {slotKinds.map((entry) => (
                <SidebarButton
                  key={entry.value}
                  icon={entry.icon}
                  label={
                    entry.value === "ALL" ? "All cosmetics" : `${entry.label} cosmetics`
                  }
                  isAll={entry.value === "ALL"}
                  count={entry.count}
                  isPressed={entry.value === kind?.value}
                  onClick={() => setFilter(entry.value)}
                />
              ))}
            </ScrollStrip>
          </nav>
        )}
        {tiles.length === 0 ? (
          <div className="border-input flex flex-1 flex-col items-center gap-[6px] self-start rounded-[12px] border border-dashed p-[24px] text-center">
            <Sparkles className="text-muted-foreground h-[24px] w-[24px]" aria-hidden />
            <p className="text-scaled-13 font-semibold">No cosmetics yet</p>
            <p className="text-muted-foreground text-scaled-12">
              Open an item in your backpack and choose Make Cosmetic. This consumes one
              copy to unlock its appearance. Your stats come from the gear you wear.
            </p>
          </div>
        ) : (
          <div
            ref={scrollerRef}
            className={cn(
              "relative isolate flex min-h-0 min-w-0 flex-1 flex-col gap-[8px] @min-[600px]:overflow-y-auto @min-[600px]:pr-[2px]",
              THIN_SCROLL,
            )}
          >
            <FilterChips
              chips={chips}
              onClear={clearFilters}
              onTaken={() => focusFilterTool(rootRef.current)}
            />
            <ul
              aria-label="Cosmetics"
              aria-busy={select.isPending}
              // Cosmetics are few and look alike in small, so wide panels show them larger.
              className="grid grid-cols-[repeat(auto-fill,minmax(min(calc((100%_-_8px)/2),max(5.5rem,min(76px,calc((100%_-_16px)/3)),min(6.35rem,calc((var(--font-scale)_-_1)*999px)))),1fr))] content-start gap-[8px] @min-[600px]:grid-cols-[repeat(auto-fill,minmax(110px,1fr))]"
            >
              {shown.map(({ item, variant, slot, slots, shownOn }) => {
                const variantId = variant?.id ?? null;
                const key = `${item.id}-${variantId ?? "base"}`;
                const isShown =
                  pending?.key === key && pending.slot === slot
                    ? pending.isShown
                    : !!shownOn;
                const name = variant?.name ?? item.name;
                const label = slotName(slot, itemSlots);
                const isSavedOnly = isShown && !wornIn(user, slot);
                return (
                  <li key={key}>
                    <TileMenu
                      entries={(later) => (
                        <>
                          <ContextMenuLabel>{name}</ContextMenuLabel>
                          {/* One cosmetic can show in several of the slots it fits. */}
                          {slots.map((target) => {
                            const isShownHere = data.slots.some(
                              (entry) =>
                                entry.slot === target &&
                                entry.itemId === item.id &&
                                entry.variantId === variantId,
                            );
                            return (
                              <ContextMenuItem
                                key={target}
                                disabled={isBusy}
                                onSelect={() =>
                                  void save(() =>
                                    isShownHere
                                      ? toggle(key, name, target, null, null)
                                      : toggle(key, name, target, item.id, variantId),
                                  )
                                }
                              >
                                {isShownHere ? "Stop showing on" : "Show on"}{" "}
                                {slotName(target, itemSlots)}
                              </ContextMenuItem>
                            );
                          })}
                          <ContextMenuItem
                            onSelect={later((trigger) =>
                              onOpen(item.id, variantId, trigger),
                            )}
                          >
                            Inspect
                          </ContextMenuItem>
                        </>
                      )}
                    >
                      <button
                        type="button"
                        aria-label={`${name}, ${label}${isSavedOnly ? ", saved, no gear in this slot" : ""}`}
                        aria-pressed={isShown}
                        aria-disabled={isBusy}
                        aria-busy={pending?.key === key}
                        onClick={() => {
                          void save(() =>
                            shownOn
                              ? toggle(key, name, shownOn, null, null)
                              : toggle(key, name, slot, item.id, variantId),
                          );
                        }}
                        className={cn(
                          tileClass(item.rarity, isShown),
                          pending?.key === key && "opacity-80",
                        )}
                      >
                        <ItemArt
                          image={variant?.image ?? item.image}
                          alt={name}
                          rarity={item.rarity}
                          isShaded={false}
                          className={TILE_ART}
                        >
                          {isShown && (
                            <span
                              className={cn(
                                "text-scaled-11 leading-scaled-19 absolute inset-x-0 bottom-[6px] z-10 mx-auto w-fit rounded-full px-[9px] font-bold text-white",
                                isSavedOnly ? "bg-neutral-700" : "bg-violet-700",
                              )}
                            >
                              {isSavedOnly ? "Saved" : "Shown"}
                            </span>
                          )}
                        </ItemArt>
                        <span className={tileNameClass(name)}>{name}</span>
                        <span className={TILE_NOTE}>{label}</span>
                      </button>
                    </TileMenu>
                  </li>
                );
              })}
            </ul>
            {shown.length === 0 && (
              <p className="text-muted-foreground text-scaled-13 py-[24px] text-center">
                No cosmetics match
              </p>
            )}
          </div>
        )}
      </div>
      {error && (
        <p role="alert" className="text-destructive text-scaled-13 dark:text-red-400">
          {error}
        </p>
      )}
      <LookUndo />
      {isFilterOpen && (
        <FilterWindow
          sorts={COSMETIC_SORTS}
          sort={sort}
          onSort={setSort}
          kinds={slotKinds}
          kind={kind?.value ?? "ALL"}
          onKind={setFilter}
          rarities={counts}
          pickedRarities={rarities}
          onRarity={onRarity}
          onClear={clearFilters}
          shownCount={shown.length}
          noun="cosmetic"
          onClose={() => setIsFilterOpen(false)}
          onCloseAutoFocus={(event) => returnToTool(event, rootRef.current)}
        />
      )}
    </div>
  );
}

/** In place of the cosmetics when they could not be loaded. */
function WardrobeFailure({ onRetry }: { onRetry: () => void }) {
  return (
    <div
      role="alert"
      className="text-scaled-13 flex flex-wrap items-center gap-x-[10px] gap-y-[6px]"
    >
      Could not load cosmetics.
      <Button
        className={LOOK_BUTTON}
        onClick={(event) => {
          // The button leaves while it loads, so its focus goes to the panel around it.
          const panel = event.currentTarget.closest("section");
          panel?.setAttribute("tabindex", "-1");
          panel?.focus({ preventScroll: true });
          onRetry();
        }}
      >
        Retry
      </Button>
    </div>
  );
}

/**
 * One owned cosmetic's card, read-only: its art, name, the slots it fits and where it is
 * shown. Showing it is a click on its tile or an entry of the tile's menu.
 */
export function CosmeticCard({
  itemId,
  variantId,
  user,
  onClose,
}: {
  itemId: string;
  variantId: string | null;
  user: Wearer;
  onClose: () => void;
}) {
  const { wardrobe } = useCosmetics();
  const itemSlots = useItemSlots();
  const owned = wardrobe.data?.owned.find((entry) => entry.item.id === itemId);
  if (!owned) return null;
  const { item } = owned;
  const variant = item.variants.find((entry) => entry.id === variantId) ?? null;
  const name = variant?.name ?? item.name;
  const shownIn = (wardrobe.data?.slots ?? []).filter(
    (entry) => entry.itemId === itemId && (entry.variantId ?? null) === variantId,
  );
  const slots = cosmeticSlotsForItem(item);
  const namesOf = (isWorn: boolean) =>
    shownIn
      .filter((entry) => !!wornIn(user, entry.slot) === isWorn)
      .map((entry) => slotName(entry.slot, itemSlots))
      .join(", ");
  const shownOn = namesOf(true);
  const savedFor = namesOf(false);
  return (
    <section aria-label={name} className="flex flex-col gap-[12px]">
      <header className={cn("flex items-start gap-[12px]", SHEET_HEAD)}>
        <span
          className={cn(
            "relative h-[64px] w-[64px] shrink-0 overflow-hidden rounded-[12px] border-2",
            rarityFrameClass[item.rarity],
          )}
        >
          <ContentImage
            image={variant?.image ?? item.image}
            alt=""
            rarity={item.rarity}
            className="h-full max-h-none w-full max-w-none"
            hideBorder
          />
        </span>
        <span className="min-w-0 flex-1">
          <h2 className="text-scaled-16 leading-tight font-bold">{name}</h2>
          <span className="text-muted-foreground text-scaled-12 mt-[4px] flex flex-wrap gap-[6px]">
            <span className="leading-scaled-20 rounded-full bg-violet-500/15 px-[8px] font-semibold text-violet-700 dark:text-violet-300">
              Cosmetic
            </span>
            {(isPouchOnly(slots)
              ? [itemSlotsName(item)]
              : slots.map((slot) => slotName(slot, itemSlots))
            ).map((name) => (
              <span
                key={name}
                className="bg-muted leading-scaled-20 rounded-full px-[8px]"
              >
                {name}
              </span>
            ))}
          </span>
        </span>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close cosmetic"
          onClick={onClose}
          className="text-muted-foreground h-[32px] w-[32px] pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
        >
          <X className="h-[16px] w-[16px]" aria-hidden />
        </Button>
      </header>
      <p className="text-muted-foreground text-scaled-12.5">
        Changes how you look in that slot. Your stats always come from the gear you
        wear.
      </p>
      {shownOn && <p className="text-scaled-13 font-semibold">Shown on {shownOn}</p>}
      {savedFor && (
        <p className="text-scaled-13 font-semibold">
          Saved for {savedFor}. Equip gear there to show it.
        </p>
      )}
      {shownIn.length === 0 && (
        <p className="text-scaled-13 font-semibold">Not shown</p>
      )}
    </section>
  );
}

/** Under the doll in Look mode: the removable base accessories. */
export function LookExtras() {
  const id = useId();
  const {
    wardrobe: baseWardrobe,
    save: saveBaseWardrobe,
    error: baseError,
  } = useSpriteWardrobe();
  const { error } = useCosmetics();
  return (
    <div className="flex flex-col gap-[10px]">
      <fieldset
        disabled={saveBaseWardrobe.isPending}
        aria-busy={saveBaseWardrobe.isPending}
      >
        <legend className="text-foreground text-scaled-13/16 mb-[6px] font-bold">
          Base accessories
        </legend>
        <div className="flex flex-wrap gap-[5px]">
          {(
            [
              ["eyeWrap", "Eye wrap"],
              ["glasses", "Glasses"],
              ["piercing", "Piercing"],
            ] as const
          ).map(([key, accessory]) => (
            <label
              key={key}
              htmlFor={`${id}-${key}`}
              className={cn(
                "border-input text-scaled-12 flex h-[36px] min-w-0 flex-auto cursor-pointer items-center justify-between gap-[4px] rounded-[10px] border px-[6px] font-semibold whitespace-nowrap pointer-coarse:h-[44px]",
                baseWardrobe.accessories[key] &&
                  "border-ring bg-muted/60 ring-ring ring-1 ring-inset",
              )}
            >
              {accessory}
              <Switch
                id={`${id}-${key}`}
                checked={baseWardrobe.accessories[key]}
                disabled={saveBaseWardrobe.isPending}
                // Off reads as empty beside the filled track of On: an outline and its knob.
                className="data-[state=unchecked]:border-muted-foreground data-[state=unchecked]:[&>span]:bg-muted-foreground data-[state=unchecked]:bg-transparent"
                onCheckedChange={(checked) =>
                  saveBaseWardrobe.mutate({
                    accessories: { ...baseWardrobe.accessories, [key]: checked },
                  })
                }
              />
            </label>
          ))}
        </div>
        <p className="text-muted-foreground text-scaled-11 mt-[6px]">
          They show wherever worn gear leaves them visible.
        </p>
        {saveBaseWardrobe.isPending && (
          <p role="status" className="text-scaled-12">
            Saving accessories…
          </p>
        )}
        {baseError && (
          <p role="alert" className="text-destructive text-scaled-12 dark:text-red-400">
            {baseError}
          </p>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-destructive text-scaled-12 dark:text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}

/**
 * The Look mode actions at the head of the character panel: fill each slot that shows its gear with an owned
 * cosmetic, or show the gear in every slot again. Each step waits for the server before
 * the next. Each confirmed step updates the wardrobe, and the undo bar says what changed.
 * A button with nothing to do stays focusable and says why on hover.
 */
export function LookActions({ user }: { user: Wearer }) {
  const { wardrobe, select, refreshWardrobe, error } = useCosmetics();
  const itemSlots = useItemSlots();
  const { offer, withdraw, isBusy, save } = useOfferLookUndo();
  const { fills, shown, autoReason, removeReason } = planLookActions(
    wardrobe.data,
    wardrobe.isPending,
  );
  const run = async (
    steps: { slot: ItemSlot; itemId: string | null }[],
    describe: (slots: ItemSlot[]) => string,
  ) => {
    withdraw();
    const before = wardrobe.data?.slots ?? [];
    const changed: LookSelection[] = [];
    for (const step of steps) {
      const slot = step.slot as LookSelection["slot"];
      // A refused step ends the run; what changed so far is still listed.
      const result = await select
        .mutateAsync({
          slot,
          itemId: step.itemId,
          ...(step.itemId ? { variantId: null } : {}),
        })
        .catch(() => null);
      if (!result) break;
      if (!result.success) {
        await refreshWardrobe();
        break;
      }
      changed.push({ slot, itemId: step.itemId, variantId: null });
    }
    if (changed.length > 0) {
      offer(describe(changed.map(({ slot }) => slot)), changed, before);
    }
  };
  return (
    <div className="flex shrink-0 flex-wrap gap-[8px]">
      <Button
        size="sm"
        className={cn(
          MAIN_ACTION,
          "flex-1 px-[8px]",
          !!autoReason && "cursor-not-allowed opacity-50",
        )}
        aria-disabled={isBusy || !!autoReason}
        aria-busy={isBusy}
        hoverText={autoReason ?? "Show a cosmetic in every slot that shows your gear"}
        onClick={() => {
          if (autoReason) return;
          void save(() => run(fills, (slots) => filledMessage(slots, user, itemSlots)));
        }}
      >
        <WandSparkles className="size-[16px]" aria-hidden />
        Auto equip cosmetics
      </Button>
      <Button
        variant="outline"
        size="sm"
        className={cn(
          MAIN_ACTION,
          "bg-card px-[8px]",
          !!removeReason && "cursor-not-allowed opacity-50",
        )}
        aria-disabled={isBusy || !!removeReason}
        aria-busy={isBusy}
        aria-label="Remove all cosmetics"
        hoverText={removeReason ?? "Show your gear again in every slot"}
        onClick={() => {
          if (removeReason) return;
          void save(() =>
            run(
              shown.map((entry) => ({ slot: entry.slot, itemId: null })),
              (slots) => `Cosmetics removed from ${slotNames(slots, itemSlots)}`,
            ),
          );
        }}
      >
        <X className="size-[16px]" aria-hidden />
        Remove all
      </Button>
      {error && (
        <p
          role="alert"
          className="text-destructive text-scaled-12 w-full dark:text-red-400"
        >
          {error}
        </p>
      )}
    </div>
  );
}

/** The slots each Look action changes and why an action is unavailable. */
export const planLookActions = (
  data: ReturnType<typeof useCosmetics>["wardrobe"]["data"],
  isLoading: boolean,
) => {
  if (!data) {
    const reason = isLoading
      ? "Loading your cosmetics"
      : "Your cosmetics could not be loaded";
    return { fills: [], shown: [], autoReason: reason, removeReason: reason };
  }
  const fills = autoCosmetics(data);
  const shown = data.slots.filter((entry) => entry.itemId);
  return {
    fills,
    shown,
    autoReason:
      data.owned.length === 0
        ? "You own no cosmetics yet: make one from a gear card"
        : fills.length === 0
          ? data.owned.some(
              (entry) => !fits(cosmeticSlotsForItem(entry.item), "OFF_DOLL"),
            )
            ? "Every slot you own a cosmetic for already shows one"
            : "None of your cosmetics fit the slots shown here"
          : null,
    removeReason:
      shown.length > 0 ? null : "No cosmetic is shown: every slot shows your gear",
  };
};

/**
 * For every cosmetic slot that shows its gear, the owned cosmetic to show there: the
 * rarest, then by name (cosmetics carry no favorite or date). A cosmetic fills one slot.
 */
export const autoCosmetics = (
  data: NonNullable<ReturnType<typeof useCosmetics>["wardrobe"]["data"]>,
) => {
  const candidates = [...data.owned].sort(
    (a, b) =>
      ItemRarities.indexOf(b.item.rarity) - ItemRarities.indexOf(a.item.rarity) ||
      a.item.name.localeCompare(b.item.name),
  );
  const used = new Set(data.slots.map((entry) => entry.itemId));
  const fills: { slot: ItemSlot; itemId: string }[] = [];
  for (const { slot } of COSMETIC_SLOTS) {
    if (data.slots.some((entry) => entry.slot === slot && entry.itemId)) continue;
    const pick = candidates.find(
      ({ item }) => !used.has(item.id) && cosmeticSlotsForItem(item).includes(slot),
    );
    if (!pick) continue;
    used.add(pick.item.id);
    fills.push({ slot, itemId: pick.item.id });
  }
  return fills;
};

type CosmeticSort = "rarity" | "slot" | "name";

/** The orders cosmetics can be shown in. */
const COSMETIC_SORTS: { value: CosmeticSort; label: string }[] = [
  { value: "rarity", label: "Rarity" },
  { value: "slot", label: "Slot" },
  { value: "name", label: "Name" },
];

/** Cosmetic tiles in the chosen order: rarest, by slot, or by name; names break ties. */
const sortCosmetics = <
  T extends {
    item: { name: string; rarity: ItemRarity };
    variant: { name: string } | null;
    slot: ItemSlot;
  },
>(
  tiles: T[],
  sort: CosmeticSort,
  itemSlots: ItemSlotLayout,
) => {
  const nameOf = (tile: T) => tile.variant?.name ?? tile.item.name;
  const layout = equipmentLayout(itemSlots);
  const slotIndex = (tile: T) => layout.findIndex((entry) => entry.slot === tile.slot);
  return [...tiles].sort(
    (a, b) =>
      (sort === "rarity"
        ? ItemRarities.indexOf(b.item.rarity) - ItemRarities.indexOf(a.item.rarity)
        : sort === "slot"
          ? slotIndex(a) - slotIndex(b)
          : 0) || nameOf(a).localeCompare(nameOf(b)),
  );
};

/** Where a cosmetic goes by itself: an accessory's in the accessory place, others beside it. */
const defaultSlots = (
  slots: ItemSlot[],
  itemType: ItemType,
  { accessorySlot }: ItemSlotLayout,
) => {
  if (!accessorySlot || !slots.includes(accessorySlot)) return slots;
  return itemType === "ACCESSORY"
    ? [accessorySlot]
    : slots.filter((slot) => slot !== accessorySlot);
};

/** The gear worn in a slot, without which its cosmetic is saved but not in view. */
const wornIn = (user: Wearer, slot: ItemSlot) =>
  user.items.find((ui) => ui.equipped === slot && ui.quantity > 0);

const slotNames = (slots: ItemSlot[], itemSlots: ItemSlotLayout) =>
  slots.map((slot) => slotName(slot, itemSlots)).join(", ");

/** What filling these slots did: those that show it, then those waiting for gear. */
const filledMessage = (slots: ItemSlot[], user: Wearer, itemSlots: ItemSlotLayout) => {
  const shown = slots.filter((slot) => wornIn(user, slot));
  const saved = slots.filter((slot) => !wornIn(user, slot));
  return [
    shown.length > 0 && `Cosmetics shown on ${slotNames(shown, itemSlots)}`,
    saved.length > 0 &&
      `${shown.length > 0 ? "Saved" : "Cosmetics saved"} for ${slotNames(saved, itemSlots)}: equip gear there to show them`,
  ]
    .filter(Boolean)
    .join(". ");
};

/** What a slot shows: its variant's name, else its cosmetic's. */
const shownName = (
  shown:
    | { item: { name: string } | null; variant: { name: string } | null }
    | undefined,
) => shown?.variant?.name ?? shown?.item?.name ?? "Cosmetic";

/**
 * "Green Fox Ears shown on Head", "... removed from Head", or, without gear in the slot,
 * that it is saved and what shows it.
 */
const changeMessage = (
  name: string,
  { slot, itemId }: LookSelection,
  isWorn: boolean,
  itemSlots: ItemSlotLayout,
) => {
  if (itemId && !isWorn) {
    // Saving an accessory can move its place and renumber the pouch.
    const place = isPouchOnly([slot]) ? "that" : `the ${slotName(slot, itemSlots)}`;
    return `${name} saved. Equip gear in ${place} slot to show it.`;
  }
  return `${name} ${itemId ? "shown on" : "removed from"} ${slotName(slot, itemSlots)}`;
};

/** The button of a slot's look choice, a full touch target on phones. */
const LOOK_BUTTON =
  "h-[34px] shrink-0 cursor-pointer rounded-[10px] text-scaled-13 pointer-coarse:h-[44px]";

/** One row of a slot's look choices. */
function CosmeticRow({
  art,
  rarity,
  name,
  note,
  isShown = false,
  action,
}: {
  art?: string | null;
  rarity?: string;
  name: string;
  note: string;
  isShown?: boolean;
  action: React.ReactNode;
}) {
  return (
    <li
      className={cn(
        "border-input bg-card flex items-center gap-[10px] rounded-[12px] border py-[6px] pr-[8px] pl-[6px]",
        isShown && "border-ring ring-ring ring-1",
      )}
    >
      <SlotArt image={art} rarity={rarity} />
      <span className="min-w-0 flex-1">
        <span className="text-scaled-13.5/17 block font-semibold wrap-break-word">
          {name}
        </span>
        <span className="text-muted-foreground text-scaled-12 block">{note}</span>
      </span>
      {action}
    </li>
  );
}

/** A slot picture: the art in its rarity frame, or a dashed empty box. */
function SlotArt({ image, rarity }: { image?: string | null; rarity?: string }) {
  if (!image) {
    return (
      <span className="border-input bg-muted/40 h-[48px] w-[48px] shrink-0 rounded-[10px] border-[1.5px] border-dashed" />
    );
  }
  return (
    <span
      className={cn(
        "relative h-[48px] w-[48px] shrink-0 overflow-hidden rounded-[10px] border-2",
        rarity
          ? rarityFrameClass[rarity as keyof typeof rarityFrameClass]
          : "border-input",
      )}
    >
      <ContentImage
        image={image}
        alt=""
        rarity={rarity as never}
        className="h-full max-h-none w-full max-w-none"
        hideBorder
      />
    </span>
  );
}

/** List each owned look once, optionally restricted to a particular slot. */
const cosmeticChoices = (
  data: NonNullable<ReturnType<typeof useCosmetics>["wardrobe"]["data"]>,
  slot?: ItemSlot,
) => {
  const unlocked = new Set(data.unlocks.map((unlock) => unlock.variantId));
  return data.owned.flatMap(({ item }) => {
    const slots = cosmeticSlotsForItem(item);
    if (!slots.length || (slot && !slots.includes(slot))) return [];
    return [
      { item, slots, variant: null },
      ...item.variants
        .filter((variant) => unlocked.has(variant.id))
        .map((variant) => ({ item, slots, variant })),
    ];
  });
};

/** Whether a cosmetic belongs to a slot, or to none of those on the doll. */
const fits = (slots: ItemSlot[], kind: ItemSlot | "OFF_DOLL") => {
  return kind === "OFF_DOLL"
    ? !COSMETIC_SLOTS.some((entry) => slots.includes(entry.slot))
    : slots.includes(kind);
};

/** The collection's slot filters; the keystone and pouch, off the doll, are one. */
type CosmeticKind = ItemSlot | "ALL" | "OFF_DOLL";

/** Each slot's icon in the cosmetic filters. */
const SLOT_ICONS: Partial<Record<ItemSlot, LucideIcon>> = {
  HEAD: HardHat,
  CHEST: Shirt,
  WAIST: Ribbon,
  LEGS: PersonStanding,
  FEET: Footprints,
  HAND_1: Hand,
  HAND_2: Hand,
  THROWN: Crosshair,
};

/** The slots the doll shows a cosmetic in, with their labels. */
export const COSMETIC_SLOTS = CHARACTER_SLOTS.filter(
  (entry) => entry.slot !== "KEYSTONE",
);

/** The player with their carried items, shown under each cosmetic. */
type Wearer = { items: UserItemWithRelations[] };

/**
 * A doll slot's menu in Look mode: choose its cosmetic from the list, or show the gear
 * again when a cosmetic is shown there.
 */
export function LookSlotMenu({
  slot,
  onChoose,
  children,
}: {
  slot: ItemSlot;
  onChoose: (slot: ItemSlot, trigger: HTMLButtonElement | null) => void;
  children: React.ReactNode;
}) {
  const { wardrobe, select } = useCosmetics();
  const itemSlots = useItemSlots();
  const { offer, isBusy, save } = useOfferLookUndo();
  const slots = wardrobe.data?.slots ?? [];
  const shown = slots.find((entry) => entry.slot === slot && entry.itemId);
  const showGear = async () => {
    const next = { slot: slot as LookSelection["slot"], itemId: null, variantId: null };
    offer(changeMessage(shownName(shown), next, true, itemSlots), [next], slots);
    await select
      .mutateAsync({ slot: next.slot, itemId: null })
      .then((result) => {
        if (!result.success) showMutationToast({ ...result, variant: "destructive" });
      })
      .catch(() => undefined);
  };
  return (
    <TileMenu
      entries={(later) => (
        <>
          <ContextMenuLabel>Look: {slotName(slot, itemSlots)}</ContextMenuLabel>
          <ContextMenuItem onSelect={later((trigger) => onChoose(slot, trigger))}>
            Choose cosmetic…
          </ContextMenuItem>
          {shown && (
            <ContextMenuItem disabled={isBusy} onSelect={() => void save(showGear)}>
              Show gear
            </ContextMenuItem>
          )}
        </>
      )}
    >
      {children}
    </TileMenu>
  );
}
