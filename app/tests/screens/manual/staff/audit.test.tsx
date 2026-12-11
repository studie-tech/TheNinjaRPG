import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import * as requireRole from "@/hooks/useRequireRole";
import * as ContentBox from "@/layout/ContentBox";
import * as insights from "@/screens/manual/staff/StaffAuditInsights";
import { StaffAuditScreen } from "@/screens/manual/staff/StaffAuditScreen";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../../setup/browserGlobals";

const query = vi.fn();
const refetch = vi.fn();
const subjects = vi.fn();
const refetchSubjects = vi.fn();
beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  vi.spyOn(insights, "StaffAuditOverview").mockImplementation(
    ({ onAccount, onDay, onCategory, onRelationship }) => (
      <div>
        <button type="button" onClick={() => onAccount("player")}>
          Inspect Player
        </button>
        <button type="button" onClick={() => onDay("2026-12-09")}>
          Inspect activity date
        </button>
        <button type="button" onClick={() => onCategory("currency")}>
          Inspect currency
        </button>
        <button type="button" onClick={() => onRelationship("self")}>
          Inspect self
        </button>
      </div>
    ),
  );
  vi.spyOn(insights, "StaffAuditConnections").mockImplementation(({ onAccount }) => (
    <button type="button" onClick={() => onAccount("player", true)}>
      Inspect bank flow
    </button>
  ));
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, children, topRightContent }) => (
      <section>
        <h2>{title}</h2>
        <header>{topRightContent}</header>
        {children}
      </section>
    ),
  );
  vi.spyOn(requireRole, "useRequireRole").mockReturnValue({
    hasAccess: true,
    userData: { role: "OWNER" } as never,
  });
  query.mockReset();
  refetch.mockReset();
  refetchSubjects.mockReset();
  subjects.mockReset().mockReturnValue({
    isSuccess: true,
    refetch: refetchSubjects,
    data: [
      { userId: "staff", username: "Staff", role: "OWNER", staffAccount: false },
      {
        userId: "staff-account",
        username: "Support",
        role: "USER",
        staffAccount: true,
      },
    ],
  });
  query.mockReturnValue({
    data: { pages: [{ data: [], nextCursor: null }] },
    isPending: false,
    isError: false,
    refetch,
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    staffAudit: {
      getEvents: { useInfiniteQuery: query },
      getSubjects: { useQuery: subjects },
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
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});
/** Select through the shared searchable picker, using the same stable identity as the endpoint. */
const selectStaff = (
  view: ReturnType<typeof render>,
  name = "Staff · Owner",
  evidence = true,
) => {
  fireEvent.click(
    view.getByRole("combobox", { name: "Staff member or staff account" }),
  );
  fireEvent.click(view.getByRole("option", { name }));
  const tab = view.queryByRole("tab", { name: /^Evidence/ });
  if (evidence && tab) fireEvent.mouseDown(tab, { button: 0, ctrlKey: false });
};

it.each([undefined, "USER"])(
  "hides the audit and disables its queries without staff access (%s)",
  (role) => {
    vi.spyOn(requireRole, "useRequireRole").mockReturnValue({
      hasAccess: false,
      userData: role ? ({ role } as never) : undefined,
    });
    const view = render(<StaffAuditScreen />);
    expect(view.queryByText("Anti-Corruption")).toBeNull();
    expect(view.queryByRole("combobox")).toBeNull();
    expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
    expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  },
);
it("hides cached activity and stops queries when staff access is revoked", () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  vi.spyOn(requireRole, "useRequireRole").mockReturnValue({
    hasAccess: false,
    userData: { role: "USER", staffAccount: true } as never,
  });
  view.rerender(<StaffAuditScreen />);
  expect(view.queryByText("Anti-Corruption")).toBeNull();
  expect(view.queryByRole("combobox")).toBeNull();
  expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
});
it("starts with staff selection and keeps the activity query idle until a staff member selects activity", () => {
  const view = render(<StaffAuditScreen />);
  expect(view.getByText("Anti-Corruption")).toBeTruthy();
  expect(view.getByText("Whose activity would you like to review?")).toBeTruthy();
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  expect(view.queryByText(/No retained records match/)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "About these records" }));
  expect(view.getByText(/Sources retain different amounts of history/)).toBeTruthy();
});
it("scopes activity by stable identity and includes accounts without records", () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  expect(query.mock.calls.at(-1)?.[0]).toMatchObject({ participantId: "staff" });
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
  expect(view.getByText("Staff’s activity")).toBeTruthy();
  expect(view.getByText(/No retained records match/)).toBeTruthy();
  selectStaff(view, "Support · Staff account");
  expect(query.mock.calls.at(-1)?.[0]).toMatchObject({
    participantId: "staff-account",
  });
  expect(view.getByText("Support’s activity")).toBeTruthy();
  fireEvent.click(
    view.getByRole("combobox", { name: "Staff member or staff account" }),
  );
  expect(view.queryByRole("option", { name: "All staff activity" })).toBeNull();
});
it("clears a selected identity removed by a successful staff-list refresh", () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  subjects.mockReturnValue({
    data: [],
    isSuccess: true,
    isFetching: false,
    refetch: refetchSubjects,
  });
  view.rerender(<StaffAuditScreen />);
  expect(view.getByText("Whose activity would you like to review?")).toBeTruthy();
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  expect(view.queryByRole("heading", { name: "All staff activity" })).toBeNull();
});
it("preserves a selected identity while the staff list is loading or unavailable", () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  for (const status of [
    { isSuccess: true, isFetching: true },
    { isSuccess: false, isFetching: false, isError: true },
  ]) {
    subjects.mockReturnValue({ data: [], refetch: refetchSubjects, ...status });
    view.rerender(<StaffAuditScreen />);
    expect(query.mock.calls.at(-1)?.[0]).toMatchObject({ participantId: "staff" });
    expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
    expect(
      view.getByRole("heading", { name: "Selected account’s activity" }),
    ).toBeTruthy();
    expect(
      view.getByRole("combobox", { name: "Staff member or staff account" }).textContent,
    ).toContain("Selected account");
    expect(view.queryByRole("heading", { name: "All staff activity" })).toBeNull();
  }
});
it("recovers a failed staff picker while keeping activity disabled", () => {
  const retry = vi.fn();
  subjects.mockReturnValue({ isError: true, isFetching: false, refetch: retry });
  const view = render(<StaffAuditScreen />);
  fireEvent.click(view.getByRole("button", { name: "Try staff list again" }));
  expect(retry).toHaveBeenCalled();
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
});
it("rejects reversed dates locally and exposes a way to reset filters", () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.change(
    view.getByText("From (UTC)").parentElement!.querySelector("input")!,
    {
      target: { value: "2026-12-10" },
    },
  );
  fireEvent.change(
    view.getByText("Through (UTC)").parentElement!.querySelector("input")!,
    {
      target: { value: "2026-12-08" },
    },
  );
  expect(view.getByRole("alert", { hidden: true }).textContent).toContain(
    "on or after",
  );
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  fireEvent.click(view.getByRole("button", { name: "Reset filters" }));
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
  expect(query.mock.calls.at(-1)?.[0]).toMatchObject({ participantId: "staff" });
});
it("keeps a corrected range disabled until the applied dates are valid", async () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  const from = view.getByText("From (UTC)").parentElement!.querySelector("input")!;
  const through = view
    .getByText("Through (UTC)")
    .parentElement!.querySelector("input")!;
  fireEvent.change(from, { target: { value: "2026-12-10" } });
  fireEvent.change(through, { target: { value: "2026-12-08" } });
  await waitFor(() => expect(query.mock.calls.at(-1)?.[0].endDate).toBe("2026-12-08"));
  fireEvent.change(through, { target: { value: "2026-12-12" } });
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  expect(
    view
      .getByRole("button", { name: "Refresh activity", hidden: true })
      .hasAttribute("disabled"),
  ).toBe(true);
  await waitFor(() => expect(query.mock.calls.at(-1)?.[0].endDate).toBe("2026-12-12"));
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
});
it("refreshes the staff list before selection and both queries after selection", () => {
  const view = render(<StaffAuditScreen />);
  fireEvent.click(view.getByRole("button", { name: "Refresh activity" }));
  expect(refetchSubjects).toHaveBeenCalledTimes(1);
  expect(refetch).not.toHaveBeenCalled();
  selectStaff(view);
  fireEvent.click(view.getByRole("button", { name: "Refresh activity" }));
  expect(refetchSubjects).toHaveBeenCalledTimes(2);
  expect(refetch).toHaveBeenCalledTimes(1);
});
it("shows recoverable loading errors without presenting an empty history as success", () => {
  query.mockReturnValue({ isPending: false, isError: true, refetch });
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  expect(view.getByRole("alert").textContent).toContain("Could not load");
  expect(view.queryByText(/No retained records match/)).toBeNull();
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
  selectStaff(view);
  const paging = view.getByRole("button", {
    name: "Load 50 more entries into every view",
  });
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

it("shows source evidence, status and UTC time without claiming a completed transfer", () => {
  const view = renderRecord({
    kind: "AUCTION_OFFER",
    source: "AuctionOffer",
    status: "ACTIVE",
    summary: "Offer of 500 ryo; delivery is not recorded by this offer.",
  });
  expect(view.getByText("Auction Offer")).toBeTruthy();
  expect(view.getByText("Active")).toBeTruthy();
  expect(view.getByText("AuctionOffer")).toBeTruthy();
  expect(view.getByText(/delivery is not recorded/)).toBeTruthy();
  expect(view.getByText("2026-12-09 12:00:00 UTC").getAttribute("datetime")).toBe(
    "2026-12-09T12:00:00.000Z",
  );
  expect(view.queryByText(/committed|logging starts|backfilled/i)).toBeNull();
});

it("shows the first three safe facts while mounting full record details only on expansion", () => {
  const view = renderRecord({
    details: [
      { label: "Amount", value: "500 ryo" },
      { label: "Type", value: "bank" },
      { label: "Role", value: "USER → OWNER" },
      { label: "Additional evidence", value: "Details beyond the compact summary" },
    ],
  });
  const details = view.getByText("Record details").closest("details")!;
  expect(view.queryByText("bank-record-id")).toBeNull();
  expect(view.getByText("500 ryo")).toBeTruthy();
  expect(view.getByText("bank")).toBeTruthy();
  expect(view.getByText("USER → OWNER")).toBeTruthy();
  expect(view.queryByText("Details beyond the compact summary")).toBeNull();
  details.open = true;
  fireEvent(details, new window.Event("toggle"));
  expect(view.getByText("bank-record-id")).toBeTruthy();
  expect(view.getAllByText("500 ryo")).toHaveLength(2);
  expect(view.getByText("Details beyond the compact summary")).toBeTruthy();
  details.open = false;
  fireEvent(details, new window.Event("toggle"));
  expect(view.getByText("500 ryo")).toBeTruthy();
  expect(view.queryByText("bank-record-id")).toBeNull();
  expect(view.queryByText("Details beyond the compact summary")).toBeNull();
});

it("bounds the compact facts and preserves full values in their title", () => {
  const value = "Long safe fact ".repeat(100);
  const view = renderRecord({
    details: Array.from({ length: 100 }, (_, index) => ({
      label: `Fact ${index}`,
      value: index === 0 ? value : String(index),
    })),
  });
  const fact = view.getByText(value.trim()).parentElement!;
  expect(fact.getAttribute("title")).toBe(`Fact 0: ${value}`);
  expect(fact.classList.contains("line-clamp-2")).toBe(true);
  expect(view.container.querySelectorAll("article dd")).toHaveLength(3);
  expect(view.queryByText("Fact 3:")).toBeNull();
});

it("renders only the public evidence fields rather than arbitrary record payloads", () => {
  const event = {
    ...record(),
    reason: "private support request",
    paymentReference: "private payment reference",
    security: "private security data",
  };
  query.mockReturnValue(result([event]));
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  const details = view.getByText("Record details").closest("details")!;
  details.open = true;
  fireEvent(details, new window.Event("toggle"));
  expect(
    view.queryByText(
      /private support request|private payment reference|private security data/,
    ),
  ).toBeNull();
  expect(view.queryByText(/correlation|policy|receipt/i)).toBeNull();
});

it("links only attributed accounts using their current names", () => {
  const view = renderRecord({
    actorId: "staff",
    actorName: "Staff",
    targetId: "player",
    targetName: "Player",
  });
  expect(view.getByRole("link", { name: "Staff" }).getAttribute("href")).toBe(
    "/userid/staff",
  );
  expect(view.getByRole("link", { name: "Player" }).getAttribute("href")).toBe(
    "/userid/player",
  );
});

it("leaves missing attribution unlinked", () => {
  const view = renderRecord({
    actorId: null,
    targetId: null,
    actorName: null,
    targetName: null,
  });
  expect(view.container.querySelectorAll("article a")).toHaveLength(0);
});

it("paginates retained records with the opaque source cursor", () => {
  const fetchNextPage = vi.fn();
  const cursor = {
    at: "2026-12-09T12:00:00.000Z",
    source: "BankTransfers",
    id: "bank-record-id",
  };
  const page = { data: [record()], nextCursor: cursor };
  query.mockReturnValue({
    ...result([]),
    data: { pages: [page] },
    hasNextPage: true,
    fetchNextPage,
  });
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  expect(query.mock.calls.at(-1)?.[1].getNextPageParam(page)).toBe(cursor);
  fireEvent.click(
    view.getByRole("button", { name: "Load 50 more entries into every view" }),
  );
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
  query.mockReturnValue({
    ...result([]),
    data: {
      pages: [
        page,
        {
          data: [record({ id: "older-record", summary: "Older retained record" })],
          nextCursor: null,
        },
      ],
    },
    hasNextPage: false,
  });
  view.rerender(<StaffAuditScreen />);
  expect(view.getByText("Recorded bank transfer")).toBeTruthy();
  expect(view.getByText("Older retained record")).toBeTruthy();
  expect(
    view.queryByRole("button", { name: "Load 50 more entries into every view" }),
  ).toBeNull();
});

it("filters by activity source while preserving the selected account", async () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.click(view.getByText("All event types"));
  fireEvent.click(view.getByRole("option", { name: "Recruitment" }));
  await waitFor(() =>
    expect(query.mock.calls.at(-1)?.[0]).toMatchObject({
      participantId: "staff",
      kind: "RECRUITMENT",
    }),
  );
});

it.each([
  { field: "search", label: "Record or related ID", value: "bank-record" },
  { field: "kind", label: "All event types", value: "RECRUITMENT" },
  { field: "startDate", label: "From (UTC)", value: "2026-12-01" },
  { field: "endDate", label: "Through (UTC)", value: "2026-12-10" },
])(
  "returns to the first evidence page when $field changes",
  async ({ field, label, value }) => {
    const entries = Array.from({ length: 45 }, (_, index) =>
      record({ id: `record-${index}`, summary: `Evidence ${index}` }),
    );
    query.mockImplementation((input) =>
      result(input[field] === value ? entries.slice(0, 25) : entries),
    );
    const view = render(<StaffAuditScreen />);
    selectStaff(view);
    fireEvent.click(view.getByRole("button", { name: "Next evidence" }));
    fireEvent.click(view.getByRole("button", { name: "Next evidence" }));
    expect(view.getByText("41–45 of 45")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Filter" }));
    if (field === "kind") {
      fireEvent.click(view.getByText(label));
      fireEvent.click(view.getByRole("option", { name: "Recruitment" }));
    } else {
      fireEvent.change(view.getByText(label).parentElement!.querySelector("input")!, {
        target: { value },
      });
    }
    await waitFor(() => expect(query.mock.calls.at(-1)?.[0][field]).toBe(value));
    await waitFor(() => expect(view.getByText("1–20 of 25")).toBeTruthy());
    expect(view.container.querySelectorAll("article")).toHaveLength(20);
    expect(view.getByText("Evidence 0")).toBeTruthy();
  },
);

it.each([1, 25])(
  "clamps the evidence page when the same query refreshes to %s records",
  (count) => {
    const entries = Array.from({ length: 45 }, (_, index) =>
      record({ id: `record-${index}`, summary: `Evidence ${index}` }),
    );
    query.mockReturnValue(result(entries));
    const view = render(<StaffAuditScreen />);
    selectStaff(view);
    fireEvent.click(view.getByRole("button", { name: "Next evidence" }));
    fireEvent.click(view.getByRole("button", { name: "Next evidence" }));
    fireEvent.click(view.getByRole("button", { name: "Refresh activity" }));
    expect(refetch).toHaveBeenCalledTimes(1);
    query.mockReturnValue(result(entries.slice(0, count)));
    view.rerender(<StaffAuditScreen />);
    expect(view.container.querySelectorAll("article")).toHaveLength(
      count === 1 ? 1 : 5,
    );
    expect(view.getByText(`Evidence ${count === 1 ? 0 : 20}`)).toBeTruthy();
    if (count > 20) {
      expect(view.getByText("21–25 of 25")).toBeTruthy();
      fireEvent.click(view.getByRole("button", { name: "Previous evidence" }));
      expect(view.getByText("Evidence 0")).toBeTruthy();
    }
    query.mockReturnValue(result(entries));
    view.rerender(<StaffAuditScreen />);
    expect(view.getByText("1–20 of 45")).toBeTruthy();
  },
);

it("keeps the current evidence page when more history is loaded", () => {
  const entries = Array.from({ length: 65 }, (_, index) =>
    record({ id: `record-${index}`, summary: `Evidence ${index}` }),
  );
  const fetchNextPage = vi.fn();
  query.mockReturnValue({
    ...result(entries.slice(0, 45)),
    hasNextPage: true,
    fetchNextPage,
  });
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  fireEvent.click(view.getByRole("button", { name: "Next evidence" }));
  fireEvent.click(view.getByRole("button", { name: "Next evidence" }));
  fireEvent.click(
    view.getByRole("button", { name: "Load 50 more entries into every view" }),
  );
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
  query.mockReturnValue(result(entries));
  view.rerender(<StaffAuditScreen />);
  expect(view.getByText("41–60 of 65")).toBeTruthy();
  expect(view.getByText("Evidence 40")).toBeTruthy();
  expect(view.container.querySelectorAll("article")).toHaveLength(20);
});

it("switches the query identity without carrying another account's records into the selection", () => {
  query.mockImplementation((input) =>
    input.participantId === "staff"
      ? result([record()])
      : { ...result([]), isPending: true },
  );
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  expect(view.getByText("Recorded bank transfer")).toBeTruthy();
  selectStaff(view, "Support · Staff account");
  expect(query.mock.calls.at(-1)?.[0].participantId).toBe("staff-account");
  expect(query.mock.calls.at(-1)?.[1].placeholderData).toBeUndefined();
  expect(view.queryByText("Recorded bank transfer")).toBeNull();
  expect(view.getByText("Loading recorded activity")).toBeTruthy();
});

it.each([
  { field: "search", label: "Record or related ID", value: "bank-record" },
  { field: "startDate", label: "From (UTC)", value: "2026-12-01" },
  { field: "endDate", label: "Through (UTC)", value: "2026-12-10" },
])(
  "refresh waits for the visible $field filter to apply",
  async ({ field, label, value }) => {
    const view = render(<StaffAuditScreen />);
    selectStaff(view);
    fireEvent.click(view.getByRole("button", { name: "Filter" }));
    const input = view.getByText(label).parentElement!.querySelector("input")!;
    fireEvent.change(input, { target: { value } });
    const refresh = view.getByRole("button", {
      name: "Refresh activity",
      hidden: true,
    });
    expect(refresh.hasAttribute("disabled")).toBe(true);
    fireEvent.click(refresh);
    expect(refetch).not.toHaveBeenCalled();
    await waitFor(() => expect(query.mock.calls.at(-1)?.[0][field]).toBe(value));
    expect(refresh.hasAttribute("disabled")).toBe(false);
    fireEvent.click(refresh);
    expect(refetch).toHaveBeenCalledTimes(1);
  },
);

/** Retained source records carry their actual status rather than synthesized delivery facts. */
function record(overrides: Partial<AuditEntry> = {}): AuditEntry {
  return {
    id: "BankTransfers:bank-record-id",
    sourceId: "bank-record-id",
    source: "BankTransfers",
    kind: "BANK_TRANSFER",
    at: new Date("2026-12-09T12:00:00Z"),
    status: "RECORDED",
    summary: "Recorded bank transfer",
    actorId: "staff",
    targetId: "player",
    actorName: "Staff",
    targetName: "Player",
    details: [],
    ...overrides,
  };
}

function result(data: AuditEntry[]) {
  return {
    data: { pages: [{ data, nextCursor: null }] },
    isPending: false,
    isError: false,
    refetch,
  };
}

function renderRecord(overrides: Partial<AuditEntry>) {
  query.mockReturnValue(result([record(overrides)]));
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  return view;
}

type AuditEntry = RouterOutputs["staffAudit"]["getEvents"]["data"][number];

it("starts the investigation in overview and drills account links into their evidence", () => {
  query.mockReturnValue(
    result([
      record(),
      record({ id: "another", targetId: "other", targetName: "Other" }),
    ]),
  );
  const view = render(<StaffAuditScreen />);
  selectStaff(view, "Staff · Owner", false);
  expect(
    view.getByRole("tab", { name: "Overview" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(view.getByText("2 matching / 2 loaded entries.")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Inspect Player" }));
  expect(
    view.getByRole("tab", { name: "Evidence (1)" }).getAttribute("aria-selected"),
  ).toBe("true");
  expect(view.getByRole("link", { name: "Player" })).toBeTruthy();
  expect(view.queryByRole("link", { name: "Other" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: /Clear drill-down/ }));
  expect(view.getByRole("tab", { name: "Evidence (2)" })).toBeTruthy();
});

it("distinguishes partial loaded evidence from a complete retained-history window", () => {
  query.mockReturnValue({ ...result([record()]), hasNextPage: true });
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  expect(view.getByText(/More history is available/)).toBeTruthy();
  expect(query.mock.calls.at(-1)?.[0].limit).toBe(50);
  expect(
    view
      .getByRole("button", { name: "Largest amount (choose currency) first" })
      .hasAttribute("disabled"),
  ).toBe(true);
});

it("passes oldest history ordering to the endpoint without changing the audit identity", async () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.click(view.getByText("Newest first"));
  fireEvent.click(view.getByRole("option", { name: "Oldest first" }));
  await waitFor(() =>
    expect(query.mock.calls.at(-1)?.[0]).toMatchObject({
      participantId: "staff",
      order: "oldest",
    }),
  );
});

it("focuses a loaded name without sending the evidence search to the database", async () => {
  query.mockReturnValue(
    result([record(), record({ id: "other", targetName: "Another player" })]),
  );
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  fireEvent.click(view.getByRole("button", { name: "Filter" }));
  fireEvent.change(
    view.getByRole("textbox", { name: "Search loaded names & changes" }),
    { target: { value: "Another" } },
  );
  await waitFor(() =>
    expect(view.getByRole("tab", { name: "Evidence (1)", hidden: true })).toBeTruthy(),
  );
  expect(query.mock.calls.at(-1)?.[0].text).toBeUndefined();
});

it("keeps a bank-flow drill-down limited to its transfer evidence", () => {
  query.mockReturnValue(
    result([
      record({
        details: [
          { label: "Amount", value: "1000" },
          { label: "Type", value: "bank" },
        ],
      }),
      record({
        id: "silver",
        source: "ActionLog",
        kind: "ACTION_LOG",
        details: [{ label: "Recorded action", value: "Adjusted Seichi Silver by 200" }],
      }),
    ]),
  );
  const view = render(<StaffAuditScreen />);
  selectStaff(view, "Staff · Owner", false);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Connections" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(view.getByRole("button", { name: "Inspect bank flow" }));
  expect(view.getByRole("tab", { name: "Evidence (1)" })).toBeTruthy();
  expect(
    view.getByRole("button", { name: "Largest Ryo first" }).hasAttribute("disabled"),
  ).toBe(false);
  expect(view.queryByText("Adjusted Seichi Silver by 200")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: /Clear drill-down/ }));
  expect(view.getByRole("tab", { name: "Evidence (2)" })).toBeTruthy();
});
