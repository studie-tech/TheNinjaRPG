import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render as renderView,
  within,
} from "@testing-library/react";
import { type ReactNode, useEffect } from "react";
import * as client from "@/app/_trpc/client";
import * as Dialog from "@/components/ui/dialog";
import * as ContentBox from "@/layout/ContentBox";
import * as Link from "@/layout/Link";
import type { ModerationEvidence } from "@/libs/moderation/evidence";
import { ModerationReviewDesk } from "@/screens/reports/bot-performance/ModerationReviewDesk";
import sanitize from "@/utils/sanitize";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { stubDialog } from "../../setup/dialog";
import { mockUserContextValue } from "../../setup/userContext";

const render = (element: ReactNode) => {
  const queryClient = new QueryClient();
  return renderView(element, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    ),
  });
};

const filters = { days: 30, interval: "daily", surface: "all" } as const;
const cases = vi.fn();
const detail = vi.fn();
const label = vi.fn();
const shadow = vi.fn();
const listRefetch = vi.fn();
const detailRefetch = vi.fn();
const entry = {
  id: "case",
  system: "conversation_comment",
  createdAt: new Date("2026-12-08"),
  predictedStatus: "OFFICIAL_WARNING",
  status: "REPORT_CLEARED",
  labelCount: 0,
  shadow: null,
};
beforeEach(() => {
  installBrowserGlobals({ resizeObserver: true, scrollIntoView: true });
  stubDialog();
  vi.spyOn(ContentBox, "default").mockImplementation(({ title, children }) => (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  ));
  vi.spyOn(Link, "default").mockImplementation(({ href, children }) => (
    <a href={String(href)}>{children}</a>
  ));
  mockUserContextValue(() => ({ data: { role: "MODERATOR" } }) as never);
  cases.mockReset();
  detail.mockReset();
  label.mockReset();
  shadow.mockReset();
  listRefetch.mockReset();
  detailRefetch.mockReset();
  cases.mockReturnValue({
    data: { cases: [entry], enabled: false, policyVersion: "content-triage-shadow-v1" },
    isPending: false,
    isError: false,
    refetch: listRefetch,
  });
  detail.mockReturnValue({
    data: {
      id: "case",
      system: "conversation_comment",
      evidence: {
        surface: "conversation_comment",
        visibility: "private",
        sourceId: "source",
        reportedAuthorId: "reported-author",
        reporterAllegation: undefined,
        target: { content: "Attributable target text\nSecond line" },
        linkDestinations: [],
        evidenceLimitations: [],
        conversation: [],
      } satisfies ModerationEvidence,
      shadowModel: "model",
      evidenceHash: "a".repeat(64),
      eligible: true,
      canRunShadow: true,
      alreadyReviewed: false,
      enabled: false,
      labels: [],
      shadows: [],
      originalPrediction: {
        status: "OFFICIAL_WARNING",
        model: "model",
        promptVersion: "original",
      },
    },
    isPending: false,
    isError: false,
    refetch: detailRefetch,
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      reports: {
        getModerationReviewCases: { invalidate: vi.fn() },
        getModerationReviewCase: { invalidate: vi.fn(), getData: () => detail().data },
      },
    }),
    reports: {
      getModerationReviewCases: {
        useQuery: cases,
        _def: () => ({ path: ["reports", "getModerationReviewCases"] }),
      },
      getModerationReviewCase: {
        useQuery: detail,
        _def: () => ({ path: ["reports", "getModerationReviewCase"] }),
      },
      labelModerationReviewCase: {
        useMutation: () => ({ mutate: label, isPending: false }),
      },
      runModerationShadow: {
        useMutation: () => ({ mutate: shadow, isPending: false }),
      },
    },
  });
});
afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});
it("opens disagreements with attributed evidence and keeps a disabled pilot inactive", () => {
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  expect(view.getByText(/Attributable target text/)).toBeTruthy();
  const button = view.getByRole("button", {
    name: "Run shadow evaluation",
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(shadow).not.toHaveBeenCalled();
});
it("opens a selected case above the list in a dismissible dialog", () => {
  cases.mockReturnValue({
    ...cases(),
    data: { ...cases().data, cases: [entry, { ...entry, id: "second-case" }] },
  });
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getAllByRole("button", { name: "Inspect case" })[1]!);
  const dialog = within(view.getByRole("dialog"));
  expect(dialog.getByText(/Case second-case/)).toBeTruthy();
  expect(dialog.getByText(/Attributable target text/).textContent).toContain("\n");
  expect(detail).toHaveBeenLastCalledWith(
    { id: "second-case" },
    { retry: false, refetchOnMount: "always" },
  );
  fireEvent.click(dialog.getByRole("button", { name: "Close" }));
  expect(view.queryByRole("dialog")).toBeNull();
  expect(view.getAllByRole("button", { name: "Inspect case" })).toHaveLength(2);
});
it("renders readable quotes, allegations, limitations and attributed context", () => {
  const query = detail();
  detail.mockReturnValue({
    ...query,
    data: {
      ...query.data,
      evidence: {
        ...query.data.evidence,
        target: {
          content: "Quoted words\nPlease stop.",
          contentMarkup:
            '<blockquote author="Claimed author">Quoted words</blockquote><p>Please stop.</p>',
        },
        reporterAllegation: "Unverified allegation\nAdditional claim",
        evidenceLimitations: ["Image pixels are not supplied."],
        linkDestinations: ["https://example.com/hidden-destination"],
        conversation: [
          {
            authorId: "responsible-staff",
            displayedSpeakerId: "npc-speaker",
            authorName: "NPC Speaker",
            at: "2026-12-08T11:00:00.000Z",
            content: "Earlier context",
            linkDestinations: [],
          },
          {
            authorId: "reported-author",
            displayedSpeakerId: "reported-author",
            authorName: "Reported Author",
            at: "2026-12-08T12:00:00.000Z",
            content: "Later context",
            linkDestinations: ["https://example.com/context"],
          },
        ],
      } satisfies ModerationEvidence,
    },
  });
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  const dialog = within(view.getByRole("dialog"));
  expect(dialog.getByText("Quoted words").closest("blockquote")).toBeTruthy();
  expect(dialog.getByText("Please stop.")).toBeTruthy();
  expect(dialog.getByText("Reporter allegation · unverified")).toBeTruthy();
  expect(dialog.getByText(/Unverified allegation/).textContent).toContain("\n");
  expect(dialog.getByText("Image pixels are not supplied.")).toBeTruthy();
  expect(dialog.getByText("https://example.com/hidden-destination")).toBeTruthy();
  expect(dialog.getByText(/Displayed speaker: NPC Speaker · npc-speaker/)).toBeTruthy();
  expect(dialog.getByText(/Responsible author: responsible-staff/)).toBeTruthy();
  expect(dialog.getByText("https://example.com/context")).toBeTruthy();
  const messages = within(
    dialog.getByRole("list", { name: "Conversation messages" }),
  ).getAllByRole("listitem");
  expect(messages[0]?.textContent).toContain("Earlier context");
  expect(messages[1]?.textContent).toContain("Later context");
  expect(view.container.querySelector("pre")).toBeNull();
});
it("retains staff labeling when the shadow pilot is disabled", () => {
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  fireEvent.change(view.getByLabelText("Evidence and rationale"), {
    target: {
      value: "Attribution cannot be independently established from this evidence.",
    },
  });
  fireEvent.click(view.getByRole("button", { name: "Record independent label" }));
  expect(label).toHaveBeenCalledWith(
    expect.objectContaining({
      id: "case",
      evidenceHash: "a".repeat(64),
      outcome: "INSUFFICIENT_EVIDENCE",
    }),
  );
});
it("withholds the labeling form when the reviewer must recuse", () => {
  const data = detail();
  detail.mockReturnValue({ ...data, data: { ...data.data, eligible: false } });
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  expect(view.getByText(/prior decision makers must recuse/)).toBeTruthy();
  expect(view.queryByRole("button", { name: "Record independent label" })).toBeNull();
});
it("disables shadow evaluation when the viewer cannot evaluate the case", () => {
  const query = detail();
  detail.mockReturnValue({
    ...query,
    data: { ...query.data, enabled: true, eligible: false, canRunShadow: false },
  });
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  const button = view.getByRole("button", {
    name: "Run shadow evaluation",
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  expect(
    view.getByText(/do not have permission to run shadow evaluation/),
  ).toBeTruthy();
  fireEvent.click(button);
  expect(shadow).not.toHaveBeenCalled();
});
it("allows shadow evaluation when only independent labeling requires recusal", () => {
  const query = detail();
  detail.mockReturnValue({
    ...query,
    data: { ...query.data, enabled: true, eligible: false },
  });
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  const button = view.getByRole("button", {
    name: "Run shadow evaluation",
  }) as HTMLButtonElement;
  expect(button.disabled).toBe(false);
  fireEvent.click(button);
  expect(shadow).toHaveBeenCalledWith({ id: "case", evidenceHash: "a".repeat(64) });
  expect(view.queryByRole("button", { name: "Record independent label" })).toBeNull();
});
it("shows a recoverable case-list error without claiming an empty selection", () => {
  cases.mockReturnValue({ isPending: false, isError: true, refetch: listRefetch });
  const view = render(<ModerationReviewDesk filters={filters} />);
  expect(view.getByRole("alert").textContent).toContain("Could not load cases");
  expect(view.queryByText("No cases match this selection.")).toBeNull();
});

it("offers an explicit read for a retained pending shadow attempt", () => {
  const query = detail();
  detail.mockReturnValue({
    ...query,
    data: {
      ...query.data,
      enabled: true,
      shadows: [
        {
          id: "pending",
          state: "PENDING",
          model: "model",
          policyVersion: "content-triage-shadow-v1",
        },
      ],
    },
  });
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  const dialog = within(view.getByRole("dialog"));
  expect(
    (dialog.getByRole("button", { name: "Run shadow evaluation" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  const disclosure = dialog
    .getByText("Original prediction and shadow result")
    .closest("details")!;
  fireEvent.click(dialog.getByText("Original prediction and shadow result"));
  expect(disclosure.open).toBe(true);
  fireEvent.click(dialog.getByRole("button", { name: "Refresh result" }));
  expect(detailRefetch).toHaveBeenCalledTimes(1);
  expect(listRefetch).not.toHaveBeenCalled();
  expect(shadow).not.toHaveBeenCalled();
});

it("preserves same-version drafts and clears all draft fields when evidence changes", () => {
  const query = detail();
  const view = render(<ModerationReviewDesk filters={filters} />);
  fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
  fireEvent.keyDown(view.getByRole("combobox", { name: "Independent outcome" }), {
    key: "Enter",
  });
  fireEvent.click(view.getByRole("option", { name: "Violation" }));
  fireEvent.keyDown(
    within(view.getByRole("dialog")).getByRole("combobox", { name: "Rule category" }),
    {
      key: "Enter",
    },
  );
  fireEvent.click(view.getByRole("option", { name: "Harassment" }));
  fireEvent.change(view.getByLabelText("Evidence and rationale"), {
    target: { value: "A draft based on the original evidence version." },
  });
  detail.mockReturnValue({ ...query, data: { ...query.data } });
  view.rerender(<ModerationReviewDesk filters={filters} />);
  expect(
    (view.getByLabelText("Evidence and rationale") as HTMLTextAreaElement).value,
  ).toContain("original evidence");
  expect(view.queryByText(/Your draft was cleared/)).toBeNull();
  detail.mockReturnValue({
    ...query,
    data: { ...query.data, evidenceHash: "b".repeat(64) },
  });
  view.rerender(<ModerationReviewDesk filters={filters} />);
  expect(
    (view.getByLabelText("Evidence and rationale") as HTMLTextAreaElement).value,
  ).toBe("");
  expect(view.getByText(/Your draft was cleared/)).toBeTruthy();
  fireEvent.change(view.getByLabelText("Evidence and rationale"), {
    target: { value: "Reviewed the new evidence before drafting again." },
  });
  fireEvent.click(view.getByRole("button", { name: "Record independent label" }));
  expect(label).toHaveBeenLastCalledWith(
    expect.objectContaining({
      evidenceHash: "b".repeat(64),
      outcome: "INSUFFICIENT_EVIDENCE",
      rule: "OTHER",
      rationale: "Reviewed the new evidence before drafting again.",
    }),
  );
});

it.each([
  ["direct", "[conceptart:tracking]"],
  [
    "split by image",
    '[concept<img src="https://tracker.example/split-pixel">art:tracking]',
  ],
  [
    "split by iframe",
    '[concept<iframe src="https://tracker.example/split-embed"></iframe>art:tracking]',
  ],
  [
    "split by link",
    '[concept<a href="https://tracker.example/split-link">art</a>:tracking]',
  ],
])(
  "renders target and conversation quotes with %s shortcuts as text",
  (_, shortcut) => {
    const query = detail();
    const markup = sanitize(
      `<blockquote author="Quoted author" date="12/08/2026"><strong>Quoted words</strong><img src="https://tracker.example/pixel"><iframe src="https://tracker.example/embed"></iframe><video src="https://tracker.example/video"></video>${shortcut}</blockquote>`,
    );
    detail.mockReturnValue({
      ...query,
      data: {
        ...query.data,
        evidence: {
          ...query.data.evidence,
          target: { content: "Quoted words", contentMarkup: markup },
          linkDestinations: [
            "https://tracker.example/pixel",
            "https://tracker.example/embed",
          ],
          conversation: [
            {
              authorId: "subject",
              displayedSpeakerId: "subject",
              authorName: "Subject",
              at: "2026-12-08T12:00:00Z",
              content: "Quoted words",
              quotedMarkup: markup,
              linkDestinations: ["https://tracker.example/context-pixel"],
            },
          ],
        },
      },
    });
    const view = render(<ModerationReviewDesk filters={filters} />);
    fireEvent.click(view.getByRole("button", { name: "Inspect case" }));
    expect(view.container.querySelectorAll("blockquote strong")).toHaveLength(2);
    expect(view.getAllByText("Quoted from Quoted author on 12/08/2026")).toHaveLength(
      2,
    );
    expect(
      view.container.querySelector(
        "img,iframe,video,audio,source,object,embed,conceptart",
      ),
    ).toBeNull();
    expect(view.getByText("https://tracker.example/pixel")).toBeTruthy();
    expect(view.getByText("https://tracker.example/context-pixel")).toBeTruthy();
    expect(view.getAllByText("[conceptart:tracking]")).toHaveLength(2);
  },
);

it.each([false, true])(
  "restores focus to a desk control when the opener is removed=%s",
  (removed) => {
    vi.spyOn(Dialog, "DialogContent").mockImplementation(
      Object.assign(
        ({
          children,
          onCloseAutoFocus,
        }: Parameters<typeof Dialog.DialogContent>[0]) => {
          useEffect(
            () => () =>
              onCloseAutoFocus?.(new Event("closeAutoFocus", { cancelable: true })),
            [],
          );
          return <div role="dialog">{children}</div>;
        },
        { displayName: "FocusDialog" },
      ),
    );
    const view = render(<ModerationReviewDesk filters={filters} />);
    const opener = view.getByRole("button", { name: "Inspect case" });
    const fallback = view.getByRole("combobox", { name: "Cases to inspect" });
    fireEvent.click(opener);
    if (removed) {
      cases.mockReturnValue({ ...cases(), data: { ...cases().data, cases: [] } });
      view.rerender(<ModerationReviewDesk filters={filters} />);
      expect(opener.isConnected).toBe(false);
    }
    fireEvent.click(
      within(view.getByRole("dialog")).getByRole("button", { name: "Close" }),
    );
    expect(document.activeElement).toBe(removed ? fallback : opener);
  },
);
