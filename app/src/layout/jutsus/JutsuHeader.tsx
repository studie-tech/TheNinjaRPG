"use client";

import type { LucideIcon } from "lucide-react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type React from "react";
import { type RefObject, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { JutsuListView, JutsuMode } from "@/hooks/useJutsuListView";
import { type ModeOption, ModeSwitch } from "@/layout/ModeSwitch";
import { cn } from "@/libs/shadui";

/**
 * The window's header: which list it shows, the running training, then search and filter.
 * Where nothing can be trained there is only the list of the owned ones.
 * In narrow windows the search field gets a line of its own.
 */
export function JutsuHeader({
  modes,
  view,
  search,
  chip,
  filterToolRef,
  onMode,
  onSearch,
  onFilter,
}: {
  modes: readonly ModeOption<JutsuMode>[];
  view: Pick<JutsuListView, "mode" | "canTrain" | "filter" | "filterCount">;
  search: JutsuSearch;
  chip: React.ReactNode;
  filterToolRef: RefObject<HTMLButtonElement | null>;
  onMode: (mode: JutsuMode) => void;
  /** The search field is about to open, or its name to change. */
  onSearch: () => void;
  onFilter: () => void;
}) {
  const { filterCount } = view;
  const { isSearching, fieldRef, toolRef } = search;
  return (
    <div className="flex min-h-[52px] shrink-0 flex-wrap items-center gap-x-[4px] px-[6px] @min-[600px]:min-h-[56px] @min-[600px]:flex-nowrap @min-[600px]:px-[10px]">
      {view.canTrain ? (
        <ModeSwitch
          modes={modes}
          mode={view.mode}
          onChange={onMode}
          isShort
          isOnFrame
        />
      ) : (
        <h2 className="text-scaled-15/20 px-[8px] font-bold">Owned jutsu</h2>
      )}
      <span className="flex min-w-0 flex-1 justify-end">{chip}</span>
      {isSearching && (
        <input
          ref={fieldRef}
          type="search"
          aria-label="Search jutsu by name"
          placeholder="Name"
          value={view.filter.cf.values.name}
          onChange={(event) => {
            onSearch();
            view.filter.cf.setters.name(event.target.value);
          }}
          className="text-scaled-13 border-input bg-card text-card-foreground placeholder:text-muted-foreground order-last mb-[6px] h-[36px] w-full min-w-0 rounded-[10px] border px-[10px] outline-none! focus-visible:ring-2 focus-visible:ring-current @min-[600px]:order-none @min-[600px]:mb-0 @min-[600px]:w-[180px] @min-[600px]:shrink pointer-coarse:h-[44px] pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))] [&::-webkit-search-cancel-button]:hidden"
        />
      )}
      <HeaderTool
        ref={toolRef}
        icon={isSearching ? X : Search}
        label={isSearching ? "Close search" : "Search"}
        onClick={() => {
          if (isSearching) return search.close();
          onSearch();
          search.open();
        }}
      />
      <HeaderTool
        ref={filterToolRef}
        icon={SlidersHorizontal}
        label={filterCount > 0 ? `Filter, ${filterCount} on` : "Filter"}
        count={filterCount}
        aria-haspopup="dialog"
        onClick={onFilter}
      />
    </div>
  );
}

/** The search field, open while it is asked for or holds a name. */
export const useJutsuSearch = ({ filter }: Pick<JutsuListView, "filter">) => {
  const fieldRef = useRef<HTMLInputElement>(null);
  const toolRef = useRef<HTMLButtonElement>(null);
  const [isOpened, setIsOpened] = useState(false);
  return {
    fieldRef,
    toolRef,
    isSearching: isOpened || !!filter.cf.values.name,
    open: () => {
      // At once, so the field takes the focus within the same press.
      flushSync(() => setIsOpened(true));
      fieldRef.current?.focus();
    },
    close: () => {
      // The field leaves with the focus in it, which goes to its tool.
      if (document.activeElement === fieldRef.current) toolRef.current?.focus();
      filter.cf.setters.name("");
      setIsOpened(false);
    },
  };
};

type JutsuSearch = ReturnType<typeof useJutsuSearch>;

/** One tool of the header: an icon on the frame, with a count while it is in use. */
function HeaderTool({
  icon: Icon,
  label,
  count = 0,
  ...props
}: {
  icon: LucideIcon;
  label: string;
  count?: number;
} & Pick<React.ComponentProps<"button">, "ref" | "onClick" | "aria-haspopup">) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "relative flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[10px] outline-none hover:bg-current/10 focus-visible:ring-2 focus-visible:ring-current",
        count > 0 && "bg-current/15",
      )}
      {...props}
    >
      <Icon className="h-[19px] w-[19px]" aria-hidden />
      {count > 0 && (
        <span
          aria-hidden
          className="bg-card text-card-foreground text-scaled-11 leading-scaled-16 absolute top-[2px] right-[2px] min-w-[16px] rounded-full px-[4px] text-center font-bold tabular-nums"
        >
          {count}
        </span>
      )}
    </button>
  );
}
