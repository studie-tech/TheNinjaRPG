import { afterEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { BLACKSTEEL_CHAPTERS, BLACKSTEEL_PYRAMID_QUEST_ID } from "@/drizzle/constants";
import { academyQuestIdsAtom } from "@/hooks/useStoryGuidance";
import { AcademyLessonsSync } from "@/layout/AcademyLessonsSync";
import * as ContentBox from "@/layout/ContentBox";
import * as ContentFilteringModule from "@/layout/ContentFiltering";
import * as QuestPicker from "@/layout/QuestPicker";
import * as StatsDistributionForm from "@/layout/StatsDistributionForm";
import { calcLevelRequirements } from "@/libs/profile";
import { AcademyScreen } from "@/screens/academy/AcademyScreen";
import { AssignExperienceScreen } from "@/screens/profile/experience/AssignExperienceScreen";
import { mockUserContextValue } from "../setup/userContext";

const chapterQuestId = (number: number) => {
  const found = BLACKSTEEL_CHAPTERS.find((entry) => entry.chapter === number);
  if (!found) throw new Error(`missing chapter ${number}`);
  return found.questId;
};

/** A Genin who finished chapter 16's deployment and has not taken the Battle Pyramid follow-up. */
const geninAtPyramid = (overrides: Record<string, unknown> = {}) => {
  const level = (overrides.level as number | undefined) ?? 26;
  const completedQuests = [8, 9, 10, 11, 12, 13, 14, 15, 16].map((n) => ({
    questId: chapterQuestId(n),
    completed: 1,
  }));
  return {
    userId: "genin-user",
    rank: "GENIN",
    level,
    experience: calcLevelRequirements(level) - 10,
    earnedExperience: 0,
    guidanceLevel: "FULL",
    seenIntros: [],
    curHealth: 100,
    maxHealth: 100,
    curChakra: 100,
    maxChakra: 100,
    curStamina: 100,
    maxStamina: 100,
    village: { name: "Hyorin" },
    userQuests: [],
    completedQuests,
    loadout: { jutsuIds: [] },
    tutorialStep: 100,
    tutorialOn: false,
    ...overrides,
  };
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AcademyLessonsSync", () => {
  it("holds pending as null, syncs lesson ids while ready, fails open on errors, and leaves shell cleanup untouched on unmount", () => {
    const store = createStore();
    let user: ReturnType<typeof geninAtPyramid> | undefined;
    let queryCalls = 0;
    const queryOptions: Array<Record<string, unknown> | undefined> = [];
    let queryResult: { data?: { id: string }[]; isError?: boolean } = {
      data: undefined,
      isError: false,
    };

    mockUserContextValue(() => ({ data: user }));
    Object.assign(vi.spyOn(client, "api" as never), {
      quests: {
        specificQuests: {
          useQuery: (_input: unknown, options?: Record<string, unknown>) => {
            queryCalls += 1;
            queryOptions.push(options);
            return queryResult;
          },
        },
      },
    });

    // Before the user loads, the sync marks pending (`null`) without touching tRPC.
    const view = render(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toBeNull();
    expect(queryCalls).toBe(0);

    // Once a chapter looks ready and the query is still in flight, stay pending (`null`).
    user = geninAtPyramid();
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toBeNull();
    expect(queryCalls).toBe(1);
    expect(queryOptions.at(-1)).toEqual({
      staleTime: Infinity,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
    });

    // Verified response populates the list.
    queryResult = { data: [{ id: chapterQuestId(17) }], isError: false };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    const firstList = store.get(academyQuestIdsAtom);
    expect(firstList).toEqual([chapterQuestId(17)]);

    // A refetch returning a fresh array with identical quest IDs preserves the atom reference.
    const onAtomChange = vi.fn();
    const unsubscribe = store.sub(academyQuestIdsAtom, onAtomChange);
    queryResult = { data: [{ id: chapterQuestId(17) }], isError: false };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toBe(firstList);
    expect(onAtomChange).not.toHaveBeenCalled();

    // Changing the returned quest IDs replaces the reference and notifies subscribers.
    queryResult = {
      data: [{ id: chapterQuestId(17) }, { id: BLACKSTEEL_PYRAMID_QUEST_ID }],
      isError: false,
    };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toEqual([
      chapterQuestId(17),
      BLACKSTEEL_PYRAMID_QUEST_ID,
    ]);
    expect(onAtomChange).toHaveBeenCalledTimes(1);
    unsubscribe();

    // A new level's query key starts with data undefined: switch to pending (`null`).
    queryResult = { data: undefined, isError: false };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toBeNull();

    // Populate again, then verify a query error clears stale cached data and fails open (`undefined`).
    queryResult = { data: [{ id: BLACKSTEEL_PYRAMID_QUEST_ID }], isError: false };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toEqual([BLACKSTEEL_PYRAMID_QUEST_ID]);

    queryResult = { data: [{ id: BLACKSTEEL_PYRAMID_QUEST_ID }], isError: true };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toBeUndefined();

    // Populate again, then leave chapterReady: clears stale list back to pending (`null`).
    queryResult = { data: [{ id: BLACKSTEEL_PYRAMID_QUEST_ID }], isError: false };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toEqual([BLACKSTEEL_PYRAMID_QUEST_ID]);

    user = geninAtPyramid({
      userQuests: [{ questId: BLACKSTEEL_PYRAMID_QUEST_ID, completed: 0 }],
    });
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toBeNull();

    // Unmounting leaves the shell's pending `null` intact without notifying subscribers.
    const onUnmountChange = vi.fn();
    const unsubscribeUnmount = store.sub(academyQuestIdsAtom, onUnmountChange);
    view.unmount();
    expect(store.get(academyQuestIdsAtom)).toBeNull();
    expect(onUnmountChange).not.toHaveBeenCalled();
    unsubscribeUnmount();
  });
});

describe("AssignExperienceScreen", () => {
  it("opens the Simple tab while loading or when the Academy does not list the chapter and unassigned XP covers a level", () => {
    const receivedInitialTabs: Array<string | undefined> = [];
    vi.spyOn(StatsDistributionForm, "default").mockImplementation((({
      initialTab,
    }: {
      initialTab?: string;
    }) => {
      receivedInitialTabs.push(initialTab);
      return null;
    }) as never);

    mockUserContextValue({
      data: geninAtPyramid({ earnedExperience: 100 }),
    });

    const queryClient = new QueryClient();
    const trpcClient = client.api.createClient({ links: [] });

    // While the Academy list is still loading (`null`), the dock falls through to assignXp.
    const loadingStore = createStore();
    loadingStore.set(academyQuestIdsAtom, null);
    const loading = render(
      <client.api.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <JotaiProvider store={loadingStore}>
            <AssignExperienceScreen />
          </JotaiProvider>
        </QueryClientProvider>
      </client.api.Provider>,
    );
    expect(receivedInitialTabs.at(-1)).toBe("Simple");
    loading.unmount();

    // Chapter follow-up is not listed at the Academy, so the dock falls through to assignXp.
    const unlistedStore = createStore();
    unlistedStore.set(academyQuestIdsAtom, [chapterQuestId(17)]);
    const first = render(
      <client.api.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <JotaiProvider store={unlistedStore}>
            <AssignExperienceScreen />
          </JotaiProvider>
        </QueryClientProvider>
      </client.api.Provider>,
    );
    expect(receivedInitialTabs.at(-1)).toBe("Simple");
    first.unmount();

    // When the Academy does list the quest, chapterReady takes priority over assignXp.
    const listedStore = createStore();
    listedStore.set(academyQuestIdsAtom, [BLACKSTEEL_PYRAMID_QUEST_ID]);
    render(
      <client.api.Provider client={trpcClient} queryClient={queryClient}>
        <QueryClientProvider client={queryClient}>
          <JotaiProvider store={listedStore}>
            <AssignExperienceScreen />
          </JotaiProvider>
        </QueryClientProvider>
      </client.api.Provider>,
    );
    expect(receivedInitialTabs.at(-1)).toBeUndefined();
  });
});

describe("AcademyScreen", () => {
  it("hides the level-locked chapter introduction when filtering to completed quests", () => {
    const receivedIntros: Array<string | undefined> = [];
    vi.spyOn(ContentBox, "default").mockImplementation(
      ({ children }: { children: ReactNode }) => <div>{children}</div>,
    );
    vi.spyOn(QuestPicker, "default").mockImplementation((({
      questType,
      introduction,
    }: {
      questType: string;
      introduction?: string;
    }) => {
      if (questType === "starter") receivedIntros.push(introduction);
      return null;
    }) as never);
    vi.spyOn(ContentFilteringModule, "ContentFiltering").mockImplementation(
      (() => null) as never,
    );

    let completed: boolean | undefined = false;
    vi.spyOn(ContentFilteringModule, "useContentFiltering").mockImplementation((() => ({
      values: { completed },
    })) as never);

    // Genin at level 22 with chapters 8-15 done: Chapter 16 is locked behind level 24.
    const lockedCompletedQuests = [8, 9, 10, 11, 12, 14, 15].map((n) => ({
      questId: chapterQuestId(n),
      completed: 1,
    }));
    mockUserContextValue({
      data: geninAtPyramid({
        level: 22,
        completedQuests: lockedCompletedQuests,
        offence: 10,
        defence: 10,
        strength: 10,
        speed: 10,
        intelligence: 10,
        willpower: 10,
      }),
    });

    const store = createStore();
    const view = render(
      <JotaiProvider store={store}>
        <AcademyScreen />
      </JotaiProvider>,
    );
    expect(receivedIntros.at(-1)).toContain("Chapter 16");

    // Switching to "Completed" hides the level-locked unlock notice.
    completed = true;
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyScreen />
      </JotaiProvider>,
    );
    expect(receivedIntros.at(-1)).toBeUndefined();

    // Switching to "All" shows the level-locked unlock notice again.
    completed = undefined;
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyScreen />
      </JotaiProvider>,
    );
    expect(receivedIntros.at(-1)).toContain("Chapter 16");
  });
});
