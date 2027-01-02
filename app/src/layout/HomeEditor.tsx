"use client";

import {
  Armchair,
  Check,
  ChevronLeft,
  ChevronRight,
  Grid2x2,
  Loader2,
  PackageOpen,
  Paintbrush,
  Pencil,
  Redo2,
  RotateCw,
  Undo2,
  X,
} from "lucide-react";
import {
  type ReactNode,
  type Ref,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  HOME_FLOOR_TILES,
  HOME_ROOM_NAME_MAX_LENGTH,
  HOME_WALL_PAINTS,
} from "@/drizzle/constants";
import { useEscapeKey } from "@/hooks/useEscapeKey";
import { useSecondPressGuard } from "@/hooks/useSecondPressGuard";
import { HomeFurnitureImage } from "@/layout/HomeFurnitureImage";
import { BARE, CHOSEN, LIVELY, PLATE } from "@/layout/HomeHud";
import type { HomeFurniture } from "@/libs/home";
import type { HomeRoom, HomeRoomId } from "@/libs/homeProperty";
import { cn } from "@/libs/shadui";
import { isInField, openOverlays } from "@/utils/dom";
import { bunnyImageUrl, transformImageUrl } from "@/utils/image";
import { capitalizeFirstLetter } from "@/utils/string";
import { cutTypedRoomName, type HomeRoomStyle } from "@/validators/home";

/** Enter and Escape also end a word being composed; older WebKit tells only by the code. */
const isComposingKey = ({ isComposing, keyCode }: KeyboardEvent) =>
  isComposing || keyCode === 229;

