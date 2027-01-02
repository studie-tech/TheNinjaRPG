import { afterEach, beforeEach, expect, it, mock, vi } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { getDefaultStore, useSetAtom } from "jotai";
import { RouterContext } from "next/dist/shared/lib/router-context.shared-runtime";
import { useContext, useEffect } from "react";
import { MobileGameNav } from "@/components/layout/shared/MobileGameNav";
import * as navigation from "@/hooks/navigation";
import { ROOMY_FIGHT_QUERY } from "@/hooks/useActivityDock";
import * as storyGuidanceHook from "@/hooks/useStoryGuidance";
import { WorldStageContext } from "@/hooks/useWorldStage";
import { ActivityDock } from "@/layout/ActivityDock";
import { ActivityDockButton } from "@/layout/ActivityDockButton";
import * as logbook from "@/layout/Logbook";
import { MinigameRun } from "@/layout/MinigameRun";
import { ObjectiveTravelContext } from "@/layout/Objective";
import { collapsedLessonWordsAtom } from "@/libs/activityDock";
import { chatPanelAtom } from "@/libs/chatPanel";
import { DEFAULT_MOBILE_NAV_CONFIG } from "@/libs/mobileNavConfig";
import { calcLevelRequirements } from "@/libs/profile";
import { missionEncounterAtom } from "@/libs/quest/missionEncounter";
import { getQuestsTabLesson } from "@/libs/questsTabLesson";
import * as storyGuidance from "@/libs/storyGuidance";
import type * as TutorialSteps from "@/libs/tutorialSteps";
import * as layout from "@/utils/LayoutContext";
import * as routing from "@/utils/routing";
import * as context from "@/utils/UserContext";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { testRouter } from "../setup/router";

// Another assistant suite replaces the steps with one synthetic step, and Bun keeps
// module mocks across files. A query-suffixed import loads the real definitions again.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const steps = (await import(realStepsPath)) as typeof TutorialSteps;
mock.module("@/libs/tutorialSteps", () => steps);
const { TUTORIAL_STEPS } = steps;

let user: {
  userId: string;
  rank?: string;
  level?: number;
  experience?: number;
  tutorialOn: boolean;
  tutorialStep: number;
  status?: string;
  userQuests: unknown[];
  questData: unknown[];
};
beforeEach(() => {
  localStorage.clear();
  installBrowserGlobals({ events: ["CustomEvent"], resizeObserver: true });
  getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" });
  user = {
    userId: "dock-reader",
    tutorialOn: true,
    tutorialStep: 0,
    userQuests: [],
    questData: [],
  };
  vi.spyOn(context, "useUserDataSelector").mockImplementation(
    (select) => ({ data: select(user as never) }) as never,
  );
  vi.spyOn(logbook, "LogbookEntry").mockImplementation(({ userQuest }) => (
    <p id="tutorial-objective-claim">Progress for {userQuest.quest.name}</p>
  ));
});

