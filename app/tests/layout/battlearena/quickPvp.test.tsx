import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { QuickPvpMode } from "@/layout/battlearena/QuickPvpMode";
import { mockUserContextValue } from "../../setup/userContext";

const join = vi.fn(),
  leave = vi.fn(),
  toggle = vi.fn();
let user = { username: "Kira", role: "USER", rank: "CHUNIN" };
let status: {
  enabled: boolean;
  inQueue: boolean;
  queuedAt?: Date;
  count: number;
  earned: number;
};
const statusQuery = vi.fn(() => ({ data: status }));
beforeEach(() => {
  user = { username: "Kira", role: "USER", rank: "CHUNIN" };
  status = { enabled: true, inQueue: false, count: 2, earned: 19 };
  mockUserContextValue(
    () => ({ data: user, prepareUserUpdate: vi.fn(), updateUser: vi.fn() }) as never,
  );
  const mutation = (mutate: () => void) => ({
    useMutation: () => ({ mutate, isPending: false }),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({}),
    quickPvp: {
      status: { useQuery: statusQuery },
      join: mutation(join),
      leave: mutation(leave),
      setEnabled: mutation(toggle),
    },
  });
});
afterEach(() => {
  cleanup();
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
  expect(screen.queryByText(/Disable Quick PvP/)).toBeNull();
  status.enabled = false;
  user = { username: "Kira", role: "CODING-ADMIN", rank: "CHUNIN" };
  view.rerender(<QuickPvpMode />);
  expect(button().hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Enable Quick PvP" }));
  expect(toggle).toHaveBeenCalledWith({ enabled: true });
});

it("times the wait beside the announced search status", () => {
  const view = render(<QuickPvpMode />);
  const announced = () =>
    screen.getAllByRole("status").map((region) => region.textContent);
  expect(screen.getByText("Kira")).toBeDefined();
  expect(screen.getByText("VS")).toBeDefined();
  expect(announced()).toEqual(["", "2 players in the queue"]);
  status = {
    ...status,
    inQueue: true,
    queuedAt: new Date(Date.now() - 65_500),
    count: 1,
  };
  view.rerender(<QuickPvpMode />);
  expect(screen.getByText("1:05")).toBeDefined();
  expect(screen.queryByText("VS")).toBeNull();
  // The ticking time must stay out of the live regions.
  expect(announced()).toEqual([
    "Finding an opponent",
    "You are the only one in the queue",
  ]);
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
