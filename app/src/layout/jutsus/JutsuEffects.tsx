"use client";

import type { LucideIcon } from "lucide-react";
import {
  Clock,
  Droplets,
  Flame,
  Heart,
  Hourglass,
  Ruler,
  Swords,
  Zap,
} from "lucide-react";
import type React from "react";
import type { Jutsu } from "@/drizzle/schema";
import { JutsuHitIcon } from "@/layout/jutsus/JutsuHitIcon";
import { JUTSU_MARK_ICONS } from "@/layout/jutsus/jutsuIcons";
import { getJutsuTarget, getJutsuUse } from "@/libs/jutsuDetails";
import {
  compareJutsuCosts,
  compareJutsuEffects,
  type JutsuAlly,
  type JutsuCostRow,
  type JutsuEffectRow,
  STRENGTH_PLACE,
} from "@/libs/jutsuDisplay";
import { cn } from "@/libs/shadui";

/**
 * What a jutsu does at one level, a sentence for each effect, or who joins the player. Where
 * a higher level is looked at, what changes there stands behind it.
 */
export function JutsuEffects({ jutsu, from, to, isFresh }: ComparedProps) {
  const rows = compareJutsuEffects(jutsu, from, to);
  return (
    <section aria-label="What it does" className={LINE}>
      {rows.length === 0 ? (
        <p className="text-muted-foreground text-scaled-14/19 py-[12px]">
          It has no effect in battle.
        </p>
      ) : (
        <ul className="divide-input/60 divide-y">
          {rows.map((row) => (
            <EffectRow key={row.key} row={row} isFresh={isFresh} />
          ))}
        </ul>
      )}
    </section>
  );
}

/** Actions, cooldown and range of a jutsu, the pools it takes from, then whom it is aimed at. */
export function JutsuUse({ jutsu, from, to, isFresh }: ComparedProps) {
  const { target, reach } = getJutsuTarget(jutsu);
  return (
    <section aria-label="Costs, range and target" className={LINE}>
      <dl className={cn(FACTS, "py-[12px]")}>
        {getJutsuUse(jutsu).map(({ key, label, value }) => (
          <Fact key={key} look={USE_LOOKS[key]} label={label}>
            {value}
          </Fact>
        ))}
        {compareJutsuCosts(jutsu, from, to).map((cost) => (
          <Fact key={cost.key} look={COST_LOOKS[cost.key]} label={cost.label}>
            {cost.from}
            <Change change={cost} isCost isFresh={isFresh} className="block" />
          </Fact>
        ))}
        <div className="flex min-w-0 gap-[7px]">
          <JutsuHitIcon
            method={jutsu.method}
            className="h-[34px] w-[34px] shrink-0 bg-rose-600/15 text-rose-700 dark:text-rose-300"
          />
          <div className="min-w-0">
            <dt className="text-muted-foreground text-scaled-13/16">
              Target
              {reach && (
                <>
                  {" "}
                  <span className="text-scaled-11/14 inline-block rounded-full bg-rose-600/15 px-[5px] font-bold text-rose-700 dark:text-rose-300">
                    {reach}
                  </span>
                </>
              )}
            </dt>
            <dd className="text-scaled-15/19 font-bold">{target}</dd>
          </div>
        </div>
      </dl>
    </section>
  );
}

function EffectRow({ row, isFresh }: { row: JutsuEffectRow; isFresh: boolean }) {
  const { ally } = row;
  const [before = "", after] = row.sentence.split(STRENGTH_PLACE);
  return (
    <li className="py-[12px]">
      <div className="flex gap-[13px]">
        <RoundIcon
          icon={JUTSU_MARK_ICONS[row.mark]}
          className="bg-foreground/10 text-foreground/80"
        />
        <p className="min-w-0 flex-1 self-center">
          <span className="sr-only">{row.mark}: </span>
          <span className="text-scaled-15/20">
            {ally ? (
              `${ally.isCopy ? "A copy of you" : "An ally"} joins you in battle`
            ) : (
              <>
                {before}
                {after !== undefined && (
                  <>
                    <b className="text-scaled-17/20 tabular-nums">{row.from}</b>
                    {after}{" "}
                    <Change change={row} isFresh={isFresh} className="ml-[4px]" />
                  </>
                )}
              </>
            )}
          </span>
          {!ally && row.notes.length > 0 && (
            <span className="text-muted-foreground text-scaled-13/17 mt-[2px] block">
              {row.notes.join(" · ")}
            </span>
          )}
        </p>
      </div>
      {ally && <AllyFacts ally={ally} power={row} isFresh={isFresh} />}
    </li>
  );
}

