import { ArrowRight, Play, Zap } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import type { BattleOutcome } from "@/drizzle/constants";
import AvatarImage from "@/layout/Avatar";
import { BattleOutcomeLabel } from "@/layout/BattleOutcomeLabel";
import { FighterEffectRow, FighterEffects } from "@/layout/FighterEffects";
import { actionPointsAfterAction } from "@/libs/combat/actions";
import { fighterEffects } from "@/libs/combat/fighterEffects";
import type { ReturnedBattle, ReturnedUserState } from "@/libs/combat/types";
import { getEffectiveCurPool, getEffectiveMaxPool } from "@/libs/combat/util";
import { cn } from "@/libs/shadui";

/** The presented frame supplies every pool, AP value and effect in these panels. */
export const ReplayFighters = ({
  battle,
  isFinished = false,
  compact = false,
  outcomes = {},
}: {
  battle: ReturnedBattle;
  isFinished?: boolean;
  compact?: boolean;
  outcomes?: ReplayFighterOutcomes;
}) => (
  // Compact fighter cards fit side by side at 288px; regular cards need 432px.
  <div
    className={cn(
      "grid grid-cols-1",
      compact ? "gap-2 @min-[24rem]:grid-cols-2" : "gap-3 @xl:grid-cols-2",
    )}
  >
    {battle.usersState
      .filter((user) => !user.hidden)
      .map((user) => (
        <FighterPanel
          key={user.userId}
          battle={battle}
          user={user}
          isFinished={isFinished}
          compact={compact}
          outcome={recordedOutcome(user, outcomes)}
        />
      ))}
  </div>
);

/** Pair one public fighter's status with delayed effects targeting that fighter. */
export const ReplayFighterDetails = ({
  battle,
  user,
  outcomes = {},
  isFinished,
}: {
  battle: ReturnedBattle;
  user: ReturnedUserState;
  outcomes?: ReplayFighterOutcomes;
  isFinished: boolean;
}) => (
  <section className="space-y-2" aria-label={`${user.username} status`}>
    <div className="flex flex-wrap items-center justify-between gap-1 text-xs">
      <ReplayAP battle={battle} user={user} />
      <RecordedResult user={user} outcome={recordedOutcome(user, outcomes)} />
    </div>
    <FighterEffects battle={battle} user={user} replay />
    <ReplayNextRound battle={battle} userId={user.userId} isFinished={isFinished} />
  </section>
);

function ReplayAP({
  user,
  battle,
}: {
  user: ReturnedUserState;
  battle: ReturnedBattle;
}) {
  const ap = actionPointsAfterAction(user, battle).availableActionPoints;
  return (
    <span
      className="flex shrink-0 items-center gap-1 text-xs tabular-nums"
      role="img"
      aria-label={`${user.username} available AP: ${number(ap)} AP`}
    >
      <Zap aria-hidden className="size-3 text-amber-500" />
      {number(ap)} AP
    </span>
  );
}

function RecordedResult({
  user,
  outcome,
}: {
  user: ReturnedUserState;
  outcome?: BattleOutcome | null;
}) {
  if (!outcome) return null;
  return (
    <span
      role="img"
      aria-label={`${user.username} final result: ${outcome}`}
      title="Recorded battle result"
      className="bg-background/70 flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5"
    >
      <span className="text-muted-foreground">Final:</span>
      <BattleOutcomeLabel outcome={outcome} />
    </span>
  );
}

