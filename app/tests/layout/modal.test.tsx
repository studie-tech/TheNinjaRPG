import { afterEach, beforeEach, describe, expect, it, vi } from "bun:test";
import { cleanup, createEvent, fireEvent, render } from "@testing-library/react";
import { type ReactNode, useState } from "react";
import * as dialogComponents from "@/components/ui/dialog";
import { NumberInput } from "@/components/ui/number-input";
import Modal, {
  modalScrollableBodyClassName,
  modalViewportClassName,
} from "@/layout/Modal";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../setup/browserGlobals";
import { stubDialog } from "../setup/dialog";
import {
  passTime,
  pressBesideDialog,
  stampedAt,
  stopClocks,
  waitOutSecondPress,
} from "../setup/secondPress";

let restoreDialog: () => void;
beforeEach(() => {
  restoreDialog = stubDialog();
});
afterEach(() => {
  restoreDialog();
});

describe("Modal", () => {
  afterEach(cleanup);

  it("keeps the footer outside the scrollable body on small viewports", () => {
    const { getByRole } = render(
      <Modal isOpen setIsOpen={vi.fn()} title="Test Modal">
        Scrollable body content
      </Modal>,
    );

    const dialog = getByRole("dialog");
    for (const className of modalViewportClassName.split(" ")) {
      expect(dialog.className).toContain(className);
    }

    const [header, scrollableBody, footer] = Array.from(dialog.children);
    expect(header?.querySelector("h2")?.textContent).toBe("Test Modal");
    expect(scrollableBody).not.toBeNull();
    for (const className of modalScrollableBodyClassName.split(" ")) {
      expect(scrollableBody?.className).toContain(className);
    }
    expect(scrollableBody?.textContent).toContain("Scrollable body content");

    const closeButton = getByRole("button", { name: "Close" });
    expect(footer).not.toBeNull();
    expect(footer?.contains(closeButton)).toBe(true);
    expect(scrollableBody?.nextElementSibling).toBe(footer);
    expect(scrollableBody?.contains(closeButton)).toBe(false);
  });

  it("omits the footer for content dialogs without a Close button", () => {
    const { getByRole, queryByRole } = render(
      <Modal isOpen setIsOpen={vi.fn()} title="Farm" closeButton={false}>
        Farm content
      </Modal>,
    );
    const dialog = getByRole("dialog");
    expect(queryByRole("button", { name: "Close" })).toBeNull();
    expect(dialog.children).toHaveLength(2);
  });

  it("keeps the confirmation footer when only the Close button is dropped", () => {
    const { getByRole, queryByRole } = render(
      <Modal
        isOpen
        setIsOpen={vi.fn()}
        title="Confirm"
        closeButton={false}
        proceed_label="Accept"
        onAccept={vi.fn()}
      >
        Body
      </Modal>,
    );
    expect(getByRole("button", { name: "Accept" })).toBeTruthy();
    expect(queryByRole("button", { name: "Close" })).toBeNull();
  });

  it("shows caller extras, Close, then Proceed, styled from the theme unless the caller colours it", () => {
    const { getByRole, rerender } = render(
      <Modal
        isOpen
        setIsOpen={vi.fn()}
        title="Confirm"
        proceed_label="Proceed"
        onAccept={vi.fn()}
        footerExtra={<button type="button">Cancel listing</button>}
      >
        Body
      </Modal>,
    );
    const proceed = getByRole("button", { name: "Proceed" });
    const close = getByRole("button", { name: "Close" });
    // Proceed stays first in the DOM, where the dialog puts focus on open so Enter
    // confirms; CSS order shows it last, after the extras and Close.
    expect(proceed.parentElement?.firstElementChild).toBe(proceed);
    expect(close.className).toContain("order-1");
    expect(proceed.className).toContain("order-2");
    expect(getByRole("button", { name: "Cancel listing" }).className).not.toContain(
      "order-",
    );
    expect(proceed.className).toContain("bg-primary");
    expect(close.className).toContain("bg-card");

    rerender(
      <Modal
        isOpen
        setIsOpen={vi.fn()}
        title="Confirm"
        proceed_label="Abandon"
        onAccept={vi.fn()}
        confirmClassName="bg-red-600 text-white hover:bg-red-700"
      >
        Body
      </Modal>,
    );
    const destructive = getByRole("button", { name: "Abandon" }).className;
    expect(destructive).toContain("bg-red-600");
    expect(destructive).not.toContain("bg-primary");
  });

  it("blocks confirmation and closure for invalid numeric controls", () => {
    const accept = vi.fn();
    const close = vi.fn();
    const { getByRole, rerender } = render(
      <Modal
        isOpen
        setIsOpen={close}
        title="Quantity"
        proceed_label="Proceed"
        onAccept={accept}
      >
        <NumberInput value="" min={1} />
      </Modal>,
    );
    fireEvent.click(getByRole("button", { name: "Proceed" }));
    fireEvent.keyDown(document, { key: "Enter" });
    expect(accept).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
    rerender(
      <Modal
        isOpen
        setIsOpen={close}
        title="Quantity"
        proceed_label="Proceed"
        onAccept={accept}
      >
        <NumberInput value={3} min={1} />
      </Modal>,
    );
    fireEvent.click(getByRole("button", { name: "Proceed" }));
    expect(accept).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledWith(false);
  });

  for (const value of ["", 3]) {
    it(`ignores composing Enter with a ${value === "" ? "blank" : "valid"} numeric draft`, () => {
      const accept = vi.fn();
      const close = vi.fn();
      const invalid = vi.fn();
      const { getByRole } = render(
        <Modal
          isOpen
          setIsOpen={close}
          title="Quantity"
          proceed_label="Proceed"
          onAccept={accept}
        >
          <NumberInput value={value} min={1} onInvalid={invalid} />
        </Modal>,
      );
      const input = getByRole("spinbutton");
      input.focus();
      expect(fireEvent.keyDown(input, { key: "Enter", isComposing: true })).toBe(true);
      expect(invalid).not.toHaveBeenCalled();
      expect(accept).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();

      fireEvent.keyDown(input, { key: "Enter" });
      if (value === "") {
        expect(invalid).toHaveBeenCalled();
        expect(accept).not.toHaveBeenCalled();
        expect(close).not.toHaveBeenCalled();
      } else {
        expect(invalid).not.toHaveBeenCalled();
        expect(accept).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledTimes(1);
        expect(close).toHaveBeenCalledWith(false);
      }
    });
  }

  it("leaves Enter to multi-line, rich text and opted-out fields", () => {
    const accept = vi.fn();
    const close = vi.fn();
    const { getByRole, getByTestId } = render(
      <Modal
        isOpen
        setIsOpen={close}
        title="Note"
        onAccept={accept}
        proceed_label="Save"
      >
        <textarea aria-label="Note" />
        <div data-testid="rich" contentEditable suppressContentEditableWarning />
        <div data-enter-ignore>
          <input aria-label="Search" />
        </div>
        <input aria-label="Title" />
      </Modal>,
    );
    const rich = getByTestId("rich");
    // happy-dom does not derive isContentEditable from the attribute.
    Object.defineProperty(rich, "isContentEditable", { value: true });
    for (const field of [
      getByRole("textbox", { name: "Note" }),
      rich,
      getByRole("textbox", { name: "Search" }),
    ]) {
      field.focus();
      fireEvent.keyDown(field, { key: "Enter" });
    }
    expect(accept).not.toHaveBeenCalled();

    const title = getByRole("textbox", { name: "Title" });
    title.focus();
    const consumed = new KeyboardEvent("keydown", { key: "Enter", bubbles: true });
    consumed.preventDefault = () => {};
    Object.defineProperty(consumed, "defaultPrevented", { value: true });
    title.dispatchEvent(consumed);
    expect(accept).not.toHaveBeenCalled();

    fireEvent.keyDown(title, { key: "Enter" });
    expect(accept).toHaveBeenCalledTimes(1);
  });

  it("ignores a second press on what opened a guarded dialog, however late it is handled", async () => {
    // The guard sits on the real dialog.
    restoreDialog();
    installBrowserGlobals({ resizeObserver: true });
    const onAccept = vi.fn();
    stopClocks();
    const pressedBefore = performance.now();
    const modal = (isOpen: boolean, guardsSecondPress = true) => (
      <Modal
        isOpen={isOpen}
        setIsOpen={vi.fn()}
        title="Sell"
        proceed_label="Sell"
        onAccept={onAccept}
        guardsSecondPress={guardsSecondPress}
      >
        <input aria-label="Amount" />
      </Modal>
    );
    try {
      const { getByRole, rerender } = render(modal(false));
      rerender(modal(true));
      const proceed = getByRole("button", { name: "Sell" });
      const field = getByRole("textbox", { name: "Amount" });
      field.focus();
      const press = () => {
        fireEvent.click(proceed);
        fireEvent.keyDown(field, { key: "Enter" });
      };
      press();
      expect(onAccept).not.toHaveBeenCalled();
      waitOutSecondPress();
      // Both were pressed before the dialog stood there and waited for a slow page.
      fireEvent(proceed, stampedAt(createEvent.click(proceed), pressedBefore));
      fireEvent(
        field,
        stampedAt(createEvent.keyDown(field, { key: "Enter" }), pressedBefore),
      );
      // A held Enter never confirms, on the button or on the page.
      expect(fireEvent.keyDown(proceed, { key: "Enter", repeat: true })).toBe(false);
      fireEvent.keyDown(document.body, { key: "Enter", repeat: true });
      expect(onAccept).not.toHaveBeenCalled();
      press();
      expect(onAccept).toHaveBeenCalledTimes(2);
      // Without the prop a dialog takes the first press.
      rerender(modal(false, false));
      rerender(modal(true, false));
      fireEvent.click(getByRole("button", { name: "Sell" }));
      expect(onAccept).toHaveBeenCalledTimes(3);
    } finally {
      cleanup();
      await flushRadixFocus();
      vi.restoreAllMocks();
      restoreBrowserGlobals();
    }
  });

  it("stays open for a second press beside a guarded dialog, and for no longer", async () => {
    restoreDialog();
    installBrowserGlobals({ resizeObserver: true });
    const setIsOpen = vi.fn();
    const onRead = vi.fn();
    const modal = (isOpen: boolean, content: ReactNode, guardsSecondPress = true) => (
      <Modal
        isOpen={isOpen}
        setIsOpen={setIsOpen}
        title="Kitchen"
        guardsSecondPress={guardsSecondPress}
      >
        {content}
      </Modal>
    );
    try {
      stopClocks();
      const { getByRole, rerender } = render(modal(false, "Loading"));
      rerender(modal(true, "Loading"));
      await pressBesideDialog();
      expect(setIsOpen).not.toHaveBeenCalled();
      // Escape is no press on what opened it.
      fireEvent.keyDown(document.body, { key: "Escape" });
      expect(setIsOpen.mock.calls).toEqual([[false]]);
      waitOutSecondPress();
      // Content that arrives late does not start the moment anew.
      rerender(modal(true, <button onClick={onRead}>Recipe</button>));
      fireEvent.click(getByRole("button", { name: "Recipe" }));
      expect(onRead).toHaveBeenCalledTimes(1);
      await pressBesideDialog();
      expect(setIsOpen).toHaveBeenCalledTimes(2);
      // Without the prop the first press beside a dialog closes it.
      rerender(modal(false, "Loading", false));
      rerender(modal(true, "Loading", false));
      await pressBesideDialog();
      expect(setIsOpen).toHaveBeenCalledTimes(3);
    } finally {
      cleanup();
      await flushRadixFocus();
      vi.restoreAllMocks();
      restoreBrowserGlobals();
    }
  });

  it("counts the moment from when a slow dialog stands in the page, each time it opens", async () => {
    restoreDialog();
    installBrowserGlobals({ resizeObserver: true });
    const setIsOpen = vi.fn();
    const onRead = vi.fn();
    const onAccept = vi.fn();
    /** Takes 700 ms to draw, between the state that opens the dialog and its content. */
    const SlowRecipe = () => {
      useState(() => passTime(700));
      return <button onClick={onRead}>Recipe</button>;
    };
    const modal = (isOpen: boolean) => (
      <Modal
        isOpen={isOpen}
        setIsOpen={setIsOpen}
        title="Kitchen"
        proceed_label="Cook"
        onAccept={onAccept}
        keepOpenOnAccept
        guardsSecondPress
      >
        <SlowRecipe />
        <input aria-label="Amount" />
      </Modal>
    );
    try {
      stopClocks();
      const { getByRole, rerender } = render(modal(false));
      const press = async () => {
        fireEvent.click(getByRole("button", { name: "Recipe" }));
        getByRole("textbox", { name: "Amount" }).focus();
        fireEvent.keyDown(getByRole("textbox", { name: "Amount" }), { key: "Enter" });
        await pressBesideDialog();
        return [onRead, onAccept, setIsOpen].map((spy) => spy.mock.calls.length);
      };
      for (const round of [1, 2]) {
        const pressedAt = performance.now();
        rerender(modal(true));
        expect(performance.now() - pressedAt).toBeCloseTo(700);
        passTime(200);
        expect(await press()).toEqual([round - 1, round - 1, round - 1]);
        // Drawing it again is no new dialog.
        rerender(modal(true));
        passTime(400);
        expect(await press()).toEqual([round, round, round]);
        rerender(modal(false));
      }
    } finally {
      cleanup();
      await flushRadixFocus();
      vi.restoreAllMocks();
      restoreBrowserGlobals();
    }
  });

  it("styles Proceed as destructive for the destructive tone", () => {
    const { getByRole } = render(
      <Modal
        isOpen
        setIsOpen={vi.fn()}
        title="Drop"
        tone="destructive"
        proceed_label="Drop item"
        onAccept={vi.fn()}
      >
        Body
      </Modal>,
    );
    expect(getByRole("button", { name: "Drop item" }).className).toContain(
      "bg-destructive",
    );
  });

  it("runs onClose when the dialog's own close control dismisses it", () => {
    vi.spyOn(dialogComponents, "Dialog").mockImplementation((({
      open,
      onOpenChange,
      children,
    }: {
      open?: boolean;
      onOpenChange?: (open: boolean) => void;
      children: ReactNode;
    }) =>
      open ? (
        <>
          <button type="button" onClick={() => onOpenChange?.(false)}>
            Dismiss
          </button>
          {children}
        </>
      ) : null) as never);
    const onClose = vi.fn();
    const setIsOpen = vi.fn();
    const { getByRole } = render(
      <Modal isOpen setIsOpen={setIsOpen} onClose={onClose} title="Award">
        Body
      </Modal>,
    );
    fireEvent.click(getByRole("button", { name: "Dismiss" }));
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(setIsOpen).toHaveBeenCalledWith(false);
  });
});
