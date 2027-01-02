import { type RefObject, useEffect, useRef, useState } from "react";
import type { HomeType } from "@/drizzle/constants";
import {
  boundHomeCamera,
  getHomeOverviewCamera,
  getHomeRoomCamera,
  HOME_CAMERA_MAX_SCALE,
  type HomeCamera,
  type HomeRoomId,
  homeCameraTransform,
  moveHomeCamera,
  zoomHomeCamera,
  zoomHomeCameraTo,
} from "@/libs/homeProperty";
import { HOME_ART_PLANS, type HomePoint } from "@/libs/homeRoomGeometry";
import { type HomeWalkRect, homeFigureScale } from "@/libs/homeWalk";
import { isMotionReduced } from "@/utils/dom";

/**
 * The view into a home: pan, pinch and wheel, following a figure, and framing rooms. Gestures
 * and the followed figure move the picture without rendering; `view` is the last deliberate
 * view, for whatever is laid out over the picture.
 */
export const useHomeCamera = ({
  homeType,
  barRef,
  trayRef,
  cardRef,
  isCardOpen,
  isCloseUp,
  openOn,
}: {
  homeType: HomeType;
  /** The editor's bar, which covers the top of the window. */
  barRef: RefObject<HTMLDivElement | null>;
  /** The editor's drawer, which covers the bottom of the window. */
  trayRef: RefObject<HTMLDivElement | null>;
  /** The open card of a watched pet, which lies over the picture too. */
  cardRef: RefObject<HTMLDivElement | null>;
  isCardOpen: boolean;
  /** Open close to where people are instead of on the whole house. */
  isCloseUp: boolean;
  openOn: () => HomePoint;
}) => {
  const { size, aspectRatio } = HOME_ART_PLANS[homeType];
  const unit = size / 100;
  const sceneRef = useRef<HTMLFieldSetElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState(() => getHomeOverviewCamera(homeType));
  // While the picture moves without rendering, the ref is ahead of the state.
  const cameraRef = useRef(camera);
  // The window can be taller than the painting; camera math counts in the painting's width.
  const [viewHeight, setViewHeight] = useState(100);
  /** The window's width in pixels, to within one. */
  const [width, setWidth] = useState(0);
  /** The height that no drawer covers. */
  const openHeight = useRef(100);
  /**
   * The height the camera's limits count with. A higher drawer lowers it at once, but a lower
   * one raises it only with the next framing: until then the next touch would pull the
   * picture into limits it was not framed for.
   */
  const limitHeight = useRef(100);
  /** How far the editor's bar reaches down. */
  const barHeight = useRef(0);
  /** How far the painting was pulled down to show something at its top below the bar. */
  const headroom = useRef(0);
  /** What the bar and the drawer leave open, in pixels from the window's upper edge. */
  const [openTop, setOpenTop] = useState(0);
  const [openBottom, setOpenBottom] = useState(0);
  /** Where a watched pet is shown: the middle of what its card leaves free. */
  const petSpot = useRef<HomePoint & { isBeside: boolean }>({
    x: 50,
    y: 50,
    isBeside: true,
  });
  /** Whom the view follows; looking around lets go until the next walk. */
  const followed = useRef<"player" | "pet" | null>("player");

  /** Draw a view now; every deliberate change also becomes the rendered one. */
  const draw = (next: HomeCamera) => {
    cameraRef.current = next;
    const layer = layerRef.current;
    if (!layer) return;
    layer.style.transform = homeCameraTransform(next);
    layer.style.setProperty("--home-zoom", String(next.scale));
  };
  const move = (next: HomeCamera) => {
    draw(next);
    setCamera(next);
  };
  const bound = (next: HomeCamera) =>
    boundHomeCamera(next, homeType, limitHeight.current, headroom.current);

  /** The painting's frame at scale 1, which every camera percentage refers to. */
  const frame = () => {
    const rect = sceneRef.current?.getBoundingClientRect();
    return rect?.width
      ? new DOMRect(rect.left, rect.top, rect.width, rect.width / aspectRatio)
      : null;
  };
  /** A place in the window as percent of the painting. */
  const pointAt = (clientX: number, clientY: number): HomePoint | null => {
    const rect = frame();
    if (!rect) return null;
    const { x, y, scale } = cameraRef.current;
    return {
      x: (((clientX - rect.left) / rect.width) * 100 - x) / scale / unit,
      y: (((clientY - rect.top) / rect.height) * 100 - y) / scale / unit,
    };
  };

  const zoomAt = (factor: number, x: number, y: number) =>
    move(
      zoomHomeCameraTo(
        cameraRef.current,
        cameraRef.current.scale * factor,
        homeType,
        { x, y },
        { x, y },
        limitHeight.current,
        headroom.current,
      ),
    );
  const zoomBy = (factor: number) => zoomAt(factor, 50, openHeight.current / 2);
  const showWholeHouse = () => {
    followed.current = null;
    headroom.current = 0;
    limitHeight.current = openHeight.current;
    move(bound(getHomeOverviewCamera(homeType)));
  };
  const panBy = (dx: number, dy: number) => {
    const { x, y, scale } = cameraRef.current;
    move(bound({ scale, x: x - dx, y: y - dy }));
  };
  /**
   * A browser scrolls a focused piece into sight even where nothing should scroll, and the
   * picture would no longer lie where the view says. Look there with the view instead.
   */
  const absorbScroll = () => {
    const scene = sceneRef.current;
    const rect = frame();
    if (!scene || !rect || !(scene.scrollLeft || scene.scrollTop)) return;
    const { scrollLeft, scrollTop } = scene;
    scene.scrollLeft = 0;
    scene.scrollTop = 0;
    // A watched pet would take the view away from the piece again.
    followed.current = null;
    panBy((scrollLeft * 100) / rect.width, (scrollTop * 100) / rect.height);
  };
  /**
   * Whether enough of a place in the property can be seen: of the place itself, or of the
   * window when that shows only a part of it.
   */
  const shows = (place: HomeWalkRect) => {
    const { x, y, scale } = cameraRef.current;
    const top = barHeight.current;
    const bottom = openHeight.current;
    const seen = (from: number, length: number, start: number, end: number) =>
      Math.min(from + length * scale, end) - Math.max(from, start);
    const across = seen(x + place.x * scale, place.width, 0, 100);
    const down = seen(y + place.y * scale, place.height, top, bottom);
    if (across <= 0 || down <= 0) return false;
    const whole = Math.min(
      100 * (bottom - top),
      place.width * place.height * scale ** 2,
    );
    return across * down >= whole * SEEN_SHARE;
  };
  /**
   * Frame one room above the drawer. The bar over it and the tools under a piece take about
   * the same height, so its middle stays in the middle. A `place` in it that matters comes
   * out from behind the bar and the drawer, in a low window with room for the tools below.
   */
  const showRoom = (id: HomeRoomId, place?: HomeWalkRect) => {
    const { x, y, scale } = getHomeRoomCamera(homeType, id);
    const open = openHeight.current;
    const top = barHeight.current;
    const next = Math.max(
      getHomeOverviewCamera(homeType).scale,
      scale * Math.min(1, open / 100) * 0.92,
    );
    headroom.current = 0;
    limitHeight.current = open;
    const framed = bound({
      scale: next,
      x: 50 - ((50 - x) / scale) * next,
      y: open / 2 - ((50 - y) / scale) * next,
    });
    if (place) {
      const from = framed.y + place.y * next;
      const until = from + place.height * next;
      const tools = width ? (TOOLS_ROW * 100 * aspectRatio) / width : 0;
      const end = open - top < 2 * tools ? open - tools : open;
      framed.y += Math.max(top - from, Math.min(0, end - until));
      headroom.current = Math.min(top, Math.max(0, framed.y));
    }
    move(bound(framed));
  };

  const pointers = useRef(
    new Map<
      number,
      { x: number; y: number; startX: number; startY: number; canPan: boolean }
    >(),
  );
  const hasPinched = useRef(false);
  const hasPanned = useRef(false);
  // The scene is measured once per gesture, and its view committed when the last pointer lifts.
  const gesture = useRef<{ rect: DOMRect; camera: HomeCamera } | null>(null);
  const commitFrame = useRef<number | null>(null);

  const settling = useRef(0);
  const middle = (): HomePoint => ({ x: 50, y: openHeight.current / 2 });
  /** One frame's step on the way to a view. */
  const glideTo = (target: HomeCamera) => {
    const { x, y } = cameraRef.current;
    const share = isMotionReduced() ? 1 : FOLLOW_SHARE;
    draw({
      scale: target.scale,
      x: x + (target.x - x) * share,
      y: y + (target.y - y) * share,
    });
  };
  /** Glide after a figure, unless the player looks around or follows someone else. */
  const follow = (point: HomePoint, who: "player" | "pet") => {
    if (gesture.current || followed.current !== who) return;
    const { scale } = cameraRef.current;
    const spot = who === "pet" ? petSpot.current : middle();
    const wanted = centerOn(point, scale, unit, spot);
    const target = bound(wanted);
    // A pet near the painting's edge still has to come out from under its card, to the side
    // or downwards.
    if (who === "pet") {
      if (petSpot.current.isBeside) target.x = wanted.x;
      else target.y = wanted.y;
    }
    glideTo(target);
  };
  const setFollowed = (who: "player" | "pet") => {
    followed.current = who;
  };
  /** Bring a view that shows more than the painting back to its edge. */
  const settle = () => {
    if (gesture.current || followed.current === "pet") return;
    const { x, y } = cameraRef.current;
    const target = bound(cameraRef.current);
    if (isMotionReduced() || Math.hypot(target.x - x, target.y - y) < 0.1) {
      move(target);
      return;
    }
    glideTo(target);
    settling.current = requestAnimationFrame(() => latest.current.settle());
  };
  /** Stop watching a pet; the view stays until the player moves. */
  const leavePet = () => {
    if (followed.current === "pet") followed.current = "player";
    cancelAnimationFrame(settling.current);
    settle();
  };

  const press = (event: React.PointerEvent<HTMLElement>) => {
    if (pointers.current.size === 0) {
      hasPinched.current = false;
      hasPanned.current = false;
    }
    const element = event.target as HTMLElement;
    const canPan = !element.closest("button:not([data-home-room])");
    pointers.current.set(event.pointerId, {
      x: event.clientX,
      y: event.clientY,
      startX: event.clientX,
      startY: event.clientY,
      canPan,
    });
    if (pointers.current.size > 1) hasPinched.current = true;
    // Capture on a room's button so a stationary pointer still clicks that room.
    if (canPan || hasPinched.current)
      (
        element.closest<HTMLElement>("[data-home-room]") ?? event.currentTarget
      ).setPointerCapture(event.pointerId);
  };
  /** `isTracked`: something over the picture has to keep up with the view. */
  const drag = (event: React.PointerEvent<HTMLElement>, isTracked: boolean) => {
    const previous = pointers.current.get(event.pointerId);
    const rect = gesture.current?.rect ?? frame();
    if (!previous || !rect) return;
    const other = [...pointers.current].find(([id]) => id !== event.pointerId)?.[1];
    const next = { x: event.clientX, y: event.clientY };
    pointers.current.set(event.pointerId, { ...previous, ...next });
    if (!other && !previous.canPan && !hasPinched.current) return;
    if (Math.hypot(next.x - previous.startX, next.y - previous.startY) > 4)
      hasPanned.current = true;
    const view = moveHomeCamera(
      gesture.current?.camera ?? cameraRef.current,
      homeType,
      rect,
      previous,
      next,
      other,
      limitHeight.current,
      headroom.current,
    );
    gesture.current = { rect, camera: view };
    if (hasPanned.current) followed.current = null;
    draw(view);
    if (isTracked && commitFrame.current === null)
      commitFrame.current = requestAnimationFrame(() => {
        commitFrame.current = null;
        if (gesture.current) move(gesture.current.camera);
      });
  };
  const release = (pointerId: number) => {
    pointers.current.delete(pointerId);
    const ended = gesture.current;
    if (pointers.current.size > 0 || !ended) return;
    gesture.current = null;
    if (commitFrame.current !== null) cancelAnimationFrame(commitFrame.current);
    commitFrame.current = null;
    move(ended.camera);
  };
  /** Whether a finger or the mouse is down on the picture. */
  const isHeld = () => pointers.current.size > 0;
  /** Whether the pointer that is about to click has moved the view instead. */
  const isGesture = () => hasPanned.current || hasPinched.current;
  /** Drop every pointer; the rest of their press does nothing. */
  const abandonPointers = () => {
    pointers.current.clear();
    gesture.current = null;
    hasPinched.current = true;
  };

  const measureCard = () => {
    const rect = sceneRef.current?.getBoundingClientRect();
    const card = cardRef.current?.getBoundingClientRect();
    petSpot.current = { ...middle(), isBeside: true };
    if (!rect?.width || !card?.width) return;
    const right = card.right - rect.left;
    const bottom = card.bottom - rect.top;
    // Beside the card if as much room is left there, otherwise below it.
    petSpot.current =
      rect.width - right >= card.width
        ? {
            x: (50 * (right + rect.width)) / rect.width,
            y: middle().y,
            isBeside: true,
          }
        : {
            x: 50,
            y:
              (50 *
                aspectRatio *
                (bottom + Math.max(bottom, rect.height - DOCK_SPACE))) /
              rect.width,
            isBeside: false,
          };
  };

  /** Take the height of the bar and the drawer, without moving the picture. */
  const measureCovers = () => {
    const rect = sceneRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const { width, height } = rect;
    const bar = barRef.current;
    const drawer = trayRef.current;
    const top = bar ? bar.offsetHeight + 8 : 0;
    const bottom = height - (drawer ? drawer.offsetHeight + 8 : 0);
    const share = (100 * aspectRatio) / width;
    barHeight.current = top * share;
    openHeight.current = bottom * share;
    limitHeight.current = Math.min(limitHeight.current, openHeight.current);
    headroom.current = Math.min(headroom.current, barHeight.current);
    setOpenTop(top);
    setOpenBottom(bottom);
  };
  /** Keep up with a bar and a drawer that change their height, as long as they show. */
  const watchCovers = () => {
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => latest.current.measureCovers());
    for (const { current } of [barRef, trayRef]) if (current) observer.observe(current);
    return () => observer.disconnect();
  };

  /** Whether the player shows above the drawer: the middle of the figure, or all of it. */
  const isPlayerShown = (isWhole: boolean) => {
    const { x, y, scale } = cameraRef.current;
    const middle = openOn();
    const across = x + middle.x * unit * scale;
    const down = y + middle.y * unit * scale;
    const half = isWhole ? FIGURE_HALF * homeFigureScale(homeType) * unit * scale : 0;
    return (
      across >= 0 && across <= 100 && down >= half && down <= openHeight.current - half
    );
  };

  // Open on the player or the middle of a guest room, close enough to see and touch things.
  const openedOn = useRef("");
  /** The window's height at the last measurement, in the camera's measure. */
  const fittedHeight = useRef(0);
  /** The window's width at the last measurement, in pixels. */
  const fittedWidth = useRef(0);
  /** The scale the view opened with; any other is the player's own. */
  const openedScale = useRef(0);
  const fit = () => {
    const rect = sceneRef.current?.getBoundingClientRect();
    if (!rect?.width) return;
    const { width, height } = rect;
    const full = ((height * aspectRatio) / width) * 100;
    const isTurned = width !== fittedWidth.current;
    const isResized = isTurned || full !== fittedHeight.current;
    fittedWidth.current = width;
    fittedHeight.current = full;
    // People are equally large in every home, and the painting always fills the window.
    const closeUp = Math.min(
      HOME_CAMERA_MAX_SCALE,
      Math.max(
        getHomeOverviewCamera(homeType).scale,
        width < 600 ? 0.9 : 0.62,
        full / size,
      ),
    );
    const center = middle();
    const isKeptInView =
      isResized && isCloseUp && followed.current === "player" && isPlayerShown(false);
    setViewHeight(full);
    // A page whose scrollbar hides below a menu can differ by a part of a pixel.
    setWidth((taken) => (Math.abs(width - taken) < 1 ? taken : width));
    measureCovers();
    limitHeight.current = openHeight.current;
    measureCard();
    const key = `${homeType}:${isCloseUp}`;
    let next = cameraRef.current;
    if (openedOn.current !== key) {
      openedOn.current = key;
      pointers.current.clear();
      gesture.current = null;
      next = getHomeOverviewCamera(homeType);
      if (isCloseUp) {
        followed.current = "player";
        openedScale.current = closeUp;
        next = centerOn(openOn(), closeUp, unit, middle());
      }
    } else if (isResized) {
      // A finger that stays on the picture goes on from the new view.
      gesture.current = null;
      const isReopened = isTurned && next.scale === openedScale.current;
      const scale = isReopened ? closeUp : next.scale;
      if (isReopened) openedScale.current = scale;
      // What is in the middle of the view stays there, as when a phone is turned.
      next = zoomHomeCamera(next, scale, center, middle());
    }
    // A watched pet can be shown beyond the painting's edge.
    move(followed.current === "pet" ? next : bound(next));
    // The middle alone can lose a player who stood near the edge of a higher view.
    if (isKeptInView && !isPlayerShown(true))
      move(bound(centerOn(openOn(), next.scale, unit, middle())));
  };
  const latest = useRef({ zoomAt, fit, measureCard, measureCovers, settle, release });
  useEffect(() => {
    latest.current = { zoomAt, fit, measureCard, measureCovers, settle, release };
  });
  useEffect(() => {
    // A press can end anywhere, also on a control over the picture or outside of it.
    const end = (event: PointerEvent) => latest.current.release(event.pointerId);
    window.addEventListener("pointerup", end);
    window.addEventListener("pointercancel", end);
    return () => {
      window.removeEventListener("pointerup", end);
      window.removeEventListener("pointercancel", end);
      cancelAnimationFrame(settling.current);
    };
  }, []);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    const wheel = (event: WheelEvent) => {
      event.preventDefault();
      const rect = scene.getBoundingClientRect();
      if (!rect.width) return;
      latest.current.zoomAt(
        event.deltaY > 0 ? 0.9 : 1.1,
        ((event.clientX - rect.left) / rect.width) * 100,
        ((event.clientY - rect.top) / rect.width) * aspectRatio * 100,
      );
    };
    // A non-passive listener keeps wheel zoom from scrolling the surrounding page.
    scene.addEventListener("wheel", wheel, { passive: false });
    return () => scene.removeEventListener("wheel", wheel);
  }, [aspectRatio]);
  useEffect(() => latest.current.fit(), [isCloseUp, homeType]);
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => latest.current.fit());
    observer.observe(scene);
    return () => observer.disconnect();
  }, []);
  // A card grows and shrinks with what is open in it.
  useEffect(() => {
    if (!isCardOpen || !cardRef.current) return;
    latest.current.measureCard();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => latest.current.measureCard());
    observer.observe(cardRef.current);
    return () => observer.disconnect();
  }, [isCardOpen, cardRef]);

  return {
    sceneRef,
    layerRef,
    view: camera,
    viewHeight,
    width,
    openTop,
    openBottom,
    /** Wide enough for a sheet beside the picture instead of over its lower part. */
    isWide: width >= WIDE_WINDOW,
    pointAt,
    /** Measure again, after the drawer opened or closed. */
    fit,
    watchCovers,
    zoomBy,
    panBy,
    absorbScroll,
    showWholeHouse,
    shows,
    showRoom,
    follow,
    setFollowed,
    leavePet,
    press,
    drag,
    release,
    isHeld,
    isGesture,
    abandonPointers,
  };
};

/** A view with a point of the painting at a place in the window. */
const centerOn = (
  point: HomePoint,
  scale: number,
  unit: number,
  at: HomePoint,
): HomeCamera => ({
  scale,
  x: at.x - point.x * unit * scale,
  y: at.y - point.y * unit * scale,
});

/** Pixels that a piece's tools take above or below it, with the gap between them. */
export const TOOLS_ROW = 58;
/** Share of a place, or of the window, that has to be seen for the view to stay. */
const SEEN_SHARE = 0.25;
/** Share of the way to the followed figure the view covers each frame. */
const FOLLOW_SHARE = 0.14;
/** Half a figure's height with a little air, in percent of the mansion painting's. */
const FIGURE_HALF = 6.5;
/** Pixels that the dock and the use button above it take on a narrow window. */
const DOCK_SPACE = 136;
/** Width in pixels from which the window's sheets open beside the picture. */
const WIDE_WINDOW = 560;

export type HomeCameraControls = ReturnType<typeof useHomeCamera>;
