import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import type { UseFormReturn } from "react-hook-form";
import * as client from "@/app/_trpc/client";
import type { GuideArticle } from "@/drizzle/schema";
import * as navigation from "@/hooks/navigation";
import * as ContentBox from "@/layout/ContentBox";
import * as Edit from "@/layout/EditContent";
import * as toast from "@/libs/toast";
import { GuideEditScreen } from "@/screens/guide/edit/GuideEditScreen";
import type { ZodGuideArticleInput } from "@/validators/guide";
import { mockUserContextValue } from "../setup/userContext";

const update = vi.fn();
const article = {
  id: "draft",
  slug: "training",
  title: "Training",
  category: "getting-started",
  content: "<h2>Getting started</h2><p>Train in your village.</p>",
  excerpt: "Prepare for your next rank by training your ninja in the village.",
  image: "https://uploadthing.b-cdn.net/guide.webp",
  faq: [],
  sortOrder: 0,
  published: false,
} as unknown as GuideArticle;

beforeEach(() => {
  update.mockClear();
  mockUserContextValue({
    data: { userId: "publisher", role: "CONTENT-ADMIN" },
  } as never);
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
  } as never);
  vi.spyOn(toast, "showFormErrorsToast").mockReturnValue(undefined);
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  Object.assign(vi.spyOn(client, "api" as never), {
    guide: {
      get: { useQuery: () => ({ data: article }) },
      getAll: {
        useQuery: () => ({ data: [article, { id: "original", title: "Training" }] }),
      },
      update: { useMutation: () => ({ mutate: update, isPending: false }) },
      delete: { useMutation: () => ({ mutate: vi.fn(), isPending: false }) },
    },
    bloodline: { getAllNames: { useQuery: () => ({ data: [] }) } },
    item: { getAllNames: { useQuery: () => ({ data: [] }) } },
    jutsu: { getAllNames: { useQuery: () => ({ data: [] }) } },
  });
  // Retain the real guide form/resolver and submission, replacing only the generic media editor.
  vi.spyOn(Edit, "EditContent").mockImplementation(
    ({ form: genericForm, onAccept, buttonTxt }) => {
      const form = genericForm as unknown as UseFormReturn<ZodGuideArticleInput>;
      return (
        <form onSubmit={onAccept}>
          <label>
            SEO title
            <input {...form.register("seoTitle")} />
          </label>
          <label>
            Article body
            <textarea {...form.register("content")} />
          </label>
          <label>
            Published
            <input type="checkbox" {...form.register("published")} />
          </label>
          <button type="submit">{buttonTxt}</button>
        </form>
      );
    },
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("retains unfinished FAQ and empty content in a draft and previews complete answers", async () => {
  const view = render(<GuideEditScreen params={{ id: "draft" }} />);
  expect(view.getByRole("link", { name: "Training" }).getAttribute("href")).toBe(
    "/guide/edit/original",
  );
  fireEvent.change(view.getByLabelText("SEO title"), {
    target: { value: "Ninja training" },
  });
  expect(
    within(view.getByRole("group", { name: "Search preview" })).getByText(
      "Ninja training | TheNinja-RPG",
    ),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Add question (0/12)" }));
  fireEvent.change(view.getByLabelText("FAQ question 1"), {
    target: { value: "Where do I train?" },
  });
  fireEvent.change(view.getByLabelText("Article body"), { target: { value: "" } });
  fireEvent.click(view.getByRole("button", { name: "Save draft" }));
  await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  expect(update.mock.calls[0]?.[0]).toMatchObject({
    data: { content: "", faq: [{ question: "Where do I train?", answer: "" }] },
  });
  fireEvent.change(view.getByLabelText("FAQ answer 1"), {
    target: { value: "Use the Training Grounds." },
  });
  fireEvent.mouseDown(view.getByRole("tab", { name: "Preview" }), { button: 0 });
  fireEvent.click(view.getByRole("tab", { name: "Preview" }));
  await waitFor(() =>
    expect(
      view.getByRole("heading", { name: "Frequently asked questions" }),
    ).toBeTruthy(),
  );
  expect(view.getByText("Where do I train?")).toBeTruthy();
  expect(view.getByText("Use the Training Grounds.")).toBeTruthy();
});

it("explains incomplete FAQ errors when saving a published guide without dropping the entry", async () => {
  const view = render(<GuideEditScreen params={{ id: "draft" }} />);
  fireEvent.click(view.getByRole("button", { name: "Add question (0/12)" }));
  fireEvent.change(view.getByLabelText("FAQ question 1"), {
    target: { value: "Where do I train?" },
  });
  fireEvent.click(view.getByLabelText("Published"));
  fireEvent.click(view.getByRole("button", { name: "Save published guide" }));
  await waitFor(() =>
    expect(view.getByText("Write the FAQ answer before publishing.")).toBeTruthy(),
  );
  expect(update).not.toHaveBeenCalled();
  expect((view.getByLabelText("FAQ question 1") as HTMLInputElement).value).toBe(
    "Where do I train?",
  );
});
