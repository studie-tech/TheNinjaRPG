import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import * as ContentBox from "@/layout/ContentBox";
import * as Image from "@/layout/Image";
import { PublicUserSkeleton } from "@/layout/publicUser/PublicUserSkeleton";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it.each([false, true])(
  "keeps profile section headings below the title (initialBreak=%s)",
  (initialBreak) => {
    const boxes = vi
      .spyOn(ContentBox, "default")
      .mockImplementation(({ title, subtitle, children, initialBreak }) => {
        const Heading = initialBreak ? "h2" : "h1";
        return (
          <section>
            <Heading>{title}</Heading>
            <p>{subtitle}</p>
            {children}
          </section>
        );
      });
    vi.spyOn(Image, "default").mockImplementation((() => null) as never);
    const view = render(
      <PublicUserSkeleton
        title="TestNin"
        initialBreak={initialBreak}
        subtitle="Lvl. 12 Genin"
        isGuest
        seed={{
          username: "TestNin",
          level: 12,
          rank: "GENIN",
          isOutlaw: false,
          avatar: null,
        }}
      />,
    );
    expect(boxes).toHaveBeenCalledTimes(1);
    expect(
      view
        .getAllByRole("heading", { level: initialBreak ? 2 : 1 })
        .map((h) => h.textContent),
    ).toEqual(["TestNin"]);
    expect(view.container.querySelector("section > p")?.textContent).toBe(
      "Lvl. 12 Genin",
    );
    expect(
      view.getByRole("heading", { level: initialBreak ? 3 : 2, name: "General" }),
    ).toBeTruthy();
    expect(view.getByText("Create a free account")).toBeTruthy();
  },
);
