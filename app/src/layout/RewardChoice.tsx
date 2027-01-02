"use client";

import { atom, useAtom, useSetAtom } from "jotai";
import {
  Coins,
  Gift,
  type LucideIcon,
  Shield,
  Sparkles,
  Star,
  Swords,
  TrendingUp,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { ItemRarities } from "@/drizzle/constants";
import { refreshQuestView } from "@/hooks/useQuestRewardCacheUpdate";
import { ItemArt, rarityLabel } from "@/layout/items/ItemArt";
import { LazyParsedHtml } from "@/layout/LazyParsedHtml";
import Modal from "@/layout/Modal";
import {
  REWARD_CHOICE_CATEGORY_LABELS,
  requiredRewardPicks,
  toggleRewardPick,
} from "@/libs/rewardChoice";
import { cn } from "@/libs/shadui";
import { showRewardToast } from "@/libs/toast";
import { formatQuantity } from "@/utils/string";
import { useUserDataSelector } from "@/utils/UserContext";
import type { RewardChoiceDisplay } from "@/validators/rewards";

/**
 * Global modal where the player picks the rewards of a completed "choose" quest. It opens on
 * its own whenever an offer is waiting that the player has not dismissed in this session.
 */
export const RewardChoiceModal: React.FC = () => {
  const {
    data: userData,
    prepareUserUpdate,
    updateUser,
  } = useUserDataSelector((user) => ({ questPartyId: user.questPartyId }));
  const utils = api.useUtils();
  const [forceOpen, setForceOpen] = useAtom(rewardChoiceOpenAtom);
  const [dismissedIds, setDismissedIds] = useState<string[]>([]);
  const [selection, setSelection] = useState<{ choiceId: string; cardIds: string[] }>({
    choiceId: "",
    cardIds: [],
  });
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const { data: choices } = api.quests.getPendingRewardChoices.useQuery(undefined, {
    enabled: !!userData,
    staleTime: 5 * 60 * 1000,
    // Poll while teamed so missed team events do not leave reward offers stale.
    refetchInterval: userData?.questPartyId ? 30000 : false,
  });

  const { mutate: claim, isPending: isClaiming } =
    api.quests.claimRewardChoice.useMutation({
      onMutate: () => ({ userRevision: prepareUserUpdate() }),
      onSuccess: async (data, _variables, context) => {
        if (!data.success) {
          setErrorMessage(data.message);
          await utils.quests.getPendingRewardChoices.invalidate();
          return;
        }
        setErrorMessage(null);
        if (data.rewards)
          showRewardToast(
            [],
            data.rewards,
            data.message,
            false,
            undefined,
            data.badges,
          );
        await Promise.all([
          utils.quests.getPendingRewardChoices.invalidate(),
          // The chosen reward can be an item
          utils.item.getUserItems.invalidate(),
          utils.item.getUserItemsWithVariants.invalidate(),
          updateUser(data.userPatch, {
            revision: context?.userRevision,
            delta: data.userDelta,
          }),
        ]);
      },
      onError: (error) => setErrorMessage(error.message),
    });

  const current = choices?.find(
    (choice) => forceOpen || !dismissedIds.includes(choice.choiceId),
  );
  const selectedIds =
    current && selection.choiceId === current.choiceId ? selection.cardIds : [];
  const unavailableIds = new Set(
    current?.cards.filter((card) => card.unavailableReason).map((card) => card.id),
  );
  const required = current ? requiredRewardPicks(current, unavailableIds) : 0;
  const remaining = (choices?.length ?? 0) - 1;

  const toggleCard = (cardId: string) => {
    if (!current || isClaiming || unavailableIds.has(cardId)) return;
    setErrorMessage(null);
    setSelection({
      choiceId: current.choiceId,
      cardIds: toggleRewardPick(selectedIds, cardId, required, current.cards),
    });
  };

  const dismiss = () => {
    if (current) setDismissedIds((ids) => [...ids, current.choiceId]);
    setForceOpen(false);
    setErrorMessage(null);
  };

  if (!current) return null;

  return (
    <Modal
      id="reward-choice"
      title="Choose Your Reward"
      className="sm:max-w-4xl"
      isOpen={true}
      setIsOpen={(open) => {
        if (!open) dismiss();
      }}
      proceed_label={
        required === 0 ? "Clear Offer" : `Claim Reward${required === 1 ? "" : "s"}`
      }
      proceed_loading_label="Claiming..."
      isLoading={isClaiming}
      proceedDisabled={selectedIds.length !== required}
      keepOpenOnAccept
      dismissOnInteractOutside={false}
      footerClassName="flex-row gap-2 sm:space-x-0"
      confirmClassName="bg-red-700 text-white hover:bg-red-800"
      onAccept={() =>
        claim({
          questId: current.questId,
          choiceId: current.choiceId,
          cardIds: selectedIds,
        })
      }
    >
      <div className="space-y-3">
        <div className="text-center">
          <p className="font-semibold">{current.questName}</p>
          {current.epilogue && (
            <div className="mx-auto my-3 max-w-prose text-left leading-relaxed">
              <LazyParsedHtml html={current.epilogue} />
            </div>
          )}
          <p className="text-muted-foreground text-sm">
            {required === 0
              ? "You already have every reward offered here"
              : `Select ${required} reward${required === 1 ? "" : "s"} to claim`}
          </p>
        </div>
        <fieldset className="grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-3">
          <legend className="sr-only">Rewards to choose from</legend>
          {current.cards.map((card) => {
            const isSelected = selectedIds.includes(card.id);
            // Blocked when clicking would not change the selection (e.g. a full multi-pick).
            const isBlocked =
              !!card.unavailableReason ||
              (!isSelected &&
                toggleRewardPick(selectedIds, card.id, required, current.cards) ===
                  selectedIds);
            return (
              <RewardChoiceCard
                key={card.id}
                card={card}
                isSelected={isSelected}
                isBlocked={isBlocked}
                onToggle={() => toggleCard(card.id)}
              />
            );
          })}
        </fieldset>
        <p
          className="text-center font-medium text-sm"
          aria-live="polite"
          id="reward-choice-count"
        >
          {selectedIds.length} / {required} selected
          {remaining > 0 && (
            <span className="text-muted-foreground">
              {" "}
              · {remaining} more reward choice{remaining === 1 ? "" : "s"} waiting
            </span>
          )}
        </p>
        {errorMessage && (
          <p role="alert" className="text-center text-red-500 text-sm">
            {errorMessage}
          </p>
        )}
      </div>
    </Modal>
  );
};

/** Logbook notice for offers still waiting, with a button that reopens the modal. */
export const PendingRewardChoices: React.FC<{ className?: string }> = ({
  className,
}) => {
  const { data: userData } = useUserDataSelector((user) => user.userId);
  const openRewardChoice = useOpenRewardChoice();
  const { data: choices } = api.quests.getPendingRewardChoices.useQuery(undefined, {
    enabled: !!userData,
    staleTime: 5 * 60 * 1000,
  });
  if (!choices || choices.length === 0) return null;
  return (
    <div
      className={cn(
        "m-2 flex flex-row items-center gap-3 rounded-md border border-amber-500/60 bg-amber-500/10 p-3",
        className,
      )}
    >
      <Gift className="h-6 w-6 shrink-0 text-amber-500" />
      <div className="grow text-sm">
        <p className="font-semibold">Rewards waiting</p>
        <p className="text-muted-foreground">
          {choices.map((choice) => choice.questName).join(", ")}
        </p>
      </div>
      <Button onClick={() => void openRewardChoice()}>Choose</Button>
    </div>
  );
};

/**
 * One reward to pick, as a toggle. The chosen card gets a doubled edge, a tint and a filled
 * "Selected" label in the theme's ring colour. Some themes give the ring and every edge the
 * same colour, so thickness and fill have to carry the difference. All of it is drawn inside
 * the card's box, so nothing on or around it moves.
 */
const RewardChoiceCard: React.FC<{
  card: RewardChoiceDisplay["cards"][number];
  isSelected: boolean;
  isBlocked: boolean;
  onToggle: () => void;
}> = ({ card, isSelected, isBlocked, onToggle }) => {
  const Icon = getAmountIcon(card.field);
  // Items carry a rarity here; jutsu and bloodlines carry their letter rank.
  const rarity = ItemRarities.find((value) => value === card.rarity);
  const isAmountCard = !card.contentId && card.field !== "reward_package";
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      aria-disabled={isBlocked}
      onClick={onToggle}
      className={cn(
        "relative flex flex-col items-center gap-1 rounded-lg border-2 bg-card p-2 text-center transition sm:gap-2 sm:p-3",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        isSelected
          ? "border-ring bg-[color-mix(in_srgb,hsl(var(--ring))_8%,hsl(var(--card)))] shadow-[inset_0_0_0_2px_hsl(var(--ring))]"
          : "border-border hover:border-ring hover:bg-[color-mix(in_srgb,hsl(var(--ring))_8%,hsl(var(--card)))]",
        isBlocked && "opacity-50",
      )}
    >
      {card.image ? (
        <ItemArt
          image={card.image}
          // The card's own text names it.
          alt=""
          rarity={rarity}
          isShaded={false}
          className="isolate h-[56px] w-[56px] rounded-[12px] sm:h-[96px] sm:w-[96px] [&_img]:object-contain"
        />
      ) : (
        <span className="flex h-[56px] w-[56px] items-center justify-center sm:h-[96px] sm:w-[96px]">
          <Icon className="h-10 w-10 text-amber-500 sm:h-16 sm:w-16" aria-hidden />
        </span>
      )}
      <div className="font-bold text-sm leading-tight sm:text-lg">
        {isAmountCard
          ? `${card.amount.toLocaleString()} ${card.name}`
          : formatQuantity(card.name, card.amount)}
      </div>
      <div className="text-foreground text-xs sm:text-sm">
        {REWARD_CHOICE_CATEGORY_LABELS[card.field]}
        {card.rarity && (
          <>
            {", "}
            <span className="font-semibold">
              {rarity ? rarityLabel[rarity] : `${card.rarity}-rank`}
            </span>
          </>
        )}
      </div>
      {card.includedRewards && (
        <ul className="max-h-48 w-full overflow-y-auto text-left text-xs sm:text-sm">
          {card.includedRewards.map((entry, index) => (
            <li key={`${index}:${entry}`} className="py-0.5">
              {entry}
            </li>
          ))}
        </ul>
      )}
      {card.description && (
        <div
          className={cn(
            "text-muted-foreground text-xs",
            !isSelected && "line-clamp-2 sm:line-clamp-3",
          )}
        >
          <LazyParsedHtml html={card.description} />
        </div>
      )}
      <div
        className={cn(
          "mt-auto rounded-[6px] px-[8px] py-[2px] text-xs sm:text-sm",
          isSelected ? "bg-ring text-card font-semibold" : "text-muted-foreground",
        )}
      >
        {card.unavailableReason ? (
          card.unavailableReason
        ) : isSelected ? (
          "Selected"
        ) : (
          <>
            Select<span className="hidden sm:inline"> this reward</span>
          </>
        )}
      </div>
    </button>
  );
};

const getAmountIcon = (field: string): LucideIcon => {
  if (field === "reward_war_damage") return Swords;
  if (field === "reward_war_healing") return Shield;
  if (field === "reward_skillpoints") return Star;
  if (field.endsWith("experience") || field === "reward_exp") return TrendingUp;
  if (field === "reward_reputation" || field === "reward_prestige") return Sparkles;
  return Coins;
};

/**
 * Requests the reward-choice modal to open, also for offers the player dismissed earlier in
 * this session (e.g. from the logbook button, or after a completion was refused because an
 * offer is still waiting).
 */
const rewardChoiceOpenAtom = atom<boolean>(false);

/** Opens the reward-choice modal and refreshes the waiting offers. */
export const useOpenRewardChoice = () => {
  const utils = api.useUtils();
  const setOpen = useSetAtom(rewardChoiceOpenAtom);
  return async () => {
    await refreshQuestView(utils.quests.getPendingRewardChoices);
    setOpen(true);
  };
};
