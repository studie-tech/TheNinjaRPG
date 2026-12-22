"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Dices, ReceiptJapaneseYen, ShoppingCart, Waypoints, X } from "lucide-react";
import { useState } from "react";
import { useForm, useWatch } from "react-hook-form";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import { Label } from "@/components/ui/label";
import { NumberInput } from "@/components/ui/number-input";
import {
  DAILY_PVP_SILVER_CAP,
  PITY_BLOODLINE_ROLLS,
  QUICK_PVP_PARTICIPATION_SILVER,
  QUICK_PVP_REQUIRED_RANK,
  QUICK_PVP_WIN_SILVER,
  REP_TRADE_MIN_LEVEL,
  RYO_CAP,
  RYO_FOR_REP_DAYS_FROZEN,
  RYO_FOR_REP_DAYS_LISTED,
  RYO_FOR_REP_RESERVE,
  repTradeLevelMessage,
} from "@/drizzle/constants";
import { useLocalStorage } from "@/hooks/localstorage";
import { useActivityStreaks } from "@/hooks/useActivityStreaks";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { useNow } from "@/hooks/useNow";
import { AvatarNameCell } from "@/layout/AvatarNameCell";
import { CurrentBloodline, PurchaseBloodline } from "@/layout/Bloodline";
import Confirm from "@/layout/Confirm";
import ContentBox from "@/layout/ContentBox";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import GraphBlackmarketLedger from "@/layout/GraphBlackmarketLedger";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import NavTabs from "@/layout/NavTabs";
import { QueryError } from "@/layout/QueryError";
import Shop from "@/layout/Shop";
import { SystemIntroBanner } from "@/layout/SystemIntroBanner";
import Table, { type ColumnDefinitionType } from "@/layout/Table";
import UserSearchSelect from "@/layout/UserSearchSelect";
import {
  getRyoOfferDaysLeft,
  getRyoOfferExpiryDate,
  getRyoOfferUnfreezeDate,
  isRyoOfferAboveCap,
} from "@/libs/blackmarket";
import { filterRollableBloodlines, getPityRolls } from "@/libs/bloodline";
import { useInfinitePagination } from "@/libs/pagination";
import { hasRequiredRank } from "@/libs/rank";
import { cn } from "@/libs/shadui";
import { nextSilver } from "@/libs/silverRoutes";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { round } from "@/utils/math";
import {
  canSeeRyoTradeIdentities,
  getContentRole,
  isSiteOwnerAccount,
} from "@/utils/permissions";
import { useUserPicker } from "@/utils/search";
import type { ArrayElement } from "@/utils/typeutils";
import { useRequiredUserData, useRequiredUserInfo } from "@/utils/UserContext";
import {
  type BlackMarketOfferSchema,
  type BlackMarketOfferSchemaInput,
  blackMarketOfferSchema,
} from "@/validators/blackmarket";
import type { UserDeltaResponse } from "@/validators/userCache";

/** Render the blackmarket screen independently of its route adapter. */
export function BlackMarketScreen() {
  // Tab selection
  const tabs = ["Bloodline", "Item", "Ryo"] as const;
  const [tab, setTab] = useLocalStorage<(typeof tabs)[number] | null>(
    "blackmarketTab",
    null,
    true,
  );

  // Settings
  const { data: userData } = useRequiredUserData();

  // Loaders
  if (!userData) return <Loader explanation="Loading userdata" />;

  // Render
  return (
    <>
      <ContentBox
        title="Black Market"
        subtitle="Special Abilities and Items"
        defaultBackHref="/village"
        topRightContent={
          <NavTabs
            id="blackmarket-page"
            current={tab}
            options={tabs}
            setValue={setTab}
          />
        }
      >
        <SystemIntroBanner system="blackmarket" />
        <div>
          Welcome to the Black Market. Here you can purchase special abilities, items,
          and currency. You can:
          <ol className="pt-3">
            <li>
              <i> - Have a bloodline genetically infused.</i>
            </li>
            <li>
              <i> - Buy special items with silver or reputation points.</i>
            </li>
            <li>
              <i> - Exchange ryo for reputation points.</i>
            </li>
          </ol>
        </div>
      </ContentBox>
      {tab === "Bloodline" && <Bloodline userData={userData} />}
      {tab === "Ryo" && <RyoShop userData={userData} />}
      {tab === "Item" && <BlackMarketItemCatalog userData={userData} />}
    </>
  );
}

