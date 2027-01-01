import { afterEach, beforeEach, expect, it } from "bun:test";
import { cleanup, render, screen } from "@testing-library/react";
import { useRef } from "react";
import { useFocusAfterPending } from "@/hooks/useFocusAfterPending";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

beforeEach(() => installBrowserGlobals({}));
afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
});

function Example({ isPending = false, isBlocked = false }) {
  const heading = useRef<HTMLHeadingElement>(null);
  const { ref, expect: expectFocus } = useFocusAfterPending(isPending, heading);
  return (
    <>
      <h2 ref={heading} tabIndex={-1}>
        Heading
      </h2>
      <button
        ref={ref}
        type="button"
        disabled={isPending || isBlocked}
        onClick={expectFocus}
      >
        Save
      </button>
      <button type="button">Other</button>
    </>
  );
}

/** Presses the button or not, and lets its request run once. */
const run = ({ isPressed = true, isBlocked = false, meanwhile = () => {} } = {}) => {
  const { rerender } = render(<Example />);
  const button = screen.getByText<HTMLButtonElement>("Save");
  button.focus();
  if (isPressed) button.click();
  rerender(<Example isPending />);
  // Browsers take the focus from a button once it is disabled.
  button.blur();
  meanwhile();
  rerender(<Example isBlocked={isBlocked} />);
  return document.activeElement;
};

it("gives a button its focus back after its own request", () => {
  expect(run()).toBe(screen.getByText("Save"));
});

it("falls back when the button stays disabled", () => {
  expect(run({ isBlocked: true })).toBe(screen.getByText("Heading"));
});

it("leaves the focus alone after another request or once it has moved on", () => {
  expect(run({ isPressed: false })).toBe(document.body);
  cleanup();
  expect(run({ meanwhile: () => screen.getByText("Other").focus() })).toBe(
    screen.getByText("Other"),
  );
});
