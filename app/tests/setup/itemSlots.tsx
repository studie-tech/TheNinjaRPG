import type { ComponentType } from "react";
import { ItemSlotsContext } from "@/hooks/useItemSlots";
import { itemSlotLayout, type SlottedItem } from "@/libs/itemsPage";

/**
 * A part of the Items page inside the slot layout the page gives it, for tests that render
 * the part alone. The layout follows the items the part is given.
 */
export const withItemSlots = <P extends object>(
  Part: ComponentType<P>,
  carriedOf: (props: P) => SlottedItem[],
) =>
  function PartWithItemSlots(props: P) {
    return (
      <ItemSlotsContext.Provider value={itemSlotLayout(carriedOf(props))}>
        <Part {...props} />
      </ItemSlotsContext.Provider>
    );
  };
