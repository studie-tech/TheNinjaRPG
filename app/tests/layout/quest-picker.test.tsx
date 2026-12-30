import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, render, screen } from "@testing-library/react";
import { getDefaultStore } from "jotai";
import type { ReactNode } from "react";
import * as client from "@/app/_trpc/client";
import { MAP_WAKE_ISLAND_SECTOR } from "@/drizzle/constants";
import * as navigation from "@/hooks/navigation";
import * as tutorial from "@/hooks/tutorial";
import * as questStartCache from "@/hooks/useQuestStartCacheUpdate";
import * as Accordion from "@/layout/Accordion";
import * as ContentBox from "@/layout/ContentBox";
import * as Hunting from "@/layout/HuntingBoard";
import * as ItemWithEffects from "@/layout/ItemWithEffects";
import * as Logbook from "@/layout/Logbook";
import OccupationHunter from "@/layout/OccupationHunter";
import * as PetTasks from "@/layout/PetTasks";
import QuestPicker from "@/layout/QuestPicker";
import * as teams from "@/layout/QuestTeams";
import { StoryMissionPicker } from "@/layout/StoryMissionPicker";
import { missionEncounterAtom } from "@/libs/quest/missionEncounter";
import { LayoutContextProvider } from "@/utils/LayoutContext";
import { letterQuest, trackerQuest, trackerUser } from "../setup/quest";
import { mockUserContextValue } from "../setup/userContext";

const quest = (id: string) => ({
  id,
  name: `Quest ${id}`,
  questType: "story",
  entryRequirements: [],
  content: {},
});

beforeEach(() => {
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    quests: {
      specificQuests: {
        useQuery: () => ({
          data: [quest("chapter"), { ...quest("lead"), completed: 1 }],
        }),
      },
      startQuest: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    item: { getAllNames: { useQuery: () => ({ data: undefined }) } },
  });
  vi.spyOn(questStartCache, "useQuestStartCacheUpdate").mockReturnValue({
    prepareQuestStartUpdate: vi.fn(),
    updateQuestStart: vi.fn(),
  } as never);
  vi.spyOn(tutorial, "useTutorialStep").mockReturnValue({ currentStep: 0 } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
  );
  vi.spyOn(Accordion, "default").mockImplementation((({
    title,
    selectedTitle,
  }: {
    title: string;
    selectedTitle: string;
  }) => (
    <p>
      {title}
      {title === selectedTitle ? " (open)" : ""}
    </p>
  )) as never);
  vi.spyOn(ItemWithEffects, "default").mockImplementation((() => null) as never);
});

afterEach(() => {
  cleanup();
  getDefaultStore().set(missionEncounterAtom, null);
  vi.restoreAllMocks();
});

it.each([
  ["anbu", "home"],
  ["anbu", "away"],
  ["anbu", "busy"],
  ["starter", "home"],
  ["starter", "away"],
  ["starter", "busy"],
  ["story", "home"],
  ["story", "away"],
  ["story", "busy"],
  ["story", "no letter"],
] as const)(
  "opens the %s conversation on an idle home map only (%s)",
  async (questType, place) => {
    const line = { line: "Count the guards.", questions: [] };
    const orders = {
      briefing: { ...line, anchor: "archive.command" },
      topics: [{ ...line, objectiveId: "drop", label: "One more bowl" }],
      ending: { ...line, label: "At dusk" },
    };
    const letter =
      questType === "anbu"
        ? trackerQuest(
            "infiltrate",
            [{ id: "drop", task: "move_to_location" }],
            "anbu",
            {
              consecutiveObjectives: true,
              content: { postDialogue: orders },
            },
          )
        : { ...letterQuest(), questType };
    if (place === "no letter")
      Object.assign(letter.content, { postDialogue: undefined });
    const user = trackerUser([letter], [{ id: letter.id, goals: [] }], {
      status: "AWAKE",
      tutorialOn: false,
      sector: place === "away" ? 2 : 1,
      village: { id: "v1", type: "VILLAGE", sector: 1 },
    });
    mockUserContextValue({ data: user });
    const store = getDefaultStore();
    const previous = place === "busy" ? "offer" : null;
    store.set(missionEncounterAtom, previous);
    const start = vi.fn(
      (_options: {
        onSuccess: (
          result: { success: boolean },
          input: { questId: string },
          context: object,
        ) => Promise<void>;
      }) => ({ mutate: vi.fn(), isPending: false }),
    );
    Object.assign(client.api.quests, { startQuest: { useMutation: start } });
    render(
      <LayoutContextProvider value="sector" isPixelLanding={false}>
        <QuestPicker questType={questType} title="Academy" />
      </LayoutContextProvider>,
    );
    expect(store.get(missionEncounterAtom)).toBe(previous);
    await act(() =>
      start.mock.calls[0]![0].onSuccess({ success: true }, { questId: letter.id }, {}),
    );
    if (place === "home")
      expect(store.get(missionEncounterAtom)).toMatchObject({
        post: questType === "anbu" ? "archive.command" : "academy.tutor",
        selection: {
          questId: letter.id,
          ...(questType === "anbu" ? {} : { letter: true }),
        },
      });
    else expect(store.get(missionEncounterAtom)).toBe(previous);
  },
);

