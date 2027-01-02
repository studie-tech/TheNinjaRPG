import { afterEach, beforeEach, describe, expect, it, mock, vi } from "bun:test";
import { createHash } from "node:crypto";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render as renderView,
  waitFor,
} from "@testing-library/react";
import { getMutationKey } from "@trpc/react-query";
import { getDefaultStore } from "jotai";
import * as navigation from "next/navigation";
import { type ReactNode, useMemo } from "react";
import { createPortal } from "react-dom";
import * as client from "@/app/_trpc/client";
import * as sortableList from "@/components/ui/sortable-list";
import { toast as notices } from "@/components/ui/use-toast";
import {
  BLACKSTEEL_CHAPTERS,
  BLACKSTEEL_PROCTOR_AI_ID,
  IMG_URL_ASSISTANT,
  IMG_URL_HANDPOINTER,
  OrderedQuestTypesInTutorial,
  TUTORIAL_GENIN_EXAM_QUEST_ID,
  TUTORIAL_ITEM_ID,
  TUTORIAL_STEPS_COUNT,
  TUTORIAL_STEPS_FINGERPRINT,
} from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import type * as TutorialHooks from "@/hooks/tutorial";
import { storyPointedIdAtom } from "@/hooks/useStoryGuidance";
import { DialoguePlayer } from "@/layout/DialogueVoice";
import * as image from "@/layout/Image";
import * as logbook from "@/layout/Logbook";
import NavTabs from "@/layout/NavTabs";
import * as StoryDock from "@/layout/StoryDock";
import { guidedLessonAtom } from "@/layout/tutorial/guidedLesson";
import { chatPanelAtom } from "@/libs/chatPanel";
import { confirmedTravelHrefAtom } from "@/libs/confirmedTravel";
import { dialogChoiceContentId } from "@/libs/objectives";
import { calcLevelRequirements } from "@/libs/profile";
import { dialogueKey } from "@/libs/quest/dialogueVoices";
import { getQuestsTabLesson } from "@/libs/questsTabLesson";
import * as scrollGlide from "@/libs/scrollGlide";
import { spokenStepAtom } from "@/libs/storySceneState";
import * as toast from "@/libs/toast";
import {
  GENIN_QUEST_OBJECTIVES,
  getTutorialChapterProgress,
  missionRouteTargetId,
  TUTORIAL_FIGHT_CLAIM_ID,
  TUTORIAL_HOME_SECTOR,
  TUTORIAL_QUEUE_CHECK_STEP_ID,
  TUTORIAL_VILLAGE_CHOICE_STEP_ID,
  TUTORIAL_WAKE_SECTOR,
} from "@/libs/tutorial";
import type * as TutorialSteps from "@/libs/tutorialSteps";
import * as audio from "@/utils/audio";
import * as LayoutContext from "@/utils/LayoutContext";
import { parseHtml } from "@/utils/parse";
import * as routing from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import { DefeatOpponents } from "@/validators/objectives";
import type { UserDeltaResponse } from "@/validators/userCache";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { stubDialog } from "../setup/dialog";
import { sectorMap } from "../setup/sectorMap";

// Another assistant suite replaces these modules with one synthetic step, and Bun keeps
// module mocks across files. Query-suffixed imports load the real definitions again.
const realStepsPath = "../../src/libs/tutorialSteps.tsx?real";
const steps = (await import(realStepsPath)) as typeof TutorialSteps;
mock.module("@/libs/tutorialSteps", () => steps);
const realTutorialPath = "../../src/hooks/tutorial.tsx?real";
const tutorial = (await import(realTutorialPath)) as typeof TutorialHooks;
mock.module("@/hooks/tutorial", () => tutorial);
const storyDock: { card: StoryDock.StoryDockCard | null } = { card: null };
const {
  TUTORIAL_CHAPTERS,
  TUTORIAL_HOSPITALIZED_STEP,
  TUTORIAL_STEPS,
  lessonReadingSeconds,
} = steps;
const { default: TutorialAssistant } = await import("@/layout/TutorialAssistant");
const { useStoryScene } = await import("@/hooks/useStoryScene");

type Profile = {
  userId: string;
  tutorialOn: boolean;
  tutorialStep: number;
  status: string;
  battleId: string | null;
  level: number;
  rank: string;
  sector: number;
  experience?: number;
  earnedExperience: number;
  curStamina: number;
  maxStamina: number;
  curChakra: number;
  maxChakra: number;
  activePetId?: string;
  petAcquisitions: number;
  items?: readonly { itemId: string }[];
  playedBefore?: boolean;
  role: string;
  userQuests?: unknown[];
  questData?: unknown[];
};

let finishExpress: (result: UserDeltaResponse) => Promise<void>;
const state = {
  startExpress: vi.fn(),
  profile: undefined as unknown as Profile,
  pathname: "/profile",
  push: vi.fn(),
  replace: vi.fn(),
  updateUser: vi.fn(async (_patch: unknown) => {}),
  updateStep: vi.fn(),
  notify: vi.fn((_result: Parameters<typeof toast.showMutationToast>[0]) => {}),
  saveStep: vi.fn(async (_input: { step: number }) => ({ success: true })),
  disable: vi.fn(async () => ({ success: true, message: "Saved" })),
  sceneAssets: vi.fn(),
  checkRewards: vi.fn(),
  retryBattle: vi.fn(),
  setRightSideBarOpen: vi.fn(),
  scrollIntoView: vi.fn(),
  streaks: undefined as unknown,
};

const makeProfile = (tutorialStep: number, values: Partial<Profile> = {}): Profile => ({
  userId: "actor",
  tutorialOn: true,
  tutorialStep,
  status: "AWAKE",
  battleId: null,
  level: 2,
  rank: "STUDENT",
  sector: -1,
  earnedExperience: 10,
  curStamina: 10,
  maxStamina: 100,
  curChakra: 10,
  maxChakra: 100,
  petAcquisitions: 0,
  role: "USER",
  ...values,
});

/** A profile with one Energy queue entry waiting. */
const queuedEnergy = {
  energyQueueHead: 0,
  queue: [{ kind: "ENERGY", position: 1, stat: "defence", energy: 150 }],
} as unknown as Partial<Profile>;

const spies: { mockRestore: () => void }[] = [];
const stubStoryCard = () => {
  spies.push(
    vi.spyOn(StoryDock, "useStoryDockCard").mockImplementation(() => storyDock.card),
  );
  spies.push(vi.spyOn(StoryDock, "StorySpotlight").mockImplementation(() => null));
};
let restoreDialogs = () => {};

beforeEach(() => {
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  localStorage.clear();
  installBrowserGlobals({
    resizeObserver: true,
    animationFrame: () => 0,
    scrollIntoView: state.scrollIntoView,
  });
  getDefaultStore().set(chatPanelAtom, { owner: null, tab: "tavern" });
  getDefaultStore().set(confirmedTravelHrefAtom, null);
  getDefaultStore().set(UserContext.combatHeldResultAtom, undefined);
  for (const fn of [
    state.startExpress,
    state.push,
    state.replace,
    state.updateUser,
    state.updateStep,
    state.notify,
    state.saveStep,
    state.disable,
    state.sceneAssets,
    state.checkRewards,
    state.setRightSideBarOpen,
  ])
    fn.mockClear();
  state.pathname = "/profile";
  state.streaks = undefined;
  spies.push(
    vi
      .spyOn(UserContext, "useUserData")
      .mockImplementation(() => ({ data: state.profile }) as never),
  );
  spies.push(
    vi.spyOn(UserContext, "useUserDataSelector").mockImplementation((select) => {
      const data = state.profile;
      const selected = useMemo(
        () => (data ? select(data as never) : undefined),
        [data],
      );
      return {
        data: selected,
        updateUser: state.updateUser,
        prepareUserUpdate: () => 1,
        timeDiff: 0,
      } as never;
    }),
  );
  spies.push(
    vi.spyOn(routing, "usePublicPathname").mockImplementation(() => state.pathname),
  );
  spies.push(
    vi
      .spyOn(navigation, "useRouter")
      .mockImplementation(
        () => ({ push: state.push, replace: state.replace }) as never,
      ),
  );
  spies.push(vi.spyOn(image, "default").mockImplementation((() => null) as never));
  // The graduation screen celebrates with canvas confetti, which the test DOM cannot draw.
  spies.push(vi.spyOn(toast, "triggerConfetti").mockResolvedValue(undefined));
  spies.push(
    vi
      .spyOn(logbook, "QuestObjectives")
      .mockImplementation((({ quest }: { quest: { name: string } }) => (
        <p>Objectives of {quest.name}</p>
      )) as never),
  );
  spies.push(
    vi
      .spyOn(logbook, "useCheckRewards")
      .mockImplementation(
        () => ({ checkRewards: state.checkRewards, isCheckingRewards: false }) as never,
      ),
  );
  spies.push(
    vi.spyOn(sortableList, "SortableList").mockImplementation((({
      items,
    }: {
      items: { id: string; label: string }[];
    }) => (
      <ol>
        {items.map((item) => (
          <li key={item.id}>{item.label}</li>
        ))}
      </ol>
    )) as never),
  );
  spies.push(vi.spyOn(toast, "showMutationToast").mockImplementation(state.notify));
  const invalidate = { invalidate: async () => {} };
  const api = Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      profile: { getDashboard: invalidate },
      jutsu: { getUserJutsus: invalidate, getLoadouts: invalidate },
      item: { getUserItems: invalidate },
    }),
    profile: {
      startExpressTrials: {
        useMutation: (options: {
          onMutate: () => unknown;
          onSuccess: (
            result: UserDeltaResponse,
            input: unknown,
            context: unknown,
          ) => Promise<void>;
        }) => ({
          mutate: (input: unknown) => {
            state.startExpress(input);
            const context = options.onMutate();
            finishExpress = (result) => options.onSuccess(result, input, context);
          },
        }),
      },
      updatePreferences: { useMutation: () => ({ mutateAsync: state.disable }) },
      updateTutorialStep: {
        _def: () => ({ path: ["profile", "updateTutorialStep"] }),
        // The step changes optimistically before the save, as the real mutation does.
        useMutation: (options: {
          onMutate?: (variables: { step: number }) => Promise<unknown>;
        }) => ({
          mutate: state.updateStep,
          mutateAsync: async (variables: { step: number }) => {
            await options.onMutate?.(variables);
            return state.saveStep(variables);
          },
        }),
      },
    },
    quests: {
      retryBattle: {
        useMutation: () => ({ mutate: state.retryBattle, isPending: false }),
      },
    },
    travel: {
      getSectorData: { useQuery: () => ({ data: undefined }) },
      getStoryCast: {
        useQuery: () => ({
          data: { [BLACKSTEEL_PROCTOR_AI_ID]: { avatar: "exam.webp" } },
          isPending: false,
        }),
      },
    },
    village: {
      getVillageChoices: { useQuery: () => ({ data: [], isPending: false }) },
    },
    // The "Tomorrow" screen previews day 2 of the daily streak, and the Dashboard lesson
    // closes once no day is left to claim.
    activityStreak: {
      getUserStreaks: { useQuery: () => ({ data: state.streaks }) },
    },
    gameAsset: {
      getSceneAssets: {
        useQuery: (input: unknown, options: unknown) => {
          state.sceneAssets(input, options);
          return {
            data: [
              { type: "SCENE_CHARACTER", image: "https://example.com/proctor.png" },
            ],
          };
        },
      },
    },
  });
  spies.push(api as never);
  restoreDialogs = stubDialog();
});

afterEach(() => {
  storyDock.card = null;
  cleanup();
  getDefaultStore().set(storyPointedIdAtom, undefined);
  getDefaultStore().set(guidedLessonAtom, null);
  vi.useRealTimers();
  for (const spy of spies.splice(0)) spy.mockRestore();
  restoreDialogs();
  restoreBrowserGlobals();
});

