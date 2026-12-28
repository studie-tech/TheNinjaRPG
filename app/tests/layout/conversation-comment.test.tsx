import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  type InfiniteData,
  InfiniteQueryObserver,
  QueryClient,
} from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type { ComponentProps, ReactNode } from "react";
import { type Control, useController } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import * as Avatar from "@/layout/Avatar";
import * as ChallengePlayer from "@/layout/ChallengePlayer";
import * as CommentModule from "@/layout/Comment";
import { CommentOnConversation } from "@/layout/Comment";
import { CompactComment } from "@/layout/CompactComment";
import * as Confirm from "@/layout/Confirm";
import { ConversationComments } from "@/layout/ConversationComments";
import * as EmojiPicker from "@/layout/EmojiPicker";
import * as ModerationSummary from "@/layout/ModerationSummary";
import type { PostProps } from "@/layout/Post";
import * as PostModule from "@/layout/Post";
import * as Report from "@/layout/Report";
import * as RichInput from "@/layout/RichInput";
import * as Parse from "@/utils/parse";
import * as routing from "@/utils/routing";
import * as UserContext from "@/utils/UserContext";
import type { MutateCommentSchema } from "@/validators/comments";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { conversationQueryOptions } from "../setup/conversationQueryOptions";
import { installEmojiPickerBrowserGlobals } from "../setup/emojiPicker";
import { spyOnToasts } from "../setup/toastMock";
import { mockUserContextValue } from "../setup/userContext";

const actualEmojiPicker = EmojiPicker.EmojiPicker;
const edit = vi.fn();
const remove = vi.fn();
const api = {
  useUtils: () => ({ comments: { getConversationComments: { invalidate: vi.fn() } } }),
  profile: {
    toggleBlacklistEntry: {
      useMutation: () => ({ mutate: vi.fn(), isPending: false }),
    },
  },
  comments: {
    editConversationComment: {
      useMutation: () => ({ mutate: edit, isPending: false }),
    },
    deleteConversationComment: {
      useMutation: () => ({ mutate: remove, isPending: false }),
    },
  },
};
const EditorInput = ({
  control,
  disabled,
}: {
  control: Control<MutateCommentSchema>;
  disabled?: boolean;
}) => {
  const { field } = useController({ control, name: "comment" });
  return (
    <>
      <textarea aria-label="Edit message" {...field} disabled={disabled} />
      <button type="submit" disabled={disabled}>
        Save message
      </button>
    </>
  );
};

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(vi.spyOn(client, "api" as never), api);
  mockUserContextValue({
    data: { userId: "friend", role: "USER" },
  } as never);
  spyOnToasts();
  vi.spyOn(RichInput, "default").mockImplementation(EditorInput as never);
  vi.spyOn(ModerationSummary, "ModerationSummary").mockImplementation(() => null);
  vi.spyOn(Report, "default").mockImplementation(() => null);
  vi.spyOn(EmojiPicker, "EmojiPicker").mockImplementation(() => null);
  vi.spyOn(PostModule, "default").mockImplementation(
    ({ children, options, footer }) => (
      <div>
        {options}
        {children}
        {footer}
      </div>
    ),
  );
  vi.spyOn(Confirm, "default").mockImplementation(() => null);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const comment = {
  id: "message",
  conversationId: "conversation",
  content: "Saved message",
  userId: "friend",
  authorId: "friend",
  createdAt: new Date(),
  reactions: {},
  isPinned: false,
  isReported: false,
  staffConcern: false,
  isStaffOnly: false,
  challengeMatch: null,
};
const user: PostProps["user"] = {
  userId: "friend",
  username: "Friend",
  avatar: null,
  level: 50,
  rank: "GENIN",
  isElder: false,
  isOutlaw: false,
  role: "USER",
  federalStatus: "NONE",
};
const message = (canEdit?: boolean) => (
  <CommentOnConversation comment={comment} user={user} canEdit={canEdit}>
    {comment.content}
  </CommentOnConversation>
);
const toggleEdit = (view: ReturnType<typeof render>) => {
  const toggle = view.container.querySelector(".lucide-square-pen");
  expect(toggle).not.toBeNull();
  fireEvent.click(toggle!);
};

describe("staff reporting guidance", () => {
  it.each([false, true])(
    "shows the neutral notice in compact=%s and clears it after an edit",
    (compact) => {
      const view = render(
        <CommentOnConversation
          comment={{ ...comment, staffConcern: true }}
          user={user}
          compact={compact}
        >
          {comment.content}
        </CommentOnConversation>,
      );
      expect(
        view.getByRole("complementary", { name: "Reporting staff concerns" }),
      ).toBeTruthy();
      expect(
        view
          .getByRole("link", { name: "report specific incidents" })
          .getAttribute("href"),
      ).toBe("/support/create");
      expect(view.getByRole("link", { name: "Content Log" }).getAttribute("href")).toBe(
        "/manual/logs",
      );
      expect(
        view
          .getByRole("link", { name: "staff guidelines and reporting process" })
          .getAttribute("href"),
      ).toBe("/manual/staff#staff-concerns");
      expect(
        view.getByText(/does not determine whether misconduct occurred/),
      ).toBeTruthy();
      view.rerender(
        <CommentOnConversation
          comment={{ ...comment, staffConcern: false }}
          user={user}
          compact={compact}
        >
          {comment.content}
        </CommentOnConversation>,
      );
      expect(
        view.queryByRole("complementary", { name: "Reporting staff concerns" }),
      ).toBeNull();
    },
  );
});

