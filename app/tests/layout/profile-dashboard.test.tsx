import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import { createStore, Provider } from "jotai";
import * as client from "@/app/_trpc/client";
import {
  BLACKSTEEL_CHAPTERS,
  BLACKSTEEL_DEBRIEF_QUEST_ID,
  TUTORIAL_STEPS_COUNT,
} from "@/drizzle/constants";
import * as activityStreaks from "@/hooks/useActivityStreaks";
import * as bankInterest from "@/hooks/useBankInterest";
import * as claimStreakDay from "@/hooks/useClaimStreakDay";
import * as sectorVillage from "@/hooks/useSectorVillage";
import * as LevelUpBtn from "@/layout/LevelUpBtn";
import * as Logbook from "@/layout/Logbook";
import ProfileDashboard from "@/layout/ProfileDashboard";
import * as RewardChoice from "@/layout/RewardChoice";
import { academyQuestIdsAtom } from "@/libs/academyLessons";
import * as userContext from "@/utils/UserContext";

const now = Date.now();
const user = {
  userId: "player",
  username: "Player",
  status: "AWAKE",
  level: 10,
  experience: 0,
  earnedExperience: 0,
  rank: "GENIN",
  sector: 1,
  village: null,
  villageId: null,
  isOutlaw: false,
  occupation: "CRAFTING",
  activeRaids: [],
  userQuests: [],
  dashboardContentPriority: null,
};
const query = (data: unknown) => ({
  data,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
});

beforeEach(() => {
  vi.spyOn(userContext, "useRequiredUserData").mockReturnValue({
    data: user,
    timeDiff: 0,
  } as never);
  vi.spyOn(sectorVillage, "useSectorVillage").mockReturnValue({
    sectorVillage: undefined,
    isLoading: false,
  } as never);
  vi.spyOn(activityStreaks, "useActivityStreaks").mockReturnValue(
    query({ streaks: [] }) as never,
  );
  vi.spyOn(claimStreakDay, "useClaimStreakDay").mockReturnValue({} as never);
  vi.spyOn(bankInterest, "usePendingBankInterest").mockReturnValue(
    query({ totalPending: 0, records: [] }) as never,
  );
  vi.spyOn(bankInterest, "useClaimBankInterest").mockReturnValue({} as never);
  vi.spyOn(LevelUpBtn, "default").mockImplementation(() => null);
  vi.spyOn(RewardChoice, "PendingRewardChoices").mockImplementation(() => null);
  vi.spyOn(Logbook, "LogbookActive").mockImplementation(() => null);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    profile: {
      getDashboard: { useQuery: () => query({ candidates: [], raidRewards: [] }) },
      getSidebarTimers: {
        useQuery: () =>
          query({
            imbuement: {
              imbuedName: "Flame Seal",
              targetName: "Kunai",
              craftingStartedAt: new Date(now - 60_000),
              craftingFinishedAt: new Date(now + 60_000),
            },
          }),
      },
    },
    hunting: { getSession: { useQuery: () => query(undefined) } },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("links an in-progress imbuement to the occupation page where imbuing runs", () => {
  render(<ProfileDashboard />);
  const row = screen.getByText("Imbuing").closest("div")!.parentElement!;
  const link = within(row.parentElement!).getByRole("link", { name: /View/ });
  expect(link.getAttribute("href")).toBe("/occupation");
});

it.each(["FULL", "HINTS", "OFF"])(
  "checks Academy availability for the Debrief handoff with %s guidance",
  (guidanceLevel) => {
    const store = createStore();
    vi.spyOn(userContext, "useRequiredUserData").mockReturnValue({
      data: {
        ...user,
        level: 24,
        tutorialStep: TUTORIAL_STEPS_COUNT,
        guidanceLevel,
        completedQuests: BLACKSTEEL_CHAPTERS.filter((c) => c.chapter <= 16).map(
          ({ questId }) => ({ questId, completed: 1 }),
        ),
      },
      timeDiff: 0,
    } as never);
    render(
      <Provider store={store}>
        <ProfileDashboard />
      </Provider>,
    );
    const logbook = within(screen.getByRole("region", { name: "Active quests" }));
    const link = () => logbook.queryByRole("link", { name: "Open Academy" });
    expect(link()).toBeNull();
    act(() => store.set(academyQuestIdsAtom, [BLACKSTEEL_DEBRIEF_QUEST_ID]));
    expect(screen.queryByText("Continue the story")).toBeNull();
    if (guidanceLevel === "OFF") {
      expect(link()).toBeNull();
      return;
    }
    expect(link()?.getAttribute("href")).toBe("/academy");
    expect(logbook.getByText("Debrief")).toBeTruthy();
    act(() => store.set(academyQuestIdsAtom, null));
    expect(link()).toBeNull();
    act(() => store.set(academyQuestIdsAtom, []));
    expect(link()).toBeNull();
  },
);

for (const guidanceLevel of ["HINTS", "FULL"] as const) {
  it(`respects ${guidanceLevel} guidance for the ready chapter handoff`, () => {
    vi.spyOn(userContext, "useRequiredUserData").mockReturnValue({
      data: {
        ...user,
        level: 5,
        tutorialOn: true,
        tutorialStep: TUTORIAL_STEPS_COUNT,
        guidanceLevel,
        completedQuests: [],
      },
      timeDiff: 0,
    } as never);

    render(<ProfileDashboard />);
    const continuation = screen.queryByRole("link", { name: "Continue story" });
    if (guidanceLevel === "FULL") {
      expect(continuation?.getAttribute("href")).toBe("/academy");
      expect(screen.getByText("A letter from Lemu")).toBeTruthy();
    } else {
      expect(continuation).toBeNull();
      expect(screen.queryByText("Continue the story")).toBeNull();
    }
  });
}
