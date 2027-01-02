"use client";

import { Paintbrush, Settings, Users } from "lucide-react";
import {
  type ReactNode,
  type RefObject,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { ContextMenu, ContextMenuTrigger } from "@/components/ui/context-menu";
import {
  type CombatBiome,
  HOME_FURNITURE_MAX_PLACEMENTS,
  type HomeType,
  type UserStatus,
} from "@/drizzle/constants";
import { TOOLS_ROW, useHomeCamera } from "@/hooks/home/useHomeCamera";
import {
  type HomeDraft,
  type HomeEditorControls,
  TRAY,
  useHomeEditor,
} from "@/hooks/home/useHomeEditor";
import { useHomeWalkKeys } from "@/hooks/home/useHomeWalkKeys";
import { useSamePlaceGuard } from "@/hooks/home/useSamePlaceGuard";
import { useLocalStorage } from "@/hooks/localstorage";
import { useIsSecondPress } from "@/hooks/useSecondPressGuard";
import { UnsavedChangesGuard } from "@/hooks/useUnsavedChangesGuard";
import { EditorBar, EditorTray, PieceTools } from "@/layout/HomeEditor";
import { HomeFarmBubble } from "@/layout/HomeFarmBubble";
import { HomeFloors } from "@/layout/HomeFloors";
import {
  HomeDock,
  HomePlate,
  HomeSettings,
  HomeZoom,
  HudButton,
  HudNotice,
  HudPanel,
  PANEL_SPACE,
  PetPortrait,
} from "@/layout/HomeHud";
import {
  HomeLife,
  type HomeLifeControls,
  type HomeNear,
  type HomePet,
  type HomeSpot,
} from "@/layout/HomeLife";
import { HomeMenu, type HomeMenuTarget } from "@/layout/HomeMenu";
import { HomePetCard } from "@/layout/HomePetCard";
import {
  HomePetHint,
  HomePetHintPortrait,
  type PetHintState,
} from "@/layout/HomePetHint";
import { HomePiece, homePieceLayer, NUDGES } from "@/layout/HomePiece";
import { HomePropertyBackdrop, homeArtUrl } from "@/layout/HomePropertyBackdrop";
import Image from "@/layout/Image";
import type { SpriteUser } from "@/libs/characterSprites/appearance";
import type { FarmTasks } from "@/libs/farming";
import {
  getHomeFurnitureRotations,
  getHomePieceBounds,
  type HomeFurniture,
  projectHomePlacement,
} from "@/libs/home";
import { isPointInHomePolygon } from "@/libs/homeFloorGeometry";
import {
  getHomePlacementRoom,
  type HomeRoomId,
  homeCameraTransform,
} from "@/libs/homeProperty";
import { HOME_ART_PLANS, type HomePoint } from "@/libs/homeRoomGeometry";
import {
  getHomeWalkStart,
  type HomeWalkRect,
  homeFigureScale,
  homeRectCenter,
} from "@/libs/homeWalk";
import { cn } from "@/libs/shadui";
import type { HomePlacement, HomeRoomStyle } from "@/validators/home";

/** A furnished residence with a reversible draft; the page owns persistence and game actions. */
export const HomeScene = ({
  homeType,
  biome = "ground",
  isGuest,
  sleepStatus,
  isTogglingSleep,
  isCovered = false,
  onSleep,
  onStorage,
  onKitchen,
  onFarm,
  isDecorating,
  onDecoratingChange,
  layout = [],
  furniture = [],
  revision = 0,
  canDecorate = false,
  isSaving = false,
  isMovingPiece = false,
  isRefreshingFurniture = false,
  furnitureError,
  onDraftChange,
  onSave,
  styles = [],
  isVisiting = false,
  owner,
  pets = [],
  hud,
  editorTools,
  editorRef,
  onNavigate,
}: HomeSceneProps) => {
  const isAsleep = sleepStatus === "ASLEEP";
  const canToggleSleep = sleepStatus === "AWAKE" || isAsleep;
  const canSleep = canToggleSleep && !isTogglingSleep;
  const hasFigures = !!owner && !isVisiting && !isGuest;
  // The player and pets walk here while nobody decorates.
  const isLiving = hasFigures && !isDecorating;
  const unit = HOME_ART_PLANS[homeType].size / 100;
  const figureScale = homeFigureScale(homeType);
  /** The camera looks at a figure's middle rather than at its feet. */
  const middleOf = ({ x, y }: HomePoint) => ({ x, y: y - 4 * figureScale });

  const rootRef = useRef<HTMLDivElement>(null);
  const barRef = useRef<HTMLDivElement>(null);
  const trayRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  const life = useRef<HomeLifeControls | null>(null);
  /** The control that takes the focus once it shows: the first of these that is there. */
  const focusNext = useRef<string[] | null>(null);
  const settleFocus = () => {
    const control = focusNext.current
      ?.map((name) =>
        rootRef.current?.querySelector<HTMLElement>(
          `[data-home-control="${CSS.escape(name)}"]`,
        ),
      )
      .find((element) => !!element);
    if (!control) return false;
    focusNext.current = null;
    control.focus({ preventScroll: true });
    return true;
  };
  /** Whether the player went on elsewhere on the page, and keeps the focus there. */
  const isFocusElsewhere = () => {
    const { activeElement } = document;
    const root = rootRef.current;
    // The body or a dialog around the page has it once its control is gone. A menu of the
    // scene lies outside of the scene's element.
    return (
      !!activeElement &&
      !activeElement.contains(root) &&
      !root?.contains(activeElement) &&
      !activeElement.closest("[role=menu]")
    );
  };
  /**
   * The pet whose card is open, or the hint in its place; the camera stays with a pet until
   * the player moves on.
   */
  const [openPetId, setOpenPetId] = useState<string | null>(null);
  const openPet = pets.find(({ id }) => id === openPetId);
  const openHint = hasFigures && openPetId === PET_HINT ? hud?.petHint : undefined;
  const camera = useHomeCamera({
    homeType,
    barRef,
    trayRef,
    cardRef,
    isCardOpen: !!openPet && !isDecorating,
    isCloseUp: !!hud && !isDecorating,
    openOn: () => middleOf(life.current?.point() ?? getHomeWalkStart(homeType)),
  });
  const { sceneRef, layerRef, view, viewHeight, zoomBy, showWholeHouse } = camera;
  const editor = useHomeEditor({
    homeType,
    layout,
    furniture,
    styles,
    revision,
    canDecorate,
    isDecorating,
    isSaving,
    isRefreshingFurniture,
    camera,
    trayRef,
    onDecoratingChange,
    onDraftChange,
    editorRef,
    onFocusNext: (controls) => {
      focusNext.current = controls;
    },
    onSave,
  });
  const { isEditing, rooms, furnitureById, selectedId, carried } = editor;
  const [failedHomeType, setFailedHomeType] = useState<HomeType | null>(null);
  const hasImageError = failedHomeType === homeType;
  const [near, setNear] = useState<HomeNear | null>(null);
  const [isWalkSkipped, setIsWalkSkipped] = useLocalStorage("home:skip-walking", false);
  const [isPetsStill, setIsPetsStill] = useLocalStorage("home:pets-still", false);
  const [isHintSeen, setIsHintSeen] = useLocalStorage("home:hint-seen", false);
  const [panel, setPanel] = useState<"visitors" | "settings" | null>(null);
  /** The sheet that shows: a link can ask for the visitors before the home could be read. */
  const openPanel = panel === "visitors" && !hud?.visitors ? null : panel;
  /** What a right click or a long press landed on. */
  const [menuTarget, setMenuTarget] = useState<HomeMenuTarget>({ kind: "ground" });
  /** What the mouse has rested on for a moment, named with what it does. */
  const [pointed, setPointed] = useState<HomeNear | null>(null);
  const [enteredRoom, setEnteredRoom] = useState<{ name: string; at: number } | null>(
    null,
  );
  /** The bed the player asked for, and the one slept in. */
  const usedBed = useRef<string | null>(null);
  const [lyingIn, setLyingIn] = useState<string | null>(null);
  /** Whether the player was asleep when they last asked to change that. */
  const askedFrom = useRef<boolean | null>(null);
  const isSecondPress = useIsSecondPress(isAsleep);

  const describe = (placements: HomePlacement[]) =>
    placements.flatMap((placement) => {
      const piece = furnitureById.get(placement.id);
      const bounds = piece && getHomePieceBounds(piece, placement, homeType);
      return bounds ? [{ piece, placement, ...bounds }] : [];
    });
  const placed = describe(editor.placements);
  // People keep to the saved arrangement, so an unfinished draft does not push them about.
  const settled = describe(editor.saved);
  const farm = hud?.farm;
  const hasFarmTasks = !!farm && farm.ripe + farm.thirsty > 0;
  const sleepLabel = isTogglingSleep ? "Please wait…" : isAsleep ? "Wake up" : "Sleep";
  const spots: HomeSpot[] = settled.flatMap(({ piece, ground, art }) =>
    piece.action
      ? [
          {
            id: piece.id,
            name: piece.name,
            rect: ground,
            art: {
              x: art.x / unit,
              y: art.y / unit,
              width: art.width / unit,
              height: art.height / unit,
            },
            label: {
              sleep: sleepLabel,
              storage: "Storage",
              kitchen: "Kitchen",
              farm: farm?.ripe ? "Harvest" : farm?.thirsty ? "Water" : "Farm",
            }[piece.action],
            hasBubble: piece.action === "farm" && hasFarmTasks,
          },
        ]
      : [],
  );
  /** Where a piece stands, in the property's coordinates. */
  const depthOf = (placement: HomePlacement) => {
    const room = rooms.find(({ id }) => id === getHomePlacementRoom(placement));
    return room && room.y + (projectHomePlacement(placement).y * room.height) / 100;
  };
  const beds = settled
    .filter(({ piece }) => piece.action === "sleep")
    .map(({ piece, ground }) => ({ id: piece.id, rect: ground }));

  /** Without a bed of the player's choice the nearest one is used. */
  const sleep = (bedId: string | null = null) => {
    if (!canSleep) return;
    usedBed.current = bedId;
    askedFrom.current = isAsleep;
    onSleep();
  };
  /**
   * Sleep and Wake up are one control that the answer turns round. The second half of a double
   * press on it ends after that, and must not undo what the first half asked for.
   */
  const isTurningBack = (event: React.MouseEvent) =>
    event.detail > 0 &&
    askedFrom.current === !isAsleep &&
    isSecondPress(event.nativeEvent);
  const pieceElement = (id: string) =>
    rootRef.current?.querySelector<HTMLButtonElement>(
      `[data-home-piece="${CSS.escape(id)}"]`,
    );
  /** The function of a piece, for its button, its hotspot and the use key alike. */
  const runAction = (id: string) => {
    const action = furnitureById.get(id)?.action;
    const trigger = pieceElement(id);
    if (action === "sleep") sleep(id);
    else if (action === "storage") onStorage();
    else if (!trigger) return;
    else if (action === "kitchen") onKitchen(trigger);
    else if (action === "farm") onFarm(trigger);
  };
  const runningTo = useRef<string | null>(null);
  /** Whatever the player does instead of a run to a piece also calls the run off. */
  const stopRun = () => life.current?.stop();
  /** Run to a piece and use it; a second press, the setting or a sleeper uses it at once. */
  const approach = (id: string) => {
    const spot = spots.find((candidate) => candidate.id === id);
    if (
      !spot ||
      isWalkSkipped ||
      isAsleep ||
      runningTo.current === id ||
      !life.current
    ) {
      stopRun();
      runAction(id);
      return;
    }
    runningTo.current = id;
    camera.setFollowed("player");
    life.current.walkTo(frontOf(spot.rect, figureScale), {
      within: RUN_SECONDS,
      beside: homeRectCenter(spot.rect),
      onArrive: () => {
        runningTo.current = null;
        runAction(id);
      },
      onDropped: () => {
        if (runningTo.current === id) runningTo.current = null;
      },
    });
  };
  /** A press on a piece of furniture, also through what lies over it. */
  const pressPiece = (id: string, event: React.MouseEvent) => {
    const isBed = furnitureById.get(id)?.action === "sleep";
    if (isBed && (!canSleep || isTurningBack(event))) return;
    if (isLiving && event.detail > 0) approach(id);
    else runAction(id);
  };
  /** `beside`: what stands there, when the walk is to a piece. */
  const walkToPoint = (point: HomePoint, beside?: HomePoint) => {
    if (isAsleep) return;
    camera.setFollowed("player");
    setIsHintSeen(true);
    life.current?.walkTo(point, { beside });
  };
  /** Walk up to a pet and stroke it. */
  const visitPet = (id: string) => {
    if (isAsleep) return;
    camera.setFollowed("player");
    life.current?.visitPet(id);
  };
  /**
   * The furniture or pet a press is meant for. A pet takes presses around its picture too, for
   * fingers, and there what shows comes first: another pet or a useful piece. `isThrough` lets
   * the press through every pet, as a sleeper's pets do nothing.
   */
  const meantBy = (event: React.MouseEvent, isThrough = isAsleep) => {
    const met = (event.target as HTMLElement).closest<HTMLElement>(THING);
    if (!met?.dataset.homePet) return met;
    for (const element of document.elementsFromPoint(event.clientX, event.clientY)) {
      const thing = element.closest<HTMLElement>(THING);
      if (!thing) continue;
      const { homePiece } = thing.dataset;
      if (homePiece) return furnitureById.get(homePiece)?.action ? thing : met;
      if (!isThrough && isInBounds(thing, event)) return thing;
    }
    return met;
  };
  const pressPet = (id: string, event: React.MouseEvent) => {
    if (event.detail === 0) {
      visitPet(id);
      return;
    }
    if (camera.isGesture()) return;
    const below = thingUnder(meantBy(event, true));
    const isSecondHalf =
      below?.kind === "piece" &&
      furnitureById.get(below.id)?.action === "sleep" &&
      isTurningBack(event);
    const meant = isSecondHalf ? below : thingUnder(meantBy(event));
    if (meant?.kind === "piece") pressPiece(meant.id, event);
    else visitPet(meant?.id ?? id);
  };
  /** Use what is in reach; on the way elsewhere it comes instead. */
  const takeNear = () => {
    if (!near) return;
    stopRun();
    life.current?.use();
  };
  useEffect(() => {
    if (!isCovered) return;
    // What was begun before the window opened must not go on behind it.
    life.current?.stop();
    life.current?.release();
  }, [isCovered]);
  useHomeWalkKeys({
    sceneRef: sceneRef,
    isActive: isLiving && !isCovered,
    onHold: (key, isDown, isRepeat, button) => {
      life.current?.hold(key, isDown, button);
      // A key held while the player looks around must not take the view back.
      if (!isDown || isRepeat) return;
      camera.setFollowed("player");
      if (!isHintSeen) setIsHintSeen(true);
    },
    onRelease: () => life.current?.release(),
    onUse: takeNear,
  });

  /** The room whose floor holds a point of the painting. */
  const roomUnder = (point: HomePoint) =>
    rooms.find(({ interior, x, y, width, height }) =>
      interior.some((region) =>
        isPointInHomePolygon(
          {
            x: ((point.x * unit - x) * 100) / width,
            y: ((point.y * unit - y) * 100) / height,
          },
          region,
        ),
      ),
    );
  const lastRoom = useRef<{ id: HomeRoomId | null; at: number }>({ id: null, at: 0 });
  /** Greet the player in a room they named, as games do with the name of a place. */
  const announceRoom = (point: HomePoint) => {
    const now = performance.now();
    if (now - lastRoom.current.at < 250) return;
    lastRoom.current.at = now;
    const room = roomUnder(point);
    if (!room || room.id === lastRoom.current.id) return;
    lastRoom.current.id = room.id;
    const name = styles.find((style) => style.room === room.id)?.name;
    if (name) setEnteredRoom({ name, at: Date.now() });
  };
  useEffect(() => {
    if (!enteredRoom) return;
    const timer = setTimeout(() => setEnteredRoom(null), 2200);
    return () => clearTimeout(timer);
  }, [enteredRoom]);

  const pointing = useRef<{ id: string; timer: ReturnType<typeof setTimeout> } | null>(
    null,
  );
  const stopPointing = () => {
    if (!pointing.current) return;
    clearTimeout(pointing.current.timer);
    pointing.current = null;
    setPointed(null);
  };
  const pointAt = (event: React.PointerEvent<HTMLElement>) => {
    const target = thingUnder(meantBy(event));
    if (target && pointing.current?.id === target.id) return;
    stopPointing();
    if (!target || event.pointerType !== "mouse" || event.buttons || runningTo.current)
      return;
    const { kind, id } = target;
    const spot = spots.find((candidate) => candidate.id === id);
    const name =
      kind === "pet"
        ? pets.find((pet) => pet.id === id)?.name
        : spot && `${spot.name}: ${spot.label}`;
    if (!name) return;
    const near: HomeNear = {
      id,
      kind: kind === "pet" ? "pet" : "furniture",
      label: name,
    };
    pointing.current = { id, timer: setTimeout(() => setPointed(near), 350) };
  };
  useEffect(() => () => clearTimeout(pointing.current?.timer), []);
  // What a press does there changes with the player's sleep, and so does the name.
  const forgetPointed = useEffectEvent(stopPointing);
  useEffect(() => forgetPointed(), [isAsleep]);
  /** Remember what the pointer is on, for the menu that may open there. */
  const aimMenu = (event: React.MouseEvent) => {
    const { clientX, clientY, button, ctrlKey } = event;
    const point = camera.pointAt(clientX, clientY);
    const me = isLiving ? life.current?.point() : undefined;
    const isSelf =
      !!me &&
      !!point &&
      Math.abs(point.x - me.x) < 2 * figureScale &&
      point.y < me.y + figureScale &&
      point.y > me.y - 9 * figureScale;
    // The menu key means what has the focus, whatever stands before it; Chromium sends it as a
    // mouse without a button. A pet's menu opens for a sleeper too.
    const { pointerType } = event.nativeEvent as PointerEvent;
    const isPointed =
      button === 2 || ctrlKey || pointerType === "touch" || pointerType === "pen";
    const thing = isPointed
      ? meantBy(event, false)
      : (event.target as HTMLElement).closest<HTMLElement>(THING);
    // The figure lets the pointer through, so what lies behind it is hit instead.
    const isBehindMe =
      isPointed &&
      !isAsleep &&
      Number(thing?.style.zIndex) < (life.current?.depth() ?? 0);
    setMenuTarget(
      isSelf && (!thing || isBehindMe)
        ? { kind: "self" }
        : (thingUnder(thing) ?? { kind: "ground", point: point ?? undefined }),
    );
  };

  const dropCard = () => {
    camera.leavePet();
    setOpenPetId(null);
  };
  /** Open the editor in the room the player stands in, or with one piece picked. */
  const decorate = (pieceId?: string) => {
    const me = life.current?.point();
    stopRun();
    setPanel(null);
    dropCard();
    editor.open(me && roomUnder(me)?.id, pieceId);
  };
  const togglePanel = (name: "visitors" | "settings") => {
    stopRun();
    setPanel(openPanel === name ? null : name);
  };
  /** Give the focus back to what opened a sheet, unless it is in the picture by now. */
  const returnFocus = (controls: string[]) => {
    if (!sceneRef.current?.contains(document.activeElement) && !isFocusElsewhere())
      focusNext.current = controls;
  };
  const closePanel = () => {
    if (panel) returnFocus([panel]);
    setPanel(null);
  };
  /** Show a pet's card or the hint; a narrow window has room for one sheet. */
  const openCard = (id: string) => {
    if (!camera.isWide) setPanel(null);
    setOpenPetId(id);
  };
  /** Open a pet's card and look at the pet. */
  const watchPet = (id: string) => {
    stopRun();
    openCard(id);
    camera.setFollowed("pet");
    life.current?.greet(id);
  };
  const shownPetId = useRef(openPetId);
  useEffect(() => {
    shownPetId.current = openPetId;
  });
  /**
   * An answer can come after the card closed or gave way to another pet's; the view is the
   * player's or that pet's by then.
   */
  const followCard = (id: string) => {
    if (shownPetId.current === id) camera.setFollowed("pet");
  };
  const closePet = () => {
    // While the pets are read, a wheel without a button stands in the hint's place.
    if (openPetId) returnFocus([`pet:${openPetId}`, "settings"]);
    dropCard();
  };
  // However a panel came to show in a narrow window, it takes the card's place there.
  const isCardCovered = !!openPanel && !camera.isWide && !!openPetId;
  // A window that changes its size can put the panel over the control with the focus.
  useLayoutEffect(() => {
    const { activeElement } = document;
    if (!openPanel || !rootRef.current?.contains(activeElement)) return;
    if (
      activeElement?.closest("[inert]") ||
      (isCardCovered && cardRef.current?.contains(activeElement))
    )
      focusNext.current = ["panel"];
  }, [openPanel, isCardCovered, camera.width]);
  const coverCard = useEffectEvent(dropCard);
  useEffect(() => {
    if (isCardCovered) coverCard();
  }, [isCardCovered]);
  // Pets that could be read after all take the place of the open hint.
  const firstPetId = openPetId === PET_HINT ? pets[0]?.id : undefined;
  useEffect(() => {
    if (!firstPetId) return;
    if (document.activeElement === document.body)
      focusNext.current = [`pet:${firstPetId}`];
    setOpenPetId(null);
  }, [firstPetId]);
  const visitorsRequest = hud?.visitorsRequest ?? 0;
  useEffect(() => {
    if (visitorsRequest) setPanel("visitors");
  }, [visitorsRequest]);
  // A sleeper is in bed, wherever the picture was looking.
  const showPlayer = useRef(() => {});
  useEffect(() => {
    showPlayer.current = () => camera.setFollowed("player");
  });
  useEffect(() => showPlayer.current(), [isAsleep]);

  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current !== isEditing && !isFocusElsewhere())
      focusNext.current = isEditing ? [`piece:${selectedId}`, "room"] : ["decorate"];
    wasEditing.current = isEditing;
    // An open menu keeps the focus and hands it on when it closes.
    if (document.querySelector("[role=menu]")) return;
    // A control that shows up late must not take the focus from where the player is by then.
    if (isFocusElsewhere()) focusNext.current = null;
    if (!settleFocus() && rootRef.current?.contains(document.activeElement))
      focusNext.current = null;
  });

  const selected = placed.find(({ piece }) => piece.id === selectedId);
  const { x, y, scale } = view;
  /** Pixels of the window for one percent of the painting's height. */
  const pixels = camera.width / HOME_ART_PLANS[homeType].aspectRatio / 100;
  // Where the selected piece shows in the window, for the tools at it.
  const tools = selected && {
    middle: x + (selected.art.x + selected.art.width / 2) * scale,
    ...placeTools(
      {
        top: (y + selected.art.y * scale) * pixels,
        bottom: (y + (selected.art.y + selected.art.height) * scale) * pixels,
      },
      { top: camera.openTop, bottom: camera.openBottom },
    ),
    isInView:
      x + (selected.art.x + selected.art.width) * scale >= 0 &&
      x + selected.art.x * scale <= 100 &&
      y + (selected.art.y + selected.art.height) * scale >= 0 &&
      y + selected.art.y * scale <= viewHeight,
  };
  const zoom = { onZoom: zoomBy, onWholeHouse: showWholeHouse };
  const { onManage } = hud ?? {};
  const manage =
    onManage &&
    ((trigger: HTMLButtonElement) => {
      stopRun();
      onManage(trigger);
    });

  const samePlaceGuard = useSamePlaceGuard(`${isEditing}:${openPanel}:${openPetId}`);

  return (
    <div
      ref={rootRef}
      {...samePlaceGuard}
      className={cn(
        "@container relative isolate overflow-hidden rounded-lg border border-stone-900/60 shadow-md",
        hud
          ? // The site's header and bar around the window grow with the text.
            "h-[max(460px,calc(100dvh-164px*var(--font-scale,1)))] min-[600px]:h-[clamp(500px,calc(100dvh-190px*var(--font-scale,1)),660px)] [@media(max-height:500px)]:h-[calc(100dvh-64px*var(--font-scale,1))]"
          : "aspect-[3/2] max-h-[calc(100dvh-16px)] w-full [@media(max-height:500px)]:max-h-[calc(100dvh-64px*var(--font-scale,1))]",
        carried && "[&_*]:cursor-grabbing!",
        // An open menu or list switches the page below it off with an inline style: the body, and
        // a dialog around the page, which is `auto` again once it is on top. Controls that take
        // presses themselves have to follow, so that a press beside the list only closes it.
        "[[style*='pointer-events:_none']_&:not([style*='pointer-events:_auto']_*)_*]:pointer-events-none!",
      )}
    >
      <ContextMenu
        onOpenChange={(isOpen) => {
          if (!isOpen) return;
          // The press that opened the menu must not also walk, use or carry something.
          stopPointing();
          stopRun();
          // A key still held would walk on behind the menu.
          life.current?.release();
          camera.abandonPointers();
          editor.cancelDrag();
        }}
      >
        <ContextMenuTrigger asChild disabled={isVisiting}>
          <fieldset
            ref={sceneRef}
            aria-label="Home scene"
            // biome-ignore lint/a11y/noNoninteractiveTabindex: The scene supports keyboard camera panning.
            tabIndex={0}
            className={cn(
              "absolute inset-0 isolate overflow-hidden select-none [-webkit-touch-callout:none]",
              biome === "ground" ? "bg-[#41601f]" : "bg-[#8f8468]",
              "touch-none outline-none",
              // The painting covers a ring of the element's own.
              "after:pointer-events-none after:absolute after:inset-0 after:z-[10001] after:rounded-lg focus-visible:after:shadow-[inset_0_0_0_2px_#fff,inset_0_0_0_4px_#1c1917]",
            )}
            onKeyDown={(event) => {
              if (isLiving || event.target !== event.currentTarget) return;
              const direction = NUDGES[event.key as keyof typeof NUDGES];
              if (!direction) return;
              event.preventDefault();
              camera.panBy(direction[0] * 10, direction[1] * 10);
            }}
            onScroll={camera.absorbScroll}
            onContextMenu={aimMenu}
            onPointerOver={pointAt}
            onPointerLeave={stopPointing}
            onPointerDownCapture={(event) => {
              stopPointing();
              aimMenu(event);
              if (event.button === 0) camera.press(event);
            }}
            onPointerMove={(event) => camera.drag(event, !!tools?.isInView)}
            onLostPointerCapture={(event) => camera.release(event.pointerId)}
            onClick={(event) => {
              if (
                !isLiving ||
                isAsleep ||
                camera.isGesture() ||
                (event.target as HTMLElement).closest("button")
              )
                return;
              const point = camera.pointAt(event.clientX, event.clientY);
              if (point) walkToPoint(point);
            }}
          >
            {!hasImageError && (
              // Around a painting smaller than the window, its own colours continue.
              <Image
                src={homeArtUrl(homeType, biome, 96)}
                alt=""
                fill
                unoptimized
                className="pointer-events-none scale-125 object-cover blur-[14px] brightness-75 select-none"
              />
            )}
            <div
              ref={layerRef}
              className="absolute top-0 left-0 w-full origin-top-left"
              data-home-camera
              style={
                {
                  aspectRatio: HOME_ART_PLANS[homeType].aspectRatio,
                  transform: homeCameraTransform(view),
                  "--home-zoom": scale,
                } as React.CSSProperties
              }
            >
              {!hasImageError && (
                <HomePropertyBackdrop
                  homeType={homeType}
                  cameraScale={scale}
                  biome={biome}
                  styles={editor.finishes}
                  onError={() => setFailedHomeType(homeType)}
                />
              )}
              {isEditing && (
                <HomeFloors
                  homeType={homeType}
                  rooms={rooms}
                  activeRoom={editor.activeRoom}
                  isDisabled={isSaving || !canDecorate}
                  grounds={placed.map(({ piece, ground }) => ({
                    id: piece.id,
                    rect: ground,
                  }))}
                  selectedId={selectedId}
                  isCarrying={!!carried}
                  onOpen={(id, event) => {
                    // Finishing a camera gesture must not select the room beneath the pointer.
                    if (event.detail === 0 || !camera.isGesture()) editor.openRoom(id);
                  }}
                />
              )}
              {placed.map(({ piece, placement, art }) => {
                const { id } = piece;
                const depth = depthOf(placement);
                if (depth === undefined) return null;
                return (
                  <HomePiece
                    key={id}
                    piece={piece}
                    placement={placement}
                    art={art}
                    depth={depth}
                    label={
                      isEditing
                        ? `Move ${piece.name}`
                        : isVisiting
                          ? piece.name
                          : pieceLabel(piece, sleepLabel, farm)
                    }
                    use={
                      isVisiting
                        ? "none"
                        : isEditing || piece.action
                          ? "button"
                          : isLiving
                            ? "menu"
                            : "none"
                    }
                    isEditing={isEditing}
                    isDisabled={
                      isEditing
                        ? !editor.canChange
                        : piece.action === "sleep" && !canToggleSleep
                    }
                    isWaiting={
                      !isEditing && piece.action === "sleep" && isTogglingSleep
                    }
                    isBusy={isSaving || isTogglingSleep}
                    isGlowing={!isDecorating && piece.action === "farm" && !!farm?.ripe}
                    isSelected={isEditing && selectedId === id}
                    isCarried={carried?.id === id}
                    isLeaving={carried?.id === id && carried.target === TRAY}
                    isStorageTarget={carried?.target === id}
                    isSleptIn={
                      isAsleep &&
                      !isEditing &&
                      piece.action === "sleep" &&
                      (!lyingIn || lyingIn === id)
                    }
                    onPress={(event) => {
                      if (event.detail > 0 && camera.isGesture()) return;
                      if (isEditing) editor.selectPiece(id);
                      else pressPiece(id, event);
                    }}
                    onGrab={(event) => {
                      if (isEditing && !camera.isGesture())
                        editor.startDrag(id, event, false);
                    }}
                    onNudge={(dx, dy) => editor.nudge(id, dx, dy)}
                  />
                );
              })}
              {hasFigures && (
                <HomeLife
                  key={homeType}
                  ref={life}
                  homeType={homeType}
                  obstacles={settled
                    .filter(({ piece }) => !piece.isFloor)
                    .map(({ ground, placement }) => ({
                      ...ground,
                      layer: homePieceLayer(depthOf(placement) ?? 0),
                    }))}
                  user={owner}
                  pets={pets}
                  spots={spots}
                  beds={beds}
                  usedBedRef={usedBed}
                  isAsleep={isAsleep}
                  isAway={isDecorating}
                  isCovered={isCovered}
                  isPetsStill={isPetsStill}
                  near={near}
                  pointed={pointed}
                  onNear={setNear}
                  onUse={runAction}
                  onPressPet={pressPet}
                  onWalk={(point) => {
                    announceRoom(point);
                    camera.follow(middleOf(point), "player");
                  }}
                  onLie={setLyingIn}
                  watchedPetId={openPetId}
                  onWatch={(point) => camera.follow(middleOf(point), "pet")}
                />
              )}
              {hasFarmTasks &&
                !isDecorating &&
                settled
                  .filter(({ piece }) => piece.action === "farm")
                  .map(({ piece, art }) => (
                    <HomeFarmBubble
                      key={piece.id}
                      pieceId={piece.id}
                      art={art}
                      tasks={farm}
                      isYielding={
                        near?.id === piece.id && (!pointed || pointed.id === near.id)
                      }
                      onPress={() => {
                        if (camera.isGesture()) return;
                        if (isLiving) approach(piece.id);
                        else runAction(piece.id);
                      }}
                    />
                  ))}
            </div>
            {hasImageError && (
              <p
                role="status"
                className="pointer-events-none absolute top-[66px] left-1/2 z-[10000] w-max max-w-[calc(100%-144px)] -translate-x-1/2 rounded-[16px] bg-stone-950/80 px-[14px] py-[6px] text-center text-sm text-white"
              >
                The picture of your home did not load. All buttons still work.
              </p>
            )}
          </fieldset>
        </ContextMenuTrigger>
        <HomeMenu
          target={menuTarget}
          isEditing={isEditing}
          pieceName={
            menuTarget.kind === "piece"
              ? furnitureById.get(menuTarget.id)?.name
              : undefined
          }
          pieceAction={
            menuTarget.kind === "piece"
              ? spots.find(({ id }) => id === menuTarget.id)?.label
              : undefined
          }
          otherRooms={
            menuTarget.kind === "piece" &&
            furnitureById.get(menuTarget.id)?.action !== "farm"
              ? rooms.filter(
                  ({ id }) =>
                    id !==
                    getHomePlacementRoom(
                      placed.find(({ piece }) => piece.id === menuTarget.id)
                        ?.placement ?? {},
                    ),
                )
              : []
          }
          petName={
            menuTarget.kind === "pet"
              ? pets.find(({ id }) => id === menuTarget.id)?.name
              : undefined
          }
          sleepLabel={sleepLabel}
          canSleep={canSleep}
          canUse={
            canSleep ||
            menuTarget.kind !== "piece" ||
            furnitureById.get(menuTarget.id)?.action !== "sleep"
          }
          canDecorate={canDecorate}
          canWalk={isLiving && !isAsleep}
          onUse={(id) => (isLiving ? approach(id) : runAction(id))}
          onWalk={walkToPoint}
          onWalkToPiece={(id) => {
            const target = settled.find(({ piece }) => piece.id === id);
            if (target)
              walkToPoint(
                frontOf(target.ground, figureScale),
                homeRectCenter(target.ground),
              );
          }}
          onDecorate={decorate}
          onRotate={editor.turn}
          onStore={editor.store}
          onMoveToRoom={editor.placeInRoom}
          onStroke={visitPet}
          onCall={(id) => life.current?.callPet(id)}
          onOpenPet={(id) => {
            focusNext.current = ["pet-card"];
            watchPet(id);
          }}
          onSleep={() => sleep()}
          onWholeHouse={showWholeHouse}
          onNavigate={onNavigate}
          onCloseAutoFocus={(event) => {
            if (settleFocus()) event.preventDefault();
          }}
        />
      </ContextMenu>
      {!hud && <HomeZoom {...zoom} className="right-[8px] bottom-[8px]" />}
      {hud && !isEditing && (
        <>
          <div className="pointer-events-none absolute top-[8px] left-[8px] z-10 flex max-w-[calc(100%-90px)] flex-col items-start gap-[8px] [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:flex-wrap">
            <HomePlate
              title={hud.title}
              subtitle={hud.subtitle}
              isAsleep={isAsleep}
              onBack={hud.onBack}
              onOpen={manage}
            />
            {hasFigures && hud.petHint && (
              <HomePetHintPortrait
                isLoading={hud.petHint.isLoading}
                error={hud.petHint.error}
                isOpen={openPetId === PET_HINT}
                data-home-control={`pet:${PET_HINT}`}
                onClick={() => {
                  if (openPetId === PET_HINT) closePet();
                  else openCard(PET_HINT);
                }}
              />
            )}
            {hasFigures && pets.length > 0 && (
              <ul
                aria-label="Your pets"
                className="flex flex-col gap-[6px] [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:flex-wrap"
              >
                {pets.map((pet) => (
                  <li key={pet.id}>
                    <PetPortrait
                      data-home-control={`pet:${pet.id}`}
                      name={pet.name}
                      image={pet.image}
                      isActive={pet.isActive}
                      isOpen={openPetId === pet.id}
                      onClick={() => {
                        if (openPetId === pet.id) closePet();
                        else watchPet(pet.id);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </div>
          {(openPet || openHint) && (
            // Above the dock, which reaches up to the cards in a low window.
            <div
              ref={cardRef}
              className="absolute top-[66px] left-[62px] z-20 max-h-[calc(100%-74px)] overflow-y-auto rounded-[16px] [@media(max-height:500px)]:left-[8px]"
            >
              {openPet && (
                <HomePetCard
                  key={openPet.id}
                  pet={openPet}
                  isAsleep={isAsleep}
                  // Its answer shows beside the card, so the view stays with the pet.
                  onCall={() => {
                    followCard(openPet.id);
                    life.current?.callPet(openPet.id);
                  }}
                  onStroke={() => {
                    followCard(openPet.id);
                    life.current?.visitPet(openPet.id);
                  }}
                  onFed={() => {
                    followCard(openPet.id);
                    life.current?.greet(openPet.id, true);
                  }}
                  onKitchen={(trigger) => {
                    stopRun();
                    onKitchen(trigger);
                  }}
                  onProfile={() =>
                    onNavigate?.(
                      `/profile?tab=pet&petId=${encodeURIComponent(openPet.id)}`,
                    )
                  }
                  onClose={closePet}
                />
              )}
              {openHint && <HomePetHint {...openHint} onClose={closePet} />}
            </div>
          )}
          {/* What an open sheet covers is out of reach for the Tab key too. */}
          <div
            className="pointer-events-none absolute top-[8px] right-[8px] z-10 flex flex-col gap-[6px]"
            inert={!!openPanel && camera.isWide}
          >
            {canDecorate && (
              <HudButton
                data-home-control="decorate"
                icon={Paintbrush}
                label="Decorate"
                onClick={() => decorate()}
              />
            )}
            {hud.visitors && (
              <HudButton
                data-home-control="visitors"
                icon={Users}
                label="Visitors"
                badge={hud.invitations ? String(hud.invitations) : undefined}
                aria-label={
                  hud.invitations
                    ? `Visitors, ${hud.invitations} ${hud.invitations === 1 ? "invitation" : "invitations"}`
                    : undefined
                }
                badgeTone="urgent"
                aria-expanded={openPanel === "visitors"}
                onClick={() => togglePanel("visitors")}
              />
            )}
            {hasFigures && (
              <HudButton
                data-home-control="settings"
                icon={Settings}
                label="Settings"
                aria-expanded={openPanel === "settings"}
                onClick={() => togglePanel("settings")}
              />
            )}
          </div>
          <div inert={!!openPanel}>
            <HomeZoom
              {...zoom}
              className="right-[8px] bottom-[76px] @min-[560px]:bottom-[8px]"
            />
          </div>
          <div inert={!!openPanel && !camera.isWide}>
            <HomeDock
              isAsleep={isAsleep}
              isTogglingSleep={isTogglingSleep}
              sleepLabel={sleepLabel}
              canToggleSleep={canToggleSleep}
              isGuest={isGuest}
              storage={hud.storage}
              farm={hud.farm}
              isKitchenNew={hud.isKitchenNew}
              freeSpace={
                openPanel && camera.isWide ? camera.width / 2 - PANEL_SPACE : undefined
              }
              onSleep={(event) => {
                if (isTurningBack(event)) return;
                stopRun();
                sleep();
              }}
              onStorage={() => {
                stopRun();
                onStorage();
              }}
              onKitchen={(trigger) => {
                stopRun();
                onKitchen(trigger);
              }}
              onFarm={(trigger) => {
                stopRun();
                onFarm(trigger);
              }}
            />
            {isLiving && near && (
              // Touch has no use key, so what is in reach gets a button under the thumb.
              <button
                // Another control for each thing, so that no double press goes on to the next.
                key={near.id}
                type="button"
                className="text-scaled-15/22 absolute bottom-[80px] left-1/2 z-10 hidden min-h-[52px] w-max max-w-[calc(100%-124px)] -translate-x-1/2 items-center rounded-[26px] border-2 border-amber-100 bg-amber-300 px-[22px] font-bold wrap-anywhere text-stone-950 shadow-lg active:scale-95 pointer-coarse:flex"
                onClick={(event) => {
                  // Somebody who gets up can stand nearer to something else than to the bed.
                  if (!isTurningBack(event)) takeNear();
                }}
              >
                {near.label}
              </button>
            )}
          </div>
          {isLiving && !isHintSeen && !near && (
            <HudNote>
              <span className="pointer-coarse:hidden">
                Walk with WASD or click the floor. Right-click anything for more.
              </span>
              <span className="hidden pointer-coarse:inline">
                Tap the floor to walk. Hold anything for more.
              </span>
            </HudNote>
          )}
          {hud.note && <HudNote>{hud.note}</HudNote>}
          <p role="status" className="sr-only">
            {/* The result is announced by its toast. */}
            {isTogglingSleep ? "Changing sleep status…" : ""}
          </p>
          {enteredRoom && !openPet && (
            <p
              key={enteredRoom.at}
              className="animate-in fade-in slide-in-from-top-2 text-scaled-22/33 pointer-events-none absolute top-[72px] left-1/2 z-10 w-max max-w-[calc(100%-16px)] -translate-x-1/2 text-center font-bold break-words text-amber-50 duration-300 [text-shadow:0_2px_6px_rgba(0,0,0,0.9)] motion-reduce:animate-none"
            >
              {enteredRoom.name}
            </p>
          )}
          {openPanel === "visitors" && (
            <HudPanel title="Visitors" onClose={closePanel}>
              {hud.visitors}
            </HudPanel>
          )}
          {openPanel === "settings" && (
            <HudPanel title="Settings" onClose={closePanel}>
              <HomeSettings
                hasPets={pets.length > 0}
                isWalking={!isWalkSkipped}
                isPetsMoving={!isPetsStill}
                onWalkingChange={(isOn) => setIsWalkSkipped(!isOn)}
                onPetsMovingChange={(isOn) => setIsPetsStill(!isOn)}
                onManage={manage}
              />
            </HudPanel>
          )}
        </>
      )}
      {hud && <HudNotice notice={hud.notice} />}
      {isEditing && (
        <>
          <UnsavedChangesGuard isDirty={editor.isDirty} />
          <EditorBar
            barRef={barRef}
            room={rooms.find(({ id }) => id === editor.activeRoom)}
            count={editor.countPieces(editor.activeRoom)}
            limit={HOME_FURNITURE_MAX_PLACEMENTS}
            canUndo={editor.canUndo}
            canRedo={editor.canRedo}
            isDirty={editor.isDirty}
            isPiecePicked={!!selectedId || !!carried}
            isSaving={isSaving}
            isMovingPiece={isMovingPiece}
            canSave={editor.canChange}
            onStepRoom={editor.stepRoom}
            onRename={editor.renameRoom}
            onUndo={editor.undo}
            onRedo={editor.redo}
            onCancel={() => onDecoratingChange(false)}
            onSave={() => void editor.save()}
          />
          {selected && tools?.isInView && !carried && (
            <PieceTools
              name={selected.piece.name}
              position={{
                // Half the tools' width and, on the right, the zoom buttons beside them.
                left: `clamp(135px, ${tools.middle}%, calc(100% - 190px))`,
                top: `${tools.top}px`,
              }}
              isBelow={tools.isBelow}
              canTurn={getHomeFurnitureRotations(selected.piece).length > 1}
              isDisabled={!editor.canChange}
              onTurn={() => editor.turn(selected.piece.id)}
              onStore={() => editor.store(selected.piece.id)}
              onDone={() => {
                focusNext.current = [`piece:${selected.piece.id}`];
                editor.selectPiece(null);
              }}
            />
          )}
          <EditorTray
            ref={trayRef}
            furniture={furniture}
            placedRooms={
              new Map(
                (carried?.trayOrder ?? editor.placements).map((entry) => [
                  entry.id,
                  getHomePlacementRoom(entry),
                ]),
              )
            }
            rooms={rooms}
            selectedId={selectedId}
            isDisabled={!editor.canChange}
            isDropTarget={carried?.target === TRAY}
            style={editor.activeFinish}
            isYard={editor.activeRoom === "yard"}
            error={editor.problem ?? furnitureError}
            tools={editorTools}
            zoom={<HomeZoom {...zoom} className="right-0 bottom-[calc(100%+8px)]" />}
            onPick={editor.pick}
            onGrab={(id, event) => editor.startDrag(id, event, true)}
            onStyle={editor.styleRooms}
          />
        </>
      )}
    </div>
  );
};

/** One line above the dock, clear of the button for the whole house. */
const HudNote = ({ children }: { children: ReactNode }) => (
  <p className="text-scaled-12/18 pointer-events-none absolute bottom-[80px] left-1/2 z-10 w-max max-w-[calc(100%-124px)] -translate-x-1/2 rounded-[16px] bg-stone-950/80 px-[14px] py-[6px] text-center text-amber-50">
    {children}
  </p>
);

/**
 * A piece's tools go above it, or below it where the bar leaves no room there. Between a bar
 * and a drawer too close for either, they take the side with more. All in the window's pixels.
 */
const placeTools = (
  piece: { top: number; bottom: number },
  open: { top: number; bottom: number },
) => {
  const highest = open.top + TOOLS_ROW - 2;
  const lowest = open.bottom - TOOLS_ROW + 6;
  const above = piece.top - 6;
  const below = Math.max(piece.bottom + 6, open.top + 4);
  if (above >= highest) return { top: above, isBelow: false };
  return below <= lowest || open.bottom - piece.bottom > piece.top - open.top
    ? { top: Math.min(below, lowest), isBelow: true }
    : { top: highest, isBelow: false };
};

/** Stands for a pet's id while the hint about pets is open. */
const PET_HINT = "hint";

/** Furniture and pets in the painting. */
const THING = "[data-home-piece],[data-home-pet]";

/** Whether a pointer is on an element itself rather than on something that sticks out of it. */
const isInBounds = (element: HTMLElement, { clientX, clientY }: React.MouseEvent) => {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return clientX >= left && clientX <= right && clientY >= top && clientY <= bottom;
};

/** Which furniture or pet an element of the painting is. */
const thingUnder = (
  thing: HTMLElement | null,
): Extract<HomeMenuTarget, { id: string }> | null => {
  const { homePiece, homePet } = thing?.dataset ?? {};
  if (homePiece) return { kind: "piece", id: homePiece };
  return homePet ? { kind: "pet", id: homePet } : null;
};

/** What a piece does, for those who cannot see it. */
const pieceLabel = (piece: HomeFurniture, sleepLabel: string, farm?: FarmTasks) => {
  if (!piece.action) return piece.name;
  const use = {
    sleep: sleepLabel,
    storage: "Open storage",
    kitchen: "Open kitchen",
    farm: "Open farm",
  }[piece.action];
  const tasks = piece.action === "farm" && farm ? describeFarmTasks(farm) : "";
  return `${piece.name}: ${tasks && `${tasks}. `}${use}`;
};

/** The farm's tasks in words, empty without any. */
const describeFarmTasks = ({ ripe, thirsty }: FarmTasks) =>
  [
    ripe > 0 && `${ripe} ${ripe === 1 ? "crop" : "crops"} ready to harvest`,
    thirsty > 0 && `${thirsty} ${thirsty === 1 ? "plant" : "plants"} to water`,
  ]
    .filter(Boolean)
    .join(", ");

/** Where somebody stands to use a piece. */
const frontOf = (rect: HomeWalkRect, scale: number): HomePoint => ({
  x: rect.x + rect.width / 2,
  y: rect.y + rect.height + 1.4 * scale,
});

/** Longest run to a piece of furniture, however far it is. */
const RUN_SECONDS = 1.1;

/** Draft editing covers placements and finishes; the page owns persistence and game actions. */
type HomeSceneProps = {
  homeType: HomeType;
  biome?: CombatBiome;
  styles?: HomeRoomStyle[];
  isVisiting?: boolean;
  isGuest: boolean;
  sleepStatus?: UserStatus;
  isTogglingSleep: boolean;
  /** A window of the page lies over the home, so everything in it waits. */
  isCovered?: boolean;
  isDecorating: boolean;
  onDecoratingChange: (isDecorating: boolean) => void;
  onSleep: () => void;
  onStorage: () => void;
  onKitchen: (trigger: HTMLButtonElement) => void;
  onFarm: (trigger: HTMLButtonElement) => void;
  layout?: HomePlacement[];
  furniture?: HomeFurniture[];
  revision?: number;
  canDecorate?: boolean;
  isSaving?: boolean;
  /** A piece is on its way between home and backpack, and saving waits for it. */
  isMovingPiece?: boolean;
  isRefreshingFurniture?: boolean;
  furnitureError?: string | null;
  /** The player changed the draft, so why the last save failed no longer matters. */
  onDraftChange?: () => void;
  /** Return success only after the guarded server save; rejection preserves the draft. */
  onSave?: (draft: HomeDraft) => Promise<boolean>;
  /** The player walking at home, with their pets; omitted for visitors and guests. */
  owner?: SpriteUser;
  pets?: HomePet[];
  /** The page's own controls, laid over the picture; a visited home has none. */
  hud?: {
    title: string;
    subtitle: string;
    onBack: () => void;
    onManage?: (trigger: HTMLButtonElement) => void;
    visitors?: ReactNode;
    /** Invitations waiting for an answer. */
    invitations?: number;
    /** Each new number opens the visitors' panel, for links that lead there. */
    visitorsRequest?: number;
    /** A short confirmation that leaves by itself; a new `id` shows it again. */
    notice?: { id: number; message: string; onOver: () => void };
    /** Something to know the whole time. */
    note?: string;
    /** Stands in for the pets' portraits while there are none. */
    petHint?: PetHintState;
    /** Stored stacks and room for them. */
    storage?: { used: number; size: number };
    /** What waits on the farm, also shown at every garden. */
    farm?: FarmTasks;
    /** The kitchen is unlocked, and was never opened so far. */
    isKitchenNew?: boolean;
  };
  /** More for the editor's drawer, next to its filters. */
  editorTools?: ReactNode;
  editorRef?: RefObject<HomeEditorControls | null>;
  onNavigate?: (href: string) => void;
};