const itemCurrencyTabs = ["Reputation", "Silver"] as const;

/**
 * Reputation and silver catalogs share Shop, but only one is mounted so we do
 * not fire two item.getAll infinite queries or render two card grids at once.
 */
const BlackMarketItemCatalog: React.FC<{
  userData: NonNullable<UserWithRelations>;
}> = ({ userData }) => {
  const [itemCurrency, setItemCurrency] = useLocalStorage<
    (typeof itemCurrencyTabs)[number]
  >("blackmarketItemCurrency", "Reputation");
  const isSilver = itemCurrency === "Silver";
  const currencyNav = (
    <NavTabs
      id="blackmarket-item-currency"
      current={itemCurrency}
      options={itemCurrencyTabs}
      setValue={setItemCurrency}
    />
  );

  return (
    <>
      <Shop
        key={itemCurrency}
        userData={userData}
        defaultType="CONSUMABLE"
        initialBreak={true}
        minRepsCost={isSilver ? undefined : 1}
        minSeichiSilverCost={isSilver ? 1 : undefined}
        title={isSilver ? "Silver Shop" : "Reputation Shop"}
        subtitle={
          isSilver
            ? "Spend silver on exclusive goods."
            : "Spend reputation on rare stock."
        }
        catalog={{
          silverLabel: "silver",
          searchId: isSilver
            ? "blackmarket-seichi-catalog-search"
            : "blackmarket-rep-catalog-search",
          listId: false,
          filterTriggerId: isSilver
            ? "blackmarket-seichi-filter"
            : "blackmarket-rep-filter",
          headerExtra: currencyNav,
          silverRoutes: isSilver ? <SilverRoutes user={userData} /> : undefined,
        }}
      />
      <PityBloodlineRoll userData={userData} />
    </>
  );
};

/** Every PITY_BLOODLINE_ROLLS item rolls for a rank grant one guaranteed roll of that rank. */
const PityBloodlineRoll: React.FC<{
  userData: NonNullable<UserWithRelations>;
}> = ({ userData }) => {
  // tRPC utils
  const utils = api.useUtils();
  const { prepareUserUpdate, updateUser } = useRequiredUserInfo();

  // Get data from DB
  const { data: prevRolls, isPending: isPendingRolls } =
    api.bloodline.getItemRolls.useQuery(undefined);
  const { data: bloodlines, isPending: isPendingBloodlines } =
    api.bloodline.getAll.useQuery({ limit: 500 });

  // Pity roll mutation
  const { mutate: pityRoll, isPending } = api.bloodline.pityRoll.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: async (data, _input, revision) => {
      showMutationToast(data);
      if (data.success) {
        await Promise.all([
          updateUser(data, { revision }),
          utils.bloodline.getItemRolls.invalidate(),
          utils.bloodright.get.invalidate(),
        ]);
      }
    },
  });

  // Loaders
  if (isPendingRolls) return <Loader explanation="Loading previous rolls" />;
  if (isPendingBloodlines) return <Loader explanation="Loading bloodlines" />;
  if (!prevRolls || !bloodlines) return null;

  // Process data for table
  const itemRolls = prevRolls?.map((entry) => {
    const pityRolls = getPityRolls(entry);
    const bloodlinePool = filterRollableBloodlines({
      bloodlines: bloodlines.data,
      user: userData,
      previousRolls: prevRolls,
      rank: entry.goal,
    });
    return {
      ...entry,
      currentPool: (
        <div>
          {bloodlinePool.map((b) => (
            <div key={`${entry.goal}-${b.id}-pool`}>{b.name}</div>
          ))}
        </div>
      ),
      pityButton: (
        <div className="text-center">
          {pityRolls > 0 && !userData.bloodlineId ? (
            <Button
              hoverText={`Roll for a random ${entry.goal} bloodline`}
              onClick={() => pityRoll({ rank: entry.goal })}
              disabled={isPending}
            >
              <Dices className="h-6 w-6" />
            </Button>
          ) : (
            "N/A"
          )}
          {entry.pityRolls > 0 && <div className="italic">{entry.pityRolls} used</div>}
        </div>
      ),
    };
  });

  // Table
  type PrevRoll = ArrayElement<typeof itemRolls>;
  const columns: ColumnDefinitionType<PrevRoll, keyof PrevRoll>[] = [
    { key: "goal", header: "Rank", type: "string" },
    { key: "updatedAt", header: "Last Roll", type: "date" },
    { key: "used", header: "#Rolls", type: "string" },
    { key: "currentPool", header: "Current Pool", type: "jsx" },
    { key: "pityButton", header: "Pity Rolls", type: "jsx" },
  ];

  return (
    <ContentBox
      title="Bloodline Rolls"
      subtitle="Overview of previous rolls"
      initialBreak={true}
      padding={false}
    >
      <Table data={itemRolls} columns={columns} />
      <p className="p-3 text-xs italic">
        Once you have rolled {PITY_BLOODLINE_ROLLS} times for a given rank bloodline
        using items, you get 1 free roll, which is guaranteed to give you a random
        bloodline of the given rank.
      </p>
    </ContentBox>
  );
};

