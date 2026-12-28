/** Exercise application removal/recovery with real query/tRPC state and controlled transport failures. */

import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import * as clerk from "@clerk/nextjs";
import { QueryClient } from "@tanstack/react-query";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { TRPCClientError } from "@trpc/client";
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import * as navigation from "next/navigation";
import type { ReactElement } from "react";
import { renderToString } from "react-dom/server";
import type { RouterOutputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import { FORUM_THREAD_POSTS_PER_PAGE } from "@/drizzle/constants";
import * as Confirm from "@/layout/Confirm";
import * as ContentBox from "@/layout/ContentBox";
import * as Forum from "@/layout/Forum";
import * as Link from "@/layout/Link";
import * as Post from "@/layout/Post";
import * as toast from "@/libs/toast";
import Thread from "@/screens/forum/thread";
import * as UserContext from "@/utils/UserContext";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";
import { TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

type ThreadData = RouterOutputs["comments"]["getForumComments"];
let queryClient: QueryClient;
let posts: Extract<ThreadData, { thread: object }>["data"];
let failReads: boolean;
let rejectRemoval: boolean;
let moderator: boolean;
let refreshDuringRemoval: boolean;
let removalPaths: string[];
let requestedPages: number[];
let requestedPaths: string[];
let clientViewer: { isLoaded: boolean; userId: string | null };
let holdPageTwo: boolean;
let holdReaction: boolean;
let finishPageTwo: (() => void) | undefined;
let finishReaction: (() => void) | undefined;
let savedObserver: PropertyDescriptor | undefined;

beforeEach(() => {
  installBrowserGlobals({ events: [], scrollIntoView: true });
  holdPageTwo = false;
  holdReaction = false;
  finishPageTwo = undefined;
  finishReaction = undefined;
  failReads = false;
  rejectRemoval = false;
  moderator = false;
  refreshDuringRemoval = false;
  removalPaths = [];
  requestedPages = [];
  requestedPaths = [];
  clientViewer = { isLoaded: true, userId: "reader" };
  posts = ["opening", "reply"].map((id) => ({
    id,
    authorId: "reader",
    content: `<p>${id} content</p>`,
    createdAt: new Date(),
    reactions: [],
    user: null,
  })) as unknown as typeof posts;
  savedObserver = Object.getOwnPropertyDescriptor(globalThis, "IntersectionObserver");
  Object.defineProperty(globalThis, "IntersectionObserver", {
    configurable: true,
    value: class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  });
  vi.spyOn(clerk, "useUser").mockImplementation(
    () =>
      ({
        isLoaded: clientViewer.isLoaded,
        user: clientViewer.userId ? { id: clientViewer.userId } : null,
      }) as ReturnType<typeof clerk.useUser>,
  );
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams() as never,
  );
  vi.spyOn(navigation, "useRouter").mockReturnValue({
    replace: vi.fn(),
    push: vi.fn(),
  } as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    comments: testApi.comments,
    forum: testApi.forum,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue(
    () =>
      ({
        data: {
          userId: moderator ? "moderator" : "reader",
          level: 50,
          playsAsPlayer: false,
          role: moderator ? "MODERATOR" : "USER",
        },
      }) as never,
  );
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  vi.spyOn(Link, "default").mockImplementation(({ children, href }) => (
    <a href={String(href)}>{children}</a>
  ));
  vi.spyOn(Post, "default").mockImplementation(({ children, options }) => (
    <div>
      {options}
      {children}
    </div>
  ));
  vi.spyOn(Confirm, "default").mockImplementation(({ onAccept, proceed_label }) => (
    <button onClick={onAccept as never}>{proceed_label}</button>
  ));
  vi.spyOn(Forum, "ForumNavigation").mockImplementation(() => <></>);
  vi.spyOn(Forum, "ForumWatchButton").mockImplementation(() => null);
  vi.spyOn(Forum, "ForumComposer").mockImplementation(() => <></>);
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => undefined);
  // Matches the application client, whose reads stay fresh until invalidated.
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  if (savedObserver)
    Object.defineProperty(globalThis, "IntersectionObserver", savedObserver);
  else Reflect.deleteProperty(globalThis, "IntersectionObserver");
  restoreBrowserGlobals();
});

/** Build the server page from mutable fixture posts so later reads can represent removal or restoration. */
function threadPage(cursor = 0, threadId = "topic"): ThreadData {
  return {
    thread: {
      id: threadId,
      boardId: "board",
      userId: "reader",
      title: "Discussion",
      tags: [],
      kind: "DISCUSSION",
      nPosts: posts.length,
    },
    board: {
      id: "board",
      name: "Strategy",
      permissions: { read: true, remove: true, vote: true, moderate: moderator },
    },
    data: posts.slice(
      cursor * FORUM_THREAD_POSTS_PER_PAGE,
      (cursor + 1) * FORUM_THREAD_POSTS_PER_PAGE,
    ),
    totalComments: posts.length,
    totalPages: Math.ceil(posts.length / FORUM_THREAD_POSTS_PER_PAGE),
    nextCursor:
      (cursor + 1) * FORUM_THREAD_POSTS_PER_PAGE < posts.length ? cursor + 1 : null,
  } as unknown as ThreadData;
}

/**
 * Mount the actual discussion with an in-memory transport that can reject reads after successful writes.
 * The seed defaults to a replayed server render, which is stale on mount.
 */
function renderThread(
  seed: {
    fetchedAt?: number;
    renderedFor?: string | null;
    initialCursor?: number;
    linkedPost?: Parameters<typeof Thread>[0]["linkedPost"];
    beforeMount?: (element: ReactElement) => void;
  } = {},
) {
  const trpcClient = testApi.createClient({
    links: [
      () =>
        ({ op }) =>
          observable((observer) => {
            let data: unknown = [];
            requestedPaths.push(op.path);
            if (op.path === "forum.getContext")
              data = { boards: [], canManage: false, canModerate: false };
            if (op.path === "forum.resolvePost") {
              const { postId } = op.input as { postId: string };
              data = {
                boardId: "board",
                threadId: "topic",
                postId,
                page: Math.floor(
                  posts.findIndex((post) => post.id === postId) /
                    FORUM_THREAD_POSTS_PER_PAGE,
                ),
              };
            }
            if (op.path === "comments.getForumComments") {
              const { cursor, thread_id } = op.input as {
                cursor: number;
                thread_id: string;
              };
              requestedPages.push(cursor);
              if (holdPageTwo && cursor === 1) {
                finishPageTwo = () => {
                  observer.next({ result: { data: threadPage(cursor, thread_id) } });
                  observer.complete();
                };
                return;
              }
              if (failReads) {
                observer.error(
                  TRPCClientError.from(new Error("Discussion refresh interrupted")),
                );
                return;
              }
              data = threadPage(cursor, thread_id);
            }
            if (
              op.path === "comments.deleteForumComment" ||
              op.path === "forum.moderatePost"
            ) {
              removalPaths.push(op.path);
              data = {
                success: !rejectRemoval,
                message: rejectRemoval ? "This post is locked" : "Post removed",
              };
              if (!rejectRemoval) {
                const input = op.input as { id?: string; postId?: string };
                posts = posts.filter((post) => post.id !== (input.id ?? input.postId));
                if (refreshDuringRemoval) {
                  void queryClient.invalidateQueries().then(() => {
                    failReads = true;
                    observer.next({ result: { data } });
                    observer.complete();
                  });
                  return;
                }
                failReads = true;
              }
            }
            if (op.path === "forum.react") {
              data = { success: true, message: "Reaction saved" };
              if (holdReaction) {
                finishReaction = () => {
                  observer.next({ result: { data } });
                  observer.complete();
                };
                return;
              }
            }
            observer.next({ result: { data } });
            observer.complete();
          }),
    ],
  });
  const discussion = (threadId: string, fetchedAt = seed.fetchedAt ?? 0) => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <Thread
        threadId={threadId}
        initialPage={threadPage(seed.initialCursor ?? 0, threadId)}
        initialCursor={seed.initialCursor ?? 0}
        linkedPost={seed.linkedPost ?? null}
        initialContext={{
          boards: [],
          canManage: false,
          canModerate: false,
          playsAsPlayer: false,
        }}
        renderedFor={seed.renderedFor === undefined ? "reader" : seed.renderedFor}
        fetchedAt={fetchedAt}
      />
    </TrpcTestProviders>
  );
  seed.beforeMount?.(discussion("topic"));
  const view = render(discussion("topic"));
  return {
    ...view,
    // A route change arrives with a freshly rendered server seed.
    rerenderThread: (threadId: string) =>
      view.rerender(discussion(threadId, Date.now())),
  };
}

