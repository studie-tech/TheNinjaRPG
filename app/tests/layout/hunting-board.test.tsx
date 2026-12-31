import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, within } from "@testing-library/react";
import * as navigation from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { HUNTING_REQUIRED_EXP } from "@/drizzle/constants";
import * as combatEntry from "@/hooks/combatEntry";
import * as ContentBox from "@/layout/ContentBox";
import { HuntingArrival } from "@/layout/HuntingArrival";
import { HuntingBoard } from "@/layout/HuntingBoard";
import * as Modal from "@/layout/Modal";
import { AUTO_WAKE_MESSAGE, actionStatusMessage } from "@/libs/actionReadiness";
import { huntingVictoryReceipt } from "@/libs/hunting/contracts";
import { quarry } from "@/libs/hunting/quarry";
import * as toast from "@/libs/toast";
import { optimisticGlobalTravelStart } from "@/libs/travel";
import { pushToCombat } from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import type { HuntingContract, HuntingReceipt } from "@/validators/hunting";
import type { UserDeltaResponse } from "@/validators/userCache";
import {
  huntingBattleState,
  huntingContract,
  huntingHabitatContent,
} from "../setup/hunting";
import { mockUserContextValue } from "../setup/userContext";

const now = new Date();
const victory = huntingVictoryReceipt(
  huntingBattleState(),
  "hunt",
  "Won",
  now,
  () => 1,
);
const session = {
  content: huntingHabitatContent(),
  id: "session",
  habitatId: "forest",
  contractId: "contract",
  sector: 1,
  readyAt: null,
  battleId: null,
  version: 0,
};
let user: {
  userId: string;
  occupation: string;
  sector: number;
  status: string;
  huntingExperience?: number;
  hasAdventure?: boolean;
  tutorialOn?: boolean;
};
let currentSession: typeof session | null;
let boardSession: (typeof session & { lastResult?: HuntingReceipt }) | null;
let materialArt: RouterOutputs["hunting"]["getBoard"]["materialArt"];
let boardProgress: { contractId: string; used: number; cooldownUntil: Date | null }[];
let respond: (result: UserDeltaResponse) => Promise<void>;
const updateUser = vi.fn(async () => undefined);

beforeEach(() => {
  vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
    prepareCombatEntry: vi.fn(),
    loadBattle: vi.fn(),
  });
  vi.spyOn(UserContext, "useUserDataSelector").mockImplementation((select) => {
    const info = UserContext.useRequiredUserData();
    return { ...info, data: info.data ? select(info.data) : undefined } as never;
  });
});

