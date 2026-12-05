import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import type { UseMutationOptions } from "@tanstack/react-query";
import {
  onlineManager,
  QueryClient,
  QueryClientProvider,
  useMutation,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import * as navigation from "next/navigation";
import * as client from "@/app/_trpc/client";
import * as chart from "@/hooks/useLazyChart";
import * as reviewCache from "@/hooks/useStaffReviewCacheUpdate";
import * as Avatar from "@/layout/Avatar";
import * as ContentBox from "@/layout/ContentBox";
import { ManualOpinionsScreen } from "@/screens/manual/opinions/ManualOpinionsScreen";
import { StaffReviewsScreen } from "@/screens/manual/opinions/StaffReviewsScreen";
import * as Surveys from "@/screens/manual/opinions/Surveys";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../../setup/trpc";
import { mockUserContextValue } from "../../../setup/userContext";

const originalEvent = globalThis.Event;
const originalCustomEvent = globalThis.CustomEvent;
const useStaffReviewCacheUpdate = reviewCache.useStaffReviewCacheUpdate;

const member = {
  userId: "staff",
  username: "DemoModerator",
  level: 50,
  role: "MODERATOR",
  avatar: null,
};
const summary = {
  ...member,
  total: 3,
  positive: 2,
  negative: 1,
  approval: 200 / 3,
  change: 5,
  trend: [
    { date: "2026-12-05", positive: 2, negative: 1, total: 3, approval: 200 / 3 },
  ],
};
let overview: {
  data?: unknown;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
};
const refetch = vi.fn();
const retryOwnReviews = vi.fn();
const ownerQuery = vi.fn((_input: unknown, _options: { enabled: boolean }) => ({
  ...overview,
  refetch,
}));
const mutate = vi.fn();
const fetchNextPage = vi.fn();
let feedbackError: boolean;
let feedbackFetching: boolean;
let ownReviews: {
  data?: unknown;
  isPending: boolean;
  isError: boolean;
  fetchStatus: "idle" | "fetching" | "paused";
};

beforeEach(() => {
  vi.clearAllMocks();
  globalThis.Event = window.Event;
  globalThis.CustomEvent = window.CustomEvent;
  overview = { isPending: false, isError: false, isFetching: false };
  ownReviews = { data: [], isPending: false, isError: false, fetchStatus: "idle" };
  feedbackError = false;
  feedbackFetching = false;
  vi.spyOn(navigation, "useRouter").mockReturnValue({ push: vi.fn() } as never);
  vi.spyOn(Avatar, "default").mockImplementation(() => null);
  vi.spyOn(Surveys, "Surveys").mockImplementation(() => (
    <section aria-label="Surveys" />
  ));
  vi.spyOn(chart, "useLazyChart").mockReturnValue(false);
  vi.spyOn(reviewCache, "useStaffReviewDeskRefresh").mockReturnValue(refetch as never);
  vi.spyOn(reviewCache, "useStaffReviewCacheUpdate").mockReturnValue({
    prepareReviewUpdate: vi.fn(),
    updateReview: vi.fn(),
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ title, children, topRightContent }) => (
      <section aria-label={title}>
        {topRightContent}
        {children}
      </section>
    ),
  );
  Object.assign(vi.spyOn(client, "api" as never), {
    profile: {
      getPublicUsers: {
        useQuery: () => ({ data: { data: [member] }, isPending: false, refetch }),
      },
    },
    reports: {
      getStaffReviewOverview: { useQuery: ownerQuery },
      getStaffReviewFeedback: {
        useInfiniteQuery: () => ({
          data: {
            pages: [
              {
                data: [
                  {
                    id: "review",
                    positive: true,
                    review: "<script>untrusted</script>",
                    createdAt: new Date("2026-12-05"),
                  },
                ],
              },
            ],
          },
          isPending: false,
          isError: feedbackError,
          isFetchNextPageError: feedbackError,
          isFetching: feedbackFetching,
          isFetchingNextPage: false,
          hasNextPage: true,
          fetchNextPage,
          refetch,
        }),
      },
      getUserStaffReviews: {
        useQuery: () => ({ ...ownReviews, refetch: retryOwnReviews }),
      },
      upsertStaffReview: { useMutation: () => ({ mutate, isPending: false }) },
    },
  });
});
afterEach(() => {
  cleanup();
  onlineManager.setOnline(true);
  globalThis.Event = originalEvent;
  globalThis.CustomEvent = originalCustomEvent;
  vi.restoreAllMocks();
});
const signIn = (role: string) =>
  mockUserContextValue({ data: { userId: "viewer", role } });