/** The editor's top row: which room, how full it is, and what to do with the changes. */
export const EditorBar = ({
  barRef,
  room,
  count,
  limit,
  canUndo,
  canRedo,
  isDirty,
  isPiecePicked,
  isSaving,
  isMovingPiece,
  canSave,
  onStepRoom,
  onRename,
  onUndo,
  onRedo,
  onCancel,
  onSave,
}: {
  barRef: RefObject<HTMLDivElement | null>;
  room?: HomeRoom;
  count: number;
  limit: number;
  canUndo: boolean;
  canRedo: boolean;
  isDirty: boolean;
  /** Escape lets go of a picked or carried piece before it asks about the changes. */
  isPiecePicked: boolean;
  isSaving: boolean;
  /** Done waits for a piece that is on its way between home and backpack. */
  isMovingPiece: boolean;
  canSave: boolean;
  onStepRoom: (step: number) => void;
  /** An empty name gives the room its plain one back. */
  onRename: (room: HomeRoomId, name: string) => void;
  onUndo: () => void;
  onRedo: () => void;
  onCancel: () => void;
  onSave: () => void;
}) => {
  const [isLeaving, setIsLeaving] = useState(false);
  /** The room being named, with the name it had; another can open before the field closes. */
  const [named, setNamed] = useState<Pick<HomeRoom, "id" | "name"> | null>(null);
  /** The name field has no room left, or has just refused what did not fit. */
  const [isNameFull, setIsNameFull] = useState(false);
  /** The control that takes the focus back when what replaced it goes. */
  const [returnTo, setReturnTo] = useState<"room" | "cancel" | null>(null);
  const waitingFor = isSaving ? "Saving…" : isMovingPiece ? "Moving…" : undefined;
  const keep = () => {
    setReturnTo("cancel");
    setIsLeaving(false);
  };
  const nameRef = useRef<HTMLInputElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const secondPressGuard = useSecondPressGuard(isLeaving);
  /** The bar's control that had the focus last, unless the player left it. */
  const heldFocus = useRef<HTMLButtonElement | null>(null);
  const lostFocus = useRef<HTMLButtonElement | null>(null);
  // Browsers take the focus from a control that a save disables, some before this runs; the
  // answer gives it back.
  useLayoutEffect(() => {
    const { activeElement } = document;
    const held = heldFocus.current;
    if (held?.disabled && [held, document.body].includes(activeElement as HTMLElement))
      lostFocus.current = held;
    else if (activeElement !== document.body) lostFocus.current = null;
    const lost = lostFocus.current;
    if (!lost || isSaving) return;
    lostFocus.current = null;
    // Only Done can stay disabled, and Cancel before it is then the way on.
    const next = lost.disabled ? lost.previousElementSibling : lost;
    if (next instanceof HTMLElement) next.focus({ preventScroll: true });
  });
  /** `maxLength` would count an emoji as two or more characters, unlike the server. */
  const limitName = (field: HTMLInputElement) => {
    const cut = cutTypedRoomName(
      field.value,
      field.selectionStart ?? field.value.length,
    );
    if (cut) {
      field.value = cut.name;
      field.setSelectionRange(cut.caret, cut.caret);
    }
    setIsNameFull(!!cut || [...field.value].length >= HOME_ROOM_NAME_MAX_LENGTH);
  };
  const endNaming = (field: HTMLInputElement) => {
    setReturnTo("room");
    field.blur();
  };
  // A dialog around the page would close on Escape and take the changes with it.
  useEscapeKey((event) => {
    const { target } = event;
    if (isComposingKey(event)) return false;
    // The question counts as a dialog over the bar, but not over itself.
    if (openOverlays(questionRef.current ?? barRef.current).length) return false;
    const field = nameRef.current;
    if (field && target === field) {
      field.value = named?.name ?? "";
      endNaming(field);
      return true;
    }
    if (isInField(target)) return false;
    if (isLeaving) {
      keep();
      return true;
    }
    if (!isDirty || isPiecePicked) return false;
    // A save under way can still be refused, so its changes stay until the answer.
    if (!isSaving) setIsLeaving(true);
    return true;
  });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: It only notes which control has the focus.
    <div
      ref={barRef}
      onFocus={({ target }) => {
        heldFocus.current = target instanceof HTMLButtonElement ? target : null;
      }}
      onBlur={({ target }) => {
        if (!(target instanceof HTMLButtonElement && target.disabled))
          heldFocus.current = null;
      }}
      // Above the drawer's zoom buttons, which reach up to the bar in a low window.
      className="pointer-events-none absolute inset-x-[8px] top-[8px] z-[11] flex items-start justify-between gap-[5px]"
    >
      <p
        role="status"
        className={
          named && isNameFull
            ? cn(
                PLATE,
                "text-scaled-12/16 absolute top-[calc(100%+6px)] left-0 rounded-[10px] px-[10px] py-[5px]",
              )
            : "sr-only"
        }
      >
        {named && isNameFull
          ? `Up to ${HOME_ROOM_NAME_MAX_LENGTH} characters.`
          : `${room?.name}, ${count} of ${limit} pieces`}
      </p>
      <div
        className={cn(
          PLATE,
          "pointer-events-auto flex min-h-[48px] min-w-0 items-center rounded-[14px]",
          isLeaving && "@max-[560px]:hidden",
        )}
      >
        <BarButton
          label="Previous room"
          className={cn(named && "@max-[560px]:hidden")}
          onClick={() => onStepRoom(-1)}
        >
          <ChevronLeft className="h-[20px] w-[20px]" aria-hidden />
        </BarButton>
        {named ? (
          <input
            ref={nameRef}
            // biome-ignore lint/a11y/noAutofocus: The player just asked to type here.
            autoFocus
            aria-label="Room name"
            defaultValue={named.name}
            // Safari zooms the page into a field whose text is smaller than 16 pixels.
            className={cn(
              ROOM_WIDTH,
              "text-scaled-16/20 @min-[560px]:text-scaled-14/18 mx-[4px] h-[34px] min-w-0 rounded-[8px] border border-amber-200/50 bg-stone-950 px-[8px] text-center font-bold text-amber-50 outline-none focus:border-amber-300 @max-[560px]:w-[150px] @min-[560px]:mx-0 pointer-coarse:h-[44px] pointer-coarse:text-[length:max(16px,calc(16px*var(--font-scale,1)))]",
            )}
            onFocus={(event) => event.currentTarget.select()}
            onChange={(event) => {
              // A word being composed is measured once it is there.
              if (!(event.nativeEvent as InputEvent).isComposing)
                limitName(event.currentTarget);
            }}
            onCompositionEnd={(event) => limitName(event.currentTarget)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" || isComposingKey(event.nativeEvent)) return;
              // The room button has the focus next, and this press must not reach it.
              event.preventDefault();
              endNaming(event.currentTarget);
            }}
            onBlur={(event) => {
              setNamed(null);
              onRename(named.id, event.currentTarget.value);
            }}
          />
        ) : (
          <button
            type="button"
            // biome-ignore lint/a11y/noAutofocus: The name field that had the focus is gone.
            autoFocus={returnTo === "room"}
            title="Rename this room"
            data-home-control="room"
            aria-label={`${room?.name}, ${count} of ${limit} pieces. Rename this room`}
            disabled={isSaving}
            className={cn(
              BARE,
              ROOM_WIDTH,
              "min-h-[40px] min-w-0 rounded-[8px] text-center pointer-coarse:min-h-[44px]",
            )}
            onClick={() => {
              if (!room) return;
              setReturnTo(null);
              setIsNameFull([...room.name].length >= HOME_ROOM_NAME_MAX_LENGTH);
              setNamed(room);
            }}
          >
            <span className="text-scaled-14/18 block truncate font-bold">
              {room?.name}
            </span>
            <span
              className={cn(
                "text-scaled-11/14 flex items-center justify-center gap-[4px] whitespace-nowrap",
                count >= limit ? "font-semibold text-amber-300" : "text-amber-100/75",
              )}
            >
              {count} of {limit}
              <span className="@max-[560px]:hidden">pieces</span>
              <Pencil className="h-[10px] w-[10px] shrink-0" aria-hidden />
            </span>
          </button>
        )}
        <BarButton
          label="Next room"
          className={cn(named && "@max-[560px]:hidden")}
          onClick={() => onStepRoom(1)}
        >
          <ChevronRight className="h-[20px] w-[20px]" aria-hidden />
        </BarButton>
      </div>
      {isLeaving ? (
        <div
          ref={questionRef}
          role="alertdialog"
          aria-label="Discard your changes?"
          className={cn(
            PLATE,
            "text-scaled-13/18 pointer-events-auto flex min-h-[48px] items-center gap-[6px] rounded-[14px] pr-[6px] pl-[14px] @min-[560px]:shrink-0",
          )}
        >
          Discard changes?
          <button
            type="button"
            className={cn(SMALL, "bg-red-700 enabled:hover:bg-red-600")}
            {...secondPressGuard}
            // The focus stays on Keep, so that Enter after a double press on the X is safe.
            onMouseDown={(event) => event.preventDefault()}
            onClick={onCancel}
          >
            Discard
          </button>
          <button
            type="button"
            // biome-ignore lint/a11y/noAutofocus: The question replaces the button that had the focus.
            autoFocus
            className={SMALL}
            onKeyDownCapture={secondPressGuard.onKeyDownCapture}
            onClick={keep}
          >
            Keep
          </button>
        </div>
      ) : (
        <div
          className={cn(
            PLATE,
            "pointer-events-auto flex min-h-[48px] items-center rounded-[14px] pr-[5px]",
          )}
        >
          <BarButton
            label="Undo"
            disabled={isSaving}
            isUsedUp={!canUndo}
            onClick={onUndo}
          >
            <Undo2 className="h-[18px] w-[18px]" aria-hidden />
          </BarButton>
          <BarButton
            label="Redo"
            className="@max-[560px]:hidden"
            disabled={isSaving}
            isUsedUp={!canRedo}
            onClick={onRedo}
          >
            <Redo2 className="h-[18px] w-[18px]" aria-hidden />
          </BarButton>
          <BarButton
            label="Cancel"
            autoFocus={returnTo === "cancel"}
            disabled={isSaving}
            onClick={() => (isDirty ? setIsLeaving(true) : onCancel())}
          >
            <X className="h-[19px] w-[19px]" aria-hidden />
          </BarButton>
          <button
            type="button"
            aria-label={waitingFor ?? "Done, save layout"}
            title={waitingFor}
            disabled={!canSave}
            // Not disabled while a piece is moved, which would take the focus away.
            aria-disabled={isMovingPiece || undefined}
            className={cn(
              LIVELY,
              CHOSEN,
              "text-scaled-14/20 relative ml-[3px] flex min-h-[38px] items-center rounded-[10px] border bg-amber-300 px-[10px] font-bold @min-[560px]:px-[14px] pointer-coarse:min-h-[44px]",
            )}
            onClick={isMovingPiece ? undefined : onSave}
          >
            {/* It keeps the width while waiting, so that Cancel never moves under the finger. */}
            <span
              className={cn("flex items-center gap-[6px]", waitingFor && "invisible")}
            >
              <Check className="h-[17px] w-[17px] @max-[560px]:hidden" aria-hidden />
              Done
            </span>
            {waitingFor && (
              <span className="absolute inset-0 flex items-center justify-center">
                <Loader2 className="h-[17px] w-[17px] animate-spin" aria-hidden />
              </span>
            )}
          </button>
        </div>
      )}
    </div>
  );
};

