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
import { getQueryKey } from "@trpc/react-query";
import { observable } from "@trpc/server/observable";
import * as navigation from "next/navigation";
import type { RouterInputs } from "@/app/_trpc/client";
import * as client from "@/app/_trpc/client";
import Forum from "@/app/[shell]/forum/page";
import { trackPlayerViewReads } from "@/hooks/useStaffPlayerViewCacheUpdate";
import * as ContentBox from "@/layout/ContentBox";
import { FancyForumThreads } from "@/layout/FancyForumThreads";
import * as Link from "@/layout/Link";
import * as pagination from "@/libs/pagination";
import { fakeTrpcClient, TrpcTestProviders, testApi } from "../../setup/trpc";
import { mockUserContextValue } from "../../setup/userContext";

let params: URLSearchParams;
let originalUrl: string;
let queryClient: QueryClient;
let requests: RouterInputs["forum"]["getThreads"][];

beforeEach(() => {
  originalUrl = window.location.href;
  params = new URLSearchParams(
    "view=latest&tag=guide&board=board&author=reader&since=2026-01-01&until=2026-12-31",
  );
  requests = [];
  window.history.replaceState(null, "", `/forum?${params}`);
  for (const method of ["replaceState", "pushState"] as const) {
    const update = window.history[method].bind(window.history);
    vi.spyOn(window.history, method).mockImplementation((data, unused, url) => {
      update(data, unused, url);
      params = new URLSearchParams(window.location.search);
    });
  }
  vi.spyOn(clerk, "useUser").mockReturnValue({
    isLoaded: true,
    user: { id: "reader" },
  } as ReturnType<typeof clerk.useUser>);
  vi.spyOn(navigation, "useSearchParams").mockImplementation(() => params as never);
  Object.assign(vi.spyOn(client, "api" as never), {
    forum: testApi.forum,
    profile: testApi.profile,
    useUtils: testApi.useUtils,
  });
  mockUserContextValue({
    data: { userId: "reader", role: "USER" },
  } as never);
  vi.spyOn(ContentBox, "default").mockImplementation(
    ({ children, topRightContent, title, defaultBackHref }) => (
      <div>
        <span data-back={defaultBackHref}>{title}</span>
        {topRightContent}
        {children}
      </div>
    ),
  );
  vi.spyOn(Link, "default").mockImplementation(
    ({ children, href, onNavigate, prefetch: _prefetch, ...props }) => (
      <a
        {...props}
        href={String(href)}
        onClick={
          onNavigate
            ? (event) => {
                event.preventDefault();
                onNavigate({ preventDefault: () => event.preventDefault() });
              }
            : undefined
        }
      >
        {children}
      </a>
    ),
  );
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
});

afterEach(() => {
  cleanup();
  queryClient.clear();
  vi.restoreAllMocks();
  window.history.replaceState(null, "", originalUrl);
});

function renderForum() {
  const trpcClient = testApi.createClient({
    links: [
      () =>
        ({ op }) =>
          observable((observer) => {
            let data: unknown = [];
            if (op.path === "forum.getContext")
              data = {
                boards: [
                  {
                    id: "board",
                    name: "Strategy",
                    sectionId: "section",
                    section: { name: "Community" },
                    nThreads: 1,
                    nPosts: 1,
                    permissions: { read: true },
                  },
                ],
                canManage: false,
                canModerate: false,
              };
            if (op.path === "forum.getThreads") {
              const input = op.input as RouterInputs["forum"]["getThreads"];
              requests.push(input);
              data = {
                threads: [
                  {
                    id: "topic",
                    boardId: "board",
                    nPosts: 1,
                    updatedAt: new Date("2026-10-28"),
                    title: input.boardId
                      ? "Strategy board guide"
                      : input.tag
                        ? "Guides across boards"
                        : "Latest community discussion",
                  },
                ],
                nextCursor: undefined,
              };
            }
            observer.next({ result: { data } });
            observer.complete();
          }),
    ],
  });
  const page = () => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <Forum />
    </TrpcTestProviders>
  );
  return { ...render(page()), page };
}

it("switches discussion views in place, preserving controls, filters and distinct history entries", async () => {
  const view = renderForum();
  await waitFor(() => expect(requests.length).toBe(1));
  const search = view.getByRole("textbox", {
    name: "Search forum",
  }) as HTMLInputElement;
  const author = view.getByLabelText("Post author");
  const tabs = view.getByRole("navigation", { name: "Discussion views" });
  fireEvent.change(search, { target: { value: "unfinished search" } });
  const initialHistory = window.history.length;
  const views = [
    ["unanswered", "Unanswered"],
    ["unread", "Unread"],
    ["watched", "Watching"],
    ["mine", "My discussions"],
    ["alerts", "Alerts"],
    ["boards", "Boards"],
    ["latest", "Latest"],
  ] as const;
  for (const [index, [key, label]] of views.entries()) {
    const tab = within(tabs).getByRole("link", { name: label });
    tab.focus();
    fireEvent.click(tab);
    await waitFor(() => expect(tab.getAttribute("aria-current")).toBe("page"));
    expect(params.get("view")).toBe(key === "boards" ? null : key);
    expect(window.history.length).toBe(initialHistory + index + 1);
    expect(document.activeElement).toBe(tab);
    expect(view.getByRole("textbox", { name: "Search forum" })).toBe(search);
    expect(search.value).toBe("unfinished search");
    expect(params.get("board")).toBe("board");
    expect(params.get("author")).toBe("reader");
    expect(params.get("tag")).toBe("guide");
    if (key !== "boards" && key !== "alerts") {
      if (index < 4) expect(view.getByLabelText("Post author")).toBe(author);
      await waitFor(() =>
        expect(requests.some((request) => request.view === key)).toBe(true),
      );
    }
    fireEvent.click(tab);
    expect(window.history.length).toBe(initialHistory + index + 1);
  }
});