it.each([false, true])(
  "keeps confirmed removal hidden during failed refresh and permits a fresh restoration (moderator=%s)",
  async (isModerator) => {
    moderator = isModerator;
    const restored = posts[1]!;
    const view = renderThread();
    await waitFor(() => expect(requestedPages.length).toBe(1));
    const reply = view.container.querySelector("#post-reply")!;
    if (moderator) {
      fireEvent.change(
        within(reply as HTMLElement).getByLabelText("Moderation reason"),
        { target: { value: "Off topic reply" } },
      );
      fireEvent.click(
        within(reply as HTMLElement).getByRole("button", {
          name: "Remove with reason",
        }),
      );
    } else
      fireEvent.click(
        within(reply as HTMLElement).getByRole("button", { name: "Remove post" }),
      );
    await waitFor(() => expect(view.container.querySelector("#post-reply")).toBeNull());
    expect(removalPaths).toEqual([
      moderator ? "forum.moderatePost" : "comments.deleteForumComment",
    ]);
    expect(view.getByText("1 post")).toBeTruthy();
    expect(view.getByText("opening content")).toBeTruthy();
    await waitFor(() =>
      expect(view.getByRole("button", { name: "Try again" })).toBeTruthy(),
    );
    failReads = false;
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(view.queryByRole("button", { name: "Try again" })).toBeNull(),
    );
    expect(view.container.querySelector("#post-reply")).toBeNull();
    posts.push(restored);
    await queryClient.invalidateQueries();
    await waitFor(() => expect(view.getByText("reply content")).toBeTruthy());
    expect(view.getByText("2 posts")).toBeTruthy();
  },
);

