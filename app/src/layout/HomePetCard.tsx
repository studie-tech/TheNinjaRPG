"use client";

import { Hand, Megaphone, PawPrint, UtensilsCrossed, X } from "lucide-react";
import { type MouseEvent, type Ref, useEffect, useRef, useState } from "react";
import { api } from "@/app/_trpc/client";
import { getInventoryQuantities } from "@/deltas/item";
import { useInventoryCacheUpdate } from "@/hooks/useInventoryCacheUpdate";
import { usePetCacheUpdate } from "@/hooks/usePetCacheUpdate";
import { usePetMutationFeedback } from "@/hooks/usePetMutationFeedback";
import { useIsSecondPress } from "@/hooks/useSecondPressGuard";
import Countdown from "@/layout/Countdown";
import { saveErrorMessage } from "@/layout/FeedbackAlert";
import {
  BARE,
  CHOSEN,
  LIVELY,
  PANEL_TEXT,
  PLATE,
  useCloseOnEscape,
} from "@/layout/HomeHud";
import type { HomePet } from "@/layout/HomeLife";
import Image from "@/layout/Image";
import { getPetRank } from "@/libs/pets/progression";
import { cn } from "@/libs/shadui";
import { showMutationToast } from "@/libs/toast";
import { formatHoursMinutes } from "@/utils/time";
import { useUserInfo } from "@/utils/UserContext";

