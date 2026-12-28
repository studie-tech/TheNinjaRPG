import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import * as useSize from "@radix-ui/react-use-size";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { WorldWarAdminControls, WorldWarRulesForm } from "@/layout/WorldWarRulesForm";
import * as toast from "@/libs/toast";
import * as userContext from "@/utils/UserContext";
import { defaultWorldWarRules, type WorldWarRules } from "@/validators/war";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";

let rules: WorldWarRules | undefined;
let isPending: boolean;
let viewerRole: string;
let previewData: {
  hasActiveWorldWar: boolean;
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
const triggerMutate = vi.fn();
let onSaveSuccess: (
  result: { success: boolean; message: string },
  values: WorldWarRules,
) => void;

beforeEach(() => {
  installBrowserGlobals();
  rules = undefined;
  isPending = true;
  viewerRole = "OWNER";
  previewStatus = "idle";
  previewFailed = false;
  previewData = {
    hasActiveWorldWar: false,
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
        getWorldWarPreview: { invalidate: vi.fn() },
        getActiveWars: { invalidate: vi.fn() },
        getEndedWars: { invalidate: vi.fn() },
        getAllyOffers: { invalidate: vi.fn() },
        getWarCampNotices: { invalidate: vi.fn() },
        getWarCypherNotices: { invalidate: vi.fn() },
      },
      village: { getAlliances: { invalidate: vi.fn() } },
    }),
    war: {
      getWorldWarRules: {
        useQuery: () => ({ data: rules, isPending, isFetching: false, refetch }),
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
      triggerWorldWar: {
        useMutation: () => ({ mutate: triggerMutate, isPending: false }),
      },
    },
  });
  vi.spyOn(userContext, "useUserDataSelector").mockImplementation(
    () => ({ data: { role: viewerRole } }) as never,
  );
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
    fireEvent.click(view.getByText("Close", { selector: "button" }));
    fireEvent.click(open);
    expect(refetchPreview).toHaveBeenCalledTimes(2);
    expect(confirm().disabled).toBe(true);

    previewData = { ...previewData, hasActiveWorldWar: true };
    previewStatus = "idle";
    view.rerender(<WorldWarAdminControls />);
    expect(confirm().disabled).toBe(true);
    fireEvent.click(confirm());
    expect(triggerMutate).not.toHaveBeenCalled();
  });

  it("prevents confirmation when refreshing cached data fails and allows retry", () => {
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
    fireEvent.click(
      within(view.getByRole("dialog")).getByRole("button", {
        name: "Trigger World War",
      }),
    );
    expect(triggerMutate).toHaveBeenCalledTimes(1);
  });

  it("hides trigger controls from non-admin roles", () => {
    viewerRole = "USER";
    const view = render(<WorldWarAdminControls />);
    expect(view.queryByText("World War Trigger")).toBeNull();
  });

  it("shows trigger controls to owner/admins and disables trigger when a World War is already active", () => {
    viewerRole = "CODING-ADMIN";
    const view = render(<WorldWarAdminControls />);
    const button = view.getByRole("button", {
      name: /Trigger World War/,
    }) as HTMLButtonElement;
    expect(button.disabled).toBe(false);

    previewData = { ...previewData!, hasActiveWorldWar: true };
    view.rerender(<WorldWarAdminControls />);
    const activeButton = view.getByRole("button", {
      name: /World War Active/,
    }) as HTMLButtonElement;
    expect(activeButton.disabled).toBe(true);
  });
});