const render = (ui: ReactNode) => {
  const queryClient = new QueryClient();
  return renderView(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
};

const assistant = (
  sidebarBreakpoint: number | null = 768,
  rightSideBarOpen = false,
  rightSideBarRef: React.RefObject<HTMLDivElement | null> = { current: null },
) => (
  <TutorialAssistant
    sidebarBreakpoint={sidebarBreakpoint}
    rightSideBarOpen={rightSideBarOpen}
    setRightSideBarOpen={state.setRightSideBarOpen}
    rightSideBarRef={rightSideBarRef}
  />
);

/** A visible element the assistant can measure, standing in for the page's control. */
const Target = ({
  id,
  box = new DOMRect(40, 300, 160, 48),
}: {
  id: string;
  box?: DOMRect;
}) => (
  <div
    id={id}
    ref={(element) => {
      if (element) element.getBoundingClientRect = () => box;
    }}
  />
);

const show = (
  step: number,
  values: Partial<Profile> = {},
  pathname?: string,
  extra?: ReactNode,
  breakpoint?: number | null,
) => {
  state.profile = makeProfile(step, values);
  state.pathname =
    pathname ?? TUTORIAL_STEPS[step]?.page.split(/[?#]/)[0] ?? "/profile";
  return render(
    <>
      {extra}
      {assistant(breakpoint)}
    </>,
  );
};

/**
 * Renders a step and waits out its reading time and the idle delay before the lesson
 * offers its own buttons.
 */
const showAfterIdle = (...args: Parameters<typeof show>) => {
  vi.useFakeTimers();
  const view = show(...args);
  act(() => vi.advanceTimersByTime(idleWaitMs(args[0])));
  vi.useRealTimers();
  return view;
};

/** The first wait before a step's own buttons: its reading time, then 10 s idle. */
const idleWaitMs = (step: number) =>
  Math.ceil((lessonReadingSeconds(TUTORIAL_STEPS[step]!) + 10) * 1000);

const textOf = (node: ReactNode) =>
  render(<div>{node}</div>).container.textContent ?? "";

const lesson = (view: ReturnType<typeof render>, title: string) =>
  view.getByRole("region", { name: `Tutorial: ${title}` });

const overlay = () =>
  document.body.querySelector<HTMLElement>("div[data-battle-focus-layer].inset-0");

const swell = () =>
  overlay()?.querySelector(String.raw`.motion-safe\:animate-spotlight-nudge`);

describe("each tutorial step", () => {
  it("covers every defined step", () => {
    expect(TUTORIAL_STEPS).toHaveLength(TUTORIAL_STEPS_COUNT);
  });

  it.each(["mission-find-pup", "exam-walk"])(
    "never points at the whole sector while the %s marker is out of view",
    (id) => {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      show(index, {}, "/travel", <Target id="tutorial-travel-sector" />);
      expect(overlay()).toBeNull();
      expect(state.saveStep).not.toHaveBeenCalled();
    },
  );

  it("names the lesson order the step saves are made under", () => {
    // A new order needs a new fingerprint and a migration that remaps saved steps.
    const ids = TUTORIAL_STEPS.map((step) => step.id).join("\n");
    const fingerprint = createHash("sha256").update(ids).digest("hex").slice(0, 12);
    expect(fingerprint).toBe(TUTORIAL_STEPS_FINGERPRINT);
  });

  it.each(TUTORIAL_STEPS.map((step, index) => [index, step.id] as const))(
    "step %i (%s) shows its lesson, highlight and advance controls",
    async (index) => {
      const step = TUTORIAL_STEPS[index]!;
      const target = step.explainAt?.[0] ?? step.elementIds?.[0];
      // The sanctuary stands on Wake Island's village page.
      const values: Partial<Profile> =
        step.arrivesAt === "/pets" || step.page === "/pets"
          ? { sector: TUTORIAL_WAKE_SECTOR }
          : step.id === TUTORIAL_QUEUE_CHECK_STEP_ID
            ? queuedEnergy
            : {};
      const view = show(
        index,
        step.levelGoal ? { ...values, level: step.levelGoal - 1 } : values,
        undefined,
        target ? <Target id={target} /> : null,
      );
      const region = lesson(view, step.title);
      expect(region.getAttribute("data-tutorial-step")).toBe(step.id);

      // The test window is wider than the sidebar breakpoint: the menu is a sidebar.
      const shown =
        (target && step.elementDescriptions?.[target]) ??
        step.sidebarDescription ??
        step.description;
      const description = textOf(typeof shown === "string" ? parseHtml(shown) : shown);
      expect(region.textContent).toContain(description);
      const progress = getTutorialChapterProgress(TUTORIAL_STEPS, index)!;
      const chapterIndex = TUTORIAL_CHAPTERS.findIndex(
        (chapter) => chapter.id === progress.chapter,
      );
      expect(region.textContent).toContain(
        `Chapter ${chapterIndex + 1} of ${TUTORIAL_CHAPTERS.length} · ${TUTORIAL_CHAPTERS[chapterIndex]?.title}`,
      );
      expect(
        view
          .getByRole("progressbar", { name: "Chapter progress" })
          .getAttribute("aria-valuenow"),
      ).toBe(String(progress.position));
      const action = (target && step.elementActions?.[target]) ?? step.action;
      if (action) expect(region.textContent).toContain(action);

      // The highlight surrounds the step's first target and leaves its presses to it,
      // unless it only shows something: then pressing it goes on, as Next does.
      const hole = overlay()?.querySelector<HTMLElement>(".absolute.rounded-lg");
      if (target) {
        expect(hole?.style.transform).toBe("translate(32px, 292px)");
        expect(hole?.className).toContain("pointer-events-none");
        expect(!!overlay()?.querySelector(".animate-spotlight-ping")).toBe(
          !!action || !!step.showNextButton,
        );
        expect(!!overlay()?.querySelector("[data-spotlight-press]")).toBe(
          !!step.showNextButton,
        );
      } else {
        expect(overlay() === null).toBe(true);
      }

      const nextLabel =
        step.nextLabel ?? (index === TUTORIAL_STEPS.length - 1 ? "Finish" : "Next");
      expect(!!view.queryByRole("button", { name: nextLabel })).toBe(
        !!step.showNextButton,
      );

      // Each way of advancing is tried on a fresh lesson: the last one hides on advance.
      const advance = async (
        press: (view: ReturnType<typeof render>) => void,
        advances: boolean,
      ) => {
        cleanup();
        state.saveStep.mockClear();
        state.updateUser.mockClear();
        const fresh = show(
          index,
          values,
          undefined,
          target ? <Target id={target} /> : null,
        );
        press(fresh);
        if (advances) {
          await waitFor(() =>
            expect(state.saveStep).toHaveBeenCalledWith({
              step: index + 1,
              fingerprint: TUTORIAL_STEPS_FINGERPRINT,
            }),
          );
          expect(state.updateUser).toHaveBeenCalledWith({ tutorialStep: index + 1 });
        } else {
          await act(async () => {});
          expect(state.saveStep).not.toHaveBeenCalled();
        }
      };
      // Enter advances exactly the steps that offer Next.
      await advance(
        () => fireEvent.keyDown(window, { key: "Enter" }),
        !!step.showNextButton,
      );
      if (step.showNextButton)
        await advance(
          (fresh) => fireEvent.click(fresh.getByRole("button", { name: nextLabel })),
          true,
        );
      expect(state.push).not.toHaveBeenCalled();
      expect(state.replace).not.toHaveBeenCalled();
      expect(state.updateStep).not.toHaveBeenCalled();
    },
  );
});

describe("collapsed graduation", () => {
  /** The player collapsed the dock on the lesson at `index`. */
  const collapseOn = (index: number) => {
    localStorage.setItem("activityDockOpen:actor", "false");
    localStorage.setItem(
      "activityDockCollapsedLesson:actor",
      JSON.stringify(TUTORIAL_STEPS[index]!.id),
    );
  };

  it("moves a graduate whose lesson is collapsed onto the full-screen promotion", async () => {
    collapseOn(5);
    const rankUp = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-rank-up");
    show(5, { rank: "GENIN", userQuests: [] });
    await waitFor(() =>
      expect(state.updateStep).toHaveBeenCalledWith({
        step: rankUp,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
    expect(state.updateStep).toHaveBeenCalledTimes(1);
  });

  it.each(["mission-level-up", "genin-level-up"])(
    "advances collapsed %s only after the level grant is confirmed",
    async (id) => {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      const goal = TUTORIAL_STEPS[index]!.levelGoal!;
      collapseOn(index);
      const view = show(
        index,
        {
          level: goal - 1,
          experience: calcLevelRequirements(goal - 1),
          earnedExperience: 0,
          userQuests: [],
        },
        "/profile/experience",
      );
      await act(async () => {});
      expect(state.saveStep).not.toHaveBeenCalled();
      expect(state.updateStep).not.toHaveBeenCalled();
      state.profile = { ...state.profile, level: goal };
      view.rerender(assistant());
      await waitFor(() =>
        expect(state.saveStep).toHaveBeenCalledWith({
          step: index + 1,
          fingerprint: TUTORIAL_STEPS_FINGERPRINT,
        }),
      );
      expect(state.saveStep).toHaveBeenCalledTimes(1);
      expect(state.updateStep).not.toHaveBeenCalled();
    },
  );

  /** A Road to Genin attempt whose tracker holds the given goals. */
  const geninQuest = (goals: { id: string; done: boolean }[]) => ({
    userQuests: [
      {
        id: "attempt",
        questId: TUTORIAL_GENIN_EXAM_QUEST_ID,
        endAt: null,
        completed: 0,
        quest: {
          id: TUTORIAL_GENIN_EXAM_QUEST_ID,
          name: "Road to Genin",
          questType: "starter",
          consecutiveObjectives: true,
          content: {
            reward: { reward_rank: "GENIN", reward_exp: 0, reward_money: 0 },
            objectives: [],
          },
        },
      },
    ],
    questData: [{ id: TUTORIAL_GENIN_EXAM_QUEST_ID, goals }],
  });

  it("moves a player who reports for duty with the lesson collapsed on to the claim", async () => {
    const report = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-report");
    collapseOn(report);
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-claim");
    const [akasumi] = GENIN_QUEST_OBJECTIVES.report.slice(2);
    show(report, {
      sector: 1335,
      ...geninQuest([
        { id: akasumi!, done: true },
        { id: GENIN_QUEST_OBJECTIVES.win, done: true },
      ]),
    });
    await waitFor(() =>
      expect(state.updateStep).toHaveBeenCalledWith({
        step: claim,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
    expect(state.updateStep).toHaveBeenCalledTimes(1);
  });

  it("leaves a player on their way home with the lesson collapsed on the trip", async () => {
    const report = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-report");
    collapseOn(report);
    const [akasumi] = GENIN_QUEST_OBJECTIVES.report.slice(2);
    show(report, {
      sector: TUTORIAL_WAKE_SECTOR,
      ...geninQuest([{ id: akasumi!, done: false }]),
    });
    await act(async () => {});
    expect(state.updateStep).not.toHaveBeenCalled();
  });
});

describe("step overrides", () => {
  it("identifies Lemu without a scene sprite, practice steps included", () => {
    const practice = TUTORIAL_STEPS.findIndex((step) => step.page === "*");
    for (const index of [0, practice]) {
      const drawn = image.default as unknown as ReturnType<typeof vi.fn>;
      drawn.mockClear();
      const view = show(index);
      const region = lesson(view, TUTORIAL_STEPS[index]!.title);
      expect(region.textContent).toContain("Lemu");
      expect(drawn.mock.calls.some(([props]) => props?.src === IMG_URL_ASSISTANT)).toBe(
        false,
      );
      cleanup();
    }
  });

  it("points to a highlight scrolled out of view and scrolls to it on a tap", () => {
    const scrollBy = vi.fn();
    const original = window.scrollBy;
    window.scrollBy = scrollBy as never;
    const below = window.innerHeight + 400;
    const view = show(
      TUTORIAL_STEPS.findIndex((step) => step.id === "academy-building"),
      {},
      undefined,
      <Target id="tutorial-academy" box={new DOMRect(40, below, 160, 48)} />,
    );
    fireEvent.click(
      view.getByRole("button", { name: "Scroll down to the highlighted control" }),
    );
    expect(scrollBy).toHaveBeenCalledWith({
      top: below - window.innerHeight * 0.35,
      behavior: "auto",
    });
    window.scrollBy = original;
  });

  it("says so when the Energy queue has trained before it is looked at", () => {
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === TUTORIAL_QUEUE_CHECK_STEP_ID,
    );
    const view = show(index);
    const region = lesson(view, TUTORIAL_STEPS[index]!.title);
    expect(region.textContent).toContain("it trained Defence and is empty again");
    expect(view.getByRole("button", { name: "Next" })).toBeTruthy();
  });

  it("waits for Offence before explaining Max, even after the route has loaded", async () => {
    const layout = vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    const play = vi.spyOn(audio, "playDialogue").mockReturnValue(null);
    // Allow a layout pass and the voice player’s delay before checking each screen.
    const settle = () =>
      act(async () => {
        vi.advanceTimersByTime(500);
      });
    try {
      render(<DialoguePlayer volume={1} />);
      vi.useFakeTimers();
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-train-stat");
      const view = show(index);
      expect(view.queryByText(/Max uses/)).toBeNull();
      await settle();
      expect(play).not.toHaveBeenCalled();
      view.rerender(
        <>
          <Target id="tutorial-Stats" />
          {assistant()}
        </>,
      );
      expect(view.queryByText(/Max uses/)).toBeNull();
      await settle();
      expect(play).not.toHaveBeenCalled();
      expect(view.getByText(/Open the Stats tab/)).toBeTruthy();
      view.rerender(
        <>
          <Target key="offence" id="tutorial-traininggrounds-offence" />
          {assistant()}
        </>,
      );
      await settle();
      expect(view.getByText(/Max uses/).textContent).toContain("Lemu");
      await settle();
      vi.useRealTimers();
      await waitFor(() => expect(play).toHaveBeenCalledTimes(1));
      expect(play.mock.calls[0]?.[0]).toBe(
        dialogueKey(textOf(parseHtml(String(TUTORIAL_STEPS[index]!.description)))),
      );
    } finally {
      vi.useRealTimers();
      play.mockRestore();
      layout.mockRestore();
    }
  });

  it.each([
    ["tools-queue-energy", "tutorial-traininggrounds-defence"],
    ["tools-train-jutsu", "tutorial-traininggrounds-trainJutsu-proceed"],
    ["tools-buy-shuriken", "tutorial-itemshop-confirmPurchase-proceed"],
    ["arena-enter", "tutorial-battlearena-mode-Arena"],
    ["exam-dashboard", "tutorial-Dashboard"],
  ] as const)(
    "keeps the prompt focused on the visible control during %s",
    (id, target) => {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      const step = TUTORIAL_STEPS[index]!;
      const view = show(index, {}, undefined, <Target id={target} />);
      const region = lesson(view, step.title);
      expect(region.textContent).toContain(
        step.elementActions?.[target] ?? step.action!,
      );
      expect(region.textContent).not.toContain(
        textOf(parseHtml(String(step.description))),
      );
    },
  );

  it("asks for the control pressed first, and for nothing after it until then", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-energy");
    const view = show(index, {}, undefined, <Target id="tutorial-Stats" />);
    expect(lesson(view, TUTORIAL_STEPS[index]!.title).textContent).toContain(
      "Open the Stats tab.",
    );
    expect(view.queryByRole("button", { name: "Next" })).toBeNull();
    cleanup();
    const opened = show(index, {}, undefined, <Target id="tutorial-training-energy" />);
    expect(opened.getByRole("button", { name: "Next" })).toBeTruthy();
  });

  it("shows the hospital lesson over any step while hospitalized", () => {
    const view = show(
      5,
      { status: "HOSPITALIZED" },
      "/hospital",
      <Target id="tutorial-hospital-buttons" />,
    );
    const region = lesson(view, TUTORIAL_HOSPITALIZED_STEP.title);
    expect(region.getAttribute("data-tutorial-step")).toBe("hospitalized");
    expect(region.textContent).toContain(TUTORIAL_HOSPITALIZED_STEP.action!);
    expect(overlay()).toBeTruthy();
    expect(state.push).not.toHaveBeenCalled();
  });

  it("celebrates a formed bond and moves on with Next alone", async () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.advanceOn === "petAdopt");
    const target = <Target id="tutorial-sanctuary-pup" />;
    const sector = TUTORIAL_WAKE_SECTOR;
    const before = show(index, { sector, petAcquisitions: 1 }, "/pets", target);
    const returning = lesson(before, "A bond is formed").textContent;
    expect(returning).toContain("You and your companion already share a bond");
    expect(returning).toContain("hounds yelp twice");
    expect(returning).not.toContain("first bond is free");
    cleanup();
    const view = show(index, { sector, petAcquisitions: 0 }, "/pets", target);
    const first = lesson(view, TUTORIAL_STEPS[index]!.title).textContent;
    expect(first).toContain("hounds yelp twice");
    expect(first).toContain("first bond is free");
    expect(overlay()).toBeTruthy();
    state.profile = makeProfile(index, { sector, petAcquisitions: 1 });
    view.rerender(
      <>
        {target}
        {assistant()}
      </>,
    );
    const region = lesson(view, "A bond is formed");
    expect(region.textContent).toContain("The bond is sealed");
    // The wait it names matches the painting progress on the page.
    expect(region.textContent).toContain("usually painted in about 20 seconds");
    // Nothing on the page is pressed to go on.
    await waitFor(() => expect(overlay() === null).toBe(true));
    expect(state.saveStep).not.toHaveBeenCalled();
    // Nothing reports an adoption, so the reveal moves on with Next or Enter.
    expect(view.getByRole("button", { name: "Next" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() =>
      expect(state.saveStep).toHaveBeenCalledWith({
        step: index + 1,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
  });

  it("explains greyed-out ramen to a player with full stamina and chakra", async () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.advanceOn === "buyRamen");
    const view = show(index, { curStamina: 100, curChakra: 100 });
    const region = lesson(view, TUTORIAL_STEPS[index]!.title);
    expect(region.textContent).toContain("Your stamina and chakra are full right now");
    expect(region.textContent).toContain("Tap Next.");
    expect(view.getByRole("button", { name: "Next" })).toBeTruthy();
    fireEvent.keyDown(window, { key: "Enter" });
    await waitFor(() =>
      expect(state.saveStep).toHaveBeenCalledWith({
        step: index + 1,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
  });

  it.each([
    ["XP form", "refusal"],
    ["assignment skip", "Retry"],
    ["XP form", "reconnect behind chat"],
  ])(
    "waits for the %s save when the level settles first and handles %s",
    async (source, recovery) => {
      const dismiss = vi.spyOn(notices, "dismiss").mockImplementation(() => "");
      spies.push(dismiss);
      if (recovery === "reconnect behind chat")
        getDefaultStore().set(chatPanelAtom, { owner: "chat", tab: "tavern" });
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-assign");
      const save = deferred<{ success: boolean }>();
      const advance = deferred<{ success: boolean }>();
      const handlesTransportError: boolean[] = [];
      const handlesUnstructuredError: boolean[] = [];
      state.saveStep
        .mockReturnValueOnce(save.promise)
        .mockReturnValueOnce(advance.promise);
      Object.assign(client.api.profile.updateTutorialStep, {
        useMutation: (options: {
          onMutate?: (input: { step: number }) => Promise<unknown>;
        }) =>
          useMutation({
            ...options,
            mutationKey: getMutationKey(client.api.profile.updateTutorialStep),
            mutationFn: async (input: { step: number }, { meta }) => {
              handlesTransportError.push(meta?.handlesTransportError === true);
              handlesUnstructuredError.push(meta?.handlesUnstructuredError === true);
              return {
                ...(await state.saveStep(input)),
                userPatch: { tutorialStep: input.step },
              };
            },
          }),
      });
      // The form reports its action through a different mutation observer from the dock.
      const Assignment = () => {
        const { completeTutorialAction } = tutorial.useTutorialStep();
        return (
          <button
            type="button"
            onClick={() => void completeTutorialAction("assignStats")}
          >
            Assign
          </button>
        );
      };
      const settled = { level: 3, experience: 0, earnedExperience: 0 };
      const fromForm = source === "XP form";
      const form = fromForm ? <Assignment /> : null;
      const page = () => (
        <>
          {form}
          {assistant()}
        </>
      );
      state.profile = makeProfile(index, fromForm ? {} : settled);
      state.pathname = "/profile/experience";
      const view = render(page());
      if (fromForm) fireEvent.click(view.getByRole("button", { name: "Assign" }));
      await waitFor(() => expect(state.saveStep).toHaveBeenCalledTimes(1));
      expect(state.updateUser).toHaveBeenCalledWith({ tutorialStep: index + 1 });

      // The optimistic profile reaches the level lesson before the server replies.
      state.profile = makeProfile(index + 1, settled);
      view.rerender(page());
      await act(async () => {});
      expect(state.saveStep).toHaveBeenCalledTimes(1);
      save.resolve({ success: true });
      await waitFor(() => expect(state.saveStep).toHaveBeenCalledTimes(2));
      expect(state.saveStep).toHaveBeenLastCalledWith({
        step: index + 2,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      });

      // Player actions keep transport feedback. Both automatic saves stay quiet.
      expect(handlesTransportError).toEqual([!fromForm, true]);
      // Only the level lesson offers its own recovery for an unreadable response.
      expect(handlesUnstructuredError).toEqual([false, true]);

      // A refusal or a lost response rolls back the advance without a retry loop.
      state.profile = makeProfile(index + 2, settled);
      view.rerender(page());
      await act(async () => {
        if (recovery === "refusal") advance.resolve({ success: false });
        else advance.reject(new Error("offline"));
        await advance.promise.catch(() => undefined);
      });
      expect(state.updateUser).toHaveBeenLastCalledWith({ tutorialStep: index + 1 });
      state.profile = makeProfile(index + 1, settled);
      view.rerender(page());
      await act(async () => {});
      expect(state.saveStep).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(state.notify).toHaveBeenCalledTimes(1));
      const notice = state.notify.mock.calls[0]![0];
      if (recovery === "refusal") {
        expect(
          render(notice.action).getByRole("button", { name: "Reload the page" }),
        ).toBeTruthy();
        fireEvent(window, new Event("online"));
        await act(async () => {});
        expect(state.saveStep).toHaveBeenCalledTimes(2);
        return;
      }
      expect(notice.duration).toBe(Infinity);
      const retrySave = deferred<{ success: boolean }>();
      state.saveStep.mockReturnValueOnce(retrySave.promise);
      const action = render(notice.action);
      const retry = action.getByRole("button", { name: "Retry tutorial save" });
      if (recovery === "Retry") fireEvent.click(retry);
      else fireEvent(window, new Event("online"));
      await waitFor(() => expect(state.saveStep).toHaveBeenCalledTimes(3));
      expect(state.saveStep).toHaveBeenLastCalledWith({
        step: index + 2,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      });
      expect(handlesTransportError[2]).toBe(true);
      expect(handlesUnstructuredError[2]).toBe(true);
      await waitFor(() => expect(dismiss).toHaveBeenCalledWith(notice.id));
      fireEvent.click(retry);
      fireEvent(window, new Event("online"));
      await act(async () => {});
      expect(state.saveStep).toHaveBeenCalledTimes(3);

      // The save can fail again while the previous action is still animating out.
      retrySave.reject(new Error("still offline"));
      await waitFor(() => expect(state.notify).toHaveBeenCalledTimes(2));
      const replacement = state.notify.mock.calls[1]![0];
      expect(replacement.id).not.toBe(notice.id);
      action.rerender(replacement.action);
      fireEvent.click(action.getByRole("button", { name: "Retry tutorial save" }));
      await waitFor(() => expect(state.saveStep).toHaveBeenCalledTimes(4));
      await waitFor(() => expect(dismiss).toHaveBeenCalledWith(replacement.id));
    },
  );

  it.each([
    [
      "spending experience the player does not have",
      "needsUnassignedExperience",
      { earnedExperience: 0 },
      undefined,
    ],
    [
      "adopting after a bond already formed",
      "petAdopt",
      { petAcquisitions: 1 },
      "/profile",
    ],
    ["travelling to the sector the player stands in", "travelArrive", {}, undefined],
    [
      "going to the shop with shuriken already in a slot",
      "itemShop",
      { items: [{ itemId: TUTORIAL_ITEM_ID }] },
      undefined,
    ],
    [
      "buying shuriken already in a slot",
      "buyItem",
      { items: [{ itemId: TUTORIAL_ITEM_ID }] },
      undefined,
    ],
  ] as const)("skips %s", async (_name, kind, values, pathname) => {
    const index = TUTORIAL_STEPS.findIndex((step) =>
      kind === "needsUnassignedExperience"
        ? step.needsUnassignedExperience
        : kind === "itemShop"
          ? step.arrivesAt === "/itemshop"
          : step.advanceOn === kind,
    );
    const step = TUTORIAL_STEPS[index]!;
    const sector = kind === "travelArrive" ? Number(step.relatedValue) : -1;
    show(index, { ...values, sector }, pathname);
    await waitFor(() =>
      expect(state.saveStep).toHaveBeenCalledWith({
        step: index + 1,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
  });
});

describe("lessons that wait for Next", () => {
  const nudged = () => document.body.querySelector("[data-tutorial-dock-highlight]");
  const drawnHands = () =>
    (image.default as unknown as ReturnType<typeof vi.fn>).mock.calls
      .map(([props]) => props)
      .filter((props) => props?.src === IMG_URL_HANDPOINTER);

  it.each(["tools-energy", "tools-queue-check", "tools-jutsu-check"])(
    "keeps Next of %s under the scrolling text and points at it once the player idles",
    (stepId) => {
      vi.useFakeTimers();
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === stepId);
      const step = TUTORIAL_STEPS[index]!;
      const view = show(
        index,
        step.id === TUTORIAL_QUEUE_CHECK_STEP_ID ? queuedEnergy : {},
        undefined,
        <Target id={step.elementIds![0]!} />,
      );
      const next = view.getByRole("button", { name: "Next" });
      // The footer stays in view however far the lesson's text scrolls.
      expect(next.closest(".overflow-y-auto")).toBeNull();
      expect(next.closest("fieldset")?.textContent).toContain(step.action!);
      expect(nudged()).toBeNull();

      act(() => vi.advanceTimersByTime(idleWaitMs(index) - 1));
      expect(nudged()).toBeNull();
      (image.default as unknown as ReturnType<typeof vi.fn>).mockClear();
      act(() => vi.advanceTimersByTime(1));
      expect(nudged()?.contains(view.getByRole("button", { name: "Next" }))).toBe(true);
      expect(document.activeElement).not.toBe(next);
      // One hand, on Next; the page keeps the lesson's highlight and no second dim.
      const hands = drawnHands();
      expect(hands.length).toBeGreaterThan(0);
      expect(hands.some((props) => "data-spotlight-keep" in props)).toBe(false);
      expect(overlay()?.querySelector("[data-spotlight-press]")).toBeTruthy();
      expect(
        document.body.querySelectorAll("div[data-battle-focus-layer].bg-black\\/55"),
      ).toHaveLength(0);
      vi.useRealTimers();
    },
  );

  it("waits again while the player keeps acting on the page", () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-jutsu-check");
    show(index, {}, undefined, <Target id="tutorial-jutsu-queue" />);
    act(() => vi.advanceTimersByTime(idleWaitMs(index) - 1_000));
    fireEvent.pointerDown(document.body);
    act(() => vi.advanceTimersByTime(9_000));
    expect(nudged()).toBeNull();
    act(() => vi.advanceTimersByTime(1_000));
    expect(nudged()).toBeTruthy();
    vi.useRealTimers();
  });

  it("leaves a fight's Next lessons unmarked", () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-battlefield");
    const view = show(
      index,
      { status: "BATTLE", battleId: "battle" },
      "/combat",
      <Target id="tutorial-combat-field" />,
    );
    act(() => vi.advanceTimersByTime(idleWaitMs(index) * 2));
    expect(view.getByRole("button", { name: "Next" })).toBeTruthy();
    expect(nudged()).toBeNull();
    vi.useRealTimers();
  });
});

describe("routing", () => {
  it.each([false, true])(
    "keeps drawer-only tutorial dismissal responsive (desktop=%s)",
    (desktop) => {
      const original = Object.getOwnPropertyDescriptor(window, "matchMedia");
      Object.defineProperty(window, "matchMedia", {
        configurable: true,
        value: () => ({
          matches: desktop,
          addEventListener() {},
          removeEventListener() {},
        }),
      });
      try {
        state.pathname = "/not-the-lesson";
        state.profile = makeProfile(0, { status: "HOSPITALIZED" });
        render(assistant(null, true));
        expect(state.push).toHaveBeenCalled();
        if (desktop) expect(state.setRightSideBarOpen).not.toHaveBeenCalledWith(false);
        else expect(state.setRightSideBarOpen).toHaveBeenCalledWith(false);
      } finally {
        cleanup();
        if (original) Object.defineProperty(window, "matchMedia", original);
        else Reflect.deleteProperty(window, "matchMedia");
      }
    },
  );

  it("shows the way to a step's page instead of taking the player there", async () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    const view = show(index, {}, "/travel", <Target id="tutorial-profile" />);
    const region = lesson(view, TUTORIAL_STEPS[index]!.title);
    expect(region.textContent).toContain("Tap Profile in the main menu.");
    expect(overlay()).toBeTruthy();
    expect(state.push).not.toHaveBeenCalled();
    expect(state.replace).not.toHaveBeenCalled();
  });

  it("takes a hospitalized player to the hospital", () => {
    show(5, { status: "HOSPITALIZED" }, "/travel");
    expect(state.push).toHaveBeenCalledWith("/hospital");
  });

  it("saves a step on reaching the page it led to", async () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "academy-building");
    show(index, {}, "/academy");
    await waitFor(() =>
      expect(state.updateStep).toHaveBeenCalledWith({
        step: index + 1,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
  });

  it("returns a player to their abandoned tutorial fight", () => {
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.onCombatWin && step.page === "/combat",
    );
    show(index, { status: "BATTLE", battleId: "fight" }, "/profile");
    expect(state.replace).toHaveBeenCalledWith("/combat");
    expect(state.push).not.toHaveBeenCalled();
  });

  it("sends the player back to their tutorial fight a second time", () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.onCombatWin && step.page === "/combat",
    );
    show(index, { status: "BATTLE", battleId: "fight" }, "/profile");
    expect(state.replace).toHaveBeenCalledTimes(1);
    act(() => vi.advanceTimersByTime(1500));
    expect(state.replace).toHaveBeenCalledTimes(2);
    expect(state.replace).toHaveBeenLastCalledWith("/combat");
    expect(state.push).not.toHaveBeenCalled();
  });

  it("leaves an unrelated battle alone on a step outside the fight", () => {
    show(0, { status: "BATTLE", battleId: "fight" }, "/profile");
    expect(state.replace).not.toHaveBeenCalled();
  });
});

describe("highlight placement", () => {
  it("highlights the purchase confirmation ahead of the underlying shop Buy button", () => {
    const shopStep = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "tools-buy-shuriken",
    );
    show(
      shopStep,
      {},
      "/itemshop",
      <>
        <div aria-hidden="true">
          <Target id="tutorial-itemshop-buy" />
        </div>
        <Target
          id="tutorial-itemshop-confirmPurchase-proceed"
          box={new DOMRect(240, 400, 160, 48)}
        />
      </>,
    );
    expect(
      overlay()?.querySelector<HTMLElement>(".absolute.rounded-lg")?.style.transform,
    ).toBe("translate(232px, 392px)");
  });

  const index = TUTORIAL_STEPS.findIndex((step) => step.id === "academy-building");
  const target = () => TUTORIAL_STEPS[index]!.elementIds![0]!;

  it("scrolls an off-screen target towards the middle, a bounded number of times", async () => {
    const scrollBy = vi.fn();
    Object.defineProperty(document, "scrollingElement", {
      configurable: true,
      value: { scrollBy },
    });
    try {
      show(
        index,
        {},
        "/village",
        <Target id={target()} box={new DOMRect(40, 2000, 160, 48)} />,
      );
      expect(scrollBy).toHaveBeenCalledWith({
        top: 2024 - (80 + window.innerHeight) / 2,
        behavior: "auto",
      });
      await waitFor(() => expect(scrollBy).toHaveBeenCalledTimes(5), { timeout: 3000 });
      await new Promise((done) => setTimeout(done, 600));
      expect(scrollBy).toHaveBeenCalledTimes(5);
    } finally {
      Reflect.deleteProperty(document, "scrollingElement");
    }
  });

  it("leaves a visible, well-placed target alone", async () => {
    const scrollBy = vi.fn();
    Object.defineProperty(document, "scrollingElement", {
      configurable: true,
      value: { scrollBy },
    });
    try {
      const middle = (80 + window.innerHeight) / 2;
      const view = show(
        index,
        {},
        "/village",
        <Target id={target()} box={new DOMRect(40, middle - 24, 160, 48)} />,
      );
      await new Promise((done) => setTimeout(done, 600));
      expect(scrollBy).not.toHaveBeenCalled();
      expect(
        lesson(view, TUTORIAL_STEPS[index]!.title).getAttribute("data-dodge-highlight"),
      ).toBeNull();
    } finally {
      Reflect.deleteProperty(document, "scrollingElement");
    }
  });

  it("moves the lesson aside when scrolling cannot uncover the target", async () => {
    const view = show(
      index,
      {},
      "/village",
      <Target id={target()} box={new DOMRect(40, 600, 160, 48)} />,
    );
    const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
    dock.getBoundingClientRect = () => new DOMRect(0, 500, 420, 300);
    await waitFor(
      () =>
        expect(
          lesson(view, TUTORIAL_STEPS[index]!.title).getAttribute(
            "data-dodge-highlight",
          ),
        ).toBe("true"),
      { timeout: 3000 },
    );
  });
});

describe("fight placement", () => {
  const fight = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-battlefield");
  const placeFight = async (
    timerTop: number,
    expectedTop: number,
    { fieldHeight = 300, dockTop = 350, tile = null as DOMRect | null } = {},
  ) => {
    const scrollBy = vi.fn();
    Object.defineProperty(document, "scrollingElement", {
      configurable: true,
      value: { scrollBy },
    });
    try {
      const view = show(
        fight,
        {},
        "/combat",
        <>
          <Target
            id="tutorial-combat-action-timer"
            box={new DOMRect(40, timerTop, 600, 48)}
          />
          <Target
            id="tutorial-combat-field"
            box={new DOMRect(40, 92, 600, fieldHeight)}
          />
          {tile && <Target id="tutorial-combat-action-basicAttack" box={tile} />}
        </>,
      );
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
      dock.getBoundingClientRect = () => new DOMRect(0, dockTop, 420, 300);
      await waitFor(
        () =>
          expect(scrollBy).toHaveBeenCalledWith({ top: expectedTop, behavior: "auto" }),
        { timeout: 3000 },
      );
      expect(scrollBy.mock.calls.every(([call]) => call.top <= expectedTop)).toBe(true);
    } finally {
      Reflect.deleteProperty(document, "scrollingElement");
    }
  };

  it("uncovers a target only as far as the AP bar stays on screen", async () => {
    // Clearing the field would scroll 58px; the AP bar 40px from the top allows 24.
    await placeFight(40, 24);
  });

  it("brings an AP bar above the screen back into view", async () => {
    await placeFight(-30, -46);
  });

  it("places a field taller than the screen as far as the AP bar allows", async () => {
    await placeFight(40, 24, { fieldHeight: 2 * window.innerHeight });
  });

  it("scrolls the action tiles under an uncovered field clear of the lesson", async () => {
    // The field ends above the dock at 450; the tile below it needs 500 + 16 - 450.
    await placeFight(200, 66, { dockTop: 450, tile: new DOMRect(40, 400, 90, 100) });
  });

  it("places the fight again when action tiles land below the screen after it settled", async () => {
    const scrollBy = vi.fn();
    Object.defineProperty(document, "scrollingElement", {
      configurable: true,
      value: { scrollBy },
    });
    let tileBox = new DOMRect(40, 400, 90, 100);
    try {
      const view = show(
        fight,
        {},
        "/combat",
        <>
          <Target
            id="tutorial-combat-action-timer"
            box={new DOMRect(40, 200, 600, 48)}
          />
          <Target id="tutorial-combat-field" box={new DOMRect(40, 92, 600, 300)} />
          <div
            id="tutorial-combat-action-basicAttack"
            ref={(element) => {
              if (element) element.getBoundingClientRect = () => tileBox;
            }}
          />
        </>,
      );
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
      dock.getBoundingClientRect = () => new DOMRect(700, 0, 300, 300);
      // Placed in view and clear of the lesson, so it latches without scrolling.
      await new Promise((done) => setTimeout(done, 600));
      expect(scrollBy).not.toHaveBeenCalled();
      // Tiles rendering later run past the foot of the screen.
      tileBox = new DOMRect(40, window.innerHeight - 50, 90, 100);
      const expectedTop = tileBox.bottom + 16 - window.innerHeight;
      await waitFor(
        () =>
          expect(scrollBy).toHaveBeenCalledWith({ top: expectedTop, behavior: "auto" }),
        { timeout: 3000 },
      );
    } finally {
      Reflect.deleteProperty(document, "scrollingElement");
    }
  });

  const fightSteps = ["combat-battlefield", "mission-level-up", "genin-level-up"];
  it.each(fightSteps)("sizes the dock beside the field during %s", async (id) => {
    const root = document.documentElement;
    const view = show(
      TUTORIAL_STEPS.findIndex((step) => step.id === id),
      { status: "BATTLE", battleId: "fight" },
      "/combat",
      <Target id="tutorial-combat-field" box={new DOMRect(40, 92, 500, 300)} />,
    );
    const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
    // The dock ends at 1020 and the field at 540, with 16px between them.
    dock.getBoundingClientRect = () => new DOMRect(600, 350, 420, 300);
    await waitFor(
      () => expect(root.style.getPropertyValue("--activity-dock-width")).toBe("420px"),
      { timeout: 3000 },
    );
    view.unmount();
    expect(root.style.getPropertyValue("--activity-dock-width")).toBe("");
  });

  it("becomes a strip under the fight where too little room is left beside it", async () => {
    const root = document.documentElement;
    const expectWidth = async (field: DOMRect, width: string) => {
      const view = show(
        fight,
        {},
        "/combat",
        <Target id="tutorial-combat-field" box={field} />,
      );
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
      dock.getBoundingClientRect = () => new DOMRect(333, 350, 420, 300);
      await waitFor(
        () => expect(root.style.getPropertyValue("--activity-dock-width")).toBe(width),
        { timeout: 3000 },
      );
      view.unmount();
    };
    // A compact rail fits even when the full lesson would cover the last action.
    await expectWidth(new DOMRect(100, 92, 350, 250), "287px");
    // Only 179px stand beside the field; the screen's foot has room for the strip...
    await expectWidth(new DOMRect(210, 92, 348, 250), "737px");
    // ...which a taller fight does not leave, so the dock keeps its own width.
    await expectWidth(new DOMRect(210, 92, 348, window.innerHeight), "420px");
    await expectWidth(new DOMRect(10, 92, 740, window.innerHeight), "420px");
  });

  it.each([TUTORIAL_FIGHT_CLAIM_ID, "return"])(
    "moves the lesson aside and clears the fight dock width for result-screen #%s while the field is hidden",
    async (controlId) => {
      const claim = TUTORIAL_STEPS.findIndex(
        (step) => step.id === "combat-claim-reward",
      );
      const root = document.documentElement;
      root.style.setProperty("--activity-dock-width", "737px");
      const view = show(
        claim,
        {},
        "/combat",
        <>
          <Target id="tutorial-combat-field" box={new DOMRect(0, 0, 0, 0)} />
          <Target id={controlId} box={new DOMRect(40, 600, 160, 48)} />
        </>,
      );
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
      dock.getBoundingClientRect = () => new DOMRect(0, 500, 420, 300);
      await waitFor(
        () =>
          expect(
            lesson(view, TUTORIAL_STEPS[claim]!.title).getAttribute(
              "data-dodge-highlight",
            ),
          ).toBe("true"),
        { timeout: 3000 },
      );
      expect(root.style.getPropertyValue("--activity-dock-width")).toBe("");
    },
  );

  it("ignores inert combat action tiles and the AP timer when placing the result-screen claim button", async () => {
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    const scrollBy = vi.fn();
    Object.defineProperty(document, "scrollingElement", {
      configurable: true,
      value: { scrollBy },
    });
    try {
      const view = show(
        claim,
        {},
        "/combat",
        <>
          <Target
            id="tutorial-combat-action-timer"
            box={new DOMRect(40, -30, 600, 48)}
          />
          <Target id="tutorial-combat-field" box={new DOMRect(0, 0, 0, 0)} />
          <Target id={TUTORIAL_FIGHT_CLAIM_ID} box={new DOMRect(40, 340, 160, 48)} />
          <Target
            id="tutorial-combat-action-basicAttack"
            box={new DOMRect(40, 560, 90, 300)}
          />
        </>,
      );
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
      dock.getBoundingClientRect = () => new DOMRect(0, 500, 420, 300);
      await new Promise((done) => setTimeout(done, 600));
      expect(scrollBy).not.toHaveBeenCalled();
      expect(
        lesson(view, TUTORIAL_STEPS[claim]!.title).getAttribute("data-dodge-highlight"),
      ).toBeNull();
    } finally {
      Reflect.deleteProperty(document, "scrollingElement");
    }
  });

  it("keeps the lesson text on a phone unless the step has an instruction to show", () => {
    const explained = show(fight, {}, "/combat");
    const battlefield = TUTORIAL_STEPS[fight]!;
    expect(
      explained
        .getByText(battlefield.description as string)
        .className.includes("max-md:hidden"),
    ).toBe(false);
    cleanup();
    const exam = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-proctor");
    const instructed = show(exam, {}, "/combat", <Target id="tutorial-combat-field" />);
    const advice = instructed.getByText(TUTORIAL_STEPS[exam]!.action!);
    expect(!!advice.closest("button")).toBe(false);
    expect(
      instructed
        .getByText(TUTORIAL_STEPS[exam]!.description as string)
        .className.includes("max-md:hidden"),
    ).toBe(true);
  });

  it("keeps the reason beside an instruction that points at a control", () => {
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    const view = show(claim, {}, "/combat");
    expect(lesson(view, TUTORIAL_STEPS[claim]!.title)).toBeTruthy();
    expect(view.getByText("Continue to your logbook to claim it.")).toBeTruthy();
    expect(
      view
        .getByText("You held your ground", { exact: false })
        .className.includes("max-md:hidden"),
    ).toBe(false);
  });

  it("omits the coach footer fieldset while a held battle result hides the action callout", () => {
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    getDefaultStore().set(UserContext.combatHeldResultAtom, 7);
    const view = show(claim, {}, "/combat");
    const panel = document.getElementById("tutorial-assistant-panel")!;
    expect(panel.querySelectorAll("fieldset")).toHaveLength(1);
    expect(view.queryByText("Continue to your logbook to claim it.")).toBeNull();
    act(() => {
      getDefaultStore().set(UserContext.combatHeldResultAtom, undefined);
    });
    expect(panel.querySelectorAll("fieldset")).toHaveLength(2);
    expect(view.getByText("Continue to your logbook to claim it.")).toBeTruthy();
    expect(panel.querySelector("[data-lead-folded]")).toBeNull();
  });

  it("resets outside-tap fold state when combat-claim-reward moves from /combat to /profile", () => {
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    const view = show(
      claim,
      {},
      "/combat",
      <Target id="return" box={new DOMRect(80, 40, 180, 48)} />,
    );
    const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
    // Taller than half the viewport so outside taps fold the lead, while staying clear
    // of the target at y=40..88 so startFolded stays false.
    dock.getBoundingClientRect = () => new DOMRect(0, 350, 343, 418);
    for (const lead of dock.querySelectorAll("fieldset > div")) {
      Object.defineProperty(lead, "scrollHeight", { configurable: true, value: 200 });
    }
    fireEvent.pointerDown(document.body);
    expect(dock.querySelector("[data-lead-folded]")).toBeTruthy();

    state.pathname = "/profile";
    view.rerender(
      <>
        <Target id="tutorial-objective-claim" box={new DOMRect(80, 40, 180, 48)} />
        {assistant()}
      </>,
    );
    expect(view.getByText("Tap Claim to collect your reward.")).toBeTruthy();
    expect(dock.querySelector("[data-lead-folded]")).toBeNull();
  });

  it("opens a crowded post-battle lesson again for a clear Claim on /profile", async () => {
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    const view = show(
      claim,
      {},
      "/combat",
      <Target id="return" box={new DOMRect(20, 100, 320, 420)} />,
    );
    const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
    dock.getBoundingClientRect = () => new DOMRect(12, 400, 343, 300);
    const folded = () => !!dock.querySelector("[data-lead-folded]");
    await waitFor(() => expect(folded()).toBeTruthy(), { timeout: 3000 });

    state.pathname = "/profile";
    view.rerender(
      <>
        <Target id="tutorial-objective-claim" box={new DOMRect(80, 40, 180, 48)} />
        {assistant()}
      </>,
    );
    expect(view.getByText("Tap Claim to collect your reward.")).toBeTruthy();
    expect(folded()).toBe(false);
  });

  it("folds the post-battle Continue lesson on a crowded short screen and resets Show all on /profile", async () => {
    const claim = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-claim-reward");
    const originalInnerHeight = window.innerHeight;
    Object.defineProperty(window, "innerHeight", { configurable: true, value: 480 });
    try {
      const view = show(
        claim,
        {},
        "/combat",
        <Target id="return" box={new DOMRect(80, 120, 180, 140)} />,
      );
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
      // On a short screen the dock at y=150..460 overlaps #return (y=120..260)
      // with less room above it than the target's height plus clearance.
      dock.getBoundingClientRect = () => new DOMRect(0, 150, 360, 310);
      await waitFor(
        () => expect(dock.querySelector("[data-lead-folded]")).toBeTruthy(),
        { timeout: 3000 },
      );
      fireEvent.click(view.getByRole("button", { name: "Show all" }));
      expect(dock.querySelector("[data-lead-folded]")).toBeNull();

      state.pathname = "/profile";
      view.rerender(
        <>
          <Target id="tutorial-objective-claim" box={new DOMRect(80, 120, 180, 140)} />
          {assistant()}
        </>,
      );
      expect(view.getByText("Tap Claim to collect your reward.")).toBeTruthy();
      await waitFor(
        () => expect(dock.querySelector("[data-lead-folded]")).toBeTruthy(),
        { timeout: 3000 },
      );
    } finally {
      Object.defineProperty(window, "innerHeight", {
        configurable: true,
        value: originalInnerHeight,
      });
    }
  });

  it("explains companion combat before the exam only with an active companion", () => {
    const walk = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-walk");
    const without = show(walk, { playedBefore: true, petAcquisitions: 0 }, "/travel");
    expect(lesson(without, "The exam hall").textContent).not.toContain(
      "Join me in battle",
    );
    without.unmount();
    const view = show(walk, { petAcquisitions: 1, activePetId: "pup" }, "/travel");
    const text = lesson(view, "The exam hall").textContent;
    expect(text).toContain("portrait is ready");
    expect(text).toContain("acts on its own");
    expect(text).toContain("Profile → Pet");
    expect(text).toContain("Join me in battle");
    expect(state.saveStep).not.toHaveBeenCalled();
  });

  it("says where it is going while a battle starts, never an empty dock", () => {
    vi.useFakeTimers();
    const walk = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-walk");
    const view = show(walk, { status: "BATTLE", battleId: "exam" }, "/combat");
    expect(lesson(view, TUTORIAL_STEPS[walk]!.title).textContent).toContain(
      "Taking you there",
    );
    expect(view.queryByText("There is no tutorial guidance on this page.")).toBeNull();
    // A battle the lesson never catches up with is not its to explain.
    act(() => vi.advanceTimersByTime(3000));
    expect(view.getByText("There is no tutorial guidance on this page.")).toBeTruthy();
    vi.useRealTimers();
  });

  it("keeps a rematch's advice on a phone beside its generic instruction", () => {
    const rematch = TUTORIAL_STEPS.findIndex(
      (step) =>
        !!(step.onCombatWin || step.onCombatLoss) &&
        typeof step.description === "string" &&
        !["combat-fight", "mission-find-pup"].includes(step.id) &&
        !step.page.startsWith("/combat"),
    );
    expect(rematch).toBeGreaterThan(-1);
    const view = show(rematch, { status: "BATTLE" }, "/combat");
    expect(
      view
        .getByText(TUTORIAL_STEPS[rematch]!.description as string)
        .className.includes("max-md:hidden"),
    ).toBe(false);
  });
});

describe("dashboard farewell", () => {
  const dashboard = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-dashboard");
  const step = TUTORIAL_STEPS[dashboard]!;
  const dayOne = { dayNumber: 1, rewards: { reward_money: 100 } };
  const claimed = {
    streaks: [
      {
        streakType: "RECURRING",
        allRewards: [dayOne, { dayNumber: 2, rewards: { reward_money: 200 } }],
        canClaimToday: false,
        alreadyClaimedToday: true,
        nextDayNumber: 2,
      },
    ],
    activeRecurringConfig: null,
  };

  it("asks for the claim with no Finish while day 1 is waiting", async () => {
    state.streaks = { streaks: [], activeRecurringConfig: { rewards: [dayOne] } };
    const view = show(dashboard);
    const region = await waitFor(() => lesson(view, step.title));
    expect(region.textContent).toContain(step.action!);
    expect(view.queryByRole("button", { name: "Finish tutorial" })).toBeNull();
    fireEvent.keyDown(window, { key: "Enter" });
    await act(async () => {});
    expect(state.saveStep).not.toHaveBeenCalled();
  });

  it("keeps the Dashboard tab prompt when the reward is already claimed", () => {
    state.streaks = claimed;
    const view = show(dashboard, {}, undefined, <Target id="tutorial-Dashboard" />);
    expect(lesson(view, step.title).textContent).toContain("Open the Dashboard tab.");
    expect(view.queryByRole("button", { name: "Finish tutorial" })).toBeNull();
    expect(view.queryByText(/You’re ready, Genin/)).toBeNull();
  });

  it("says farewell and offers Finish once today's day is claimed, after a reload too", async () => {
    state.streaks = claimed;
    const view = show(dashboard);
    const region = await waitFor(() => lesson(view, step.title));
    expect(region.textContent).toContain(
      textOf(parseHtml(step.afterAction!.description)),
    );
    expect(region.textContent).not.toContain("Skip tutorial");
    expect(region.textContent).not.toContain(step.action!);
    fireEvent.click(view.getByRole("button", { name: "Finish tutorial" }));
    await waitFor(() =>
      expect(state.saveStep).toHaveBeenCalledWith({
        step: dashboard + 1,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
  });

  it("hands a new Genin over to the Academy when the first reward is due tomorrow", async () => {
    state.streaks = {
      ...claimed,
      streaks: claimed.streaks.map((streak) => ({
        ...streak,
        currentDay: 0,
        nextDayNumber: 1,
      })),
    };
    const view = show(dashboard);
    const region = await waitFor(() => lesson(view, step.title));
    expect(region.textContent).toContain("Chapter 8");
    expect(region.textContent).not.toContain("Day 1 is yours");
    expect(view.getByRole("button", { name: "Finish tutorial" })).toBeTruthy();
  });

  it("says farewell when the streak has no day to claim at all", async () => {
    state.streaks = { streaks: [], activeRecurringConfig: null };
    const view = show(dashboard);
    await waitFor(() => lesson(view, step.title));
    expect(view.getByRole("button", { name: "Finish tutorial" })).toBeTruthy();
  });
});

describe("mobile game menu", () => {
  const index = TUTORIAL_STEPS.findIndex((step) => step.requiresGameMenu);
  it("points at a visible profile pin before asking a graduate to open Alerts", async () => {
    const layout = vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    try {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-dashboard");
      const view = show(
        index,
        { rank: "GENIN" },
        "/travel",
        <>
          <Target id="tutorial-pin-/profile" />
          <Target id="tutorial-gameBtn" box={new DOMRect(1000, 10, 44, 44)} />
        </>,
        null,
      );
      await waitFor(() =>
        expect(
          overlay()?.querySelector<HTMLElement>(".absolute.rounded-lg")?.style
            .transform,
        ).toBe("translate(32px, 292px)"),
      );
      expect(view.getByText(/Open your profile and choose/).textContent).toContain(
        "Dashboard",
      );
      expect(view.queryByText("Open Alerts for shortcuts.")).toBeNull();
    } finally {
      layout.mockRestore();
    }
  });

  it("waits for the debrief before Lemu introduces the Alerts bell", async () => {
    const layout = vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    try {
      const view = show(
        index,
        { level: 1, earnedExperience: 500 },
        "/travel",
        <Target id="tutorial-gameBtn" box={new DOMRect(1000, 10, 44, 44)} />,
        null,
      );
      expect(view.queryByText(/Open Alerts/)).toBeNull();
      act(() =>
        getDefaultStore().set(spokenStepAtom, {
          stepId: "combat-assign-notice",
          words: "own",
        }),
      );
      const cue = await view.findByText(/Open Alerts, then choose Assign XP/);
      expect(cue.textContent).toContain("Lemu");
    } finally {
      act(() => getDefaultStore().set(spokenStepAtom, null));
      layout.mockRestore();
    }
  });

  it("guides players through the Alerts bell without the world HUD", async () => {
    const view = show(
      index,
      {},
      undefined,
      <Target id="tutorial-gameBtn" box={new DOMRect(1000, 10, 44, 44)} />,
      null,
    );
    const region = await waitFor(() => lesson(view, TUTORIAL_STEPS[index]!.title));
    expect(region.textContent).toContain("Open Alerts to assign XP.");
    // The lesson teaches the game's own menu button rather than offering one of its own.
    expect(view.queryByRole("button", { name: "Open menu" })).toBeNull();
    expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeTruthy();
  });

  it("highlights the menu button until the drawer opens", async () => {
    const view = show(
      index,
      {},
      undefined,
      <Target id="tutorial-gameBtn" box={new DOMRect(700, 10, 40, 40)} />,
      4000,
    );
    const region = await waitFor(() => lesson(view, TUTORIAL_STEPS[index]!.title));
    expect(region.getAttribute("data-tutorial-step")).toBe(
      `menu-${TUTORIAL_STEPS[index]!.id}`,
    );
    expect(region.textContent).toContain("Tap the highlighted menu button.");
    expect(region.textContent).toContain(
      "Open the game menu and choose Assign XP to spend your experience.",
    );
    fireEvent.keyDown(window, { key: "Enter" });
    expect(state.setRightSideBarOpen).toHaveBeenCalledWith(true);
    expect(state.saveStep).not.toHaveBeenCalled();
  });

  it("names the location and main menus for a step without its own menu lead", async () => {
    const travel = TUTORIAL_STEPS.findIndex(
      (step) => step.requiresGameMenu && !step.gameMenuLead,
    );
    const view = show(
      travel,
      {},
      undefined,
      <Target id="tutorial-gameBtn" box={new DOMRect(700, 10, 40, 40)} />,
      4000,
    );
    const region = await waitFor(() => lesson(view, TUTORIAL_STEPS[travel]!.title));
    expect(region.textContent).toContain(
      "The location and main menus live in the game menu.",
    );
    // The reason for the step comes first, as on a wide screen.
    expect(region.textContent).toContain(
      textOf(parseHtml(String(TUTORIAL_STEPS[travel]!.description))),
    );
  });

  it("falls back to a dialog when the menu button is missing", () => {
    const view = show(index, {}, undefined, null, 4000);
    expect(view.getByText("Continue the tutorial")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Open menu" }));
    expect(state.setRightSideBarOpen).toHaveBeenCalledWith(true);
  });

  it("waits for a menu button a closing sheet still hides, then rings it", async () => {
    // The game menu sheet marks the rest of the page hidden until it has animated closed.
    const view = show(
      index,
      {},
      undefined,
      <div data-aria-hidden="true" aria-hidden="true" data-testid="behind-sheet">
        <Target id="tutorial-gameBtn" box={new DOMRect(700, 10, 40, 40)} />
      </div>,
      4000,
    );
    await act(async () => {});
    expect(view.queryByText("Continue the tutorial")).toBeNull();
    expect(view.queryByRole("button", { name: "Open menu" })).toBeNull();
    expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeFalsy();
    const page = view.getByTestId("behind-sheet");
    page.removeAttribute("data-aria-hidden");
    page.removeAttribute("aria-hidden");
    const region = await waitFor(() => lesson(view, TUTORIAL_STEPS[index]!.title));
    expect(region.textContent).toContain("Tap the highlighted menu button.");
    expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeTruthy();
    expect(view.queryByText("Continue the tutorial")).toBeNull();
  });

  it("sends a phone to the menu for Assign XP, but not once on the page it opens", async () => {
    const assign = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-assign");
    const step = TUTORIAL_STEPS[assign]!;
    const menu = show(
      assign,
      { earnedExperience: 100 },
      "/traininggrounds",
      <Target id="tutorial-gameBtn" box={new DOMRect(700, 10, 40, 40)} />,
      4000,
    );
    const prompt = await waitFor(() => lesson(menu, step.title));
    expect(prompt.getAttribute("data-tutorial-step")).toBe("menu-tools-assign");
    expect(prompt.textContent).toContain(
      "Open the game menu and choose Assign XP to spend your experience.",
    );
    expect(prompt.textContent).not.toContain("location and main menus");
    cleanup();
    const page = show(
      assign,
      { earnedExperience: 100 },
      "/profile/experience",
      <>
        <Target id="tutorial-open-notifications" />
        <Target id="tutorial-specialization-options" />
      </>,
      4000,
    );
    const region = await waitFor(() => lesson(page, step.title));
    expect(region.getAttribute("data-tutorial-step")).toBe("tools-assign");
    expect(region.textContent).toContain(
      textOf(parseHtml(step.onEntryPage!.description)),
    );
    expect(region.textContent).not.toContain("Tap the highlighted menu button.");
    // The page is already open, so the lesson asks only for the spending.
    expect(region.textContent).toContain(step.onEntryPage!.action);
    expect(region.textContent).not.toContain(step.action!);
    // The open form takes priority over a collapsed Notifications section.
    expect(overlay()).toBeTruthy();
    expect(page.getByRole("button", { name: /^Show me where:/ }).textContent).toContain(
      step.onEntryPage!.action,
    );
  });

  describe("on the experience page's form", () => {
    const experience = "/profile/experience";
    const assignId = "tutorial-specialization-assign-tactics";
    const options = "tutorial-specialization-options";
    const form = "tutorial-stats-distribution";
    const ring = () => overlay()?.querySelector<HTMLElement>(".absolute.rounded-lg");
    const waitForRing = (transform: string) =>
      waitFor(() => expect(ring()?.style.transform).toBe(transform));
    /** Shows a lesson at the form, with experience to spend. */
    const showForm = (id: string, extra: ReactNode, values: Partial<Profile> = {}) => {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === id);
      const view = show(
        index,
        { earnedExperience: 1000, ...values },
        experience,
        extra,
        4000,
      );
      const rerender = (controls: ReactNode) =>
        view.rerender(
          <>
            {controls}
            {assistant(4000)}
          </>,
        );
      const region = () => lesson(view, TUTORIAL_STEPS[index]!.title);
      return { view, rerender, region };
    };
    // Express Trials are the round that points from its start.
    const express = { level: 1, playedBefore: true, petAcquisitions: 0 };
    const rounds = [
      ["combat-assign-form", {}],
      ["tools-assign", {}],
      ["genin-level-up", express],
    ] as [string, Partial<Profile>][];

    it.each(rounds)(
      "points %s at the choice, its Assign and Advanced",
      async (id, values) => {
        const page = (stage: "choosing" | "chosen" | "advanced") => (
          <>
            <Target id={form} box={new DOMRect(30, 90, 340, 220)} />
            {stage !== "advanced" && (
              <Target id={options} box={new DOMRect(40, 100, 320, 200)} />
            )}
            {stage === "chosen" && (
              <Target id={assignId} box={new DOMRect(200, 260, 150, 30)} />
            )}
          </>
        );
        const { region, rerender } = showForm(id, page("choosing"), values);
        await waitForRing("translate(32px, 92px)");
        expect(region().textContent).toContain("Advanced");

        rerender(page("chosen"));
        await waitForRing("translate(192px, 252px)");
        expect(region().textContent).toContain(
          "Tap Assign, or tap another path to compare.",
        );

        rerender(page("advanced"));
        await waitForRing("translate(22px, 82px)");
        expect(region().textContent).toContain(
          "Place all your points, then tap Assign points.",
        );
      },
    );

    it("keeps gliding to the form when the profile updates on the way", async () => {
      const stop = vi.fn();
      const glide = vi
        .spyOn(scrollGlide, "glideScrollBy")
        .mockReturnValue({ isActive: true, stop });
      spies.push(glide);
      Object.defineProperty(document, "scrollingElement", {
        configurable: true,
        value: { scrollTop: 0, scrollHeight: 4000, clientHeight: window.innerHeight },
      });
      try {
        const target = <Target id={options} box={new DOMRect(40, 700, 320, 120)} />;
        const { rerender } = showForm("genin-level-up", target, express);
        await waitFor(() => expect(glide).toHaveBeenCalledTimes(1));
        state.profile = { ...state.profile };
        rerender(target);
        expect(stop).not.toHaveBeenCalled();
        expect(glide).toHaveBeenCalledTimes(1);
      } finally {
        Reflect.deleteProperty(document, "scrollingElement");
      }
    });

    it.each(["page", "dialog"])(
      "keeps the lesson folded unless Assign opens in a dialog (target on %s)",
      async (host) => {
        const choices = <Target id={options} box={new DOMRect(20, 100, 320, 420)} />;
        const { view } = showForm("tools-assign", choices);
        const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
        dock.getBoundingClientRect = () => new DOMRect(12, 400, 343, 300);
        const folded = () => !!dock.querySelector("[data-lead-folded]");
        await waitFor(() => expect(folded()).toBe(true), { timeout: 3000 });

        const assign = <Target id={assignId} box={new DOMRect(200, 300, 150, 30)} />;
        render(
          host === "page"
            ? assign
            : createPortal(
                <div role="dialog" data-state="open">
                  {assign}
                </div>,
                document.body,
              ),
        );
        await waitForRing("translate(192px, 292px)");
        expect(folded()).toBe(host === "page");
      },
    );

    it.each(["mission-level-up", "genin-level-up"])(
      "clears the form of the lesson in %s, a round without pointers",
      (id) => {
        vi.useFakeTimers();
        const box = new DOMRect(20, 100, 320, 420);
        const page = (isAdvanced: boolean) => (
          <>
            <Target id={form} box={box} />
            {!isAdvanced && <Target id={options} box={box} />}
          </>
        );
        const { view, rerender } = showForm(id, page(false));
        const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
        dock.getBoundingClientRect = () => new DOMRect(12, 400, 343, 300);
        const folded = () => dock.querySelector("[data-lead-folded]");
        act(() => vi.advanceTimersByTime(250));
        expect(folded()).toBeTruthy();
        expect(ring()).toBeFalsy();
        // Advanced takes the choices off the page.
        rerender(page(true));
        expect(document.getElementById(options)).toBeNull();
        act(() => vi.advanceTimersByTime(1_000));
        expect(folded()).toBeTruthy();
        expect(ring()).toBeFalsy();
      },
    );
  });

  describe("Express Trials at level 5's lesson", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "genin-level-up");
    const step = TUTORIAL_STEPS[index]!;
    const express = step.fadedPointers!;
    // Express Trials skip the companion the trials hand out.
    const returning = { level: 1, playedBefore: true, petAcquisitions: 0 };

    const skip = () => {
      const view = show(index - 1, returning, "/profile");
      fireEvent.click(view.getByRole("button", { name: "Skip to the Genin exam" }));
      expect(state.startExpress).toHaveBeenCalledWith({
        step: index,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      });
    };

    it("opens the experience page once the profile holds the new lesson", async () => {
      skip();
      const update = deferred();
      state.updateUser.mockReturnValueOnce(update.promise);
      const saved = finishExpress({
        success: true,
        message: "Skipped",
        userPatch: { tutorialStep: index },
      });
      expect(state.updateUser).toHaveBeenCalledWith(
        { tutorialStep: index },
        expect.objectContaining({ revision: 1 }),
      );
      expect(state.push).not.toHaveBeenCalled();
      update.resolve();
      await saved;
      expect(state.push).toHaveBeenCalledWith("/profile/experience");
    });

    it("stays put when the skip is refused", async () => {
      skip();
      await finishExpress({
        success: false,
        message: "Your character changed. Try again.",
      });
      expect(state.push).not.toHaveBeenCalled();
    });

    it("sends a phone to the menu for Assign XP, then guides allocation on the page", async () => {
      const menu = show(
        index,
        { ...returning, earnedExperience: 5000 },
        "/profile",
        <Target id="tutorial-gameBtn" box={new DOMRect(700, 10, 40, 40)} />,
        4000,
      );
      const prompt = await waitFor(() => lesson(menu, step.title));
      expect(prompt.getAttribute("data-tutorial-step")).toBe("menu-genin-level-up");
      // Why and how far, in the first words a phone shows after the skip.
      expect(prompt.textContent).toContain(
        `Level 1 of 5: 4 levels to go. ${textOf(parseHtml(express.gameMenuLead!))}`,
      );
      expect(prompt.textContent).toContain(
        "You need to reach level 5 before you can take the exam.",
      );
      cleanup();
      const page = show(
        index,
        { ...returning, earnedExperience: 5000 },
        "/profile/experience",
        <Target id="tutorial-specialization-options" />,
        4000,
      );
      const region = await waitFor(() => lesson(page, step.title));
      expect(region.getAttribute("data-tutorial-step")).toBe("genin-level-up");
      expect(region.textContent).toContain(express.onEntryPage!.action);
      expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeTruthy();
    });

    it("points at the page's choice, not a game menu left open, on the experience page", async () => {
      const sidebar = document.createElement("div");
      const link = document.createElement("a");
      link.id = "tutorial-unassigned-stats";
      link.getBoundingClientRect = () => new DOMRect(1200, 300, 160, 40);
      sidebar.append(link);
      document.body.append(sidebar);
      state.profile = makeProfile(index, { ...returning, earnedExperience: 5000 });
      state.pathname = "/profile/experience";
      const view = render(
        <>
          <Target id="tutorial-specialization-options" />
          <TutorialAssistant
            sidebarBreakpoint={4000}
            rightSideBarOpen
            setRightSideBarOpen={state.setRightSideBarOpen}
            rightSideBarRef={{ current: sidebar }}
          />
        </>,
      );
      await waitFor(() => lesson(view, step.title));
      const hole = overlay()?.querySelector<HTMLElement>(".absolute.rounded-lg");
      expect(hole?.style.transform).toBe("translate(32px, 292px)");
      sidebar.remove();
    });

    it("waits for the automatic grant, then advances with no manual prompt", async () => {
      const view = show(
        index,
        { ...returning, experience: 17500, earnedExperience: 0 },
        "/profile",
      );
      expect(view.queryByText(step.title)).toBeNull();
      expect(state.saveStep).not.toHaveBeenCalled();
      cleanup();
      show(
        index,
        { ...returning, level: 5, experience: 5000, earnedExperience: 0 },
        "/profile",
      );
      await waitFor(() =>
        expect(state.saveStep).toHaveBeenCalledWith({
          step: index + 1,
          fingerprint: TUTORIAL_STEPS_FINGERPRINT,
        }),
      );
    });

    it.each([0, 5000])(
      "keeps the result screen's Return pointer with %i unassigned experience",
      async (earnedExperience) => {
        const view = show(
          index,
          { ...returning, earnedExperience },
          "/combat",
          <Target id="return" />,
          4000,
        );
        const region = await waitFor(() => lesson(view, "Battle over"));
        expect(region.getAttribute("data-tutorial-step")).toBe("genin-level-up");
        expect(region.textContent).toContain("That's the fight done.");
        const hole = overlay()?.querySelector<HTMLElement>(".absolute.rounded-lg");
        expect(hole?.style.transform).toBe("translate(32px, 292px)");
      },
    );

    it("names the sidebar's Assign XP on a wide screen", async () => {
      const view = show(
        index,
        { ...returning, earnedExperience: 5000 },
        "/profile",
        <Target id="tutorial-unassigned-stats" />,
      );
      const region = await waitFor(() => lesson(view, step.title));
      expect(region.textContent).toContain("Assign XP");
      expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeTruthy();
    });

    it("asks for the choice with the levels ahead on the experience page", async () => {
      const view = show(
        index,
        { ...returning, earnedExperience: 5000 },
        "/profile/experience",
        <>
          <Target id="tutorial-open-notifications" />
          <Target id="tutorial-specialization-options" />
        </>,
        4000,
      );
      const region = await waitFor(() => lesson(view, step.title));
      // Why, how far and the first move, before anything else.
      expect(region.textContent).toContain("Level 1 of 5: 4 levels to go.");
      expect(region.textContent).toContain(express.onEntryPage!.action);
      expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeTruthy();
    });

    it("keeps partial XP allocation actionable without a second confirmation", async () => {
      const view = show(
        index,
        { ...returning, level: 3, earnedExperience: 5000 },
        "/profile/experience",
        <Target id="tutorial-specialization-options" />,
        4000,
      );
      const region = await waitFor(() => lesson(view, step.title));
      expect(region.textContent).toContain("Level 3 of 5: 2 levels to go.");
      expect(region.textContent).toContain(express.onEntryPage!.action);
      expect(state.saveStep).not.toHaveBeenCalled();
    });

    it("leaves a player who practised in the trials to find it alone", async () => {
      const view = show(
        index,
        { level: 4, playedBefore: true, petAcquisitions: 1, earnedExperience: 1000 },
        "/profile",
        <Target id="tutorial-unassigned-stats" />,
        4000,
      );
      const region = await waitFor(() => lesson(view, step.title));
      expect(region.getAttribute("data-tutorial-step")).toBe("genin-level-up");
      expect(region.textContent).toContain(
        `Level 4 of 5: 1 level to go. ${textOf(parseHtml(String(step.description)))}`,
      );
      expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeFalsy();
    });
  });
});

describe("a round without pointers", () => {
  const index = TUTORIAL_STEPS.findIndex((step) => step.id === "mission-level-up");
  const step = TUTORIAL_STEPS[index]!;
  const pointers = step.fadedPointers!;
  const hole = () => overlay()?.querySelector(".absolute.rounded-lg");
  const assignXp = <Target id="tutorial-unassigned-stats" />;
  /** Moves the player to another page with the assistant still mounted. */
  const navigate = (
    view: ReturnType<typeof render>,
    pathname: string,
    extra: ReactNode = assignXp,
    breakpoint?: number,
  ) => {
    state.pathname = pathname;
    view.rerender(
      <>
        {extra}
        {assistant(breakpoint)}
      </>,
    );
  };

  it("lets the player look on the pages on its way", async () => {
    const view = show(index, { earnedExperience: 2000 }, "/travel", assignXp);
    const region = await waitFor(() => lesson(view, step.title));
    expect(region.textContent).toContain(textOf(parseHtml(String(step.description))));
    navigate(view, "/profile");
    navigate(view, "/profile/experience");
    navigate(view, "/combat");
    navigate(view, "/profile");
    expect(hole()).toBeFalsy();
  });

  it("points at Assign XP again once the player wanders to another page", async () => {
    const view = show(index, { earnedExperience: 2000 }, "/profile", assignXp);
    await waitFor(() => lesson(view, step.title));
    expect(hole()).toBeFalsy();
    navigate(view, "/inbox");
    const region = await waitFor(() => lesson(view, step.title));
    expect(region.textContent).toContain("Assign XP");
    expect(hole()).toBeTruthy();
    // Back on its way, the round keeps pointing until it moves on.
    navigate(view, "/profile");
    expect(hole()).toBeTruthy();
  });

  it("sends a wandering phone through the game menu", async () => {
    const menuButton = (
      <>
        {assignXp}
        <Target id="tutorial-gameBtn" box={new DOMRect(700, 10, 40, 40)} />
      </>
    );
    const view = show(index, { earnedExperience: 2000 }, "/profile", menuButton, 4000);
    const region = await waitFor(() => lesson(view, step.title));
    expect(region.getAttribute("data-tutorial-step")).toBe(step.id);
    navigate(view, "/jutsus", menuButton, 4000);
    const prompt = await waitFor(() => lesson(view, step.title));
    expect(prompt.getAttribute("data-tutorial-step")).toBe(`menu-${step.id}`);
    expect(prompt.textContent).toContain(pointers.gameMenuLead!);
  });

  it("does not take a return to the page the round opened on as lost", async () => {
    const view = show(index, { earnedExperience: 2000 }, "/inbox", assignXp);
    await waitFor(() => lesson(view, step.title));
    navigate(view, "/profile");
    navigate(view, "/inbox");
    await act(async () => {});
    expect(hole()).toBeFalsy();
    navigate(view, "/users");
    await waitFor(() => expect(hole()).toBeTruthy());
  });

  it("keeps the pointers it brought back while Activity is collapsed and reopened", async () => {
    const view = show(index, { earnedExperience: 2000 }, "/profile", assignXp);
    await waitFor(() => lesson(view, step.title));
    navigate(view, "/inbox");
    await waitFor(() => expect(hole()).toBeTruthy());
    fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
    await waitFor(() => expect(hole()).toBeTruthy());
    fireEvent.click(view.getByRole("button", { name: /^Open lesson: / }));
    await waitFor(() => lesson(view, step.title));
    expect(hole()).toBeTruthy();
  });

  it("counts a detour taken while Activity is collapsed", async () => {
    const view = show(index, { earnedExperience: 2000 }, "/profile", assignXp);
    await waitFor(() => lesson(view, step.title));
    fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
    await act(async () => {});
    expect(hole()).toBeFalsy();
    navigate(view, "/users");
    // The detour brings the pointers back on the collapsed lesson too.
    await waitFor(() => expect(hole()).toBeTruthy());
    navigate(view, "/profile");
    fireEvent.click(view.getByRole("button", { name: /^Open lesson: / }));
    await waitFor(() => lesson(view, step.title));
    await waitFor(() => expect(hole()).toBeTruthy());
  });

  it("points the way again once the player has idled past the reading time", () => {
    vi.useFakeTimers();
    const lostMs = Math.ceil((lessonReadingSeconds(step) + 20) * 1000);
    show(index, { earnedExperience: 2000 }, "/profile", assignXp);
    const target = document.getElementById("tutorial-unassigned-stats")!;
    target.tabIndex = 0;
    act(() => vi.advanceTimersByTime(lostMs - 5_000));
    // Looking around the page counts as acting, and starts the wait again.
    fireEvent.pointerDown(document.body);
    act(() => vi.advanceTimersByTime(19_999));
    expect(hole()).toBeFalsy();
    act(() => vi.advanceTimersByTime(1));
    expect(hole()).toBeTruthy();
    expect(document.activeElement).not.toBe(target);
    vi.useRealTimers();
  });

  it("keeps the pointers from the start for an Express Trials player", async () => {
    const level5 = TUTORIAL_STEPS.findIndex((entry) => entry.id === "genin-level-up");
    const view = show(
      level5,
      { level: 1, playedBefore: true, petAcquisitions: 0, earnedExperience: 5000 },
      "/profile",
      assignXp,
    );
    await waitFor(() => lesson(view, TUTORIAL_STEPS[level5]!.title));
    expect(hole()).toBeTruthy();
  });
});

describe("a lesson pointing into the game menu", () => {
  const index = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-assign-notice");
  const dockNudge = () => document.body.querySelector("[data-tutorial-dock-highlight]");

  it("swells the menu button's ring for a phone left idle", () => {
    vi.useFakeTimers();
    const view = show(
      index,
      { earnedExperience: 100 },
      "/profile",
      <Target id="tutorial-gameBtn" box={new DOMRect(700, 10, 40, 40)} />,
      4000,
    );
    expect(lesson(view, TUTORIAL_STEPS[index]!.title).textContent).toContain(
      "Tap the highlighted menu button.",
    );
    act(() => vi.advanceTimersByTime(idleWaitMs(index) - 1));
    expect(dockNudge()).toBeNull();
    expect(swell()).toBeFalsy();
    act(() => vi.advanceTimersByTime(1));
    expect(dockNudge()).toBeNull();
    expect(view.queryByRole("button", { name: "Open menu" })).toBeNull();
    const first = swell();
    expect(first).toBeTruthy();
    // Every further wait swells the ring again.
    act(() => vi.advanceTimersByTime(10_000));
    expect(swell()).toBeTruthy();
    expect(swell()).not.toBe(first);
    vi.useRealTimers();
  });

  it("swells the ring around Assign XP in a sidebar for a player left idle", () => {
    vi.useFakeTimers();
    show(
      index,
      { earnedExperience: 100 },
      "/profile",
      <Target id="tutorial-unassigned-stats" />,
    );
    expect(overlay()?.querySelector(".absolute.rounded-lg")).toBeTruthy();
    act(() => vi.advanceTimersByTime(idleWaitMs(index) - 1));
    expect(swell()).toBeFalsy();
    act(() => vi.advanceTimersByTime(1));
    expect(swell()).toBeTruthy();
    expect(dockNudge()).toBeNull();
    vi.useRealTimers();
  });
});

describe("a tap on the lesson's instruction", () => {
  const indexOf = (id: string) => TUTORIAL_STEPS.findIndex((step) => step.id === id);
  const instruction = (view: ReturnType<typeof render>) =>
    view.getByRole("button", { name: /^Show me where:/ });
  const measureButton = (element: HTMLButtonElement | null) => {
    if (element) element.getBoundingClientRect = () => new DOMRect(40, 300, 160, 48);
  };
  const menuButton = (
    <button type="button" id="tutorial-gameBtn" ref={measureButton}>
      Open game menu
    </button>
  );
  const pressed = vi.fn();
  const hitTest = vi.fn<Document["elementsFromPoint"]>(() => []);
  const scrollTo = vi.fn();
  beforeEach(() => {
    pressed.mockClear();
    state.saveStep.mockClear();
    state.setRightSideBarOpen.mockClear();
    state.scrollIntoView.mockClear();
    hitTest.mockReturnValue([]);
    scrollTo.mockClear();
    spies.push(
      { mockRestore: swapProperty(document, "elementsFromPoint", hitTest) },
      { mockRestore: swapProperty(window, "scrollTo", scrollTo) },
    );
    document.addEventListener("click", notePress, true);
  });
  afterEach(() => {
    document.removeEventListener("click", notePress, true);
  });
  /** Records presses that land on a control of the game rather than on the lesson. */
  const notePress = (event: MouseEvent) => {
    const target = event.target as Element;
    if (!target.closest("[data-activity-dock]")) pressed(target.id);
  };
  const expectNothingDone = () => {
    expect(pressed).not.toHaveBeenCalled();
    expect(state.saveStep).not.toHaveBeenCalled();
    expect(state.setRightSideBarOpen).not.toHaveBeenCalledWith(true);
  };

  it("swells the ring around the control it names, each time, and presses nothing", async () => {
    const view = show(
      indexOf("combat-assign-notice"),
      { earnedExperience: 100 },
      "/profile",
      <Target id="tutorial-unassigned-stats" />,
    );
    await waitFor(() => expect(overlay()).toBeTruthy());
    expect(swell()).toBeFalsy();
    fireEvent.click(instruction(view));
    const first = swell();
    expect(first).toBeTruthy();
    expect(state.scrollIntoView).toHaveBeenCalledTimes(1);
    // In view, the control keeps its place while its ring swells again.
    hitTest.mockReturnValue([document.getElementById("tutorial-unassigned-stats")!]);
    fireEvent.click(instruction(view));
    expect(swell()).toBeTruthy();
    expect(swell()).not.toBe(first);
    expect(state.scrollIntoView).toHaveBeenCalledTimes(1);
    expectNothingDone();
  });

  it("scrolls to and focuses the ringed card without an element id", () => {
    getDefaultStore().set(guidedLessonAtom, {
      id: "cards",
      step: {
        id: "first-card",
        title: "First card",
        action: "Tap the card.",
        target: '[data-lesson-target="hand-card"][data-lesson-key="first"]',
      },
    });
    const view = show(
      0,
      {},
      "/kessen",
      <button
        type="button"
        data-lesson-target="hand-card"
        data-lesson-key="first"
        ref={measureButton}
      >
        First card
      </button>,
    );
    fireEvent.click(instruction(view));
    expect(state.scrollIntoView).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(
      view.getByRole("button", { name: "First card" }),
    );
    expectNothingDone();
  });

  it("focuses Assign XP in the open drawer past a hidden desktop copy", () => {
    state.profile = makeProfile(indexOf("combat-assign-notice"), {
      earnedExperience: 100,
    });
    const view = render(
      <>
        <Target id="tutorial-unassigned-stats" box={new DOMRect()} />
        <button type="button" id="tutorial-unassigned-stats" ref={measureButton}>
          Assign XP
        </button>
        {assistant(4000, true)}
      </>,
    );
    const button = view.getByRole("button", { name: "Assign XP" });
    hitTest.mockReturnValue([button]);
    fireEvent.click(instruction(view));
    expect(state.scrollIntoView).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(button);
    expectNothingDone();
  });

  it("swells the ring around a phone's game menu button without opening the menu", async () => {
    const view = show(
      indexOf("combat-assign-notice"),
      { earnedExperience: 100 },
      "/profile",
      menuButton,
      4000,
    );
    await waitFor(() => expect(overlay()).toBeTruthy());
    hitTest.mockReturnValue([
      overlay()!.querySelector("button")!,
      document.getElementById("tutorial-gameBtn")!,
    ]);
    fireEvent.click(instruction(view));
    expect(swell()).toBeTruthy();
    expect(state.scrollIntoView).not.toHaveBeenCalled();
    expectNothingDone();
  });

  it.each([
    ["arrival-welcome", "tutorial-map-target"],
    ["mission-travel-to-pup", "tutorial-globe-target"],
  ] as const)("keeps the %s marker in place unless a panel covers it", (step, id) => {
    const view = show(
      indexOf(step),
      {},
      "/travel",
      <div data-spotlight-scene="">
        <canvas />
        <Target id={id} />
        <aside />
      </div>,
    );
    const marker = document.getElementById(id)!;
    marker.style.pointerEvents = "none";
    if (id === "tutorial-map-target") marker.dataset.spotlightShape = "hex";
    const canvas = view.container.querySelector("canvas")!;
    hitTest.mockReturnValue([canvas]);
    fireEvent.click(instruction(view));
    expect(swell()).toBeTruthy();
    expect(state.scrollIntoView).not.toHaveBeenCalled();
    hitTest.mockReturnValue([view.container.querySelector("aside")!, canvas]);
    fireEvent.click(instruction(view));
    expect(state.scrollIntoView).toHaveBeenCalledTimes(1);
    expectNothingDone();
  });

  const showStoryAssignment = (id: string, target: ReactNode) => {
    localStorage.setItem("activityDockOpen:actor", "true");
    localStorage.setItem("activityDockTab:actor", JSON.stringify("tutorial"));
    stubStoryCard();
    storyDock.card = {
      id: "story-assign-xp",
      title: "Assign XP",
      eyebrow: "Chapter 8",
      lead: <p>Choose your stats.</p>,
      action: "Choose your stats.",
    };
    getDefaultStore().set(storyPointedIdAtom, id);
    return show(TUTORIAL_STEPS_COUNT, { rank: "GENIN" }, "/profile/experience", target);
  };

  it.each([
    ["tutorial-Global", 100],
    ["tutorial-specialization-assign-tactics", -320],
  ] as const)(
    "uncovers %s above a story dock covering the screen's centre",
    (id, top) => {
      const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
      spies.push(scroll, { mockRestore: swapProperty(window, "innerHeight", 480) });
      const view = showStoryAssignment(
        id,
        <button type="button" id={id} ref={measureButton}>
          Control
        </button>,
      );
      const target = document.getElementById(id)!;
      target.getBoundingClientRect = () => new DOMRect(292, top, 44, 33);
      const dock = view.container.querySelector("[data-activity-dock]")!;
      dock.getBoundingClientRect = () => new DOMRect(12, 68, 366, 316);
      if (top > 0) hitTest.mockReturnValue([dock, target]);
      expect(dock.querySelector("[data-lead-folded]")).toBeNull();

      fireEvent.click(instruction(view));
      expect(dock.querySelector("[data-lead-folded]")).toBeTruthy();
      expect(scroll).toHaveBeenCalledWith({ top: top - 64, behavior: "auto" });
      expect(state.scrollIntoView).not.toHaveBeenCalled();
      expect(document.activeElement).toBe(target);
      expectNothingDone();

      fireEvent.click(view.getByRole("button", { name: "Show all" }));
      expect(dock.querySelector("[data-lead-folded]")).toBeNull();
      fireEvent.click(instruction(view));
      expect(dock.querySelector("[data-lead-folded]")).toBeTruthy();
    },
  );

  it("keeps the combat choices in place and returns to them from the masteries", () => {
    const id = "tutorial-specialization-options";
    const box = new DOMRect(20, 64, 350, 1504);
    const view = showStoryAssignment(id, <Target id={id} box={box} />);
    const grid = document.getElementById(id)!;
    const scroll = vi.spyOn(window, "scrollBy").mockImplementation(() => undefined);
    spies.push(scroll);
    hitTest.mockImplementation((_, y) =>
      y >= Math.max(0, box.top) && y < 600 ? [grid] : [],
    );

    fireEvent.click(instruction(view));
    expect(scroll).not.toHaveBeenCalled();
    expect(state.scrollIntoView).not.toHaveBeenCalled();
    box.y = -330;
    fireEvent.click(instruction(view));
    expect(scroll).toHaveBeenCalledWith({ top: -330 - 64, behavior: "auto" });
    expectNothingDone();
  });

  it("focuses the story's Simple button without switching away from Advanced", () => {
    const view = showStoryAssignment(
      "tutorial-Simple",
      <NavTabs
        current="Advanced"
        options={["Simple", "Advanced"]}
        onChange={pressed}
      />,
    );
    const simple = view.getByRole("button", { name: "Simple" });
    const box = new DOMRect(40, 300, 60, 40);
    simple.parentElement!.getBoundingClientRect = () => box;
    simple.getClientRects = () => [box] as never;
    hitTest.mockReturnValue([simple]);
    instruction(view).focus();
    fireEvent.click(instruction(view));
    expect(document.activeElement).toBe(simple);
    expectNothingDone();
  });

  it.each([
    "combat-assign-notice",
    "tools-assign",
    "mission-level-up",
    "genin-level-up",
  ])("points %s at collapsed Notifications, then Assign XP once opened", async (id) => {
    const view = show(
      indexOf(id),
      { earnedExperience: 2000 },
      "/profile",
      <>
        <button
          type="button"
          id="tutorial-open-notifications"
          aria-controls="notifications"
          aria-expanded="false"
          ref={measureButton}
        >
          Notifications
        </button>
        <div id="notifications" inert>
          <button type="button" id="tutorial-unassigned-stats" ref={measureButton}>
            Assign XP
          </button>
        </div>
      </>,
    );
    fireEvent.click(instruction(view));
    const toggle = view.getByRole("button", { name: "Notifications" });
    await waitFor(() => expect(document.activeElement?.id).toBe(toggle.id));
    expect(instruction(view).textContent).toContain("Open Notifications.");
    const assign = view.getByRole("button", { name: "Assign XP" });
    toggle.removeAttribute("id");
    toggle.setAttribute("aria-expanded", "true");
    assign.parentElement!.removeAttribute("inert");
    await waitFor(() =>
      expect(instruction(view).textContent).not.toContain("Open Notifications."),
    );
    fireEvent.click(instruction(view));
    expect(document.activeElement).toBe(assign);
    expectNothingDone();
  });

  it("brings back faded pointers and focuses Assign XP", async () => {
    const view = show(
      indexOf("mission-level-up"),
      { earnedExperience: 2000 },
      "/profile",
      <button type="button" id="tutorial-unassigned-stats" ref={measureButton}>
        Assign XP
      </button>,
    );
    expect(overlay()).toBeNull();
    instruction(view).focus();
    fireEvent.click(instruction(view));
    await waitFor(() => expect(swell()).toBeTruthy());
    expect(document.activeElement).toBe(
      view.getByRole("button", { name: "Assign XP" }),
    );
    expect(view.getByText(/Open the game menu and choose Assign XP/)).toBeTruthy();
    expectNothingDone();
  });

  it.each(["mission-level-up", "genin-level-up"])(
    "reveals Assign XP in a scrolled drawer on the first tap to restore %s pointers",
    async (id) => {
      state.profile = makeProfile(indexOf(id), { earnedExperience: 2000 });
      const sidebar = { current: null };
      const view = render(
        <>
          <div role="dialog" data-state="open" ref={sidebar}>
            <a
              id="tutorial-unassigned-stats"
              href="/profile/experience"
              ref={(link) => {
                if (link)
                  link.getBoundingClientRect = () => new DOMRect(40, -120, 160, 48);
              }}
            >
              Assign XP
            </a>
          </div>
          {assistant(4000, true, sidebar)}
        </>,
      );
      expect(overlay()).toBeNull();
      fireEvent.click(instruction(view));
      await waitFor(() => expect(swell()).toBeTruthy());
      expect(document.activeElement).toBe(
        view.getByRole("link", { name: "Assign XP" }),
      );
      expect(state.scrollIntoView).toHaveBeenCalledTimes(1);
      expectNothingDone();
    },
  );

  it("leaves focus with the player when the restored target appears later", async () => {
    const view = show(
      indexOf("mission-level-up"),
      { earnedExperience: 2000 },
      "/profile",
    );
    fireEvent.click(instruction(view));
    const collapse = view.getByRole("button", { name: "Collapse Activity" });
    collapse.focus();
    view.rerender(
      <>
        <button type="button" id="tutorial-unassigned-stats" ref={measureButton}>
          Assign XP
        </button>
        {assistant()}
      </>,
    );
    await waitFor(() => expect(swell()).toBeTruthy());
    expect(document.activeElement).toBe(collapse);
  });

  it("brings back faded pointers and focuses the phone's game menu button", async () => {
    const restoreMedia = swapProperty(window, "matchMedia", (query: string) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      addEventListener() {},
      removeEventListener() {},
    }));
    spies.push({ mockRestore: restoreMedia });
    const view = show(
      indexOf("mission-level-up"),
      { earnedExperience: 2000 },
      "/profile",
      menuButton,
      4000,
    );
    instruction(view).focus();
    fireEvent.click(instruction(view));
    await waitFor(() => expect(swell()).toBeTruthy());
    expect(document.activeElement).toBe(
      view.getByRole("button", { name: "Open game menu" }),
    );
    expect(lesson(view, "Level 4").textContent).toContain(
      "Tap the highlighted menu button.",
    );
    expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "auto" });
    expectNothingDone();
  });

  it("points at the lesson's Next for a call to press it", () => {
    const step = indexOf("tools-energy");
    const view = show(
      step,
      {},
      undefined,
      <Target id={TUTORIAL_STEPS[step]!.elementIds![0]!} />,
    );
    const marked = () => document.body.querySelector("[data-tutorial-dock-highlight]");
    expect(marked()).toBeNull();
    instruction(view).focus();
    fireEvent.click(instruction(view));
    const next = view.getByRole("button", { name: "Next" });
    expect(marked()?.contains(next)).toBe(true);
    expect(document.activeElement).toBe(next);
    expectNothingDone();
  });
});

it.each(["arenaStart", "buyItem", "trainStats", "buyRamen"] as const)(
  "offers a way past a step whose %s never lands",
  async (trigger) => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex((step) => step.advanceOn === trigger);
    const view = show(index);
    expect(view.queryByRole("button", { name: "Next" })).toBeNull();
    expect(view.queryByRole("button", { name: "Skip this step" })).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    expect(view.getByText("Stuck here?")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Skip this step" }));
    vi.useRealTimers();
    await waitFor(() =>
      expect(state.saveStep).toHaveBeenCalledWith({
        step: index + 1,
        fingerprint: TUTORIAL_STEPS_FINGERPRINT,
      }),
    );
  },
);

describe("quest steps", () => {
  const dialogQuest = (
    questId: string,
    objectiveId: string,
    questType = "starter",
  ) => ({
    userQuests: [
      {
        id: `attempt-${questId}`,
        questId,
        endAt: null,
        completed: 0,
        quest: {
          id: questId,
          name: `Quest ${questId}`,
          questType,
          description: `About ${questId}`,
          consecutiveObjectives: true,
          content: {
            sceneCharacters: ["scene-character"],
            reward: { reward_rank: "NONE", reward_exp: 0, reward_money: 0 },
            objectives: [
              {
                id: objectiveId,
                task: "dialog",
                description: `Say yes to ${questId}`,
                sceneCharacters: [],
                nextObjectiveId: [
                  { text: "Yes", nextObjectiveId: "after" },
                  { text: "Leave" },
                ],
              },
            ],
          },
        },
      },
    ],
    questData: [{ id: questId, goals: [] }],
  });

  it("answers the related quest's dialog from the lesson", () => {
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.advanceOn === "questDialog" && step.teachOnPage,
    );
    const step = TUTORIAL_STEPS[index]!;
    const view = showAfterIdle(
      index,
      dialogQuest(String(step.relatedValue), String(step.objectiveId)),
    );
    expect(view.getByText("Your answer")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Leave" }));
    expect(state.checkRewards).toHaveBeenCalledWith({
      questId: step.relatedValue,
      nextObjectiveId: dialogChoiceContentId(undefined, String(step.objectiveId)),
    });
    fireEvent.click(view.getByRole("button", { name: "Yes" }));
    expect(state.checkRewards).toHaveBeenLastCalledWith({
      questId: step.relatedValue,
      nextObjectiveId: "after",
    });
  });

  it("reopens the village chooser through the proctor after collapsing Activity or switching to Quests", async () => {
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === TUTORIAL_VILLAGE_CHOICE_STEP_ID,
    );
    const step = TUTORIAL_STEPS[index]!;
    const map = sectorMap(30, 30, undefined, { sector: TUTORIAL_HOME_SECTOR });
    const scenery = {
      clearApproach: () => true,
      sceneryReady: async () => undefined,
      isTileCovered: () => false,
    };
    spies.push(vi.spyOn(logbook, "LogbookEntry").mockImplementation(() => null));
    const Proctor = () => {
      const scene = useStoryScene({
        userId: state.profile.userId,
        step,
        trials: { key: "exam", id: step.id },
        sector: map.sector,
        map,
        scenery,
        getPosition: () => ({ x: 13, y: 8 }),
        getNow: () => 0,
        onCastChange: () => undefined,
      });
      const proctor = scene.withCast([])[0];
      return (
        <>
          {proctor && (
            <button type="button" onClick={() => scene.onStoryTap(proctor.userId)}>
              Proctor
            </button>
          )}
          {scene.lines[0]?.footer}
        </>
      );
    };
    const view = show(
      index,
      {
        ...dialogQuest(String(step.relatedValue), String(step.objectiveId)),
        sector: map.sector,
      },
      "/travel",
      <Proctor />,
    );
    await act(async () => undefined);
    const hide = () =>
      fireEvent.click(
        view.getByRole("button", { name: "Not yet, let me look around" }),
      );
    hide();
    expect(document.activeElement).toBe(
      view.getByRole("button", { name: "Choose my village" }),
    );
    expect(view.queryByRole("button", { name: "Choose your village" })).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Collapse Activity" }));
    fireEvent.click(view.getByRole("button", { name: "Proctor" }));
    await view.findByRole("button", { name: "Not yet, let me look around" });
    hide();
    fireEvent.mouseDown(view.getByRole("tab", { name: "Quests" }), { button: 0 });
    expect(
      view.getByRole("tab", { name: "Quests" }).getAttribute("aria-selected"),
    ).toBe("true");
    fireEvent.click(view.getByRole("button", { name: "Choose my village" }));
    expect(
      view.getByRole("button", { name: "Not yet, let me look around" }),
    ).toBeTruthy();
    expect(state.checkRewards).not.toHaveBeenCalled();
  });

  it("claims a finished objective's reward from the lesson", () => {
    const index = TUTORIAL_STEPS.findIndex(
      (step) =>
        step.advanceOn === "questReward" &&
        typeof step.objectiveId === "string" &&
        step.teachOnPage,
    );
    const step = TUTORIAL_STEPS[index]!;
    const questId = String(step.relatedValue);
    const objectiveId = String(step.objectiveId);
    const quest = (task: string, done: boolean) => ({
      userQuests: [
        {
          id: "attempt",
          questId,
          endAt: null,
          quest: {
            id: questId,
            name: "Trials",
            questType: "starter",
            consecutiveObjectives: true,
            content: {
              reward: { reward_rank: "GENIN", reward_exp: 5000, reward_money: 20000 },
              objectives: [
                {
                  id: objectiveId,
                  task,
                  description: "Train a <b>jutsu</b>",
                  reward_rank: "GENIN",
                  reward_exp: 1200,
                  reward_money: 300,
                },
              ],
            },
          },
        },
      ],
      questData: [
        { id: questId, goals: [{ id: objectiveId, done, collected: false }] },
      ],
    });
    const view = showAfterIdle(index, quest("train_jutsu", true));
    fireEvent.click(
      view.getByRole("button", { name: "Claim Genin rank + 1,200 XP + 300 ryo" }),
    );
    expect(state.checkRewards).toHaveBeenCalledWith({ questId });
    cleanup();
    // A won quest is claimed under the name its Quests entry gives the button: the
    // quest's own reward.
    fireEvent.click(
      showAfterIdle(index, quest("win_quest", true)).getByRole("button", {
        name: "Claim Genin rank + 5,000 XP + 20,000 ryo",
      }),
    );
    expect(state.checkRewards).toHaveBeenLastCalledWith({ questId });
    cleanup();
    const pending = showAfterIdle(index, quest("train_jutsu", false));
    expect(pending.getByText("Objective:", { exact: false }).textContent).toBe(
      "Objective: Train a jutsu",
    );
    expect(pending.queryByRole("button", { name: /^Claim/ })).toBeNull();
  });

  it("points at the lesson's Claim button when nothing on the page can claim", () => {
    const starterQuest = (stepIndex: number, done: boolean) => {
      const step = TUTORIAL_STEPS[stepIndex]!;
      const questId = String(step.relatedValue);
      const objectiveId = String(step.objectiveId);
      return {
        userQuests: [
          {
            id: "attempt",
            questId,
            endAt: null,
            quest: {
              id: questId,
              name: "Trials",
              questType: "starter",
              consecutiveObjectives: true,
              content: {
                reward: { reward_rank: "NONE", reward_exp: 0, reward_money: 0 },
                objectives: [
                  {
                    id: objectiveId,
                    task: "train_specific_jutsu",
                    description: "Learn Sonic Slash",
                    reward_rank: "NONE",
                    reward_exp: 1000,
                    reward_money: 0,
                  },
                ],
              },
            },
          },
        ],
        questData: [
          { id: questId, goals: [{ id: objectiveId, done, collected: false }] },
        ],
      };
    };
    // The first jutsu's reward has no logbook entry on the Training Grounds.
    const jutsuClaim = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "tools-claim-jutsu",
    );
    expect(TUTORIAL_STEPS[jutsuClaim]?.elementIds ?? []).toEqual([]);
    // It is claimed on the Quests tab, which the dock marks; the lesson has no second Claim.
    const view = showAfterIdle(jutsuClaim, starterQuest(jutsuClaim, true));
    expect(view.queryByRole("button", { name: "Claim 1,000 XP" })).toBeNull();
    cleanup();
    // The first fight's reward is claimed from the logbook's gift: the lesson keeps its
    // own Claim back until the player is stuck.
    vi.useFakeTimers();
    const fightClaim = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "combat-claim-reward",
    );
    const fight = show(fightClaim, starterQuest(fightClaim, true));
    expect(fight.queryByRole("button", { name: "Claim 1,000 XP" })).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    fireEvent.click(fight.getByRole("button", { name: "Claim 1,000 XP" }));
    expect(state.checkRewards).toHaveBeenLastCalledWith({
      questId: String(TUTORIAL_STEPS[fightClaim]?.relatedValue),
    });
    vi.useRealTimers();
  });

  it("teaches the first claim in the logbook and then on the Quests tab, then where it was earned", () => {
    const claimSteps = TUTORIAL_STEPS.filter(
      (step) => step.advanceOn === "questReward",
    );
    const [first, ...rest] = claimSteps;
    expect(first?.id).toBe("combat-claim-reward");
    expect(first?.teachOnPage).toBe(true);
    // Without the Claim on screen, the way back to it: the profile's Character tab, then
    // the logbook's Active tab.
    expect(first?.elementIds).toEqual([
      "tutorial-objective-claim",
      "tutorial-Character",
      "tutorial-Active",
    ]);
    expect(Object.keys(first?.elementActions ?? {})).toEqual([
      "tutorial-Character",
      "tutorial-Active",
    ]);
    expect(rest.map((step) => [step.id, !!step.questsTab, step.scenePage])).toEqual([
      ["tools-claim-jutsu", true, undefined],
      ["mission-claim-pup", false, "/travel"],
      ["exam-claim", false, "/travel"],
    ]);
  });

  it("practises assigning experience and levelling up with fewer pointers each time, keeping them for a lost player", () => {
    const levelSteps = TUTORIAL_STEPS.filter((step) => step.advanceOn === "levelUp");
    expect(levelSteps.map((step) => step.id)).toEqual([
      "combat-level-up",
      "tools-level-up",
      "mission-level-up",
      "genin-level-up",
    ]);
    expect(levelSteps.map((step) => step.levelGoal)).toEqual([2, 3, 4, 5]);
    for (const step of levelSteps) {
      expect(step.page).toBe("*");
      const hints = step.fadedPointers ?? step;
      expect(hints.elementIds).toEqual(["tutorial-unassigned-stats"]);
      expect(hints.requiresGameMenu).toBe(true);
      expect(hints.onEntryPage?.elementIds).toContain(
        "tutorial-specialization-options",
      );
    }
  });

  it("points both briefings at their answers, ahead of the logbook entry", () => {
    const byId = (id: string) => TUTORIAL_STEPS.find((step) => step.id === id);
    expect(byId("academy-accept-trials")?.elementIds?.[0]).toBe(
      "tutorial-dialog-options",
    );
    expect(byId("mission-brief")?.elementIds).toEqual(
      byId("academy-accept-trials")?.elementIds,
    );
  });

  it("asks for a rematch after the proctor's clone wins", () => {
    const proctor = TUTORIAL_STEPS.find((step) => step.id === "exam-proctor");
    const retry = TUTORIAL_STEPS.find((step) => step.id === proctor?.onCombatLoss);
    expect(proctor?.onCombatWin).toBe("exam-tour");
    expect(retry?.id).toBe("exam-proctor-retry");
    expect(retry?.objectiveId).toBe(proctor?.objectiveId);
    expect(retry?.onCombatWin).toBe("exam-tour");
    expect(retry?.onCombatLoss).toBe("exam-proctor-retry");
  });

  it("offers a rematch from the lesson after the proctor's clone wins", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-proctor-retry");
    const step = TUTORIAL_STEPS[index]!;
    const questId = String(step.relatedValue);
    const objectiveId = String(step.objectiveId);
    const lostTo = (recentlyDied: boolean) => ({
      userQuests: [
        {
          id: "attempt",
          questId,
          endAt: null,
          quest: {
            id: questId,
            name: "Road to Genin",
            questType: "starter",
            consecutiveObjectives: true,
            content: {
              reward: { reward_rank: "NONE", reward_exp: 0, reward_money: 0 },
              objectives: [
                { id: objectiveId, task: "start_battle", description: "Fight" },
              ],
            },
          },
        },
      ],
      questData: [
        { id: questId, goals: [{ id: objectiveId, done: false, recentlyDied }] },
      ],
    });
    state.retryBattle.mockClear();
    // The clone waits on the map; the lesson's own button helps a player who cannot find it.
    const waiting = show(index, lostTo(true) as never);
    expect(waiting.queryByRole("button", { name: "Retry battle" })).toBeNull();
    cleanup();
    const view = showAfterIdle(index, lostTo(true) as never);
    fireEvent.click(view.getByRole("button", { name: "Retry battle" }));
    expect(state.retryBattle).toHaveBeenCalledWith({ questId });
    cleanup();
    // Nothing to retry before a loss.
    expect(
      showAfterIdle(index, lostTo(false) as never).queryByRole("button", {
        name: "Retry battle",
      }),
    ).toBeNull();
  });

  it("leaves every reward for the player to claim", () => {
    const readyQuest = (stepIndex: number, done = true) => {
      const step = TUTORIAL_STEPS[stepIndex]!;
      const questId = String(step.relatedValue);
      const objectiveId = String(step.objectiveId);
      return {
        userQuests: [
          {
            id: "attempt",
            questId,
            endAt: null,
            quest: {
              id: questId,
              name: "Trials",
              questType: "starter",
              consecutiveObjectives: true,
              content: {
                reward: { reward_rank: "NONE", reward_exp: 0, reward_money: 0 },
                objectives: [
                  {
                    id: objectiveId,
                    task: "win_combat",
                    description: "Win",
                    reward_rank: "NONE",
                    reward_exp: 1000,
                    reward_money: 0,
                  },
                ],
              },
            },
          },
        ],
        questData: [
          { id: questId, goals: [{ id: objectiveId, done, collected: false }] },
        ],
      };
    };
    vi.useFakeTimers();
    const claims = (stepId: string, path?: string) => {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === stepId);
      state.checkRewards.mockClear();
      const view = show(index, readyQuest(index), path);
      const atOnce = view.queryAllByRole("button", { name: /^Claim / }).length;
      act(() => vi.advanceTimersByTime(idleWaitMs(index) * 2));
      const onceStuck = view.queryAllByRole("button", { name: /^Claim / }).length;
      expect(state.checkRewards).not.toHaveBeenCalled();
      cleanup();
      return [atOnce, onceStuck];
    };
    // The Quests tab is marked throughout, so nothing is offered elsewhere.
    expect(claims("tools-claim-jutsu")).toEqual([0, 0]);
    // Lemu holds it out on the map; on any other page the lesson has it.
    expect(claims("mission-claim-pup", "/travel")).toEqual([0, 1]);
    expect(claims("mission-claim-pup", "/profile")).toEqual([1, 1]);
    vi.useRealTimers();
  });

  it("teaches the trip on the page and offers the lesson's trip only once stuck", () => {
    vi.useFakeTimers();
    for (const [stepId, label] of [
      ["mission-travel-to-pup", "Take me there"],
      ["bond-travel-wake", "Take me to Wake Island"],
    ] as const) {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === stepId);
      const sector = TUTORIAL_STEPS[index]?.relatedValue;
      expect(typeof sector).toBe("number");
      state.push.mockClear();
      const view = show(index, { sector: 301, level: 3 });
      expect(view.queryByRole("button", { name: label })).toBeNull();
      act(() => vi.advanceTimersByTime(60_000));
      fireEvent.click(view.getByRole("button", { name: label }));
      expect(state.push).toHaveBeenCalledWith(`/travel?sector=${sector}`);
      expect(getDefaultStore().get(confirmedTravelHrefAtom)).toBe(
        `/travel?sector=${sector}`,
      );
      cleanup();
    }
    vi.useRealTimers();
  });

  it("restarts the wait for the lesson's own button whenever the player acts", () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "mission-travel-to-pup",
    );
    const view = show(index, { sector: 301, level: 3 });
    act(() => vi.advanceTimersByTime(8000));
    fireEvent.pointerDown(window);
    act(() => vi.advanceTimersByTime(8000));
    expect(view.queryByRole("button", { name: "Take me there" })).toBeNull();
    act(() => vi.advanceTimersByTime(2000));
    expect(view.getByRole("button", { name: "Take me there" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("folds the lesson's text once the player turns to the page, until the step changes", () => {
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "mission-travel-to-pup",
    );
    const view = show(index, { sector: 301, level: 3 });
    const dock = view.container.ownerDocument.querySelector("[data-activity-dock]")!;
    // An open lesson with more than two lines, taller than half the screen.
    dock.getBoundingClientRect = () =>
      ({
        top: 0,
        left: 0,
        right: 343,
        bottom: 812,
        width: 343,
        height: 812,
      }) as DOMRect;
    for (const lead of dock.querySelectorAll("fieldset > div")) {
      Object.defineProperty(lead, "scrollHeight", { configurable: true, value: 200 });
    }
    const folded = () => !!dock.querySelector("[data-lead-folded]");
    // A tap inside the dock is reading the lesson, not turning to the page.
    fireEvent.pointerDown(lesson(view, TUTORIAL_STEPS[index]!.title));
    expect(folded()).toBe(false);
    fireEvent.pointerDown(document.body);
    expect(folded()).toBe(true);
    fireEvent.click(view.getByRole("button", { name: "Show all" }));
    expect(folded()).toBe(false);
    fireEvent.pointerDown(document.body);
    expect(folded()).toBe(true);
    // The next lesson opens with all its text.
    state.profile = makeProfile(index + 1, { sector: 301, level: 3 });
    state.pathname = TUTORIAL_STEPS[index + 1]!.page.split(/[?#]/)[0]!;
    view.rerender(assistant());
    expect(folded()).toBe(false);
  });

  it("keeps the text open in a fight, where narrow docks already hide it", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "combat-fight");
    const view = show(index, { status: "BATTLE", battleId: "battle" }, "/combat");
    fireEvent.pointerDown(document.body);
    expect(view.container.ownerDocument.querySelector("[data-lead-folded]")).toBeNull();
  });

  it("counts the lesson's reading time before the idle wait while the player has not acted", () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "mission-travel-to-pup",
    );
    const view = show(index, { sector: 301, level: 3 });
    act(() => vi.advanceTimersByTime(10_000));
    expect(view.queryByRole("button", { name: "Take me there" })).toBeNull();
    act(() => vi.advanceTimersByTime(idleWaitMs(index) - 10_000 - 1));
    expect(view.queryByRole("button", { name: "Take me there" })).toBeNull();
    act(() => vi.advanceTimersByTime(1));
    expect(view.getByRole("button", { name: "Take me there" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("teaches the Quests tab once, with a claim", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.questsTab);
    expect(TUTORIAL_STEPS.filter((step) => step.questsTab)).toHaveLength(1);
    expect(TUTORIAL_STEPS[index]?.id).toBe("tools-claim-jutsu");
    expect(getQuestsTabLesson(TUTORIAL_STEPS[index])).toEqual({
      questId: String(TUTORIAL_STEPS[index]?.relatedValue),
      prompt: "Claim your training XP.",
    });
    expect(getQuestsTabLesson(undefined)).toBeNull();
    expect(getQuestsTabLesson(TUTORIAL_STEPS[0])).toBeNull();
  });

  it("answers the Bondkeeper elder in the lesson itself", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "bond-return-pup");
    const step = TUTORIAL_STEPS[index]!;
    const view = show(
      index,
      {
        sector: TUTORIAL_WAKE_SECTOR,
        ...dialogQuest(String(step.relatedValue), String(step.objectiveId)),
      },
      "/pets",
    );
    const region = lesson(view, step.title);
    expect(region.textContent).toContain(step.speaker ?? "speaker");
    expect(region.textContent).toContain(String(step.description));
    expect(view.getByRole("button", { name: "Yes" })).toBeTruthy();
  });

  it("takes every answer and claim of the map's scenes on the map", () => {
    const steps = TUTORIAL_STEPS.filter((step) => step.mapScene);
    expect(steps.map((step) => step.id)).toEqual([
      "mission-claim-pup",
      "exam-walk",
      "exam-proctor-retry",
      "exam-tour",
      "exam-choose",
      "exam-joined",
      "exam-claim",
    ]);
    for (const step of steps) {
      expect(step.scenePage).toBe("/travel");
      expect([step.scenePage, "*"]).toContain(step.page);
    }
  });

  it("leaves out the words a scene's speaker says", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "mission-claim-pup");
    const step = TUTORIAL_STEPS[index]!;
    const words = textOf(parseHtml(String(step.description)));
    cleanup();
    const before = show(index, {}, "/travel");
    expect(document.body.textContent).toContain(words);
    act(() =>
      getDefaultStore().set(spokenStepAtom, { stepId: step.id, words: "lesson" }),
    );
    expect(document.body.textContent).not.toContain(words);
    act(() => getDefaultStore().set(spokenStepAtom, null));
    before.unmount();
  });

  it("answers in the logbook before the lesson offers its own answers", () => {
    vi.useFakeTimers();
    const answer = TUTORIAL_STEPS.findIndex(
      (step) => step.advanceOn === "questDialog" && step.teachOnPage,
    );
    const step = TUTORIAL_STEPS[answer]!;
    const view = show(
      answer,
      dialogQuest(String(step.relatedValue), String(step.objectiveId)),
    );
    expect(view.queryByRole("button", { name: "Yes" })).toBeNull();
    act(() => vi.advanceTimersByTime(60_000));
    expect(view.getByRole("button", { name: "Yes" })).toBeTruthy();
    vi.useRealTimers();
  });

  /** A quest whose single objective is the step's own, as the profile holds it. */
  const stepQuest = (
    index: number,
    objective: Record<string, unknown>,
    goal: Record<string, unknown> = {},
  ) => {
    const step = TUTORIAL_STEPS[index]!;
    const questId = String(step.relatedValue);
    const objectiveId = [step.objectiveId].flat()[0]!;
    return {
      userQuests: [
        {
          id: "attempt",
          questId,
          endAt: null,
          completed: 0,
          quest: {
            id: questId,
            name: "Trials",
            questType: "starter",
            consecutiveObjectives: true,
            content: {
              reward: { reward_rank: "NONE", reward_exp: 0, reward_money: 0 },
              objectives: [{ id: objectiveId, description: "Go", ...objective }],
            },
          },
        },
      ],
      questData: [{ id: questId, goals: [{ id: objectiveId, ...goal }] }],
    };
  };

  it("keeps the dock at the foot while a shortcut waits, with its room reserved", () => {
    vi.useFakeTimers();
    const height = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      "offsetHeight",
    );
    Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
      configurable: true,
      get(this: HTMLElement) {
        return this.hasAttribute("data-tutorial-pending-footer") ? 48 : 0;
      },
    });
    try {
      const index = TUTORIAL_STEPS.findIndex(
        (step) => step.id === "mission-travel-to-pup",
      );
      const view = show(index, { sector: 301, level: 3 });
      const dock = view.container.querySelector<HTMLElement>("[data-activity-dock]")!;
      const space = () =>
        document.documentElement.style.getPropertyValue("--activity-dock-space");
      const preview = dock.querySelector<HTMLElement>("[data-tutorial-pending-footer]");
      expect(preview?.textContent).toContain("Take me there");
      expect(preview?.closest("[aria-hidden]")).toBeTruthy();
      expect(view.queryByRole("button", { name: "Take me there" })).toBeNull();
      expect(dock.style.translate).toBe("");
      expect(space()).toBe("48px");
      act(() => vi.advanceTimersByTime(idleWaitMs(index)));
      expect(view.getByRole("button", { name: "Take me there" })).toBeTruthy();
      // The skip a stuck player is offered waits in the same way.
      const skip = dock.querySelector<HTMLElement>("[data-tutorial-pending-footer]");
      expect(skip?.textContent).toContain("Skip this step");
      expect(skip?.textContent).not.toContain("Take me there");
      expect(space()).toBe("48px");
      act(() => vi.advanceTimersByTime(60_000));
      expect(view.getByRole("button", { name: "Skip this step" })).toBeTruthy();
      expect(dock.querySelector("[data-tutorial-pending-footer]")).toBeNull();
      expect(space()).toBe("0px");
    } finally {
      if (height) Object.defineProperty(HTMLElement.prototype, "offsetHeight", height);
      vi.useRealTimers();
    }
  });

  it("restarts the wait for a skip whenever the player acts, on a canvas too", () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex((step) => step.advanceOn === "trainStats");
    // A canvas that keeps its taps to itself, as the game's maps do.
    const view = show(
      index,
      {},
      undefined,
      <canvas data-testid="map" onPointerDown={(event) => event.stopPropagation()} />,
    );
    act(() => vi.advanceTimersByTime(50_000));
    fireEvent.pointerDown(view.getByTestId("map"));
    act(() => vi.advanceTimersByTime(59_000));
    expect(view.queryByRole("button", { name: "Skip this step" })).toBeNull();
    act(() => vi.advanceTimersByTime(1_000));
    expect(view.getByRole("button", { name: "Skip this step" })).toBeTruthy();
    vi.useRealTimers();
  });

  it("holds a lesson's own button while the player taps a canvas or has a dialog open", async () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "mission-travel-to-pup",
    );
    const view = show(
      index,
      { sector: 301, level: 3 },
      undefined,
      <canvas data-testid="globe" onPointerDown={(event) => event.stopPropagation()} />,
    );
    const shortcut = () => view.queryByRole("button", { name: "Take me there" });
    act(() => vi.advanceTimersByTime(idleWaitMs(index) - 1_000));
    fireEvent.pointerDown(view.getByTestId("globe"));
    act(() => vi.advanceTimersByTime(9_000));
    expect(shortcut()).toBeNull();
    // The travel confirmation opens over the page, as a Radix dialog portalled to the body.
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    // Let the portal observer settle before advancing its idle timers.
    await act(async () => document.body.append(dialog));
    act(() => vi.advanceTimersByTime(30_000));
    expect(shortcut()).toBeNull();
    await act(async () => dialog.remove());
    act(() => vi.advanceTimersByTime(10_000));
    expect(shortcut()).toBeTruthy();
    // A dialog opened over an offered shortcut hides it again.
    await act(async () => document.body.append(dialog));
    expect(shortcut()).toBeNull();
    await act(async () => dialog.remove());
    expect(shortcut()).toBeTruthy();
    vi.useRealTimers();
  });

  it("counts a dialog closing as the player acting, for the shortcut and the skip", async () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "mission-travel-to-pup",
    );
    const view = show(index, { sector: 301, level: 3 });
    const shortcut = () => view.queryByRole("button", { name: "Take me there" });
    const skip = () => view.queryByRole("button", { name: "Skip this step" });
    // The travel confirmation stays open well past both waits, closed by no tap.
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    await act(async () => document.body.append(dialog));
    act(() => vi.advanceTimersByTime(95_000));
    expect(shortcut()).toBeNull();
    expect(skip()).toBeNull();
    await act(async () => dialog.remove());
    act(() => vi.advanceTimersByTime(9_000));
    expect(shortcut()).toBeNull();
    expect(skip()).toBeNull();
    act(() => vi.advanceTimersByTime(1_000));
    expect(shortcut()).toBeTruthy();
    act(() => vi.advanceTimersByTime(49_000));
    expect(skip()).toBeNull();
    act(() => vi.advanceTimersByTime(1_000));
    expect(skip()).toBeTruthy();
    // An offered skip leaves the screen under a dialog, like the shortcut.
    await act(async () => document.body.append(dialog));
    expect(skip()).toBeNull();
    // It waits unseen meanwhile, so it returns without moving the dock's tabs.
    expect(
      view.container.querySelector("[data-tutorial-pending-footer]")?.textContent,
    ).toContain("Skip this step");
    await act(async () => dialog.remove());
    expect(skip()).toBeTruthy();
    vi.useRealTimers();
  });

  it("folds the lesson's text for the page and for a dialog separately", async () => {
    const index = TUTORIAL_STEPS.findIndex(
      (step) => step.id === "mission-travel-to-pup",
    );
    const view = show(index, { sector: 301, level: 3 });
    const dock = view.container.ownerDocument.querySelector("[data-activity-dock]")!;
    // An open lesson with more than two lines, taller than half the screen.
    dock.getBoundingClientRect = () =>
      ({
        top: 0,
        left: 0,
        right: 343,
        bottom: 812,
        width: 343,
        height: 812,
      }) as DOMRect;
    for (const lead of dock.querySelectorAll("fieldset > div")) {
      Object.defineProperty(lead, "scrollHeight", { configurable: true, value: 200 });
    }
    const folded = () => !!dock.querySelector("[data-lead-folded]");
    fireEvent.pointerDown(document.body);
    expect(folded()).toBe(true);
    // The tap opened a dialog: what the lesson stood in front of has moved.
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("data-state", "open");
    await act(async () => document.body.append(dialog));
    expect(folded()).toBe(false);
    await act(async () => dialog.remove());
    expect(folded()).toBe(true);
  });

  it("leaves the walk to the captain to the player in World Centric", () => {
    const layout = vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector");
    try {
      const index = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-report");
      const view = show(index, {
        ...stepQuest(index, {
          task: "move_to_location",
          sector: 1335,
          longitude: 5,
          latitude: 6,
        }),
        sector: TUTORIAL_WAKE_SECTOR,
      });
      fireEvent.click(view.getByRole("button", { name: "Travel home" }));
      expect(state.push).toHaveBeenCalledWith("/travel?sector=1335");
    } finally {
      layout.mockRestore();
    }
  });

  it("offers the trip home at once as the lesson's marked action", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-report");
    const step = TUTORIAL_STEPS[index]!;
    const quest = stepQuest(index, {
      task: "move_to_location",
      sector: 1335,
      longitude: 5,
      latitude: 6,
    });
    // Whether or not they took Express Trials, nothing waits for an idle player.
    for (const playedBefore of [false, true]) {
      const view = show(index, {
        ...quest,
        sector: TUTORIAL_WAKE_SECTOR,
        playedBefore,
      });
      expect(lesson(view, step.title).textContent).toContain(step.action!);
      const trip = view.getByRole("button", { name: "Travel home" });
      expect(trip.closest("[data-tutorial-dock-highlight]")).toBeTruthy();
      fireEvent.click(trip);
      expect(state.push).toHaveBeenCalledWith(
        "/travel?sector=1335&longitude=5&latitude=6",
      );
      expect(getDefaultStore().get(confirmedTravelHrefAtom)).toBe(
        "/travel?sector=1335&longitude=5&latitude=6",
      );
      cleanup();
      state.push.mockClear();
    }
  });

  it("rings the marker at home, and the walk's button while the marker is off screen", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-report");
    const step = TUTORIAL_STEPS[index]!;
    const quest = stepQuest(index, {
      task: "move_to_location",
      sector: 1335,
      longitude: 5,
      latitude: 6,
    });
    const marked = show(
      index,
      { ...quest, sector: 1335 },
      undefined,
      <Target id="tutorial-objective-marker" />,
    );
    expect(lesson(marked, step.title).textContent).toContain(step.onArrival!.action);
    const walk = marked.getByRole("button", { name: "Walk to the marker" });
    expect(walk.closest("[data-tutorial-dock-highlight]")).toBeNull();
    expect(overlay()).toBeTruthy();
    cleanup();
    const unmarked = show(index, { ...quest, sector: 1335 });
    expect(
      unmarked
        .getByRole("button", { name: "Walk to the marker" })
        .closest("[data-tutorial-dock-highlight]"),
    ).toBeTruthy();
  });

  it("names where new experience waits in the phone's game menu", () => {
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "tools-assign");
    const step = TUTORIAL_STEPS[index]!;
    state.profile = makeProfile(index);
    state.pathname = "/traininggrounds";
    const view = render(assistant(4000, true));
    const region = lesson(view, step.title);
    expect(region.textContent).toContain("in the game menu");
    expect(region.textContent).not.toContain("right sidebar");
  });

  it("follows a trip under way and leaves only the walk once home", () => {
    vi.useFakeTimers();
    const index = TUTORIAL_STEPS.findIndex((step) => step.id === "exam-report");
    const step = TUTORIAL_STEPS[index]!;
    const quest = stepQuest(index, {
      task: "move_to_location",
      sector: 1335,
      longitude: 5,
      latitude: 6,
    });
    const travelling = show(index, { ...quest, status: "TRAVEL", sector: 222 });
    const region = lesson(travelling, step.title);
    expect(region.textContent).toContain("Follow your character");
    expect(region.textContent).not.toContain(step.action!);
    act(() => vi.advanceTimersByTime(120_000));
    expect(travelling.queryByText("Stuck here?")).toBeNull();
    expect(travelling.queryByRole("button", { name: "Travel home" })).toBeNull();
    cleanup();
    state.push.mockClear();
    const home = show(index, { ...quest, sector: 1335 });
    const arrived = lesson(home, step.title);
    expect(arrived.textContent).toContain(step.onArrival!.action);
    expect(arrived.textContent).toContain("Welcome home");
    expect(arrived.textContent).not.toContain("Travel home");
    fireEvent.click(home.getByRole("button", { name: "Walk to the marker" }));
    expect(state.push).toHaveBeenCalledWith(
      "/travel?sector=1335&longitude=5&latitude=6",
    );
    expect(getDefaultStore().get(confirmedTravelHrefAtom)).toBe(
      "/travel?sector=1335&longitude=5&latitude=6",
    );
    vi.useRealTimers();
  });

  describe("after the tutorial", () => {
    const openLesson = ({ liveStory = false } = {}) => {
      if (!liveStory) stubStoryCard();
      localStorage.setItem("activityDockOpen:actor", "true");
      localStorage.setItem("activityDockTab:actor", JSON.stringify("tutorial"));
    };

    it("leads with the story card when it outranks the quest on show", async () => {
      openLesson();
      const quest = dialogQuest(
        "high",
        "high-objective",
        OrderedQuestTypesInTutorial[0],
      );
      storyDock.card = {
        id: "story-ready-8",
        title: "A letter from Lemu",
        eyebrow: "Chapter 8 · The Ledger",
        lead: <p>Your Academy instructor has the letter.</p>,
      };
      const view = show(
        TUTORIAL_STEPS_COUNT,
        { rank: "GENIN", userQuests: quest.userQuests, questData: quest.questData },
        "/profile",
      );
      const region = await waitFor(() => lesson(view, "A letter from Lemu"));
      expect(region.textContent).toContain("Chapter 8 · The Ledger");
      expect(region.textContent).not.toContain("Say yes to high");
    });

    it("fills an otherwise empty dock with the story card", async () => {
      openLesson();
      storyDock.card = {
        id: "story-next-9",
        title: "Chapter 9 at level 7",
        eyebrow: "Next · Watchtowers",
        lead: <p>1,200 experience to go.</p>,
      };
      const view = show(TUTORIAL_STEPS_COUNT, { rank: "GENIN" }, "/profile");
      const region = await waitFor(() => lesson(view, "Chapter 9 at level 7"));
      expect(region.textContent).toContain("1,200 experience to go.");
    });

    const finishedEncounter = () => {
      const chapter = dialogQuest(BLACKSTEEL_CHAPTERS[0].questId, "count");
      chapter.userQuests[0]!.quest.content.objectives[0]!.task = "errands_total";
      const job = dialogQuest("job", "work", "errand");
      Object.assign(job.userQuests[0]!.quest.content, {
        encounter: {
          steps: [{ objectiveId: "work", label: "Find the parcel" }],
          handIn: { objectiveId: "work", label: "Return to the post" },
        },
      });
      return {
        rank: "GENIN",
        level: 5,
        experience: 0,
        sector: 42,
        longitude: 8,
        latitude: 9,
        userQuests: [...chapter.userQuests, ...job.userQuests],
        questData: [
          ...chapter.questData,
          {
            id: "job",
            goals: [{ id: "work", done: true, sector: 42, longitude: 2, latitude: 3 }],
          },
        ],
      };
    };

    it("finds the return pin when the dock opens with an already finished errand", () => {
      openLesson({ liveStory: true });
      const id = missionRouteTargetId("job");
      const view = show(
        TUTORIAL_STEPS_COUNT,
        finishedEncounter(),
        "/travel",
        <Target id={id} />,
      );
      expect(getDefaultStore().get(storyPointedIdAtom)).toBe(id);
      expect(view.getByText("Tap the map pin button.")).toBeTruthy();
      expect(view.queryByText("Objectives of Quest job")).toBeNull();
      expect(state.checkRewards).not.toHaveBeenCalled();
    });

    it("offers the saved hand-in instead of a remote reward claim away from the contact", () => {
      openLesson({ liveStory: true });
      const view = show(TUTORIAL_STEPS_COUNT, finishedEncounter(), "/profile");
      expect(
        view.getByRole("link", { name: "Return to the post" }).getAttribute("href"),
      ).toBe("/travel?sector=42&longitude=2&latitude=3");
      expect(view.queryByRole("button", { name: "Collect Reward" })).toBeNull();
      expect(state.checkRewards).not.toHaveBeenCalled();
    });

    it.each(["medical", "pvp"])(
      "offers the %s claim before the chapter asks for another assignment",
      (type) => {
        openLesson();
        const chapter = dialogQuest(BLACKSTEEL_CHAPTERS[0].questId, "count");
        const job = dialogQuest("job", "work", type);
        chapter.userQuests[0]!.quest.content.objectives[0]!.task = "errands_total";
        const view = show(TUTORIAL_STEPS_COUNT, {
          rank: "GENIN",
          level: 5,
          experience: 0,
          userQuests: [...chapter.userQuests, ...job.userQuests],
          questData: [
            ...chapter.questData,
            { id: "job", goals: [{ id: "work", done: true }] },
          ],
        });
        fireEvent.click(view.getByRole("button", { name: "Collect Reward" }));
        expect(state.checkRewards).toHaveBeenCalledWith({ questId: "job" });
      },
    );

    it("offers a local walk to a loaded guard instead of the pickup in another sector", async () => {
      openLesson();
      vi.spyOn(logbook, "QuestObjectives").mockRestore();
      spies.push(
        vi.spyOn(LayoutContext, "useActiveLayout").mockReturnValue("sector"),
        vi
          .spyOn(UserContext, "useRequiredUserDataSelector")
          .mockImplementation(UserContext.useUserDataSelector),
      );
      const quest = dialogQuest("gate", "guard", "story");
      Object.assign(quest.userQuests[0]!.quest.content, {
        objectives: [
          DefeatOpponents.parse({
            id: "guard",
            task: "defeat_opponents",
            overworldPlacementId: "guard",
            opponentAIs: [{ ids: ["guard"], number: 1 }],
            journey: {
              label: "Find the guard",
              via: { sector: 2, longitude: 2, latitude: 2, label: "Meet the scouts" },
            },
          }),
        ],
      });
      const roster = {
        users: [{ userId: "actor", sector: 1 }],
        questPlacements: [],
        overworldAis: [
          { npcPlacementId: "guard", sector: 1, longitude: 5, latitude: 4 },
        ],
      };
      const useQuery = vi.fn(
        (_input: unknown, options: { select: (data: typeof roster) => unknown }) => ({
          data: options.select(roster),
        }),
      );
      Object.assign(client.api.travel, { getSectorData: { useQuery } });
      const view = show(
        TUTORIAL_STEPS_COUNT,
        {
          rank: "GENIN",
          sector: 1,
          ...quest,
          questData: [{ id: "gate", goals: [{ id: "guard" }] }],
        },
        "/travel",
      );
      await waitFor(() => lesson(view, "Quest gate"));
      expect(
        view.getByRole("link", { name: "Show walking route" }).getAttribute("href"),
      ).toBe("/travel");
      expect(useQuery).toHaveBeenCalledWith(
        { sector: 1 },
        expect.objectContaining({ enabled: false }),
      );
    });

    it("guides the highest-priority active quest and loads its characters", async () => {
      openLesson();
      const [first, second] = OrderedQuestTypesInTutorial;
      const low = dialogQuest("low", "low-objective", second);
      const high = dialogQuest("high", "high-objective", first);
      const view = show(
        TUTORIAL_STEPS_COUNT,
        {
          rank: "GENIN",
          userQuests: [...low.userQuests, ...high.userQuests],
          questData: [...low.questData, ...high.questData],
        },
        "/profile",
      );
      const region = await waitFor(() => lesson(view, "Quest high"));
      expect(region.getAttribute("data-tutorial-step")).toBe("quest-high");
      expect(region.textContent).toContain("Active quest");
      expect(region.textContent).toContain("Say yes to high");
      expect(region.textContent).toContain("Objectives of Quest high");
      expect(view.queryByRole("progressbar")).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "Yes" }));
      expect(state.checkRewards).toHaveBeenCalledWith({
        questId: "high",
        nextObjectiveId: "after",
      });
      expect(state.sceneAssets).not.toHaveBeenCalled();
      expect(region.textContent).not.toContain("Lemu");

      fireEvent.click(view.getByTitle("Sort quest priorities"));
      expect(view.getByText("Quest Priority Order")).toBeTruthy();
      expect(view.queryByRole("region", { name: "Tutorial: Quest high" })).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "Done" }));
      expect(lesson(view, "Quest high")).toBeTruthy();

      fireEvent.click(view.getByRole("button", { name: "Hide story guidance" }));
      await waitFor(() => expect(state.disable).toHaveBeenCalledTimes(1));
    });

    it("collects a finished quest's reward while awake", async () => {
      openLesson();
      const quest = dialogQuest("done", "done-objective", "mission");
      quest.questData = [
        { id: "done", goals: [{ id: "done-objective", done: true }] },
      ] as never;
      const view = show(TUTORIAL_STEPS_COUNT, { rank: "GENIN", ...quest }, "/profile");
      await waitFor(() => lesson(view, "Quest done"));
      fireEvent.click(view.getByRole("button", { name: "Collect Reward" }));
      expect(state.checkRewards).toHaveBeenCalledWith({ questId: "done" });
      expect(state.sceneAssets).not.toHaveBeenCalled();
    });

    it.each([true, false])(
      "uses the right quest text without fetching the cast (consecutive %s)",
      async (consecutiveObjectives) => {
        openLesson();
        const quest = dialogQuest("cast", "cast-objective", "mission");
        const [entry] = quest.userQuests as {
          quest: {
            consecutiveObjectives: boolean;
            description: string;
            content: { objectives: { sceneCharacters: readonly string[] }[] };
          };
        }[];
        entry!.quest.consecutiveObjectives = consecutiveObjectives;
        entry!.quest.content.objectives[0]!.sceneCharacters = ["objective-character"];
        const view = show(
          TUTORIAL_STEPS_COUNT,
          { rank: "GENIN", ...quest },
          "/profile",
        );
        const region = await waitFor(() => lesson(view, "Quest cast"));
        expect(region.textContent).toContain(
          consecutiveObjectives ? "Say yes to cast" : "About cast",
        );
        expect(state.sceneAssets).not.toHaveBeenCalled();
      },
    );

    it("steps aside for a quest already shown in the logbook", async () => {
      openLesson();
      const quest = dialogQuest("listed", "listed-objective", "mission");
      const view = show(
        TUTORIAL_STEPS_COUNT,
        { rank: "GENIN", ...quest },
        "/profile",
        <div id="logbook-entry-listed" />,
      );
      await act(async () => {});
      expect(view.queryByRole("region", { name: "Tutorial: Quest listed" })).toBeNull();
      expect(
        view.getByText(
          "Tutorial complete. Quest guidance will appear here when available.",
        ),
      ).toBeTruthy();
    });
  });
});
