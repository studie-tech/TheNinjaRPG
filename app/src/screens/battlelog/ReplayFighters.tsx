import { ArrowRight, HeartPulse, Play, Shield, Swords, Zap } from "lucide-react";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { BattleOutcome } from "@/drizzle/constants";
import AvatarImage from "@/layout/Avatar";
import { BattleOutcomeLabel } from "@/layout/BattleOutcomeLabel";
import ElementImage from "@/layout/ElementImage";
import { VisualizeEffects } from "@/layout/VisualizeEffects";
import { actionPointsAfterAction } from "@/libs/combat/actions";
import { getEffectMagnitude } from "@/libs/combat/power";
import {
  replayDamageModifiers,
  replayEffectLabel,
  replayEffectScope,
  replayFighterEffects,
} from "@/libs/combat/replayView";
import type {
  ReturnedBattle,
  ReturnedUserState,
  UserEffect,
} from "@/libs/combat/types";
import {
  getEffectiveCurPool,
  getEffectiveMaxPool,
  isEffectEnabled,
} from "@/libs/combat/util";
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
  // Compact fullscreen cards fit side by side at 288px; regular cards need 432px.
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
  <div className="space-y-2">
    <FighterPanel
      battle={battle}
      user={user}
      compact={false}
      isFinished={isFinished}
      outcome={recordedOutcome(user, outcomes)}
    />
    <ReplayNextRound battle={battle} userId={user.userId} isFinished={isFinished} />
  </div>
);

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
      replayFighterEffects(battle, user.userId).pending.map((effect) => ({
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
                <EffectRow effect={effect} battle={battle} />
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
  const ap = actionPointsAfterAction(user, battle).availableActionPoints;
  const modifiers = replayDamageModifiers(battle, user.userId);
  const effects = replayFighterEffects(battle, user.userId);
  const effectViews = [
    ["active", "Active", effects.active],
    ["passive", "Passive", effects.passive],
  ] as const;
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
            <span
              className="flex shrink-0 items-center gap-1 text-xs tabular-nums"
              role="img"
              aria-label={`${user.username} available AP: ${number(ap)} AP`}
            >
              <Zap aria-hidden className="size-3 text-amber-500" />
              {number(ap)} AP
            </span>
          </div>
          <div className="text-xs tabular-nums">
            {Math.round(health).toLocaleString()} / {Math.round(max).toLocaleString()}{" "}
            HP
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-2 text-xs empty:hidden">
            {outcome && (
              <span
                role="img"
                aria-label={`${user.username} final result: ${outcome}`}
                title="Recorded battle result"
                className="bg-background/70 flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5"
              >
                <span className="text-muted-foreground">Final:</span>
                <BattleOutcomeLabel outcome={outcome} />
              </span>
            )}
          </div>
        </div>
      </div>
      <Progress
        aria-label={`${user.username} health`}
        value={max > 0 ? (health / max) * 100 : 0}
        className="mb-3 h-2"
        indicatorClassName={user.direction === "left" ? "bg-sky-500" : "bg-rose-500"}
      />
      <div
        className="mb-3 space-y-2"
        title="Active percentage points, including gear and keystones. Conditions appear in the effect rows. Damage applies each modifier stage separately."
      >
        <ModifierBar label="Deals" values={modifiers.deals} />
        <ModifierBar label="Takes" values={modifiers.takes} />
      </div>
      <Tabs defaultValue="active">
        <TabsList aria-label={`${user.username} effects`} className="grid grid-cols-2">
          {effectViews.map(([value, label, rows]) => {
            const count = rows.buffs.length + rows.debuffs.length + rows.other.length;
            return (
              <TabsTrigger
                key={value}
                value={value}
                className="min-h-[40px] px-1 text-xs"
                aria-label={`${label} effects (${count})`}
              >
                {label} ({count})
              </TabsTrigger>
            );
          })}
        </TabsList>
        {effectViews.map(([value, , group]) => (
          <TabsContent key={value} value={value} className="space-y-3">
            {(
              [
                ["Buffs", group.buffs],
                ["Debuffs", group.debuffs],
                ["Other effects", group.other],
              ] as const
            ).map(
              ([label, rows]) =>
                (label !== "Other effects" || rows.length > 0) && (
                  <section
                    key={label}
                    aria-label={`${user.username} ${label.toLowerCase()}`}
                  >
                    <h4
                      className={cn(
                        "mb-1 flex items-center gap-1 text-xs font-semibold",
                        label === "Buffs"
                          ? "text-green-600 dark:text-green-400"
                          : label === "Debuffs"
                            ? "text-red-600 dark:text-red-400"
                            : "text-muted-foreground",
                      )}
                    >
                      {label === "Buffs" ? (
                        <Shield aria-hidden className="size-3" />
                      ) : (
                        <Swords aria-hidden className="size-3" />
                      )}
                      {label}
                    </h4>
                    {rows.length ? (
                      <ul className="space-y-1">
                        {rows.map((effect) => (
                          <li key={effect.id}>
                            <EffectRow effect={effect} battle={battle} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="text-muted-foreground text-xs">None</p>
                    )}
                  </section>
                ),
            )}
          </TabsContent>
        ))}
      </Tabs>
      {(battle.usersEffects.some((effect) => effect.targetId === user.userId) ||
        (user.diffuseDamage?.length ?? 0) > 0) && (
        <details className="mt-3 text-xs">
          <summary className="text-muted-foreground cursor-pointer">
            Detailed effect breakdown
          </summary>
          <div className="pt-2">
            <VisualizeEffects
              effects={battle.usersEffects.filter(
                (effect) => effect.targetId === user.userId,
              )}
              userId={user.userId}
              diffuseDamage={user.diffuseDamage}
            />
          </div>
        </details>
      )}
    </section>
  );
};

const ModifierBar = ({
  label,
  values,
}: {
  label: string;
  values: { increase: number; reduction: number };
}) => {
  const scale = Math.max(100, values.increase, values.reduction);
  return (
    <div
      aria-label={`${label}: ${number(values.reduction)}% reduction, ${number(values.increase)}% increase`}
      role="img"
    >
      <div className="mb-1 flex justify-between gap-1 text-xs tabular-nums">
        <span className="w-14 font-semibold">{label}</span>
        <span className="text-muted-foreground">−{number(values.reduction)}%</span>
        <span>+{number(values.increase)}%</span>
      </div>
      <div className="bg-muted relative h-2 overflow-hidden rounded-sm">
        <div
          className="absolute inset-y-0 right-1/2 bg-violet-500"
          style={{ width: `${(values.reduction / scale) * 50}%` }}
        />
        <div
          className="absolute inset-y-0 left-1/2 bg-amber-500"
          style={{ width: `${(values.increase / scale) * 50}%` }}
        />
        <div className="bg-foreground/50 absolute inset-y-0 left-1/2 w-px" />
      </div>
    </div>
  );
};

const EffectRow = ({
  effect,
  battle,
}: {
  effect: UserEffect;
  battle: ReturnedBattle;
}) => {
  const power = getEffectMagnitude(effect);
  const scope = replayEffectScope(effect);
  const enabled = isEffectEnabled(effect, battle.usersEffects);
  return (
    <div className={cn("flex items-start gap-1.5 text-sm", !enabled && "opacity-60")}>
      <div aria-hidden className="shrink-0">
        {"elements" in effect && effect.elements?.[0] ? (
          <ElementImage element={effect.elements[0]} className="size-5" />
        ) : effect.type.includes("damagegiven") ? (
          <Swords className="text-muted-foreground size-5" />
        ) : effect.type.includes("heal") ? (
          <HeartPulse className="text-muted-foreground size-5" />
        ) : effect.type === "stun" ? (
          <Zap className="text-muted-foreground size-5" />
        ) : (
          <Shield className="text-muted-foreground size-5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <span className={cn(!enabled && "line-through")}>
          {replayEffectLabel(effect)}
        </span>
        {scope && <p className="text-muted-foreground text-xs break-words">{scope}</p>}
        {!enabled && <p>Sealed</p>}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        {Number.isFinite(power) && power > 0 && (
          <span>
            {number(power)}
            {effect.calculation === "percentage"
              ? "%"
              : effect.calculation === "formula"
                ? " power"
                : ""}
          </span>
        )}
        <p className="text-muted-foreground text-xs">
          {effect.rounds === undefined
            ? "Persistent"
            : `${effect.rounds} ${effect.rounds === 1 ? "round" : "rounds"}`}
        </p>
      </div>
    </div>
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
