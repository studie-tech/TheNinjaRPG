"use client";

import type { LucideIcon } from "lucide-react";
import { Crosshair, Droplets, Flame, Heart, Hourglass, Ruler, Zap } from "lucide-react";
import type React from "react";
import type { Jutsu } from "@/drizzle/schema";
import { StatTone } from "@/layout/items/StatTone";
import { JUTSU_MARK_ICONS } from "@/layout/jutsus/jutsuIcons";
import { getJutsuAim, getJutsuUse } from "@/libs/jutsuDetails";
import {
  compareJutsuCosts,
  compareJutsuEffects,
  type JutsuCostRow,
  type JutsuEffectRow,
  STRENGTH_PLACE,
} from "@/libs/jutsuDisplay";
import { cn } from "@/libs/shadui";

/**
 * What a jutsu does at one level, a sentence for each effect, and beside it the strength at
 * the level it is compared with. Two levels can be compared with: the next one to reach, and
 * the highest there is.
 */
export function JutsuEffects({
  jutsu,
  from,
  to,
  levels,
  onCompare,
}: {
  jutsu: Jutsu;
  from: number;
  /** The level compared with; null when there is none above. */
  to: number | null;
  /** The levels to choose from; a single one leaves no choice. */
  levels: number[];
  onCompare: (level: number) => void;
}) {
  const rows = compareJutsuEffects(jutsu, from, to);
  return (
    <section aria-label="What it does">
      <div className="flex min-h-[30px] items-center justify-between gap-[8px]">
        <h3 className="text-scaled-13/17 font-bold">
          What it does
          <span className="text-muted-foreground font-normal"> at level {from}</span>
        </h3>
        {to !== null && (
          <fieldset
            aria-label="Compare with"
            className="bg-muted flex shrink-0 rounded-[9px] p-[2px]"
          >
            {levels.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={level === to}
                aria-label={`Compare with level ${level}`}
                onClick={() => onCompare(level)}
                className={cn(
                  "text-scaled-12/14 focus-visible:ring-ring h-[24px] cursor-pointer rounded-[7px] px-[8px] font-semibold whitespace-nowrap outline-none focus-visible:ring-2 pointer-coarse:h-[36px] pointer-coarse:px-[12px]",
                  level === to
                    ? "bg-card text-success shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                ▲ Level {level}
              </button>
            ))}
          </fieldset>
        )}
      </div>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-scaled-13/18 mt-[4px]">
          It has no effect in battle.
        </p>
      ) : (
        <ul className="mt-[6px] flex flex-col gap-[6px]">
          {rows.map((row) => (
            <EffectRow key={row.key} row={row} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** What using a jutsu takes: actions, cooldown, reach and pools, then whom it hits. */
export function JutsuUse({
  jutsu,
  from,
  to,
}: {
  jutsu: Jutsu;
  from: number;
  to: number | null;
}) {
  const costs = compareJutsuCosts(jutsu, from, to);
  return (
    <section aria-label="What it takes">
      <h3 className="text-scaled-13/17 font-bold">What it takes</h3>
      <dl className="mt-[6px] grid grid-cols-6 gap-[6px]">
        {getJutsuUse(jutsu).map(({ key, label, value }) => (
          <Fact key={key} icon={USE_ICONS[key]} label={label} className="col-span-2">
            {value}
          </Fact>
        ))}
        {costs.map((cost) => (
          <Fact
            key={cost.key}
            icon={COST_ICONS[cost.key]}
            label={cost.label}
            // The pools share their row out among them.
            className={["col-span-6", "col-span-3", "col-span-2"][costs.length - 1]}
          >
            <span className="flex flex-wrap items-baseline gap-x-[8px]">
              {cost.from}
              {cost.changed && (
                <span className="text-scaled-12/16">
                  <StatTone tone={cost.tone}>{cost.to}</StatTone>
                </span>
              )}
            </span>
          </Fact>
        ))}
      </dl>
      <p className="text-scaled-13/17 mt-[8px] flex items-start gap-[7px]">
        <Crosshair
          className="text-muted-foreground mt-px h-[15px] w-[15px] shrink-0"
          aria-hidden
        />
        <span>
          <span className="text-muted-foreground">Aimed at </span>
          <b>{getJutsuAim(jutsu)}</b>
        </span>
      </p>
    </section>
  );
}

function EffectRow({ row }: { row: JutsuEffectRow }) {
  const Icon = JUTSU_MARK_ICONS[row.mark];
  const isDrawback = row.mark === "Drawback";
  const [before = "", after] = row.sentence.split(STRENGTH_PLACE);
  return (
    <li className="border-input/60 bg-card flex items-start gap-[10px] rounded-[11px] border p-[8px]">
      <span
        title={row.mark}
        className={cn(
          "grid h-[30px] w-[30px] shrink-0 place-items-center rounded-[8px]",
          isDrawback
            ? "bg-destructive/15 text-destructive dark:text-red-400"
            : "bg-primary/12 text-primary dark:bg-link/20 dark:text-link",
        )}
      >
        <Icon className="h-[17px] w-[17px]" aria-hidden />
        <span className="sr-only">{row.mark}: </span>
      </span>
      <p className="min-w-0 flex-1">
        <span className="text-scaled-13/18 block">
          {before}
          {after !== undefined && (
            <>
              <b className="text-scaled-15/18 tabular-nums">{row.from}</b>
              {after}
            </>
          )}
        </span>
        {row.notes.length > 0 && (
          <span className="text-muted-foreground text-scaled-12/16 mt-px block">
            {row.notes.join(" · ")}
          </span>
        )}
      </p>
      {row.changed && (
        <span className="text-scaled-13/18 shrink-0 font-bold tabular-nums">
          <StatTone tone={row.tone}>{row.to}</StatTone>
        </span>
      )}
    </li>
  );
}

function Fact({
  icon: Icon,
  label,
  className,
  children,
}: {
  icon: LucideIcon;
  label: string;
  className: string | undefined;
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "border-input/60 bg-card flex min-w-0 flex-col rounded-[11px] border px-[8px] py-[6px]",
        className,
      )}
    >
      <dt className="text-muted-foreground text-scaled-11.5/14 flex items-center gap-[4px]">
        <Icon className="h-[13px] w-[13px] shrink-0" aria-hidden />
        <span className="truncate">{label}</span>
      </dt>
      <dd className="text-scaled-14/18 mt-[2px] font-bold tabular-nums">{children}</dd>
    </div>
  );
}

const USE_ICONS: Record<ReturnType<typeof getJutsuUse>[number]["key"], LucideIcon> = {
  action: Zap,
  cooldown: Hourglass,
  range: Ruler,
};

const COST_ICONS: Record<JutsuCostRow["key"], LucideIcon> = {
  chakraCost: Droplets,
  staminaCost: Flame,
  healthCost: Heart,
};
