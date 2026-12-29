import { afterEach, beforeEach, expect, it, vi } from "bun:test";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { ItemSlot } from "@/drizzle/constants";
import type { UserItemWithRelations } from "@/drizzle/schema";
import * as contentImage from "@/layout/ContentImage";
import * as image from "@/layout/Image";
import { EquipmentFigure as EquipmentFigurePart } from "@/layout/items/EquipmentFigure";
import { ItemCard } from "@/layout/items/ItemCard";
import { ItemDragFollower as ItemDragFollowerPart } from "@/layout/items/ItemDragFollower";
import { UnequipDrop } from "@/layout/items/UnequipDrop";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../../setup/browserGlobals";
import { withItemSlots } from "../../setup/itemSlots";

const EquipmentFigure = withItemSlots(EquipmentFigurePart, (props) => props.userItems);
const ItemDragFollower = withItemSlots(
  ItemDragFollowerPart,
  (props) => props.userItems,
);

let restoreImage: () => void;

/** jsdom loads no pictures, so the empty one counts as loaded or not by its width. */
const setPictureWidth = (width: number) => {
  restoreImage?.();
  restoreImage = swapProperty(HTMLImageElement.prototype, "naturalWidth", width);
};

beforeEach(() => {
  installBrowserGlobals({ animationFrame: true });
  setPictureWidth(1);
  vi.spyOn(contentImage, "default").mockImplementation(() => <span />);
  // biome-ignore lint/performance/noImgElement: isolated silhouette fixture
  vi.spyOn(image, "default").mockImplementation(({ alt }) => <img alt={alt} />);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  restoreImage();
  restoreBrowserGlobals();
});

const gear = (id: string, slot: string, equipped: ItemSlot = "NONE") =>
  ({
    id,
    itemId: `item-${id}`,
    quantity: 1,
    level: 1,
    durability: 50,
    equipped,
    item: {
      id: `item-${id}`,
      name: id,
      image: null,
      rarity: "EPIC",
      itemType: "WEAPON",
      slot,
      maxDurability: 50,
      effects: [],
    },
  }) as unknown as UserItemWithRelations;

const katana = gear("Shadowsteel Katana", "HAND", "HAND_1");
const tanto = gear("Raijin Tanto", "HAND");
const HANDS: ItemSlot[] = ["HAND_1", "HAND_2"];
const onSelect = vi.fn();

/** One worn and one carried weapon, wired as the workspace wires them. */
function Page({ hasTanto = true, worn = [katana], targets = HANDS, bagItem = tanto }) {
  const [dragging, setDragging] = useState<UserItemWithRelations | null>(null);
  const dropTargets = dragging
    ? targets.filter((slot) => slot !== dragging.equipped)
    : undefined;
  return (
    <TooltipProvider>
      <EquipmentFigure
        userItems={worn}
        activeSlot={undefined}
        dropTargets={dropTargets}
        masteryWarning={() => undefined}
        onSlotClick={() => {}}
        onDropItem={() => setDragging(null)}
        onDragItem={setDragging}
      />
      {hasTanto && (
        <ItemCard
          userItem={bagItem}
          isSelected={false}
          onSelect={onSelect}
          onDragStart={setDragging}
          onDragEnd={() => setDragging(null)}
        />
      )}
      {dragging && dragging.equipped !== "NONE" && (
        <UnequipDrop onDrop={() => setDragging(null)} />
      )}
      <ItemDragFollower
        dragged={dragging}
        userItems={worn}
        dropTargets={dropTargets}
        onLost={() => setDragging(null)}
      />
    </TooltipProvider>
  );
}

const slotOf = (slot: ItemSlot) =>
  document.querySelector<HTMLElement>(`[data-slot="${slot}"]`)!;
const card = () =>
  document.querySelector<HTMLElement>('[data-item-name="Raijin Tanto"]')!;