it("opens the same lesson from mobile navigation, closes chat, and retains a guided tab choice", () => {
  user.tutorialOn = false;
  const view = render(
    <>
      <MobileGameNav
        mobileNavConfig={DEFAULT_MOBILE_NAV_CONFIG}
        yellowButtonClassName="size-6"
        mobileNavbarButtonClassName="size-6"
      />
      <ActivityDock guidedLesson={{ id: "mobile-lesson", awaitsAnswer: false }}>
        Mobile lesson
      </ActivityDock>
    </>,
  );
  const toggle = view.getByRole("button", { name: "Activity" });
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  const panelId = toggle.getAttribute("aria-controls");
  expect(
    panelId &&
      document
        .getElementById(panelId)
        ?.contains(view.getByRole("tab", { name: "Story" })),
  ).toBe(true);
  fireEvent.click(toggle);
  expect(view.queryByText("Mobile lesson")).toBeNull();
  act(() => getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "inbox" }));
  fireEvent.click(toggle);
  expect(getDefaultStore().get(chatPanelAtom).owner).toBeNull();
  expect(view.getByText("Mobile lesson")).toBeTruthy();
  expect(document.activeElement?.textContent).toBe("Story");
  fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(toggle);
  fireEvent.click(toggle);
  expect(view.getByRole("tab", { name: "Quests" }).getAttribute("aria-selected")).toBe(
    "true",
  );
  expect(view.getByText("No active quests or missions.")).toBeTruthy();
  expect(document.activeElement?.textContent).toBe("Quests");
});
it("marks the mobile Activity control for story news and opens on it", () => {
  user.rank = "GENIN";
  vi.spyOn(storyGuidanceHook, "useStoryGuidance").mockReturnValue({
    item: undefined,
  } as never);
  vi.spyOn(storyGuidance, "getDockAttentionKey").mockReturnValue("chapter");
  user.tutorialStep = TUTORIAL_STEPS.length;
  const matchMedia = window.matchMedia;
  window.matchMedia = (() => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  try {
    const view = render(
      <>
        <ActivityDockButton />
        <ActivityDock>Story lesson</ActivityDock>
      </>,
    );
    fireEvent.click(view.getByRole("button", { name: "Activity, story news" }));
    expect(view.getByText("Story lesson")).toBeTruthy();
    expect(view.getByRole("button", { name: "Activity" })).toBeTruthy();
  } finally {
    window.matchMedia = matchMedia;
  }
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  localStorage.clear();
  getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" });
  restoreBrowserGlobals();
  document.documentElement.removeAttribute("data-mobile-activity-nav");
});

it("returns focus to the bottom Activity control when collapsed", () => {
  document.documentElement.setAttribute("data-mobile-activity-nav", "true");
  collapseOn(TUTORIAL_STEPS[0]!.id);
  const view = render(
    <>
      <ActivityDockButton />
      <ActivityDock>Desktop lesson</ActivityDock>
    </>,
  );
  const trigger = view.getByRole("button", { name: "Activity" });
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(trigger);
  expect(view.getByText("Desktop lesson")).toBeTruthy();
  expect(document.activeElement?.textContent).toBe("Tutorial");
  fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  expect(document.activeElement).toBe(trigger);
  expect(trigger.getAttribute("aria-expanded")).toBe("false");
});

it("persists the chosen side and collapsed state without disabling the tutorial", () => {
  const view = render(<ActivityDock>Saved lesson</ActivityDock>);
  expect(view.getByText("Saved lesson")).toBeTruthy();
  expect(
    view
      .getByRole("complementary", { name: "Activity" })
      .hasAttribute("data-battle-focus-layer"),
  ).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Swap Chat and Activity sides" }));
  expect(view.getByRole("complementary", { name: "Activity" }).className).toContain(
    "right-4",
  );
  fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  expect(view.queryByText("Saved lesson")).toBeNull();
  expect(
    view
      .getByRole("complementary", { name: "Activity" })
      .hasAttribute("data-battle-focus-layer"),
  ).toBe(false);
  expect(user.tutorialOn).toBe(true);
  view.unmount();
  const reopened = render(<ActivityDock>Saved lesson</ActivityDock>);
  expect(reopened.getByRole("button", { name: "Open Activity" })).toBeTruthy();
  expect(reopened.getByRole("complementary", { name: "Activity" }).className).toContain(
    "right-4",
  );
  fireEvent.click(reopened.getByRole("button", { name: "Open Activity" }));
  expect(reopened.getByText("Saved lesson")).toBeTruthy();
});

it("keeps its side in a tutorial fight with room around it", () => {
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
  const matchMedia = window.matchMedia;
  window.matchMedia = ((query: string) => ({
    matches: query === ROOMY_FIGHT_QUERY,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  try {
    const view = render(<ActivityDock>Fight lesson</ActivityDock>);
    const dock = view.getByRole("complementary", { name: "Activity" });
    expect([...dock.classList]).toContain("left-4");
    expect(
      view.getByRole("button", { name: "Swap Chat and Activity sides" }),
    ).toBeTruthy();
  } finally {
    window.matchMedia = matchMedia;
  }
});

it("sits on the right in a tutorial fight on a small screen, beside the free end of the action bar", () => {
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
  const view = render(<ActivityDock>Fight lesson</ActivityDock>);
  const dock = view.getByRole("complementary", { name: "Activity" });
  expect([...dock.classList]).toContain("right-4");
  expect([...dock.classList]).not.toContain("left-4");
  expect(
    view.queryByRole("button", { name: "Swap Chat and Activity sides" }),
  ).toBeNull();
});

it("gives a live letter the only reply and restores the open world dock on exit", () => {
  user.tutorialOn = false;
  vi.spyOn(layout, "useActiveLayout").mockReturnValue("sector");
  localStorage.setItem(`activityDockOpen:${user.userId}`, "true");
  const view = render(<ActivityDock>Log</ActivityDock>);
  const store = getDefaultStore();
  try {
    expect(view.getByRole("complementary", { name: "Activity" })).toBeTruthy();
    act(() =>
      store.set(missionEncounterAtom, {
        post: "academy.tutor",
        selection: { questId: "letter", attempt: "1", letter: true },
      }),
    );
    expect(view.queryByRole("complementary", { name: "Activity" })).toBeNull();
  } finally {
    act(() => store.set(missionEncounterAtom, null));
  }
  expect(view.getByRole("complementary", { name: "Activity" })).toBeTruthy();
  expect(view.queryByRole("button", { name: "Open Activity" })).toBeNull();
});

it.each(["default", "sector"] as const)(
  "releases an inline letter only after leaving travel in %s",
  (mode) => {
    user.tutorialOn = false;
    vi.spyOn(layout, "useActiveLayout").mockReturnValue(mode);
    const path = vi.spyOn(routing, "usePublicPathname").mockReturnValue("/academy");
    const store = getDefaultStore();
    const letter = {
      post: "academy.tutor",
      selection: { questId: "letter", attempt: "1", letter: true },
    };
    const view = render(<ActivityDock>Log</ActivityDock>);
    try {
      act(() => store.set(missionEncounterAtom, letter));
      expect(store.get(missionEncounterAtom)).toBe(letter);
      path.mockReturnValue("/travel");
      view.rerender(<ActivityDock>Log</ActivityDock>);
      expect(store.get(missionEncounterAtom)).toBe(letter);
      path.mockReturnValue("/academy");
      view.rerender(<ActivityDock>Log</ActivityDock>);
      expect(store.get(missionEncounterAtom)).toBeNull();
      expect(view.getByRole("complementary", { name: "Activity" })).toBeTruthy();

      // Back can also dismiss the tutor before the player selects the letter.
      path.mockReturnValue("/travel");
      view.rerender(<ActivityDock>Log</ActivityDock>);
      act(() => store.set(missionEncounterAtom, { post: "academy.tutor" }));
      path.mockReturnValue("/academy");
      view.rerender(<ActivityDock>Log</ActivityDock>);
      expect(store.get(missionEncounterAtom)).toBeNull();
    } finally {
      act(() => store.set(missionEncounterAtom, null));
    }
  },
);

it("restores management Activity after Escape without dismissing a newer visit or changing preferences", () => {
  user.tutorialOn = false;
  vi.spyOn(layout, "useActiveLayout").mockReturnValue("default");
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
  const key = `activityDockOpen:${user.userId}`;
  localStorage.setItem(key, "true");
  const view = render(<ActivityDock>Log</ActivityDock>);
  const store = getDefaultStore();
  const first = {
    post: "academy.tutor",
    selection: { questId: "letter", attempt: "1", letter: true },
  };
  const next = { ...first, post: "rice.merchant" };
  try {
    act(() => store.set(missionEncounterAtom, first));
    act(() => store.set(missionEncounterAtom, next));
    expect(view.queryByRole("complementary", { name: "Activity" })).toBeNull();
    const modal = document.createElement("dialog");
    document.body.append(modal);
    fireEvent.keyDown(modal, { key: "Escape" });
    modal.remove();
    expect(store.get(missionEncounterAtom)).toBe(next);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(store.get(missionEncounterAtom)).toBeNull();
    expect(view.getByRole("complementary", { name: "Activity" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "Open Activity" })).toBeNull();
    expect(localStorage.getItem(key)).toBe("true");
  } finally {
    act(() => store.set(missionEncounterAtom, null));
  }
});

it("leaves an open quest log behind during an unguided fight and restores it on return", () => {
  user.tutorialOn = false;
  const path = vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
  localStorage.setItem(`activityDockOpen:${user.userId}`, "true");
  const view = render(<ActivityDock>Log</ActivityDock>);
  expect(view.queryByRole("button", { name: "Open Activity" })).toBeNull();
  path.mockReturnValue("/combat");
  view.rerender(<ActivityDock>Log</ActivityDock>);
  fireEvent.click(view.getByRole("button", { name: "Open Activity" }));
  expect(view.queryByRole("button", { name: "Open Activity" })).toBeNull();
  path.mockReturnValue("/travel");
  view.rerender(<ActivityDock>Log</ActivityDock>);
  expect(view.queryByRole("button", { name: "Open Activity" })).toBeNull();
  path.mockReturnValue("/combat");
  view.rerender(<ActivityDock>Log</ActivityDock>);
  expect(view.getByRole("button", { name: "Open Activity" })).toBeTruthy();
});

it("keeps the open story off game controls until the player returns to the lobby", () => {
  user.tutorialOn = false;
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/towerDefense");
  localStorage.setItem(`activityDockOpen:${user.userId}`, "true");
  const view = render(<ActivityDock>Log</ActivityDock>);
  const launcher = () => view.queryByRole("button", { name: "Open Activity" });
  expect(launcher()).toBeNull();
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue(
    testRouter("towerDefense") as never,
  );
  const run = render(
    <WorldStageContext value={() => {}}>
      <MinigameRun title="Tower Defense">
        <div>Wave 1</div>
      </MinigameRun>
    </WorldStageContext>,
  );
  try {
    expect(launcher()).toBeTruthy();
    fireEvent.click(launcher()!);
    expect(launcher()).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  } finally {
    run.unmount();
  }
  expect(launcher()).toBeNull();
});

it("keeps the player's own side in a fight outside the tutorial", () => {
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
  user.tutorialOn = false;
  const view = render(<ActivityDock>Fight lesson</ActivityDock>);
  const dock = view.getByRole("complementary", { name: "Activity" });
  expect([...dock.classList]).toContain("left-4");
  fireEvent.click(view.getByRole("button", { name: "Open Activity" }));
  fireEvent.click(view.getByRole("button", { name: "Swap Chat and Activity sides" }));
  expect([...dock.classList]).toContain("right-4");
});

it("keeps a reachable Activity launcher while chatting and can return to the lesson", () => {
  const view = render(<ActivityDock>Saved lesson</ActivityDock>);
  act(() => getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "tavern" }));
  expect(view.queryByText("Saved lesson")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Open Activity" }));
  expect(getDefaultStore().get(chatPanelAtom).owner).toBeNull();
  expect(view.getByText("Saved lesson")).toBeTruthy();
});

it("runs the hidden-lesson fallback whenever the lesson is out of view", () => {
  const view = render(
    <ActivityDock hiddenLesson="Hidden sync">Saved lesson</ActivityDock>,
  );
  expect(view.queryByText("Hidden sync")).toBeNull();
  act(() => getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "tavern" }));
  expect(view.getByText("Hidden sync")).toBeTruthy();
  act(() => getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" }));
  fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  expect(view.queryByText("Saved lesson")).toBeNull();
  expect(view.getByText("Hidden sync")).toBeTruthy();
});

it("reveals the lesson when the player re-enables the tutorial in Settings", () => {
  user.tutorialOn = false;
  const view = render(<ActivityDock>Saved lesson</ActivityDock>);
  expect(view.getByRole("button", { name: "Open Activity" })).toBeTruthy();
  user = { ...user, tutorialOn: true };
  view.rerender(<ActivityDock>Saved lesson</ActivityDock>);
  expect(view.getByText("Saved lesson")).toBeTruthy();
  expect(
    view.getByRole("tab", { name: "Tutorial" }).getAttribute("aria-selected"),
  ).toBe("true");
});

it("opens a guided lesson on the tutorial tab without changing the stored dock state", () => {
  user.tutorialOn = false;
  const view = render(
    <ActivityDock hiddenLesson="Hidden sync">Main lesson</ActivityDock>,
  );
  expect(view.getByRole("button", { name: "Open Activity" })).toBeTruthy();
  view.rerender(
    <ActivityDock
      hiddenLesson="Hidden sync"
      guidedLesson={{ id: "lesson-1", awaitsAnswer: false }}
    >
      Guided step
    </ActivityDock>,
  );
  // A guided lesson shows even with the main tutorial off, above the page's dim.
  expect(view.getByText("Guided step")).toBeTruthy();
  const dock = view.getByRole("complementary", { name: "Activity" });
  expect(dock.hasAttribute("data-battle-focus-layer")).toBe(true);
  expect(dock.className).toContain("z-[61]");
  // The main tutorial's fallback keeps running while the guided lesson has the tab.
  expect(view.getByText("Hidden sync")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  expect(view.queryByText("Guided step")).toBeNull();
  // The collapse holds through the lesson's steps.
  view.rerender(
    <ActivityDock
      hiddenLesson="Hidden sync"
      guidedLesson={{ id: "lesson-1", awaitsAnswer: false }}
    >
      Next guided step
    </ActivityDock>,
  );
  expect(view.queryByText("Next guided step")).toBeNull();
  // A step that awaits an answer shows through the collapse and the chat panel.
  act(() => getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "tavern" }));
  view.rerender(
    <ActivityDock
      hiddenLesson="Hidden sync"
      guidedLesson={{ id: "lesson-1", awaitsAnswer: true }}
    >
      Pass now?
    </ActivityDock>,
  );
  expect(view.getByText("Pass now?")).toBeTruthy();
  act(() => getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" }));
  view.rerender(
    <ActivityDock
      hiddenLesson="Hidden sync"
      guidedLesson={{ id: "lesson-1", awaitsAnswer: false }}
    >
      Next guided step
    </ActivityDock>,
  );
  expect(view.queryByText("Next guided step")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Open Activity" }));
  expect(view.getByText("Next guided step")).toBeTruthy();
  // Another lesson opens again; the stored state is still the player's own.
  view.rerender(
    <ActivityDock
      hiddenLesson="Hidden sync"
      guidedLesson={{ id: "lesson-2", awaitsAnswer: false }}
    >
      Second lesson
    </ActivityDock>,
  );
  expect(view.getByText("Second lesson")).toBeTruthy();
  view.rerender(<ActivityDock hiddenLesson="Hidden sync">Main lesson</ActivityDock>);
  expect(view.getByRole("button", { name: "Open Activity" })).toBeTruthy();
});

it("raises no story news for a Genin who turned the tutorial off", () => {
  user = { ...user, rank: "GENIN", tutorialOn: false };
  vi.spyOn(storyGuidanceHook, "useStoryGuidance").mockReturnValue({
    item: {},
  } as never);
  vi.spyOn(storyGuidance, "getDockAttentionKey").mockReturnValue("chapter-8");
  const view = render(<ActivityDock>Saved lesson</ActivityDock>);
  expect(view.getByRole("button", { name: "Open Activity" }).textContent).toBe(
    "Activity",
  );
  expect(view.queryByText("Story news")).toBeNull();
});

it("pins active quest attempts, restores pins, and removes completed attempts from the list", () => {
  const quest = (id: string, name: string) => ({
    id: `attempt-${id}`,
    questId: id,
    endAt: null,
    quest: { id, name, questType: "mission" },
  });
  user.userQuests = [
    quest("first", "First mission"),
    quest("second", "Second mission"),
  ];
  user.questData = [{ id: "first" }, { id: "second" }];
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(view.queryByText("Lesson")).toBeNull();
  expect(
    view
      .getByRole("complementary", { name: "Activity" })
      .hasAttribute("data-battle-focus-layer"),
  ).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Pin Second mission" }));
  expect(view.getByText("Progress for Second mission")).toBeTruthy();
  expect(view.container.querySelector("article")?.textContent).toContain(
    "Second mission",
  );
  view.unmount();
  const reopened = render(<ActivityDock>Lesson</ActivityDock>);
  expect(
    reopened
      .getByRole("button", { name: "Unpin Second mission" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
  expect(reopened.getByText("Progress for Second mission")).toBeTruthy();
  user.userQuests = [
    quest("first", "First mission"),
    { ...quest("second", "Second mission"), endAt: new Date() },
  ];
  reopened.rerender(<ActivityDock>Lesson</ActivityDock>);
  expect(reopened.queryByRole("button", { name: "Unpin Second mission" })).toBeNull();
});

/** Puts the player on a Quests-tab lesson, the first by default; returns its quest id. */
const onQuestsTabLesson = (
  index = TUTORIAL_STEPS.findIndex((step) => step.questsTab),
) => {
  const questId = String(TUTORIAL_STEPS[index]!.relatedValue);
  user.tutorialStep = index;
  user.userQuests = [
    lessonQuest("other", "Other mission"),
    lessonQuest(questId, "The Trials"),
  ];
  user.questData = [
    { id: "other", goals: [] },
    { id: questId, goals: [{ id: "a", done: true, collected: false }] },
  ];
  return questId;
};
const lessonQuest = (id: string, name: string) => ({
  id: `attempt-${id}`,
  questId: id,
  endAt: null,
  quest: { id, name, questType: "starter" },
});

it("closes the mobile quest list when following Profile & logbook", () => {
  user.tutorialOn = false;
  localStorage.setItem(`activityDockOpen:${user.userId}`, "true");
  const router = testRouter("logbook");
  const view = render(
    <RouterContext.Provider value={router as never}>
      <navigation.NavigationRouterContext.Provider value={router}>
        <ActivityDock>Log</ActivityDock>
      </navigation.NavigationRouterContext.Provider>
    </RouterContext.Provider>,
  );
  const link = view.getByRole("link", { name: "Profile & logbook" });
  fireEvent.click(link);
  expect(view.queryByText("Profile & logbook")).toBeTruthy();
  document.documentElement.dataset.mobileActivityNav = "true";
  try {
    fireEvent.click(link);
    expect(view.queryByText("Profile & logbook")).toBeNull();
    expect(router.push).toHaveBeenCalledTimes(2);
  } finally {
    delete document.documentElement.dataset.mobileActivityNav;
  }
});

it("makes room for a quest destination when the mobile dock covers it", () => {
  user.tutorialOn = false;
  user.userQuests = [lessonQuest("duty", "Active Duty")];
  user.questData = [{ id: "duty", goals: [] }];
  localStorage.setItem(`activityDockOpen:${user.userId}`, "true");
  vi.spyOn(logbook, "LogbookEntry").mockImplementation(function DutyLink() {
    const follow = useContext(ObjectiveTravelContext);
    return (
      <button type="button" onClick={follow}>
        Find medical missions
      </button>
    );
  });
  const view = render(<ActivityDock>Log</ActivityDock>);
  fireEvent.click(view.getByText("Active Duty"));
  const link = view.getByText("Find medical missions");
  fireEvent.click(link);
  expect(view.queryByText("Find medical missions")).toBeTruthy();
  document.documentElement.dataset.mobileActivityNav = "true";
  try {
    fireEvent.click(link);
    expect(view.queryByText("Find medical missions")).toBeNull();
  } finally {
    delete document.documentElement.dataset.mobileActivityNav;
  }
});

it("leads a lesson's answer or claim through the Quests tab and hands back after it", () => {
  const questId = onQuestsTabLesson();
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  const questsTab = view.getByRole("tab", { name: "Quests" });
  expect(questsTab.closest("[data-tutorial-dock-highlight]")).toBeTruthy();
  fireEvent.mouseDown(questsTab, { button: 0, ctrlKey: false });
  expect(
    view.getByText(getQuestsTabLesson(TUTORIAL_STEPS[user.tutorialStep])!.prompt),
  ).toBeTruthy();
  // The lesson's quest comes first, already open.
  const first = view.container.querySelector("article");
  expect(first?.textContent).toContain("The Trials");
  expect(view.getByText("Progress for The Trials")).toBeTruthy();
  // Claiming moves the quest on, and the dock returns to the lesson.
  user.questData = [
    { id: "other", goals: [] },
    { id: questId, goals: [{ id: "a", done: true, collected: true }] },
  ];
  view.rerender(<ActivityDock>Lesson</ActivityDock>);
  expect(view.getByText("Lesson")).toBeTruthy();
});

it.each(
  TUTORIAL_STEPS.flatMap((step, index) => (step.questsTab ? [[step.id, index]] : [])),
)("dims the page and points at the Quests tab for %s", (_, index) => {
  const step = TUTORIAL_STEPS[Number(index)]!;
  onQuestsTabLesson(Number(index));
  vi.spyOn(routing, "usePublicPathname").mockReturnValue(
    step.page === "*" ? "/profile" : step.page,
  );
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  const dim = () =>
    document.querySelector("body > [data-battle-focus-layer][aria-hidden]");
  const questsTab = view.getByRole("tab", { name: "Quests" });
  expect(questsTab.closest("[data-tutorial-dock-highlight]")).toBeTruthy();
  expect(dim()).toBeTruthy();
  fireEvent.mouseDown(questsTab, { button: 0, ctrlKey: false });
  expect(document.querySelector("[data-tutorial-dock-highlight]")).toBeNull();
  expect(dim()).toBeNull();
  expect(view.getByText(getQuestsTabLesson(step)!.prompt)).toBeTruthy();
});

it("points to the jutsu claim when World Centric skips the saved queue explanation", () => {
  onQuestsTabLesson(stepIndex("tools-claim-jutsu"));
  user.tutorialStep = stepIndex("tools-jutsu-check");
  vi.spyOn(layout, "useActiveLayout").mockReturnValue("sector");
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/travel");
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  const questsTab = view.getByRole("tab", { name: "Quests" });
  expect(questsTab.closest("[data-tutorial-dock-highlight]")).toBeTruthy();
  fireEvent.mouseDown(questsTab, { button: 0, ctrlKey: false });
  expect(view.getByText("Claim your training XP.")).toBeTruthy();
});

it("omits a saved claim prompt when the tutorial is off", () => {
  onQuestsTabLesson();
  user.tutorialOn = false;
  localStorage.setItem(`activityDockOpen:${user.userId}`, "true");
  const view = render(<ActivityDock>Log</ActivityDock>);
  expect(
    view.getByText("Pin the objectives you want to keep at the top."),
  ).toBeTruthy();
  expect(view.queryByText("Claim your training XP.")).toBeNull();
});

it("leaves the Quests tab unmarked where the lesson points elsewhere", () => {
  for (const [path, status] of [
    ["/combat", "AWAKE"],
    ["/pets", "HOSPITALIZED"],
  ]) {
    onQuestsTabLesson();
    vi.spyOn(routing, "usePublicPathname").mockReturnValue(path!);
    user.status = status!;
    const view = render(<ActivityDock>Lesson</ActivityDock>);
    expect(view.getByText("Lesson")).toBeTruthy();
    expect(document.querySelector("[data-tutorial-dock-highlight]")).toBeNull();
    view.unmount();
  }
});

it("spotlights the claim and its callout in the Quests tab", () => {
  onQuestsTabLesson();
  const rect = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "getBoundingClientRect",
  );
  HTMLElement.prototype.getBoundingClientRect = () => new DOMRect(10, 20, 200, 40);
  try {
    const view = render(<ActivityDock>Lesson</ActivityDock>);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(document.querySelector("[data-spotlight-keep]")).toBeTruthy();
    // The callout and the quest explaining the claim stay lit without extra rings.
    expect(document.querySelector("mask [data-spotlight-lit-scene]")).toBeTruthy();
    expect(document.querySelectorAll('mask rect[fill="black"]').length).toBe(3);
    expect(document.querySelectorAll(".border-dashed").length).toBe(0);
  } finally {
    if (rect)
      Object.defineProperty(HTMLElement.prototype, "getBoundingClientRect", rect);
    else Reflect.deleteProperty(HTMLElement.prototype, "getBoundingClientRect");
  }
});

it("brings the claim into view when Quests opens", () => {
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/traininggrounds");
  onQuestsTabLesson();
  vi.spyOn(logbook, "LogbookEntry").mockImplementation(() => (
    <div data-quest-claim="">Claim reward</div>
  ));
  // The claim sits 120px below the bottom of the scrolling list.
  const rect = (top: number, bottom: number) => new DOMRect(0, top, 200, bottom - top);
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    return !this.hasAttribute("data-quest-claim") ? rect(0, 440) : rect(500, 560);
  });
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
    button: 0,
    ctrlKey: false,
  });
  const panel = view.getByRole("tabpanel");
  // Its ring has room under it.
  expect(panel.scrollTop).toBe(132);
  // Later updates leave the player's own scrolling alone.
  panel.scrollTop = 0;
  view.rerender(<ActivityDock>Lesson</ActivityDock>);
  expect(panel.scrollTop).toBe(0);
});

it("gives Quests the lesson's height on a phone and the lesson's text size when narrow", () => {
  const offsetHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight",
  );
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 330,
  });
  try {
    const view = render(<ActivityDock>Lesson</ActivityDock>);
    fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
      button: 0,
      ctrlKey: false,
    });
    const panel = view.getByRole("tabpanel");
    expect(panel.style.getPropertyValue("--activity-dock-lesson-height")).toBe("330px");
    expect(panel.className).toContain(
      "max-md:h-[max(var(--activity-dock-lesson-height),16rem)]",
    );
    expect(panel.className).toContain("@max-[34rem]/dock:[&_.text-sm]:text-lg");
  } finally {
    if (offsetHeight)
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", offsetHeight);
  }
});

