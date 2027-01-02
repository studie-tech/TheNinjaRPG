"use client";

import { HeartPlus, Info, Swords } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { CREATOR_USERNAME } from "@/drizzle/constants";
import {
  isAloneOnTile,
  type TravelActorsSnapshot,
  travelActionAvailability,
  travelActorKey,
} from "@/libs/rendering/travelPlacements";
import type { SectorUser } from "@/libs/sector-map/world-types";

const actionGap = 4;
const actionPadding = 8;

/** Keyboard-accessible character actions follow the selected figure through camera movement. */
export const TravelCharacterActions = ({
  user,
  snapshot,
  getBounds,
  boundary,
  onAction,
  onClose,
}: {
  user: SectorUser;
  snapshot: CharacterActionSnapshot;
  getBounds: () => DOMRect | null;
  boundary: HTMLElement | null;
  onAction: (kind: "attack" | "heal" | "info", fromKeyboard: boolean) => void;
  onClose: () => void;
}) => {
  const contentRef = useRef<HTMLDivElement>(null);
  const anchor = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          const bounds = getBounds();
          if (!bounds) return DOMRect.fromRect({ x: -10000, y: -10000 });
          if (!boundary || !contentRef.current) return bounds;
          return travelActionAnchor(
            bounds,
            boundary.getBoundingClientRect(),
            contentRef.current.offsetWidth,
            document.documentElement.clientWidth,
          );
        },
      },
    }),
    [getBounds, boundary],
  );
  const returnFocusToMap = useCallback(() => {
    boundary?.querySelector("canvas")?.focus({ preventScroll: true });
  }, [boundary]);
  const actionRef = useCallback(
    (button: HTMLButtonElement | null) => {
      if (!button) return;
      // A roster update can remove one action (such as Heal) or replace the player.
      return () => {
        if (document.activeElement === button) returnFocusToMap();
      };
    },
    [returnFocusToMap],
  );
  useEffect(() => {
    // The portal is outside the map's tab order. Hover must leave movement on the canvas.
    const tabToActions = (event: KeyboardEvent) => {
      if (
        event.key !== "Tab" ||
        event.defaultPrevented ||
        event.shiftKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        !(event.target instanceof HTMLCanvasElement)
      )
        return;
      const first = contentRef.current?.querySelector("button");
      if (!first || getComputedStyle(first).visibility === "hidden") return;
      first.focus({ preventScroll: true });
      if (document.activeElement === first) event.preventDefault();
    };
    boundary?.addEventListener("keydown", tabToActions);
    return () => boundary?.removeEventListener("keydown", tabToActions);
  }, [boundary]);
  const actions = getTravelCharacterActions(user, snapshot);
  const choices = (
    [
      {
        kind: "attack",
        label: "Attack",
        icon: Swords,
        shown: actions.attack,
      },
      { kind: "heal", label: "Heal", icon: HeartPlus, shown: actions.heal },
      {
        kind: "info",
        label: "Profile",
        icon: Info,
        shown: actions.info,
      },
    ] as const
  ).filter((choice) => choice.shown);
  if (!choices.length) return null;
  const name = user.isMasked ? "Ninja" : user.username;
  return (
    <Popover
      key={travelActorKey(user)}
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        ref={contentRef}
        role="group"
        aria-label={`${name} actions`}
        side="right"
        align="start"
        sideOffset={actionGap}
        collisionBoundary={boundary}
        collisionPadding={actionPadding}
        hideWhenDetached
        updatePositionStrategy="always"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={() => {
          if (contentRef.current?.contains(document.activeElement)) returnFocusToMap();
        }}
        onInteractOutside={(event) => {
          if (event.target instanceof Node && boundary?.contains(event.target))
            event.preventDefault();
        }}
        className="flex w-auto gap-1 border-0 bg-transparent p-0 shadow-none"
      >
        {choices.map(({ kind, label, icon: Icon }) => (
          <Button
            key={kind}
            ref={actionRef}
            type="button"
            variant="outline"
            size="icon"
            aria-label={`${label} ${name}`}
            title={`${label} ${name}`}
            onClick={(event) => onAction(kind, event.detail === 0)}
            className="size-[44px] rounded-full border-2 shadow-md [&>svg]:size-5"
          >
            <Icon aria-hidden />
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
};

/** Radix can flip sides and shift vertically, but a close figure can fill both sides. */
export const travelActionAnchor = (
  bounds: DOMRect,
  map: DOMRect,
  actionWidth: number,
  viewportWidth: number,
) => {
  const left = Math.max(0, map.left);
  const right = Math.min(viewportWidth, map.right);
  const space = actionWidth + actionGap + actionPadding;
  if (
    bounds.left >= right ||
    bounds.right <= left ||
    bounds.left - left >= space ||
    right - bounds.right >= space
  )
    return bounds;

  // Move the right edge inward just enough for the row, preserving vertical detachment.
  return new DOMRect(right - space, bounds.top, 0, bounds.height);
};

/** A tap holds actions across empty map space until dismissal or another figure takes focus. */
export const useTravelCharacterSelection = (sector: number) => {
  const [selection, setSelection] = useState<{ key: string; pinned: boolean } | null>(
    null,
  );
  const dismissTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelDismiss = () => {
    if (dismissTimer.current !== null) clearTimeout(dismissTimer.current);
    dismissTimer.current = null;
  };
  const dismissHover = () =>
    setSelection((current) => (current?.pinned ? current : null));
  useEffect(() => {
    setSelection(null);
    return cancelDismiss;
  }, [sector]);
  return {
    key: selection?.key,
    selectActor: (key: string | null) => {
      cancelDismiss();
      setSelection(key ? { key, pinned: true } : null);
    },
    onHover: (key: string | null, pointerType: string | null) => {
      cancelDismiss();
      // Leaving the canvas can mean entering the action buttons.
      if (pointerType === null) return;
      if (key) {
        setSelection((current) =>
          current?.key === key ? current : { key, pinned: false },
        );
      } else if (pointerType === "mouse") {
        // The pointer can cross empty map space between the figure and its buttons.
        dismissTimer.current = setTimeout(dismissHover, 250);
      } else {
        dismissHover();
      }
    },
  };
};

/** Crowded tiles use Scouting on tap unless a figure has its own action. */
export const getTravelCharacterActions = (
  user: SectorUser,
  snapshot: CharacterActionSnapshot,
) => {
  const viewer = snapshot.viewer;
  if (!viewer || user.userId === viewer.userId || user.isNpc)
    return { attack: false, heal: false, info: false, scout: false };
  const actions = travelActionAvailability(
    viewer,
    user,
    snapshot.friendlyAttack,
    snapshot.wars,
  );
  const alone = isAloneOnTile(snapshot.users, user, viewer.userId);
  const attack = actions.attack && (alone || user.username === CREATOR_USERNAME);
  return {
    attack,
    heal: actions.heal && alone,
    info: actions.info && (alone || !!user.isVillageDuty),
    scout: !alone && !user.isVillageDuty && !attack && user.status === "AWAKE",
  };
};

/** A masked player can only take a map hit when the live roster offers an action. */
export const canPickMaskedPlayer = (
  userId: string,
  snapshot: CharacterActionSnapshot,
) => {
  const target = snapshot.users.find((user) => user.userId === userId);
  if (!target) return false;
  const actions = getTravelCharacterActions(target, snapshot);
  return actions.attack || actions.heal || actions.info || actions.scout;
};

type CharacterActionSnapshot = Pick<TravelActorsSnapshot, "viewer" | "users"> & {
  friendlyAttack: boolean;
  wars?: Parameters<typeof travelActionAvailability>[3];
};
