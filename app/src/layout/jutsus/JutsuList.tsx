"use client";

import { ChevronDown } from "lucide-react";
import type React from "react";
import { type Ref, useId } from "react";
import { THIN_SCROLL } from "@/layout/items/controls";
import { JutsuTrainingSign } from "@/layout/jutsus/JutsuTrainingSign";
import type { JutsuSection } from "@/libs/jutsuSections";
import { cn } from "@/libs/shadui";

/**
 * The jutsu under their section headings, scrolling inside the window; a heading stays at
 * the top while its jutsu pass. A folded section shows only its heading.
 */
export function JutsuList<T extends { jutsuId: string }>({
  lead,
  sections,
  fold,
  renderTile,
  isUpdating,
  hasMore = false,
  ref,
  children,
}: {
  /** Scrolls with the jutsu, above them. */
  lead?: React.ReactNode;
  sections: JutsuSection<T>[];
  /** The section that can be folded, by its key. */
  fold?: { key: JutsuSection<T>["key"]; isOpen: boolean; onToggle: () => void };
  renderTile: (row: T) => React.ReactNode;
  /** A changed filter is being read; the jutsu shown are those of the one before. */
  isUpdating: boolean;
  /** The last section has more jutsu that are not loaded yet. */
  hasMore?: boolean;
  ref: Ref<HTMLElement>;
  /** What stands in place of an empty list, or after the last jutsu. */
  children?: React.ReactNode;
}) {
  const foldId = useId();
  return (
    <section
      ref={ref}
      aria-label="Jutsu list"
      tabIndex={-1}
      aria-busy={isUpdating}
      className={cn(
        // What is scrolled to stays clear of a heading at the top, also of one with two lines.
        "relative min-h-0 min-w-0 flex-1 scroll-pt-[calc(16px+44px*var(--font-scale,1))] overflow-y-auto px-[12px] pb-[14px] outline-none @min-[600px]:px-[14px]",
        THIN_SCROLL,
      )}
    >
      {lead && <div className="-mx-[12px] @min-[600px]:-mx-[14px]">{lead}</div>}
      {sections.map(({ key, title, sign, hasSigns, rows }, index) => {
        const isFoldable = fold?.key === key;
        return (
          <section key={key} aria-label={title}>
            {isFoldable ? (
              <h2 className={cn(HEADING, index > 0 && "mt-[10px] border-t")}>
                <button
                  type="button"
                  aria-expanded={fold.isOpen}
                  aria-controls={fold.isOpen ? foldId : undefined}
                  onClick={fold.onToggle}
                  className="text-muted-foreground hover:text-foreground focus-visible:ring-ring flex min-h-[44px] w-full cursor-pointer items-center gap-[8px] rounded-[8px] text-left outline-none focus-visible:ring-2"
                >
                  {title} ({rows.length})
                  <ChevronDown
                    className={cn(
                      "ml-auto h-[20px] w-[20px] shrink-0 transition-transform motion-reduce:transition-none",
                      fold.isOpen && "rotate-180",
                    )}
                    aria-hidden
                  />
                </button>
              </h2>
            ) : (
              <h2
                className={cn(
                  HEADING,
                  "flex items-baseline gap-[8px] pt-[12px] pb-[4px]",
                )}
              >
                {sign && <JutsuTrainingSign sign={sign} className="self-center" />}
                {title}
                <span className="text-muted-foreground text-scaled-12 font-normal tabular-nums">
                  {rows.length}
                  {hasMore && index === sections.length - 1 && "+"}
                </span>
              </h2>
            )}
            {hasSigns && (
              <p className="text-muted-foreground text-scaled-12/16 mb-[6px] flex flex-wrap gap-x-[14px] gap-y-[4px]">
                {SIGNS.map(({ sign, text }) => (
                  <span key={sign} className="flex items-center gap-[5px]">
                    <JutsuTrainingSign sign={sign} className="h-[17px] w-[17px]" />
                    {text}
                  </span>
                ))}
              </p>
            )}
            {(!isFoldable || fold.isOpen) && (
              <ul id={isFoldable ? foldId : undefined} className={GRID}>
                {rows.map((row) => (
                  <li key={row.jutsuId} className="min-w-0">
                    {renderTile(row)}
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
      {children}
    </section>
  );
}

const SIGNS = [
  { sign: "up", text: "Gets stronger with training" },
  { sign: "same", text: "Doesn't get stronger" },
] as const;

const HEADING =
  "sticky top-0 z-10 -mx-[12px] bg-card px-[12px] font-bold text-foreground text-scaled-15/20 @min-[600px]:-mx-[14px] @min-[600px]:px-[14px]";

/**
 * As many tiles in a row as fit, fewer with large text: up to four on phones, three on the
 * narrowest ones, and six in wide windows, whose tiles then grow with the window. A tile
 * pointed at or opened needs the room at the top for its edge.
 */
const GRID =
  "mb-[8px] grid [--most:4] max-[379px]:[--most:3] grid-cols-[repeat(auto-fill,minmax(max(calc(66px*var(--font-scale,1)),calc((100%-29px)/var(--most))),1fr))] gap-x-[9px] gap-y-[14px] pt-[5px] @min-[600px]:grid-cols-[repeat(auto-fill,minmax(max(calc(86px*var(--font-scale,1)),calc((100%-82px)/6)),1fr))] @min-[600px]:gap-x-[16px] @min-[600px]:gap-y-[18px]";
