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
/** What lies where the first half was, when the second one comes. */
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
        <button type="button" aria-pressed={isOpen} onClick={() => setIsOpen(!isOpen)}>
          Fire
        </button>
        <div role="combobox" tabIndex={0} aria-label="Effects" aria-expanded={isOpen}>
          <span onClick={() => setIsOpen(!isOpen)}>None</span>
        </div>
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
/**
 * Presses one, and `after` ms after its release the other, `away` px beside it. By then
 * `covers` lies where the first one was; without it that place is as before.
 */
const pressBoth = (
  first: Element,
  second: () => Element,
  {
    after = 100,
    away = 0,
    covers = () => first,
  }: { after?: number; away?: number; covers?: () => Element | null } = {},
) => {
  time += 5000;
  tap(first, { at: time });
  under = covers();
  tap(second(), { at: time + PRESS_MS + after, x: 100 + away });
};
/** The second half meets what now lies where the first one was. */
const pressTwice = (first: Element, second: () => Element) =>
  pressBoth(first, second, { covers: second });
const calls = () => heard.mock.calls.flat();

describe("the second half of a double press", () => {
  it.each([
    ["that moved into its place", "Next", "Other", ["next"]],
    ["in a dialog that opened over it", "Next", "In a dialog", ["next"]],
    ["on the page behind a dialog", "In a dialog", "Other", ["portal"]],
    ["on the game around the window", "Next", "Outside", ["next"]],
  ])("is heard by nothing %s", (_case, first, second, expected) => {
    render(<Screen />);
    pressTwice(button(first), () => button(second));
    expect(calls()).toEqual(expected);
  });

  it.each([
    ["is covered", () => button("In a dialog")],
    ["is empty now", () => screen.getByText("Text")],
    ["left the view", () => null],
  ])("is not heard beside the first one either when that place %s", (_case, covers) => {
    render(<Screen />);
    pressBoth(button("Next"), () => button("Other"), { away: 24, covers });
    expect(calls()).toEqual(["next"]);
  });

  it.each([
    ["says something else", "Train to 6", [6]],
    ["opened something", "More", []],
  ])("is not heard beside a control that %s now", (_case, first, expected) => {
    render(<Screen />);
    pressBoth(button(first), () => button("Other"), { away: 24 });
    expect(calls()).toEqual(expected);
  });

  it("neither closes a list again nor chooses from it", () => {
    render(
      <Screen>
        <div role="option" tabIndex={-1} onClick={() => heard("option")}>
          Damage
        </div>
      </Screen>,
    );
    const effects = screen.getByRole("combobox");
    const words = screen.getByText("None");
    pressTwice(words, () => effects);
    expect(effects.ariaExpanded).toBe("true");
    tap(words, { at: time + 1000 });
    pressBoth(words, () => screen.getByRole("option"), { away: 30 });
    expect(effects.ariaExpanded).toBe("true");
    expect(calls()).toEqual([]);
  });

  it("does not press a neighbour in a dialog or menu that is closing", () => {
    const Question = ({ role }: { role: string }) => {
      const [state, setState] = useState("open");
      return (
        <>
          <i
            data-testid={`${role} shade`}
            data-state={state}
            onClick={() => setState("closed")}
          />
          <div role={role} data-state={state}>
            <button type="button" onClick={() => setState("closed")}>
              Cancel {role}
            </button>
            <button type="button" onClick={() => heard("proceed")}>
              Proceed {role}
            </button>
          </div>
        </>
      );
    };
    for (const role of ["dialog", "menu"])
      for (const first of [
        () => button(`Cancel ${role}`),
        () => screen.getByTestId(`${role} shade`),
      ]) {
        const { unmount } = render(
          <Screen>
            <Question role={role} />
          </Screen>,
        );
        pressBoth(first(), () => button(`Proceed ${role}`), { away: 24 });
        expect(calls()).toEqual([]);
        unmount();
      }
  });

  it("presses the same control again, unless that means something else by now", () => {
    render(<Screen />);
    pressTwice(button("Next"), () => button("Next"));
    expect(calls()).toEqual(["next", "next"]);
    pressTwice(button("Train to 6"), () => button("Train to 7"));
    expect(calls()).toEqual(["next", "next", 6]);
    pressTwice(button("More"), () => button("More"));
    expect(button("More").ariaExpanded).toBe("true");
  });

  it.each([
    ["Equip", ["Equip"]],
    ["Next", ["next"]],
  ])(
    "after %s is not heard when the meaning changes while it is held",
    (first, expected) => {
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
      tap(button(first), { at: 1000 });
      under = button(first);
      tap(button("Equip"), { at: 1200, whilePressed: answer });
      expect(calls()).toEqual(expected);
    },
  );

  it.each([
    ["499 ms later and 40 px away", 499, 40, ["next"]],
    ["500 ms later", 500, 0, ["next", "other"]],
    ["41 px away", 100, 41, ["next", "other"]],
  ])("is one %s", (_case, after, away, expected) => {
    render(<Screen />);
    const other = () => button("Other");
    pressBoth(button("Next"), other, { after, away, covers: other });
    expect(calls()).toEqual(expected);
  });

  it("is no first half itself, so the time runs from the press that was heard", () => {
    render(<Screen />);
    tap(button("Next"), { at: 1000 });
    under = button("Other");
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
    pressTwice(button("Next"), () => screen.getByText("Away"));
    document.removeEventListener("pointerdown", down);
    window.removeEventListener("mousedown", listen, true);
    window.removeEventListener("click", listen, true);
    expect(down).toHaveBeenCalledTimes(1);
    const halves = events.map((event) => event.defaultPrevented);
    expect(halves).toEqual([false, false, true, true]);
  });
});