describe("conversation comment editing permissions", () => {
  it("shows the saved message when an open editor loses permission and retains the draft for recovery", () => {
    const view = render(message(true));
    toggleEdit(view);
    fireEvent.change(view.getByRole("textbox", { name: "Edit message" }), {
      target: { value: "Unsent draft" },
    });

    view.rerender(message(false));
    expect(view.queryByRole("textbox", { name: "Edit message" }) === null).toBe(true);
    expect(view.queryByRole("button", { name: "Save message" }) === null).toBe(true);
    expect(view.container.querySelector(".lucide-square-pen") === null).toBe(true);
    expect(view.getByText(comment.content)).toBeTruthy();
    expect(edit).not.toHaveBeenCalled();

    view.rerender(message(true));
    expect(
      (view.getByRole("textbox", { name: "Edit message" }) as HTMLTextAreaElement)
        .value,
    ).toBe("Unsent draft");
    toggleEdit(view);
    expect(view.queryByRole("textbox", { name: "Edit message" }) === null).toBe(true);
    expect(view.getByText(comment.content)).toBeTruthy();
  });

  it("keeps normal editing and submission available when permission is omitted", async () => {
    const view = render(message());
    toggleEdit(view);
    fireEvent.change(view.getByRole("textbox", { name: "Edit message" }), {
      target: { value: "Edited message" },
    });
    fireEvent.click(view.getByRole("button", { name: "Save message" }));
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(1));
    expect(edit).toHaveBeenCalledWith({
      object_id: comment.id,
      comment: "Edited message",
      quoteIds: null,
      senderId: null,
    });
  });
});

describe("challenge shortcut", () => {
  const challengeable = (
    <CommentOnConversation
      comment={comment}
      user={user}
      challengeFrom={{ conversationId: null }}
    >
      {comment.content}
    </CommentOnConversation>
  );

  it("offers to challenge the author of another player's message", () => {
    mockUserContextValue({ data: { userId: "me", role: "USER" } } as never);
    const view = render(challengeable);
    expect(view.getByRole("button", { name: "Challenge Friend" })).toBeTruthy();
  });

  it("does not offer to challenge yourself", () => {
    const view = render(challengeable);
    expect(view.queryByRole("button", { name: "Challenge Friend" })).toBeNull();
  });

  it("is offered only where the conversation opts in", () => {
    mockUserContextValue({ data: { userId: "me", role: "USER" } } as never);
    const view = render(message());
    expect(view.queryByRole("button", { name: "Challenge Friend" })).toBeNull();
  });
});