it("hides owner controls from other staff and disables private requests on direct navigation", () => {
  signIn("CODING-ADMIN");
  const opinions = render(<ManualOpinionsScreen />);
  expect(opinions.getByRole("region", { name: "Surveys" })).toBeDefined();
  expect(opinions.queryByRole("link", { name: "Staff reviews" })).toBeNull();
  opinions.unmount();
  overview.data = { staff: [summary] };
  const view = render(<StaffReviewsScreen />);
  expect(ownerQuery.mock.calls[0]?.[1].enabled).toBe(false);
  expect(view.getByRole("alert").textContent).toContain("Only the owner");
  expect(view.queryByText("DemoModerator")).toBeNull();
});

it("links the owner to the desk and shows ratings, trends and escaped feedback", () => {
  signIn("OWNER");
  const opinions = render(<ManualOpinionsScreen />);
  expect(
    opinions.getByRole("link", { name: "Staff reviews" }).getAttribute("href"),
  ).toBe("/manual/opinions/reviews");
  opinions.unmount();
  overview.data = { staff: [summary] };
  const view = render(<StaffReviewsScreen />);
  expect(ownerQuery.mock.calls[0]?.[1].enabled).toBe(true);
  expect(
    view.getByRole("button", { name: "View reviews for DemoModerator" }),
  ).toBeDefined();
  expect(view.getByRole("img", { name: /Staff approval percentage/ })).toBeDefined();
  expect(view.getByText("<script>untrusted</script>")).toBeDefined();
  expect(view.container.querySelector("script")).toBeNull();
});

it("counts staff with ratings independently of the staff search", () => {
  signIn("OWNER");
  overview.data = {
    staff: [
      summary,
      {
        ...summary,
        userId: "unreviewed",
        username: "NoRatings",
        total: 0,
        positive: 0,
        negative: 0,
        approval: null,
        change: null,
        trend: [],
      },
    ],
  };
  const view = render(<StaffReviewsScreen />);
  const metric = view.getByText("Staff reviewed").parentElement!;
  expect(metric.textContent).toBe("1Staff reviewed");
  fireEvent.change(view.getByRole("textbox", { name: "Find staff" }), {
    target: { value: "NoRatings" },
  });
  expect(metric.textContent).toBe("1Staff reviewed");
  overview.data = { staff: [] };
  view.rerender(<StaffReviewsScreen />);
  expect(view.getByText("Staff reviewed").parentElement!.textContent).toBe(
    "0Staff reviewed",
  );
});

it("offers recovery after an owner query fails", () => {
  signIn("OWNER");
  overview.isError = true;
  const view = render(<StaffReviewsScreen />);
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  expect(refetch).toHaveBeenCalled();
});

it("blocks reviewing after an initial read failure until retry loads existing feedback", async () => {
  signIn("USER");
  ownReviews = { isPending: false, isError: true, fetchStatus: "idle" };
  const view = render(<ManualOpinionsScreen />);
  const trigger = view.getByRole("button", {
    name: "Review DemoModerator",
  }) as HTMLButtonElement;
  expect(trigger.disabled).toBe(true);
  fireEvent.click(trigger);
  expect(view.queryByRole("dialog")).toBeNull();
  expect(mutate).not.toHaveBeenCalled();

  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  expect(retryOwnReviews).toHaveBeenCalledTimes(1);
  ownReviews = {
    data: [{ targetUserId: "staff", positive: true, review: "Helpful explanations" }],
    isPending: false,
    isError: false,
    fetchStatus: "idle",
  };
  view.rerender(<ManualOpinionsScreen />);
  expect(trigger.disabled).toBe(false);
  fireEvent.click(trigger);
  fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Helpful explanations",
  );
  fireEvent.click(view.getByRole("button", { name: "Save review" }));
  await waitFor(() =>
    expect(mutate).toHaveBeenCalledWith({
      staffUserId: "staff",
      positive: false,
      review: "Helpful explanations",
    }),
  );
});

