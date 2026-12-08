import { afterEach, beforeEach, expect, it, setSystemTime, vi } from "bun:test";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as chartLibrary from "chart.js/auto";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import ReportStatistics from "@/app/[shell]/reports/statistics/page";
import * as chart from "@/hooks/useLazyChart";
import * as Avatar from "@/layout/Avatar";
import * as ContentBox from "@/layout/ContentBox";
import type { StatisticsEvent } from "@/libs/reportStatistics";
import { buildReportStatistics } from "@/libs/reportStatistics";
import * as dom from "@/utils/dom";
import { getReportStatisticsWindow } from "@/utils/time";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { mockUserContextValue } from "../../setup/userContext";

let query: { data: unknown; isFetching: boolean; isPending: boolean; isError: boolean };
const refetch = vi.fn(async () => undefined);
const useQuery = vi.fn((_input: unknown, _options: { enabled: boolean }) => ({
  ...query,
  refetch,
}));

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  setSystemTime(new Date("2026-12-05T12:00:00Z"));
  vi.clearAllMocks();
  query = { data: undefined, isFetching: false, isPending: false, isError: true };
  vi.spyOn(chart, "useLazyChart").mockReturnValue(false);
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(Avatar, "default").mockImplementation(() => null);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, subtitle, children, topRightContent }) => (
      <section aria-label={`${title}: ${subtitle}`}>
        <header>{topRightContent}</header>
        {children}
      </section>
    ),
  );
  Object.assign(vi.spyOn(client, "api" as never), {
    reports: { getReportStatistics: { useQuery } },
  });
});

afterEach(async () => {
  await act(async () => {
    await flushRadixFocus();
  });
  cleanup();
  await act(async () => {
    await flushRadixFocus();
  });
  restoreBrowserGlobals();
  setSystemTime();
  vi.restoreAllMocks();
});

const signIn = (role: string) => mockUserContextValue({ data: { userId: "u", role } });

it("tells players the statistics are staff-only instead of loading forever", () => {
  signIn("USER");
  const view = render(<ReportStatistics />);
  expect(useQuery.mock.calls[0]?.[1].enabled).toBe(false);
  expect(view.getByText("Only staff can view report statistics.")).toBeDefined();
  expect(view.queryByText("No access")).toBeNull();
});

it("offers a retry when the staff statistics could not be loaded", () => {
  signIn("MODERATOR");
  const view = render(<ReportStatistics />);
  expect(useQuery.mock.calls[0]?.[1].enabled).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  expect(refetch).toHaveBeenCalledTimes(1);
});

it("shows the staff overview once the statistics load", () => {
  signIn("MODERATOR");
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  expect(view.getByRole("region", { name: "Reports: Staff activity" })).toBeDefined();
  expect(view.getByText("Mod")).toBeDefined();
  expect(view.getByText("Total activity", { selector: "p" })).toBeDefined();
});

it("retries a failed chart without fetching unchanged statistics", async () => {
  signIn("MODERATOR");
  vi.spyOn(chart, "useLazyChart").mockRestore();
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  const destroy = vi.fn();
  const draw = vi
    .spyOn(chartLibrary, "Chart")
    .mockImplementationOnce((() => {
      throw new Error("Chart initialization failed");
    }) as never)
    .mockImplementation((() => ({ destroy })) as never);
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  const retry = await view.findByRole("button", { name: "Retry chart" });
  fireEvent.click(retry);
  await waitFor(() => expect(draw).toHaveBeenCalledTimes(2));
  expect(view.queryByRole("button", { name: "Retry chart" })).toBeNull();
  expect(view.getByRole("img")).toBeTruthy();
  expect(refetch).not.toHaveBeenCalled();
  view.unmount();
  expect(destroy).toHaveBeenCalledTimes(1);
});

it("mounts period counts only while their disclosure is open", async () => {
  signIn("MODERATOR");
  const data = fixture();
  query = { isFetching: false, isPending: false, isError: false, data };
  const view = render(<ReportStatistics />);
  const disclosure = view.getByText("View counts by day").closest("details")!;
  expect(disclosure.querySelector("table")).toBeNull();
  fireEvent.click(view.getByText("View counts by day"));
  await waitFor(() =>
    expect(disclosure.querySelectorAll("tbody tr")).toHaveLength(data.trend.length),
  );
  fireEvent.click(view.getByText("View counts by day"));
  await waitFor(() => expect(disclosure.querySelector("table")).toBeNull());
});