it("keeps the Story tab after the tutorial below the page's dialogs", () => {
  user = {
    ...user,
    rank: "GENIN",
    level: 5,
    experience: calcLevelRequirements(5) - 1,
    tutorialStep: TUTORIAL_STEPS.length,
  };
  const matchMedia = window.matchMedia;
  window.matchMedia = (() => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  try {
    const view = render(<ActivityDock>Story so far</ActivityDock>);
    fireEvent.click(view.getByRole("button", { name: "Open Activity" }));
    expect(view.getByRole("tab", { name: "Story" }).getAttribute("aria-selected")).toBe(
      "true",
    );
    expect(view.getByText("Story so far")).toBeTruthy();
    expect(
      view.getByRole("complementary", { name: "Activity" }).className,
    ).not.toContain("z-[61]");
  } finally {
    window.matchMedia = matchMedia;
  }
});

it("steps a lesson below a modal it does not teach, and stays above one it does", async () => {
  const target = stepIndex("combat-assign-notice");
  user.tutorialStep = target;
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  const dock = view.getByRole("complementary", { name: "Activity" });
  expect(dock.className).toContain("z-[61]");
  // A modal dialog hides the rest of the page, the dock included.
  const dialog = document.createElement("div");
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("data-state", "open");
  await act(async () => {
    document.body.append(dialog);
    view.container.setAttribute("aria-hidden", "true");
  });
  expect(dock.className).not.toContain("z-[61]");
  // The lesson's own target inside the dialog keeps the lesson on top.
  const taught = document.createElement("button");
  taught.id = TUTORIAL_STEPS[target]!.elementIds![0]!;
  await act(async () => {
    dialog.append(taught);
  });
  expect(dock.className).toContain("z-[61]");
  // Widening the page restores the sidebar before the open sheet in DOM order.
  // The sheet still teaches Assign XP even when its notifications are collapsed.
  await act(async () => {
    view.container.append(taught.cloneNode());
    taught.setAttribute("inert", "");
  });
  expect(dock.className).toContain("z-[61]");
  await act(async () => {
    dialog.remove();
    view.container.removeAttribute("aria-hidden");
  });
  expect(dock.className).toContain("z-[61]");
});

it("returns from Quests to the lesson when the step moves on there", () => {
  user.tutorialStep = TUTORIAL_STEPS.findIndex((step) => !step.questsTab);
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(view.queryByText("Lesson")).toBeNull();
  // A lesson that does not send the player here leaves the tab its own hint.
  expect(
    view.getByText("Pin the objectives you want to keep at the top."),
  ).toBeTruthy();
  user.tutorialStep += 1;
  view.rerender(<ActivityDock>Lesson</ActivityDock>);
  expect(view.getByText("Lesson")).toBeTruthy();
});

it("keeps Quests open on a new step answered there, showing that step's prompt", () => {
  const index = TUTORIAL_STEPS.findIndex((step) => step.questsTab);
  onQuestsTabLesson();
  user.tutorialStep = index - 1;
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
    button: 0,
    ctrlKey: false,
  });
  user.tutorialStep = index;
  view.rerender(<ActivityDock>Lesson</ActivityDock>);
  expect(view.queryByText("Lesson")).toBeNull();
  expect(
    view.getByText(getQuestsTabLesson(TUTORIAL_STEPS[index])!.prompt),
  ).toBeTruthy();
});

