import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  mock,
  vi,
} from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { getDefaultStore } from "jotai";
import { createRef, type ImgHTMLAttributes, type ReactNode, useMemo } from "react";
import * as client from "@/app/_trpc/client";
import { CollapsibleNotifications } from "@/components/layout/shared/LayoutNotifications";
import * as dialogComponents from "@/components/ui/dialog";
import * as sortableList from "@/components/ui/sortable-list";
import type { UserPatch } from "@/deltas/profile";
import { TUTORIAL_STEPS_COUNT, TUTORIAL_STEPS_FINGERPRINT } from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as logbook from "@/layout/Logbook";
import * as objective from "@/layout/Objective";
import TutorialAssistant from "@/layout/TutorialAssistant";
import {
  COMBAT_TIMELINE_SELECTOR,
  guidedLessonAtom,
} from "@/layout/tutorial/guidedLesson";
import { chatPanelAtom } from "@/libs/chatPanel";
import type * as TutorialSteps from "@/libs/tutorialSteps";
import type { UserWithRelations } from "@/server/api/routers/profile";
import * as routing from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import { updateUserCache } from "@/utils/userCache";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";

const key = [["profile", "getUser"], { type: "query" }];
const profile = (money = 100, userId = "actor", tutorialOn = true) => ({
  userData: {
    userId,
    money,
    tutorialOn,
    tutorialStep: 0,
    status: "AWAKE",
    level: 2,
  } as NonNullable<UserWithRelations>,
});
function testMocks() {
  const globals = globalThis as typeof globalThis & {
    __tutorialAssistantMocks?: {
      client: QueryClient;
      disable: ReturnType<
        typeof vi.fn<() => Promise<{ success: boolean; message: string }>>
      >;
      finish: ReturnType<typeof vi.fn<(input: { step: number }) => void>>;
      finished?: (data: {
        success: boolean;
        userPatch?: { tutorialStep: number };
      }) => Promise<void>;
      updateUser: ReturnType<typeof vi.fn<(patch: UserPatch) => Promise<void>>>;
      rewardHook: ReturnType<typeof vi.fn>;
      step: TutorialSteps.TutorialStepConfig;
      stepNumber: number;
      next: ReturnType<typeof vi.fn>;
    };
  };
  globals.__tutorialAssistantMocks ??= {
    client: new QueryClient(),
    disable: vi.fn(async () => ({ success: true, message: "Saved" })),
    finish: vi.fn(),
    updateUser: vi.fn(async (patch: UserPatch) => {
      await updateUserCache(testMocks().client, key, patch);
    }),
    rewardHook: vi.fn(),
    step: {
      id: "welcome",
      chapter: "arrival",
      title: "Welcome",
      description: "Welcome",
      page: "/profile",
    },
    next: vi.fn(),
    stepNumber: 0,
  };
  return globals.__tutorialAssistantMocks;
}
const mocks = testMocks();
/** The `enabled` flag of each village choice read the assistant makes. */
const villageChoiceReads: boolean[] = [];
function mockApi() {
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      profile: {
        getUser: {
          cancel: () =>
            testMocks().client.cancelQueries({ queryKey: key, exact: true }),
          setData: (
            _input: unknown,
            updater: (
              old: ReturnType<typeof profile> | undefined,
            ) => ReturnType<typeof profile> | undefined,
          ) => testMocks().client.setQueryData(key, updater),
        },
      },
    }),
    profile: {
      updatePreferences: { useMutation: () => ({ mutateAsync: testMocks().disable }) },
      updateTutorialStep: {
        useMutation: ({
          onSuccess,
        }: {
          onSuccess: NonNullable<ReturnType<typeof testMocks>["finished"]>;
        }) => {
          testMocks().finished = onSuccess;
          return { mutate: testMocks().finish };
        },
      },
    },
    travel: { getSectorData: { useQuery: () => ({ data: undefined }) } },
    gameAsset: { getSceneAssets: { useQuery: () => ({ data: [] }) } },
    activityStreak: { getUserStreaks: { useQuery: () => ({ data: undefined }) } },
    quests: {
      retryBattle: {
        useMutation: () => ({ mutate: () => undefined, isPending: false }),
      },
    },
    village: {
      getVillageChoices: {
        useQuery: (_input: unknown, options: { enabled?: boolean }) => {
          villageChoiceReads.push(options.enabled ?? true);
          return { data: undefined };
        },
      },
    },
  });
}
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
// Bun keeps module mocks for the rest of the process. Scope the synthetic lesson to
// beforeAll/afterAll so filtered runs that skip this suite never overwrite the real
// module, and later suites in the same shard see the real steps again.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const realSteps = (await import(realStepsPath)) as typeof TutorialSteps;
const syntheticStep: TutorialSteps.TutorialStepConfig = {
  id: "welcome",
  chapter: "arrival",
  teaches: ["combat", "training"],
  title: "Welcome",
  description: "Welcome",
  page: "/profile",
};
beforeAll(async () => {
  await mock.module("@/libs/tutorialSteps", () => ({
    ...realSteps,
    TUTORIAL_STEPS: [syntheticStep],
    TUTORIAL_CHAPTERS: [{ id: "student", title: "A New Student" }],
    TUTORIAL_HOSPITALIZED_STEP: syntheticStep,
    lessonReadingSeconds: () => 0,
  }));
});
afterAll(async () => {
  await mock.module("@/libs/tutorialSteps", () => ({ ...realSteps }));
});
vi.mock("@/hooks/tutorial", () => {
  return {
    useIsTutorialStepSaving: () => false,
    useTutorialStep: () => ({
      currentStep: testMocks().step,
      stepNumber: testMocks().stepNumber,
      updateTutorialStep: vi.fn(),
      handleNextStep: testMocks().next,
      handleNextStepAsync: vi.fn(async () => {}),
      completeTutorialAction: vi.fn(async () => {}),
    }),
  };
});
// A bare image, as other suites stub it: Bun module mocks outlive this file, and later
// suites still look for the rendered <img>.
vi.mock("@/layout/Image", () => ({
  default: ({
    src,
    alt,
    className,
    onLoad,
    onError,
    "aria-hidden": ariaHidden,
  }: ImgHTMLAttributes<HTMLImageElement> & { src: string; alt: string }) => (
    // biome-ignore lint/performance/noImgElement: isolated component test stub
    <img
      src={src}
      alt={alt}
      className={className}
      onLoad={onLoad}
      onError={onError}
      aria-hidden={ariaHidden}
    />
  ),
}));
const dialogContent = ({ children }: { children: ReactNode }) => <div>{children}</div>;
const dialogMocks = {
  Dialog: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <div role="dialog">{children}</div> : null,
  DialogContent: dialogContent,
  DialogDescription: dialogContent,
  DialogHeader: dialogContent,
  DialogTitle: dialogContent,
};
const dialogSpies: { mockRestore: () => void }[] = [];

/** A new assistant element whose callback and ref props get fresh identities on every call. */
const assistantElement = () => (
  <TutorialAssistant
    sidebarBreakpoint={768}
    rightSideBarOpen={false}
    setRightSideBarOpen={() => {}}
    rightSideBarRef={{ current: null }}
  />
);

