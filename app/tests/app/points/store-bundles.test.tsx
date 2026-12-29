import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import * as client from "@/app/_trpc/client";
import * as preview from "@/layout/CharacterPreview";
import * as UserSearchSelect from "@/layout/UserSearchSelect";
import { resolveSpriteAppearance } from "@/libs/characterSprites/appearance";
import { StoreBundles } from "@/screens/points/StoreBundles";
import * as checkout from "@/screens/points/StoreCheckout";
import * as UserContext from "@/utils/UserContext";
import {
  flushRadixFocus,
  installBrowserGlobals,
  restoreBrowserGlobals,
} from "../../setup/browserGlobals";

let purchaseCount: number;
const invalidateBundles = vi.fn();
const rewards = [
  {
    id: "hat",
    name: "Hood",
    itemType: "COSMETIC",
    slot: "HEAD",
    characterProfile: "hood",
  },
  { id: "food", name: "Meal", itemType: "MEAL", slot: "NONE", characterProfile: null },
  {
    id: "boots",
    name: "Boots",
    itemType: "ARMOR",
    slot: "FEET",
    characterProfile: "AUTO",
  },
];

beforeEach(() => {
  installBrowserGlobals();
  purchaseCount = 0;
  invalidateBundles.mockClear();
  Object.assign(vi.spyOn(client, "api" as never), {
    useUtils: () => ({
      paypal: { getStoreBundles: { invalidate: invalidateBundles } },
    }),
    cosmetic: {
      getPreviewOutfit: {
        useQuery: () => ({ data: { items: [], cosmeticSlots: [] } }),
      },
    },
    paypal: {
      getStoreBundles: {
        useQuery: () => ({
          data: {
            bundles: [
              {
                id: "supplies",
                name: "Journey supplies",
                description: "Guaranteed contents.",
                priceCents: 100,
                isActive: true,
                purchaseLimit: 1,
                purchaseCount,
                contents: {
                  reputationPoints: 0,
                  money: 500,
                  items: rewards.map(({ id }) => ({ id, quantity: 1 })),
                },
              },
            ],
            items: rewards,
          },
          isPending: false,
          isError: false,
          refetch: vi.fn(),
        }),
      },
      saveStoreBundle: {
        useMutation: (options: {
          onSuccess: (result: { success: boolean; message: string }) => Promise<void>;
        }) => ({
          mutate: () => options.onSuccess({ success: true, message: "Bundle saved" }),
          isPending: false,
        }),
      },
    },
  });
  vi.spyOn(UserContext, "useRequiredUserData").mockReturnValue({
    data: { userId: "buyer", role: "CONTENT-ADMIN" },
  } as never);
  vi.spyOn(UserSearchSelect, "default").mockImplementation(() => (
    <input aria-label="Recipient" />
  ));
  vi.spyOn(checkout, "StoreCheckout").mockImplementation(() => <p>Checkout</p>);
});

