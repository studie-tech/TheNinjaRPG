import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { useController } from "react-hook-form";
import { ForumComposer, ForumSearch, ForumTopicList } from "@/layout/Forum";
import * as Review from "@/layout/LazyPublishingReview";
import { PublishingReview } from "@/layout/PublishingReview";
import * as RichInput from "@/layout/RichInput";
import { playerDraftKey } from "@/libs/playerDrafts";
import { mockUserContextValue } from "../setup/userContext";

const storageKey = "forum-draft:forum-draft-player:thread:topic";
beforeEach(() => {
  localStorage.removeItem(storageKey);
  sessionStorage.clear();
  mockUserContextValue({
    data: { userId: "forum-draft-player", role: "USER" },
  } as never);
  vi.spyOn(RichInput, "default").mockImplementation(({ control, disabled }) => {
    const { field } = useController({ control, name: "content" });
    return <textarea aria-label="Reply message" {...field} disabled={disabled} />;
  });
  vi.spyOn(Review, "LazyPublishingReview").mockImplementation(PublishingReview);
});

it("keeps news writing suggestions advisory and updates them while typing", async () => {
  const onSubmit = vi.fn().mockResolvedValue(false);
  const view = render(
    <ForumComposer
      title
      publishingKind="news"
      uploads={false}
      pending={false}
      draftKey="thread:topic"
      onSubmit={onSubmit}
      relatedArticles={[{ title: "Maintenance", href: "/forum/news/maintenance" }]}
    />,
  );
  const editor = view.getByRole("textbox", {
    name: "Reply message",
  }) as HTMLTextAreaElement;
  await waitFor(() => expect(editor.disabled).toBe(false));
  expect(view.queryByText("Discussion type")).toBeNull();
  fireEvent.change(view.getByRole("textbox", { name: "Topic title" }), {
    target: { value: "Maintenance" },
  });
  fireEvent.change(editor, { target: { value: "<h1>Maintenance is complete.</h1>" } });
  expect(view.getByText(/Use Heading 2 or Heading 3 in the body/)).toBeTruthy();
  expect(
    view.getByText(/matching title exists in the loaded topics on this board/),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Create topic" }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  expect(onSubmit.mock.calls[0]?.[0]).toMatchObject({
    title: "Maintenance",
    content: "<h1>Maintenance is complete.</h1>",
  });
  fireEvent.change(editor, { target: { value: "<p>Maintenance is complete.</p>" } });
  expect(view.queryByText(/Use Heading 2 or Heading 3 in the body/)).toBeNull();
  expect(view.queryByText(/Split the article/)).toBeNull();
  expect(view.queryByText(/Choose a cover image/)).toBeNull();
});

it("does not add article writing checks to replies", async () => {
  const view = render(
    <ForumComposer
      draftKey="thread:topic"
      pending={false}
      uploads={false}
      onSubmit={vi.fn()}
    />,
  );
  expect(view.queryByRole("region", { name: "Publishing review" })).toBeNull();
});
afterEach(() => {
  cleanup();
  localStorage.removeItem(storageKey);
  vi.restoreAllMocks();
});

it("keeps search typing separate from the applied query and restores the applied input", async () => {
  const onSearch = vi.fn();
  const view = render(<ForumSearch query="applied search" onSearch={onSearch} />);
  const input = view.getByRole("textbox", { name: "Search forum" }) as HTMLInputElement;
  expect(input.value).toBe("applied search");
  fireEvent.change(input, { target: { value: "unfinished search" } });
  expect(onSearch).not.toHaveBeenCalled();
  fireEvent.submit(view.container.querySelector("form")!);
  expect(onSearch).toHaveBeenCalledWith("unfinished search");
  view.rerender(<ForumSearch query="restored search" onSearch={onSearch} />);
  await waitFor(() => expect(input.value).toBe("restored search"));
});

it("restores a saved draft before appending a quote once and retains it after failed submission", async () => {
  localStorage.setItem(
    storageKey,
    JSON.stringify({
      content: "<p>My saved training question.</p>",
      title: "",
      kind: "DISCUSSION",
      tags: "",
      image: "",
    }),
  );
  const onSubmit = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const props = { draftKey: "thread:topic", pending: false, uploads: false, onSubmit };
  const view = render(<ForumComposer {...props} />);
  await waitFor(() =>
    expect(view.getByText("Draft restored from this tab.")).toBeTruthy(),
  );
  expect(
    (view.getByRole("textbox", { name: "Reply message" }) as HTMLTextAreaElement)
      .disabled,
  ).toBe(false);
  const quote = "<blockquote>Useful training advice</blockquote><p><br></p>";
  view.rerender(<ForumComposer {...props} quote={quote} />);
  await waitFor(() =>
    expect(view.queryByText("A saved draft is available.")).toBeNull(),
  );
  const editor = view.getByRole("textbox", {
    name: "Reply message",
  }) as HTMLTextAreaElement;
  expect(editor.value).toContain("My saved training question.");
  expect(editor.value.split("Useful training advice")).toHaveLength(2);
  fireEvent.click(view.getByRole("button", { name: "Post reply" }));
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  expect(
    sessionStorage.getItem(playerDraftKey("forum-draft-player", "forum:thread:topic")),
  ).toContain("My saved training question.");
  expect(editor.value).toContain("Useful training advice");
  fireEvent.click(view.getByRole("button", { name: "Post reply" }));
  await waitFor(() => expect(editor.value).toBe(""));
  expect(localStorage.getItem(storageKey)).toBeNull();
  expect(
    sessionStorage.getItem(playerDraftKey("forum-draft-player", "forum:thread:topic")),
  ).toBeNull();
});

it("blocks a second submission while the first one is still being checked and sent", async () => {
  let finish: (posted: boolean) => void = () => {};
  const onSubmit = vi.fn(
    () =>
      new Promise<boolean>((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(
    <ForumComposer
      draftKey="thread:topic"
      pending={false}
      uploads={false}
      onSubmit={onSubmit}
    />,
  );
  const editor = view.getByRole("textbox", {
    name: "Reply message",
  }) as HTMLTextAreaElement;
  await waitFor(() => expect(editor.disabled).toBe(false));
  fireEvent.change(editor, { target: { value: "<p>A useful reply.</p>" } });
  const post = view.getByRole("button", { name: "Post reply" }) as HTMLButtonElement;
  fireEvent.click(post);
  await waitFor(() => expect(post.disabled).toBe(true));
  fireEvent.click(post);
  await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
  finish(true);
  await waitFor(() => expect(post.disabled).toBe(false));
  expect(onSubmit).toHaveBeenCalledTimes(1);
});

it("renders legacy rich-text titles as plain topic names and selection labels", () => {
  const view = render(
    <ForumTopicList
      threads={
        [
          {
            id: "legacy",
            boardId: "news",
            title: "<h2>Heavenly &amp; Earthly</h2>",
            nPosts: 1,
            updatedAt: new Date("2026-12-03T18:00:00Z"),
          },
        ] as never
      }
      selectable
      selected={[]}
      onSelect={() => {}}
    />,
  );
  expect(view.getByRole("link", { name: "Heavenly & Earthly" })).toBeTruthy();
  expect(
    view.getByRole("checkbox", { name: "Select Heavenly & Earthly" }),
  ).toBeTruthy();
  expect(view.container.textContent).not.toContain("<h2>");
});