/** Already-applied delayed effects are distinct from both active effects and future actions. */
export const ReplayNextRound = ({
  battle,
  userId,
  isFinished = false,
}: {
  battle: ReturnedBattle;
  userId?: string;
  isFinished?: boolean;
}) => {
  const pending = battle.usersState
    .filter((user) => !user.hidden && (userId === undefined || user.userId === userId))
    .flatMap((user) =>
      fighterEffects(battle.usersEffects, user.userId).pending.map((effect) => ({
        effect,
        user,
      })),
    );
  return (
    <section
      aria-label={
        userId
          ? `${battle.usersState.find((user) => user.userId === userId)?.username ?? "Fighter"} next round effects`
          : "Next round effects"
      }
      className="rounded-md border p-3"
    >
      <h3 className="mb-2 font-semibold">
        Next round{" "}
        <span className="text-muted-foreground text-xs font-normal">
          {isFinished ? "" : `Round ${battle.round + 1}`}
        </span>
      </h3>
      {isFinished ? (
        <p className="text-muted-foreground text-xs">The battle has ended.</p>
      ) : pending.length === 0 ? (
        <p className="text-muted-foreground text-xs">No scheduled effects.</p>
      ) : (
        <ul className="grid gap-2 @xl:grid-cols-2">
          {pending.map(({ effect, user }) => {
            const creator = battle.usersState.find(
              (row) => row.userId === effect.creatorId && !row.hidden,
            );
            return (
              <li
                key={effect.id}
                className={cn(
                  "min-w-0 rounded-md border-l-2 px-2 py-1",
                  replaySideClass(user.direction),
                )}
              >
                <div className="mb-1 flex items-center gap-1 text-xs">
                  <span className="truncate">{creator?.username ?? "Effect"}</span>
                  <ArrowRight
                    aria-hidden
                    className={cn(
                      "size-3 shrink-0",
                      user.direction === "left" ? "text-sky-500" : "text-rose-500",
                    )}
                  />
                  <span className="truncate font-semibold">{user.username}</span>
                </div>
                <FighterEffectRow effect={effect} battle={battle} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};

/** Keep each fighter's effect selection local while replay frames update its status. */
const FighterPanel = ({
  battle,
  user,
  isFinished,
  compact,
  outcome,
}: {
  battle: ReturnedBattle;
  user: ReturnedUserState;
  isFinished: boolean;
  compact: boolean;
  outcome?: BattleOutcome | null;
}) => {
  const health = Math.max(0, getEffectiveCurPool(user, "Health"));
  const max = getEffectiveMaxPool(user, battle.usersEffects, "Health");

  return (
    <section
      aria-label={`${user.username} status`}
      className={cn(
        "min-w-0 overflow-hidden rounded-md border border-t-4",
        compact ? "p-2" : "p-3",
        replaySideClass(user.direction),
      )}
    >
      <div className="mb-2 flex min-w-0 items-center gap-2">
        <div className="relative shrink-0">
          <AvatarImage
            href={user.avatar ?? null}
            alt={`${user.username} portrait`}
            size={48}
            className={cn(
              "m-0 rounded-md border-current",
              compact ? "size-8 w-8" : "size-12 w-12",
            )}
          />
          {/* The turn marker overlays the portrait so it cannot change header height. */}
          {!isFinished && battle.activeUserId === user.userId && (
            <span
              role="img"
              aria-label={`${user.username} current turn`}
              title="Current turn"
              className="bg-primary text-primary-foreground border-background absolute -right-1 -bottom-1 flex size-4 items-center justify-center rounded-full border"
            >
              <Play aria-hidden className="size-2.5 fill-current" />
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-1">
            <h3 className="truncate font-semibold" title={user.username}>
              {user.username}
            </h3>
            <ReplayAP user={user} battle={battle} />
          </div>
          <div className="text-xs tabular-nums">
            {Math.round(health).toLocaleString()} / {Math.round(max).toLocaleString()}{" "}
            HP
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs empty:hidden">
            <RecordedResult user={user} outcome={outcome} />
          </div>
        </div>
      </div>
      <Progress
        aria-label={`${user.username} health`}
        value={max > 0 ? (health / max) * 100 : 0}
        className="mb-3 h-2"
        indicatorClassName={user.direction === "left" ? "bg-sky-500" : "bg-rose-500"}
      />
      <FighterEffects battle={battle} user={user} replay />
    </section>
  );
};

/** Fighter colors carry across status, action ownership and scheduled-effect recipients. */
export const replaySideClass = (side: "left" | "right") =>
  side === "left"
    ? "border-sky-500/60 bg-sky-500/5"
    : "border-rose-500/60 bg-rose-500/5";

const number = (value: number) =>
  value.toLocaleString(undefined, { maximumFractionDigits: 1 });

const recordedOutcome = (user: ReturnedUserState, outcomes: ReplayFighterOutcomes) => {
  if (Object.hasOwn(outcomes, user.userId)) return outcomes[user.userId];
  if (user.isOriginal && !user.isSummon && Object.hasOwn(outcomes, user.controllerId))
    return outcomes[user.controllerId];
};

/** Recorded results are keyed by fighter identity, independently of replay position. */
export type ReplayFighterOutcomes = Readonly<
  Partial<Record<string, BattleOutcome | null>>
>;
