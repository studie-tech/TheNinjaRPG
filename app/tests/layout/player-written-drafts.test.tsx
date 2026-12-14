import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import type { PropsWithChildren } from "react";
import { useController, useWatch } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import * as navigation from "@/hooks/navigation";
import * as ContentBox from "@/layout/ContentBox";
import * as Modal from "@/layout/Modal";
import { NewConversationPrompt } from "@/layout/NewConversationPrompt";
import * as Post from "@/layout/Post";
import ReportUser from "@/layout/Report";
import * as RichInput from "@/layout/RichInput";
import * as userSelect from "@/layout/UserSearchSelect";
import { playerDraftKey, readPlayerDraft, writePlayerDraft } from "@/libs/playerDrafts";
import * as toast from "@/libs/toast";
import { CreateSupportTicketScreen } from "@/screens/support/create/CreateSupportTicketScreen";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../setup/trpc";
import { mockUserContextValue } from "../setup/userContext";

let resolveSend: (value: TestResult) => void;
const wrapper = ({ children }: PropsWithChildren) => (
  <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
);
const push = vi.fn();
const sent = vi.fn();
type TestResult = {
  success: boolean;
  message: string;
  conversationId?: string;
  data?: { ticketId: string };
};
type Callbacks = {
  onMutate?: (input: unknown) => unknown;
  onSuccess?: (result: TestResult, input: unknown, context: unknown) => unknown;
  onSettled?: () => void;
};
const mutation = (options: Callbacks = {}) => ({
  isPending: false,
  mutate: async (input: unknown, callbacks: Callbacks = {}) => {
    const context = await options.onMutate?.(input);
    sent(input);
    const result = await new Promise<TestResult>((resolve) => {
      resolveSend = resolve;
    });
    await options.onSuccess?.(result, input, context);
    await callbacks.onSuccess?.(result, input, context);
    options.onSettled?.();
  },
});
beforeEach(() => {
  sessionStorage.clear();
  installBrowserGlobals({ resizeObserver: true });
  sent.mockClear();
  push.mockClear();
  mockUserContextValue({
    data: {
      userId: "writer",
      username: "Writer",
      role: "USER",
      level: 50,
      isBanned: false,
      isSilenced: false,
    },
  } as never);
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({ push } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(Modal, "default").mockImplementation(
    ({ children, onAccept, isOpen, proceedDisabled }) =>
      isOpen ? (
        <div role="dialog">
          {children}
          <button
            type="button"
            disabled={proceedDisabled}
            onClick={() => onAccept?.({} as never)}
          >
            Submit writing
          </button>
        </div>
      ) : null,
  );
  vi.spyOn(Post, "default").mockImplementation(({ children }) => <div>{children}</div>);
  vi.spyOn(RichInput, "default").mockImplementation(({ control, id, label }) => {
    const { field } = useController({ control, name: id });
    return <textarea aria-label={label || id} {...field} value={field.value ?? ""} />;
  });
  vi.spyOn(userSelect, "default").mockImplementation(({ useFormMethods }) => (
    <button
      type="button"
      onClick={() =>
        useFormMethods.setValue("users", [
          {
            userId: "friend",
            username: "Friend",
            rank: "GENIN",
            level: 10,
            avatar: null,
            federalStatus: "NONE",
            village: { name: "Akikaze", hexColor: "#003366", kageId: null },
          },
        ])
      }
    >
      Pick Friend
    </button>
  ));
  const invalidate = async () => {};
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      reports: { getAll: { invalidate } },
      comments: {
        getUserConversations: { invalidate },
        getConversationComments: { invalidate },
        getForumComments: { invalidate },
      },
    }),
    support: { createTicket: { useMutation: mutation } },
    reports: { create: { useMutation: mutation } },
    comments: { createConversation: { useMutation: mutation } },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("new inbox writing does not show untouched title errors", async () => {
  const view = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  await act(async () => {});
  const title = view.getByRole("textbox", { name: "Conversation name" });
  expect(title.getAttribute("aria-invalid")).not.toBe("true");
  expect(view.queryByText(/Too small: expected string/)).toBeNull();
  fireEvent.change(title, { target: { value: "A valid conversation title" } });
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    {
      target: { value: "A valid first message." },
    },
  );
  fireEvent.click(view.getByRole("button", { name: "Pick Friend" }));
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  expect(title.getAttribute("aria-invalid")).not.toBe("true");
});

