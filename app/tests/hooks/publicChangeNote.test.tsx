import { afterEach, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render, renderHook } from "@testing-library/react";
import { usePublicChangeNote } from "@/hooks/usePublicChangeNote";
import { PublicChangeNote } from "@/layout/PublicChangeNote";
import { publicChangeNoteSchema } from "@/validators/contentChange";

afterEach(cleanup);
it("blocks absent explanations, retains a failed save's note, and clears only on confirmed success", () => {
  const { result } = renderHook(usePublicChangeNote);
  let note: string | null = "";
  act(() => {
    note = result.current.validate();
  });
  expect(note).toBeNull();
  expect(result.current.error).toContain("Explain why");
  act(() => result.current.onChange("  Reduce cooldown for support builds.  "));
  act(() => {
    note = result.current.validate();
  });
  expect(note).toBe("Reduce cooldown for support builds.");
  expect(result.current.value).toContain("Reduce cooldown");
  expect(result.current.error).toBeUndefined();
  act(() => result.current.reset());
  expect(result.current.value).toBe("");
  expect(publicChangeNoteSchema.safeParse(" ").success).toBe(false);
  expect(publicChangeNoteSchema.safeParse("x".repeat(2001)).success).toBe(false);
});
it("labels the explanation as public and reports validation next to its input", () => {
  function Editor() {
    const note = usePublicChangeNote();
    return (
      <>
        <PublicChangeNote {...note} />
        <button type="button" onClick={note.validate}>
          Save
        </button>
      </>
    );
  }
  const view = render(<Editor />);
  fireEvent.click(view.getByRole("button", { name: "Save" }));
  expect(view.getByLabelText("Public change note").getAttribute("aria-invalid")).toBe(
    "true",
  );
  expect(view.getByRole("alert").textContent).toContain("Explain why");
  expect(document.activeElement === view.getByLabelText("Public change note")).toBe(
    true,
  );
  fireEvent.change(view.getByLabelText("Public change note"), {
    target: { value: "A public reason for the affected builds" },
  });
  expect(view.queryByRole("alert")).toBeNull();
});
