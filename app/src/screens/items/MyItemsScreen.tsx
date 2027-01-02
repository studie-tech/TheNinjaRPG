"use client";

import { Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { COST_EXTRA_ITEM_SLOT, HomeTypeDetails } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import { useItemsLastVisit } from "@/hooks/useItemsLastVisit";
import { useRefreshAt } from "@/hooks/useRefreshAt";
import { useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import ContentBox from "@/layout/ContentBox";
import { BagTabs } from "@/layout/items/BagTabs";
import { GearActions } from "@/layout/items/GearActions";
import { ItemShortcutsButton } from "@/layout/items/ItemShortcuts";
import { ItemsMenu } from "@/layout/items/ItemsMenu";
import { type ItemsPlace, ItemsWorkspace } from "@/layout/items/ItemsWorkspace";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import {
  countInventoryBucketSlots,
  countsTowardInventoryStorage,
  getHomeStorageBucket,
  getInventoryBucket,
  getInventoryBucketCapacity,
  type HomeStorageBucket,
  type InventoryBucket,
  isEquippableUserItem,
} from "@/libs/item";
import {
  countUnlistedBagStacks,
  homeStorageBlockReason,
  homeStorageMoveBlockReason,
  homeStorageParts,
  isInBag,
  overLimitNote,
  planBulkHomeStorageMove,
  storageTotal,
  unlistedBagStacksNote,
} from "@/libs/itemsPage";
import { showMutationToast } from "@/libs/toast";
import { useRequiredUserData } from "@/utils/UserContext";

/** The Items page; `/items?view=home` opens it on home storage. */
export function MyItemsScreen() {
  return (
    <Suspense fallback={<Loader explanation="Loading items" />}>
      <OwnedItems />
    </Suspense>
  );
}

/** Carried inventory, equipment loadouts, and item actions across capacity buckets. */
function OwnedItems() {
  const isHomeLink = useSearchParams().get("view") === "home";

  // State
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
    timeDiff,
  } = useRequiredUserData();
  const [activeTab, setActiveTab] = useState("all");
  const [place, setPlace] = useState<ItemsPlace>("backpack");
  // The workspace opens anew when a link changes the view, so its list starts anew too.
  const [placeLink, setPlaceLink] = useState(isHomeLink);
  if (placeLink !== isHomeLink) {
    setPlaceLink(isHomeLink);
    setPlace("backpack");
  }
  const [homeTab, setHomeTab] = useState("all");
  const [isBuyItemSlotOpen, setIsBuyItemSlotOpen] = useState(false);
  const buyItemSlotInFlight = useRef(false);
  const secondPressGuard = useSecondPressGuard(isBuyItemSlotOpen);

  // tRPC utils
  const utils = api.useUtils();

  // Data from DB
  const {
    data: userItems,
    dataUpdatedAt,
    errorUpdatedAt,
    isPending: isLoadingItems,
    isFetching,
  } = api.item.getUserItemsWithVariants.useQuery(undefined, {
    enabled: !!userData,
    // Items are granted by many flows (quests, battles, queued jobs, other players' trades)
    // that cannot all invalidate this cache, so re-read the inventory on every visit.
    refetchOnMount: "always",
  });

  // A deadline must refresh the query timestamp even when the inventory rows are unchanged.
  // Render-time Date reads alone can be memoized by React Compiler.
  useRefreshAt(
    userItems?.flatMap((item) => [
      item.craftingFinishedAt,
      ...item.imbuements.map((imbuement) => imbuement.craftingFinishedAt),
    ]) ?? [],
    () => {
      void utils.item.getUserItemsWithVariants.invalidate();
    },
    timeDiff,
  );
  const inventoryTime = new Date(dataUpdatedAt - timeDiff);
  const lastVisit = useItemsLastVisit(
    userData?.userId,
    { isFetching, dataUpdatedAt, errorUpdatedAt },
    timeDiff,
  );

  // Mutations
  const { mutate: buyItemSlot, isPending: isBuyingItemSlot } =
    api.blackmarket.buyItemSlot.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _variables, revision) => {
        showMutationToast(data, { hideSuccess: true });
        if (data.success) {
          await updateUser(undefined, { revision, delta: data.userDelta });
          setIsBuyItemSlotOpen(false);
        }
      },
      onSettled: () => {
        buyItemSlotInFlight.current = false;
      },
    });

  const availableItems = userItems
    ?.filter((ui) => isEquippableUserItem(ui, inventoryTime))
    .map((ui) => ({
      ...ui,
      imbuements: ui.imbuements.filter(
        (i) => !i.craftingFinishedAt || i.craftingFinishedAt < inventoryTime,
      ),
    }));
  // Capacity includes unfinished crafts even though they are absent from the
  // usable-item list. Share the storage rule with server-side capacity guards.
  const carriedItems = userItems?.filter(countsTowardInventoryStorage);
  const bags = (["normal", "event", "materials", "cooking", "cards"] as const).map(
    (value) => {
      const count = carriedItems ? countInventoryBucketSlots(carriedItems, value) : 0;
      const max = userData ? getInventoryBucketCapacity(value, userData) : 0;
      return { value, count, max, over: count > max };
    },
  );
  // "Items" lists every bag but cards. When Gear is the only one holding anything, the
  // two would list the same stacks, so one button stands for both, with Gear's limit.
  const itemsBags = bags.filter((bag) => isInBag(bag.value, "all"));
  const isGearAllItems = itemsBags.every((bag) => bag.value === "normal" || !bag.count);
  const shownTab = isGearAllItems && activeTab === "normal" ? "all" : activeTab;
  // Name the counted stacks the list leaves out, so the count matches what players see.
  const unlistedNote = unlistedBagStacksNote(
    countUnlistedBagStacks(
      carriedItems?.filter((ui) => isInBag(getInventoryBucket(ui.item), shownTab)) ??
        [],
      inventoryTime,
    ),
  );

  // Home storage can be looked at anywhere, but only while the player can reach it does it
  // stand in for the backpack as the list to select from. Furniture stays with the home's
  // decorating.
  const isHomeShown = !!userData && !homeStorageBlockReason(userData);
  const shownPlace: ItemsPlace = isHomeShown ? place : "backpack";
  const homeStorage = userData ? HomeTypeDetails[userData.homeType].storage : 0;
  const storedItems =
    userItems?.filter((ui) => ui.storedAtHome && ui.item.itemType !== "FURNITURE") ??
    [];
  const hasStoredFurniture = userItems?.some(
    (ui) => ui.storedAtHome && ui.item.itemType === "FURNITURE",
  );
  const homeBags = homeStorageParts(storedItems, homeStorage);
  const homeTotal = storageTotal(homeBags);
  // Said in full, as a red number alone does not explain what stops working.
  const bagLimitNote = overLimitNote(
    bags.filter((bag) => isInBag(bag.value, shownTab)),
    BAG_LABELS,
    (isOne) =>
      `you cannot buy items for ${isOne ? "it" : "them"} or bring any there from your home`,
  );
  const homeLimitNote = overLimitNote(
    homeBags.filter((bag) => homeTab === "all" || bag.value === homeTab),
    HOME_BUCKET_LABELS,
    () => "you cannot store more there",
  );
  const furnitureNote = hasStoredFurniture ? (
    <>
      Your furniture is on the{" "}
      {isHomeShown ? (
        <Link
          href="/home"
          className="font-semibold underline underline-offset-2 pointer-coarse:inline-flex pointer-coarse:min-h-[44px] pointer-coarse:items-center"
        >
          Home page
        </Link>
      ) : (
        "Home page"
      )}
      , under Decorate.
    </>
  ) : null;
  const homeNote =
    homeLimitNote && furnitureNote ? (
      <>
        {homeLimitNote}
        <br />
        {furnitureNote}
      </>
    ) : (
      (homeLimitNote ?? furnitureNote)
    );
  /** The bucket or bag a stack would move into, with how full it is. */
  const destinationOf = (userItem: UserItemWithRelations, toHome: boolean) => {
    if (toHome) {
      const bucket = getHomeStorageBucket(userItem.item);
      const part = homeBags.find((bag) => bag.value === bucket);
      return (
        part && {
          label: HOME_BUCKET_LABELS[part.value],
          used: part.count,
          max: part.max,
        }
      );
    }
    const bucket = getInventoryBucket(userItem.item);
    const part = bags.find((bag) => bag.value === bucket);
    return part && { label: BAG_LABELS[bucket], used: part.count, max: part.max };
  };
  const carriedTotal = storageTotal(itemsBags);
  /** Why a stack cannot move to or from home storage now, using the server's own rules. */
  const homeMoveBlockReason = (userItemId: string, toHome: boolean) =>
    userData && userItems
      ? homeStorageMoveBlockReason({
          rows: userItems,
          userItemId,
          toHome,
          user: userData,
          homeStorage,
          bagLabels: BAG_LABELS,
        })
      : null;
  /** The stacks of a bulk move that have room now, and why the others stay. */
  const planHomeMove = (userItemIds: string[], toHome: boolean, limit: number) =>
    userData && userItems
      ? planBulkHomeStorageMove({
          rows: userItems,
          userItemIds,
          toHome,
          user: userData,
          homeStorage,
          bagLabels: BAG_LABELS,
          limit,
        })
      : { userItemIds: [], staying: [] };

  // Loaders
  if (!userData) return <Loader explanation="Loading userdata" />;
  if (isLoadingItems) return <Loader explanation="Loading items" />;

  // Can afford removing
  const canAfford = userData.reputationPoints >= COST_EXTRA_ITEM_SLOT;

  return (
    <>
      <ContentBox title="Items" defaultBackHref="/profile" padding={false}>
        <div className="bg-muted/40 flex flex-col gap-3 p-3">
          {/* Wait for the updated equipment state before accepting another action. A refresh
            shows as a small overlay so the grid keeps its place. */}
          <div inert={isFetching} aria-busy={isFetching} className="relative">
            {isFetching && (
              <div
                role="status"
                className="bg-card/90 absolute top-2 right-2 z-10 flex items-center gap-1 rounded-md border px-2 py-1 text-xs shadow-sm"
              >
                <Loader2 aria-hidden className="h-3 w-3 animate-spin" />
                Refreshing items
              </div>
            )}
            <ItemsWorkspace
              // Following a link to the other view while the page is open switches to it.
              key={isHomeLink ? "home" : "gear"}
              initialMode={isHomeLink ? "home" : "gear"}
              userData={userData}
              userItems={availableItems ?? []}
              lastVisit={lastVisit}
              bag={shownTab}
              bagUsage={carriedTotal}
              home={
                userData
                  ? {
                      unreachableReason: homeStorageBlockReason(userData),
                      place: shownPlace,
                      bucket: homeTab,
                      onPlaceChange: setPlace,
                      items: storedItems.filter(
                        (ui) =>
                          homeTab === "all" ||
                          getHomeStorageBucket(ui.item) === homeTab,
                      ),
                      count: storedItems.length,
                      capacity: homeTotal.max,
                      isOver: homeTotal.over,
                      blockReason: (userItemId: string, toHome: boolean) =>
                        homeStorageBlockReason(userData) ??
                        homeMoveBlockReason(userItemId, toHome),
                      planMove: planHomeMove,
                      destinationOf,
                      note: homeNote,
                      bagTabs: (
                        <BagTabs
                          bags={[
                            {
                              value: "all",
                              count: storedItems.length,
                              max: homeTotal.max,
                              over: homeTotal.over,
                            },
                            ...homeBags,
                          ]}
                          active={homeTab}
                          onChange={setHomeTab}
                          storageKey="homeStorageSelection"
                          noun="storage"
                        />
                      ),
                    }
                  : undefined
              }
              bagTabs={
                <BagTabs
                  bags={[
                    ...(isGearAllItems
                      ? []
                      : [
                          {
                            value: "all",
                            count: itemsBags.reduce((sum, bag) => sum + bag.count, 0),
                          },
                        ]),
                    ...bags.map((bag) =>
                      isGearAllItems && bag.value === "normal"
                        ? { ...bag, value: "all", only: bag.value }
                        : bag,
                    ),
                  ]}
                  active={shownTab}
                  onChange={setActiveTab}
                />
              }
              backpackNote={[bagLimitNote, unlistedNote].filter(Boolean).join(" ")}
              renderGearActions={(gearPlace, toggle, prepareGearChange) => (
                <GearActions
                  userData={userData}
                  userItems={userItems}
                  place={gearPlace}
                  prepareGearChange={prepareGearChange}
                  toggle={toggle}
                />
              )}
              renderMenu={(mode) => (
                <>
                  {mode !== "look" && <ItemShortcutsButton />}
                  <ItemsMenu
                    userItems={userItems}
                    mode={mode}
                    onBuyItemSlot={() => setIsBuyItemSlotOpen(true)}
                    isBuyingItemSlot={isBuyingItemSlot}
                    canReachStorage={isHomeShown}
                  />
                </>
              )}
              bagItems={
                availableItems?.filter(
                  (ui) =>
                    ui.equipped === "NONE" &&
                    isInBag(getInventoryBucket(ui.item), shownTab),
                ) ?? []
              }
            />
          </div>
        </div>
      </ContentBox>
      <Dialog
        open={isBuyItemSlotOpen}
        onOpenChange={(open) => {
          if (!isBuyingItemSlot) setIsBuyItemSlotOpen(open);
        }}
      >
        <DialogContent
          aria-busy={isBuyingItemSlot}
          onEscapeKeyDown={(event) => {
            if (isBuyingItemSlot) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (isBuyingItemSlot) event.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>Extra Item Slot</DialogTitle>
            <DialogDescription>
              Purchase an extra item slot for {COST_EXTRA_ITEM_SLOT} reputation points.
              You currently have {userData.reputationPoints} reputation{" "}
              {userData.reputationPoints === 1 ? "point" : "points"}.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-8" aria-live="polite" aria-atomic="true">
            {isBuyingItemSlot ? (
              <Loader explanation="Purchasing" noPadding />
            ) : canAfford ? (
              <p>Are you sure you want to complete this purchase?</p>
            ) : (
              <p>
                You need {COST_EXTRA_ITEM_SLOT - userData.reputationPoints} more
                reputation points.
              </p>
            )}
          </div>
          <DialogFooter>
            <Button
              disabled={!canAfford || isBuyingItemSlot}
              aria-busy={isBuyingItemSlot}
              loading={isBuyingItemSlot}
              {...secondPressGuard}
              onClick={() => {
                if (!canAfford || buyItemSlotInFlight.current) return;
                buyItemSlotInFlight.current = true;
                buyItemSlot();
              }}
            >
              {isBuyingItemSlot
                ? "Purchasing"
                : canAfford
                  ? `Purchase for ${COST_EXTRA_ITEM_SLOT} reps`
                  : `Need ${COST_EXTRA_ITEM_SLOT - userData.reputationPoints} more reps`}
            </Button>
            <Button
              variant="secondary"
              disabled={isBuyingItemSlot}
              onClick={() => setIsBuyItemSlotOpen(false)}
            >
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Home storage buckets as players name them. */
const HOME_BUCKET_LABELS: Record<Exclude<HomeStorageBucket, "furniture">, string> = {
  normal: "Main storage",
  materials: "Materials storage",
  cooking: "Cooking storage",
};

/** Carried bags as players name them. */
const BAG_LABELS: Record<InventoryBucket, string> = {
  normal: "Gear bag",
  event: "Event bag",
  materials: "Materials bag",
  cooking: "Cooking bag",
  cards: "Card collection",
};
