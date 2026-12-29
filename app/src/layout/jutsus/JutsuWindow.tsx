"use client";

import type { LucideIcon } from "lucide-react";
import { Search, SlidersHorizontal, X } from "lucide-react";
import type React from "react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal, flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import type { UserJutsuWithRelations } from "@/drizzle/schema";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import type { useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import { useIsNarrow } from "@/hooks/useIsNarrow";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import { useJutsuDragSource } from "@/hooks/useJutsuDrag";
import { useJutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import { useJutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { useHotkeyAssignment } from "@/layout/HotkeyControls";
import { DARK_SURFACE, isNarrowPage } from "@/layout/items/controls";
import { type JutsuFilteringState, useJutsuFilterCount } from "@/layout/JutsuFiltering";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import { JutsuActionBar } from "@/layout/jutsus/JutsuActionBar";
import { JutsuDetails } from "@/layout/jutsus/JutsuDetails";
import { JutsuDragFollower, JutsuListDrop } from "@/layout/jutsus/JutsuDragFollower";
import { JutsuFilterWindow } from "@/layout/jutsus/JutsuFilterWindow";
import { JutsuList } from "@/layout/jutsus/JutsuList";
import { JutsuLoadoutMenu } from "@/layout/jutsus/JutsuLoadoutMenu";
import { JutsuCategoryStrip, JutsuGroupStrip } from "@/layout/jutsus/JutsuStrips";
import { JutsuTile } from "@/layout/jutsus/JutsuTile";
import Loader from "@/layout/Loader";
import { ModeSwitch } from "@/layout/ModeSwitch";
import { QueryError } from "@/layout/QueryError";
import { compareByLoadoutOrder, type getJutsuTransferAllowance } from "@/libs/jutsu";
import type { JutsuEffectGroup } from "@/libs/jutsuDisplay";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import {
  getOwnedJutsuSections,
  type JutsuCategory,
  type JutsuListFilter,
  matchesJutsuListFilter,
} from "@/libs/jutsuSections";
import { getTrainedJutsuLevel } from "@/libs/jutsuTraining";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { isOverlayOpen, isTyping } from "@/utils/dom";
import { canChangeContent, getContentRole } from "@/utils/permissions";

/**
 * The player's jutsu in one framed window: what it shows in the header, categories at the
 * sides, the scrolling list with the details of the opened jutsu beside it, and the loadout
 * at the foot. Narrow windows show the details over the list. The name filter and the
 * search field are one state; categories and what a jutsu does are filtered here.
 */
export function JutsuWindow<M extends string>({
  modes,
  mode,
  onModeChange,
  userData,
  serverNow,
  userJutsus,
  listedJutsus,
  isUpdatingList,
  readError,
  locks,
  loadout: activeLoadout,
  isLoadoutUnavailable,
  loadoutPlace,
  favorites,
  filter,
  actions,
  reskinnedJutsuIds,
  transferAllowance,
}: JutsuWindowProps<M>) {
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const searchToolRef = useRef<HTMLButtonElement>(null);
  const searchFieldRef = useRef<HTMLInputElement>(null);
  const filterToolRef = useRef<HTMLButtonElement>(null);
  /** What gets the focus back once the details close. */
  const openerRef = useRef<JutsuOpener | null>(null);
  /** A tile and where it stood, kept while the list changes its columns. */
  const placeRef = useRef<ReturnType<typeof measurePlace>>(null);
  const wasOpenRef = useRef(false);

  const [category, setCategory] = useState<JutsuCategory>("all");
  const [group, setGroup] = useState<JutsuEffectGroup | null>(null);
  const [isSearchOpened, setIsSearchOpened] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isSelectingLoadout, setIsSelectingLoadout] = useState(false);
  const [opened, setOpened] = useState<JutsuOpener | null>(null);

  // Hidden content is only for its editors, like in battle.
  const canSeeHidden = canChangeContent(getContentRole(userData));
  const isVisible = ({ jutsu }: UserJutsuWithRelations) =>
    canSeeHidden || !jutsu.hidden;

  const loadout = useJutsuLoadoutControl({
    userData,
    userJutsus,
    loadout: activeLoadout,
    isBusy: isSelectingLoadout || actions.isPending,
  });

  const {
    hotkeys,
    assign: assignHotkey,
    dialog: hotkeyDialog,
  } = useHotkeyAssignment(
    Object.fromEntries((userJutsus ?? []).map((row) => [row.jutsuId, row.jutsu.name])),
  );
  const setKeyOf = ({ jutsuId, jutsu }: UserJutsuWithRelations) =>
    assignHotkey({ id: jutsuId, name: jutsu.name, kind: "jutsu" });

  // A forgotten or evolved jutsu takes its details along.
  const openRow = opened && userJutsus?.find((row) => row.jutsuId === opened.jutsuId);
  if (opened && userJutsus && !openRow) setOpened(null);
  const openId = openRow?.jutsuId ?? null;
  const choice = useJutsuPlaceChoice({
    rootRef,
    openRow: openRow ?? undefined,
    loadout,
  });
  const drag = useJutsuDragSource(rootRef, {
    canDrag: (jutsuId, from) => {
      const row = userJutsus?.find((entry) => entry.jutsuId === jutsuId);
      return (
        loadout.isReady && !loadout.isChanging && !!row && isDraggedFrom(row, from)
      );
    },
    onStart: choice.end,
    onDrop: (change) => void loadout.submit(change),
  });
  const isNarrow = useIsNarrow(rootRef);
  const titlePlace = (isNarrow && loadoutPlace) || null;
  const loadoutSelector = (
    <JutsuLoadoutSelector
      variant="dropdown"
      size="large"
      renamable={!titlePlace}
      disabled={loadout.isPending || actions.isPending}
      onSelecting={(isSelecting) => {
        setIsSelectingLoadout(isSelecting);
        if (!isSelecting) return;
        choice.end();
        loadout.clearRefusal();
      }}
    />
  );

  const search = filter.cf.values.name;
  const isSearching = isSearchOpened || !!search;
  const filterCount = useJutsuFilterCount(filter) + (group ? 1 : 0) - (search ? 1 : 0);
  const listFilter: JutsuListFilter = { category, group, search };
  const marks = {
    favoriteJutsuIds: new Set(favorites.favoriteJutsuIds),
    locks: locks ?? NO_LOCKS,
  };
  const visibleRows = listedJutsus?.filter(isVisible);
  // Favorites and what cannot be used now are not guessed while they are being read.
  const isFavoritesMissing = category === "favorites" && !favorites.favoriteJutsuIds;
  const sections =
    visibleRows && locks && !isFavoritesMissing
      ? getOwnedJutsuSections({
          userJutsus: visibleRows,
          shownJutsuIds: loadout.shownJutsuIds,
          filter: listFilter,
          ...marks,
        })
      : null;
  const shownCount =
    sections?.reduce((count, section) => count + section.rows.length, 0) ?? 0;

  const open = (jutsuId: string, from: JutsuOpener["from"]) => {
    if (openId === jutsuId) return close();
    // What was said about the jutsu before does not belong to this one.
    loadout.clearRefusal();
    actions.clearFeedback();
    placeRef.current = measurePlace(listRef.current, jutsuId);
    setOpened({ jutsuId, from });
  };
  const close = () => {
    placeRef.current = measurePlace(listRef.current, openId);
    openerRef.current = opened;
    setOpened(null);
  };
  /** Details over the list would hide what a new category or filter shows. */
  const uncoverList = () => {
    if (isNarrowPage(rootRef.current?.clientWidth ?? 0)) setOpened(null);
  };
  const closeSearch = () => {
    // The field leaves with the focus in it, which goes to its tool.
    if (document.activeElement === searchFieldRef.current)
      searchToolRef.current?.focus();
    filter.cf.setters.name("");
    setIsSearchOpened(false);
  };
  const clearFilters = () => {
    filter.cf.reset();
    setGroup(null);
  };

  // The list changes its columns with the details, so the tile the player looks at would
  // move away without this.
  useLayoutEffect(() => {
    const place = placeRef.current;
    placeRef.current = null;
    if (listRef.current && place) restorePlace(listRef.current, place);
  }, [openId]);

  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = !!openId;
    const root = rootRef.current;
    if (!root) return;
    if (openId) {
      if (isNarrowPage(root.clientWidth))
        headingRef.current?.focus({ preventScroll: true });
      return;
    }
    const opener = openerRef.current;
    openerRef.current = null;
    // Without an opener something else has the focus, unless it left with the details.
    if (!wasOpen || (!opener && document.activeElement !== document.body)) return;
    const control = opener && findJutsuControl(root, opener);
    (control ?? listRef.current)?.focus({ preventScroll: true });
  }, [openId]);

  // Another choice shows other jutsu, which start at the top.
  const choiceKey = JSON.stringify([
    category,
    group,
    filter.cf.values,
    filter.cf.excluded,
  ]);
  useLayoutEffect(() => {
    if (listRef.current) listRef.current.scrollTop = 0;
  }, [choiceKey]);

  useEscapeKey(() => {
    if (drag.cancel()) return true;
    // Menus and dialogs close themselves first, and other fields use the key as well.
    if (isOverlayOpen()) return false;
    if (document.activeElement === searchFieldRef.current && isSearching) closeSearch();
    else if (isTyping()) return false;
    else if (choice.row) choice.cancel();
    else if (openId) close();
    else if (isSearching) closeSearch();
    else return false;
    return true;
  });

  return (
    <div ref={rootRef} data-jutsu-window className="@container">
      <div
        className={cn(
          // Phones leave some 200px to the game's bars above and below. In wide windows the
          // whole frame fits an 800px high screen; 760px hold three rows of tiles above a
          // loadout of two rows. Shorter screens scroll the page instead of the list alone.
          "flex h-[clamp(480px,calc(100dvh-200px),760px)] flex-col overflow-hidden rounded-[16px] border shadow-lg @min-[600px]:h-[clamp(560px,calc(100dvh-32px),760px)]",
          DARK_SURFACE,
        )}
      >
        <div className="flex h-[52px] shrink-0 items-center gap-[4px] px-[6px] @min-[600px]:h-[56px] @min-[600px]:px-[10px]">
          <ModeSwitch modes={modes} mode={mode} onChange={onModeChange} />
          <span className="flex min-w-0 flex-1 justify-end">
            {isSearching && (
              <input
                ref={searchFieldRef}
                type="search"
                aria-label="Search jutsu by name"
                placeholder="Name"
                value={search}
                onChange={(event) => filter.cf.setters.name(event.target.value)}
                className="text-scaled-13 h-[36px] w-full max-w-[180px] min-w-0 rounded-[10px] border border-white/25 bg-black/30 px-[10px] text-current outline-none! placeholder:text-white/60 focus-visible:ring-2 focus-visible:ring-current pointer-coarse:h-[44px] pointer-coarse:text-[max(16px,calc(16px*var(--font-scale)))] [&::-webkit-search-cancel-button]:hidden"
              />
            )}
          </span>
          <HeaderTool
            ref={searchToolRef}
            icon={isSearching ? X : Search}
            label={isSearching ? "Close search" : "Search"}
            onClick={() => {
              if (isSearching) return closeSearch();
              uncoverList();
              // At once, so the field takes the focus within the same press.
              flushSync(() => setIsSearchOpened(true));
              searchFieldRef.current?.focus();
            }}
          />
          <HeaderTool
            ref={filterToolRef}
            icon={SlidersHorizontal}
            label={filterCount > 0 ? `Filter, ${filterCount} on` : "Filter"}
            count={filterCount}
            aria-haspopup="dialog"
            onClick={() => {
              uncoverList();
              setIsFilterOpen(true);
            }}
          />
        </div>

        {!openRow && actions.feedback && (
          <div className="bg-card text-card-foreground mx-[8px] mb-[6px] shrink-0 rounded-[10px]">
            <FeedbackAlert feedback={actions.feedback} foreground />
          </div>
        )}

        <div className="flex min-h-0 flex-1 flex-col @min-[600px]:flex-row">
          <JutsuCategoryStrip
            category={category}
            onChange={(next) => {
              uncoverList();
              setCategory(next);
            }}
          />
          <div
            data-jutsu-list-area
            className={cn(
              "bg-card text-card-foreground relative flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-[10px]",
              openRow && "@min-[600px]:mr-[8px]",
            )}
          >
            <JutsuList
              ref={listRef}
              sections={sections ?? []}
              isBesideDetails={!!openRow}
              isUpdating={isUpdatingList}
              renderTile={(row) => (
                <JutsuTile
                  userJutsu={row}
                  level={getTrainedJutsuLevel(row, serverNow)}
                  lock={marks.locks.get(row.jutsuId)}
                  isFavorite={marks.favoriteJutsuIds.has(row.jutsuId)}
                  isOpen={openId === row.jutsuId}
                  onOpen={(jutsuId) => open(jutsuId, "tile")}
                />
              )}
            >
              {sections?.length ? null : (
                <div className="text-muted-foreground text-scaled-13/18 px-[10px] py-[40px] text-center">
                  {readError ? (
                    <QueryError
                      message="Your jutsu could not be loaded."
                      layout="stacked"
                      messageClassName="mb-[10px]"
                      onRetry={readError.onRetry}
                      isRetrying={readError.isRetrying}
                    />
                  ) : isFavoritesMissing && favorites.isError ? (
                    <QueryError
                      message="Your favorites could not be loaded."
                      layout="stacked"
                      messageClassName="mb-[10px]"
                      onRetry={() => void favorites.refetch()}
                      isRetrying={favorites.isFetching}
                    />
                  ) : !sections || !userJutsus ? (
                    <Loader explanation="Loading jutsu" />
                  ) : !userJutsus.some(isVisible) ? (
                    <p>
                      You have not learned any jutsu. Go to the training grounds in your
                      village to learn some.
                    </p>
                  ) : visibleRows?.some(({ jutsu }) =>
                      matchesJutsuListFilter(jutsu, listFilter, marks),
                    ) ? (
                    <p>All of these are equipped. They are in the bar below.</p>
                  ) : (
                    <>
                      <p className="mb-[10px]">No jutsu matches.</p>
                      <Button
                        variant="outline"
                        className="bg-card pointer-coarse:h-[44px]"
                        onClick={() => {
                          clearFilters();
                          setCategory("all");
                          // This button leaves with the empty list.
                          listRef.current?.focus({ preventScroll: true });
                        }}
                      >
                        Clear
                      </Button>
                    </>
                  )}
                </div>
              )}
            </JutsuList>
            {openRow && userJutsus && (
              <JutsuDetails
                key={openRow.jutsuId}
                userJutsu={openRow}
                userJutsus={userJutsus}
                userData={userData}
                serverNow={serverNow}
                lock={marks.locks.get(openRow.jutsuId)}
                favorites={favorites}
                loadout={loadout}
                isLoadoutUnavailable={isLoadoutUnavailable}
                choice={choice}
                actions={actions}
                usedReskins={reskinnedJutsuIds.length}
                hasReskinRecord={reskinnedJutsuIds.includes(openRow.jutsuId)}
                transferAllowance={transferAllowance}
                onSetKey={() => setKeyOf(openRow)}
                onClose={close}
                headingRef={headingRef}
              />
            )}
            <JutsuListDrop />
          </div>
          {!openRow && <JutsuGroupStrip group={group} onChange={setGroup} />}
        </div>

        <JutsuActionBar
          equipped={(loadout.equipped ?? [])
            .filter(isVisible)
            .sort(compareByLoadoutOrder(loadout.shownJutsuIds))}
          loadout={loadout}
          choice={choice}
          serverNow={serverNow}
          locks={locks}
          openId={openId}
          onOpen={(jutsuId) => open(jutsuId, "slot")}
          hotkeys={hotkeys.byAction}
          onSetKey={setKeyOf}
          loadoutSelector={titlePlace ? undefined : loadoutSelector}
          menu={
            <JutsuLoadoutMenu
              userData={userData}
              equippedCount={loadout.equipped?.length ?? 0}
              actions={actions}
              isDisabled={loadout.isChanging}
              canRename={!!titlePlace}
              onReplace={loadout.clearRefusal}
            />
          }
        />
        <p role="status" className="sr-only">
          {loadout.done}
        </p>
      </div>
      {isFilterOpen && (
        <JutsuFilterWindow
          state={filter}
          group={group}
          onGroup={setGroup}
          onClear={clearFilters}
          shownCount={shownCount}
          onClose={() => setIsFilterOpen(false)}
          returnFocusRef={filterToolRef}
        />
      )}
      {titlePlace && createPortal(loadoutSelector, titlePlace)}
      <JutsuDragFollower userJutsus={userJutsus} preview={loadout.preview} />
      {hotkeyDialog}
    </div>
  );
}