describe("match announcement", () => {
  const announcement = {
    ...comment,
    content: "<p>Started a spar with Rival.</p>",
    challengeMatch: { type: "SPAR", matchId: "m-1", opponentName: "Rival" } as const,
  };
  const notice = (compact?: boolean) => (
    <CommentOnConversation comment={announcement} user={user} compact={compact}>
      {announcement.content}
    </CommentOnConversation>
  );
  beforeEach(() => {
    vi.spyOn(Confirm, "default").mockImplementation(({ triggerLabel, onAccept }) => (
      <button
        type="button"
        aria-label={triggerLabel}
        onClick={(e) => onAccept?.(e, { close: vi.fn() })}
      />
    ));
  });

  it.each([false, true])(
    "shows full details and the watch destination without a separate disclosure per match (compact: %p)",
    (compact) => {
      for (const match of [
        { type: "SPAR", matchId: "spar", opponentName: "Rival" },
        { type: "KESSEN", matchId: "duel", opponentName: "Rival" },
        {
          type: "BATTLE",
          matchId: "battle",
          opponentName: "Mercenary",
          challengerName: "Masked fighter",
          battleType: "COMBAT",
        },
      ] as const) {
        const view = render(
          <CommentOnConversation
            comment={{ ...announcement, challengeMatch: match }}
            user={user}
            compact={compact}
          >
            {announcement.content}
          </CommentOnConversation>,
        );
        expect(view.container.querySelector("details")).toBeNull();
        expect(
          view.getByText(match.type === "BATTLE" ? "Masked fighter" : "Friend"),
        ).toBeTruthy();
        expect(view.getByText(match.opponentName)).toBeTruthy();
        expect(view.getByRole("link", { name: "Watch" }).getAttribute("href")).toBe(
          match.type === "KESSEN"
            ? `/kessen/watch/${match.matchId}`
            : `/battlelog/${match.matchId}`,
        );
        expect(view.container.querySelector("time")?.dateTime).toBe(
          announcement.createdAt.toISOString(),
        );
        view.unmount();
      }
    },
  );

  it.each([false, true])(
    "lets its author and moderators delete it (compact: %p)",
    (compact) => {
      for (const viewer of [
        { userId: "friend", role: "USER" },
        { userId: "mod", role: "MODERATOR" },
      ]) {
        mockUserContextValue({ data: viewer } as never);
        const view = render(notice(compact));
        expect(view.getByRole("link", { name: "Watch" })).toBeTruthy();
        fireEvent.click(view.getByRole("button", { name: "Delete comment" }));
        expect(remove).toHaveBeenLastCalledWith({ id: announcement.id });
        view.unmount();
      }
      expect(remove).toHaveBeenCalledTimes(2);
    },
  );

  it("offers other players no delete action", () => {
    mockUserContextValue({ data: { userId: "me", role: "USER" } } as never);
    const view = render(notice());
    expect(view.getByText("Rival")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Delete comment" })).toBeNull();
  });

  it("hides a moderator's delete action in chat, but not in support, while they play as a regular player", () => {
    mockUserContextValue({
      data: { userId: "mod", role: "MODERATOR", playsAsPlayer: true },
    } as never);
    const path = vi.spyOn(routing, "usePublicPathname").mockReturnValue("/tavern");
    const chat = render(notice());
    expect(chat.queryByRole("button", { name: "Delete comment" })).toBeNull();
    chat.unmount();
    path.mockReturnValue("/support/ticket/1");
    const panel = render(notice(true));
    expect(panel.queryByRole("button", { name: "Delete comment" })).toBeNull();
    panel.unmount();
    expect(
      render(notice()).getByRole("button", { name: "Delete comment" }),
    ).toBeTruthy();
  });
});

describe("editing a message that quotes another", () => {
  const quote =
    '<blockquote author="twix" date="11/04/2026"><p>only cuz someone asked</p></blockquote>';
  const quoted = {
    ...comment,
    content: `${quote}\n\n<p>add them to the blocklist</p>`,
  };

  it("edits only the author's own text and names the quote it keeps", async () => {
    const view = render(
      <CommentOnConversation comment={quoted} user={user}>
        {quoted.content}
      </CommentOnConversation>,
    );
    toggleEdit(view);
    const box = view.getByRole("textbox", {
      name: "Edit message",
    }) as HTMLTextAreaElement;
    expect(box.value).toBe("<p>add them to the blocklist</p>");
    expect(view.getByText("Quoting twix")).toBeTruthy();
    fireEvent.change(box, { target: { value: "<p>blocklist them</p>" } });
    fireEvent.click(view.getByRole("button", { name: "Save message" }));
    await waitFor(() => expect(edit).toHaveBeenCalledTimes(1));
    // The server puts the stored quote back in front.
    expect(edit.mock.calls[0]?.[0]).toMatchObject({ comment: "<p>blocklist them</p>" });
  });

  it("does the same in the compact tavern view", async () => {
    const editComment = vi.fn();
    const view = render(
      <CompactComment
        user={user!}
        comment={quoted}
        editing
        setEditing={() => {}}
        editComment={editComment}
      >
        {quoted.content}
      </CompactComment>,
    );
    const box = view.getByRole("textbox", {
      name: "Edit message",
    }) as HTMLTextAreaElement;
    expect(box.value).toBe("<p>add them to the blocklist</p>");
    expect(view.getByText("Quoting twix")).toBeTruthy();
    fireEvent.click(view.getByRole("button", { name: "Save message" }));
    await waitFor(() => expect(editComment).toHaveBeenCalledTimes(1));
    expect(editComment.mock.calls[0]?.[0]).toMatchObject({
      comment: "<p>add them to the blocklist</p>",
    });
  });
});

describe("conversation emoji picker", () => {
  it("focuses the real lazy picker's search field on opening and reopening, and restores its trigger on Escape", async () => {
    const restorePickerGlobals = installEmojiPickerBrowserGlobals();
    vi.spyOn(EmojiPicker, "EmojiPicker").mockImplementation(actualEmojiPicker);
    const toggleReaction = vi.fn();
    const view = render(
      <CommentOnConversation
        comment={comment}
        user={user}
        toggleReaction={toggleReaction}
      >
        {comment.content}
      </CommentOnConversation>,
    );
    try {
      const trigger = view.getByRole("button", { name: "Add reaction" });
      for (let opening = 0; opening < 2; opening++) {
        await act(async () => {
          fireEvent.click(trigger);
        });
        await waitFor(() => {
          const picker = view.getByRole("dialog").querySelector("em-emoji-picker");
          const search = picker?.shadowRoot?.querySelector("input");
          expect(search).toBeTruthy();
          expect(picker?.shadowRoot?.activeElement).toBe(search);
          expect(document.activeElement).toBe(picker);
        });
        await act(async () => {
          fireEvent.keyDown(document.activeElement!, { key: "Escape" });
          await flushRadixFocus();
        });
        await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
        expect(document.activeElement).toBe(trigger);
      }
      expect(toggleReaction).not.toHaveBeenCalled();
    } finally {
      view.unmount();
      await act(flushRadixFocus);
      restorePickerGlobals();
    }
  });

  it("opens from the reaction button, survives rerenders, and closes on an outside press or a second click", async () => {
    installBrowserGlobals({ resizeObserver: true });
    const toggleReaction = vi.fn();
    const view = render(
      <CommentOnConversation
        comment={comment}
        user={user}
        toggleReaction={toggleReaction}
      >
        {comment.content}
      </CommentOnConversation>,
    );
    try {
      const trigger = view.getByRole("button", { name: "Add reaction" });
      expect(view.queryByRole("dialog")).toBeNull();
      await act(async () => {
        fireEvent.click(trigger);
      });
      await waitFor(() => expect(view.getByRole("dialog")).toBeTruthy());

      view.rerender(
        <CommentOnConversation
          comment={{ ...comment, reactions: { "👍": ["Friend"] } }}
          user={user}
          toggleReaction={toggleReaction}
        >
          {comment.content}
        </CommentOnConversation>,
      );
      expect(view.getByRole("dialog")).toBeTruthy();

      await act(flushRadixFocus);
      await act(async () => {
        fireEvent.pointerDown(document.body);
        fireEvent.click(document.body);
      });
      await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());

      await act(async () => {
        fireEvent.click(view.getByRole("button", { name: "Add reaction" }));
      });
      await waitFor(() => expect(view.getByRole("dialog")).toBeTruthy());
      await act(async () => {
        fireEvent.click(view.getByRole("button", { name: "Add reaction" }));
      });
      await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    } finally {
      view.unmount();
      await act(flushRadixFocus);
      restoreBrowserGlobals();
    }
  });
});