afterEach(async () => {
  cleanup();
  await flushRadixFocus();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

it.each(["Escape", "Close"])(
  "returns focus to the bundle after delivery disables its opener (%s)",
  async (dismiss) => {
    const view = render(<StoreBundles />);
    const opener = view.getByRole("button", { name: "Select bundle" });
    const card = opener.closest("[tabindex='-1']");
    act(() => opener.focus());
    fireEvent.click(opener);
    const modal = await view.findByRole("dialog", {
      name: "Purchase Journey supplies",
    });
    purchaseCount = 1;
    view.rerender(<StoreBundles />);
    expect(opener.hasAttribute("disabled")).toBe(true);
    if (dismiss === "Escape") fireEvent.keyDown(modal, { key: "Escape" });
    else fireEvent.click(within(modal).getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(card));
    expect(card?.textContent).toContain("Journey supplies");
    expect(card?.textContent).toContain("1 received");
  },
);

it.each(["Escape", "Close"])(
  "returns focus to the enabled selection button on ordinary dismissal (%s)",
  async (dismiss) => {
    const view = render(<StoreBundles />);
    const opener = view.getByRole("button", { name: "Select bundle" });
    act(() => opener.focus());
    fireEvent.click(opener);
    const modal = await view.findByRole("dialog", {
      name: "Purchase Journey supplies",
    });
    if (dismiss === "Escape") fireEvent.keyDown(modal, { key: "Escape" });
    else fireEvent.click(within(modal).getAllByRole("button", { name: "Close" })[0]!);
    await waitFor(() => expect(view.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  },
);

it("invalidates both staff and player catalogs after saving a bundle", async () => {
  const view = render(<StoreBundles />);
  fireEvent.click(view.getByRole("button", { name: "Edit" }));
  fireEvent.click(view.getByRole("button", { name: "Save bundle" }));
  await view.findByText("Bundle saved");
  expect(invalidateBundles).toHaveBeenCalledWith();
});

it("closes the bundle editor across a round trip through player view", () => {
  const data = { userId: "buyer", role: "CONTENT-ADMIN", playsAsPlayer: false };
  vi.spyOn(UserContext, "useRequiredUserData").mockReturnValue({ data } as never);
  const view = render(<StoreBundles />);
  fireEvent.click(view.getByRole("button", { name: "Edit" }));
  expect(view.getByRole("dialog", { name: "Edit bundle" })).toBeTruthy();
  for (const playsAsPlayer of [true, false]) {
    data.playsAsPlayer = playsAsPlayer;
    view.rerender(<StoreBundles />);
    expect(view.queryByRole("dialog")).toBeNull();
    expect(!!view.queryByRole("button", { name: "Edit" })).toBe(!playsAsPlayer);
  }
});

it.each(["Create bundle", "Edit"])(
  "associates the limit instructions with the field in %s",
  async (action) => {
    const view = render(<StoreBundles />);
    const opener = view.getByRole("button", { name: action });
    act(() => opener.focus());
    fireEvent.click(opener);
    const modal = await view.findByRole("dialog");
    const limit = within(modal).getByRole("spinbutton", {
      name: "Purchase limit per account",
    });
    const help = document.getElementById(limit.getAttribute("aria-describedby")!);
    expect(help?.textContent).toBe(
      "0 means unlimited. 1 allows one lifetime bundle per recipient account, including gifts received.",
    );
    fireEvent.keyDown(limit, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(opener));
  },
);

it("keeps gifting available after the account has received its limited bundle", async () => {
  purchaseCount = 1;
  const view = render(<StoreBundles />);
  expect(
    view
      .getByRole("button", { name: "Purchase limit reached" })
      .hasAttribute("disabled"),
  ).toBe(true);
  const gift = view.getByRole("button", { name: "Gift bundle" });
  expect(gift.hasAttribute("disabled")).toBe(false);
  fireEvent.click(gift);
  const dialog = await view.findByRole("dialog", { name: "Gift Journey supplies" });
  expect(within(dialog).getByRole("textbox", { name: "Recipient" })).toBeTruthy();
  expect(within(dialog).getByText("Checkout")).toBeTruthy();
});

it("previews only visible bundle designs even with nothing equipped, without starting checkout", () => {
  const renderPreview = vi
    .spyOn(preview, "CharacterPreview")
    .mockImplementation(({ label }) => <span>{label}</span>);
  const view = render(<StoreBundles />);
  expect(view.getAllByRole("button", { name: /Try on/ })).toHaveLength(1);
  fireEvent.click(view.getByRole("button", { name: "Try on Hood" }));
  const appearance = resolveSpriteAppearance(renderPreview.mock.calls[0]![0].user);
  expect(appearance.layers).toContainEqual(
    expect.objectContaining({ slot: "HEAD", profile: "hood" }),
  );
  expect(view.queryByText("Checkout")).toBeNull();
});