/** One tool of the header: an icon on the dark frame, with a count while it is in use. */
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
        "relative flex h-[44px] w-[44px] shrink-0 cursor-pointer items-center justify-center rounded-[10px] outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-current",
        count > 0 && "bg-white/15",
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

/** The tile or slot of a jutsu: the one it was opened from, else where it stands now. */
const findJutsuControl = (root: HTMLElement, { jutsuId, from }: JutsuOpener) => {
  const find = (place: JutsuOpener["from"]) =>
    [...root.querySelectorAll<HTMLElement>(`[data-jutsu-${place}]`)].find(
      (control) => control.getAttribute(`data-jutsu-${place}`) === jutsuId,
    );
  return find(from) ?? find(from === "tile" ? "slot" : "tile");
};

const listTiles = (list: HTMLElement) => [
  ...list.querySelectorAll<HTMLElement>("[data-jutsu-tile]"),
];

/**
 * Where a tile stands in the list's view: that of `jutsuId`, or the first in view when that
 * one is out of sight.
 */
const measurePlace = (list: HTMLElement | null, jutsuId: string | null) => {
  if (!list) return null;
  const { top, bottom } = list.getBoundingClientRect();
  const inView = listTiles(list).filter((tile) => {
    const rect = tile.getBoundingClientRect();
    return rect.bottom > top && rect.top < bottom;
  });
  const tile = inView.find((entry) => entry.dataset.jutsuTile === jutsuId) ?? inView[0];
  const id = tile?.dataset.jutsuTile;
  return id ? { jutsuId: id, offset: tile.getBoundingClientRect().top - top } : null;
};

