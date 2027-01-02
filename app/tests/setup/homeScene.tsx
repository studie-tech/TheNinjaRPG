import { vi } from "bun:test";
import { fireEvent } from "@testing-library/react";
import {
  type ComponentProps,
  type ImgHTMLAttributes,
  type ReactNode,
  useState,
} from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import type { HomeType } from "@/drizzle/constants";
import { HomeScene as ResidenceScene } from "@/layout/HomeScene";
import * as Image from "@/layout/Image";
import {
  type HomeFurniture,
  projectHomePlacement,
  recoverHomeLayout,
  unprojectHomePlacement,
} from "@/libs/home";
import {
  getHomePlacementRoom,
  getHomeRooms,
  type HomeCamera,
} from "@/libs/homeProperty";
import type { HomePlacement } from "@/validators/home";

/** The controls the home page lays over the picture; a visited home has none. */
export const sceneHud = {
  title: "Home",
  subtitle: "+10% regen sleeping",
  onBack: vi.fn(),
  onManage: vi.fn(),
  storage: { used: 2, size: 10 },
} satisfies ComponentProps<typeof ResidenceScene>["hud"];

/** The page owns whether the home is being decorated; this wrapper keeps that state. */
export const HomeScene = (
  props: Omit<
    ComponentProps<typeof ResidenceScene>,
    "isDecorating" | "onDecoratingChange"
  >,
) => {
  const [isDecorating, setIsDecorating] = useState(false);
  return (
    <ResidenceScene
      hud={props.isVisiting ? undefined : sceneHud}
      {...props}
      isDecorating={isDecorating}
      onDecoratingChange={setIsDecorating}
    />
  );
};

/** Called when the dialog of `ScreenHost` would close, which leaves the page inside. */
export const onLeaveHost = vi.fn();
/** The sector layout shows every page like this, in a dialog over the map. */
export const ScreenHost = ({ children }: { children: ReactNode }) => (
  <Dialog open modal={false} onOpenChange={onLeaveHost}>
    <DialogContent>
      <DialogTitle>Game screen</DialogTitle>
      <DialogDescription>Home</DialogDescription>
      {children}
    </DialogContent>
  </Dialog>
);
/** Put a dialog, menu or the like over the page; returns how to take it away. */
export const openOverPage = (role: string, state?: string) => {
  const overlay = document.body.appendChild(document.createElement("div"));
  overlay.setAttribute("role", role);
  if (state) overlay.dataset.state = state;
  return () => overlay.remove();
};

export const starterFurniture: HomeFurniture[] = [
  {
    id: "owned-bed",
    itemId: "home-bed",
    name: "Bed",
    image: "https://ui0arpl8sm.ufs.sh/f/V2umBvRsN1p0ECHU5FA5r.webp",
    width: 34,
    groundAnchor: 91.1,
    action: "sleep",
    isFloor: false,
    quantity: 1,
    views: {},
  },
  {
    id: "owned-armory",
    itemId: "home-armory",
    name: "Armory",
    image: "https://ui0arpl8sm.ufs.sh/f/EyNeihgG6GdMTMBcOC9JA.webp",
    width: 24,
    groundAnchor: 95.8,
    action: "storage",
    isFloor: false,
    quantity: 1,
    views: {},
  },
  {
    id: "owned-kitchen",
    itemId: "home-kitchen",
    name: "Kitchen",
    image: "https://ui0arpl8sm.ufs.sh/f/i520XbXoRXRYIZrNImg62.webp",
    width: 32,
    groundAnchor: 89.1,
    action: "kitchen",
    isFloor: false,
    quantity: 1,
    views: {},
  },
  {
    id: "owned-garden",
    itemId: "home-garden",
    name: "Garden",
    image: "https://ui0arpl8sm.ufs.sh/f/cInj_p_PE20tF9FWO_frE.webp",
    width: 10,
    groundAnchor: 88.3,
    geometry: {
      aspectRatio: 4 / 3,
      visibleBounds: { x: 0, y: 40, width: 100, height: 60 },
      footprint: { x: 10, y: 85, width: 80, height: 15 },
    },
    action: "farm",
    isFloor: false,
    quantity: 1,
    views: {},
  },
];
export const rugDefinition: HomeFurniture = {
  id: "owned-rug",
  itemId: "custom-rug",
  name: "Woven Rug",
  image: "/custom-rug.webp",
  width: 25,
  groundAnchor: 88.5,
  action: null,
  isFloor: true,
  quantity: 1,
  views: { "90": { image: "/custom-rug-90.webp" } },
};

export const sceneProps = {
  homeType: "NONE" as const,
  isGuest: false,
  sleepStatus: "AWAKE" as const,
  isTogglingSleep: false,
  onSleep: vi.fn(),
  onStorage: vi.fn(),
  onKitchen: vi.fn(),
  onFarm: vi.fn(),
  furniture: starterFurniture,
  layout: [
    { id: "owned-bed", x: 22, y: 15.15, rotation: 0 as const },
    { id: "owned-armory", x: 75, y: 15.15, rotation: 0 as const },
    { id: "owned-kitchen", x: 76, y: 57.58, rotation: 0 as const },
    { id: "owned-garden", x: 86, y: 90.91, rotation: 0 as const },
  ],
};
export const essentialFurniture = starterFurniture.slice(0, 3);
export const essentialLayout = sceneProps.layout.slice(0, 3);
export const centeredEssentialsLayout = [
  { id: "owned-bed", x: 50, y: 50, rotation: 0 as const },
  { id: "owned-armory", x: 20, y: 15.15, rotation: 0 as const },
  { id: "owned-kitchen", x: 73, y: 15.15, rotation: 0 as const },
];

