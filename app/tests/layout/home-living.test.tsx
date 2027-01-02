import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  setSystemTime,
  vi,
} from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { type ComponentProps, Fragment, type ReactNode } from "react";
import { compile } from "tailwindcss";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from "@/components/ui/select";
import { type HomeType, HomeTypes, PET_NAME_MAX_LENGTH } from "@/drizzle/constants";
import * as CharacterSprites from "@/hooks/characterSprites";
import * as GameScene from "@/hooks/game-scene";
import { useSamePlaceGuard } from "@/hooks/home/useSamePlaceGuard";
import * as navigation from "@/hooks/navigation";
import type { HomePet } from "@/layout/HomeLife";
import * as PetCard from "@/layout/HomePetCard";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import {
  getHomePieceBounds,
  type HomeFurniture,
  recoverHomeLayout,
  unprojectHomePlacement,
} from "@/libs/home";
import { HOME_ART_PLANS } from "@/libs/homeRoomGeometry";
import { homeFigureScale, homeWalkDistance } from "@/libs/homeWalk";
import { getHomePetGap, getHomePetHeight } from "@/libs/pets/homeSize";
import {
  installBrowserGlobals,
  restoreBrowserGlobals,
  swapProperty,
} from "../setup/browserGlobals";
import {
  closedPalace,
  firePointerEvent,
  HomeScene,
  onLeaveHost,
  openOverPage,
  rugDefinition,
  ScreenHost,
  sceneCamera,
  sceneHud,
  sceneProps,
  starterFurniture,
  stubSceneImages,
} from "../setup/homeScene";
import { stampedAt } from "../setup/secondPress";

/** What the figure's drawing was last told: whether it walks, and which way it faces. */
const pose = vi.fn<(isMoving: boolean, direction: number) => void>();
const setPaused = vi.fn<(isPaused: boolean) => void>();
const onNavigate = vi.fn();
let restores: (() => void)[] = [];
let resize: () => void = () => undefined;
/** Milliseconds from one frame to the next. */
let frameTime = 16;
/** What the last press met or is about to meet; there is no layout to look it up in. */
let underPointer: Element | null = null;
/** Everything at the spot of a press on a pet, the topmost first. */
let stackUnderPointer: Element[] = [];
/** What the menu key and Shift+F10 send: Chromium calls the key a mouse without a button. */
const MENU_KEY_FORMS = [
  { by: "the menu key in Chromium", button: -1, pointerType: "mouse" },
  { by: "the menu key in Firefox", button: 0 },
];

beforeEach(() => {
  vi.clearAllMocks();
  localStorage.clear();
  // Frames, clocks and timers all run on one faked time.
  vi.useFakeTimers();
  setSystemTime(new Date("2026-03-01T12:00:00Z"));
  installBrowserGlobals({
    resizeObserver: class {
      constructor(callback: () => void) {
        this.callback = callback;
      }
      callback: () => void;
      observe(element: Element) {
        if (element.getAttribute("aria-label") === "Home scene") resize = this.callback;
      }
      unobserve() {}
      disconnect() {}
    },
    scrollIntoView: true,
    animationFrame: (callback) =>
      Number(setTimeout(() => callback(performance.now()), frameTime)),
  });
  frameTime = 16;
  underPointer = null;
  stackUnderPointer = [];
  restores = [
    swapProperty(document, "elementFromPoint", () => underPointer),
    swapProperty(document, "elementsFromPoint", () => stackUnderPointer),
    // The menu library times a long press with the window's own timers.
    swapProperty(window, "setTimeout", setTimeout),
    swapProperty(window, "clearTimeout", clearTimeout),
  ];
  stubSceneImages();
  // Decorating asks the router before the player leaves with changes.
  vi.spyOn(navigation, "useNavigationRouter").mockReturnValue({} as never);
  // There is no WebGL here; the figure's place is the page's business, its drawing is not.
  vi.spyOn(GameScene, "useGameScene").mockReturnValue({
    scene: { current: { pose, setPaused, dispose: () => undefined } },
    error: false,
    isReady: true,
  } as never);
  vi.spyOn(CharacterSprites, "useCharacterCatalogLoader").mockReturnValue(
    (() => new Promise(() => undefined)) as never,
  );
  // The card reads the pet from the server and has tests of its own.
  vi.spyOn(PetCard, "HomePetCard").mockImplementation((({
    pet,
    onCall,
    onClose,
    onFed,
    onStroke,
  }: ComponentProps<typeof PetCard.HomePetCard>) => (
    <section
      data-home-sheet
      data-home-control="pet-card"
      tabIndex={-1}
      aria-label={`${pet.name}'s card`}
    >
      <button type="button" onClick={onStroke}>
        Stroke
      </button>
      {/* Their answers come after a while, whether the card is still open or not. */}
      <button type="button" onClick={() => setTimeout(onFed, 1000)}>
        Feed
      </button>
      <button type="button" onClick={() => setTimeout(onCall, 1000)}>
        Take along
      </button>
      <button type="button" onClick={onClose}>
        Close card
      </button>
    </section>
  )) as never);
  // Left alone, pets sit down where they are.
  vi.spyOn(Math, "random").mockReturnValue(0.3);
});
afterEach(() => {
  cleanup();
  for (const restore of restores) restore();
  restoreBrowserGlobals();
  vi.useRealTimers();
  vi.restoreAllMocks();
  localStorage.clear();
  document.body.innerHTML = "";
});

describe("Walking at home", () => {
  it.each([
    { way: "up", arrow: "ArrowUp", letter: "KeyW", x: 50, y: 44.7 },
    { way: "left", arrow: "ArrowLeft", letter: "KeyA", x: 45.3, y: 50 },
    { way: "down", arrow: "ArrowDown", letter: "KeyS", x: 50, y: 55.3 },
    { way: "right", arrow: "ArrowRight", letter: "KeyD", x: 54.7, y: 50 },
  ])("walks $way while the key is held", ({ arrow, letter, x, y }) => {
    for (const key of [{ key: arrow }, { code: letter }]) {
      const { scene } = renderHome();
      expect(figure()).toEqual({ x: 50, y: 50 });
      fireEvent.keyDown(scene, key);
      pass(300);
      expect(pose.mock.lastCall![0]).toBe(true);
      fireEvent.keyUp(scene, key);
      pass(50);
      expectFigureAt(x, y);
      const stopped = figure();
      pass(500);
      expect(figure()).toEqual(stopped);
      expect(pose.mock.lastCall![0]).toBe(false);
      cleanup();
    }
  });

  it("walks with letters from anywhere on the page but leaves its arrows to scrolling", () => {
    renderHome();
    fireEvent.keyDown(document.body, { key: "ArrowDown" });
    pass(300);
    expect(figure()).toEqual({ x: 50, y: 50 });
    fireEvent.keyDown(document.body, { code: "KeyS" });
    pass(300);
    expect(figure().y).toBeGreaterThan(54);
  });

  it("slides along a wall with a key that leads into it", () => {
    const { scene } = renderHome();
    fireEvent.keyDown(scene, { code: "KeyW" });
    pass(4000);
    const atWall = figure();
    pass(200);
    expect(figure()).toEqual(atWall);
    fireEvent.keyDown(scene, { code: "KeyD" });
    pass(400);
    expect(figure().x).toBeGreaterThan(atWall.x + 1);
    expect(figure().y).toBeCloseTo(atWall.y, 0);
  });

  it("stops at the menu with a key still held", () => {
    const { scene } = renderHome();
    // An open menu hides the rest of the page from assistive technology.
    const me = screen.getByRole("img", { name: /^You/ });
    fireEvent.keyDown(scene, { code: "KeyS" });
    pass(100);
    openMenu(screen.getByRole("button", { name: "Bed: Sleep" }), 20, 33);
    pass(50);
    const stopped = standsAt(me);
    pass(500);
    expect(standsAt(me)).toEqual(stopped);
  });

  it("walks on while one of the two keys of a direction is still held", () => {
    const { scene } = renderHome();
    fireEvent.keyDown(scene, { code: "KeyS" });
    fireEvent.keyDown(scene, { key: "ArrowDown" });
    pass(100);
    const { y } = figure();
    fireEvent.keyUp(scene, { key: "ArrowDown" });
    pass(200);
    expect(figure().y).toBeGreaterThan(y + 2);
    fireEvent.keyUp(scene, { code: "KeyS" });
    pass(50);
    const stopped = figure();
    pass(300);
    expect(figure()).toEqual(stopped);
  });

  it.each([16, 50])(
    "stops before a thin piece with %i ms from frame to frame",
    (time) => {
      frameTime = time;
      // Where the steps end before the piece depends on how far away it stands.
      for (let front = 56; front < 58; front += 0.2) {
        const { scene } = renderHome(withTable({ x: 50, y: front }, 24, 8));
        fireEvent.keyDown(scene, { code: "KeyS" });
        pass(800);
        expect(figure().y).toBeGreaterThan(front - 2);
        expect(figure().y).toBeLessThan(front);
        cleanup();
      }
    },
  );

  it("stops when the browser window loses the focus with a key held", () => {
    const { scene } = renderHome();
    fireEvent.keyDown(scene, { code: "KeyS" });
    pass(200);
    fireEvent.blur(window);
    pass(50);
    const stopped = figure();
    pass(500);
    expect(figure()).toEqual(stopped);
  });

  it.each([
    { place: "a text field", tag: "input", role: null, isTarget: true },
    { place: "an open window", tag: "div", role: "dialog", isTarget: false },
    { place: "an open menu", tag: "div", role: "menu", isTarget: false },
  ])("leaves the keys to $place", ({ tag, role, isTarget }) => {
    renderHome({ layout: [bed, kitchen] });
    const other = document.createElement(tag);
    if (role) other.setAttribute("role", role);
    document.body.append(other);
    const target = isTarget ? other : document.body;
    fireEvent.keyDown(target, { code: "KeyE" });
    fireEvent.keyDown(target, { code: "KeyS" });
    pass(300);
    expect(figure()).toEqual({ x: 50, y: 50 });
    expect(sceneProps.onKitchen).not.toHaveBeenCalled();
    other.remove();
    fireEvent.keyDown(document.body, { code: "KeyE" });
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
  });

  it("leaves the browser's own shortcuts alone", () => {
    const { scene } = renderHome({ layout: [bed, kitchen] });
    for (const modifier of ["ctrlKey", "metaKey", "altKey"]) {
      expect(fireEvent.keyDown(scene, { code: "KeyS", [modifier]: true })).toBe(true);
      expect(fireEvent.keyDown(scene, { code: "KeyE", [modifier]: true })).toBe(true);
    }
    pass(300);
    expect(figure()).toEqual({ x: 50, y: 50 });
    expect(sceneProps.onKitchen).not.toHaveBeenCalled();
  });

  it("takes an Escape sent to the document, as the app's back button does", () => {
    const onError = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener("error", onError);
    renderHome();
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    window.removeEventListener("error", onError);
    expect(onError).not.toHaveBeenCalled();
  });

  it("walks to a click on the floor, but not after a drag of the picture", () => {
    const { scene } = renderHome();
    clickAt(scene, 50, 62);
    pass(300);
    expect(figure().y).toBeGreaterThan(52);
    expect(figure().y).toBeLessThan(58);
    pass(2000);
    expectFigureAt(50, 62);
    firePointerEvent(scene, "pointerdown", 1, 450, 300);
    firePointerEvent(scene, "pointermove", 1, 500, 330);
    firePointerEvent(scene, "pointerup", 1, 500, 330);
    fireClick(scene, 50, 40);
    pass(3000);
    expectFigureAt(50, 62);
  });

  it("keeps the view the player drags to while a walking key repeats", () => {
    const { scene } = renderHome();
    act(resize);
    fireEvent.keyDown(scene, { code: "KeyS" });
    pass(200);
    firePointerEvent(scene, "pointerdown", 1, 400, 300);
    firePointerEvent(scene, "pointermove", 1, 400, 380);
    firePointerEvent(scene, "pointerup", 1, 400, 380);
    const looked = sceneCamera(scene);
    const { y } = figure();
    fireEvent.keyDown(scene, { code: "KeyS", repeat: true });
    pass(300);
    expect(figure().y).toBeGreaterThan(y + 3);
    expect(sceneCamera(scene)).toEqual(looked);
  });

  it("stands still behind a window, forgets held keys and draws nothing there", () => {
    const { view, scene, props } = renderHome();
    expect(setPaused.mock.lastCall).toEqual([false]);
    fireEvent.keyDown(scene, { code: "KeyS" });
    pass(200);
    view.rerender(<HomeScene {...props} isCovered />);
    expect(setPaused.mock.lastCall).toEqual([true]);
    const stopped = figure();
    const drawn = pose.mock.calls.length;
    pass(500);
    fireEvent.keyDown(document.body, { code: "KeyD" });
    pass(500);
    expect(figure()).toEqual(stopped);
    expect(pose.mock.calls.length).toBe(drawn);
    view.rerender(<HomeScene {...props} />);
    pass(500);
    expect(setPaused.mock.lastCall).toEqual([false]);
    expect(figure()).toEqual(stopped);
    expect(pose.mock.calls.length).toBeGreaterThan(drawn);
  });

  it("stops drawing the figure while the player decorates", () => {
    renderHome({ canDecorate: true });
    fireEvent.click(screen.getByRole("button", { name: "Decorate" }));
    expect(setPaused.mock.lastCall).toEqual([true]);
  });

  it("shows a plain sign that walks when the figure cannot be drawn", () => {
    vi.spyOn(GameScene, "useGameScene").mockReturnValue({
      scene: { current: null },
      error: true,
      isReady: false,
    } as never);
    const { scene } = renderHome();
    const me = screen.getByRole("img", { name: "You" });
    expect(me.querySelector(".lucide-user-round")).not.toBeNull();
    clickAt(scene, 50, 62);
    pass(3000);
    expectFigureAt(50, 62);
  });

  it("is there at once when the player asked for less motion", () => {
    restores.push(
      swapProperty(window, "matchMedia", (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        addEventListener() {},
        removeEventListener() {},
      })),
    );
    const { scene } = renderHome();
    clickAt(scene, 50, 62);
    pass(16);
    expectFigureAt(50, 62);
    expect(pose.mock.calls.every(([isMoving]) => !isMoving)).toBe(true);
  });

  it.each([
    { name: "a rug", isFloor: true },
    { name: "a screen", isFloor: false },
  ])("lets $name decide whether it is walked over", ({ isFloor }) => {
    const piece: HomeFurniture = { ...rugDefinition, isFloor };
    const { scene } = renderHome({
      furniture: [piece],
      layout: [
        { id: piece.id, rotation: 0, ...unprojectHomePlacement({ x: 52, y: 52 }) },
      ],
    });
    fireEvent.keyDown(scene, { code: "KeyW" });
    pass(1200);
    if (isFloor) expect(figure().y).toBeLessThan(32);
    else expect(figure().y).toBeGreaterThan(38);
  });
});

describe("A piece that closes the only way", () => {
  const plan = HOME_ART_PLANS.PALACE;
  const unit = plan.size / 100;
  const shelf = getHomePieceBounds(
    closedPalace.furniture.at(-1)!,
    closedPalace.layout.at(-1)!,
    "PALACE",
  )!.ground;
  const renderPalace = (overrides: Partial<ComponentProps<typeof HomeScene>> = {}) =>
    renderHome({ ...closedPalace, canDecorate: true, ...overrides });
  const placeOf = ({ style }: HTMLElement) => ({
    x: Number.parseFloat(style.left) / unit,
    y: Number.parseFloat(style.top) / unit,
  });
  const me = () => placeOf(screen.getByRole("img", { name: /^You/ }));
  const isInShelf = ({ x, y }: { x: number; y: number }) =>
    x > shelf.x &&
    x < shelf.x + shelf.width &&
    y > shelf.y &&
    y < shelf.y + shelf.height;
  const tapFloor = (scene: HTMLElement, x: number, y: number) => {
    const camera = sceneCamera(scene);
    tap(
      scene,
      9 * (camera.x + x * unit * camera.scale),
      (9 / plan.aspectRatio) * (camera.y + y * unit * camera.scale),
    );
  };
  const expectMeAt = (x: number, y: number) => {
    expect(Math.abs(me().x - x)).toBeLessThan(0.5);
    expect(Math.abs(me().y - y)).toBeLessThan(0.5);
  };
  const beyond = { x: 50, y: 72 };
  const press = (code: string, ms: number) => {
    fireEvent.keyDown(document.body, { code });
    pass(ms);
    fireEvent.keyUp(document.body, { code });
    pass(50);
  };
  /** Stands in the middle of the bookshelf, where a key broke a run off. */
  const stopInShelf = () => {
    const view = renderPalace();
    tapFloor(view.scene, beyond.x, beyond.y);
    for (let frames = 0; frames < 200 && !isInShelf(me()); frames++) pass(16);
    pass(48);
    press("KeyS", 16);
    expect(isInShelf(me())).toBe(true);
    const stopped = me();
    pass(1000);
    expect(me()).toEqual(stopped);
    return view;
  };

  it("is walked through to a tap on the floor beyond it", () => {
    const { scene } = renderPalace();
    tapFloor(scene, beyond.x, beyond.y);
    pass(1000);
    expect(pose.mock.lastCall![0]).toBe(true);
    pass(3000);
    expectMeAt(beyond.x, beyond.y);
  });

  it("is walked through to a piece beyond it, which is used on arrival", () => {
    const { scene } = renderPalace();
    tapFloor(scene, beyond.x, beyond.y);
    pass(4000);
    expectMeAt(beyond.x, beyond.y);
    clickPiece("Bed: Sleep");
    pass(500);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
    pass(800);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    expect(me().y).toBeLessThan(shelf.y);
  });

  it("does not keep the player from a pet beyond it", () => {
    const { scene } = renderPalace({ pets: [kuro] });
    tapFloor(scene, beyond.x, beyond.y);
    pass(4000);
    const pet = petButton("Kuro");
    fireEvent.click(pet, { detail: 1 });
    expect(hasHeart(pet)).toBe(false);
    pass(1400);
    expect(hasHeart(pet)).toBe(true);
    expect(Math.hypot(me().x - placeOf(pet).x, me().y - placeOf(pet).y)).toBeLessThan(
      5,
    );
  });

  it("is passed at once by who asked for less motion", () => {
    restores.push(
      swapProperty(window, "matchMedia", (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        addEventListener() {},
        removeEventListener() {},
      })),
    );
    const { scene } = renderPalace();
    tapFloor(scene, beyond.x, beyond.y);
    pass(16);
    expectMeAt(beyond.x, beyond.y);
  });

  it("stops the walk keys from outside", () => {
    renderPalace();
    press("KeyS", 2000);
    expect(me().y).toBeLessThan(shelf.y);
  });

  it.each([
    { code: "KeyS", way: "on", isOut: () => me().y > shelf.y + shelf.height },
    { code: "KeyW", way: "back", isOut: () => me().y < shelf.y },
  ])("lets a player who stopped in it walk $way with $code", ({ code, isOut }) => {
    stopInShelf();
    press(code, 400);
    expect(isOut()).toBe(true);
  });

  it("lets a player who stopped in it go on with a tap", () => {
    const { scene } = stopInShelf();
    tapFloor(scene, beyond.x, beyond.y);
    pass(4000);
    expectMeAt(beyond.x, beyond.y);
  });

  describe("for a pet that is called", () => {
    const callFromBeyond = () => {
      localStorage.setItem("home:pets-still", "true");
      const view = renderPalace({ pets: [kuro] });
      tapFloor(view.scene, 50, 36);
      pass(4000);
      expect(placeOf(petButton("Kuro")).y).toBeGreaterThan(shelf.y + shelf.height);
      openMenu(petButton("Kuro"), 50, 50);
      choose("Call over");
      return view;
    };

    it("is walked through to the player", () => {
      callFromBeyond();
      pass(5000);
      const pet = placeOf(petButton("Kuro"));
      expect(pet.y).toBeLessThan(shelf.y);
      expect(Math.hypot(me().x - pet.x, me().y - pet.y)).toBeLessThan(6);
    });

    it("is left again when the pet is stopped in it", () => {
      callFromBeyond();
      const pet = () => placeOf(petButton("Kuro"));
      for (let frames = 0; frames < 300 && !isInShelf(pet()); frames++) pass(16);
      pass(48);
      // Looking up from the open card ends the walk.
      fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
      pass(32);
      expect(isInShelf(pet())).toBe(true);
      pass(4000);
      expect(isInShelf(pet())).toBe(false);
      const stopped = pet();
      pass(5000);
      expect(pet()).toEqual(stopped);
    });
  });

  it("sets a player who stopped in it beside it once the furniture changes", () => {
    const { view, props } = stopInShelf();
    const place = closedPalace.layout.at(-1)!;
    view.rerender(
      <HomeScene
        {...props}
        layout={[...closedPalace.layout.slice(0, -1), { ...place, x: place.x + 1 }]}
      />,
    );
    pass(50);
    expect(isInShelf(me())).toBe(false);
  });
});