it("keeps a review draft open and saveable when a background read fails", async () => {
  signIn("USER");
  ownReviews.data = [
    { targetUserId: "staff", positive: true, review: "Helpful explanations" },
  ];
  const view = render(<ManualOpinionsScreen />);
  fireEvent.click(view.getByRole("button", { name: "Review DemoModerator" }));
  fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "Unsaved feedback" },
  });
  ownReviews.isError = true;
  view.rerender(<ManualOpinionsScreen />);
  expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "Unsaved feedback",
  );
  expect(
    (view.getByRole("button", { name: "Save review" }) as HTMLButtonElement).disabled,
  ).toBe(false);
  fireEvent.click(view.getByRole("button", { name: "Save review" }));
  await waitFor(() =>
    expect(mutate).toHaveBeenCalledWith({
      staffUserId: "staff",
      positive: false,
      review: "Unsaved feedback",
    }),
  );
  fireEvent.click(view.getByRole("button", { name: "Cancel" }));
  expect(view.getByRole("alert").textContent).toContain(
    "Staff reviews could not be loaded",
  );
  expect(view.getByRole("button", { name: "Review DemoModerator" })).toBeDefined();
  expect(
    (view.getByRole("button", { name: "Review DemoModerator" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

it.each(["fetching", "paused"] as const)(
  "blocks starting an edit while a cached review read is %s",
  (fetchStatus) => {
    signIn("USER");
    ownReviews.data = [
      { targetUserId: "staff", positive: true, review: "Older feedback" },
    ];
    ownReviews.fetchStatus = fetchStatus;
    const view = render(<ManualOpinionsScreen />);
    const trigger = view.getByRole("button", {
      name: "Review DemoModerator",
    }) as HTMLButtonElement;
    expect(trigger.disabled).toBe(true);
    fireEvent.click(trigger);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(mutate).not.toHaveBeenCalled();
    ownReviews.fetchStatus = "idle";
    view.rerender(<ManualOpinionsScreen />);
    expect(trigger.disabled).toBe(false);
  },
);

it("blocks stale edits after a saved draft cannot reconcile and retries the saved feedback", async () => {
  signIn("USER");
  vi.spyOn(reviewCache, "useStaffReviewCacheUpdate").mockImplementation(
    useStaffReviewCacheUpdate,
  );
  Object.assign(client.api, {
    useUtils: testApi.useUtils,
    reports: testApi.reports,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
  const key = getQueryKey(testApi.reports.getUserStaffReviews, undefined, "query");
  let saved = [{ targetUserId: "staff", positive: true, review: "Older feedback" }];
  let failRead = false;
  const read = vi.fn(() => {
    if (failRead) throw new Error("Review read unavailable");
    return saved;
  });
  const save = vi.fn((input: client.RouterInputs["reports"]["upsertStaffReview"]) => {
    saved = [
      {
        targetUserId: input.staffUserId,
        positive: input.positive,
        review: input.review ?? "",
      },
    ];
    return { success: true, message: "Saved" };
  });
  queryClient.setQueryData(key, saved);
  const transport = fakeTrpcClient((path, input) => {
    if (path === "reports.getUserStaffReviews") return read();
    if (path === "reports.upsertStaffReview")
      return save(input as Parameters<typeof save>[0]);
    throw new Error(`Unexpected request: ${path}`);
  });
  const view = render(
    <TrpcTestProviders client={transport} queryClient={queryClient}>
      <ManualOpinionsScreen />
    </TrpcTestProviders>,
  );
  try {
    fireEvent.click(view.getByRole("button", { name: "Review DemoModerator" }));
    fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
    fireEvent.change(view.getByRole("textbox"), {
      target: { value: "Saved feedback" },
    });
    failRead = true;
    await act(async () => {
      await queryClient.refetchQueries({ queryKey: key, exact: true });
    });
    await waitFor(() => expect(queryClient.getQueryState(key)?.status).toBe("error"));
    expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Saved feedback",
    );
    fireEvent.click(view.getByRole("button", { name: "Save review" }));
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(2);
    expect(queryClient.getQueryData(key)).toEqual([
      { targetUserId: "staff", positive: true, review: "Older feedback" },
    ]);
    const trigger = view.getByRole("button", {
      name: "Review DemoModerator",
    }) as HTMLButtonElement;
    expect(trigger.disabled).toBe(true);
    fireEvent.click(trigger);
    expect(view.queryByRole("dialog")).toBeNull();
    failRead = false;
    fireEvent.click(view.getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(trigger.disabled).toBe(false));
    fireEvent.click(trigger);
    fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
    expect((view.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Saved feedback",
    );
    expect(save).toHaveBeenCalledTimes(1);
  } finally {
    view.unmount();
    queryClient.clear();
  }
});

it("retains loaded feedback after a next-page error and retries that page", () => {
  signIn("OWNER");
  overview.data = { staff: [summary] };
  const view = render(<StaffReviewsScreen />);
  feedbackError = true;
  view.rerender(<StaffReviewsScreen />);
  expect(view.getByText("<script>untrusted</script>")).toBeDefined();
  expect(view.getByRole("alert").textContent).toContain("more feedback");
  fireEvent.click(view.getByRole("button", { name: "Retry" }));
  expect(fetchNextPage).toHaveBeenCalledTimes(1);
  expect(refetch).not.toHaveBeenCalled();
});

it("prevents loading another feedback page while refreshing loaded data", () => {
  signIn("OWNER");
  overview.data = { staff: [summary] };
  feedbackFetching = true;
  const view = render(<StaffReviewsScreen />);
  const loadMore = view.getByRole("button", { name: "Load more reviews" });
  expect((loadMore as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(loadMore);
  expect(fetchNextPage).not.toHaveBeenCalled();
  expect(view.getByText("<script>untrusted</script>")).toBeDefined();
});

it("mounts yearly daily data only while its disclosure is open and preserves exact values", () => {
  signIn("OWNER");
  const trend = Array.from({ length: 365 }, (_, index) => ({
    ...summary.trend[0]!,
    date: new Date(Date.UTC(2025, 11, 6 + index)).toISOString().slice(0, 10),
  }));
  overview.data = { staff: [{ ...summary, trend }] };
  const view = render(<StaffReviewsScreen />);
  const details = view.getByText("View daily rating data").parentElement!;
  expect(details.tagName).toBe("DETAILS");
  expect(details.querySelector("table")).toBeNull();
  expect(view.getByRole("img", { name: /Staff approval percentage/ })).toBeDefined();

  for (const open of [true, false, true]) {
    (details as HTMLDetailsElement).open = open;
    fireEvent(details, new window.Event("toggle"));
    if (open) {
      const rows = details.querySelectorAll("tbody tr");
      expect(rows).toHaveLength(365);
      expect(rows[0]?.textContent).toContain("2026-12-05");
      expect(rows[364]?.textContent).toContain("2025-12-06");
      expect(rows[0]?.textContent).toContain(`${summary.approval}%`);
    } else {
      expect(details.querySelector("table")).toBeNull();
    }
  }
});

it("asks for a rating before feedback and saves a rating without a comment", async () => {
  signIn("USER");
  const view = render(<ManualOpinionsScreen />);
  fireEvent.click(view.getByRole("button", { name: "Review DemoModerator" }));
  expect(view.queryByRole("textbox")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
  expect(view.getByRole("textbox", { name: "Feedback (optional)" })).toBeDefined();
  fireEvent.click(view.getByRole("button", { name: "Save review" }));
  await waitFor(() =>
    expect(mutate).toHaveBeenCalledWith({
      staffUserId: "staff",
      positive: false,
      review: "",
    }),
  );
});

it("preserves existing feedback when changing a rating and lets the player go back", () => {
  signIn("USER");
  ownReviews.data = [
    { targetUserId: "staff", positive: true, review: "Helpful explanations" },
  ];
  const view = render(<ManualOpinionsScreen />);
  fireEvent.click(view.getByRole("button", { name: "Review DemoModerator" }));
  fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
  expect(
    (view.getByRole("textbox", { name: "Feedback (optional)" }) as HTMLTextAreaElement)
      .value,
  ).toBe("Helpful explanations");
  fireEvent.click(view.getByRole("button", { name: "Change" }));
  expect(view.queryByRole("textbox")).toBeNull();
  expect(
    view
      .getByRole("button", { name: "Needs improvement" })
      .getAttribute("aria-pressed"),
  ).toBe("true");
});

it("keeps an offline save recoverable and retries only when the player asks", async () => {
  signIn("USER");
  type Input = client.RouterInputs["reports"]["upsertStaffReview"];
  type Result = client.RouterOutputs["reports"]["upsertStaffReview"];
  const save = vi
    .fn<() => Promise<Result>>()
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce({ success: true, message: "Saved" });
  Object.assign(client.api.reports.upsertStaffReview, {
    useMutation: (options: UseMutationOptions<Result, Error, Input>) =>
      useMutation({ ...options, mutationFn: save }),
  });
  const queryClient = new QueryClient();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ManualOpinionsScreen />
    </QueryClientProvider>,
  );
  fireEvent.click(view.getByRole("button", { name: "Review DemoModerator" }));
  fireEvent.click(view.getByRole("button", { name: "Needs improvement" }));
  const feedback = view.getByRole("textbox", {
    name: "Feedback (optional)",
  }) as HTMLTextAreaElement;
  fireEvent.change(feedback, { target: { value: "Please explain decisions." } });
  onlineManager.setOnline(false);
  fireEvent.click(view.getByRole("button", { name: "Save review" }));
  try {
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain(
        "Your feedback is still here",
      ),
    );
    expect(feedback.value).toBe("Please explain decisions.");
    expect(feedback.disabled).toBe(false);
    expect(
      (view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(
      (view.getByRole("button", { name: "Close" }) as HTMLButtonElement).disabled,
    ).toBe(false);
    expect(view.queryByRole("button", { name: "Saving…" })).toBeNull();
    await act(async () => onlineManager.setOnline(true));
    expect(save).toHaveBeenCalledTimes(1);
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Save review" }));
    });
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    expect(save).toHaveBeenCalledTimes(2);
  } finally {
    queryClient.clear();
  }
});
