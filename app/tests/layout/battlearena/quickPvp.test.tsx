import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { QuickPvpMode } from "@/layout/battlearena/QuickPvpMode";
import { mockUserContextValue } from "../../setup/userContext";

const join = vi.fn(),
  leave = vi.fn(),
  toggle = vi.fn(),
  resetJoin = vi.fn(() => {
    refusedJoin = undefined;
  }),
  resetLeave = vi.fn(() => {
    refusedLeave = undefined;
  });
let refusedLeave: { success: boolean; message: string } | undefined;
let isJoining = false;
let user = { username: "Kira", role: "USER", rank: "CHUNIN" };
let status: {
  enabled: boolean;
  inQueue: boolean;
  queuedAt?: Date;
  count: number;
  earned: number;
};
let statusError: Error | undefined;
let refusedJoin: { success: boolean; message: string } | undefined;
/** Device clock minus server clock. */
let timeDiff: number;
const statusQuery = vi.fn(() => ({
  data: status,
  error: statusError,
  refetch: vi.fn(),
}));
beforeEach(() => {
  setSystemTime(new Date("2026-06-01T12:00:00Z"));
  user = { username: "Kira", role: "USER", rank: "CHUNIN" };
  status = { enabled: true, inQueue: false, count: 2, earned: 19 };
  mockUserContextValue(
    () =>
      ({
        data: user,
        timeDiff,
        prepareUserUpdate: vi.fn(),
        updateUser: vi.fn(),
      }) as never,
  );
  refusedLeave = undefined;
  statusError = undefined;
  refusedJoin = undefined;
  timeDiff = 0;
  isJoining = false;
  const mutation = (
    mutate: () => void,
    reset: () => void,
    state: () => { isPending: boolean; data?: unknown } = () => ({ isPending: false }),
  ) => ({ useMutation: () => ({ mutate, reset, ...state() }) });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    quickPvp: {
      status: { useQuery: statusQuery },
      join: mutation(join, resetJoin, () => ({
        isPending: isJoining,
        data: refusedJoin,
      })),
      leave: mutation(leave, resetLeave, () => ({
        isPending: false,
        data: refusedLeave,
      })),
      setEnabled: mutation(toggle, vi.fn()),
    },
  });
});
afterEach(() => {
  cleanup();
  setSystemTime();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

it("bounds cached status freshness while polling the open mode", () => {
  render(<QuickPvpMode />);
  expect(statusQuery).toHaveBeenLastCalledWith(undefined, {
    staleTime: 15000,
    refetchInterval: 15000,
  });
});

it("warns about PvP consequences before entry and describes the join button", () => {
  render(<QuickPvpMode />);
  const warning = screen.getByText("This is real PvP.");
  const enter = screen.getByRole("button", {
    name: "Find quick match",
    description:
      /Items can be used up, gear wears down and losing can send you to the hospital/,
  });
  expect(
    warning.compareDocumentPosition(enter) & Node.DOCUMENT_POSITION_FOLLOWING,
  ).toBeTruthy();
});

it("shows the shared daily balance and switches from joining to leaving", () => {
  const view = render(<QuickPvpMode />);
  expect(screen.getByText(/19 \/ 20/)).toBeDefined();
  fireEvent.click(screen.getByRole("button", { name: "Find quick match" }));
  expect(join).toHaveBeenCalledTimes(1);
  status.inQueue = true;
  view.rerender(<QuickPvpMode />);
  fireEvent.click(screen.getByRole("button", { name: "Leave queue" }));
  expect(leave).toHaveBeenCalledTimes(1);
});
it("keeps entry disabled for Genin and while staff has closed the queue", () => {
  user.rank = "GENIN";
  const view = render(<QuickPvpMode />);
  const button = () => screen.getByRole("button", { name: "Find quick match" });
  expect(button().hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("status").textContent).toBe("");
  expect(screen.queryByText(/Disable Quick PvP/)).toBeNull();
  status.enabled = false;
  user = { username: "Kira", role: "CODING-ADMIN", rank: "CHUNIN" };
  view.rerender(<QuickPvpMode />);
  expect(button().hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Enable Quick PvP" }));
  expect(toggle).toHaveBeenCalledWith({ enabled: true });
});

it("keeps the queue available but hides the staff switch in player view", () => {
  const staff = { ...user, role: "CODING-ADMIN", playsAsPlayer: false };
  user = staff;
  const view = render(<QuickPvpMode />);
  const toggleButton = () =>
    screen.queryByRole("button", { name: /Disable Quick PvP/ });
  expect(toggleButton()).toBeTruthy();
  staff.playsAsPlayer = true;
  view.rerender(<QuickPvpMode />);
  expect(toggleButton()).toBeNull();
  expect(
    screen.getByRole("button", { name: "Find quick match" }).hasAttribute("disabled"),
  ).toBe(false);
});

it("times the wait beside the announced search status", () => {
  const view = render(<QuickPvpMode />);
  const announced = () => screen.getByRole("status").textContent;
  expect(screen.getByText("Kira")).toBeDefined();
  expect(screen.getByText("VS")).toBeDefined();
  expect(announced()).toBe("Queue open");
  status = {
    ...status,
    inQueue: true,
    queuedAt: new Date(Date.now() - 65_000),
    count: 1,
  };
  view.rerender(<QuickPvpMode />);
  expect(screen.getByText("1:05")).toBeDefined();
  expect(screen.queryByText("VS")).toBeNull();
  // The ticking time must stay out of the live region.
  expect(announced()).toBe("Finding an opponent");
  expect(screen.getByText("1 player in the queue")).toBeDefined();
});

it.each([-180_000, 180_000])(
  "times the wait on the server's clock (offset %i ms)",
  (offset) => {
    timeDiff = offset;
    const serverNow = Date.now() - offset;
    status = { ...status, inQueue: true, queuedAt: new Date(serverNow - 65_500) };
    render(<QuickPvpMode />);
    expect(screen.getByText("1:05")).toBeDefined();
  },
);

it("drops a refused join once the player turns out to be queued", () => {
  refusedJoin = { success: false, message: "You are queued for battle." };
  const view = render(<QuickPvpMode />);
  expect(screen.getByRole("alert").textContent).toBe(refusedJoin.message);
  status = { ...status, inQueue: true, queuedAt: new Date() };
  view.rerender(<QuickPvpMode />);
  expect(screen.queryByRole("alert")).toBeNull();
  // Leaving through the global queue notice does not touch this screen's mutations.
  status = { ...status, inQueue: false, queuedAt: undefined };
  view.rerender(<QuickPvpMode />);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("announces when staff close and reopen the queue", () => {
  status = { ...status, inQueue: true, queuedAt: new Date() };
  const view = render(<QuickPvpMode />);
  const announcement = screen.getByRole("status");
  status = { ...status, enabled: false, inQueue: false, queuedAt: undefined };
  view.rerender(<QuickPvpMode />);
  expect(announcement.textContent).toBe("Queue closed");
  status.enabled = true;
  view.rerender(<QuickPvpMode />);
  expect(announcement.textContent).toBe("Queue open");
});

it("hands focus on from the retry button", () => {
  statusError = new Error("offline");
  const view = render(<QuickPvpMode />);
  const retry = screen.getByRole("button", { name: "Retry loading Quick PvP" });
  retry.focus();
  fireEvent.click(retry);
  statusError = undefined;
  view.rerender(<QuickPvpMode />);
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Find quick match" }),
  );
});

it("starts the wait at zero when the device clock runs behind the server", () => {
  status = {
    ...status,
    inQueue: true,
    queuedAt: new Date(Date.now() + 5_000),
  };
  render(<QuickPvpMode />);
  expect(screen.getByText("0:00")).toBeDefined();
});

it.each([
  ["CHUNIN", true, 0, "The queue is empty"],
  ["CHUNIN", true, 1, "1 player in the queue"],
  ["GENIN", true, 2, "Requires Chunin or higher"],
  ["GENIN", false, 0, "Requires Chunin or higher"],
  ["CHUNIN", false, 0, "The queue is closed right now"],
])(
  "describes the queue to a %s (open: %s, waiting: %i)",
  (rank, enabled, count, text) => {
    user.rank = rank;
    status = { ...status, enabled, count };
    render(<QuickPvpMode />);
    expect(screen.getByText(text)).toBeDefined();
  },
);

it("hands keyboard focus to the button that replaces the one just used", () => {
  const view = render(<QuickPvpMode />);
  const enter = screen.getByRole("button", { name: "Find quick match" });
  enter.focus();
  fireEvent.click(enter);
  isJoining = true;
  view.rerender(<QuickPvpMode />);
  isJoining = false;
  status = { ...status, inQueue: true, queuedAt: new Date() };
  view.rerender(<QuickPvpMode />);
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Leave queue" }),
  );
});

it("still hands focus over when the status read after joining fails first", () => {
  const view = render(<QuickPvpMode />);
  const enter = screen.getByRole("button", { name: "Find quick match" });
  enter.focus();
  fireEvent.click(enter);
  isJoining = true;
  view.rerender(<QuickPvpMode />);
  isJoining = false;
  statusError = new Error("offline");
  view.rerender(<QuickPvpMode />);
  expect(screen.getByRole("button", { name: "Retry loading Quick PvP" })).toBeDefined();
  statusError = undefined;
  status = { ...status, inQueue: true, queuedAt: new Date() };
  view.rerender(<QuickPvpMode />);
  expect(document.activeElement).toBe(
    screen.getByRole("button", { name: "Leave queue" }),
  );
});

it("leaves focus alone when the queue changes without this player acting", () => {
  const view = render(<QuickPvpMode />);
  expect(document.activeElement).toBe(document.body);
  status = { ...status, inQueue: true, queuedAt: new Date() };
  view.rerender(<QuickPvpMode />);
  expect(document.activeElement).toBe(document.body);
});

it("keeps leaving closed while a join settles and shows why an exit was refused", () => {
  status = { ...status, inQueue: true };
  isJoining = true;
  const view = render(<QuickPvpMode />);
  const button = () => screen.getByRole("button", { name: "Leave queue" });
  expect(button().hasAttribute("disabled")).toBe(true);
  isJoining = false;
  refusedLeave = { success: false, message: "Queue changed. Checking your battle." };
  view.rerender(<QuickPvpMode />);
  expect(button().hasAttribute("disabled")).toBe(false);
  expect(screen.getByRole("alert").textContent).toBe(refusedLeave.message);
  // The refetched status can already show the entry gone; the reason stays until a new attempt.
  status = { ...status, inQueue: false };
  view.rerender(<QuickPvpMode />);
  expect(screen.getByRole("alert").textContent).toBe(refusedLeave.message);
  fireEvent.click(screen.getByRole("button", { name: "Find quick match" }));
  expect(resetLeave).toHaveBeenCalledTimes(1);
  expect(resetJoin).not.toHaveBeenCalled();
});

it("clears a refused exit when another device rejoins the queue", () => {
  const queuedAt = Date.now() - 10_000;
  status = { ...status, inQueue: true, queuedAt: new Date(queuedAt) };
  const view = render(<QuickPvpMode />);
  fireEvent.click(screen.getByRole("button", { name: "Leave queue" }));
  refusedLeave = { success: false, message: "No longer queued for Quick PvP" };
  status = { ...status, queuedAt: new Date(queuedAt) };
  view.rerender(<QuickPvpMode />);
  expect(screen.getByRole("alert").textContent).toBe(refusedLeave.message);
  status = { ...status, inQueue: false, queuedAt: undefined };
  view.rerender(<QuickPvpMode />);
  expect(screen.getByRole("alert").textContent).toBe(refusedLeave.message);
  status = { ...status, inQueue: true, queuedAt: new Date() };
  view.rerender(<QuickPvpMode />);
  expect(resetLeave).toHaveBeenCalledTimes(1);
  view.rerender(<QuickPvpMode />);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("says when the daily Silver limit is reached", () => {
  const view = render(<QuickPvpMode />);
  expect(screen.queryByText(/Daily limit reached/)).toBeNull();
  status = { ...status, earned: 20 };
  view.rerender(<QuickPvpMode />);
  expect(screen.getByText(/Daily limit reached/)).toBeDefined();
});

it("shows who can be matched and which wins count without a tap", () => {
  render(<QuickPvpMode />);
  const heading = screen.getByRole("heading", {
    name: "Who you can face and what counts",
  });
  expect(heading.closest("details")).toBeNull();
  expect(screen.getAllByRole("listitem")).toHaveLength(4);
});