function AllyFacts({
  ally: { health, stays },
  power,
  isFresh,
}: {
  ally: JutsuAlly;
  power: JutsuEffectRow;
  isFresh: boolean;
}) {
  return (
    <dl className={cn(FACTS, "mt-[10px]")}>
      {health && (
        <Fact look={HEALTH_LOOK} label="Health">
          {health}
        </Fact>
      )}
      <Fact look={POWER_LOOK} label="Power">
        {power.from}
        <Change change={power} isFresh={isFresh} className="block" />
      </Fact>
      <Fact look={STAY_LOOK} label="Stays for">
        {stays}
      </Fact>
    </dl>
  );
}

/** One value with what it is: a round coloured icon, the name and below it the value. */
function Fact({
  look: { icon, className },
  label,
  children,
}: {
  look: FactLook;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 gap-[7px]">
      <RoundIcon icon={icon} className={className} />
      <div className="min-w-0">
        <dt className="text-muted-foreground text-scaled-13/16">{label}</dt>
        <dd className="text-scaled-15/19 font-bold tabular-nums">{children}</dd>
      </div>
    </div>
  );
}

function RoundIcon({ icon: Icon, className }: FactLook) {
  return (
    <span
      aria-hidden
      className={cn(
        "grid h-[34px] w-[34px] shrink-0 place-items-center rounded-full",
        className,
      )}
    >
      <Icon className="h-[18px] w-[18px]" />
    </span>
  );
}

/**
 * The value at the higher level: its arrow shows where the number goes, its colour and the
 * spoken word whether that serves the player.
 */
function Change({
  change: { to, changed, way, tone },
  isCost = false,
  isFresh,
  className,
}: {
  change: Pick<JutsuCostRow, "to" | "changed" | "way" | "tone">;
  /** What the jutsu takes, which has words of its own. */
  isCost?: boolean;
  isFresh: boolean;
  className?: string;
}) {
  if (!changed) return null;
  const isBetter = tone === "better";
  const [better, worse] = isCost ? ["cheaper", "more"] : ["better", "worse"];
  return (
    <span className={className}>
      <span
        className={cn(
          "text-scaled-13/17 rounded-[4px] font-bold whitespace-nowrap tabular-nums",
          tone && (isBetter ? "text-success" : "text-destructive dark:text-red-400"),
          isFresh && "motion-safe:animate-[jutsu-fresh_1.5s_ease-out]",
        )}
      >
        <span aria-hidden>{way ? { up: "▲", down: "▼" }[way] : "→"} </span>
        {tone && <span className="sr-only">{isBetter ? better : worse}: </span>}
        {to}
      </span>
    </span>
  );
}

interface ComparedProps {
  jutsu: Jutsu;
  from: number;
  /** The level looked at beside it; null when there is none. */
  to: number | null;
  /** The player has just asked for that level, so its values stand out for a moment. */
  isFresh: boolean;
}

type FactLook = { icon: LucideIcon; className: string };

/** The line above each part of the details. */
const LINE = "border-input/60 border-t";

/** Three beside each other, the last wide enough for a target; two in the narrowest windows. */
const FACTS =
  "grid grid-cols-2 gap-x-[8px] gap-y-[10px] @min-[26rem]:grid-cols-[0.8fr_0.82fr_1fr]";

const HEALTH_LOOK: FactLook = {
  icon: Heart,
  className: "bg-red-600/15 text-red-700 dark:text-red-300",
};
const POWER_LOOK: FactLook = {
  icon: Swords,
  className: "bg-orange-600/15 text-orange-800 dark:text-orange-300",
};
const STAY_LOOK: FactLook = {
  icon: Clock,
  className: "bg-violet-600/15 text-violet-700 dark:text-violet-300",
};

const USE_LOOKS: Record<ReturnType<typeof getJutsuUse>[number]["key"], FactLook> = {
  action: {
    icon: Zap,
    className: "bg-amber-500/20 text-amber-800 dark:text-amber-300",
  },
  cooldown: { ...STAY_LOOK, icon: Hourglass },
  range: { icon: Ruler, className: "bg-foreground/10 text-foreground/80" },
};

const COST_LOOKS: Record<JutsuCostRow["key"], FactLook> = {
  chakraCost: {
    icon: Droplets,
    className: "bg-blue-600/15 text-blue-700 dark:text-blue-300",
  },
  staminaCost: {
    icon: Flame,
    className: "bg-green-600/15 text-green-800 dark:text-green-300",
  },
  healthCost: HEALTH_LOOK,
};
