import {
  type RefObject,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react";
import { HOME_FURNITURE_MAX_PLACEMENTS, type HomeType } from "@/drizzle/constants";
import type { HomeCameraControls } from "@/hooks/home/useHomeCamera";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import {
  clampHomeFurniturePlacement,
  fitHomeFurniturePlacement,
  getHomeFurnitureGeometry,
  getHomeFurnitureRotations,
  getHomePieceBounds,
  type HomeFurniture,
  projectHomePlacement,
  recoverHomeLayout,
  unprojectHomePlacement,
} from "@/libs/home";
import { isPointInHomePolygon } from "@/libs/homeFloorGeometry";
import {
  getHomePlacementRoom,
  getHomeRooms,
  type HomeRoom,
  type HomeRoomId,
} from "@/libs/homeProperty";
import { HOME_ART_PLANS, type HomePoint } from "@/libs/homeRoomGeometry";
import { isInField, openOverlays } from "@/utils/dom";
import {
  fitHomeRoomName,
  type HomePlacement,
  type HomeRoomStyle,
} from "@/validators/home";

/** A draft captures its home tier and revision once; refreshes cannot silently rebase unsaved edits. */
export type HomeDraft = {
  homeType: HomeType;
  revision: number;
  placements: HomePlacement[];
  styles: HomeRoomStyle[];
};

/** What the page can do to an open draft. */
export type HomeEditorControls = {
  /** Take a piece out as one step for Undo; the focus stays where it is. */
  remove: (id: string) => void;
  /** The pieces standing in the draft now. */
  placedIds: () => string[];
};

/**
 * Decorating a home: a draft with undo, placing and turning pieces, and carrying them with the
 * pointer between rooms and the drawer. Nothing leaves the draft before it is saved.
 */
export const useHomeEditor = ({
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
  editorRef,
  onDecoratingChange,
  onDraftChange,
  onFocusNext,
  onSave,
}: {
  homeType: HomeType;
  layout: HomePlacement[];
  furniture: HomeFurniture[];
  styles: HomeRoomStyle[];
  revision: number;
  canDecorate: boolean;
  isDecorating: boolean;
  isSaving: boolean;
  isRefreshingFurniture: boolean;
  camera: HomeCameraControls;
  trayRef: RefObject<HTMLDivElement | null>;
  editorRef?: RefObject<HomeEditorControls | null>;
  onDecoratingChange: (isDecorating: boolean) => void;
  /** The player changed the draft, so why the last save failed no longer matters. */
  onDraftChange?: () => void;
  /** The control with the focus leaves; the first of these that is there takes it over. */
  onFocusNext: (controls: string[]) => void;
  /** Return success only after the guarded server save; rejection preserves the draft. */
  onSave?: (draft: HomeDraft) => Promise<boolean>;
}) => {
  const [draft, setDraft] = useState<HomeDraft | null>(null);
  // Pointer events can outrun rendering, so edits build on this one.
  const draftRef = useRef<HomeDraft | null>(null);
  /** The draft as the editor opened with it. */
  const [opened, setOpened] = useState<HomeDraft | null>(null);
  const [history, setHistory] = useState<History>(NO_HISTORY);
  const [activeRoom, setActiveRoom] = useState<HomeRoomId>("main");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [carried, setCarried] = useState<Carried | null>(null);
  const dragRef = useRef<Drag | null>(null);
  /** The click that ends a drag must not also pick the card it ends on. */
  const isClickSpent = useRef(false);
  const opening = useRef<{ room?: HomeRoomId; pieceId?: string }>({});

  const furnitureById = new Map(furniture.map((piece) => [piece.id, piece]));
  const saved = recoverHomeLayout(layout, furniture, homeType);
  const placements = draft?.placements ?? saved;
  const finishes = draft?.styles ?? styles;
  // A name the player gave a room replaces its plain one everywhere.
  const rooms = getHomeRooms(homeType).map((room) => ({
    ...room,
    name: finishes.find((finish) => finish.room === room.id)?.name ?? room.name,
  }));
  const isEditing = isDecorating && draft !== null;
  // To a guest elsewhere the page shows an empty home. The draft is not judged by that one.
  const isOutdated =
    draft !== null &&
    canDecorate &&
    !isSaving &&
    (draft.homeType !== homeType || draft.revision !== revision);
  const canChange = isEditing && canDecorate && !isSaving && !isOutdated;
  const hasLostPiece =
    isEditing &&
    canDecorate &&
    !isSaving &&
    !isRefreshingFurniture &&
    placements.some(({ id }) => !furnitureById.has(id));
  // A piece that is gone from the home is no change of the player's.
  const isDirty =
    isEditing &&
    opened !== null &&
    !(canDecorate
      ? isSameDraft(keepOwned(opened, furnitureById), keepOwned(draft, furnitureById))
      : isSameDraft(opened, draft));
  const countPieces = (room: HomeRoomId) =>
    placements.filter((placement) => getHomePlacementRoom(placement) === room).length;

  const show = (next: HomeDraft | null) => {
    draftRef.current = next;
    setDraft(next);
  };
  /**
   * Show a change and keep what was there before for Undo, if anything is different. Nudges of
   * one piece in a row are one step, so a held arrow key does not push out everything else.
   */
  const commit = (
    next: HomeDraft,
    { start, nudged = null }: { start?: HomeDraft; nudged?: string | null } = {},
  ) => {
    const before = start ?? draftRef.current;
    const drag = dragRef.current;
    show(next);
    setNotice(null);
    // What happens to a piece in the hand is one step with its drop, and goes if that fails.
    if (drag?.isMoved && drag.hasLeftTray) return;
    // One that is only pressed so far sets out from here.
    if (drag) drag.before = next;
    if (!before || isSameDraft(before, next)) return;
    // The page can take a piece out while the player has to wait or start over.
    if (canChange) onDraftChange?.();
    setHistory(({ past, nudged: last }) => {
      const first = past.at(-1);
      if (!first || !nudged || nudged !== last)
        return { past: [...past.slice(-49), before], future: [], nudged };
      return isSameDraft(first, next)
        ? { past: past.slice(0, -1), future: [], nudged: null }
        : { past, future: [], nudged };
    });
  };
  /**
   * A carried piece goes back before anything else is changed, so that every step for Undo is
   * an arrangement that was dropped. `id` is the piece the change is about.
   */
  const layDown = (id?: string) => {
    const drag = dragRef.current;
    if (!drag?.isMoved || drag.id === id) return;
    endDrag(false);
    setActiveRoom(activeRoom);
  };
  const put = (current: HomeDraft, placement: HomePlacement): HomeDraft => ({
    ...current,
    placements: current.placements.some(({ id }) => id === placement.id)
      ? current.placements.map((other) =>
          other.id === placement.id ? placement : other,
        )
      : [...current.placements, placement],
  });
  /** What helps a piece without ground: less in its way, or a larger room. */
  const wayOut = (fitsAlone: boolean) => {
    if (fitsAlone) return " Move something first.";
    return rooms.filter(({ isYard }) => !isYard).length > 1 ? " Try another room." : "";
  };
  /** The nearest free ground for a piece in a room, or why it cannot stand there. */
  const findPlace = (
    piece: HomeFurniture,
    room: HomeRoomId,
    wanted: Pick<HomePlacement, "x" | "y" | "rotation">,
  ): HomePlacement | string => {
    const others = (draftRef.current?.placements ?? []).filter(
      ({ id }) => id !== piece.id,
    );
    const inRoom = others.filter((other) => getHomePlacementRoom(other) === room);
    if (inRoom.length >= HOME_FURNITURE_MAX_PLACEMENTS)
      return `${rooms.find(({ id }) => id === room)?.name ?? "This room"} is full. Put something away first.`;
    const placement = { id: piece.id, ...(room === "main" ? {} : { room }), ...wanted };
    const place = fitHomeFurniturePlacement(
      placement,
      piece,
      others,
      furniture,
      homeType,
    );
    if (place) return place;
    const fitsAlone = !!clampHomeFurniturePlacement(placement, piece, homeType);
    return `${piece.name} does not fit ${fitsAlone ? "there" : "in this room"}.${wayOut(fitsAlone)}`;
  };

  /** Put a piece on free ground near the middle of a room, and tell whether it stands there. */
  const placeInRoom = (id: string, room: HomeRoomId) => {
    if (!canChange) return false;
    layDown();
    const piece = furnitureById.get(id);
    const current = draftRef.current;
    if (!piece || !current) return false;
    const rotation = current.placements.find((other) => other.id === id)?.rotation ?? 0;
    const place = findPlace(piece, room, {
      x: 50,
      y: piece.action === "farm" ? 95 : 50,
      rotation,
    });
    if (typeof place === "string") {
      setNotice(place);
      return false;
    }
    commit(put(current, place));
    setSelectedId(id);
    setActiveRoom(room);
    camera.showRoom(room, artOf(place));
    return true;
  };
  /** A card was picked: show where its piece stands, or place it in the open room. */
  const pick = (id: string, isPointer: boolean) => {
    const isSpent = isPointer && isClickSpent.current;
    isClickSpent.current = false;
    if (isSpent) return;
    const existing = placements.find((placement) => placement.id === id);
    if (!existing) {
      const room = furnitureById.get(id)?.action === "farm" ? "yard" : activeRoom;
      // The arrow keys and R work on the piece, so a keyboard goes on there.
      if (placeInRoom(id, room) && !isPointer) onFocusNext([`piece:${id}`]);
      return;
    }
    setSelectedId(id);
    setActiveRoom(getHomePlacementRoom(existing));
    camera.showRoom(getHomePlacementRoom(existing), artOf(existing));
  };
  const selectPiece = (id: string | null) => {
    setSelectedId(id);
    const placement = placements.find((other) => other.id === id);
    if (placement) setActiveRoom(getHomePlacementRoom(placement));
  };
  /** Steps of the arrow keys, in the piece's own room. */
  const nudge = (id: string, dx: number, dy: number) => {
    if (!canChange) return;
    layDown(id);
    const piece = furnitureById.get(id);
    const current = draftRef.current;
    const placement = current?.placements.find((other) => other.id === id);
    if (!piece || !current || !placement) return;
    selectPiece(id);
    const place = findPlace(piece, getHomePlacementRoom(placement), {
      x: placement.x + dx,
      y: placement.y + dy,
      rotation: placement.rotation,
    });
    if (typeof place !== "string") commit(put(current, place), { nudged: id });
  };
  /** Keep the middle of the occupied floor steady between independently painted directions. */
  const turn = (id: string) => {
    if (!canChange) return;
    layDown(id);
    const piece = furnitureById.get(id);
    const current = draftRef.current;
    const placement = current?.placements.find((other) => other.id === id);
    if (!piece || !current || !placement) return;
    const rotations = getHomeFurnitureRotations(piece);
    if (rotations.length < 2) return;
    const rotation =
      rotations[(rotations.indexOf(placement.rotation) + 1) % rotations.length] ?? 0;
    const turned = { ...placement, rotation };
    const before = getHomeFurnitureGeometry(piece, placement, homeType).footprint;
    const after = getHomeFurnitureGeometry(piece, turned, homeType).footprint;
    const anchor = projectHomePlacement(turned);
    const place = findPlace(piece, getHomePlacementRoom(placement), {
      rotation,
      ...unprojectHomePlacement({
        x: anchor.x + before.x + before.width / 2 - after.x - after.width / 2,
        y: anchor.y + before.y + before.height / 2 - after.y - after.height / 2,
      }),
    });
    selectPiece(id);
    if (typeof place === "string") {
      const fitsAlone = !!clampHomeFurniturePlacement(turned, piece, homeType);
      setNotice(`No room to turn it here.${wayOut(fitsAlone)}`);
    } else commit(put(current, place));
  };
  /** Removing a placement keeps the owned inventory row and its quantity unchanged. */
  const remove = (id: string) => {
    // A piece that leaves in the middle of a drag leaves from where the drag began.
    if (dragRef.current) endDrag(false);
    const current = draftRef.current;
    if (!current) return;
    commit({
      ...current,
      placements: current.placements.filter((placement) => placement.id !== id),
    });
    // The end of a drag can have picked another piece than this rendering knows.
    setSelectedId((picked) => (picked === id ? null : picked));
  };
  const store = (id: string) => {
    if (!canChange) return;
    // A second press must not put away the piece that was picked before the drag.
    if (dragRef.current?.id === id) dragRef.current.pickedId = null;
    remove(id);
    onFocusNext([`card:${id}`, "room"]);
  };
  /** The piece that has the focus, itself or through its tools. */
  const focusedPiece = () => {
    const { activeElement } = document;
    return activeElement?.closest("[data-home-tools]")
      ? selectedId
      : activeElement?.closest<HTMLElement>("[data-home-piece]")?.dataset.homePiece;
  };
  /** Merge finishes or a name into rooms and keep everything else about them. */
  const restyle = (
    styled: HomeRoomId[],
    changes: Partial<Pick<HomeRoomStyle, "paint" | "floor" | "name">>,
  ) => {
    if (!canChange) return;
    layDown();
    const current = draftRef.current;
    if (!current) return;
    commit({
      ...current,
      styles: [
        ...current.styles.filter(({ room }) => !styled.includes(room)),
        ...styled.map((room) => ({
          ...finishOf(current.styles, room),
          ...changes,
          room,
        })),
      ],
    });
  };
  /** Finish the open room, or every room indoors. */
  const styleRooms = (
    changes: Partial<Pick<HomeRoomStyle, "paint" | "floor">>,
    isEverywhere = false,
  ) =>
    restyle(
      isEverywhere
        ? rooms.filter(({ isYard }) => !isYard).map(({ id }) => id)
        : [activeRoom],
      changes,
    );
  /** An empty name gives a room its plain one back. */
  const renameRoom = (room: HomeRoomId, name: string) => {
    const plain = getHomeRooms(homeType).find(({ id }) => id === room)?.name;
    const next = fitHomeRoomName(name);
    restyle([room], { name: !next || next === plain ? undefined : next });
  };
  const travel = (direction: "past" | "future") => {
    const openRoom = dragRef.current?.room ?? activeRoom;
    if (dragRef.current) endDrag(false);
    const current = draftRef.current;
    const next = history[direction].at(-1);
    if (!next || !current || !canChange) return;
    const back = direction === "past" ? "future" : "past";
    setHistory({
      ...history,
      [direction]: history[direction].slice(0, -1),
      [back]: [...history[back], current],
      nudged: null,
    });
    show(next);
    setNotice(null);
    onDraftChange?.();
    // The player sees what the step did: its room opens, and the view goes there if need be.
    const changes = changesBetween(current, next);
    const change = changes.find(({ room }) => room === openRoom) ?? changes[0];
    if (!change) return;
    setActiveRoom(change.room);
    if (!isInSight(change)) camera.showRoom(change.room, artOf(change.placement));
    /** A piece leaves with the step, or stays behind in a room that is no longer open. */
    const leaves = (id?: string | null) => {
      const placement = next.placements.find((other) => other.id === id);
      return !placement || getHomePlacementRoom(placement) !== change.room;
    };
    // Its tools go along, and the focus must not go with them.
    const focused = focusedPiece();
    if (focused && leaves(focused))
      onFocusNext(
        next.placements.some(({ id }) => id === focused)
          ? ["room"]
          : [`card:${focused}`, "room"],
      );
    setSelectedId((picked) => (leaves(picked) ? null : picked));
  };
  /** Where a placed piece shows on the property. */
  const artOf = (placement?: HomePlacement) => {
    const piece = placement && furnitureById.get(placement.id);
    return placement && piece
      ? getHomePieceBounds(piece, placement, homeType)?.art
      : undefined;
  };
  /** Whether the view shows where something changed: the piece, or the room it is about. */
  const isInSight = ({ room, placement }: Change) => {
    const place = artOf(placement) ?? rooms.find(({ id }) => id === room);
    return !!place && camera.shows(place);
  };
  const stepRoom = (step: number) => {
    const at = rooms.findIndex(({ id }) => id === activeRoom);
    const next = rooms[(at + step + rooms.length) % rooms.length];
    if (!next) return;
    setSelectedId(null);
    setNotice(null);
    setActiveRoom(next.id);
    camera.showRoom(next.id);
  };
  const openRoom = (id: HomeRoomId) => {
    setActiveRoom(id);
    setSelectedId(null);
  };

  /** Where a carried piece would be put away: the drawer, or another storage fixture. */
  const findStorage = (drag: Drag, clientX: number, clientY: number) => {
    const tray = trayRef.current?.getBoundingClientRect();
    if (tray && clientY > tray.top) return TRAY;
    const pointer = camera.pointAt(clientX, clientY);
    if (!pointer) return null;
    const unit = HOME_ART_PLANS[homeType].size / 100;
    const point = { x: pointer.x * unit, y: pointer.y * unit };
    return (
      (draftRef.current?.placements ?? []).find((placement) => {
        const piece = furnitureById.get(placement.id);
        if (placement.id === drag.id || piece?.action !== "storage") return false;
        const art = getHomePieceBounds(piece, placement, homeType)?.art;
        return (
          !!art &&
          point.x >= art.x &&
          point.x <= art.x + art.width &&
          point.y >= art.y &&
          point.y <= art.y + art.height
        );
      })?.id ?? null
    );
  };
  /** Carry a piece over any room it fits in; one from the drawer appears on the first floor. */
  const carry = (clientX: number, clientY: number) => {
    const drag = dragRef.current;
    const piece = drag && furnitureById.get(drag.id);
    const current = draftRef.current;
    if (!drag || !piece || !current || !canChange) return;
    if (!drag.isMoved) {
      const slack = drag.isFromTray ? 8 : 4;
      if (Math.hypot(clientX - drag.clientX, clientY - drag.clientY) < slack) return;
      drag.isMoved = true;
      isClickSpent.current = true;
    }
    const storage = findStorage(drag, clientX, clientY);
    // Inside the drawer it came from, a piece is not being put away yet.
    if (storage !== TRAY) drag.hasLeftTray = true;
    if (!drag.hasLeftTray) return;
    setCarried({ id: drag.id, target: storage, trayOrder: drag.trayOrder });
    drag.refusal = null;
    const pointer = camera.pointAt(clientX, clientY);
    if (storage || !pointer) return;
    const unit = HOME_ART_PLANS[homeType].size / 100;
    const target = roomAt(rooms, piece, {
      x: pointer.x * unit + drag.grip.x,
      y: pointer.y * unit + drag.grip.y,
    });
    if (!target) return;
    const placement = current.placements.find(({ id }) => id === drag.id);
    const place = findPlace(piece, target.room, {
      ...target.point,
      rotation: placement?.rotation ?? 0,
    });
    if (typeof place === "string") {
      drag.refusal = place;
      return;
    }
    show(put(current, place));
    setSelectedId(drag.id);
    setActiveRoom(target.room);
  };
  /** Settle a drag where it was dropped, or undo it. */
  const endDrag = (isDropped: boolean, clientX = 0, clientY = 0) => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    drag.stop();
    setCarried(null);
    const current = draftRef.current;
    if (!drag.isMoved || !current) return;
    if (!isDropped) {
      show(drag.before);
      setActiveRoom(drag.room);
      setSelectedId(drag.pickedId);
      return;
    }
    if (!drag.hasLeftTray) return;
    if (findStorage(drag, clientX, clientY)) {
      // As with its button, the card takes over the focus from a piece that is put away.
      if (focusedPiece() === drag.id) onFocusNext([`card:${drag.id}`, "room"]);
      const stored = current.placements.filter(({ id }) => id !== drag.id);
      commit({ ...current, placements: stored }, { start: drag.before });
      setActiveRoom(drag.room);
      // A piece that stood nowhere before is back where it was, as if the drag was called off.
      const isPutAway = drag.before.placements.some(({ id }) => id === drag.id);
      setSelectedId(isPutAway ? null : drag.pickedId);
      return;
    }
    commit(current, { start: drag.before });
    if (drag.refusal) setNotice(drag.refusal);
  };
  const latestDrag = useRef({ carry, endDrag });
  useEffect(() => {
    latestDrag.current = { carry, endDrag };
  });
  /**
   * Begin carrying a piece from its card or from its place. The window hears the pointer from
   * here on: the card can move or leave the list while its piece is under way.
   */
  const startDrag = (
    id: string,
    event: React.PointerEvent<HTMLElement>,
    isFromTray: boolean,
  ) => {
    const before = draftRef.current;
    if (event.button !== 0 || !before || !canChange || dragRef.current) return;
    isClickSpent.current = false;
    const { pointerId, clientX, clientY } = event;
    const placement = before.placements.find((other) => other.id === id);
    const room = placement && getHomePlacementRoom(placement);
    if (!isFromTray) selectPiece(id);
    const move = (next: PointerEvent) => {
      if (next.pointerId === pointerId)
        latestDrag.current.carry(next.clientX, next.clientY);
    };
    const drop = (next: PointerEvent) => {
      if (next.pointerId === pointerId)
        latestDrag.current.endDrag(true, next.clientX, next.clientY);
    };
    const cancel = (next: Event) => {
      if (!("pointerId" in next) || next.pointerId === pointerId)
        latestDrag.current.endDrag(false);
    };
    // A second finger is for the view, so the piece goes back to where it was.
    const interrupt = (next: PointerEvent) => {
      if (next.pointerId !== pointerId) latestDrag.current.endDrag(false);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", drop);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("blur", cancel);
    window.addEventListener("pointerdown", interrupt, true);
    dragRef.current = {
      id,
      isFromTray,
      clientX,
      clientY,
      before,
      room: isFromTray ? activeRoom : (room ?? activeRoom),
      pickedId: isFromTray ? selectedId : id,
      grip:
        isFromTray || !placement ? { x: 0, y: 0 } : gripOf(placement, clientX, clientY),
      trayOrder: before.placements,
      isMoved: false,
      hasLeftTray: !isFromTray,
      refusal: null,
      stop: () => {
        window.removeEventListener("pointermove", move);
        window.removeEventListener("pointerup", drop);
        window.removeEventListener("pointercancel", cancel);
        window.removeEventListener("blur", cancel);
        window.removeEventListener("pointerdown", interrupt, true);
      },
    };
  };
  /** From the pointer to the point a piece stands on, so it does not jump when grabbed. */
  const gripOf = (placement: HomePlacement, clientX: number, clientY: number) => {
    const room = rooms.find(({ id }) => id === getHomePlacementRoom(placement));
    const pointer = camera.pointAt(clientX, clientY);
    if (!room || !pointer) return { x: 0, y: 0 };
    const unit = HOME_ART_PLANS[homeType].size / 100;
    const anchor = projectHomePlacement(placement);
    return {
      x: room.x + (anchor.x * room.width) / 100 - pointer.x * unit,
      y: room.y + (anchor.y * room.height) / 100 - pointer.y * unit,
    };
  };

  useImperativeHandle(editorRef, () => ({
    remove,
    placedIds: () => (draftRef.current?.placements ?? []).map(({ id }) => id),
  }));

  // Capture the revision only when editing begins; subsequent refreshes must not rebase it.
  useEffect(() => {
    if (isDecorating && !draftRef.current && !isRefreshingFurniture) {
      const placements = recoverHomeLayout(layout, furniture, homeType);
      const { room, pieceId } = opening.current;
      opening.current = {};
      const wanted = placements.find(({ id }) => id === pieceId);
      const start = { homeType, revision, placements, styles };
      show(start);
      setOpened(start);
      setHistory(NO_HISTORY);
      const standing = new Set(placements.map(({ id }) => id));
      setNotice(
        layout.some(
          ({ id }) => !standing.has(id) && furniture.some((piece) => piece.id === id),
        )
          ? "Some pieces no longer fit and are in the drawer."
          : null,
      );
      setSelectedId(wanted?.id ?? null);
      if (wanted) setActiveRoom(getHomePlacementRoom(wanted));
      else if (room) setActiveRoom(room);
    } else if (!isDecorating && draftRef.current) {
      latestDrag.current.endDrag(false);
      show(null);
      setSelectedId(null);
    }
  }, [
    isDecorating,
    layout,
    furniture,
    homeType,
    revision,
    styles,
    isRefreshingFurniture,
  ]);
  useEffect(() => {
    setActiveRoom("main");
    setSelectedId(null);
  }, [homeType]);
  useEffect(() => () => dragRef.current?.stop(), []);
  const showOpenRoom = () =>
    camera.showRoom(activeRoom, artOf(placements.find(({ id }) => id === selectedId)));
  // Once the drawer is up, frame the room being decorated above it.
  const frameRoom = useRef<() => ReturnType<typeof camera.watchCovers>>(
    () => undefined,
  );
  useEffect(() => {
    frameRoom.current = () => {
      camera.fit();
      if (!isEditing) return;
      showOpenRoom();
      return camera.watchCovers();
    };
  });
  useEffect(() => frameRoom.current(), [isEditing]);
  // And again in a window of another width, as when a phone is turned. What the player holds
  // keeps its ground.
  const reframeRoom = useRef(() => {});
  useEffect(() => {
    reframeRoom.current = () => {
      if (isEditing && !dragRef.current && !camera.isHeld()) showOpenRoom();
    };
  });
  useEffect(() => reframeRoom.current(), [camera.width]);

  // A piece that was sold or moved to the backpack meanwhile leaves the draft and its history.
  const dropLostPieces = useRef(() => {});
  useEffect(() => {
    dropLostPieces.current = () => {
      endDrag(false);
      const current = draftRef.current && keepOwned(draftRef.current, furnitureById);
      if (!current) return;
      /** Steps that were only about the lost piece are gone too. */
      const remaining = (steps: HomeDraft[]) =>
        steps
          .map((step) => keepOwned(step, furnitureById))
          .filter((step, index, all) => !isSameDraft(step, all[index + 1] ?? current));
      show(current);
      setSelectedId((picked) => (picked && furnitureById.has(picked) ? picked : null));
      setHistory({
        past: remaining(history.past),
        future: remaining(history.future),
        nudged: null,
      });
      setNotice("A piece is no longer at home and was taken out.");
    };
  });
  useEffect(() => {
    if (hasLostPiece) dropLostPieces.current();
  }, [hasLostPiece]);
  // A piece that does not fit says so for a moment; nothing has changed.
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  // Editor shortcuts, like in any building game.
  const pressKey = useRef((_event: KeyboardEvent) => {});
  useEffect(() => {
    pressKey.current = (event) => {
      if (isInField(event.target) || openOverlays(trayRef.current).length) return;
      const key = event.key.toLowerCase();
      if (event.ctrlKey || event.metaKey) {
        if (key !== "z" && key !== "y") return;
        travel(key === "z" && !event.shiftKey ? "past" : "future");
      } else {
        const isStoring = key === "delete" || key === "backspace";
        if (event.altKey || !selectedId || !(isStoring || key === "r")) return;
        // A carried piece is picked once it has a place; until then the keys would change
        // another piece than the one in the hand.
        const drag = dragRef.current;
        const isOtherInHand = !!drag?.isMoved && drag.id !== selectedId;
        // A held key is one press, or its turns would push everything else out of Undo.
        if (!isOtherInHand && !event.repeat) (isStoring ? store : turn)(selectedId);
      }
      event.preventDefault();
    };
  });
  useEffect(() => {
    if (!isEditing) return;
    const press = (event: KeyboardEvent) => pressKey.current(event);
    window.addEventListener("keydown", press);
    return () => window.removeEventListener("keydown", press);
  }, [isEditing]);
  useEscapeKey(({ target }) => {
    if (isInField(target) || openOverlays(trayRef.current).length) return false;
    if (dragRef.current?.isMoved) {
      endDrag(false);
      return true;
    }
    if (!selectedId) return false;
    // The piece's tools leave with the choice, and the focus must not go with them.
    if (document.activeElement?.closest("[data-home-tools]"))
      onFocusNext([`piece:${selectedId}`]);
    setSelectedId(null);
    return true;
  }, isEditing);

  return {
    isEditing,
    canChange,
    rooms,
    activeRoom,
    finishes,
    /** The finish of the room being decorated. */
    activeFinish: finishOf(finishes, activeRoom),
    placements,
    /** The saved arrangement, which is where people walk while the draft changes. */
    saved,
    furnitureById,
    selectedId: isEditing ? selectedId : null,
    carried,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    /** The draft differs from how the editor opened. */
    isDirty,
    problem: isOutdated
      ? "Your home changed in the meantime. Close the editor (X) and open Decorate again."
      : notice,
    countPieces,
    open: (room?: HomeRoomId, pieceId?: string) => {
      opening.current = { room, pieceId };
      onDecoratingChange(true);
    },
    /** Preserve rejected drafts; only an accepted guarded save closes the editor. */
    save: async () => {
      if (dragRef.current) endDrag(false);
      const current = draftRef.current;
      if (!current || !onSave || !canChange) return;
      if (await onSave(current)) onDecoratingChange(false);
    },
    undo: () => travel("past"),
    redo: () => travel("future"),
    pick,
    selectPiece,
    placeInRoom,
    nudge,
    turn,
    store,
    styleRooms,
    renameRoom,
    stepRoom,
    openRoom,
    startDrag,
    cancelDrag: () => endDrag(false),
  };
};

/** The drawer as the target of a carried piece. */
export const TRAY = "tray";

type History = {
  past: HomeDraft[];
  future: HomeDraft[];
  /** The piece the last step nudged; further nudges of it belong to the same step. */
  nudged: string | null;
};
const NO_HISTORY: History = { past: [], future: [], nudged: null };

/** A piece under way, as the scene shows it. */
type Carried = {
  id: string;
  /** Where dropping it would put it away: the drawer or a storage fixture. */
  target: string | null;
  /** The drawer keeps the order from before the drag, so no card moves under the pointer. */
  trayOrder: HomePlacement[];
};
type Drag = {
  id: string;
  isFromTray: boolean;
  clientX: number;
  clientY: number;
  before: HomeDraft;
  /** The open room, which stays open unless the piece finds a place in another. */
  room: HomeRoomId;
  /** The picked piece, which is picked again if the drag comes to nothing. */
  pickedId: string | null;
  grip: HomePoint;
  trayOrder: HomePlacement[];
  isMoved: boolean;
  hasLeftTray: boolean;
  /** Why the piece cannot stand where the pointer is. */
  refusal: string | null;
  stop: () => void;
};

const finishOf = (styles: HomeRoomStyle[], room: HomeRoomId): HomeRoomStyle => ({
  floor: "original",
  ...styles.find((style) => style.room === room),
  room,
});

const keepOwned = (
  from: HomeDraft,
  owned: ReadonlyMap<string, HomeFurniture>,
): HomeDraft => ({
  ...from,
  placements: from.placements.filter(({ id }) => owned.has(id)),
});

type Arrangement = Pick<HomeDraft, "placements" | "styles">;
/** Whether two drafts look alike. */
export const isSameDraft = (a: Arrangement, b: Arrangement) =>
  changesBetween(a, b).length === 0;

/** One difference between two drafts, in the room where it shows. */
type Change = {
  room: HomeRoomId;
  /** Where the piece stands now, or stood before it was put away; none for a finish or name. */
  placement?: HomePlacement;
};
/** A step into a wall moves a piece by a rounding error at most, which is no change. */
const changesBetween = (from: Arrangement, to: Arrangement): Change[] => {
  const find = ({ placements }: Arrangement, { id }: HomePlacement) =>
    placements.find((placement) => placement.id === id);
  const placed = to.placements.filter((placement) => {
    const other = find(from, placement);
    return (
      !other ||
      other.rotation !== placement.rotation ||
      getHomePlacementRoom(other) !== getHomePlacementRoom(placement) ||
      Math.hypot(other.x - placement.x, other.y - placement.y) >= 0.01
    );
  });
  const gone = from.placements.filter((placement) => !find(to, placement));
  const styled = new Set([...from.styles, ...to.styles].map(({ room }) => room));
  return [
    ...[...placed, ...gone].map((placement) => ({
      room: getHomePlacementRoom(placement),
      placement,
    })),
    ...[...styled]
      .filter((room) => {
        const before = finishOf(from.styles, room);
        const after = finishOf(to.styles, room);
        return (
          before.paint !== after.paint ||
          before.floor !== after.floor ||
          before.name !== after.name
        );
      })
      .map((room) => ({ room })),
  ];
};

/** The room whose floor holds a point of the property, with the point as a placement there. */
const roomAt = (rooms: HomeRoom[], piece: HomeFurniture, point: HomePoint) => {
  for (const room of rooms) {
    const local = {
      x: ((point.x - room.x) * 100) / room.width,
      y: ((point.y - room.y) * 100) / room.height,
    };
    const floors = piece.action === "farm" ? [room.outdoor] : room.interior;
    if (floors.some((floor) => isPointInHomePolygon(local, floor)))
      return { room: room.id, point: unprojectHomePlacement(local) };
  }
  return null;
};