describe("a press of its own", () => {
  it("is one on a neighbour while the first control stands there as before", () => {
    render(<Screen />);
    pressBoth(button("Next"), () => button("Other"), { away: 24 });
    expect(calls()).toEqual(["next", "other"]);
    // Its picture is met instead of the button around it.
    const icon = button("Next").appendChild(document.createElement("i"));
    pressBoth(button("Next"), () => button("Other"), { away: 24, covers: () => icon });
    expect(calls()).toEqual(["next", "other", "next", "other"]);
  });

  it("is one beside a choice that was marked or can no longer be pressed", () => {
    render(<Screen />);
    const fire = button("Fire");
    pressBoth(fire, () => button("Other"), { away: 24 });
    expect(fire.ariaPressed).toBe("true");
    expect(calls()).toEqual(["other"]);
    const once = button("Next") as HTMLButtonElement;
    once.addEventListener("click", () => {
      once.disabled = true;
    });
    pressBoth(once, () => button("Other"), { away: 24 });
    expect(calls()).toEqual(["other", "next", "other"]);
  });

  it("follows one that hit nothing, as long as that place has not changed", () => {
    render(<Screen />);
    const text = screen.getByText("Text");
    pressBoth(text, () => button("Next"));
    expect(calls()).toEqual(["next"]);
    // A shade that closed with the first half has laid the other one bare.
    pressTwice(text, () => button("Other"));
    expect(calls()).toEqual(["next"]);
  });

  it("is not one beside a menu, which keeps the page out of reach until it closes", () => {
    render(<Screen />);
    pressTwice(document.documentElement, () => button("Next"));
    expect(calls()).toEqual([]);
  });

  it("follows one outside the window, a right-click and the end of a drag", () => {
    render(<Screen />);
    pressTwice(button("Outside"), () => button("Next"));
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

  it("follows one that asked for a menu with Control, and is not touched by a second finger", () => {
    render(<Screen />);
    const next = button("Next");
    const other = button("Other");
    const pointer = { isPrimary: true, clientX: 100, clientY: 100, button: 0 };
    const send = (target: Element, at: number, init: object) =>
      fireEvent(
        target,
        stampedAt(createEvent.pointerDown(target, { ...pointer, ...init }), at),
      );
    under = other;
    send(next, 1000, { pointerId: 1, ctrlKey: true });
    tap(other, { at: 1100 });
    expect(calls()).toEqual(["other"]);
    // The other finger lies on something else while the first one has pressed.
    under = next;
    tap(next, { at: 9000 });
    send(other, 9100, { pointerId: 2, isPrimary: false });
    under = other;
    tap(other, { at: 9200 });
    expect(calls()).toEqual(["other", "next"]);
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

  it("are not told apart by a key that only goes with others", () => {
    render(<Screen />);
    expect(isHeard(button("Next"), 1000)).toBe(true);
    for (const key of ["Shift", "Control", "Alt", "Meta"])
      fireEvent.keyDown(button("Next"), { key });
    expect(isHeard(button("Other"), 1200)).toBe(false);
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
