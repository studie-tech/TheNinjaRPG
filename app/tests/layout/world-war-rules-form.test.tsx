import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as useSize from "@radix-ui/react-use-size";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { WorldWarAdminControls, WorldWarRulesForm } from "@/layout/WorldWarRulesForm";
import * as toast from "@/libs/toast";
import { defaultWorldWarRules, type WorldWarRules } from "@/validators/war";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { deferred } from "../setup/deferred";
import { stopClocks, waitOutSecondPress } from "../setup/secondPress";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";
import { controllableMutation } from "./helpers/warUi";

let rules: WorldWarRules | undefined;
let isPending: boolean;
let viewerRole: string;
let viewerVillageId: string;
let profileWarId: string | undefined;
let previewData: {
  activeWorldWarId: string | null;
  activeWarCount: number;
  eligibleVillages: { id: string; name: string; type: string; sector: number }[];
  shrinesPerSide: number;
  temporaryShrineCount: number;
  rules: WorldWarRules;
} | null;
const save = vi.fn();
const refetch = vi.fn();
let previewStatus: "idle" | "fetching" | "paused";
let previewFailed: boolean;
const refetchPreview = vi.fn(() => {
  previewStatus = "fetching";
});
const triggerWorldWar = controllableMutation<{ success: boolean; message: string }>();
const triggerMutate = triggerWorldWar.mutate;
const refreshUser = vi.fn(async () => true);
const invalidateActive = vi.fn();
const adminEndWar = controllableMutation<{ success: boolean; message: string }>();
const invalidatePreview = vi.fn();
const invalidateCamps = vi.fn();
const invalidateCyphers = vi.fn();
let onSaveSuccess: (
  result: { success: boolean; message: string },
  values: WorldWarRules,
) => void;

beforeEach(() => {
  installBrowserGlobals();
  rules = undefined;
  isPending = true;
  viewerRole = "OWNER";
  viewerVillageId = "horizon";
  profileWarId = undefined;
  previewStatus = "idle";
  previewFailed = false;
  previewData = {
    activeWorldWarId: null,
    activeWarCount: 2,
    eligibleVillages: [
      { id: "v-1", name: "Konoki", type: "VILLAGE", sector: 10 },
      { id: "v-2", name: "Shroud", type: "VILLAGE", sector: 20 },
      { id: "syn", name: "Syndicate", type: "OUTLAW", sector: 484 },
    ],
    shrinesPerSide: 10,
    temporaryShrineCount: 30,
    rules: { ...defaultWorldWarRules },
  };
  vi.clearAllMocks();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      war: {
        getWorldWarRules: { invalidate: vi.fn() },
        getWorldWarPreview: { invalidate: invalidatePreview },
        getRaidOptions: { invalidate: vi.fn() },
        getActiveWars: { invalidate: invalidateActive },
        getEndedWars: { invalidate: vi.fn() },
        getAllyOffers: { invalidate: vi.fn() },
        getWarCampNotices: { invalidate: invalidateCamps },
        getWarCypherNotices: { invalidate: invalidateCyphers },
      },
      village: { getAlliances: { invalidate: vi.fn() } },
    }),
    war: {
      getWorldWarRules: {
        useQuery: () => ({ data: rules, isPending, fetchStatus: "idle", refetch }),
      },
      setWorldWarRules: {
        useMutation: (options: { onSuccess: typeof onSaveSuccess }) => {
          onSaveSuccess = options.onSuccess;
          return { mutate: save, isPending: false };
        },
      },
      getWorldWarPreview: {
        useQuery: () => ({
          data: previewData,
          isError: previewFailed,
          isFetching: previewStatus === "fetching",
          fetchStatus: previewStatus,
          refetch: refetchPreview,
        }),
      },
      adminEndWar,
      triggerWorldWar,
    },
  });
  mockUserContextValue(() => ({
    data: {
      role: viewerRole,
      villageId: viewerVillageId,
      activeWorldWarId: profileWarId,
      village: {
        id: viewerVillageId,
        type: "VILLAGE",
        allianceSystem: viewerVillageId !== "horizon",
      },
      activeWars: [],
    },
    refreshUser,
  }));
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  vi.spyOn(useSize, "useSize").mockReturnValue({ width: 0, height: 0 });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

