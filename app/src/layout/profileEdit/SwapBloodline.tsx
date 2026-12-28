"use client";

import { min } from "date-fns";
import { Clock, Coins, Gem, History } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { api } from "@/app/_trpc/client";
import { Input } from "@/components/ui/input";
import {
  BLOODLINE_SWAP_COOLDOWN_HOURS,
  BLOODLINE_SWAP_FREE_DAYS,
  COST_SWAP_BLOODLINE,
  DIAMOND_BLOODLINE_RANKS,
  type LetterRank,
} from "@/drizzle/constants";
import type { Bloodline } from "@/drizzle/schema";
import { useBloodlineSwapInfo } from "@/hooks/useBloodlineReward";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { ActionSelector } from "@/layout/CombatActions";
import Countdown from "@/layout/Countdown";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import Link from "@/layout/Link";
import Loader from "@/layout/Loader";
import { QueryError } from "@/layout/QueryError";
import { RepPurchaseConfirmModal } from "@/layout/RepPurchaseConfirmModal";
import {
  type DiamondSwapExclusion,
  describeBloodlineSwapCost,
  getDiamondRestoreBloodlineId,
  getDiamondSwapExclusion,
  getFreeBloodlineSwaps,
  groupBloodlinesByRank,
  hasDiamondBloodlineSwaps,
} from "@/libs/bloodline";
import { cn } from "@/libs/shadui";
import { canChangeContent, getContentRole } from "@/utils/permissions";
import { addDays, getTimeLeftStr } from "@/utils/time";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

/**
 * Bloodline tiles fill the width the list actually gets: as many columns as fit, never
 * narrower than the longest word in a name (`--bloodline-word`), so labels wrap only at
 * spaces. `--bloodline-tile` is the smallest tile, larger in wide containers.
 */
const TILE_SIZE = "[--bloodline-tile:5rem] @2xl:[--bloodline-tile:6.5rem]";
const TILE_MIN = "max(var(--bloodline-tile),var(--bloodline-word))";
// Spelled out in full so Tailwind finds the class; keep it in step with TILE_MIN.
const BLOODLINE_GRID = `grid grid-cols-[repeat(auto-fill,minmax(max(var(--bloodline-tile),var(--bloodline-word)),1fr))] ${TILE_SIZE}`;
// The same columns, but empty ones collapse so a group's few tiles fill its width.
const PACKED_GRID = `grid grid-cols-[repeat(auto-fit,minmax(max(var(--bloodline-tile),var(--bloodline-word)),1fr))] ${TILE_SIZE}`;

const DIAMOND_RANK_RANGE = `${DIAMOND_BLOODLINE_RANKS.at(0)}–${DIAMOND_BLOODLINE_RANKS.at(-1)}`;

/**
 * Why a D–A history group is outside Diamond swaps. H and S rank need no note: the section
 * heading and text already say Diamond never reaches them.
 */
const EXCLUSION_LABEL: Record<Exclude<DiamondSwapExclusion, "rank">, string> = {
  unreleased: "unreleased",
  village: "another village's bloodline",
};

/**
 * Swap bloodline: owned bloodlines for everyone, plus any D–A bloodline for Diamond
 * supporters, reverted when Diamond support ends. For Diamond supporters the history
 * section lists only what Diamond cannot reach (H and S rank, unreleased, other villages),
 * so the free Diamond picks and the paid history swaps never share a grid.
 */