describe("A wall at home", () => {
  const homeType = "TOWN_HOUSE" as const;
  const measuredBed = closedPalace.furniture.find(({ id }) => id === "owned-bed")!;
  /** As near to the front wall of a back room as it goes; the room before it is free there. */
  const layout = recoverHomeLayout(
    [{ id: measuredBed.id, room: "room-1", x: 25, y: 100, rotation: 0 }],
    [measuredBed],
    homeType,
  );
  const atWall = { homeType, furniture: [measuredBed], layout };
  /** The painting's wall before the back room starts here. */
  const WALL = 37;
  const askForStill = () =>
    restores.push(
      swapProperty(window, "matchMedia", (query: string) => ({
        matches: query === "(prefers-reduced-motion: reduce)",
        addEventListener() {},
        removeEventListener() {},
      })),
    );

  it("does not part a player who gets up from the bed", () => {
    const { view, props } = renderHome({ ...atWall, sleepStatus: "ASLEEP" });
    pass(50);
    const bedFoot = figure();
    view.rerender(<HomeScene {...props} sleepStatus="AWAKE" />);
    pass(50);
    const me = figure();
    expect(me.y).toBeLessThan(WALL);
    expect(Math.hypot(me.x - bedFoot.x, me.y - bedFoot.y)).toBeLessThan(7);
  });

  it.each([
    { how: "runs", isStill: false },
    { how: "is there at once", isStill: true },
  ])("does not part a player who $how from the piece they use", ({ isStill }) => {
    if (isStill) askForStill();
    renderHome(atWall);
    expect(figure().y).toBeGreaterThan(WALL);
    clickPiece("Bed: Sleep");
    pass(1300);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    expect(figure().y).toBeLessThan(WALL);
  });

  it("does not part a player from the piece the menu sends them to", () => {
    renderHome(atWall);
    openMenu(screen.getByRole("button", { name: "Bed: Sleep" }), 20, 33);
    choose("Walk there");
    pass(3100);
    expect(figure().y).toBeLessThan(WALL);
    expect(tags()).toEqual(["ESleep"]);
  });

  /** The mansion, whose rooms share thin walls, by the painting's own percentages. */
  const renderMansion = (overrides: Partial<ComponentProps<typeof HomeScene>>) => {
    const { size, aspectRatio } = HOME_ART_PLANS.MANSION;
    const rest = renderHome({ homeType: "MANSION", layout: [], ...overrides });
    const at = ({ style }: HTMLElement) => ({
      x: (Number.parseFloat(style.left) * 100) / size,
      y: (Number.parseFloat(style.top) * 100) / size,
    });
    const walk = (x: number, y: number) => {
      clickAt(rest.scene, x, (y * 4) / 3 / aspectRatio);
      pass(5000);
      const me = at(screen.getByRole("img", { name: "You" }));
      expect(Math.hypot(me.x - x, me.y - y)).toBeLessThan(0.5);
    };
    const me = () => at(screen.getByRole("img", { name: "You" }));
    return { ...rest, at, me, walk };
  };

  it.each([
    { from: "its own room", x: 21, y: 12.8 },
    { from: "beyond the wall", x: 50, y: 60 },
  ])("puts who strokes a pet at it beside the pet, from $from", ({ x, y }) => {
    localStorage.setItem("home:pets-still", "true");
    const { at, me, walk } = renderMansion({ pets: [{ ...kuro, species: "Bear" }] });
    walk(24.4, 12.8);
    openMenu(petButton("Kuro"), 20, 20);
    choose("Call over");
    pass(8000);
    const pet = at(petButton("Kuro"));
    // Right beside the wall between two rooms at 29 percent.
    expect(pet.x).toBeCloseTo(27.3, 0);
    walk(x, y);
    openMenu(petButton("Kuro"), 20, 20);
    choose("Pet");
    pass(1300);
    expect(hasHeart(petButton("Kuro"))).toBe(true);
    expect(me().x).toBeLessThan(29);
    const gap = getHomePetGap(getHomePetHeight("Bear"));
    expect(homeWalkDistance("MANSION", me(), pet)).toBeGreaterThan(gap / 2);
  });

  it("does not put a player on its other side when furniture comes to stand on them", () => {
    const furniture = [measuredBed];
    const { view, props, me, walk } = renderMansion({ furniture });
    const placed = recoverHomeLayout(
      [{ id: measuredBed.id, room: "room-6", x: 100, y: 100, rotation: 0 }],
      furniture,
      "MANSION",
    );
    const ground = getHomePieceBounds(measuredBed, placed[0]!, "MANSION")!.ground;
    const foot = ground.y + ground.height;
    walk(80.2, foot - 0.5);
    view.rerender(<HomeScene {...props} layout={placed} />);
    pass(50);
    // Behind the bed, as its foot is at the wall.
    expect(me().y).toBeLessThan(ground.y);
  });
});

describe("Home in a dialog of its own", () => {
  const pressEscape = () =>
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });

  it("walks with letters and arrows, and uses what is near with E", () => {
    const { scene } = renderHome({ layout: [bed, kitchen] }, ScreenHost);
    fireEvent.keyDown(document.body, { code: "KeyE" });
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(document.body, { code: "KeyS" });
    pass(300);
    fireEvent.keyUp(document.body, { code: "KeyS" });
    const { x, y } = figure();
    expect(y).toBeGreaterThan(54);
    fireEvent.keyDown(scene, { key: "ArrowRight" });
    pass(300);
    expect(figure().x).toBeGreaterThan(x + 4);
  });

  it.each([
    { role: "dialog", state: "open" },
    { role: "dialog", state: undefined },
    { role: "alertdialog", state: "open" },
    { role: "menu", state: "open" },
    { role: "menu", state: undefined },
    { role: "listbox", state: "open" },
  ])("leaves the keys to a $role over it, state $state", ({ role, state }) => {
    renderHome({ layout: [bed, kitchen] }, ScreenHost);
    const close = openOverPage(role, state);
    fireEvent.keyDown(document.body, { code: "KeyE" });
    fireEvent.keyDown(document.body, { code: "KeyS" });
    pass(300);
    expect(figure()).toEqual({ x: 50, y: 50 });
    expect(sceneProps.onKitchen).not.toHaveBeenCalled();
    close();
    fireEvent.keyDown(document.body, { code: "KeyE" });
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
  });

  it("does not walk for letters typed into a field beside it", () => {
    renderHome({}, ({ children }) => (
      <ScreenHost>
        <input aria-label="Message" />
        {children}
      </ScreenHost>
    ));
    fireEvent.keyDown(screen.getByLabelText("Message"), { code: "KeyS" });
    pass(300);
    expect(figure()).toEqual({ x: 50, y: 50 });
    fireEvent.keyDown(document.body, { code: "KeyS" });
    pass(300);
    expect(figure().y).toBeGreaterThan(54);
  });

  it("closes its menu, then its sheet on Escape, and only then the dialog", () => {
    const { scene } = renderHome({}, ScreenHost);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    openMenu(scene, 50, 62);
    pressEscape();
    pass(50);
    expect(screen.queryByRole("menu")).toBeNull();
    expect(screen.getByRole("region", { name: "Settings" })).toBeTruthy();
    pressEscape();
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(onLeaveHost).not.toHaveBeenCalled();
    pressEscape();
    expect(onLeaveHost).toHaveBeenCalledTimes(1);
  });
});

describe("Using furniture at home", () => {
  it("runs to a clicked piece and uses it on arrival, however far it is", () => {
    renderHome();
    clickPiece("Bed: Sleep");
    pass(1000);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
    pass(200);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    // In front of the bed, not on it.
    expectFigureAt(43.6, 33.7);
    pass(2000);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
  });

  it("uses a piece at once on the second click, and only once", () => {
    renderHome();
    clickPiece("Bed: Sleep");
    pass(200);
    clickPiece("Bed: Sleep");
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    const stopped = figure();
    pass(2000);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    expect(figure()).toEqual(stopped);
  });

  it("uses a piece at once from the keyboard", () => {
    renderHome();
    // Enter and Space click without a pointer.
    fireEvent.click(screen.getByRole("button", { name: "Bed: Sleep" }), {
      detail: 0,
    });
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
  });

  it("uses a piece at once for a sleeper, who does not walk either", () => {
    const { scene } = renderHome({ sleepStatus: "ASLEEP", layout: [bed, kitchen] });
    const lying = figure();
    clickAt(scene, 50, 62);
    fireEvent.keyDown(scene, { code: "KeyS" });
    pass(1000);
    expect(figure()).toEqual(lying);
    clickPiece("Kitchen: Open kitchen");
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      what: "a click on the floor",
      act: (scene: HTMLElement) => clickAt(scene, 50, 62),
    },
    {
      what: "a walking key",
      act: (scene: HTMLElement) => {
        fireEvent.keyDown(scene, { code: "KeyS" });
        pass(50);
        fireEvent.keyUp(scene, { code: "KeyS" });
      },
    },
    { what: "the dock", act: () => fireEvent.click(dockButton(/^Farm/)) },
    {
      what: "the settings",
      act: () => fireEvent.click(screen.getByRole("button", { name: "Settings" })),
    },
    {
      what: "managing the home",
      act: () => fireEvent.click(screen.getByRole("button", { name: /Manage home/ })),
    },
    {
      what: "a pet",
      act: () => fireEvent.click(petButton("Kuro"), { detail: 1 }),
    },
    {
      what: "decorating",
      act: () => fireEvent.click(screen.getByRole("button", { name: "Decorate" })),
    },
    {
      what: "the menu",
      act: (scene: HTMLElement) => void openMenu(scene, 50, 62),
    },
  ])("calls the run to a piece off for $what", ({ act: interrupt }) => {
    const { scene } = renderHome({ canDecorate: true, pets: [kuro] });
    clickPiece("Bed: Sleep");
    pass(200);
    interrupt(scene);
    pass(3000);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
  });

  it("uses what is near with E, once per press, and nothing when nothing is near", () => {
    const { view, scene, props } = renderHome({ layout: [bed, kitchen] });
    const pressE = (isRepeat = false) =>
      fireEvent.keyDown(document.body, { code: "KeyE", repeat: isRepeat });
    pressE();
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    expect(sceneProps.onKitchen).toHaveBeenCalledWith(
      screen.getByRole("button", { name: "Kitchen: Open kitchen" }),
    );
    pressE(true);
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    clickAt(scene, 50, 62);
    pass(3100);
    pressE();
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
    // The bed answers as soon as the figure stands at it.
    clickAt(scene, 43.6, 34);
    pass(3100);
    pressE();
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    view.rerender(<HomeScene {...props} sleepStatus="ASLEEP" />);
    pass(50);
    expect(tags()).toEqual(["EWake up"]);
  });

  it("uses what is passed with E instead of what the player ran to", () => {
    renderHome({ layout: [bed, kitchen] });
    clickPiece("Bed: Sleep");
    pass(50);
    fireEvent.keyDown(document.body, { code: "KeyE" });
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    pass(3000);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
  });

  it("goes on running for E with nothing in reach", () => {
    renderHome();
    clickPiece("Bed: Sleep");
    pass(50);
    fireEvent.keyDown(document.body, { code: "KeyE" });
    pass(1200);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
  });

  it.each([
    {
      what: "a pet was pressed",
      drop: () => fireEvent.click(petButton("Kuro"), { detail: 1 }),
    },
    { what: "furniture moved", drop: (move: () => void) => move() },
  ])("forgets a run once $what: names show again and a click runs anew", ({ drop }) => {
    const { view, props } = renderHome({ pets: [kuro] });
    clickPiece("Bed: Sleep");
    pass(100);
    drop(() =>
      view.rerender(<HomeScene {...props} layout={[{ ...bed, x: bed.x + 1 }]} />),
    );
    const piece = screen.getByRole("button", { name: "Bed: Sleep" });
    hover(piece, "mouse");
    pass(350);
    expect(tags()).toContain("Bed: Sleep");
    clickPiece("Bed: Sleep");
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
    pass(1300);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
  });

  it("keeps the looks of a bed that only waits for an answer", () => {
    const { view, props } = renderHome();
    const looks = () => screen.getByRole("button", { name: /^Bed: / }).className;
    expect(looks()).toContain("disabled:opacity-60");
    view.rerender(<HomeScene {...props} isTogglingSleep />);
    expect(looks()).not.toContain("disabled:opacity-60");
  });

  it("does not lift or sink the button in the dock while it waits", () => {
    const { view, props } = renderHome();
    view.rerender(<HomeScene {...props} isTogglingSleep />);
    const looks = dockButton(/^Please/).className.split(" ");
    for (const still of ["translate-y-0!", "scale-100!", "shadow-none!"])
      expect(looks).toContain(`aria-disabled:${still}`);
  });

  it.each([
    { how: "the dock", find: () => dockButton(/^(Sleep|Please|Wake)/) },
    { how: "the bed", find: () => screen.getByRole("button", { name: /^Bed: / }) },
  ])("keeps the focus on $how while the request runs, and takes one press", (entry) => {
    const { view, props } = renderHome();
    const control = entry.find() as HTMLButtonElement;
    act(() => control.focus());
    // Enter clicks without a pointer.
    fireEvent.click(control, { detail: 0 });
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    view.rerender(<HomeScene {...props} isTogglingSleep />);
    // Browsers take the focus from a disabled control.
    expect(control.disabled).toBe(false);
    expect(control.getAttribute("aria-disabled")).toBe("true");
    const place = figure();
    fireEvent.click(control, { detail: 0 });
    fireEvent.click(control, { detail: 1 });
    pass(1300);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    expect(figure()).toEqual(place);
    view.rerender(<HomeScene {...props} sleepStatus="ASLEEP" />);
    expect(entry.find()).toBe(control);
    expect(control.hasAttribute("aria-disabled")).toBe(false);
    expect(document.activeElement).toBe(control);
    fireEvent.click(control, { detail: 0 });
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(2);
    // Where nobody can sleep, for example in a battle, it is really off.
    view.rerender(<HomeScene {...props} sleepStatus="BATTLE" />);
    expect((entry.find() as HTMLButtonElement).disabled).toBe(true);
  });

  it("names a piece the mouse rests on, but not one a finger touches", () => {
    renderHome();
    const piece = screen.getByRole("button", { name: "Bed: Sleep" });
    hover(piece, "touch");
    pass(500);
    expect(tags()).toEqual([]);
    hover(piece, "mouse");
    pass(349);
    expect(tags()).toEqual([]);
    pass(1);
    expect(tags()).toEqual(["Bed: Sleep"]);
    hover(screen.getByRole("group", { name: "Home scene" }), "mouse");
    expect(tags()).toEqual([]);
  });
});

describe("Sleeping at home", () => {
  const secondBed = { ...starterFurniture[0]!, id: "second-bed", name: "Mat" };
  const beds = {
    furniture: [starterFurniture[0]!, secondBed],
    layout: [bed, { ...bed, id: secondBed.id, x: 75 }],
  };
  const letters = () =>
    screen
      .getAllByRole("button", { name: /^(Bed|Mat): / })
      .filter((button) => button.textContent === "zzZ")
      .map((button) => button.getAttribute("data-home-piece"));

  it.each([
    { how: "the nearest bed", chosen: null, bedId: "second-bed", x: 54.7 },
    { how: "the bed that was used", chosen: "Bed", bedId: "owned-bed", x: 43.6 },
  ])("lies down in $how and gets up beside it", ({ chosen, bedId, x }) => {
    const { view, props } = renderHome(beds);
    fireEvent.click(
      chosen
        ? screen.getByRole("button", { name: `${chosen}: Sleep` })
        : dockButton(/^Sleep/),
    );
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    expect(letters()).toEqual([]);
    view.rerender(<HomeScene {...props} sleepStatus="ASLEEP" />);
    pass(50);
    expect(screen.getByRole("img", { name: "You, asleep" })).not.toBeNull();
    expectFigureAt(x, 32.2);
    expect(letters()).toEqual([bedId]);
    view.rerender(<HomeScene {...props} sleepStatus="AWAKE" />);
    pass(50);
    expect(screen.getByRole("img", { name: "You" })).not.toBeNull();
    expectFigureAt(x, 34.4);
    expect(letters()).toEqual([]);
  });
});

