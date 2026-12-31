import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  createEvent,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { type ReactNode, useState } from "react";
import { createPortal } from "react-dom";
import { useDoublePressFilter } from "@/hooks/useDoublePressFilter";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import { PRESS_MS, stampedAt, tap } from "../setup/secondPress";

const heard = vi.fn();
/** What lies at the pressed spot now. */
let under: Element | null;
let restoreHitTest: () => void;

beforeEach(() => {
  installBrowserGlobals({});
  heard.mockReset();
  under = null;
  restoreHitTest = swapProperty(document, "elementFromPoint", () => under);
});
afterEach(() => {
  cleanup();
  restoreHitTest();
  restoreBrowserGlobals();
});

function Screen({ children }: { children?: ReactNode }) {
  const [level, setLevel] = useState(6);
  const [isOpen, setIsOpen] = useState(false);
  const filter = useDoublePressFilter();
  return (
    <>
      <main {...filter}>
        <button type="button" onClick={() => heard("next")}>
          Next
        </button>
        <button type="button" onClick={() => heard("other")}>
          Other
        </button>
        <button
          type="button"
          onClick={() => {
            heard(level);
            setLevel(level + 1);
          }}
        >
          Train to {level}
        </button>
        <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
          More
        </button>
        <label>
          Mine
          <input type="checkbox" onChange={() => heard("checked")} />
        </label>
        <p>Text</p>
        {createPortal(
          <button type="button" onClick={() => heard("portal")}>
            In a dialog
          </button>,
          document.body,
        )}
        {children}
      </main>
      <button
        type="button"
        onPointerDown={() => heard("down outside")}
        onClick={() => heard("outside")}
      >
        Outside
      </button>
    </>
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
/** When the next pair of presses begins, long after the one before. */
let time = 1000;
/** Presses one, and `after` ms after its release the other, `away` px beside it. */
const pressBoth = (
  first: Element,
  second: () => Element,
  { after = 100, away = 0 } = {},
) => {
  time += 5000;
  tap(first, { at: time });
  tap(second(), { at: time + PRESS_MS + after, x: 100 + away });
};
const calls = () => heard.mock.calls.flat();

describe("the second half of a double press", () => {
  it.each([
    ["beside it", "Next", "Other", ["next"]],
    ["in a dialog that opened over it", "Next", "In a dialog", ["next"]],
    ["on the page behind a dialog", "In a dialog", "Other", ["portal"]],
    ["on the game around the window", "Next", "Outside", ["next"]],
  ])("is heard by nothing %s", (_case, first, second, expected) => {
    render(<Screen />);
    pressBoth(button(first), () => button(second));
    expect(calls()).toEqual(expected);
  });

  it("presses the same control again, unless that means something else by now", () => {
    render(<Screen />);
    pressBoth(button("Next"), () => button("Next"));
    expect(calls()).toEqual(["next", "next"]);
    pressBoth(button("Train to 6"), () => button("Train to 7"));
    expect(calls()).toEqual(["next", "next", 6]);
    pressBoth(button("More"), () => button("More"));
    expect(button("More").ariaExpanded).toBe("true");
  });

  it("is not heard either when the meaning changes while it is held", () => {
    const Late = () => {
      const [label, setLabel] = useState("Equip");
      return (
        <>
          <button type="button" onClick={() => heard(label)}>
            {label}
          </button>
          <i data-answer onClick={() => setLabel("Unequip")} />
        </>
      );
    };
    render(
      <Screen>
        <Late />
      </Screen>,
    );
    const answer = () =>
      act(() => document.querySelector<HTMLElement>("[data-answer]")!.click());
    tap(button("Equip"), { at: 1000 });
    tap(button("Equip"), { at: 1200, whilePressed: answer });
    expect(calls()).toEqual(["Equip"]);
  });

  it.each([
    ["499 ms later and 40 px away", 499, 40, ["next"]],
    ["500 ms later", 500, 0, ["next", "other"]],
    ["41 px away", 100, 41, ["next", "other"]],
  ])("is one %s", (_case, after, away, expected) => {
    render(<Screen />);
    pressBoth(button("Next"), () => button("Other"), { after, away });
    expect(calls()).toEqual(expected);
  });

  it("is no first half itself, so the time runs from the press that was heard", () => {
    render(<Screen />);
    tap(button("Next"), { at: 1000 });
    tap(button("Other"), { at: 1400 });
    tap(button("Other"), { at: 1000 + PRESS_MS + 500 });
    expect(calls()).toEqual(["next", "other"]);
  });

  it("takes neither the focus nor a drag, and keeps a link from being followed", () => {
    const down = vi.fn();
    render(
      <Screen>
        <a href="#away">Away</a>
      </Screen>,
    );
    document.addEventListener("pointerdown", down);
    const events: Event[] = [];
    const listen = (event: Event) => void events.push(event);
    window.addEventListener("mousedown", listen, true);
    window.addEventListener("click", listen, true);
    pressBoth(button("Next"), () => screen.getByText("Away"));
    document.removeEventListener("pointerdown", down);
    window.removeEventListener("mousedown", listen, true);
    window.removeEventListener("click", listen, true);
    expect(down).toHaveBeenCalledTimes(1);
    const halves = events.map((event) => event.defaultPrevented);
    expect(halves).toEqual([false, false, true, true]);
  });
});

describe("a press of its own", () => {
  it("follows one that hit nothing, as long as that place has not changed", () => {
    render(<Screen />);
    const text = screen.getByText("Text");
    under = text;
    pressBoth(text, () => button("Next"));
    expect(calls()).toEqual(["next"]);
    // A shade that closed with the first half has laid the other one bare.
    under = button("Other");
    pressBoth(text, () => button("Other"));
    expect(calls()).toEqual(["next"]);
  });

  it("is not one beside a menu, which keeps the page out of reach until it closes", () => {
    render(<Screen />);
    under = button("Next");
    pressBoth(document.documentElement, () => button("Next"));
    expect(calls()).toEqual([]);
  });

  it("follows one outside the window, a right-click and the end of a drag", () => {
    render(<Screen />);
    pressBoth(button("Outside"), () => button("Next"));
    time += 5000;
    tap(button("Other"), { at: time, button: 2 });
    tap(button("Next"), { at: time + 100 });
    expect(calls()).toEqual(["down outside", "outside", "next", "next"]);
  });

  it.each([
    ["a drag", createEvent.pointerUp, 141],
    ["scrolling", createEvent.pointerCancel, 100],
  ] as const)("follows %s that began there", (_case, end, clientX) => {
    render(<Screen />);
    const pointer = { pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 };
    const other = button("Other");
    fireEvent(other, stampedAt(createEvent.pointerDown(other, pointer), 1000));
    fireEvent(other, stampedAt(end(other, { ...pointer, clientX }), 1050));
    tap(button("Next"), { at: 1100 });
    expect(calls()).toEqual(["next"]);
  });

  it("comes from the keyboard whenever it does", () => {
    render(<Screen />);
    tap(button("Next"));
    fireEvent.click(button("Other"));
    expect(calls()).toEqual(["next", "other"]);
  });

  it("on the words of a field reaches the field", () => {
    render(<Screen />);
    // The browser sends the field a click of its own at the same place.
    fireEvent.click(screen.getByText("Mine"), { detail: 1 });
    pressBoth(screen.getByText("Mine"), () => screen.getByText("Mine"));
    expect(calls()).toEqual(["checked", "checked", "checked"]);
  });

  it("is heard again once the window is gone", () => {
    const { unmount } = render(<Screen />);
    const other = document.body.appendChild(document.createElement("button"));
    other.onclick = () => heard("page");
    tap(button("Next"), { at: 1000 });
    unmount();
    tap(other, { at: 1100 });
    other.remove();
    expect(calls()).toEqual(["next", "page"]);
  });
});

describe("Enter and Space", () => {
  /** Whether the browser would press what has the focus. */
  const isHeard = (target: Element, at: number, init: KeyboardEventInit = {}) =>
    fireEvent(
      target,
      stampedAt(createEvent.keyDown(target, { key: "Enter", ...init }), at),
    );

  it("do not press at once what the first press led to", () => {
    render(<Screen />);
    for (const key of ["Enter", " "]) {
      time += 5000;
      expect(isHeard(button("Next"), time, { key })).toBe(true);
      expect(isHeard(button("In a dialog"), time + 100, { key })).toBe(false);
      expect(isHeard(button("In a dialog"), time + 499, { key })).toBe(false);
      expect(isHeard(button("In a dialog"), time + 500, { key })).toBe(true);
    }
  });

  it("press at once where the player went with another key, and the same control again", () => {
    render(<Screen />);
    expect(isHeard(button("Next"), 1000)).toBe(true);
    expect(isHeard(button("Next"), 1100)).toBe(true);
    fireEvent.keyDown(button("Next"), { key: "Tab" });
    expect(isHeard(button("Other"), 1200)).toBe(true);
  });

  it("held down press nothing further, and still write lines", () => {
    render(
      <Screen>
        <textarea aria-label="Note" />
      </Screen>,
    );
    const note = screen.getByLabelText("Note");
    expect(isHeard(button("In a dialog"), 900, { repeat: true })).toBe(false);
    expect(isHeard(button("Next"), 1000)).toBe(true);
    expect(isHeard(button("Other"), 3000, { repeat: true })).toBe(false);
    expect(isHeard(button("Outside"), 3000, { repeat: true })).toBe(true);
    expect(isHeard(note, 6000)).toBe(true);
    expect(isHeard(note, 6500, { repeat: true })).toBe(true);
  });
});
