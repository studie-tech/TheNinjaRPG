import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createPortal } from "react-dom";
import { useSheetPull } from "@/hooks/useSheetPull";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

const heard = vi.fn();
let canPull = true;

beforeEach(() => {
  installBrowserGlobals({});
  heard.mockReset();
  canPull = true;
});
afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
});

function Sheet() {
  const { sheet: _sheet, ...pull } = useSheetPull({
    canPull: () => canPull,
    onClose: () => heard("close"),
  });
  return (
    <div data-testid="sheet" {...pull}>
      <i data-sheet-head>Head</i>
      <div data-testid="body">
        <p>Text</p>
      </div>
      {createPortal(<p>Question</p>, document.body)}
    </div>
  );
}
const open = () => {
  render(<Sheet />);
  const sheet = screen.getByTestId("sheet");
  Object.defineProperty(sheet, "offsetHeight", { value: 400 });
  return sheet;
};
const at = (x: number, y: number) => ({ clientX: 100 + x, clientY: 100 + y });
const down = (target: Element) => fireEvent.touchStart(target, { touches: [at(0, 0)] });
/** Whether the browser is kept from scrolling the page, or reading it anew, for a move. */
const holdsPage = (target: Element, x: number, y: number) =>
  !fireEvent.touchMove(target, { touches: [at(x, y)], cancelable: true });
const lift = (target: Element, x: number, y: number) =>
  fireEvent.touchEnd(target, { touches: [], changedTouches: [at(x, y)] });

it("keeps the page still from the first move down to the last", () => {
  const sheet = open();
  const text = screen.getByText("Text");
  down(text);
  // The browser decides with the first one, before it is sure to be a pull.
  expect(holdsPage(text, 1, 3)).toBe(true);
  expect(sheet.style.transform).toBe("");
  expect(holdsPage(text, 2, 60)).toBe(true);
  expect(sheet.style.transform).toBe("translateY(60px)");
  // Once it pulls, every way is a part of it.
  expect(holdsPage(text, 90, 40)).toBe(true);
  expect(holdsPage(text, 0, -20)).toBe(true);
  expect(sheet.style.transform).toBe("translateY(0px)");
  expect(holdsPage(text, 0, 200)).toBe(true);
  lift(text, 0, 200);
  expect(heard.mock.calls.flat()).toEqual(["close"]);
});

it("leaves every other move to the browser", () => {
  const sheet = open();
  const text = screen.getByText("Text");
  const body = screen.getByTestId("body");
  for (const [x, y] of [
    [0, -4],
    [0, -40],
    [40, 30],
    [-40, 0],
  ] as const) {
    down(text);
    expect(holdsPage(text, x, y)).toBe(false);
    lift(text, x, y);
  }
  // Text that is not at its top scrolls back up.
  body.scrollTop = 30;
  down(text);
  expect(holdsPage(text, 0, 40)).toBe(false);
  body.scrollTop = 0;
  canPull = false;
  down(text);
  expect(holdsPage(text, 0, 40)).toBe(false);
  expect(sheet.style.transform).toBe("");
  expect(heard).not.toHaveBeenCalled();
});

it("goes back up with a second finger, once it can no longer be pulled, or when the browser takes the touch", () => {
  const sheet = open();
  const text = screen.getByText("Text");
  const pull = () => {
    down(text);
    holdsPage(text, 0, 50);
    expect(sheet.style.transform).toBe("translateY(50px)");
  };
  pull();
  fireEvent.touchStart(text, { touches: [at(0, 50), at(40, 0)] });
  expect(sheet.style.transform).toBe("");
  expect(holdsPage(text, 0, 200)).toBe(false);
  lift(text, 0, 200);
  pull();
  canPull = false;
  expect(holdsPage(text, 0, 200)).toBe(false);
  expect(sheet.style.transform).toBe("");
  lift(text, 0, 200);
  canPull = true;
  pull();
  fireEvent.touchCancel(text, { touches: [], changedTouches: [at(0, 200)] });
  expect(sheet.style.transform).toBe("");
  expect(holdsPage(text, 0, 200)).toBe(false);
  expect(heard).not.toHaveBeenCalled();
});

it("is pulled at its head wherever the rest is scrolled to, which stays there", () => {
  const sheet = open();
  const head = screen.getByText("Head");
  sheet.scrollTop = 40;
  down(screen.getByText("Text"));
  expect(holdsPage(screen.getByText("Text"), 0, 40)).toBe(false);
  down(head);
  expect(holdsPage(head, 0, 40)).toBe(true);
  expect(sheet.style.transform).toBe("translateY(40px)");
  lift(head, 0, 40);
  expect([sheet.style.transform, sheet.scrollTop]).toEqual(["", 40]);
});

it("is not pulled in a dialog that was opened from it", () => {
  const sheet = open();
  const question = screen.getByText("Question");
  down(question);
  expect(holdsPage(question, 0, 200)).toBe(false);
  lift(question, 0, 200);
  expect(sheet.style.transform).toBe("");
  expect(heard).not.toHaveBeenCalled();
});