export const SwapBloodline: React.FC = () => {
  const actionFeedback = useMutationFeedback();
  // State
  const {
    data: userData,
    timeDiff,
    prepareUserUpdate,
    updateUser,
  } = useRequiredUserDataSelector((u) => ({
    reputationPoints: u.reputationPoints,
    staffAccount: u.staffAccount,
    federalStatus: u.federalStatus,
    bloodlineId: u.bloodlineId,
    diamondBloodlineActive: u.diamondBloodlineActive,
    preDiamondBloodlineId: u.preDiamondBloodlineId,
    villageId: u.villageId,
    role: u.role,
    playsAsPlayer: u.playsAsPlayer,
  }));
  const [bloodline, setBloodline] = useState<Bloodline | undefined>(undefined);
  const [isOpen, setIsOpen] = useState<boolean>(false);
  const [diamondLine, setDiamondLine] = useState<Bloodline | undefined>(undefined);
  const [isDiamondOpen, setIsDiamondOpen] = useState<boolean>(false);
  const [diamondSearch, setDiamondSearch] = useState("");
  const utils = api.useUtils();
  const isDiamond = !!userData && hasDiamondBloodlineSwaps(userData);

  // Quest rewards can add history while the player is away.
  const history = api.bloodline.getUserHistoricBloodlines.useQuery(undefined, {
    refetchOnMount: "always",
  });
  const { data: bloodlines } = history;
  const { swapInfo: quote, query: pricing } = useBloodlineSwapInfo();
  // Wait for any refresh to settle before offering a purchase.
  const swapInfo = pricing.fetchStatus === "idle" ? quote : undefined;
  const { data: diamondLines, isPending: isLoadingDiamondLines } =
    api.bloodline.getDiamondSwapBloodlines.useQuery(undefined, {
      enabled: isDiamond,
    });

  useEffect(() => {
    // A new quote must not reopen an earlier confirmation.
    if (!swapInfo) setIsOpen(false);
  }, [swapInfo]);

  // Mutations
  const { mutate: swap, isPending: isSwapping } =
    api.bloodline.swapBloodline.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _input, revision) => {
        actionFeedback.report(data);
        await Promise.all([
          updateUser(data, { revision }),
          utils.bloodline.getSwapInfo.invalidate(),
          utils.bloodright.get.invalidate(),
        ]);
      },
      onSettled: () => {
        setIsOpen(false);
      },
    });
  const { mutate: diamondSwap, isPending: isDiamondSwapping } =
    api.bloodline.swapDiamondBloodline.useMutation({
      onMutate: prepareUserUpdate,
      onSuccess: async (data, _input, revision) => {
        actionFeedback.report(data);
        // A Diamond pick can restart the cooldown while the first quote is in flight.
        const swapStatus = utils.bloodline.getSwapInfo;
        await Promise.all([
          updateUser(data, { revision }),
          swapStatus.cancel().then(() => swapStatus.invalidate()),
          utils.bloodright.get.invalidate(),
        ]);
      },
      onSettled: () => {
        setIsDiamondOpen(false);
        setDiamondLine(undefined);
      },
    });

  // Only show if we have userData
  if (!userData) {
    return <Loader explanation="Loading profile page..." />;
  }

  // Derived data
  const freeSwapResetTime =
    swapInfo &&
    !swapInfo.isFree &&
    getFreeBloodlineSwaps(swapInfo.federalStatus) > 0 &&
    swapInfo.recentSwaps.length > 0
      ? addDays(
          min(swapInfo.recentSwaps.map((swap) => swap.createdAt)),
          BLOODLINE_SWAP_FREE_DAYS,
        )
      : null;
  // Match ActionSelector visibility so group counts and empty states describe its tiles.
  const visibleHistory = bloodlines?.filter(
    (line) => !line.hidden || canChangeContent(getContentRole(userData)),
  );
  const hasAvailableSwaps = visibleHistory && visibleHistory.length > 0;
  const isDisabled = !hasAvailableSwaps;
  // The bloodline a Diamond supporter returns to when Diamond support ends.
  const restoreId =
    bloodlines &&
    getDiamondRestoreBloodlineId(
      userData,
      bloodlines.map((line) => line.id),
    );
  const restoreName = !bloodlines
    ? "your previous bloodline"
    : restoreId
      ? (bloodlines?.find((line) => line.id === restoreId)?.name ??
        diamondLines?.find((line) => line.id === restoreId)?.name ??
        "your previous bloodline")
      : "no bloodline";
  const search = diamondSearch.trim().toLowerCase();
  const tileStyle = longestWordStyle([
    ...(visibleHistory ?? []),
    ...(diamondLines ?? []),
  ]);
  const visibleDiamondLines = diamondLines?.filter(
    (line) =>
      line.id !== userData.bloodlineId &&
      (!search || line.name.toLowerCase().includes(search)),
  );
  // History swaps: the current bloodline cannot be swapped to. Diamond supporters see only
  // the bloodlines Diamond cannot reach here; the rest are free in the Diamond list.
  const swappableHistory =
    visibleHistory?.filter((line) => line.id !== userData.bloodlineId) ?? [];
  const historyLines = isDiamond
    ? swappableHistory.filter((line) => getDiamondSwapExclusion(line, userData))
    : swappableHistory;
  const historyInDiamond = swappableHistory.length - historyLines.length;
  const isHistoryReady =
    history.isSuccess &&
    history.fetchStatus === "idle" &&
    (historyLines.length === 0 || !!swapInfo);
  const availableNow = <span data-available>Available now</span>;
  const exclusionNote = (rank: LetterRank) => {
    if (!isDiamond) return undefined;
    const reasons = new Set(
      historyLines
        .filter((line) => line.rank === rank)
        .map((line) => getDiamondSwapExclusion(line, userData))
        .filter(
          (reason): reason is keyof typeof EXCLUSION_LABEL =>
            reason === "unreleased" || reason === "village",
        ),
    );
    return (
      [...reasons].map((reason) => EXCLUSION_LABEL[reason]).join(", ") || undefined
    );
  };

  // Show component
  return (
    <div className="@container mt-2 space-y-2" style={tileStyle}>
      {!isOpen && !isDiamondOpen && actionFeedback.feedback && (
        <FeedbackAlert feedback={actionFeedback.feedback} />
      )}
      {isDiamond && (
        <section
          aria-labelledby="diamond-bloodline-swaps"
          className="space-y-3 rounded-lg border border-cyan-500/60 bg-cyan-50/60 p-3 dark:bg-cyan-950/20"
        >
          <h3
            id="diamond-bloodline-swaps"
            className="flex items-center gap-2 font-semibold"
          >
            <Gem className="h-5 w-5 text-cyan-600 dark:text-cyan-400" />
            Diamond bloodlines
          </h3>
          <p className="text-muted-foreground text-sm">
            Switch to any released {DIAMOND_BLOODLINE_RANKS.join(", ")} rank bloodline
            available to your village for free, as often as you like, while your Diamond
            support is active. These bloodlines are not added to your history, and when
            Diamond support ends you return to{" "}
            <span className="font-semibold text-foreground">{restoreName}</span>.
          </p>
          <Input
            aria-label="Search Diamond bloodlines"
            placeholder="Search bloodlines"
            value={diamondSearch}
            onChange={(e) => setDiamondSearch(e.target.value)}
          />
          {isLoadingDiamondLines && <Loader explanation="Loading bloodlines" />}
          {visibleDiamondLines && (
            <RankGroups
              groups={groupBloodlinesByRank(visibleDiamondLines)}
              selectedId={diamondLine?.id}
              onSelect={(line) => {
                setDiamondLine(line);
                setIsDiamondOpen(!!line);
              }}
            />
          )}
          {visibleDiamondLines?.length === 0 && (
            <p className="text-sm">
              {search
                ? "No bloodlines match your search."
                : "No other bloodlines are available to your village."}
            </p>
          )}
        </section>
      )}
      <section
        aria-labelledby="history-bloodline-swaps"
        className={cn(
          "space-y-3 rounded-lg border p-3",
          isDiamond && "border-amber-500/60 bg-amber-50/60 dark:bg-amber-950/20",
        )}
      >
        <h3
          id="history-bloodline-swaps"
          className="flex items-center gap-2 font-semibold"
        >
          <History
            className={cn("h-5 w-5", isDiamond && "text-amber-600 dark:text-amber-400")}
          />
          {isDiamond
            ? "Outside Diamond: your bloodline history"
            : "Your bloodline history"}
        </h3>
        <p className="text-muted-foreground text-sm">
          {isDiamond &&
            `Diamond swaps only reach released ${DIAMOND_RANK_RANGE} rank bloodlines open to your village, so H and S rank bloodlines are never in the list above. `}
          After you change your bloodline, you must wait {BLOODLINE_SWAP_COOLDOWN_HOURS}{" "}
          hours to equip one from your history.
        </p>
        {isHistoryReady && historyLines.length > 0 && swapInfo && (
          <dl
            aria-label="Your next history swap"
            className="grid grid-cols-[repeat(auto-fit,minmax(14rem,1fr))] gap-2 text-sm"
          >
            <div
              className={cn(
                "flex items-center gap-2 rounded-md border px-3 py-2",
                "border-amber-500/60 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300",
                "has-[[data-available]]:border-emerald-500/60 has-[[data-available]]:bg-emerald-50 has-[[data-available]]:text-emerald-700",
                "dark:has-[[data-available]]:bg-emerald-950/30 dark:has-[[data-available]]:text-emerald-300",
              )}
            >
              <Clock className="h-4 w-4 shrink-0" aria-hidden />
              <dt className="text-muted-foreground">Next swap</dt>
              <dd className="ml-auto text-right font-semibold">
                {swapInfo.availableAt ? (
                  <Countdown
                    targetDate={swapInfo.availableAt}
                    timeDiff={timeDiff}
                    format={(ms) => `in ${getTimeLeftStr(ms)}`}
                    onEndShow={availableNow}
                  />
                ) : (
                  availableNow
                )}
              </dd>
            </div>
            <div className="flex items-center gap-2 rounded-md border px-3 py-2">
              <Coins className="h-4 w-4 shrink-0" aria-hidden />
              <dt className="text-muted-foreground">Current cost</dt>
              <dd className="ml-auto text-right font-semibold first-letter:uppercase">
                {describeBloodlineSwapCost(swapInfo)}
              </dd>
            </div>
          </dl>
        )}
        {freeSwapResetTime && (
          <div className="rounded-lg bg-slate-100 p-3 text-center dark:bg-slate-800">
            <p className="text-muted-foreground text-sm">
              You have used your free bloodline swap. You must wait for the{" "}
              {BLOODLINE_SWAP_FREE_DAYS}-day reset or pay reputation points.
            </p>
            <p className="font-semibold">
              <Countdown
                targetDate={freeSwapResetTime}
                timeDiff={timeDiff}
                format={(ms) => `Free swap resets in ${getTimeLeftStr(ms)}`}
                onEndShow="Free swap reset"
                onFinish={() => void utils.bloodline.getSwapInfo.invalidate()}
              />
            </p>
          </div>
        )}
        {!isHistoryReady &&
          (history.isPaused || pricing.isPaused ? (
            <p role="status">Reconnect to check your bloodline swaps.</p>
          ) : history.isError || pricing.isError ? (
            <QueryError
              message="Unable to load your bloodline swaps."
              retryVariant="outline"
              isRetrying={history.isFetching || pricing.isFetching}
              onRetry={() => {
                if (history.isError) void history.refetch();
                if (pricing.isError) void pricing.refetch();
              }}
            />
          ) : (
            <Loader explanation="Loading bloodlines" />
          ))}
        {isHistoryReady && historyLines.length > 0 && (
          <RankGroups
            groups={groupBloodlinesByRank(historyLines)}
            selectedId={isOpen ? bloodline?.id : undefined}
            packed={isDiamond}
            note={exclusionNote}
            onSelect={(line) => {
              setBloodline(line);
              setIsOpen(!!line);
            }}
          />
        )}
        {isHistoryReady && isDiamond && historyInDiamond > 0 && (
          <p className="text-sm">
            {historyLines.length > 0 ? "The other " : "All "}
            {historyInDiamond === 1
              ? "bloodline you own is"
              : `${historyInDiamond} bloodlines you own are`}{" "}
            in the Diamond list above, where swapping to them is free.
          </p>
        )}
        {isHistoryReady && !isDisabled && swappableHistory.length === 0 && (
          <p className="text-sm">
            Your current bloodline is the only one in your history.
          </p>
        )}
        {isHistoryReady && isDisabled && (
          <p className="text-sm">
            {isDiamond
              ? "No bloodlines in your history yet."
              : "You do not have any bloodlines available to swap to."}{" "}
            Go{" "}
            <Link className="font-bold" href="/travel">
              travel
            </Link>{" "}
            to the wake island location, and get bloodlines in the science building to
            build your history.
          </p>
        )}
      </section>
      {swapInfo && (
        <RepPurchaseConfirmModal
          feedback={actionFeedback.feedback}
          item={bloodline}
          cost={COST_SWAP_BLOODLINE}
          reputationPoints={userData.reputationPoints}
          verb="Swap"
          isFree={swapInfo.isFree}
          isPending={isSwapping}
          isOpen={isOpen}
          setIsOpen={setIsOpen}
          onBuy={(item) => swap({ bloodlineId: item.id })}
        />
      )}
      <RepPurchaseConfirmModal
        feedback={actionFeedback.feedback}
        item={diamondLine}
        cost={0}
        reputationPoints={userData.reputationPoints}
        verb="Swap"
        isFree={true}
        isPending={isDiamondSwapping}
        pendingLabel="Swapping"
        isOpen={isDiamondOpen}
        setIsOpen={setIsDiamondOpen}
        note={
          bloodlines?.some((line) => line.id === diamondLine?.id)
            ? "You own this bloodline, so you keep it when Diamond support ends."
            : `This bloodline is not added to your history and is replaced by ${restoreName} when Diamond support ends.`
        }
        onBuy={(item) => diamondSwap({ bloodlineId: item.id })}
      />
    </div>
  );
};

