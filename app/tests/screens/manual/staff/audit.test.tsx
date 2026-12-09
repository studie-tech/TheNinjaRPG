import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as ContentBox from "@/layout/ContentBox";
import { StaffAuditScreen } from "@/screens/manual/staff/StaffAuditScreen";

const query = vi.fn();
const refetch = vi.fn();
beforeEach(() => {
  vi.spyOn(ContentBox, "default").mockImplementation(({ title, children }) => (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  ));
  query.mockReset();
  refetch.mockReset();
  query.mockReturnValue({
    data: { pages: [{ data: [], nextCursor: null }] },
    isPending: false,
    isError: false,
    refetch,
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    staffAudit: { getEvents: { useInfiniteQuery: query } },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("offers the public ledger without requiring a signed-in profile", () => {
  const view = render(<StaffAuditScreen />);
  expect(view.getByText("Staff audit")).toBeTruthy();
  expect(view.getByText(/No committed events match/)).toBeTruthy();
  expect(view.getByText(/Historical text logs are incomplete/)).toBeTruthy();
  expect(view.getByLabelText("Player, source, correlation or copy ID")).toBeTruthy();
});
it("rejects reversed dates locally and exposes a way to reset filters", () => {
  const view = render(<StaffAuditScreen />);
  fireEvent.change(view.getByLabelText("From (UTC)"), {
    target: { value: "2026-12-10" },
  });
  fireEvent.change(view.getByLabelText("Through (UTC)"), {
    target: { value: "2026-12-08" },
  });
  expect(view.getByRole("alert").textContent).toContain("on or after");
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  fireEvent.click(view.getByRole("button", { name: "Reset filters" }));
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
});
it("shows recoverable loading errors without presenting an empty ledger as success", () => {
  query.mockReturnValue({ isPending: false, isError: true, refetch });
  const view = render(<StaffAuditScreen />);
  expect(view.getByRole("alert").textContent).toContain("Could not load");
  expect(view.queryByText(/No committed events match/)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Try again" }));
  expect(refetch).toHaveBeenCalled();
});
it("keeps paging and retry disabled until an active refresh finishes", () => {
  const fetchNextPage = vi.fn();
  const result = {
    data: { pages: [{ data: [], nextCursor: null }] },
    isPending: false,
    isError: true,
    isFetching: true,
    isFetchingNextPage: false,
    hasNextPage: true,
    fetchNextPage,
    refetch,
  };
  query.mockReturnValue(result);
  const view = render(<StaffAuditScreen />);
  const paging = view.getByRole("button", { name: "Load more events" });
  const retry = view.getByRole("button", { name: "Try again" });
  expect(paging.hasAttribute("disabled")).toBe(true);
  expect(retry.hasAttribute("disabled")).toBe(true);
  fireEvent.click(paging);
  fireEvent.click(retry);
  expect(fetchNextPage).not.toHaveBeenCalled();
  expect(refetch).not.toHaveBeenCalled();

  query.mockReturnValue({ ...result, isFetching: false });
  view.rerender(<StaffAuditScreen />);
  expect(paging.hasAttribute("disabled")).toBe(false);
  expect(retry.hasAttribute("disabled")).toBe(false);
  fireEvent.click(paging);
  fireEvent.click(retry);
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
  expect(refetch).toHaveBeenCalledTimes(1);
});
it("creates asset rows only while their receipt details are expanded", () => {
  query.mockReturnValue({
    data: {
      pages: [
        {
          data: [
            {
              id: "receipt-id",
              correlationId: "correlation-id",
              kind: "ITEM_ADJUSTMENT",
              actorName: "Staff",
              targetName: "Player",
              appliedAt: new Date("2026-12-09T12:00:00Z"),
              changes: [],
              assets: [
                {
                  type: "item",
                  name: "Test blade",
                  operation: "adjust",
                  definitionId: "blade-definition",
                  instanceId: "blade-copy",
                  quantity: 1,
                },
              ],
            },
          ],
          nextCursor: null,
        },
      ],
    },
    isPending: false,
    isError: false,
    refetch,
  });
  const view = render(<StaffAuditScreen />);
  const details = view.getByText("Receipt and asset details (1)").closest("details");
  if (!details) throw new Error("Expected receipt disclosure");
  expect(view.getByText("receipt-id")).toBeTruthy();
  expect(view.queryByText(/Definition: blade-definition/)).toBeNull();

  details.open = true;
  fireEvent(details, new window.Event("toggle"));
  expect(view.getByText(/Definition: blade-definition/)).toBeTruthy();
  expect(view.getByText(/Copy: blade-copy/)).toBeTruthy();

  details.open = false;
  fireEvent(details, new window.Event("toggle"));
  expect(view.queryByText(/Definition: blade-definition/)).toBeNull();
  expect(view.getByText("receipt-id")).toBeTruthy();
});