it("a cleared suggested receiver remains empty when its writing recovers", async () => {
  const friend = {
    userId: "friend",
    username: "Friend",
    rank: "GENIN" as const,
    level: 10,
    avatar: null,
    federalStatus: "NONE" as const,
    village: { name: "Akikaze", hexColor: "#003366", kageId: null },
  };
  vi.spyOn(userSelect, "default").mockImplementation(({ useFormMethods }) => {
    const users = useWatch({ control: useFormMethods.control, name: "users" });
    return (
      <>
        <output data-testid="selected-receivers">
          {users.map((user) => user.username).join(",")}
        </output>
        <button type="button" onClick={() => useFormMethods.setValue("users", [])}>
          Clear receivers
        </button>
        <button
          type="button"
          onClick={() => useFormMethods.setValue("users", [friend])}
        >
          Pick Friend
        </button>
      </>
    );
  });
  const props = {
    newButton: "New conversation",
    defaultOpen: true,
    preSelectedUser: friend,
  };
  const view = render(<NewConversationPrompt {...props} />, { wrapper });
  fireEvent.change(view.getByRole("textbox", { name: "Conversation name" }), {
    target: { value: "Waiting for a different recipient" },
  });
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "Keep my writing, but I removed the suggested recipient." } },
  );
  fireEvent.click(view.getByRole("button", { name: "Clear receivers" }));
  await waitFor(() =>
    expect(view.getByTestId("selected-receivers").textContent).toBe(""),
  );
  view.unmount();
  const recovered = render(<NewConversationPrompt {...props} />, { wrapper });
  await act(async () => {});
  expect(recovered.getByTestId("selected-receivers").textContent).toBe("");
  expect(
    (
      recovered.getByRole("textbox", {
        name: "Initial conversation message",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Keep my writing, but I removed the suggested recipient.");
  expect(
    readPlayerDraft(playerDraftKey("writer", "new-conversation:friend"), [
      "title",
      "comment",
      "users",
    ])?.values.users,
  ).toEqual([]);
  expect(
    (recovered.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.click(recovered.getByRole("button", { name: "Pick Friend" }));
  await waitFor(() =>
    expect(
      (recovered.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
});

it("inbox writing warns when only receiver recovery cannot be saved", async () => {
  const receiversKey = playerDraftKey("writer", "new-conversation-receivers:new");
  const storage = window.sessionStorage;
  const restore = swapProperty(window, "sessionStorage", {
    getItem: storage.getItem.bind(storage),
    removeItem: storage.removeItem.bind(storage),
    setItem(key: string, value: string) {
      if (key === receiversKey) throw new DOMException("full", "QuotaExceededError");
      storage.setItem(key, value);
    },
  });
  try {
    const view = render(
      <NewConversationPrompt newButton="New conversation" defaultOpen />,
      { wrapper },
    );
    fireEvent.change(view.getByRole("textbox", { name: "Conversation name" }), {
      target: { value: "A recoverable inbox title" },
    });
    fireEvent.change(
      view.getByRole("textbox", { name: "Initial conversation message" }),
      { target: { value: "My main writing still fits in storage." } },
    );
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Pick Friend" }));
    });
    expect(
      readPlayerDraft(playerDraftKey("writer", "new-conversation:new"), [
        "title",
        "comment",
        "users",
      ])?.values,
    ).toMatchObject({
      comment: "My main writing still fits in storage.",
      users: ["friend"],
    });
    expect(sessionStorage.getItem(receiversKey)).toBeNull();
    expect(
      view.queryByText(/Draft recovery is unavailable in this tab/),
    ).not.toBeNull();
    expect(
      (
        view.getByRole("textbox", {
          name: "Initial conversation message",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("My main writing still fits in storage.");
    await waitFor(() =>
      expect(
        (view.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
  } finally {
    cleanup();
    restore();
  }
});

it("support tickets recover their title and rich description after interruption", () => {
  const view = render(<CreateSupportTicketScreen />);
  fireEvent.change(view.getByRole("textbox", { name: "Title *" }), {
    target: { value: "A ticket about training" },
  });
  fireEvent.change(view.getByRole("textbox", { name: /Description/ }), {
    target: { value: "<p>The details I do not want to lose.</p>" },
  });
  view.unmount();
  const recovered = render(<CreateSupportTicketScreen />);
  expect(
    (recovered.getByRole("textbox", { name: "Title *" }) as HTMLInputElement).value,
  ).toBe("A ticket about training");
  expect(
    (recovered.getByRole("textbox", { name: /Description/ }) as HTMLTextAreaElement)
      .value,
  ).toContain("do not want to lose");
  fireEvent.click(recovered.getByRole("button", { name: "Discard draft" }));
  expect(sessionStorage.getItem(playerDraftKey("writer", "support:new"))).toBeNull();
  expect(recovered.getAllByRole("combobox")[0]?.textContent).not.toContain(
    "BUG REPORT",
  );
});

it("report reasons are tied to the reported content and clear on confirmed success", async () => {
  const props = {
    button: "Report",
    system: "conversation_comment" as const,
    user: { userId: "reported", username: "Reported" } as never,
    content: { id: "message-one" },
  };
  const view = render(<ReportUser {...props} />);
  fireEvent.click(view.getByRole("button", { name: "Report Reported" }));
  fireEvent.change(view.getByRole("textbox", { name: "Report reason" }), {
    target: { value: "The context for my report." },
  });
  view.unmount();
  const other = render(<ReportUser {...props} content={{ id: "message-two" }} />);
  fireEvent.click(other.getByRole("button", { name: "Report Reported" }));
  expect((other.getByRole("textbox") as HTMLTextAreaElement).value).toBe("");
  other.unmount();
  const recovered = render(<ReportUser {...props} />);
  fireEvent.click(recovered.getByRole("button", { name: "Report Reported" }));
  expect((recovered.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
    "The context for my report.",
  );
  await waitFor(() =>
    expect(
      (recovered.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(recovered.getByRole("button", { name: "Submit writing" }));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  recovered.unmount();
  resolveSend({ success: true, message: "Reported" });
  await waitFor(() =>
    expect(
      sessionStorage.getItem(
        playerDraftKey("writer", "report:conversation_comment:message-one:reported"),
      ),
    ).toBeNull(),
  );
});

it("new inbox conversations recover visible receivers and text and retain failed sends", async () => {
  const view = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  fireEvent.click(view.getByRole("button", { name: "Pick Friend" }));
  fireEvent.change(view.getByRole("textbox", { name: "Conversation name" }), {
    target: { value: "An unfinished conversation" },
  });
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "My unsent message to a friend." } },
  );
  view.unmount();
  const recovered = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  expect(
    (recovered.getByRole("textbox", { name: "Conversation name" }) as HTMLInputElement)
      .value,
  ).toBe("An unfinished conversation");
  expect(
    readPlayerDraft(playerDraftKey("writer", "new-conversation-receivers:new"), [
      "users",
    ])?.values.users,
  ).toMatchObject([{ userId: "friend" }]);
  await waitFor(() =>
    expect(
      (recovered.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(recovered.getByRole("button", { name: "Submit writing" }));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  resolveSend({ success: false, message: "Try again" });
  await waitFor(() =>
    expect(
      (
        recovered.getByRole("textbox", {
          name: "Initial conversation message",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("My unsent message to a friend."),
  );
  fireEvent.click(recovered.getByRole("button", { name: "Submit writing" }));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(2));
  resolveSend({ success: true, message: "Sent", conversationId: "new-thread" });
  await waitFor(() =>
    expect(
      sessionStorage.getItem(playerDraftKey("writer", "new-conversation:new")),
    ).toBeNull(),
  );
});

it("changing the preselected recipient creates an isolated composer", () => {
  const friend = {
    userId: "friend",
    username: "Friend",
    rank: "GENIN" as const,
    level: 10,
    federalStatus: "NONE" as const,
  };
  const view = render(
    <NewConversationPrompt
      newButton="New conversation"
      defaultOpen
      preSelectedUser={friend}
    />,
    { wrapper },
  );
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "A private draft for Friend" } },
  );
  view.rerender(
    <NewConversationPrompt
      newButton="New conversation"
      defaultOpen
      preSelectedUser={{ ...friend, userId: "other", username: "Other" }}
    />,
  );
  expect(
    (
      view.getByRole("textbox", {
        name: "Initial conversation message",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("");
  view.rerender(
    <NewConversationPrompt
      newButton="New conversation"
      defaultOpen
      preSelectedUser={friend}
    />,
  );
  expect(
    (
      view.getByRole("textbox", {
        name: "Initial conversation message",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("A private draft for Friend");
});

it("does not read draft storage for report buttons whose forms are closed", () => {
  const read = vi.spyOn(window.sessionStorage, "getItem");
  render(
    <ReportUser
      button="Report"
      system="conversation_comment"
      user={{ userId: "other", username: "Other" } as never}
      content={{ id: "message" }}
    />,
  );
  expect(read).not.toHaveBeenCalled();
});

it("selecting receivers preserves writing composed before choosing them", () => {
  const view = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  fireEvent.change(view.getByRole("textbox", { name: "Conversation name" }), {
    target: { value: "A title before choosing receivers" },
  });
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "The message I wrote before choosing a friend." } },
  );
  fireEvent.click(view.getByRole("button", { name: "Pick Friend" }));
  expect(
    (view.getByRole("textbox", { name: "Conversation name" }) as HTMLInputElement)
      .value,
  ).toBe("A title before choosing receivers");
  expect(
    (
      view.getByRole("textbox", {
        name: "Initial conversation message",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("The message I wrote before choosing a friend.");
});

it("a late inbox send preserves writing reassigned to another receiver", async () => {
  const view = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  fireEvent.change(view.getByRole("textbox", { name: "Conversation name" }), {
    target: { value: "A message with a changed receiver" },
  });
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "Keep this writing for my next conversation." } },
  );
  fireEvent.click(view.getByRole("button", { name: "Pick Friend" }));
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(view.getByRole("button", { name: "Submit writing" }));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  view.unmount();
  vi.spyOn(userSelect, "default").mockImplementation(({ useFormMethods }) => (
    <button
      type="button"
      onClick={() =>
        useFormMethods.setValue("users", [
          {
            userId: "other",
            username: "Other",
            rank: "GENIN",
            level: 10,
            federalStatus: "NONE",
          },
        ])
      }
    >
      Pick Other
    </button>
  ));
  const recovered = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  fireEvent.click(recovered.getByRole("button", { name: "Pick Other" }));
  resolveSend({ success: true, message: "Sent", conversationId: "sent-thread" });
  await waitFor(() => expect(recovered.queryByRole("dialog")).not.toBeNull());
  expect(
    (
      recovered.getByRole("textbox", {
        name: "Initial conversation message",
      }) as HTMLTextAreaElement
    ).value,
  ).toBe("Keep this writing for my next conversation.");
});

it("a late inbox send acknowledges success and preserves receivers for newer writing", async () => {
  Object.assign(vi.spyOn(client, "api" as never), {
    comments: testApi.comments,
    useUtils: testApi.useUtils,
  });
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const trpcClient = fakeTrpcClient((path, input) => {
    if (path !== "comments.createConversation") {
      throw new Error(`Unexpected request ${path}`);
    }
    sent(input);
    return new Promise<TestResult>((resolve) => {
      resolveSend = resolve;
    });
  });
  const liveWrapper = ({ children }: PropsWithChildren) => (
    <TrpcTestProviders queryClient={queryClient} client={trpcClient}>
      {children}
    </TrpcTestProviders>
  );
  const notify = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  const selected = vi.fn();
  const view = render(
    <NewConversationPrompt
      newButton="New conversation"
      defaultOpen
      setSelectedConvo={selected}
    />,
    { wrapper: liveWrapper },
  );
  fireEvent.change(view.getByRole("textbox", { name: "Conversation name" }), {
    target: { value: "A conversation title" },
  });
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "First message to Friend." } },
  );
  fireEvent.click(view.getByRole("button", { name: "Pick Friend" }));
  await waitFor(() =>
    expect(
      (view.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
        .disabled,
    ).toBe(false),
  );
  fireEvent.click(view.getByRole("button", { name: "Submit writing" }));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(
    (view.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
  fireEvent.change(
    view.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "A newer message for the same Friend." } },
  );
  await act(async () =>
    resolveSend({ success: true, message: "Sent", conversationId: "first-thread" }),
  );
  await waitFor(() => expect(notify).toHaveBeenCalledTimes(1));
  expect(
    readPlayerDraft(playerDraftKey("writer", "new-conversation-receivers:new"), [
      "users",
    ])?.values.users,
  ).toMatchObject([{ userId: "friend" }]);
  expect(
    readPlayerDraft(playerDraftKey("writer", "new-conversation:new"), [
      "title",
      "comment",
      "users",
    ])?.values,
  ).toMatchObject({
    comment: "A newer message for the same Friend.",
    users: ["friend"],
  });
  expect(view.queryByRole("dialog")).not.toBeNull();
  expect(selected).not.toHaveBeenCalled();
  expect(notify.mock.calls[0]?.[1]?.hideSuccess).not.toBe(true);
  queryClient.clear();
});

it.each(["unchanged", "saved", "unsaved"] as const)(
  "a reopened inbox send acknowledges only its complete draft (%s)",
  async (change) => {
    const view = render(
      <NewConversationPrompt newButton="New conversation" defaultOpen />,
      { wrapper },
    );
    fireEvent.change(view.getByRole("textbox", { name: "Conversation name" }), {
      target: { value: "A conversation title" },
    });
    fireEvent.change(
      view.getByRole("textbox", { name: "Initial conversation message" }),
      { target: { value: "First message to Friend." } },
    );
    fireEvent.click(view.getByRole("button", { name: "Pick Friend" }));
    await waitFor(() =>
      expect(
        (view.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(view.getByRole("button", { name: "Submit writing" }));
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    const key = playerDraftKey("writer", "new-conversation:new");
    const receiversKey = playerDraftKey("writer", "new-conversation-receivers:new");
    const submitted = sessionStorage.getItem(key);
    view.unmount();
    const recovered = render(
      <NewConversationPrompt newButton="New conversation" defaultOpen />,
      { wrapper },
    );
    // Restoring both forms must preserve the receipt belonging to the pending send.
    expect(sessionStorage.getItem(key)).toBe(submitted);
    const storage = window.sessionStorage;
    const restore =
      change === "unsaved"
        ? swapProperty(window, "sessionStorage", {
            getItem: storage.getItem.bind(storage),
            removeItem: storage.removeItem.bind(storage),
            setItem() {
              throw Error("full");
            },
          })
        : () => {};
    try {
      if (change !== "unchanged")
        fireEvent.change(
          recovered.getByRole("textbox", { name: "Initial conversation message" }),
          { target: { value: "A newer message for the same Friend." } },
        );
      await act(async () => {
        resolveSend({ success: true, message: "Sent", conversationId: "first-thread" });
      });
      const message = recovered.getByRole("textbox", {
        name: "Initial conversation message",
      }) as HTMLTextAreaElement;
      if (change === "unchanged") {
        expect(message.value).toBe("");
        expect(sessionStorage.getItem(key)).toBeNull();
        expect(sessionStorage.getItem(receiversKey)).toBeNull();
        fireEvent.change(
          recovered.getByRole("textbox", { name: "Conversation name" }),
          {
            target: { value: "A second conversation" },
          },
        );
        fireEvent.change(message, { target: { value: "A new message." } });
        expect(
          readPlayerDraft(key, ["title", "comment", "users"])?.values.users,
        ).toEqual([]);
      } else {
        expect(message.value).toBe("A newer message for the same Friend.");
        expect(readPlayerDraft(receiversKey, ["users"])?.values.users).toMatchObject([
          { userId: "friend" },
        ]);
        if (change === "saved")
          expect(
            readPlayerDraft(key, ["title", "comment", "users"])?.values,
          ).toMatchObject({
            comment: "A newer message for the same Friend.",
            users: ["friend"],
          });
        else expect(sessionStorage.getItem(key)).toBeNull();
      }
    } finally {
      cleanup();
      restore();
    }
  },
);

it.each([false, true])(
  "discarding an inbox surface clears only its complete draft (newer surface: %s)",
  (hasNewerSurface) => {
    const first = render(
      <NewConversationPrompt newButton="New conversation" defaultOpen />,
      { wrapper },
    );
    const firstFields = within(first.container);
    fireEvent.change(firstFields.getByRole("textbox", { name: "Conversation name" }), {
      target: { value: "A conversation title" },
    });
    fireEvent.change(
      firstFields.getByRole("textbox", { name: "Initial conversation message" }),
      { target: { value: "First writing." } },
    );
    fireEvent.click(firstFields.getByRole("button", { name: "Pick Friend" }));
    const second = hasNewerSurface
      ? render(<NewConversationPrompt newButton="New conversation" defaultOpen />, {
          wrapper,
        })
      : null;
    if (second)
      fireEvent.change(
        within(second.container).getByRole("textbox", {
          name: "Initial conversation message",
        }),
        { target: { value: "Newer writing elsewhere." } },
      );
    const key = playerDraftKey("writer", "new-conversation:new");
    const receiversKey = playerDraftKey("writer", "new-conversation-receivers:new");
    const saved = sessionStorage.getItem(key);
    fireEvent.click(firstFields.getByRole("button", { name: "Discard draft" }));
    if (second) {
      expect(sessionStorage.getItem(key)).toBe(saved);
      expect(readPlayerDraft(receiversKey, ["users"])?.values.users).toMatchObject([
        { userId: "friend" },
      ]);
      expect(
        (
          within(second.container).getByRole("textbox", {
            name: "Initial conversation message",
          }) as HTMLTextAreaElement
        ).value,
      ).toBe("Newer writing elsewhere.");
    } else {
      expect(sessionStorage.getItem(key)).toBeNull();
      expect(sessionStorage.getItem(receiversKey)).toBeNull();
    }
    expect(
      (
        firstFields.getByRole("textbox", {
          name: "Initial conversation message",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("");
  },
);

it.each(["discard", "send"] as const)(
  "clearing the current inbox draft does not resurrect older writing (%s)",
  async (action) => {
    const first = render(
      <NewConversationPrompt newButton="New conversation" defaultOpen />,
      { wrapper },
    );
    const older = within(first.container);
    fireEvent.change(older.getByRole("textbox", { name: "Conversation name" }), {
      target: { value: "A conversation title" },
    });
    fireEvent.change(
      older.getByRole("textbox", { name: "Initial conversation message" }),
      { target: { value: "Older writing." } },
    );
    fireEvent.click(older.getByRole("button", { name: "Pick Friend" }));
    const second = render(
      <NewConversationPrompt newButton="New conversation" defaultOpen />,
      { wrapper },
    );
    const current = within(second.container);
    fireEvent.change(
      current.getByRole("textbox", { name: "Initial conversation message" }),
      { target: { value: "Current writing." } },
    );
    if (action === "discard") {
      fireEvent.click(current.getByRole("button", { name: "Discard draft" }));
    } else {
      await waitFor(() =>
        expect(
          (current.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
            .disabled,
        ).toBe(false),
      );
      fireEvent.click(current.getByRole("button", { name: "Submit writing" }));
      await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
      await act(async () => {
        resolveSend({ success: true, message: "Sent", conversationId: "new-thread" });
      });
    }
    await act(async () => {});
    expect(
      sessionStorage.getItem(playerDraftKey("writer", "new-conversation:new")),
    ).toBeNull();
    expect(
      sessionStorage.getItem(
        playerDraftKey("writer", "new-conversation-receivers:new"),
      ),
    ).toBeNull();
    expect(
      (
        older.getByRole("textbox", {
          name: "Initial conversation message",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("");
    first.unmount();
    second.unmount();
    const reopened = render(
      <NewConversationPrompt newButton="New conversation" defaultOpen />,
      { wrapper },
    );
    expect(
      (
        reopened.getByRole("textbox", {
          name: "Initial conversation message",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("");
  },
);

it("clearing a saved inbox draft retains another surface's unsaved writing and receivers", async () => {
  const first = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  const saved = within(first.container);
  fireEvent.change(saved.getByRole("textbox", { name: "Conversation name" }), {
    target: { value: "A conversation title" },
  });
  fireEvent.change(
    saved.getByRole("textbox", { name: "Initial conversation message" }),
    { target: { value: "Saved writing." } },
  );
  fireEvent.click(saved.getByRole("button", { name: "Pick Friend" }));
  const second = render(
    <NewConversationPrompt newButton="New conversation" defaultOpen />,
    { wrapper },
  );
  const unsaved = within(second.container);
  const storage = window.sessionStorage;
  const restore = swapProperty(window, "sessionStorage", {
    getItem: storage.getItem.bind(storage),
    removeItem: storage.removeItem.bind(storage),
    setItem() {
      throw Error("full");
    },
  });
  try {
    await act(async () => {
      fireEvent.change(
        unsaved.getByRole("textbox", { name: "Initial conversation message" }),
        { target: { value: "Newer unsaved writing." } },
      );
    });
    fireEvent.click(saved.getByRole("button", { name: "Discard draft" }));
    expect(
      (
        unsaved.getByRole("textbox", {
          name: "Initial conversation message",
        }) as HTMLTextAreaElement
      ).value,
    ).toBe("Newer unsaved writing.");
    await waitFor(() =>
      expect(
        (unsaved.getByRole("button", { name: "Submit writing" }) as HTMLButtonElement)
          .disabled,
      ).toBe(false),
    );
    fireEvent.click(unsaved.getByRole("button", { name: "Submit writing" }));
    await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
    expect(sent.mock.calls[0]?.[0]).toMatchObject({
      comment: "Newer unsaved writing.",
      users: ["friend"],
    });
    await act(async () => {
      resolveSend({ success: false, message: "Try again" });
    });
  } finally {
    cleanup();
    restore();
  }
});

it("acknowledges a created ticket while retaining newer pending edits", async () => {
  const values = {
    title: "A valid support ticket title",
    description:
      "Original support description with enough detail to satisfy the validation minimum.",
    category: "BUG_REPORT",
    priority: "MEDIUM",
    isPublic: false,
    tags: [],
  };
  const key = playerDraftKey("writer", "support:new");
  writePlayerDraft(key, values, {});
  const notify = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  const view = render(<CreateSupportTicketScreen />);
  const title = view.getByRole("textbox", { name: "Title *" }) as HTMLInputElement;
  const description = view.getByRole("textbox", {
    name: /Description/,
  }) as HTMLTextAreaElement;
  await act(async () => {});
  fireEvent.click(view.getByRole("button", { name: "Create Ticket" }));
  await waitFor(() => expect(sent).toHaveBeenCalledTimes(1));
  expect(title.disabled).toBe(false);
  expect(description.disabled).toBe(false);
  fireEvent.change(title, {
    target: { value: "Newer support ticket title being composed" },
  });
  fireEvent.change(description, {
    target: {
      value:
        "Newer support description that should be preserved after the first request succeeds.",
    },
  });
  await act(async () =>
    resolveSend({
      success: true,
      message: "Support ticket created successfully",
      data: { ticketId: "created-one" },
    }),
  );
  expect(push).not.toHaveBeenCalled();
  expect(title.value).toBe("Newer support ticket title being composed");
  expect(readPlayerDraft(key, Object.keys(values))?.values.title).toBe(title.value);
  expect(view.queryByText("Support ticket created successfully")).toBeNull();
  expect(notify).toHaveBeenCalledTimes(1);
  // The successful request has neither navigation nor an inline outcome, so its standard toast must stay visible.
  expect(notify.mock.calls[0]?.[1]?.hideSuccess).not.toBe(true);
});
