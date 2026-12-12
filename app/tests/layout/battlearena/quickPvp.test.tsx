import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { QuickPvpMode } from "@/layout/battlearena/QuickPvpMode";
import { mockUserContextValue } from "../../setup/userContext";

const join = vi.fn(),
  leave = vi.fn(),
  toggle = vi.fn();
let user = { role: "USER", rank: "CHUNIN" };
let status = { enabled: true, inQueue: false, count: 2, earned: 19 };
const statusQuery = vi.fn(() => ({ data: status }));
beforeEach(() => {
  user = { role: "USER", rank: "CHUNIN" };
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
  user = { role: "CODING-ADMIN", rank: "CHUNIN" };
  view.rerender(<QuickPvpMode />);
  expect(button().hasAttribute("disabled")).toBe(true);
  fireEvent.click(screen.getByRole("button", { name: "Enable Quick PvP" }));
  expect(toggle).toHaveBeenCalledWith({ enabled: true });
});