let close: (() => void) | undefined;
beforeEach(() => {
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  mockApi();
  vi.spyOn(UserContext, "useUserData").mockImplementation(
    () =>
      ({
        data: mocks.client.getQueryData<ReturnType<typeof profile>>(key)?.userData,
      }) as never,
  );
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation((select) => {
    const data = mocks.client.getQueryData<ReturnType<typeof profile>>(key)?.userData;
    const selected = useMemo(() => (data ? select(data) : undefined), [data]);
    return { data: selected, updateUser: mocks.updateUser } as never;
  });
  localStorage.clear();
  // The assistant re-places Lemu's portrait whenever its dock resizes.
  installBrowserGlobals({ resizeObserver: true, animationFrame: () => 0 });
  getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" });
  // A spy, not a module mock: Bun keeps those for later suites such as the travel page's.
  vi.spyOn(routing, "usePublicPathname").mockReturnValue("/profile");
  // Bun shares modules between suites; restore Objective after each test.
  vi.spyOn(objective, "Objective").mockImplementation(() => null);
  vi.spyOn(logbook, "QuestObjectives").mockImplementation(() => null);
  vi.spyOn(logbook, "useCheckRewards").mockImplementation(() => {
    mocks.rewardHook();
    return { checkRewards: vi.fn(), isCheckingRewards: false } as never;
  });
  vi.spyOn(sortableList, "SortableList").mockImplementation(() => null);
  for (const [name, implementation] of Object.entries(dialogMocks)) {
    dialogSpies.push(
      vi
        .spyOn(dialogComponents, name as keyof typeof dialogMocks)
        .mockImplementation(implementation as never),
    );
  }
  vi.clearAllMocks();
  mocks.client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  mocks.client.setQueryData(key, profile());
  mocks.disable.mockResolvedValue({ success: true, message: "Saved" });
  mocks.stepNumber = 0;
  mocks.step = {
    id: "welcome",
    chapter: "arrival",
    title: "Welcome",
    description: "Welcome",
    page: "/profile",
  };
});