beforeEach(() => {
  window.sessionStorage.removeItem("huntingArrival:hunter");
  window.sessionStorage.removeItem("huntingArrival:another-hunter");
  user = { userId: "hunter", occupation: "HUNTER", sector: 2, status: "AWAKE" };
  currentSession = null;
  boardSession = null;
  boardProgress = [];
  materialArt = {};
  const board = {
    user: { ...user, huntingExperience: 123 },
    session: null,
    progress: [],
    serverTime: now,
    habitats: [
      { id: "forest", content: huntingHabitatContent() },
      {
        id: "desert",
        content: {
          ...huntingHabitatContent(),
          name: "Desert",
          contracts: [
            {
              ...huntingContract(),
              id: "lizard",
              name: "Lizard hunt",
              aiId: "lizard",
              rank: "C RANK",
              rewards: [{ itemId: "scales", quantity: 1, chance: 100 }],
            },
          ],
        },
      },
    ],
    creatures: [
      { userId: "enemy", username: "Boar", level: 10 },
      { userId: "lizard", username: "Lizard", level: 20 },
    ],
    materials: [
      { id: "hide", name: "Boar hide" },
      { id: "scales", name: "Lizard scales" },
    ],
  };
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    hunting: {
      getBoard: {
        useQuery: () => ({
          data: {
            ...board,
            user: { ...board.user, ...user },
            session: boardSession,
            materialArt,
            progress: boardProgress,
          },
          isLoading: false,
        }),
      },
      getSession: {
        useQuery: () => ({
          data: currentSession
            ? { session: currentSession, contract: huntingContract() }
            : null,
        }),
      },
      accept: {
        useMutation: (options: {
          onSuccess: (
            result: UserDeltaResponse,
            variables: unknown,
            revision: number | undefined,
          ) => Promise<void>;
        }) => {
          const [isPending, setPending] = useState(false);
          respond = async (result) => {
            await options.onSuccess(result, undefined, 7);
            setPending(false);
          };
          return { isPending, mutate: () => setPending(true) };
        },
      },
      sessionAction: { useMutation: () => ({}) },
      start: { useMutation: () => ({}) },
    },
  });
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  updateUser.mockClear();
  // Count this test's feedback independently of Bun's retained module mocks.
  vi.spyOn(toast, "showMutationToast")
    .mockImplementation(() => undefined)
    .mockClear();
  mockUserContextValue(() => ({ data: user, updateUser }));
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children }: { children: ReactNode }) => <div>{children}</div>,
  );
  vi.spyOn(Modal, "default").mockImplementation(
    ({
      isOpen,
      children,
      setIsOpen,
    }: {
      isOpen: boolean;
      children: ReactNode;
      setIsOpen: (open: boolean) => void;
    }) =>
      isOpen ? (
        <div role="dialog">
          <button onClick={() => setIsOpen(false)}>Dismiss</button>
          {children}
        </div>
      ) : null,
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("shows native signs and directions without reserving or replacing a hunt", () => {
  user.tutorialOn = false;
  const native = quarry[0];
  const contract: HuntingContract = {
    ...huntingContract(),
    id: native.contractId,
    aiId: native.aiId,
    sectors: [native.sector],
  };
  const habitat = {
    id: "native",
    content: {
      ...huntingHabitatContent(),
      sectors: [native.sector, quarry[1].sector],
      contracts: [contract],
    },
  };
  Object.assign(client.api.hunting.getBoard, {
    useQuery: () => ({
      data: {
        user: { ...user, huntingExperience: 123 },
        session: boardSession,
        progress: boardProgress,
        serverTime: now,
        habitats: [habitat],
        creatures: [{ userId: native.aiId, username: "Rust Ferret", level: 10 }],
        materials: [],
      },
    }),
  });
  const board = render(<HuntingBoard />);
  expect(board.getByText(native.sign)).toBeDefined();
  expect(
    board
      .getByRole("link", { name: `Go to sector ${native.sector}` })
      .getAttribute("href"),
  ).toBe(`/travel?sector=${native.sector}`);
  expect(board.getByText("Accept contract").closest("details")).not.toBeNull();
  expect(board.getByText(/several trails/)).toBeDefined();
  const checkContractOnly = () => {
    board.rerender(<HuntingBoard />);
    expect(board.queryByText(native.sign)).toBeNull();
    expect(board.queryByText(/several trails/)).toBeNull();
    expect(board.getByText("Accept contract").closest("details")).toBeNull();
  };
  user.tutorialOn = true;
  checkContractOnly();
  user.tutorialOn = false;
  contract.tracking = { sign: "A branch snaps", behavior: "guard" };
  checkContractOnly();
  contract.tracking = undefined;
  contract.sectors.push(quarry[1].sector);
  checkContractOnly();
  contract.sectors.pop();
  habitat.content.sectors = [];
  checkContractOnly();
  habitat.content.sectors = [native.sector];
  user.sector = native.sector;
  board.rerender(<HuntingBoard />);
  expect(board.getByRole("link", { name: "Find tracks" }).getAttribute("href")).toBe(
    "/travel",
  );
  boardProgress = [
    {
      contractId: contract.id,
      used: contract.hunts,
      cooldownUntil: new Date(Date.now() + 60000),
    },
  ];
  board.rerender(<HuntingBoard />);
  expect(board.queryByText(native.sign)).toBeNull();
  boardProgress = [];
  boardSession = session;
  board.rerender(<HuntingBoard />);
  expect(board.queryByText(native.sign)).toBeNull();
  expect(board.getByText("Switch contract")).toBeDefined();
});

it("shows the exact XP still needed even one hunt below a promotion", () => {
  user.huntingExperience = HUNTING_REQUIRED_EXP["A RANK"] - 70;
  const view = render(<HuntingBoard />);
  expect(view.getByText("B RANK", { selector: "strong" })).toBeTruthy();
  expect(view.getByText(/70 XP to A RANK/)).toBeTruthy();
  user.huntingExperience = HUNTING_REQUIRED_EXP["S RANK"];
  view.rerender(<HuntingBoard />);
  expect(view.getByText(/Maximum rank reached/)).toBeTruthy();
  expect(view.queryByText(/XP to/)).toBeNull();
});

it("keeps a new rank on the battle result when the board still has an older receipt", () => {
  const victory = {
    battleId: "current",
    outcome: "Won" as const,
    contractName: "Latest hunt",
    experience: 70,
    totalExperience: HUNTING_REQUIRED_EXP["C RANK"],
    remaining: 9,
    cooldownUntil: null,
    materials: [],
  };
  const lastResult = {
    ...victory,
    battleId: "earlier",
    contractName: "Earlier hunt",
    totalExperience: victory.totalExperience - victory.experience,
  };
  boardSession = { ...session, lastResult };
  const view = render(<HuntingBoard victory={victory} />);
  expect(view.getByText("Victory Settled · Latest hunt")).toBeTruthy();
  expect(view.getByText("C RANK", { selector: "strong" })).toBeTruthy();
  expect(view.getAllByText(/Profile → Achievements/)).toHaveLength(1);
  view.rerender(<HuntingBoard />);
  expect(view.getByText("Victory Settled · Earlier hunt")).toBeTruthy();
  expect(view.queryByText(/Profile → Achievements/)).toBeNull();
});

it.each([false, true])(
  "offers one hospital shortcut after rejection with active session: %s",
  async (hasSession) => {
    user.status = "HOSPITALIZED";
    user.huntingExperience = 999999;
    boardSession = hasSession ? session : null;
    const view = render(<HuntingBoard />);
    fireEvent.click(
      view.getAllByRole("button", { name: /Accept contract|Switch contract/i })[0]!,
    );
    await act(() =>
      respond({ success: false, message: actionStatusMessage("HOSPITALIZED") }),
    );
    expect(view.getByText(actionStatusMessage("HOSPITALIZED"))).toBeTruthy();
    expect(
      view
        .getAllByRole("link")
        .filter((link) => link.getAttribute("href") === "/hospital"),
    ).toHaveLength(1);
    expect(
      (
        view.getAllByRole("button", {
          name: /Accept contract|Switch contract/i,
        })[0] as HTMLButtonElement
      ).disabled,
    ).toBe(false);
    expect(updateUser).not.toHaveBeenCalled();
    expect(toast.showMutationToast).not.toHaveBeenCalled();
  },
);

it("keeps ordinary hunting rejections inline and retains a merged recovery notice once", async () => {
  const view = render(<HuntingBoard />);
  fireEvent.click(view.getAllByRole("button", { name: "Accept contract" })[0]!);
  await act(() => respond({ success: false, message: "Not enough experience" }));
  expect(view.getByRole("status").textContent).toBe("Not enough experience");
  expect(view.queryByRole("link", { name: "Go to hospital" })).toBeNull();
  expect(updateUser).not.toHaveBeenCalled();
  expect(toast.showMutationToast).not.toHaveBeenCalled();
  fireEvent.click(view.getAllByRole("button", { name: "Accept contract" })[0]!);
  await act(() =>
    respond({
      success: false,
      message: `Not enough experience ${AUTO_WAKE_MESSAGE}`,
      actionNotice: AUTO_WAKE_MESSAGE,
    }),
  );
  expect(view.getByRole("status").textContent).toBe(
    `Not enough experience ${AUTO_WAKE_MESSAGE}`,
  );
  expect(view.queryByRole("link", { name: "Go to hospital" })).toBeNull();
  expect(
    (view.getAllByRole("button", { name: "Accept contract" })[0] as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  expect(updateUser).toHaveBeenCalledWith(
    expect.objectContaining({ actionNotice: AUTO_WAKE_MESSAGE }),
    { revision: 7, refetch: false },
  );
  expect(toast.showMutationToast).toHaveBeenCalledTimes(1);
});

it("enters a started hunt once when the battle event already navigated", async () => {
  let options!: {
    onSuccess: (result: object, input: undefined, revision: number) => Promise<void>;
  };
  const invalidate = async () => undefined;
  Object.assign(client.api, {
    useUtils: () => ({
      hunting: { getBoard: { invalidate }, getSession: { invalidate } },
      combat: { getBattle: { invalidate } },
    }),
  });
  Object.assign(client.api.hunting.start, {
    useMutation: (mutationOptions: typeof options) => {
      options = mutationOptions;
      return {};
    },
  });
  render(<HuntingBoard />);
  const router = navigation.useRouter();
  pushToCombat(router, "hunt-battle");
  await options.onSuccess(
    { success: true, message: "Started", battleId: "hunt-battle" },
    undefined,
    1,
  );
  expect(router.push).toHaveBeenCalledTimes(1);
});

it.each([false, true])(
  "enters combat without waiting for the board refresh, embedded: %s",
  async (isEmbedded) => {
    let options!: {
      onSuccess: (result: object, input: undefined, revision: number) => Promise<void>;
    };
    let finishRefresh!: () => void;
    const refreshing = new Promise<void>((resolve) => {
      finishRefresh = resolve;
    });
    const invalidate = vi.fn(() => refreshing);
    const invalidateBattle = vi.fn(async () => undefined);
    const loadBattle = vi.fn();
    vi.spyOn(combatEntry, "useCombatEntry").mockReturnValue({
      prepareCombatEntry: vi.fn(),
      loadBattle,
    });
    Object.assign(client.api, {
      useUtils: () => ({
        hunting: { getBoard: { invalidate }, getSession: { invalidate } },
        combat: { getBattle: { invalidate: invalidateBattle } },
      }),
    });
    Object.assign(client.api.hunting.start, {
      useMutation: (mutationOptions: typeof options) => {
        options = mutationOptions;
        return {};
      },
    });
    const onStarted = isEmbedded ? vi.fn() : undefined;
    render(<HuntingBoard onStarted={onStarted} />);
    await act(async () => {
      const started = options.onSuccess(
        { success: true, message: "Started", battleId: "next-hunt-battle" },
        undefined,
        1,
      );
      // onSuccess is paused at the profile update before the refreshes begin.
      if (isEmbedded) {
        expect(loadBattle).not.toHaveBeenCalled();
        expect(onStarted).toHaveBeenCalledTimes(1);
      } else {
        expect(loadBattle).toHaveBeenCalledWith("next-hunt-battle", undefined);
      }
      await Promise.resolve();
      expect(invalidate).toHaveBeenCalledTimes(2);
      expect(invalidateBattle).toHaveBeenCalledTimes(isEmbedded ? 1 : 0);
      // Navigation does not wait for the page being left; its reads refetch on return.
      // The embedded page shows the board, so it refetches it in place.
      expect(navigation.useRouter().push).toHaveBeenCalledTimes(isEmbedded ? 0 : 1);
      expect(invalidate).toHaveBeenCalledWith(
        ...(isEmbedded ? [] : [undefined, { refetchType: "none" }]),
      );
      finishRefresh();
      await started;
    });
    expect(navigation.useRouter().push).toHaveBeenCalledTimes(isEmbedded ? 0 : 1);
  },
);

it("hides nonmatching habitats and combines rank, creature and material filters", () => {
  const view = render(<HuntingBoard />);
  expect(view.getByRole("heading", { name: "Forest" })).toBeTruthy();
  expect(view.getByRole("heading", { name: "Desert" })).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "C RANK" }));
  expect(view.queryByRole("heading", { name: "Forest" })).toBeNull();
  expect(view.getByRole("heading", { name: "Lizard hunt" })).toBeTruthy();
  fireEvent.change(view.getByLabelText("Material filter"), {
    target: { value: "  SCALES  " },
  });
  expect(view.getByRole("heading", { name: "Desert" })).toBeTruthy();
  fireEvent.change(view.getByLabelText("Creature filter"), {
    target: { value: "boar" },
  });
  expect(view.queryByRole("heading", { name: "Desert" })).toBeNull();
  expect(view.getAllByText("No contracts match these filters.")).toHaveLength(1);
  fireEvent.click(view.getByRole("button", { name: "All ranks" }));
  fireEvent.change(view.getByLabelText("Material filter"), { target: { value: "" } });
  expect(view.getByRole("heading", { name: "Forest" })).toBeTruthy();
  expect(view.queryByRole("heading", { name: "Desert" })).toBeNull();
});