const fixture = (support: StatisticsEvent[] = []) => {
  const input = {
    startDate: "2026-12-01",
    endDate: "2026-12-03",
    interval: "daily" as const,
  };
  return buildReportStatistics(
    [
      {
        userId: "mod",
        username: "Mod",
        avatar: null,
        role: "MODERATOR",
        rank: "JONIN",
      },
      {
        userId: "second",
        username: "Second",
        avatar: null,
        role: "OWNER",
        rank: "GENIN",
      },
    ],
    [{ userId: "mod", date: "2026-12-01", period: "current", count: 10 }],
    [],
    [
      {
        userId: "mod",
        date: "2026-12-01",
        period: "current",
        decision: "BAN_ACTIVATED",
        count: 2,
      },
      {
        userId: "second",
        date: "2026-12-02",
        period: "current",
        decision: "REPORT_CLEARED",
        count: 10,
      },
    ],
    support,
    input,
    getReportStatisticsWindow(input, new Date("2026-12-05")),
  );
};

it("sorts numeric counts, exposes sort direction and recomputes searched totals", () => {
  signIn("MODERATOR");
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  const table = view.getByRole("region", { name: "Staff activity table" });
  expect(table.querySelectorAll("tbody tr")[0]?.textContent).toContain("Second");
  fireEvent.click(view.getByRole("button", { name: "Sort by Total activity" }));
  expect(table.querySelectorAll("tbody tr")[0]?.textContent).toContain("Mod");
  expect(table.querySelector('[aria-sort="ascending"]')).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.change(view.getByLabelText("Find staff"), { target: { value: "Mod" } });
  expect(table.querySelectorAll("tbody tr").length).toBe(1);
  expect(table.querySelector("tfoot")?.textContent).toContain("Total (1 staff)");
  expect(table.querySelector("tfoot td:first-of-type")?.textContent).toBe("2");
});

it("validates date ranges and applies complete date/interval inputs", () => {
  signIn("MODERATOR");
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.change(view.getByLabelText("Start date"), {
    target: { value: "2026-12-03" },
  });
  fireEvent.change(view.getByLabelText("End date"), {
    target: { value: "2026-12-01" },
  });
  expect(view.getByRole("alert").textContent).toContain(
    "Start date must be on or before end date",
  );
  fireEvent.change(view.getByLabelText("End date"), {
    target: { value: "2026-12-04" },
  });
  fireEvent.change(view.getByLabelText("Group by"), { target: { value: "weekly" } });
  fireEvent.submit(view.getByRole("button", { name: "Apply dates" }).closest("form")!);
  expect(useQuery.mock.calls.at(-1)?.[0]).toEqual({
    startDate: "2026-12-03",
    endDate: "2026-12-04",
    interval: "weekly",
  });
});

it("keeps the selected grouping when applying a date preset", () => {
  signIn("MODERATOR");
  const view = render(<ReportStatistics />);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.change(view.getByLabelText("Group by"), { target: { value: "weekly" } });
  fireEvent.click(view.getByRole("button", { name: "7 days" }));
  expect(useQuery.mock.calls.at(-1)?.[0]).toEqual({
    startDate: "2026-11-29",
    endDate: "2026-12-05",
    interval: "weekly",
  });
});

