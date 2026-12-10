import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  QueryClient,
  QueryClientProvider,
  type UseMutationOptions,
  useMutation,
} from "@tanstack/react-query";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { StaffApprovalGroups } from "@/drizzle/constants";
import * as Avatar from "@/layout/Avatar";
import * as ContentBox from "@/layout/ContentBox";
import * as Conversation from "@/layout/Conversation";
import * as Link from "@/layout/Link";
import * as toast from "@/libs/toast";
import { ApplicationDetailScreen } from "@/screens/manual/staff/applications/ApplicationDetailScreen";
import { mockUserContextValue } from "../../../../setup/userContext";

type Result = RouterOutputs["applications"]["approve"];
type Input = RouterInputs["applications"]["approve"];
let queryClient: QueryClient;
let response: Result;
let approvals: { group: string; state: "APPROVED" | "REJECTED" }[];
let deferredApproval: Promise<Result> | undefined;
const invalidateApplication = vi.fn(async () => undefined);
const invalidateList = vi.fn(async () => undefined);

beforeEach(() => {
  vi.clearAllMocks();
  deferredApproval = undefined;
  approvals = [];
  queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  mockUserContextValue({ data: { userId: "owner", role: "OWNER" } } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent }) => (
      <div>
        {topRightContent}
        {children}
      </div>
    ),
  );
  vi.spyOn(Avatar, "default").mockImplementation(() => null);
  vi.spyOn(Conversation, "default").mockImplementation(() => null);
  vi.spyOn(Link, "default").mockImplementation(({ children }) => (
    <span>{children}</span>
  ));
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      applications: {
        get: { invalidate: invalidateApplication },
        list: { invalidate: invalidateList },
      },
    }),
    applications: {
      get: {
        useQuery: (input: Input) => ({
          data: {
            id: input.id,
            targetRole: "CONTENT",
            state: "PENDING",
            approvals,
            applicantUserId: "player",
            conversationId: "conversation",
          },
          isPending: false,
        }),
      },
      approve: {
        useMutation: (options: UseMutationOptions<Result, Error, Input>) =>
          useMutation({
            ...options,
            mutationFn: async () => deferredApproval ?? response,
          }),
      },
      reject: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
  });
});
afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
});

it.each(["the account changed", "the application or approvals changed"])(
  "refreshes a recorded approval when promotion failed because %s",
  async (reason) => {
    response = {
      success: false,
      approvalRecorded: true,
      message: `Approval recorded, but promotion was not completed because ${reason}. Refresh and retry.`,
    };
    const view = render(
      <QueryClientProvider client={queryClient}>
        <ApplicationDetailScreen params={{ applicationId: "application" }} />
      </QueryClientProvider>,
    );
    fireEvent.click(view.getByRole("button", { name: "Approve" }));
    await waitFor(() =>
      expect(invalidateApplication).toHaveBeenCalledWith({ id: "application" }),
    );
    expect(invalidateList).toHaveBeenCalledTimes(1);
    expect(toast.showMutationToast).toHaveBeenCalledWith(response);
    await waitFor(() =>
      expect(
        (view.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled,
      ).toBe(false),
    );
  },
);

it("does not refresh an approval rejected before the vote was saved", async () => {
  response = {
    success: false,
    message: "Only approval staff can approve applications",
  };
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ApplicationDetailScreen params={{ applicationId: "application" }} />
    </QueryClientProvider>,
  );
  fireEvent.click(view.getByRole("button", { name: "Approve" }));
  await waitFor(() => expect(toast.showMutationToast).toHaveBeenCalledWith(response));
  expect(invalidateApplication).not.toHaveBeenCalled();
  expect(invalidateList).not.toHaveBeenCalled();
});

it("reconciles the application submitted before the selection changed", async () => {
  response = {
    success: false,
    approvalRecorded: true,
    message: "Approval recorded, but promotion was not completed.",
  };
  let resolveApproval!: (result: Result) => void;
  deferredApproval = new Promise<Result>((resolve) => {
    resolveApproval = resolve;
  });
  const screen = (applicationId: string) => (
    <QueryClientProvider client={queryClient}>
      <ApplicationDetailScreen params={{ applicationId }} />
    </QueryClientProvider>
  );
  const view = render(screen("application"));
  fireEvent.click(view.getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Approve" }) as HTMLButtonElement).disabled,
    ).toBe(true),
  );
  view.rerender(screen("other-application"));
  resolveApproval(response);
  await waitFor(() =>
    expect(invalidateApplication).toHaveBeenCalledWith({ id: "application" }),
  );
  expect(invalidateApplication).not.toHaveBeenCalledWith({ id: "other-application" });
  expect(invalidateList).toHaveBeenCalledTimes(1);
});

it("offers promotion retry after every approval was saved", async () => {
  approvals = StaffApprovalGroups.map((group) => ({ group, state: "APPROVED" }));
  response = { success: true, message: "Applicant promoted" };
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ApplicationDetailScreen params={{ applicationId: "application" }} />
    </QueryClientProvider>,
  );
  expect(view.queryByRole("button", { name: "Approve" })).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Retry promotion" }));
  await waitFor(() =>
    expect(invalidateApplication).toHaveBeenCalledWith({ id: "application" }),
  );
  expect(invalidateList).toHaveBeenCalledTimes(1);
});

it("disables rejection while approval is pending and refreshes after an uncertain failure", async () => {
  let reject!: (error: Error) => void;
  deferredApproval = new Promise((_resolve, rejectPromise) => {
    reject = rejectPromise;
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ApplicationDetailScreen params={{ applicationId: "application" }} />
    </QueryClientProvider>,
  );
  fireEvent.click(view.getByRole("button", { name: "Approve" }));
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Reject" }) as HTMLButtonElement).disabled,
    ).toBe(true),
  );
  reject(new Error("Uncertain delivery"));
  await waitFor(() =>
    expect(invalidateApplication).toHaveBeenCalledWith({ id: "application" }),
  );
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Reject" }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
});
