import { vi } from "bun:test";
import * as favorite from "@/hooks/useFavoriteItem";
import * as spriteWardrobe from "@/hooks/useSpriteWardrobe";
import * as characterPreview from "@/layout/CharacterPreview";

/**
 * Stand-ins for the Items page's live character and favorites, which need the renderer
 * and the tRPC client. Returns the favorite toggle so tests can check what it was called
 * with.
 */
export const mockItemsWorkspaceExtras = () => {
  const setFavorite = vi.fn();
  vi.spyOn(favorite, "useFavoriteItem").mockReturnValue({
    setFavorite,
    pendingIds: [],
  });
  vi.spyOn(characterPreview, "CharacterPreview").mockImplementation(({ label }) => (
    <figure aria-label={label} />
  ));
  vi.spyOn(spriteWardrobe, "useSpriteWardrobe").mockReturnValue({
    wardrobe: { accessories: { eyeWrap: false, glasses: false, piercing: false } },
    save: { mutate: vi.fn(), isPending: false },
    error: null,
  } as unknown as ReturnType<typeof spriteWardrobe.useSpriteWardrobe>);
  return { setFavorite };
};