/**
 * Rank groups of bloodline tiles. Short groups share a row when they fit side by side; a
 * group may carry a note after its heading, such as why Diamond cannot reach it.
 */
const RankGroups: React.FC<{
  groups: { rank: LetterRank; lines: Bloodline[] }[];
  selectedId: string | undefined;
  packed?: boolean;
  note?: (rank: LetterRank) => string | undefined;
  onSelect: (line: Bloodline | undefined) => void;
}> = ({ groups, selectedId, packed = false, note, onSelect }) => (
  <div className={cn("flex flex-wrap gap-x-4 gap-y-3 text-xs", TILE_SIZE)}>
    {groups.map(({ rank, lines }) => {
      const groupNote = note?.(rank);
      return (
        <div
          key={rank}
          className="max-w-full min-w-0"
          style={rankGroupStyle(lines.length, packed)}
        >
          <p className="mb-1 font-semibold text-sm">
            {rank} rank{" "}
            <span className="font-normal text-muted-foreground">({lines.length})</span>
            {groupNote && (
              <span className="font-normal text-amber-700 text-xs dark:text-amber-400">
                {" "}
                · {groupNote}
              </span>
            )}
          </p>
          <ActionSelector
            items={lines}
            gridClassNameOverwrite={packed ? PACKED_GRID : BLOODLINE_GRID}
            showBgColor={false}
            showLabels={true}
            selectedId={selectedId}
            onClick={(id) =>
              onSelect(
                id === selectedId ? undefined : lines.find((line) => line.id === id),
              )
            }
          />
        </div>
      );
    })}
  </div>
);

/** The longest word across the names as `--bloodline-word`, in `ch` of the tile labels. */
const longestWordStyle = (lines: readonly { name: string }[]) => {
  const longest = Math.max(
    0,
    ...lines.flatMap((line) => line.name.split(/\s+/).map((word) => word.length)),
  );
  return { "--bloodline-word": `${longest}ch` } as React.CSSProperties;
};

/**
 * A rank group asks for room for all its tiles and grows in proportion to them, so short
 * ranks share a row when they fit side by side instead of leaving it half empty. Packed
 * groups (the short history) fill their width with their few tiles, but grow at most a
 * third past the smallest tile, so a lone tile never turns huge.
 */
const rankGroupStyle = (count: number, packed: boolean): React.CSSProperties => ({
  flex: `${count} 1 calc(${count} * (${TILE_MIN} + 0.25rem))`,
  ...(packed && {
    maxWidth: `min(100%, calc(${count} * (1.35 * ${TILE_MIN} + 0.25rem)))`,
  }),
});
