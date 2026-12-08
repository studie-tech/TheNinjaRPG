import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import * as skillPoints from "@/hooks/useUnspentSkillPoints";
import * as ContentBox from "@/layout/ContentBox";
import * as LevelUpBtn from "@/layout/LevelUpBtn";
import { Profile } from "@/layout/Profile";
import * as QuestTeams from "@/layout/QuestTeams";
import * as RewardChoice from "@/layout/RewardChoice";
import * as StrengthWeaknesses from "@/layout/StrengthWeaknesses";
import * as WarDashboardNotices from "@/layout/WarDashboardNotices";
import { TUTORIAL_STEPS } from "@/libs/tutorialSteps";
import { mockUserContextValue } from "../setup/userContext";

let user: Record<string, unknown>;
let search: URLSearchParams;

beforeEach(() => {
  localStorage.clear();
  user = {
    userId: "logbook-reader",
    username: "reader",
    rank: "STUDENT",
    level: 1,
    experience: 0,
    money: 1000,
    bank: 1000,
    status: "AWAKE",
    regeneration: 75.6,
    regenAt: new Date(),
    gender: "Other",
    pveFights: 0,
    pvpFights: 0,
    pvpStreak: 0,
    pvpExperience: 0,
    rankedWins: 0,
    rankedBattles: 0,
    rankedLp: 0,
    medicalExperience: 0,
    reputationPoints: 0,
    seichiSilver: 0,
    federalStatus: "NONE",
    villagePrestige: 0,
    isOutlaw: false,
    villageId: null,
    village: { name: "Horizon" },
    sageMasteryExperience: 0,
    rememberProfileTab: false,
    tutorialOn: true,
    tutorialStep: TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward"),
    userQuests: [],
    questData: [],
  };
  mockUserContextValue(() => ({ data: user, timeDiff: 0, notifications: [] }));
  const emptyQuery = { useQuery: () => ({ data: undefined }) };
  Object.assign(vi.spyOn(client, "api" as never), {
    marriage: { getMarriedUsers: emptyQuery },
    pvpRank: { getCurrentTopPlayers: emptyQuery },
    quests: {
      getAchievementCatalogue: {
        useQuery: () => ({
          data: undefined,
          isLoading: true,
          refetch: () => undefined,
        }),
      },
    },
  });
  search = new URLSearchParams();
  vi.spyOn(navigation, "useSearchParams").mockImplementation(() => search as never);
  vi.spyOn(skillPoints, "useUnspentSkillPoints").mockReturnValue(0);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ id, title, topRightContent, children }) => (
      <section id={id} aria-label={title}>
        {topRightContent}
        {children}
      </section>
    ),
  );
  vi.spyOn(LevelUpBtn, "default").mockImplementation(() => null);
  vi.spyOn(StrengthWeaknesses, "default").mockImplementation(() => (
    <section aria-label="User Stats" />
  ));
  vi.spyOn(WarDashboardNotices, "WarDashboardNotices").mockImplementation(() => <></>);
  vi.spyOn(QuestTeams, "QuestTeams").mockImplementation(() => null);
  vi.spyOn(RewardChoice, "PendingRewardChoices").mockImplementation(() => null);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
});

/** The sections of the Character tab, top to bottom. */
const sectionsOf = (view: ReturnType<typeof render>) =>
  view
    .getAllByRole("region")
    .map((section) => section.getAttribute("aria-label"))
    .filter((label) => ["Logbook", "Profile", "User Stats"].includes(label ?? ""));

it("leads the Character tab with the logbook while the tutorial runs", () => {
  const view = render(<Profile />);
  // The first fight's reward waits there, so its Claim is in view when the lesson opens it.
  expect(sectionsOf(view)).toEqual(["Logbook", "Profile", "User Stats"]);
});

it("leaves the logbook out of the Character tab after the tutorial", () => {
  user.tutorialOn = false;
  user.rank = "GENIN";
  search = new URLSearchParams({ tab: "character" });
  const view = render(<Profile />);
  expect(sectionsOf(view)).toEqual(["Profile", "User Stats"]);
});

it("marks only the logbook tabs a lesson could ask the player to open", () => {
  localStorage.setItem("logbook-toggle", "Achievements");
  const view = render(<Profile />);
  const logbook = view.getByRole("region", { name: "Logbook" });
  // The open tab is not the next thing to press; Active, holding the claim, is.
  expect(logbook.querySelector("#tutorial-Achievements")).toBeNull();
  expect(logbook.querySelector("#tutorial-Active")?.textContent).toContain("Active");
});
