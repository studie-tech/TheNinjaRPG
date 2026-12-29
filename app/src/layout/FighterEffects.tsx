import {
  ChevronDown,
  HeartPulse,
  List,
  Network,
  Shield,
  Swords,
  Zap,
} from "lucide-react";
import { useState } from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import ElementImage from "@/layout/ElementImage";
import { VisualizeEffects } from "@/layout/VisualizeEffects";
import {
  fighterDamageModifiers,
  fighterEffectLabel,
  fighterEffectScope,
  fighterEffects,
  isLiveDisplayEffect,
  STATUS_WITHOUT_AMOUNT,
} from "@/libs/combat/fighterEffects";
import { getEffectMagnitude } from "@/libs/combat/power";
import { getPuppetApBudget } from "@/libs/combat/puppet";
import type {
  ReturnedBattle,
  ReturnedUserState,
  UserEffect,
} from "@/libs/combat/types";
import { isEffectEnabled, remainingEffectRounds } from "@/libs/combat/util";
import { cn } from "@/libs/shadui";

/** The same presented snapshot supplies the modifier totals, effect rows and breakdown. */
export const FighterEffects = ({
  battle,
  user,
  replay = false,
}: {
  battle: ReturnedBattle;
  user: ReturnedUserState;
  replay?: boolean;
}) => {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const visibleEffects = battle.usersEffects.filter(
    (effect) =>
      effect.targetId === user.userId && (replay || isLiveDisplayEffect(effect)),
  );
  const modifiers = fighterDamageModifiers(
    visibleEffects,
    replay ? battle.extraState.preBattleGearModifiers?.[user.userId] : undefined,
  );
  const { active, passive } = fighterEffects(visibleEffects, user.userId);
  const views = [
    { value: "active", label: "Active", group: active },
    { value: "passive", label: "Passive", group: passive },
  ] as const;
  return (
    <>
      <div
        className="mb-3 space-y-2"
        title={
          replay
            ? "Active percentage points, including gear and keystones. Conditions appear in the effect rows. Damage applies each modifier stage separately."
            : "Percentage points from visible effects. Private gear totals are excluded. Conditions appear in the effect rows."
        }
      >
        <ModifierBar label="Deals" values={modifiers.deals} />
        <ModifierBar label="Takes" values={modifiers.takes} />
      </div>
      <Tabs defaultValue="active">
        <TabsList aria-label={`${user.username} effects`} className="grid grid-cols-2">
          {views.map(({ value, label, group }) => {
            const count = Object.values(group).reduce(
              (sum, rows) => sum + rows.length,
              0,
            );
            return (
              <TabsTrigger
                key={value}
                value={value}
                className="min-h-10 px-1 text-xs"
                aria-label={`${label} effects (${count})`}
              >
                {label} ({count})
              </TabsTrigger>
            );
          })}
        </TabsList>
        {views.map(({ value, group }) => (
          <TabsContent key={value} value={value} className="mt-1 space-y-1">
            {(
              [
                ["Buffs", group.buffs, Shield],
                ["Debuffs", group.debuffs, Swords],
                ["Skill Tree Passives", "skills" in group ? group.skills : [], Network],
                ["Other effects", group.other, List],
              ] as const
            ).map(([label, rows, Icon]) => {
              if (!rows.length) return null;
              const id = `${value}-${label}`;
              const expanded = !collapsed[id];
              return (
                <section
                  key={id}
                  aria-label={`${user.username} ${label.toLowerCase()}`}
                >
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setCollapsed((prev) => ({ ...prev, [id]: !prev[id] }))
                    }
                    className={cn(
                      "flex min-h-9 w-full cursor-pointer items-center gap-1 rounded px-1 text-left text-sm font-semibold hover:bg-current/5 focus-visible:ring-2",
                      label === "Buffs" &&
                        "text-green-700 in-[:is([data-sidebar-content],.tnr-pixel-side-panel)]:text-green-400 dark:text-green-400",
                      label === "Debuffs" &&
                        "text-red-700 in-[:is([data-sidebar-content],.tnr-pixel-side-panel)]:text-red-400 dark:text-red-400",
                    )}
                  >
                    <Icon aria-hidden className="size-4 shrink-0" />
                    {label} ({rows.length})
                    <ChevronDown
                      aria-hidden
                      className={cn(
                        "ml-auto size-4 shrink-0",
                        !expanded && "-rotate-90",
                      )}
                    />
                  </button>
                  {expanded && (
                    <ul className="space-y-2 px-1 pb-1">
                      {rows.map((effect) => (
                        <li key={effect.id}>
                          <FighterEffectRow effect={effect} battle={battle} />
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              );
            })}
            {!Object.values(group).some((rows) => rows.length) && (
              <p className="py-2 text-center text-xs opacity-75">No {value} effects</p>
            )}
          </TabsContent>
        ))}
      </Tabs>
      {(visibleEffects.length > 0 || (user.diffuseDamage?.length ?? 0) > 0) && (
        <details className="mt-3 text-xs">
          <summary className="cursor-pointer py-1 opacity-80 hover:opacity-100">
            Detailed effect breakdown
          </summary>
          <div className="pt-2">
            <VisualizeEffects
              effects={visibleEffects}
              userId={user.userId}
              diffuseDamage={user.diffuseDamage}
            />
          </div>
        </details>
      )}
    </>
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
        <span className="opacity-75">−{number(values.reduction)}%</span>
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

export const FighterEffectRow = ({
  effect,
  battle,
}: {
  effect: UserEffect;
  battle: ReturnedBattle;
}) => {
  const power =
    effect.type === "puppet" ? getPuppetApBudget(effect) : getEffectMagnitude(effect);
  const rounds = remainingEffectRounds(effect);
  const scope = fighterEffectScope(effect);
  const enabled = isEffectEnabled(effect, battle.usersEffects);
  return (
    <div className={cn("flex items-start gap-1.5 text-sm", !enabled && "opacity-60")}>
      <div aria-hidden className="shrink-0">
        {"elements" in effect && effect.elements?.[0] ? (
          <ElementImage element={effect.elements[0]} className="size-5" />
        ) : effect.type.includes("damagegiven") ? (
          <Swords className="size-5 opacity-75" />
        ) : effect.type.includes("heal") ? (
          <HeartPulse className="size-5 opacity-75" />
        ) : effect.type === "stun" ? (
          <Zap className="size-5 opacity-75" />
        ) : (
          <Shield className="size-5 opacity-75" />
        )}
      </div>
      <div className="min-w-0 flex-1 wrap-anywhere">
        <span className={cn(!enabled && "line-through")}>
          {fighterEffectLabel(effect)}
        </span>
        {scope && <p className="text-xs wrap-anywhere opacity-75">{scope}</p>}
        {!enabled && <p>Sealed</p>}
      </div>
      <div className="shrink-0 text-right tabular-nums">
        {!STATUS_WITHOUT_AMOUNT.has(effect.type) &&
          Number.isFinite(power) &&
          power > 0 && (
            <span>
              {number(power)}
              {effect.type === "puppet"
                ? " AP"
                : effect.calculation === "percentage"
                  ? "%"
                  : effect.calculation === "formula"
                    ? " power"
                    : ""}
            </span>
          )}
        <p className="text-xs opacity-75">
          {rounds === undefined
            ? "Persistent"
            : `${rounds} ${rounds === 1 ? "round" : "rounds"}`}
        </p>
      </div>
    </div>
  );
};

const number = (value: number) =>
  value.toLocaleString(undefined, { maximumFractionDigits: 1 });