describe("WorldWarRulesForm", () => {
  it("waits for current rules on reopen so a quota edit preserves a peer's changes", async () => {
    Object.assign(client.api.war, { getWorldWarRules: testApi.war.getWorldWarRules });
    const queryClient = new QueryClient({
      defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    const pending = deferred<WorldWarRules>();
    const updated = {
      ...defaultWorldWarRules,
      objectiveDamage: 600,
      townhallHp: 24000,
    };
    const readRules = vi
      .fn(async () => updated)
      .mockResolvedValueOnce({ ...defaultWorldWarRules, objectiveDamage: 750 })
      .mockReturnValueOnce(pending.promise);
    const trpcClient = fakeTrpcClient(readRules);
    const openTab = () =>
      render(
        <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
          <WorldWarRulesForm />
        </TrpcTestProviders>,
      );
    const tab = openTab();
    await tab.findByDisplayValue("750");
    tab.unmount();

    const reopened = openTab();
    try {
      expect(readRules).toHaveBeenCalledTimes(2);
      expect(reopened.queryByRole("spinbutton")).toBeNull();
      pending.reject(new Error("Connection lost"));
      await reopened.findByRole("alert");
      expect(reopened.queryByRole("spinbutton")).toBeNull();
      fireEvent.click(reopened.getByRole("button", { name: "Try again" }));
      const quota = await reopened.findByRole("spinbutton", {
        name: "Daily PvP kill quota",
      });
      fireEvent.input(quota, { target: { value: "12" } });
      fireEvent.click(
        reopened.getByRole("button", { name: "Save World War settings" }),
      );
      await waitFor(() =>
        expect(save).toHaveBeenCalledWith({ ...updated, dailyKillQuota: 12 }),
      );
    } finally {
      reopened.unmount();
      queryClient.clear();
    }
  });

  it("loads, retries on error, and saves updated World War Battle Config rules", async () => {
    const view = render(<WorldWarRulesForm />);
    expect(view.getByText("Loading World War settings")).toBeDefined();

    isPending = false;
    view.rerender(<WorldWarRulesForm />);
    expect(view.getByRole("alert").textContent).toContain("Could not load");
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalledTimes(1);

    rules = { ...defaultWorldWarRules };
    view.rerender(<WorldWarRulesForm />);
    const townhallHp = view.getByRole("spinbutton", {
      name: "Town hall HP",
    }) as HTMLInputElement;
    expect(townhallHp.value).toBe("20000");

    const killQuota = view.getByRole("spinbutton", {
      name: "Daily PvP kill quota",
    }) as HTMLInputElement;
    expect(killQuota.value).toBe("10");

    fireEvent.input(townhallHp, { target: { value: "25000" } });
    fireEvent.input(killQuota, { target: { value: "12" } });

    fireEvent.click(view.getByRole("button", { name: "Save World War settings" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    const saved = { ...rules, townhallHp: 25000, dailyKillQuota: 12 };
    expect(save).toHaveBeenCalledWith(saved);
    await act(() => onSaveSuccess({ success: true, message: "Saved WW" }, saved));
    expect(view.getByRole("status").textContent).toBe("Saved WW");
  });
});

describe("WorldWarAdminControls", () => {
  for (const [name, activeWorldWarId] of [
    ["Trigger World War", null],
    ["End World War", "ww-1"],
  ] as const) {
    for (const nested of [false, true]) {
      it.each(["Escape", "Close"])(
        `returns focus to ${name} after %s${nested ? " in Battle Config" : ""}`,
        async (dismissal) => {
          previewData = { ...previewData!, activeWorldWarId };
          const parentChange = vi.fn();
          const controls = () =>
            nested ? (
              <Dialog open onOpenChange={parentChange}>
                <DialogContent>
                  <DialogTitle>Battle Config</DialogTitle>
                  <WorldWarAdminControls />
                </DialogContent>
              </Dialog>
            ) : (
              <WorldWarAdminControls />
            );
          const view = render(controls());
          const opener = view.getByRole("button", { name });
          opener.focus();
          fireEvent.click(opener);
          previewStatus = "idle";
          view.rerender(controls());
          const dialog = view.getByRole("dialog", { name: /World War/ });
          waitOutSecondPress();
          if (dismissal === "Escape")
            fireEvent.keyDown(document.activeElement!, { key: "Escape" });
          else
            fireEvent.click(within(dialog).getByText("Close", { selector: "button" }));
          await flushRadixFocus();
          expect(dialog.isConnected).toBe(false);
          expect(parentChange).not.toHaveBeenCalled();
          expect(document.activeElement === opener).toBe(true);
          expect(opener.getAttribute("aria-haspopup")).toBe("dialog");
        },
      );
    }
  }

  it("keeps Battle Config available to the account role in player view", () => {
    mockUserContextValue({ data: { role: "OWNER", playsAsPlayer: true } });
    const view = render(<WorldWarAdminControls />);
    expect(view.getByRole("button", { name: "Trigger World War" })).toBeDefined();
    previewData = { ...previewData!, activeWorldWarId: "ww-1" };
    view.rerender(<WorldWarAdminControls />);
    fireEvent.click(view.getByRole("button", { name: "End World War" }));
    expect(view.getByRole("dialog")).toBeTruthy();
  });

  it.each([
    ["v-1", true],
    ["horizon", true],
    ["v-1", false],
  ] as const)(
    "refreshes the global lock after a confirmed trigger in %s (profile refreshed %s)",
    async (villageId, profileRefreshed) => {
      viewerVillageId = villageId;
      refreshUser.mockResolvedValueOnce(profileRefreshed);
      const view = render(<WorldWarAdminControls />);
      fireEvent.click(view.getByRole("button", { name: "Trigger World War" }));
      previewStatus = "idle";
      view.rerender(<WorldWarAdminControls />);
      const confirm = within(view.getByRole("dialog")).getByRole("button", {
        name: "Trigger World War",
      });
      waitOutSecondPress();
      fireEvent.click(confirm);
      await act(() => triggerWorldWar.respond({ success: false, message: "Retry" }));
      expect(refreshUser).not.toHaveBeenCalled();
      expect(invalidateActive).not.toHaveBeenCalled();
      fireEvent.click(confirm);
      await act(() => triggerWorldWar.respond({ success: true, message: "Started" }));
      expect(refreshUser).toHaveBeenCalledTimes(1);
      expect(invalidateActive).toHaveBeenCalledWith(undefined, { refetchType: "none" });
      expect(invalidateActive).toHaveBeenCalledTimes(profileRefreshed ? 1 : 2);
      if (!profileRefreshed) expect(invalidateActive).toHaveBeenLastCalledWith();
    },
  );

  it("waits for a fresh preview on every confirmation and checks the updated eligibility", () => {
    const view = render(<WorldWarAdminControls />);
    const open = view.getByRole("button", { name: "Trigger World War" });
    const confirm = () =>
      within(view.getByRole("dialog")).getByRole("button", {
        name: "Trigger World War",
      }) as HTMLButtonElement;
    fireEvent.click(open);
    expect(refetchPreview).toHaveBeenCalledTimes(1);
    expect(view.getByText("Loading World War preview...")).toBeDefined();
    expect(confirm().disabled).toBe(true);
    fireEvent.click(confirm());
    fireEvent.keyDown(document, { key: "Enter" });
    expect(triggerMutate).not.toHaveBeenCalled();

    previewStatus = "idle";
    previewData = {
      ...previewData!,
      activeWarCount: 4,
      rules: { ...defaultWorldWarRules, townhallHp: 25000 },
    };
    view.rerender(<WorldWarAdminControls />);
    expect(view.getByRole("alert").textContent).toContain("4 active wars");
    expect(view.getByText("25,000")).toBeDefined();
    expect(confirm().disabled).toBe(false);
    waitOutSecondPress();
    fireEvent.click(view.getByText("Close", { selector: "button" }));
    fireEvent.click(open);
    expect(refetchPreview).toHaveBeenCalledTimes(2);
    expect(confirm().disabled).toBe(true);

    previewData = { ...previewData, activeWorldWarId: "ww-1" };
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    expect(confirm().disabled).toBe(true);
    fireEvent.click(confirm());
    expect(triggerMutate).not.toHaveBeenCalled();
  });

  it("warns about pending requests and votes even without active wars", () => {
    previewData = { ...previewData!, activeWarCount: 0 };
    const view = render(<WorldWarAdminControls />);
    fireEvent.click(view.getByRole("button", { name: "Trigger World War" }));
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    const warning = within(view.getByRole("dialog")).getByRole("alert").textContent;
    expect(warning).toContain("cancel all pending alliance and war ally requests");
    expect(warning).toContain("reject all pending war declaration votes");
    expect(warning).not.toContain("active wars");
  });

  it("requires a fresh confirmation after retrying a failed preview", () => {
    stopClocks();
    const view = render(<WorldWarAdminControls />);
    fireEvent.click(view.getByRole("button", { name: "Trigger World War" }));
    previewFailed = true;
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(view.getByRole("alert").textContent).toContain("Unable to load");
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    expect(refetchPreview).toHaveBeenCalledTimes(2);
    previewFailed = false;
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    const confirm = within(view.getByRole("dialog")).getByRole("button", {
      name: "Trigger World War",
    });
    fireEvent.click(confirm);
    waitOutSecondPress();
    expect(fireEvent.keyDown(confirm, { key: "Enter", repeat: true })).toBe(false);
    expect(triggerMutate).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    expect(triggerMutate).toHaveBeenCalledTimes(1);
  });

  it("hides both actions from non-admin roles", () => {
    viewerRole = "USER";
    const view = render(<WorldWarAdminControls />);
    expect(view.queryByRole("button")).toBeNull();
    previewData = { ...previewData!, activeWorldWarId: "ww-1" };
    view.rerender(<WorldWarAdminControls />);
    expect(view.queryByRole("button")).toBeNull();
  });

  it.each(["CODING-ADMIN", "OWNER"])(
    "allows a nonparticipating %s to confirm cancellation from the preview",
    async (role) => {
      stopClocks();
      viewerRole = role;
      const view = render(<WorldWarAdminControls />);
      expect(view.getByRole("button", { name: "Trigger World War" })).toBeDefined();

      previewData = { ...previewData!, activeWorldWarId: "ww-1" };
      view.rerender(<WorldWarAdminControls />);
      expect(view.queryByRole("button", { name: "Trigger World War" })).toBeNull();
      fireEvent.click(view.getByRole("button", { name: "End World War" }));
      const dialog = within(view.getByRole("dialog"));
      const proceed = dialog.getByRole("button", { name: "End World War" });
      fireEvent.click(proceed);
      waitOutSecondPress();
      expect(fireEvent.keyDown(proceed, { key: "Enter", repeat: true })).toBe(false);
      expect(adminEndWar.mutate).not.toHaveBeenCalled();
      fireEvent.click(proceed);
      expect(adminEndWar.mutate).toHaveBeenCalledWith({ warId: "ww-1" });
      await act(() => adminEndWar.respond({ success: false, message: "Try again" }));
      expect(invalidatePreview).not.toHaveBeenCalled();
      expect(invalidateCamps).not.toHaveBeenCalled();
      expect(invalidateCyphers).not.toHaveBeenCalled();
      fireEvent.click(dialog.getByRole("button", { name: "End World War" }));
      expect(adminEndWar.mutate).toHaveBeenCalledTimes(2);
      await act(() => adminEndWar.respond({ success: true, message: "Ended" }));
      expect(view.queryByRole("dialog")).toBeNull();
      expect(invalidatePreview).toHaveBeenCalledTimes(1);
      expect(invalidateCamps).toHaveBeenCalledTimes(1);
      expect(invalidateCyphers).toHaveBeenCalledTimes(1);
      expect(refreshUser).not.toHaveBeenCalled();
    },
  );

  it("reconciles a peer's replacement and cancellation in an excluded settlement", () => {
    profileWarId = "ww-1";
    previewData = { ...previewData!, activeWorldWarId: profileWarId };
    const view = render(<WorldWarAdminControls />);
    fireEvent.click(view.getByRole("button", { name: "End World War" }));
    expect(refetchPreview).not.toHaveBeenCalled();
    profileWarId = "ww-2";
    view.rerender(<WorldWarAdminControls />);
    expect(refetchPreview).toHaveBeenCalledTimes(1);
    previewData = { ...previewData, activeWorldWarId: profileWarId };
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(adminEndWar.mutate).not.toHaveBeenCalled();

    profileWarId = undefined;
    view.rerender(<WorldWarAdminControls />);
    expect(refetchPreview).toHaveBeenCalledTimes(2);
    previewData = { ...previewData, activeWorldWarId: null };
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    expect(view.getByRole("button", { name: "Trigger World War" })).toBeDefined();
    expect(refetchPreview).toHaveBeenCalledTimes(2);
    expect(refreshUser).not.toHaveBeenCalled();
  });

  it("refreshes a cached preview if a peer ended the war while the tab was closed", async () => {
    previewData = { ...previewData!, activeWorldWarId: "ww-1" };
    Object.assign(client.api.war, {
      getWorldWarPreview: testApi.war.getWorldWarPreview,
    });
    const queryClient = new QueryClient();
    const readPreview = vi.fn(() => previewData);
    const trpcClient = fakeTrpcClient(readPreview);
    const openTab = () =>
      render(
        <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
          <WorldWarAdminControls />
        </TrpcTestProviders>,
      );

    // The first read can reach the tab before the profile catches up.
    const tab = openTab();
    await tab.findByRole("button", { name: "End World War" });
    tab.unmount();
    profileWarId = "ww-1";
    openTab().unmount();
    expect(readPreview).toHaveBeenCalledTimes(1);

    profileWarId = undefined;
    previewData = { ...previewData, activeWorldWarId: null };
    const reopened = openTab();
    await reopened.findByRole("button", { name: "Trigger World War" });
    expect(readPreview).toHaveBeenCalledTimes(2);
    reopened.unmount();
    queryClient.clear();
  });

  it("uses a matching preview whether local invalidation finishes before or after the profile", () => {
    const view = render(<WorldWarAdminControls />);
    previewStatus = "fetching";
    profileWarId = "ww-1";
    view.rerender(<WorldWarAdminControls />);
    previewData = { ...previewData!, activeWorldWarId: profileWarId };
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    previewData = { ...previewData, activeWorldWarId: null };
    view.rerender(<WorldWarAdminControls />);
    profileWarId = undefined;
    view.rerender(<WorldWarAdminControls />);
    expect(refetchPreview).not.toHaveBeenCalled();
  });
});