it("restores all URL filter defaults on same-view and same-tag navigation and return", async () => {
  const view = renderForum();
  await waitFor(() => expect(requests.at(-1)?.boardId).toBe("board"));
  const filtered = params.toString();
  const navigate = (search: string) => {
    params = new URLSearchParams(search);
    window.history.replaceState(null, "", `/forum?${params}`);
    view.rerender(view.page());
  };
  for (const search of ["view=latest&tag=guide", "view=latest", filtered]) {
    navigate(search);
    const expected = new URLSearchParams(search);
    expect((view.getByLabelText("Post author") as HTMLInputElement).value).toBe(
      expected.get("author") ?? "",
    );
    expect((view.getByLabelText("Active since") as HTMLInputElement).value).toBe(
      expected.get("since") ?? "",
    );
    expect((view.getByLabelText("Active until") as HTMLInputElement).value).toBe(
      expected.get("until") ?? "",
    );
    expect((view.getByLabelText("Board") as HTMLSelectElement).value).toBe(
      expected.get("board") ?? "",
    );
    const topicTitle = expected.has("board")
      ? "Strategy board guide"
      : expected.has("tag")
        ? "Guides across boards"
        : "Latest community discussion";
    expect(await view.findByRole("link", { name: topicTitle })).toBeTruthy();
  }
});

it("clears an inaccessible board on return without dropping other discussion filters", async () => {
  params.set("board", "staff");
  window.history.replaceState(null, "", `/forum?${params}`);
  const view = renderForum();
  expect(await view.findByRole("link", { name: "Guides across boards" })).toBeTruthy();
  expect(params.has("board")).toBe(false);
  expect(requests.at(-1)).toMatchObject({
    boardId: undefined,
    author: "reader",
    tag: "guide",
    view: "latest",
  });
});

it("retains focused controls and unfinished search during debounce, and cancels pending edits on navigation", async () => {
  const view = renderForum();
  await waitFor(() => expect(requests.length).toBe(1));
  const author = view.getByLabelText("Post author") as HTMLInputElement;
  const search = view.getByRole("textbox", {
    name: "Search forum",
  }) as HTMLInputElement;
  fireEvent.change(search, { target: { value: "unfinished search" } });
  author.focus();
  fireEvent.change(author, { target: { value: "next reader" } });
  expect(requests.length).toBe(1);
  await waitFor(() => expect(requests.at(-1)?.author).toBe("next reader"));
  expect(view.getByLabelText("Post author")).toBe(author);
  expect(document.activeElement).toBe(author);
  expect(search.value).toBe("unfinished search");
  expect(params.get("author")).toBe("next reader");
  expect(params.has("q")).toBe(false);
  fireEvent.change(author, { target: { value: "pending author" } });
  fireEvent.change(view.getByLabelText("Active since"), {
    target: { value: "2027-01-01" },
  });
  params = new URLSearchParams("view=latest&tag=guide");
  window.history.replaceState(null, "", `/forum?${params}`);
  view.rerender(view.page());
  await act(() => new Promise((resolve) => setTimeout(resolve, 600)));
  expect((view.getByLabelText("Post author") as HTMLInputElement).value).toBe("");
  expect((view.getByLabelText("Active since") as HTMLInputElement).value).toBe("");
  expect(params.toString()).toBe("view=latest&tag=guide");
  expect(requests.at(-1)).toMatchObject({
    author: "",
    boardId: undefined,
    since: undefined,
    tag: "guide",
  });
});

