"use client";

import { BookOpen, GraduationCap, Plus } from "lucide-react";
import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { Jutsu, UserItemWithItem, UserJutsuWithRelations } from "@/drizzle/schema";
import { useDoublePressFilter } from "@/hooks/useDoublePressFilter";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import type { useFavoriteJutsu } from "@/hooks/useFavoriteJutsu";
import { useFocusKeeper } from "@/hooks/useFocusKeeper";
import { useIsNarrow } from "@/hooks/useIsNarrow";
import type { JutsuActions } from "@/hooks/useJutsuActions";
import { useJutsuDragSource } from "@/hooks/useJutsuDrag";
import type { JutsuLesson } from "@/hooks/useJutsuLesson";
import type { JutsuListView, JutsuMode } from "@/hooks/useJutsuListView";
import { useJutsuLoadoutControl } from "@/hooks/useJutsuLoadoutControl";
import { useJutsuPlaceChoice } from "@/hooks/useJutsuPlaceChoice";
import { useJutsuSections } from "@/hooks/useJutsuSections";
import { useJutsuSteps } from "@/hooks/useJutsuSteps";
import type { JutsuTraining } from "@/hooks/useJutsuTraining";
import type { JutsuTrainingPlace } from "@/hooks/useJutsuTrainingOffer";
import type { LearnableJutsu } from "@/hooks/useLearnableJutsu";
import { useOpenedJutsu } from "@/hooks/useOpenedJutsu";
import { FeedbackAlert } from "@/layout/FeedbackAlert";
import { useHotkeyAssignment } from "@/layout/HotkeyControls";
import { FRAME_SURFACE } from "@/layout/items/controls";
import JutsuLoadoutSelector from "@/layout/JutsuLoadoutSelector";
import { JutsuActionBar } from "@/layout/jutsus/JutsuActionBar";
import { JutsuNews } from "@/layout/jutsus/JutsuBarStatus";
import {
  type JutsuDetailsAction,
  type JutsuMenu,
  JutsuMenuEntries,
} from "@/layout/jutsus/JutsuContextMenu";
import { JutsuDragFollower, JutsuListDrop } from "@/layout/jutsus/JutsuDragFollower";
import { JutsuFilterPopover } from "@/layout/jutsus/JutsuFilterPopover";
import { JutsuHeader, useJutsuSearch } from "@/layout/jutsus/JutsuHeader";
import { JutsuHoverSummary } from "@/layout/jutsus/JutsuHoverSummary";
import { JutsuLists } from "@/layout/jutsus/JutsuLists";
import { JutsuLoadoutMenu } from "@/layout/jutsus/JutsuLoadoutMenu";
import {
  JutsuLoadoutLine,
  JutsuLoadoutSheet,
  JutsuSheetBackground,
} from "@/layout/jutsus/JutsuLoadoutSheet";
import { getJutsuLock, JutsuOpenDetails } from "@/layout/jutsus/JutsuOpenDetails";
import { JutsuQueueRow } from "@/layout/jutsus/JutsuQueueRow";
import { JutsuCategoryStrip } from "@/layout/jutsus/JutsuStrips";
import { JutsuTrainingChip } from "@/layout/jutsus/JutsuTrainingChip";
import type { JutsuTransferHistory } from "@/layout/jutsus/JutsuTransferDialog";
import { placeJutsuNews } from "@/layout/jutsus/jutsuNews";
import { compareByLoadoutOrder } from "@/libs/jutsu";
import type { JutsuLocks } from "@/libs/jutsuRequirements";
import { getFoldedSectionKey, matchesJutsuListFilter } from "@/libs/jutsuSections";
import type { JutsuTrainingAccess } from "@/libs/jutsuTraining";
import { cn } from "@/libs/shadui";
import type { UserWithRelations } from "@/routers/profile";
import { isFocusLost, isOverlayOpen, isTyping } from "@/utils/dom";
import { canChangeContent, getContentRole } from "@/utils/permissions";