it("directs visitors to Wake Island only for new Global ANBU assignments", () => {
  vi.spyOn(Accordion, "default").mockImplementation(({ children }) => <>{children}</>);
  vi.spyOn(ItemWithEffects, "default").mockImplementation(({ footer }) => (
    <>{footer}</>
  ));
  vi.spyOn(teams, "QuestTeams").mockReturnValue(null);
  const player = { level: 80, sector: 34, questData: [], userQuests: [] };
  mockUserContextValue({ data: player });
  const board = render(<StoryMissionPicker />);
  expect(
    screen
      .getAllByRole("link", { name: "Travel to Wake Island" })[0]
      ?.getAttribute("href"),
  ).toBe(`/travel?sector=${MAP_WAKE_ISLAND_SECTOR}`);
  expect(screen.queryAllByText("Take Quest")).toHaveLength(0);
  board.rerender(<QuestPicker questType="story" title="Academy" />);
  expect(screen.getAllByText("Take Quest")).toHaveLength(2);
  mockUserContextValue({ data: { ...player, sector: MAP_WAKE_ISLAND_SECTOR } });
  board.rerender(<StoryMissionPicker />);
  expect(screen.getAllByText("Take Quest")).toHaveLength(2);
});

it("starts published routine work on the map and keeps dispatch and fallback contracts", () => {
  vi.spyOn(Accordion, "default").mockImplementation(({ children }) => <>{children}</>);
  vi.spyOn(ItemWithEffects, "default").mockImplementation(({ footer }) => (
    <>{footer}</>
  ));
  vi.spyOn(teams, "QuestTeams").mockReturnValue(null);
  vi.spyOn(PetTasks, "PetTaskDispatch").mockReturnValue(<p>Dispatch</p>);
  const deposit = {
    ...quest("mine"),
    questType: "gathering",
    fieldDestination: 177,
    fieldResource: "Copper vein",
    fieldGatheringExperience: 100,
    petTaskMinutes: 1,
    content: { reward: { reward_gathering_experience: 400 } },
  };
  const player = {
    occupation: "GATHERING",
    status: "AWAKE",
    level: 35,
    sector: 34,
    questData: [],
    userQuests: [],
  };
  const contracts = [deposit];
  Object.assign(client.api.quests.specificQuests, {
    useQuery: () => ({ data: contracts }),
  });
  mockUserContextValue({ data: player });
  const page = () => <QuestPicker questType="gathering" title="Gathering" />;
  const board = render(page());
  expect(
    screen.getByRole("link", { name: "Find in sector 177" }).getAttribute("href"),
  ).toBe("/travel?sector=177");
  expect(screen.getByText("Copper vein")).toBeDefined();
  expect(screen.getByText("Dispatch")).toBeDefined();
  expect(screen.queryByText("Take Quest")).toBeNull();
  mockUserContextValue({ data: { ...player, sector: 177 } });
  board.rerender(page());
  expect(
    screen.getByRole("link", { name: "Find on this map" }).getAttribute("href"),
  ).toBe("/travel");
  expect(screen.queryByText("Take Quest")).toBeNull();
  vi.spyOn(Logbook, "LogbookEntry").mockReturnValue(<p>Open receipt</p>);
  mockUserContextValue({
    data: {
      ...player,
      userQuests: [{ questId: deposit.id, quest: deposit, endAt: null }],
      questData: [{ id: deposit.id, goals: [] }],
    },
  });
  board.rerender(page());
  expect(screen.getByText("Open receipt")).toBeDefined();
  expect(screen.getByText("Dispatch")).toBeDefined();
  expect(screen.queryByRole("link")).toBeNull();
  mockUserContextValue({ data: { ...player, petTask: { questId: deposit.id } } });
  board.rerender(page());
  expect(
    screen.getByRole("link", { name: /Collect results/ }).getAttribute("href"),
  ).toBe("/profile?tab=pet");
  expect(screen.queryByText("Dispatch")).toBeNull();
  mockUserContextValue({ data: { ...player, status: "ASLEEP" } });
  board.rerender(page());
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText("Take Quest")).toBeDefined();
  mockUserContextValue({ data: player });
  Object.assign(client.api.quests.specificQuests, {
    useQuery: () => ({ data: [{ ...quest("adventure"), questType: "gathering" }] }),
  });
  board.rerender(page());
  expect(screen.queryByRole("link")).toBeNull();
  expect(screen.getByText("Take Quest")).toBeDefined();
});

it("opens a shown quest when the active quest of that type is filtered out", () => {
  mockUserContextValue({
    data: {
      level: 5,
      sector: 1,
      questData: [],
      userQuests: [
        {
          questId: "lead",
          endAt: null,
          quest: { id: "lead", name: "Quest lead", questType: "story" },
        },
      ],
    },
  });
  render(
    <QuestPicker
      questType="story"
      title="Story"
      filterQuest={(entry) => entry.id !== "lead"}
    />,
  );
  expect(screen.getByText("Quest chapter (open)")).toBeDefined();
  expect(screen.queryByText(/Quest lead/)).toBeNull();
});

