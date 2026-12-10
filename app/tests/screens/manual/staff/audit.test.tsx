import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import * as requireRole from "@/hooks/useRequireRole";
import * as ContentBox from "@/layout/ContentBox";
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
const selectStaff = (view: ReturnType<typeof render>, name = "Staff · Owner") => {
  fireEvent.click(
    view.getByRole("combobox", { name: "Staff member or staff account" }),
  );
  fireEvent.click(view.getByRole("option", { name }));
};

it.each([undefined, "USER"])(
  "hides the ledger and disables its queries without staff access (%s)",
  (role) => {
    vi.spyOn(requireRole, "useRequireRole").mockReturnValue({
      hasAccess: false,
      userData: role ? ({ role } as never) : undefined,
    });
    const view = render(<StaffAuditScreen />);
    expect(view.queryByText("Staff audit")).toBeNull();
    expect(view.queryByRole("combobox")).toBeNull();
    expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
    expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  },
);
it("hides cached receipts and stops queries when staff access is revoked", () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view, "All staff activity");
  vi.spyOn(requireRole, "useRequireRole").mockReturnValue({
    hasAccess: false,
    userData: { role: "USER", staffAccount: true } as never,
  });
  view.rerender(<StaffAuditScreen />);
  expect(view.queryByText("Staff audit")).toBeNull();
  expect(view.queryByRole("combobox")).toBeNull();
  expect(subjects.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
});
it("starts with staff selection and keeps the ledger query idle until a staff member selects activity", () => {
  const view = render(<StaffAuditScreen />);
  expect(view.getByText("Staff audit")).toBeTruthy();
  expect(view.getByText("Whose activity would you like to review?")).toBeTruthy();
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: false });
  expect(view.queryByText(/No committed events match/)).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "About this ledger" }));
  expect(view.getByText(/Historical text logs are incomplete/)).toBeTruthy();
});
it("scopes receipts by stable staff identity and offers all staff activity", () => {
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  expect(query.mock.calls.at(-1)?.[0]).toMatchObject({ participantId: "staff" });
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
  expect(view.getByText("Staff’s activity")).toBeTruthy();
  selectStaff(view, "Support · Staff account");
  expect(query.mock.calls.at(-1)?.[0]).toMatchObject({
    participantId: "staff-account",
  });
  selectStaff(view, "All staff activity");
  expect(query.mock.calls.at(-1)?.[0].participantId).toBeUndefined();
  expect(view.getByRole("heading", { name: "All staff activity" })).toBeTruthy();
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
  selectStaff(view, "All staff activity");
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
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
it("recovers a failed staff picker without blocking the all-activity option", () => {
  const retry = vi.fn();
  subjects.mockReturnValue({ isError: true, isFetching: false, refetch: retry });
  const view = render(<StaffAuditScreen />);
  fireEvent.click(view.getByRole("button", { name: "Try staff list again" }));
  expect(retry).toHaveBeenCalled();
  selectStaff(view, "All staff activity");
  expect(query.mock.calls.at(-1)?.[1]).toMatchObject({ enabled: true });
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
it("shows recoverable loading errors without presenting an empty ledger as success", () => {
  query.mockReturnValue({ isPending: false, isError: true, refetch });
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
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
  selectStaff(view);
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
  selectStaff(view);
  expect(view.getByText("Test blade: 1 affected by adjustment")).toBeTruthy();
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

it("summarizes large grants using delivered quantities without mounting copy rows", () => {
  const view = renderReceipt({
    kind: "WAREHOUSE_WITHDRAWAL",
    assets: Array.from({ length: 2000 }, (_, index) => ({
      type: "item",
      name: "Test blade",
      operation: "grant",
      definitionId: "blade-definition",
      instanceId: `blade-copy-${index}`,
      quantity: 2,
      quantityBefore: 7,
      quantityAfter: 9,
      party: "target",
    })),
  });
  expect(view.getByText("Test blade: 4,000 granted to Player")).toBeTruthy();
  expect(view.queryByText(/Definition: blade-definition/)).toBeNull();
  expect(view.queryByText(/Copy: blade-copy-/)).toBeNull();
  expect(view.container.querySelectorAll("article p").length).toBe(1);
});

it("limits visible asset summaries while keeping all definitions in expanded details", () => {
  const view = renderReceipt({
    assets: ["Blade", "Potion", "Scroll", "Armor"].map((name) => ({
      type: "item",
      name,
      operation: "grant",
      definitionId: `${name}-definition`,
      instanceId: `${name}-copy`,
      quantity: 1,
    })),
  });
  expect(view.getByText("Blade: 1 granted · Potion: 1 granted · +2 more")).toBeTruthy();
  expect(view.queryByText(/Scroll: 1 granted/)).toBeNull();
  const details = view.getByText("Receipt and asset details (4)").closest("details")!;
  details.open = true;
  fireEvent(details, new window.Event("toggle"));
  expect(view.getByText("Scroll: 1 granted")).toBeTruthy();
  expect(view.getByText(/Copy: Armor-copy/)).toBeTruthy();
});

it.each([
  {
    kind: "ITEM_MERGE",
    quantities: [
      [1, 1],
      [0, 0],
    ],
    summary: "1 stack → 1 stack",
    units: "1 unit",
  },
  {
    kind: "ITEM_SPLIT",
    quantities: [
      [6, 2],
      [0, 4],
    ],
    summary: "1 stack → 2 stacks",
    units: "6 units",
  },
  {
    kind: "ITEM_MERGE",
    quantities: [
      [2, 6],
      [4, 0],
    ],
    summary: "2 stacks → 1 stack",
    units: "6 units",
  },
])(
  "shows conserved units and stack counts for $kind",
  ({ kind, quantities, summary, units }) => {
    const view = renderReceipt({
      kind,
      assets: quantities.map(([before, after], index) => ({
        type: "item",
        name: "Test blade",
        operation: before === 0 ? "grant" : "adjust",
        definitionId: "blade-definition",
        instanceId: `blade-copy-${index}`,
        quantity: after! - before!,
        quantityBefore: before,
        quantityAfter: after,
      })),
    });
    expect(view.getByText(`Test blade: ${units}, ${summary}`)).toBeTruthy();
    expect(view.queryByText(/Definition: blade-definition/)).toBeNull();
  },
);

it.each([
  {
    part: "first",
    quantities: Array.from({ length: 2000 }, (_, index) => [1, index === 0 ? 2001 : 0]),
    units: 2001,
    inputs: 2001,
    outputs: 1,
  },
  { part: "last", quantities: [[1, 0]], units: 2001, inputs: 2001, outputs: 1 },
  {
    part: "balanced",
    quantities: Array.from({ length: 2000 }, () => [10, 10]),
    units: 20010,
    inputs: 2002,
    outputs: 2001,
  },
])(
  "shows full merge totals for an isolated $part partial receipt without loading its siblings",
  ({ quantities, units, inputs, outputs }) => {
    const view = renderReceipt({
      kind: "ITEM_MERGE",
      changes: [
        { field: "quantity", before: units, after: units },
        { field: "inventory", before: inputs, after: outputs },
        { field: "money", effect: "delta", before: null, after: 2 },
      ],
      assets: quantities.map(([before, after], index) => ({
        type: "item",
        name: "Test blade",
        operation: "adjust",
        definitionId: "blade-definition",
        instanceId: `blade-copy-${index}`,
        quantity: after! - before!,
        quantityBefore: before,
        quantityAfter: after,
      })),
    });
    expect(
      view.getByText(
        `Test blade: merge total ${units.toLocaleString("en-US")} units, ${inputs.toLocaleString("en-US")} stacks → ${outputs.toLocaleString("en-US")} ${outputs === 1 ? "stack" : "stacks"} (partial receipt)`,
      ),
    ).toBeTruthy();
    expect(view.container.querySelectorAll("article p").length).toBe(1);
    expect(view.getByText("Pocket ryo").closest("li")!.textContent).toBe(
      "Pocket ryo: +2",
    );
    expect(view.container.querySelectorAll("article li").length).toBe(1);
    expect(view.queryByText(/Copy: blade-copy-/)).toBeNull();
    const details = view
      .getByText(`Receipt and asset details (${quantities.length})`)
      .closest("details")!;
    details.open = true;
    fireEvent(details, new window.Event("toggle"));
    expect(view.getByText(/Copy: blade-copy-0$/)).toBeTruthy();
  },
);

it.each([
  {
    operation: "remove" as const,
    description: "removed from Staff",
    party: "actor" as const,
  },
  {
    operation: "adjust" as const,
    description: "affected by adjustment for Player",
    party: "target" as const,
  },
  {
    operation: "grant" as const,
    description: "granted to Player",
    party: "target" as const,
  },
  {
    operation: "transfer" as const,
    description: "transferred to Staff",
    party: "actor" as const,
  },
])(
  "describes the $operation party in the summary and full receipt",
  ({ operation, description, party }) => {
    const view = renderReceipt({
      assets: [
        {
          type: "item",
          name: "Test blade",
          operation,
          party,
          quantity: 3,
          definitionId: "blade",
          instanceId: "copy",
        },
      ],
    });
    expect(view.getByText(`Test blade: 3 ${description}`)).toBeTruthy();
    const details = view.getByText("Receipt and asset details (1)").closest("details")!;
    details.open = true;
    fireEvent(details, new window.Event("toggle"));
    expect(view.getAllByText(`Test blade: 3 ${description}`)).toHaveLength(2);
  },
);

it("uses generic asset types for unnamed fingerprints and retains deleted participants without links", () => {
  const view = renderReceipt({
    actorId: null,
    targetId: null,
    actorName: "Deleted player",
    targetName: "Deleted player",
    assets: [
      {
        type: "bloodlineReskin",
        operation: "remove",
        definitionId: "hidden-fingerprint",
        instanceId: null,
        quantity: -1,
        party: "actor",
      },
    ],
  });
  expect(
    view.getByText("Bloodline reskin: 1 removed from Deleted player"),
  ).toBeTruthy();
  expect(view.getAllByText("Deleted player")).toHaveLength(2);
  expect(
    view.getAllByText("Deleted player").map((name) => name.parentElement!.textContent),
  ).toEqual(["Deleted player (Owner)", "Deleted player (User)"]);
  expect(view.container.querySelectorAll("article a")).toHaveLength(0);
  expect(view.queryByText(/hidden-fingerprint/)).toBeNull();
  const details = view.getByText("Receipt and asset details (1)").closest("details")!;
  details.open = true;
  fireEvent(details, new window.Event("toggle"));
  expect(
    view.getAllByText("Bloodline reskin: 1 removed from Deleted player"),
  ).toHaveLength(2);
});

it("shows system fulfillment without a human account role", () => {
  const view = renderReceipt({
    kind: "PURCHASE_BENEFIT",
    actorId: null,
    actorName: "Game system",
    actorRole: "USER",
  });
  expect(view.getByText("Game system").parentElement!.textContent).toBe("Game system");
  expect(view.getByRole("link", { name: "Player" }).parentElement!.textContent).toBe(
    "Player (User)",
  );
});

it("distinguishes currency paid from positive grants and auction sale prices", () => {
  const view = renderReceipt({
    changes: [
      {
        field: "reputationPoints",
        effect: "price",
        party: "actor",
        before: null,
        after: 20,
      },
      { field: "money", effect: "price", party: "actor", before: null, after: 100 },
      {
        field: "reputationPoints",
        effect: "delta",
        party: "target",
        before: null,
        after: 20,
      },
      { field: "money", effect: "delta", party: "target", before: null, after: 100 },
      { field: "auctionPrice", effect: "price", before: null, after: 200 },
    ],
  });
  expect(view.getByText("Reputation points paid").closest("li")!.textContent).toBe(
    "Reputation points paid (Staff): 20",
  );
  expect(view.getByText("Pocket ryo paid").closest("li")!.textContent).toBe(
    "Pocket ryo paid (Staff): 100",
  );
  expect(view.getByText("Reputation points").closest("li")!.textContent).toBe(
    "Reputation points (Player): +20",
  );
  expect(view.getByText("Pocket ryo").closest("li")!.textContent).toBe(
    "Pocket ryo (Player): +100",
  );
  expect(view.getByText("Sale price").closest("li")!.textContent).toBe(
    "Sale price: 200",
  );
});

/** Render a committed receipt through the public screen and its staff picker. */
function renderReceipt(overrides: Partial<AuditEntry>) {
  const event: AuditEntry = {
    id: "receipt-id",
    correlationId: "correlation-id",
    kind: "REWARD_GRANT",
    sourceId: null,
    actorId: "staff",
    targetId: "player",
    actorName: "Staff",
    targetName: "Player",
    actorRole: "OWNER",
    targetRole: "USER",
    actorStaffAccount: false,
    targetStaffAccount: false,
    policyVersion: "staff-audit-v1",
    appliedAt: new Date("2026-12-09T12:00:00Z"),
    changes: [],
    assets: [],
    ...overrides,
  };
  query.mockReturnValue({
    data: { pages: [{ data: [event], nextCursor: null }] },
    isPending: false,
    isError: false,
    refetch,
  });
  const view = render(<StaffAuditScreen />);
  selectStaff(view);
  return view;
}

type AuditEntry = RouterOutputs["staffAudit"]["getEvents"]["data"][number];

it("keeps an account whose ID is all distinct from all staff activity", () => {
  subjects.mockReturnValue({
    isSuccess: true,
    refetch: refetchSubjects,
    data: [{ userId: "all", username: "Special", role: "USER", staffAccount: true }],
  });
  const view = render(<StaffAuditScreen />);
  selectStaff(view, "Special · Staff account");
  expect(query.mock.calls.at(-1)?.[0].participantId).toBe("all");
  expect(view.getByRole("heading", { name: "Special’s activity" })).toBeTruthy();
  selectStaff(view, "All staff activity");
  expect(query.mock.calls.at(-1)?.[0].participantId).toBeUndefined();
});
it.each([
  {
    field: "search",
    label: "Player, source, correlation or copy ID",
    value: "fresh-copy",
  },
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
