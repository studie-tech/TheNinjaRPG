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
const itemHistory = vi.fn();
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
  itemHistory.mockReset().mockReturnValue({ data: { pages: [] } });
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
      getItemHistory: { useInfiniteQuery: itemHistory },
    },
    item: {
      getAllNames: { useQuery: () => ({ data: [{ id: "egg", name: "Pengu Egg" }] }) },
    },
    quests: {
      getAllNames: {
        useQuery: () => ({
          data: [
            { id: "winter", name: "Winter" },
            { id: "winter-abc123", name: "Winter - copy" },
            { id: "winter-def456", name: "Winter - copy" },
          ],
        }),
      },
    },
    profile: {
      searchUsers: {
        useQuery: () => ({ data: [{ userId: "ninja", username: "Ninja" }] }),
      },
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
    params.set("view", "items");
    const view = render(<ActionLogScreen />);
    expect(view.getByText("Content changes rows")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Select staff member" })).toBeNull();
    expect(view.queryByRole("link", { name: "Item history" })).toBeNull();
    expect(itemHistory).not.toHaveBeenCalled();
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
    expect(contentQuery).toHaveBeenCalled();
    expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
    expect(events).not.toHaveBeenCalled();
    expect(view.queryByRole("link", { name: "Investigate staff" })).toBeNull();
  },
);