it("honors denied board access over cached threads and refreshes invalidated boards on return", async () => {
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity, retry: false } });
  const denied = { board: null, threads: [], nextCursor: null };
  const allowed = {
    board: { id: "board", name: "History" },
    threads: [{ id: "topic", title: "Staff topic", posts: [], createdAt: new Date() }],
    nextCursor: null,
  };
  const respond = vi.fn((): typeof allowed | typeof denied => denied);
  const trpcClient = fakeTrpcClient(respond);
  const visit = (initialData: typeof denied | typeof allowed, canPost = false) =>
    render(
      <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
        <FancyForumThreads
          board_name="History"
          renderedFor="reader"
          defaultBackHref="/village"
          canPost={canPost}
          initialData={initialData as never}
        />
      </TrpcTestProviders>,
    );

  mockUserContextValue({ data: { role: "MODERATOR", playsAsPlayer: false } });
  const staff = visit(allowed, true);
  expect(staff.getByText("Staff topic")).toBeTruthy();
  staff.unmount();
  await queryClient.invalidateQueries();
  mockUserContextValue({ data: { role: "MODERATOR", playsAsPlayer: true } });
  const player = visit(denied);
  expect(player.queryByText("Staff topic")).toBeNull();
  expect(player.getByText(/This forum board does not exist/)).toBeTruthy();
  expect(respond).not.toHaveBeenCalled();
  player.unmount();

  respond.mockImplementationOnce(() => {
    throw new Error("Offline");
  });
  const revisit = visit(allowed, true);
  expect(revisit.queryByText("Staff topic")).toBeNull();
  const retry = await revisit.findByRole("button", { name: "Try again" });
  expect(revisit.getByText("History").getAttribute("data-back")).toBe("/village");
  fireEvent.click(retry);
  expect(await revisit.findByText(/This forum board does not exist/)).toBeTruthy();
  expect(respond).toHaveBeenCalledTimes(2);
  revisit.unmount();

  await queryClient.invalidateQueries();
  mockUserContextValue({ data: { role: "MODERATOR", playsAsPlayer: false } });
  respond.mockReturnValue(allowed);
  const restored = visit(denied);
  expect(await restored.findByText("Staff topic")).toBeTruthy();
  expect(respond).toHaveBeenCalledTimes(3);
});

function newsPage(canPost: boolean, renderedFor = "reader") {
  vi.spyOn(pagination, "useInfinitePagination").mockImplementation(() => undefined);
  queryClient.setDefaultOptions({ queries: { staleTime: Infinity, retry: false } });
  const initialData = {
    board: { id: "board", name: "News" },
    threads: [{ id: "topic", title: "Seed topic", posts: [], createdAt: new Date() }],
    nextCursor: null,
  };
  const respond = vi.fn(() => ({ ...initialData, threads: [] }));
  const trpcClient = fakeTrpcClient(respond);
  const page = () => (
    <TrpcTestProviders client={trpcClient} queryClient={queryClient}>
      <FancyForumThreads
        board_name="News"
        renderedFor={renderedFor}
        canPost={canPost}
        initialData={initialData as never}
      />
    </TrpcTestProviders>
  );
  return { page, respond };
}

it.each([
  { viewer: "another reader", canPost: false },
  { viewer: "a guest", canPost: true },
])(
  "reloads News rendered for a different account when viewed by $viewer",
  async ({ viewer, canPost }) => {
    if (viewer === "a guest") {
      vi.spyOn(clerk, "useUser").mockReturnValue({
        isLoaded: true,
        isSignedIn: false,
        user: null,
      });
      mockUserContextValue({});
    }
    const { page, respond } = newsPage(canPost, "previous");
    const view = render(page());
    expect(view.queryByText("Seed topic")).toBeNull();
    expect(await view.findByText(/New posts from staff/)).toBeTruthy();
    expect(view.queryByRole("link", { name: "New" })).toBeNull();
    expect(respond).toHaveBeenCalledTimes(1);
  },
);

it.each([
  { canPost: true, playsAsPlayer: true },
  { canPost: false, playsAsPlayer: false },
])(
  "updates restored News topics and controls when the profile loads with %p",
  async ({ canPost, playsAsPlayer }) => {
    const { page, respond } = newsPage(canPost);
    mockUserContextValue({});
    const view = render(page());
    const newLink = () => view.queryByRole("link", { name: "New" });
    expect(!!newLink()).toBe(canPost);

    mockUserContextValue({ data: { role: "MODERATOR", playsAsPlayer } });
    view.rerender(page());
    expect(view.queryByText("Seed topic")).toBeNull();
    expect(
      await view.findByText(playsAsPlayer ? /New posts from staff/ : /Be the first/),
    ).toBeTruthy();
    expect(!!newLink()).toBe(!playsAsPlayer);
    expect(respond).toHaveBeenCalledTimes(1);

    mockUserContextValue({
      data: { role: "MODERATOR", playsAsPlayer: !playsAsPlayer },
    });
    view.rerender(page());
    expect(view.getByText("Seed topic")).toBeTruthy();
    expect(!!newLink()).toBe(canPost);

    // A cross-tab change should fetch only the incoming key, even while the old one is observed.
    trackPlayerViewReads(queryClient);
    const readProfile = async (asPlayer: boolean) => {
      const data = { userId: "reader", role: "MODERATOR", playsAsPlayer: asPlayer };
      mockUserContextValue({ data });
      await queryClient.fetchQuery({
        queryKey: getQueryKey(testApi.profile.getUser, undefined, "query"),
        staleTime: 0,
        queryFn: async () => ({ userData: data }),
      });
    };
    await act(async () => {
      await readProfile(!playsAsPlayer);
      await readProfile(playsAsPlayer);
    });
    view.rerender(page());
    expect(view.queryByText("Seed topic")).toBeNull();
    expect(
      await view.findByText(playsAsPlayer ? /New posts from staff/ : /Be the first/),
    ).toBeTruthy();
    expect(respond).toHaveBeenCalledTimes(2);
  },
);
