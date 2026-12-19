import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as client from "@/app/_trpc/client";
import Training from "@/app/[shell]/traininggrounds/page";
import { CombatStatNames, MASTERY_RANK_CAPS, MasteryNames } from "@/drizzle/constants";
import * as tutorial from "@/hooks/tutorial";
import * as ContentBox from "@/layout/ContentBox";
import * as QuestPicker from "@/layout/QuestPicker";
import * as UserRequestSystem from "@/layout/UserRequestSystem";
import * as UserSearchSelect from "@/layout/UserSearchSelect";
import * as toast from "@/libs/toast";
import * as search from "@/utils/search";
import * as UserContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

type Options = {
  onSuccess: (data: { success: boolean; message: string }) => Promise<void>;
};
const captured: Record<string, Options> = {};
const invalidateRequests = vi.fn(async () => undefined);
const invalidateStudents = vi.fn(async () => undefined);
const idle = {
  useQuery: () => ({ data: undefined, isPending: false, isFetching: false }),
  useMutation: () => ({ mutate: vi.fn(), isPending: false }),
};
const user = {
  userId: "viewer",
  rank: "GENIN",
  senseiId: null,
  stealth: 0,
  sensory: 0,
  covertTrainingType: null,
  covertTrainingStartedAt: null,
  covertTrainingMinutes: null,
};

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  vi.clearAllMocks();
  localStorage.clear();
  localStorage.setItem("trainingTab:viewer", "Covert & Sensei");
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children, title }) => (
    <section aria-label={String(title)}>{children}</section>
  ));
  vi.spyOn(UserSearchSelect, "default").mockImplementation((() => null) as never);
  vi.spyOn(UserRequestSystem, "default").mockImplementation((() => null) as never);
  vi.spyOn(search, "useUserPicker").mockReturnValue({
    methods: {},
    user: undefined,
  } as never);
  vi.spyOn(tutorial, "useTutorialStep").mockReturnValue({
    currentStep: undefined,
  } as never);
  vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue({
    userData: user,
    timeDiff: 0,
    access: true,
  } as never);
  vi.spyOn(UserContext, "useRequiredUserData").mockReturnValue({
    data: user,
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(async () => undefined),
  } as never);
  const capture = (name: string) => ({
    useMutation: (options: Options) => {
      captured[name] = options;
      return { mutate: vi.fn(), isPending: false };
    },
  });
  const routerOf = (overrides: Record<string, unknown>) =>
    new Proxy(overrides, { get: (target, name) => target[name as string] ?? idle });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      sensei: {
        getRequests: { invalidate: invalidateRequests },
        getStudents: { invalidate: invalidateStudents },
      },
    }),
    profile: routerOf({}),
    stealth: routerOf({}),
    misc: routerOf({}),
    train: routerOf({}),
    sensei: routerOf({
      getRequests: { useQuery: () => ({ data: [] }) },
      createRequest: capture("createRequest"),
      rejectRequest: capture("rejectRequest"),
      cancelRequest: capture("cancelRequest"),
    }),
  });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("refreshes sensei requests after each request change", async () => {
  render(
    <AppRouterContext.Provider value={{} as never}>
      <Training />
    </AppRouterContext.Provider>,
  );
  expect(screen.getByLabelText("Covert Operations")).toBeDefined();
  const procedures = ["createRequest", "rejectRequest", "cancelRequest"];
  for (const name of procedures) {
    await act(() => captured[name]!.onSuccess({ success: false, message: "No" }));
  }
  expect(invalidateRequests).not.toHaveBeenCalled();
  for (const name of procedures) {
    await act(() => captured[name]!.onSuccess({ success: true, message: "Yes" }));
  }
  expect(invalidateRequests).toHaveBeenCalledTimes(3);
  expect(invalidateStudents).not.toHaveBeenCalled();
  expect(toast.showMutationToast).toHaveBeenCalledTimes(6);
});

it("leaves the player on the section they opened during the training lessons", () => {
  vi.spyOn(tutorial, "useTutorialStep").mockReturnValue({
    currentStep: { advanceOn: "queueEnergy" },
  } as never);
  render(
    <AppRouterContext.Provider value={{} as never}>
      <Training />
    </AppRouterContext.Provider>,
  );
  const selected = screen
    .getAllByRole("tab")
    .find((tab) => tab.getAttribute("aria-selected") === "true");
  expect(selected?.textContent).toContain("Covert & Sensei");
  // A lesson can point at the tab to open, and never at the one already open.
  expect(document.getElementById("tutorial-Stats")).toBeTruthy();
  expect(document.getElementById("tutorial-Covert & Sensei")).toBeNull();
});

