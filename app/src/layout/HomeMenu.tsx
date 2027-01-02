"use client";

import {
  ArrowRight,
  DoorOpen,
  Footprints,
  Heart,
  Maximize,
  Moon,
  Move,
  Package,
  Paintbrush,
  RotateCw,
  Shirt,
  Speech,
  UtensilsCrossed,
} from "lucide-react";
import {
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
} from "@/components/ui/context-menu";
import type { HomeRoom, HomeRoomId } from "@/libs/homeProperty";
import type { HomePoint } from "@/libs/homeRoomGeometry";

/** What a right click or a long press at home is about. */
export type HomeMenuTarget =
  | { kind: "piece" | "pet"; id: string }
  | { kind: "self" }
  | { kind: "ground"; point?: HomePoint };

/** What can be done with the thing under the pointer: furniture, a pet, yourself, the floor. */
export const HomeMenu = ({
  target,
  isEditing,
  pieceName,
  pieceAction,
  otherRooms,
  petName,
  sleepLabel,
  canSleep,
  canUse,
  canDecorate,
  canWalk,
  onUse,
  onWalk,
  onWalkToPiece,
  onDecorate,
  onRotate,
  onStore,
  onMoveToRoom,
  onStroke,
  onCall,
  onOpenPet,
  onSleep,
  onWholeHouse,
  onNavigate,
  onCloseAutoFocus,
}: {
  target: HomeMenuTarget;
  isEditing: boolean;
  pieceName?: string;
  /** What the piece does, when it does something. */
  pieceAction?: string;
  /** Rooms a piece can be moved to while decorating. */
  otherRooms: HomeRoom[];
  petName?: string;
  sleepLabel: string;
  /** Sleep can be started or ended right now. */
  canSleep: boolean;
  /** The piece's action is possible right now. */
  canUse: boolean;
  canDecorate: boolean;
  canWalk: boolean;
  onUse: (id: string) => void;
  onWalk: (point: HomePoint) => void;
  onWalkToPiece: (id: string) => void;
  onDecorate: (id?: string) => void;
  onRotate: (id: string) => void;
  onStore: (id: string) => void;
  onMoveToRoom: (id: string, room: HomeRoomId) => void;
  onStroke: (id: string) => void;
  onCall: (id: string) => void;
  onOpenPet: (id: string) => void;
  onSleep: () => void;
  onWholeHouse: () => void;
  onNavigate?: (href: string) => void;
  onCloseAutoFocus: (event: Event) => void;
}) => (
  <ContextMenuContent
    className="max-w-(--radix-context-menu-content-available-width) min-w-[190px] wrap-anywhere [&_[role=menuitem]]:min-h-[40px] pointer-coarse:[&_[role=menuitem]]:min-h-[44px]"
    onCloseAutoFocus={onCloseAutoFocus}
  >
    {target.kind === "piece" && isEditing && (
      <>
        <ContextMenuLabel>{pieceName}</ContextMenuLabel>
        <ContextMenuItem onSelect={() => onRotate(target.id)}>
          <RotateCw aria-hidden /> Turn
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onStore(target.id)}>
          <Package aria-hidden /> Put away
        </ContextMenuItem>
        {otherRooms.length > 0 && (
          <>
            <ContextMenuSeparator />
            <ContextMenuLabel>Move to</ContextMenuLabel>
            {otherRooms.map((room) => (
              <ContextMenuItem
                key={room.id}
                onSelect={() => onMoveToRoom(target.id, room.id)}
              >
                <DoorOpen aria-hidden /> {room.name}
              </ContextMenuItem>
            ))}
          </>
        )}
      </>
    )}
    {target.kind === "piece" && !isEditing && (
      <>
        <ContextMenuLabel>{pieceName}</ContextMenuLabel>
        {pieceAction && (
          <ContextMenuItem disabled={!canUse} onSelect={() => onUse(target.id)}>
            <ArrowRight aria-hidden /> {pieceAction}
          </ContextMenuItem>
        )}
        {canWalk && (
          <ContextMenuItem onSelect={() => onWalkToPiece(target.id)}>
            <Footprints aria-hidden /> Walk there
          </ContextMenuItem>
        )}
        {canDecorate && (
          <ContextMenuItem onSelect={() => onDecorate(target.id)}>
            <Move aria-hidden /> Move or turn
          </ContextMenuItem>
        )}
      </>
    )}
    {target.kind === "pet" && (
      <>
        <ContextMenuLabel>{petName}</ContextMenuLabel>
        <ContextMenuItem disabled={!canWalk} onSelect={() => onStroke(target.id)}>
          <Heart aria-hidden /> Pet
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onCall(target.id)}>
          <Speech aria-hidden /> Call over
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem onSelect={() => onOpenPet(target.id)}>
          <UtensilsCrossed aria-hidden /> Feed and more
        </ContextMenuItem>
      </>
    )}
    {target.kind === "self" && !isEditing && (
      <>
        <ContextMenuLabel>You</ContextMenuLabel>
        <ContextMenuItem disabled={!canSleep} onSelect={onSleep}>
          <Moon aria-hidden /> {sleepLabel}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => onNavigate?.("/items")}>
          <Shirt aria-hidden /> Change gear
        </ContextMenuItem>
      </>
    )}
    {(target.kind === "ground" || (target.kind === "self" && isEditing)) && (
      <>
        {canWalk && target.kind === "ground" && target.point && (
          <ContextMenuItem onSelect={() => target.point && onWalk(target.point)}>
            <Footprints aria-hidden /> Walk here
          </ContextMenuItem>
        )}
        {canDecorate && !isEditing && (
          <ContextMenuItem onSelect={() => onDecorate()}>
            <Paintbrush aria-hidden /> Decorate
          </ContextMenuItem>
        )}
        <ContextMenuItem onSelect={onWholeHouse}>
          <Maximize aria-hidden /> Show the whole house
        </ContextMenuItem>
      </>
    )}
  </ContextMenuContent>
);
