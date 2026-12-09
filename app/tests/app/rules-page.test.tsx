import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import GameRules from "@/app/[shell]/rules/page";
import * as ContentBox from "@/layout/ContentBox";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("gives every rule heading a stable anchor that the table of contents links to", () => {
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  const view = render(<GameRules />);
  const headings = [...view.container.querySelectorAll("h2, h3")];
  const ids = headings.map((heading) => heading.id);
  expect(ids).toContain("rule-4-3");
  expect(new Set(ids).size).toBe(ids.length);
  expect(ids.every((id) => /^rule-\d+(-\d+)*$/.test(id))).toBe(true);
  const links = [
    ...view.container.querySelectorAll('nav[aria-label="On this page"] a'),
  ].map((link) => link.getAttribute("href")?.slice(1));
  expect(links.length).toBe(
    headings.filter((heading) => heading.tagName === "H2").length,
  );
  for (const id of links) expect(ids).toContain(id!);
  expect(view.container.innerHTML).not.toContain("&nbsp;");
});

it("publishes every word of the policy supplied to AI review, including exceptions and response windows", async () => {
  const { MODERATION_POLICY } = await import("@/libs/moderation/policy");
  vi.spyOn(ContentBox, "default").mockImplementation(({ children }) => (
    <div>{children}</div>
  ));
  const view = render(<GameRules />);
  view.container.querySelector("nav")?.remove();
  const publicWords = [...view.container.querySelectorAll("h2,h3,p,li")]
    .map((node) => node.textContent)
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
  const policyWords = MODERATION_POLICY.text
    .replace(/^- /gm, "")
    .replace(/\n- /g, " ")
    .replace(/\s+/g, " ")
    .trim();
  // Number punctuation is presentation-only; the policy retains identical content and headings.
  expect(publicWords?.replace(/(\d)\. (?=[A-Z])/g, "$1 ")).toBe(policyWords);
  expect(MODERATION_POLICY.text).toContain("24hr window");
  expect(MODERATION_POLICY.text).toContain(
    "Session length alone does not establish prohibited automation",
  );
  expect(MODERATION_POLICY.version).toMatch(/^[a-f0-9]{64}$/);
});