it("applies a pending reaction to its original thread after the route input changes", async () => {
  holdReaction = true;
  const view = renderThread();
  await waitFor(() => expect(requestedPages).toEqual([0]));
  fireEvent.click(
    within(view.container.querySelector("#post-opening")!).getByRole("button", {
      name: /Helpful/,
    }),
  );
  await waitFor(() => expect(finishReaction).toBeDefined());
  view.rerenderThread("other-topic");
  expect(
    view.container.querySelector('a[href="/forum/board/other-topic?post=opening"]'),
  ).not.toBeNull();
  await act(async () => finishReaction?.());
  const cachedThread = (thread_id: string) => {
    const input = { thread_id, limit: FORUM_THREAD_POSTS_PER_PAGE, cursor: 0 };
    return queryClient.getQueryData<ThreadData>(
      getQueryKey(testApi.comments.getForumComments, input, "query"),
    );
  };
  await waitFor(() =>
    expect(cachedThread("topic")?.data[0]?.reactions).toEqual([
      { userId: "reader", reaction: "helpful" },
    ]),
  );
  expect(cachedThread("other-topic")?.data[0]?.reactions).toEqual([]);
  expect(requestedPages).toEqual([0]);
});

it("retains the post and total when the server rejects removal", async () => {
  rejectRemoval = true;
  const view = renderThread();
  const reply = view.container.querySelector("#post-reply")!;
  fireEvent.click(
    within(reply as HTMLElement).getByRole("button", { name: "Remove post" }),
  );
  expect(await view.findByRole("alert")).toHaveProperty(
    "textContent",
    "This post is locked",
  );
  expect(view.getByText("reply content")).toBeTruthy();
  expect(view.getByText("2 posts")).toBeTruthy();
});

it("does not subtract a removal already received by an intervening fresh read", async () => {
  refreshDuringRemoval = true;
  const view = renderThread();
  await waitFor(() => expect(requestedPages.length).toBe(1));
  const reply = view.container.querySelector("#post-reply")!;
  fireEvent.click(
    within(reply as HTMLElement).getByRole("button", { name: "Remove post" }),
  );
  await waitFor(() =>
    expect(view.getByRole("button", { name: "Try again" })).toBeTruthy(),
  );
  expect(view.container.querySelector("#post-reply")).toBeNull();
  expect(view.getByText("1 post")).toBeTruthy();
  expect(view.getByText("opening content")).toBeTruthy();
});