type ListProps = ComponentProps<typeof ConversationComments>;
type ChatPage = NonNullable<ListProps["pages"]>[number];
type ReturnedComment = ChatPage["data"][number];
const row = (id: string): ReturnedComment => ({
  ...comment,
  ...user,
  id,
  content: `Message ${id}`,
  villageName: null,
  villageHexColor: null,
  villageKageId: null,
  displayTitle: "",
  tavernUsernameColor: "DEFAULT",
  tavernTitleColor: "DEFAULT",
  nRecruited: 0,
  tavernMessages: 0,
});
const pages = (data: ReturnedComment[]): ListProps["pages"] => [
  {
    convo: {
      id: "conversation",
      title: "Conversation",
      createdById: "friend",
      createdAt: comment.createdAt,
      updatedAt: comment.createdAt,
      isLocked: false,
      isPublic: true,
      isStaffAvailable: false,
      isEnabled: true,
      readRestriction: null,
      sendRestriction: null,
      supportTicketCreatorId: null,
      users: [],
    },
    data,
    nextCursor: null,
    restrictionMessage: null,
  },
];
const listProps = (data: ReturnedComment[]): ListProps => ({
  pages: pages(data),
  conversationId: "conversation",
  deletedCommentIds: new Set(),
  quoteIds: [],
  username: "Reader",
  canInteract: true,
  setLastElement: vi.fn(),
  onReact: vi.fn(),
  onToggleQuote: vi.fn(),
  onDeleted: vi.fn(),
});

