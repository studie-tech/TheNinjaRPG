import { ChevronsDown, Moon } from "lucide-react";
import type React from "react";
import { useEffect, useId, useMemo, useState, useSyncExternalStore } from "react";
import { api } from "@/app/_trpc/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { BATTLE_LOG_DEFAULT_LIMIT, BATTLE_LOG_FULL_LIMIT } from "@/drizzle/constants";
import type { BattleLogEntry } from "@/drizzle/schema";
import { useLocalStorage } from "@/hooks/localstorage";
import { CombatLogDescription, CombatLogEffect } from "@/layout/combatLogText";
import ElementImage from "@/layout/ElementImage";
import Loader from "@/layout/Loader";
import type { ActionEffect, CombatResult } from "@/libs/combat/types";
import { cn } from "@/libs/shadui";
import { groupBy } from "@/utils/grouping";
import { getUserFederalStatus, hasGoldPerks } from "@/utils/paypal";
import { canViewFullBattleLog } from "@/utils/permissions";
import { useRequiredUserDataSelector } from "@/utils/UserContext";

interface CombatHistoryProps {
  defaultDark?: boolean;
  battleId: string;
  battleVersion?: number;
  battleRound?: number;
  results?: CombatResult | null;
  /** Saved views supply already-loaded actions without another read. */
  entries?: CombatHistoryEntry[];
  /** Keep a loaded recording prefix visible while a saved-text fallback is fetched. */
  fallbackEntries?: CombatHistoryEntry[];
}

type CombatHistoryEntry = Pick<
  BattleLogEntry,
  "id" | "battleVersion" | "battleRound" | "description" | "appliedEffects"
> & { createdAt?: Date };

