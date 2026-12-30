"use client";

import { BookOpen, GraduationCap, Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Jutsu, UserItemWithItem, UserJutsuWithRelations } from "@/drizzle/schema";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import type { useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import { useIsNarrow } from "@/hooks/useIsNarrow";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import { useJutsuDragSource } from "@/hooks/useJutsuDrag";
import type { JutsuLesson } from "@/hooks/useJutsuLesson";
import type { JutsuListView, JutsuMode } from "@/hooks/useJutsuListView";
import { useJutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import { useJutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import { useJutsuSections } from "@/hooks/useJutsuSections";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { JutsuTrainingPlace } from "@/hooks/useJutsuTrainingOffer";
import type { LearnableJutsu } from "@/hooks/useLearnableJutsu";
import { findJutsuControl, useOpenedJutsu } from "@/hooks/useOpenedJutsu";
import { useUntold } from "@/hooks/useUntold";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { useHotkeyAssignment } from "@/layout/HotkeyControls";
import { FRAME_SURFACE } from "@/layout/items/controls";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import { JutsuActionBar } from "@/layout/jutsus/JutsuActionBar";
import { JutsuTrainingFoot } from "@/layout/jutsus/JutsuBarStatus";
import {
  type JutsuDetailsAction,
  type JutsuMenu,
  JutsuMenuEntries,
} from "@/layout/jutsus/JutsuContextMenu";
import { JutsuDragFollower, JutsuListDrop } from "@/layout/jutsus/JutsuDragFollower";
import { JutsuFilterWindow } from "@/layout/jutsus/JutsuFilterWindow";
import { JutsuHeader, useJutsuSearch } from "@/layout/jutsus/JutsuHeader";
import { JutsuHoverSummary } from "@/layout/jutsus/JutsuHoverSummary";
import { JutsuLists } from "@/layout/jutsus/JutsuLists";
import { JutsuLoadoutMenu } from "@/layout/jutsus/JutsuLoadoutMenu";
import {
  getJutsuLock,
  JutsuOpenDetails,
  JutsuUnreadDetails,
} from "@/layout/jutsus/JutsuOpenDetails";
import { JutsuQueueRow } from "@/layout/jutsus/JutsuQueueRow";
import { JutsuCategoryStrip, JutsuGroupStrip } from "@/layout/jutsus/JutsuStrips";
import { JutsuTrainingChip } from "@/layout/jutsus/JutsuTrainingChip";
import type { JutsuTransferHistory } from "@/layout/jutsus/JutsuTransferDialog";
import { compareByLoadoutOrder } from "@/libs/jutsu";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import { matchesJutsuListFilter } from "@/libs/jutsuSections";
import type { JutsuTrainingAccess } from "@/libs/jutsuTraining";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { isOverlayOpen, isTyping } from "@/utils/dom";
import { canChangeContent, getContentRole } from "@/utils/permissions";

/**
 * The player's jutsu in one framed window: the three lists in the header, categories at the
 * sides, the scrolling list with the details of the opened jutsu beside it, and the loadout
 * at the foot. Narrow windows show the details over the list. Training and changes of the
 * loadout wait for each other, as a newly learned jutsu is equipped at once; of what came of
 * them only the last is told.
 */
export function JutsuWindow({
  view,
  hasLoadout,
  userData,
  userItems,
  userJutsus,
  listedJutsus,
  isUpdatingList,
  readError,
  learnable,
  locks,
  access,
  loadout: activeLoadout,
  isLoadoutUnavailable,
  titlePlace: givenPlace,
  favorites,
  actions,
  training: queue,
  trainingAccess,
  lesson,
  reskinnedJutsuIds,
  transferHistory,
}: JutsuWindowProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const filterToolRef = useRef<HTMLButtonElement>(null);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isSelectingLoadout, setIsSelectingLoadout] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);

  const { mode, category, group } = view;
  const { serverNow } = queue;
  // Hidden content is only for its editors, like in battle.
  const canSeeHidden = canChangeContent(getContentRole(userData));
  const isVisible = ({ jutsu }: UserJutsuWithRelations) =>
    canSeeHidden || !jutsu.hidden;

  const loadout = useJutsuLoadoutControl({
    userData,
    userJutsus,
    loadout: activeLoadout,
    isBusy: isSelectingLoadout || actions.isPending || queue.isPending,
    onSubmit: queue.clearOutcome,
  });
  const isBusy = loadout.isChanging;
  const opened = useOpenedJutsu({
    rootRef,
    listRef,
    headingRef,
    userJutsus,
    catalogue: learnable.jutsus,
    onOpen: () => {
      // What was said about the jutsu before does not belong to this one.
      loadout.clearRefusal();
      queue.clearRefusal();
      actions.clearFeedback();
    },
  });
  const { openId, row: openRow, uncoverList } = opened;
  const training: JutsuTraining = {
    ...queue,
    start: async (jutsuId, levels) => {
      if (isBusy) return false;
      loadout.clearRefusal();
      const isStarted = await queue.start(jutsuId, levels);
      // The lesson goes on at the queue.
      if (isStarted && lesson.isOn && jutsuId === lesson.jutsuId)
        opened.closeOnly(jutsuId);
      return isStarted;
    },
    cancel: async (job) => {
      if (isBusy) return false;
      loadout.clearRefusal();
      return queue.cancel(job);
    },
    stop: async (jutsuId) => {
      if (isBusy) return false;
      loadout.clearRefusal();
      return queue.stop(jutsuId);
    },
  };

  const {
    hotkeys,
    assign: assignHotkey,
    dialog: hotkeyDialog,
  } = useHotkeyAssignment(
    Object.fromEntries((userJutsus ?? []).map((row) => [row.jutsuId, row.jutsu.name])),
  );
  const setKeyOf = ({ jutsuId, jutsu }: UserJutsuWithRelations) =>
    assignHotkey({ id: jutsuId, name: jutsu.name, kind: "jutsu" });

  const choice = useJutsuPlaceChoice({ rootRef, openRow, loadout });

  // The details explain what was refused about their jutsu, except while a place is chosen,
  // when the player looks at the bar.
  const toldId = userJutsus && opened.jutsu?.id;
  const refusal = useUntold(
    loadout.refusal,
    !choice.row && !!toldId && loadout.refusal?.change.jutsuId === toldId,
  );
  const outcome = useUntold(
    queue.outcome,
    !queue.outcome?.success && !!toldId && queue.outcome?.jutsuId === toldId,
  );
  const feedback = useUntold(actions.feedback, !!toldId);
  // An evolved jutsu takes its details with it.
  const news = actions.evolved ?? feedback;

  const drag = useJutsuDragSource(rootRef, {
    canDrag: (jutsuId, from) => {
      const row = userJutsus?.find((entry) => entry.jutsuId === jutsuId);
      // One taken out of the loadout meanwhile has no slot to be dragged from any more.
      const isThere = !!row && (from === "tile" || row.equipped);
      return hasLoadout && loadout.isReady && !isBusy && isThere;
    },
    onStart: choice.end,
    onDrop: (change) => void loadout.submit(change),
  });

  // A jutsu equipped or taken out from its menu leaves the place that had the focus, which
  // follows it to where it stands in the end: the new place, or the old one after a refusal.
  const [moved, setMoved] = useState<{ jutsuId: string; to: "slot" | "tile" } | null>(
    null,
  );
  useEffect(() => {
    const root = rootRef.current;
    if (!root || !moved) return;
    const isAt = (place: "slot" | "tile") =>
      !!root.querySelector(`[data-jutsu-${place}="${CSS.escape(moved.jutsuId)}"]`);
    // The list to train shows it in both places.
    if (!isAt(moved.to) && isAt(moved.to === "slot" ? "tile" : "slot")) return;
    setMoved(null);
    if (document.activeElement !== document.body) return;
    const control = findJutsuControl(root, { jutsuId: moved.jutsuId, from: moved.to });
    (control ?? listRef.current)?.focus({ preventScroll: true });
  });

  // A dialog asked for from a menu opens with the details, which start anew for it.
  const [asked, setAsked] = useState<AskedAction | null>(null);
  const menuOf =
    (from: "tile" | "slot") =>
    (jutsu: Jutsu, userJutsu?: UserJutsuWithRelations): JutsuMenu =>
    (later) => (
      <JutsuMenuEntries
        later={later}
        jutsu={jutsu}
        userJutsu={userJutsu}
        lock={locks?.get(jutsu.id)}
        hasLoadout={hasLoadout}
        isOpen={openId === jutsu.id}
        hotkey={hotkeys.byAction[jutsu.id]?.toUpperCase()}
        loadout={loadout}
        training={training}
        access={access}
        trainingAccess={trainingAccess}
        lesson={lesson}
        favorites={favorites}
        canChangePlace={!!userJutsu && choice.canAskFor(userJutsu)}
        onOpen={() => opened.show(jutsu.id, from)}
        onArrange={async (type) => {
          const isDone = await loadout.submit({ type, jutsuId: jutsu.id });
          const isInBar = (type === "place") === isDone;
          setMoved({ jutsuId: jutsu.id, to: isInBar ? "slot" : "tile" });
        }}
        onAskPlace={() => {
          opened.show(jutsu.id, from);
          choice.start(userJutsu);
        }}
        onSetKey={() => userJutsu && setKeyOf(userJutsu)}
        onAction={(action) => {
          opened.show(jutsu.id, from);
          setAsked({ jutsuId: jutsu.id, action, count: (asked?.count ?? 0) + 1 });
        }}
      />
    );
  // It is answered once other details are shown.
  if (asked && asked.jutsuId !== openId) setAsked(null);

  const search = useJutsuSearch(view);
  const visibleRows = listedJutsus?.filter(isVisible);
  const listed = {
    mode,
    userJutsus,
    learnable,
    shownJutsuIds: loadout.shownJutsuIds,
    training,
    access,
    locks,
    favoriteJutsuIds: favorites.favoriteJutsuIds,
    lesson,
  };
  const sections = useJutsuSections({
    ...listed,
    rows: visibleRows,
    filter: view.listFilter,
  });
  // The list leaves equipped jutsu out, as the bar shows them.
  const favoriteJutsuIds = new Set(favorites.favoriteJutsuIds);
  const hasEquippedMatch =
    mode === "owned" &&
    !!visibleRows?.some(({ jutsu }) =>
      matchesJutsuListFilter(jutsu, view.listFilter, {
        favoriteJutsuIds,
        locks: locks ?? NO_LOCKS,
      }),
    );
  // What the filters choose from. The catalogue is read page by page, so it is not counted.
  const unfiltered = useJutsuSections({
    ...listed,
    rows: userJutsus?.filter(isVisible),
    filter: UNFILTERED,
  });
  const changeMode = (next: JutsuMode) => {
    uncoverList();
    view.setMode(next);
  };

  // Another choice shows other jutsu, which start at the top.
  const { key: viewKey } = view;
  useLayoutEffect(() => {
    if (viewKey && listRef.current) listRef.current.scrollTop = 0;
  }, [viewKey]);

  useEscapeKey(() => {
    if (drag.cancel()) return true;
    // Menus and dialogs close themselves first, and other fields use the key as well.
    if (isOverlayOpen()) return false;
    const { isSearching } = search;
    if (isSearching && document.activeElement === search.fieldRef.current)
      search.close();
    else if (isTyping()) return false;
    else if (choice.row) choice.cancel();
    else if (openId) opened.close();
    else if (isSearching) search.close();
    else return false;
    return true;
  });

  // The loadout menu and the running training share one place in the page's title row, so
  // both are there or here together and the title row shares out its width once.
  const isNarrow = useIsNarrow(rootRef);
  const titlePlace = (isNarrow && givenPlace) || null;
  const loadoutSelector = hasLoadout && (
    <JutsuLoadoutSelector
      variant="dropdown"
      size="large"
      renamable={!titlePlace}
      disabled={loadout.isPending || actions.isPending || queue.isPending}
      onSelecting={(isSelecting) => {
        setIsSelectingLoadout(isSelecting);
        if (!isSelecting) return;
        choice.end();
        loadout.clearRefusal();
        queue.clearOutcome();
      }}
    />
  );
  const queueRow = (
    <JutsuQueueRow
      id="tutorial-jutsu-queue"
      training={training}
      openId={openId}
      onOpen={(jutsuId) => opened.open(jutsuId, "queue")}
      isBusy={isBusy}
    />
  );
  const chipLook = {
    training: queue,
    isNarrow: !!titlePlace,
    hasWords: !!titlePlace || !search.isSearching,
  };
  // Away from the grounds nothing lists the queue, so the chip itself unfolds it.
  const chip = view.canTrain ? (
    <JutsuTrainingChip
      {...chipLook}
      // In Train the queue itself carries it.
      id={mode === "train" ? undefined : "tutorial-jutsu-queue"}
      onClick={() => changeMode("train")}
    />
  ) : (
    <Popover open={isQueueOpen} onOpenChange={setIsQueueOpen}>
      <PopoverTrigger asChild>
        <JutsuTrainingChip {...chipLook} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Training queue"
        className="@container w-[min(340px,calc(100vw-16px))] overflow-hidden rounded-[14px] p-0"
      >
        <JutsuQueueRow
          training={training}
          openId={openId}
          onOpen={(jutsuId) => {
            setIsQueueOpen(false);
            opened.show(jutsuId, "queue");
          }}
          isBusy={isBusy}
        />
      </PopoverContent>
    </Popover>
  );
  const modes = MODES.filter(({ value }) => view.modes.includes(value)).map((entry) =>
    entry.value === "learn" && mode !== "learn" && lesson.isLearning
      ? { ...entry, id: "tutorial-jutsu-learn" }
      : entry,
  );

  const openJutsu = opened.jutsu;
  const openLock =
    openRow || !openJutsu || !userItems
      ? locks?.get(openId ?? "")
      : getJutsuLock(openJutsu, userData, userItems);

  return (
    <TooltipProvider>
      <div ref={rootRef} data-jutsu-window className="@container">
        <div
          className={cn(
            // Phones leave some 220px to the game's bars above and below. Wide windows are as
            // high as the screen, up to where the list shows five rows of tiles. Shorter
            // screens scroll the page instead of the list alone. The sector layout shows pages
            // in a dialog, which leaves some 200px less.
            "flex h-[clamp(540px,calc(100dvh-220px),760px)] flex-col overflow-hidden rounded-[16px] border shadow-lg @min-[600px]:h-[clamp(600px,calc(100dvh-24px),1000px)] @min-[600px]:in-data-[game-layout=sector]:h-[clamp(560px,calc(100dvh-200px),1000px)]",
            FRAME_SURFACE,
          )}
        >
          <JutsuHeader
            modes={modes}
            view={view}
            search={search}
            chip={titlePlace ? null : chip}
            filterToolRef={filterToolRef}
            onMode={changeMode}
            onSearch={uncoverList}
            onFilter={() => {
              uncoverList();
              setIsFilterOpen(true);
            }}
          />

          {!openId && news && (
            <div className="bg-card text-card-foreground mx-[8px] mb-[6px] shrink-0 rounded-[10px]">
              <FeedbackAlert feedback={news} foreground />
            </div>
          )}

          <div className="flex min-h-0 flex-1 flex-col @min-[600px]:flex-row">
            <JutsuCategoryStrip
              category={category}
              onChange={(next) => {
                uncoverList();
                view.setCategory(next);
              }}
            />
            <div
              data-jutsu-list-area
              className={cn(
                "bg-card text-card-foreground relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[10px]",
                openId && "@min-[600px]:mr-[8px]",
              )}
            >
              {mode === "train" && !isNarrow && queueRow}

              <div className="flex min-h-0 min-w-0 flex-1">
                <JutsuLists
                  ref={listRef}
                  view={view}
                  queue={isNarrow && queueRow}
                  sections={sections}
                  hasEquippedMatch={hasEquippedMatch}
                  isNothingOwned={!!userJutsus && !userJutsus.some(isVisible)}
                  isUpdating={isUpdatingList}
                  readError={readError}
                  learnable={learnable}
                  favorites={favorites}
                  locks={locks}
                  training={training}
                  userData={userData}
                  lessonJutsuId={lesson.isOn ? lesson.jutsuId : undefined}
                  openId={openId}
                  onOpen={(jutsuId) => opened.open(jutsuId, "tile")}
                  menuOf={menuOf("tile")}
                  onLearn={view.canTrain ? () => changeMode("learn") : undefined}
                  onClear={() => {
                    view.clearAll();
                    // This button leaves with the empty list.
                    listRef.current?.focus({ preventScroll: true });
                  }}
                />
                {openJutsu && userJutsus ? (
                  <JutsuOpenDetails
                    key={`${openJutsu.id}-${asked?.count ?? 0}`}
                    jutsu={openJutsu}
                    userJutsu={openRow}
                    training={training}
                    trainingAccess={trainingAccess}
                    access={access}
                    lesson={lesson}
                    userJutsus={userJutsus}
                    userData={userData}
                    serverNow={serverNow}
                    lock={openLock}
                    favorites={favorites}
                    loadout={loadout}
                    isLoadoutUnavailable={isLoadoutUnavailable}
                    choice={choice}
                    isTraining={mode !== "owned"}
                    hasLoadout={hasLoadout}
                    startsWith={asked?.action}
                    actions={actions}
                    usedReskins={reskinnedJutsuIds.length}
                    hasReskinRecord={reskinnedJutsuIds.includes(openJutsu.id)}
                    transferHistory={transferHistory}
                    onSetKey={() => openRow && setKeyOf(openRow)}
                    onClose={opened.close}
                    headingRef={headingRef}
                  />
                ) : (
                  openId && <JutsuUnreadDetails opened={opened} lesson={lesson} />
                )}
              </div>
              <JutsuListDrop />
            </div>
            {!openId && <JutsuGroupStrip group={group} onChange={view.setGroup} />}
          </div>

          {hasLoadout ? (
            <JutsuActionBar
              equipped={(loadout.equipped ?? [])
                .filter(isVisible)
                .sort(compareByLoadoutOrder(loadout.shownJutsuIds))}
              loadout={loadout}
              refusal={refusal}
              outcome={outcome}
              choice={choice}
              serverNow={serverNow}
              locks={locks}
              openId={openId}
              onOpen={(jutsuId) => opened.open(jutsuId, "slot")}
              hotkeys={hotkeys.byAction}
              menuOf={(userJutsu) => menuOf("slot")(userJutsu.jutsu, userJutsu)}
              loadoutSelector={titlePlace ? undefined : loadoutSelector}
              menu={
                <JutsuLoadoutMenu
                  userData={userData}
                  equippedCount={loadout.equipped?.length ?? 0}
                  actions={actions}
                  isDisabled={isBusy}
                  canRename={!!titlePlace}
                  onReplace={() => {
                    loadout.clearRefusal();
                    queue.clearOutcome();
                  }}
                />
              }
            />
          ) : (
            <JutsuTrainingFoot outcome={outcome} />
          )}
          <p role="status" className="sr-only">
            {queue.outcome?.success ? queue.outcome.message : loadout.done}
          </p>
        </div>
        {isFilterOpen && (
          <JutsuFilterWindow
            state={view.filter}
            group={group}
            onGroup={view.setGroup}
            jutsus={
              mode === "learn"
                ? undefined
                : [...unfiltered.owned, ...unfiltered.train].flatMap(({ rows }) =>
                    rows.map(({ jutsu }) => jutsu),
                  )
            }
            hasEquippedMatch={hasEquippedMatch}
            onClear={view.clearFilters}
            shownCount={sections.count}
            hasMore={mode === "learn" && (learnable.hasMore || learnable.isUpdating)}
            onClose={() => setIsFilterOpen(false)}
            returnFocusRef={filterToolRef}
          />
        )}
        {titlePlace &&
          createPortal(
            <>
              {loadoutSelector && (
                <div className="max-w-[min(200px,42vw)] min-w-0 flex-1 empty:hidden">
                  {loadoutSelector}
                </div>
              )}
              {chip}
            </>,
            titlePlace,
          )}
        <JutsuHoverSummary
          frameRef={rootRef}
          openId={openId}
          find={(jutsuId) =>
            userJutsus?.find((row) => row.jutsuId === jutsuId)?.jutsu ??
            learnable.jutsus?.find(({ id }) => id === jutsuId)
          }
        />
        <JutsuDragFollower userJutsus={userJutsus} preview={loadout.preview} />
        {hotkeyDialog}
      </div>
    </TooltipProvider>
  );
}

const NO_LOCKS: JutsuLocks = new Map();

const UNFILTERED = { category: "all", group: null, search: "" } as const;

const MODES = [
  { value: "owned", label: "Owned", icon: BookOpen },
  { value: "train", label: "Train", icon: GraduationCap },
  { value: "learn", label: "To learn", icon: Plus },
] as const;

/** A dialog asked for from a menu; `count` tells two for the same jutsu apart. */
type AskedAction = { jutsuId: string; action: JutsuDetailsAction; count: number };

interface JutsuWindowProps {
  /** Which list is shown and what narrows it. */
  view: JutsuListView;
  /** Whether jutsu are equipped here as well; without it there is no bar at the foot. */
  hasLoadout: boolean;
  userData: NonNullable<UserWithRelations>;
  /** Worn gear counts toward what can be used; undefined until it is read. */
  userItems: UserItemWithItem[] | undefined;
  /** Every owned jutsu, for the loadout, transfers and the opened one. */
  userJutsus: UserJutsuWithRelations[] | undefined;
  /** The owned jutsu that pass the filters the server applies. */
  listedJutsus: UserJutsuWithRelations[] | undefined;
  isUpdatingList: boolean;
  /** Set when there is nothing to show because a read failed. */
  readError: { onRetry: () => void; isRetrying: boolean } | null;
  learnable: LearnableJutsu;
  /** What cannot be used now; undefined until everything it depends on is read. */
  locks: JutsuLocks | undefined;
  /** What decides which jutsu can be trained; undefined until it is read. */
  access: JutsuTrainingAccess | undefined;
  /** The active loadout with its stored order, which may list jutsu not equipped now. */
  loadout: { loadoutId: string; jutsuIds: string[] } | undefined;
  isLoadoutUnavailable: boolean;
  /**
   * An element in the page's title row that takes the loadout menu and the running training
   * while the window is narrow. Without one they stay in the window.
   */
  titlePlace: HTMLElement | null;
  favorites: ReturnType<typeof useFavoriteJutsu>;
  actions: JutsuActions;
  training: JutsuTraining;
  /** Whether training can be started where the player stands. */
  trainingAccess: JutsuTrainingPlace;
  lesson: JutsuLesson;
  /** The jutsu the player has made a reskin for, in use or not. */
  reskinnedJutsuIds: string[];
  transferHistory: JutsuTransferHistory;
}
