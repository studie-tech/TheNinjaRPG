import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryObserver } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import type { RouterInputs, RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import ForumManagement from "@/app/[shell]/forum/manage/page";
import { trackPlayerViewReads } from "@/hooks/useStaffPlayerViewCacheUpdate";
import * as ContentBox from "@/layout/ContentBox";
import * as UserSearchSelect from "@/layout/UserSearchSelect";
import * as toast from "@/libs/toast";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { deferred } from "../../setup/deferred";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

let queryClient: QueryClient;
let hasLocations: boolean;
let requests: RouterInputs["forum"]["saveGrant"][];
let response: { success: boolean; message: string };
let holdSave: boolean;
let finishSave: (() => void) | undefined;
let reviewPosts: NonNullable<RouterOutputs["forum"]["administration"]>["posts"];
let reviewRequests: { path: string; input: unknown }[];
let canManage: boolean;
let canModerate: boolean;
let hasMoreReviews: boolean;

beforeEach(() => {
  installBrowserGlobals({ events: [], scrollIntoView: true });
  hasLocations = true;
  requests = [];
  response = { success: true, message: "Capabilities saved" };
  holdSave = false;
  finishSave = undefined;
  reviewPosts = [];
  reviewRequests = [];
  canManage = true;
  canModerate = true;
  hasMoreReviews = false;
  Object.assign(vi.spyOn(client, "api" as never), {
    forum: testApi.forum,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue({
    data: { userId: "staff", role: "CODING-ADMIN" },
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  vi.spyOn(UserSearchSelect, "default").mockImplementation(({ useFormMethods }) => (
    <>
      <button
        type="button"
        onClick={() =>
          useFormMethods.setValue("users", [
            {
              userId: "player",
              username: "Player",
              avatar: null,
              federalStatus: "NONE",
              rank: "STUDENT",
              level: 1,
            },
          ])
        }
      >
        Select player
      </button>
      <button type="button" onClick={() => useFormMethods.setValue("users", [])}>
        Clear player
      </button>
    </>
  ));
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

/** Exercise the actual staff form with controlled application responses and the existing picker contract. */
function renderWorkspace(hasAccess: boolean) {
  const trpcClient = testApi.createClient({
    links: [
      () =>
        ({ op }) =>
          observable((observer) => {
            let data: unknown = [];
            if (op.path === "forum.analytics") data = null;
            if (op.path === "forum.administration" && !hasAccess) data = null;
            else if (op.path === "forum.administration")
              data = {
                canManage,
                boards: hasLocations
                  ? [
                      {
                        id: "board",
                        sectionId: "section",
                        name: "Strategy",
                        permissions: {
                          moderate: canModerate,
                          approve: true,
                          removeOthers: canModerate,
                        },
                      },
                    ]
                  : [],
                sections: hasLocations ? [{ id: "section", name: "Community" }] : [],
                grants: [],
                restrictions: [],
                threads: [],
                posts: reviewPosts,
                logs: [],
                hasMoreReviews,
              };
            if (op.path === "forum.effectivePermissions")
              data = { username: "Player", boards: [] };
            if (
              [
                "forum.saveGrant",
                "forum.moderatePost",
                "forum.saveBoard",
                "forum.saveSection",
                "forum.restrict",
              ].includes(op.path)
            ) {
              if (op.path === "forum.saveGrant")
                requests.push(op.input as RouterInputs["forum"]["saveGrant"]);
              else reviewRequests.push({ path: op.path, input: op.input });
              const complete = () => {
                observer.next({ result: { data: response } });
                observer.complete();
              };
              if (holdSave) finishSave = complete;
              else complete();
              return;
            }
            observer.next({ result: { data } });
            observer.complete();
          }),
    ],
  });
  return render(
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <ForumManagement />
    </TrpcTestProviders>,
  );
}

async function renderManagement(tab = "Staff") {
  const view = renderWorkspace(true);
  const target = await view.findByRole("button", { name: tab });
  if (tab !== "Approvals") fireEvent.click(target);
  return view;
}

it.each([false, true])(
  "drops staff controls while paging into player view (first page observed=%s)",
  async (observed) => {
    trackPlayerViewReads(queryClient);
    const readProfile = async (playsAsPlayer: boolean) => {
      const data = { userId: "staff", role: "MODERATOR", playsAsPlayer };
      mockUserContextValue({ data });
      await queryClient.fetchQuery({
        queryKey: getQueryKey(testApi.profile.getUser, undefined, "query"),
        queryFn: async () => ({ userData: data }),
      });
    };
    await readProfile(false);
    const staffPage = {
      canManage: true,
      boards: [],
      posts: [],
      threads: [],
      hasMoreReviews: true,
    };
    const pending = deferred<typeof staffPage>();
    const trpcClient = fakeTrpcClient((_path, input) =>
      (input as RouterInputs["forum"]["administration"]).reviewPage === 0
        ? staffPage
        : pending.promise,
    );
    const page = () => (
      <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
        <ForumManagement />
      </TrpcTestProviders>
    );
    const view = render(page());
    fireEvent.click(await view.findByRole("button", { name: "Next" }));
    expect(view.getByText("Loading approvals and recovery…")).toBeTruthy();
    expect(view.getByRole("button", { name: "Staff" })).toBeTruthy();

    const firstPage = getQueryKey(
      testApi.forum.administration,
      { query: "", reviewPage: 0 },
      "query",
    );
    const unsubscribe = observed
      ? new QueryObserver(queryClient, {
          queryKey: firstPage,
          enabled: false,
        }).subscribe(() => {})
      : undefined;
    await act(() => readProfile(true));
    expect(!!queryClient.getQueryState(firstPage)).toBe(observed);
    expect(queryClient.getQueryData(firstPage)).toBeUndefined();
    unsubscribe?.();
    view.rerender(page());
    expect(view.queryByRole("button", { name: "Staff" })).toBeNull();
    expect(view.getByText("Loading staff workspace…")).toBeTruthy();

    pending.resolve({ ...staffPage, canManage: false, hasMoreReviews: false });
    expect(await view.findByRole("button", { name: "Approvals" })).toBeTruthy();
    expect(view.queryByRole("button", { name: "Staff" })).toBeNull();
  },
);

it("directs moderators in player view to the switch instead of denying permission", async () => {
  mockUserContextValue({ data: { role: "MODERATOR", playsAsPlayer: true } });
  const view = renderWorkspace(false);
  const link = await view.findByRole("link", { name: "Staff tools" });
  expect(link.getAttribute("href")).toBe("/manual#staff-tools");
  expect(view.queryByText(/do not have permission/)).toBeNull();
});

it.each([
  { role: "CONTENT", playsAsPlayer: true },
  { role: "MODERATOR", playsAsPlayer: false },
  { role: "MODERATOR", playsAsPlayer: true, isSilenced: true },
  { role: "MODERATOR", playsAsPlayer: true, isBanned: true },
])("shows only the permission denial for %p", async (data) => {
  mockUserContextValue({ data });
  const view = renderWorkspace(false);
  expect(await view.findByText(/do not have permission/)).toBeTruthy();
  expect(view.queryByRole("link", { name: "Staff tools" })).toBeNull();
});

it("keeps individual forum access available in player view", async () => {
  mockUserContextValue({ data: { role: "CONTENT", playsAsPlayer: true } });
  const view = await renderManagement("Approvals");
  expect(view.queryByRole("link", { name: "Staff tools" })).toBeNull();
});

it.each(["Boards", "Staff", "Restrictions", "Analytics"])(
  "returns to approvals when a refreshed grant no longer allows %s",
  async (name) => {
    const view = await renderManagement(name);
    expect(view.getByRole("button", { name, pressed: true })).toBeTruthy();
    canManage = false;
    canModerate = false;
    await act(async () => {
      await queryClient.invalidateQueries();
    });
    expect(
      await view.findByRole("button", { name: "Approvals", pressed: true }),
    ).toBeTruthy();
    expect(view.queryByRole("button", { name })).toBeNull();
    expect(
      view.getByText("No content awaiting approval or recovery on this page."),
    ).toBeTruthy();
  },
);

it("explains a missing player and applies selection and clearing without a second confirmation", async () => {
  const view = await renderManagement();
  const save = view.getByRole("button", {
    name: "Save capabilities",
  }) as HTMLButtonElement;
  const hint = view.getByText("Select a player before saving capabilities.");
  expect(save.disabled).toBe(true);
  expect(save.getAttribute("aria-describedby")).toBe(hint.id);
  fireEvent.change(view.getByLabelText("Reason for the audit log"), {
    target: { value: "Support moderation" },
  });
  fireEvent.submit(save.closest("form")!);
  expect(requests).toHaveLength(0);
  fireEvent.click(view.getByRole("button", { name: "Select player" }));
  await waitFor(() => expect(save.disabled).toBe(false));
  expect(await view.findByText("Selected: Player")).toBeTruthy();
  expect(view.queryByText("Select a player before saving capabilities.")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Clear player" }));
  await waitFor(() => expect(save.disabled).toBe(true));
  expect(view.getByText("Select a player before saving capabilities.")).toBeTruthy();
  fireEvent.submit(save.closest("form")!);
  expect(requests).toHaveLength(0);
});

it("explains missing locations and trimmed audit reasons, and permits a valid global assignment", async () => {
  hasLocations = false;
  const view = await renderManagement();
  const save = view.getByRole("button", {
    name: "Save capabilities",
  }) as HTMLButtonElement;
  fireEvent.click(view.getByRole("button", { name: "Select player" }));
  expect(
    await view.findByText("Select a board before saving capabilities."),
  ).toBeTruthy();
  fireEvent.submit(save.closest("form")!);
  expect(requests).toHaveLength(0);
  fireEvent.change(view.getByLabelText("Scope"), { target: { value: "SECTION" } });
  expect(view.getByText("Select a section before saving capabilities.")).toBeTruthy();
  fireEvent.change(view.getByLabelText("Scope"), { target: { value: "GLOBAL" } });
  const reason = view.getByLabelText("Reason for the audit log");
  fireEvent.change(reason, { target: { value: "   " } });
  expect(
    view.getByText("Enter an audit reason with at least 3 characters."),
  ).toBeTruthy();
  expect(save.disabled).toBe(true);
  fireEvent.change(reason, { target: { value: "Global support" } });
  expect(save.disabled).toBe(false);
  fireEvent.submit(save.closest("form")!);
  await waitFor(() => expect(requests).toHaveLength(1));
  expect(requests[0]).toMatchObject({
    userId: "player",
    scope: "GLOBAL",
    scopeId: "*",
    reason: "Global support",
    remove: false,
  });
});

it("retains rejected edits, explains a pending save and prevents duplicate submissions", async () => {
  const view = await renderManagement();
  fireEvent.click(view.getByRole("button", { name: "Select player" }));
  const reason = view.getByLabelText("Reason for the audit log") as HTMLInputElement;
  fireEvent.change(reason, { target: { value: "Support moderation" } });
  const form = view.getByRole("button", { name: "Save capabilities" }).closest("form")!;
  response = { success: false, message: "Access changed. Try again." };
  fireEvent.submit(form);
  expect((await view.findByRole("alert")).textContent).toBe(
    "Access changed. Try again.",
  );
  expect(reason.value).toBe("Support moderation");
  response = { success: true, message: "Capabilities saved" };
  holdSave = true;
  fireEvent.submit(form);
  const pending = (await view.findByRole("button", {
    name: "Saving…",
  })) as HTMLButtonElement;
  expect(pending.disabled).toBe(true);
  expect(pending.getAttribute("aria-busy")).toBe("true");
  expect(view.queryByRole("alert")).toBeNull();
  fireEvent.submit(form);
  expect(requests).toHaveLength(2);
  await act(async () => {
    finishSave!();
  });
  await waitFor(() => expect(reason.value).toBe(""));
  expect(
    view.getByText("Enter an audit reason with at least 3 characters."),
  ).toBeTruthy();
});

/** Supply only the post state that determines the application's moderation choices. */
function queuedPost(
  id = "post",
  overrides: Partial<(typeof reviewPosts)[number]["post"]> = {},
): (typeof reviewPosts)[number] {
  return {
    post: {
      id,
      content: `<p>Evidence for ${id}</p>`,
      isApproved: false,
      isReported: false,
      deletedAt: null,
      ...overrides,
    },
    thread: { id: "topic", title: `Review ${id}`, boardId: "board", isApproved: true },
  } as (typeof reviewPosts)[number];
}

it("shows a compact queue without empty sections, global decision fields or unnecessary pagination", async () => {
  reviewPosts = [queuedPost()];
  const view = await renderManagement("Approvals");
  expect(
    view.queryByRole("navigation", { name: "Approvals and recovery pages" }),
  ).toBeNull();
  expect(
    view.queryByRole("region", { name: "Topics awaiting approval or recovery" }),
  ).toBeNull();
  expect(
    view.getByRole("region", { name: "Posts awaiting approval or recovery" }),
  ).toBeTruthy();
  expect(view.getByLabelText("Reason for the audit log").closest("details")?.open).toBe(
    false,
  );
  expect(view.queryByRole("option", { name: /review/i })).toBeNull();
  expect(view.queryByRole("button", { name: "Select player" })).toBeNull();
  expect(view.getByText(/Reported content is handled in Player reports/)).toBeTruthy();
  expect(view.getByRole("link", { name: "Player reports" }).getAttribute("href")).toBe(
    "/reports",
  );
  expect(
    view.getByRole("button", { name: "Approvals" }).getAttribute("aria-pressed"),
  ).toBe("true");
});

it("keeps decision fields and feedback local to the opened post", async () => {
  reviewPosts = [queuedPost("first"), queuedPost("second")];
  const view = await renderManagement("Approvals");
  const first = view.getByText("Review first").closest("details")!;
  const second = view.getByText("Review second").closest("details")!;
  fireEvent.click(first.querySelector("summary")!);
  fireEvent.click(second.querySelector("summary")!);
  fireEvent.change(within(first).getByLabelText("Reason for the audit log"), {
    target: { value: "Publication checked" },
  });
  expect(
    (within(first).getByRole("button", { name: "Approve post" }) as HTMLButtonElement)
      .disabled,
  ).toBe(false);
  expect(
    (within(second).getByRole("button", { name: "Approve post" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  expect(
    (within(second).getByLabelText("Reason for the audit log") as HTMLInputElement)
      .value,
  ).toBe("");
  const disabled = within(second).getByRole("button", { name: "Approve post" });
  expect(disabled.getAttribute("aria-describedby")).toBe(
    within(second).getByRole("status").id,
  );
});

it.each(["APPROVE", "RESTORE", "REMOVE"])(
  "retains the %s content action and its existing tRPC contract",
  async (action) => {
    reviewPosts = [
      queuedPost(
        "post",
        action === "APPROVE"
          ? { isApproved: false }
          : action === "RESTORE"
            ? { deletedAt: new Date() }
            : {},
      ),
    ];
    const view = await renderManagement("Approvals");
    fireEvent.click(view.getByText("Review post").closest("summary")!);
    fireEvent.change(view.getByLabelText("Action"), { target: { value: action } });
    fireEvent.change(view.getByLabelText("Reason for the audit log"), {
      target: { value: "Forum policy decision" },
    });
    fireEvent.submit(view.getByLabelText("Action").closest("form")!);
    await waitFor(() =>
      expect(reviewRequests).toEqual([
        {
          path: "forum.moderatePost",
          input: { postId: "post", action, reason: "Forum policy decision" },
        },
      ]),
    );
  },
);

it("limits approval staff to permitted actions and explains an empty queue", async () => {
  canModerate = false;
  reviewPosts = [queuedPost("post", { isApproved: false })];
  const view = await renderManagement("Approvals");
  fireEvent.click(view.getByText("Review post").closest("summary")!);
  expect(view.getAllByRole("option").map((option) => option.textContent)).toEqual([
    "Approve post",
  ]);
  reviewPosts = [];
  await act(async () => {
    await queryClient.invalidateQueries();
  });
  expect(
    await view.findByText("No content awaiting approval or recovery on this page."),
  ).toBeTruthy();
  expect(
    view.queryByRole("region", { name: "Posts awaiting approval or recovery" }),
  ).toBeNull();
});

it("retains rejected decisions for retry, shows pending state and guards duplicate submissions", async () => {
  reviewPosts = [queuedPost()];
  const view = await renderManagement("Approvals");
  fireEvent.click(view.getByText("Review post").closest("summary")!);
  const reason = view.getByLabelText("Reason for the audit log") as HTMLInputElement;
  const form = reason.closest("form")!;
  fireEvent.change(reason, { target: { value: "   " } });
  fireEvent.submit(form);
  expect(reviewRequests).toHaveLength(0);
  fireEvent.change(reason, { target: { value: "Publication checked" } });
  response = { success: false, message: "Access changed. Try again." };
  fireEvent.submit(form);
  expect((await view.findByRole("alert")).textContent).toBe(
    "Access changed. Try again.",
  );
  expect(reason.value).toBe("Publication checked");
  holdSave = true;
  response = { success: true, message: "Review saved" };
  fireEvent.submit(form);
  const saving = (await view.findByRole("button", {
    name: "Saving…",
  })) as HTMLButtonElement;
  expect(saving.disabled).toBe(true);
  expect(view.queryByRole("alert")).toBeNull();
  fireEvent.submit(form);
  expect(reviewRequests).toHaveLength(2);
  await act(async () => {
    finishSave!();
  });
  await waitFor(() => expect(reason.value).toBe(""));
});

it("keeps paging available when there is another page or a previous page", async () => {
  hasMoreReviews = true;
  const view = await renderManagement("Approvals");
  const next = view.getByRole("button", { name: "Next" });
  hasMoreReviews = false;
  fireEvent.click(next);
  expect(await view.findByText("Page 2")).toBeTruthy();
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Previous" }) as HTMLButtonElement).disabled,
    ).toBe(false),
  );
  expect(
    (view.getByRole("button", { name: "Next" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  fireEvent.click(view.getByRole("button", { name: "Previous" }));
  await waitFor(() =>
    expect(
      view.queryByRole("navigation", { name: "Approvals and recovery pages" }) === null,
    ).toBe(true),
  );
});

it("focuses a board edit task, keeps optional settings compact and returns to the directory on cancel", async () => {
  const view = await renderManagement("Boards");
  fireEvent.click(view.getByRole("button", { name: "Edit board Strategy" }));
  const heading = view.getByRole("heading", { name: "Edit board: Strategy" });
  await waitFor(() => expect(document.activeElement).toBe(heading));
  expect(view.queryByRole("button", { name: "New board" })).toBeNull();
  expect(view.queryByRole("link", { name: "Strategy" })).toBeNull();
  expect(view.getByText("Posting & archive settings").closest("details")?.open).toBe(
    false,
  );
  expect(
    view.getByText("Access policy", { selector: "summary" }).closest("details")?.open,
  ).toBe(false);
  fireEvent.change(view.getByLabelText("Name"), {
    target: { value: "Unsubmitted name" },
  });
  fireEvent.click(view.getByRole("button", { name: "Cancel" }));
  expect(await view.findByRole("button", { name: "New board" })).toBeTruthy();
  expect(document.activeElement).toBe(
    view.getByRole("heading", { name: "Boards & sections" }),
  );
  expect(reviewRequests).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: "Edit board Strategy" }));
  expect((view.getByLabelText("Name") as HTMLInputElement).value).toBe("Strategy");
  fireEvent.click(view.getByRole("button", { name: "Back to boards" }));
  expect(await view.findByRole("link", { name: "Strategy" })).toBeTruthy();
});

it.each(["board", "section"])(
  "preserves rejected %s edits and prevents closing or resubmitting during save",
  async (kind) => {
    const view = await renderManagement("Boards");
    fireEvent.click(
      view.getByRole("button", {
        name: kind === "board" ? "Edit board Strategy" : "Edit section Community",
      }),
    );
    const reason = view.getByLabelText("Reason for the audit log") as HTMLInputElement;
    fireEvent.change(reason, { target: { value: "Clarify the forum layout" } });
    const form = view.getByRole("button", { name: `Save ${kind}` }).closest("form")!;
    response = { success: false, message: "Settings changed. Please retry." };
    fireEvent.submit(form);
    expect((await view.findByRole("alert")).textContent).toBe(response.message);
    expect(reason.value).toBe("Clarify the forum layout");
    holdSave = true;
    response = { success: true, message: "Settings saved" };
    fireEvent.submit(form);
    expect(
      ((await view.findByRole("button", { name: "Saving…" })) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(
      (view.getByRole("button", { name: "Cancel" }) as HTMLButtonElement).disabled,
    ).toBe(true);
    expect(
      (view.getByRole("button", { name: "Back to boards" }) as HTMLButtonElement)
        .disabled,
    ).toBe(true);
    expect(view.queryByRole("alert")).toBeNull();
    fireEvent.submit(form);
    expect(reviewRequests).toHaveLength(2);
    expect(reviewRequests[1]).toMatchObject({
      path: kind === "board" ? "forum.saveBoard" : "forum.saveSection",
      input: { reason: "Clarify the forum layout" },
    });
    await act(async () => {
      finishSave!();
    });
    expect(
      await view.findByRole("heading", { name: "Boards & sections" }),
    ).toBeTruthy();
  },
);

it("explains restriction prerequisites, retains rejected inputs and clears the reason after success", async () => {
  const view = await renderManagement("Restrictions");
  const save = view.getByRole("button", {
    name: "Restrict posting",
  }) as HTMLButtonElement;
  const form = save.closest("form")!;
  expect(save.disabled).toBe(true);
  expect(view.getByText("Select a player before restricting posting.")).toBeTruthy();
  fireEvent.submit(form);
  expect(reviewRequests).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: "Select player" }));
  expect(
    await view.findByText("Enter an audit reason with at least 3 characters."),
  ).toBeTruthy();
  const reason = view.getByLabelText("Reason for the audit log") as HTMLInputElement;
  fireEvent.change(reason, { target: { value: "Keep discussion on topic" } });
  response = { success: false, message: "Access changed. Try again." };
  fireEvent.submit(form);
  expect((await view.findByRole("alert")).textContent).toBe(response.message);
  expect(reason.value).toBe("Keep discussion on topic");
  response = { success: true, message: "Posting restricted" };
  holdSave = true;
  fireEvent.submit(form);
  expect(
    ((await view.findByRole("button", { name: "Saving…" })) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.submit(form);
  expect(reviewRequests).toHaveLength(2);
  expect(reviewRequests[1]).toMatchObject({
    path: "forum.restrict",
    input: {
      userId: "player",
      boardId: null,
      remove: false,
      reason: "Keep discussion on topic",
    },
  });
  await act(async () => {
    finishSave!();
  });
  await waitFor(() => expect(reason.value).toBe(""));
});