/**
 * Purchase & Remove Bloodlines
 */
const Bloodline: React.FC<{ userData: NonNullable<UserWithRelations> }> = ({
  userData,
}) => {
  // Derived
  const bloodlineId = userData.bloodlineId;

  return (
    <>
      <PurchaseBloodline initialBreak={true} />
      {bloodlineId && (
        <CurrentBloodline bloodlineId={bloodlineId} initialBreak={true} />
      )}
    </>
  );
};

/**
 * Exchange Reputation points for Ryo
 */
const RyoShop: React.FC<{ userData: NonNullable<UserWithRelations> }> = ({
  userData,
}) => {
  const actionFeedback = useMutationFeedback();
  const { prepareUserUpdate, updateUser, timeDiff } = useRequiredUserInfo();

  // State
  const [lastElement, setLastElement] = useState<HTMLDivElement | null>(null);
  const [tab, setTab] = useState<"Active" | "Ledger">("Active");
  const showActive = tab === "Active";
  const [activeAudience, setActiveAudience] = useLocalStorage<
    "Public" | "Directed" | "All"
  >("ryoActiveAudience", "All");
  const [ledgerAudience, setLedgerAudience] = useState<"Public" | "Directed" | "All">(
    "Public",
  );
  const audience = showActive ? activeAudience : ledgerAudience;
  // Staff see names in every ledger view so they can spot farming.
  const showIdentities =
    showActive ||
    audience === "All" ||
    canSeeRyoTradeIdentities(getContentRole(userData));
  const showNamedLedger = !showActive && showIdentities;
  const market = api.blackmarket.publicMarket.useQuery(undefined, { staleTime: 60000 });

  // Utility
  const utils = api.useUtils();

  // Mutations: every offer change returns the viewer's balance delta
  const offerMutationOptions = {
    onMutate: prepareUserUpdate,
    onSuccess: async (
      data: UserDeltaResponse,
      _variables: unknown,
      revision: number | undefined,
    ) => {
      actionFeedback.report(data);
      if (data.success) {
        await Promise.all([
          updateUser(undefined, { revision, delta: data.userDelta }),
          utils.blackmarket.getRyoOffers.invalidate(),
          utils.blackmarket.publicMarket.invalidate(),
        ]);
      }
    },
  };
  const { mutate: create, isPending: isCreating } =
    api.blackmarket.createOffer.useMutation(offerMutationOptions);

  const { mutate: delist, isPending: isDelisting } =
    api.blackmarket.delistOffer.useMutation(offerMutationOptions);

  const { mutate: accept, isPending: isAccepting } =
    api.blackmarket.takeOffer.useMutation(offerMutationOptions);

  const isLoading = isCreating || isDelisting || isAccepting;
  const belowRepTradeMinLevel = userData.level < REP_TRADE_MIN_LEVEL;

  // Creator search
  const maxUsers = 1;
  const { methods: creatorSearchMethods, user: creatorUser } = useUserPicker(maxUsers);

  // Buyer search
  const { methods: buyerSearchMethods, user: buyerUser } = useUserPicker(maxUsers);

  // Allowed buyer schema
  const { methods: allowedSearchMethods, user: allowedUser } = useUserPicker(maxUsers);

  // Query
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isPending: isLoadingOffers,
    isError: isOffersError,
    isFetching: isFetchingOffers,
    refetch: refetchOffers,
  } = api.blackmarket.getRyoOffers.useInfiniteQuery(
    {
      audience,
      activeToggle: showActive,
      // Keep anonymous and named pages separate when a profile refresh changes access.
      anonymous: !showIdentities,
      creator: showNamedLedger ? creatorUser?.username : undefined,
      buyer: showNamedLedger ? buyerUser?.username : undefined,
      limit: 30,
    },
    {
      getNextPageParam: (lastPage) => lastPage.nextCursor,

      staleTime: 1000 * 60 * 30, // every 30min
    },
  );
  // Keep expiry and delisting controls current in server time while the active list stays open.
  const now = new Date(useNow(5_000, { enabled: showActive }) - timeDiff);
  const allOffers = data?.pages
    .flatMap((page) => page.data)
    .map((offer) => {
      const hasRyo = userData.money >= offer.requestedRyo;
      const owner = offer.creatorUserId === userData.userId;
      const isOwner = isSiteOwnerAccount({
        username: userData.username,
        role: getContentRole(userData),
      });
      const canDelist = now >= getRyoOfferUnfreezeDate(offer.createdAt);
      const isAboveCap = isRyoOfferAboveCap(offer.requestedRyo);
      const daysLeft = getRyoOfferDaysLeft(offer.createdAt, now);
      const isExpired = now > getRyoOfferExpiryDate(offer.createdAt);
      const createdAtFormatted = offer.createdAt.toLocaleString();
      return {
        ...offer,
        createdAtFormatted,
        item: (
          <div className={cn("flex flex-col", !showNamedLedger && "whitespace-nowrap")}>
            <b>
              {showActive ? "Reps for sale" : "Reps sold"}:{" "}
              {offer.repsForSale.toLocaleString()}
            </b>
            <b>Ryo price: {offer.requestedRyo.toLocaleString()}</b>
            <b>Ryo/Rep price: {offer.ryoPerRep.toLocaleString()}</b>
            {showNamedLedger && (
              <span className="text-balance @xl:hidden">
                Created: {createdAtFormatted}
              </span>
            )}
            {showActive && (
              <span className="text-muted-foreground text-sm">
                {isExpired
                  ? "Expired · awaiting return"
                  : daysLeft > 1
                    ? `Expires in ${daysLeft} days`
                    : daysLeft === 1
                      ? "Expires in 1 day"
                      : "Expiring now"}
              </span>
            )}
            {showActive && isAboveCap && (
              <span
                className="text-destructive text-sm"
                title={`Priced above the ${RYO_CAP.toLocaleString()} ryo a bank can hold`}
              >
                Above ryo cap: cannot be bought
              </span>
            )}
          </div>
        ),
        creator: (
          <AvatarNameCell avatar={offer.creatorAvatar} name={offer.creatorUsername} />
        ),
        buyer: (
          <>
            <AvatarNameCell
              avatar={offer.purchaserAvatar}
              name={offer.purchaserUsername}
            />
            {audience === "All" && offer.allowedUsername && (
              <p className="text-muted-foreground w-20 text-center">Directed</p>
            )}
          </>
        ),
        allowed: (
          <AvatarNameCell avatar={offer.allowedAvatar} name={offer.allowedUsername} />
        ),
        actions: (
          <div className="flex flex-row gap-1">
            {showActive &&
              hasRyo &&
              !owner &&
              !belowRepTradeMinLevel &&
              !isExpired &&
              !isAboveCap && (
                <Confirm
                  title="Buy reputation points"
                  proceed_label={`Pay ${offer.requestedRyo.toLocaleString()} ryo`}
                  proceed_loading_label="Buying..."
                  isLoading={isAccepting}
                  keepOpenOnAccept={true}
                  button={
                    <Button>
                      <ShoppingCart className="mr-2 h-5 w-5" />
                      Buy
                    </Button>
                  }
                  onAccept={(_e, { close }) =>
                    accept(
                      { offerId: offer.id },
                      { onSuccess: (result) => result.success && close() },
                    )
                  }
                >
                  {actionFeedback.feedback && (
                    <FeedbackAlert feedback={actionFeedback.feedback} />
                  )}
                  <p>
                    Buy <b>{offer.repsForSale.toLocaleString()} reputation points</b>{" "}
                    from {offer.creatorUsername} for{" "}
                    <b>{offer.requestedRyo.toLocaleString()} ryo</b> (
                    {offer.ryoPerRep.toLocaleString()} ryo per point)? The ryo leaves
                    your pocket at once and the trade cannot be undone.
                  </p>
                </Confirm>
              )}
            {showActive && (isOwner || (owner && canDelist)) && (
              <Confirm
                title="Delist offer"
                proceed_label="Delist"
                proceed_loading_label="Delisting..."
                confirmClassName="bg-red-600 text-white hover:bg-red-700"
                isLoading={isDelisting}
                keepOpenOnAccept={true}
                button={
                  <Button aria-label="Delist offer">
                    <X className="h-6 w-6" />
                  </Button>
                }
                onAccept={(_e, { close }) =>
                  delist(
                    { offerId: offer.id },
                    { onSuccess: (result) => result.success && close() },
                  )
                }
              >
                {actionFeedback.feedback && (
                  <FeedbackAlert feedback={actionFeedback.feedback} />
                )}
                <p>
                  Remove this offer of {offer.repsForSale.toLocaleString()} reputation
                  points from the market? The points return to {offer.creatorUsername}.
                </p>
              </Confirm>
            )}
          </div>
        ),
      };
    });
  type Offer = ArrayElement<typeof allOffers>;

  // Infinite scrolling
  useInfinitePagination({
    fetchNextPage,
    hasNextPage,
    lastElement,
  });

  // Columns
  const columns: ColumnDefinitionType<Offer, keyof Offer>[] = [];
  if (showIdentities) {
    columns.push({ key: "creator", header: "Creator", type: "jsx" });
  }
  // A directed sale's buyer is its recipient, so only active offers need Restricted.
  if (showActive && audience !== "Public") {
    columns.push({ key: "allowed", header: "Restricted", type: "jsx" });
  }
  columns.push(
    { key: "item", header: "Item", type: "jsx" },
    {
      key: "createdAtFormatted",
      header: "Created",
      type: "string",
      // Below 432px the timestamp shares the price cell to keep both names visible.
      className: showNamedLedger ? "hidden @xl:table-cell" : undefined,
    },
  );
  if (showActive) {
    columns.push({ key: "actions", header: "Actions", type: "jsx" });
  } else if (showIdentities) {
    columns.push({ key: "buyer", header: "Buyer", type: "jsx" });
  }

  // New offer form
  const form = useForm<BlackMarketOfferSchemaInput, unknown, BlackMarketOfferSchema>({
    resolver: zodResolver(blackMarketOfferSchema),
    defaultValues: { reps: undefined, ryo: undefined },
  });
  const offerReps = Number(useWatch({ control: form.control, name: "reps" }));
  const offerRyo = Number(useWatch({ control: form.control, name: "ryo" }));
  const hasOfferValues = offerReps > 0 && offerRyo > 0;
  const onSubmit = form.handleSubmit((data) =>
    create({ ...data, allowedUser: allowedUser?.userId }),
  );

  // Derived
  const tradeableReps = Math.max(userData.reputationPoints - RYO_FOR_REP_RESERVE, 0);

  return (
    <ContentBox
      id="tutorial-ryo-shop"
      title="Ryo Shop"
      subtitle="Trade for reputation points"
      initialBreak={true}
      padding={false}
      topRightContent={
        <div className="flex flex-row items-center">
          <NavTabs
            id="blackmarket-ryo-shop"
            current={tab}
            options={["Active", "Ledger"]}
            setValue={setTab}
          />
          <Dialog>
            <DialogTrigger asChild>
              <Button type="submit">
                <Waypoints className="h-5 w-5" />
              </Button>
            </DialogTrigger>
            <DialogContent className="min-h-[99%] min-w-[99%]">
              <DialogHeader>
                <DialogTitle>Black Market Ledger</DialogTitle>
                <DialogDescription asChild>
                  <GraphBlackmarketLedger />
                </DialogDescription>
              </DialogHeader>
            </DialogContent>
          </Dialog>
        </div>
      }
    >
      {actionFeedback.feedback && <FeedbackAlert feedback={actionFeedback.feedback} />}
      <div className="flex flex-wrap items-start justify-between gap-1 border-b px-3 py-1">
        <NavTabs
          id="ryo-trade-audience"
          current={audience}
          options={["Public", "Directed", "All"]}
          setValue={showActive ? setActiveAudience : setLedgerAudience}
        />
        <details className="py-2 text-sm open:basis-full">
          <summary className="text-primary cursor-pointer font-semibold">
            How do trades work?
          </summary>
          <p className="my-2">
            Public offers are open to everyone who can trade. Directed offers are
            reserved for a specific player. The ledger shows past sales.
          </p>
          {market.data ? (
            <>
              <b>Public sales in the last 28 days</b>
              <p>
                {market.data.count} sales · {market.data.units.toLocaleString()}{" "}
                reputation points{" "}
                {market.data.last &&
                  ` · Last sale ${new Date(market.data.last).toLocaleDateString()}`}
              </p>
              <p>
                {market.data.rate === null
                  ? "We need 10 public sales to show an average price."
                  : `Average price per reputation point: ${market.data.rate.toLocaleString()} ryo.`}
              </p>
            </>
          ) : market.isError ? (
            <Button onClick={() => void market.refetch()}>Retry public totals</Button>
          ) : (
            <span>Loading sales…</span>
          )}
        </details>
      </div>
      {/* CREATE OFFERS */}
      {showActive && belowRepTradeMinLevel && (
        <p className="border-b px-3 py-3 text-center text-muted-foreground text-sm">
          {repTradeLevelMessage}
        </p>
      )}
      {showActive && tradeableReps > 0 && !belowRepTradeMinLevel && (
        <div className="pb-5">
          <p className="p-3">
            You have <b>{tradeableReps.toLocaleString()} reputation points</b> and{" "}
            <b>{userData.money.toLocaleString()} ryo</b> in your pocket. You may list
            reputation points here for sale, so that other users may buy them for a
            pre-determined amount of ryo, up to {RYO_CAP.toLocaleString()} ryo. Once
            listed, your sale cannot be delisted for {RYO_FOR_REP_DAYS_FROZEN} days.
            Unsold offers expire after {RYO_FOR_REP_DAYS_LISTED} days and the reputation
            points return to you. You must keep at least {RYO_FOR_REP_RESERVE}{" "}
            reputation points on your account.
          </p>
          {!isLoading && (
            <Form {...form}>
              <form>
                <div className="grid grid-cols-2 gap-3 px-3">
                  <FormField
                    control={form.control}
                    name="reps"
                    render={({ field }) => (
                      <FormItem className="w-full">
                        <FormLabel>Reps to Sell</FormLabel>
                        <FormControl>
                          <NumberInput
                            optional
                            min={1}
                            name={field.name}
                            ref={field.ref}
                            onBlur={field.onBlur}
                            value={field.value as number | undefined}
                            onOptionalValueChange={field.onChange}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="ryo"
                    render={({ field }) => (
                      <FormItem className="w-full">
                        <FormLabel>Ryo Request</FormLabel>
                        <FormControl>
                          <NumberInput
                            optional
                            min={1}
                            name={field.name}
                            ref={field.ref}
                            onBlur={field.onBlur}
                            value={field.value as number | undefined}
                            onOptionalValueChange={field.onChange}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <div className="col-span-2">
                    <Label>Restrict Purchase [optional]</Label>
                    <UserSearchSelect
                      useFormMethods={allowedSearchMethods}
                      showYourself={true}
                      showAi={false}
                      inline={true}
                      maxUsers={maxUsers}
                    />
                  </div>
                  <div className="col-span-2 px-1 py-2">
                    <Confirm
                      title="Create Offer"
                      proceed_label={hasOfferValues ? "Confirm" : "Fill in values"}
                      isValid={!isLoading && offerReps > 0}
                      confirmClassName={
                        hasOfferValues
                          ? "bg-blue-600 text-white hover:bg-blue-700"
                          : "bg-red-600 text-white hover:bg-red-700"
                      }
                      button={
                        <Button type="submit" className="w-full" decoration="gold">
                          <ReceiptJapaneseYen className="mr-2 h-5 w-5" />
                          Create offer
                        </Button>
                      }
                      onAccept={async (e) => {
                        e.preventDefault();
                        await onSubmit();
                      }}
                    >
                      {hasOfferValues && (
                        <p>
                          Confirm that you wish to put{" "}
                          {Number(offerReps).toLocaleString()} reputation points up for
                          sale for a total price of {Number(offerRyo).toLocaleString()}{" "}
                          ryo, i.e. at a{" "}
                          <b>
                            ryo/rep price of{" "}
                            {round(
                              Number(offerRyo) / Number(offerReps),
                            ).toLocaleString()}
                          </b>
                          . This offer will be listed for at least{" "}
                          {RYO_FOR_REP_DAYS_FROZEN} days, after which you can delist
                          them. If unsold after {RYO_FOR_REP_DAYS_LISTED} days, the
                          offer expires and the points return to you.
                        </p>
                      )}
                      {!hasOfferValues && (
                        <p>Must enter reputation & ryo values above 0.</p>
                      )}
                    </Confirm>
                  </div>
                </div>
              </form>
            </Form>
          )}
        </div>
      )}
      {showNamedLedger && (
        <div className="grid grid-cols-2 gap-2 px-3 pt-3">
          <UserSearchSelect
            useFormMethods={creatorSearchMethods}
            label="Search creator"
            showYourself={true}
            showAi={false}
            maxUsers={maxUsers}
          />
          <UserSearchSelect
            useFormMethods={buyerSearchMethods}
            label="Search buyer"
            showYourself={true}
            showAi={false}
            maxUsers={maxUsers}
          />
        </div>
      )}
      {!showActive && (
        <p className="p-3 text-sm font-semibold">
          {audience} sales · All dates · Listed by offer creation date
        </p>
      )}
      {/* TABLE OF CURRENT OFFERS */}
      {/* Stays mounted while an offer is bought or delisted so its dialog shows progress */}
      {!isCreating && allOffers && allOffers.length > 0 && (
        <div className="@container border-t-2 border-dashed">
          <Table data={allOffers} columns={columns} setLastElement={setLastElement} />
        </div>
      )}
      {isLoadingOffers && <Loader explanation="Loading offers" />}
      {isOffersError && !allOffers && (
        <QueryError
          className="mt-3 border-t-2 border-dashed bg-popover p-3"
          message="Could not load the offers."
          onRetry={() => void refetchOffers()}
          isRetrying={isFetchingOffers}
        />
      )}
      {allOffers?.length === 0 && (
        <p className="mt-3 border-t-2 border-dashed bg-popover p-3">
          {showActive
            ? audience === "Public"
              ? "No public offers. Try daily voting or activity streaks for reputation."
              : "No matching offers listed."
            : "No matching sales in the ledger."}
        </p>
      )}
      {/* LOADERS */}
      {isCreating && <Loader explanation="Loading" />}
    </ContentBox>
  );
};

function SilverRoutes({ user }: { user: NonNullable<UserWithRelations> }) {
  const [open, setOpen] = useState(false);
  return (
    <details
      onToggle={(e) => setOpen(e.currentTarget.open)}
      className="border-b px-3 py-2 text-sm open:bg-popover"
    >
      <summary className="text-primary cursor-pointer font-semibold">
        How to earn silver · You have {user.seichiSilver.toLocaleString()}
      </summary>
      {open && <SilverSources user={user} />}
    </details>
  );
}
function SilverSources({ user }: { user: NonNullable<UserWithRelations> }) {
  const queue = api.quickPvp.status.useQuery(undefined, { staleTime: 15000 });
  const quests = api.quests.specificQuests.useQuery({
    level: user.level,
    questType: "starter",
  });
  const passes = useActivityStreaks();
  const starters = quests.data?.filter(
    (q) =>
      !q.completed &&
      q.content.reward.reward_seichi_silver > 0 &&
      q.entryRequirements.every((r) => r.owned >= r.quantity),
  );
  const recurring = passes.data?.activeRecurringConfig;
  const next = [
    ...(passes.data?.streaks ?? []).map((s) => ({
      name: s.configName,
      day: nextSilver(s.currentDay, s.allRewards),
    })),
    ...(recurring
      ? [{ name: recurring.name, day: nextSilver(0, recurring.rewards) }]
      : []),
  ].filter((s) => s.day);
  const eligible = hasRequiredRank(user.rank, QUICK_PVP_REQUIRED_RANK);
  return (
    <div className="mt-2 space-y-2">
      {" "}
      <p>
        <Link className="font-semibold underline" href="/academy">
          Academy
        </Link>{" "}
        ·{" "}
        {starters?.length
          ? starters.map((q) => (
              <Link
                className="mr-2 underline"
                key={q.id}
                href={`/academy#quest-entry-${q.id}`}
              >
                {q.name} (+{q.content.reward.reward_seichi_silver})
              </Link>
            ))
          : quests.isPending
            ? "Checking quests…"
            : quests.isError
              ? "Check available quests"
              : "No matching silver starter quests"}
      </p>
      <p>
        <Link
          className="font-semibold underline"
          href="/profile?tab=edit&settings=activity&setting=rewards"
        >
          Activity rewards
        </Link>{" "}
        ·{" "}
        {next.length
          ? next
              .map(
                (s) =>
                  `${s.name} · Day ${s.day?.dayNumber} (+${s.day?.rewards.reward_seichi_silver})`,
              )
              .join(" / ")
          : passes.isPending
            ? "Checking passes…"
            : passes.isError
              ? "Check your calendar"
              : "No upcoming silver on current passes"}
      </p>
      <p>
        {eligible ? (
          <Link className="font-semibold underline" href="/battlearena#Quick%20PvP">
            Quick PvP
          </Link>
        ) : (
          <b>Quick PvP · Requires {QUICK_PVP_REQUIRED_RANK}</b>
        )}{" "}
        · {queue.data?.enabled === false ? "Queue closed · " : ""}
        {QUICK_PVP_WIN_SILVER} per win, {QUICK_PVP_PARTICIPATION_SILVER} for other
        results. You can use up items and damage equipment.
      </p>
      <p>
        Daily silver from player battles · {queue.data?.earned ?? "…"} /{" "}
        {DAILY_PVP_SILVER_CAP} · Resets at midnight UTC
      </p>
      {queue.isError && (
        <Button onClick={() => void queue.refetch()}>Retry PvP progress</Button>
      )}
    </div>
  );
}