/**
 * Wide enough for the longest name where there is room. The same for every room and while a
 * name is typed, so the arrows stay under the pointer.
 */
const ROOM_WIDTH = "w-[calc(170px*var(--font-scale,1))]";

/** The drawer of furniture and finishes under the room. */
export const EditorTray = ({
  ref,
  furniture,
  placedRooms,
  rooms,
  selectedId,
  isDisabled,
  isDropTarget,
  style,
  isYard,
  error,
  tools,
  zoom,
  onPick,
  onGrab,
  onStyle,
}: {
  ref: Ref<HTMLDivElement>;
  furniture: HomeFurniture[];
  /** Where each placed piece stands; the others are at hand here. */
  placedRooms: ReadonlyMap<string, string>;
  rooms: HomeRoom[];
  selectedId: string | null;
  isDisabled: boolean;
  /** A dragged piece is over the drawer and would be put away. */
  isDropTarget: boolean;
  style: Pick<HomeRoomStyle, "paint" | "floor">;
  isYard: boolean;
  error: string | null | undefined;
  tools?: ReactNode;
  /** Camera steps, which stay above the drawer. */
  zoom: ReactNode;
  onPick: (id: string, isPointer: boolean) => void;
  onGrab: (id: string, event: React.PointerEvent<HTMLElement>) => void;
  onStyle: (
    changes: Partial<Pick<HomeRoomStyle, "paint" | "floor">>,
    isEverywhere?: boolean,
  ) => void;
}) => {
  const [tab, setTab] = useState<"furniture" | "walls" | "floor">("furniture");
  const [shown, setShown] = useState<"all" | "stored" | "placed">("all");
  const stored = furniture.filter((piece) => !placedRooms.has(piece.id));
  const placed = furniture.filter((piece) => placedRooms.has(piece.id));
  // What could be placed when the drawer opened comes first. Then every card keeps its spot,
  // so that a second press or a scrolled list meets the same one.
  const [order, setOrder] = useState(() => [...stored, ...placed].map(({ id }) => id));
  const arrived = furniture.filter(({ id }) => !order.includes(id));
  if (arrived.length) setOrder([...order, ...arrived.map(({ id }) => id)]);
  const pieces =
    shown === "all"
      ? [...furniture].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
      : shown === "stored"
        ? stored
        : placed;
  return (
    <div
      ref={ref}
      className={cn(
        PLATE,
        "absolute inset-x-[8px] bottom-[8px] z-10 rounded-[18px] p-[8px]",
        isDropTarget && "border-2 border-emerald-300 bg-emerald-950/90",
      )}
    >
      <div className="flex flex-col gap-[8px] [@media(max-height:500px)]:flex-row [@media(max-height:500px)]:items-center [@media(max-height:500px)]:overflow-x-auto">
        <div className="flex flex-wrap items-center gap-[4px] [@media(max-height:500px)]:flex-nowrap">
          {(
            [
              ["furniture", "Furniture", Armchair],
              ["walls", "Walls", Paintbrush],
              ["floor", "Floor", Grid2x2],
            ] as const
          ).map(([id, label, Icon]) => (
            <button
              key={id}
              type="button"
              aria-pressed={tab === id}
              className={cn(
                BARE,
                "text-scaled-13/18 flex min-h-[38px] items-center gap-[6px] rounded-[10px] px-[12px] font-semibold @max-[400px]:px-[8px] pointer-coarse:min-h-[44px] pointer-coarse:min-w-[44px]",
                tab === id && CHOSEN,
              )}
              onClick={() => setTab(id)}
            >
              <Icon className="h-[16px] w-[16px]" aria-hidden />
              <span className="[@media(max-height:500px)]:sr-only">{label}</span>
            </button>
          ))}
        </div>
        {tab === "furniture" && (
          <div className="flex min-w-0 flex-1 flex-wrap items-start gap-[6px] @max-[400px]:gap-[4px] [@media(max-height:500px)]:flex-nowrap">
            {(
              [
                ["all", "All", furniture.length],
                ["stored", "To place", stored.length],
                ["placed", "Placed", furniture.length - stored.length],
              ] as const
            ).map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                aria-pressed={shown === id}
                className={cn(
                  BARE,
                  "text-scaled-12/18 min-h-[28px] shrink-0 rounded-full border border-amber-200/25 px-[11px] enabled:hover:border-amber-300 @max-[560px]:px-[8px] @max-[400px]:px-[5px] pointer-coarse:min-h-[44px]",
                  shown === id && "border-amber-200 bg-amber-200/20 font-semibold",
                )}
                onClick={() => setShown(id)}
              >
                {label} {count}
              </button>
            ))}
            <span className="-my-[4px] ml-auto shrink-0 @max-[400px]:[&>button]:px-[6px] [@media(max-height:500px)]:my-0">
              {tools}
            </span>
          </div>
        )}
      </div>
      {tab === "furniture" && (
        <fieldset
          aria-label="Owned furniture"
          className="mt-[4px] flex min-w-0 [scrollbar-width:thin] [scrollbar-color:#a88a5a_transparent] gap-[8px] overflow-x-auto overscroll-x-contain py-[4px]"
        >
          {pieces.map((piece) => {
            const copies = furniture.filter((other) => other.itemId === piece.itemId);
            const roomId = placedRooms.get(piece.id);
            const place = roomId && rooms.find(({ id }) => id === roomId)?.name;
            const number =
              copies.length > 1
                ? `${copies.findIndex(({ id }) => id === piece.id) + 1} of ${copies.length}`
                : "";
            return (
              <button
                key={piece.id}
                type="button"
                aria-pressed={selectedId === piece.id}
                data-home-control={`card:${piece.id}`}
                aria-label={`${piece.name}${number && ` ${number}`}${piece.quantity > 1 ? `, quantity ${piece.quantity}` : ""}, ${place ? `placed in ${place}` : "not placed"}`}
                disabled={isDisabled}
                className={cn(
                  LIVELY,
                  "group relative w-[calc(104px*var(--font-scale,1))] shrink-0 cursor-grab touch-pan-x overflow-hidden rounded-[12px] border border-amber-200/25 bg-[radial-gradient(circle_at_50%_30%,#a27f4f,#4a3521_72%)] text-left select-none enabled:hover:brightness-110 enabled:active:scale-100 enabled:active:cursor-grabbing",
                  selectedId === piece.id && "border-amber-300 ring-2 ring-amber-300",
                )}
                onClick={(event) => onPick(piece.id, event.detail > 0)}
                onPointerDown={(event) => onGrab(piece.id, event)}
              >
                <span className="flex h-[74px] items-center justify-center p-[8px] drop-shadow-[0_5px_4px_rgba(0,0,0,0.45)] [@media(max-height:500px)]:h-[44px] [@media(max-height:500px)]:p-[4px]">
                  <HomeFurnitureImage furniture={piece} rotation={0} />
                </span>
                <span className="block bg-stone-950/55 px-[8px] py-[5px]">
                  <span className="text-scaled-12/16 block truncate font-semibold">
                    {piece.name}
                  </span>
                  <span className="text-scaled-11/14 block truncate text-amber-100/70">
                    {[number, place].filter(Boolean).join(" · ") || "Drag or tap"}
                  </span>
                </span>
                {piece.quantity > 1 && (
                  <span className="text-scaled-11/18 absolute top-[5px] left-[5px] rounded-full bg-stone-950/75 px-[6px] font-bold">
                    ×{piece.quantity}
                  </span>
                )}
                {place && (
                  <span className="absolute top-[5px] right-[5px] flex h-[18px] w-[18px] items-center justify-center rounded-full bg-emerald-600 text-white shadow">
                    <Check className="h-[12px] w-[12px]" aria-hidden />
                  </span>
                )}
              </button>
            );
          })}
          {pieces.length === 0 && (
            <p className="text-scaled-13/20 py-[30px] pl-[4px] text-amber-100/80">
              {furniture.length === 0
                ? "Buy furniture in the item shop to furnish your home."
                : shown === "stored"
                  ? "Everything you own is placed."
                  : "Nothing is placed yet."}
            </p>
          )}
        </fieldset>
      )}
      {tab !== "furniture" &&
        (isYard ? (
          <p className="text-scaled-13/20 px-[4px] py-[34px] text-amber-100/80 [@media(max-height:500px)]:py-[14px]">
            The garden has no walls or floor to change. Pick a room above.
          </p>
        ) : (
          <div className="mt-[6px]">
            <div className="-mx-[4px] flex gap-[10px] overflow-x-auto px-[4px] pt-[4px] pb-[4px]">
              {tab === "walls" && (
                <Swatch
                  name="original"
                  isChosen={!style.paint}
                  isDisabled={isDisabled}
                  background={{
                    backgroundImage: "linear-gradient(180deg,#e6c99a,#b98f5c)",
                  }}
                  onClick={() => onStyle({ paint: undefined })}
                />
              )}
              {tab === "walls"
                ? Object.entries(HOME_WALL_PAINTS).map(([paint, color]) => (
                    <Swatch
                      key={paint}
                      name={paint}
                      isChosen={style.paint === paint}
                      isDisabled={isDisabled}
                      background={{
                        backgroundColor: color,
                        backgroundImage:
                          "linear-gradient(180deg,rgba(255,255,255,.28),rgba(0,0,0,.18))",
                      }}
                      onClick={() =>
                        onStyle({ paint: paint as HomeRoomStyle["paint"] })
                      }
                    />
                  ))
                : Object.entries(HOME_FLOOR_TILES).map(([floor, image]) => (
                    <Swatch
                      key={floor}
                      name={floor}
                      isChosen={style.floor === floor}
                      isDisabled={isDisabled}
                      background={
                        image
                          ? {
                              backgroundImage: `url(${bunnyImageUrl(image, 256)})`,
                              backgroundSize: "cover",
                            }
                          : { backgroundColor: "#c9a876" }
                      }
                      onClick={() =>
                        onStyle({ floor: floor as HomeRoomStyle["floor"] })
                      }
                      onAim={() => {
                        // The room shows the full texture; have it ready for the click.
                        if (image) new window.Image().src = transformImageUrl(image);
                      }}
                    />
                  ))}
            </div>
            <button
              type="button"
              disabled={isDisabled}
              // Beside the tabs in a low window, which has no height for a row of its own.
              className={cn(
                SMALL,
                "mt-[8px] [@media(max-height:500px)]:absolute [@media(max-height:500px)]:top-[8px] [@media(max-height:500px)]:right-[8px] [@media(max-height:500px)]:mt-0",
              )}
              onClick={() =>
                onStyle(
                  tab === "walls" ? { paint: style.paint } : { floor: style.floor },
                  true,
                )
              }
            >
              Use in every room
            </button>
          </div>
        ))}
      {zoom}
      {error && (
        <p
          role="alert"
          // It can lie over the piece and its tools, which stay in reach.
          className="text-scaled-13/20 pointer-events-none absolute bottom-[calc(100%+8px)] left-1/2 w-max max-w-[calc(100%-110px)] -translate-x-1/2 rounded-[18px] border border-red-300/60 bg-red-950/95 px-[14px] py-[7px] text-center font-semibold text-red-100 shadow-lg [@media(max-height:500px)]:max-w-[calc(100%-16px)]"
        >
          {error}
        </p>
      )}
      {isDropTarget && (
        <div className="text-scaled-16/24 pointer-events-none absolute inset-0 flex items-center justify-center gap-[8px] rounded-[16px] bg-emerald-950/80 font-bold text-emerald-100">
          <PackageOpen className="h-[20px] w-[20px]" aria-hidden /> Drop to put away
        </div>
      )}
    </div>
  );
};