/** A dock the player collapsed on the lesson `lessonId`, as a reload finds it. */
const collapseOn = (lessonId: string) => {
  localStorage.setItem(`activityDockOpen:${user.userId}`, "false");
  localStorage.setItem(
    `activityDockCollapsedLesson:${user.userId}`,
    JSON.stringify(lessonId),
  );
};
const stepIndex = (id: string) => TUTORIAL_STEPS.findIndex((step) => step.id === id);

it("keeps a collapse through its lesson's fight and shows the next lesson", () => {
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
  user.tutorialStep = stepIndex("combat-battlefield");
  const view = render(
    <ActivityDock hiddenLesson="Hidden sync">Fight lesson</ActivityDock>,
  );
  fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  expect(view.queryByText("Fight lesson")).toBeNull();
  // The fight goes on with the field in view, after a reload too.
  view.rerender(<ActivityDock hiddenLesson="Hidden sync">Fight lesson</ActivityDock>);
  expect(view.getByRole("button", { name: "Open Activity" })).toBeTruthy();
  view.unmount();
  const reloaded = render(
    <ActivityDock hiddenLesson="Hidden sync">Fight lesson</ActivityDock>,
  );
  expect(reloaded.getByRole("button", { name: "Open Activity" })).toBeTruthy();
  expect(reloaded.getByText("Hidden sync")).toBeTruthy();
  // Winning moves the tutorial on: the claim, then Assign XP, show again.
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/profile");
  for (const id of ["combat-claim-reward", "combat-assign-notice"]) {
    user = { ...user, tutorialStep: stepIndex(id) };
    reloaded.rerender(
      <ActivityDock hiddenLesson="Hidden sync">Next lesson</ActivityDock>,
    );
    expect(reloaded.getByText("Next lesson")).toBeTruthy();
    expect(reloaded.queryByText("Hidden sync")).toBeNull();
    expect(
      reloaded.getByRole("tab", { name: "Tutorial" }).getAttribute("aria-selected"),
    ).toBe("true");
    fireEvent.click(reloaded.getByRole("button", { name: "Collapse Activity" }));
  }
  expect(reloaded.queryByText("Next lesson")).toBeNull();
});

