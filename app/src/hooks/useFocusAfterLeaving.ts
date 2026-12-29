import { useEffect, useState } from "react";

/**
 * Moves the focus on once an entry has left a list by the player's hand, unless it has gone
 * elsewhere meanwhile. Announce the entry with `expect` before it goes and `forget` it when
 * it stays after all.
 * @param ids - the entries there are now
 * @param moveFocus - gets the place the entry had
 */
export const useFocusAfterLeaving = (
  ids: string[],
  moveFocus: (index: number) => void,
) => {
  const [leaving, setLeaving] = useState<{ id: string; index: number } | null>(null);
  useEffect(() => {
    if (!leaving || ids.includes(leaving.id)) return;
    setLeaving(null);
    if (document.activeElement === document.body) moveFocus(leaving.index);
  });
  return {
    expect: (id: string) => setLeaving({ id, index: ids.indexOf(id) }),
    forget: () => setLeaving(null),
  };
};