describe("TutorialAssistant highlight activation", () => {
  const highlightedAssistant = () => (
    <>
      <div
        id="lesson-control"
        ref={(element) => {
          if (element)
            element.getBoundingClientRect = () => new DOMRect(20, 120, 160, 48);
        }}
      />
      {assistantElement()}
    </>
  );

  it("leaves the press to the marked control itself", () => {
    mocks.step = { ...mocks.step, elementIds: ["lesson-control"] };
    render(highlightedAssistant());
    const spotlight = document.body.querySelector(
      "div[data-battle-focus-layer].inset-0",
    );
    expect(spotlight?.querySelector("[data-spotlight-keep]")).toBeTruthy();
    expect(spotlight?.querySelector("button")).toBeNull();
    expect(spotlight?.className).toContain("pointer-events-none");
  });

  it("keeps a confirmation's words lit in a browser without :has()", () => {
    // The modal lookup starts on the document and searches inside each candidate.
    const restores = [document, Element.prototype].flatMap((root) =>
      (["querySelector", "querySelectorAll"] as const).map((name) => {
        const original: (selector: string) => unknown = root[name];
        return swapProperty(root, name, function (this: ParentNode, selector: string) {
          if (selector.includes(":has("))
            throw new DOMException(
              `'${selector}' is not a valid selector`,
              "SyntaxError",
            );
          return original.call(this, selector);
        });
      }),
    );
    try {
      expect(() => document.querySelectorAll("div:has(i)")).toThrow();
      expect(() => document.body.querySelector("div:has(i)")).toThrow();
      mocks.step = { ...mocks.step, elementIds: ["lesson-control"] };
      const modal = (box: DOMRect) => ({
        "data-modal": "",
        ref: (element: HTMLElement | null) => {
          if (element) element.getBoundingClientRect = () => box;
        },
      });
      render(
        <>
          <div {...modal(new DOMRect(400, 400, 200, 200))} />
          <div {...modal(new DOMRect(10, 60, 300, 200))}>{highlightedAssistant()}</div>
        </>,
      );
      const layer = document.body.querySelector("div[data-battle-focus-layer].inset-0");
      // Cut from the dim: the target, then the one confirmation holding it.
      const cuts = Array.from(layer?.querySelectorAll('mask rect[fill="black"]') ?? []);
      expect(cuts.map((cut) => cut.getAttribute("x"))).toEqual(["12", "7"]);
      cleanup();
    } finally {
      for (const restore of restores) restore();
    }
  });

  it("focuses the Notifications toggle in the open menu when the desktop sidebar appears", () => {
    localStorage.setItem("notificationsCollapsed", "true");
    mocks.step = {
      ...mocks.step,
      action: "Tap Assign XP.",
      elementIds: ["tutorial-unassigned-stats"],
      requiresGameMenu: true,
    };
    const menu = createRef<HTMLDivElement>();
    const measureDesktop = vi.fn(() => new DOMRect());
    // The desktop sidebar is hidden on phones. The clipped list in the menu
    // still gives its rows a size.
    vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
      this: Element,
    ) {
      if (this.closest("[hidden]")) return measureDesktop();
      return this.id === "tutorial-open-notifications"
        ? new DOMRect(1115, 267, 178, 30)
        : new DOMRect(1115, 297, 178, 24);
    });
    const notifications = (
      <CollapsibleNotifications
        notifications={[
          {
            id: "tutorial-unassigned-stats",
            href: "/profile/experience",
            name: "Assign XP",
            color: "blue",
          },
        ]}
      />
    );
    const view = render(
      <>
        <aside hidden>{notifications}</aside>
        <div ref={menu}>{notifications}</div>
        <TutorialAssistant
          sidebarBreakpoint={null}
          rightSideBarOpen
          setRightSideBarOpen={() => {}}
          rightSideBarRef={menu}
        />
      </>,
    );
    expect(measureDesktop).not.toHaveBeenCalled();
    const hole = document.body.querySelector<HTMLElement>(
      "div[data-battle-focus-layer] .absolute.rounded-lg",
    );
    expect(hole?.style.transform).toBe("translate(1107px, 259px)");
    expect(view.queryByText("Tap Assign XP.")).toBeNull();
    const phone = view.getByRole("button", { name: "Show 1 notifications" });
    phone.scrollIntoView = vi.fn();
    // Widening the window can expose the desktop copy while the menu stays open.
    view.container.querySelector<HTMLElement>("aside[hidden]")!.hidden = false;
    // The menu copy is offscreen. The newly visible desktop copy must not take focus.
    const restore = swapProperty(document, "elementsFromPoint", () => []);
    try {
      fireEvent.click(view.getByText("Open Notifications."));
    } finally {
      restore();
    }
    expect(phone.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(phone);
  });

  it.each([false, true])("fits the dock with hints %s", async (guided) => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
    getDefaultStore().set(guidedLessonAtom, {
      id: "puzzle",
      step: {
        id: "puzzle-step",
        title: "Tinman Defense Drill",
        target: guided ? "#tutorial-combat-action-basicAttack" : undefined,
      },
    });
    const view = render(
      <>
        <div id="tutorial-combat-field" />
        <div id="tutorial-combat-action-basicAttack" />
        <div data-spotlight-panel>
          <div
            data-combat-timeline
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => new DOMRect(330, 615, 660, 120);
            }}
          />
        </div>
        {assistantElement()}
      </>,
    );
    const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]");
    const field = document.getElementById("tutorial-combat-field");
    const action = document.getElementById("tutorial-combat-action-basicAttack");
    if (!dock || !field || !action) throw new Error("Missing puzzle controls");
    dock.getBoundingClientRect = () => new DOMRect(12, 510, 420, 200);
    field.getBoundingClientRect = () => new DOMRect(380, 40, 560, 470);
    action.getBoundingClientRect = () => new DOMRect(350, 520, 80, 90);
    act(() => window.dispatchEvent(new Event("resize")));
    await waitFor(() =>
      expect(
        document.documentElement.style.getPropertyValue("--activity-dock-width"),
      ).toBe("302px"),
    );
    if (!guided) expect(document.querySelector("[data-spotlight-keep]")).toBeNull();
    view.unmount();
    expect(
      document.documentElement.style.getPropertyValue("--activity-dock-width"),
    ).toBe("");
  });

  it("labels History beside the button on a narrow battlefield", () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
    const restoreWidth = swapProperty(window, "innerWidth", 390);
    try {
      getDefaultStore().set(guidedLessonAtom, {
        id: "lesson",
        step: {
          id: "compare",
          title: "Compare hits",
          target: "#lesson-control",
          marks: [{ selector: COMBAT_TIMELINE_SELECTOR, label: "Timeline" }],
        },
      });
      render(
        <>
          <button
            type="button"
            id="combat-history"
            data-state="closed"
            ref={(el) => {
              if (el) el.getBoundingClientRect = () => new DOMRect(8, 580, 40, 38);
            }}
          >
            History
          </button>
          {highlightedAssistant()}
        </>,
      );
      const label = document.querySelector("[data-spotlight-keep].border-dashed span");
      expect(label?.textContent).toBe("Timeline");
      expect(label?.classList.contains("left-full")).toBe(true);
    } finally {
      restoreWidth();
    }
  });

  it("reveals the requested battle action once and leaves subsequent swipes alone", () => {
    vi.spyOn(routing, "usePublicPathname").mockReturnValue("/combat");
    const move = "tutorial-combat-action-move";
    const reveal = vi.fn();
    getDefaultStore().set(guidedLessonAtom, {
      id: "lesson",
      step: { id: "choose", title: "Choose Move", target: `#${move}` },
    });
    render(
      <>
        <div
          className="battle-action-strip"
          ref={(strip) => {
            if (strip) Object.defineProperty(strip, "scrollWidth", { value: 700 });
          }}
        >
          <div
            id={move}
            ref={(tile) => {
              if (!tile) return;
              tile.scrollIntoView = reveal;
              tile.getBoundingClientRect = () => new DOMRect(635, 500, 60, 60);
            }}
          />
        </div>
        {assistantElement()}
      </>,
    );
    window.dispatchEvent(new Event("scroll"));
    expect(reveal).toHaveBeenCalledTimes(1);
    expect(reveal).toHaveBeenCalledWith({ block: "nearest", inline: "nearest" });
  });

  it.each(["main", "guided"])(
    "points back to Actions when the %s tutorial move is in an inactive tab",
    (tutorial) => {
      const move = "tutorial-combat-action-move";
      if (tutorial === "main") {
        mocks.step = { ...mocks.step, elementIds: [move] };
      } else {
        getDefaultStore().set(guidedLessonAtom, {
          id: "lesson",
          step: { id: "choose", title: "Choose Move", target: `#${move}` },
        });
      }
      render(
        <>
          <button
            type="button"
            role="tab"
            data-combat-actions-tab
            aria-selected="false"
            ref={(element) => {
              if (element)
                element.getBoundingClientRect = () => new DOMRect(20, 120, 160, 48);
            }}
          >
            Actions
          </button>
          {assistantElement()}
        </>,
      );
      expect(document.body.querySelector("[data-spotlight-keep]")).toBeTruthy();
    },
  );

  it.each(["main", "guided"])(
    "reveals crowded choices loaded above the viewport in the %s tutorial",
    async (tutorial) => {
      let scrollY = 500;
      let isReady = false;
      const restores = [
        swapProperty(window, "innerWidth", 375),
        swapProperty(window, "innerHeight", 667),
        swapProperty(window, "matchMedia", undefined),
      ];
      const originalScroll = Object.getOwnPropertyDescriptor(window, "scrollY");
      Object.defineProperty(window, "scrollY", {
        configurable: true,
        get: () => scrollY,
      });
      restores.push(
        swapProperty(document, "scrollingElement", {
          scrollHeight: 1800,
          clientHeight: 667,
          scrollBy: ({ top }: { top: number }) => {
            scrollY += top;
          },
        }),
      );
      try {
        if (tutorial === "main") {
          mocks.step = { ...mocks.step, elementIds: ["choices"] };
        } else {
          getDefaultStore().set(guidedLessonAtom, {
            id: "choices",
            step: { id: "choose", title: "Choose your strengths", target: "#choices" },
          });
        }
        const view = render(
          <>
            <div
              id="choices"
              ref={(element) => {
                if (element)
                  element.getBoundingClientRect = () =>
                    isReady
                      ? new DOMRect(20, 350 - scrollY, 335, 328)
                      : new DOMRect(0, 0, 0, 0);
              }}
            />
            {assistantElement()}
          </>,
        );
        const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]");
        if (!dock) throw new Error("No dock");
        dock.getBoundingClientRect = () => new DOMRect(12, 359, 351, 212);
        isReady = true;
        act(() => window.dispatchEvent(new Event("resize")));
        const choices = document.getElementById("choices");
        await waitFor(() =>
          expect(choices?.getBoundingClientRect().top).toBeGreaterThanOrEqual(0),
        );
        expect(choices?.getBoundingClientRect().bottom).toBeLessThan(359);
        expect(scrollY).toBeLessThan(500);
      } finally {
        for (const restore of restores.reverse()) restore();
        if (originalScroll) Object.defineProperty(window, "scrollY", originalScroll);
        else Reflect.deleteProperty(window, "scrollY");
      }
    },
  );

  it.each(["main", "guided"])(
    "preserves a visible player-scrolled target through toolbar height changes in the %s tutorial",
    async (tutorial) => {
      let scrollY = 0;
      const scrollBy = vi.fn(({ top }: { top: number }) => {
        scrollY += top;
      });
      const restores = [
        swapProperty(window, "innerWidth", 375),
        swapProperty(window, "innerHeight", 667),
        swapProperty(window, "matchMedia", undefined),
        swapProperty(window, "scrollY", undefined),
        swapProperty(document, "scrollingElement", {
          scrollHeight: 2400,
          clientHeight: 667,
          scrollBy,
        }),
      ];
      Object.defineProperty(window, "scrollY", {
        configurable: true,
        get: () => scrollY,
      });
      try {
        if (tutorial === "main") {
          mocks.step = { ...mocks.step, elementIds: ["toolbar-target"] };
        } else {
          getDefaultStore().set(guidedLessonAtom, {
            id: "toolbar",
            step: { id: "target", title: "Read below", target: "#toolbar-target" },
          });
        }
        const view = render(
          <>
            <div
              id="toolbar-target"
              ref={(element) => {
                if (element)
                  element.getBoundingClientRect = () =>
                    new DOMRect(20, 800 - scrollY, 335, 48);
              }}
            />
            {assistantElement()}
          </>,
        );
        const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]");
        if (!dock) throw new Error("No dock");
        dock.getBoundingClientRect = () =>
          new DOMRect(12, window.innerHeight - 267, 351, 171);
        act(() => window.dispatchEvent(new Event("resize")));
        await waitFor(() => expect(scrollY).toBeGreaterThan(0));
        await act(() => new Promise((done) => setTimeout(done, 600)));
        scrollY += 150;
        act(() => {
          window.dispatchEvent(new Event("touchmove"));
          window.dispatchEvent(new Event("scroll"));
        });
        await act(() => new Promise((done) => setTimeout(done, 300)));
        const playerScroll = scrollY;
        const calls = scrollBy.mock.calls.length;
        const target = document.getElementById("toolbar-target");
        expect(target?.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
        expect(target?.getBoundingClientRect().bottom).toBeLessThan(400);
        Object.defineProperty(window, "innerHeight", {
          configurable: true,
          value: 723,
        });
        act(() => window.dispatchEvent(new Event("resize")));
        await act(() => new Promise((done) => setTimeout(done, 600)));
        expect(scrollY).toBe(playerScroll);
        expect(scrollBy.mock.calls.length).toBe(calls);

        // A shorter screen that actually covers the target still recovers it.
        Object.defineProperty(window, "innerHeight", {
          configurable: true,
          value: 330,
        });
        act(() => window.dispatchEvent(new Event("resize")));
        await waitFor(() => expect(scrollY).toBeGreaterThan(playerScroll));
        expect(target?.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
        expect(target?.getBoundingClientRect().bottom).toBeLessThanOrEqual(63);
      } finally {
        for (const restore of restores.reverse()) restore();
      }
    },
  );
});
afterEach(() => {
  cleanup();
  getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" });
  getDefaultStore().set(guidedLessonAtom, null);
  vi.restoreAllMocks();
  dialogSpies.length = 0;
  close?.();
  close = undefined;
  mocks.client.clear();
  restoreBrowserGlobals();
});
const renderAssistant = () => render(assistantElement());

