import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import type { PropsWithChildren } from "react";
import { useController } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import { TERR_BOT_ID } from "@/drizzle/constants";
import { useReportCacheUpdate } from "@/hooks/useReportCacheUpdate";
import * as Confirm from "@/layout/Confirm";
import * as ContentBox from "@/layout/ContentBox";
import * as Post from "@/layout/Post";
import * as RichInput from "@/layout/RichInput";
import { AUTOMATED_REPORT_REASON } from "@/libs/moderation/reportPrivacy";
import * as pagination from "@/libs/pagination";
import { ReportScreen } from "@/screens/reports/ReportScreen";
import { ReportsScreen } from "@/screens/reports/ReportsScreen";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let queryClient: QueryClient;

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  Object.assign(vi.spyOn(client, "api" as never), {
    reports: testApi.reports,
    comments: testApi.comments,
    discord: testApi.discord,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue({ data: { userId: "staff", role: "OWNER" } } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(Post, "default").mockImplementation(({ children }) => <div>{children}</div>);
  vi.spyOn(Confirm, "default").mockImplementation(({ title, onAccept }) => (
    <button type="button" onClick={(event) => onAccept?.(event, { close: () => {} })}>
      {title}
    </button>
  ));
  vi.spyOn(RichInput, "default").mockImplementation(({ control }) => {
    const { field } = useController({ control, name: "comment" });
    return <textarea aria-label="Public explanation" {...field} />;
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
});

/** Keep server completion independent of the report's infinitely fresh client cache. */
const setup = (isSubject = false, isAutomated = true) => {
  let reasoning = "Initial private assessment";
  let observedAt = "2026-12-10T09:00:00Z";
  let fail = false;
  let waitForRead: Promise<void> | undefined;
  const read = vi.fn(async (path: string) => {
    if (path === "comments.getReportComments") return { data: [], nextCursor: null };
    if (path !== "reports.get") throw new Error(`Unexpected procedure ${path}`);
    await waitForRead;
    if (fail) throw new TRPCClientError("Review unavailable");
    return {
      report: {
        id: "report",
        reportedUserId: "subject",
        reportedUser: { userId: "subject", username: "Subject" },
        reporterUserId: isSubject ? null : TERR_BOT_ID,
        isAutomated,
        reason: AUTOMATED_REPORT_REASON,
        system: "user_profile",
        status: "UNVIEWED",
        additionalContext: [],
        createdAt: new Date("2026-12-10T08:00:00Z"),
        infraction: isSubject
          ? {}
          : {
              moderationEvidence: { sourceObservedAt: "2026-12-10T08:00:00Z" },
              moderationReview: {
                observedAt,
                decision: { reasoning, outcome: "REPORT_CLEARED", missingEvidence: [] },
              },
            },
      },
      prevReports: [],
    };
  });
  const view = render(
    <TrpcTestProviders client={fakeTrpcClient(read)} queryClient={queryClient}>
      <ReportScreen params={{ reportid: "report" }} />
    </TrpcTestProviders>,
  );
  return {
    view,
    read,
    completeReview: () => {
      reasoning = "Completed private reassessment";
      observedAt = "2026-12-10T10:00:00Z";
    },
    fail: (value: boolean) => {
      fail = value;
    },
    delay: (value: Promise<void> | undefined) => {
      waitForRead = value;
    },
  };
};

it("loads a completed background review on demand and preserves the staff draft", async () => {
  const { view, read, completeReview, delay } = setup();
  await view.findByText("Initial private assessment");
  await view.findByText("False Positive from AI");
  const draft = view.getByRole("textbox", { name: "Public explanation" });
  expect((draft as HTMLTextAreaElement).value).toBe("");
  fireEvent.change(draft, { target: { value: "Staff authored public explanation" } });
  completeReview();
  expect(view.queryByText("Completed private reassessment")).toBeNull();
  let finish = () => {};
  delay(
    new Promise<void>((resolve) => {
      finish = resolve;
    }),
  );
  fireEvent.click(view.getByRole("button", { name: "Refresh AI review" }));
  await waitFor(() =>
    expect(
      view
        .getByRole("button", { name: "Refreshing AI review..." })
        .hasAttribute("disabled"),
    ).toBe(true),
  );
  await act(async () => finish());
  await view.findByText("Completed private reassessment");
  expect(
    view.getByText(
      `Review cutoff: ${new Date("2026-12-10T10:00:00Z").toLocaleString()}`,
    ),
  ).toBeTruthy();
  expect(
    view.getByText(
      `Source captured: ${new Date("2026-12-10T08:00:00Z").toLocaleString()}`,
    ),
  ).toBeTruthy();
  expect((draft as HTMLTextAreaElement).value).toBe(
    "Staff authored public explanation",
  );
  expect(read.mock.calls.filter(([path]) => path === "reports.get")).toHaveLength(2);
  expect(read.mock.calls.some(([path]) => path === "profile.getUser")).toBe(false);
});

it("retains the last assessment after a failed refresh and allows retry", async () => {
  const { view, fail, completeReview } = setup();
  await view.findByText("Initial private assessment");
  fail(true);
  fireEvent.click(view.getByRole("button", { name: "Refresh AI review" }));
  expect(await view.findByRole("alert")).toBeTruthy();
  expect(view.getByText("Initial private assessment")).toBeTruthy();
  fail(false);
  completeReview();
  fireEvent.click(view.getByRole("button", { name: "Refresh AI review" }));
  await view.findByText("Completed private reassessment");
  expect(view.queryByRole("alert")).toBeNull();
});

it("requires a staff-authored explanation before a sanction on an automated report", async () => {
  const { view, read } = setup();
  await view.findByText("Initial private assessment");
  await view.findByText("False Positive from AI");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  fireEvent.click(view.getByRole("button", { name: "Confirm Warning" }));
  await waitFor(() => expect(console.error).toHaveBeenCalled());
  expect(
    (view.getByRole("textbox", { name: "Public explanation" }) as HTMLTextAreaElement)
      .value,
  ).toBe("");
  expect(read.mock.calls.some(([path]) => path === "reports.warn")).toBe(false);
});

it("does not offer private review controls to the reported account", async () => {
  mockUserContextValue({ data: { userId: "subject", role: "OWNER" } } as never);
  const { view } = setup(true);
  await view.findByText(/Automated content review/);
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
  expect(view.queryByRole("button", { name: "Refresh AI review" })).toBeNull();
  expect(view.queryByText("Initial private assessment")).toBeNull();
  expect(view.getByText("Confirm Clearing Report")).toBeTruthy();
  expect(view.getByText("False Positive from AI")).toBeTruthy();
  expect(view.queryByText("Confirm Warning")).toBeNull();
});

it.each([
  ["OWNER", false],
  ["MODERATOR", true],
] as const)(
  "hides dismissal controls for an unauthorized %s subject",
  async (role, isAutomated) => {
    mockUserContextValue({ data: { userId: "subject", role } } as never);
    const { view } = setup(true, isAutomated);
    await view.findByText("Confirm Posting Comment");
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    expect(view.queryByText("Confirm Clearing Report")).toBeNull();
    expect(view.queryByText("False Positive from AI")).toBeNull();
  },
);

it.each([
  ["OWNER", ["own", "other"]],
  ["MODERATOR", ["other"]],
] as const)(
  "shows only authorized AI dismissals in the %s report list",
  async (role, expected) => {
    vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => {});
    mockUserContextValue({ data: { userId: "subject", role } } as never);
    const read = async (path: string) => {
      if (path === "reports.getReportSystemNames") return [];
      if (path === "discord.getStatus") return { enabled: false };
      if (path !== "reports.getAll") throw new Error(`Unexpected procedure ${path}`);
      return {
        data: ["own", "other", "player", "cleared"].map((id) => ({
          UserReport: {
            id,
            reportedUserId: id === "other" ? "other" : "subject",
            reporterUserId: id === "player" ? "player" : TERR_BOT_ID,
            status: id === "cleared" ? "REPORT_CLEARED" : "UNVIEWED",
            reason: id,
            createdAt: new Date(),
          },
          reportedUser: { username: "Subject" },
        })),
        nextCursor: null,
      };
    };
    const view = render(
      <TrpcTestProviders client={fakeTrpcClient(read)} queryClient={queryClient}>
        <ReportsScreen />
      </TrpcTestProviders>,
    );
    const buttons = await view.findAllByText("Mark AI report as a false positive?");
    expect(buttons.map((button) => button.closest("a")?.getAttribute("href"))).toEqual(
      expected.map((id) => `/reports/${id}`),
    );
  },
);

it("reconciles embedded related-case statuses across cached report details and keeps discussion scoped", async () => {
  const detailA = getQueryKey(testApi.reports.get, { id: "A" }, "query");
  const detailB = getQueryKey(testApi.reports.get, { id: "B" }, "query");
  const discussionA = getQueryKey(
    testApi.comments.getReportComments,
    { id: "A" },
    "query",
  );
  const discussionB = getQueryKey(
    testApi.comments.getReportComments,
    { id: "B" },
    "query",
  );
  for (const key of [detailA, detailB, discussionA, discussionB])
    queryClient.setQueryData(key, {});
  const { result } = renderHook(() => useReportCacheUpdate(), {
    wrapper: ({ children }: PropsWithChildren) => (
      <TrpcTestProviders
        client={fakeTrpcClient(async () => null)}
        queryClient={queryClient}
      >
        {children}
      </TrpcTestProviders>
    ),
  });
  await act(() => result.current.refreshAfterMutation("B", true));
  expect(queryClient.getQueryState(detailA)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(detailB)?.isInvalidated).toBe(true);
  expect(queryClient.getQueryState(discussionA)?.isInvalidated).toBe(false);
  expect(queryClient.getQueryState(discussionB)?.isInvalidated).toBe(true);
});