it("selects only non-USER staff from the header and keeps one header mounted across views", async () => {
  const view = render(<ActionLogScreen />);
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

it("waits for a selection and combines item and quest filters", async () => {
  const view = render(<ActionLogScreen />);
  expect(view.getByRole("link", { name: "Item history" }).getAttribute("href")).toBe(
    "/manual/logs?view=items",
  );
  expect(itemHistory).not.toHaveBeenCalled();
  params.set("view", "items");
  view.rerender(<ActionLogScreen />);
  fireEvent.click(await view.findByRole("combobox", { name: "Item" }));
  expect(itemHistory.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  fireEvent.click(view.getByRole("option", { name: "Pengu Egg" }));
  fireEvent.click(view.getByRole("combobox", { name: "Quest" }));
  fireEvent.click(view.getByRole("option", { name: "Winter" }));
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({
    itemId: "egg",
    questId: "winter",
  });
  expect(itemHistory.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
});

it("distinguishes cloned quests while filtering by the full ID", async () => {
  params.set("view", "items");
  const view = render(<ActionLogScreen />);
  fireEvent.click(await view.findByRole("combobox", { name: "Quest" }));
  expect(view.getByRole("option", { name: "Winter - copy · abc123" })).toBeTruthy();
  fireEvent.click(view.getByRole("option", { name: "Winter - copy · def456" }));
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({
    questId: "winter-def456",
  });
});

it("narrows player history to a deleted item and clears only the item filter", async () => {
  params.set("view", "items");
  const row = {
    userId: "ninja",
    createdAt: new Date(0),
    kind: "DELETE",
    quantity: 1,
    chance: null,
    roll: null,
  };
  itemHistory.mockReturnValue({
    data: {
      pages: [
        {
          data: [
            { ...row, id: "a", itemId: "retired", itemName: null },
            { ...row, id: "b", itemId: "egg", itemName: "Pengu Egg" },
          ],
        },
      ],
    },
  });
  const view = render(<ActionLogScreen />);
  fireEvent.change(await view.findByPlaceholderText("Search player"), {
    target: { value: "Ninja" },
  });
  fireEvent.click(view.getByRole("button", { name: /Ninja/ }));
  for (const summary of view.getAllByText("Deleted")) fireEvent.click(summary);
  fireEvent.click(view.getByRole("button", { name: "Filter by this item" }));
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({
    itemId: "retired",
    userId: "ninja",
  });
  expect(view.queryByRole("button", { name: "Filter by this item" })).toBeNull();
  const item = view.getByRole("combobox", { name: "Item" });
  expect(item.textContent).toBe("retired");
  fireEvent.click(item);
  fireEvent.click(view.getByRole("option", { name: "Any item" }));
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({
    itemId: undefined,
    userId: "ninja",
  });
});

it("lets moderators filter by an unlisted quest from a rare roll and clear it", async () => {
  role = "MODERATOR";
  params.set("view", "items");
  params.set("itemId", "egg");
  const row = {
    id: "miss",
    itemId: "egg",
    questId: "special",
    questName: "Winter surprise",
    userId: "ninja",
    createdAt: new Date(0),
    kind: "ROLL_MISS",
    quantity: 0,
    chance: 0.01,
    roll: 23,
  };
  itemHistory.mockReturnValue({ data: { pages: [{ data: [row] }] } });
  const view = render(<ActionLogScreen />);
  await view.findByText("1 event loaded");
  expect(
    view.getByText(/0 of 1 loaded roll succeeded .*0\.0% vs\. 0\.01% expected/),
  ).toBeTruthy();
  fireEvent.click(view.getByText("Roll missed"));
  fireEvent.click(view.getByRole("button", { name: "Filter by this quest" }));
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({
    itemId: "egg",
    questId: "special",
  });
  const quest = view.getByRole("combobox", { name: "Quest" });
  expect(quest.textContent).toBe("Winter surprise");
  fireEvent.click(quest);
  fireEvent.click(view.getByRole("option", { name: "Any quest" }));
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({
    itemId: "egg",
    questId: undefined,
  });
});

it("keeps loaded events and retries the failed page of older events", async () => {
  params.set("view", "items");
  params.set("itemId", "egg");
  const fetchNextPage = vi.fn();
  const refetch = vi.fn();
  const row = {
    id: "claim",
    itemId: "egg",
    kind: "GRANT",
    quantity: 1,
    createdAt: new Date(0),
    chance: null,
    roll: null,
  };
  itemHistory.mockReturnValue({
    data: { pages: [{ data: [row] }] },
    hasNextPage: true,
    isError: true,
    isFetchNextPageError: true,
    fetchNextPage,
    refetch,
  });
  const view = render(<ActionLogScreen />);
  expect((await view.findByRole("alert")).textContent).toBe(
    "Could not load older events.",
  );
  expect(view.getByText("Claimed")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Retry loading older events" }));
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
  expect(refetch).not.toHaveBeenCalled();
});

it("counts offered rewards once across pages and hides the rate on filtered outcomes", async () => {
  params.set("view", "items");
  params.set("itemId", "egg");
  const row = {
    itemId: "egg",
    itemName: "Pengu Egg",
    quantity: 3,
    userId: "ninja",
    createdAt: new Date(0),
    chance: 5,
  };
  itemHistory.mockReturnValue({
    data: {
      pages: [
        {
          data: [
            { ...row, id: "claim", kind: "GRANT", chance: null },
            { ...row, id: "offer", kind: "OFFER", roll: 1 },
          ],
        },
        { data: [{ ...row, id: "miss", kind: "ROLL_MISS", roll: 72 }] },
      ],
    },
  });
  const view = render(<ActionLogScreen />);
  await view.findByText(/1 of 2 loaded rolls/);
  expect(view.getByText("3 events loaded")).toBeTruthy();
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({ itemId: "egg" });
  expect(view.getByText("Claimed")).toBeTruthy();
  expect(view.getByText("Offered")).toBeTruthy();
  expect(view.getByText("Roll 72%")).toBeTruthy();
  fireEvent.click(view.getByRole("combobox", { name: "Event" }));
  fireEvent.click(view.getByRole("option", { name: "Roll missed" }));
  expect(itemHistory.mock.calls.at(-1)?.[0]).toMatchObject({ kind: "ROLL_MISS" });
  expect(view.queryByText(/loaded rolls/)).toBeNull();
});

it("counts a shared reward roll once across tracked items and pages", async () => {
  params.set("view", "items");
  const row = {
    userId: "ninja",
    questId: "winter",
    referenceId: "payout",
    createdAt: new Date(0),
    quantity: 1,
    chance: 60,
    roll: 25,
    kind: "REWARD",
  };
  itemHistory.mockReturnValue({
    data: {
      pages: [
        { data: [{ ...row, id: "a", itemId: "egg" }] },
        {
          data: [
            { ...row, id: "b", itemId: "feather" },
            { ...row, id: "c", itemId: "ice", kind: "ROLL_MISS", chance: 40, roll: 75 },
          ],
        },
      ],
    },
  });
  const view = render(<ActionLogScreen />);
  fireEvent.click(await view.findByRole("combobox", { name: "Quest" }));
  fireEvent.click(view.getByRole("option", { name: "Winter" }));
  expect(
    view.getByText(/1 of 2 loaded rolls succeeded .*50.0% vs. 50.0% expected/),
  ).toBeTruthy();
  expect(view.getByText(/2 granted/)).toBeTruthy();
});
