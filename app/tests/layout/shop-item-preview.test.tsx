import { afterEach, beforeEach, expect, it, type Mock, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as preview from "@/layout/CharacterPreview";
import { ShopItemPreview } from "@/layout/ShopItemPreview";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

let shownPreview: Mock<typeof preview.CharacterPreview>;

beforeEach(() => {
  installBrowserGlobals({ animationFrame: true });
  shownPreview = vi.spyOn(preview, "CharacterPreview");
  shownPreview.mockImplementation(({ label }) => <figure aria-label={label} />);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it("shows a tried pouch item in place of the last of a full pouch", async () => {
  const items = [1, 2, 3, 4, 5].map((place) => ({
    equipped: `ITEM_${place}`,
    item: { itemType: "CONSUMABLE" },
  }));
  Object.assign(vi.spyOn(client, "api" as never), {
    cosmetic: {
      getPreviewOutfit: { useQuery: () => ({ data: { items, cosmeticSlots: [] } }) },
    },
  });
  const item = {
    name: "Flask",
    slot: "ITEM",
    itemType: "CONSUMABLE",
    characterProfile: "find",
    characterColor: null,
    characterMaterialColors: null,
  } as const;
  render(<ShopItemPreview item={item} />);
  fireEvent.click(screen.getByRole("button", { name: "Try on Flask" }));
  await screen.findByRole("figure", { name: "Pouch" });
  const shown = shownPreview.mock.calls.at(-1)![0].user;
  expect(shown.items).toEqual([
    ...items.slice(0, 4),
    { equipped: "ITEM_5", item },
  ] as never);
});

// The label comes from the tried item alone, whatever is worn.
it.each([
  ["CONSUMABLE", "ITEM", "Pouch"],
  ["ACCESSORY", "ITEM", "Accessory"],
  ["ACCESSORY", "HAND", "Hand 2"],
  ["ARMOR", "HEAD", "Head"],
] as const)("names the place of a tried %s for %s", async (itemType, slot, place) => {
  Object.assign(vi.spyOn(client, "api" as never), {
    cosmetic: {
      getPreviewOutfit: {
        useQuery: () => ({
          data: { items: [{ equipped: "ITEM_4", item: {} }], cosmeticSlots: [] },
        }),
      },
    },
  });
  render(
    <ShopItemPreview
      item={{
        name: "Find",
        slot,
        itemType,
        characterProfile: "find",
        characterColor: null,
        characterMaterialColors: null,
      }}
    />,
  );
  fireEvent.click(screen.getByRole("button", { name: "Try on Find" }));
  expect(await screen.findByRole("figure", { name: place })).toBeDefined();
});