it("shows the next lesson on the tutorial tab in a dock collapsed on Quests", () => {
  user.tutorialStep = stepIndex("combat-claim-reward");
  const view = render(<ActivityDock>Lesson</ActivityDock>);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  user = { ...user, tutorialStep: stepIndex("combat-assign-notice") };
  view.rerender(<ActivityDock>Lesson</ActivityDock>);
  expect(view.getByText("Lesson")).toBeTruthy();
  expect(
    view.getByRole("tab", { name: "Tutorial" }).getAttribute("aria-selected"),
  ).toBe("true");
});

it("opens the next lesson on a phone, where the bottom Activity control collapsed it", () => {
  document.documentElement.setAttribute("data-mobile-activity-nav", "true");
  const matchMedia = window.matchMedia;
  window.matchMedia = (() => ({
    matches: true,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  try {
    user.tutorialStep = stepIndex("combat-turns");
    const view = render(
      <>
        <ActivityDockButton />
        <ActivityDock>Phone lesson</ActivityDock>
      </>,
    );
    const trigger = view.getByRole("button", { name: "Activity" });
    fireEvent.click(trigger);
    expect(view.queryByText("Phone lesson")).toBeNull();
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    user = { ...user, tutorialStep: stepIndex("combat-assign-notice") };
    view.rerender(
      <>
        <ActivityDockButton />
        <ActivityDock>Phone lesson</ActivityDock>
      </>,
    );
    expect(view.getByText("Phone lesson")).toBeTruthy();
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
  } finally {
    window.matchMedia = matchMedia;
  }
});

it("shows the current lesson in a dock collapsed without a lesson recorded", () => {
  localStorage.setItem(`activityDockOpen:${user.userId}`, "false");
  user.tutorialStep = stepIndex("combat-assign-notice");
  const view = render(<ActivityDock>Assign lesson</ActivityDock>);
  expect(view.getByText("Assign lesson")).toBeTruthy();
});

it("leaves a dock collapsed after the tutorial closed", () => {
  collapseOn(TUTORIAL_STEPS.at(-1)!.id);
  user.tutorialStep = TUTORIAL_STEPS.length;
  const view = render(<ActivityDock>Story so far</ActivityDock>);
  expect(view.getByRole("button", { name: "Open Activity" })).toBeTruthy();
});

/** A collapsed lesson that names what to do, as the tutorial assistant's does. */
const LessonWords = ({ words }: { words: string }) => {
  const setWords = useSetAtom(collapsedLessonWordsAtom);
  useEffect(() => {
    setWords(words);
    return () => setWords(undefined);
  }, [words, setWords]);
  return null;
};

it("keeps a collapsed lesson's words on its launcher beside a phone's bottom bar", () => {
  document.documentElement.setAttribute("data-mobile-activity-nav", "true");
  collapseOn(TUTORIAL_STEPS[0]!.id);
  const dock = () => (
    <ActivityDock
      collapsedLessonPointer={<LessonWords words="Tap the marked ground." />}
    >
      Map lesson
    </ActivityDock>
  );
  const view = render(dock());
  const launcher = view.getByRole("button", {
    name: "Open lesson: Tap the marked ground.",
  });
  // Unlike the plain launcher, it stays in view where the bottom bar has its own control.
  expect(launcher.className).not.toContain("data-mobile-activity-nav");
  fireEvent.click(launcher);
  expect(view.getByText("Map lesson")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
  expect(
    view.getByRole("button", { name: "Open lesson: Tap the marked ground." }),
  ).toBeTruthy();
  // Chat taking the dock's place is not the player collapsing the lesson.
  act(() => getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "inbox" }));
  expect(view.queryByRole("button", { name: /^Open lesson/ })).toBeNull();
  expect(view.getByRole("button", { name: "Open Activity" }).className).toContain(
    "data-mobile-activity-nav",
  );
});

it("keeps a guided lesson launcher available over battle focus without the main tutorial words", () => {
  document.documentElement.setAttribute("data-mobile-activity-nav", "true");
  collapseOn(TUTORIAL_STEPS.at(-1)!.id);
  user.tutorialStep = TUTORIAL_STEPS.length;
  const pointer = <LessonWords words="Tap the marked ground." />;
  const view = render(
    <ActivityDock collapsedLessonPointer={pointer}>Story</ActivityDock>,
  );
  const plain = view.getByRole("button", { name: "Open Activity" });
  expect(plain.hasAttribute("data-lesson-launcher")).toBe(false);
  expect(plain.className).toContain("data-mobile-activity-nav");
  view.unmount();
  user.tutorialStep = 0;
  const guided = render(
    <ActivityDock
      collapsedLessonPointer={pointer}
      guidedLesson={{ id: "table", awaitsAnswer: false }}
    >
      Table lesson
    </ActivityDock>,
  );
  fireEvent.click(guided.getByRole("button", { name: "Collapse Activity" }));
  const launcher = guided.getByRole("button", { name: "Open Activity" });
  expect(launcher.hasAttribute("data-lesson-launcher")).toBe(true);
  expect(launcher.className).not.toContain("data-mobile-activity-nav");
  const dock = guided.getByRole("complementary", { name: "Activity" });
  expect(dock.hasAttribute("data-battle-focus-layer")).toBe(true);
  expect(dock.className).toContain("z-[61]");
  fireEvent.click(launcher);
  expect(guided.getByText("Table lesson")).toBeTruthy();
});

it("keeps a collapsed lesson raised over battle focus and taught modals, and below untaught modals", async () => {
  const target = TUTORIAL_STEPS.findIndex((step) => !!step.elementIds?.length);
  user.tutorialStep = target;
  collapseOn(TUTORIAL_STEPS[target]!.id);
  const offsetHeight = Object.getOwnPropertyDescriptor(
    HTMLElement.prototype,
    "offsetHeight",
  );
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get: () => 330,
  });
  try {
    const view = render(
      <ActivityDock collapsedLessonPointer={<LessonWords words="Tap the control." />}>
        Lesson
      </ActivityDock>,
    );
    const dock = view.getByRole("complementary", { name: "Activity" });
    expect(dock.hasAttribute("data-battle-focus-layer")).toBe(true);
    expect(dock.className).toContain("z-[61]");
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    await act(async () => {
      document.body.append(dialog);
      view.container.setAttribute("aria-hidden", "true");
    });
    expect(dock.className).not.toContain("z-[61]");
    const taught = document.createElement("button");
    taught.id = TUTORIAL_STEPS[target]!.elementIds![0]!;
    await act(async () => {
      dialog.append(taught);
    });
    expect(dock.className).toContain("z-[61]");
    await act(async () => {
      dialog.remove();
      view.container.removeAttribute("aria-hidden");
    });
    expect(dock.className).toContain("z-[61]");
    // Opening from a collapsed lesson still measures the lesson height for Quests on phones.
    fireEvent.click(
      view.getByRole("button", { name: "Open lesson: Tap the control." }),
    );
    fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), {
      button: 0,
      ctrlKey: false,
    });
    expect(
      view
        .getByRole("tabpanel")
        .style.getPropertyValue("--activity-dock-lesson-height"),
    ).toBe("330px");
    fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
    expect(dock.hasAttribute("data-battle-focus-layer")).toBe(true);
    expect(dock.className).toContain("z-[61]");
    act(() => getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "inbox" }));
    expect(dock.hasAttribute("data-battle-focus-layer")).toBe(false);
    expect(dock.className).not.toContain("z-[61]");
  } finally {
    if (offsetHeight)
      Object.defineProperty(HTMLElement.prototype, "offsetHeight", offsetHeight);
  }
});

