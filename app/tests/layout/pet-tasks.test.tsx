import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { Provider } from "jotai";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { CompanionPostTask, PetTaskDispatch, PetTasks } from "@/layout/PetTasks";
import * as toast from "@/libs/toast";
import { questsRouter } from "@/server/api/routers/quests";
import { updateUserCache } from "@/utils/userCache";
import { QuestReward } from "@/validators/rewardPackages";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const sitesKey = (sector: number) =>
  getQueryKey(testApi.gathering.sources, { sector }, "query");

let queryClient: QueryClient;
let owner: {
  userId: string;
  rank: string;
  status: string;
  level: number;
  occupation: string;
  activePetId: string;
  battleId: string | null;
  petTask: unknown;
  isBanned: boolean;
  isAi: boolean;
  autoWakeUp?: boolean;
};
let task: RouterOutputs["quests"]["getPetTask"];
let start: ReturnType<typeof vi.fn>;
let collect: ReturnType<typeof vi.fn>;
let cancel: ReturnType<typeof vi.fn>;
let updateUser: ReturnType<typeof vi.fn>;
const receipt = {
  petId: "pet",
  questHistoryId: "attempt",
  questId: "contract",
  startedAt: 1000,
  questVersion: 500,
  finishesAt: Date.now() + 60_000,
};

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true });
  updateUser = vi.fn().mockResolvedValue(undefined);
  owner = {
    userId: "owner",
    rank: "CHUNIN",
    status: "AWAKE",
    level: 30,
    occupation: "HUNTER",
    activePetId: "pet",
    battleId: null,
    petTask: null,
    isBanned: false,
    isAi: false,
  };
  task = {
    task: null,
    petName: "Kumo",
    questName: "Contract",
    blockMessage: null,
    dispatchBlockMessage: null,
  };
  start = vi.fn(() => ({ success: true, message: "Sent" }));
  collect = vi.fn(() => ({ success: true, message: "Returned" }));
  cancel = vi.fn(() => ({ success: true, message: "Returned without rewards" }));
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    quests: testApi.quests,
    pets: testApi.pets,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(
    () =>
      ({ data: owner, timeDiff: 0, prepareUserUpdate: () => 1, updateUser }) as never,
  );
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(toast, "showRewardToast").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const mount = (dispatch: boolean | string = false, hasPayout = true) => {
  const questType = owner.occupation === "GATHERING" ? "gathering" : "hunting";
  const reward = QuestReward.parse({ reward_hunter_items: hasPayout });
  const trpcClient = fakeTrpcClient(async (path, input) => {
    if (path === "quests.getPetTask") return task;
    if (path === "quests.specificQuests")
      return [
        {
          id: "contract",
          name: "Hunt creature ",
          questType,
          questRank: "D",
          petTaskMinutes: 30,
          content: { reward },
          entryRequirements: [],
        },
        {
          id: "disabled",
          name: "Not delegated",
          questType,
          petTaskMinutes: null,
          entryRequirements: [],
        },
      ];
    if (path === "pets.getCollection")
      return {
        activePetId: "pet",
        pets: [
          {
            id: "pet",
            name: "Kumo",
            rank: 5,
            artRank: 5,
            generationStatus: "READY",
            avatar: "/kumo.webp",
          },
          {
            id: "too-young",
            name: "Cub",
            rank: 1,
            artRank: 1,
            generationStatus: "READY",
            avatar: "/cub.webp",
          },
        ],
      };
    if (path === "quests.startPetTask") return start(input);
    if (path === "quests.collectPetTask") return collect(input);
    if (path === "quests.cancelPetTask") return cancel(input);
    throw new Error(`Unexpected procedure ${path}`);
  });
  return render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      {typeof dispatch === "string" ? (
        <CompanionPostTask
          assignment={{
            questId: dispatch,
            questType,
            prompt: "Read the note",
            assignment: "Bring back the names.",
            searching: "Still searching.",
            returned: "Names recovered.",
          }}
        />
      ) : dispatch ? (
        <PetTaskDispatch
          questId="contract"
          questName="Hunt creature"
          minutes={30}
          reward={reward}
          entryRequirements={[]}
        />
      ) : (
        <PetTasks petId="pet" />
      )}
    </TrpcTestProviders>,
    { wrapper: Provider },
  );
};

it.each(["profile", "post"])(
  "keeps companion gathering contracts separate from Jobs directions on the %s",
  async (source) => {
    owner.occupation = "GATHERING";
    const view = mount(source === "post" ? "contract" : false);
    await view.findByRole("combobox");
    const listing = { level: owner.level, questType: "gathering" } as const;
    const key = getQueryKey(testApi.quests.specificQuests, listing, "query");
    const companion = getQueryKey(
      testApi.quests.specificQuests,
      { ...listing, includeFieldDirections: false },
      "query",
    );
    expect(queryClient.getQueryData(key)).toBeUndefined();
    expect(queryClient.getQueryData(companion)).toHaveLength(2);
  },
);