describe("The dock at home", () => {
  it.each([
    { label: "Sleep", action: "onSleep" },
    { label: "Storage", action: "onStorage" },
    { label: "Kitchen", action: "onKitchen" },
    { label: "Farm", action: "onFarm" },
  ] as const)("acts at once for $label, also without any furniture", (entry) => {
    renderHome({ furniture: [], layout: [] });
    const button = dockButton(new RegExp(`^${entry.label}`));
    fireEvent.click(button, { detail: 1 });
    expect(sceneProps[entry.action]).toHaveBeenCalledTimes(1);
    // A window gives the focus back to what opened it; sleep and the storage's page do not.
    if (entry.action === "onKitchen" || entry.action === "onFarm")
      expect(sceneProps[entry.action]).toHaveBeenCalledWith(button);
    pass(500);
    expect(figure()).toEqual({ x: 50, y: 50 });
  });

  it.each([
    { sleepStatus: "AWAKE", isTogglingSleep: false, label: "Sleep" },
    { sleepStatus: "AWAKE", isTogglingSleep: true, label: "Please wait…" },
    { sleepStatus: "ASLEEP", isTogglingSleep: false, label: "Wake up" },
    { sleepStatus: "ASLEEP", isTogglingSleep: true, label: "Please wait…" },
  ] as const)("says $label as the bed does", ({ label, ...state }) => {
    renderHome(state);
    expect(dockButton(/^(Sleep|Please|Wake)/).textContent).toBe(label);
    expect(screen.getByRole("button", { name: `Bed: ${label}` })).not.toBeNull();
  });

  it("shows how full the storage is and how many crops are ripe", () => {
    const { view, props } = renderHome({
      hud: {
        ...sceneHud,
        storage: { used: 7, size: 10 },
        farm: { ripe: 3, thirsty: 0 },
      },
    });
    expect(within(dockButton(/^Storage/)).getByText("7/10")).not.toBeNull();
    expect(within(dockButton(/^Farm/)).getByText("3 ripe")).not.toBeNull();
    view.rerender(
      <HomeScene
        {...props}
        hud={{ ...sceneHud, storage: undefined, farm: { ripe: 0, thirsty: 0 } }}
      />,
    );
    expect(dockButton(/^Storage/).textContent).toBe("Storage");
    expect(dockButton(/^Farm/).textContent).toBe("Farm");
  });
});

