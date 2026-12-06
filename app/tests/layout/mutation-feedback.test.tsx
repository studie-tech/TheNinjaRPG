import { afterEach, describe, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  waitFor,
} from "@testing-library/react";
import { useForm } from "react-hook-form";
import { useMutationFeedback } from "@/hooks/useMutationFeedback";
import { CopyButton } from "@/layout/CopyButton";
import { FormErrorSummary, getFormErrorMessages } from "@/layout/FormErrorSummary";
import * as toasts from "@/libs/toast";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("local mutation results", () => {
  it("retains the confirmed result and preserves notices without another outcome toast", () => {
    const notify = vi
      .spyOn(toasts, "showMutationToast")
      .mockImplementation(() => undefined);
    const { result } = renderHook(() => useMutationFeedback());
    const response = {
      success: true,
      message: "Updated settings",
      actionNotice: "You woke up",
      announcements: ["Reward unlocked"],
    };
    act(() => result.current.report(response, "Saved"));
    expect(result.current.feedback).toEqual({ success: true, message: "Saved" });
    expect(notify).toHaveBeenCalledWith(response, {
      hideSuccess: true,
      hideError: true,
    });
    act(() =>
      result.current.report({ success: false, message: "The selection changed" }),
    );
    expect(result.current.feedback).toEqual({
      success: false,
      message: "The selection changed",
    });
  });
});

describe("form error summaries", () => {
  it("retains nested field errors without walking DOM refs", () => {
    const ref = document.createElement("input");
    expect(
      getFormErrorMessages({
        entries: [{ quantity: { type: "required", message: "Enter a quantity", ref } }],
      } as never),
    ).toEqual([{ path: "entries.0.quantity", message: "Enter a quantity" }]);
  });

  it("keeps a failed submission visible and lets the summary focus its field", async () => {
    const save = vi.fn();
    const focus = vi.fn();
    const Form = () => {
      const form = useForm<{ entries: { quantity: string }[] }>({
        defaultValues: { entries: [{ quantity: "" }] },
      });
      const summaryForm = { ...form, setFocus: focus };
      return (
        <form onSubmit={form.handleSubmit(save)}>
          <FormErrorSummary form={summaryForm} />
          <input
            aria-label="Quantity"
            {...form.register("entries.0.quantity", { required: "Enter a quantity" })}
          />
          <button type="submit">Save</button>
        </form>
      );
    };
    const view = render(<Form />);
    fireEvent.click(view.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(view.getByRole("alert").textContent).toContain("Enter a quantity"),
    );
    expect(save).not.toHaveBeenCalled();
    const error = view.getByRole("button", { name: /Enter a quantity/ });
    error.focus();
    fireEvent.click(error);
    expect(focus).toHaveBeenCalledWith("entries.0.quantity");
    fireEvent.input(view.getByRole("textbox", { name: "Quantity" }), {
      target: { value: "2" },
    });
    fireEvent.click(view.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
  });
});

describe("clipboard feedback", () => {
  it.each(["resolution", "write"])(
    "shows manual-copy guidance after a %s failure and allows retry",
    async (failure) => {
      const notify = vi
        .spyOn(toasts, "showMutationToast")
        .mockImplementation(() => undefined);
      let shouldFail = true;
      const resolveText = vi.fn((text: string) => {
        if (shouldFail && failure === "resolution") throw new Error("Unavailable");
        return `https://example.com${text}`;
      });
      const write = vi.fn(async () => {
        if (shouldFail && failure === "write") throw new Error("Unavailable");
      });
      const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
      Object.defineProperty(navigator, "clipboard", {
        configurable: true,
        value: { writeText: write },
      });
      try {
        const view = render(
          <CopyButton text="/post" resolveText={resolveText} label="Copy link" />,
        );
        expect(resolveText).not.toHaveBeenCalled();
        fireEvent.click(view.getByRole("button", { name: "Copy link" }));
        await waitFor(() =>
          expect(notify).toHaveBeenCalledWith({
            success: false,
            message: "Could not copy to clipboard. Please copy the text manually.",
          }),
        );
        expect(view.queryByRole("button", { name: "Copied" })).toBeNull();
        shouldFail = false;
        fireEvent.click(view.getByRole("button", { name: "Copy link" }));
        await waitFor(() =>
          expect(view.getByRole("button", { name: "Copied" })).toBeTruthy(),
        );
        expect(write).toHaveBeenLastCalledWith("https://example.com/post");
        expect(notify).toHaveBeenCalledTimes(1);
      } finally {
        if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
        else Reflect.deleteProperty(navigator, "clipboard");
      }
    },
  );

  it("confirms the exact copied value locally without a success toast", async () => {
    const notify = vi
      .spyOn(toasts, "showMutationToast")
      .mockImplementation(() => undefined);
    const write = vi.fn(async () => undefined);
    const descriptor = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: write },
    });
    try {
      const view = render(<CopyButton text="A useful link" label="Copy link" />);
      fireEvent.click(view.getByRole("button", { name: "Copy link" }));
      await waitFor(() =>
        expect(view.getByRole("button", { name: "Copied" })).toBeTruthy(),
      );
      expect(write).toHaveBeenCalledWith("A useful link");
      expect(notify).not.toHaveBeenCalled();
      view.rerender(<CopyButton text="A different link" label="Copy link" />);
      expect(view.getByRole("button", { name: "Copy link" })).toBeTruthy();
    } finally {
      if (descriptor) Object.defineProperty(navigator, "clipboard", descriptor);
      else Reflect.deleteProperty(navigator, "clipboard");
    }
  });
});