it("offers the resident's exact task and preserves the confirmation", async () => {
  const view = mount("contract");
  await view.findByRole("combobox", { name: "Companion for contract" });
  fireEvent.click(
    view
      .getAllByRole("button", { name: "Send companion" })
      .find((b) => b.tagName === "BUTTON")!,
  );
  const dialog = await view.findByRole("dialog", {
    name: "Send Kumo on Hunt creature?",
  });
  expect(dialog.textContent).toContain("30m");
  fireEvent.click(within(dialog).getByRole("button", { name: "Proceed" }));
  await waitFor(() =>
    expect(start).toHaveBeenCalledWith({ petId: "pet", questId: "contract" }),
  );
});

it.each(["missing", "disabled"])(
  "never substitutes another companion contract for a %s one",
  async (questId) => {
    const view = mount(questId);
    await view.findByText(/currently unavailable/);
    expect(view.queryByRole("button", { name: "Send companion" })).toBeNull();
  },
);

it("leaves an existing personal assignment in the Logbook", () => {
  Object.assign(owner, {
    userQuests: [{ questId: "contract", completed: false, endAt: null }],
  });
  const view = mount("contract");
  expect(view.getByText(/personal assignment/)).toBeTruthy();
  expect(view.queryByRole("combobox")).toBeNull();
});

it("accepts a matching return after a profession change without offering cancellation", async () => {
  const ready = { ...receipt, finishesAt: Date.now() - 1 };
  owner.petTask = ready;
  owner.occupation = "CRAFTING";
  task = { ...task, task: ready };
  const view = mount("contract");
  fireEvent.click(await view.findByRole("button", { name: "Collect results" }));
  await waitFor(() => expect(collect).toHaveBeenCalledWith(ready));
  expect(view.queryByText("Return without rewards")).toBeNull();
});

it("does not collect a replacement attempt from an earlier conversation", async () => {
  owner.petTask = receipt;
  task = { ...task, task: { ...receipt, startedAt: receipt.startedAt + 1 } };
  const view = mount("contract");
  await view.findByText("Check companion status");
  expect(view.queryByRole("button", { name: "Collect results" })).toBeNull();
});