describe("What waits at a garden", () => {
  const waiting = (ripe: number, thirsty: number) => ({
    layout: sceneProps.layout,
    hud: { ...sceneHud, farm: { ripe, thirsty } },
  });
  const bubbles = () => [
    ...document.querySelectorAll<HTMLElement>("[data-home-bubble]"),
  ];
  const garden = (name = /^Garden/) => screen.getByRole("button", { name });

  it.each([
    {
      ripe: 1,
      thirsty: 0,
      says: "1 crop ready to harvest",
      use: "Harvest",
      shows: [""],
    },
    {
      ripe: 3,
      thirsty: 0,
      says: "3 crops ready to harvest",
      use: "Harvest",
      shows: ["3"],
    },
    { ripe: 0, thirsty: 1, says: "1 plant to water", use: "Water", shows: [""] },
    {
      ripe: 3,
      thirsty: 2,
      says: "3 crops ready to harvest, 2 plants to water",
      use: "Harvest",
      shows: ["3", "2"],
    },
  ])("tells of $ripe ripe and $thirsty thirsty plants", (entry) => {
    renderHome(waiting(entry.ripe, entry.thirsty));
    expect(garden().ariaLabel).toBe(`Garden: ${entry.says}. Open farm`);
    const [bubble, ...others] = bubbles();
    expect(others).toHaveLength(0);
    expect(
      [...bubble!.querySelectorAll("[data-farm-tasks]")].map(
        ({ textContent }) => textContent ?? "",
      ),
    ).toEqual([...entry.shows]);
    expect(openMenu(garden(), 50, 50)[0]).toBe(entry.use);
  });

  it("shows nothing while nothing waits, and no longer once it is done", () => {
    const { view, props } = renderHome(waiting(2, 0));
    expect(bubbles()).toHaveLength(1);
    view.rerender(<HomeScene {...props} {...waiting(0, 0)} />);
    expect(bubbles()).toHaveLength(0);
    expect(garden().ariaLabel).toBe("Garden: Open farm");
    expect(openMenu(garden(), 50, 50)[0]).toBe("Farm");
  });

  it("marks every garden", () => {
    const second = { ...starterFurniture[3]!, id: "second-garden" };
    renderHome({
      ...waiting(1, 0),
      furniture: [...starterFurniture, second],
      layout: [
        ...sceneProps.layout,
        { ...sceneProps.layout[3]!, id: second.id, x: 14 },
      ],
    });
    expect(bubbles().map((bubble) => bubble.dataset.homePiece)).toEqual([
      "owned-garden",
      "second-garden",
    ]);
  });

  it("opens the farm from its bubble as from the garden, after the run", () => {
    renderHome(waiting(1, 0));
    const [bubble] = bubbles();
    // Its garden keeps the focus.
    expect(fireEvent.mouseDown(bubble!)).toBe(false);
    fireEvent.click(bubble!, { detail: 1 });
    expect(sceneProps.onFarm).not.toHaveBeenCalled();
    pass(1300);
    expect(sceneProps.onFarm).toHaveBeenCalledTimes(1);
    expect(sceneProps.onFarm).toHaveBeenCalledWith(garden());
  });

  it("makes way for the use tag of the garden in reach", () => {
    renderHome(waiting(1, 0));
    openMenu(garden(), 50, 50);
    choose("Walk there");
    expect(bubbles()[0]!.classList.contains("opacity-0")).toBe(false);
    pass(3100);
    expect(bubbles()[0]!.classList.contains("opacity-0")).toBe(true);
    expect(document.querySelector("kbd")?.parentElement?.textContent).toBe("EHarvest");
  });

  it("shows again while the mouse rests on something else and the use tag is away", () => {
    renderHome({ ...waiting(1, 0), pets: [kuro] });
    openMenu(garden(), 50, 50);
    choose("Walk there");
    pass(3100);
    hover(petButton("Kuro"), "mouse");
    pass(350);
    expect(tags()).toEqual(["Kuro"]);
    expect(bubbles()[0]!.classList.contains("opacity-0")).toBe(false);
    hover(garden(), "mouse");
    pass(350);
    expect(tags()).toEqual(["EHarvest"]);
    expect(bubbles()[0]!.classList.contains("opacity-0")).toBe(true);
  });

  it("opens the farm at once on a second press during the run", () => {
    renderHome(waiting(1, 0));
    fireEvent.click(bubbles()[0]!, { detail: 1 });
    // The figure has the garden in reach before it arrives.
    for (let k = 0; k < 40 && !document.querySelector("kbd"); k++) pass(32);
    expect(sceneProps.onFarm).not.toHaveBeenCalled();
    fireEvent.click(bubbles()[0]!, { detail: 1 });
    expect(sceneProps.onFarm).toHaveBeenCalledTimes(1);
  });

  it("does not open the farm when two fingers let go over a bubble", () => {
    const { scene } = renderHome(waiting(1, 0));
    const [bubble] = bubbles();
    firePointerEvent(bubble!, "pointerdown", 1, 100, 100);
    firePointerEvent(scene, "pointerdown", 2, 200, 200);
    fireEvent.click(bubble!, { detail: 1 });
    pass(1500);
    expect(sceneProps.onFarm).not.toHaveBeenCalled();
  });

  it("has the garden's menu on the bubble too", () => {
    renderHome(waiting(1, 0));
    expect(openMenu(bubbles()[0]!, 50, 50)).toEqual(["Harvest", "Walk there"]);
  });

  it("answers the mouse with the garden's name above it", () => {
    renderHome(waiting(1, 0));
    hover(bubbles()[0]!, "mouse");
    pass(350);
    expect(tags()).toEqual(["Garden: Harvest"]);
    const tag = screen.getByText("Garden: Harvest").parentElement!;
    expect(tag.style.transform).toContain("--font-scale");
  });

  it("lets the bed glow only for ripe crops", () => {
    const { view, props } = renderHome(waiting(1, 0));
    expect(garden().hasAttribute("data-glowing")).toBe(true);
    view.rerender(<HomeScene {...props} {...waiting(0, 1)} />);
    expect(garden().hasAttribute("data-glowing")).toBe(false);
  });

  it("stays away while decorating", () => {
    renderHome({ ...waiting(1, 1), canDecorate: true });
    fireEvent.click(screen.getByRole("button", { name: "Decorate" }));
    expect(screen.getByRole("button", { name: "Move Garden" })).not.toBeNull();
    expect(bubbles()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(bubbles()).toHaveLength(1);
  });
});

describe("Settings at home", () => {
  it("keeps the choice to skip walking and then uses furniture at once", () => {
    renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    const walking = screen.getByRole("switch", { name: "Walk to furniture" });
    expect(walking.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(walking);
    expect(walking.getAttribute("aria-checked")).toBe("false");
    expect(localStorage.getItem("home:skip-walking")).toBe("true");
    cleanup();
    renderHome();
    clickPiece("Bed: Sleep");
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    pass(500);
    expect(figure()).toEqual({ x: 50, y: 50 });
  });

  it("keeps the choice for still pets, who then stay where they are", () => {
    // A draw that sends a pet wandering.
    vi.spyOn(Math, "random").mockReturnValue(0.6);
    renderHome({ pets: [kuro] });
    const start = petAt("Kuro");
    pass(4000);
    expect(petAt("Kuro")).not.toEqual(start);
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("switch", { name: "Pets move about" }));
    expect(localStorage.getItem("home:pets-still")).toBe("true");
    cleanup();
    renderHome({ pets: [kuro] });
    pass(10_000);
    expect(petAt("Kuro")).toEqual(start);
  });

  it("offers no choice about pets without any", () => {
    renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    expect(screen.getAllByRole("switch").map((entry) => entry.ariaLabel)).toEqual([
      "Walk to furniture",
    ]);
  });

  it("closes again and gives the focus back to its button", () => {
    renderHome();
    const button = screen.getByRole("button", { name: "Settings" });
    fireEvent.click(button);
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(
      screen.getByRole("region", { name: "Settings" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "Close Settings" }));
    expect(screen.queryByRole("region", { name: "Settings" })).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it.each([
    {
      how: "a key",
      walk: (scene: HTMLElement) => fireEvent.keyDown(scene, { code: "KeyS" }),
    },
    {
      how: "a click on the floor",
      walk: (scene: HTMLElement) => clickAt(scene, 50, 62),
    },
  ])("explains walking until the first walk by $how, and never again", ({ walk }) => {
    const { scene } = renderHome();
    expect(screen.getByText(WALK_HINT)).not.toBeNull();
    walk(scene);
    expect(screen.queryByText(WALK_HINT)).toBeNull();
    cleanup();
    renderHome();
    expect(screen.queryByText(WALK_HINT)).toBeNull();
  });
});

describe("The menu at home", () => {
  it("offers the floor to walk to, to decorate and to see from afar", () => {
    const { scene } = renderHome({ canDecorate: true });
    expect(openMenu(scene, 50, 62)).toEqual([
      "Walk here",
      "Decorate",
      "Show the whole house",
    ]);
    choose("Walk here");
    pass(3100);
    expectFigureAt(50, 62);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    openMenu(scene, 20, 62);
    choose("Show the whole house");
    expect(sceneCamera(scene)).toEqual({ x: 0, y: 0, scale: 0.333333 });
    openMenu(scene, 20, 62);
    choose("Decorate");
    expect(screen.getByRole("button", { name: "Move Bed" })).not.toBeNull();
  });

  it.each([
    { name: "Bed: Sleep", action: "onSleep" },
    { name: "Armory: Open storage", action: "onStorage" },
    { name: "Kitchen: Open kitchen", action: "onKitchen" },
    { name: "Garden: Open farm", action: "onFarm" },
  ] as const)("runs to use $name from its menu", ({ name, action }) => {
    renderHome({ layout: sceneProps.layout });
    const piece = screen.getByRole("button", { name });
    const [use, ...rest] = openMenu(piece, 20, 20);
    expect(rest).toEqual(["Walk there"]);
    choose(use!);
    expect(sceneProps[action]).not.toHaveBeenCalled();
    pass(1300);
    expect(sceneProps[action]).toHaveBeenCalledTimes(1);
  });

  it("only walks to a piece for Walk there", () => {
    renderHome();
    openMenu(screen.getByRole("button", { name: "Bed: Sleep" }), 45, 25);
    choose("Walk there");
    pass(3100);
    expectFigureAt(43.6, 33.7);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
  });

  it("has a menu for furniture without a use, which can be picked to move", () => {
    const { scene } = renderHome({
      canDecorate: true,
      furniture: [rugDefinition],
      layout: [{ id: rugDefinition.id, x: 50, y: 50, rotation: 0 }],
    });
    const rug = scene.querySelector<HTMLElement>('[data-home-piece="owned-rug"]')!;
    expect(openMenu(rug, 50, 40)).toEqual(["Walk there", "Move or turn"]);
    expect(within(screen.getByRole("menu")).getByText("Woven Rug")).not.toBeNull();
    choose("Move or turn");
    expect(
      screen
        .getByRole("button", { name: "Move Woven Rug" })
        .getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("offers the player sleep and other gear", () => {
    const { scene } = renderHome();
    expect(openMenu(scene, 50, 47)).toEqual(["Sleep", "Change gear"]);
    choose("Sleep");
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    openMenu(scene, 50, 47);
    choose("Change gear");
    expect(onNavigate).toHaveBeenCalledWith("/items");
  });

  it("is about the player where they stand in front of furniture or a pet", () => {
    renderHome({ pets: [kuro] });
    const piece = screen.getByRole("button", { name: "Bed: Sleep" });
    const pet = petButton("Kuro");
    const rightClick = (target: HTMLElement, x: number, y: number) => {
      fireEvent.contextMenu(target, { button: 2, clientX: x * 9, clientY: y * 6.75 });
      const [first] = screen.getAllByRole("menuitem").map((item) => item.textContent);
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      return first?.trim();
    };
    expect(rightClick(piece, 50, 47)).toBe("Sleep");
    expect(screen.queryByRole("menu")).toBeNull();
    fireEvent.contextMenu(piece, { button: 2, clientX: 450, clientY: 317 });
    expect(within(screen.getByRole("menu")).getByText("You")).not.toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    // Beside the player it is about the piece, and so it is for the menu key.
    fireEvent.contextMenu(piece, { button: 2, clientX: 400, clientY: 170 });
    expect(within(screen.getByRole("menu")).getByText("Bed")).not.toBeNull();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    for (const form of MENU_KEY_FORMS) {
      sendContextMenu(piece, form, 450, 317);
      expect(within(screen.getByRole("menu")).getByText("Bed")).not.toBeNull();
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    }
    // This pet stands in front of the player.
    expect(petAt("Kuro").y).toBeGreaterThan(figure().y);
    expect(rightClick(pet, 50, 47)).toBe("Pet");
  });

  it("offers no sleep to somebody who is neither awake nor asleep", () => {
    const { scene } = renderHome({ sleepStatus: "HOSPITALIZED" });
    const isOff = (name: string) =>
      screen.getByRole("menuitem", { name }).getAttribute("aria-disabled") === "true";
    openMenu(scene, 50, 47);
    expect(isOff("Sleep")).toBe(true);
    expect(isOff("Change gear")).toBe(false);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    openMenu(screen.getByRole("button", { name: "Bed: Sleep" }), 45, 25);
    expect(isOff("Sleep")).toBe(true);
    expect(isOff("Walk there")).toBe(false);
  });

  it.each(["AWAKE", "ASLEEP"] as const)(
    "opens a pet's card with the focus in it while the player is %s",
    (sleepStatus) => {
      renderHome({ pets: [kuro], sleepStatus });
      openMenu(petButton("Kuro"), 70, 52);
      choose("Feed and more");
      const card = screen.getByRole("region", { name: "Kuro's card" });
      pass(50);
      expect(document.activeElement).toBe(card);
      expect(onNavigate).not.toHaveBeenCalled();
      fireEvent.click(screen.getByRole("button", { name: "Close card" }));
      expect(document.activeElement).toBe(
        within(screen.getByRole("list", { name: "Your pets" })).getByRole("button"),
      );
    },
  );

  it("lets a pet be petted or called over", () => {
    const { scene } = renderHome({ pets: [kuro] });
    const pet = petButton("Kuro");
    openMenu(pet, 54, 52);
    expect(within(screen.getByRole("menu")).getByText("Kuro")).not.toBeNull();
    choose("Pet");
    pass(1300);
    expect(hasHeart(pet)).toBe(true);
    clickAt(scene, 50, 80);
    pass(3100);
    const before = petAt("Kuro");
    expect(before.y).toBeLessThan(60);
    openMenu(pet, 54, 52);
    choose("Call over");
    pass(3000);
    const { x, y } = petAt("Kuro");
    expect(Math.hypot(x - 50, y - 80)).toBeLessThan(6);
  });

  it("opens on a long press, which then does not walk", () => {
    const { scene } = renderHome();
    const press = (type: string) => fireEvent(scene, touchEvent(type, 450, 418));
    press("pointerdown");
    pass(600);
    expect(screen.queryByRole("menu")).toBeNull();
    pass(200);
    expect(screen.getByRole("menuitem", { name: "Walk here" })).not.toBeNull();
    press("pointerup");
    fireClick(scene, 50, 62);
    pass(1000);
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
    expect(figure()).toEqual({ x: 50, y: 50 });
  });
});

describe("Pets at home", () => {
  it("opens and closes a pet's card from its portrait", () => {
    renderHome({ pets: [kuro, shiro] });
    const portrait = within(screen.getByRole("list", { name: "Your pets" })).getByRole(
      "button",
      { name: /^Kuro/ },
    );
    fireEvent.click(portrait);
    expect(screen.getByRole("region", { name: "Kuro's card" })).not.toBeNull();
    expect(portrait.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(portrait);
    expect(screen.queryByRole("region", { name: "Kuro's card" })).toBeNull();
    fireEvent.click(portrait);
    fireEvent.click(screen.getByRole("button", { name: "Close card" }));
    expect(screen.queryByRole("region", { name: "Kuro's card" })).toBeNull();
    expect(document.activeElement).toBe(portrait);
    fireEvent.click(portrait);
    fireEvent.click(screen.getByRole("button", { name: /^Shiro/ }));
    expect(screen.queryByRole("region", { name: "Kuro's card" })).toBeNull();
    expect(screen.getByRole("region", { name: "Shiro's card" })).not.toBeNull();
  });

  it("leaves the focus in the picture when a card closes while the player walks", () => {
    const { scene } = renderHome({ pets: [kuro] });
    fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
    act(() => scene.focus());
    fireEvent.click(screen.getByRole("button", { name: "Close card" }));
    expect(document.activeElement).toBe(scene);
  });

  it("does not open a pet's card again after decorating", () => {
    renderHome({ pets: [kuro], canDecorate: true });
    fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
    fireEvent.click(screen.getByRole("button", { name: "Decorate" }));
    fireEvent.click(screen.getByRole("button", { name: /^Cancel/ }));
    expect(screen.getByRole("button", { name: "Decorate" })).not.toBeNull();
    expect(screen.queryByRole("region", { name: "Kuro's card" })).toBeNull();
  });

  it("walks up to a clicked pet and pets it", () => {
    renderHome({ pets: [kuro] });
    const pet = petButton("Kuro");
    const { x, y } = petAt("Kuro");
    fireEvent.click(pet, { detail: 1 });
    expect(hasHeart(pet)).toBe(false);
    pass(1300);
    expect(hasHeart(pet)).toBe(true);
    const me = figure();
    expect(me.x).toBeLessThan(x);
    expect(Math.hypot(me.x - x, me.y - y)).toBeLessThan(5);
  });

  it("pets a pet that is near with E", () => {
    renderHome({ pets: [kuro] });
    const { x, y } = petAt("Kuro");
    clickAt(screen.getByRole("group", { name: "Home scene" }), x - 2, y);
    pass(3100);
    expect(tags()).toEqual(["EPet Kuro"]);
    fireEvent.keyDown(document.body, { code: "KeyE" });
    expect(hasHeart(petButton("Kuro"))).toBe(true);
  });

  it("names and strokes the nearest of several pets", () => {
    localStorage.setItem("home:pets-still", "true");
    const view = renderHome({ pets: [kuro, shiro] });
    clickAt(view.scene, 50, 58);
    pass(3100);
    openMenu(petButton("Kuro"), 20, 20);
    choose("Call over");
    openMenu(petButton("Shiro"), 20, 20);
    choose("Call over");
    pass(4000);
    // Both are in reach, one at each side; a small step does not change who is meant.
    const { scene } = view;
    const { x, y } = figure();
    expect(tags()).toEqual(["EPet Kuro"]);
    clickAt(scene, x - 0.3, y);
    pass(3100);
    expect(tags()).toEqual(["EPet Kuro"]);
    clickAt(scene, x - 1, y);
    pass(3100);
    expect(tags()).toEqual(["EPet Shiro"]);
    fireEvent.keyDown(document.body, { code: "KeyE" });
    expect(hasHeart(petButton("Shiro"))).toBe(true);
    expect(hasHeart(petButton("Kuro"))).toBe(false);
  });

  it("keeps a name of full length without a space inside its tag, button and menu", () => {
    const name = "W".repeat(PET_NAME_MAX_LENGTH);
    const { scene } = renderHome({ pets: [{ ...kuro, name }] });
    const pet = petButton(name);
    openMenu(pet, 50, 50);
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText(name)).not.toBeNull();
    // There is no layout here; these end a word, and the box, at its greatest width.
    expect(menu.className).toContain("wrap-anywhere");
    expect(menu.className).toContain(
      "max-w-(--radix-context-menu-content-available-width)",
    );
    choose("Call over");
    pass(4000);
    const key = within(scene).getByText("E");
    expect(key.className).toContain("shrink-0");
    expect(key.parentElement!.className).toContain("max-w-[60cqw]");
    // The name alone is cut off, never the key before it.
    const label = within(scene).getByText(`Pet ${name}`);
    expect(label.parentElement).toBe(key.parentElement);
    expect(label.className).toContain("truncate");
    const thumb = screen
      .getAllByRole("button", { name: `Pet ${name}` })
      .find((button) => button !== pet)!;
    expect(thumb.className).toContain("wrap-anywhere");
  });

  it("writes nothing that all of a pet inherits while the pet only breathes", () => {
    const { view, props } = renderHome({ pets: [kuro] });
    pass(5000);
    const pet = petButton("Kuro");
    const body = pet.querySelector<HTMLElement>(".origin-bottom")!;
    const place = pet.getAttribute("style");
    const names: string[] = [];
    const write = CSSStyleDeclaration.prototype.setProperty;
    vi.spyOn(CSSStyleDeclaration.prototype, "setProperty").mockImplementation(function (
      this: CSSStyleDeclaration,
      name,
      value,
      priority,
    ) {
      if (this === pet.style) names.push(name);
      write.call(this, name, value, priority);
    });
    const breaths = new Set<string>();
    for (let frame = 0; frame < 30; frame++) {
      pass(16);
      breaths.add(body.style.transform);
    }
    expect(breaths.size).toBeGreaterThan(20);
    expect(names).toEqual([]);
    expect(pet.getAttribute("style")).toBe(place);
    // Drawing the page again takes neither its place nor its pose away.
    const pose = body.style.transform;
    view.rerender(<HomeScene {...props} isTogglingSleep />);
    expect(pet.getAttribute("style")).toBe(place);
    expect(body.style.transform).toBe(pose);
  });
});

describe("Six pets at home", () => {
  /** A pet's picture in percent of the property, and its place among what stands there. */
  const pictureOf = ({ style }: HTMLElement) => ({
    x: Number.parseFloat(style.left),
    y: Number.parseFloat(style.top),
    width: Number.parseFloat(style.width),
    height: Number.parseFloat(style.height),
    layer: Number(style.zIndex),
  });
  /** From one pet to another; they stand apart from 1, half the picture of the larger one. */
  const stepsApart = (homeType: HomeType, name: string, other: string) => {
    const [a, b] = [pictureOf(petButton(name)), pictureOf(petButton(other))];
    return (
      Math.hypot((a.x - b.x) * HOME_ART_PLANS[homeType].aspectRatio, a.y - b.y) /
      (Math.max(a.height, b.height) / 2)
    );
  };
  const expectApart = (homeType: HomeType, names: string[]) => {
    for (const [index, name] of names.entries())
      for (const other of names.slice(index + 1))
        expect(stepsApart(homeType, name, other)).toBeGreaterThan(0.999);
  };
  const names = Array.from({ length: 6 }, (_, index) => `Pet${index + 1}`);
  const starters = {
    furniture: closedPalace.furniture,
    layout: sceneProps.layout.slice(0, 3),
  };
  const call = (name: string) => {
    openMenu(petButton(name), 20, 20);
    choose("Call over");
  };

  it.each(HomeTypes)(
    "keep off the middle of what a sleeper presses in %s",
    (homeType) => {
      renderHome({ ...starters, homeType, pets: sixPets, sleepStatus: "ASLEEP" });
      pass(3000);
      // The first is the active one, which goes to its owner's bed.
      expectApart(homeType, names.slice(1));
      for (const label of [/^Bed: /, /^Armory: /, /^Kitchen: /]) {
        const piece = pictureOf(screen.getByRole("button", { name: label }));
        const middle = { x: piece.x + piece.width / 2, y: piece.y + piece.height / 2 };
        const over = names.filter((name) => {
          const pet = pictureOf(petButton(name));
          return (
            pet.layer > piece.layer &&
            Math.abs(middle.x - pet.x) < pet.width / 2 &&
            middle.y > pet.y - 0.9 * pet.height &&
            middle.y < pet.y + 0.1 * pet.height
          );
        });
        expect(over).toEqual([]);
      }
    },
  );

  it.each(["AWAKE", "ASLEEP"] as const)(
    "each come to a place of their own when called by somebody %s",
    (sleepStatus) => {
      localStorage.setItem("home:pets-still", "true");
      renderHome({ pets: sixPets, sleepStatus });
      const { x, y } = figure();
      for (const name of names) call(name);
      pass(8000);
      expectApart("TOWN_HOUSE", names);
      for (const name of names) {
        const pet = petAt(name);
        expect(Math.hypot((pet.x - x) * 1.5, pet.y - y)).toBeLessThan(25);
      }
    },
  );

  it("come to the player's right first, as a single pet does", () => {
    localStorage.setItem("home:pets-still", "true");
    const { scene } = renderHome({ pets: [kuro, shiro] });
    clickAt(scene, 50, 80);
    pass(3100);
    call("Kuro");
    call("Shiro");
    pass(4000);
    const { x } = figure();
    expect(petAt("Kuro").x).toBeGreaterThan(x + 1);
    expect(petAt("Shiro").x).toBeLessThan(x - 1);
  });

  it.each(names)("come within reach when only %s is called", (name) => {
    localStorage.setItem("home:pets-still", "true");
    const { scene } = renderHome({ pets: sixPets });
    clickAt(scene, 50, 68);
    pass(3100);
    call(name);
    pass(4000);
    expect(petAt(name).x).toBeGreaterThan(figure().x + 1);
    expect(tags()).toEqual([`EPet ${name}`]);
  });

  it.each([
    { homeType: "TOWN_HOUSE", y: 68 },
    { homeType: "STUDIO_APARTMENT", y: null },
  ] as const)("keep one tiny pet to each side in $homeType", ({ homeType, y }) => {
    localStorage.setItem("home:pets-still", "true");
    const pets = [kuro, shiro].map((pet) => ({ ...pet, species: "Mouse" }));
    const { scene } = renderHome({ homeType, layout: [], pets });
    if (y) clickAt(scene, 50, y);
    pass(3100);
    for (const { name } of pets) {
      call(name);
      pass(6000);
    }
    const me = pictureOf(screen.getByRole("img", { name: "You" }));
    const [first, second] = [
      pictureOf(petButton("Kuro")),
      pictureOf(petButton("Shiro")),
    ];
    // Both stand as far to the side as a pet alone does.
    expect(first.x).toBeGreaterThan(me.x);
    expect((me.x - second.x) / (first.x - me.x)).toBeGreaterThan(0.7);
    expect(Math.abs(second.y - first.y)).toBeLessThan(0.2 * me.height);
  });

  it("come from a few steps away when called, and can be stroked then", () => {
    localStorage.setItem("home:pets-still", "true");
    const { scene } = renderHome({ pets: [{ ...kuro, species: "Mouse" }] });
    clickAt(scene, 50, 68);
    pass(3100);
    call("Kuro");
    pass(4000);
    const pet = petAt("Kuro");
    // Four steps of the town house; a tiny pet can be stroked from a little over three.
    const steps =
      (4 * homeFigureScale("TOWN_HOUSE")) / HOME_ART_PLANS.TOWN_HOUSE.aspectRatio;
    // Its tag stays a little longer than it takes to earn it, so the player comes from afar.
    for (const away of [3 * steps, steps]) {
      clickAt(scene, pet.x - away, pet.y);
      pass(3100);
    }
    expect(petAt("Kuro")).toEqual(pet);
    expect(tags()).toEqual([]);
    call("Kuro");
    pass(3000);
    expect(petAt("Kuro").x).toBeLessThan(pet.x - 0.5);
    expect(tags()).toEqual(["EPet Kuro"]);
  });

  it("answer where they stand when called again", () => {
    localStorage.setItem("home:pets-still", "true");
    const { scene } = renderHome({ pets: sixPets });
    clickAt(scene, 50, 62);
    pass(3100);
    for (const name of names) call(name);
    pass(8000);
    const places = names.map(petAt);
    for (const name of names) {
      const heart = petButton(name).querySelector(".lucide-heart")!;
      call(name);
      pass(50);
      // A new heart, so it was heard.
      expect(petButton(name).contains(heart)).toBe(false);
      expect(hasHeart(petButton(name))).toBe(true);
    }
    pass(4000);
    expect(names.map(petAt)).toEqual(places);
  });

  it("stand apart too where no place beside the player is free", () => {
    localStorage.setItem("home:pets-still", "true");
    const pets = [kuro, shiro].map((pet) => ({ ...pet, species: "Bear" }));
    const { scene } = renderHome({ homeType: "NONE", layout: [], pets });
    // A corner of the tent, too narrow for a large pet to either side and below.
    clickAt(scene, 77.3, 24.2);
    pass(4000);
    const me = pictureOf(screen.getByRole("img", { name: "You" }));
    const unit = HOME_ART_PLANS.NONE.size / 100;
    expect(me.x / unit).toBeCloseTo(77.3, 0);
    expect(me.y / unit).toBeCloseTo(24.2, 0);
    for (const { name } of pets) {
      call(name);
      pass(6000);
    }
    expectApart("NONE", ["Kuro", "Shiro"]);
  });

  it("come to the next place when another pet has the first", () => {
    localStorage.setItem("home:pets-still", "true");
    const { scene } = renderHome({ pets: sixPets });
    clickAt(scene, 50, 68);
    pass(3100);
    // The second is called while the first is still on its way.
    call("Pet5");
    call("Pet3");
    pass(6000);
    const { x, y } = figure();
    expect(petAt("Pet5").x).toBeGreaterThan(x + 1);
    expect(petAt("Pet3").x).toBeLessThan(x - 1);
    expect(Math.abs(petAt("Pet3").y - y)).toBeLessThan(1);
  });

  const blocked = [
    {
      what: "furniture",
      me: { x: 50, y: 42 },
      home: withTable({ x: 57, y: 45.5 }, 30, 50),
    },
    // The ground beyond this wall is close to the first place.
    { what: "a wall", me: { x: 35, y: 48 }, home: {} },
  ];
  it.each([
    ...blocked.map((entry) => ({ ...entry, who: "one of two", pets: [kuro, shiro] })),
    ...blocked.map((entry) => ({ ...entry, who: "the only one", pets: [kuro] })),
  ])("come to the next place when $what is at the first: $who", (entry) => {
    const { me, home, pets } = entry;
    localStorage.setItem("home:pets-still", "true");
    const { scene } = renderHome({
      pets: pets.map((pet) => ({ ...pet, species: "Bear" })),
      ...home,
    });
    clickAt(scene, me.x, me.y);
    pass(3100);
    call("Kuro");
    pass(6000);
    expect(petAt("Kuro").x).toBeLessThan(figure().x - 1);
    expect(tags()).toEqual(["EPet Kuro"]);
  });

  it("go to a place of their own from beside the player when another has theirs", () => {
    localStorage.setItem("home:pets-still", "true");
    const pets = [{ ...kuro, isActive: true }, shiro].map((pet) => ({
      ...pet,
      species: "Hound",
    }));
    const { scene } = renderHome({ pets });
    clickAt(scene, 50, 80);
    pass(3100);
    call("Shiro");
    pass(4000);
    // Free to move, the active pet follows its owner and stops where Shiro stands.
    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("switch", { name: "Pets move about" }));
    pass(1400);
    fireEvent.click(screen.getByRole("switch", { name: "Pets move about" }));
    fireEvent.click(screen.getByRole("button", { name: "Close Settings" }));
    expect(stepsApart("TOWN_HOUSE", "Kuro", "Shiro")).toBeLessThan(0.9);
    // Near enough for Kuro to answer on the spot, were it free.
    const met = petAt("Kuro");
    clickAt(scene, met.x - 3, met.y);
    pass(1500);
    expect(tags()).toEqual([expect.stringMatching(/^EPet /)]);
    call("Kuro");
    pass(2500);
    expectApart("TOWN_HOUSE", ["Kuro", "Shiro"]);
  });

  it("come to the player's side of a wall", () => {
    localStorage.setItem("home:pets-still", "true");
    const { scene } = renderHome({ pets: [{ ...kuro, species: "Bear" }] });
    // The east wall of the hall is right beside the player.
    clickAt(scene, 60.3, 45);
    pass(3100);
    call("Kuro");
    pass(6000);
    const pet = petAt("Kuro");
    expect(Math.hypot(pet.x - figure().x, pet.y - figure().y)).toBeLessThan(7);
    expect(pet.x).toBeLessThan(62);
  });

  it("show the one whose card is open over the others, but not over furniture", () => {
    localStorage.setItem("home:pets-still", "true");
    const pets = [kuro, shiro, { ...shiro, id: "pet-chibi", name: "Chibi" }];
    const { scene, view, props } = renderHome({ pets });
    clickAt(scene, 50, 42);
    pass(3100);
    for (const { name } of pets) call(name);
    pass(4000);
    const layer = (name: string) => pictureOf(petButton(name)).layer;
    // The third stands a row below the first, and before it.
    expect(layer("Chibi")).toBeGreaterThan(layer("Kuro"));
    const own = layer("Kuro");
    const portrait = () =>
      within(screen.getByRole("list", { name: "Your pets" })).getByRole("button", {
        name: /^Kuro/,
      });
    fireEvent.click(portrait());
    pass(50);
    expect(layer("Kuro")).toBeGreaterThan(layer("Chibi"));
    fireEvent.click(portrait());
    pass(50);
    expect(layer("Kuro")).toBe(own);
    // A low table between the two stays before the first one.
    const [pet, other] = [petAt("Kuro"), petAt("Chibi")];
    view.rerender(
      <HomeScene {...props} {...withTable({ x: pet.x, y: (pet.y + other.y) / 2 })} />,
    );
    pass(50);
    fireEvent.click(portrait());
    pass(50);
    const tableLayer = Number(
      document.querySelector<HTMLElement>('[data-home-piece="owned-table"]')!.style
        .zIndex,
    );
    expect(tableLayer).toBeGreaterThan(own);
    expect(tableLayer).toBeLessThan(layer("Chibi"));
    expect(layer("Kuro")).toBeLessThan(tableLayer);
  });

  it("keep the one whose card is open behind a wall before it", () => {
    localStorage.setItem("home:pets-still", "true");
    const pets = [kuro, shiro].map((pet) => ({ ...pet, species: "Bear" }));
    const { scene } = renderHome({ pets });
    for (const [name, y] of [
      ["Kuro", 35.6],
      ["Shiro", 44.9],
    ] as const) {
      clickAt(scene, 22, y);
      pass(3100);
      call(name);
      pass(6000);
    }
    const layer = (name: string) => pictureOf(petButton(name)).layer;
    const { foreground, size } = HOME_ART_PLANS.TOWN_HOUSE;
    const wall = foreground.find(({ depth }) => depth > 44 && depth < 45)!;
    const wallLayer = Math.round((wall.depth * size) / 10);
    const own = layer("Kuro");
    expect(own).toBeLessThan(wallLayer);
    expect(layer("Shiro")).toBeGreaterThan(wallLayer);
    fireEvent.click(
      within(screen.getByRole("list", { name: "Your pets" })).getByRole("button", {
        name: /^Kuro/,
      }),
    );
    pass(50);
    expect(layer("Kuro")).toBeGreaterThan(own);
    expect(layer("Kuro")).toBeLessThan(wallLayer);
  });
});

describe("A press on a pet at home", () => {
  /** The pet as drawn: 20 pixels wide, in a larger area for fingers. */
  const drawAt = (name: string, left: number, top: number) => {
    const pet = petButton(name);
    pet.getBoundingClientRect = () => new DOMRect(left, top, 20, 20);
    return pet;
  };
  const piece = (name: RegExp) => screen.getByRole("button", { name });
  const press = (target: HTMLElement, x: number, y: number, stack: Element[]) => {
    stackUnderPointer = [target, ...stack];
    tap(target, x, y);
  };

  it("wakes a sleeper whose bed lies below it, once", () => {
    const { view, props } = renderHome({
      pets: [kuro],
      layout: [bed, kitchen],
      sleepStatus: "ASLEEP",
    });
    pass(1000);
    const pet = drawAt("Kuro", 400, 300);
    const stack = [piece(/^Bed: /)];
    press(pet, 410, 310, stack);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    pass(600);
    view.rerender(<HomeScene {...props} sleepStatus="AWAKE" />);
    pass(50);
    press(pet, 410, 310, stack);
    pass(2000);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
    expect(hasHeart(pet)).toBe(false);
    // After that it is the pet's again.
    press(pet, 410, 310, stack);
    pass(2000);
    expect(hasHeart(pet)).toBe(true);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
  });

  it("opens the kitchen below it for a sleeper, past another pet", () => {
    renderHome({ pets: [kuro, shiro], layout: [bed, kitchen], sleepStatus: "ASLEEP" });
    const pet = drawAt("Kuro", 400, 300);
    press(pet, 410, 310, [drawAt("Shiro", 400, 300), piece(/^Kitchen: /)]);
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
  });

  it("does nothing for a sleeper on the floor, or before a piece without a use", () => {
    renderHome({
      pets: [kuro],
      furniture: [...starterFurniture, rugDefinition],
      layout: [bed, { id: rugDefinition.id, x: 50, y: 50, rotation: 0 }],
      sleepStatus: "ASLEEP",
    });
    const pet = drawAt("Kuro", 400, 300);
    press(pet, 410, 310, []);
    pass(700);
    const rug = document.querySelector(`[data-home-piece="${rugDefinition.id}"]`)!;
    press(pet, 410, 310, [rug, piece(/^Bed: /)]);
    pass(2000);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
    expect(hasHeart(pet)).toBe(false);
  });

  it("beside its picture uses the piece there, and on free floor strokes the pet", () => {
    renderHome({ pets: [kuro], layout: [bed, kitchen] });
    const pet = drawAt("Kuro", 400, 300);
    press(pet, 390, 310, [piece(/^Kitchen: /)]);
    pass(3000);
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    expect(hasHeart(pet)).toBe(false);
    press(pet, 390, 310, []);
    pass(3000);
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    expect(hasHeart(pet)).toBe(true);
  });

  it("on its picture strokes it, also before a piece", () => {
    renderHome({ pets: [kuro], layout: [bed, kitchen] });
    const pet = drawAt("Kuro", 400, 300);
    press(pet, 410, 310, [piece(/^Kitchen: /)]);
    pass(3000);
    expect(sceneProps.onKitchen).not.toHaveBeenCalled();
    expect(hasHeart(pet)).toBe(true);
  });

  it("beside its picture strokes it before a piece without a use", () => {
    renderHome({
      pets: [kuro],
      furniture: [...starterFurniture, rugDefinition],
      layout: [bed, { id: rugDefinition.id, x: 50, y: 50, rotation: 0 }],
    });
    const pet = drawAt("Kuro", 400, 300);
    const rug = document.querySelector(`[data-home-piece="${rugDefinition.id}"]`)!;
    press(pet, 390, 310, [rug]);
    pass(3000);
    expect(hasHeart(pet)).toBe(true);
  });

  it("without a pointer strokes it, whatever lies in the window's corner", () => {
    renderHome({ pets: [kuro], layout: [bed, kitchen] });
    const pet = drawAt("Kuro", 400, 300);
    stackUnderPointer = [piece(/^Kitchen: /)];
    fireEvent.click(pet, { detail: 0 });
    pass(3000);
    expect(sceneProps.onKitchen).not.toHaveBeenCalled();
    expect(hasHeart(pet)).toBe(true);
  });

  it("with two fingers moves the picture and does not stroke it", () => {
    renderHome({ pets: [kuro] });
    const pet = drawAt("Kuro", 400, 300);
    stackUnderPointer = [pet];
    firePointerEvent(pet, "pointerdown", 1, 405, 310);
    firePointerEvent(pet, "pointerdown", 2, 415, 310);
    firePointerEvent(pet, "pointerup", 1, 405, 310);
    firePointerEvent(pet, "pointerup", 2, 415, 310);
    fireEvent.click(pet, { detail: 1, clientX: 410, clientY: 310 });
    pass(3000);
    expect(hasHeart(pet)).toBe(false);
  });

  it("does what the name under the mouse says, asleep and awake", () => {
    const { view, props } = renderHome({
      pets: [kuro],
      layout: [bed, kitchen],
      sleepStatus: "ASLEEP",
    });
    const pet = drawAt("Kuro", 400, 300);
    const restOn = (label: RegExp) => {
      stackUnderPointer = [pet, piece(label)];
      hover(screen.getByRole("group", { name: "Home scene" }), "mouse");
      hover(pet, "mouse", 410, 310);
      pass(400);
      return tags();
    };
    expect(restOn(/^Kitchen: /)).toEqual(["Kitchen: Kitchen"]);
    // The bed the player lies in is in reach of the key too.
    expect(restOn(/^Bed: /)).toEqual(["EWake up"]);
    view.rerender(<HomeScene {...props} sleepStatus="AWAKE" />);
    expect(restOn(/^Kitchen: /)).toEqual(["Kuro"]);
  });

  it.each([
    { from: "AWAKE", to: "ASLEEP", name: "Kuro" },
    { from: "ASLEEP", to: "AWAKE", name: "Kitchen: Kitchen" },
  ] as const)("loses its name when the player is $to", ({ from, to, name }) => {
    for (const rested of [400, 200]) {
      const { view, props } = renderHome({
        pets: [kuro],
        layout: [bed, kitchen],
        sleepStatus: from,
      });
      const pet = drawAt("Kuro", 400, 300);
      stackUnderPointer = [pet, piece(/^Kitchen: /)];
      hover(pet, "mouse", 410, 310);
      pass(rested);
      expect(tags().includes(name)).toBe(rested === 400);
      view.rerender(<HomeScene {...props} sleepStatus={to} />);
      pass(400);
      expect(tags()).not.toContain(name);
      cleanup();
    }
  });

  it("beside its picture strokes the pet that shows there", () => {
    renderHome({ pets: [kuro, shiro], layout: [bed, kitchen] });
    const other = drawAt("Shiro", 380, 300);
    press(drawAt("Kuro", 400, 300), 390, 310, [other, piece(/^Kitchen: /)]);
    pass(3000);
    expect(hasHeart(other)).toBe(true);
    expect(hasHeart(petButton("Kuro"))).toBe(false);
    expect(sceneProps.onKitchen).not.toHaveBeenCalled();
  });

  it("opens the menu of what shows there", () => {
    renderHome({ pets: [kuro], layout: [bed, kitchen], sleepStatus: "ASLEEP" });
    const pet = drawAt("Kuro", 400, 300);
    stackUnderPointer = [pet, piece(/^Kitchen: /)];
    const titleAt = (clientX: number) => {
      fireEvent.contextMenu(pet, { button: 2, clientX, clientY: 310 });
      const { textContent } = screen.getByRole("menu").firstElementChild!;
      fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
      return textContent;
    };
    expect(titleAt(390)).toBe("Kitchen");
    expect(titleAt(410)).toBe("Kuro");
  });

  it.each([
    ...MENU_KEY_FORMS.map((form) => ({ ...form, title: "Kuro" })),
    { by: "a right click", button: 2, pointerType: "mouse", title: "Shiro" },
    { by: "a right click without a type", button: 2, title: "Shiro" },
    { by: "Ctrl and a click", button: 0, ctrlKey: true, title: "Shiro" },
    { by: "a finger", button: 0, pointerType: "touch", title: "Shiro" },
    { by: "a pen", button: 0, pointerType: "pen", title: "Shiro" },
  ])("opens the menu of $title, of two pets in one place, for $by", (form) => {
    renderHome({ pets: [kuro, shiro] });
    const pet = drawAt("Kuro", 400, 300);
    stackUnderPointer = [drawAt("Shiro", 400, 300), pet];
    sendContextMenu(pet, form, 410, 310);
    expect(screen.getByRole("menu").firstElementChild!.textContent).toBe(form.title);
  });

  it("opens the menu of the pet that shows for a long press", () => {
    renderHome({ pets: [kuro, shiro] });
    const pet = drawAt("Kuro", 400, 300);
    stackUnderPointer = [drawAt("Shiro", 400, 300), pet];
    fireEvent(pet, touchEvent("pointerdown", 410, 310));
    pass(800);
    expect(screen.getByRole("menu").firstElementChild!.textContent).toBe("Shiro");
  });
});

describe("The view at home", () => {
  it.each([
    { width: 800, height: 600, scale: 0.62, x: -43, y: -34.84 },
    { width: 500, height: 600, scale: 0.9, x: -85, y: -43.16 },
  ])("opens close to the player in a window of $width pixels", (size) => {
    const { scene } = renderHome();
    scene.getBoundingClientRect = () => new DOMRect(0, 0, size.width, size.height);
    act(resize);
    const camera = sceneCamera(scene);
    expect(camera.scale).toBeCloseTo(size.scale, 4);
    expect(camera.x).toBeCloseTo(size.x, 1);
    expect(camera.y).toBeCloseTo(size.y, 1);
  });

  it("goes along with the player until they look around, and again from the next walk", () => {
    const { scene } = renderHome();
    act(resize);
    const middle = () => 50 - sceneCamera(scene).y;
    const before = middle();
    // Near the lower edge of the window, a good second away.
    fireEvent.click(scene, { clientX: 450, clientY: 600, detail: 1 });
    pass(500);
    expect(middle()).toBeGreaterThan(before + 5);
    firePointerEvent(scene, "pointerdown", 1, 400, 300);
    firePointerEvent(scene, "pointermove", 1, 400, 400);
    firePointerEvent(scene, "pointerup", 1, 400, 400);
    const looked = middle();
    const { y } = figure();
    pass(500);
    expect(figure().y).toBeGreaterThan(y + 5);
    expect(middle()).toBe(looked);
    // A resized window keeps the view the player chose.
    act(resize);
    expect(middle()).toBeCloseTo(looked, 3);
    fireEvent.keyDown(scene, { code: "KeyS" });
    pass(500);
    expect(middle()).toBeGreaterThan(looked + 5);
  });

  /** A phone held upright and turned: the scene's size in pixels. */
  const TALL = { width: 412, height: 750 };
  const LOW = { width: 915, height: 348 };
  const renderAt = (
    size: typeof TALL,
    overrides?: Partial<ComponentProps<typeof HomeScene>>,
  ) => {
    const { scene, ...rest } = renderHome(overrides);
    const resizeTo = ({ width, height }: typeof TALL) => {
      scene.getBoundingClientRect = () => new DOMRect(0, 0, width, height);
      act(resize);
    };
    resizeTo(size);
    /** What shows in the middle of the window, in percent of the painting. */
    const center = ({ width, height }: typeof TALL) => {
      const { x, y, scale } = sceneCamera(scene);
      const { aspectRatio, size } = HOME_ART_PLANS[rest.props.homeType];
      const unit = size / 100;
      const down = (height * aspectRatio * 50) / width;
      return { x: (50 - x) / scale / unit, y: (down - y) / scale / unit };
    };
    /** How far down the window the figure's feet are, from 0 to 1. */
    const figureDown = ({ width, height }: typeof TALL) => {
      const { y, scale } = sceneCamera(scene);
      const me = screen.getByRole("img", { name: /^You/ });
      const { aspectRatio } = HOME_ART_PLANS[rest.props.homeType];
      return (
        ((y + Number.parseFloat(me.style.top) * scale) * width) /
        aspectRatio /
        height /
        100
      );
    };
    return { scene, ...rest, resizeTo, center, figureDown };
  };

  it("keeps its middle when a phone is turned, and comes back to where it was", () => {
    const { scene, resizeTo, center } = renderAt(TALL);
    // Look around, so that nobody is followed.
    firePointerEvent(scene, "pointerdown", 1, 200, 300);
    firePointerEvent(scene, "pointermove", 1, 230, 360);
    firePointerEvent(scene, "pointerup", 1, 230, 360);
    const before = sceneCamera(scene);
    const { x, y } = center(TALL);
    resizeTo(LOW);
    expect(center(LOW).x).toBeCloseTo(x, 3);
    expect(center(LOW).y).toBeCloseTo(y, 3);
    // Measured again at the same size it stays.
    const turned = sceneCamera(scene);
    act(resize);
    expect(sceneCamera(scene)).toEqual(turned);
    resizeTo(TALL);
    expect(sceneCamera(scene).x).toBeCloseTo(before.x, 3);
    expect(sceneCamera(scene).y).toBeCloseTo(before.y, 3);
    expect(sceneCamera(scene).scale).toBe(before.scale);
  });

  /** So narrow and high that only the closest zoom comes near to filling it. */
  const NARROW = { width: 280, height: 740 };
  it.each([
    { how: "turned low", before: TALL, after: LOW },
    { how: "turned upright", before: LOW, after: TALL },
    { how: "folded", before: LOW, after: NARROW },
    {
      how: "made smaller in the same shape",
      before: { width: 800, height: 600 },
      after: { width: 500, height: 375 },
    },
  ])("is as large in a window $how as when opened that way", ({ before, after }) => {
    for (const homeType of ["NONE", "TOWN_HOUSE"] as const) {
      const scaleOf = (view: ReturnType<typeof renderAt>) =>
        sceneCamera(view.scene).scale;
      const [first, second] = [before, after].map((size) => {
        const scale = scaleOf(renderAt(size, { homeType }));
        cleanup();
        return scale;
      });
      const view = renderAt(before, { homeType });
      view.resizeTo(after);
      expect(scaleOf(view)).toBe(second!);
      view.resizeTo(before);
      expect(scaleOf(view)).toBe(first!);
      cleanup();
    }
  });

  it("keeps a zoom of the player's own when a phone is turned", () => {
    const { scene, resizeTo, center } = renderAt(TALL);
    for (const name of ["Zoom in", "Show the whole house"]) {
      fireEvent.click(screen.getByRole("button", { name }));
      const { scale } = sceneCamera(scene);
      const { x } = center(TALL);
      resizeTo(LOW);
      expect(sceneCamera(scene).scale).toBe(scale);
      expect(center(LOW).x).toBeCloseTo(x, 3);
      resizeTo(TALL);
      expect(sceneCamera(scene).scale).toBe(scale);
    }
  });

  it("does not zoom when only the window's height changes", () => {
    const { scene, resizeTo } = renderAt(TALL, { homeType: "NONE" });
    const { scale } = sceneCamera(scene);
    resizeTo({ ...TALL, height: 400 });
    expect(sceneCamera(scene).scale).toBe(scale);
    // A turn after that still counts as the first one.
    resizeTo(LOW);
    expect(sceneCamera(scene).scale).toBeLessThan(scale);
  });

  it("goes on from the turned view with a finger that stays on it", () => {
    const { scene, resizeTo } = renderAt(TALL);
    firePointerEvent(scene, "pointerdown", 1, 200, 300);
    firePointerEvent(scene, "pointermove", 1, 230, 300);
    resizeTo(LOW);
    const { scale } = sceneCamera(scene);
    firePointerEvent(scene, "pointermove", 1, 231, 300);
    firePointerEvent(scene, "pointerup", 1, 231, 300);
    expect(sceneCamera(scene).scale).toBe(scale);
  });

  it.each([...HomeTypes])(
    "still shows the player after a phone is turned, wherever they are in %s",
    (homeType) => {
      for (const arrow of ["ArrowUp", "ArrowDown"]) {
        const { scene, resizeTo, figureDown } = renderAt(TALL, {
          homeType,
          layout: [],
        });
        // To the end of the room, where the view stops at the painting's edge.
        fireEvent.keyDown(scene, { key: arrow });
        pass(4000);
        fireEvent.keyUp(scene, { key: arrow });
        pass(100);
        const { y } = sceneCamera(scene);
        for (let turn = 0; turn < 2; turn++) {
          resizeTo(LOW);
          expect(figureDown(LOW)).toBeGreaterThan(0.2);
          expect(figureDown(LOW)).toBeLessThan(1);
          resizeTo(TALL);
          expect(sceneCamera(scene).y).toBeCloseTo(y, 2);
        }
        cleanup();
      }
    },
  );

  it("goes to the player who falls asleep or wakes up, wherever it was", () => {
    const { view, props, scene, center } = renderAt(TALL);
    for (const sleepStatus of ["ASLEEP", "AWAKE"] as const) {
      firePointerEvent(scene, "pointerdown", 1, 380, 300);
      firePointerEvent(scene, "pointermove", 1, 20, 600);
      firePointerEvent(scene, "pointerup", 1, 20, 600);
      expect(Math.abs(center(TALL).x - figure().x)).toBeGreaterThan(15);
      view.rerender(<HomeScene {...props} sleepStatus={sleepStatus} />);
      pass(1500);
      expect(Math.abs(center(TALL).x - figure().x)).toBeLessThan(2);
    }
  });

  it("looks at the pet whose card is open and returns to the player for the next walk", () => {
    const { scene } = renderHome({ pets: [kuro] });
    act(resize);
    /** Where a point of the painting shows across the window. */
    const across = (x: number) => {
      const camera = sceneCamera(scene);
      return camera.x + x * 3 * camera.scale;
    };
    expect(across(petAt("Kuro").x)).toBeGreaterThan(55);
    fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
    pass(1500);
    expect(across(petAt("Kuro").x)).toBeCloseTo(50, 0);
    fireEvent.click(screen.getByRole("button", { name: "Close card" }));
    clickAt(scene, 50, 50);
    fireEvent.keyDown(scene, { code: "KeyS" });
    pass(1500);
    expect(across(figure().x)).toBeCloseTo(50, 0);
  });

  it.each([
    { place: "beside", width: 900, height: 675, x: 597, y: 337.5 },
    { place: "below", width: 360, height: 600, x: 180, y: 375 },
  ])("shows the watched pet $place its card in a window of $width pixels", (size) => {
    stubCard();
    const { scene } = renderHome({ pets: [kuro] });
    scene.getBoundingClientRect = () => new DOMRect(0, 0, size.width, size.height);
    act(resize);
    fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
    pass(1500);
    const camera = sceneCamera(scene);
    const pet = petAt("Kuro");
    const pixels = (percent: number) => (percent * size.width) / 100;
    expect(pixels(camera.x + pet.x * 3 * camera.scale)).toBeCloseTo(size.x, -1);
    // The middle of the pet, a little above where it stands.
    const y = pixels(camera.y + pet.y * 3 * camera.scale) * 0.75;
    expect(y).toBeGreaterThan(size.y);
    expect(y).toBeLessThan(size.y + 60);
  });

  it("shows a pet in a small home beside its card too, and then no more than the painting", () => {
    stubCard();
    const { scene } = renderHome({ homeType: "NONE", pets: [kuro] });
    act(resize);
    fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
    pass(1500);
    const pet = Number.parseFloat(petButton("Kuro").style.left);
    const { x, scale } = sceneCamera(scene);
    expect(x + pet * scale).toBeCloseTo(66.3, 0);
    // The painting's left edge is inside the window for this.
    expect(x).toBeGreaterThan(1);
    fireEvent.click(screen.getByRole("button", { name: "Close card" }));
    pass(1500);
    expect(sceneCamera(scene).x).toBeCloseTo(0, 5);
  });

  it("looks at a piece the browser scrolls to, so a click still lands where it shows", () => {
    const { scene } = renderHome();
    act(resize);
    fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
    const before = sceneCamera(scene);
    scene.scrollLeft = 45;
    scene.scrollTop = 27;
    fireEvent.scroll(scene);
    expect([scene.scrollLeft, scene.scrollTop]).toEqual([0, 0]);
    const after = sceneCamera(scene);
    // 45 of 900 pixels across and 27 of 675 down.
    expect(before.x - after.x).toBeCloseTo(5, 5);
    expect(before.y - after.y).toBeCloseTo(4, 5);
  });

  it("stays at a piece the browser scrolls to while a pet's card is open", () => {
    const { scene } = renderHome({ pets: [kuro] });
    act(resize);
    fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
    pass(1500);
    const before = sceneCamera(scene);
    scene.scrollLeft = 45;
    fireEvent.scroll(scene);
    pass(1000);
    expect(before.x - sceneCamera(scene).x).toBeCloseTo(5, 5);
  });

  it.each(["Feed", "Take along"])(
    "stays with a walking player when the answer to %s comes after the card closed",
    (action) => {
      const walkAfter = (presses: string[]) => {
        const { scene } = renderHome({ pets: [kuro] });
        act(resize);
        fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
        for (const name of [...presses, "Close card"])
          fireEvent.click(screen.getByRole("button", { name }));
        fireEvent.keyDown(scene, { code: "KeyS" });
        pass(2500);
        const view = sceneCamera(scene);
        cleanup();
        return view;
      };
      expect(walkAfter([action])).toEqual(walkAfter([]));
    },
  );

  it.each(["Feed", "Take along"])(
    "stays with a walking player when the answer to %s comes while another pet's card is open",
    (action) => {
      const walkAfter = (presses: string[]) => {
        const { scene } = renderHome({ pets: [kuro, shiro] });
        act(resize);
        fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
        for (const name of presses)
          fireEvent.click(screen.getByRole("button", { name }));
        fireEvent.click(screen.getByRole("button", { name: /^Shiro/ }));
        fireEvent.keyDown(scene, { code: "KeyS" });
        pass(2500);
        const view = sceneCamera(scene);
        cleanup();
        return view;
      };
      expect(walkAfter([action])).toEqual(walkAfter([]));
    },
  );

  it("forgets a pointer that is let go outside of the picture", () => {
    const { scene } = renderHome();
    firePointerEvent(
      screen.getByRole("button", { name: "Bed: Sleep" }),
      "pointerdown",
      1,
      400,
      170,
    );
    firePointerEvent(document.body, "pointerup", 1, 400, 900);
    // Another finger is no pinch, so its tap walks.
    firePointerEvent(scene, "pointerdown", 2, 450, 418);
    firePointerEvent(scene, "pointerup", 2, 450, 418);
    fireClick(scene, 50, 62);
    pass(3000);
    expectFigureAt(50, 62);
  });

  it("greets the player in a room they named, once, for a moment", () => {
    const { scene } = renderHome({
      styles: [{ room: "room-2", floor: "original", name: "Dojo" }],
    });
    fireEvent.keyDown(scene, { code: "KeyA" });
    pass(400);
    expect(screen.queryByText("Dojo")).toBeNull();
    for (let frames = 0; frames < 100 && !screen.queryByText("Dojo"); frames++)
      pass(16);
    // Behind the doorway in the wall at 38 percent.
    expect(figure().x).toBeLessThan(38);
    expect(figure().x).toBeGreaterThan(32);
    pass(2180);
    // A long name without a space breaks instead of leaving the window.
    expect(screen.getByText("Dojo").className).toContain("break-words");
    pass(40);
    expect(screen.queryByText("Dojo")).toBeNull();
    pass(2000);
    expect(screen.queryByText("Dojo")).toBeNull();
  });
});

describe("Presses on the picture between the controls over it", () => {
  /**
   * Whether an element takes a press itself or lets it through to what lies under it. Only its
   * classes tell, as there is neither style nor layout here.
   */
  const takesPresses = (element: Element) =>
    !element
      .closest(".pointer-events-none, .pointer-events-auto")
      ?.classList.contains("pointer-events-none");
  /** Everything that holds controls together over the picture, without being one. */
  const layers = () => [
    ...["Home actions", "Property navigation"].flatMap((name) =>
      screen.queryAllByRole("group", { name }),
    ),
    ...screen.queryAllByRole("list", { name: "Your pets" }),
    ...["pet:pet-kuro", "pet:hint", "decorate"].flatMap((name) => {
      const control = document.querySelector(`[data-home-control="${name}"]`);
      return control ? [(control.closest("ul") ?? control).parentElement!] : [];
    }),
  ];
  const named = (name: string | RegExp) => screen.getByRole("button", { name });
  const expectOnlyControlsTakePresses = (count: number) => {
    const shown = layers();
    expect(shown).toHaveLength(count);
    for (const layer of shown) {
      expect(takesPresses(layer)).toBe(false);
      const controls = [...layer.querySelectorAll("button")];
      expect(controls.length).toBeGreaterThan(0);
      expect(
        controls
          .filter((control) => !takesPresses(control))
          .map((control) => control.ariaLabel ?? control.textContent),
      ).toEqual([]);
    }
  };
  const hud = { ...sceneHud, visitors: <p>Nobody</p> };

  it("reach the home beside portraits, name, dock, zoom and the corner's buttons", () => {
    renderHome({ pets: [kuro, shiro], canDecorate: true, hud });
    expectOnlyControlsTakePresses(5);
    for (const name of [/^Home, .*Manage home$/, "Back", "Kuro", "Shiro", "Settings"])
      expect(takesPresses(named(name))).toBe(true);
    for (const pet of screen.getByRole("list", { name: "Your pets" }).children)
      expect(takesPresses(pet)).toBe(false);
  });

  it.each([true, false])(
    "reach the home beside the hint about pets, still loading: %s",
    (isLoading) => {
      renderHome({
        canDecorate: true,
        hud: { ...hud, petHint: { ...petHint, isLoading } },
      });
      expectOnlyControlsTakePresses(isLoading ? 3 : 4);
      if (isLoading)
        expect(takesPresses(screen.getByText("Loading your pets"))).toBe(false);
      else expect(takesPresses(named("Get a pet"))).toBe(true);
    },
  );

  it("reach the home between the zoom buttons of a visit and of the editor", () => {
    renderHome({ isVisiting: true, hud: undefined });
    expectOnlyControlsTakePresses(1);
    cleanup();
    renderHome({ canDecorate: true });
    fireEvent.click(named("Decorate"));
    expectOnlyControlsTakePresses(1);
  });

  it("keeps what is no gap: the open card, the panel and the drawer", () => {
    renderHome({ pets: [kuro], canDecorate: true });
    fireEvent.click(named("Kuro"));
    expect(takesPresses(screen.getByRole("region", { name: "Kuro's card" }))).toBe(
      true,
    );
    fireEvent.click(named("Settings"));
    expect(takesPresses(screen.getByRole("region", { name: "Settings" }))).toBe(true);
    fireEvent.click(named("Close Settings"));
    fireEvent.click(named("Decorate"));
    expect(takesPresses(screen.getByRole("group", { name: "Owned furniture" }))).toBe(
      true,
    );
  });

  /** A list elsewhere on the page, such as the taverns of the chat beside it. */
  const Tavern = () => (
    <Select>
      <SelectTrigger aria-label="Tavern" />
      <SelectContent>
        <SelectItem value="village">Village</SelectItem>
      </SelectContent>
    </Select>
  );
  const ModalHost = ({ children }: { children: ReactNode }) => (
    <Dialog open>
      <DialogContent>
        <DialogTitle>Game screen</DialogTitle>
        <DialogDescription>Home</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
  /** Gives the page the real rules for its pointer classes. */
  const drawPointerRules = async () => {
    const names = [...document.querySelectorAll("[class]")].flatMap((element) =>
      [...element.classList].filter((name) => name.includes("pointer-events")),
    );
    const { build } = await compile("@tailwind utilities;");
    const style = document.head.appendChild(document.createElement("style"));
    style.textContent = build(names);
    restores.push(() => style.remove());
  };
  /** The scene's buttons by whether a press reaches them. */
  const pressable = (scene: HTMLElement) => {
    const buttons = [...scene.parentElement!.querySelectorAll("button")];
    const on = buttons.filter(
      (button) => getComputedStyle(button).pointerEvents !== "none",
    );
    return { on: on.length, off: buttons.length - on.length };
  };
  const pressKey = (target: Element | null, key: string) => {
    fireEvent.keyDown(target ?? document.body, { key });
    pass(50);
  };

  it.each([
    { place: "on a page", Host: Fragment },
    { place: "in the sector's dialog", Host: ScreenHost },
    { place: "in a modal dialog", Host: ModalHost },
  ])(
    "only close a list or menu that is open over the home $place",
    async ({ Host }) => {
      const { scene } = renderHome({ pets: [kuro], canDecorate: true, hud }, ((
        props,
      ) => (
        <>
          <Host>{props.children}</Host>
          <Tavern />
        </>
      )) as typeof ScreenHost);
      await drawPointerRules();
      const all = scene.parentElement!.querySelectorAll("button").length;
      expect(all).toBeGreaterThan(10);
      expect(pressable(scene)).toEqual({ on: all, off: 0 });
      pressKey(document.querySelector("[aria-label=Tavern]"), "Enter");
      expect(document.querySelector("[role=listbox]")).not.toBeNull();
      expect(pressable(scene)).toEqual({ on: 0, off: all });
      pressKey(document.activeElement, "Escape");
      expect(document.querySelector("[role=listbox]")).toBeNull();
      expect(pressable(scene)).toEqual({ on: all, off: 0 });
      openMenu(scene, 50, 62);
      expect(pressable(scene)).toEqual({ on: 0, off: all });
      pressKey(document.activeElement, "Escape");
      expect(screen.queryByRole("menu")).toBeNull();
      expect(pressable(scene)).toEqual({ on: all, off: 0 });
    },
  );
});

describe("The window's controls at home", () => {
  it("leaves more of the screen to the site's header and bar as they grow with the text", () => {
    renderHome();
    const heights = screen
      .getByRole("group", { name: "Home scene" })
      .parentElement!.className.match(/100dvh-[^)]*\)/g);
    expect(heights).toHaveLength(3);
    for (const height of heights!) expect(height).toContain("px*var(--font-scale,1)");
  });

  it("leads back and to managing the home", () => {
    renderHome();
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(sceneHud.onBack).toHaveBeenCalledTimes(1);
    const plate = screen.getByRole("button", { name: /^Home, \+10% regen sleeping/ });
    fireEvent.click(plate);
    expect(sceneHud.onManage).toHaveBeenCalledWith(plate);
  });

  it("lets a notice go after a moment and starts anew for the next", () => {
    const onOver = vi.fn();
    const notice = (id: number, message: string) => ({
      hud: { ...sceneHud, notice: { id, message, onOver } },
    });
    const { view, props } = renderHome(notice(1, "Saved"));
    // Rendering the home took the first 16.
    pass(1000);
    view.rerender(<HomeScene {...props} {...notice(2, "Saved again")} />);
    expect(screen.queryByText("Saved")).toBeNull();
    pass(2199);
    expect(screen.getByText("Saved again")).not.toBeNull();
    expect(onOver).not.toHaveBeenCalled();
    pass(1);
    expect(onOver).toHaveBeenCalledTimes(1);
  });

  it("shows a lasting note and the hint about pets", () => {
    renderHome({
      hud: { ...sceneHud, note: "Your home is far away.", petHint },
    });
    pass(10_000);
    expect(screen.getByText("Your home is far away.")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Get a pet" })).not.toBeNull();
  });

  it("hands the focus from the hint to the first pet once pets could be read", () => {
    const hud = {
      ...sceneHud,
      petHint: { ...petHint, error: "The kennel is closed." },
    };
    const { view, props } = renderHome({ hud });
    fireEvent.click(screen.getByRole("button", { name: /^Your pets/ }));
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    view.rerender(<HomeScene {...props} hud={sceneHud} pets={[kuro, shiro]} />);
    expect(document.activeElement).toBe(screen.getByRole("button", { name: /^Kuro/ }));
    // The hint was closed with that and does not come back open.
    view.rerender(<HomeScene {...props} />);
    expect(screen.queryByRole("region")).toBeNull();
  });

  it.each([
    { way: "Escape", state: "shown", isLoading: false },
    { way: "the close button", state: "shown", isLoading: false },
    { way: "Escape", state: "read again", isLoading: true },
    { way: "the close button", state: "read again", isLoading: true },
    { way: "the portrait", state: "read again", isLoading: true },
  ])(
    "keeps the focus at home when $way closes the hint while pets are $state",
    ({ way, isLoading }) => {
      const error = "The kennel is closed.";
      const { view, props } = renderHome({
        hud: { ...sceneHud, petHint: { ...petHint, error } },
      });
      const portrait = () => screen.getByRole("button", { name: /^Your pets/ });
      fireEvent.click(portrait());
      act(() => screen.getByRole("button", { name: "Try again" }).focus());
      if (isLoading) {
        fireEvent.click(screen.getByRole("button", { name: "Try again" }));
        const hud = { ...sceneHud, petHint: { ...petHint, isLoading } };
        view.rerender(<HomeScene {...props} hud={hud} />);
      }
      if (way === "Escape")
        fireEvent.keyDown(document.activeElement!, { key: "Escape" });
      else if (way === "the portrait") {
        act(() => portrait().focus());
        fireEvent.click(portrait());
      } else fireEvent.click(screen.getByRole("button", { name: /^Close Your pets/ }));
      expect(screen.queryByRole("region")).toBeNull();
      const taker = isLoading
        ? screen.getByRole("button", { name: "Settings" })
        : portrait();
      expect(document.activeElement).toBe(taker);
      view.rerender(<HomeScene {...props} />);
      expect(document.activeElement).toBe(isLoading ? taker : portrait());
    },
  );

  it("shows the hint about pets where a pet's card shows, above the dock", () => {
    const { view, props } = renderHome({ hud: { ...sceneHud, petHint } });
    fireEvent.click(screen.getByRole("button", { name: "Get a pet" }));
    const place = () => screen.getByRole("region").parentElement!.className;
    const hintPlace = place();
    // Both lie over controls of the lower layers, whatever the window's height.
    expect(hintPlace).toContain("z-20");
    view.rerender(<HomeScene {...props} hud={sceneHud} pets={[kuro]} />);
    fireEvent.click(screen.getByRole("button", { name: /^Kuro/ }));
    expect(place()).toBe(hintPlace);
  });

  it("counts invitations and opens the visitors for each request", () => {
    const hud = { ...sceneHud, visitors: <p>Guest list</p>, invitations: 2 };
    const { view, props } = renderHome({ hud });
    const button = screen.getByRole("button", { name: /^Visitors/ });
    expect(within(button).getByText("2")).not.toBeNull();
    expect(button.getAttribute("aria-label")).toBe("Visitors, 2 invitations");
    view.rerender(<HomeScene {...props} hud={{ ...hud, invitations: 1 }} />);
    expect(button.getAttribute("aria-label")).toBe("Visitors, 1 invitation");
    expect(screen.queryByText("Guest list")).toBeNull();
    for (const visitorsRequest of [1, 2]) {
      view.rerender(<HomeScene {...props} hud={{ ...hud, visitorsRequest }} />);
      expect(
        within(screen.getByRole("region", { name: "Visitors" })).getByText(
          "Guest list",
        ),
      ).not.toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Close Visitors" }));
      expect(screen.queryByText("Guest list")).toBeNull();
    }
    view.rerender(<HomeScene {...props} hud={{ ...hud, invitations: 0 }} />);
    expect(button.textContent).toBe("Visitors");
  });

  it.each([
    { width: 900, buttons: true, dock: false },
    { width: 360, buttons: false, dock: true },
  ])(
    "keeps the Tab key off what a sheet covers in a window of $width pixels",
    ({ width, ...covered }) => {
      const { scene } = renderHome();
      scene.getBoundingClientRect = () => new DOMRect(0, 0, width, 600);
      act(resize);
      const settings = screen.getByRole("button", { name: "Settings" });
      const areas = {
        buttons: settings,
        dock: screen.getByRole("group", { name: "Home actions" }),
        zoom: screen.getByRole("group", { name: "Property navigation" }),
      };
      const state = () =>
        Object.fromEntries(
          Object.entries(areas).map(([name, area]) => [
            name,
            !!area.closest("[inert]"),
          ]),
        );
      expect(state()).toEqual({ buttons: false, dock: false, zoom: false });
      fireEvent.click(settings);
      expect(state()).toEqual({ ...covered, zoom: true });
      fireEvent.click(screen.getByRole("button", { name: "Close Settings" }));
      expect(state()).toEqual({ buttons: false, dock: false, zoom: false });
      expect(document.activeElement).toBe(settings);
    },
  );

  it.each([
    { width: 600, isKitchenCovered: true, isFarmCovered: true },
    { width: 800, isKitchenCovered: false, isFarmCovered: true },
    { width: 900, isKitchenCovered: false, isFarmCovered: false },
  ])(
    "keeps the Tab key off the dock's buttons that a sheet hides at $width pixels",
    ({ width, isKitchenCovered, isFarmCovered }) => {
      const { scene } = renderHome();
      scene.getBoundingClientRect = () => new DOMRect(0, 0, width, 600);
      act(resize);
      const covered = () =>
        [/^Sleep/, /^Storage/, /^Kitchen/, /^Farm/].map(
          (name) => !!dockButton(name).closest("[inert]"),
        );
      expect(covered()).toEqual([false, false, false, false]);
      fireEvent.click(screen.getByRole("button", { name: "Settings" }));
      expect(covered()).toEqual([false, false, isKitchenCovered, isFarmCovered]);
      fireEvent.click(screen.getByRole("button", { name: "Close Settings" }));
      expect(covered()).toEqual([false, false, false, false]);
    },
  );

  it.each([360, 900])(
    "leaves everything in reach while a link asks for visitors nobody can show, at %p pixels",
    (width) => {
      const { view, props, scene } = renderHome();
      scene.getBoundingClientRect = () => new DOMRect(0, 0, width, 600);
      act(resize);
      view.rerender(<HomeScene {...props} hud={{ ...sceneHud, visitorsRequest: 1 }} />);
      expect(screen.queryByRole("region")).toBeNull();
      for (const button of [
        screen.getByRole("button", { name: "Settings" }),
        dockButton(/^Kitchen/),
      ])
        expect(button.closest("[inert]")).toBeNull();
    },
  );

  describe("with a sheet and a pet's card", () => {
    const visitors = <p>Guest list</p>;
    const open = (width: number) => {
      const home = renderHome({ pets: [kuro], hud: { ...sceneHud, visitors } });
      home.scene.getBoundingClientRect = () => new DOMRect(0, 0, width, 600);
      act(resize);
      return home;
    };
    const portrait = () => screen.getByRole("button", { name: /^Kuro/ });
    const sheets = () =>
      screen.queryAllByRole("region").map((sheet) => sheet.getAttribute("aria-label"));

    it("shows one at a time in a narrow window, the one opened last", () => {
      const { view, props } = open(360);
      fireEvent.click(portrait());
      fireEvent.click(screen.getByRole("button", { name: "Settings" }));
      expect(sheets()).toEqual(["Settings"]);
      expect(document.activeElement).toBe(
        screen.getByRole("region", { name: "Settings" }),
      );
      fireEvent.click(portrait());
      expect(sheets()).toEqual(["Kuro's card"]);
      const hud = { ...sceneHud, visitors, visitorsRequest: 1 };
      view.rerender(<HomeScene {...props} hud={hud} />);
      expect(sheets()).toEqual(["Visitors"]);
      // What was closed for another sheet stays closed.
      fireEvent.click(screen.getByRole("button", { name: "Close Visitors" }));
      expect(sheets()).toEqual([]);
    });

    it("shows both beside the picture until the window becomes narrow", () => {
      const { scene } = open(900);
      fireEvent.click(portrait());
      fireEvent.click(screen.getByRole("button", { name: "Settings" }));
      expect(sheets()).toEqual(["Kuro's card", "Settings"]);
      act(() => screen.getByRole("region", { name: "Kuro's card" }).focus());
      scene.getBoundingClientRect = () => new DOMRect(0, 0, 360, 600);
      act(resize);
      expect(sheets()).toEqual(["Settings"]);
      expect(document.activeElement).toBe(
        screen.getByRole("region", { name: "Settings" }),
      );
    });

    it.each([
      { focused: "Storage", isCovered: true },
      { focused: "Back", isCovered: false },
    ])(
      "takes the focus from $focused when the window becomes narrow: $isCovered",
      ({ focused, isCovered }) => {
        const { scene } = open(900);
        fireEvent.click(screen.getByRole("button", { name: "Settings" }));
        const control = screen.getByRole("button", { name: new RegExp(`^${focused}`) });
        act(() => control.focus());
        scene.getBoundingClientRect = () => new DOMRect(0, 0, 360, 600);
        act(resize);
        expect(document.activeElement).toBe(
          isCovered ? screen.getByRole("region", { name: "Settings" }) : control,
        );
      },
    );

    it("leaves the focus in a field elsewhere when Escape closes a sheet", () => {
      open(900);
      fireEvent.click(screen.getByRole("button", { name: "Settings" }));
      const chat = document.body.appendChild(document.createElement("input"));
      act(() => chat.focus());
      fireEvent.keyDown(chat, { key: "Escape" });
      expect(sheets()).toEqual([]);
      expect(document.activeElement).toBe(chat);
    });

    it("closes the hint about pets for another sheet in a narrow window too", () => {
      renderHome({ hud: { ...sceneHud, petHint } });
      fireEvent.click(screen.getByRole("button", { name: "Get a pet" }));
      expect(sheets()).toEqual(["Get a pet"]);
      fireEvent.click(screen.getByRole("button", { name: "Settings" }));
      expect(sheets()).toEqual(["Settings"]);
    });
  });

  it.each([{ isGuest: true }, { isVisiting: true }])(
    "shows neither the player nor their pets with %p",
    (kind) => {
      render(
        <HomeScene
          {...sceneProps}
          {...kind}
          homeType="TOWN_HOUSE"
          owner={owner}
          pets={[kuro]}
          hud={kind.isVisiting ? undefined : { ...sceneHud, petHint }}
        />,
      );
      pass(100);
      expect(screen.queryByRole("img", { name: /^You/ })).toBeNull();
      expect(screen.queryByRole("button", { name: /Kuro/ })).toBeNull();
      expect(screen.queryByRole("button", { name: "Get a pet" })).toBeNull();
      expect(screen.queryByText(WALK_HINT)).toBeNull();
      expect(screen.queryByRole("button", { name: "Settings" })).toBeNull();
    },
  );
});

describe("The second half of a double press at home", () => {
  const named = (name: string | RegExp) => screen.getByRole("button", { name });
  const floor = () => screen.getByRole("group", { name: "Home scene" });

  it.each([
    { closed: "Settings", open: ["Settings"], close: "Close Settings" },
    { closed: "a pet's card", open: [/^Kuro/], close: "Close card" },
    { closed: "the hint about pets", open: ["Get a pet"], close: "Close Get a pet" },
    { closed: "the editor", open: ["Decorate"], close: "Cancel" },
  ])("does not walk where it closed $closed, but the next press does", (sheet) => {
    renderHome({
      canDecorate: true,
      pets: sheet.closed === "the hint about pets" ? [] : [kuro],
      hud: { ...sceneHud, petHint: sheet.close.includes("Get") ? petHint : undefined },
    });
    for (const name of sheet.open) fireEvent.click(named(name));
    pass(1000);
    tap(named(sheet.close), 450, 418);
    pass(130);
    const focused = document.activeElement;
    expect(tap(floor(), 452, 420)).toBe(false);
    pass(200);
    tap(floor(), 452, 420);
    expect(document.activeElement).toBe(focused);
    pass(2000);
    expect(figure()).toEqual({ x: 50, y: 50 });
    tap(floor(), 450, 418);
    pass(3000);
    // The editor leaves another view behind, so the same spot can be other ground.
    expect(figure().y).toBeGreaterThan(51);
  });

  it("does not press what the closed sheet uncovered", () => {
    renderHome({ canDecorate: true });
    fireEvent.click(named("Settings"));
    pass(1000);
    tap(named("Close Settings"), 870, 30);
    pass(130);
    tap(named("Decorate"), 870, 30);
    expect(named("Decorate")).not.toBeNull();
    pass(500);
    tap(named("Decorate"), 870, 30);
    expect(screen.queryByRole("button", { name: "Decorate" })).toBeNull();
  });

  it("neither saves nor picks a piece where it opened the editor", async () => {
    const onSave = vi.fn(async () => true);
    renderHome({ canDecorate: true, onSave });
    tap(named("Decorate"), 870, 30);
    pass(130);
    tap(named("Done, save layout"), 870, 30);
    tap(named("Move Bed"), 870, 30);
    expect(named("Move Bed").getAttribute("aria-pressed")).toBe("false");
    pass(500);
    tap(named("Move Bed"), 870, 30);
    expect(named("Move Bed").getAttribute("aria-pressed")).toBe("true");
    expect(onSave).not.toHaveBeenCalled();
    pass(500);
    tap(named("Done, save layout"), 870, 30);
    await act(async () => undefined);
    expect(named("Decorate")).not.toBeNull();
  });

  /** A home whose sleep button is answered after 100 ms, as by a quick server. */
  const renderSleeper = (sleepStatus: "AWAKE" | "ASLEEP") => {
    const { view, props, scene } = renderHome({ layout: [bed, kitchen], sleepStatus });
    let status = sleepStatus;
    const draw = (isTogglingSleep: boolean): void =>
      view.rerender(
        <HomeScene
          {...props}
          sleepStatus={status}
          isTogglingSleep={isTogglingSleep}
          onSleep={onSleep}
        />,
      );
    const onSleep = vi.fn(() => {
      draw(true);
      setTimeout(() => {
        status = status === "AWAKE" ? "ASLEEP" : "AWAKE";
        draw(false);
      }, 100);
    });
    draw(false);
    pass(1000);
    return { scene, onSleep };
  };

  /** What touch has for the use key; the dock has buttons of the same names. */
  const thumbButton = (name: string | RegExp) =>
    screen
      .getAllByRole("button", { name })
      .find((button) => !button.closest("fieldset"))!;
  /** Everything that says Sleep, then Wake up. */
  const sleepControls = {
    "the dock": () => dockButton(/^(Sleep|Please|Wake)/),
    "the bed": () => screen.getByRole("button", { name: /^Bed: / }),
    "the button for thumbs": () => thumbButton(/^(Sleep|Please|Wake)/),
  };
  const sleepPlaces = (["AWAKE", "ASLEEP"] as const).flatMap((status) =>
    (Object.keys(sleepControls) as (keyof typeof sleepControls)[]).map((place) => ({
      status,
      place,
    })),
  );
  /** A player beside the bed, or in it. */
  const renderAtBed = (sleepStatus: "AWAKE" | "ASLEEP") => {
    const sleeper = renderSleeper(sleepStatus);
    if (sleepStatus === "AWAKE") {
      clickAt(floor(), 43.6, 34);
      pass(3100);
    }
    return sleeper;
  };

  it.each(
    sleepPlaces.flatMap((entry) => [150, 250, 400].map((gap) => ({ ...entry, gap }))),
  )(
    "changes sleep once on $place for somebody $status, $gap ms apart",
    ({ status, place, gap }) => {
      const { onSleep } = renderAtBed(status);
      const control = sleepControls[place];
      tap(control(), 450, 600);
      pass(gap);
      tap(control(), 451, 600);
      // The page draws the answer at the end of the time that passes with it.
      pass(150);
      pass(3000);
      expect(onSleep).toHaveBeenCalledTimes(1);
      // A press of its own changes it back.
      tap(control(), 450, 600);
      pass(3000);
      expect(onSleep).toHaveBeenCalledTimes(2);
    },
  );

  it.each(sleepPlaces.flatMap((entry) => [40, 90].map((gap) => ({ ...entry, gap }))))(
    "changes sleep once on $place for somebody $status when the answer comes during the press, $gap ms after the first",
    ({ status, place, gap }) => {
      const { onSleep } = renderAtBed(status);
      const control = sleepControls[place];
      tap(control(), 450, 600);
      pass(gap);
      expect(dockButton(/^Please/)).not.toBeNull();
      send(control(), PRESS, 451, 600);
      pass(90);
      expect(dockButton(/^(Sleep|Wake)/)).not.toBeNull();
      send(control(), RELEASE, 451, 600);
      pass(3000);
      expect(onSleep).toHaveBeenCalledTimes(1);
    },
  );

  it.each(sleepPlaces)(
    "takes the first press on $place for somebody $status as soon as it shows, and a key always",
    ({ status, place }) => {
      const { view, props } = renderHome({ layout: [bed], sleepStatus: "BATTLE" });
      clickAt(floor(), 43.6, 34);
      pass(3100);
      view.rerender(<HomeScene {...props} sleepStatus={status} />);
      pass(50);
      tap(sleepControls[place](), 450, 600);
      pass(1300);
      expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
      cleanup();
      const { onSleep } = renderAtBed(status);
      tap(sleepControls[place](), 450, 600);
      pass(150);
      fireEvent.click(sleepControls[place](), { detail: 0 });
      expect(onSleep).toHaveBeenCalledTimes(2);
    },
  );

  it.each([100, 600])(
    "does not use what is nearer than the bed once the player got up, answered after %d ms",
    (answer) => {
      const { view, props } = renderHome({
        layout: [bed, { ...kitchen, x: bed.x, y: 19 }],
        sleepStatus: "ASLEEP",
      });
      pass(1000);
      tap(thumbButton("Wake up"), 450, 600);
      pass(answer);
      view.rerender(<HomeScene {...props} sleepStatus="AWAKE" />);
      pass(50);
      tap(thumbButton("Kitchen"), 451, 600);
      expect(sceneProps.onKitchen).not.toHaveBeenCalled();
      pass(500);
      tap(thumbButton("Kitchen"), 451, 600);
      expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    },
  );

  it("uses what is near for a key right after the player got up", () => {
    const { view, props } = renderHome({
      layout: [bed, { ...kitchen, x: bed.x, y: 19 }],
      sleepStatus: "ASLEEP",
    });
    pass(1000);
    tap(thumbButton("Wake up"), 450, 600);
    pass(600);
    view.rerender(<HomeScene {...props} sleepStatus="AWAKE" />);
    pass(50);
    fireEvent.click(thumbButton("Kitchen"), { detail: 0 });
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
  });

  it("walks where the player pressed before and after waking up", () => {
    renderSleeper("ASLEEP");
    tap(dockButton(/^Wake up/), 300, 600);
    pass(60);
    tap(floor(), 450, 418);
    pass(250);
    tap(floor(), 450, 418);
    pass(3100);
    expectFigureAt(50, 62);
  });

  it("zooms with every press around the moment of falling asleep", () => {
    const { scene } = renderSleeper("AWAKE");
    fireEvent.click(named("Show the whole house"));
    tap(dockButton(/^Sleep/), 300, 600);
    for (const gap of [60, 250, 200, 200]) {
      pass(gap);
      const { scale } = sceneCamera(scene);
      tap(named("Zoom in"), 880, 400);
      expect(sceneCamera(scene).scale).toBeGreaterThan(scale);
    }
  });

  it("takes a press on a neighbour, a pull and a key right after falling asleep", () => {
    const { scene, onSleep } = renderSleeper("AWAKE");
    tap(dockButton(/^Sleep/), 300, 600);
    pass(150);
    tap(dockButton(/^Kitchen/), 456, 600);
    expect(sceneProps.onKitchen).toHaveBeenCalledTimes(1);
    fireEvent.click(named("Zoom in"));
    const { x } = sceneCamera(scene);
    firePointerEvent(floor(), "pointerdown", 1, 300, 560);
    firePointerEvent(floor(), "pointermove", 1, 240, 560);
    firePointerEvent(floor(), "pointerup", 1, 240, 560);
    expect(sceneCamera(scene).x).toBeLessThan(x);
    fireEvent.click(dockButton(/^Wake up/), { detail: 0 });
    expect(onSleep).toHaveBeenCalledTimes(2);
  });

  it("leaves the card open that the first half opened", () => {
    renderHome({ pets: [kuro] });
    tap(named(/^Kuro/), 30, 90);
    pass(130);
    tap(named(/^Kuro/), 30, 90);
    expect(screen.getByRole("region", { name: "Kuro's card" })).not.toBeNull();
    pass(500);
    tap(named(/^Kuro/), 30, 90);
    expect(screen.queryByRole("region", { name: "Kuro's card" })).toBeNull();
  });

  it("is only a press on the same spot after something opened or closed", () => {
    renderHome();
    tap(named("Settings"), 870, 130);
    pass(130);
    const walking = screen.getByRole("switch", { name: "Walk to furniture" });
    const isOn = () => walking.getAttribute("aria-checked");
    // Somewhere else at once, and there twice.
    tap(walking, 800, 80);
    expect(isOn()).toBe("false");
    pass(130);
    tap(walking, 800, 80);
    expect(isOn()).toBe("true");
    pass(130);
    tap(named("Close Settings"), 870, 30);
    pass(130);
    tap(floor(), 450, 380);
    pass(130);
    tap(floor(), 450, 380);
    pass(3000);
    expectFigureAt(50, 56.3);
  });

  it("leaves the keyboard alone, whose presses have no spot", () => {
    renderHome({ pets: [kuro] });
    tap(named(/^Kuro/), 0, 0);
    fireEvent.click(named("Close card"), { detail: 0 });
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("holds back one press, and no key or click without a pointer after it", () => {
    for (const detail of [0, 1]) {
      renderHome({ canDecorate: true });
      fireEvent.click(named("Settings"));
      pass(1000);
      tap(named("Close Settings"), 870, 30);
      pass(130);
      tap(named("Decorate"), 870, 30);
      fireEvent.click(named("Decorate"), { detail });
      expect(screen.queryByRole("button", { name: "Decorate" })).toBeNull();
      cleanup();
    }
  });

  it("takes a key after a held back press that never became a click", () => {
    renderHome({ canDecorate: true });
    fireEvent.click(named("Settings"));
    pass(1000);
    tap(named("Close Settings"), 870, 30);
    pass(130);
    firePointerEvent(named("Decorate"), "pointerdown", 1, 870, 30);
    fireEvent.click(named("Decorate"), { detail: 0 });
    expect(screen.queryByRole("button", { name: "Decorate" })).toBeNull();
  });

  /** The editor with one change, and the question about it open. */
  const askToLeave = () => {
    const onSave = vi.fn(async () => false);
    renderHome({ canDecorate: true, onSave });
    fireEvent.click(named("Decorate"));
    fireEvent.keyDown(named("Move Bed"), { key: "ArrowRight" });
    pass(1000);
    tap(named("Cancel"), 300, 30);
    return onSave;
  };

  it.each([
    { late: 0, page: "quick" },
    { late: 900, page: "slow" },
  ])("neither saves nor undoes where Keep was, on a $page page", async ({ late }) => {
    const onSave = askToLeave();
    pass(1000);
    const keptAt = performance.now();
    tap(named("Keep"), 290, 30);
    // A slow page gets to the second press late, but it was made at once.
    pass(130 + late);
    tap(named("Done, save layout"), 292, 31, keptAt + 130);
    tap(named("Undo"), 292, 31, keptAt + 260);
    expect(onSave).not.toHaveBeenCalled();
    expect(named("Undo").hasAttribute("aria-disabled")).toBe(false);
    pass(500);
    tap(named("Done, save layout"), 292, 31);
    await act(async () => undefined);
    expect(onSave).toHaveBeenCalledTimes(1);
    pass(500);
    tap(named("Undo"), 292, 31);
    expect(named("Undo").hasAttribute("aria-disabled")).toBe(true);
  });

  it("takes Keep at once anywhere but on the X, which it is not a second press of", () => {
    askToLeave();
    pass(130);
    tap(named("Keep"), 305, 30);
    expect(screen.getByRole("alertdialog")).not.toBeNull();
    tap(named("Keep"), 380, 30);
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("places one piece per double press under To place, and two for two cards", () => {
    renderHome({ canDecorate: true });
    fireEvent.click(named("Decorate"));
    fireEvent.click(named("To place 3"));
    pass(1000);
    const first = () =>
      within(screen.getByRole("group", { name: "Owned furniture" })).getAllByRole(
        "button",
      )[0]!;
    tap(first(), 60, 600);
    pass(130);
    tap(first(), 62, 600);
    expect(named("To place 2")).not.toBeNull();
    pass(500);
    tap(first(), 62, 600);
    pass(130);
    tap(first(), 174, 600);
    expect(named("To place 0")).not.toBeNull();
  });

  it("turns with every quick press while the tools move a little, and never puts away", () => {
    renderHome({
      canDecorate: true,
      homeType: "TOWN_HOUSE",
      furniture: [rugDefinition],
      layout: [{ id: "owned-rug", x: 50, y: 50, rotation: 0 }],
    });
    fireEvent.click(named("Decorate"));
    fireEvent.click(named("Move Woven Rug"));
    pass(1000);
    const look = () => named("Move Woven Rug").querySelector("img")!.src;
    const looks = [look()];
    for (const x of [400, 408, 402]) {
      tap(named("Turn"), x, 200);
      pass(100);
      looks.push(look());
    }
    expect(looks[1]).not.toBe(looks[0]);
    expect(looks[2]).toBe(looks[0]!);
    expect(looks[3]).toBe(looks[1]!);
    tap(named("Put away"), 402, 200);
    expect(named("Move Woven Rug")).not.toBeNull();
    // The same control a little further on is no other one, whatever is at the old spot.
    tap(named("Turn"), 412, 200);
    expect(look()).toBe(looks[0]!);
  });

  it("takes every quick press on Undo, the arrows and the zoom buttons", () => {
    const { scene } = renderHome({ canDecorate: true });
    fireEvent.click(named("Decorate"));
    for (const name of ["Walls", "Indigo", "Rose", "Sage", "Original"])
      fireEvent.click(named(name));
    pass(1000);
    for (let press = 0; press < 4; press++) {
      expect(named("Undo").hasAttribute("aria-disabled")).toBe(false);
      tap(named("Undo"), 200, 30);
      pass(80);
    }
    expect(named("Undo").hasAttribute("aria-disabled")).toBe(true);
    for (const room of ["Room 2", "Room 3", "Room 4"]) {
      tap(named("Next room"), 150, 30);
      pass(80);
      expect(named(new RegExp(`^${room}, `))).not.toBeNull();
    }
    fireEvent.click(named("Show the whole house"));
    for (let press = 0; press < 3; press++) {
      const { scale } = sceneCamera(scene);
      tap(named("Zoom in"), 880, 400);
      pass(80);
      expect(sceneCamera(scene).scale).toBeGreaterThan(scale);
    }
  });

  it("walks on for quick taps on the floor, and uses no piece that the view moves there", () => {
    renderHome();
    tap(floor(), 450, 380);
    pass(130);
    tap(floor(), 450, 420);
    pass(130);
    tap(floor(), 452, 420);
    pass(130);
    tap(named("Bed: Sleep"), 452, 420);
    pass(3000);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
    expect(figure().y).toBeGreaterThan(56);
  });

  it("goes on to a neighbour that was there all along", () => {
    renderHome();
    tap(floor(), 450, 380);
    pass(130);
    tap(named("Bed: Sleep"), 460, 380, performance.now(), floor());
    pass(3000);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
  });

  it("does not use a piece under the menu entry that was pressed", async () => {
    renderHome();
    fireEvent.contextMenu(floor(), { button: 2, clientX: 450, clientY: 380 });
    pass(1000);
    tap(screen.getByRole("menuitem", { name: "Walk here" }), 460, 390);
    pass(130);
    tap(named("Bed: Sleep"), 460, 390);
    pass(3000);
    expect(sceneProps.onSleep).not.toHaveBeenCalled();
    tap(named("Bed: Sleep"), 460, 390);
    pass(3000);
    expect(sceneProps.onSleep).toHaveBeenCalledTimes(1);
  });

  it("takes quick presses on a setting's words and its switch as ones on the same control", () => {
    renderHome();
    fireEvent.click(named("Settings"));
    pass(1000);
    const walking = screen.getByRole("switch", { name: "Walk to furniture" });
    const words = screen.getByText("Walk to furniture");
    for (const [pressed, isOn] of [
      [words, "false"],
      [words, "true"],
      [walking, "false"],
      [words, "true"],
    ] as const) {
      tap(pressed, 700, 80);
      pass(130);
      expect(walking.getAttribute("aria-checked")).toBe(isOn);
    }
  });

  it("picks a dropped piece up again at once", () => {
    renderHome({ canDecorate: true });
    fireEvent.click(named("Decorate"));
    pass(1000);
    const bedButton = named("Move Bed");
    screen.getByRole("group", {
      name: "Owned furniture",
    }).parentElement!.getBoundingClientRect = () => new DOMRect(0, 600, 900, 75);
    const start = bedButton.style.left;
    // A drag that ends with a click on whatever holds both of its ends.
    firePointerEvent(bedButton, "pointerdown", 1, 300, 200);
    firePointerEvent(document.body, "pointermove", 1, 340, 230);
    firePointerEvent(document.body, "pointerup", 1, 340, 230);
    fireEvent.click(floor(), { clientX: 340, clientY: 230, detail: 1 });
    const dropped = bedButton.style.left;
    expect(dropped).not.toBe(start);
    pass(130);
    underPointer = bedButton;
    firePointerEvent(bedButton, "pointerdown", 1, 340, 230);
    firePointerEvent(document.body, "pointermove", 1, 380, 250);
    firePointerEvent(document.body, "pointerup", 1, 380, 250);
    expect(bedButton.style.left).not.toBe(dropped);
  });
});

describe("What a quick press takes for the same control", () => {
  const Guarded = ({ children }: { children: ReactNode }) => (
    <div {...useSamePlaceGuard("")}>{children}</div>
  );
  /** Presses `first`, puts `next` in its place and presses that at once. */
  const pressBoth = (
    first: (press: () => void) => ReactNode,
    next: (press: () => void) => ReactNode,
  ) => {
    const press = vi.fn();
    const view = render(<Guarded>{first(() => undefined)}</Guarded>);
    pass(1000);
    tap(view.getByRole("button"), 100, 100);
    view.rerender(<Guarded>{next(press)}</Guarded>);
    pass(130);
    tap(view.getAllByRole("button").at(-1)!, 100, 100);
    return press.mock.calls.length === 1;
  };
  const button = (key: string, name: string, data = {}) =>
    function render(onClick: () => void) {
      return (
        <button key={key} type="button" aria-label={name} {...data} onClick={onClick} />
      );
    };

  it.each([
    { next: "built anew", name: "Turn", isTaken: true },
    { next: "another one in its place", name: "Put away", isTaken: false },
  ])("takes a press on a control that is $next: $isTaken", ({ name, isTaken }) => {
    expect(pressBoth(button("a", "Turn"), button("b", name))).toBe(isTaken);
  });

  it("does not take a namesake for a control that is still there", () => {
    const both = (onClick: () => void) => (
      <>
        {button("a", "Cancel")(() => undefined)}
        {button("b", "Cancel")(onClick)}
      </>
    );
    expect(pressBoth(button("a", "Cancel"), both)).toBe(false);
  });

  it("knows a garden by its bubble too", () => {
    const garden = { "data-home-piece": "garden" };
    const both = (onClick: () => void) => (
      <>
        {button("a", "", garden)(() => undefined)}
        {button("b", "Garden: Farm", garden)(onClick)}
      </>
    );
    expect(pressBoth(button("a", "", garden), both)).toBe(true);
  });
});

const WALK_HINT = /Walk with WASD/;
const owner: SpriteUser = { gender: "Male", attributes: [], items: [] };
const [bed, , kitchen] = sceneProps.layout as [
  (typeof sceneProps.layout)[number],
  (typeof sceneProps.layout)[number],
  (typeof sceneProps.layout)[number],
];
const kuro: HomePet = {
  id: "pet-kuro",
  name: "Kuro",
  image: "/kuro.webp",
  facing: "right",
  species: "Cat",
  isActive: false,
};
const petHint = {
  isLoading: false,
  isOnWakeIsland: false,
  canTravel: true,
  onRetry: () => undefined,
};
const shiro: HomePet = { ...kuro, id: "pet-shiro", name: "Shiro" };
const SPECIES = ["Hound", "Cat", "Bear", "Frog", "Hound", "Dragon"];
/** As many pets as a player can have. */
const sixPets: HomePet[] = SPECIES.map((species, index) => ({
  ...kuro,
  id: `pet-${index + 1}`,
  name: `Pet${index + 1}`,
  species,
  isActive: index === 0,
}));

/**
 * The player's town house, whose painting is three times as wide as the world's unit, with only
 * a bed in it. Its scene gets a size after the first measurement, so the whole house stays in view.
 */
const renderHome = (
  overrides: Partial<ComponentProps<typeof HomeScene>> = {},
  wrapper?: typeof ScreenHost,
) => {
  const props = {
    ...sceneProps,
    homeType: "TOWN_HOUSE",
    layout: [bed],
    owner,
    onNavigate,
    ...overrides,
  } satisfies ComponentProps<typeof HomeScene>;
  const view = render(<HomeScene {...props} />, { wrapper });
  const scene = view.getByRole("group", { name: "Home scene" });
  scene.setPointerCapture = () => undefined;
  scene.getBoundingClientRect = () => new DOMRect(0, 0, 900, 675);
  pass(32);
  return { view, scene, props };
};

/** The town house with a low table whose front edge has its middle at a point. */
const withTable = (front: { x: number; y: number }, width = 8, depth = 10) => {
  const flat = { x: 0, y: 60 - depth, width: 100, height: depth };
  const table: HomeFurniture = {
    ...rugDefinition,
    id: "owned-table",
    width,
    isFloor: false,
    groundAnchor: 60,
    geometry: { aspectRatio: 4 / 3, visibleBounds: flat, footprint: flat },
    views: {},
  };
  const placeAt = (x: number, y: number) =>
    ({ id: table.id, x, y, room: "main", rotation: 0 }) as const;
  const groundAt = (x: number, y: number) =>
    getHomePieceBounds(table, placeAt(x, y), "TOWN_HOUSE")!.ground;
  const [zero, hundred] = [groundAt(0, 0), groundAt(100, 100)];
  const place = placeAt(
    (100 * (front.x - zero.x - zero.width / 2)) / (hundred.x - zero.x),
    (100 * (front.y - zero.y - zero.height)) / (hundred.y - zero.y),
  );
  return { furniture: [...starterFurniture, table], layout: [bed, place] };
};

/** The open pet card's place in the window; there is no layout here. */
const stubCard = () => {
  const measure = Element.prototype.getBoundingClientRect;
  // Where the function lives, as putting a spy back leaves a copy on any other prototype.
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
    this: Element,
  ) {
    return this.querySelector(":scope > [data-home-control=pet-card]")
      ? new DOMRect(62, 66, 232, 220)
      : measure.call(this);
  });
};

/** Let time pass: frames, timers and clocks together. */
const pass = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

/** Where an element stands, in percent of the painting. */
const standsAt = ({ style }: HTMLElement) => ({
  x: Number.parseFloat(style.left) / 3,
  y: Number.parseFloat(style.top) / 3,
});
const figure = () => standsAt(screen.getByRole("img", { name: /^You/ }));
/** The animal in the picture; what is near also has a button of that name for thumbs. */
const petButton = (name: string) =>
  within(screen.getByRole("group", { name: "Home scene" })).getByRole("button", {
    name: `Pet ${name}`,
  });
const petAt = (name: string) => standsAt(petButton(name));
const expectFigureAt = (x: number, y: number) => {
  // Within half a percent of the painting: a frame's step and a grid cell.
  expect(figure().x).toBeCloseTo(x, 0);
  expect(figure().y).toBeCloseTo(y, 0);
};
const hasHeart = (pet: HTMLElement) => !!pet.querySelector(".lucide-heart");
/** Tags over the picture; a key in front means that E uses it. */
const tags = () =>
  [
    ...screen
      .getByRole("group", { name: "Home scene" })
      .querySelectorAll(
        '[data-home-camera] > [aria-hidden="true"].pointer-events-none',
      ),
  ].flatMap((tag) => tag.textContent || []);

/**
 * A press and the click it ends in, as a browser sends them, at a point of the painting while the
 * whole house is in view.
 */
const clickAt = (target: HTMLElement, x: number, y: number) => {
  const at = [x * 9, y * 6.75] as const;
  firePointerEvent(target, "pointerdown", 1, ...at);
  firePointerEvent(target, "pointerup", 1, ...at);
  fireClick(target, x, y);
};
const fireClick = (target: HTMLElement, x: number, y: number) =>
  fireEvent.click(target, { clientX: x * 9, clientY: y * 6.75, detail: 1 });
/**
 * One whole press as a browser sends it for a mouse or finger, at a point of the window. Returns
 * whether it may take the focus.
 */
const tap = (
  target: HTMLElement,
  clientX: number,
  clientY: number,
  /** When the player pressed, which a slow page learns later. */
  pressedAt = performance.now(),
  /** What is at the spot of the press before, when that is not what this one meets. */
  before: Element = target,
) => {
  underPointer = before;
  return send(target, [...PRESS, ...RELEASE], clientX, clientY, pressedAt);
};
const PRESS = ["pointerdown", "mousedown"];
const RELEASE = ["pointerup", "mouseup", "click"];
const send = (
  target: HTMLElement,
  types: string[],
  clientX: number,
  clientY: number,
  timeStamp = performance.now(),
) => {
  let canFocus = true;
  for (const type of types) {
    const event = new window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX,
      clientY,
      detail: 1,
    });
    Object.defineProperty(event, "pointerId", { value: 1 });
    const isUnprevented = fireEvent(target, stampedAt(event, timeStamp));
    if (type === "mousedown") canFocus = isUnprevented;
  }
  return canFocus;
};
const clickPiece = (name: string) =>
  clickAt(screen.getByRole("button", { name }), 45, 25);
const dockButton = (name: RegExp) =>
  within(screen.getByRole("group", { name: "Home actions" })).getByRole("button", {
    name,
  });

/** Right-click something at a point of the painting; returns what the menu offers. */
const openMenu = (target: HTMLElement, x: number, y: number) => {
  fireEvent.contextMenu(target, { button: 2, clientX: x * 9, clientY: y * 6.75 });
  return screen.getAllByRole("menuitem").map((item) => item.textContent!.trim());
};
/** Ask for the menu of an element as a browser does; some send no `pointerType`. */
const sendContextMenu = (
  target: HTMLElement,
  form: { button: number; ctrlKey?: boolean; pointerType?: string },
  clientX: number,
  clientY: number,
) => {
  const { button, ctrlKey, pointerType } = form;
  const event = new window.MouseEvent("contextmenu", {
    bubbles: true,
    cancelable: true,
    button,
    ctrlKey,
    clientX,
    clientY,
  });
  if (pointerType) Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(target, event);
};
const touchEvent = (type: string, clientX: number, clientY: number) => {
  const event = new window.MouseEvent(type, {
    bubbles: true,
    button: 0,
    clientX,
    clientY,
  });
  Object.defineProperty(event, "pointerId", { value: 1 });
  Object.defineProperty(event, "pointerType", { value: "touch" });
  return event;
};
const choose = (name: string) => {
  fireEvent.click(screen.getByRole("menuitem", { name }));
  expect(screen.queryByRole("menu")).toBeNull();
};

const hover = (target: HTMLElement, pointerType: string, clientX = 0, clientY = 0) => {
  const event = new window.MouseEvent("pointerover", {
    bubbles: true,
    clientX,
    clientY,
  });
  Object.defineProperty(event, "pointerType", { value: pointerType });
  fireEvent(target, event);
};
