import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import LegacyAudit from "@/app/[shell]/manual/staff/audit/page";
import { type UserRole, UserRoles } from "@/drizzle/constants";
import * as ContentBox from "@/layout/ContentBox";
import * as Table from "@/layout/Table";
import * as pagination from "@/libs/pagination";
import { ActionLogScreen } from "@/screens/manual/logs/ActionLogScreen";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../../setup/browserGlobals";
import { mockUserContextValue } from "../../../setup/userContext";

let role: UserRole | undefined;
let params: URLSearchParams;
const contentQuery = vi.fn();
const economy = vi.fn();
const history = vi.fn();
const stock = { accounts: 42, reps: 60, escrow: 2, silver: 80 };
const subjects = vi.fn();
const events = vi.fn();
const push = vi.fn();
const retrySubjects = vi.fn();

beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  role = "OWNER";
  params = new URLSearchParams();
  mockUserContextValue(() => ({ data: role ? { userId: "viewer", role } : undefined }));
  vi.spyOn(navigation, "useSearchParams").mockImplementation(() => params as never);
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push } as never);
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  vi.spyOn(Table, "default").mockImplementation(() => <p>Content changes rows</p>);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, subtitle, children, headerStartContent, topRightContent }) => (
      <section>
        <h2>{title}</h2>
        <p>{subtitle}</p>
        <header>
          {headerStartContent}
          {topRightContent}
        </header>
        {children}
      </section>
    ),
  );
  push.mockClear();
  retrySubjects.mockClear();
  contentQuery.mockReset().mockReturnValue({
    data: {
      pages: [
        {
          data: [
            {
              userId: "staff",
              user: null,
              relatedId: "content",
              relatedMsg: "Update",
              relatedImage: null,
              createdAt: new Date(0),
              changes: [],
            },
          ],
        },
      ],
    },
  });
  economy.mockReset().mockReturnValue({ data: stock });
  history.mockReset().mockReturnValue({ data: { rows: [], days: [] } });
  subjects.mockReset().mockReturnValue({
    data: [
      { userId: "staff", username: "Staff", role: "OWNER", staffAccount: false },
      { userId: "regular", username: "Regular", role: "USER", staffAccount: true },
    ],
    isSuccess: true,
    refetch: retrySubjects,
  });
  events.mockReset().mockReturnValue({
    data: { pages: [{ data: [], nextCursor: null }] },
    refetch: vi.fn(),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    logs: {
      getContentChanges: { useInfiniteQuery: contentQuery },
      economy: { useQuery: economy },
      economyHistory: { useQuery: history },
    },
    staffAudit: {
      getSubjects: { useQuery: subjects },
      getEvents: { useInfiniteQuery: events },
    },
    bloodline: { getAllNames: { useQuery: () => ({ data: [] }) } },
    misc: { getAllGameAssetNames: { useQuery: () => ({ data: [] }) } },
    village: { getAllNames: { useQuery: () => ({ data: [] }) } },
    data: {
      getReferralSources: { useQuery: () => ({ data: [] }) },
      getVisitorUtmSources: { useQuery: () => ({ data: [] }) },
    },
  });
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it.each([undefined, "USER"] as const)(
  "keeps public logs available without staff controls or queries (%s)",
  (viewerRole) => {
    role = viewerRole;
    params.set("staff", "staff");
    const view = render(<ActionLogScreen />);
    expect(view.getByText("Content changes rows")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Select staff member" })).toBeNull();
    expect(contentQuery).toHaveBeenCalled();
    expect(subjects).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  },
);

it.each(UserRoles.filter((value) => value !== "USER"))(
  "offers %s a staff picker without fetching the staff list on the default log",
  (viewerRole) => {
    role = viewerRole;
    const view = render(<ActionLogScreen />);
    expect(view.getByRole("button", { name: "Select staff member" })).toBeTruthy();
    expect(!!view.queryByRole("button", { name: "Economy" })).toBe(
      viewerRole === "OWNER",
    );
    expect(economy).not.toHaveBeenCalled();
    expect(history).not.toHaveBeenCalled();
    expect(contentQuery).toHaveBeenCalled();
    expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
    expect(events).not.toHaveBeenCalled();
    expect(view.queryByRole("link", { name: "Investigate staff" })).toBeNull();
  },
);

it("selects only non-USER staff from the header and keeps one header mounted across views", async () => {
  const view = render(<ActionLogScreen />);
  fireEvent.click(view.getByRole("button", { name: "Economy" }));
  await view.findByText(/Balances across 42/);
  expect(view.queryByRole("button", { name: "Filter" })).toBeNull();
  const search = view.getByRole("button", { name: "Select staff member" });
  fireEvent.click(search);
  expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
  fireEvent.click(view.getByRole("combobox", { name: "Staff member" }));
  expect(view.queryByRole("option", { name: /Regular/ })).toBeNull();
  fireEvent.click(view.getByRole("option", { name: "Staff · Owner" }));
  expect(push).toHaveBeenCalledWith("/manual/logs?staff=staff", { scroll: false });
  params.set("staff", "staff");
  const contentCalls = contentQuery.mock.calls.length;
  view.rerender(<ActionLogScreen />);
  await view.findByRole("heading", { name: "Staff’s activity" });
  expect(view.queryByText("Content changes rows")).toBeNull();
  expect(contentQuery).toHaveBeenCalledTimes(contentCalls);
  expect(events.mock.calls.at(-1)?.[0]).toMatchObject({ participantId: "staff" });
  expect(events.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
  expect(view.getByRole("button", { name: "Select staff member" })).toBe(search);
  expect(view.getAllByRole("heading", { name: "Content Log" })).toHaveLength(1);
  expect(view.queryByRole("combobox")).toBeNull();
  expect(view.queryByRole("button", { name: "Refresh activity" })).toBeNull();
  expect(view.queryByRole("button", { name: "About these records" })).toBeNull();
  fireEvent.click(search);
  fireEvent.click(view.getByRole("combobox", { name: "Staff member" }));
  fireEvent.click(view.getByRole("option", { name: "All content changes" }));
  expect(push).toHaveBeenLastCalledWith("/manual/logs", { scroll: false });
  params.delete("staff");
  view.rerender(<ActionLogScreen />);
  expect(view.getByText("Content changes rows")).toBeTruthy();
  expect(view.getByRole("button", { name: "Select staff member" })).toBe(search);
  expect(view.getByRole("button", { name: "Filter" })).toBeTruthy();
  // Browser forward restores the selected staff identity from the URL.
  params.set("staff", "staff");
  view.rerender(<ActionLogScreen />);
  await view.findByRole("heading", { name: "Staff’s activity" });
});

it.each(["regular", "missing"])(
  "does not investigate an unavailable or USER identity (%s)",
  (id) => {
    params.set("staff", id);
    const view = render(<ActionLogScreen />);
    expect(view.getByRole("alert").textContent).toContain(
      "no longer available as staff",
    );
    expect(view.getByText("Content changes rows")).toBeTruthy();
    expect(events).not.toHaveBeenCalled();
  },
);

it("waits for staff validation and recovers a failed list without making an event query", () => {
  params.set("staff", "staff");
  subjects.mockReturnValue({ isPending: true });
  const view = render(<ActionLogScreen />);
  expect(view.getByText("Loading staff selection")).toBeTruthy();
  expect(contentQuery).not.toHaveBeenCalled();
  expect(events).not.toHaveBeenCalled();
  subjects.mockReturnValue({ isError: true, refetch: retrySubjects });
  view.rerender(<ActionLogScreen />);
  expect(view.getByRole("alert").textContent).toContain("Could not load");
  fireEvent.click(view.getByRole("button", { name: "Select staff member" }));
  fireEvent.click(view.getByRole("button", { name: "Try again" }));
  expect(retrySubjects).toHaveBeenCalledTimes(1);
  expect(events).not.toHaveBeenCalled();
});

it("unmounts the investigation when viewer or selected subject loses their staff role", async () => {
  params.set("staff", "staff");
  const view = render(<ActionLogScreen />);
  await view.findByRole("heading", { name: "Staff’s activity" });
  const calls = events.mock.calls.length;
  subjects.mockReturnValue({
    data: [{ userId: "staff", username: "Staff", role: "USER" }],
  });
  view.rerender(<ActionLogScreen />);
  expect(view.queryByRole("heading", { name: "Staff’s activity" })).toBeNull();
  expect(events).toHaveBeenCalledTimes(calls);
  role = "USER";
  view.rerender(<ActionLogScreen />);
  await waitFor(() =>
    expect(view.queryByRole("button", { name: "Select staff member" })).toBeNull(),
  );
  expect(view.getByText("Content changes rows")).toBeTruthy();
});

it("opens staff selection for legacy investigation links", () => {
  params.set("view", "staff");
  const view = render(<ActionLogScreen />);
  expect(view.getByRole("combobox", { name: "Staff member" })).toBeTruthy();
  expect(events).not.toHaveBeenCalled();
  const redirect = vi.spyOn(navigation, "redirect").mockImplementation((href) => {
    throw new Error(href);
  });
  expect(() => LegacyAudit()).toThrow("/manual/logs?view=staff");
  expect(redirect).toHaveBeenCalledWith("/manual/logs?view=staff");
});

it("distinguishes a denied economy query from loading and lets the owner retry errors", async () => {
  const refetch = vi.fn();
  economy.mockReturnValue({ isError: true, refetch });
  const view = render(<ActionLogScreen />);
  fireEvent.click(view.getByRole("button", { name: "Economy" }));
  await view.findByRole("alert");
  expect(view.queryByRole("button", { name: "Balances" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  expect(refetch).toHaveBeenCalledTimes(1);
  economy.mockReturnValue({ data: null });
  view.rerender(<ActionLogScreen />);
  expect(view.getByRole("alert").textContent).toContain("Only the owner");
  role = "CODER";
  view.rerender(<ActionLogScreen />);
  expect(view.getByRole("button", { name: "Filter" })).toBeTruthy();
});

it("keeps balances visible while daily changes load or need a retry", async () => {
  const refetch = vi.fn();
  history.mockReturnValue({ isPending: true });
  const view = render(<ActionLogScreen />);
  fireEvent.click(view.getByRole("button", { name: "Economy" }));
  const balances = await view.findByText(/Balances across 42/);
  expect(history.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  fireEvent.click(view.getByRole("button", { name: /View daily changes/ }));
  expect(history.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
  expect(view.getByText(/Balances across 42/)).toBe(balances);
  expect(view.getByText("Reading daily changes")).toBeTruthy();
  history.mockReturnValue({ isError: true, refetch });
  view.rerender(<ActionLogScreen />);
  expect(view.getByText(/Balances across 42/)).toBe(balances);
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  expect(refetch).toHaveBeenCalledTimes(1);
  history.mockReturnValue({ data: null });
  view.rerender(<ActionLogScreen />);
  expect(view.getByRole("alert").textContent).toContain("Only the owner");
  expect(view.queryByText(/Balances across 42/)).toBeNull();
});

it("shows missing snapshots and empty sources without empty tables", async () => {
  const view = render(<ActionLogScreen />);
  fireEvent.click(view.getByRole("button", { name: "Economy" }));
  fireEvent.click(await view.findByRole("button", { name: /View daily changes/ }));
  expect(view.getByText(/No complete intervals/)).toBeTruthy();
  expect(view.getByText(/No sources or fees/)).toBeTruthy();
  expect(view.queryByRole("table", { hidden: true })).toBeNull();
});

it("shows unrecorded balance changes and only mounts sources for the selected UTC day", async () => {
  const row = {
    level: "1–10",
    age: "30+ days",
    accounts: 2,
    events: 3,
    reps: 0,
    silver: 1200,
  };
  const rows = [
    { ...row, day: "2026-03-01", source: "Votes" },
    { ...row, day: "2026-03-02", source: "Quests" },
  ];
  const days = [
    {
      day: "2026-02-28",
      reps: { gross: 0, net: 0, delta: -74, unexplained: -74 },
      silver: { gross: 0, net: 0, delta: 0, unexplained: 0 },
    },
    {
      day: "2026-03-01",
      reps: { gross: 0, net: 0, delta: 0, unexplained: 0 },
      silver: { gross: 1200, net: 1200, delta: 1200, unexplained: 0 },
    },
  ];
  history.mockReturnValue({ data: { rows, days } });
  const view = render(<ActionLogScreen />);
  fireEvent.click(view.getByRole("button", { name: "Economy" }));
  fireEvent.click(await view.findByRole("button", { name: /View daily changes/ }));
  expect(view.getByText(/74 unexplained/)).toBeTruthy();
  expect(view.getByText("Quests")).toBeTruthy();
  expect(view.queryByText("Votes")).toBeNull();
  fireEvent.click(view.getByRole("combobox", { name: "Source day (UTC)" }));
  fireEvent.click(view.getByRole("option", { name: "2026-02-28 UTC" }));
  expect(view.getByText("No sources or fees recorded on 2026-02-28 UTC.")).toBeTruthy();
  expect(view.queryByRole("columnheader", { name: "Source" })).toBeNull();
  fireEvent.click(view.getByRole("combobox", { name: "Source day (UTC)" }));
  fireEvent.click(view.getByRole("option", { name: "2026-03-01 UTC" }));
  expect(view.getByText("Votes")).toBeTruthy();
  expect(view.queryByText("Quests")).toBeNull();
});