/** Scrolls a tile back to where it stood, and as far up as it takes to show it whole. */
const restorePlace = (
  list: HTMLElement,
  { jutsuId, offset }: NonNullable<ReturnType<typeof measurePlace>>,
) => {
  const tile = listTiles(list).find((entry) => entry.dataset.jutsuTile === jutsuId);
  if (!tile) return;
  const outer = list.getBoundingClientRect();
  const inner = tile.getBoundingClientRect();
  const highest = Math.max(0, outer.height - inner.height);
  list.scrollTop += inner.top - outer.top - Math.min(offset, highest);
};

/** A jutsu taken out of the loadout meanwhile has no slot to be dragged from any more. */
const isDraggedFrom = (row: UserJutsuWithRelations, from: JutsuOpener["from"]) =>
  from === "tile" || row.equipped;

const NO_LOCKS: JutsuLocks = new Map();

/** The opened jutsu and which of its two places it was opened from. */
type JutsuOpener = { jutsuId: string; from: "tile" | "slot" };

interface JutsuWindowProps<M extends string> {
  /** What the window can show, in the header's switch. */
  modes: readonly { value: M; label: string; icon: LucideIcon }[];
  mode: M;
  onModeChange: (mode: M) => void;
  userData: NonNullable<UserWithRelations>;
  /** The server's clock in epoch ms. */
  serverNow: number;
  /** Every owned jutsu, for the loadout, transfers and the opened one. */
  userJutsus: UserJutsuWithRelations[] | undefined;
  /** The owned jutsu that pass the filters the server applies. */
  listedJutsus: UserJutsuWithRelations[] | undefined;
  isUpdatingList: boolean;
  /** Set when there is nothing to show because a read failed. */
  readError: { onRetry: () => void; isRetrying: boolean } | null;
  /** What cannot be used now; undefined until everything it depends on is read. */
  locks: JutsuLocks | undefined;
  /** The active loadout with its stored order, which may list jutsu not equipped now. */
  loadout: { loadoutId: string; jutsuIds: string[] } | undefined;
  isLoadoutUnavailable: boolean;
  /**
   * An element in the page's title row that takes the loadout menu while the window is
   * narrow. Without one the menu stays in the action bar.
   */
  loadoutPlace?: HTMLElement | null;
  favorites: ReturnType<typeof useFavoriteJutsu>;
  filter: JutsuFilteringState;
  actions: JutsuActions;
  /** The jutsu the player has made a reskin for, in use or not. */
  reskinnedJutsuIds: string[];
  transferAllowance: ReturnType<typeof getJutsuTransferAllowance>;
}