it("exports rectangular CSV rows with filtered staff totals and all-staff trends", () => {
  signIn("MODERATOR");
  const download = vi.spyOn(dom, "downloadCsv").mockImplementation(() => undefined);
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.change(view.getByLabelText("Find staff"), { target: { value: "Mod" } });
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(view.getByRole("button", { name: "Export CSV" }));
  const [rows, filename] = download.mock.calls[0]!;
  expect(filename).toBe("staff-report-statistics.csv");
  expect(rows.every((row) => row.length === rows[0]!.length)).toBe(true);
  expect(rows[0]?.slice(0, 3)).toEqual([
    '"Row type"',
    '"Staff member / UTC period"',
    '"Metadata value"',
  ]);
  expect(rows.filter((row) => row[0] === '"Staff"')).toHaveLength(1);
  expect(rows.find((row) => row[0] === '"Total"')?.[5]).toBe('"2"');
  expect(
    rows.find((row) => row[0] === '"Trend"' && row[1] === '"2026-12-02"')?.[5],
  ).toBe('"10"');
  expect(rows.find((row) => row[1] === '"Window start (UTC)"')?.[2]).toBe(
    '"2026-12-01T00:00:00.000Z"',
  );
});

it("uses icon-only header actions and sorts the user type column", () => {
  signIn("MODERATOR");
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  for (const name of ["Refresh", "Export CSV", "Filter"]) {
    const button = view.getByRole("button", { name });
    expect(button.closest("header")).toBeTruthy();
    expect(button.textContent).toBe("");
  }
  expect(ContentBox.default).toHaveBeenCalledWith(
    expect.objectContaining({ padding: false }),
    undefined,
  );
  const table = view.getByRole("region", { name: "Staff activity table" });
  fireEvent.click(view.getByRole("button", { name: "Sort by User type" }));
  expect(table.querySelectorAll("tbody tr")[0]?.textContent).toContain("Owner");
  fireEvent.click(view.getByRole("button", { name: "Sort by User type" }));
  expect(table.querySelectorAll("tbody tr")[0]?.textContent).toContain("Moderator");
  fireEvent.click(view.getByRole("button", { name: "Refresh" }));
  expect(refetch).toHaveBeenCalledTimes(1);
});