it("confirms the selected contract duration and final-only rewards before dispatch", async () => {
  const view = mount();
  await view.findByRole("combobox", { name: "Companion contract" });
  fireEvent.click(
    view
      .getAllByRole("button", { name: "Send companion" })
      .find((button) => button.tagName === "BUTTON")!,
  );
  const dialog = await view.findByRole("dialog", {
    name: "Send your companion on Hunt creature?",
  });
  expect(dialog.textContent).toContain("30m");
  expect(dialog.textContent).toContain(
    "Objectives and intermediate rewards are not simulated",
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Proceed" }));
  await waitFor(() =>
    expect(start).toHaveBeenCalledWith({ petId: "pet", questId: "contract" }),
  );
});

it.each([false, true, "contract"])(
  "warns before completing an empty contract from %s",
  async (entry) => {
    const view = mount(entry, false);
    const [send] = await view.findAllByRole("button", { name: "Send companion" });
    fireEvent.click(send!);
    const dialog = await view.findByRole("dialog");
    expect(dialog.textContent).toContain(
      "completing the quest but pays no quest rewards",
    );
    expect(dialog.textContent).not.toContain("associated profession drops");
    expect(start).not.toHaveBeenCalled();
  },
);

it("preserves a rejected dispatch with visible feedback and a usable retry", async () => {
  start.mockReturnValue({
    success: false,
    message: "This contract changed. Refresh and try again.",
  });
  const view = mount();
  await view.findByRole("combobox", { name: "Companion contract" });
  fireEvent.click(
    view
      .getAllByRole("button", { name: "Send companion" })
      .find((button) => button.tagName === "BUTTON")!,
  );
  const dialog = await view.findByRole("dialog");
  fireEvent.click(within(dialog).getByRole("button", { name: "Proceed" }));
  expect((await view.findByRole("alert")).textContent).toContain(
    "This contract changed",
  );
  await waitFor(() =>
    expect(
      (
        view
          .getAllByRole("button", { name: "Send companion" })
          .find((button) => button.tagName === "BUTTON") as HTMLButtonElement
      ).disabled,
    ).toBe(false),
  );
});

it("shows an existing task after a profession change and keeps early collection disabled", async () => {
  owner.occupation = "CRAFTING";
  owner.petTask = receipt;
  task = {
    ...task,
    task: receipt,
    blockMessage: "Your companion is still working on this task.",
  };
  const view = mount();
  await view.findByText("Kumo: Contract");
  expect(
    (view.getByRole("button", { name: "Collect results" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(
    view.getAllByRole("button", { name: "Return without rewards" }).length,
  ).toBeGreaterThan(0);
  expect(view.queryByRole("combobox")).toBeNull();
});

it("uses the displayed exact attempt when collecting ready results", async () => {
  const ready = { ...receipt, finishesAt: Date.now() - 1 };
  queryClient.setQueryData(sitesKey(301), []);
  task = { ...task, task: ready };
  const view = mount();
  const button = await view.findByRole("button", { name: "Collect results" });
  const history = getQueryKey(
    testApi.quests.getQuestHistory,
    { limit: 10 },
    "infinite",
  );
  const listing = getQueryKey(
    testApi.quests.specificQuests,
    { level: owner.level, questType: "hunting" },
    "query",
  );
  const late = deferred();
  const pending = [history, listing].map((queryKey) =>
    queryClient.prefetchQuery({
      queryKey,
      queryFn: async () => {
        await late.promise;
        return [];
      },
    }),
  );
  fireEvent.click(button);
  await waitFor(() => expect(collect).toHaveBeenCalledWith(ready));
  await waitFor(() => expect(queryClient.getQueryData(sitesKey(301))).toBeUndefined());
  late.resolve();
  await Promise.all(pending);
  for (const key of [history, listing])
    expect(queryClient.getQueryState(key)?.isInvalidated).toBe(true);
});

it.each(["confirmed", "interrupted"])(
  "restarts the pending reward choice read once after collection is %s",
  async (result) => {
    task = { ...task, task: { ...receipt, finishesAt: Date.now() - 1 } };
    if (result === "interrupted") collect.mockRejectedValue(new Error("Lost response"));
    else collect.mockReturnValue({ success: true, rewardChoicePending: true });
    const view = mount();
    const button = await view.findByRole("button", { name: "Collect results" });
    const queryKey = getQueryKey(
      testApi.quests.getPendingRewardChoices,
      undefined,
      "query",
    );
    const offer = { choiceId: "offer" };
    const read = vi.fn(async () => [offer]);
    const pending = deferred<(typeof offer)[]>();
    read.mockImplementationOnce(() => pending.promise);
    const stop = new QueryObserver(queryClient, { queryKey, queryFn: read }).subscribe(
      () => {},
    );
    try {
      expect(read).toHaveBeenCalledTimes(1);
      fireEvent.click(button);
      await waitFor(() => expect(queryClient.getQueryData(queryKey)).toEqual([offer]));
      expect(read).toHaveBeenCalledTimes(2);
    } finally {
      pending.resolve([]);
      stop();
    }
  },
);

it("offers recovery for invalid content and confirms returning without rewards", async () => {
  task = {
    ...task,
    task: receipt,
    blockMessage:
      "This contract changed or is unavailable. Return your companion without rewards.",
  };
  const view = mount();
  await view.findByText(/This contract changed or is unavailable/);
  expect(
    (view.getByRole("button", { name: "Collect results" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(
    view
      .getAllByRole("button", { name: "Return without rewards" })
      .find((button) => button.tagName === "BUTTON")!,
  );
  const dialog = await view.findByRole("dialog", {
    name: "Return your companion without rewards?",
  });
  expect(dialog.textContent).toContain("Entry items already consumed");
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Return without rewards" }),
  );
  await waitFor(() => expect(cancel).toHaveBeenCalledWith(receipt));
});

it("dispatches from the existing profession card using a ready eligible companion", async () => {
  const view = mount(true);
  const select = await view.findByRole("combobox", { name: "Companion for contract" });
  expect(select.textContent).toContain("Kumo");
  fireEvent.click(
    view
      .getAllByRole("button", { name: "Send companion" })
      .find((button) => button.tagName === "BUTTON")!,
  );
  const dialog = await view.findByRole("dialog", {
    name: "Send Kumo on Hunt creature?",
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Proceed" }));
  await waitFor(() =>
    expect(start).toHaveBeenCalledWith({ petId: "pet", questId: "contract" }),
  );
});

it("merges a cancelled receipt without deleting a restarted cached attempt", async () => {
  task = { ...task, task: receipt };
  cancel.mockReturnValue({
    success: true,
    message: "Returned",
    userPatch: { petTask: null },
    userDelta: {
      userQuests: {
        remove: [{ id: receipt.questHistoryId, startedAt: receipt.startedAt }],
      },
    },
  });
  queryClient.setQueryData(sitesKey(301), []);
  const key = ["profile", "pet-cancellation"];
  const successor = {
    id: receipt.questHistoryId,
    startedAt: new Date(receipt.startedAt + 1),
  };
  const unrelated = { id: "virtual-quest", startedAt: new Date(0) };
  queryClient.setQueryData(key, {
    userData: {
      ...owner,
      userQuests: [
        { id: receipt.questHistoryId, startedAt: new Date(receipt.startedAt) },
        successor,
        unrelated,
      ],
    },
  });
  updateUser.mockImplementation((response, options) =>
    updateUserCache(queryClient, key, response, options),
  );
  const view = mount();
  await view.findAllByRole("button", { name: "Return without rewards" });
  fireEvent.click(
    view
      .getAllByRole("button", { name: "Return without rewards" })
      .find((button) => button.tagName === "BUTTON")!,
  );
  const dialog = await view.findByRole("dialog");
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Return without rewards" }),
  );
  await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(1));
  expect(
    queryClient.getQueryData<{ userData: { petTask: unknown; userQuests: unknown[] } }>(
      key,
    )?.userData,
  ).toEqual(
    expect.objectContaining({
      petTask: null,
      userQuests: [
        expect.objectContaining(successor),
        expect.objectContaining(unrelated),
      ],
    }),
  );
  expect(updateUser.mock.calls[0]![1].revision).toBe(1);
  expect(queryClient.getQueryData(sitesKey(301))).toBeUndefined();
});

for (const status of ["ASLEEP", "HOSPITALIZED"] as const) {
  it(`offers dedicated companion dispatch with recoverable ${status.toLowerCase()} status`, async () => {
    Object.assign(owner, { status, autoWakeUp: true });
    const pet = {
      id: "pet",
      name: "Kumo",
      rank: 5,
      artRank: 5,
      generationStatus: "READY",
      avatar: "/kumo.webp",
    };
    const database = {
      query: { userData: { findFirst: async () => ({ ...owner, pets: [pet] }) } },
    };
    task = await questsRouter
      .createCaller({ drizzle: database, userId: "owner" } as never)
      .getPetTask({ petId: "pet" });
    expect(task.dispatchBlockMessage).toBeNull();
    const view = mount();
    await view.findByRole("combobox", { name: "Companion contract" });
    fireEvent.click(
      view
        .getAllByRole("button", { name: "Send companion" })
        .find((button) => button.tagName === "BUTTON")!,
    );
    const dialog = await view.findByRole("dialog");
    fireEvent.click(within(dialog).getByRole("button", { name: "Proceed" }));
    await waitFor(() =>
      expect(start).toHaveBeenCalledWith({ petId: "pet", questId: "contract" }),
    );
  });
}

it.each(["confirmed", "interrupted"])(
  "reconciles reserved resources after a %s dispatch",
  async (result) => {
    const lost = result === "interrupted";
    owner.occupation = "GATHERING";
    if (lost) start.mockRejectedValue(new Error("Dispatch interrupted"));
    const stale = [{ questId: "contract" }];
    const current = [{ questId: "unrelated" }];
    queryClient.setQueryData(sitesKey(301), stale);
    const read = vi.fn(async () => current);
    const observed = new QueryObserver(queryClient, {
      queryKey: sitesKey(301),
      queryFn: read,
      staleTime: Infinity,
    });
    const unsubscribe = observed.subscribe(() => {});
    const late = deferred<typeof stale>();
    const pending = queryClient.prefetchQuery({
      queryKey: sitesKey(302),
      queryFn: () => late.promise,
    });
    const editor = getQueryKey(testApi.gathering.pinOptions, { sector: 301 }, "query");
    queryClient.setQueryData(editor, stale);
    try {
      const view = mount(true);
      await view.findByRole("combobox", { name: "Companion for contract" });
      fireEvent.click(
        view
          .getAllByRole("button", { name: "Send companion" })
          .find((b) => b.tagName === "BUTTON")!,
      );
      const dialog = await view.findByRole("dialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Proceed" }));
      if (lost) await view.findByText("Dispatch interrupted");
      else await waitFor(() => expect(updateUser).toHaveBeenCalledTimes(1));
      late.resolve(stale);
      await pending;
      await waitFor(() =>
        expect(queryClient.getQueryData(sitesKey(301))).toEqual(current),
      );
      expect(read).toHaveBeenCalledTimes(1);
      expect(queryClient.getQueryData(sitesKey(302))).toBeUndefined();
      expect(queryClient.getQueryData(editor)).toEqual(stale);
    } finally {
      late.resolve(stale);
      unsubscribe();
    }
  },
);
