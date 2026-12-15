import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as characterPreview from "@/layout/CharacterPreview";
import { EquipmentPreview } from "@/layout/EquipmentPreview";
import {
  resolveSpriteAppearance,
  type SpriteUser,
} from "@/libs/characterSprites/appearance";
import type { SpriteAppearance } from "@/validators/characterSprites";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals();
  vi.spyOn(characterPreview, "CharacterPreview").mockImplementation(
    ({ user, allowHeadZoom }) => (
      <output data-testid="equipment-appearance" data-zoom={allowHeadZoom}>
        {JSON.stringify(resolveSpriteAppearance(user))}
      </output>
    ),
  );
});
afterEach(() => {
  cleanup();
  restoreBrowserGlobals();
  vi.restoreAllMocks();
});

it("loads the preview only when opened and follows inventory changes instead of stale profile equipment", async () => {
  const user: SpriteUser = {
    gender: "Female",
    attributes: ["Long Hair"],
    items: [
      { equipped: "CHEST", item: { characterProfile: "robe", characterColor: "red" } },
    ],
  };
  const item = {
    id: "armour",
    slot: "CHEST",
    characterProfile: "plate",
    variants: [{ id: "jade", characterColor: "green" as const }],
  };
  const items = [
    { id: "worn", equipped: "NONE", quantity: 1, item, activeVariantId: "jade" },
  ];
  const view = render(<EquipmentPreview user={user} items={items} />);
  expect(characterPreview.CharacterPreview).not.toHaveBeenCalled();
  fireEvent.click(view.getByRole("button", { name: "Preview equipped appearance" }));
  const appearance = () =>
    JSON.parse(
      view.getByTestId("equipment-appearance").textContent!,
    ) as SpriteAppearance;
  await waitFor(() => expect(appearance().body).toBe("female"));
  expect(view.getByTestId("equipment-appearance").dataset.zoom).toBe("true");
  expect(appearance().layers.find((layer) => layer.slot === "shirt")).toMatchObject({
    profile: "shirt",
    color: "black",
  });

  view.rerender(
    <EquipmentPreview user={user} items={[{ ...items[0]!, equipped: "CHEST" }]} />,
  );
  expect(appearance().layers.find((layer) => layer.profile === "plate")).toMatchObject({
    profile: "plate",
    color: "green",
  });
  view.rerender(<EquipmentPreview user={user} items={[]} />);
  expect(appearance().layers.find((layer) => layer.slot === "shirt")).toMatchObject({
    profile: "shirt",
    color: "black",
  });
  fireEvent.click(view.getByRole("button", { name: "Preview equipped appearance" }));
  await waitFor(() => expect(view.queryByTestId("equipment-appearance")).toBeNull());
});

it("does not show guessed equipment while the inventory is unavailable", () => {
  const view = render(<EquipmentPreview user={{}} items={undefined} />);
  const button = view.getByRole("button", { name: "Preview equipped appearance" });
  expect((button as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(button);
  expect(characterPreview.CharacterPreview).not.toHaveBeenCalled();
});
