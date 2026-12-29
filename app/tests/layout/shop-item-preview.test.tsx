import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as preview from "@/layout/CharacterPreview";
import { ShopItemPreview } from "@/layout/ShopItemPreview";
import { installBrowserGlobals, restoreBrowserGlobals } from "../setup/browserGlobals";

beforeEach(() => {
  installBrowserGlobals({ animationFrame: true });
  vi.spyOn(preview, "CharacterPreview").mockImplementation(({ label }) => (
    <figure aria-label={label} />
  ));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

// The outfit names no item types, so the label comes from the tried item alone.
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