const bagDrop = () => screen.getByRole("region", { name: "Drop here to unequip" });
const follower = () => document.querySelector<HTMLElement>("[data-item-drag]");
const activeFollower = () =>
  document.querySelector<HTMLElement>('[data-item-drag="active"]');
const label = () =>
  [...(activeFollower()?.lastElementChild?.children ?? [])].map(
    (line) => line.textContent,
  );

/** jsdom has no DragEvent, so its mouse fields are set on the event itself. */
const dragEvent = (type: string, fields: object = {}) =>
  Object.assign(new Event(type, { bubbles: true, cancelable: true }), fields);
const startDrag = (source: HTMLElement, transfer: object = {}) => {
  const setDragImage = vi.fn();
  act(() => {
    fireEvent(
      source,
      dragEvent("dragstart", {
        clientX: 100,
        clientY: 200,
        dataTransfer: {
          setData: vi.fn(),
          effectAllowed: "",
          setDragImage,
          ...transfer,
        },
      }),
    );
  });
  return setDragImage;
};
const dragTo = (target: Element, point = { clientX: 300, clientY: 80 }) =>
  act(() => {
    fireEvent(target, dragEvent("dragenter"));
    fireEvent(target, dragEvent("dragover", point));
  });
const isGone = async () => {
  expect(activeFollower()).toBeNull();
  await act(() => new Promise((resolve) => setTimeout(resolve, 200)));
  expect(follower()).toBeNull();
};

it("draws the bag item at the pointer and says what a drop there does", async () => {
  render(<Page />);
  const setDragImage = startDrag(card());
  expect(setDragImage).toHaveBeenCalledTimes(1);
  expect(label()).toEqual(["Raijin Tanto"]);
  expect(follower()?.style.transform).toBe("translate3d(114px, 214px, 0px)");
  expect(card().className).toContain("opacity-45");
  // The part of the tile under the pointer counts as its slot.
  dragTo(slotOf("HAND_1").firstElementChild!);
  expect(label()).toEqual(["Raijin Tanto", "Replaces Shadowsteel Katana"]);
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
  expect(follower()?.style.transform).toBe("translate3d(314px, 94px, 0px)");
  dragTo(slotOf("HAND_2"));
  expect(label()).toEqual(["Raijin Tanto", "Equip in Hand 2"]);
  dragTo(slotOf("HEAD"));
  expect(label()).toEqual(["Raijin Tanto"]);
  dragTo(document.body);
  expect(label()).toEqual(["Raijin Tanto"]);
});

it("marks the fitting slot under the item more strongly than the other", () => {
  render(<Page />);
  startDrag(card());
  expect(slotOf("HAND_1").className).toContain("ring-[3px]");
  dragTo(slotOf("HAND_2"));
  expect(slotOf("HAND_2").className).toContain("ring-[4px]");
  expect(slotOf("HAND_1").className).toContain("ring-2");
  dragTo(slotOf("HEAD"));
  expect(slotOf("HAND_2").className).toContain("ring-[3px]");
  expect(slotOf("HEAD").className).not.toContain("ring-[4px]");
});

it("offers to unequip over the bag and to swap with the other hand", () => {
  render(<Page worn={[katana, { ...tanto, equipped: "HAND_2" }]} hasTanto={false} />);
  startDrag(slotOf("HAND_1"));
  expect(slotOf("HAND_1").className).toContain("border-dashed");
  dragTo(bagDrop());
  expect(label()).toEqual(["Shadowsteel Katana", "Unequip"]);
  expect(bagDrop().textContent).toBe("Drop here to unequip");
  dragTo(slotOf("HAND_2"));
  expect(label()).toEqual(["Shadowsteel Katana", "Swaps with Raijin Tanto"]);
});