it("loads the village choice ahead only on the lessons leading up to it", () => {
  villageChoiceReads.length = 0;
  renderAssistant();
  expect(villageChoiceReads.length).toBeGreaterThan(0);
  expect(villageChoiceReads.some(Boolean)).toBe(false);
  cleanup();

  villageChoiceReads.length = 0;
  mocks.step = { ...mocks.step, id: "exam-tour" };
  renderAssistant();
  expect(villageChoiceReads.at(-1)).toBe(true);
});

it("pauses tutorial controls while chatting and restores the saved lesson on close", () => {
  mocks.step = { ...mocks.step, showNextButton: true };
  const view = renderAssistant();
  expect(view.getByRole("region", { name: "Tutorial: Welcome" })).toBeTruthy();
  act(() => getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "tavern" }));
  expect(view.queryByRole("region", { name: "Tutorial: Welcome" })).toBeNull();
  fireEvent.keyDown(window, { key: "Enter" });
  expect(mocks.next).not.toHaveBeenCalled();
  expect(mocks.disable).not.toHaveBeenCalled();
  act(() => getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" }));
  expect(view.getByRole("region", { name: "Tutorial: Welcome" })).toBeTruthy();
  fireEvent.keyDown(window, { key: "Enter" });
  expect(mocks.next).toHaveBeenCalledTimes(1);
  expect(
    mocks.client.getQueryData<ReturnType<typeof profile>>(key)?.userData.tutorialOn,
  ).toBe(true);
});

it("lets Activity controls handle Enter and arrow keys without advancing the lesson", async () => {
  mocks.step = { ...mocks.step, showNextButton: true };
  const view = renderAssistant();
  fireEvent.keyDown(
    view.getByRole("button", { name: "Swap Chat and Activity sides" }),
    { key: "Enter" },
  );
  act(() => view.getByRole("tab", { name: "Tutorial" }).focus());
  fireEvent.keyDown(view.getByRole("tab", { name: "Tutorial" }), { key: "ArrowRight" });
  expect(mocks.next).not.toHaveBeenCalled();
  await waitFor(() =>
    expect(
      view.getByRole("tab", { name: "Quests" }).getAttribute("aria-selected"),
    ).toBe("true"),
  );
  expect(document.activeElement).toBe(view.getByRole("tab", { name: "Quests" }));
  fireEvent.keyDown(document.activeElement!, { key: "ArrowLeft" });
  await waitFor(() =>
    expect(
      view.getByRole("tab", { name: "Tutorial" }).getAttribute("aria-selected"),
    ).toBe("true"),
  );
  expect(mocks.next).not.toHaveBeenCalled();
  fireEvent.keyDown(window, { key: "Enter" });
  expect(mocks.next).toHaveBeenCalledTimes(1);
});
const confirmDisable = (view: ReturnType<typeof renderAssistant>) => {
  fireEvent.click(view.getByRole("button", { name: "Skip tutorial" }));
  fireEvent.click(view.getByRole("button", { name: "Skip tutorial" }));
};
const observe = (queryFn: () => Promise<ReturnType<typeof profile>>) => {
  const observer = new QueryObserver(mocks.client, {
    queryKey: key,
    staleTime: Infinity,
    queryFn,
  });
  close = observer.subscribe(() => {});
};

describe("TutorialAssistant account boundary", () => {
  it.each(["/native-sign-in", "/native-sign-in/"])(
    "keeps tutorial and reward actions out of %s",
    (pathname) => {
      const route = vi.spyOn(routing, "usePublicPathname").mockReturnValue(pathname);
      const view = renderAssistant();
      expect(view.container.innerHTML).toBe("");
      expect(mocks.rewardHook).not.toHaveBeenCalled();
      route.mockReturnValue("/profile");
      view.rerender(assistantElement());
      expect(view.getByRole("button", { name: "Skip tutorial" })).toBeTruthy();
      expect(mocks.rewardHook).toHaveBeenCalled();
    },
  );
  it("does not mount login-required reward hooks for signed-out visitors", () => {
    mocks.client.removeQueries({ queryKey: key });
    const view = renderAssistant();
    expect(view.container.innerHTML).toBe("");
    expect(mocks.rewardHook).not.toHaveBeenCalled();
  });

  it("mounts after a profile arrives and unmounts when it disappears", () => {
    mocks.client.removeQueries({ queryKey: key });
    const view = renderAssistant();
    expect(mocks.rewardHook).not.toHaveBeenCalled();

    mocks.client.setQueryData(key, profile());
    view.rerender(assistantElement());
    expect(mocks.rewardHook).toHaveBeenCalled();
    expect(view.getByRole("button", { name: "Skip tutorial" })).toBeTruthy();

    mocks.rewardHook.mockClear();
    mocks.client.removeQueries({ queryKey: key });
    view.rerender(assistantElement());
    expect(view.container.innerHTML).toBe("");
    expect(mocks.rewardHook).not.toHaveBeenCalled();
  });
});

