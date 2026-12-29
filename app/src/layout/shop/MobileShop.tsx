"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Label } from "@/components/ui/label";
import { MultiSelect } from "@/components/ui/multi-select";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { TUTORIAL_ITEM_ID } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import { useTutorialStep } from "@/hooks/tutorial";
import ContentBox from "@/layout/ContentBox";
import Image from "@/layout/Image";
import {
  getShopFilter,
  ItemShopFiltering,
  useShopFiltering,
} from "@/layout/ItemShopFiltering";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import type { ShopProps } from "@/layout/Shop";
import { ShopInspector } from "@/layout/shop/ShopInspector";
import { ShopItemCard } from "@/layout/shop/ShopItemCard";
import { itemTypeChips } from "@/libs/itemsPage";
import type { ShopCurrency } from "@/libs/shop";
import {
  getShopDiscounts,
  isItemAvailableInStore,
  missingForPrices,
  shopItemDiscountFactor,
  shopItemPrices,
} from "@/libs/shop";
import type { ShopSort } from "@/libs/shopCatalog";
import { SHOP_SORTS, SILVER_COPY, sortShopItems } from "@/libs/shopCatalog";
import { isTutorialItemBuyStep, isTutorialPageMatch } from "@/libs/tutorial";
import { useAwake, usePublicPathname } from "@/utils/routing";

/** Catalog rows per request; category counts include every page. */
const SHOP_CATALOG_PAGE_SIZE = 100;

