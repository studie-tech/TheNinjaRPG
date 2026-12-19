import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AppRouterContext } from "next/dist/shared/lib/app-router-context.shared-runtime";
import * as client from "@/app/_trpc/client";
import Training from "@/app/[shell]/traininggrounds/page";
import {
  CombatStatNames,
  getUserCaps,
  MASTERY_RANK_CAPS,
  MasteryNames,
} from "@/drizzle/constants";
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
      profile: {
        getUser: {
          invalidate: vi.fn(async () => undefined),
          getData: () => undefined,
        },
      },
      misc: {
        getCaptcha: { invalidate: vi.fn(async () => undefined) },
      },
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

const buildStatsUser = (overrides: Record<string, unknown> = {}) => ({
  ...user,
  status: "AWAKE",
  isOutlaw: true,
  isBanned: false,
  staffAccount: false,
  dailyTrainings: 0,
  queue: [],
  energyQueueHead: 0,
  energyQueueTail: 0,
  trainingSpeed: "15min",
  currentlyTrainingMastery: null,
  masteryTrainingStartedAt: null,
  currentlyTrainingElement: null,
  elementalTrainingStartedAt: null,
  masteryQueueHead: 0,
  federalStatus: "NONE",
  curEnergy: 100,
  maxEnergy: 100,
  regeneration: 10,
  regenAt: new Date(),
  elementalMastery: {},
  ...Object.fromEntries(CombatStatNames.map((name) => [name, 0])),
  ...Object.fromEntries(MasteryNames.map((name) => [name, 0])),
  ...overrides,
});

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
    const trainingUser = buildStatsUser({ curEnergy });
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

