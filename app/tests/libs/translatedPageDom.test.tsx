import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import {
  installTranslatedPageDomGuard,
  removeTranslatedPageDomGuard,
} from "@/libs/translatedPageDom";

// A suite that loads instrumentation-client installs the guard for the whole process.
beforeEach(removeTranslatedPageDomGuard);
afterEach(() => {
  cleanup();
  removeTranslatedPageDomGuard();
});

describe("installTranslatedPageDomGuard", () => {
  it("reproduces the crash a translated page causes without the guard", () => {
    const { container, rerender } = render(<Subtitle isGlobal={false} />);
    translateTextNodes(container);

    expect(() => rerender(<Subtitle isGlobal />)).toThrow(/not a child/);
  });

  it("lets React swap translated text beside an element", () => {
    const onMismatch = vi.fn();
    installTranslatedPageDomGuard({ onMismatch });
    const { container, rerender } = render(<Subtitle isGlobal={false} />);
    translateTextNodes(container);

    rerender(<Subtitle isGlobal />);

    expect(container.textContent).toBe("The world of Seichi");
    expect(onMismatch).toHaveBeenCalledWith("removeChild");
  });

  it("shows an element React inserts before translated text", () => {
    const onMismatch = vi.fn();
    installTranslatedPageDomGuard({ onMismatch });
    const { container, rerender } = render(<Lesson hasMarker={false} />);
    translateTextNodes(container);

    rerender(<Lesson hasMarker />);

    expect(container.querySelector("[data-marker]")).not.toBeNull();
    expect(onMismatch).toHaveBeenCalledWith("insertBefore");
  });

  it("removes text a translator moved inside its own wrapper", () => {
    installTranslatedPageDomGuard();
    const { container, rerender } = render(<Subtitle isGlobal={false} />);
    wrapTextNodes(container);

    rerender(<Subtitle isGlobal />);

    expect(container.textContent).toBe("The world of Seichi");
  });

  it("inserts before the wrapper that now holds the reference", () => {
    installTranslatedPageDomGuard();
    const parent = document.createElement("div");
    const text = parent.appendChild(document.createTextNode("after"));
    const wrapper = document.createElement("font");
    parent.replaceChild(wrapper, text);
    wrapper.appendChild(text);

    const inserted = parent.insertBefore(document.createElement("b"), text);

    expect(parent.firstChild).toBe(inserted);
    expect(parent.lastChild).toBe(wrapper);
  });

  it("keeps native errors and behaviour for calls that match the DOM", () => {
    const onMismatch = vi.fn();
    installTranslatedPageDomGuard({ onMismatch });
    const parent = document.createElement("div");
    const first = parent.appendChild(document.createElement("i"));
    const inserted = parent.insertBefore(document.createElement("b"), first);

    expect(parent.firstChild).toBe(inserted);
    expect(parent.removeChild(first)).toBe(first);
    expect(parent.childNodes).toHaveLength(1);
    expect(onMismatch).not.toHaveBeenCalled();
  });

  it("installs once and restores the native methods", () => {
    const nativeRemoveChild = Node.prototype.removeChild;
    const nativeInsertBefore = Node.prototype.insertBefore;
    const onMismatch = vi.fn();
    installTranslatedPageDomGuard({ onMismatch });
    installTranslatedPageDomGuard();
    document.createElement("div").removeChild(document.createTextNode("gone"));
    expect(onMismatch).toHaveBeenCalledTimes(1);

    removeTranslatedPageDomGuard();
    expect(Node.prototype.removeChild).toBe(nativeRemoveChild);
    expect(Node.prototype.insertBefore).toBe(nativeInsertBefore);
  });
});

/** The travel header: sector text beside the position label, or one line for the globe. */
const Subtitle = ({ isGlobal }: { isGlobal: boolean }) => (
  <div>
    {isGlobal ? (
      "The world of Seichi"
    ) : (
      <>
        Sector 296 · <span>10, 7</span>
      </>
    )}
  </div>
);

/** A lesson whose marker appears in front of the words that follow it. */
const Lesson = ({ hasMarker }: { hasMarker: boolean }) => (
  <p>There! The pup, at the {hasMarker && <span data-marker>*</span>} marker.</p>
);

/** Replace every text node the way Chrome's page translation does, detaching the original. */
const translateTextNodes = (root: Node) => {
  for (const text of textNodes(root)) {
    const font = document.createElement("font");
    font.textContent = `[fr] ${text.nodeValue}`;
    text.parentNode?.replaceChild(font, text);
  }
};

/** A translator variant that keeps the original text node inside its wrapper. */
const wrapTextNodes = (root: Node) => {
  for (const text of textNodes(root)) {
    const font = document.createElement("font");
    text.parentNode?.replaceChild(font, text);
    font.appendChild(text);
  }
};

const textNodes = (root: Node) => {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
};
