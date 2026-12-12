import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, render, waitFor } from "@testing-library/react";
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
const subjects = vi.fn();
const events = vi.fn();
const push = vi.fn();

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
  contentQuery.mockReset().mockReturnValue({ data: { pages: [{ data: [] }] } });
  subjects.mockReset().mockReturnValue({
    data: [{ userId: "staff", username: "Staff", role: "OWNER", staffAccount: false }],
    isSuccess: true,
    refetch: vi.fn(),
  });
  events.mockReset().mockReturnValue({
    data: { pages: [{ data: [], nextCursor: null }] },
    refetch: vi.fn(),
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    logs: { getContentChanges: { useInfiniteQuery: contentQuery } },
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
  "keeps public logs available and ignores unauthorized staff-mode URLs (%s)",
  (viewerRole) => {
    role = viewerRole;
    params.set("view", "staff");
    const view = render(<ActionLogScreen />);
    expect(view.getByText("Content changes rows")).toBeTruthy();
    expect(view.queryByRole("link", { name: "Investigate staff" })).toBeNull();
    expect(contentQuery).toHaveBeenCalled();
    expect(subjects).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
  },
);

it.each(UserRoles.filter((value) => value !== "USER"))(
  "offers %s the investigation without starting its queries on the default log",
  (viewerRole) => {
    role = viewerRole;
    const view = render(<ActionLogScreen />);
    expect(
      view.getByRole("link", { name: "Investigate staff" }).getAttribute("href"),
    ).toBe("/manual/logs?view=staff");
    expect(contentQuery).toHaveBeenCalled();
    expect(subjects).not.toHaveBeenCalled();
    expect(events).not.toHaveBeenCalled();
  },
);

it("mounts only the investigation and returns to content changes with browser navigation", async () => {
  params.set("view", "staff");
  const view = render(<ActionLogScreen />);
  expect(
    await view.findByRole("combobox", { name: "Staff member or staff account" }),
  ).toBeTruthy();
  expect(view.getByRole("link", { name: "Content changes" }).getAttribute("href")).toBe(
    "/manual/logs",
  );
  expect(contentQuery).not.toHaveBeenCalled();
  expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
  expect(events.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  params.delete("view");
  const calls = subjects.mock.calls.length;
  view.rerender(<ActionLogScreen />);
  expect(view.getByText("Content changes rows")).toBeTruthy();
  expect(view.queryByRole("combobox")).toBeNull();
  expect(subjects).toHaveBeenCalledTimes(calls);
});

it("unmounts the investigation immediately when staff access is revoked", async () => {
  params.set("view", "staff");
  const view = render(<ActionLogScreen />);
  await view.findByRole("combobox", { name: "Staff member or staff account" });
  const calls = subjects.mock.calls.length;
  role = "USER";
  view.rerender(<ActionLogScreen />);
  await waitFor(() => expect(view.queryByRole("combobox")).toBeNull());
  expect(view.queryByRole("link", { name: "Content changes" })).toBeNull();
  expect(subjects).toHaveBeenCalledTimes(calls);
  expect(contentQuery).toHaveBeenCalled();
  expect(push).not.toHaveBeenCalled();
});

it("redirects the legacy audit entry to the Content Log investigation", () => {
  const redirect = vi.spyOn(navigation, "redirect").mockImplementation((href) => {
    throw new Error(href);
  });
  expect(() => LegacyAudit()).toThrow("/manual/logs?view=staff");
  expect(redirect).toHaveBeenCalledWith("/manual/logs?view=staff");
});