describe("TutorialAssistant skip confirmation", () => {
  // The real dialog, so its focus on opening is the one players get.
  beforeEach(() => {
    for (const spy of dialogSpies) spy.mockRestore();
    dialogSpies.length = 0;
  });
  afterEach(async () => {
    cleanup();
    await flushRadixFocus();
  });

  it("names what skipping gives up and leaves keeping the lessons as the default", async () => {
    const view = renderAssistant();
    fireEvent.click(view.getByRole("button", { name: "Skip tutorial" }));
    const dialog = await view.findByRole("dialog");
    expect(dialog.textContent).toContain("1 lesson is still ahead.");
    expect(dialog.textContent).toContain("Lessons on combat and training");
    expect(dialog.textContent).toContain("The pointer that shows what to tap next");
    expect(dialog.textContent).toContain(
      "you can turn the tutorial back on from the support button",
    );
    const keep = within(dialog).getByRole("button", { name: "Keep training" });
    const skip = within(dialog).getByRole("button", { name: "Skip tutorial" });
    // Keep training is the filled answer, after the quiet skip, and holds the focus.
    await waitFor(() => expect(document.activeElement).toBe(keep));
    expect(keep.className).toContain("bg-primary");
    expect(skip.className).not.toContain("bg-destructive");
    expect(
      skip.compareDocumentPosition(keep) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fireEvent.click(keep);
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(mocks.disable).not.toHaveBeenCalled();
    expect(view.getByRole("button", { name: "Skip tutorial" })).toBeTruthy();
  });

  it("still skips for a player who means it", async () => {
    const view = renderAssistant();
    fireEvent.click(view.getByRole("button", { name: "Skip tutorial" }));
    const dialog = await view.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Skip tutorial" }));
    await waitFor(() =>
      expect(mocks.disable).toHaveBeenCalledWith({ tutorialOn: false }),
    );
  });
});

describe("TutorialAssistant disable reconciliation", () => {
  it("releases the submission lock after a transport failure so the same tutorial can be retried", async () => {
    mocks.disable.mockRejectedValueOnce(new Error("Offline"));
    const view = renderAssistant();
    confirmDisable(view);
    await waitFor(() =>
      expect(
        view.getByText(
          "We couldn't turn off the tutorial. Your progress is unchanged; please try again.",
        ),
      ).toBeTruthy(),
    );
    expect(mocks.updateUser).not.toHaveBeenCalled();
    fireEvent.click(view.getByRole("button", { name: "Skip tutorial" }));
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(mocks.disable).toHaveBeenCalledTimes(2);
  });

  it("keeps an idle success fetch-free and closes the confirmation", async () => {
    const read = vi.fn(async () => profile(200, "actor", false));
    observe(read);
    const view = renderAssistant();
    confirmDisable(view);
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(mocks.client.getQueryData<ReturnType<typeof profile>>(key)).toEqual(
      profile(100, "actor", false),
    );
    expect(read).not.toHaveBeenCalled();
  });

  it("restarts an unrelated pending profile refresh", async () => {
    const read = vi
      .fn<() => Promise<ReturnType<typeof profile>>>()
      .mockImplementationOnce(() => new Promise(() => {}))
      .mockResolvedValue(profile(200, "actor", false));
    observe(read);
    const pending = mocks.client.invalidateQueries({ queryKey: key });
    expect(mocks.client.getQueryState(key)?.fetchStatus).toBe("fetching");
    const view = renderAssistant();
    confirmDisable(view);
    await waitFor(() =>
      expect(mocks.client.getQueryData<ReturnType<typeof profile>>(key)).toEqual(
        profile(200, "actor", false),
      ),
    );
    await pending;
    expect(read).toHaveBeenCalledTimes(2);
    expect(view.queryByRole("dialog")).toBeNull();
  });

  it("preserves invalidated idle profile reconciliation", async () => {
    const read = vi.fn(async () => profile(200, "actor", false));
    observe(read);
    await mocks.client.invalidateQueries({ queryKey: key, refetchType: "none" });
    const view = renderAssistant();
    confirmDisable(view);
    await waitFor(() =>
      expect(mocks.client.getQueryData<ReturnType<typeof profile>>(key)).toEqual(
        profile(200, "actor", false),
      ),
    );
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("ignores a successful response after switching accounts", async () => {
    let resolve!: (result: { success: boolean; message: string }) => void;
    mocks.disable.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        }),
    );
    const view = renderAssistant();
    confirmDisable(view);
    mocks.client.setQueryData(key, profile(300, "other"));
    view.rerender(assistantElement());
    await act(async () => {
      resolve({ success: true, message: "Saved" });
    });
    expect(mocks.client.getQueryData<ReturnType<typeof profile>>(key)).toEqual(
      profile(300, "other"),
    );
    expect(mocks.updateUser).not.toHaveBeenCalled();
    // The account switch closes the confirmation; only the panel's skip control remains.
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.getByRole("button", { name: "Skip tutorial" })).toBeTruthy();
  });
});