/**
 * The player's jutsu in one framed window: the three lists in the header, categories beside
 * the scrolling list, and under the owned ones the loadout, which narrow windows keep in a
 * sheet behind one line. The details of a jutsu are a dialog over it. Training and changes of
 * the loadout wait for each other, as a newly learned jutsu is equipped at once; of what came of
 * them only the last is told, in one place (see placeJutsuNews).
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
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isSelectingLoadout, setIsSelectingLoadout] = useState(false);
  const [isQueueOpen, setIsQueueOpen] = useState(false);
  /** The player opened the sheet with the loadout. */
  const [isSheetAsked, setIsSheetAsked] = useState(false);
  const isNarrow = useIsNarrow(rootRef);

  const { mode, category, group } = view;
  // The lists to train and to learn from are for training alone.
  const showsLoadout = hasLoadout && mode === "owned";
  const hasSheet = showsLoadout && isNarrow;
  if (isSheetAsked && !hasSheet) setIsSheetAsked(false);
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
    onSubmit: () => {
      queue.clearOutcome();
      actions.clearFeedback();
    },
  });
  const isBusy = loadout.isChanging;
  /** Something else is about to be tried, so what was said before is over. */
  const clearOutcomes = () => {
    loadout.clearRefusal();
    queue.clearOutcome();
    actions.clearFeedback();
  };
  // The actions end only their own messages as they start.
  const onActionStart = useEffectEvent(() => {
    loadout.clearRefusal();
    queue.clearOutcome();
  });
  useEffect(() => {
    if (actions.isPending) onActionStart();
  }, [actions.isPending]);
  const opened = useOpenedJutsu({
    rootRef,
    listRef,
    userJutsus,
    catalogue: learnable.jutsus,
    onOpen: (before) => {
      // What was refused about the jutsu before was read there. A late answer about another
      // one names it and goes on with the player, who may be stepping quickly.
      const isOver = (jutsuId?: string) => !before || !jutsuId || jutsuId === before;
      if (isOver(loadout.refusal?.change.jutsuId)) loadout.clearRefusal();
      if (isOver(queue.outcome?.jutsuId)) queue.clearRefusal();
      actions.clearFeedback();
    },
    onClose: () => {
      loadout.clearRefusal();
      queue.clearRefusal();
      actions.clearFeedback();
    },
  });
  const { openId, row: openRow } = opened;
  const training: JutsuTraining = {
    ...queue,
    start: async (jutsu, levels) => {
      if (isBusy) return false;
      clearOutcomes();
      const isStarted = await queue.start(jutsu, levels);
      // The lesson goes on at the queue.
      if (isStarted && lesson.isOn && jutsu.id === lesson.jutsuId)
        opened.closeOnly(jutsu.id);
      return isStarted;
    },
    cancel: async (job) => {
      if (isBusy) return false;
      clearOutcomes();
      return queue.cancel(job);
    },
    stop: async (running) => {
      if (isBusy) return false;
      clearOutcomes();
      return queue.stop(running);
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

  const choice = useJutsuPlaceChoice({
    rootRef,
    userJutsus,
    openId,
    openRow,
    loadout,
    onStart: () => {
      clearOutcomes();
      setIsSheetAsked(false);
      if (openId) opened.closeOnly(openId);
    },
  });
  const isSheetOpen = hasSheet && (isSheetAsked || !!choice.row);
  const closeSheet = () => {
    setIsSheetAsked(false);
    if (choice.row) choice.cancel();
    else loadout.clearRefusal();
    queue.clearRefusal();
  };
  /**
   * The open sheet keeps the keyboard to itself, so it has it again once something closes that
   * unfolded from the page's title row.
   */
  const focusSheet = () =>
    rootRef.current
      ?.querySelector<HTMLElement>("[role=dialog]")
      ?.focus({ preventScroll: true });
  const hasTraining = !!queue.running || queue.waiting.length > 0;
  // The chip it unfolds from goes with the last level, or where a list has the queue.
  if (isQueueOpen && (!hasTraining || view.canTrain)) setIsQueueOpen(false);
  const findJutsu = (jutsuId: string) =>
    userJutsus?.find((row) => row.jutsuId === jutsuId)?.jutsu ??
    learnable.jutsus?.find(({ id }) => id === jutsuId);
  const news = placeJutsuNews({
    refusal: loadout.refusal,
    outcome: queue.outcome,
    openId,
    isQueueShown: mode === "train" || isQueueOpen,
  });
  const { refusal, outcome } = news.foot;
  /** The player leaves the queue, and with it what was refused there. */
  const leaveQueue = () => {
    if (news.queue) queue.clearRefusal();
  };
  // An evolved jutsu takes its details with it.
  const feedback = actions.evolved ?? actions.feedback;

  const drag = useJutsuDragSource(rootRef, {
    canDrag: (jutsuId, from) => {
      const row = userJutsus?.find((entry) => entry.jutsuId === jutsuId);
      // One taken out of the loadout meanwhile has no slot to be dragged from any more.
      const isThere = !!row && (from === "tile" || row.equipped);
      return showsLoadout && loadout.isReady && !isBusy && isThere;
    },
    bringsSlots: () => hasSheet && !isSheetOpen,
    onStart: choice.end,
    onDrop: (change) => void loadout.submit(change),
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
        hasLoadout={showsLoadout}
        hotkey={hotkeys.byAction[jutsu.id]?.toUpperCase()}
        loadout={loadout}
        training={training}
        access={access}
        trainingAccess={trainingAccess}
        lesson={lesson}
        favorites={favorites}
        canChangePlace={!!userJutsu && choice.canAskFor(userJutsu)}
        onOpen={() => opened.show(jutsu.id, from)}
        onArrange={(type) => void loadout.submit({ type, jutsuId: jutsu.id })}
        onAskPlace={() => choice.start(userJutsu)}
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
      matchesJutsuListFilter(jutsu, view.listFilter, { favoriteJutsuIds }),
    );
  /** The equipped jutsu the player may see, in the order of their places. */
  const slotted = (loadout.equipped ?? [])
    .filter(isVisible)
    .sort(compareByLoadoutOrder(loadout.shownJutsuIds));
  // What the filters choose from. The catalogue is read page by page, so it is not counted.
  const unfiltered = useJutsuSections({
    ...listed,
    rows: userJutsus?.filter(isVisible),
    filter: UNFILTERED,
  });
  const steps = useJutsuSteps({
    opened,
    listedIds: [...sections.owned, ...sections.train, ...sections.learn]
      // Folded away there is nothing to go on to.
      .filter(
        ({ key }, _index, all) =>
          view.isUnusableShown || key !== getFoldedSectionKey(all),
      )
      .flatMap(({ rows }) => rows.map(({ jutsuId }) => jutsuId)),
    slotIds: slotted.map(({ jutsuId }) => jutsuId),
    hasMore: mode === "learn" && learnable.hasMore,
    readMore: learnable.isReadingMore ? undefined : () => void learnable.readMore(),
  });
  const changeMode = (next: JutsuMode) => {
    choice.end();
    if (next !== mode) leaveQueue();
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
    else if (isSheetAsked) closeSheet();
    else if (isSearching) search.close();
    else return false;
    return true;
  });

  useFocusKeeper({ rootRef, listRef });
  const doublePressFilter = useDoublePressFilter();

  // The loadout menu and the running training share one place in the page's title row, so
  // both are there or here together and the title row shares out its width once.
  const titlePlace = (isNarrow && givenPlace) || null;
  // It keeps its height there in the lists without a loadout, so the window never moves.
  const loadoutSelector = (showsLoadout || (hasLoadout && !!titlePlace)) && (
    <JutsuLoadoutSelector
      variant="dropdown"
      size="large"
      renamable={!titlePlace}
      // Also while a selection is sent, as it can go on in another place meanwhile.
      disabled={isBusy}
      onSelecting={(isSelecting) => {
        setIsSelectingLoadout(isSelecting);
        if (!isSelecting) return;
        choice.end();
        clearOutcomes();
      }}
    />
  );
  const queueRow = (
    <JutsuQueueRow
      id="tutorial-jutsu-queue"
      training={training}
      openId={openId}
      onOpen={(jutsuId) => opened.show(jutsuId, "queue")}
      isBusy={isBusy}
      news={news.queue}
    />
  );
  // Away from the grounds there is no Train tab with the queue, so a chip unfolds it.
  const chip = !view.canTrain && (
    <Popover
      open={isQueueOpen}
      onOpenChange={(isOpen) => {
        if (!isOpen) leaveQueue();
        setIsQueueOpen(isOpen);
      }}
    >
      <PopoverTrigger asChild>
        <JutsuTrainingChip
          training={queue}
          isNarrow={!!titlePlace}
          hasWords={!!titlePlace || !search.isSearching}
        />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        collisionPadding={8}
        aria-label="Training queue"
        // On the queue itself, as its first control would unfold its help over it.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          (event.currentTarget as HTMLElement | null)
            ?.querySelector("section")
            ?.focus();
        }}
        onCloseAutoFocus={(event) => {
          if (isSheetOpen) {
            event.preventDefault();
            return focusSheet();
          }
          if (hasTraining) return;
          // The chip is gone, which would have the focus.
          event.preventDefault();
          if (isFocusLost()) listRef.current?.focus({ preventScroll: true });
        }}
        className="@container relative max-h-(--radix-popover-content-available-height) w-[min(340px,calc(100vw-16px))] overflow-y-auto rounded-[14px] p-0"
      >
        <JutsuQueueRow
          training={training}
          openId={openId}
          onOpen={(jutsuId) => {
            setIsQueueOpen(false);
            setIsSheetAsked(false);
            opened.show(jutsuId, "queue");
          }}
          isBusy={isBusy}
          news={news.queue}
        />
      </PopoverContent>
    </Popover>
  );
  const modes = MODES.filter(({ value }) => view.modes.includes(value)).map((entry) => {
    if (entry.value === mode) return entry;
    if (entry.value === "learn" && lesson.isLearning)
      return { ...entry, id: "tutorial-jutsu-learn" };
    // In Train the queue itself carries it; from the other lists the tab leads there.
    return entry.value === "train" && hasTraining
      ? { ...entry, id: "tutorial-jutsu-queue" }
      : entry;
  });

  const openJutsu = opened.jutsu;
  const openLock =
    openRow || !openJutsu || !userItems
      ? locks?.get(openId ?? "")
      : getJutsuLock(openJutsu, userData, userItems);

  return (
    <TooltipProvider>
      <div
        ref={rootRef}
        data-jutsu-window
        {...doublePressFilter}
        className="@container"
      >
        <div
          className={cn(
            // Phones leave room for what stands above it, the page's title and in the Training
            // Grounds their tabs, which grow with the text, and for the game's bars, of which
            // the lower one is 5rem high, so the window ends in view. Wide windows are as high as the screen,
            // up to where the list shows five rows of tiles. Shorter screens scroll the page
            // instead of the list alone. The sector layout shows pages in a dialog, which
            // leaves some 200px less.
            hasLoadout
              ? "[--above:160px] [--least:340px]"
              : "[--above:calc(100px+11.25rem)] [--least:265px]",
            // Its layers stay among themselves, below the bars of the game.
            "relative isolate flex h-[clamp(var(--least),calc(100dvh-var(--above)-5rem-env(safe-area-inset-top)-env(safe-area-inset-bottom)),760px)] flex-col overflow-hidden rounded-[16px] border shadow-lg @min-[600px]:h-[clamp(600px,calc(100dvh-24px),1000px)] @min-[600px]:in-data-[game-layout=sector]:h-[clamp(560px,calc(100dvh-200px),1000px)]",
            FRAME_SURFACE,
          )}
        >
          <JutsuSheetBackground isNarrow={isNarrow} isCovered={isSheetOpen}>
            <JutsuHeader
              modes={modes}
              view={view}
              search={search}
              chip={titlePlace ? null : chip}
              isFilterOpen={isFilterOpen}
              onFilterOpenChange={setIsFilterOpen}
              onMode={changeMode}
            >
              {isFilterOpen && (
                <JutsuFilterPopover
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
                  hasMore={
                    mode === "learn" && (learnable.hasMore || learnable.isUpdating)
                  }
                />
              )}
            </JutsuHeader>

            {!openId && feedback && (
              <div className="bg-card text-card-foreground mx-[8px] mb-[8px] shrink-0 rounded-[10px]">
                <FeedbackAlert feedback={feedback} foreground />
              </div>
            )}

            {/* The strip, the list and what stands above and below them share their edges. */}
            <div className="flex min-h-0 flex-1 flex-col @min-[600px]:flex-row @min-[600px]:gap-[8px] @min-[600px]:px-[8px]">
              <JutsuCategoryStrip category={category} onChange={view.setCategory} />
              <div
                data-jutsu-list-area
                className="bg-card text-card-foreground relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden @min-[600px]:rounded-[12px]"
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
                    lessonJutsuId={lesson.isOn ? lesson.jutsuId : undefined}
                    openId={openId}
                    onOpen={(jutsuId) => opened.show(jutsuId, "tile")}
                    menuOf={menuOf("tile")}
                    onLearn={view.canTrain ? () => changeMode("learn") : undefined}
                    onClear={view.clearAll}
                  />
                </div>
                {/* In a narrow window the sheet has it. */}
                {!isNarrow && <JutsuListDrop />}
              </div>
            </div>

            {!isSheetOpen && (hasSheet || !showsLoadout) && (refusal || outcome) && (
              <div className="shrink-0 px-[12px] py-[8px]">
                <JutsuNews refusal={refusal} outcome={outcome} />
              </div>
            )}
            {hasSheet ? (
              <JutsuLoadoutLine
                equipped={slotted}
                count={loadout.equipped?.length}
                maxEquip={loadout.maxEquip}
                locks={locks}
                isOpen={isSheetOpen}
                onOpen={() => setIsSheetAsked(true)}
              />
            ) : (
              !showsLoadout && (
                <div aria-hidden className="h-[8px] shrink-0 @max-[600px]:hidden" />
              )
            )}
          </JutsuSheetBackground>

          {showsLoadout && (
            <JutsuLoadoutSheet
              isNarrow={isNarrow}
              isOpen={isSheetOpen}
              onClose={closeSheet}
            >
              <JutsuActionBar
                equipped={slotted}
                loadout={loadout}
                // A closed sheet leaves the news to the line that opens it.
                refusal={hasSheet && !isSheetOpen ? null : refusal}
                outcome={hasSheet && !isSheetOpen ? null : outcome}
                choice={choice}
                serverNow={serverNow}
                locks={locks}
                openId={openId}
                onOpen={(jutsuId) => {
                  setIsSheetAsked(false);
                  opened.show(jutsuId, "slot");
                }}
                hotkeys={hotkeys.byAction}
                menuOf={(userJutsu) => menuOf("slot")(userJutsu.jutsu, userJutsu)}
                loadoutSelector={titlePlace ? undefined : loadoutSelector}
                menu={
                  <JutsuLoadoutMenu
                    userData={userData}
                    equippedCount={loadout.equipped?.length ?? 0}
                    actions={actions}
                    isDisabled={isBusy}
                    isInView={!hasSheet || isSheetOpen}
                    canRename={!!titlePlace}
                    onReplace={clearOutcomes}
                  />
                }
                onClose={hasSheet ? closeSheet : undefined}
              />
            </JutsuLoadoutSheet>
          )}
          <p role="status" className="sr-only">
            {queue.outcome?.success ? queue.outcome.message : loadout.done}
          </p>
        </div>
        {titlePlace &&
          createPortal(
            <>
              {loadoutSelector && (
                // biome-ignore lint/a11y/noStaticElementInteractions: hears where the focus of the menu in it goes
                <div
                  inert={!showsLoadout}
                  onFocus={({ currentTarget, target }) => {
                    // The opened menu stands elsewhere in the page and keeps it.
                    if (isSheetOpen && currentTarget.contains(target)) focusSheet();
                  }}
                  className={cn(
                    "max-w-[min(200px,42vw)] min-w-0 flex-1 empty:hidden",
                    !showsLoadout && "invisible",
                  )}
                >
                  {loadoutSelector}
                </div>
              )}
              {chip}
            </>,
            titlePlace,
          )}
        <JutsuHoverSummary frameRef={rootRef} openId={openId} find={findJutsu} />
        <JutsuDragFollower userJutsus={userJutsus} preview={loadout.preview} />
        {openId && (
          <JutsuOpenDetails
            opened={opened}
            steps={steps}
            asked={asked}
            refusal={news.details}
            training={training}
            trainingAccess={trainingAccess}
            access={access}
            lesson={lesson}
            // Levels given to one the player cannot open would be lost.
            userJutsus={userJutsus?.filter(isVisible) ?? []}
            userData={userData}
            serverNow={serverNow}
            lock={openLock}
            favorites={favorites}
            loadout={loadout}
            isLoadoutUnavailable={isLoadoutUnavailable}
            canMove={choice.canAsk}
            isTraining={mode !== "owned"}
            hasLoadout={showsLoadout}
            actions={actions}
            usedReskins={reskinnedJutsuIds.length}
            hasReskinRecord={reskinnedJutsuIds.includes(openId)}
            transferHistory={transferHistory}
            onAskPlace={() => choice.start()}
            onSetKey={() => openRow && setKeyOf(openRow)}
          />
        )}
        {hotkeyDialog}
      </div>
    </TooltipProvider>
  );
}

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