it("offers only eligible adventures alongside the wildlife board", () => {
  mockUserContextValue({
    data: { occupation: "HUNTER", level: 50, sector: 1, questData: [], userQuests: [] },
  });
  vi.spyOn(Hunting, "HuntingBoard").mockImplementation(({ adventures }) => (
    <>{adventures}</>
  ));
  const listings = [quest("habitat"), { ...quest("crossing"), huntingAdventure: true }];
  Object.assign(client.api.quests.specificQuests, {
    useQuery: () => ({ data: listings }),
  });
  const view = render(<OccupationHunter />);
  expect(screen.getByText("Quest crossing (open)")).toBeTruthy();
  expect(screen.queryByText(/Quest habitat/)).toBeNull();
  listings.pop();
  view.rerender(<OccupationHunter />);
  expect(screen.queryByText(/Quest crossing/)).toBeNull();
  expect(screen.queryByText(/No quests available/)).toBeNull();
});

it("leaves every quest folded when auto-open is off and none is in progress", () => {
  mockUserContextValue({
    data: { level: 5, sector: 1, questData: [], userQuests: [] },
  });
  render(<QuestPicker questType="story" title="Leads" autoOpenFirst={false} />);
  expect(screen.getByText("Quest chapter")).toBeDefined();
  expect(screen.queryByText(/\(open\)/)).toBeNull();
});

it("shows its loader rather than an empty list while the quests are loading", () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    quests: {
      specificQuests: { useQuery: () => ({ data: undefined }) },
      startQuest: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    item: { getAllNames: { useQuery: () => ({ data: undefined }) } },
  });
  mockUserContextValue({
    data: { level: 1, sector: 1, questData: [], userQuests: [] },
  });
  render(
    <QuestPicker
      questType="starter"
      title="Lessons"
      unavailableText="No lessons available right now."
    />,
  );
  expect(screen.queryByText("No lessons available right now.")).toBeNull();
  expect(screen.getByText("Loading...")).toBeDefined();
});

it("filters by completion only when requested and reopens a visible entry", () => {
  mockUserContextValue({
    data: { level: 5, sector: 1, questData: [], userQuests: [] },
  });
  const picker = (completed?: boolean) => (
    <QuestPicker questType="starter" title="Academy" completed={completed} />
  );
  const view = render(picker(false));
  expect(screen.getByText("Quest chapter (open)")).toBeDefined();
  expect(screen.queryByText(/Quest lead/)).toBeNull();
  view.rerender(picker(true));
  expect(screen.getByText("Quest lead (open)")).toBeDefined();
  expect(screen.queryByText(/Quest chapter/)).toBeNull();
  view.rerender(picker());
  expect(screen.getByText("Quest chapter")).toBeDefined();
  expect(screen.getByText("Quest lead (open)")).toBeDefined();
});

it("keeps the guided quest open even in the completed view", () => {
  mockUserContextValue({
    data: { tutorialOn: true, level: 5, sector: 1, questData: [], userQuests: [] },
  });
  vi.spyOn(tutorial, "useTutorialStep").mockReturnValue({
    currentStep: { advanceOn: "questDialog", relatedValue: "chapter" },
  } as never);
  render(<QuestPicker questType="starter" title="Academy" completed />);
  expect(screen.getByText("Quest chapter (open)")).toBeDefined();
  expect(screen.getByText("Quest lead")).toBeDefined();
});

it("keeps introduction on the same surface as unavailableText and separates it from quest rows", () => {
  mockUserContextValue({
    data: { level: 5, sector: 1, questData: [], userQuests: [] },
  });
  const introText = "Chapter 16 unlocks at level 24.";
  const unavailableText = "No unfinished quests available.";

  // Empty list: introduction and unavailableText share one bg-popover container without a divider.
  const emptyView = render(
    <QuestPicker
      questType="starter"
      title="Lessons"
      introduction={introText}
      unavailableText={unavailableText}
      filterQuest={() => false}
    />,
  );
  const emptyIntro = screen.getByText(introText);
  const emptyNotice = screen.getByText(unavailableText);
  expect(emptyIntro.parentElement).toBe(emptyNotice.parentElement);
  expect(emptyIntro.parentElement?.className).toContain("bg-popover");
  expect(emptyIntro.className).not.toContain("border-b-2");
  expect(emptyNotice.className).toContain("pt-1");
  emptyView.unmount();

  // Populated list: introduction sits inside bg-popover with a bottom divider above accordions.
  render(
    <QuestPicker
      questType="starter"
      title="Lessons"
      introduction={introText}
      unavailableText={unavailableText}
    />,
  );
  const listIntro = screen.getByText(introText);
  expect(listIntro.parentElement?.className).toContain("bg-popover");
  expect(listIntro.className).toContain("border-b-2");
});