describe("TutorialAssistant completion sync", () => {
  const graduate = (rank: string) => {
    const { userData } = profile();
    mocks.client.setQueryData(key, { userData: { ...userData, rank, userQuests: [] } });
  };
  /** The player collapsed the dock on the current lesson. */
  const collapsed = () => {
    localStorage.setItem("activityDockOpen:actor", "false");
    localStorage.setItem(
      "activityDockCollapsedLesson:actor",
      JSON.stringify("welcome"),
    );
  };

  it("finishes the tutorial of a graduate whose lesson is collapsed", async () => {
    graduate("GENIN");
    collapsed();
    render(assistantElement());
    await waitFor(() =>
      expect(mocks.finish).toHaveBeenCalledWith({
        step: TUTORIAL_STEPS_COUNT,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
    expect(mocks.finish).toHaveBeenCalledTimes(1);
    await act(() =>
      mocks.finished?.({
        success: true,
        userPatch: { tutorialStep: TUTORIAL_STEPS_COUNT },
      }),
    );
    expect(
      mocks.client.getQueryData<ReturnType<typeof profile>>(key)?.userData.tutorialStep,
    ).toBe(TUTORIAL_STEPS_COUNT);
  });

  it("leaves a student with a collapsed lesson on their step", () => {
    graduate("STUDENT");
    collapsed();
    render(assistantElement());
    expect(mocks.finish).not.toHaveBeenCalled();
  });

  it("leaves the guided finish to the assistant while the lesson is on screen", () => {
    graduate("GENIN");
    render(assistantElement());
    expect(mocks.finish).not.toHaveBeenCalled();
  });
});

describe("TutorialAssistant collapsed lesson", () => {
  /** The player collapsed the dock on the current lesson. */
  const collapse = () => {
    localStorage.setItem("activityDockOpen:actor", "false");
    localStorage.setItem(
      "activityDockCollapsedLesson:actor",
      JSON.stringify("welcome"),
    );
  };
  /** A control on the page at a fixed place, as the lesson's target. */
  const control = (
    id: string,
    getRect: () => DOMRect = () => new DOMRect(400, 120, 160, 48),
  ) => (
    <button
      type="button"
      id={id}
      ref={(element) => {
        if (element) element.getBoundingClientRect = getRect;
      }}
    >
      Control
    </button>
  );
  /** Whether the collapsed launcher is currently dodging the highlighted control. */
  const dodges = () => !!document.querySelector('[data-dodge-highlight="true"]');
  /** Stub `ResizeObserver` to capture callbacks observing the Activity dock. */
  const stubDockResizeObserver = () => {
    const callbacks = new Set<() => void>();
    const restore = swapProperty(
      globalThis,
      "ResizeObserver",
      class {
        private callback: () => void;
        constructor(callback: () => void) {
          this.callback = callback;
        }
        observe(target: Element) {
          if (target.hasAttribute("data-activity-dock")) callbacks.add(this.callback);
        }
        unobserve() {}
        disconnect() {
          callbacks.delete(this.callback);
        }
      },
    );
    return {
      trigger: () => {
        for (const callback of callbacks) callback();
      },
      restore,
    };
  };
  const spotlightLayer = () =>
    document.body.querySelector("body > div[data-battle-focus-layer].inset-0");
  /** Where the ring's hole stands, padded around its control. */
  const ringedAt = () =>
    spotlightLayer()?.querySelector<HTMLElement>("[data-spotlight-keep]")?.style
      .transform;
  const CONTROL_RING = "translate(392px, 112px)";

  it("keeps the lesson's ring on its control, undimmed, and names what to do on the launcher", () => {
    mocks.step = {
      ...mocks.step,
      action: "Tap the control.",
      elementIds: ["lesson-control"],
    };
    collapse();
    const view = render(
      <>
        {control("lesson-control")}
        {assistantElement()}
      </>,
    );
    const launcher = view.getByRole("button", {
      name: "Open lesson: Tap the control.",
    });
    expect(launcher.textContent).toBe("Tap the control.");
    const layer = spotlightLayer();
    expect(ringedAt()).toBe(CONTROL_RING);
    // The player closed the panel to see the page: nothing dims it.
    expect(layer?.querySelector("svg mask")).toBeNull();
    expect(view.queryByRole("button", { name: "Collapse Activity" })).toBeNull();
    fireEvent.click(launcher);
    expect(view.getByRole("button", { name: "Collapse Activity" })).toBeTruthy();
    expect(
      view.getByRole("tab", { name: "Tutorial" }).getAttribute("aria-selected"),
    ).toBe("true");
    expect(view.queryByRole("button", { name: /^Open lesson/ })).toBeNull();
  });

  it("points a lesson waiting in the closed game menu at the menu button", () => {
    mocks.step = {
      ...mocks.step,
      action: "Tap Assign XP.",
      elementIds: ["tutorial-unassigned-stats"],
      requiresGameMenu: true,
    };
    collapse();
    const view = render(
      <>
        {control("tutorial-gameBtn")}
        <TutorialAssistant
          sidebarBreakpoint={null}
          rightSideBarOpen={false}
          setRightSideBarOpen={() => {}}
          rightSideBarRef={{ current: null }}
        />
      </>,
    );
    expect(
      view.getByRole("button", {
        name: "Open lesson: Open Alerts to assign XP.",
      }),
    ).toBeTruthy();
    expect(ringedAt()).toBe(CONTROL_RING);
  });

  it("steps its launcher aside while it would cover the control or the hand", async () => {
    mocks.step = {
      ...mocks.step,
      action: "Tap the control.",
      elementIds: ["lesson-control"],
    };
    collapse();
    const view = render(
      <>
        {control("lesson-control")}
        {assistantElement()}
      </>,
    );
    const launcher = view.getByRole("button", { name: /^Open lesson/ });
    launcher.getBoundingClientRect = () => new DOMRect(16, 300, 300, 44);
    const target = document.getElementById("lesson-control")!;
    expect(dodges()).toBe(false);
    // The hand points from below the control, over where the launcher rests.
    target.getBoundingClientRect = () => new DOMRect(200, 220, 160, 48);
    await waitFor(() => expect(dodges()).toBe(true));
    // Judged from its resting place, it returns once the control is clear of it.
    target.getBoundingClientRect = () => new DOMRect(200, 600, 160, 48);
    await waitFor(() => expect(dodges()).toBe(false));
  });

  it("leaves the launcher at the foot when dodging would land on the target", async () => {
    mocks.step = {
      ...mocks.step,
      action: "Tap the control.",
      elementIds: ["lesson-control"],
    };
    collapse();
    const view = render(
      <>
        {control("lesson-control")}
        {assistantElement()}
      </>,
    );
    const launcher = view.getByRole("button", { name: /^Open lesson/ });
    launcher.getBoundingClientRect = () => new DOMRect(16, 300, 300, 44);
    const target = document.getElementById("lesson-control")!;
    // Tall control reaching into the dodged landing zone (5rem = 80px, + 44px = 124px).
    target.getBoundingClientRect = () => new DOMRect(120, 90, 200, 260);
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(dodges()).toBe(false);
    // Once its top clears the dodged landing zone, the launcher steps aside.
    target.getBoundingClientRect = () => new DOMRect(120, 140, 200, 210);
    await waitFor(() => expect(dodges()).toBe(true));
    // Scrolling the control back into the dodged landing zone returns the launcher to the foot.
    target.getBoundingClientRect = () => new DOMRect(120, 120, 200, 230);
    await waitFor(() => expect(dodges()).toBe(false));
  });

  it("names a lesson that waits for Next without pointing at anything", () => {
    mocks.step = {
      ...mocks.step,
      elementIds: ["lesson-control"],
      showNextButton: true,
    };
    collapse();
    const view = render(
      <>
        {control("lesson-control")}
        {assistantElement()}
      </>,
    );
    expect(view.getByRole("button", { name: "Open lesson: Welcome" })).toBeTruthy();
    expect(spotlightLayer()).toBeNull();
  });

  it("waits for Next on the ramen lesson while stamina and chakra are full", () => {
    mocks.step = {
      ...mocks.step,
      action: "Buy a bowl of ramen.",
      elementIds: ["tutorial-ramen-menu"],
      advanceOn: "buyRamen",
    };
    const full = profile();
    full.userData.curStamina = 100;
    full.userData.maxStamina = 100;
    full.userData.curChakra = 100;
    full.userData.maxChakra = 100;
    mocks.client.setQueryData(key, full);
    collapse();
    const renderLesson = () => (
      <>
        {control("tutorial-ramen-menu")}
        {assistantElement()}
      </>
    );
    const view = render(renderLesson());
    expect(view.getByRole("button", { name: "Open lesson: Welcome" })).toBeTruthy();
    expect(spotlightLayer()).toBeNull();
    // Once a pool drops below full, bowls can be bought and the lesson points at them.
    mocks.client.setQueryData(key, {
      userData: { ...full.userData, curStamina: 80 },
    });
    view.rerender(renderLesson());
    expect(
      view.getByRole("button", { name: "Open lesson: Buy a bowl of ramen." }),
    ).toBeTruthy();
    expect(ringedAt()).toBe(CONTROL_RING);
  });

  it("re-measures launcher dodge geometry on viewport resize and launcher size change", async () => {
    const dockResize = stubDockResizeObserver();
    try {
      mocks.step = {
        ...mocks.step,
        action: "Tap the control.",
        elementIds: ["lesson-control"],
      };
      collapse();
      let viewportHeight = 800;
      let launcherHeight = 44;
      const view = render(
        <>
          {control("lesson-control", () => new DOMRect(200, 220, 160, 48))}
          {assistantElement()}
        </>,
      );
      const launcher = view.getByRole("button", { name: /^Open lesson/ });
      launcher.getBoundingClientRect = () =>
        new DOMRect(
          16,
          dodges() ? 80 : viewportHeight - 20 - launcherHeight,
          300,
          launcherHeight,
        );
      expect(dodges()).toBe(false);
      // Shrinking the viewport lifts the bottom-fixed launcher into the pointer's reach.
      viewportHeight = 364;
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(dodges()).toBe(true);
      // Growing the viewport clears the resting position even though the launcher dodged.
      viewportHeight = 800;
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(dodges()).toBe(false);
      // Growing the launcher in place (e.g. wrapping to two lines) re-measures overlap.
      viewportHeight = 414;
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(dodges()).toBe(false);
      launcherHeight = 84;
      act(() => {
        dockResize.trigger();
      });
      expect(dodges()).toBe(true);
      // Shrinking back to one line while dodged re-measures and returns to the foot.
      launcherHeight = 44;
      act(() => {
        dockResize.trigger();
      });
      expect(dodges()).toBe(false);
    } finally {
      dockResize.restore();
    }
  });

  it("re-measures launcher dodge geometry when the dock switches sides", async () => {
    mocks.step = {
      ...mocks.step,
      action: "Tap the control.",
      elementIds: ["lesson-control"],
    };
    collapse();
    const view = render(
      <>
        {control("lesson-control", () => new DOMRect(200, 220, 160, 48))}
        {assistantElement()}
      </>,
    );
    const dock = view.getByRole("complementary", { name: "Activity" });
    const launcher = view.getByRole("button", { name: /^Open lesson/ });
    launcher.getBoundingClientRect = () =>
      new DOMRect(
        dock.getAttribute("data-dock-side") === "right" ? 600 : 16,
        dodges() ? 80 : 280,
        300,
        44,
      );
    act(() => {
      window.dispatchEvent(new Event("resize"));
    });
    expect(dock.getAttribute("data-dock-side")).toBe("left");
    expect(dodges()).toBe(true);
    // Moving the dock to the right clears the target without a window or launcher resize.
    act(() => {
      window.dispatchEvent(
        new CustomEvent("localStorageSync", {
          detail: { key: "swapChatAndActivity", value: "true" },
        }),
      );
    });
    expect(dock.getAttribute("data-dock-side")).toBe("right");
    await waitFor(() => expect(dodges()).toBe(false));
    // Moving back to the left overlaps the target again and dodges.
    act(() => {
      window.dispatchEvent(
        new CustomEvent("localStorageSync", {
          detail: { key: "swapChatAndActivity", value: "false" },
        }),
      );
    });
    expect(dock.getAttribute("data-dock-side")).toBe("left");
    await waitFor(() => expect(dodges()).toBe(true));
  });

  it("caches resting launcher geometry across target moves and invalidates on mobile bar changes", async () => {
    try {
      mocks.step = {
        ...mocks.step,
        action: "Tap the control.",
        elementIds: ["lesson-control"],
      };
      collapse();
      let targetTop = 120;
      let launcherTop = 500;
      const view = render(
        <>
          {control("lesson-control", () => new DOMRect(200, targetTop, 160, 48))}
          {assistantElement()}
        </>,
      );
      const launcher = view.getByRole("button", { name: /^Open lesson/ });
      const measureLauncher = vi.fn(() => new DOMRect(16, launcherTop, 300, 44));
      launcher.getBoundingClientRect = measureLauncher;
      // First movement populates the resting geometry cache once.
      targetTop = 140;
      await waitFor(() => expect(measureLauncher).toHaveBeenCalledTimes(1));
      // Subsequent target movements reuse the cached rect without re-measuring the launcher.
      targetTop = 160;
      await waitFor(() =>
        expect(
          spotlightLayer()?.querySelector<HTMLElement>("[data-spotlight-keep]")?.style
            .transform,
        ).toBe("translate(192px, 152px)"),
      );
      targetTop = 180;
      await waitFor(() =>
        expect(
          spotlightLayer()?.querySelector<HTMLElement>("[data-spotlight-keep]")?.style
            .transform,
        ).toBe("translate(192px, 172px)"),
      );
      expect(measureLauncher).toHaveBeenCalledTimes(1);
      expect(dodges()).toBe(false);
      // Mounting the mobile bottom bar lifts the resting launcher into overlap and invalidates the cache.
      launcherTop = 260;
      act(() => {
        document.documentElement.style.setProperty("--game-bottom-nav-h", "80px");
        document.documentElement.setAttribute("data-mobile-activity-nav", "true");
      });
      await waitFor(() => expect(dodges()).toBe(true));
      expect(measureLauncher).toHaveBeenCalledTimes(2);
    } finally {
      document.documentElement.style.removeProperty("--game-bottom-nav-h");
      document.documentElement.removeAttribute("data-mobile-activity-nav");
    }
  });

  it("ignores unmeasured launcher rects without looping and dodges once laid out", () => {
    const dockResize = stubDockResizeObserver();
    try {
      mocks.step = {
        ...mocks.step,
        action: "Tap the control.",
        elementIds: ["lesson-control"],
      };
      collapse();
      let launcherRect = new DOMRect(16, 260, 300, 0);
      const view = render(
        <>
          {control("lesson-control", () => new DOMRect(200, 220, 160, 48))}
          {assistantElement()}
        </>,
      );
      const launcher = view.getByRole("button", { name: /^Open lesson/ });
      launcher.getBoundingClientRect = () => launcherRect;
      // Zero-height rect overlapping the target must neither dodge nor enter a layout loop.
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(dodges()).toBe(false);
      // Zero-width rect must likewise stay uncached and not dodge.
      launcherRect = new DOMRect(220, 260, 0, 44);
      act(() => {
        dockResize.trigger();
      });
      expect(dodges()).toBe(false);
      // Once laid out with non-zero dimensions, the launcher measures and dodges.
      launcherRect = new DOMRect(16, 260, 300, 44);
      act(() => {
        dockResize.trigger();
      });
      expect(dodges()).toBe(true);
    } finally {
      dockResize.restore();
    }
  });

  it("keeps the launcher at the foot and the scroll-down pointer above it for targets below the viewport", async () => {
    const restoreHeight = swapProperty(window, "innerHeight", 667);
    try {
      mocks.step = {
        ...mocks.step,
        action: "Tap the control.",
        elementIds: ["lesson-control"],
      };
      collapse();
      let targetTop = 650;
      const view = render(
        <>
          {control("lesson-control", () => new DOMRect(120, targetTop, 160, 48))}
          {assistantElement()}
        </>,
      );
      const dock = view.getByRole("complementary", { name: "Activity" });
      const launcher = view.getByRole("button", { name: /^Open lesson/ });
      const dockRect = () => new DOMRect(16, dodges() ? 80 : 595, 300, 44);
      dock.getBoundingClientRect = dockRect;
      launcher.getBoundingClientRect = dockRect;
      act(() => {
        window.dispatchEvent(new Event("resize"));
      });
      expect(dodges()).toBe(false);
      const scrollDown = view.getByRole("button", {
        name: "Scroll down to the highlighted control",
      });
      expect(scrollDown.style.bottom).toBe(`${667 - 595 + 12}px`);
      // Scrolling the target into view near the foot still dodges; scrolling it back off-screen restores the foot.
      targetTop = 580;
      await waitFor(() => expect(dodges()).toBe(true));
      targetTop = 650;
      await waitFor(() => expect(dodges()).toBe(false));
      expect(
        view.getByRole("button", {
          name: "Scroll down to the highlighted control",
        }).style.bottom,
      ).toBe(`${667 - 595 + 12}px`);
    } finally {
      restoreHeight();
    }
  });

  it("clips the collapsed spotlight ring to a hosted sector page", () => {
    mocks.step = {
      ...mocks.step,
      action: "Tap the control.",
      elementIds: ["lesson-control"],
    };
    collapse();
    render(
      <>
        <div
          className="sector-screen-dialog"
          ref={(element) => {
            if (element)
              element.getBoundingClientRect = () => new DOMRect(100, 160, 400, 300);
          }}
        >
          {control("lesson-control", () => new DOMRect(200, 120, 160, 80))}
        </div>
        {assistantElement()}
      </>,
    );
    const hole = spotlightLayer()?.querySelector<HTMLElement>("[data-spotlight-keep]");
    expect(hole?.style.transform).toBe("translate(192px, 152px)");
    expect(hole?.style.height).toBe("56px");
  });

  it("leaves a collapsed dock beside an open chat as it was", () => {
    mocks.step = {
      ...mocks.step,
      action: "Tap the control.",
      elementIds: ["lesson-control"],
    };
    localStorage.setItem("activityDockOpen:actor", "true");
    getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "tavern" });
    const view = render(
      <>
        {control("lesson-control")}
        {assistantElement()}
      </>,
    );
    expect(view.getByRole("button", { name: "Open Activity" })).toBeTruthy();
    expect(spotlightLayer()).toBeNull();
  });
});

it("shows a completed tutorial state and still presents available quest guidance", async () => {
  mocks.stepNumber = 100;
  mocks.step = undefined as never;
  const completed = profile();
  completed.userData.tutorialStep = 100;
  completed.userData.userQuests = [];
  completed.userData.questData = [];
  mocks.client.setQueryData(key, completed);
  const view = renderAssistant();
  fireEvent.click(view.getByRole("button", { name: "Open Activity" }));
  // Once the trials are over the lesson tab carries the story.
  fireEvent.mouseDown(view.getByRole("tab", { name: "Story" }), { button: 0 });
  expect(
    view.getByText(
      "Tutorial complete. Quest guidance will appear here when available.",
    ),
  ).toBeTruthy();
  expect(
    view.getByRole("link", { name: "Open tutorial settings" }).getAttribute("href"),
  ).toContain("setting=tutorial");
  completed.userData.userQuests = [
    {
      id: "attempt",
      questId: "quest",
      endAt: null,
      quest: {
        id: "quest",
        name: "Current quest",
        questType: "starter",
        description: "Follow your quest",
        consecutiveObjectives: false,
        content: { objectives: [], sceneCharacters: [] },
      },
    },
  ] as never;
  completed.userData.questData = [{ id: "quest", goals: [] }] as never;
  mocks.client.setQueryData(key, { userData: { ...completed.userData } });
  view.rerender(assistantElement());
  await waitFor(() =>
    expect(view.getByRole("region", { name: "Tutorial: Current quest" })).toBeTruthy(),
  );
  expect(
    view.queryByText(
      "Tutorial complete. Quest guidance will appear here when available.",
    ),
  ).toBeNull();
});

describe("TutorialAssistant guided lessons", () => {
  const lessonTable = () => (
    <>
      <button
        type="button"
        data-guided-target=""
        ref={(element) => {
          if (element)
            element.getBoundingClientRect = () => new DOMRect(40, 140, 120, 60);
        }}
      >
        Table control
      </button>
      {assistantElement()}
    </>
  );

  it("shows a registered lesson step in place of the tutorial and hands the tab back", () => {
    const onAnswer = vi.fn();
    getDefaultStore().set(guidedLessonAtom, {
      id: "lesson",
      step: {
        id: "first",
        eyebrow: "Lesson 1 of 6 · First Blood",
        title: "Your first card",
        progress: { position: 1, total: 6 },
        lead: <p>Rows hold your units.</p>,
        action: "Tap the card.",
        target: "[data-guided-target]",
        footer: (
          <button type="button" onClick={onAnswer}>
            Try again
          </button>
        ),
      },
    });
    const view = render(lessonTable());
    const panel = view.getByRole("region", { name: "Tutorial: Your first card" });
    expect(panel.textContent).toContain("Lesson 1 of 6 · First Blood");
    expect(panel.textContent).toContain("Tap the card.");
    expect(view.queryByRole("region", { name: "Tutorial: Welcome" })).toBeNull();
    // The spotlight rings the target and lets taps through to it.
    const hole = document.querySelector<HTMLElement>(
      "[data-battle-focus-layer] > .rounded-lg",
    );
    expect(hole?.style.transform).toBe("translate(32px, 132px)");
    expect(hole?.className).toContain("pointer-events-none");
    expect(document.querySelector("[data-guided-lesson-block]")).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    act(() => getDefaultStore().set(guidedLessonAtom, null));
    expect(view.getByRole("region", { name: "Tutorial: Welcome" })).toBeTruthy();
  });

  it("reveals the complete choices again after a height-only viewport resize", async () => {
    let scrollY = 0;
    let hasRecoveryControls = false;
    const restores = [
      swapProperty(window, "innerWidth", 375),
      swapProperty(window, "innerHeight", 844),
      swapProperty(window, "matchMedia", undefined),
    ];
    const originalScroll = Object.getOwnPropertyDescriptor(window, "scrollY");
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollY,
    });
    restores.push(
      swapProperty(document, "scrollingElement", {
        scrollHeight: 1400,
        clientHeight: 667,
        scrollBy: ({ top }: { top: number }) => {
          scrollY += top;
        },
      }),
    );
    try {
      getDefaultStore().set(guidedLessonAtom, {
        id: "choices",
        step: { id: "choose", title: "Choose your strengths", target: "#choices" },
      });
      const view = render(
        <>
          <div
            id="choices"
            ref={(element) => {
              if (element)
                element.getBoundingClientRect = () =>
                  new DOMRect(20, 350 - scrollY, 335, 328);
            }}
          />
          {assistantElement()}
        </>,
      );
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]");
      if (!dock) throw new Error("No dock");
      dock.getBoundingClientRect = () =>
        new DOMRect(
          12,
          window.innerHeight === 844 ? 600 : hasRecoveryControls ? 324 : 359,
          351,
          hasRecoveryControls ? 247 : 212,
        );
      await waitFor(() => expect(scrollY).toBeGreaterThan(0));
      const initialScroll = scrollY;
      Object.defineProperty(window, "innerHeight", { configurable: true, value: 667 });
      window.dispatchEvent(new Event("resize"));
      await waitFor(() => expect(scrollY).toBeGreaterThan(initialScroll));
      const choices = document.getElementById("choices");
      expect(choices?.getBoundingClientRect().top).toBeGreaterThanOrEqual(0);
      expect(choices?.getBoundingClientRect().bottom).toBeLessThan(359);
      // The stuck-step recovery footer can grow the dock after its text has folded.
      await new Promise((done) => setTimeout(done, 300));
      hasRecoveryControls = true;
      window.dispatchEvent(new Event("resize"));
      await waitFor(() => expect(choices?.getBoundingClientRect().top).toBe(0));
      // Once placed, scrolling back to the page heading belongs to the player.
      await new Promise((done) => setTimeout(done, 300));
      scrollY -= 40;
      const playerScroll = scrollY;
      window.dispatchEvent(new Event("scroll"));
      await new Promise((done) => setTimeout(done, 500));
      expect(scrollY).toBe(playerScroll);
    } finally {
      for (const restore of restores.reverse()) restore();
      if (originalScroll) Object.defineProperty(window, "scrollY", originalScroll);
      else Reflect.deleteProperty(window, "scrollY");
    }
  });

  it("steps aside for each step in turn while the page cannot scroll a target clear", async () => {
    const scrollBy = vi.fn();
    Object.defineProperty(document, "scrollingElement", {
      configurable: true,
      value: {
        scrollBy,
        scrollTop: 0,
        scrollHeight: window.innerHeight,
        clientHeight: window.innerHeight,
      },
    });
    let scrollY = 0;
    const realScrollY = Object.getOwnPropertyDescriptor(window, "scrollY");
    Object.defineProperty(window, "scrollY", {
      configurable: true,
      get: () => scrollY,
    });
    const step = (id: string) => ({
      id: "lesson",
      step: { id, title: id, action: "Tap Pass.", target: "[data-foot-target]" },
    });
    try {
      getDefaultStore().set(guidedLessonAtom, step("Take the round"));
      const view = render(
        <>
          <button
            type="button"
            data-foot-target=""
            ref={(element) => {
              if (element)
                element.getBoundingClientRect = () => new DOMRect(40, 600, 160, 44);
            }}
          >
            Pass
          </button>
          {assistantElement()}
        </>,
      );
      const dodged = (title: string) =>
        view
          .getByRole("region", { name: `Tutorial: ${title}` })
          .getAttribute("data-dodge-highlight");
      // The dock stands over the target at the foot of the screen, and clear of it at the top.
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]");
      if (!dock) throw new Error("No dock");
      dock.getBoundingClientRect = () =>
        new DOMRect(
          0,
          dock.querySelector("[data-dodge-highlight]") ? 60 : 590,
          420,
          150,
        );
      await waitFor(() => expect(dodged("Take the round")).toBe("true"), {
        timeout: 3000,
      });
      // The scene keeps its place.
      expect(scrollBy).not.toHaveBeenCalledWith({ top: 70, behavior: "auto" });

      // The next step finds the dock still aside, and the page has moved by a pixel or two.
      act(() => getDefaultStore().set(guidedLessonAtom, step("Give this round away")));
      scrollY = 2;
      await waitFor(() => expect(dodged("Give this round away")).toBe("true"), {
        timeout: 3000,
      });
      await new Promise((done) => setTimeout(done, 600));
      expect(dodged("Give this round away")).toBe("true");
      act(() => getDefaultStore().set(guidedLessonAtom, null));
    } finally {
      Reflect.deleteProperty(document, "scrollingElement");
      if (realScrollY) Object.defineProperty(window, "scrollY", realScrollY);
      else Reflect.deleteProperty(window, "scrollY");
    }
  });

  it("dims the page behind a blocking step and focuses its first answer", async () => {
    const off = profile();
    off.userData.tutorialOn = false;
    mocks.client.setQueryData(key, off);
    getDefaultStore().set(guidedLessonAtom, {
      id: "lesson",
      step: {
        id: "pass",
        title: "Pass now?",
        lead: <p>Lemu would play on here.</p>,
        blocking: true,
        footer: (
          <>
            <button type="button">Keep playing</button>
            <button type="button">Pass anyway</button>
          </>
        ),
      },
    });
    const view = render(lessonTable());
    // A lesson shows with the main tutorial off.
    expect(view.getByRole("region", { name: "Tutorial: Pass now?" })).toBeTruthy();
    expect(document.querySelector("[data-guided-lesson-block]")).toBeTruthy();
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Keep playing"),
    );
    act(() => getDefaultStore().set(guidedLessonAtom, null));
    expect(document.querySelector("[data-guided-lesson-block]")).toBeNull();
    expect(view.queryByRole("region", { name: "Tutorial: Pass now?" })).toBeNull();
  });
});