it.each([
  { action: "finishing", lastResult: { ...victory } },
  { action: "switching", lastResult: { ...victory } },
  { action: "switching before the result loads", lastResult: undefined },
])("keeps the combat receipt's artwork after $action", ({ action, lastResult }) => {
  boardSession = { ...session, lastResult };
  materialArt = { hide: { image: "/hide.webp", rarity: "EPIC" } };
  const view = render(<HuntingBoard victory={victory} />);
  const hide = () => view.getByRole("listitem").querySelector('img[src*="hide.webp"]');
  expect(hide()).toBeTruthy();

  boardSession =
    action === "finishing"
      ? null
      : { ...session, id: "replacement", contractId: "lizard" };
  materialArt =
    action === "finishing" ? {} : { scales: { image: "/scales.webp", rarity: "RARE" } };
  view.rerender(<HuntingBoard victory={victory} />);
  expect(view.getByRole("listitem").textContent).toContain("Boar hide ×2");
  expect(hide()).toBeTruthy();

  view.rerender(<HuntingBoard victory={{ ...victory, battleId: "next" }} />);
  expect(view.getByRole("listitem").querySelector("img")).toBeNull();
});

it("honors art removed from a live receipt even after the session ends", () => {
  boardSession = { ...session, lastResult: victory };
  materialArt = { hide: { image: "/hide.webp", rarity: "EPIC" } };
  const view = render(<HuntingBoard victory={victory} />);
  materialArt = {};
  view.rerender(<HuntingBoard victory={victory} />);
  expect(view.getByRole("listitem").querySelector("img")).toBeNull();
  boardSession = null;
  view.rerender(<HuntingBoard victory={victory} />);
  expect(view.getByRole("listitem").querySelector("img")).toBeNull();
});

