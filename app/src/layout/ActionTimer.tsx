import { useAtomValue } from "jotai";
import { useLayoutEffect, useState } from "react";
import { Progress } from "@/components/ui/progress";
import { usePageActive } from "@/hooks/usePageActive";
import Loader from "@/layout/Loader";
import {
  actionPointsAfterAction,
  availableUserActions,
  calcActiveUser,
} from "@/libs/combat/actions";
import { isDefendedWhileAway } from "@/libs/combat/awayTakeover";
import { AWAY_TAKEOVER_SECONDS } from "@/libs/combat/constants";
import { areBattleAllies } from "@/libs/combat/participants";
import { isActorPuppeted } from "@/libs/combat/puppet";
import { getTurnControl } from "@/libs/combat/turn";
import type { CombatAction, ReturnedBattle } from "@/libs/combat/types";
import { clamp } from "@/utils/math";
import { combatPendingActionAtom, useUserInfo } from "@/utils/UserContext";

interface ActionTimerProps {
  action?: CombatAction | undefined;
  user: { userId: string | undefined; actionPoints: number };
  sessionUserId?: string;
  battle: ReturnedBattle;
  isPending: boolean;
  isFinished: boolean;
  options?: React.ReactNode;
  world?: boolean;
}

/** Shows turn timing, projected AP and layout controls within the available width. */
const ActionTimer: React.FC<ActionTimerProps> = (props) => {
  // Destructure props
  const { action, user, sessionUserId, battle, isPending, isFinished } = props;

  // Data from the DB
  const { timeDiff } = useUserInfo();
  const isPageActive = usePageActive();
  const pendingAction = useAtomValue(combatPendingActionAtom);
  // The submitted action reserves its AP until the response settles the real value.
  const reserved =
    isPending && pendingAction?.battleId === battle.id ? pendingAction : undefined;

  // State
  const [state, setState] = useState<{
    label: string;
    canAct: boolean;
    waiting: boolean;
  }>({
    label: "",
    canAct: false,
    waiting: false,
  });

  // Derived values
  const { availableActionPoints: actionNow } = user.userId
    ? actionPointsAfterAction(
        {
          userId: user.userId,
          updatedAt: battle.updatedAt,
          actionPoints: user.actionPoints,
        },
        battle,
      )
    : { availableActionPoints: 0 };
  const cost = reserved?.cost ?? action?.actionCostPerc ?? 0;
  const actionAfter = actionNow - cost;
  const clampedActionNow = clamp(actionNow, 0, 100);
  const clampedActionAfter = clamp(actionAfter, 0, 100);
  const isProjectedNegative = actionAfter < 0;
  const spentStart = Math.max(0, Math.min(clampedActionAfter, clampedActionNow));
  const spentWidth = Math.max(0, clampedActionNow - Math.max(0, clampedActionAfter));

  // Precompute actions for this user; the compiler reuses them until the battle changes.
  const precomputedActions = availableUserActions(battle, user.userId);

  // Active updating of this component
  useLayoutEffect(() => {
    const nextTimerState = () => {
      // A drill can finish while both fighters are alive and the opponent still has time.
      if (isFinished) return { label: "Finished!", canAct: false, waiting: false };
      const {
        actor,
        changedActor,
        mseconds,
        secondsLeft: left,
        isUntimedTurn,
      } = calcActiveUser(battle, user.userId, timeDiff, {
        precomputedUserId: user.userId,
        precomputedActions,
      });
      const viewerId = sessionUserId ?? user.userId;
      const { isUserTurn, isAITurn } = getTurnControl(actor, viewerId ?? "", battle);
      const canAct = !!viewerId && actor.userId === user.userId && isUserTurn;
      const waiting = !canAct;
      if (mseconds >= 0) {
        const self = battle.usersState.find((u) => u.userId === viewerId);
        const actorPuppeted = isActorPuppeted(battle, actor.userId);
        const inform = !waiting
          ? actorPuppeted && actor.userId !== viewerId
            ? "Puppet"
            : "You"
          : actorPuppeted && actor.userId === viewerId
            ? "Puppeted"
            : actor.userId === viewerId && actor.isAwayTakeover
              ? "Your AI"
              : self && areBattleAllies(actor, self)
                ? "Ally"
                : "Opponent";
        let info =
          isUntimedTurn && !isAITurn
            ? `${inform}: no time limit`
            : left > 0
              ? `${inform}: ${formatSecondsLeft(left)}s`
              : isAITurn
                ? "AI turn"
                : "Finished!";
        if (
          canAct &&
          actor.userId === viewerId &&
          !changedActor &&
          !isUntimedTurn &&
          left > 0 &&
          isDefendedWhileAway(battle, actor)
        ) {
          const untilAI = AWAY_TAKEOVER_SECONDS - mseconds / 1000;
          info += untilAI > 0 ? ` · AI in ${formatSecondsLeft(untilAI)}s` : " · AI due";
        }
        return { label: info, canAct, waiting };
      }
      return { label: "Lobby", canAct, waiting };
    };

    // Returning the previous state skips the commit while the label is unchanged.
    const updateState = () => {
      const next = nextTimerState();
      setState((prev) =>
        prev.label === next.label &&
        prev.canAct === next.canAct &&
        prev.waiting === next.waiting
          ? prev
          : next,
      );
    };

    updateState();
    if (isFinished || !isPageActive) return;
    const interval = setInterval(updateState, 100);
    return () => clearInterval(interval);
  }, [
    isPending,
    isFinished,
    battle,
    user,
    sessionUserId,
    timeDiff,
    precomputedActions,
    isPageActive,
  ]);

  const compactLabel = state.label.includes(" · AI")
    ? state.label.replace("You: ", "")
    : state.label.replace("Opponent:", "Opp:");

  return (
    <div className="@container/timer grow pb-1">
      <div className="relative w-full overflow-hidden rounded-lg border bg-slate-700/70 shadow-lg backdrop-blur-sm">
        <div className="flex flex-row">
          {/* Round & action bar */}
          <div className="flex min-w-0 grow flex-col px-2 py-1 @min-[400px]/timer:px-4">
            <div className="flex flex-wrap items-center gap-3 font-semibold text-[11px] text-slate-200 uppercase tracking-wide">
              <div className="flex w-full items-center gap-1 whitespace-nowrap @min-[400px]/timer:gap-3">
                {/* Compact labels leave room for both controls in narrow timers. */}
                <span data-round title={`Round ${battle.round}`}>
                  <span className="hidden @min-[400px]/timer:inline">Round </span>
                  <span className="@min-[400px]/timer:hidden">R</span>
                  {battle.round}
                </span>
                <div className="grow"></div>
                <div
                  className={`flex min-w-0 items-center gap-2 rounded-full px-2 pt-1 text-[11px] @min-[400px]/timer:px-3 ${state.waiting ? "bg-amber-500/10 text-amber-200" : "bg-emerald-500/10 text-emerald-200"}`}
                >
                  <span
                    className={`h-2 w-2 rounded-full ${state.waiting ? "bg-amber-300" : "bg-emerald-300"}`}
                  />
                  <span
                    title={state.label}
                    className={`font-semibold whitespace-normal ${state.label ? "" : "invisible"}`}
                  >
                    {compactLabel !== state.label ? (
                      <>
                        <span className="@min-[400px]/timer:hidden">
                          {compactLabel}
                        </span>
                        <span className="hidden @min-[400px]/timer:inline">
                          {state.label}
                        </span>
                      </>
                    ) : (
                      state.label || "..."
                    )}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <div className="relative min-w-0 flex-1">
                <Progress
                  value={clampedActionNow}
                  className={`h-6 rounded-full border border-slate-700/60 bg-slate-900/60 shadow-inner ring-1 ring-black/10 ${state.canAct ? "" : "opacity-60"}`}
                  indicatorClassName={
                    state.canAct
                      ? "bg-gradient-to-r from-emerald-400/80 via-emerald-500/90 to-emerald-600/80"
                      : "bg-gradient-to-r from-slate-600/70 via-slate-500/70 to-slate-600/80"
                  }
                />
                {spentWidth > 0 && (
                  <div
                    data-testid={reserved ? "reserved-ap" : undefined}
                    className={`pointer-events-none absolute inset-y-0 right-0 z-10 ${reserved ? "animate-pulse bg-amber-200/60" : "bg-white/35"} ${spentStart <= 0 && spentWidth >= 100 ? "rounded-r-full rounded-l-full" : spentStart <= 0 ? "rounded-l-full" : spentStart + spentWidth >= 100 ? "rounded-r-full" : ""}
                    `}
                    style={{ left: `${spentStart}%`, width: `${spentWidth}%` }}
                  />
                )}
                <div className="pointer-events-none absolute inset-0 z-30 flex items-center justify-center font-bold text-white text-xs drop-shadow-sm">
                  {`${Math.max(actionNow, 0).toFixed(1)}% AP`}
                </div>
              </div>
            </div>
          </div>
          {(!props.world || cost > 0) && (
            <div className="flex flex-col items-center gap-1 pt-1 pr-1 @min-[400px]/timer:pr-2">
              <span className="flex w-full items-center gap-1 rounded-full bg-slate-800/70 px-2 font-semibold @min-[400px]/timer:px-2.5">
                <span className="text-[11px] tracking-wide text-slate-400 uppercase">
                  Cost
                </span>
                <div className="grow"></div>
                <span className={isProjectedNegative ? "text-red-300" : "text-sky-200"}>
                  {cost ? `${cost.toFixed(1)}%` : "N/A"}
                </span>
              </span>
              <span className="flex w-full items-center gap-1 rounded-full bg-slate-800/70 px-2 font-semibold @min-[400px]/timer:px-2.5">
                <span className="text-[11px] tracking-wide text-slate-400 uppercase">
                  After
                </span>
                <div className="grow"></div>
                <span
                  className={isProjectedNegative ? "text-red-300" : "text-emerald-200"}
                >
                  {cost ? `${Math.max(actionAfter, 0).toFixed(1)}%` : "N/A"}
                </span>
              </span>
            </div>
          )}
          {props?.options && (
            // Layout controls stay reachable while an action response is pending.
            <div className="relative z-10 flex shrink-0 items-center justify-center gap-2 pt-1 pr-2">
              {props.options}
            </div>
          )}
        </div>

        {!user && (
          <div className="absolute inset-0 flex items-center justify-center bg-slate-950/10 backdrop-blur-sm">
            <Loader noPadding={true} />
          </div>
        )}
      </div>
    </div>
  );
};

const ACTION_TIMER_PRECISE_SECONDS = 10;

/** Whole seconds keep the label steady; tenths appear only for the final seconds. */
export const formatSecondsLeft = (secondsLeft: number) =>
  secondsLeft > ACTION_TIMER_PRECISE_SECONDS
    ? String(Math.ceil(secondsLeft))
    : secondsLeft.toFixed(1);

export default ActionTimer;