const CombatHistory: React.FC<CombatHistoryProps> = (props) => {
  // State
  const {
    battleId,
    battleVersion,
    battleRound,
    results,
    entries: suppliedEntries,
    fallbackEntries,
  } = props;
  const [prefersDarkLog, setIsDarkLog] = useLocalStorage(
    "combatLogDarkMode",
    props.defaultDark ?? false,
  );
  // Match the server surface during hydration, then apply the stored preference.
  const isHydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const isDarkLog = isHydrated && prefersDarkLog;
  const themeToggleId = useId();
  const { data: userData } = useRequiredUserDataSelector((u) => ({
    role: u.role,
    staffAccount: u.staffAccount,
    federalStatus: u.federalStatus,
    showBattleDescription: u.showBattleDescription,
  }));
  const [roundChoices, setRoundChoices] = useState<{
    battleId: string;
    rounds: Record<number, boolean>;
  }>({ battleId, rounds: {} });
  useEffect(() => {
    setRoundChoices((choices) =>
      choices.battleId === battleId ? choices : { battleId, rounds: {} },
    );
  }, [battleId]);

  // Check if user can view full battle log (staff role or Gold-level federal status)
  const canViewFull = userData
    ? canViewFullBattleLog(userData.role) ||
      hasGoldPerks(getUserFederalStatus(userData))
    : false;

  // From database
  const {
    data: savedEntries,
    isFetching,
    isError,
    refetch,
  } = api.combat.getBattleEntries.useQuery(
    {
      battleId: battleId,
      refreshKey: battleVersion ?? 0,
      checkBattle: !!results,
      limit: canViewFull ? BATTLE_LOG_FULL_LIMIT : BATTLE_LOG_DEFAULT_LIMIT,
    },
    {
      enabled: suppliedEntries === undefined && !!battleId && !!userData,
      placeholderData: (previousData) => previousData,
      // Unversioned saved logs may predate the final insert. Live keys are seeded
      // from committed deltas and must keep their cache across layout/tab remounts.
      // Abort abandoned reads so reopening cannot reuse their incomplete response.
      refetchOnMount: battleVersion === undefined ? "always" : true,
      trpc: { abortOnUnmount: true },
    },
  );
  const allEntries = useMemo(() => {
    if (suppliedEntries) return suppliedEntries;
    if (!fallbackEntries) return savedEntries;
    const entries = new Map(
      [...fallbackEntries, ...(savedEntries ?? [])].map((entry) => [entry.id, entry]),
    );
    return [...entries.values()].sort((a, b) => b.battleVersion - a.battleVersion);
  }, [suppliedEntries, savedEntries, fallbackEntries]);
  const groups = allEntries && groupBy(allEntries, "battleRound");

  // Fill in missing entries
  let maxRound = 0;
  if (allEntries) maxRound = Math.max(...allEntries.map((e) => e.battleRound));
  if (battleRound) maxRound = battleRound;

  const placeholderRounds = new Set<number>();
  for (let i = 1; i < maxRound; i++) {
    if (!groups?.has(i)) {
      placeholderRounds.add(i);
      groups?.set(i, [
        {
          id: "0",
          description: "No information on what happened during this round.",
          createdAt: new Date(),
          battleVersion: 0,
          battleRound: i,
          appliedEffects: [],
        },
      ]);
    }
  }

  // Get keys of the groups map, and reverse sort them
  const sortedGroups =
    groups && new Map([...groups.entries()].sort((a, b) => b[0] - a[0]));

  // Create the history
  const history: React.ReactNode[] = [];

  sortedGroups?.forEach((entries, round) => {
    // Only explicit choices persist; the default follows the latest two rounds.
    const choice =
      roundChoices.battleId === battleId ? roundChoices.rounds[round] : undefined;
    const isOpen = choice ?? (round >= maxRound - 1 && round <= maxRound);
    const roundTime = placeholderRounds.has(round) ? undefined : entries[0]?.createdAt;
    const timeString = roundTime
      ? roundTime.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })
      : "";

    const roundHeader = (
      <button
        type="button"
        key={`header-${round}`}
        className={cn(
          "flex w-full cursor-pointer items-center gap-2 rounded-md px-1 py-1 hover:bg-slate-100 group-data-[theme=dark]/combat-log:hover:bg-slate-800",
          isOpen && "bg-slate-100 group-data-[theme=dark]/combat-log:bg-slate-800",
        )}
        onClick={() => {
          setRoundChoices((prev) => ({
            battleId,
            rounds: {
              ...(prev.battleId === battleId ? prev.rounds : {}),
              [round]: !isOpen,
            },
          }));
        }}
      >
        <div className="h-2 w-2 rounded-full bg-slate-600 group-data-[theme=dark]/combat-log:bg-slate-400" />
        <ChevronsDown
          className={cn(
            "h-4 w-4 text-slate-600 transition-transform group-data-[theme=dark]/combat-log:text-slate-300",
            !isOpen && "-rotate-90",
          )}
        />
        <span className="text-sm font-semibold">Round {round}</span>
        {timeString && (
          <span className="ml-auto text-xs text-slate-600 group-data-[theme=dark]/combat-log:text-slate-300">
            {timeString}
          </span>
        )}
      </button>
    );

    entries.sort((a, b) => b.battleVersion - a.battleVersion);
    const latestRoundBattleVersion = entries[0]?.battleVersion;

    history.push(
      <li key={`r-${round}`} className="relative pl-2">
        {roundHeader}
        <div className="flex flex-col gap-1">
          {isOpen &&
            entries.map((entry) => {
              const effects = entry.appliedEffects as ActionEffect[];
              const isNewUser =
                entry.description.includes(". It is now ") ||
                entry.description.includes("End Turn: ");
              const isLastEntry = entry.battleVersion === latestRoundBattleVersion;
              return (
                <div
                  key={`v-${entry.battleVersion}`}
                  className="py-1 pl-4 text-sm font-normal"
                >
                  {isNewUser && !isLastEntry ? (
                    <hr className="mt-0 mb-3 group-data-[theme=dark]/combat-log:border-slate-700" />
                  ) : null}
                  {userData?.showBattleDescription ? (
                    <p>
                      #{entry.battleVersion}:{" "}
                      <CombatLogDescription description={entry.description} />
                    </p>
                  ) : (
                    ""
                  )}
                  {effects?.map((effect, effectIdx) => {
                    const effectKey = `${entry.battleVersion}-${effectIdx}`;
                    const color =
                      LOG_EFFECT_TEXT_COLORS[effect.color] ??
                      "text-black group-data-[theme=dark]/combat-log:text-slate-100";
                    return (
                      <div
                        key={effectKey}
                        data-log-color={effect.color}
                        className={cn(color)}
                      >
                        - <CombatLogEffect text={effect.txt} />{" "}
                        <div className="flex flex-row items-center gap-1 pl-2">
                          {effect.types?.map((t, i) => (
                            <ElementImage
                              key={`${t}-${i}`}
                              element={t}
                              className="h-5 w-5"
                            />
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              );
            })}
        </div>
      </li>,
    );
  });

  // Show component
  return (
    <div
      data-combat-log
      data-theme={isDarkLog ? "dark" : "light"}
      className={cn(
        "group/combat-log relative flex min-h-10 flex-col overflow-auto rounded-lg border pt-2",
        isDarkLog
          ? "border-slate-700 bg-slate-950 text-slate-100"
          : "bg-white text-black",
      )}
    >
      <div
        className="absolute right-1 bottom-1 z-10 flex items-center gap-2 rounded-md bg-inherit px-1 py-1 shadow-sm"
        title="Dark battle log"
      >
        <Moon aria-hidden="true" className="h-3 w-3" />
        <label htmlFor={themeToggleId} className="sr-only">
          Dark battle log
        </label>
        <Switch id={themeToggleId} checked={isDarkLog} onCheckedChange={setIsDarkLog} />
      </div>
      {suppliedEntries === undefined && isError && (
        <div role="alert" className="p-3 text-sm">
          Could not load the battle log.{" "}
          <Button onClick={() => void refetch()}>Retry</Button>
        </div>
      )}
      {suppliedEntries === undefined && isFetching && (
        <div className="absolute top-2 right-2">
          <Loader />
        </div>
      )}
      <ol className="w-full">{history}</ol>
    </div>
  );
};

export default CombatHistory;

/** Hydration changes once; preference updates are supplied by useLocalStorage. */
const subscribeToHydration = () => () => {};

/** Effect colors stay readable on each independently selected log surface. */
const LOG_EFFECT_TEXT_COLORS: Record<ActionEffect["color"], string> = {
  red: "text-red-700 group-data-[theme=dark]/combat-log:text-red-400",
  green: "text-green-700 group-data-[theme=dark]/combat-log:text-green-400",
  blue: "text-blue-700 group-data-[theme=dark]/combat-log:text-blue-400",
  yellow: "text-yellow-800 group-data-[theme=dark]/combat-log:text-yellow-300",
  purple: "text-purple-700 group-data-[theme=dark]/combat-log:text-purple-400",
  orange: "text-orange-500 group-data-[theme=dark]/combat-log:text-amber-500",
  pink: "text-pink-600",
  gray: "text-gray-600 group-data-[theme=dark]/combat-log:text-gray-300",
};