it("counts active away training in the Stats tab and keeps it stoppable behind a captcha gate", () => {
  const startsAt = new Date(Date.now() - 60_000);
  const finishesAt = new Date(Date.now() + 3_600_000);
  const trainingUser = buildStatsUser({
    dailyTrainings: 12,
    queue: [
      { kind: "ENERGY", position: 1, stat: "offence", energy: 100 },
      {
        kind: "ENERGY",
        position: 2,
        stat: "defence",
        energy: null,
        speed: "4hrs",
        startsAt,
        finishesAt,
      },
    ],
  });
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
  const saveQueue = vi.fn();
  Object.assign(client.api.misc, {
    getCaptcha: {
      useQuery: () => ({ data: { svg: "<svg></svg>" } }),
    },
  });
  Object.assign(client.api.train, {
    updateEnergyTrainingQueue: {
      useMutation: () => ({ mutate: saveQueue, isPending: false }),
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

  // 1 queued Energy entry + 1 active away session = 2 on the Stats tab badge.
  const statsTab = view.getByRole("tab", { name: /Stats/ });
  expect(statsTab.textContent).toContain("2");
  expect(view.getByText("Quick check")).toBeDefined();
  expect(view.getByText("Away training · Defence")).toBeDefined();
  fireEvent.click(view.getByRole("button", { name: "Stop" }));
  expect(saveQueue).toHaveBeenCalledWith({
    entries: [{ stat: "offence", energy: 100 }],
    expectedEntries: [{ stat: "offence", energy: 100 }],
    away: { stop: startsAt },
  });

  // Without an active session, the captcha gate keeps the away setup form hidden.
  const idleUser = buildStatsUser({ dailyTrainings: 12, queue: [] });
  mockUserContextValue({
    data: idleUser,
    timeDiff: 0,
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(async () => undefined),
  } as never);
  vi.spyOn(UserContext, "useRequireInVillage").mockReturnValue({
    userData: idleUser,
    timeDiff: 0,
    access: true,
  } as never);
  view.rerender(
    <QueryClientProvider client={queryClient}>
      <AppRouterContext.Provider value={{} as never}>
        <Training />
      </AppRouterContext.Provider>
    </QueryClientProvider>,
  );
  expect(view.queryByText("Train while away")).toBeNull();
  cleanup();
  queryClient.clear();
});

it("falls back from a newly capped away stat and hides when all stats cap", () => {
  const { stats_cap, gens_cap } = getUserCaps("GENIN");
  let currentUser = buildStatsUser({ curEnergy: 100 });
  mockUserContextValue({
    data: currentUser,
    timeDiff: 0,
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(async () => undefined),
  } as never);
  vi.spyOn(UserContext, "useRequireInVillage").mockImplementation(
    () =>
      ({
        userData: currentUser,
        timeDiff: 0,
        access: true,
      }) as never,
  );
  const saveQueue = vi.fn();
  Object.assign(client.api.train, {
    updateEnergyTrainingQueue: {
      useMutation: () => ({ mutate: saveQueue, isPending: false }),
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

  // Pick Defence explicitly so `picked` state is populated.
  fireEvent.click(view.getByLabelText("Away training stat"));
  fireEvent.click(view.getByRole("option", { name: "Defence" }));
  expect(view.getByLabelText("Away training stat").textContent).toContain("Defence");

  // Once Defence caps, the panel falls back to the first uncapped stat (Offence).
  currentUser = buildStatsUser({ curEnergy: 100, defence: stats_cap });
  view.rerender(
    <QueryClientProvider client={queryClient}>
      <AppRouterContext.Provider value={{} as never}>
        <Training />
      </AppRouterContext.Provider>
    </QueryClientProvider>,
  );
  expect(view.getByLabelText("Away training stat").textContent).toContain("Offence");
  fireEvent.click(view.getByRole("button", { name: "Start 4-hour training" }));
  expect(saveQueue).toHaveBeenCalledWith(
    expect.objectContaining({ away: { stat: "offence", speed: "4hrs" } }),
  );

  // When every combat stat caps, the away setup panel hides completely.
  currentUser = buildStatsUser({
    curEnergy: 100,
    offence: stats_cap,
    defence: stats_cap,
    strength: gens_cap,
    intelligence: gens_cap,
    speed: gens_cap,
    willpower: gens_cap,
  });
  view.rerender(
    <QueryClientProvider client={queryClient}>
      <AppRouterContext.Provider value={{} as never}>
        <Training />
      </AppRouterContext.Provider>
    </QueryClientProvider>,
  );
  expect(view.queryByText("Train while away")).toBeNull();
  cleanup();
  queryClient.clear();
});

it("shows queue-offer errors near the offer, clears them on dismiss, and hides capped offers", async () => {
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, title, topRightContent }) => (
      <section aria-label={String(title)}>
        {topRightContent}
        {children}
      </section>
    ),
  );
  const { stats_cap } = getUserCaps("GENIN");
  let currentUser = buildStatsUser({ curEnergy: 40 });
  mockUserContextValue({
    data: currentUser,
    timeDiff: 0,
    prepareUserUpdate: vi.fn(),
    updateUser: vi.fn(async () => undefined),
  } as never);
  vi.spyOn(UserContext, "useRequireInVillage").mockImplementation(
    () =>
      ({
        userData: currentUser,
        timeDiff: 0,
        access: true,
      }) as never,
  );
  let queueCallbacks: {
    onSuccess: (
      result: { success: boolean; message: string },
      variables: { away?: unknown },
    ) => void;
  } | null = null;
  Object.assign(client.api.train, {
    updateEnergyTrainingQueue: {
      useMutation: (callbacks: typeof queueCallbacks) => {
        queueCallbacks = callbacks;
        return { mutate: vi.fn(), isPending: false };
      },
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

  // Trigger the refilling queue offer and simulate a failure from one-tap Queue Offence.
  fireEvent.input(view.getByLabelText("Energy to spend"), { target: { value: "80" } });
  fireEvent.click(document.getElementById("tutorial-traininggrounds-offence")!);
  fireEvent.click(view.getByRole("button", { name: "Queue Offence" }));
  await act(async () => {
    queueCallbacks?.onSuccess(
      { success: false, message: "Your training queue changed." },
      {},
    );
  });

  const alert = view.getByRole("alert");
  const statTile = document.getElementById("tutorial-traininggrounds-offence")!;
  expect(alert.textContent).toBe("Your training queue changed.");
  // The error renders above the stat grid, next to the queue suggestion that failed.
  expect(
    Boolean(alert.compareDocumentPosition(statTile) & Node.DOCUMENT_POSITION_FOLLOWING),
  ).toBe(true);

  // Dismissing the offer clears the stale queue error.
  fireEvent.click(view.getByRole("button", { name: "Dismiss queue suggestion" }));
  expect(view.queryByRole("alert")).toBeNull();

  // Re-open the offer and confirm it hides once the offered stat caps.
  fireEvent.click(statTile);
  expect(view.getByText("Energy is refilling")).toBeDefined();
  currentUser = buildStatsUser({ curEnergy: 40, offence: stats_cap });
  view.rerender(
    <QueryClientProvider client={queryClient}>
      <AppRouterContext.Provider value={{} as never}>
        <Training />
      </AppRouterContext.Provider>
    </QueryClientProvider>,
  );
  expect(view.queryByText("Energy is refilling")).toBeNull();
  cleanup();
  queryClient.clear();
});