it.each(["a slot", "the bag", "nothing"])(
  "is gone once let go over %s",
  async (end) => {
    render(<Page />);
    const source = end === "the bag" ? slotOf("HAND_1") : card();
    startDrag(source);
    if (end === "a slot") {
      dragTo(slotOf("HAND_2"));
      act(() => {
        fireEvent(
          slotOf("HAND_2"),
          dragEvent("drop", { dataTransfer: { getData: () => tanto.id } }),
        );
      });
    } else if (end === "the bag") {
      dragTo(bagDrop());
      act(() => {
        fireEvent(bagDrop(), dragEvent("drop"));
      });
    } else {
      act(() => {
        fireEvent(source, dragEvent("dragend"));
      });
    }
    expect(document.querySelector('[class*="opacity-45"]')).toBeNull();
    await isGone();
  },
);

it("hides while the pointer is outside the window", () => {
  render(<Page />);
  startDrag(card());
  dragTo(slotOf("HAND_2"));
  act(() => {
    fireEvent(slotOf("HAND_2"), dragEvent("dragleave", { relatedTarget: null }));
  });
  expect(follower()?.style.opacity).toBe("0");
  expect(slotOf("HAND_2").className).not.toContain("ring-[4px]");
  dragTo(slotOf("HAND_2"));
  expect(follower()?.style.opacity).toBe("");
});

it("ends with a tile that left the page, but never while its tile is there", async () => {
  const view = render(<Page />);
  startDrag(card());
  act(() => {
    fireEvent.mouseMove(document.body, { buttons: 0 });
  });
  expect(activeFollower()).not.toBeNull();
  view.rerender(<Page hasTanto={false} />);
  act(() => {
    fireEvent.mouseMove(document.body, { buttons: 0 });
  });
  await isGone();
});

it("leaves with the page", () => {
  const view = render(<Page />);
  startDrag(card());
  expect(follower()).not.toBeNull();
  view.unmount();
  expect(follower()).toBeNull();
});

it.each(["no setDragImage", "no loaded picture"])(
  "leaves the browser's own picture with %s",
  (reason) => {
    if (reason === "no loaded picture") setPictureWidth(0);
    render(<Page />);
    const setDragImage = startDrag(
      card(),
      reason === "no setDragImage" ? { setDragImage: undefined } : {},
    );
    expect(setDragImage).not.toHaveBeenCalled();
    expect(follower()).toBeNull();
    // The slots still answer.
    dragTo(slotOf("HAND_2"));
    expect(slotOf("HAND_2").className).toContain("ring-[4px]");
  },
);

it("still opens an item on a click", () => {
  render(<Page />);
  act(() => {
    fireEvent.click(card());
  });
  expect(onSelect).toHaveBeenCalledWith(tanto.id);
  expect(follower()).toBeNull();
});

it("says accessory and pouch for a free ITEM slot, whatever its number", () => {
  const itemGear = (id: string, itemType: string, equipped: ItemSlot = "NONE") => {
    const base = gear(id, "ITEM", equipped);
    return { ...base, item: { ...base.item, itemType } } as UserItemWithRelations;
  };
  const pills = ([1, 2, 3, 4, 5] as const).map((place) =>
    itemGear(`Pill ${place}`, "CONSUMABLE", `ITEM_${place}`),
  );
  const labelOf = (bagItem: UserItemWithRelations, worn = pills, slot: ItemSlot) => {
    render(<Page worn={worn} targets={[slot]} bagItem={bagItem} />);
    startDrag(document.querySelector<HTMLElement>(`[data-item-name="${bagItem.id}"]`)!);
    dragTo(slotOf(slot));
    const [, effect] = label();
    cleanup();
    return effect;
  };
  const ring = itemGear("Ring", "ACCESSORY");
  const bomb = itemGear("Bomb", "CONSUMABLE");
  expect(labelOf(ring, pills, "ITEM_6")).toBe("Equip as accessory");
  // The pouch is full, so the bomb takes the empty accessory place.
  expect(labelOf(bomb, pills, "ITEM_6")).toBe("Add to pouch");
  expect(labelOf(bomb, pills.slice(0, 2), "ITEM_3")).toBe("Equip in Pouch 3");
});