it("renders accepted terms independently of the updated contract board", () => {
  boardSession = {
    ...session,
    content: {
      ...huntingHabitatContent(),
      name: "Accepted forest",
      contracts: [
        {
          ...huntingContract(),
          name: "Original boar",
          hunts: 7,
          preparationSeconds: 15,
          experience: 80,
          cooldownSeconds: 120,
          aiId: "lizard",
          rank: "C RANK",
          rewards: [{ itemId: "scales", quantity: 3, chance: 100 }],
        },
      ],
    },
  };
  boardProgress = [{ contractId: "contract", used: 1, cooldownUntil: null }];
  user.sector = 1;
  const view = render(<HuntingBoard />);
  expect(view.getAllByRole("heading", { name: "Original boar" })).toHaveLength(2);
  expect(view.getByText("6 / 7 successful hunts remaining")).toBeTruthy();
  expect(view.getByRole("button", { name: "Prepare (15s)" })).toBeTruthy();
  const activeRow = within(
    view.getByRole("button", { name: "Active contract" }).closest("article")!,
  );
  expect(activeRow.getByText("Guaranteed: 3× Lizard scales")).toBeTruthy();
  expect(activeRow.getByText("Lizard · Level 20 · C RANK · Easy")).toBeTruthy();
  expect(activeRow.getByText("+80 hunting experience · 15s preparation")).toBeTruthy();
  expect(
    activeRow.getByText("6 / 7 hunts · Cooldown after final victory: 120s"),
  ).toBeTruthy();
  expect(view.getByRole("heading", { name: "Lizard hunt" })).toBeTruthy();

  fireEvent.click(view.getByRole("button", { name: "C RANK" }));
  fireEvent.change(view.getByLabelText("Creature filter"), {
    target: { value: "original boar" },
  });
  fireEvent.change(view.getByLabelText("Material filter"), {
    target: { value: "scales" },
  });
  expect(view.getByRole("button", { name: "Active contract" })).toBeTruthy();

  fireEvent.click(view.getByRole("button", { name: "All ranks" }));
  fireEvent.change(view.getByLabelText("Creature filter"), { target: { value: "" } });
  fireEvent.change(view.getByLabelText("Material filter"), { target: { value: "" } });
  boardSession = null;
  view.rerender(<HuntingBoard />);
  expect(view.queryByRole("heading", { name: "Original boar" })).toBeNull();
  expect(view.getByRole("heading", { name: "Forest boar" })).toBeTruthy();
  expect(view.getAllByRole("button", { name: "Accept contract" })).toHaveLength(2);
  boardSession = session;
  view.rerender(<HuntingBoard />);
  const acceptedRow = within(
    view.getByRole("button", { name: "Active contract" }).closest("article")!,
  );
  expect(acceptedRow.getByText("Guaranteed: 2× Boar hide")).toBeTruthy();
  expect(
    acceptedRow.getByText("+50 hunting experience · 10s preparation"),
  ).toBeTruthy();
  expect(
    acceptedRow.getByText("2 / 3 hunts · Cooldown after final victory: 60s"),
  ).toBeTruthy();
});

