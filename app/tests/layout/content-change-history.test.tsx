import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import { ContentChangeHistory } from "@/layout/ContentChangeHistory";
import * as Table from "@/layout/Table";
import * as pagination from "@/libs/pagination";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
it("loads the exact content's history only on expansion and recovers from a failed read", async () => {
  let isError = true;
  const refetch = vi.fn();
  const read = vi.fn((_input: unknown) => ({
    data: isError ? undefined : { pages: [{ data: [] }] },
    isFetching: false,
    isError,
    refetch,
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    logs: { getContentChanges: { useInfiniteQuery: read } },
  });
  vi.spyOn(pagination, "useInfinitePagination").mockReturnValue(undefined);
  vi.spyOn(Table, "default").mockImplementation(() => <div>History table</div>);
  const view = render(<ContentChangeHistory id="my-jutsu" type="jutsu" />);
  expect(read).not.toHaveBeenCalled();
  const details = view.getByText("Change history").closest("details")!;
  details.open = true;
  fireEvent(details, new window.Event("toggle"));
  await waitFor(() =>
    expect(view.getByRole("alert").textContent).toContain("Could not load"),
  );
  expect(read.mock.calls[0]?.[0]).toMatchObject({
    relatedId: "my-jutsu",
    logtype: "jutsu",
  });
  fireEvent.click(view.getByRole("button", { name: "Try again" }));
  expect(refetch).toHaveBeenCalledTimes(1);
  isError = false;
  view.rerender(<ContentChangeHistory id="my-jutsu" type="jutsu" />);
  expect(view.getByText("No recorded changes found.")).toBeTruthy();
});