it("returns from an emptied final page to the reconciled cached previous page when refresh fails", async () => {
  const opening = posts[0]!;
  posts = [
    ...Array.from({ length: FORUM_THREAD_POSTS_PER_PAGE }, (_, index) => ({
      ...opening,
      id: `opening-${index}`,
    })),
    posts[1]!,
  ];
  const view = renderThread();
  await waitFor(() => expect(requestedPages.length).toBe(1));
  fireEvent.click(view.getAllByRole("button", { name: "Page 2" })[0]!);
  const replyText = await view.findByText("reply content");
  await act(async () => {
    fireEvent.click(
      within(replyText.closest("article")!).getByRole("button", {
        name: "Remove post",
      }),
    );
  });
  await waitFor(() => {
    expect(view.container.querySelector("#post-reply")).toBeNull();
    expect(view.getByText(`${FORUM_THREAD_POSTS_PER_PAGE} posts`)).toBeTruthy();
    expect(view.getAllByText("opening content")).toHaveLength(
      FORUM_THREAD_POSTS_PER_PAGE,
    );
  });
  await waitFor(() => expect(requestedPages.at(-1)).toBe(0));
  expect(view.queryByRole("button", { name: "Page 2" })).toBeNull();
});

it.each([false, true])(
  "lets the destination page load when a reaction starts before navigation=%s",
  async (reactBeforeNavigation) => {
    holdPageTwo = true;
    holdReaction = reactBeforeNavigation;
    const opening = posts[0]!;
    posts = Array.from({ length: FORUM_THREAD_POSTS_PER_PAGE + 1 }, (_, index) => ({
      ...opening,
      id: `entry-${index}`,
      content: `<p>entry ${index}</p>`,
    }));
    const view = renderThread();
    await waitFor(() => expect(requestedPages).toEqual([0]));
    const react = () =>
      fireEvent.click(
        within(view.container.querySelector("#post-entry-0")!).getByRole("button", {
          name: /Helpful/,
        }),
      );
    if (reactBeforeNavigation) {
      react();
      await waitFor(() => expect(finishReaction).toBeDefined());
    }
    fireEvent.click(view.getAllByRole("button", { name: "Page 2" })[0]!);
    await waitFor(() => expect(finishPageTwo).toBeDefined());
    if (reactBeforeNavigation) await act(async () => finishReaction?.());
    else react();
    const pageKey = (cursor: number) => {
      const input = {
        thread_id: "topic",
        limit: FORUM_THREAD_POSTS_PER_PAGE,
        cursor,
      };
      return getQueryKey(testApi.comments.getForumComments, input, "query");
    };
    await waitFor(() =>
      expect(
        queryClient.getQueryData<ThreadData>(pageKey(0))?.data[0]?.reactions,
      ).toEqual([{ userId: "reader", reaction: "helpful" }]),
    );
    expect(queryClient.getQueryState(pageKey(1))?.fetchStatus).toBe("fetching");
    await act(async () => finishPageTwo?.());
    await waitFor(() =>
      expect(
        view.container.querySelector(`#post-entry-${FORUM_THREAD_POSTS_PER_PAGE}`),
      ).not.toBeNull(),
    );
    expect(view.container.querySelector("#post-entry-0")).toBeNull();
    expect(requestedPages).toEqual([0, 1]);
  },
);

it.each([
  [true, []],
  [false, ["comments.getForumComments"]],
])(
  "reuses a fresh server seed and refreshes a replayed one on mount (fresh=%p)",
  async (isFresh, expected) => {
    const view = renderThread({ fetchedAt: isFresh ? Date.now() : 0 });
    expect(view.getByText("opening content")).toBeTruthy();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect([...requestedPaths].sort()).toEqual([...expected].sort());
  },
);

it("ignores a restored staff render for the same account in player view", async () => {
  mockUserContextValue({
    data: { userId: "reader", role: "MODERATOR", playsAsPlayer: true },
  });
  failReads = true;
  const view = renderThread({ fetchedAt: Date.now() });
  expect(view.queryByText("opening content")).toBeNull();
  expect(await view.findByText(/This discussion could not load/)).toBeTruthy();
  expect(requestedPaths).toContain("forum.getContext");
  expect(view.queryByText("opening content")).toBeNull();
});

