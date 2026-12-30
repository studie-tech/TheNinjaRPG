import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { RouterOutputs } from "@/app/_trpc/client";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as spriteWardrobe from "@/hooks/useSpriteWardrobe";
import * as contentImage from "@/layout/ContentImage";
import * as image from "@/layout/Image";
import * as look from "@/layout/items/CosmeticWorkspace";
import { SHEET_HEAD } from "@/layout/items/controls";
import * as toast from "@/libs/toast";
import { defaultSpriteWardrobe } from "@/validators/spriteWardrobe";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../../setup/browserGlobals";
import { mockCosmetics } from "../../setup/cosmetics";
import { deferred } from "../../setup/deferred";
import { withItemSlots } from "../../setup/itemSlots";

const { autoCosmetics, LookExtras, planLookActions } = look;
const carriedOf = (props: { user: { items: UserItemWithRelations[] } }) =>
  props.user.items;
const CosmeticCard = withItemSlots(look.CosmeticCard, carriedOf);
const CosmeticCollection = withItemSlots(look.CosmeticCollection, carriedOf);
const CosmeticSlotPicker = withItemSlots(look.CosmeticSlotPicker, carriedOf);
const LookActions = withItemSlots(look.LookActions, carriedOf);
const LookSlotMenu = withItemSlots(look.LookSlotMenu, () => []);

type Wardrobe = RouterOutputs["cosmetic"]["get"];
type Wearer = Parameters<typeof CosmeticSlotPicker>[0]["user"];

const helmet = {
  id: "helmet",
  name: "Helmet",
  slot: "HEAD",
  itemType: "ARMOR",
  image: "/helmet.webp",
  variants: [
    { id: "gold", name: "Gold helmet", image: "/gold.webp" },
    { id: "locked", name: "Locked helmet", image: "/locked.webp" },
  ],
} as Wardrobe["owned"][number]["item"];

const savedHelmet = {
  userId: "viewer",
  slot: "HEAD",
  itemId: "helmet",
  variantId: null,
  item: helmet,
  variant: null,
} as Wardrobe["slots"][number];

let state: ReturnType<typeof mockCosmetics>;
let baseWardrobe: {
  wardrobe: typeof defaultSpriteWardrobe;
  save: { mutate: ReturnType<typeof vi.fn>; isPending: boolean };
  error: string | null;
};

