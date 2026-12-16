import { afterEach, describe, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render } from "@testing-library/react";
import { createStore, Provider as JotaiProvider } from "jotai";
import * as client from "@/app/_trpc/client";
import { BLACKSTEEL_CHAPTERS, BLACKSTEEL_PYRAMID_QUEST_ID } from "@/drizzle/constants";
import { academyQuestIdsAtom } from "@/hooks/useStoryGuidance";
import { AcademyLessonsSync } from "@/layout/AcademyLessonsSync";
import * as StatsDistributionForm from "@/layout/StatsDistributionForm";
import { calcLevelRequirements } from "@/libs/profile";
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
  it("syncs lesson ids while a chapter is ready and clears stale values on transitions, errors and unmount", () => {
    const store = createStore();
    let user = geninAtPyramid();
    let queryResult: { data?: { id: string }[]; isError?: boolean } = {
      data: [{ id: chapterQuestId(17) }],
      isError: false,
    };

    mockUserContextValue(() => ({ data: user }));
    Object.assign(vi.spyOn(client, "api" as never), {
      quests: {
        specificQuests: {
          useQuery: () => queryResult,
        },
      },
    });

    const view = render(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toEqual([chapterQuestId(17)]);

    // A new level's query key starts with data undefined: clear instead of keeping the old list.
    queryResult = { data: undefined, isError: false };
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toBeUndefined();

    // Populate again, then verify a query error clears stale cached data.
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

    // Populate again, then leave chapterReady while cached query data still lingers.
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
    expect(store.get(academyQuestIdsAtom)).toBeUndefined();

    // Populate again, then unmount: cleanup clears the atom.
    user = geninAtPyramid();
    view.rerender(
      <JotaiProvider store={store}>
        <AcademyLessonsSync />
      </JotaiProvider>,
    );
    expect(store.get(academyQuestIdsAtom)).toEqual([BLACKSTEEL_PYRAMID_QUEST_ID]);

    view.unmount();
    expect(store.get(academyQuestIdsAtom)).toBeUndefined();
  });
});

describe("AssignExperienceScreen", () => {
  it("opens the Simple tab when the Academy does not list the chapter and unassigned XP covers a level", () => {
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