/** Mobile shop catalog with local search, category counts and a purchase sheet. */
export const MobileShop: React.FC<ShopProps> = (props) => {
  const { userData, defaultType, minCost, minRepsCost, minSeichiSilverCost, catalog } =
    props;
  const silverCopy = SILVER_COPY[catalog?.silverLabel ?? "seichi"];
  const [selectedId, setSelectedId] = useState<string | undefined>(undefined);
  const returnFocusRef = useRef<HTMLButtonElement | null>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const categoryId = `${catalog?.searchId ?? "shop-catalog-search"}-category`;
  const [category, setCategory] = useState<string>(defaultType);
  const [searchIds, setSearchIds] = useState<string[]>([]);
  const [sort, setSort] = useLocalStorage<ShopSort>(
    `shop:sort:${userData.userId}`,
    "rarity",
  );
  const filteringState = useShopFiltering(defaultType);
  const {
    name: _name,
    itemType: _itemType,
    ...queryFilter
  } = getShopFilter(filteringState);
  const isAwake = useAwake(userData, { onUnavailable: props.onBack });
  const pathname = usePublicPathname();
  const { currentStep, completeTutorialAction } = useTutorialStep();
  // Shop also renders the souvenir and black-market catalogs; the tutorial pin
  // belongs only on the page its step points at, also when a host shows it elsewhere.
  const isItemBuyStep =
    isTutorialItemBuyStep(currentStep) &&
    isTutorialPageMatch(currentStep?.page, props.tutorialPage ?? pathname);

  const { data: tutorialItem } = api.item.get.useQuery(
    { id: TUTORIAL_ITEM_ID },
    { enabled: isItemBuyStep },
  );
  const {
    data: pages,
    isFetching,
    isError,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchNextPageError,
  } = api.item.getAll.useInfiniteQuery(
    {
      minCost,
      minRepsCost,
      minSeichiSilverCost,
      eventItems: props.eventItems,
      ...queryFilter,
      onlyInShop: true,
      // Cards and packs sell only at the Card Master stall.
      kessenGoods: "exclude",
      excludeExpiredFromStore: true,
      limit: SHOP_CATALOG_PAGE_SIZE,
      hidden: false,
      maxLevel: userData.level,
    },
    {
      staleTime: Infinity,
      getNextPageParam: (lastPage) => lastPage.nextCursor,
    },
  );

  // Load the rest of the catalog so category counts and sorting cover every item. A failed
  // page stops here; the player retries from the message under the toolbar.
  useEffect(() => {
    if (hasNextPage && !isFetching && !isError) void fetchNextPage();
  }, [hasNextPage, isFetching, isError, fetchNextPage]);

  if (!isAwake) return <Loader explanation="Redirecting because not awake" />;

  const discountsFor = (item: Item) =>
    getShopDiscounts(userData, userData.village?.structures, item);
  const wallet: Record<ShopCurrency, number> = {
    ryo: userData.money,
    rep: userData.reputationPoints,
    silver: userData.seichiSilver,
  };

  const loaded = (pages?.pages.flatMap((page) => page.data) ?? []).filter(
    (row) =>
      isItemAvailableInStore(row.expireFromStoreAt) &&
      (!props.restrictTypes?.length || props.restrictTypes.includes(row.itemType)),
  );
  // An item may also cost ryo. Sort by the currency this shop sells for.
  const sortCurrency: ShopCurrency = minSeichiSilverCost
    ? "silver"
    : minRepsCost
      ? "rep"
      : "ryo";
  const rowFor = (item: Item) => {
    const prices = shopItemPrices(item, shopItemDiscountFactor(discountsFor(item)));
    return {
      item,
      prices,
      price: prices.find((price) => price.currency === sortCurrency)?.amount ?? 0,
      missing: missingForPrices(prices, wallet),
    };
  };
  const rows = loaded.map(rowFor);
  const categories = [
    { value: "ALL", label: "All", count: rows.length },
    ...itemTypeChips(rows),
    {
      value: "AFFORDABLE",
      label: "Affordable",
      count: rows.filter((row) => row.missing.length === 0).length,
    },
  ];
  const activeCategory = categories.some((entry) => entry.value === category)
    ? category
    : "ALL";
  // Keep the search options in the same order as the cards.
  const categoryRows = sortShopItems(
    rows.filter((row) =>
      activeCategory === "AFFORDABLE"
        ? row.missing.length === 0
        : activeCategory === "ALL" || row.item.itemType === activeCategory,
    ),
    SHOP_SORTS.some((option) => option.value === sort) ? sort : "rarity",
  );
  const search = filteringState.name.trim().toLowerCase();
  const selectedIds = new Set(searchIds);
  const shown = categoryRows.filter(({ item }) =>
    selectedIds.size
      ? selectedIds.has(item.id)
      : item.name.toLowerCase().includes(search),
  );
  // The tutorial's item leads the list while its step is open.
  if (isItemBuyStep && tutorialItem) {
    const index = shown.findIndex((row) => row.item.id === TUTORIAL_ITEM_ID);
    const pinned = index >= 0 ? shown.splice(index, 1)[0] : rowFor(tutorialItem);
    if (pinned) shown.unshift(pinned);
  }

  const selected =
    shown.find((row) => row.item.id === selectedId)?.item ??
    loaded.find((row) => row.id === selectedId) ??
    (tutorialItem?.id === selectedId ? tutorialItem : undefined);
  // An item removed by a server filter must not reopen its sheet when it returns.
  if (selectedId && !selected) setSelectedId(undefined);
  const listId =
    catalog?.listId === false
      ? undefined
      : (catalog?.listId ?? (props.eventItems ? undefined : "tutorial-itemshop"));

  const inspector = selected && (
    <ShopInspector
      key={selected.id}
      item={selected}
      wallet={wallet}
      villageId={userData.villageId}
      discounts={discountsFor(selected)}
      silverCopy={silverCopy}
      silverRoutes={catalog?.silverRoutes}
      isStarterPurchase={isItemBuyStep && selected.id === TUTORIAL_ITEM_ID}
      onClose={() => setSelectedId(undefined)}
      onPurchased={(itemId) => {
        if (isItemBuyStep && itemId === TUTORIAL_ITEM_ID) {
          void completeTutorialAction("buyItem");
        }
      }}
    />
  );

  return (
    <ContentBox
      title={props.title ?? "Item Shop"}
      subtitle={props.subtitle ?? "Gear and supplies"}
      defaultBackHref={props.defaultBackHref}
      onBack={props.onBack}
      initialBreak={props.initialBreak}
      padding={false}
      topRightContent={catalog?.headerExtra}
    >
      {catalog?.silverRoutes}
      {props.image && (
        <Image
          alt="page-image"
          src={props.image}
          width={512}
          height={195}
          className="w-full"
          priority={true}
        />
      )}
      <div>
        <div className="flex flex-col gap-2 border-b p-2">
          <div className="flex items-center gap-3">
            <Label htmlFor={categoryId}>Category</Label>
            <Select
              value={activeCategory}
              onValueChange={(value) => {
                setCategory(value);
                setSearchIds([]);
              }}
            >
              <SelectTrigger
                id={categoryId}
                className="min-w-0 flex-1 pointer-coarse:h-[44px]"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {categories.map(({ value, label, count }) => (
                  <SelectItem key={value} value={value}>
                    {label} ({count})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex gap-2">
            <MultiSelect
              aria-label="Search items"
              placeholder="Search"
              compactSearch={{
                id: catalog?.searchId,
                value: filteringState.name,
                onChange: filteringState.setName,
              }}
              options={categoryRows.map(({ item }) => ({
                label: item.name,
                value: item.id,
              }))}
              selected={searchIds}
              onChange={setSearchIds}
            />
            <label className="text-muted-foreground flex items-center gap-1.5 text-xs">
              Sort
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as ShopSort)}
                className="bg-background text-foreground h-9 rounded-md border px-1.5 text-sm pointer-coarse:h-[44px]"
              >
                {SHOP_SORTS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </label>
            <ItemShopFiltering
              state={filteringState}
              filterTriggerId={catalog?.filterTriggerId}
              iconOnly
            />
          </div>
        </div>
        <p role="status" className="sr-only">
          {isFetching
            ? "Loading catalog…"
            : `${shown.length} ${shown.length === 1 ? "item" : "items"} shown`}
        </p>
        {isError && (
          <QueryError
            message="Some items could not load."
            onRetry={() => void (isFetchNextPageError ? fetchNextPage() : refetch())}
            isRetrying={isFetching}
            className="border-b px-3 py-2 text-sm"
          />
        )}
        <div>
          <ul
            ref={listRef}
            tabIndex={-1}
            id={listId}
            aria-label="Shop items"
            className="grid min-w-0 list-none grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] content-start gap-2 p-2"
          >
            {shown.map((row) => (
              <li
                key={row.item.id}
                ref={focusListOnRemoval}
                id={
                  row.item.id === TUTORIAL_ITEM_ID && selectedId !== TUTORIAL_ITEM_ID
                    ? "tutorial-itemshop-item"
                    : undefined
                }
              >
                <ShopItemCard
                  item={row.item}
                  prices={row.prices}
                  missing={row.missing}
                  silverLabel={silverCopy.catalog}
                  isSelected={row.item.id === selectedId}
                  onSelect={(event) => {
                    returnFocusRef.current = event.currentTarget;
                    setSelectedId(row.item.id === selectedId ? undefined : row.item.id);
                  }}
                />
              </li>
            ))}
            {shown.length === 0 && (
              <li
                aria-hidden={isFetching}
                className="text-muted-foreground col-span-full py-10 text-center text-sm"
              >
                {isFetching ? (
                  <Loader explanation="Loading catalog" />
                ) : isError ? (
                  "Please retry loading the catalog."
                ) : Object.keys(queryFilter).length > 0 ? (
                  "No items match. Try clearing or changing your filters."
                ) : loaded.length === 0 ? (
                  "Nothing for sale here right now."
                ) : (
                  "No items match. Try another category or clear the search."
                )}
              </li>
            )}
          </ul>
        </div>
      </div>
      <Sheet
        open={!!selected}
        onOpenChange={(open) => !open && setSelectedId(undefined)}
      >
        <SheetContent
          side="bottom"
          // The inspector draws its own close button in its header.
          showCloseButton={false}
          className="max-h-[85dvh] overflow-y-auto rounded-t-2xl p-4 pb-[calc(1rem+env(safe-area-inset-bottom))] outline-none"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            (event.currentTarget as HTMLElement | null)?.focus();
          }}
          onCloseAutoFocus={(event) => {
            // A purchase can remove its own card from the Affordable list.
            const target = returnFocusRef.current?.isConnected
              ? returnFocusRef.current
              : listRef.current;
            if (!target) return;
            event.preventDefault();
            target.focus();
          }}
          // The sheet's strict containment would ignore the inspector's height; keep it
          // content-sized up to the maximum.
          style={{ contain: "layout paint" }}
        >
          {inspector}
        </SheetContent>
      </Sheet>
    </ContentBox>
  );
};

/** A delayed balance refresh can remove the focused Affordable card after the sheet closes. */
const focusListOnRemoval = (row: HTMLLIElement | null) => {
  if (!row) return;
  return () => {
    if (row.contains(document.activeElement))
      row.parentElement?.focus({ preventScroll: true });
  };
};
