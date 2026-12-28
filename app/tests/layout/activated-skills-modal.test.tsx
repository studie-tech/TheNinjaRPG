import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { onlineManager, QueryClient } from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as client from "@/app/_trpc/client";
import { SkillsTab } from "@/layout/StrengthWeaknesses";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

const skillsKey = getQueryKey(testApi.skillTree.getUserSkills, undefined, "query");
const allowanceKey = getQueryKey(testApi.skillTree.getResetInfo, undefined, "query");

let queryClient: QueryClient;
let reputationPoints: number;

beforeEach(() => {
  reputationPoints = 0;
  installBrowserGlobals({ resizeObserver: true });
  queryClient = new QueryClient({
    // Cached reads never expire in the app either.
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
      mutations: { retry: false },
    },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    skillTree: testApi.skillTree,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(
    () =>
      ({
        data: { userId: "me", role: "USER", reputationPoints, staffAccount: false },
        prepareUserUpdate: () => 0,
        updateUser: async () => undefined,
      }) as never,
  );
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const offense = { id: "offense", name: "Path Of Offense", order: 1 };
const utility = { id: "utility", name: "Combat Utility", order: 9 };

const owned = (
  name: string,
  tier: number,
  costSkillPoints: number,
  folder: typeof offense | null,
  activated = true,
) => ({
  id: `owned-${name}`,
  skillId: name,
  activated,
  skill: {
    id: name,
    name,
    tier,
    costSkillPoints,
    image: "https://example.com/skill.png",
    description: `<p>About ${name}</p>`,
    folderId: folder?.id ?? null,
    skillType: activated ? "DEFAULT" : "SPECIAL",
    folder,
    requiredSkillIds: [],
    restrictedSkillIds: [],
    effects: [],
  },
});

const freeReset = { isFree: true, freeResetsUsed: 0, freeResetsRemaining: 1 };
const noFreeReset = { isFree: false, freeResetsUsed: 1, freeResetsRemaining: 0 };

const mount = (
  skills: ReturnType<typeof owned>[],
  {
    hiddenCount = 0,
    hiddenPoints = 0,
    resetResult = {
      success: true,
      message: "Skill points reset!",
      resetInfo: noFreeReset,
    },
    isResponseLost = false,
    canReadSkills = () => true,
    isResetElsewhere = () => false,
    getResetInfo = async () => freeReset,
    resetGate = Promise.resolve(),
    onReset = () => undefined,
  }: {
    hiddenCount?: number;
    hiddenPoints?: number;
    resetResult?: { success: boolean; message: string; resetInfo?: typeof noFreeReset };
    isResponseLost?: boolean;
    canReadSkills?: () => boolean;
    isResetElsewhere?: () => boolean;
    getResetInfo?: () => Promise<typeof freeReset>;
    resetGate?: Promise<void>;
    onReset?: (input: unknown) => void;
  } = {},
) => {
  let isReset = false;
  const trpcClient = fakeTrpcClient(async (path, input) => {
    const active =
      isReset || isResetElsewhere() ? [] : skills.filter((entry) => entry.activated);
    if (path === "skillTree.getResetInfo") return getResetInfo();
    if (path === "skillTree.resetSkillPoints") {
      onReset(input);
      await resetGate;
      isReset = resetResult.success;
      if (isResponseLost) throw new Error("connection lost");
      return resetResult;
    }
    if (path === "skillTree.getAll")
      return { data: skills.map((row) => row.skill), nextCursor: null };
    if (path === "skillTree.getUserSkills") {
      if (!canReadSkills()) throw new Error("offline");
      return {
        skills: isReset || isResetElsewhere() ? [] : skills,
        activatedSkillIds: active.map((entry) => entry.skillId),
        blockedSkillIds: [],
        activatedSkillCount: active.length + hiddenCount,
        usedSkillPoints: active.reduce(
          (total, entry) => total + entry.skill.costSkillPoints,
          hiddenPoints,
        ),
      };
    }
    if (path === "skillTree.getAllFolders") return [offense, utility];
    throw new Error(`Unexpected procedure ${path}`);
  });
  return render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <SkillsTab
        userData={{ rank: "CHUNIN", role: "USER", skillPoints: 30 } as never}
      />
    </TrpcTestProviders>,
  );
};

const openOverview = async (view: ReturnType<typeof mount>, count: number) => {
  const tile = await view.findByRole("button", {
    name: `${count} ${count === 1 ? "Skill" : "Skills"} Activated`,
  });
  tile.focus();
  fireEvent.click(tile);
  return { tile, dialog: await view.findByRole("dialog") };
};

it("lists only activated skills by path and tier with what they do", async () => {
  const lost = owned("Lost Skill", 1, 1, null);
  lost.skill.folderId = "deleted";
  const { dialog } = await openOverview(
    mount([
      owned("Vampire II", 3, 4, utility),
      lost,
      owned("Loose Skill", 1, 1, null),
      owned("Vampire", 1, 1, utility),
      owned("Sleeping Skill", 1, 2, utility, false),
      owned("Basic Offense", 1, 1, offense),
    ]),
    5,
  );
  const overview = within(dialog);
  expect(overview.getByText("5 skills activated · 8 of 30 SP used")).toBeTruthy();
  expect(
    overview.getAllByRole("region").map((group) => ({
      path: within(group).getByRole("heading", { level: 3 }).textContent,
      skills: within(group)
        .getAllByRole("heading", { level: 4 })
        .map((heading) => heading.textContent),
    })),
  ).toEqual([
    { path: "Path Of Offense", skills: ["Basic Offense"] },
    { path: "Combat Utility", skills: ["Vampire", "Vampire II"] },
    { path: "Other skills", skills: ["Loose Skill", "Lost Skill"] },
  ]);
  expect(
    overview.getByText("About Vampire II").closest("[data-reading-text]"),
  ).toBeTruthy();
  expect(overview.queryByText("Sleeping Skill")).toBeNull();
  expect(overview.queryByText(/details are not shown/)).toBeNull();
});

it("accounts for activated skills whose details are hidden", async () => {
  const { dialog } = await openOverview(
    mount([owned("Vampire", 1, 1, utility)], { hiddenCount: 2, hiddenPoints: 5 }),
    3,
  );
  const overview = within(dialog);
  expect(overview.getByText("3 skills activated · 6 of 30 SP used")).toBeTruthy();
  expect(
    overview.getByText(
      "2 activated skills are hidden, so their details are not shown.",
    ),
  ).toBeTruthy();
});

it("offers a retry instead of showing empty totals when skills fail to load", async () => {
  let canRead = false;
  const view = mount([owned("Vampire", 1, 1, utility)], {
    canReadSkills: () => canRead,
  });
  const retry = await view.findByRole("button", { name: "Try again" });
  expect(view.queryByText(/Skills? Activated/)).toBeNull();
  expect(view.queryByText("Available SP")).toBeNull();
  canRead = true;
  fireEvent.click(retry);
  expect(await view.findByRole("button", { name: "1 Skill Activated" })).toBeTruthy();
});

it("explains an empty overview", async () => {
  const { dialog } = await openOverview(mount([]), 0);
  expect(within(dialog).getByText(/You have no activated skills/)).toBeTruthy();
});

it("returns focus to the counter after closing", async () => {
  const view = mount([owned("Vampire", 1, 1, utility)]);
  const { tile, dialog } = await openOverview(view, 1);
  fireEvent.click(within(dialog).getAllByRole("button", { name: "Close" })[0]!);
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  await waitFor(() => expect(document.activeElement).toBe(tile));
});

const confirmReset = async (view: ReturnType<typeof mount>) => {
  fireEvent.click(
    await view.findByRole("button", { name: "Reset Skills (1 free reset left)" }),
  );
  const confirmation = await view.findByRole("dialog", { name: "Confirm Skill Reset" });
  expect(
    within(confirmation).getByText(/removes all special skill unlocks/),
  ).toBeTruthy();
  fireEvent.click(within(confirmation).getByRole("button", { name: "Proceed" }));
};

it("applies the confirmed reset and allowance without rereading skills or price", async () => {
  const canReadSkills = vi.fn(() => true);
  const getResetInfo = vi.fn(async () => freeReset);
  const view = mount(
    [owned("Vampire", 1, 1, utility), owned("Sleeping Skill", 1, 2, utility, false)],
    { canReadSkills, getResetInfo },
  );
  await openOverview(view, 1);
  await view.findByRole("button", { name: /^Reset Skills \(1 free/ });
  expect(view.getByText("1/2 skills")).toBeTruthy();
  canReadSkills.mockClear();
  getResetInfo.mockClear();
  await confirmReset(view);
  expect(await view.findByText(/You have no activated skills/)).toBeTruthy();
  expect(view.getByRole("status").textContent).toBe("Skill points reset!");
  expect(view.queryByRole("button", { name: /^Reset Skills/ })).toBeNull();
  expect(view.getByText("0/1 skills")).toBeTruthy();
  expect(queryClient.getQueryData(skillsKey)).toEqual({
    skills: [],
    activatedSkillIds: [],
    blockedSkillIds: [],
    activatedSkillCount: 0,
    usedSkillPoints: 0,
  });
  expect(queryClient.getQueryData(allowanceKey)).toEqual(noFreeReset);
  expect(canReadSkills).not.toHaveBeenCalled();
  expect(getResetInfo).not.toHaveBeenCalled();

  // The confirmed outcome belongs to this visit only.
  fireEvent.click(
    within(view.getByRole("dialog")).getAllByRole("button", { name: "Close" })[0]!,
  );
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  await openOverview(view, 0);
  expect(view.queryByText("Skill points reset!")).toBeNull();
});

it("keeps the skills, explains a rejected reset and reads the price again", async () => {
  reputationPoints = 30;
  let isFree = true;
  const message = "Your reset allowance or reputation balance changed.";
  const sent: unknown[] = [];
  const view = mount([owned("Vampire", 1, 1, utility)], {
    resetResult: { success: false, message },
    getResetInfo: async () => (isFree ? freeReset : noFreeReset),
    onReset: (input) => {
      sent.push(input);
      isFree = false;
    },
  });
  const { dialog } = await openOverview(view, 1);
  await confirmReset(view);
  expect((await view.findByRole("alert")).textContent).toBe(message);
  // The server refuses to charge for a reset the player confirmed as free.
  expect(sent).toEqual([{ expectFree: true }]);
  expect(within(dialog).getByText("About Vampire")).toBeTruthy();
  expect(
    await view.findByRole("button", { name: "Reset Skills for 30 Reps" }),
  ).toBeTruthy();
});

it("shows that another session already reset the skills after a refusal", async () => {
  let isResetElsewhere = false;
  const view = mount([owned("Vampire", 1, 1, utility)], {
    resetResult: { success: false, message: "Your free reset has already been used." },
    isResetElsewhere: () => isResetElsewhere,
    onReset: () => {
      isResetElsewhere = true;
    },
  });
  await openOverview(view, 1);
  await confirmReset(view);
  expect(await view.findByText(/You have no activated skills/)).toBeTruthy();
  expect(view.queryByRole("button", { name: /^Reset Skills/ })).toBeNull();
});

it("shows a completed reset whose response was lost", async () => {
  const view = mount([owned("Vampire", 1, 1, utility)], { isResponseLost: true });
  await openOverview(view, 1);
  const invalidate = vi.spyOn(queryClient, "invalidateQueries");
  await confirmReset(view);
  expect(await view.findByText(/You have no activated skills/)).toBeTruthy();
  expect(view.queryByRole("button", { name: /^Reset Skills/ })).toBeNull();
  // The profile owns the reputation and modifiers the lost response would have patched.
  expect(
    invalidate.mock.calls.map(([filters]) => filters?.queryKey?.[0]),
  ).toContainEqual(["profile", "getUser"]);
});

it("focuses Close on opening and Reset Skills after cancelling confirmation", async () => {
  const view = mount([owned("Vampire", 1, 1, utility)]);
  await openOverview(view, 1);
  const reset = await view.findByRole("button", { name: /^Reset Skills/ });
  expect(document.activeElement?.textContent).toBe("Close");
  fireEvent.click(reset);
  const confirmation = await view.findByRole("dialog", { name: "Confirm Skill Reset" });
  fireEvent.keyDown(confirmation, { key: "Escape" });
  await waitFor(() => expect(document.activeElement === reset).toBe(true));
});

it("reads the price again on every visit", async () => {
  reputationPoints = 30;
  let isFree = true;
  const view = mount([owned("Vampire", 1, 1, utility)], {
    getResetInfo: async () => (isFree ? freeReset : noFreeReset),
  });
  const { dialog } = await openOverview(view, 1);
  await view.findByRole("button", { name: /^Reset Skills \(1 free/ });
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  // Another device spends the free reset in the meantime.
  isFree = false;
  await openOverview(view, 1);
  expect(view.queryByRole("button", { name: /free/ })).toBeNull();
  expect(
    await view.findByRole("button", { name: "Reset Skills for 30 Reps" }),
  ).toBeTruthy();
});

it("stays open and accepts no second reset while one is pending", async () => {
  const { promise: resetGate, resolve: finish } = deferred();
  const onReset = vi.fn();
  const view = mount([owned("Vampire", 1, 1, utility)], { resetGate, onReset });
  const { dialog } = await openOverview(view, 1);
  await confirmReset(view);
  await waitFor(() => expect(dialog.getAttribute("aria-busy")).toBe("true"));
  await waitFor(() => expect(view.getAllByRole("dialog")).toHaveLength(1));
  fireEvent.keyDown(dialog, { key: "Escape" });
  for (const button of within(dialog).getAllByRole("button"))
    expect(button).toHaveProperty("disabled", true);
  expect(view.getByRole("dialog")).toBe(dialog);
  finish();
  expect(await view.findByText(/You have no activated skills/)).toBeTruthy();
  const close = within(dialog).getByText("Close", { selector: "button" });
  await waitFor(() => expect(document.activeElement === close).toBe(true));
  expect(onReset).toHaveBeenCalledTimes(1);
});

it("requires a fresh confirmation if a free reset becomes paid on focus", async () => {
  reputationPoints = 30;
  let isFree = true;
  const view = mount([owned("Vampire", 1, 1, utility)], {
    getResetInfo: async () => (isFree ? freeReset : noFreeReset),
  });
  await openOverview(view, 1);
  fireEvent.click(await view.findByRole("button", { name: /^Reset Skills \(1 free/ }));
  const free = await view.findByRole("dialog", { name: "Confirm Skill Reset" });
  expect(
    within(free).getByText(/free monthly reset shared with Bloodright/),
  ).toBeTruthy();

  isFree = false;
  queryClient.getQueryCache().onFocus();
  await waitFor(() => expect(free.isConnected).toBe(false));
  fireEvent.click(
    await view.findByRole("button", { name: "Reset Skills for 30 Reps" }),
  );
  const confirmation = await view.findByRole("dialog", { name: "Confirm Skill Reset" });
  expect(within(confirmation).getByText(/for 30 reputation points/)).toBeTruthy();
});

for (const read of ["skills", "price"])
  it(`dismisses the reset confirmation if the ${read} refetch fails on focus`, async () => {
    let isOffline = false;
    const view = mount([owned("Vampire", 1, 1, utility)], {
      canReadSkills: () => !isOffline || read !== "skills",
      getResetInfo: async () => {
        if (isOffline && read === "price") throw new Error("offline");
        return freeReset;
      },
    });
    await openOverview(view, 1);
    const reset = { name: /^Reset Skills \(1 free/ };
    fireEvent.click(await view.findByRole("button", reset));
    const confirmation = await view.findByRole("dialog", {
      name: "Confirm Skill Reset",
    });

    isOffline = true;
    queryClient.getQueryCache().onFocus();
    await waitFor(() => expect(confirmation.isConnected).toBe(false));
    const retry = await view.findByRole("button", { name: "Try again" });
    isOffline = false;
    fireEvent.click(retry);
    expect(await view.findByRole("button", reset)).toHaveProperty("disabled", false);
  });

it("blocks a paid reset the player cannot afford", async () => {
  reputationPoints = 11;
  const view = mount([owned("Vampire", 1, 1, utility)], {
    getResetInfo: async () => noFreeReset,
  });
  await openOverview(view, 1);
  const button = await view.findByRole("button", {
    name: "Need 19 More Reps to Reset",
  });
  expect(button).toHaveProperty("disabled", true);
});

it("offers no reset until its price has loaded, with a retry on failure", async () => {
  reputationPoints = 30;
  let isBroken = true;
  const view = mount([owned("Vampire", 1, 1, utility)], {
    getResetInfo: async () => {
      if (isBroken) throw new Error("offline");
      return freeReset;
    },
  });
  await openOverview(view, 1);
  expect(
    await view.findByText("Unable to load your skills and reset price."),
  ).toBeTruthy();
  expect(view.getByRole("button", { name: "Reset Skills" })).toHaveProperty(
    "disabled",
    true,
  );
  isBroken = false;
  fireEvent.click(view.getByRole("button", { name: /retry|try again/i }));
  const button = await view.findByRole("button", {
    name: /^Reset Skills \(1 free/,
  });
  expect(button).toHaveProperty("disabled", false);
});

for (const isResponseLost of [false, true])
  it(`blocks another reset when recovery fails after a ${isResponseLost ? "lost response" : "skill revision change"}`, async () => {
    let canRead = true;
    const view = mount([owned("Vampire", 1, 1, utility)], {
      isResponseLost,
      canReadSkills: () => canRead,
      onReset: () => {
        if (!isResponseLost)
          queryClient.setQueryData(skillsKey, queryClient.getQueryData(skillsKey));
        canRead = false;
      },
    });
    await openOverview(view, 1);
    await confirmReset(view);
    const retry = await view.findByRole("button", { name: "Try again" });
    // The unread skills are still listed, so the overview must not sell another reset.
    expect(view.getByText("About Vampire")).toBeTruthy();
    expect(view.getByRole("button", { name: "Reset Skills" })).toHaveProperty(
      "disabled",
      true,
    );
    canRead = true;
    fireEvent.click(retry);
    expect(await view.findByText(/You have no activated skills/)).toBeTruthy();
  });

it("lets the player close after an offline reset and never retries it on reconnect", async () => {
  const onReset = vi.fn(() => {
    throw new Error("offline");
  });
  const view = mount([owned("Vampire", 1, 1, utility)], { onReset });
  const { dialog } = await openOverview(view, 1);
  await view.findByRole("button", { name: /^Reset Skills \(1 free/ });
  onlineManager.setOnline(false);
  await confirmReset(view);
  await waitFor(() => expect(onReset).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(dialog.getAttribute("aria-busy")).toBe("false"));
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());

  onlineManager.setOnline(true);
  await openOverview(view, 1);
  await view.findByRole("button", { name: /^Reset Skills \(1 free/ });
  expect(onReset).toHaveBeenCalledTimes(1);
});

it("offers no reset at a cached price while offline", async () => {
  const view = mount([owned("Vampire", 1, 1, utility)]);
  const { dialog } = await openOverview(view, 1);
  await view.findByRole("button", { name: /^Reset Skills \(1 free/ });
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  onlineManager.setOnline(false);
  await openOverview(view, 1);
  expect(view.queryByRole("button", { name: /^Reset Skills/ })).toBeNull();
  expect(
    await view.findByRole("button", { name: "Reconnect to reset skills" }),
  ).toHaveProperty("disabled", true);
  onlineManager.setOnline(true);
  expect(
    await view.findByRole("button", { name: /^Reset Skills \(1 free/ }),
  ).toHaveProperty("disabled", false);
});

it("reads the skills again on every visit", async () => {
  let isElsewhere = false;
  const view = mount([owned("Vampire", 1, 1, utility)], {
    isResetElsewhere: () => isElsewhere,
  });
  const { dialog } = await openOverview(view, 1);
  await view.findByRole("button", { name: /^Reset Skills \(1 free/ });
  fireEvent.keyDown(dialog, { key: "Escape" });
  await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
  // Another device resets in the meantime, leaving nothing here to pay for.
  isElsewhere = true;
  await openOverview(view, 1);
  expect(view.queryByRole("button", { name: /^Reset Skills/ })).toBeNull();
  expect(await view.findByText(/You have no activated skills/)).toBeTruthy();
  expect(view.getByText("0/1 skills")).toBeTruthy();
});