/** Turn, put away or finish the selected piece, right where it stands. */
export const PieceTools = ({
  name,
  position,
  isBelow,
  canTurn,
  isDisabled,
  onTurn,
  onStore,
  onDone,
}: {
  name: string;
  position: { left: string; top: string };
  /** `position` is the middle of their upper edge instead of the lower one. */
  isBelow: boolean;
  canTurn: boolean;
  isDisabled: boolean;
  onTurn: () => void;
  onStore: () => void;
  onDone: () => void;
}) => (
  <fieldset
    aria-label="Furniture controls"
    className={cn(
      PLATE,
      "absolute z-[9] flex -translate-x-1/2 items-center rounded-full p-[3px]",
      !isBelow && "-translate-y-full",
    )}
    style={position}
    data-home-tools
    // A held key is one press, or its turns would push everything else out of Undo.
    onKeyDown={(event) => {
      if (event.key === "Enter" && event.repeat) event.preventDefault();
    }}
  >
    <span className="text-scaled-12/16 max-w-[110px] truncate pr-[4px] pl-[12px] font-semibold @max-[340px]:max-w-[80px]">
      {name}
    </span>
    <BarButton label="Turn" hint="R" disabled={isDisabled || !canTurn} onClick={onTurn}>
      <RotateCw className="h-[17px] w-[17px]" aria-hidden />
    </BarButton>
    <BarButton label="Put away" hint="Delete" disabled={isDisabled} onClick={onStore}>
      <PackageOpen className="h-[17px] w-[17px]" aria-hidden />
    </BarButton>
    <BarButton label="Let go" hint="Esc" onClick={onDone}>
      <Check className="h-[17px] w-[17px] text-emerald-300" aria-hidden />
    </BarButton>
  </fieldset>
);

