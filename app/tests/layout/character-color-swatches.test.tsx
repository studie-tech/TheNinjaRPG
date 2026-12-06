import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { CharacterColorSwatches } from "@/layout/CharacterColorSwatches";

afterEach(cleanup);

it("displays authored dye colors and keeps the selected key and inheritance action", () => {
  const onChange = vi.fn();
  const view = render(
    <CharacterColorSwatches
      label="Coat fabric"
      value="court-purple"
      values={["AUTO", "court-purple", "court-red", "court-blue"]}
      palette={{
        "court-purple": [0.06, 0.015, 0.32],
        "court-red": [0.35, 0.012, 0.02],
        "court-blue": [0.012, 0.045, 0.24],
      }}
      onChange={onChange}
    />,
  );
  const purple = view.getByRole("button", { name: "Coat fabric: Court Purple" });
  expect(purple.style.backgroundColor.replace(/\s/g, "")).toBe("rgb(69,33,153)");
  expect(purple.getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(view.getByRole("button", { name: "Coat fabric: Court Red" }));
  expect(onChange).toHaveBeenLastCalledWith("court-red");
  fireEvent.click(view.getByRole("button", { name: "Coat fabric: Match main color" }));
  expect(onChange).toHaveBeenLastCalledWith("AUTO");
});

it("preserves natural skin and named colors when no authored dye palette applies", () => {
  const view = render(
    <CharacterColorSwatches
      label="Skin tone"
      value="black"
      values={["black", "light"]}
      skin
      onChange={vi.fn()}
    />,
  );
  expect(
    view.getByRole("button", { name: "Skin tone: Black" }).style.backgroundColor,
  ).toBe("rgb(105, 69, 46)");
});