describe("grouped battle notifications", () => {
  const notice = (
    id: string,
    type: "BATTLE" | "SPAR" | "KESSEN" = "BATTLE",
  ): ReturnedComment => ({
    ...row(id),
    challengeMatch:
      type === "BATTLE"
        ? {
            type,
            battleType: "COMBAT",
            matchId: id,
            challengerName: "Mercenary",
            opponentName: "Rival",
          }
        : { type, matchId: id, opponentName: "Rival" },
  });

  it.each([false, true])(
    "groups consecutive notices across pages without moving player messages (compact: %p)",
    (compact) => {
      const newest = notice("new", "KESSEN");
      const next = notice("next", "SPAR");
      const older = notice("older");
      const middle = row("middle");
      const oldest = row("oldest");
      const props = listProps([]);
      props.deletedCommentIds.add("deleted");
      const view = render(
        <ConversationComments
          {...props}
          compact={compact}
          pages={[
            ...pages([newest, notice("deleted"), next])!,
            ...pages([
              next,
              { ...notice("other"), conversationId: "another" },
              middle,
              older,
              oldest,
            ])!,
          ]}
        />,
      );
      const groups = Array.from(
        view.container.querySelectorAll<HTMLDetailsElement>("[data-match-notices]"),
      );
      expect(groups).toHaveLength(2);
      expect(
        groups.map((e) => e.querySelector("summary")?.textContent?.trim()),
      ).toEqual(
        compact
          ? ["1 battle notification", "2 battle notifications"]
          : ["2 battle notifications", "1 battle notification"],
      );
      expect(groups.every((e) => !e.open)).toBe(true);
      // Individual matches are direct rows with Watch controls, not more disclosures.
      expect(view.container.querySelectorAll("details")).toHaveLength(2);
      const ids = Array.from(view.container.querySelectorAll("[data-comment-id]")).map(
        (e) => e.getAttribute("data-comment-id"),
      );
      expect(ids).toEqual(
        compact
          ? ["oldest", "older", "middle", "next", "new"]
          : ["new", "next", "middle", "older", "oldest"],
      );
      const two = groups.find(
        (e) => e.querySelectorAll("[data-comment-id]").length === 2,
      )!;
      fireEvent.click(two.querySelector("summary")!);
      expect(two.open).toBe(true);
      expect(
        Array.from(two.querySelectorAll("a")).map((e) => e.getAttribute("href")),
      ).toEqual(
        compact
          ? ["/battlelog/next", "/kessen/watch/new"]
          : ["/kessen/watch/new", "/battlelog/next"],
      );
      expect(two.textContent).toContain("Rival");
    },
  );

  it.each([false, true])(
    "keeps collapsed groups visible to pagination (compact: %p)",
    (compact) => {
      const props = listProps([notice("new"), notice("old")]);
      const setLastElement = vi.fn();
      const view = render(
        <ConversationComments
          {...props}
          compact={compact}
          setLastElement={setLastElement}
        />,
      );
      const group = view.container.querySelector("[data-match-notices]")!;
      const sentinel = setLastElement.mock.calls.find(([element]) => element)?.[0];
      expect(sentinel).toBe(group.parentElement);
      expect(sentinel?.closest("details")).toBeNull();
    },
  );

  it.each([false, true])(
    "keeps expansion and focus when older pages extend the group (compact: %p)",
    (compact) => {
      const newer = notice("newer");
      const old = notice("old");
      const older = notice("older");
      const props = listProps([newer, old]);
      const view = render(<ConversationComments {...props} compact={compact} />);
      const group =
        view.container.querySelector<HTMLDetailsElement>("[data-match-notices]")!;
      const summary = group.querySelector("summary")!;
      fireEvent.click(summary);
      summary.focus();
      view.rerender(
        <ConversationComments
          {...props}
          compact={compact}
          pages={[...pages([newer, old])!, ...pages([older])!]}
        />,
      );
      expect(view.container.querySelector("[data-match-notices]")).toBe(group);
      expect(group.open).toBe(true);
      expect(document.activeElement).toBe(summary);
      expect(summary.textContent).toContain("3 battle notifications");
    },
  );

  it.each([false, true])(
    "keeps the open or focused disclosure when deleting a message merges groups (compact: %p)",
    async (compact) => {
      for (const focused of [false, true]) {
        const newer = notice("newer");
        const separator = row("separator");
        const older = notice("older");
        const props = listProps([newer, separator, older]);
        const view = render(<ConversationComments {...props} compact={compact} />);
        const groups = Array.from(
          view.container.querySelectorAll<HTMLDetailsElement>("[data-match-notices]"),
        );
        const first = groups[0]!;
        const active = groups[1]!;
        const summary = active.querySelector("summary")!;
        await act(async () => {
          if (focused) fireEvent.click(first.querySelector("summary")!);
          fireEvent.click(summary);
          // Native details dispatches its toggle event on the next task.
          await new Promise((resolve) => setTimeout(resolve, 0));
          if (focused) summary.focus();
        });
        expect(active.open).toBe(true);
        view.rerender(
          <ConversationComments
            {...props}
            compact={compact}
            deletedCommentIds={new Set(["separator"])}
          />,
        );
        expect(view.container.querySelectorAll("[data-match-notices]")).toHaveLength(1);
        expect(view.container.querySelector("[data-match-notices]")).toBe(active);
        expect(active.open).toBe(true);
        expect(summary.textContent).toContain("2 battle notifications");
        if (focused) expect(document.activeElement).toBe(summary);
        view.unmount();
      }
    },
  );

  it.each([false, true])(
    "keeps focus and expansion when an open group merges into a closed focused group (compact: %p)",
    async (compact) => {
      const newer = notice("newer");
      const separator = row("separator");
      const older = notice("older");
      const props = listProps([newer, separator, older]);
      const view = render(<ConversationComments {...props} compact={compact} />);
      const groups = Array.from(
        view.container.querySelectorAll<HTMLDetailsElement>("[data-match-notices]"),
      );
      const open = groups[0]!;
      const focused = groups[1]!;
      const summary = focused.querySelector("summary")!;
      await act(async () => {
        fireEvent.click(open.querySelector("summary")!);
        await new Promise((resolve) => setTimeout(resolve, 0));
        summary.focus();
      });
      expect(open.open).toBe(true);
      expect(focused.open).toBe(false);
      const deletedCommentIds = new Set(["separator"]);
      view.rerender(
        <ConversationComments
          {...props}
          compact={compact}
          deletedCommentIds={deletedCommentIds}
        />,
      );
      expect(view.container.querySelector("[data-match-notices]")).toBe(focused);
      expect(document.activeElement).toBe(summary);
      expect(focused.open).toBe(true);
      expect(summary.textContent).toContain("2 battle notifications");
      await act(async () => {
        fireEvent.click(summary);
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      expect(focused.open).toBe(false);
      view.rerender(
        <ConversationComments
          {...props}
          compact={compact}
          deletedCommentIds={deletedCommentIds}
          pages={pages([notice("newest"), newer, separator, older])}
        />,
      );
      expect(focused.open).toBe(false);
    },
  );

  it.each([false, true])(
    "retains an open group as notices arrive and updates its count after deletion (compact: %p)",
    (compact) => {
      const oldest = notice("oldest");
      const middle = notice("middle");
      const newest = notice("newest");
      const props = listProps([middle, oldest]);
      const view = render(<ConversationComments {...props} compact={compact} />);
      const group =
        view.container.querySelector<HTMLDetailsElement>("[data-match-notices]")!;
      fireEvent.click(group.querySelector("summary")!);
      view.rerender(
        <ConversationComments
          {...props}
          compact={compact}
          pages={pages([newest, middle, oldest])}
        />,
      );
      expect(view.container.querySelector("[data-match-notices]")).toBe(group);
      expect(group.open).toBe(true);
      expect(group.querySelector("summary")?.textContent).toContain(
        "3 battle notifications",
      );
      view.rerender(
        <ConversationComments
          {...props}
          compact={compact}
          pages={pages([newest, middle, oldest])}
          deletedCommentIds={new Set(["middle"])}
        />,
      );
      expect(group.open).toBe(true);
      expect(group.querySelector("summary")?.textContent).toContain(
        "2 battle notifications",
      );
      expect(group.querySelector('[data-comment-id="middle"]')).toBeNull();
      view.rerender(
        <ConversationComments
          {...props}
          compact={compact}
          pages={pages([newest, middle, oldest])}
          deletedCommentIds={new Set(["oldest", "middle", "newest"])}
        />,
      );
      expect(view.container.querySelector("[data-match-notices]")).toBeNull();
    },
  );
});

describe("conversation comment row isolation", () => {
  const observeRows = () => {
    const renders = vi
      .spyOn(CommentModule, "CommentOnConversation")
      .mockImplementation((props) => (
        <div data-testid={props.comment.id}>
          {props.children}
          <button
            type="button"
            disabled={!props.toggleReaction}
            onClick={() => props.toggleReaction?.("👍")}
          >
            React {props.comment.id}
          </button>
          <button
            type="button"
            disabled={!props.setQuoteId}
            onClick={() => props.setQuoteId?.(props.comment.id)}
          >
            Quote {props.comment.id}
          </button>
        </div>
      ));
    const parses = vi
      .spyOn(Parse, "parseHtml")
      .mockImplementation((content) => [<span key="parsed">{content}</span>]);
    return { renders, parses };
  };

  it("lists compact chat oldest first and loads older history from the top", () => {
    observeRows();
    const setLastElement = vi.fn();
    // Pages arrive newest first.
    const view = render(
      <ConversationComments
        {...listProps([row("3"), row("2"), row("1")])}
        compact
        setLastElement={setLastElement}
      />,
    );
    const ids = Array.from(view.container.querySelectorAll("[data-testid]")).map(
      (element) => element.getAttribute("data-testid"),
    );
    expect(ids).toEqual(["1", "2", "3"]);
    const sentinel = setLastElement.mock.calls.find(([element]) => element)?.[0];
    expect(sentinel?.textContent).toContain("Message 1");
    // Each row names its message, so a quote can jump to it.
    const rows = Array.from(view.container.querySelectorAll("[data-comment-id]"));
    expect(rows.map((element) => element.getAttribute("data-comment-id"))).toEqual([
      "1",
      "2",
      "3",
    ]);
  });

  it("offers challenges only when allowed and names a public conversation as their announcer", () => {
    const { renders } = observeRows();
    const view = render(
      <ConversationComments {...listProps([row("1")])} allowChallenge isPublic />,
    );
    expect(renders.mock.calls.at(-1)?.[0].challengeFrom).toEqual({
      conversationId: "conversation",
    });
    view.rerender(<ConversationComments {...listProps([row("1")])} allowChallenge />);
    expect(renders.mock.calls.at(-1)?.[0].challengeFrom).toEqual({
      conversationId: null,
    });
    view.rerender(<ConversationComments {...listProps([row("1")])} isPublic />);
    expect(renders.mock.calls.at(-1)?.[0].challengeFrom).toBeUndefined();
  });

  it("renders only changed cached rows in a 100-message history and reparses only changed content", () => {
    const { renders, parses } = observeRows();
    const history = Array.from({ length: 100 }, (_, i) => row(String(i)));
    const props = listProps(history);
    const client = new QueryClient();
    const queryKey = ["conversation-comments"];
    const observer = new InfiniteQueryObserver(client, {
      ...conversationQueryOptions<ChatPage>("Conversation.tsx"),
      queryKey,
      initialPageParam: null,
      enabled: false,
      initialData: { pages: props.pages!, pageParams: [null] },
    });
    const cached = () => client.getQueryData<InfiniteData<ChatPage>>(queryKey)!;
    // Follow the immutable page writer used by incoming messages and optimistic sends.
    const update = (mapData: (data: ReturnedComment[]) => ReturnedComment[]) => {
      client.setQueryData<InfiniteData<ChatPage>>(
        queryKey,
        (old) =>
          old && {
            pageParams: old.pageParams,
            pages: old.pages.map((page) =>
              page.convo ? { ...page, data: mapData(page.data) } : page,
            ),
          },
      );
    };
    const view = render(<ConversationComments {...props} pages={cached().pages} />);
    try {
      expect(renders).toHaveBeenCalledTimes(100);
      expect(parses).toHaveBeenCalledTimes(100);
      renders.mockClear();
      parses.mockClear();

      const incoming = row("new");
      const beforeInsert = cached();
      update((data) => [incoming, ...data]);
      expect(beforeInsert.pages[0]?.data).toEqual(history);
      view.rerender(<ConversationComments {...props} pages={cached().pages} />);
      expect(renders).toHaveBeenCalledTimes(1);
      expect(parses).toHaveBeenCalledTimes(1);
      expect(renders.mock.calls[0]?.[0].comment.id).toBe("new");
      renders.mockClear();
      parses.mockClear();

      update((data) =>
        data.map((comment) =>
          comment.id === "0"
            ? { ...comment, reactions: { "👍": ["Reader"] } }
            : comment,
        ),
      );
      view.rerender(<ConversationComments {...props} pages={cached().pages} />);
      expect(renders).toHaveBeenCalledTimes(1);
      expect(renders.mock.calls[0]?.[0].comment.id).toBe("0");
      expect(parses).not.toHaveBeenCalled();
      renders.mockClear();

      view.rerender(
        <ConversationComments {...props} pages={cached().pages} quoteIds={["1"]} />,
      );
      expect(renders).toHaveBeenCalledTimes(1);
      expect(renders.mock.calls[0]?.[0].comment.id).toBe("1");
      expect(renders.mock.calls[0]?.[0].quoteIds).toEqual(["1"]);
      expect(parses).not.toHaveBeenCalled();
      renders.mockClear();

      update((data) =>
        data.map((comment) =>
          comment.id === "0" ? { ...comment, content: "Edited" } : comment,
        ),
      );
      view.rerender(
        <ConversationComments {...props} pages={cached().pages} quoteIds={["1"]} />,
      );
      expect(renders).toHaveBeenCalledTimes(1);
      expect(parses).toHaveBeenCalledTimes(1);
      expect(view.getByText("Edited")).toBeTruthy();
      fireEvent.click(view.getByRole("button", { name: "React 0" }));
      expect(props.onReact).toHaveBeenCalledWith({ commentId: "0", emoji: "👍" });
      fireEvent.click(view.getByRole("button", { name: "Quote 1" }));
      expect(props.onToggleQuote).toHaveBeenCalledWith("1");
    } finally {
      observer.destroy();
      client.clear();
    }
  });

  it("keeps filters and the pagination ref outside row memoization, and updates permissions", () => {
    const { renders } = observeRows();
    const first = row("first");
    const last = row("last");
    const props = listProps([
      first,
      first,
      { ...row("other"), conversationId: "other" },
      row("deleted"),
      last,
    ]);
    props.deletedCommentIds.add("deleted");
    const view = render(<ConversationComments {...props} />);
    expect(renders).toHaveBeenCalledTimes(2);
    expect(view.queryByTestId("other")).toBeNull();
    expect(view.queryByTestId("deleted")).toBeNull();
    expect(props.setLastElement).toHaveBeenLastCalledWith(
      view.getByTestId("last").parentElement,
    );
    renders.mockClear();

    const older = row("older");
    view.rerender(
      <ConversationComments {...props} pages={pages([first, last, older])} />,
    );
    expect(renders).toHaveBeenCalledTimes(1);
    expect(props.setLastElement).toHaveBeenLastCalledWith(
      view.getByTestId("older").parentElement,
    );
    view.rerender(
      <ConversationComments
        {...props}
        pages={pages([first, last, older])}
        canInteract={false}
      />,
    );
    expect(
      view.getByRole("button", { name: "React first" }).hasAttribute("disabled"),
    ).toBe(true);
    expect(
      view.getByRole("button", { name: "Quote first" }).hasAttribute("disabled"),
    ).toBe(true);
    for (const [rendered] of renders.mock.calls.slice(-3))
      expect(rendered.canEdit).toBe(false);
  });
});

describe("compact chat identity", () => {
  it("uses Tavern title colours and preserves the custom avatar in the larger preview", async () => {
    installBrowserGlobals({ resizeObserver: true });
    const avatar = vi
      .spyOn(Avatar, "default")
      .mockImplementation((props) => (
        <img src={props.href ?? undefined} alt={props.alt} width={props.size} />
      ));
    try {
      const styledUser = {
        ...user,
        displayTitle: "Village Guardian",
        tavernTitleColor: "COBALT" as const,
        avatar: "https://example.com/custom-avatar.gif",
      };
      const view = render(
        <CompactComment
          user={styledUser}
          comment={comment}
          tavernStyling
          editing={false}
          setEditing={() => {}}
        >
          Message
        </CompactComment>,
      );
      expect(view.getByText("Village Guardian").className).toContain("bg-cyan-500");
      expect(view.getByText("Village Guardian").className).toContain("text-black");
      fireEvent.click(view.getByRole("button", { name: "Actions for Friend" }));
      const images = view.getAllByRole("img", { name: "Friend" }) as HTMLImageElement[];
      expect(
        images.some((image) => image.width === 160 && image.src === styledUser.avatar),
      ).toBe(true);
      expect(
        view.getByRole("menuitem", { name: "See profile" }).getAttribute("href"),
      ).toBe("/username/Friend");
      view.unmount();
      await act(flushRadixFocus);
    } finally {
      avatar.mockRestore();
      restoreBrowserGlobals();
    }
  });
});

describe("compact chat challenge view", () => {
  it("moves keyboard focus into the challenge view and back to its menu item", async () => {
    installBrowserGlobals({ resizeObserver: true });
    mockUserContextValue({ data: { userId: "me", role: "USER" } } as never);
    // The panel's own options are covered elsewhere; its leading slot holds Back.
    vi.spyOn(ChallengePlayer, "ChallengePanel").mockImplementation(
      ((props: { leading?: ReactNode }) => props.leading ?? null) as never,
    );
    try {
      const view = render(
        <CompactComment
          user={user}
          comment={comment}
          challengeFrom={{ conversationId: null }}
          editing={false}
          setEditing={() => {}}
        >
          Message
        </CompactComment>,
      );
      fireEvent.click(view.getByRole("button", { name: "Actions for Friend" }));
      fireEvent.click(view.getByRole("menuitem", { name: "Challenge" }));
      expect(view.getByRole("dialog", { name: "Challenge Friend" })).toBeTruthy();
      expect(document.activeElement).toBe(view.getByRole("button", { name: "Back" }));
      fireEvent.click(view.getByRole("button", { name: "Back" }));
      expect(document.activeElement).toBe(
        view.getByRole("menuitem", { name: "Challenge" }),
      );
      view.unmount();
      await act(flushRadixFocus);
    } finally {
      restoreBrowserGlobals();
    }
  });
});

describe("compact message reactions", () => {
  it("names who reacted on the button and in a tooltip, and toggles on click", async () => {
    const descriptors = ["Event", "CustomEvent", "ResizeObserver"].map((name) =>
      Object.getOwnPropertyDescriptor(globalThis, name),
    );
    Object.defineProperties(globalThis, {
      Event: { configurable: true, value: window.Event },
      CustomEvent: { configurable: true, value: window.CustomEvent },
      ResizeObserver: {
        configurable: true,
        value: class {
          observe() {}
          unobserve() {}
          disconnect() {}
        },
      },
    });
    try {
      const toggleReaction = vi.fn();
      const reacted = { ...comment, reactions: { "👍": ["Ana", "Ben", "Cy"] } };
      const view = render(
        <CompactComment
          user={user}
          comment={reacted}
          editing={false}
          setEditing={() => {}}
          toggleReaction={toggleReaction}
        >
          Message
        </CompactComment>,
      );
      const reaction = view.getByRole("button", {
        name: "👍 3, reacted by Ana, Ben and Cy",
      });
      expect(reaction.className).toContain("cursor-pointer");
      act(() => fireEvent.focus(reaction));
      await waitFor(() =>
        expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain(
          "3 reacted with 👍",
        ),
      );
      expect(document.body.querySelector('[role="tooltip"]')?.textContent).toContain(
        "Cy",
      );
      fireEvent.click(reaction);
      expect(toggleReaction).toHaveBeenCalledWith("👍");
      view.unmount();
    } finally {
      ["Event", "CustomEvent", "ResizeObserver"].forEach((name, index) => {
        const descriptor = descriptors[index];
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      });
    }
  });
});

describe("restricted comment actions", () => {
  it.each([true, false])(
    "uses the player view for floating chat even on staff pages (playsAsPlayer: %p)",
    (playsAsPlayer) => {
      vi.spyOn(routing, "usePublicPathname").mockReturnValue("/manual");
      mockUserContextValue({
        data: { userId: "mod", role: "MODERATOR", playsAsPlayer },
      } as never);
      vi.spyOn(Confirm, "default").mockImplementation(() => (
        <button type="button" aria-label="Delete message" />
      ));
      vi.spyOn(ModerationSummary, "ModerationSummary").mockImplementation(
        ({ trigger }) => <>{trigger}</>,
      );
      const view = render(
        <CommentOnConversation comment={comment} user={user} compact>
          {comment.content}
        </CommentOnConversation>,
      );
      for (const name of ["Delete message", "Moderation summary"]) {
        expect(!!view.queryByRole("button", { name })).toBe(!playsAsPlayer);
      }
    },
  );

  it.each([false, true])(
    "hides reaction, edit and delete controls for banned users while keeping quote available (compact: %p)",
    (compact) => {
      mockUserContextValue({
        data: {
          userId: "friend",
          username: "Friend",
          role: "USER",
          isBanned: true,
          isSilenced: false,
        },
      } as never);
      vi.spyOn(Confirm, "default").mockImplementation(({ triggerLabel }) => (
        <button type="button" aria-label={triggerLabel ?? "Delete message"} />
      ));
      const toggleReaction = vi.fn();
      const setQuoteId = vi.fn();
      const view = render(
        <CommentOnConversation
          comment={{ ...comment, reactions: { "👍": ["Ana"] } }}
          user={user}
          compact={compact}
          canEdit={true}
          toggleReaction={toggleReaction}
          setQuoteId={setQuoteId}
        >
          {comment.content}
        </CommentOnConversation>,
      );
      expect(view.queryByRole("button", { name: "Add reaction" })).toBeNull();
      expect(view.queryByRole("button", { name: "Edit message" })).toBeNull();
      expect(view.queryByRole("button", { name: /Delete/i })).toBeNull();
      // Existing reactions stay readable with aria-disabled and do not toggle.
      const reactionButton = view.getByRole("button", { name: /reacted by Ana/ });
      expect(reactionButton.getAttribute("aria-disabled")).toBe("true");
      fireEvent.click(reactionButton);
      expect(toggleReaction).not.toHaveBeenCalled();
      const quoteButton = view.getByRole("button", {
        name: compact ? "Reply" : "Quote Friend",
      });
      fireEvent.click(quoteButton);
      expect(setQuoteId).toHaveBeenCalledWith(comment.id);
    },
  );
});
