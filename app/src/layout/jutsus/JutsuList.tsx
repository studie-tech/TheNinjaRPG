"use client";

import type React from "react";
import type { Ref } from "react";
import { THIN_SCROLL } from "@/layout/items/controls";
import type { JutsuSection } from "@/libs/jutsuSections";
import { cn } from "@/libs/shadui";

/**
 * The jutsu under their section headings, scrolling inside the window; a heading stays at
 * the top while its jutsu pass. In narrow windows the details lie over the list, which keeps
 * its size and scroll position underneath.
 */
export function JutsuList<T extends { jutsuId: string }>({
  lead,
  sections,
  isBesideDetails,
  renderTile,
  isUpdating,
  hasMore = false,
  ref,
  children,
}: {
  /** Scrolls with the jutsu, above them. */
  lead?: React.ReactNode;
  sections: JutsuSection<T>[];
  /** Details are open: beside the list, or over it in a narrow window. */
  isBesideDetails: boolean;
  renderTile: (row: T) => React.ReactNode;
  /** A changed filter is being read; the jutsu shown are those of the one before. */
  isUpdating: boolean;
  /** The last section has more jutsu that are not loaded yet. */
  hasMore?: boolean;
  ref: Ref<HTMLElement>;
  /** What stands in place of an empty list, or after the last jutsu. */
  children?: React.ReactNode;
}) {
  return (
    <section
      ref={ref}
      aria-label="Jutsu list"
      tabIndex={-1}
      aria-busy={isUpdating}
      className={cn(
        "min-h-0 min-w-0 flex-1 overflow-y-auto px-[12px] pb-[14px] outline-none",
        THIN_SCROLL,
        isBesideDetails && "invisible @min-[600px]:visible",
      )}
    >
      {lead && <div className="-mx-[12px]">{lead}</div>}
      {sections.map(({ key, title, rows }, index) => (
        <section key={key} aria-label={title}>
          <h2 className="bg-card text-foreground text-scaled-15/20 sticky top-0 z-10 -mx-[12px] flex items-baseline gap-[8px] px-[12px] pt-[10px] pb-[2px] font-bold">
            {title}
            <span className="text-muted-foreground text-scaled-12 font-normal tabular-nums">
              {rows.length}
              {hasMore && index === sections.length - 1 && "+"}
            </span>
          </h2>
          {/* Six in the classic column, three beside the details, four on phones from 390px;
              fewer with large text. A tile pointed at or opened needs the room at the top
              for its edge. */}
          <ul className="mb-[6px] grid grid-cols-[repeat(auto-fill,minmax(calc(74px*var(--font-scale,1)),1fr))] gap-x-[9px] gap-y-[10px] pt-[5px]">
            {rows.map((row) => (
              <li key={row.jutsuId} className="min-w-0">
                {renderTile(row)}
              </li>
            ))}
          </ul>
        </section>
      ))}
      {children}
    </section>
  );
}