/** One pet at home: how it is, and everything to do with it without leaving the house. */
export const HomePetCard = ({
  pet,
  isAsleep,
  onCall,
  onStroke,
  onFed,
  onKitchen,
  onProfile,
  onClose,
}: {
  pet: HomePet;
  isAsleep: boolean;
  onCall: () => void;
  onStroke: () => void;
  /** A meal was eaten; the figure shows it. */
  onFed: () => void;
  onKitchen: (trigger: HTMLButtonElement) => void;
  onProfile: () => void;
  onClose: () => void;
}) => {
  /** Whether the meals show; undefined until Feed was pressed for the first time. */
  const [isFeeding, setIsFeeding] = useState<boolean>();
  const isSecondPress = useIsSecondPress(isFeeding);
  const petInput = { petId: pet.id };
  // Training, quests and other tabs change a pet too, so its card always reads it again.
  const { data, isPending, error, refetch } = api.pets.getPet.useQuery(petInput, {
    staleTime: 0,
    refetchOnMount: "always",
  });
  const [message, setMessage] = useState<string | null>(null);
  /** What went well, for those who cannot see it in the picture. */
  const [news, setNews] = useState("");
  const cardRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLButtonElement>(null);
  useCloseOnEscape(cardRef, onClose);
  const isShown = useRef(false);
  useEffect(() => {
    isShown.current = true;
    return () => {
      isShown.current = false;
    };
  }, []);
  /** A refusal belongs in the card; once that is closed, a toast says it. */
  const tell = (text: string | null) => {
    if (text && !isShown.current) showMutationToast({ success: false, message: text });
    else setMessage(text);
  };
  // The same reconciliation as the companion page: confirmed changes patch what is shown.
  const { prepareUserUpdate, updateUser, timeDiff } = useUserInfo();
  const { preparePetUpdate, updatePetAction } = usePetCacheUpdate(petInput, {
    prepareUserUpdate,
    updateUser,
  });
  const { prepareInventoryUpdate, updateInventory, invalidateInventory } =
    useInventoryCacheUpdate();
  const { finishPetAction, failMutation } = usePetMutationFeedback({
    setMessage: tell,
    updateUser,
  });
  const prepare = () => {
    setNews("");
    return { user: prepareUserUpdate(), pet: preparePetUpdate() };
  };
  /** `lost` stands for a lost answer, after which nobody knows whether it was done. */
  const fail = (cause: Parameters<typeof saveErrorMessage>[0], lost: string) =>
    failMutation({ message: saveErrorMessage(cause, lost) });
  const feed = api.pets.feedPet.useMutation({
    onMutate: () => ({ ...prepare(), inventory: prepareInventoryUpdate() }),
    onSuccess: async (result, _variables, context) => {
      if (result.success) {
        setIsFeeding(false);
        setNews(`${pet.name} has eaten.`);
        onFed();
      }
      await Promise.all([
        finishPetAction(result, context.user, () =>
          updatePetAction(result.petUpdate, context.pet, result.inventoryChanges),
        ),
        updateInventory(
          result.success
            ? (rows) => getInventoryQuantities(rows, result.inventoryChanges)
            : undefined,
          context.inventory,
        ),
      ]);
    },
    onError: async (cause) => {
      await Promise.all([
        fail(
          cause,
          `The connection was lost. If ${pet.name} is still hungry, try again.`,
        ),
        invalidateInventory(),
      ]);
    },
    // Offline a meal fails at once instead of being eaten by itself later.
    networkMode: "always",
  });
  const activate = api.pets.activatePet.useMutation({
    onMutate: prepare,
    onSuccess: async (result, _variables, context) => {
      if (result.success) {
        setNews(`${pet.name} is with you now.`);
        onCall();
      }
      await finishPetAction(result, context.user, () =>
        updatePetAction(result.petUpdate, context.pet),
      );
    },
    onError: (cause) =>
      fail(
        cause,
        `The connection was lost. If ${pet.name} is not with you yet, try again.`,
      ),
    networkMode: "always",
  });
  /** What is pressed is disabled or leaves; the focus waits in the card meanwhile. */
  const holdFocus = () => cardRef.current?.focus({ preventScroll: true });
  // Whether a pet can eat depends on its owner being awake.
  const wasAsleep = useRef(isAsleep);
  useEffect(() => {
    if (wasAsleep.current === isAsleep) return;
    wasAsleep.current = isAsleep;
    void refetch();
  }, [isAsleep, refetch]);
  const isBusy = feed.isPending || activate.isPending;
  const meals = data?.feedMeals ?? [];
  const feedAt = data?.feedAvailableAt;
  // A time that has passed since it was read means hungry.
  const isFull = !!feedAt && feedAt.getTime() + timeDiff > Date.now();
  return (
    <section
      ref={cardRef}
      data-home-sheet
      data-home-control="pet-card"
      tabIndex={-1}
      aria-label={pet.name}
      className={cn(
        PLATE,
        PANEL_TEXT,
        // Wider with larger text, as far as the window has room beside the portraits.
        "relative w-[min(calc(232px*var(--font-scale,1)),calc(100cqw-70px))] rounded-[16px] bg-stone-900/[0.97] p-[10px] break-words focus-visible:ring-inset",
      )}
    >
      <p role="status" className="sr-only">
        {news}
      </p>
      <div className="flex items-start gap-[10px]">
        <span className="relative h-[64px] w-[64px] shrink-0 overflow-hidden rounded-[12px] bg-[radial-gradient(circle_at_50%_35%,#8a6a3e,#3b2a1a)]">
          {pet.image ? (
            <Image
              src={pet.image}
              alt=""
              width={128}
              height={128}
              className="h-full w-full object-contain p-[3px]"
            />
          ) : (
            <PawPrint className="h-full w-full p-[14px]" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1 pt-[2px]">
          <h2 className="text-scaled-16/20 line-clamp-2 pr-[28px] font-bold pointer-coarse:pr-[34px]">
            {pet.name}
          </h2>
          <p className="text-amber-100/75">
            {data?.pet ? getPetRank(data.pet.rank).name : "…"}
            {data?.pet?.species ? ` ${data.pet.species.name}` : ""}
          </p>
          <p
            className={cn(
              isFull || !data ? "text-emerald-300" : "font-semibold text-amber-300",
            )}
          >
            {isFull ? (
              <>
                Full, hungry in{" "}
                <Countdown
                  targetDate={feedAt}
                  timeDiff={timeDiff}
                  format={formatHunger}
                  onEndShow="a moment"
                  onFinish={() => void refetch()}
                />
              </>
            ) : data ? (
              "Hungry"
            ) : isPending ? (
              "…"
            ) : (
              ""
            )}
          </p>
        </div>
        <button
          type="button"
          aria-label={`Close ${pet.name}`}
          className={cn(
            BARE,
            "absolute top-[4px] right-[4px] flex h-[36px] w-[36px] items-center justify-center rounded-full pointer-coarse:h-[44px] pointer-coarse:w-[44px]",
          )}
          onClick={onClose}
        >
          <X className="h-[17px] w-[17px]" aria-hidden />
        </button>
      </div>
      <div className="mt-[10px] grid grid-cols-3 gap-[6px]">
        <CardAction icon={Megaphone} label="Call" onClick={onCall} />
        <CardAction icon={Hand} label="Pet" disabled={isAsleep} onClick={onStroke} />
        <CardAction
          ref={feedRef}
          icon={UtensilsCrossed}
          label="Feed"
          disabled={!data || isBusy || isFull}
          isActive={!!isFeeding}
          onClick={(event) => {
            // The second half of a double press would take back what the first one did.
            if (isFeeding !== undefined && isSecondPress(event.nativeEvent)) return;
            // A meal can have been cooked since the card opened.
            if (!isFeeding) void refetch();
            setIsFeeding(!isFeeding);
          }}
        />
      </div>
      {isFeeding && data && !isFull && (
        <div className="mt-[8px]">
          {meals.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-[8px]">
              <span>You carry no meal.</span>
              <button
                type="button"
                className={LINE_BUTTON}
                // This button leaves once a meal is there, so the way back leads to Feed.
                onClick={() => feedRef.current && onKitchen(feedRef.current)}
              >
                Cook one
              </button>
            </div>
          ) : (
            <ul className="flex max-h-[150px] flex-col gap-[4px] overflow-y-auto overscroll-contain">
              {meals.map((meal) => (
                <li key={meal.id}>
                  <button
                    type="button"
                    disabled={isBusy || !data?.canFeed}
                    className={cn(
                      LINE_BUTTON,
                      "flex w-full items-center justify-between gap-[8px] py-[4px] text-left",
                    )}
                    onClick={() => {
                      holdFocus();
                      feed.mutate({
                        petId: pet.id,
                        userItemId: meal.id,
                        expectedQuantity: meal.quantity,
                      });
                    }}
                  >
                    <span className="min-w-0 break-words">
                      {meal.name} ×{meal.quantity}
                    </span>
                    <span className="shrink-0 text-amber-200">
                      +{meal.experience.toLocaleString("en-US")} XP
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {meals.length > 0 && data && !data.canFeed && (
            <p className="mt-[4px] text-amber-100/75">
              {pet.name} cannot eat right now. "Train and more" says why.
            </p>
          )}
        </div>
      )}
      {(message || (error && !data)) && (
        <p role="alert" className="mt-[8px] text-red-200">
          {message ?? `${pet.name} could not be loaded.`}{" "}
          {!message && (
            <button
              type="button"
              className={LINE_BUTTON}
              onClick={() => {
                holdFocus();
                void refetch();
              }}
            >
              Try again
            </button>
          )}
        </p>
      )}
      <div className="mt-[8px] flex gap-[6px]">
        {pet.isActive ? (
          <span className="flex min-h-[36px] flex-auto items-center justify-center rounded-[10px] bg-amber-200/15 px-[8px] font-semibold text-amber-200 pointer-coarse:min-h-[44px]">
            With you
          </span>
        ) : (
          <button
            type="button"
            disabled={isBusy}
            className={cn(LINE_BUTTON, "min-h-[36px] flex-auto px-[8px]")}
            onClick={() => {
              holdFocus();
              activate.mutate({ petId: pet.id });
            }}
          >
            {activate.isPending ? "Please wait…" : "Take along"}
          </button>
        )}
        <button
          type="button"
          className={cn(LINE_BUTTON, "min-h-[36px] flex-auto px-[8px]")}
          onClick={onProfile}
        >
          Train and more
        </button>
      </div>
    </section>
  );
};

const CardAction = ({
  ref,
  icon: Icon,
  label,
  disabled,
  isActive,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement>;
  icon: typeof Hand;
  label: string;
  disabled?: boolean;
  isActive?: boolean;
  onClick: (event: MouseEvent<HTMLButtonElement>) => void;
}) => (
  <button
    ref={ref}
    type="button"
    disabled={disabled}
    aria-pressed={isActive}
    className={cn(
      LIVELY,
      "flex min-h-[50px] flex-col items-center justify-center gap-[3px] rounded-[12px] border border-amber-200/25 bg-white/5 font-semibold",
      isActive && CHOSEN,
    )}
    onClick={onClick}
  >
    <Icon className="h-[18px] w-[18px]" aria-hidden />
    {label}
  </button>
);

const formatHunger = (msLeft: number) => formatHoursMinutes(Math.ceil(msLeft / 1000));

export const LINE_BUTTON = cn(
  LIVELY,
  "text-scaled-12/17 min-h-[34px] rounded-[10px] border border-amber-200/25 bg-white/5 px-[10px] font-semibold pointer-coarse:min-h-[44px]",
);
