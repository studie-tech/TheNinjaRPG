import { afterEach, expect, it } from "bun:test";
import { cleanup, render, within } from "@testing-library/react";
import { PublishingReview } from "@/layout/PublishingReview";

afterEach(cleanup);

const guide = {
  slug: "training",
  category: "getting-started" as const,
  seoTitle: "Training | TheNinja-RPG",
  seoDescription:
    "Learn to train your ninja, check requirements and prepare for the next rank in TheNinja-RPG.",
  excerpt: "Train your ninja.",
  image: "https://uploadthing.b-cdn.net/guide.webp",
};

it("updates the search preview and removes resolved writing suggestions", () => {
  const view = render(
    <PublishingReview
      kind="guide"
      guide={guide}
      title="Training"
      content={`<h1>${"A very long heading ".repeat(10)}</h1>`}
    />,
  );
  expect(view.getByText(/Use Heading 2 or Heading 3 in the body/)).toBeTruthy();
  expect(view.getByText(/Shorten headings over 90 characters/)).toBeTruthy();
  expect(
    within(view.getByRole("group", { name: "Search preview" })).getByText(
      "Training | TheNinja-RPG",
    ),
  ).toBeTruthy();
  view.rerender(
    <PublishingReview
      kind="guide"
      guide={{ ...guide, seoTitle: "Mastery and Training" }}
      title="Training"
      content='<h2>Start training</h2><p>Choose your next mastery.</p><img src="/decoration.webp" alt="">'
    />,
  );
  expect(view.queryByText(/Use Heading 2 or Heading 3 in the body/)).toBeNull();
  expect(view.queryByText(/Shorten headings over 90 characters/)).toBeNull();
  expect(view.queryByText(/embedded image.*needs an alt/)).toBeNull();
  expect(
    within(view.getByRole("group", { name: "Search preview" })).getByText(
      "Mastery and Training | TheNinja-RPG",
    ),
  ).toBeTruthy();
});

it("keeps short news announcements free of guide-card and minimum-length requirements", () => {
  const view = render(
    <PublishingReview
      kind="news"
      title="Maintenance completed"
      content="<p>The game is available again.</p>"
    />,
  );
  expect(view.queryByRole("group", { name: "Search preview" })).toBeNull();
  expect(view.queryByText(/Choose a cover image/)).toBeNull();
  expect(view.queryByText(/Split the article/)).toBeNull();
  expect(view.getByText(/do not prevent posting/)).toBeTruthy();
});

it("points authors to existing guides and current link destinations without changing their text", () => {
  const view = render(
    <PublishingReview
      kind="guide"
      guide={guide}
      title="Different title"
      content='<p><a href="/profile/edit">Preferences</a></p>'
      relatedArticles={[{ title: "Training", href: "/guide/training" }]}
      relatedScope="the guide catalog"
    />,
  );
  expect(view.getByRole("link", { name: "Training" }).getAttribute("href")).toBe(
    "/guide/training",
  );
  expect(
    view.getByRole("link", { name: "/profile?tab=edit" }).getAttribute("href"),
  ).toBe("/profile?tab=edit");
  expect(view.getByText(/matching title exists in the guide catalog/)).toBeTruthy();
});