const BarButton = ({
  label,
  hint,
  className,
  autoFocus,
  disabled,
  isUsedUp,
  onClick,
  children,
}: {
  label: string;
  hint?: string;
  className?: string;
  /** It replaces what had the focus. */
  autoFocus?: boolean;
  disabled?: boolean;
  /**
   * Nothing is left to do. It looks disabled but keeps the focus, so that one press too many
   * on the keyboard meets nothing else.
   */
  isUsedUp?: boolean;
  onClick: () => void;
  children: ReactNode;
}) => (
  <button
    type="button"
    aria-label={label}
    title={hint ? `${label} (${hint})` : label}
    // biome-ignore lint/a11y/noAutofocus: Only where the control with the focus gives way to this one.
    autoFocus={autoFocus}
    disabled={disabled}
    aria-disabled={isUsedUp || undefined}
    className={cn(
      BARE,
      "flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-full enabled:active:scale-90 disabled:opacity-35 aria-disabled:scale-100! aria-disabled:opacity-35 aria-disabled:hover:bg-transparent! aria-disabled:hover:text-inherit! pointer-coarse:h-[44px] pointer-coarse:w-[44px]",
      className,
    )}
    onClick={isUsedUp ? undefined : onClick}
  >
    {children}
  </button>
);

const Swatch = ({
  name,
  isChosen,
  isDisabled,
  background,
  onAim,
  onClick,
}: {
  name: string;
  isChosen: boolean;
  isDisabled: boolean;
  background: React.CSSProperties;
  onAim?: () => void;
  onClick: () => void;
}) => (
  <button
    type="button"
    aria-pressed={isChosen}
    disabled={isDisabled}
    className="group text-scaled-12/18 w-[88px] shrink-0 cursor-pointer text-center font-semibold transition-colors outline-none focus-visible:text-amber-200 enabled:hover:text-amber-200 disabled:cursor-not-allowed disabled:opacity-50"
    onPointerEnter={onAim}
    onFocus={onAim}
    onClick={onClick}
  >
    <span
      className={cn(
        "relative mb-[5px] block h-[66px] rounded-[12px] border-2 border-stone-950/60 shadow-inner transition-[border-color,box-shadow,translate] group-focus-visible:border-amber-300 group-focus-visible:ring-2 group-focus-visible:ring-amber-200 group-enabled:group-hover:border-amber-300 group-enabled:group-hover:shadow-[0_7px_16px_rgba(0,0,0,0.6)] motion-safe:group-enabled:group-hover:-translate-y-[2px] [@media(max-height:500px)]:h-[38px]",
        isChosen && "border-amber-300 ring-2 ring-amber-300",
      )}
      style={background}
    >
      {isChosen && (
        <span className="absolute right-[5px] bottom-[5px] flex h-[20px] w-[20px] items-center justify-center rounded-full bg-amber-300 text-stone-950 shadow">
          <Check className="h-[13px] w-[13px]" aria-hidden />
        </span>
      )}
    </span>
    {capitalizeFirstLetter(name)}
  </button>
);

export const SMALL = cn(
  LIVELY,
  "text-scaled-12/18 min-h-[34px] rounded-[9px] border border-amber-200/25 bg-white/10 px-[12px] font-semibold text-amber-50 pointer-coarse:min-h-[44px]",
);