/** The ground a piece covers, measured in its picture; the rest of it is of no interest. */
const measured = (
  groundAnchor: number,
  [x, y, width, height]: [number, number, number, number],
): Partial<HomeFurniture> => ({
  groundAnchor,
  geometry: {
    aspectRatio: 4 / 3,
    visibleBounds: { x, y, width, height },
    footprint: { x, y, width, height },
  },
});
const [starterBed, starterArmory, starterKitchen] = starterFurniture as [
  HomeFurniture,
  HomeFurniture,
  HomeFurniture,
];
const bookshelf: HomeFurniture = {
  ...rugDefinition,
  id: "owned-bookshelf",
  itemId: "home-bookshelf",
  name: "Bookshelf",
  width: 19,
  isFloor: false,
  views: {},
  ...measured(89.58, [6.23, 57.5, 87.41, 32.08]),
};
const closedFurniture: HomeFurniture[] = [
  { ...starterBed, ...measured(90.97, [9.9, 38.94, 80.47, 52.03]) },
  { ...starterArmory, ...measured(95.66, [12.23, 55.35, 75.67, 40.31]) },
  { ...starterKitchen, ...measured(89.06, [14.21, 54.58, 76, 34.49]) },
  bookshelf,
];
/**
 * The palace with its first furniture on the ground the shop's pieces cover, and a bookshelf
 * where the editor places one. It closes the only passage out of the entrance hall.
 */
export const closedPalace = {
  homeType: "PALACE",
  furniture: closedFurniture,
  layout: recoverHomeLayout(
    [
      ...essentialLayout,
      { id: bookshelf.id, room: "room-1", x: 50, y: 50, rotation: 0 },
    ],
    closedFurniture,
    "PALACE",
  ),
} satisfies Partial<ComponentProps<typeof ResidenceScene>>;

/** The image stub exposes art failures without relying on a browser image loader. */
export const stubSceneImages = () => {
  vi.spyOn(Image, "default").mockImplementation((({
    src,
    alt,
    onError,
    style,
  }: ImgHTMLAttributes<HTMLImageElement>) => (
    // biome-ignore lint/performance/noImgElement: isolated image-failure test stub
    <img src={src} alt={alt} onError={onError} style={style} />
  )) as never);
};

export const furniturePosition = (target: HTMLElement) => [
  target.style.left,
  target.style.top,
];

export const firePointerEvent = (
  target: HTMLElement | Document,
  type: string,
  pointerId: number,
  clientX = 100,
  clientY = 100,
) => {
  // jsdom has no PointerEvent constructor; dispatch its mouse coordinates with a pointer ID.
  const event = new window.MouseEvent(type, {
    bubbles: true,
    button: 0,
    clientX,
    clientY,
  });
  Object.defineProperty(event, "pointerId", { value: pointerId });
  fireEvent(target, event);
};

/** Center a cultivation fixture on the mapped planting clearing. */
export const gardenPlacement = (homeType: HomeType): HomePlacement => {
  const room = getHomeRooms(homeType).find(({ isYard }) => isYard)!;
  return {
    id: "owned-garden",
    room: "yard",
    rotation: 0,
    ...unprojectHomePlacement({
      x: room.outdoor.reduce((sum, point) => sum + point.x, 0) / room.outdoor.length,
      y: room.outdoor.reduce((sum, point) => sum + point.y, 0) / room.outdoor.length,
    }),
  };
};

/** Compare browser-serialized transforms, whose CSS numbers have six significant digits. */
export const cameraTransform = ({ x, y, scale }: HomeCamera) => {
  const style = document.createElement("div").style;
  style.transform = `translate(${x}%, ${y}%) scale(${scale})`;
  return style.transform;
};

/** Recover the visible camera values used to convert a user's pixel gesture to world coordinates. */
export const sceneCamera = (scene: HTMLElement): HomeCamera => {
  const transform =
    scene.querySelector<HTMLElement>("[data-home-camera]")!.style.transform;
  const values = transform.match(
    /translate\(([-\d.e]+)%, ([-\d.e]+)%\) scale\(([-\d.e]+)\)/,
  )!;
  return { x: Number(values[1]), y: Number(values[2]), scale: Number(values[3]) };
};

/** Turn a normalized saved floor anchor into the whole painting's coordinate space. */
export const worldAnchor = (homeType: HomeType, placement: HomePlacement) => {
  const room = getHomeRooms(homeType).find(
    ({ id }) => id === getHomePlacementRoom(placement),
  )!;
  const anchor = projectHomePlacement(placement);
  return {
    x: room.x + (anchor.x * room.width) / 100,
    y: room.y + (anchor.y * room.height) / 100,
  };
};
