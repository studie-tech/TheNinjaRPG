"use client";

import { HeartPlus, Info, Swords } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { CREATOR_USERNAME } from "@/drizzle/constants";
import {
  isAloneOnTile,
  type TravelActorsSnapshot,
  travelActionAvailability,
} from "@/libs/rendering/travelPlacements";
import type { SectorUser } from "@/libs/sector-map/world-types";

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
  onAction: (kind: "attack" | "heal" | "info") => void;
  onClose: () => void;
}) => {
  const anchor = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          const bounds = getBounds();
          return bounds
            ? DOMRect.fromRect({ x: bounds.right, y: bounds.top, width: 1, height: 1 })
            : DOMRect.fromRect({ x: -10000, y: -10000 });
        },
      },
    }),
    [getBounds],
  );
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
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <PopoverAnchor virtualRef={anchor} />
      <PopoverContent
        role="group"
        aria-label={`${name} actions`}
        side="right"
        align="start"
        sideOffset={4}
        collisionBoundary={boundary}
        collisionPadding={8}
        hideWhenDetached
        updatePositionStrategy="always"
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onPointerDownOutside={(event) => {
          if (event.target instanceof Node && boundary?.contains(event.target))
            event.preventDefault();
        }}
        className="flex w-auto gap-1 border-0 bg-transparent p-0 shadow-none"
      >
        {choices.map(({ kind, label, icon: Icon }) => (
          <Button
            key={kind}
            type="button"
            variant="outline"
            size="icon"
            aria-label={`${label} ${name}`}
            title={`${label} ${name}`}
            onClick={() => onAction(kind)}
            className="size-[44px] rounded-full border-2 shadow-md [&>svg]:size-5"
          >
            <Icon aria-hidden />
          </Button>
        ))}
      </PopoverContent>
    </Popover>
  );
};

/** A tap holds actions across empty map space until dismissal or another figure takes focus. */
export const useTravelCharacterSelection = (sector: number) => {
  const [selection, setSelection] = useState<{ key: string; pinned: boolean } | null>(
    null,
  );
  useEffect(() => setSelection(null), [sector]);
  return {
    key: selection?.key,
    selectActor: (key: string | null) =>
      setSelection(key ? { key, pinned: true } : null),
    onHover: (key: string | null, pointerType: string | null) => {
      // Leaving the canvas can mean entering the action buttons.
      if (pointerType === null) return;
      setSelection((current) => {
        if (key === current?.key || (!key && current?.pinned)) return current;
        return key ? { key, pinned: false } : null;
      });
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

type CharacterActionSnapshot = Pick<TravelActorsSnapshot, "viewer" | "users"> & {
  friendlyAttack: boolean;
  wars?: Parameters<typeof travelActionAvailability>[3];
};