it("opens the page of a server-resolved linked post without resolving it again", async () => {
  const opening = posts[0]!;
  posts = Array.from({ length: FORUM_THREAD_POSTS_PER_PAGE + 2 }, (_, index) => ({
    ...opening,
    id: `entry-${index}`,
    content: `<p>entry ${index}</p>`,
  }));
  const postId = `entry-${FORUM_THREAD_POSTS_PER_PAGE + 1}`;
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams({ post: postId }) as never,
  );
  const view = renderThread({
    fetchedAt: Date.now(),
    initialCursor: 1,
    linkedPost: {
      postId,
      target: { boardId: "board", threadId: "topic", postId, page: 1 },
    },
  });
  expect(view.container.querySelector(`#post-${postId}`)).not.toBeNull();
  expect(view.container.querySelector("#post-entry-0")).toBeNull();
  await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  expect(requestedPaths).toEqual([]);
});

it("refreshes a replayed linked-post seed and follows the post's current page", async () => {
  const opening = posts[0]!;
  posts = Array.from({ length: FORUM_THREAD_POSTS_PER_PAGE + 2 }, (_, index) => ({
    ...opening,
    id: `entry-${index}`,
    content: `<p>entry ${index}</p>`,
  }));
  const postId = "entry-0";
  vi.spyOn(navigation, "useSearchParams").mockReturnValue(
    new URLSearchParams({ post: postId }) as never,
  );
  const view = renderThread({
    fetchedAt: 0,
    initialCursor: 1,
    linkedPost: {
      postId,
      target: { boardId: "board", threadId: "topic", postId, page: 1 },
    },
  });
  await waitFor(() =>
    expect(view.container.querySelector(`#post-${postId}`)).not.toBeNull(),
  );
  expect(requestedPaths).toContain("forum.resolvePost");
  expect(requestedPages).toContain(0);
});

it.each([
  ["the same account", "reader", { isLoaded: true, userId: "reader" }, []],
  [
    "the cookie account while Clerk loads",
    "reader",
    { isLoaded: false, userId: null },
    [],
  ],
  [
    "another account",
    "previous",
    { isLoaded: true, userId: "reader" },
    ["comments.getForumComments", "forum.getContext"],
  ],
  [
    "a guest",
    null,
    { isLoaded: true, userId: "reader" },
    ["comments.getForumComments", "forum.getContext"],
  ],
  [
    "a signed-out client",
    "previous",
    { isLoaded: true, userId: null },
    ["comments.getForumComments", "forum.getContext"],
  ],
])(
  "seeds queries only with a render made for the current viewer (%s)",
  async (_case, renderedFor, viewer, expected) => {
    clientViewer = viewer;
    renderThread({ fetchedAt: Date.now(), renderedFor });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
    expect([...requestedPaths].sort()).toEqual(expected);
  },
);

it("server renders seeded posts without reading the browser origin", () => {
  renderThread({
    fetchedAt: Date.now(),
    beforeMount: (element) => {
      const descriptor = Object.getOwnPropertyDescriptor(globalThis, "window");
      Reflect.deleteProperty(globalThis, "window");
      try {
        const html = renderToString(element);
        expect(html).toContain("opening content");
        expect(html).toContain("Copy link");
      } finally {
        if (descriptor) Object.defineProperty(globalThis, "window", descriptor);
      }
    },
  });
});

it("copies the absolute post link only after the user requests it", async () => {
  const writeText = vi.fn(async () => undefined);
  const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  try {
    const view = renderThread({ fetchedAt: Date.now() });
    expect(writeText).not.toHaveBeenCalled();
    const post = view.container.querySelector("#post-reply")!;
    await act(async () =>
      fireEvent.click(
        within(post as HTMLElement).getByRole("button", { name: "Copy link" }),
      ),
    );
    expect(writeText).toHaveBeenCalledWith(
      `${window.location.origin}/forum/board/topic?post=reply`,
    );
    expect(
      within(post as HTMLElement).getByRole("button", { name: "Copied" }),
    ).toBeTruthy();
    expect(toast.showMutationToast).not.toHaveBeenCalled();
  } finally {
    if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
    else Reflect.deleteProperty(navigator, "clipboard");
  }
});
