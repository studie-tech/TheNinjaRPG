/** The main actions of the item and jutsu pages: tall and labelled, a finger high on touch. */
export const MAIN_ACTION =
  "h-[36px] gap-[7px] rounded-[10px] px-[12px] font-bold text-scaled-13 pointer-coarse:h-[44px]";

/** The one big button at the foot of a window. */
export const BIG_ACTION =
  "h-auto min-h-[48px] w-full rounded-[12px] px-[12px] py-[5px] text-scaled-15/19 font-bold whitespace-normal";

/**
 * Whether a page container of this width stacks its panels, as on phones: below 600px, where
 * the `@min-[600px]` classes start, and always in browsers without container queries, which
 * never apply those classes.
 */
export const isNarrowPage = (width: number) =>
  width < 600 ||
  (typeof CSS !== "undefined" &&
    CSS.supports?.("container-type", "inline-size") === false);

/** The outline of what is chosen in a strip or list: an item type, the opened row. */
export const CHOSEN = "bg-muted/55 text-foreground ring-2 ring-ring ring-inset";

/**
 * How much room a sheet at the bottom edge leaves below its end, as `--chat-room`: the chat
 * button may be drawn over that corner, on either side, and nothing to press may lie under
 * it. Sector's floats above every sheet, Classic's and Pixel's from tablets up; elsewhere it
 * stands in a header.
 */
export const CHAT_ROOM =
  "[--chat-room:0px] in-data-[game-layout=sector]:[--chat-room:68px] md:in-data-[game-layout=default]:[--chat-room:76px] md:in-data-[game-layout=pixel]:[--chat-room:76px]";

/**
 * The windows of those pages (filter, sale, transfer): a dialog that on phones is a sheet
 * at the bottom edge. Their middle part scrolls between a heading and a row of buttons.
 */
export const WINDOW = `${CHAT_ROOM} flex max-h-[85dvh] flex-col gap-0 overflow-hidden rounded-[16px] sm:rounded-[16px] bg-card p-[16px] pt-[14px] text-card-foreground sm:max-w-[440px] md:max-w-[440px] max-sm:top-auto max-sm:bottom-0 max-sm:left-0 max-sm:max-w-none max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-b-none max-sm:pb-[max(var(--chat-room),calc(16px+env(safe-area-inset-bottom)))] max-sm:data-[state=open]:slide-in-from-bottom max-sm:data-[state=closed]:slide-out-to-bottom`;

/**
 * A thin scrollbar in the theme's border colour, without arrow buttons. The sizes are
 * important because the global ::-webkit-scrollbar rule in globals.css is unlayered and
 * would otherwise win over these utilities. Chromium ignores the ::-webkit-scrollbar rules
 * once `scrollbar-width` is set, so the standard properties apply only in Firefox.
 */
export const THIN_SCROLL =
  "[&::-webkit-scrollbar]:h-[6px]! [&::-webkit-scrollbar]:w-[6px]! [&::-webkit-scrollbar-button]:hidden [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:border-0! [&::-webkit-scrollbar-thumb]:bg-border [&::-webkit-scrollbar-track]:bg-transparent supports-[-moz-appearance:none]:[scrollbar-width:thin] supports-[-moz-appearance:none]:[scrollbar-color:hsl(var(--border))_transparent]";

/** The lower padding of a `WINDOW` part that reaches the window's end, in place of its own. */
export const SHEET_END =
  "pb-[16px] max-sm:pb-[max(var(--chat-room),calc(16px+env(safe-area-inset-bottom)))]";

/** A window's scrolling middle, reaching its side edges. */
export const WINDOW_BODY = `-mx-[16px] min-h-0 flex-1 overflow-y-auto px-[16px] ${THIN_SCROLL}`;

/** The buttons at a window's foot, sharing its width. */
export const WINDOW_FOOT =
  "-mx-[16px] flex shrink-0 gap-[8px] border-input/50 border-t px-[16px] pt-[12px] [&>button]:h-[44px] [&>button]:min-w-0 [&>button]:flex-1 [&>button]:rounded-[12px] [&>button]:font-bold [&>button]:text-scaled-13";

/** In a phone's sheet the head with name and close button stays at its top edge. */
export const SHEET_HEAD =
  "in-data-[item-sheet]:bg-card in-data-[item-sheet]:sticky in-data-[item-sheet]:-top-[16px] in-data-[item-sheet]:z-20 in-data-[item-sheet]:-mx-[16px] in-data-[item-sheet]:-mt-[16px] in-data-[item-sheet]:px-[16px] in-data-[item-sheet]:pt-[16px] in-data-[item-sheet]:pb-[8px]";

/**
 * The dark surface of hover summaries and other notes that float over a page: the theme's
 * primary colour darkened, with light text, so every styling keeps a warm or cool tone of
 * its own. Quieter text and fills on it are shares of white. Browsers without color-mix
 * show the first colour alone.
 */
export const DARK_SURFACE =
  "border-white/10 bg-[color-mix(in_oklab,black_70%,hsl(var(--primary)))] text-[#f6ead6]";

/**
 * A window's frame in the tone of the styling: light ones tint their card with the primary
 * colour, dark ones take the dark surface. Quieter text and fills on it are shares of the
 * current colour, so they follow both.
 */
export const FRAME_SURFACE =
  "border-primary/30 bg-muted supports-[color:color-mix(in_oklab,red,red)]:bg-[color-mix(in_oklab,hsl(var(--primary))_20%,hsl(var(--card)))] text-foreground dark:border-white/10 dark:supports-[color:color-mix(in_oklab,red,red)]:bg-[color-mix(in_oklab,black_70%,hsl(var(--primary)))] dark:text-[#f6ead6]";

/** The name of a window's group of choices. */
export const GROUP_TITLE =
  "mt-[14px] mb-[8px] font-bold text-scaled-13/16 text-muted-foreground";

/** What a group's choices lie on, as in the page's mode switch. */
export const TRAY = "rounded-[12px] bg-muted p-[2px]";

/** One choice; chosen or not, its border, type and size are the same, so none moves. */
export const CHOICE =
  "flex h-[40px] min-w-0 cursor-pointer items-center rounded-[10px] border-2 font-semibold text-scaled-13 outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:h-[44px]";

/** A chosen one: raised off the tray under a strong border. */
export const RAISED = "border-ring bg-card text-foreground shadow-sm";

/** One that is not chosen. */
export const FLAT = "border-transparent text-muted-foreground hover:text-foreground";
