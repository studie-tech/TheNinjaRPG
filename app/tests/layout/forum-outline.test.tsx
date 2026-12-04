import { afterEach, expect, it, vi } from "bun:test";
import * as navigation from "next/navigation";
import { renderToString } from "react-dom/server";
import * as routing from "@/hooks/navigation";
import { ForumScreen } from "@/screens/forum/ForumScreen";

afterEach(() => vi.restoreAllMocks());

it("keeps the public forum outline and browse links when URL-backed rendering suspends", () => {
  vi.spyOn(navigation, "useSearchParams").mockImplementation(() => {
    throw new Promise(() => {});
  });
  vi.spyOn(routing, "useNavigationRouter").mockReturnValue({
    push: vi.fn(),
    back: vi.fn(),
  } as never);

  const document = new DOMParser().parseFromString(
    renderToString(<ForumScreen />),
    "text/html",
  );
  expect(Array.from(document.querySelectorAll("h1"), (h) => h.textContent)).toEqual([
    "Forum",
  ]);
  expect(Array.from(document.querySelectorAll("h2"), (h) => h.textContent)).toEqual([
    "Browse discussions",
  ]);
  expect(document.querySelector('a[href="/forum?view=latest"]')?.textContent).toBe(
    "latest discussions",
  );
  expect(document.querySelector('a[href="/forum?view=unanswered"]')?.textContent).toBe(
    "unanswered topics",
  );
  expect(document.body.textContent).toContain("Loading forum…");
});