it("keeps History opposite a lesson and reserves both gutters on compact tablets", () => {
  const css = readFileSync(
    path.resolve(import.meta.dirname, "../../src/styles/world-playfield.css"),
    "utf8",
  );
  const rule = css.match(
    /@media\s*\(min-width: 768px\)\s*\{\s*body:has\(\[data-dock-side="left"\]\[data-battle-focus-layer\]\)\s*\.world-battle \.battle-history\s*\{([^}]*)\}/,
  );
  expect(rule?.[1]).toContain("left: auto;");
  expect(rule?.[1]).toContain("right: max(env(safe-area-inset-right), 1rem);");
  const tablet = css.match(
    /@media\s*\(min-width: 768px\) and \(max-width: 870px\)\s*\{\s*body:has\(\[data-dock-side\]\[data-battle-focus-layer\]\)\s*\.world-battle \.battle-abilities\s*\{([^}]*)\}/,
  );
  expect(rule?.[1]).toContain("align-self: flex-end;");
  expect(tablet?.[1]).toContain("max-width: 74%;");
});

it("reserves room beside the sector chat launcher for a collapsed lesson on phones", () => {
  const css = readFileSync(
    path.resolve(import.meta.dirname, "../../src/styles/layout-sector.css"),
    "utf8",
  );
  const block = css.match(
    /@media\s*\(max-width:\s*767px\)\s*\{[\s\S]*?body:has\(\.sector-chat-launcher \.sector-tool\)\s*\[data-lesson-launcher\]\s*\{([^}]*)\}/,
  );
  expect(block?.[1]).toContain("max-width: min(30rem, calc(100vw - 44px - 3rem));");
  expect(block?.[0]).toMatch(
    /:has\([^)]*#tutorial-activity-quests[^)]*\) \.sector-chat-launcher\s*\{\s*z-index: 30;/,
  );
});