it("opens on arrival, stays dismissed across refreshes, and reopens on the next arrival", () => {
  currentSession = session;
  const view = render(<HuntingArrival />);
  expect(view.queryByRole("dialog")).toBeNull();
  user = { ...user, sector: 1 };
  view.rerender(<HuntingArrival />);
  expect(view.getByRole("dialog")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
  view.rerender(<HuntingArrival />);
  expect(view.queryByRole("dialog")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Open hunting contract" }));
  expect(view.getByRole("dialog")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
  user = { ...user, sector: 2 };
  view.rerender(<HuntingArrival />);
  user = { ...user, sector: 1, status: "TRAVEL" };
  view.rerender(<HuntingArrival />);
  expect(view.queryByRole("dialog")).toBeNull();
  user = { ...user, status: "AWAKE" };
  view.rerender(<HuntingArrival />);
  expect(view.getByRole("dialog")).toBeTruthy();
  currentSession = null;
  view.rerender(<HuntingArrival />);
  expect(view.queryByRole("dialog")).toBeNull();
});

it("preserves dismissal across remounts, loading and same-sector combat", () => {
  currentSession = session;
  user = { ...user, sector: 1 };
  const first = render(<HuntingArrival />);
  fireEvent.click(first.getByRole("button", { name: "Dismiss" }));
  first.unmount();
  currentSession = null;
  const view = render(<HuntingArrival />);
  currentSession = session;
  view.rerender(<HuntingArrival />);
  expect(view.queryByRole("dialog")).toBeNull();
  user = { ...user, status: "BATTLE" };
  view.rerender(<HuntingArrival />);
  user = { ...user, status: "AWAKE" };
  view.rerender(<HuntingArrival />);
  expect(view.queryByRole("dialog")).toBeNull();
  user = { ...user, userId: "another-hunter" };
  view.rerender(<HuntingArrival />);
  expect(view.getByRole("dialog")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
  user = { ...user, userId: "hunter" };
  view.rerender(<HuntingArrival />);
  expect(view.queryByRole("dialog")).toBeNull();
});

it.each([
  { outcome: "is rejected", travelSeconds: 12, isLoading: false },
  { outcome: "fails with a network error", travelSeconds: 0, isLoading: true },
])(
  "preserves dismissal when optimistic travel $outcome",
  ({ travelSeconds, isLoading }) => {
    currentSession = session;
    user = { ...user, sector: session.sector };
    const view = render(<HuntingArrival />);
    fireEvent.click(view.getByRole("button", { name: "Dismiss" }));
    const savedDismissal = window.sessionStorage.getItem("huntingArrival:hunter");

    // startGlobalMove retains the sector until admission succeeds. Both rejection
    // and onError restore the previous status without changing the sector.
    const previousStatus = user.status;
    if (isLoading) currentSession = null;
    user = { ...user, ...optimisticGlobalTravelStart(travelSeconds) };
    view.rerender(<HuntingArrival />);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(window.sessionStorage.getItem("huntingArrival:hunter")).toBe(savedDismissal);
    user = { ...user, status: previousStatus };
    view.rerender(<HuntingArrival />);
    currentSession = session;
    view.rerender(<HuntingArrival />);
    expect(view.queryByRole("dialog")).toBeNull();
    view.unmount();
    expect(render(<HuntingArrival />).queryByRole("dialog")).toBeNull();
  },
);

it.each([0, 12])(
  "resets dismissal on confirmed departure with a %i-second trip while the session loads",
  (travelSeconds) => {
    currentSession = session;
    user = { ...user, sector: session.sector };
    const first = render(<HuntingArrival />);
    fireEvent.click(first.getByRole("button", { name: "Dismiss" }));
    first.unmount();
    currentSession = null;
    const departing = render(<HuntingArrival />);
    user = { ...user, ...optimisticGlobalTravelStart(travelSeconds) };
    departing.rerender(<HuntingArrival />);
    // Successful admission supplies the destination sector before travel finishes.
    user = { ...user, sector: 2 };
    departing.rerender(<HuntingArrival />);
    expect(window.sessionStorage.getItem("huntingArrival:hunter")).toBe("");
    departing.unmount();
    const view = render(<HuntingArrival />);
    user = { ...user, sector: session.sector };
    view.rerender(<HuntingArrival />);
    user = { ...user, status: "AWAKE" };
    view.rerender(<HuntingArrival />);
    currentSession = session;
    view.rerender(<HuntingArrival />);
    expect(view.getByRole("dialog")).toBeTruthy();
  },
);

it("mounts the adventure listing only while the board has a published story", () => {
  const load = vi.fn(() => <p>Hunting adventures</p>);
  const Stories = () => load();
  const board = () => <HuntingBoard adventures={<Stories />} />;
  const view = render(board());
  expect(load).not.toHaveBeenCalled();
  user.hasAdventure = true;
  view.rerender(board());
  expect(view.getByText("Hunting adventures")).toBeTruthy();
  user.hasAdventure = false;
  view.rerender(board());
  expect(view.queryByText("Hunting adventures")).toBeNull();
});

it("keeps a physical encounter on its map without replacing legacy arrival controls", () => {
  user.sector = session.sector;
  const content = { ...session.content, fieldHunt: true };
  currentSession = boardSession = { ...session, content };
  const view = render(
    <>
      <HuntingArrival />
      <HuntingBoard />
    </>,
  );
  expect(view.queryByRole("dialog")).toBeNull();
  expect(view.queryByRole("button", { name: /^Prepare/ })).toBeNull();
  expect(view.getByRole("link", { name: "Find tracks" }).getAttribute("href")).toBe(
    "/travel",
  );
  expect(view.getByRole("button", { name: "Finish Hunting" })).toBeTruthy();
});
