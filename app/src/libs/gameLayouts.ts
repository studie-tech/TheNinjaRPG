import {
  IMG_FRONTPAGE_SCREENSHOT_SECTOR,
  IMG_LAYOUT_CLASSIC_PREVIEW,
  IMG_LAYOUT_THEME_ART,
  IMG_PIXEL_HERO_POSTER,
} from "@/drizzle/constants";
import { bunnyImageUrl } from "@/utils/image";

/** Every selectable design has one identity across settings, public pages and the game. */
export const GAME_LAYOUTS = [
  {
    id: "default",
    name: "Management Centric",
    art: IMG_LAYOUT_CLASSIC_PREVIEW,
    tone: "light",
    frame: "classic",
    publicFrame: "game",
    welcome: "classic",
    sidebarBreakpoint: 768,
    supportsColorMode: true,
    welcomeTitle: "Your ninja journey begins here.",
    welcomeIntro:
      "Create your character and explore Seichi with a community of shinobi.",
  },
  {
    id: "sector",
    name: "World Centric",
    art: IMG_FRONTPAGE_SCREENSHOT_SECTOR,
    tone: "dark",
    frame: "sector",
    publicFrame: "page",
    welcome: "illustrated",
    sidebarBreakpoint: null,
    supportsColorMode: true,
    welcomeTitle: "Your next adventure is out there.",
    welcomeIntro:
      "Explore Seichi, train your shinobi and find your place in the village.",
  },
  {
    id: "pixel",
    name: "Pixel",
    art: IMG_PIXEL_HERO_POSTER,
    tone: "dark",
    frame: "pixel",
    publicFrame: "landing",
    welcome: "pixel",
    sidebarBreakpoint: 768,
    supportsColorMode: false,
    welcomeTitle: "Enter a world of shinobi.",
    welcomeIntro: "Train, explore and build your story in a persistent ninja world.",
  },
  {
    id: "20-eclipse-observatory",
    art: IMG_LAYOUT_THEME_ART["20-eclipse-observatory"],
    name: "Eclipse Observatory",
    tone: "dark",
    frame: "panel",
    publicFrame: "page",
    welcome: "illustrated",
    sidebarBreakpoint: 1100,
    supportsColorMode: false,
    welcomeTitle: "There is always another horizon.",
    welcomeIntro:
      "Discover another technique, another challenge, another possibility. Build a shinobi whose story is still unfolding in a world shared with other players.",
  },
  {
    id: "17-obsidian-council",
    art: IMG_LAYOUT_THEME_ART["17-obsidian-council"],
    name: "Obsidian Council",
    tone: "dark",
    frame: "panel",
    publicFrame: "page",
    welcome: "illustrated",
    sidebarBreakpoint: 1100,
    supportsColorMode: false,
    welcomeTitle: "The next era needs its leaders.",
    welcomeIntro:
      "Join a village, build lasting alliances, and grow into the decisions that shape a community. Your journey can lead from the academy to something much larger.",
  },
  {
    id: "3-sakura-courtyard",
    art: IMG_LAYOUT_THEME_ART["3-sakura-courtyard"],
    name: "Sakura Courtyard",
    tone: "light",
    frame: "panel",
    publicFrame: "page",
    welcome: "illustrated",
    sidebarBreakpoint: 1100,
    supportsColorMode: false,
    welcomeTitle: "Find your place among the shinobi.",
    welcomeIntro:
      "Some journeys are remembered for their battles. Others, for the people along the way. Make friends, join a village, and write a character story of your own.",
  },
] as const;

export type GameLayout = (typeof GAME_LAYOUTS)[number];
export type GameLayoutId = GameLayout["id"];
export const DEFAULT_GAME_LAYOUT: GameLayoutId = "default";
export const GAME_LAYOUT_ATTRIBUTE = "data-game-layout";
export const GAME_LAYOUT_FRAME_ATTRIBUTE = "data-game-frame";

/** Read the displayed frame for feedback triggered outside the React layout tree. */
export const isWorldFrame = () =>
  typeof document !== "undefined" &&
  document.documentElement.getAttribute(GAME_LAYOUT_FRAME_ATTRIBUTE) === "sector";

/** Normalize saved preferences to the canonical layout identity. */
export const toGameLayoutId = (value: unknown): GameLayoutId | undefined =>
  GAME_LAYOUTS.find(
    (layout) => layout.id === (value === "experimental" ? "sector" : value),
  )?.id;

export const getGameLayout = (id: GameLayoutId): GameLayout =>
  GAME_LAYOUTS.find((layout) => layout.id === id) ?? GAME_LAYOUTS[0];

export const GAME_LAYOUT_ART_STYLES = GAME_LAYOUTS.map(
  (layout) =>
    `html[data-game-layout="${layout.id}"]{--theme-art:url("${bunnyImageUrl(layout.art, 1536)}");--theme-art-mobile:url("${bunnyImageUrl(layout.art, 720)}")}`,
).join("");

/** A site's public default never replaces an explicit visitor preference. */
export const getWelcomeLayout = (
  value: unknown = process.env.NEXT_PUBLIC_WELCOME_LAYOUT,
): GameLayoutId => toGameLayoutId(value) ?? DEFAULT_GAME_LAYOUT;

/** The proxy chose the document's layout; set its design before hydration without changing shells. */
export const getGameLayoutScript = (id: GameLayoutId) => {
  const layout = getGameLayout(id);
  return `(function(){var dark=${layout.tone === "dark"};${layout.supportsColorMode ? 'try{var theme=localStorage.getItem("theme");if(theme==="light"||theme==="dark")dark=theme==="dark"}catch(e){}' : ""}document.documentElement.setAttribute("${GAME_LAYOUT_ATTRIBUTE}","${layout.id}");document.documentElement.setAttribute("${GAME_LAYOUT_FRAME_ATTRIBUTE}","${layout.frame}");document.documentElement.classList.toggle("dark",dark)})()`;
};

/** A signed-in shell can show the world loading screen while the character is verified. */
export const getFrameLayout = (id: GameLayoutId, allowWorld: boolean): GameLayoutId =>
  id === "sector" && !allowWorld ? DEFAULT_GAME_LAYOUT : id;
