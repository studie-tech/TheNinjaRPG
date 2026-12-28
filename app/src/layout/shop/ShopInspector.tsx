"use client";

import { ChevronDown, X } from "lucide-react";
import { type ReactNode, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import { SheetTitle } from "@/components/ui/sheet";
import { EXPRESS_TRIALS_SHURIKEN } from "@/drizzle/constants";
import type { Item } from "@/drizzle/schema";
import Confirm from "@/layout/Confirm";
import ContentImage from "@/layout/ContentImage";
import ItemWithEffects from "@/layout/ItemWithEffects";
import { rarityLabel, rarityTextClass } from "@/layout/items/ItemCard";
import Loader from "@/layout/Loader";
import { ShopItemPreview } from "@/layout/ShopItemPreview";
import { BloodlineOdds } from "@/layout/shop/BloodlineOdds";
import { ShopPriceTag } from "@/layout/shop/ShopPriceTag";
import { slotName } from "@/libs/itemsPage";
import { cn } from "@/libs/shadui";
import type { ShopCurrency } from "@/libs/shop";
import {
  getMaxItemShopPurchaseQuantity,
  getShopStackPrice,
  missingForPrices,
  shopItemPrices,
} from "@/libs/shop";
import { showMutationToast } from "@/libs/toast";
import type { UserWithRelations } from "@/routers/profile";
import { parseHtml } from "@/utils/parse";
import { useUserInfo } from "@/utils/UserContext";

/**
 * Everything about one item for sale, laid out like the backpack's inspector: art and rarity,
 * a description, a box with price, quantity, limits, discounts and Buy, then the full
 * stats below. Buying asks for confirmation; a rejected purchase keeps the dialog open
 * with the server's message.
 */
export function ShopInspector({
  item,
  userData,
  ryoFactor,
  discounts,
  silverCopy,
  silverRoutes,
  isStarterPurchase,
  onClose,
  onPurchased,
}: ShopInspectorProps) {
  const { prepareUserUpdate, updateUser } = useUserInfo();
  const utils = api.useUtils();
  const [quantity, setQuantity] = useState(
    isStarterPurchase && item.canStack ? EXPRESS_TRIALS_SHURIKEN : 1,
  );
  const [purchaseError, setPurchaseError] = useState<string | null>(null);
  const inspectorRef = useRef<HTMLElement>(null);
  // Set as the purchase is sent, so a second press before the next render cannot buy twice.
  const isPurchaseSent = useRef(false);

  const allowance = api.item.getPurchaseAllowance.useQuery(
    { id: item.id },
    { staleTime: 0, refetchInterval: 30_000 },
  );
  const hasBloodlineRoll = item.effects.some(
    (effect) => effect.type === "rollbloodline",
  );
  const rollOdds = api.item.getBloodlineRollOdds.useQuery(
    { id: item.id },
    { enabled: hasBloodlineRoll, staleTime: 0 },
  );
  const { mutate: purchase, isPending: isPurchasing } = api.item.buy.useMutation({
    onMutate: prepareUserUpdate,
    onSuccess: (data, variables, revision) => {
      // A catalog refresh or a rotation can unmount the inline error before the reply.
      showMutationToast(data, { hideError: !!inspectorRef.current });
      if (data.success) {
        void updateUser(data.userPatch, { revision, delta: data.userDelta });
        void utils.item.getUserItems.invalidate();
        if (allowance.data?.limit != null) {
          void utils.item.getPurchaseAllowance.invalidate({ id: variables.itemId });
        }
        if (item.itemType === "FURNITURE") void utils.home.getUserHome.invalidate();
        onPurchased(variables.itemId);
      } else {
        setPurchaseError(data.message);
        void allowance.refetch();
      }
    },
    onSettled: () => {
      isPurchaseSent.current = false;
    },
  });

  const stackCapacity = item.canStack
    ? getMaxItemShopPurchaseQuantity(item.stackSize)
    : 1;
  const maxQuantity = Math.min(
    stackCapacity,
    allowance.data?.remaining ?? Number.POSITIVE_INFINITY,
  );
  // NumberInput keeps an invalid draft and reports NaN until the player corrects it.
  const isQuantityEntered = Number.isFinite(quantity);
  const quantityLimitMessage =
    isQuantityEntered && maxQuantity > 0 && quantity > maxQuantity
      ? `Quantity exceeds the current limit of ${maxQuantity}.`
      : null;
  // The Buy button already says so before review; the open confirmation needs its own reason.
  const confirmLimitMessage =
    maxQuantity === 0 && !purchaseError
      ? "You have reached the purchase limit."
      : quantityLimitMessage;
  const isQuantityValid =
    !!allowance.data &&
    !allowance.isError &&
    isQuantityEntered &&
    Number.isInteger(quantity) &&
    quantity >= 1 &&
    quantity <= maxQuantity;
  const canReviewRollOdds =
    !hasBloodlineRoll ||
    (!rollOdds.isFetching &&
      !rollOdds.isError &&
      !!rollOdds.data?.length &&
      rollOdds.data.every((roll) => roll.outcomes.length > 0));

  const wallet: Record<ShopCurrency, number> = {
    ryo: userData.money,
    rep: userData.reputationPoints,
    silver: userData.seichiSilver,
  };
  const prices = isQuantityEntered ? shopItemPrices(item, ryoFactor, quantity) : [];
  const { ryoCost: unitRyoPrice } = getShopStackPrice(item, 1, ryoFactor);
  const missing = missingForPrices(prices, wallet);
  const currencyName = (currency: ShopCurrency) =>
    currency === "ryo"
      ? "ryo"
      : currency === "rep"
        ? "reputation points"
        : silverCopy.purchase;
  const amounts = (list: typeof prices) =>
    list
      .map(
        ({ currency, amount }) =>
          `${amount.toLocaleString()} ${currencyName(currency)}`,
      )
      .join(", ");
  const costText = amounts(prices);
  const leftText = prices
    .map(
      ({ currency, amount }) =>
        `${(wallet[currency] - amount).toLocaleString()} ${currencyName(currency)}`,
    )
    .join(", ");
  const canBuy =
    missing.length === 0 && isQuantityValid && canReviewRollOdds && !isPurchasing;
  const hasRyoPrice = prices.some((price) => price.currency === "ryo");
  // The price floor caps the discounts, so show what the price actually gets.
  const totalDiscount = Math.round((1 - ryoFactor) * 100);
  const shortfall = missing.length > 0 ? `Need ${amounts(missing)} more` : null;
  const buyLabel = isPurchasing
    ? "Buying…"
    : maxQuantity === 0
      ? "Limit reached"
      : !isQuantityEntered
        ? "Buy"
        : (shortfall ?? `Buy for ${costText}`);
  const purchaseCheckError = (message: string, retry: () => unknown) => (
    <p role="alert" className="text-sm">
      {message}{" "}
      <Button
        variant="link"
        className="h-auto p-0 pointer-coarse:min-h-[44px]"
        onClick={() => void retry()}
      >
        Retry
      </Button>
    </p>
  );
  const allowanceError = allowance.isError ? (
    purchaseCheckError("Could not load purchase limits.", allowance.refetch)
  ) : allowance.data === null ? (
    <p role="alert" className="text-sm text-red-700 dark:text-red-300">
      This item is no longer available.
    </p>
  ) : null;

  return (
    // A lesson pointing at Buy lights the whole item where the screen has room, else what
    // the purchase needs: the sheet sits outside the page's `ContentBox`.
    <section
      ref={inspectorRef}
      aria-label={item.name}
      data-spotlight-panel=""
      className="flex flex-col gap-3"
    >
      <div className="flex items-start gap-3">
        <span className="relative h-16 w-16 shrink-0">
          <ContentImage
            image={item.image}
            alt=""
            rarity={item.rarity}
            className="h-full w-full"
          />
        </span>
        <div className="min-w-0 flex-1">
          <SheetTitle className="font-bold">{item.name}</SheetTitle>
          <p className={cn("text-sm font-medium", rarityTextClass[item.rarity])}>
            {rarityLabel[item.rarity]} {item.itemType.toLowerCase()}
            {item.slot !== "NONE" && ` · fits ${slotName(item.slot)}`}
          </p>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label="Close item"
          className="h-9 w-9 shrink-0 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
          onClick={onClose}
        >
          <X className="h-5 w-5" />
        </Button>
      </div>
      <div data-spotlight-panel="" className="flex flex-col gap-3">
        {isStarterPurchase ? (
          <div className="text-sm">
            <p className="font-semibold">{unitRyoPrice.toLocaleString()} ryo each</p>
            <p>You have {userData.money.toLocaleString()} ryo.</p>
            <p>Range: {item.range} tiles.</p>
            {item.destroyOnUse && <p>One is used up each time you throw it.</p>}
          </div>
        ) : (
          item.description && (
            <div data-reading-text className="text-muted-foreground text-sm">
              {parseHtml(item.description)}
            </div>
          )
        )}
        {item.itemType === "FURNITURE" && (
          <p className="text-sm">Furniture is delivered to your home storage.</p>
        )}
        {hasBloodlineRoll && <BloodlineOdds rollOdds={rollOdds} inInspector />}
        <div className="bg-card flex flex-col gap-2 rounded-lg border p-3">
          {isQuantityEntered ? (
            <ShopPriceTag
              prices={prices}
              missing={missing}
              silverLabel={silverCopy.catalog}
            />
          ) : maxQuantity > 0 ? (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {maxQuantity === 1
                ? "Enter 1 to buy this item."
                : `Enter a whole number from 1 to ${maxQuantity}.`}
            </p>
          ) : null}
          {stackCapacity > 1 && (
            <div className="flex items-center justify-between gap-2 text-sm">
              <span className="font-semibold">How many</span>
              <span className="flex items-center gap-1.5">
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
                  aria-label="One less"
                  disabled={!isQuantityEntered || quantity <= 1}
                  onClick={() => setQuantity(Math.max(1, quantity - 1))}
                >
                  −
                </Button>
                <NumberInput
                  aria-label="How many to buy"
                  className="h-9 w-16 text-center tabular-nums pointer-coarse:h-[44px] pointer-coarse:px-1 pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))]"
                  min={1}
                  // The allowance can reset while typing. Keep the draft numeric so
                  // isQuantityValid can recheck it whenever the allowance changes.
                  max={stackCapacity}
                  value={quantity}
                  onValueChange={setQuantity}
                />
                <Button
                  variant="outline"
                  size="icon"
                  className="h-9 w-9 pointer-coarse:h-[44px] pointer-coarse:w-[44px]"
                  aria-label="One more"
                  disabled={!isQuantityEntered || quantity >= maxQuantity}
                  onClick={() => setQuantity(Math.min(maxQuantity, quantity + 1))}
                >
                  +
                </Button>
              </span>
            </div>
          )}
          {item.expireFromStoreAt && (
            <p className="text-muted-foreground text-xs">
              Leaves the shop on {item.expireFromStoreAt} (UTC)
            </p>
          )}
          {allowance.isPending && (
            <p className="text-muted-foreground text-xs">Checking purchase limits…</p>
          )}
          {allowanceError}
          {allowance.data?.limit != null && (
            <p className="text-muted-foreground text-xs">
              Bought {allowance.data.purchased} of {allowance.data.limit}{" "}
              {allowance.data.period === "WEEKLY"
                ? "this week · resets Monday (UTC)"
                : allowance.data.period === "MONTHLY"
                  ? "this month · resets on the 1st (UTC)"
                  : "today (UTC)"}
            </p>
          )}
          {quantityLimitMessage && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {quantityLimitMessage}
            </p>
          )}
          {missing.some(({ currency }) => currency === "silver") && silverRoutes}
          {hasRyoPrice && totalDiscount > 0 && (
            <p className="text-xs text-emerald-700 dark:text-emerald-300">
              Ryo discount −{totalDiscount}% ·{" "}
              {discounts.map((discount) => discount.label).join(", ")}
            </p>
          )}
          {purchaseError && (
            <p role="alert" className="text-sm text-red-700 dark:text-red-300">
              {purchaseError}
            </p>
          )}
          <Confirm
            id={isStarterPurchase ? "tutorial-itemshop-confirmPurchase" : undefined}
            title={`Buy ${item.name}?`}
            proceed_label={`Buy for ${costText}`}
            proceed_loading_label="Buying…"
            isLoading={isPurchasing}
            guardsSecondPress
            keepOpenOnAccept
            disabled={!canBuy}
            confirmDisabled={!canBuy}
            onClose={() => setPurchaseError(null)}
            button={
              <Button
                id={isStarterPurchase ? "tutorial-itemshop-buy" : undefined}
                className="h-11 w-full pointer-coarse:h-[44px]"
                disabled={!canBuy}
              >
                {buyLabel}
              </Button>
            }
            onAccept={(event) => {
              event.preventDefault();
              if (!canBuy || isPurchaseSent.current) return;
              isPurchaseSent.current = true;
              setPurchaseError(null);
              purchase({
                itemId: item.id,
                stack: quantity,
                villageId: userData.villageId,
              });
            }}
          >
            <p>
              Buy{" "}
              <b>
                {quantity > 1 ? `${quantity}× ` : ""}
                {item.name}
              </b>{" "}
              for <b>{costText}</b>?
            </p>
            {shortfall ? (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {shortfall}
              </p>
            ) : (
              <p className="text-muted-foreground text-sm">
                You will have {leftText} left. Purchases cannot be undone.
              </p>
            )}
            {allowanceError}
            {!canReviewRollOdds &&
              (rollOdds.isFetching ? (
                <Loader explanation="Loading your possible bloodlines" />
              ) : (
                purchaseCheckError(
                  rollOdds.isError || !rollOdds.data?.length
                    ? "Could not load bloodline odds."
                    : "No bloodlines are currently available for this roll.",
                  rollOdds.refetch,
                )
              ))}
            {confirmLimitMessage && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {confirmLimitMessage}
              </p>
            )}
            {purchaseError && (
              <p role="alert" className="text-sm text-red-700 dark:text-red-300">
                {purchaseError}
              </p>
            )}
          </Confirm>
        </div>
      </div>
      {isStarterPurchase ? (
        <details className="group bg-muted/40 rounded-md border">
          <summary className="text-primary flex min-h-[44px] cursor-pointer list-none items-center justify-between gap-2 px-3 font-semibold [&::-webkit-details-marker]:hidden">
            Advanced item details
            <ChevronDown
              className="h-[16px] w-[16px] shrink-0 group-open:rotate-180 motion-safe:transition-transform"
              aria-hidden
            />
          </summary>
          <ItemWithEffects
            item={item}
            hideTitle
            hideImage
            showEdit="item"
            showStatistic="item"
            shopRyoPrice={unitRyoPrice}
          />
        </details>
      ) : (
        <section aria-label="Details" className="bg-card rounded-lg border">
          <h3 className="px-3 pt-2 text-sm font-semibold">Details</h3>
          <div className="p-2">
            {/* The header above already shows the description. */}
            <ItemWithEffects
              item={{ ...item, description: "" }}
              key={item.id}
              notice={<ShopItemPreview item={item} />}
              hideTitle
              hideImage
              hideDates
              showEdit="item"
              showStatistic="item"
              shopRyoPrice={unitRyoPrice}
            />
          </div>
        </section>
      )}
    </section>
  );
}

interface ShopInspectorProps {
  item: Item;
  userData: NonNullable<UserWithRelations>;
  /** Ryo price factor after the player's discounts. */
  ryoFactor: number;
  discounts: { label: string; value: number }[];
  silverCopy: { catalog: string; purchase: string };
  /** Ways to earn silver, shown while the player is short of it. */
  silverRoutes?: ReactNode;
  /** The tutorial's first purchase: a short summary, its quantity set and details folded. */
  isStarterPurchase?: boolean;
  onClose: () => void;
  onPurchased: (itemId: string) => void;
}
