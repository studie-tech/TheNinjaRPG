"use client";

import { Lock } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { Jutsu } from "@/drizzle/schema";
import { DARK_SURFACE } from "@/layout/items/controls";
import { JUTSU_MARK_ICONS } from "@/layout/jutsus/jutsuIcons";
import { getJutsuKind, getJutsuUse } from "@/libs/jutsuDetails";
import { compareJutsuEffects, STRENGTH_PLACE } from "@/libs/jutsuDisplay";
import type { JutsuRequirementFailure } from "@/libs/jutsuRequirements";
import { stripHtmlPreview } from "@/utils/string";

/**
 * A jutsu in short while the mouse rests on its tile or slot: what it does at its level,
 * what it takes and its description. It stays away while the details say the same. The
 * keyboard and touch have the details, so only pointing opens it.
 */
export function JutsuTooltip({
  jutsu,
  level,
  lock,
  isOff,
  side,
  children,
}: {
  jutsu: Jutsu;
  /** Undefined while it is not learned. */
  level: number | undefined;
  lock: JutsuRequirementFailure | undefined;
  isOff: boolean;
  side: "top" | "bottom";
  /** The tile's button. */
  children: React.ReactNode;
}) {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <Tooltip open={isOpen && !isOff} onOpenChange={setIsOpen}>
      <TooltipTrigger asChild onFocus={(event) => event.preventDefault()}>
        {children}
      </TooltipTrigger>
      <TooltipContent
        side={side}
        sideOffset={8}
        collisionPadding={8}
        className={`${DARK_SURFACE} pointer-events-none rounded-[12px] border p-[12px] shadow-xl`}
      >
        <Summary jutsu={jutsu} level={level} lock={lock} />
      </TooltipContent>
    </Tooltip>
  );
}

function Summary({
  jutsu,
  level,
  lock,
}: Pick<React.ComponentProps<typeof JutsuTooltip>, "jutsu" | "level" | "lock">) {
  const description = stripHtmlPreview(jutsu.description);
  const effects = compareJutsuEffects(jutsu, level || 1, null);
  return (
    <div className="flex w-[280px] flex-col gap-[8px] text-left">
      <div>
        <p className="flex items-baseline justify-between gap-[8px]">
          <span className="text-scaled-15 leading-tight font-bold">{jutsu.name}</span>
          {level !== undefined && (
            <span className="text-scaled-12 shrink-0 font-semibold text-white/70">
              Lv {level}
            </span>
          )}
        </p>
        <p className="text-scaled-12/16 text-white/70">{getJutsuKind(jutsu)}</p>
      </div>
      {lock && (
        <p className="text-scaled-12/16 flex items-start gap-[6px] font-semibold text-amber-300">
          <Lock className="mt-[2px] h-[12px] w-[12px] shrink-0" aria-hidden />
          {lock.warning}
        </p>
      )}
      {effects.length > 0 && (
        <ul className="flex flex-col gap-[6px]">
          {effects.map(({ key, mark, sentence, from, notes }) => {
            const Icon = JUTSU_MARK_ICONS[mark];
            const [before, after] = sentence.split(STRENGTH_PLACE);
            return (
              <li key={key} className="text-scaled-13/17 flex items-start gap-[7px]">
                <Icon
                  className="mt-[1px] h-[14px] w-[14px] shrink-0 text-white/70"
                  aria-hidden
                />
                <span>
                  {before}
                  {after !== undefined && (
                    <>
                      <b>{from}</b>
                      {after}
                    </>
                  )}
                  {notes.length > 0 && (
                    <span className="text-scaled-12/16 block text-white/70">
                      {notes.join(" · ")}
                    </span>
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      )}
      <dl className="text-scaled-12/16 flex justify-between gap-[8px] border-t border-white/15 pt-[7px]">
        {getJutsuUse(jutsu).map(({ key, label, value }) => (
          <div key={key}>
            <dt className="text-white/60">{label}</dt>
            <dd className="font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {description && (
        <p className="text-scaled-12/17 line-clamp-4 text-white/80 italic">
          {description}
        </p>
      )}
    </div>
  );
}
