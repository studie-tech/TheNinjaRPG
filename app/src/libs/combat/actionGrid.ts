/**
 * How the battle's action icons are laid out. Both layouts hide names only when the
 * small-icon setting is enabled; battle focus keeps its icons in a denser grid.
 */
export const battleActionGrid = ({
  focus,
  small,
  lessonActions = 0,
}: {
  focus: boolean;
  small: boolean;
  lessonActions?: number;
}) => {
  if (focus) {
    return {
      grid: small
        ? "grid grid-cols-[repeat(auto-fill,minmax(52px,1fr))] gap-1"
        : "grid grid-cols-[repeat(auto-fill,minmax(76px,1fr))] gap-1",
      aspect: "aspect-square",
      labels: !small,
    };
  }
  return small
    ? {
        grid:
          lessonActions > 9
            ? "grid grid-cols-7 md:grid-cols-10 gap-1"
            : "grid grid-cols-7 md:grid-cols-9 gap-1",
        aspect: "aspect-square",
        labels: false,
      }
    : {
        // A long lesson bar needs room for up to ten moves above the timeline.
        grid:
          lessonActions >= 8
            ? "grid grid-cols-[repeat(auto-fit,minmax(5.25rem,1fr))]"
            : "grid grid-cols-[repeat(auto-fill,minmax(7rem,1fr))]",
        aspect: undefined,
        labels: true,
      };
};

/** Bring a hotkey or lesson target into the visible part of the mobile action row. */
export const revealBattleAction = (tile: Element | null) => {
  const strip = tile?.closest(".battle-action-strip");
  if (strip && strip.scrollWidth > strip.clientWidth) {
    tile?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
};