it.each([
  { section: "Masteries", queued: false },
  { section: "Masteries", queued: true },
  { section: "Elements", queued: false },
  { section: "Elements", queued: true },
])(
  "clears an unavailable $section rejection before a valid attempt (queued=$queued)",
  ({ section, queued }) => {
    vi.spyOn(QuestPicker, "default").mockReturnValue(null);
    const trainingUser = {
      ...user,
      status: "AWAKE",
      isOutlaw: true,
      dailyTrainings: 0,
      queue: [],
      trainingSpeed: "15min",
      currentlyTrainingMastery: queued ? "sageMastery" : null,
      masteryTrainingStartedAt: queued ? new Date() : null,
      currentlyTrainingElement: queued ? "Wind" : null,
      elementalTrainingStartedAt: queued ? new Date() : null,
      primaryElement: "Fire",
      masteryQueueHead: 0,
      federalStatus: "GOLD",
      curEnergy: 100,
      maxEnergy: 100,
      regenAt: new Date(),
      energy: 100,
      elementalMastery: {},
      ...Object.fromEntries(MasteryNames.map((name) => [name, 0])),
      ninjutsuMastery: MASTERY_RANK_CAPS.NONE,
    };
    mockUserContextValue({ data: trainingUser } as never);
    vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue({
      userData: trainingUser,
      timeDiff: 0,
      access: true,
    } as never);
    const start = vi.fn();
    const queue = vi.fn();
    Object.assign(client.api.train, {
      startMasteryTraining: {
        useMutation: () => ({ mutate: start, isPending: false }),
      },
      updateMasteryTrainingQueue: {
        useMutation: () => ({ mutate: queue, isPending: false }),
      },
    });
    localStorage.setItem("trainingTab:viewer", section);
    const queryClient = new QueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <AppRouterContext.Provider value={{} as never}>
          <Training />
        </AppRouterContext.Provider>
      </QueryClientProvider>,
    );
    fireEvent.click(
      document.getElementById(
        `tutorial-traininggrounds-${section === "Masteries" ? "ninjutsumastery" : "fire"}`,
      )!,
    );
    expect(view.getByRole("alert").textContent).toContain(
      section === "Masteries" ? "Mastery capped" : "Already provided",
    );
    expect(start).not.toHaveBeenCalled();
    expect(queue).not.toHaveBeenCalled();
    const stat = section === "Masteries" ? "genjutsuMastery" : "Water";
    fireEvent.click(
      document.getElementById(`tutorial-traininggrounds-${stat.toLowerCase()}`)!,
    );
    expect(queued ? queue : start).toHaveBeenCalledWith(
      queued
        ? expect.objectContaining({
            entries: [{ stat, speed: "15min" }],
          })
        : { stat, speed: "15min" },
    );
    expect(view.queryByRole("alert")).toBeNull();
    cleanup();
    queryClient.clear();
  },
);

it.each([
  { curEnergy: 100, requested: 150, expectsSuggestion: false },
  { curEnergy: 40, requested: 80, expectsSuggestion: true },
])(
  "offers queueing only while Energy is refilling (curEnergy=$curEnergy, requested=$requested)",
  ({ curEnergy, requested, expectsSuggestion }) => {
    vi.spyOn(ContentBox, "default").mockImplementation(
      ({ children, title, topRightContent }) => (
        <section aria-label={String(title)}>
          {topRightContent}
          {children}
        </section>
      ),
    );
    const trainingUser = {
      ...user,
      status: "AWAKE",
      isOutlaw: true,
      isBanned: false,
      dailyTrainings: 0,
      queue: [],
      trainingSpeed: "15min",
      currentlyTrainingMastery: null,
      masteryTrainingStartedAt: null,
      currentlyTrainingElement: null,
      elementalTrainingStartedAt: null,
      masteryQueueHead: 0,
      federalStatus: "NONE",
      curEnergy,
      maxEnergy: 100,
      regeneration: 10,
      regenAt: new Date(),
      elementalMastery: {},
      ...Object.fromEntries(CombatStatNames.map((name) => [name, 0])),
      ...Object.fromEntries(MasteryNames.map((name) => [name, 0])),
    };
    mockUserContextValue({
      data: trainingUser,
      timeDiff: 0,
      prepareUserUpdate: vi.fn(),
      updateUser: vi.fn(async () => undefined),
    } as never);
    vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue({
      userData: trainingUser,
      timeDiff: 0,
      access: true,
    } as never);
    const startTraining = vi.fn();
    Object.assign(client.api.train, {
      startTraining: {
        useMutation: () => ({ mutate: startTraining, isPending: false }),
      },
    });
    localStorage.setItem("trainingTab:viewer", "Stats");
    const queryClient = new QueryClient();
    const view = render(
      <QueryClientProvider client={queryClient}>
        <AppRouterContext.Provider value={{} as never}>
          <Training />
        </AppRouterContext.Provider>
      </QueryClientProvider>,
    );
    const energyInput = view.getByLabelText("Energy to spend");
    fireEvent.input(energyInput, { target: { value: String(requested) } });
    fireEvent.click(document.getElementById("tutorial-traininggrounds-offence")!);
    if (expectsSuggestion) {
      expect(startTraining).not.toHaveBeenCalled();
      expect(view.getByText("Energy is refilling")).toBeDefined();
    } else {
      expect(startTraining).toHaveBeenCalledWith({
        stat: "offence",
        energy: requested,
      });
      expect(view.queryByText("Energy is refilling")).toBeNull();
    }
    cleanup();
    queryClient.clear();
  },
);