it("combines multiple ranks, recomputes totals, exports their context and resets filters", () => {
  signIn("MODERATOR");
  const download = vi.spyOn(dom, "downloadCsv").mockImplementation(() => undefined);
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  const table = view.getByRole("region", { name: "Staff activity table" });
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.click(view.getByRole("combobox", { name: "User ranks" }));
  fireEvent.click(view.getByRole("option", { name: "JONIN" }));
  expect(table.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(table.querySelector("tfoot td")?.textContent).toBe("2");
  fireEvent.click(view.getByRole("option", { name: "GENIN" }));
  expect(table.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(table.querySelector("tfoot td")?.textContent).toBe("12");
  fireEvent.keyDown(view.getByRole("option", { name: "GENIN" }), {
    key: "Escape",
  });
  fireEvent.change(view.getByLabelText("Find staff"), { target: { value: "Mod" } });
  expect(table.querySelectorAll("tbody tr")).toHaveLength(1);
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(view.getByRole("button", { name: "Export CSV" }));
  const [rows] = download.mock.calls[0]!;
  expect(rows.find((row) => row[1] === '"Staff rank filter"')?.[2]).toBe(
    '"JONIN, GENIN"',
  );
  expect(rows.find((row) => row[0] === '"Staff"')?.slice(3, 5)).toEqual([
    '"MODERATOR"',
    '"JONIN"',
  ]);
  expect(rows.find((row) => row[0] === '"Total"')?.[5]).toBe('"2"');
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.click(view.getByRole("button", { name: "Reset filters" }));
  expect(view.getByLabelText("Find staff")).toHaveProperty("value", "");
  expect(view.getByRole("combobox", { name: "User ranks" }).textContent).toContain(
    "All ranks",
  );
  expect(table.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(useQuery.mock.calls.at(-1)?.[0]).toEqual({
    startDate: "2026-11-06",
    endDate: "2026-12-05",
    interval: "daily",
  });
});

it("combines role selections with rank and name filters, exports their context and resets them", () => {
  signIn("MODERATOR");
  const download = vi.spyOn(dom, "downloadCsv").mockImplementation(() => undefined);
  query = { isFetching: false, isPending: false, isError: false, data: fixture() };
  const view = render(<ReportStatistics />);
  const table = view.getByRole("region", { name: "Staff activity table" });
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.click(view.getByRole("combobox", { name: "User roles" }));
  expect(view.queryByRole("option", { name: /^User$/ })).toBeNull();
  fireEvent.click(view.getByRole("option", { name: /^Moderator$/ }));
  expect(table.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(table.querySelector("tbody tr")?.textContent).toContain("Mod");
  expect(table.querySelector("tfoot td")?.textContent).toBe("2");
  fireEvent.click(view.getByRole("option", { name: /^Owner$/ }));
  expect(table.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(table.querySelector("tfoot td")?.textContent).toBe("12");
  fireEvent.keyDown(view.getByRole("option", { name: /^Owner$/ }), { key: "Escape" });
  fireEvent.click(view.getByRole("combobox", { name: "User ranks" }));
  fireEvent.click(view.getByRole("option", { name: "JONIN" }));
  expect(table.querySelectorAll("tbody tr")).toHaveLength(1);
  expect(table.querySelector("tfoot td")?.textContent).toBe("2");
  fireEvent.keyDown(view.getByRole("option", { name: "JONIN" }), { key: "Escape" });
  fireEvent.change(view.getByLabelText("Find staff"), { target: { value: "Second" } });
  expect(table.textContent).toContain("No staff match these filters.");
  expect(table.querySelector("tfoot td")?.textContent).toBe("0");
  fireEvent.change(view.getByLabelText("Find staff"), { target: { value: "Mod" } });
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(view.getByRole("button", { name: "Export CSV" }));
  const [rows] = download.mock.calls[0]!;
  expect(rows.find((row) => row[1] === '"Staff role filter"')?.[2]).toBe(
    '"MODERATOR, OWNER"',
  );
  expect(rows.filter((row) => row[0] === '"Staff"')).toHaveLength(1);
  expect(rows.find((row) => row[0] === '"Staff"')?.[1]).toBe('"Mod"');
  expect(rows.find((row) => row[0] === '"Total"')?.[5]).toBe('"2"');
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.click(view.getByRole("button", { name: "Reset filters" }));
  expect(view.getByRole("combobox", { name: "User roles" }).textContent).toContain(
    "All staff roles",
  );
  expect(view.getByRole("combobox", { name: "User ranks" }).textContent).toContain(
    "All ranks",
  );
  expect(view.getByLabelText("Find staff")).toHaveProperty("value", "");
  expect(table.querySelectorAll("tbody tr")).toHaveLength(2);
  expect(table.querySelector("tfoot td")?.textContent).toBe("12");
});

it("sorts support ticket counts and includes them in filtered and exported activity totals", () => {
  signIn("MODERATOR");
  const data = fixture([
    { userId: "mod", date: "2026-12-01", period: "current", count: 1 },
    { userId: "second", date: "2026-12-02", period: "current", count: 3 },
  ]);
  const download = vi.spyOn(dom, "downloadCsv").mockImplementation(() => undefined);
  query = { isFetching: false, isPending: false, isError: false, data };
  const view = render(<ReportStatistics />);
  expect(
    view.getByText("Total activity", { selector: "p" }).nextElementSibling?.textContent,
  ).toBe("16");
  const table = view.getByRole("region", { name: "Staff activity table" });
  fireEvent.click(
    view.getByRole("button", { name: "Sort by Support tickets addressed" }),
  );
  fireEvent.click(
    view.getByRole("button", { name: "Sort by Support tickets addressed" }),
  );
  expect(table.querySelectorAll("tbody tr")[0]?.textContent).toContain("Mod");
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.change(view.getByLabelText("Find staff"), { target: { value: "Mod" } });
  expect(table.querySelectorAll("tfoot td")[0]?.textContent).toBe("3");
  expect(table.querySelectorAll("tfoot td")[1]?.textContent).toBe("1");
  fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
  fireEvent.click(view.getByRole("button", { name: "Export CSV" }));
  const [rows] = download.mock.calls[0]!;
  const column = rows[0]!.indexOf('"Support tickets addressed"');
  expect(column).toBeGreaterThan(0);
  expect(rows.find((row) => row[0] === '"Total"')?.[5]).toBe('"3"');
  expect(rows.find((row) => row[0] === '"Total"')?.[column]).toBe('"1"');
  expect(
    rows.find((row) => row[0] === '"Trend"' && row[1] === '"2026-12-02"')?.[column],
  ).toBe('"3"');
});
