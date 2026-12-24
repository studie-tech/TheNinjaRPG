import { afterEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { defaultCharacterPlaygroundRecipe } from "@/libs/characterSprites/playground";
import { CharacterWardrobe } from "@/screens/manual/character_playground/CharacterWardrobe";
import { nativeCharacterLibrary } from "../../setup/nativeCharacterDesign";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const setup = (
  recipe = defaultCharacterPlaygroundRecipe(),
  coveredSlots: string[] = [],
) => {
  const onWear = vi.fn();
  const onPatch = vi.fn();
  const onRemove = vi.fn();
  const onSelect = vi.fn();
  const view = render(
    <CharacterWardrobe
      designs={nativeCharacterLibrary()}
      recipe={recipe}
      coveredSlots={coveredSlots}
      selected="hair"
      onSelect={onSelect}
      onWear={onWear}
      onPatch={onPatch}
      onRemove={onRemove}
    />,
  );
  return { view, onWear, onPatch, onRemove, onSelect };
};

it("wears visual choices directly, offers bald and updates named color swatches", () => {
  const { view, onWear, onPatch, onRemove } = setup();
  expect(view.queryByText("Compare")).toBeNull();
  fireEvent.click(view.getByRole("button", { name: "Wear Hair Long" }));
  expect(onWear.mock.calls[0]?.[0].id).toBe("hair-long");
  fireEvent.click(view.getByRole("button", { name: "Hair color: Red" }));
  expect(onPatch).toHaveBeenCalledWith("hair", { color: "red" });
  fireEvent.click(view.getByRole("button", { name: "Bald" }));
  expect(onRemove).toHaveBeenCalledWith("hair");
});

it("searches the wardrobe, resets search between categories and targets the chosen hand", () => {
  const { view, onWear } = setup();
  fireEvent.change(view.getByRole("textbox", { name: "Search wardrobe" }), {
    target: { value: "not-a-style" },
  });
  expect(view.getByText("No designs match your search.")).toBeTruthy();
  fireEvent.mouseDown(view.getByRole("tab", { name: "Equipment" }), {
    button: 0,
    ctrlKey: false,
  });
  expect(
    view.getByRole("textbox", { name: "Search wardrobe" }).getAttribute("value"),
  ).toBe("");
  fireEvent.click(view.getByRole("button", { name: "Left hand" }));
  fireEvent.change(view.getByRole("textbox", { name: "Search wardrobe" }), {
    target: { value: "katana" },
  });
  fireEvent.click(view.getByRole("button", { name: /^Wear Katana$/ }));
  expect(onWear.mock.calls.at(-1)?.[1]).toBe("left");
});

it("sends only the edited dye channel instead of a snapshot of other colours", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  const shirt = recipe.layers.find((layer) => layer.slot === "shirt");
  if (!shirt) throw new Error("The starter outfit needs a shirt");
  shirt.materialColors = {
    cloth: "blue",
    secondary: "black",
  };
  const { view, onPatch } = setup(recipe);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Clothing" }), {
    button: 0,
    ctrlKey: false,
  });
  const details = view.getByText("Individual colors").closest("details");
  if (!details) throw new Error("Missing dye controls");
  details.open = true;
  const swatch = view
    .getAllByRole("button", { name: /: Red$/ })
    .find((button) => button.getAttribute("aria-label") !== "Main color: Red");
  if (!swatch) throw new Error("The shirt needs an individual red dye");
  fireEvent.click(swatch);
  expect(Object.values(onPatch.mock.calls.at(-1)?.[1].materialColors ?? {})).toEqual([
    "red",
  ]);
});

it("selects a worn piece without equipping it again and resetting its dyes", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers.push(
    { slot: "greaves", profile: "legarmour", color: "blue", enabled: true },
    { slot: "trousers", profile: "leggings", color: "red", enabled: true },
  );
  const { view, onWear, onSelect } = setup(recipe);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Clothing" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(view.getByRole("button", { name: "Bottoms" }));
  fireEvent.change(view.getByRole("textbox", { name: "Search wardrobe" }), {
    target: { value: "legarmour" },
  });
  fireEvent.click(view.getByRole("button", { name: "Wear Legarmour" }));
  expect(onSelect).toHaveBeenCalledWith("greaves");
  expect(onWear).not.toHaveBeenCalled();
});

it("wears a starter shirt when another top covers both it and its duplicate", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers.push(
    { slot: "wardrobe-tops", profile: "leather", color: "original", enabled: true },
    { slot: "extra-a", profile: "shirt", color: "blue", enabled: true },
  );
  const { view, onWear, onSelect } = setup(recipe, ["shirt", "extra-a"]);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Clothing" }), {
    button: 0,
    ctrlKey: false,
  });
  const shirt = view.getByRole("button", { name: "Wear Shirt" });
  expect(shirt.getAttribute("aria-pressed")).toBe("false");
  fireEvent.click(shirt);
  expect(onWear.mock.calls[0]?.[0].id).toBe("shirt");
  expect(onSelect).not.toHaveBeenCalled();
});

it("keeps a disabled top available to show again while the starter shirt is covered", () => {
  const recipe = defaultCharacterPlaygroundRecipe();
  recipe.layers.push(
    { slot: "wardrobe-tops", profile: "leather", color: "original", enabled: true },
    { slot: "extra-a", profile: "shirt", color: "blue", enabled: false },
  );
  const { view, onPatch } = setup(recipe, ["shirt"]);
  fireEvent.mouseDown(view.getByRole("tab", { name: "Clothing" }), {
    button: 0,
    ctrlKey: false,
  });
  fireEvent.click(view.getByRole("button", { name: "Show it" }));
  expect(onPatch).toHaveBeenCalledWith("extra-a", { enabled: true });
});