beforeEach(() => {
  installBrowserGlobals();
  state = mockCosmetics();
  baseWardrobe = {
    wardrobe: structuredClone(defaultSpriteWardrobe),
    save: { mutate: vi.fn(), isPending: false },
    error: null,
  };
  vi.spyOn(spriteWardrobe, "useSpriteWardrobe").mockReturnValue(
    baseWardrobe as unknown as ReturnType<typeof spriteWardrobe.useSpriteWardrobe>,
  );
  state.wardrobe.data = {
    owned: [{ item: helmet }],
    slots: [],
    unlocks: [{ variantId: "gold" }],
  } as unknown as Wardrobe;
  vi.spyOn(contentImage, "default").mockImplementation(() => <span />);
  // biome-ignore lint/performance/noImgElement: isolated silhouette fixture
  vi.spyOn(image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreBrowserGlobals();
});

const wearer = (items: UserItemWithRelations[] = []) => ({ items }) as Wearer;

const hood = {
  id: "hood",
  equipped: "HEAD",
  quantity: 1,
  item: { id: "hood-item", name: "Ranger Hood", rarity: "RARE", image: null },
} as unknown as UserItemWithRelations;

it("lists a slot's gear first, then each owned cosmetic and only unlocked variants", async () => {
  render(<CosmeticSlotPicker slot="HEAD" user={wearer([hood])} onClose={vi.fn()} />);
  const look = within(screen.getByRole("region", { name: "Look: Head" }));
  expect(look.getByText("Ranger Hood")).toBeDefined();
  expect(look.queryByText("Locked helmet")).toBeNull();
  // Nothing is shown over the gear yet, so there is nothing to put back.
  expect(
    (look.getByRole("button", { name: "Show gear" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  const shows = look.getAllByRole("button", { name: "Show" });
  await act(async () => {
    fireEvent.click(shows[1]!);
  });
  expect(state.select.mutateAsync).toHaveBeenLastCalledWith({
    slot: "HEAD",
    itemId: "helmet",
    variantId: "gold",
  });
  await act(async () => {
    fireEvent.click(shows[0]!);
  });
  expect(state.select.mutateAsync).toHaveBeenLastCalledWith({
    slot: "HEAD",
    itemId: "helmet",
    variantId: null,
  });
});

it("marks the shown cosmetic and puts the gear back with Show gear", async () => {
  state.wardrobe.data!.slots = [savedHelmet];
  const view = render(
    <CosmeticSlotPicker slot="HEAD" user={wearer([hood])} onClose={vi.fn()} />,
  );
  const shown = screen.getByRole("button", { name: "Shown" }) as HTMLButtonElement;
  expect(shown.disabled).toBe(true);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Show gear" }));
  });
  expect(state.select.mutateAsync).toHaveBeenLastCalledWith({
    slot: "HEAD",
    itemId: null,
  });
  state.select.isPending = true;
  view.rerender(
    <CosmeticSlotPicker slot="HEAD" user={wearer([hood])} onClose={vi.fn()} />,
  );
  expect(
    (screen.getByRole("button", { name: "Show gear" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(
    screen.getByRole("region", { name: "Look: Head" }).getAttribute("aria-busy"),
  ).toBe("true");
});

it("explains how to make a cosmetic when the collection is empty", () => {
  state.wardrobe.data!.owned = [];
  render(<CosmeticCollection user={wearer([hood])} onOpen={vi.fn()} />);
  expect(screen.getByText("No cosmetics yet")).toBeDefined();
  expect(screen.getByText(/Make Cosmetic.*consumes one copy/i)).toBeDefined();
  expect(screen.getByText(/stats come from the gear you wear/i)).toBeDefined();
});

it("lists only slots with cosmetics and shares the backpack's search and filter", () => {
  render(
    <CosmeticCollection
      user={wearer([hood])}
      title={<h2>Cosmetics</h2>}
      onOpen={vi.fn()}
    />,
  );
  const names = () =>
    within(screen.getByRole("list", { name: "Cosmetics" }))
      .queryAllByRole("button")
      .map((tile) => tile.getAttribute("aria-label"));
  const all = names();
  expect(all.length).toBeGreaterThan(1);
  // Everything fits one slot, so there is nothing to choose between.
  expect(screen.queryByRole("navigation", { name: "Cosmetic slots" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.change(screen.getByLabelText("Search cosmetics"), {
    target: { value: "gold" },
  });
  expect(names().length).toBeLessThan(all.length);
  fireEvent.click(screen.getByRole("button", { name: "Close search" }));
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  const filter = within(screen.getByRole("dialog", { name: "Filter and sort" }));
  expect(filter.getByRole("button", { name: "Slot" })).toBeDefined();
  expect(
    filter.getByRole("button", { name: `Show ${all.length} cosmetics` }),
  ).toBeDefined();
  expect(screen.queryByRole("button", { name: "Select" })).toBeNull();
});

it("restarts the cosmetics list for search and sorting but keeps its place on wardrobe updates", () => {
  const collection = () => (
    <CosmeticCollection user={wearer([hood])} onOpen={vi.fn()} />
  );
  const view = render(collection());
  const scroller = screen.getByRole("list", { name: "Cosmetics" }).parentElement!;
  scroller.scrollTop = 700;
  state.wardrobe.data!.slots = [savedHelmet];
  view.rerender(collection());
  expect(scroller.scrollTop).toBe(700);
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.change(screen.getByLabelText("Search cosmetics"), {
    target: { value: "gold" },
  });
  expect(scroller.scrollTop).toBe(0);
  fireEvent.click(screen.getByRole("button", { name: "Close search" }));
  scroller.scrollTop = 200;
  fireEvent.click(screen.getByRole("button", { name: "Filter and sort" }));
  const filter = within(screen.getByRole("dialog", { name: "Filter and sort" }));
  fireEvent.click(filter.getByRole("button", { name: "Name" }));
  expect(scroller.scrollTop).toBe(0);
});

it("hands the focus of a removed filter to the Filter tool", () => {
  state.wardrobe.data = {
    owned: [{ item: { ...helmet, rarity: "EPIC" } }],
    slots: [],
    unlocks: [],
  } as unknown as Wardrobe;
  render(<CosmeticCollection user={wearer([hood])} onOpen={vi.fn()} />);
  const tool = screen.getByRole("button", { name: /^Filter and sort/ });
  fireEvent.click(tool);
  const filter = within(screen.getByRole("dialog", { name: "Filter and sort" }));
  fireEvent.click(filter.getByRole("button", { name: "Epic, 1" }));
  fireEvent.click(filter.getByRole("button", { name: /^Show \d/ }));
  const chip = screen.getByRole("button", { name: /^Remove filter/ });
  act(() => chip.focus());
  fireEvent.click(chip);
  expect(document.activeElement === tool).toBe(true);
});

it("offers a retry when the wardrobe cannot load", () => {
  state.wardrobe.data = undefined as unknown as Wardrobe;
  render(<CosmeticCollection user={wearer([hood])} onOpen={vi.fn()} />);
  expect(screen.getByRole("alert").textContent).toContain("Could not load cosmetics.");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(state.wardrobe.refetch).toHaveBeenCalledTimes(1);
});

it("says in a slot's list that the wardrobe cannot load, with a retry", () => {
  state.wardrobe.data = undefined as unknown as Wardrobe;
  render(<CosmeticSlotPicker slot="HEAD" user={wearer([hood])} onClose={vi.fn()} />);
  expect(screen.getByRole("alert").textContent).toContain("Could not load cosmetics.");
  expect(screen.queryByText(/^No cosmetics for this slot yet/)).toBeNull();
  // What the slot shows is unknown too.
  expect(screen.queryByRole("list")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  expect(state.wardrobe.refetch).toHaveBeenCalledTimes(1);
});

it("keeps the focus in the panel when Retry leaves for the loader", () => {
  Object.assign(state.wardrobe, { data: undefined });
  const view = render(
    <CosmeticSlotPicker slot="HEAD" user={wearer()} onClose={vi.fn()} />,
  );
  const retry = screen.getByRole("button", { name: "Retry" });
  act(() => retry.focus());
  fireEvent.click(retry);
  state.wardrobe.isPending = true;
  view.rerender(<CosmeticSlotPicker slot="HEAD" user={wearer()} onClose={vi.fn()} />);
  expect(screen.queryByRole("button", { name: "Retry" })).toBeNull();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Look: Head");
});

it("updates base accessories independently and shows pending saves and rejection messages", () => {
  baseWardrobe.wardrobe.accessories.glasses = true;
  const view = render(<LookExtras />);
  fireEvent.click(screen.getByRole("switch", { name: "Eye wrap" }));
  expect(baseWardrobe.save.mutate).toHaveBeenLastCalledWith({
    accessories: { ...baseWardrobe.wardrobe.accessories, eyeWrap: true },
  });
  expect(state.select.mutateAsync).not.toHaveBeenCalled();
  baseWardrobe.save.isPending = true;
  view.rerender(<LookExtras />);
  expect(screen.getByRole("status").textContent).toBe("Saving accessories…");
  expect(
    (screen.getByRole("switch", { name: "Eye wrap" }) as HTMLButtonElement).disabled,
  ).toBe(true);
  baseWardrobe.save.isPending = false;
  baseWardrobe.error = "Wardrobe changed. Try again.";
  view.rerender(<LookExtras />);
  expect(screen.getByRole("alert").textContent).toBe(baseWardrobe.error);
});

it("toggles a cosmetic from its tile, shown or not, without opening its card", async () => {
  const onOpen = vi.fn();
  const mutateAsync = vi.fn(async () => ({ success: true }));
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  const view = render(<CosmeticCollection user={wearer([hood])} onOpen={onOpen} />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Gold helmet, Head" }));
  });
  expect(mutateAsync).toHaveBeenLastCalledWith({
    slot: "HEAD",
    itemId: "helmet",
    variantId: "gold",
  });
  state.wardrobe.data!.slots = [savedHelmet];
  view.rerender(<CosmeticCollection user={wearer([hood])} onOpen={onOpen} />);
  const shown = screen.getByRole("button", { name: "Helmet, Head" });
  expect(shown.getAttribute("aria-pressed")).toBe("true");
  await act(async () => {
    fireEvent.click(shown);
  });
  expect(mutateAsync).toHaveBeenLastCalledWith({ slot: "HEAD", itemId: null });
  expect(onOpen).not.toHaveBeenCalled();
});

it("reports a refused toggle in a toast", async () => {
  const mutateAsync = vi.fn(async () => ({ success: false, message: "Not yours" }));
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  const toastSpy = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  render(<CosmeticCollection user={wearer([hood])} onOpen={vi.fn()} />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Helmet, Head" }));
  });
  expect(toastSpy).toHaveBeenCalledWith(
    expect.objectContaining({ success: false, message: "Not yours" }),
  );
});

it("offers show, stop showing and inspect in a cosmetic tile's menu", async () => {
  const onOpen = vi.fn();
  const mutateAsync = vi.fn(async () => ({ success: true }));
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  render(<CosmeticCollection user={wearer([hood])} onOpen={onOpen} />);
  act(() => {
    fireEvent.contextMenu(screen.getByRole("button", { name: "Helmet, Head" }), {
      clientX: 10,
      clientY: 10,
    });
  });
  expect(
    screen.getAllByRole("menuitem").map((entry) => entry.textContent?.trim()),
  ).toEqual(["Show on Head", "Inspect"]);
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Inspect" }));
  });
  await waitFor(() => expect(onOpen).toHaveBeenCalledTimes(1));
  const [itemId, variantId, trigger] = onOpen.mock.calls[0]!;
  expect([itemId, variantId]).toEqual(["helmet", null]);
  expect(trigger === screen.getByRole("button", { name: "Helmet, Head" })).toBe(true);
});

/** The row of a close button, which a phone's sheet keeps at its top edge. */
const expectSheetHead = (closeName: string) => {
  const head = screen.getByRole("button", { name: closeName }).parentElement;
  for (const name of SHEET_HEAD.split(" ")) expect(head?.className).toContain(name);
};

it("keeps the head of a slot's list at the top of its sheet", () => {
  render(<CosmeticSlotPicker user={wearer([hood])} slot="HEAD" onClose={vi.fn()} />);
  expectSheetHead("Close look");
});

it("shows a cosmetic's card read-only, with where it is shown", () => {
  const view = render(
    <CosmeticCard
      user={wearer([hood])}
      itemId="helmet"
      variantId="gold"
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText("Not shown")).toBeDefined();
  expect(screen.queryByRole("button", { name: /Show on/ })).toBeNull();
  state.wardrobe.data!.slots = [savedHelmet];
  view.rerender(
    <CosmeticCard
      user={wearer([hood])}
      itemId="helmet"
      variantId={null}
      onClose={vi.fn()}
    />,
  );
  expect(screen.getByText("Shown on Head")).toBeDefined();
  expectSheetHead("Close cosmetic");
});

it("offers choose cosmetic and show gear in a doll slot's menu", async () => {
  const onChoose = vi.fn();
  const mutateAsync = vi.fn(async () => ({ success: true }));
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  state.wardrobe.data!.slots = [savedHelmet];
  render(
    <LookSlotMenu slot="HEAD" onChoose={onChoose}>
      <button type="button">Head slot</button>
    </LookSlotMenu>,
  );
  const open = () =>
    act(() => {
      fireEvent.contextMenu(screen.getByRole("button", { name: "Head slot" }), {
        clientX: 10,
        clientY: 10,
      });
    });
  open();
  expect(
    screen.getAllByRole("menuitem").map((entry) => entry.textContent?.trim()),
  ).toEqual(["Choose cosmetic…", "Show gear"]);
  await act(async () => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Show gear" }));
  });
  expect(mutateAsync).toHaveBeenCalledWith({ slot: "HEAD", itemId: null });
  open();
  act(() => {
    fireEvent.click(screen.getByRole("menuitem", { name: "Choose cosmetic…" }));
  });
  await waitFor(() => expect(onChoose).toHaveBeenCalledWith("HEAD", expect.anything()));
});

it("keeps Look actions focusable with a reason when they have nothing to do", () => {
  state.wardrobe.data!.slots = [savedHelmet];
  expect(planLookActions(state.wardrobe.data, false)).toMatchObject({
    autoReason: "Every slot you own a cosmetic for already shows one",
    removeReason: null,
  });
  expect(
    planLookActions(
      { owned: [], slots: [], unlocks: [] } as unknown as Wardrobe,
      false,
    ),
  ).toMatchObject({
    autoReason: "You own no cosmetics yet: make one from a gear card",
    removeReason: "No cosmetic is shown: every slot shows your gear",
  });
  // Without the wardrobe: still on its way, or failed.
  const loading = "Loading your cosmetics";
  expect(planLookActions(undefined, true)).toMatchObject({
    autoReason: loading,
    removeReason: loading,
  });
  const failed = "Your cosmetics could not be loaded";
  expect(planLookActions(undefined, false)).toMatchObject({
    autoReason: failed,
    removeReason: failed,
  });
  const mutateAsync = vi.fn();
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  render(<LookActions user={wearer([hood])} />);
  const auto = screen.getByRole("button", { name: "Auto equip cosmetics" });
  expect(auto.getAttribute("aria-disabled")).toBe("true");
  fireEvent.click(auto);
  expect(mutateAsync).not.toHaveBeenCalled();
});

it.each([
  [true, "Loading your cosmetics"],
  [false, "Your cosmetics could not be loaded"],
])(
  "gives the Look actions' reason without the wardrobe, loading %p",
  async (isPending, reason) => {
    Object.assign(state.wardrobe, { data: undefined, isPending });
    render(<LookActions user={wearer([hood])} />);
    act(() => screen.getByRole("button", { name: "Auto equip cosmetics" }).focus());
    expect((await screen.findByRole("tooltip")).textContent).toBe(reason);
  },
);

it("removes cosmetics one step at a time and refreshes the wardrobe on refusal", async () => {
  const chest = { ...savedHelmet, slot: "CHEST" } as Wardrobe["slots"][number];
  const legs = { ...savedHelmet, slot: "LEGS" } as Wardrobe["slots"][number];
  state.wardrobe.data!.slots = [savedHelmet, chest, legs];
  const order: string[] = [];
  const mutateAsync = vi.fn(async (input: { slot: string }) => {
    order.push(`start ${input.slot}`);
    await Promise.resolve();
    order.push(`end ${input.slot}`);
    return input.slot === "LEGS" ? { success: false } : { success: true };
  });
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  const toastSpy = vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  render(<LookActions user={wearer([hood])} />);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Remove all cosmetics" }));
  });
  // Each step waits for the one before; the first refusal stops the rest.
  expect(order).toEqual([
    "start HEAD",
    "end HEAD",
    "start CHEST",
    "end CHEST",
    "start LEGS",
    "end LEGS",
  ]);
  expect(state.refreshWardrobe).toHaveBeenCalledTimes(1);
  // The undo bar reports completed changes.
  expect(toastSpy).not.toHaveBeenCalled();
});

it("fills each slot that shows its gear with an owned cosmetic, rarest first", () => {
  const hood = { ...helmet, id: "hood", name: "Hood", rarity: "COMMON", variants: [] };
  const crown = { ...helmet, id: "crown", name: "Crown", rarity: "EPIC", variants: [] };
  const fills = autoCosmetics({
    owned: [{ item: hood }, { item: crown }],
    slots: [],
    unlocks: [],
  } as unknown as Wardrobe);
  expect(fills.map((fill) => [fill.slot, fill.itemId])).toEqual([["HEAD", "crown"]]);
  // A slot that already shows a cosmetic keeps it.
  expect(
    autoCosmetics({
      owned: [{ item: hood }],
      slots: [savedHelmet],
      unlocks: [],
    } as unknown as Wardrobe),
  ).toEqual([]);
});

const crown = {
  ...helmet,
  id: "crown",
  name: "Crown",
  variants: [],
} as Wardrobe["owned"][number]["item"];

const goldHelmet = {
  ...savedHelmet,
  variantId: "gold",
  variant: { id: "gold", name: "Gold helmet" },
} as Wardrobe["slots"][number];

type Save = { slot: string; itemId: string | null; variantId?: string | null };

/** Saves that change the wardrobe the way the cosmetics hook does on success. */
const saveForReal = (refuse: (input: Save) => string | null = () => null) => {
  state.wardrobe.data!.owned = [{ item: helmet }, { item: crown }] as Wardrobe["owned"];
  const apply = (input: Save) => {
    const message = refuse(input);
    if (message) return { success: false, message };
    const data = state.wardrobe.data!;
    const item = data.owned.find((entry) => entry.item.id === input.itemId)?.item;
    state.wardrobe.data = {
      ...data,
      slots: [
        ...data.slots.filter((entry) => entry.slot !== input.slot),
        ...(item
          ? [
              {
                ...savedHelmet,
                slot: input.slot,
                itemId: item.id,
                variantId: input.variantId ?? null,
                item,
                variant:
                  item.variants.find((entry) => entry.id === input.variantId) ?? null,
              } as Wardrobe["slots"][number],
            ]
          : []),
      ],
    };
    return { success: true, message: "OK" };
  };
  const mutateAsync = vi.fn(async (input: Save) => apply(input));
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  return mutateAsync;
};

/** The Look page's parts around the bar, as the workspace places them. */
const renderLook = (picker = false) => {
  const page = (isPickerOpen: boolean) => (
    <div data-items-page>
      <section aria-label="Equipped">
        <LookActions user={wearer([hood])} />
      </section>
      <LookSlotMenu slot="HEAD" onChoose={vi.fn()}>
        <button type="button">Head slot</button>
      </LookSlotMenu>
      <section aria-label="Cosmetics panel">
        <CosmeticCollection user={wearer([hood])} onOpen={vi.fn()} />
        {isPickerOpen && (
          <CosmeticSlotPicker slot="HEAD" user={wearer([hood])} onClose={vi.fn()} />
        )}
      </section>
    </div>
  );
  const view = render(page(picker));
  return { ...view, update: (open = picker) => view.rerender(page(open)) };
};

/** Clicks and lets the saves and the wardrobe's new state arrive. */
const press = async (view: { update: () => void }, target: HTMLElement) => {
  await act(async () => {
    fireEvent.click(target);
  });
  view.update();
};

const tile = (name: string) => screen.getByRole("button", { name: `${name}, Head` });
const undoButton = () => screen.getByRole("button", { name: "Undo" });
const barText = () =>
  screen
    .getAllByRole("status")
    .map((entry) => entry.textContent)
    .join("");
const headLook = () => {
  const shown = state.wardrobe.data!.slots.find((entry) => entry.slot === "HEAD");
  return shown ? [shown.itemId, shown.variantId] : null;
};

it("undoes showing a cosmetic on a slot that showed its gear, once", async () => {
  const save = saveForReal();
  const view = renderLook();
  expect(barText()).toBe("");
  await press(view, tile("Helmet"));
  expect(barText()).toBe("Helmet shown on HeadUndo");
  await press(view, undoButton());
  expect(save).toHaveBeenLastCalledWith({ slot: "HEAD", itemId: null });
  expect(headLook()).toBeNull();
  expect(barText()).toBe("Change undone");
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
});

it("undoes replacing a cosmetic, bringing its variant back", async () => {
  const save = saveForReal();
  state.wardrobe.data!.slots = [goldHelmet];
  const view = renderLook();
  await press(view, tile("Crown"));
  expect(barText()).toContain("Crown shown on Head");
  expect(headLook()).toEqual(["crown", null]);
  await press(view, undoButton());
  expect(save).toHaveBeenLastCalledWith({
    slot: "HEAD",
    itemId: "helmet",
    variantId: "gold",
  });
  expect(headLook()).toEqual(["helmet", "gold"]);
});

it("undoes changing a cosmetic's variant and removing it from a tile", async () => {
  saveForReal();
  state.wardrobe.data!.slots = [savedHelmet];
  const view = renderLook();
  await press(view, tile("Gold helmet"));
  expect(barText()).toContain("Gold helmet shown on Head");
  await press(view, undoButton());
  expect(headLook()).toEqual(["helmet", null]);
  await press(view, tile("Helmet"));
  expect(barText()).toContain("Helmet removed from Head");
  expect(headLook()).toBeNull();
  await press(view, undoButton());
  expect(headLook()).toEqual(["helmet", null]);
});

it("undoes Show gear from a slot's menu", async () => {
  saveForReal();
  state.wardrobe.data!.slots = [goldHelmet];
  const view = renderLook();
  act(() => {
    fireEvent.contextMenu(screen.getByRole("button", { name: "Head slot" }), {
      clientX: 10,
      clientY: 10,
    });
  });
  await press(view, screen.getByRole("menuitem", { name: "Show gear" }));
  expect(barText()).toContain("Gold helmet removed from Head");
  await press(view, undoButton());
  expect(headLook()).toEqual(["helmet", "gold"]);
});

it("shows the bar in an open slot list, then in the panel once the list closes", async () => {
  saveForReal();
  const view = renderLook(true);
  const list = () => within(screen.getByRole("region", { name: "Look: Head" }));
  await press(view, list().getAllByRole("button", { name: "Show" })[1]!);
  expect(list().getByRole("status").textContent).toBe("Gold helmet shown on HeadUndo");
  expect(screen.getAllByRole("button", { name: "Undo" })).toHaveLength(1);
  view.update(false);
  await press({ update: () => view.update(false) }, undoButton());
  expect(headLook()).toBeNull();
});

it("replaces the bar with a newer change and undoes only that one", async () => {
  saveForReal();
  const view = renderLook();
  await press(view, tile("Helmet"));
  await press(view, tile("Crown"));
  expect(barText()).toBe("Crown shown on HeadUndo");
  await press(view, undoButton());
  expect(headLook()).toEqual(["helmet", null]);
});

it("keeps other changes out while an undo saves, and says when it fails", async () => {
  saveForReal();
  const view = renderLook();
  await press(view, tile("Helmet"));
  let answer = (_result: { success: boolean; message: string }) => {};
  const slow = vi.fn(
    () =>
      new Promise<{ success: boolean; message: string }>((resolve) => {
        answer = resolve;
      }),
  );
  (state.select as unknown as { mutateAsync: typeof slow }).mutateAsync = slow;
  view.update();
  await press(view, undoButton());
  const saving = screen.getByRole("button", { name: "Undoing…" });
  expect(saving.getAttribute("aria-disabled")).toBe("true");
  await press(view, saving);
  await press(view, tile("Crown"));
  expect(slow).toHaveBeenCalledTimes(1);
  await act(async () => answer({ success: false, message: "You are in battle" }));
  expect(barText()).toBe("Could not undo this: You are in battle");
  expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
  expect(headLook()).toEqual(["helmet", null]);
});

it("offers no undo for a refused change", async () => {
  vi.spyOn(toast, "showMutationToast").mockImplementation(() => {});
  saveForReal(() => "Not yours");
  const view = renderLook();
  await press(view, tile("Helmet"));
  expect(barText()).toBe("");
});

it("shows a refused Remove all beside the actions and offers undo only for changes", async () => {
  let refused = "HEAD";
  const save = saveForReal(({ slot }) => {
    const message = slot === refused ? "You are in battle" : null;
    Object.assign(state, { error: message });
    return message;
  });
  const chest = { ...savedHelmet, slot: "CHEST" } as Wardrobe["slots"][number];
  state.wardrobe.data!.slots = [savedHelmet, chest];
  const view = renderLook();
  const actions = within(screen.getByRole("region", { name: "Equipped" }));
  const remove = actions.getByRole("button", { name: "Remove all cosmetics" });
  await press(view, remove);
  expect(save).toHaveBeenCalledTimes(1);
  expect(actions.getByRole("alert").textContent).toBe("You are in battle");
  expect(barText()).toBe("");
  expect(remove.getAttribute("aria-disabled")).toBe("false");

  refused = "CHEST";
  await press(view, remove);
  expect(actions.getByRole("alert").textContent).toBe("You are in battle");
  expect(barText()).toBe("Cosmetics removed from HeadUndo");

  refused = "";
  await press(view, remove);
  expect(actions.queryByRole("alert")).toBeNull();
  expect(barText()).toBe("Cosmetics removed from ChestUndo");
});

it("undoes Remove all with one save per slot, and says when only some came back", async () => {
  let refused = "";
  const save = saveForReal((input) => (input.slot === refused ? "Try later" : null));
  const chest = { ...goldHelmet, slot: "CHEST" } as Wardrobe["slots"][number];
  state.wardrobe.data!.slots = [savedHelmet, chest];
  const view = renderLook();
  const removeAll = () => screen.getByRole("button", { name: "Remove all cosmetics" });
  await press(view, removeAll());
  expect(barText()).toBe("Cosmetics removed from Head, ChestUndo");
  save.mockClear();
  await press(view, undoButton());
  expect(save.mock.calls.map(([input]) => input)).toEqual([
    { slot: "HEAD", itemId: "helmet", variantId: null },
    { slot: "CHEST", itemId: "helmet", variantId: "gold" },
  ]);
  expect(state.refreshWardrobe).not.toHaveBeenCalled();
  await press(view, removeAll());
  refused = "CHEST";
  await press(view, undoButton());
  expect(barText()).toBe("Could not undo everything: Try later");
  expect(state.refreshWardrobe).toHaveBeenCalledTimes(1);
});

it("keeps a multi-slot save together across Look controls and mode changes", async () => {
  const save = saveForReal();
  const coat = { ...crown, slot: "CHEST", id: "coat", name: "Coat" };
  const vest = { ...coat, id: "vest", name: "Vest" };
  state.wardrobe.data!.owned = [
    { item: helmet },
    { item: coat },
    { item: vest },
  ] as Wardrobe["owned"];
  const first = deferred();
  const delayed = vi.fn(async (input: Save) => {
    if (input.slot === "HEAD") await first.promise;
    return save(input);
  });
  Object.assign(state.select, { mutateAsync: delayed });
  const view = renderLook();
  await press(view, screen.getByRole("button", { name: "Auto equip cosmetics" }));
  await press(view, screen.getByRole("button", { name: "Vest, Chest" }));
  expect(delayed).toHaveBeenCalledTimes(1);
  view.unmount();
  const reopened = renderLook(true);
  await press(reopened, screen.getByRole("button", { name: "Auto equip cosmetics" }));
  const picker = within(screen.getByRole("region", { name: "Look: Head" }));
  expect(
    (picker.getAllByRole("button", { name: "Show" })[0] as HTMLButtonElement).disabled,
  ).toBe(true);
  expect(delayed).toHaveBeenCalledTimes(1);
  expect(barText()).toBe("");
  await act(async () => first.resolve());
  reopened.update(false);
  expect(delayed.mock.calls.map(([input]) => input.itemId)).toEqual(["helmet", "coat"]);
  await press({ update: () => reopened.update(false) }, undoButton());
  expect(state.wardrobe.data!.slots).toEqual([]);
});

it("undoes Auto equip cosmetics", async () => {
  saveForReal();
  const view = renderLook();
  await press(view, screen.getByRole("button", { name: "Auto equip cosmetics" }));
  expect(barText()).toBe("Cosmetics shown on HeadUndo");
  await press(view, undoButton());
  expect(headLook()).toBeNull();
});

it("takes the bar away after a while, but not under the pointer or focus", async () => {
  saveForReal();
  const view = renderLook();
  await press(view, tile("Helmet"));
  vi.useFakeTimers();
  try {
    const bar = screen.getByRole("group", { name: "Last change of look" });
    const wait = (ms: number) =>
      act(() => {
        vi.advanceTimersByTime(ms);
      });
    fireEvent.pointerEnter(bar);
    wait(20_000);
    act(() => undoButton().focus());
    fireEvent.pointerLeave(bar);
    wait(20_000);
    expect(barText()).toContain("Helmet shown on Head");
    act(() => undoButton().blur());
    wait(7000);
    expect(barText()).toContain("Helmet shown on Head");
    wait(1100);
    expect(barText()).toBe("");
  } finally {
    vi.useRealTimers();
  }
});

it("returns keyboard focus to the tile after an undo", async () => {
  saveForReal();
  const view = renderLook();
  tile("Helmet").focus();
  await press(view, tile("Helmet"));
  undoButton().focus();
  await press(view, undoButton());
  expect(document.activeElement).toBe(tile("Helmet"));
});

it("holds to the page itself on phones and forgets the change when Look closes", async () => {
  const restoreObserver = swapProperty(
    globalThis,
    "ResizeObserver",
    class {
      constructor(
        private readonly callback: (
          entries: { contentRect: { width: number } }[],
        ) => void,
      ) {}
      observe() {
        this.callback([{ contentRect: { width: 390 } }]);
      }
      unobserve() {}
      disconnect() {}
    },
  );
  try {
    saveForReal();
    const view = renderLook();
    await press(view, tile("Helmet"));
    const page = view.container.querySelector("[data-items-page]");
    expect(screen.getByRole("status").parentElement).toBe(page as HTMLElement);
    view.unmount();
    renderLook();
    expect(barText()).toBe("");
  } finally {
    cleanup();
    restoreObserver();
  }
});

const orb = {
  ...helmet,
  id: "orb",
  name: "Spirit Orb",
  slot: "KEYSTONE",
  itemType: "KEYSTONE",
  variants: [],
} as Wardrobe["owned"][number]["item"];
const bomb = { ...orb, id: "bomb", name: "Smoke Bomb", slot: "ITEM" } as typeof orb;
const inPouch = { ...hood, id: "pills", equipped: "ITEM_6" } as UserItemWithRelations;

const blade: typeof helmet = {
  ...helmet,
  id: "blade",
  name: "Blade",
  itemType: "WEAPON",
  slot: "HAND",
  rarity: "RARE",
  variants: [],
};

it("auto equips distinct hand cosmetics by name when rarity ties", () => {
  const axe = { ...blade, id: "axe", name: "Axe" };
  const data = state.wardrobe.data!;
  data.owned = [{ item: blade }, { item: axe }] as Wardrobe["owned"];
  expect(autoCosmetics(data)).toEqual([
    { slot: "HAND_1", itemId: "axe" },
    { slot: "HAND_2", itemId: "blade" },
  ]);
  expect(data.owned[0]?.item.id).toBe("blade");
});

it("shows and removes a cosmetic on the filtered hand independently of the other hand", async () => {
  state.wardrobe.data!.owned = [{ item: blade }] as Wardrobe["owned"];
  const first: typeof savedHelmet = {
    ...savedHelmet,
    slot: "HAND_1",
    itemId: blade.id,
    item: blade,
  };
  state.wardrobe.data!.slots = [first];
  const mutateAsync = vi.fn(async () => ({ success: true }));
  Object.assign(state.select, { mutateAsync });
  const user = wearer([
    { ...hood, id: "left", equipped: "HAND_1" },
    { ...hood, id: "right", equipped: "HAND_2" },
  ]);
  const collection = () => <CosmeticCollection user={user} onOpen={vi.fn()} />;
  const view = render(collection());
  expect(
    screen.getByRole("button", { name: "Blade, Hand 1", pressed: true }),
  ).toBeDefined();
  const scroller = screen.getByRole("list", { name: "Cosmetics" }).parentElement!;
  scroller.scrollTop = 500;
  fireEvent.click(screen.getByRole("button", { name: "Hand 2 cosmetics, 1" }));
  expect(scroller.scrollTop).toBe(0);
  const second = () => screen.getByRole("button", { name: "Blade, Hand 2" });
  expect(second().getAttribute("aria-pressed")).toBe("false");
  await act(async () => {
    fireEvent.click(second());
  });
  expect(mutateAsync).toHaveBeenLastCalledWith({
    slot: "HAND_2",
    itemId: "blade",
    variantId: null,
  });
  state.wardrobe.data!.slots = [first, { ...first, slot: "HAND_2" }];
  view.rerender(collection());
  expect(second().getAttribute("aria-pressed")).toBe("true");
  await act(async () => {
    fireEvent.click(second());
  });
  expect(mutateAsync).toHaveBeenLastCalledWith({ slot: "HAND_2", itemId: null });
});

it("lists keystone and pouch cosmetics in one group, to show and take off again", async () => {
  state.wardrobe.data!.owned = [
    { item: helmet },
    { item: orb },
    { item: bomb },
  ] as Wardrobe["owned"];
  const mutateAsync = vi.fn(async () => ({ success: true }));
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  const collection = () => (
    <CosmeticCollection user={wearer([hood, inPouch])} onOpen={vi.fn()} />
  );
  const view = render(collection());
  const kinds = within(screen.getByRole("navigation", { name: "Cosmetic slots" }));
  fireEvent.click(
    kinds.getByRole("button", { name: "Keystone and pouch cosmetics, 2" }),
  );
  const names = () =>
    within(screen.getByRole("list", { name: "Cosmetics" }))
      .getAllByRole("button")
      .map((entry) => entry.getAttribute("aria-label"));
  // A pouch cosmetic goes where gear is worn, so it has something to show over.
  expect(names()).toEqual(["Smoke Bomb, Pouch 5", "Spirit Orb, Keystone"]);
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Smoke Bomb, Pouch 5" }));
  });
  expect(mutateAsync).toHaveBeenLastCalledWith({
    slot: "ITEM_6",
    itemId: "bomb",
    variantId: null,
  });
  state.wardrobe.data!.slots = [
    { ...savedHelmet, slot: "ITEM_2", itemId: "bomb", item: bomb },
  ] as Wardrobe["slots"];
  view.rerender(collection());
  await act(async () => {
    fireEvent.click(
      screen.getByRole("button", {
        name: "Smoke Bomb, Pouch 2, saved, no gear in this slot",
      }),
    );
  });
  expect(mutateAsync).toHaveBeenLastCalledWith({ slot: "ITEM_2", itemId: null });
});

it("shows and stops showing a pouch cosmetic slot by slot from its tile's menu", async () => {
  state.wardrobe.data!.owned = [{ item: bomb }] as Wardrobe["owned"];
  state.wardrobe.data!.slots = [
    { ...savedHelmet, slot: "ITEM_2", itemId: "bomb", item: bomb },
  ] as Wardrobe["slots"];
  const mutateAsync = vi.fn(async () => ({ success: true }));
  (state.select as unknown as { mutateAsync: typeof mutateAsync }).mutateAsync =
    mutateAsync;
  render(<CosmeticCollection user={wearer([inPouch])} onOpen={vi.fn()} />);
  const choose = async (name: string) => {
    act(() => {
      fireEvent.contextMenu(screen.getByRole("button", { name: /^Smoke Bomb/ }), {
        clientX: 10,
        clientY: 10,
      });
    });
    const names = screen.getAllByRole("menuitem").map((entry) => entry.textContent);
    await act(async () => {
      fireEvent.click(screen.getByRole("menuitem", { name }));
    });
    return names;
  };
  expect(await choose("Show on Pouch 5")).toEqual([
    "Show on Accessory",
    "Show on Pouch 1",
    "Stop showing on Pouch 2",
    ...[3, 4, 5].map((index) => `Show on Pouch ${index}`),
    "Inspect",
  ]);
  expect(mutateAsync).toHaveBeenLastCalledWith({
    slot: "ITEM_6",
    itemId: "bomb",
    variantId: null,
  });
  await choose("Stop showing on Pouch 2");
  expect(mutateAsync).toHaveBeenLastCalledWith({ slot: "ITEM_2", itemId: null });
});

it("says a cosmetic is saved, not shown, while its slot has no gear", async () => {
  saveForReal();
  const bare = wearer();
  const page = () => (
    <div data-items-page>
      <LookActions user={bare} />
      <CosmeticCollection user={bare} onOpen={vi.fn()} />
      <CosmeticCard itemId="helmet" variantId={null} user={bare} onClose={vi.fn()} />
    </div>
  );
  const view = render(page());
  const update = () => view.rerender(page());
  await press({ update }, tile("Helmet"));
  expect(barText()).toBe("Helmet saved. Equip gear in the Head slot to show it.Undo");
  const saved = screen.getByRole("button", {
    name: "Helmet, Head, saved, no gear in this slot",
  });
  expect(saved.getAttribute("aria-pressed")).toBe("true");
  expect(within(saved).getByText("Saved")).toBeDefined();
  expect(
    screen.getByText("Saved for Head. Equip gear there to show it."),
  ).toBeDefined();
  await press({ update }, undoButton());
  await press({ update }, screen.getByRole("button", { name: "Auto equip cosmetics" }));
  expect(barText()).toBe("Cosmetics saved for Head: equip gear there to show themUndo");
});

it("avoids the old pouch number when saving an accessory on an empty slot", async () => {
  saveForReal();
  const amulet = { ...bomb, id: "amulet", name: "Amulet", itemType: "ACCESSORY" };
  state.wardrobe.data!.owned = [{ item: amulet }] as Wardrobe["owned"];
  const view = renderLook();
  fireEvent.contextMenu(screen.getByRole("button", { name: "Amulet, Accessory" }), {
    clientX: 10,
    clientY: 10,
  });
  await press(view, screen.getByRole("menuitem", { name: "Show on Pouch 2" }));
  expect(barText()).toBe("Amulet saved. Equip gear in that slot to show it.Undo");
});

it("names the place of an accessory's cosmetic on its card", () => {
  const amulet = { ...bomb, id: "amulet", name: "Amulet", itemType: "ACCESSORY" };
  state.wardrobe.data!.owned = [{ item: bomb }, { item: amulet }] as Wardrobe["owned"];
  for (const [itemId, place] of [
    ["bomb", "Battle pouch"],
    ["amulet", "Accessory"],
  ] as const) {
    render(
      <CosmeticCard
        itemId={itemId}
        variantId={null}
        user={wearer()}
        onClose={vi.fn()}
      />,
    );
    expect(screen.getByText(place)).toBeDefined();
    cleanup();
  }
});

it("puts a pouch cosmetic in the pouch and an accessory's in the accessory place", async () => {
  const amulet = { ...bomb, id: "amulet", name: "Amulet", itemType: "ACCESSORY" };
  const mutateAsync = saveForReal();
  state.wardrobe.data!.owned = [{ item: bomb }, { item: amulet }] as Wardrobe["owned"];
  const ring = {
    ...hood,
    id: "ring",
    equipped: "ITEM_4",
    item: { ...hood.item, itemType: "ACCESSORY", slot: "ITEM" },
  } as UserItemWithRelations;
  const user = wearer([ring]);
  const page = () => (
    <div data-items-page>
      <LookActions user={user} />
      <CosmeticCollection user={user} onOpen={vi.fn()} />
    </div>
  );
  const view = render(page());
  const update = () => view.rerender(page());
  // Only the accessory is worn, yet the bomb waits for a pouch place.
  await press({ update }, screen.getByRole("button", { name: "Smoke Bomb, Pouch 1" }));
  expect(mutateAsync).toHaveBeenLastCalledWith({
    slot: "ITEM_1",
    itemId: "bomb",
    variantId: null,
  });
  expect(barText()).toBe("Smoke Bomb saved. Equip gear in that slot to show it.Undo");
  await press({ update }, screen.getByRole("button", { name: "Amulet, Accessory" }));
  expect(barText()).toBe("Amulet shown on AccessoryUndo");
  await press({ update }, screen.getByRole("button", { name: "Remove all cosmetics" }));
  expect(barText()).toContain("Accessory");
  expect(barText()).toContain("Pouch 1");
});

it("marks the chosen cosmetic of a slot without gear as saved in its list", () => {
  state.wardrobe.data!.slots = [savedHelmet];
  render(<CosmeticSlotPicker slot="HEAD" user={wearer()} onClose={vi.fn()} />);
  expect(screen.getByRole("button", { name: "Saved" })).toBeDefined();
  expect(screen.getByText("Shows once you equip gear here")).toBeDefined();
  expect(screen.queryByText("Shown now")).toBeNull();
});
