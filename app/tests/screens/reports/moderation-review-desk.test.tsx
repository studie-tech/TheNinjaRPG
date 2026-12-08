import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as ContentBox from "@/layout/ContentBox";
import * as Link from "@/layout/Link";
import { ModerationReviewDesk } from "@/screens/reports/bot-performance/ModerationReviewDesk";
import { mockUserContextValue } from "../../setup/userContext";

const filters = { days: 30, interval: "daily", surface: "all" } as const;
const cases = vi.fn();
const detail = vi.fn();
const label = vi.fn();
const shadow = vi.fn();
const refetch = vi.fn();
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
  cases.mockReturnValue({
    data: { cases: [entry], enabled: false, policyVersion: "content-triage-shadow-v1" },
    isPending: false,
    isError: false,
    refetch,
  });
  detail.mockReturnValue({
    data: {
      id: "case",
      system: "conversation_comment",
      evidence: { target: { content: "Attributable target text" } },
      evidenceHash: "a".repeat(64),
      eligible: true,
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
    refetch,
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      reports: {
        getModerationReviewCases: { invalidate: vi.fn() },
        getModerationReviewCase: { invalidate: vi.fn() },
      },
    }),
    reports: {
      getModerationReviewCases: { useQuery: cases },
      getModerationReviewCase: { useQuery: detail },
      labelModerationReviewCase: {
        useMutation: () => ({ mutate: label, isPending: false }),
      },
      runModerationShadow: {
        useMutation: () => ({ mutate: shadow, isPending: false }),
      },
    },
  });
});
afterEach(() => {
  cleanup();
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
it("shows a recoverable case-list error without claiming an empty selection", () => {
  cases.mockReturnValue({ isPending: false, isError: true, refetch });
  const view = render(<ModerationReviewDesk filters={filters} />);
  expect(view.getByRole("alert").textContent).toContain("Could not load cases");
  expect(view.queryByText("No cases match this selection.")).toBeNull();
});
