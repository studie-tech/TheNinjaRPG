import { afterEach, describe, expect, it, vi } from "bun:test";
import { downloadBlob, getScrollBehavior, openOverlays } from "@/utils/dom";

afterEach(() => {
  vi.restoreAllMocks();
  Reflect.deleteProperty(window, "matchMedia");
});

describe("downloadBlob", () => {
  it("clicks a named anchor, removes it and releases the object URL", () => {
    const blob = new Blob(["data"]);
    const created = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:file");
    const revoked = vi
      .spyOn(URL, "revokeObjectURL")
      .mockImplementation(() => undefined);
    const clicked: { href: string; download: string; connected: boolean }[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicked.push({
        href: this.href,
        download: this.download,
        connected: this.isConnected,
      });
    });

    downloadBlob(blob, "stats.csv");

    expect(created).toHaveBeenCalledWith(blob);
    expect(clicked).toEqual([
      { href: "blob:file", download: "stats.csv", connected: true },
    ]);
    expect(document.querySelector("a[download]")).toBeNull();
    expect(revoked).toHaveBeenCalledWith("blob:file");
  });
});

describe("getScrollBehavior", () => {
  it.each([
    [true, "auto"],
    [false, "smooth"],
  ] as const)("reduced motion %p scrolls with %s", (matches, behavior) => {
    const matchMedia = vi.fn(() => ({ matches }));
    Object.defineProperty(window, "matchMedia", {
      configurable: true,
      value: matchMedia,
    });
    expect(getScrollBehavior()).toBe(behavior);
    expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  });
});

describe("openOverlays", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("finds what is open over a page, not the dialog the page stands in", () => {
    document.body.innerHTML = `
      <div role="dialog" data-state="open" id="host"><main></main></div>
      <div role="dialog" data-state="open" id="dialog"></div>
      <div role="dialog" id="stateless-dialog"></div>
      <div role="dialog" data-state="closed" id="closing-dialog"></div>
      <div role="dialog" aria-hidden="true" id="kept-dialog"></div>
      <div role="alertdialog" id="question"></div>
      <div role="menu" data-state="open" id="menu"></div>
      <div role="menu" id="stateless-menu"></div>
      <div role="menu" data-state="closed" id="closing-menu"></div>
      <div role="listbox" data-state="open" id="choices"></div>
      <div role="listbox" id="plain-list"></div>`;
    const over = (page: Element | null) => openOverlays(page).map(({ id }) => id);
    const overPage = [
      "dialog",
      "stateless-dialog",
      "question",
      "menu",
      "stateless-menu",
      "choices",
    ];
    expect(over(document.querySelector("main"))).toEqual(overPage);
    // An overlay is not over itself.
    expect(over(document.querySelector("#question"))).not.toContain("question");
    expect(over(null)).toEqual(["host", ...overPage]);
    // A library's window that stays in the page counts while it shows.
    document.querySelector("#kept-dialog")?.removeAttribute("aria-hidden");
    expect(over(document.querySelector("main"))).toContain("kept-dialog");
  });
});
